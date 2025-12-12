import React, { useState, useMemo, useEffect } from 'react';
import { useAppStore } from '../store/useAppStore';
import { AlpacaRecord, ConversationRecord, DatasetProfile, DatasetRecord } from '../types';
import { motion, AnimatePresence } from 'framer-motion';
import { DownloadIcon, PlusIcon, TrashIcon } from './Icons';
import { getDatasetProfile } from '../data/datasetProfiles';
import { generateId } from '../utils';

const PAGE_SIZE = 20;

// Lightweight guard to distinguish between AlpacaRecord and ConversationRecord
export const isAlpacaRecord = (rec: DatasetRecord): rec is AlpacaRecord => {
  // AlpacaRecord has instruction and output fields
  return (rec as any).instruction !== undefined && (rec as any).output !== undefined;
};

// ConversationRecordCard: simple rendering for conversation turns
const ConversationRecordCard: React.FC<{ record: ConversationRecord; profile?: DatasetProfile }> = ({
  record,
  profile,
}) => {
  const [open, setOpen] = useState(true);
  const turns = record.turns ?? [];
  return (
    <motion.div layout className="bg-gray-800 rounded-lg overflow-hidden">
      <button className="w-full text-left p-4 focus:outline-none" onClick={() => setOpen(!open)}>
        <p className="text-sm font-semibold text-indigo-400">CONVERSATION</p>
        <p className="text-gray-100 text-sm">{new Date(record.timestamp).toLocaleString()}</p>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="p-4 border-t border-gray-700">
              {turns.length > 0 ? (
                turns.map((t, idx) => (
                  <div key={idx} className="mb-2">
                    <strong className={t.role === 'user' ? 'text-indigo-400' : 'text-green-300'}>
                      {t.role === 'user' ? 'User' : 'Assistant'}:
                    </strong>{' '}
                    <span className="text-gray-300">{typeof t.content === 'string' ? t.content : JSON.stringify(t.content)}</span>
                  </div>
                ))
              ) : (
                <div className="text-gray-400">No turns recorded.</div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

// AlpacaRecordCard (existing)
const AlpacaRecordCard: React.FC<{ record: AlpacaRecord; profile: DatasetProfile }> = ({
  record,
  profile,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const metadataFields = profile.recordSchema.metadataFields;

  const metadataEntries = useMemo(() => {
    if (!record.metadata || typeof record.metadata !== 'object') return [];
    return Object.entries(record.metadata).map(([key, value]) => {
      const label = metadataFields.find(field => field.key === key)?.label ?? key;
      let displayValue: any = value;
      let displayType: 'string' | 'json' | 'list' = 'string';

      if (Array.isArray(value)) {
        const isArrayOfObjects = value.every(item => item && typeof item === 'object' && !Array.isArray(item));
        if (isArrayOfObjects) {
          displayType = 'list';
        } else {
          displayValue = value.map(item => (typeof item === 'string' ? item : JSON.stringify(item))).join(', ');
        }
      } else if (value && typeof value === 'object') {
        displayType = 'json';
        displayValue = JSON.stringify(value, null, 2);
      } else {
        displayValue = String(value);
      }
      
      return { key, label, value: displayValue, type: displayType };
    });
  }, [record.metadata, metadataFields]);

  return (
    <motion.div layout initial={{ opacity: 0, y: 50, scale: 0.3 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.5, transition: { duration: 0.2 } }} className="bg-gray-800 rounded-lg overflow-hidden">
      <button className="w-full text-left p-4 focus:outline-none" onClick={() => setIsOpen(!isOpen)}>
        <p className="text-sm font-semibold text-indigo-400">{profile.recordSchema.instructionLabel.toUpperCase()}</p>
        <p className="text-gray-100">{record.instruction}</p>
      </button>
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="p-4 border-t border-gray-700">
              {record.input && record.input.trim().length > 0 && (
                <>
                  <p className="text-sm font-semibold text-indigo-400">{profile.recordSchema.inputLabel ?? 'Additional Input'}</p>
                  <pre className="text-gray-300 whitespace-pre-wrap font-mono text-sm bg-gray-900 p-2 rounded mt-1">
                    <code>{record.input}</code>
                  </pre>
                  <div className="h-4" />
                </>
              )}
              <p className="text-sm font-semibold text-indigo-400">{profile.recordSchema.outputLabel}</p>
              <pre className="text-gray-300 whitespace-pre-wrap font-mono text-sm bg-gray-900 p-2 rounded mt-1">
                <code>{record.output}</code>
              </pre>
              {metadataEntries.length > 0 && (
                <div className="mt-4 space-y-2">
                  <p className="text-sm font-semibold text-indigo-400">Metadata</p>
                  <div className="grid gap-2 md:grid-cols-2">
                    {metadataEntries.map(entry => (
                      <div key={entry.key} className="bg-gray-900/70 border border-gray-700 rounded-md p-2 text-xs text-gray-300">
                        <p className="text-gray-400 uppercase tracking-wide">{entry.label}</p>
                        {entry.type === 'json' && (
                          <pre className="text-white mt-1 whitespace-pre-wrap">{entry.value}</pre>
                        )}
                        {entry.type === 'string' && (
                          <p className="text-white mt-1">{entry.value}</p>
                        )}
                        {entry.type === 'list' && (
                          <ul className="space-y-2 mt-2">
                            {entry.value.map((item: any, index: number) => (
                              <li key={index} className="bg-gray-800 border border-gray-600 rounded p-2">
                                {Object.entries(item).map(([itemKey, itemValue]) => (
                                  <div key={itemKey}>
                                    <strong className="text-indigo-300">{itemKey}:</strong>
                                    <span className="text-gray-200 ml-2">{String(itemValue)}</span>
                                  </div>
                                ))}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

export const DatasetView: React.FC = () => {
  const dataset = useAppStore((state) => state.dataset);
  const generateNewSample = useAppStore((state) => state.generateNewSample);
  const clearDataset = useAppStore(state => state.clearDataset);
  const appendDatasetRecords = useAppStore(state => state.appendDatasetRecords);
  const saveDatasetToFile = useAppStore(state => state.saveDatasetToFile);
  const datasetProfileId = useAppStore(state => state.datasetProfileId);
  const profile = getDatasetProfile(datasetProfileId);

  // UI: toggle between compact/expanded dataset view (as requested)
  const [datasetViewMode, setDatasetViewMode] = useState<'compact'|'expanded'>('expanded');
  const [searchTerm, setSearchTerm] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [page, setPage] = useState(0);
  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] = useState('');
  const [importError, setImportError] = useState('');

  // Show both AlpacaRecord and ConversationRecord
  const sortedDataset = useMemo(() => {
    return [...dataset].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
  }, [dataset]);

  const filteredDataset = useMemo(() => {
    const base = sortedDataset;
    if (!searchTerm) return base;
    const term = searchTerm.toLowerCase();
    return base.filter((record) => {
      if (isAlpacaRecord(record)) {
        const hay = `${record.instruction} ${record.output ?? ''}`.toLowerCase();
        return hay.includes(term);
      } else {
        const conv = record as ConversationRecord;
        const text = conv.turns.map(t => t.content).join(' ').toLowerCase();
        return text.includes(term);
      }
    });
  }, [sortedDataset, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredDataset.length / PAGE_SIZE));
  const clampedPage = Math.min(page, totalPages - 1);
  const pageStart = clampedPage * PAGE_SIZE;
  const visibleDataset = filteredDataset.slice(pageStart, pageStart + PAGE_SIZE);

  const toDatasetRecord = (raw: any): DatasetRecord | null => {
    if (!raw || typeof raw !== 'object') return null;
    const timestamp = typeof raw.timestamp === 'number' ? raw.timestamp : Date.now();
    const profileId = raw.dataset_profile ?? raw.profileId;

    if ('instruction' in raw && 'output' in raw) {
      return {
        id: raw.id ?? generateId(),
        instruction: raw.instruction ?? '',
        input: raw.input ?? '',
        output: raw.output ?? '',
        timestamp,
        context: raw.context,
        profileId,
        metadata: raw.metadata,
      };
    }

    if (Array.isArray(raw.turns)) {
      return {
        id: raw.id ?? generateId(),
        turns: raw.turns,
        timestamp,
        context: raw.context,
        profileId,
        metadata: raw.metadata,
      };
    }
    return null;
  };

  useEffect(() => {
    // Reset to first page when search or dataset changes
    setPage(0);
  }, [searchTerm, dataset.length]);

  useEffect(() => {
    if (clampedPage !== page) {
      setPage(clampedPage);
    }
  }, [clampedPage, page]);

  const handleGenerate = async () => {
    setIsGenerating(true);
    await generateNewSample();
    setIsGenerating(false);
  };

  const handleDownload = () => {
    const jsonl = dataset.map(record => {
      if (isAlpacaRecord(record)) {
        return JSON.stringify({
          instruction: record.instruction,
          input: record.input,
          output: record.output,
          metadata: record.metadata,
          dataset_profile: record.profileId ?? profile.id,
        });
      } else {
        // ConversationRecord: render a simple representation
        return JSON.stringify({
          turns: record.turns,
          context: record.context,
          timestamp: record.timestamp,
          dataset_profile: record.profileId ?? profile.id,
        });
      }
    }).join('\n');
    const blob = new Blob([jsonl], { type: 'application/jsonl' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'synthetic_dataset.jsonl';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleClearDataset = () => {
    if (!dataset.length) return;
    const confirmed = window.confirm('This will remove all records from the synthetic dataset view. Continue?');
    if (!confirmed) return;
    clearDataset();
  };

  const handleJsonlUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setImporting(true);
    setImportError('');
    setImportSummary('');

    try {
      const parsed: DatasetRecord[] = [];
      for (const file of Array.from(fileList)) {
        const text = await file.text();
        const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        for (const line of lines) {
          try {
            const json = JSON.parse(line);
            const record = toDatasetRecord(json);
            if (record) parsed.push(record);
          } catch {
            // skip malformed line
          }
        }
      }

      if (!parsed.length) {
        setImportError('No valid records found in the selected files.');
        return;
      }

      appendDatasetRecords(parsed);
      setImportSummary(`Imported ${parsed.length} records from ${fileList.length} file(s).`);
      await saveDatasetToFile();
    } catch (err) {
      console.error('JSONL import failed:', err);
      setImportError('Import failed. Please verify the JSONL format.');
    } finally {
      setImporting(false);
    }
  };

  // Rendering
  return (
    <div>
      <div className="flex justify-between items-center mb-6 gap-4 flex-wrap">
        <div>
          <h1 className="text-4xl font-bold">Synthetic Dataset</h1>
          <p className="text-gray-400 mt-2">
            Template: <span className="text-indigo-300 font-semibold">{profile.name}</span>. {profile.summary}
          </p>
        </div>
        <div className="flex space-x-2">
          <button onClick={handleGenerate} disabled={isGenerating} className="flex items-center px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded-md text-white font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
            <PlusIcon className="w-5 h-5 mr-2" />
            {isGenerating ? 'Generating...' : `Append ${profile.name}`}
          </button>
          <button onClick={handleDownload} className="flex items-center px-4 py-2 bg-indigo-600 hover:bg-indigo-700 rounded-md text-white font-semibold transition-colors">
            <DownloadIcon className="w-5 h-5 mr-2" />
            Download JSONL
          </button>
          <button
            onClick={handleClearDataset}
            disabled={dataset.length === 0}
            className="flex items-center px-4 py-2 bg-red-600 hover:bg-red-500 rounded-md text-white font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <TrashIcon className="w-5 h-5 mr-2" />
            Clear Dataset
          </button>
        </div>
      </div>

      <label htmlFor="dataset-search" className="sr-only">Search dataset</label>
      <input
        id="dataset-search"
        name="datasetSearch"
        type="text"
        placeholder="Search by keyword..."
        value={searchTerm}
        onChange={(e) => setSearchTerm(e.target.value)}
        className="w-full p-3 mb-6 bg-gray-800 border border-gray-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
      />

      <div className="bg-gray-900 border border-gray-700 rounded-lg p-4 mb-6 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 className="text-lg font-semibold text-white">Merge JSONL datasets</h2>
            <p className="text-sm text-gray-400">Upload one or more JSONL files to append into the current dataset, then save the merged file.</p>
          </div>
          <button
            onClick={() => saveDatasetToFile()}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-md transition-colors"
          >
            Save current dataset
          </button>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <input
            type="file"
            accept=".jsonl,application/jsonl,application/json"
            multiple
            disabled={importing}
            onChange={e => {
              void handleJsonlUpload(e.target.files);
              e.target.value = '';
            }}
            className="text-sm text-gray-200 file:mr-3 file:px-4 file:py-2 file:rounded-md file:border-0 file:bg-gray-800 file:text-white file:cursor-pointer file:hover:bg-gray-700"
          />
          <span className="text-xs text-gray-400">{importing ? 'Importing…' : 'Lines should be JSON objects with instruction/output or turns.'}</span>
        </div>
        {importSummary && <p className="text-sm text-green-400">{importSummary}</p>}
        {importError && <p className="text-sm text-red-400">{importError}</p>}
      </div>

      <div className="flex items-center justify-between text-sm text-gray-400 mb-2">
        <span>
          Showing {filteredDataset.length ? pageStart + 1 : 0}
          {filteredDataset.length > 0 ? `-${Math.min(pageStart + visibleDataset.length, filteredDataset.length)}` : ''} of {filteredDataset.length} · Newest first
        </span>
        <div className="space-x-2">
          <button
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={clampedPage === 0}
            className="px-3 py-1 rounded-md bg-gray-800 border border-gray-700 text-white disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Newer
          </button>
          <button
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            disabled={clampedPage >= totalPages - 1 || filteredDataset.length === 0}
            className="px-3 py-1 rounded-md bg-gray-800 border border-gray-700 text-white disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Older
          </button>
        </div>
      </div>

      <div className="space-y-4">
        <AnimatePresence>
          {visibleDataset.map((record) => {
            const recordProfile = isAlpacaRecord(record) ? getDatasetProfile(record.profileId) : profile;
            if (isAlpacaRecord(record)) {
              return <AlpacaRecordCard key={record.id} record={record} profile={recordProfile as DatasetProfile} />;
            } else {
              return <ConversationRecordCard key={record.id} record={record} profile={recordProfile as DatasetProfile} />;
            }
          })}
        </AnimatePresence>
      </div>
    </div>
  );
};
