import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { reverseEngineerApi } from '../services/api';
import { api } from '../services/api';
import { useAppStore } from '../store/useAppStore';
import { generateId } from '../utils';
import type { AlpacaRecord, DatasetProfile, ReverseEngineeringRecord } from '../types';
import AnimatedNotice from './AnimatedNotice';
import reverseEngineeringAssistantProfile from '../datasetProfileFiles/reverse_engineering_assistant.json';

interface RecordEntry {
  id: string;
  record: ReverseEngineeringRecord;
}

const PRUNED_CONTEXT_CHARS = 4000;
const FULL_CONTEXT_CHARS = 16000;

const trimArray = <T,>(arr: T[] | undefined, limit: number): T[] => {
  if (!Array.isArray(arr)) return [];
  return arr.slice(0, limit);
};

const buildContextForRecord = (record: ReverseEngineeringRecord, options?: { full?: boolean }): string => {
  const useFull = Boolean(options?.full);
  const limit = useFull ? FULL_CONTEXT_CHARS : PRUNED_CONTEXT_CHARS;

  const base: ReverseEngineeringRecord = useFull
    ? record
    : {
        ...record,
        static_features: {
          ...record.static_features,
          imported_functions: trimArray(record.static_features.imported_functions, 200),
          strings: trimArray(record.static_features.strings, 400),
          sections: trimArray(record.static_features.sections, 75),
          notes: trimArray(record.static_features.notes, 30),
        },
        dynamic_behavior: {
          ...record.dynamic_behavior,
          processes_spawned: trimArray(record.dynamic_behavior.processes_spawned, 120),
          registry_modifications: trimArray(record.dynamic_behavior.registry_modifications, 180),
          network_activity: trimArray(record.dynamic_behavior.network_activity, 200),
          notes: trimArray(record.dynamic_behavior.notes, 30),
        },
        ioc_list: trimArray(record.ioc_list, 400),
        attack_mapping: trimArray(record.attack_mapping, 100),
      };

  let context = JSON.stringify(base, null, 2);
  if (context.length > limit) {
    context = `${context.slice(0, limit - 3)}...`;
  }
  return context;
};

export const ReverseEngineerView: React.FC = () => {
  const [entries, setEntries] = useState<RecordEntry[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedEntryId, setSelectedEntryId] = useState<string>('');
  const [isGeneratingSample, setIsGeneratingSample] = useState(false);
  const [isGeneratingAll, setIsGeneratingAll] = useState(false);
  const [generationProgress, setGenerationProgress] = useState('');
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [generatedSamples, setGeneratedSamples] = useState<AlpacaRecord[]>([]);
  const [addToDataset, setAddToDataset] = useState(true);
  const [useFullContext, setUseFullContext] = useState(false);
  const config = useAppStore(state => state.config);
  const addCustomProfile = useAppStore(state => state.addCustomProfile);

  const addRecords = useCallback(async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    const incoming = Array.from(files);
    setIsProcessing(true);
    setError(null);

    try {
      if (incoming.length === 1) {
        const record = await reverseEngineerApi.analyzeBinary(incoming[0]);
        setEntries(prev => [
          {
            id: `${record.sample_id}-${Date.now()}`,
            record,
          },
          ...prev,
        ]);
      } else {
        const { jsonl, filename } = await reverseEngineerApi.analyzeBinaryBatch(incoming);
        const parseErrors: string[] = [];
        const parsed = jsonl
          .split('\n')
          .map(line => line.trim())
          .filter(Boolean)
          .map((line, idx) => {
            try {
              return JSON.parse(line) as ReverseEngineeringRecord;
            } catch (parseErr) {
              parseErrors.push(`Line ${idx + 1}: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`);
              return null;
            }
          })
          .filter((record): record is ReverseEngineeringRecord => record !== null && typeof record === 'object');

        const timestamp = Date.now();
        setEntries(prev => [
          ...parsed.map((record, idx) => ({
            id: `${record.sample_id}-${timestamp}-${idx}`,
            record,
          })),
          ...prev,
        ]);

        if (parseErrors.length) {
          setError(`Some records could not be parsed:\n${parseErrors.join('\n')}`);
        }

        const blob = new Blob([jsonl], { type: 'application/jsonl' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }

    setIsProcessing(false);
  }, []);

  const handleSelect = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      await addRecords(event.target.files);
      event.target.value = '';
    },
    [addRecords],
  );

  const handleDrop = useCallback(
    async (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      setDragActive(false);
      await addRecords(event.dataTransfer.files);
    },
    [addRecords],
  );

  const removeEntry = useCallback((id: string) => {
    setEntries(prev => prev.filter(entry => entry.id !== id));
  }, []);

  const downloadJsonl = useCallback(() => {
    if (!entries.length) return;
    const blob = new Blob([entries.map(entry => JSON.stringify(entry.record)).join('\n')], { type: 'application/jsonl' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `reverse_engineering_corpus_${Date.now()}.jsonl`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [entries]);

  const totalSizeMb = useMemo(
    () => entries.reduce((sum, entry) => sum + entry.record.file_metadata.filesize_bytes, 0) / (1024 * 1024),
    [entries],
  );

  const uploadInputId = 'reverse-engineer-file-input';
  const reverseProfile = reverseEngineeringAssistantProfile as DatasetProfile;

  useEffect(() => {
    addCustomProfile(reverseProfile);
  }, [addCustomProfile, reverseProfile]);

  useEffect(() => {
    if (!selectedEntryId && entries.length) {
      setSelectedEntryId(entries[0].id);
    }
  }, [entries, selectedEntryId]);

  const generateSampleFromSelection = useCallback(async () => {
    const target = entries.find(entry => entry.id === selectedEntryId);
    if (!target) {
      setGenerationError('Select an analysed JSONL record to use as context.');
      return;
    }

    setIsGeneratingSample(true);
    setGenerationError(null);

    try {
      const context = buildContextForRecord(target.record, { full: useFullContext });
      const sampleData = await api.generateSyntheticSample(context, config, reverseProfile);
      const record: AlpacaRecord = {
        id: generateId(),
        ...sampleData,
        timestamp: Date.now(),
        context,
        profileId: reverseProfile.id,
      };

      if (addToDataset) {
        useAppStore.setState(state => {
          state.dataset.unshift(record);
        });
      }

      setGeneratedSamples(prev => [record, ...prev].slice(0, 5));
    } catch (err) {
      setGenerationError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsGeneratingSample(false);
    }
  }, [addToDataset, config, entries, reverseProfile, selectedEntryId]);

  const generateSamplesForAll = useCallback(async () => {
    if (!entries.length) {
      setGenerationError('Upload binaries and select at least one record before generating.');
      return;
    }
    setIsGeneratingAll(true);
    setGenerationError(null);
    setGenerationProgress('');

    const produced: AlpacaRecord[] = [];
    let failures: string[] = [];

    for (let idx = 0; idx < entries.length; idx++) {
      const entry = entries[idx];
      setGenerationProgress(`Generating ${idx + 1}/${entries.length}…`);
      try {
        const context = buildContextForRecord(entry.record, { full: useFullContext });
        const sampleData = await api.generateSyntheticSample(context, config, reverseProfile);
        const record: AlpacaRecord = {
          id: generateId(),
          ...sampleData,
          timestamp: Date.now(),
          context,
          profileId: reverseProfile.id,
        };
        produced.push(record);
        if (addToDataset) {
          useAppStore.setState(state => {
            state.dataset.unshift(record);
          });
        }
      } catch (err) {
        failures.push(`${entry.record.file_metadata.filename}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (produced.length) {
      setGeneratedSamples(prev => [...produced, ...prev].slice(0, 10));
    }
    if (failures.length) {
      setGenerationError(failures.join('\n'));
    }

    setGenerationProgress('');
    setIsGeneratingAll(false);
  }, [addToDataset, config, entries, reverseProfile]);

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-4xl font-bold mb-2">Reverse Engineer Corpus Builder</h1>
        <p className="text-gray-400 max-w-3xl">
          Upload binary artifacts (PE, DLL, SYS, SO, ELF, etc.) to generate enriched JSON records with static and heuristic behavioural
          information. Analysis runs locally on your server using <code className="text-indigo-300">pe-library</code> and string heuristics.
        </p>
        {error && (
        <AnimatedNotice kind="error" className="mt-3">
          {error}
        </AnimatedNotice>
      )}
      </header>

      <section className="bg-gray-900 border border-gray-700 rounded-xl p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-semibold text-white">Upload Binary Samples</h2>
            <p className="text-gray-400 text-sm">Files are processed on your local reverse-engineering backend.</p>
          </div>
          <label
            htmlFor={uploadInputId}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md text-sm font-semibold cursor-pointer transition-colors"
          >
            {isProcessing ? 'Processing…' : 'Select Files'}
          </label>
          <input
            id={uploadInputId}
            name="binarySamples"
            type="file"
            multiple
            accept=".exe,.dll,.sys,.bin,.so,.elf,.dylib"
            className="hidden"
            onChange={handleSelect}
          />
        </div>

        <div
          onDragEnter={event => {
            event.preventDefault();
            event.stopPropagation();
            setDragActive(true);
          }}
          onDragOver={event => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onDragLeave={event => {
            event.preventDefault();
            event.stopPropagation();
            setDragActive(false);
          }}
          onDrop={handleDrop}
          className={`border border-dashed rounded-lg p-6 text-center transition-colors ${
            dragActive ? 'border-indigo-500 bg-gray-800/60 text-indigo-200' : 'border-gray-600 text-gray-400'
          }`}
        >
          <p className="text-sm">Drag &amp; drop binaries to analyse, or click “Select Files”.</p>
        </div>

        {entries.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
          <p className="text-sm text-gray-300">
            {entries.length} sample{entries.length === 1 ? '' : 's'} analysed · {totalSizeMb.toFixed(1)} MB total
          </p>
          <button
            onClick={downloadJsonl}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md text-sm font-semibold transition-colors"
              >
                Download JSONL
              </button>
            </div>
            <div className="space-y-3">
              {entries.map(entry => (
                <article key={entry.id} className="bg-gray-800/60 border border-gray-700 rounded-lg p-4 space-y-3">
                  <header className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{entry.record.file_metadata.filename}</p>
                      <p className="text-xs text-gray-400 truncate">
                        SHA256: <span className="font-mono">{entry.record.file_metadata.sha256}</span>
                      </p>
                      <p className="text-xs text-gray-500">
                        {(entry.record.file_metadata.filesize_bytes / (1024 * 1024)).toFixed(2)} MB · {entry.record.file_metadata.file_type}
                      </p>
                    </div>
                    <button
                      onClick={() => removeEntry(entry.id)}
                      className="px-3 py-1 text-xs text-gray-300 hover:text-red-300 border border-gray-600 hover:border-red-400 rounded-md"
                    >
                      Remove
                    </button>
                  </header>

                  <div className="text-sm text-gray-200">
                    <p className="font-semibold text-indigo-200">Summary</p>
                    <p className="text-gray-300 text-xs leading-relaxed mt-1">{entry.record.summary}</p>
                  </div>

                  {entry.record.attack_mapping.length > 0 && (
                    <div className="text-xs text-gray-300">
                      <p className="font-semibold text-indigo-200">ATT&amp;CK Techniques</p>
                      <ul className="mt-1 space-y-1">
                        {entry.record.attack_mapping.map(tag => (
                          <li key={tag.technique_id} className="flex items-center justify-between bg-gray-900/60 border border-gray-700 rounded px-2 py-1">
                            <span>{tag.technique_name}</span>
                            <span className="text-gray-400 font-mono">{tag.technique_id}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="grid gap-3 md:grid-cols-2">
                    <section className="text-xs text-gray-300 space-y-1">
                      <p className="font-semibold text-indigo-200">Imported Functions</p>
                      <div className="bg-gray-900/60 border border-gray-700 rounded-md max-h-32 overflow-y-auto p-2 space-y-1">
                        {(entry.record.static_features.imported_functions || []).slice(0, 50).map(func => (
                          <p key={func} className="font-mono text-gray-200">
                            {func}
                          </p>
                        ))}
                      </div>
                    </section>
                    <section className="text-xs text-gray-300 space-y-1">
                      <p className="font-semibold text-indigo-200">Sections &amp; Entropy</p>
                      <div className="bg-gray-900/60 border border-gray-700 rounded-md max-h-32 overflow-y-auto p-2 space-y-1">
                        {(entry.record.static_features.sections || []).map(section => (
                          <p key={section.name} className="flex items-center justify-between gap-4">
                            <span>{section.name}</span>
                            <span className="font-mono text-gray-200">{section.entropy.toFixed(3)}</span>
                          </p>
                        ))}
                      </div>
                    </section>
                  </div>

                  {entry.record.dynamic_behavior.network_activity && entry.record.dynamic_behavior.network_activity.length > 0 && (
                    <section className="text-xs text-gray-300 space-y-1">
                      <p className="font-semibold text-indigo-200">Network Activity (heuristic)</p>
                      <div className="bg-gray-900/60 border border-gray-700 rounded-md max-h-32 overflow-y-auto p-2 space-y-1">
                        {entry.record.dynamic_behavior.network_activity.slice(0, 40).map((activity, index) => (
                          <p key={index} className="font-mono text-gray-200 truncate">
                            {activity.destination_ip || activity.destination_host || activity.behavior || JSON.stringify(activity)}
                          </p>
                        ))}
                      </div>
                    </section>
                  )}

                  {entry.record.ioc_list.length > 0 && (
                    <section className="text-xs text-gray-300 space-y-1">
                      <p className="font-semibold text-indigo-200">Indicators of Compromise</p>
                      <div className="bg-gray-900/60 border border-gray-700 rounded-md max-h-32 overflow-y-auto p-2 space-y-1">
                        {entry.record.ioc_list.slice(0, 80).map(ioc => (
                          <p key={ioc} className="font-mono text-gray-200 truncate">
                            {ioc}
                          </p>
                        ))}
                      </div>
                    </section>
                  )}

                  <section className="text-xs text-gray-300 space-y-1">
                    <p className="font-semibold text-indigo-200">Mitigation Recommendations</p>
                    <p className="text-gray-200 leading-relaxed">{entry.record.mitigation_recommendations}</p>
                  </section>
                </article>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="bg-gray-900 border border-gray-700 rounded-xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-white">Generate RE Assistant Samples</h2>
            <p className="text-sm text-gray-400">
              Uses the <span className="font-mono text-indigo-200">{reverseProfile.name}</span> profile to synthesize training samples from the
              analysed JSONL.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs text-gray-400">Add to Dataset</label>
            <input
              type="checkbox"
              className="h-4 w-4 accent-indigo-500"
              checked={addToDataset}
              onChange={e => setAddToDataset(e.target.checked)}
            />
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2">
            <label className="text-xs text-gray-300 font-semibold">Context JSONL</label>
            <select
              className="w-full bg-gray-800 border border-gray-700 rounded-md text-sm text-gray-100 px-3 py-2"
              value={selectedEntryId}
              onChange={e => setSelectedEntryId(e.target.value)}
              disabled={!entries.length}
            >
              {entries.length === 0 && <option value="">Upload binaries to enable generation</option>}
              {entries.map(entry => (
                <option key={entry.id} value={entry.id}>
                  {entry.record.file_metadata.filename} · {entry.record.file_metadata.file_type}
                </option>
              ))}
            </select>
            <p className="text-xs text-gray-500">
              We send the selected JSONL record as <code className="text-indigo-200">context</code> into the profile prompt to produce a single
              Alpaca record.
            </p>
          </div>

          <div className="flex md:items-end">
            <button
              onClick={generateSampleFromSelection}
              disabled={isGeneratingSample || isGeneratingAll || !entries.length}
              className="w-full md:w-auto px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-700 text-white rounded-md text-sm font-semibold transition-colors"
            >
              {isGeneratingSample ? 'Generating…' : 'Generate Sample'}
            </button>
          </div>
        </div>

        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-center gap-3">
            <label className="text-xs text-gray-300 font-semibold flex items-center gap-2">
              <input
                type="checkbox"
                className="h-4 w-4 accent-indigo-500"
                checked={useFullContext}
                onChange={e => setUseFullContext(e.target.checked)}
              />
              Send full JSONL (up to {FULL_CONTEXT_CHARS.toLocaleString()} chars). Disable to prune to {PRUNED_CONTEXT_CHARS.toLocaleString()} chars.
            </label>
          </div>
          <div className="text-xs text-gray-500">
            Full context preserves rare indicators but may exceed some models’ context limits. Pruned mode keeps high-signal fields first.
          </div>
        </div>

        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="text-sm text-gray-400">
            {generationProgress ? generationProgress : 'Generate one sample per analysed JSONL.'}
          </div>
          <button
            onClick={generateSamplesForAll}
            disabled={isGeneratingSample || isGeneratingAll || !entries.length}
            className="w-full md:w-auto px-4 py-2 bg-indigo-500 hover:bg-indigo-600 disabled:bg-gray-700 text-white rounded-md text-sm font-semibold transition-colors"
          >
            {isGeneratingAll ? 'Generating All…' : `Generate ${entries.length || ''} Sample${entries.length === 1 ? '' : 's'}`}
          </button>
        </div>

        {generationError && (
          <AnimatedNotice kind="error">
            {generationError}
          </AnimatedNotice>
        )}

        {generatedSamples.length > 0 && (
          <div className="space-y-3">
            <p className="text-sm text-gray-300">Recent samples (newest first)</p>
            {generatedSamples.map(sample => (
              <article key={sample.id} className="bg-gray-800/60 border border-gray-700 rounded-lg p-4 space-y-2">
                <div className="flex flex-wrap items-center gap-3 justify-between">
                  <span className="text-xs font-semibold text-indigo-200">{reverseProfile.name}</span>
                  <span className="text-[11px] text-gray-400 font-mono">{sample.metadata?.domain || 'analysis'}</span>
                </div>
                <div className="space-y-1">
                  <p className="text-xs text-gray-400">Instruction</p>
                  <p className="text-sm text-gray-100">{sample.instruction}</p>
                </div>
                {sample.input && (
                  <div className="space-y-1">
                    <p className="text-xs text-gray-400">Input</p>
                    <pre className="bg-gray-900 border border-gray-700 rounded-md p-2 text-[11px] text-gray-200 overflow-x-auto whitespace-pre-wrap">
                      {sample.input}
                    </pre>
                  </div>
                )}
                <div className="space-y-1">
                  <p className="text-xs text-gray-400">Output</p>
                  <pre className="bg-gray-900 border border-gray-700 rounded-md p-2 text-[11px] text-gray-200 overflow-x-auto whitespace-pre-wrap">
                    {sample.output}
                  </pre>
                </div>
                {sample.metadata && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="bg-gray-900/60 border border-gray-700 rounded-md p-2 text-[11px] text-gray-200">
                      <p className="text-gray-400">Reasoning</p>
                      <p className="whitespace-pre-wrap">{String(sample.metadata.reasoning || '').trim() || '—'}</p>
                    </div>
                    <div className="bg-gray-900/60 border border-gray-700 rounded-md p-2 text-[11px] text-gray-200 space-y-1">
                      <p className="text-gray-400">Metadata</p>
                      <p><span className="text-gray-400">Domain:</span> {sample.metadata.domain || '—'}</p>
                      <p><span className="text-gray-400">Strategy:</span> {sample.metadata.strategy || '—'}</p>
                      <p><span className="text-gray-400">Complexity:</span> {sample.metadata.complexity || '—'}</p>
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="bg-gray-900 border border-gray-700 rounded-xl p-6 space-y-4">
        <h2 className="text-xl font-semibold text-white">Automated Corpus Generation</h2>
        <p className="text-sm text-gray-400">
          Prefer to batch process from the command line? Run the bundled TypeScript utility which uses the same analysis engine as
          this interface:
        </p>
        <pre className="bg-gray-800 border border-gray-700 rounded-md p-3 text-xs text-gray-200 overflow-x-auto">
{`npm install --save-dev fs-extra fast-glob commander file-type
npx ts-node scripts/build_corpus.ts --peDir ./binaries --reportDir ./reports --out corpus.jsonl`}
        </pre>
        <p className="text-xs text-gray-500">
          Optionally provide a directory of sandbox JSON reports (Cuckoo/CAPE style) to enrich behavioural fields. Without reports, the
          tool derives behaviour from static heuristics and imported functions.
        </p>
      </section>
    </div>
  );
};
