import React, { useMemo } from 'react';
import { DATASET_PROFILE_LIST, getDatasetProfile } from '../data/datasetProfiles';
import { useAppStore } from '../store/useAppStore';
import { PlusIcon } from './Icons';
import AnimatedNotice from './AnimatedNotice';
import { AugmentationStrategy, AugmentationConfig, AugmentationResult } from '../types';
import { augmentTexts } from '../services/api';

const badgeColors = [
    'bg-indigo-500/20 text-indigo-300 border-indigo-400/40',
    'bg-emerald-500/20 text-emerald-300 border-emerald-400/40',
    'bg-amber-500/20 text-amber-300 border-amber-400/40',
    'bg-sky-500/20 text-sky-300 border-sky-400/40',
    'bg-rose-500/20 text-rose-300 border-rose-400/40',
];

type AugmentationQueueItem = {
  id: string;
  text: string;
  config: AugmentationConfig;
  status: 'queued' | 'in_progress' | 'completed';
};

export const GenerateView: React.FC = () => {
    const datasetProfileId = useAppStore(state => state.datasetProfileId);
    const setDatasetProfile = useAppStore(state => state.setDatasetProfile);
    const generationStatus = useAppStore(state => state.generationStatus);
    const startGeneration = useAppStore(state => state.startGeneration);
    const pauseGeneration = useAppStore(state => state.pauseGeneration);
    const resumeGeneration = useAppStore(state => state.resumeGeneration);
    const stopGeneration = useAppStore(state => state.stopGeneration);
    const config = useAppStore(state => state.config);
    const hasEmbeddings = useAppStore(state => state.embeddings.length > 0);
    const customProfiles = useAppStore(state => state.customProfiles);
    const generateNegativeSamples = useAppStore(state => state.generateNegativeSamples);
    const generateConversations = useAppStore(state => state.generateConversations);
    const [persona, setPersona] = React.useState('');

    // duplicate augmentation UI state removed

    // augmentation: powered by AppStore; queue lives in AppStore
    const enqueueAugmentationTaskStore = useAppStore(state => state.enqueueAugmentationTask);
    const augmentationQueueLength = useAppStore(state => state.augmentationQueue.length);
    const augmentationResultsFromStore = useAppStore(state => state.augmentationResults);
    
    // Derived UI values
    const [augmentationConfig, setAugmentationConfig] = React.useState<AugmentationConfig>({ strategy: 'paraphrase', variations: 1 });
    const [augmentationInput, setAugmentationInput] = React.useState<string>('');
    const augmentationQueueSummary = augmentationQueueLength > 0
      ? `${augmentationQueueLength} item${augmentationQueueLength === 1 ? '' : 's'} in queue`
      : 'No augmentation tasks queued';
    
    // UI queue processing moved to AppStore; this component now delegates augmentation work
    // to a background task managed by the store.

    const activeProfile = getDatasetProfile(datasetProfileId);
    const isRunning = generationStatus.state === 'running';
    const isPaused = generationStatus.state === 'paused';
    const isIdle = generationStatus.state === 'idle' || generationStatus.state === 'completed';

    const availableProfiles = useMemo(() => {
        const seen = new Set<string>();
        return [...DATASET_PROFILE_LIST, ...customProfiles].filter(profile => {
            if (!profile?.id || seen.has(profile.id)) return false;
            seen.add(profile.id);
            return true;
        });
    }, [customProfiles]);

    // enqueue augmentation task (UI only)
    const enqueueAugmentationTask = async (text: string, config: AugmentationConfig, profileId?: string) => {
        if (!text?.trim()) return null;
        return enqueueAugmentationTaskStore(text, config, profileId);
    };

    const handleStart = () => {
        if (!hasEmbeddings) {
            console.warn('No embeddings available. Process documents first.');
            return;
        }
        if (activeProfile.recordType === 'conversation') {
            generateConversations(1); // Generate one conversation at a time
        } else {
            startGeneration(persona);
        }
    };

    // Lightweight summary line for augmentation queue

    return (
        <div className="space-y-10">
            <header>
                <h1 className="text-4xl font-bold mb-2">Generate Synthetic Data</h1>
                <p className="text-gray-400 max-w-3xl">
                    Choose the dataset template that best matches your downstream fine-tuning goals.
                    The generation pipeline, judge prompts, and evaluation labels adjust automatically.
                </p>
            </header>

            <section>
                <h2 className="text-2xl font-semibold text-white mb-4">Dataset Templates</h2>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {availableProfiles.map((profile, index) => {
                        const isActive = profile.id === datasetProfileId;
                        const badgeStyle = badgeColors[index % badgeColors.length];
                        const isCustom = customProfiles.some(item => item.id === profile.id);
                        return (
                            <button
                                key={profile.id}
                                type="button"
                                onClick={() => setDatasetProfile(profile.id)}
                                className={`text-left rounded-xl border transition-all duration-200 p-5 ${
                                    isActive
                                        ? 'border-indigo-500 bg-indigo-500/10 shadow-lg shadow-indigo-500/20'
                                        : 'border-gray-700 hover:border-indigo-500/60 hover:bg-gray-800'
                                }`}
                            >
                                <div className={`inline-flex items-center px-2 py-1 text-xs font-semibold rounded-full border ${badgeStyle}`}>
                                    {profile.audience}
                                </div>
                                <h3 className="text-xl font-semibold text-white mt-3">{profile.name}</h3>
                                {isCustom && (
                                    <p className="text-xs text-emerald-300 mt-1 uppercase tracking-wide">
                                        Custom Template
                                    </p>
                                )}
                                <p className="text-sm text-gray-400 mt-2">{profile.summary}</p>
                                <ul className="mt-4 space-y-1 text-xs text-gray-500">
                                    {profile.useCases.slice(0, 3).map(useCase => (
                                        <li key={useCase} className="flex items-start gap-2">
                                            <span className="mt-1 h-1.5 w-1.5 rounded-full bg-indigo-400/70" />
                                            <span>{useCase}</span>
                                        </li>
                                    ))}
                                </ul>
                                <div className="mt-4 text-xs text-gray-500">
                                    {isActive ? 'Selected' : 'Select template'}
                                </div>
                            </button>
                        );
                    })}
                </div>
            </section>

            <section className="grid gap-6 xl:grid-cols-[2fr,1fr]">
                <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 space-y-6">
                    <div>
                        <h2 className="text-2xl font-semibold text-white">{activeProfile.name}</h2>
                        <p className="text-gray-400 mt-2">{activeProfile.description}</p>
                    </div>

                    <div>
                        <h3 className="text-lg font-semibold text-indigo-300 mb-2">Record Structure</h3>
                        <div className="grid gap-4 sm:grid-cols-3">
                            <div className="bg-gray-800/70 border border-gray-700 rounded-lg p-4">
                                <p className="text-xs text-gray-400 uppercase">Instruction Field</p>
                                <p className="text-sm text-white font-semibold mt-1">{activeProfile.recordSchema.instructionLabel}</p>
                            </div>
                            <div className="bg-gray-800/70 border border-gray-700 rounded-lg p-4">
                                <p className="text-xs text-gray-400 uppercase">Input Field</p>
                                <p className="text-sm text-white font-semibold mt-1">{activeProfile.recordSchema.inputLabel ?? 'Optional'}</p>
                            </div>
                            <div className="bg-gray-800/70 border border-gray-700 rounded-lg p-4">
                                <p className="text-xs text-gray-400 uppercase">Output Field</p>
                                <p className="text-sm text-white font-semibold mt-1">{activeProfile.recordSchema.outputLabel}</p>
                            </div>
                        </div>
                        <div className="mt-4">
                            <h4 className="text-sm font-semibold text-gray-300 mb-2">Metadata Captured</h4>
                            <div className="grid gap-3 md:grid-cols-2">
                                {activeProfile.recordSchema.metadataFields.map(field => (
                                    <div key={field.key} className="bg-gray-800/50 border border-gray-700 rounded-lg p-3">
                                        <p className="text-sm text-white font-semibold">{field.label}</p>
                                        {field.description && <p className="text-xs text-gray-400 mt-1">{field.description}</p>}
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>

                    <div>
                        <h3 className="text-lg font-semibold text-indigo-300 mb-2">Judge Focus Areas</h3>
                        <p className="text-sm text-gray-400 mb-3">{activeProfile.judgeGuidance}</p>
                        <div className="grid gap-3 md:grid-cols-2">
                            {activeProfile.evaluationAxes.map(axis => (
                                <div key={axis.key} className="bg-gray-800/70 border border-gray-700 rounded-lg p-3">
                                    <p className="text-sm text-white font-semibold">{axis.label}</p>
                                    <p className="text-xs text-gray-400 mt-1">{axis.description}</p>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div>
                        <h3 className="text-lg font-semibold text-indigo-300 mb-2">Data Augmentation</h3>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-sm font-medium text-gray-300 mb-1">Strategy</label>
                            <select
                              className="w-full bg-gray-700 text-white border border-gray-600 rounded"
                              value={augmentationConfig?.strategy ?? 'paraphrase'}
                              onChange={e => setAugmentationConfig({ ...(augmentationConfig as any), strategy: e.target.value as AugmentationStrategy })}
                            >
                              <option value="paraphrase">Paraphrase</option>
                              <option value="synonym_replacement">Synonym Replacement</option>
                              <option value="back_translation">Back Translation</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-sm font-medium text-gray-300 mb-1">Variations</label>
                            <input
                              type="number"
                              min={1}
                              className="w-full bg-gray-700 text-white border border-gray-600 rounded"
                              value={(augmentationConfig as any)?.variations ?? 1}
                              onChange={e => setAugmentationConfig({ ...(augmentationConfig as any), variations: Number(e.target.value) })}
                            />
                          </div>
                        </div>
                        <div className="mt-2">
                          <label className="block text-sm font-medium text-gray-300 mb-1">Text to augment</label>
                          <textarea
                            className="w-full h-20 bg-gray-700 text-white border border-gray-600 rounded"
                            placeholder="Enter text to augment"
                            value={augmentationInput}
                            onChange={e => setAugmentationInput(e.target.value)}
                          />
                        </div>
                        <button
                            className="w-full mt-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-md"
                            onClick={() => {
                              if (!augmentationInput.trim()) return;
                              enqueueAugmentationTaskStore(augmentationInput, augmentationConfig, datasetProfileId);
                            }}
                        >
                            Queue Augmentation
                        </button>
                        <p className="text-xs text-gray-400 mt-1">{augmentationQueueLength > 0 ? `${augmentationQueueLength} item${augmentationQueueLength===1?'':'s'} in queue` : 'No augmentation tasks queued'}</p>
                        {augmentationResultsFromStore && augmentationResultsFromStore.length > 0 && (
                          <div className="mt-4 p-3 border border-gray-700 rounded-md bg-gray-800/50">
                            <div className="text-sm font-semibold text-indigo-300 mb-2">Augmentation Results</div>
                            <ul className="text-xs text-gray-200 space-y-1">
                              {augmentationResultsFromStore.map((r: AugmentationResult, idx: number) => (
                                <li key={idx} className="border-b border-gray-700 pb-1">
                                  <div className="font-semibold">{r.originalText}</div>
                                  <div className="mt-1 text-gray-400">{(r.augmentedTexts ?? []).slice(0, 3).join(' | ')}</div>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>

                    {/* Helper notes */}
                    <div className="space-y-2 mt-2">
                          {!hasEmbeddings && (
                            <AnimatedNotice kind="warning" className="text-xs">
                              Process uploads or scraped content first to generate embeddings.
                            </AnimatedNotice>
                          )}
                          {hasEmbeddings && (
                            <AnimatedNotice kind="success" className="text-xs">
                              Augmentation tasks are kept in-memory for UI validation. This demonstration runs augmentation via the UI-only queue.
                            </AnimatedNotice>
                          )}
                    </div>
                </div>

                    <aside className="space-y-4">
                    <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 space-y-4">
                        <h3 className="text-lg font-semibold text-white">Generation Controls</h3>
                        <p className="text-xs text-gray-400">
                            Auto-scaling targets up to {config.numSamplesPerFile} samples per file with {config.teacherModel.name}, adjusting based on chunk volume.
                            Ensure embeddings exist before starting a run.
                        </p>
                        <div className="space-y-2">
                            <div className="grid grid-cols-2 gap-2">
                                <button
                                    onClick={handleStart}
                                    disabled={!hasEmbeddings || isRunning || generationStatus.state === 'stopping'}
                                    className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    <PlusIcon className="w-5 h-5" />
                                    {isIdle ? 'Start Generation' : 'Queue More Samples'}
                                </button>
                              </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                              <button
                                  onClick={pauseGeneration}
                                  disabled={!isRunning}
                                  className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-100 rounded-md transition-colors disabled:opacity-50"
                              >
                                  Pause
                              </button>
                              <button
                                  onClick={resumeGeneration}
                                  disabled={!isPaused}
                                  className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-100 rounded-md transition-colors disabled:opacity-50"
                              >
                                  Resume
                              </button>
                          </div>
                          <button
                              onClick={stopGeneration}
                              disabled={isIdle}
                              className="w-full px-4 py-2 bg-red-600/80 hover:bg-red-600 text-white rounded-md transition-colors disabled:opacity-50"
                          >
                              Stop
                          </button>

                      </div>
                      </aside>
            </section>
        </div>
    );
};
