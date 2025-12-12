import React, { useState, useMemo, useEffect } from 'react';
import { useAppStore } from '../store/useAppStore';
import { AlpacaRecord, EvaluatedAlpacaRecord } from '../types';
import { exportDataset, ExportFormat } from '../utils';
import { getDatasetProfile } from '../data/datasetProfiles';
import { isAlpacaRecord } from './DatasetView';

// Helper UI Components
const FilterPanel: React.FC<{ filters: any; setFilters: (f: any) => void; source: 'evaluated' | 'dataset' }> = ({ filters, setFilters, source }) => {
    const minOverallId = 'export-filter-min-overall';
    const searchId = 'export-filter-search';
    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value, type } = e.target;
        const isCheckbox = e.target.type === 'checkbox';
        const checked = (e.target as HTMLInputElement).checked;

        setFilters(prev => ({
            ...prev,
            [name]: isCheckbox ? checked : type === 'range' ? parseFloat(value) : value,
        }));
    };

    return (
        <div className="bg-gray-800 p-4 rounded-lg space-y-4">
            <h3 className="font-semibold text-lg text-indigo-400">Filters</h3>
            <div>
                <label htmlFor={minOverallId} className="text-sm">Min Overall Score: {filters.minOverall.toFixed(1)}</label>
                <input
                    id={minOverallId}
                    type="range"
                    name="minOverall"
                    min="0"
                    max="10"
                    step="0.1"
                    value={filters.minOverall}
                    onChange={handleChange}
                    disabled={source === 'dataset'}
                    className="w-full h-2 bg-gray-700 rounded-lg disabled:opacity-40"
                />
                {source === 'dataset' && <p className="text-xs text-gray-400 mt-1">Score filter disabled for unevaluated data.</p>}
            </div>
            <label htmlFor={searchId} className="sr-only">Search evaluated records</label>
            <input
                id={searchId}
                type="text"
                name="searchTerm"
                placeholder="Search..."
                value={filters.searchTerm}
                onChange={handleChange}
                className="w-full bg-gray-700 p-2 rounded"
            />
        </div>
    );
};

type FieldKey = 'metadata' | 'input';

const formatFieldOptions: Record<ExportFormat, { key: FieldKey; label: string; hint?: string }[]> = {
    openai: [{ key: 'metadata', label: 'Include metadata', hint: 'Adds metadata alongside messages.' }],
    sharegpt: [{ key: 'metadata', label: 'Include metadata', hint: 'Adds meta block to conversations.' }],
    huggingface: [
        { key: 'metadata', label: 'Include metadata', hint: 'Keeps metadata field in each row.' },
        { key: 'input', label: 'Include input/context', hint: 'Keeps the input field; disable to export instruction-only.' },
    ],
    dolly: [
        { key: 'metadata', label: 'Include metadata', hint: 'Keeps metadata in each row.' },
        { key: 'input', label: 'Include context', hint: 'Keeps the context/input field.' },
    ],
};

const ExportOptionsPanel: React.FC<{
    format: ExportFormat;
    setFormat: (f: ExportFormat) => void;
    onExport: () => void;
    recordCount: number;
    removeFields: Set<FieldKey>;
    setRemoveFields: (keys: Set<FieldKey>) => void;
}> = ({ format, setFormat, onExport, recordCount, removeFields, setRemoveFields }) => {
    const toggleField = (key: FieldKey) => {
        const next = new Set(removeFields);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        setRemoveFields(next);
    };

    const options = formatFieldOptions[format] ?? [];

    return (
        <div className="bg-gray-800 p-4 rounded-lg space-y-4">
            <h3 className="font-semibold text-lg text-indigo-400">Export Options</h3>
            <select value={format} onChange={e => setFormat(e.target.value as ExportFormat)} className="w-full bg-gray-700 p-2 rounded">
                <option value="openai">OpenAI JSONL</option>
                <option value="huggingface">HuggingFace/Unsloth JSONL</option>
                <option value="sharegpt">ShareGPT JSONL</option>
                <option value="dolly">Dolly / MPT Instruct JSONL</option>
            </select>

            {options.length > 0 && (
                <div className="space-y-2">
                    <p className="text-sm font-semibold text-indigo-300">Per-sample fields</p>
                    {options.map(opt => {
                        const isIncluded = !removeFields.has(opt.key);
                        return (
                            <label key={opt.key} className="flex items-start gap-2 text-sm text-gray-200">
                                <input
                                    type="checkbox"
                                    className="mt-1 h-4 w-4 text-indigo-600 focus:ring-indigo-500 border-gray-600 rounded"
                                    checked={isIncluded}
                                    onChange={() => toggleField(opt.key)}
                                />
                                <span>
                                    {opt.label}
                                    {opt.hint && <span className="block text-xs text-gray-400">{opt.hint}</span>}
                                </span>
                            </label>
                        );
                    })}
                </div>
            )}

            <button onClick={onExport} disabled={recordCount === 0} className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-2 px-4 rounded disabled:opacity-50">
                Export {recordCount} Records
            </button>
        </div>
    );
};

type ExportRow = EvaluatedAlpacaRecord | AlpacaRecord;

const PreviewTable: React.FC<{ records: ExportRow[]; selectedIds: Set<string>; setSelectedIds: (ids: Set<string>) => void; }> = ({ records, selectedIds, setSelectedIds }) => {
    const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
        setSelectedIds(e.target.checked ? new Set(records.map(r => r.id)) : new Set());
    };

    const toggleOne = (id: string) => {
        const s = new Set(selectedIds);
        s.has(id) ? s.delete(id) : s.add(id);
        setSelectedIds(s);
    };

    return (
        <div className="bg-gray-800 p-4 rounded-lg overflow-auto">
            <table className="w-full text-sm text-left">
                <thead className="text-xs text-gray-400 uppercase bg-gray-700">
                    <tr>
                        <th className="p-2">
                            <input
                                id="export-select-all"
                                type="checkbox"
                                aria-label="Select all rows"
                                checked={records.length > 0 && selectedIds.size === records.length}
                                onChange={handleSelectAll}
                            />
                        </th>
                        <th className="p-2">Instruction</th>
                        <th className="p-2">Score</th>
                    </tr>
                </thead>
                <tbody>
                    {records.map(r => (
                        <tr key={r.id} className="border-b border-gray-700 hover:bg-gray-700/50">
                            <td className="p-2">
                                <input
                                    type="checkbox"
                                    aria-label={`Select record ${r.id}`}
                                    checked={selectedIds.has(r.id)}
                                    onChange={() => toggleOne(r.id)}
                                />
                            </td>
                            <td className="p-2 truncate max-w-xs">{r.instruction}</td>
                            <td className="p-2">
                                {'evaluation' in r ? r.evaluation.overall.toFixed(1) : '—'}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
};


export const ExportView: React.FC = () => {
    // ✅ FIX: Select individually (prevents the infinite re-render)
    const evaluatedDataset = useAppStore(state => state.evaluatedDataset);
    const dataset = useAppStore(state => state.dataset);
    const judgeRuns = useAppStore(state => state.judgeRuns);
    const config = useAppStore(state => state.config);
    const datasetProfileId = useAppStore(state => state.datasetProfileId);
    const profile = getDatasetProfile(datasetProfileId);

    const [filters, setFilters] = useState({ minOverall: 7.0, searchTerm: '' });
    const [exportFormat, setExportFormat] = useState<ExportFormat>('huggingface');
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [removeFieldMap, setRemoveFieldMap] = useState<Record<ExportFormat, Set<FieldKey>>>({
        openai: new Set<FieldKey>(),
        huggingface: new Set<FieldKey>(),
        sharegpt: new Set<FieldKey>(),
        dolly: new Set<FieldKey>(),
    });
    const [source, setSource] = useState<'evaluated' | 'dataset'>(
        evaluatedDataset.length > 0 ? 'evaluated' : 'dataset'
    );

    const filteredRecords = useMemo(() => {
        if (source === 'dataset') {
            const alpacaRecords = dataset.filter(isAlpacaRecord);
            return alpacaRecords.filter(r =>
                filters.searchTerm === '' ||
                r.instruction.toLowerCase().includes(filters.searchTerm.toLowerCase()) ||
                r.output.toLowerCase().includes(filters.searchTerm.toLowerCase())
            );
        }

        return evaluatedDataset.filter(r =>
            r.evaluation.overall >= filters.minOverall &&
            (filters.searchTerm === '' ||
                r.instruction.toLowerCase().includes(filters.searchTerm.toLowerCase()) ||
                r.output.toLowerCase().includes(filters.searchTerm.toLowerCase()))
        );
    }, [dataset, evaluatedDataset, filters, source]);

    // ✅ FIX: Only recalc selection when filtered dataset changes size or filters change, NOT every render
    useEffect(() => {
        const updated = new Set<string>();
        for (const r of filteredRecords) {
            if (selectedIds.has(r.id)) updated.add(r.id);
        }
        setSelectedIds(updated);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filters, filteredRecords.length, source]);

    useEffect(() => {
        setSelectedIds(new Set());
        setFilters(prev => ({ ...prev, minOverall: source === 'dataset' ? 0 : prev.minOverall }));
    }, [source]);

    const handleExport = () => {
        const recordsToExport = filteredRecords.filter(r => selectedIds.has(r.id));
        const latestRun = judgeRuns[0];
        const removeFields = Array.from(removeFieldMap[exportFormat] ?? []);

        const metadata = {
            dataset_name: `export-${new Date().toISOString()}`,
            generator_model: config.teacherModel.name,
            judge_model: latestRun?.judgeModel || config.judgeModel.name,
            record_count: recordsToExport.length,
            dataset_profile: profile.id,
            dataset_profile_name: profile.name,
        };

        exportDataset(recordsToExport, exportFormat, metadata, { removeFields });
    };

    const hasEvaluated = evaluatedDataset.length > 0;
    const hasDataset = dataset.some(isAlpacaRecord);
    const nothingToExport = !hasEvaluated && !hasDataset;

    return (
        <div>
            <div className="mb-6 space-y-1">
                <h1 className="text-4xl font-bold">Fine-Tune Export Builder</h1>
                <p className="text-gray-400">Preparing: <span className="text-indigo-300 font-semibold">{profile.name}</span> — {profile.summary}</p>
            </div>

            <div className="flex gap-2 mb-4">
                <button
                    onClick={() => setSource('evaluated')}
                    disabled={!hasEvaluated}
                    className={`px-4 py-2 rounded-md border ${source === 'evaluated' ? 'bg-indigo-600 text-white border-indigo-500' : 'bg-gray-800 text-gray-200 border-gray-700'} disabled:opacity-50 disabled:cursor-not-allowed`}
                >
                    Evaluated data
                </button>
                <button
                    onClick={() => setSource('dataset')}
                    disabled={!hasDataset}
                    className={`px-4 py-2 rounded-md border ${source === 'dataset' ? 'bg-indigo-600 text-white border-indigo-500' : 'bg-gray-800 text-gray-200 border-gray-700'} disabled:opacity-50 disabled:cursor-not-allowed`}
                >
                    Raw dataset (unevaluated)
                </button>
            </div>

            {nothingToExport && (
                <div className="text-center py-20 bg-gray-800 rounded-lg">
                    <p className="text-gray-400">No dataset records available to export.</p>
                </div>
            )}

            {!nothingToExport && (
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
                <FilterPanel filters={filters} setFilters={setFilters} source={source} />
                <PreviewTable records={filteredRecords} selectedIds={selectedIds} setSelectedIds={setSelectedIds} />
                <ExportOptionsPanel
                    format={exportFormat}
                    setFormat={setExportFormat}
                    onExport={handleExport}
                    recordCount={selectedIds.size}
                    removeFields={removeFieldMap[exportFormat] ?? new Set()}
                    setRemoveFields={next => {
                        setRemoveFieldMap(prev => ({ ...prev, [exportFormat]: next }));
                    }}
                />
            </div>
            )}
        </div>
    );
};
