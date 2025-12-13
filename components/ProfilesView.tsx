import React, { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import { DatasetProfile } from '../types';
import { PlusIcon, TrashIcon, UploadIcon } from './Icons';
import AnimatedNotice from './AnimatedNotice';
import { DATASET_PROFILE_LIST } from '../data/datasetProfiles';

interface StatusMessage {
    type: 'success' | 'error';
    message: string;
}

const defaultMetadataJson = `[
  { "key": "domain", "label": "Domain", "description": "Topical focus for this sample." },
  { "key": "difficulty", "label": "Difficulty", "description": "easy | moderate | advanced" }
]`;

const defaultEvaluationJson = `[
  {
    "key": "accuracy",
    "label": "Accuracy",
    "description": "Does the answer align with the source?",
    "guidanceTemplate": "Improve accuracy (score {score}). Reference the source material."
  },
  {
    "key": "completeness",
    "label": "Completeness",
    "description": "Does the response cover the whole instruction?",
    "guidanceTemplate": "Improve completeness (score {score}). Cover every critical step."
  },
  {
    "key": "clarity",
    "label": "Clarity",
    "description": "Is the writing concise and easy to follow?",
    "guidanceTemplate": "Increase clarity (score {score}). Use precise, concise language."
  },
  {
    "key": "overall",
    "label": "Overall Quality",
    "description": "Holistic rating of the response.",
    "guidanceTemplate": "Raise overall quality (score {score}) by balancing accuracy and clarity."
  }
]`;

const initialBuilderState = {
    id: '',
    name: '',
    summary: '',
    description: '',
    audience: '',
    useCases: '',
    topics: '',
    instructionLabel: 'Instruction',
    inputLabel: 'Input',
    outputLabel: 'Response',
    metadataJson: defaultMetadataJson,
    evaluationJson: defaultEvaluationJson,
    generationPrompt: '',
    groundTruthPrompt: '',
    judgeGuidance: '',
};

const sanitizeId = (value: string, fallbackName: string) => {
    const source = value.trim() || fallbackName.trim();
    return source
        .toLowerCase()
        .replace(/[^\w\s-]/g, '')
        .replace(/\s+/g, '_')
        .slice(0, 60);
};

const ProfilesView: React.FC = () => {
    const customProfiles = useAppStore(state => state.customProfiles);
    const addCustomProfile = useAppStore(state => state.addCustomProfile);
    const removeCustomProfile = useAppStore(state => state.removeCustomProfile);

    const allTemplates = useMemo(() => {
        const seen = new Set<string>();
        return [...DATASET_PROFILE_LIST, ...customProfiles].filter(profile => {
            if (!profile?.id || seen.has(profile.id)) return false;
            seen.add(profile.id);
            return true;
        });
    }, [customProfiles]);

    const [builder, setBuilder] = useState(initialBuilderState);
    const [builderStatus, setBuilderStatus] = useState<StatusMessage | null>(null);
    const [uploadStatus, setUploadStatus] = useState<StatusMessage | null>(null);
    const [isImporting, setIsImporting] = useState(false);
    const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
    const templateUploadInputId = 'profile-template-upload';
    const builderFieldIds = {
        name: 'profile-builder-name',
        customId: 'profile-builder-custom-id',
        audience: 'profile-builder-audience',
        useCases: 'profile-builder-use-cases',
        topics: 'profile-builder-topics',
        instructionLabel: 'profile-builder-instruction-label',
        outputLabel: 'profile-builder-output-label',
        inputLabel: 'profile-builder-input-label',
        summary: 'profile-builder-summary',
        description: 'profile-builder-description',
        metadataJson: 'profile-builder-metadata-json',
        evaluationJson: 'profile-builder-eval-json',
        generationPrompt: 'profile-builder-generation-prompt',
        groundTruthPrompt: 'profile-builder-ground-truth',
        judgeGuidance: 'profile-builder-judge-guidance',
    } as const;

    useEffect(() => {
        if (!selectedTemplateId && allTemplates.length > 0) {
            setSelectedTemplateId(allTemplates[0].id);
        }
    }, [allTemplates, selectedTemplateId]);

    const resetBuilder = () => {
        setBuilder(initialBuilderState);
    };

    const hydrateBuilderFromProfile = (profile: DatasetProfile) => {
        try {
            setBuilder({
                id: profile.id,
                name: profile.name,
                summary: profile.summary,
                description: profile.description,
                audience: profile.audience,
                useCases: (profile.useCases || []).join('\n'),
                topics: (profile.topics || []).join('\n'),
                instructionLabel: profile.recordSchema.instructionLabel,
                inputLabel: profile.recordSchema.inputLabel ?? '',
                outputLabel: profile.recordSchema.outputLabel,
                metadataJson: JSON.stringify(profile.recordSchema.metadataFields ?? [], null, 2),
                evaluationJson: JSON.stringify(profile.evaluationAxes ?? [], null, 2),
                generationPrompt: profile.generationPrompt,
                groundTruthPrompt: profile.groundTruthPrompt,
                judgeGuidance: profile.judgeGuidance,
            });
            setBuilderStatus({
                type: 'success',
                message: `Loaded template "${profile.name}" into the builder. Edit and save to update.`,
            });
        } catch (error) {
            setBuilderStatus({
                type: 'error',
                message: error instanceof Error ? error.message : 'Unable to load template.',
            });
        }
    };

    const parseJsonField = <T,>(value: string, fallback: T): T => {
        if (!value.trim()) {
            return fallback;
        }
        try {
            const parsed = JSON.parse(value);
            return parsed;
        } catch (error) {
            throw new Error('Invalid JSON format.');
        }
    };

    const normalizeUseCases = (value: string): string[] => {
        return value
            .split(/\n|,/)
            .map(item => item.trim())
            .filter(Boolean);
    };

    const validateProfile = (profile: Partial<DatasetProfile>): profile is DatasetProfile => {
        return Boolean(
            profile &&
            profile.id &&
            profile.name &&
            profile.summary &&
            profile.description &&
            profile.audience &&
            profile.useCases &&
            Array.isArray(profile.useCases) &&
            profile.useCases.length > 0 &&
            profile.recordSchema &&
            profile.recordSchema.instructionLabel &&
            profile.recordSchema.outputLabel &&
            typeof profile.generationPrompt === 'string' &&
            profile.generationPrompt.trim().length > 0 &&
            typeof profile.groundTruthPrompt === 'string' &&
            profile.groundTruthPrompt.trim().length > 0 &&
            typeof profile.judgeGuidance === 'string' &&
            profile.judgeGuidance.trim().length > 0 &&
            Array.isArray(profile.evaluationAxes) &&
            profile.evaluationAxes.length > 0
        );
    };

    const handleBuilderChange = (field: keyof typeof builder, value: string) => {
        setBuilder(prev => ({ ...prev, [field]: value }));
    };

    const handleBuilderSubmit = (event: React.FormEvent) => {
        event.preventDefault();
        setBuilderStatus(null);

        try {
            const id = sanitizeId(builder.id, builder.name);
            if (!id) throw new Error('Provide either an ID or a name to derive the ID.');
            const useCases = normalizeUseCases(builder.useCases);
            if (useCases.length === 0) throw new Error('Enter at least one use case.');
            const topics = normalizeUseCases(builder.topics);

            const metadataFields = parseJsonField(builder.metadataJson, []);
            const evaluationAxes = parseJsonField(builder.evaluationJson, []);

            const newProfile: DatasetProfile = {
                id,
                name: builder.name.trim(),
                summary: builder.summary.trim(),
                description: builder.description.trim(),
                audience: builder.audience.trim(),
                useCases,
                topics: topics.length > 0 ? topics : undefined,
                recordType: 'alpaca',
                recordSchema: {
                    instructionLabel: builder.instructionLabel.trim() || 'Instruction',
                    inputLabel: builder.inputLabel.trim() || undefined,
                    outputLabel: builder.outputLabel.trim() || 'Response',
                    metadataFields: Array.isArray(metadataFields) ? metadataFields : [],
                },
                generationPrompt: builder.generationPrompt.trim(),
                groundTruthPrompt: builder.groundTruthPrompt.trim(),
                judgeGuidance: builder.judgeGuidance.trim(),
                evaluationAxes: Array.isArray(evaluationAxes) ? evaluationAxes : [],
            };

            if (!validateProfile(newProfile)) {
                throw new Error('One or more required fields are missing.');
            }

            addCustomProfile(newProfile);
            setBuilderStatus({ type: 'success', message: `Saved ${newProfile.name} as a custom profile.` });
            resetBuilder();
        } catch (error) {
            setBuilderStatus({
                type: 'error',
                message: error instanceof Error ? error.message : 'Unable to create profile.',
            });
        }
    };

    const handleUploadTemplates = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        setUploadStatus(null);
        setIsImporting(true);

        try {
            const text = await file.text();
            const parsed = JSON.parse(text);
            const profiles: DatasetProfile[] = Array.isArray(parsed) ? parsed : [parsed];

            let importedCount = 0;
            profiles.forEach(profile => {
                if (validateProfile(profile)) {
                    addCustomProfile(profile);
                    importedCount += 1;
                }
            });

            if (importedCount === 0) {
                throw new Error('No valid dataset profiles were found in the uploaded file.');
            }

            setUploadStatus({ type: 'success', message: `Imported ${importedCount} profile${importedCount === 1 ? '' : 's'}.` });
        } catch (error) {
            setUploadStatus({
                type: 'error',
                message: error instanceof Error ? error.message : 'Failed to parse template file.',
            });
        } finally {
            setIsImporting(false);
            event.target.value = '';
        }
    };

    const handleRemoveProfile = (id: string, name: string) => {
        const confirmed = window.confirm(`Remove custom profile "${name}"?`);
        if (!confirmed) return;
        removeCustomProfile(id);
    };

    return (
        <div className="space-y-10">
            <header>
                <h1 className="text-4xl font-bold mb-2">Profile Studio</h1>
                <p className="text-gray-400 max-w-3xl">
                    Import or craft dataset templates tailored to your organization. Custom profiles become available in the Generate tab immediately.
                </p>
            </header>

            <section className="grid gap-6 lg:grid-cols-2">
                <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 space-y-4">
                    <h2 className="text-2xl font-semibold text-white flex items-center gap-2">
                        <UploadIcon className="w-5 h-5" />
                        Upload Template
                    </h2>
                    <p className="text-sm text-gray-400">
                        Upload a JSON file containing a dataset profile (or an array of profiles). The structure should match the format used in <code>data/datasetProfiles.ts</code>.
                    </p>
                    <label
                        htmlFor={templateUploadInputId}
                        className="inline-flex items-center gap-2 px-4 py-2 bg-gray-800 hover:bg-gray-700 text-white rounded-md cursor-pointer w-fit"
                    >
                        <UploadIcon className="w-4 h-4" />
                        {isImporting ? 'Importing…' : 'Choose JSON File'}
                    </label>
                    <input
                        id={templateUploadInputId}
                        name="profileTemplates"
                        type="file"
                        accept="application/json"
                        className="hidden"
                        onChange={handleUploadTemplates}
                        disabled={isImporting}
                    />
                    {uploadStatus && (
                        <AnimatedNotice kind={uploadStatus.type === 'success' ? 'success' : 'error'}>
                            {uploadStatus.message}
                        </AnimatedNotice>
                    )}
                </div>

                <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 space-y-4">
                    <h3 className="text-lg font-semibold text-white">Current Template Chosen</h3>
                    <p className="text-sm text-gray-400">Load any template (built-in or custom) into the builder to edit and save.</p>
                    <div className="grid gap-3 md:grid-cols-[2fr,1fr] items-end">
                        <div className="space-y-2">
                            <label htmlFor="current-template-select" className="text-xs uppercase tracking-wide text-gray-400">Template</label>
                            <select
                                id="current-template-select"
                                value={selectedTemplateId}
                                onChange={e => setSelectedTemplateId(e.target.value)}
                                className="w-full bg-gray-800 border border-gray-700 rounded-md px-3 py-2 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            >
                                {allTemplates.map(template => (
                                    <option key={template.id} value={template.id}>
                                        {template.name} ({template.id})
                                    </option>
                                ))}
                            </select>
                            <p className="text-xs text-gray-500">Editing a built-in will save it as a custom profile with the same ID.</p>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                const profile = allTemplates.find(t => t.id === selectedTemplateId);
                                if (!profile) {
                                    setBuilderStatus({ type: 'error', message: 'Select a template to load.' });
                                    return;
                                }
                                hydrateBuilderFromProfile(profile);
                            }}
                            className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                            disabled={!selectedTemplateId}
                        >
                            <PlusIcon className="w-4 h-4" />
                            Load into Builder
                        </button>
                    </div>
                </div>

                <div className="bg-gray-900 border border-gray-700 rounded-xl p-6 space-y-4">
                    <h2 className="text-2xl font-semibold text-white flex items-center gap-2">
                        <PlusIcon className="w-5 h-5" />
                        Template Builder
                    </h2>
                    <p className="text-sm text-gray-400">
                        Fill out the fields below to scaffold a new profile. Use newline- or comma-separated values for use cases. JSON text areas are provided for advanced metadata and evaluation axes.
                    </p>
                    <form className="space-y-4" onSubmit={handleBuilderSubmit}>
                        <div className="grid gap-4 md:grid-cols-2">
                            <div>
                                <label htmlFor={builderFieldIds.name} className="text-xs uppercase tracking-wide text-gray-400">Profile Name</label>
                                <input
                                    id={builderFieldIds.name}
                                    name="profileName"
                                    type="text"
                                    value={builder.name}
                                    onChange={e => handleBuilderChange('name', e.target.value)}
                                    className="w-full mt-1 rounded-md bg-gray-800 border border-gray-700 p-2 text-sm text-white"
                                    required
                                />
                            </div>
                            <div>
                                <label htmlFor={builderFieldIds.customId} className="text-xs uppercase tracking-wide text-gray-400">Custom ID (optional)</label>
                                <input
                                    id={builderFieldIds.customId}
                                    name="customProfileId"
                                    type="text"
                                    value={builder.id}
                                    onChange={e => handleBuilderChange('id', e.target.value)}
                                    className="w-full mt-1 rounded-md bg-gray-800 border border-gray-700 p-2 text-sm text-white"
                                    placeholder="auto-generated if left blank"
                                />
                            </div>
                        </div>

                        <div className="grid gap-4 md:grid-cols-2">
                            <div>
                                <label htmlFor={builderFieldIds.audience} className="text-xs uppercase tracking-wide text-gray-400">Audience</label>
                                <input
                                    id={builderFieldIds.audience}
                                    name="audience"
                                    type="text"
                                    value={builder.audience}
                                    onChange={e => handleBuilderChange('audience', e.target.value)}
                                    className="w-full mt-1 rounded-md bg-gray-800 border border-gray-700 p-2 text-sm text-white"
                                    required
                                />
                            </div>
                            <div>
                                <label htmlFor={builderFieldIds.useCases} className="text-xs uppercase tracking-wide text-gray-400">Use Cases (newline or comma separated)</label>
                                <textarea
                                    id={builderFieldIds.useCases}
                                    name="useCases"
                                    value={builder.useCases}
                                    onChange={e => handleBuilderChange('useCases', e.target.value)}
                                    className="w-full mt-1 rounded-md bg-gray-800 border border-gray-700 p-2 text-sm text-white h-20"
                                    placeholder="e.g. Threat briefings&#10;Purple-team reports"
                                    required
                                />
                            </div>
                            <div>
                                <label htmlFor={builderFieldIds.topics} className="text-xs uppercase tracking-wide text-gray-400">Topics (optional; newline or comma separated)</label>
                                <textarea
                                    id={builderFieldIds.topics}
                                    name="topics"
                                    value={builder.topics}
                                    onChange={e => handleBuilderChange('topics', e.target.value)}
                                    className="w-full mt-1 rounded-md bg-gray-800 border border-gray-700 p-2 text-sm text-white h-20"
                                    placeholder="e.g. analytics&#10;governance&#10;performance"
                                />
                            </div>
                        </div>

                        <div className="grid gap-4 md:grid-cols-2">
                            <div>
                                <label htmlFor={builderFieldIds.instructionLabel} className="text-xs uppercase tracking-wide text-gray-400">Instruction Label</label>
                                <input
                                    id={builderFieldIds.instructionLabel}
                                    name="instructionLabel"
                                    type="text"
                                    value={builder.instructionLabel}
                                    onChange={e => handleBuilderChange('instructionLabel', e.target.value)}
                                    className="w-full mt-1 rounded-md bg-gray-800 border border-gray-700 p-2 text-sm text-white"
                                />
                            </div>
                            <div>
                                <label htmlFor={builderFieldIds.outputLabel} className="text-xs uppercase tracking-wide text-gray-400">Output Label</label>
                                <input
                                    id={builderFieldIds.outputLabel}
                                    name="outputLabel"
                                    type="text"
                                    value={builder.outputLabel}
                                    onChange={e => handleBuilderChange('outputLabel', e.target.value)}
                                    className="w-full mt-1 rounded-md bg-gray-800 border border-gray-700 p-2 text-sm text-white"
                                />
                            </div>
                        </div>

                        <div className="grid gap-4 md:grid-cols-2">
                            <div>
                                <label htmlFor={builderFieldIds.inputLabel} className="text-xs uppercase tracking-wide text-gray-400">Input Label (optional)</label>
                                <input
                                    id={builderFieldIds.inputLabel}
                                    name="inputLabel"
                                    type="text"
                                    value={builder.inputLabel}
                                    onChange={e => handleBuilderChange('inputLabel', e.target.value)}
                                    className="w-full mt-1 rounded-md bg-gray-800 border border-gray-700 p-2 text-sm text-white"
                                />
                            </div>
                            <div>
                                <label htmlFor={builderFieldIds.summary} className="text-xs uppercase tracking-wide text-gray-400">Summary</label>
                                <textarea
                                    id={builderFieldIds.summary}
                                    name="summary"
                                    value={builder.summary}
                                    onChange={e => handleBuilderChange('summary', e.target.value)}
                                    className="w-full mt-1 rounded-md bg-gray-800 border border-gray-700 p-2 text-sm text-white h-16"
                                    required
                                />
                            </div>
                        </div>

                        <div>
                            <label htmlFor={builderFieldIds.description} className="text-xs uppercase tracking-wide text-gray-400">Description</label>
                            <textarea
                                id={builderFieldIds.description}
                                name="description"
                                value={builder.description}
                                onChange={e => handleBuilderChange('description', e.target.value)}
                                className="w-full mt-1 rounded-md bg-gray-800 border border-gray-700 p-2 text-sm text-white h-24"
                                required
                            />
                        </div>

                        <div className="grid gap-4 md:grid-cols-2">
                            <div>
                                <label htmlFor={builderFieldIds.metadataJson} className="text-xs uppercase tracking-wide text-gray-400">Metadata Fields (JSON)</label>
                                <textarea
                                    id={builderFieldIds.metadataJson}
                                    name="metadataJson"
                                    value={builder.metadataJson}
                                    onChange={e => handleBuilderChange('metadataJson', e.target.value)}
                                    className="w-full mt-1 rounded-md bg-gray-800 border border-gray-700 p-2 text-xs text-gray-200 h-32 font-mono"
                                />
                            </div>
                            <div>
                                <label htmlFor={builderFieldIds.evaluationJson} className="text-xs uppercase tracking-wide text-gray-400">Evaluation Axes (JSON)</label>
                                <textarea
                                    id={builderFieldIds.evaluationJson}
                                    name="evaluationJson"
                                    value={builder.evaluationJson}
                                    onChange={e => handleBuilderChange('evaluationJson', e.target.value)}
                                    className="w-full mt-1 rounded-md bg-gray-800 border border-gray-700 p-2 text-xs text-gray-200 h-32 font-mono"
                                />
                            </div>
                        </div>

                        <div>
                            <label htmlFor={builderFieldIds.generationPrompt} className="text-xs uppercase tracking-wide text-gray-400">Generation Prompt</label>
                            <textarea
                                id={builderFieldIds.generationPrompt}
                                name="generationPrompt"
                                value={builder.generationPrompt}
                                onChange={e => handleBuilderChange('generationPrompt', e.target.value)}
                                className="w-full mt-1 rounded-md bg-gray-800 border border-gray-700 p-2 text-sm text-white h-32 font-mono"
                                placeholder="Template used to craft synthetic samples."
                                required
                            />
                        </div>

                        <div className="grid gap-4 md:grid-cols-2">
                            <div>
                                <label htmlFor={builderFieldIds.groundTruthPrompt} className="text-xs uppercase tracking-wide text-gray-400">Ground Truth Prompt</label>
                                <textarea
                                    id={builderFieldIds.groundTruthPrompt}
                                    name="groundTruthPrompt"
                                    value={builder.groundTruthPrompt}
                                    onChange={e => handleBuilderChange('groundTruthPrompt', e.target.value)}
                                    className="w-full mt-1 rounded-md bg-gray-800 border border-gray-700 p-2 text-sm text-white h-24 font-mono"
                                    required
                                />
                            </div>
                            <div>
                                <label htmlFor={builderFieldIds.judgeGuidance} className="text-xs uppercase tracking-wide text-gray-400">Judge Guidance</label>
                                <textarea
                                    id={builderFieldIds.judgeGuidance}
                                    name="judgeGuidance"
                                    value={builder.judgeGuidance}
                                    onChange={e => handleBuilderChange('judgeGuidance', e.target.value)}
                                    className="w-full mt-1 rounded-md bg-gray-800 border border-gray-700 p-2 text-sm text-white h-24"
                                    required
                                />
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                            <button
                                type="submit"
                                className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-md transition-colors"
                            >
                                <PlusIcon className="w-4 h-4" />
                                Save Custom Profile
                            </button>
                            <button
                                type="button"
                                onClick={resetBuilder}
                                className="px-4 py-2 bg-gray-800 hover:bg-gray-700 text-gray-200 rounded-md transition-colors text-sm"
                            >
                                Reset Form
                            </button>
                            {builderStatus && (
                                <AnimatedNotice kind={builderStatus.type === 'success' ? 'success' : 'error'}>
                                    {builderStatus.message}
                                </AnimatedNotice>
                            )}
                        </div>
                    </form>
                </div>
            </section>

            <section className="bg-gray-900 border border-gray-700 rounded-xl p-6">
                <div className="flex items-center justify-between mb-4">
                    <div>
                        <h2 className="text-2xl font-semibold text-white">Custom Profiles</h2>
                        <p className="text-sm text-gray-400">
                            {customProfiles.length === 0
                                ? 'Create or import a template to populate this list.'
                                : 'These templates are available in the Generate tab.'}
                        </p>
                    </div>
                    {customProfiles.length > 0 && (
                        <span className="text-xs text-gray-500">
                            {customProfiles.length} stored
                        </span>
                    )}
                </div>

                {customProfiles.length === 0 ? (
                    <div className="text-sm text-gray-500 bg-gray-800 rounded-lg p-4 text-center">
                        No custom profiles yet. Use the builder or upload a template to get started.
                    </div>
                ) : (
                    <div className="grid gap-4 md:grid-cols-2">
                        {customProfiles.map(profile => (
                            <div key={profile.id} className="border border-gray-700 rounded-lg p-4 bg-gray-800/70 flex flex-col">
                                <div className="flex items-start justify-between gap-2">
                                    <div>
                                        <p className="text-sm text-gray-400 uppercase tracking-wide">{profile.audience || 'Custom Audience'}</p>
                                        <h3 className="text-lg font-semibold text-white">{profile.name}</h3>
                                        <p className="text-xs text-gray-500">ID: {profile.id}</p>
                                    </div>
                                    <button
                                        onClick={() => handleRemoveProfile(profile.id, profile.name)}
                                        className="text-red-400 hover:text-red-300 transition-colors"
                                        title="Remove profile"
                                    >
                                        <TrashIcon className="w-4 h-4" />
                                    </button>
                                </div>
                                <p className="text-sm text-gray-400 mt-2">{profile.summary}</p>
                                <div className="mt-3 flex flex-wrap gap-2 text-xs text-gray-500">
                                    {profile.useCases.slice(0, 3).map(useCase => (
                                        <span key={useCase} className="px-2 py-1 bg-gray-900 rounded-full border border-gray-700">{useCase}</span>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </section>
        </div>
    );
};

export default ProfilesView;
