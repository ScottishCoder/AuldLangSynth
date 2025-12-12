import React, { useEffect, useRef, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import { AppConfig, ModelProvider, ModelConfig, TestResult } from '../types';
import { apiTests } from '../services/api';
import AnimatedNotice from './AnimatedNotice';

const ConfigInputWithTest: React.FC<{
    label: string;
    value: string | number;
    name: keyof AppConfig | string;
    type?: 'text' | 'number' | 'password';
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    description: string;
    placeholder?: string;
    onTest: () => Promise<Omit<TestResult, 'title'>>;
    testLabel: string;
    error?: string;
}> = ({ label, value, name, type = 'text', onChange, description, placeholder, onTest, testLabel, error }) => {
    const [isTesting, setIsTesting] = useState(false);
    const setTestResult = useAppStore(state => state.setTestResult);

    const handleTest = async () => {
        setIsTesting(true);
        const result = await onTest();
        setTestResult({ ...result, title: testLabel });
        setIsTesting(false);
    };

    return (
        <div>
            <label htmlFor={name as string} className="block text-sm font-medium text-gray-300">{label}</label>
            <div className="mt-1 flex rounded-md shadow-sm">
                <input
                    type={type}
                    name={name as string}
                    id={name as string}
                    value={value}
                    onChange={onChange}
                    placeholder={placeholder}
                    className={`flex-1 block w-full bg-gray-700 border ${error ? 'border-red-500 focus:ring-red-500 focus:border-red-500' : 'border-gray-600 focus:ring-indigo-500 focus:border-indigo-500'} rounded-none rounded-l-md py-2 px-3 text-white focus:outline-none sm:text-sm`}
                />
                <button
                    onClick={handleTest}
                    disabled={isTesting || !value || !!error}
                    className="inline-flex items-center px-3 rounded-r-md border border-l-0 border-gray-600 bg-gray-600 text-gray-300 text-sm font-medium hover:bg-gray-500 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    {isTesting ? '...' : 'Test'}
                </button>
            </div>
            <p className="mt-2 text-xs text-gray-500">{description}</p>
            {error && <p className="mt-1 text-xs text-red-400">{error}</p>}
        </div>
    );
};

const ModelConfigEditor: React.FC<{
    label: string;
    value: ModelConfig;
    onChange: (newValue: ModelConfig) => void;
}> = ({ label, value, onChange }) => {
    const providers: ModelProvider[] = ['vllm', 'ollama', 'koboldcpp', 'openai', 'google', 'openrouter', 'custom'];
    const baseId = label.toLowerCase().replace(/\s+/g, '-');
    const providerId = `${baseId}-provider`;
    const modelNameId = `${baseId}-model-name`;
    return (
        <div className="p-4 bg-gray-900/50 rounded-md border border-gray-600">
            <h3 className="font-semibold text-gray-200 mb-2">{label}</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                    <label htmlFor={providerId} className="block text-xs font-medium text-gray-400">Provider</label>
                    <select
                        id={providerId}
                        name={`${baseId}-provider`}
                        value={value.provider}
                        onChange={(e) => onChange({ ...value, provider: e.target.value as ModelProvider })}
                        className="mt-1 block w-full bg-gray-700 border border-gray-600 rounded-md py-2 px-3 text-white focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 text-sm"
                    >
                        {providers.map(p => <option key={p} value={p}>{p.toUpperCase()}</option>)}
                    </select>
                </div>
                <div>
                    <label htmlFor={modelNameId} className="block text-xs font-medium text-gray-400">Model Name/ID</label>
                    <input
                        id={modelNameId}
                        name={`${baseId}-model-name`}
                        type="text"
                        value={value.name}
                        onChange={(e) => onChange({ ...value, name: e.target.value })}
                        placeholder="e.g., gpt-4, gemini-1.5-pro, My-Model-AWQ"
                        className="mt-1 block w-full bg-gray-700 border border-gray-600 rounded-md py-2 px-3 text-white focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 text-sm"
                    />
                </div>
            </div>
        </div>
    );
};


export const EnvironmentView: React.FC = () => {
    const { config, updateConfig, clearData } = useAppStore();
    const numericFieldKeys = ['maxConcurrent', 'teacherConcurrency', 'judgeConcurrency', 'contextChunks', 'topK', 'temperature', 'topP', 'modelTopK', 'repetitionPenalty', 'maxTokens', 'numSamplesPerFile', 'embeddingBatchSize'] as const;
    type NumericField = typeof numericFieldKeys[number];

    const [numericValues, setNumericValues] = useState<Record<NumericField, string>>({
        maxConcurrent: String(config.maxConcurrent),
        teacherConcurrency: String(config.teacherConcurrency ?? config.maxConcurrent),
        judgeConcurrency: String(config.judgeConcurrency ?? config.maxConcurrent),
        contextChunks: String(config.contextChunks),
        topK: String(config.topK ?? 5),
        temperature: String(config.temperature),
        topP: String(config.topP),
        modelTopK: String(config.modelTopK),
        repetitionPenalty: String(config.repetitionPenalty),
        maxTokens: String(config.maxTokens),
        numSamplesPerFile: String(config.numSamplesPerFile),
        embeddingBatchSize: String(config.embeddingBatchSize),
    });
    const [judgeThresholdValue, setJudgeThresholdValue] = useState<string>(String(config.judgeThreshold ?? 7));
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [importStatus, setImportStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    useEffect(() => {
        setNumericValues({
            maxConcurrent: String(config.maxConcurrent),
            teacherConcurrency: String(config.teacherConcurrency ?? config.maxConcurrent),
            judgeConcurrency: String(config.judgeConcurrency ?? config.maxConcurrent),
            contextChunks: String(config.contextChunks),
            topK: String(config.topK ?? 5),
            temperature: String(config.temperature),
            topP: String(config.topP),
            modelTopK: String(config.modelTopK),
            repetitionPenalty: String(config.repetitionPenalty),
            maxTokens: String(config.maxTokens),
            numSamplesPerFile: String(config.numSamplesPerFile),
            embeddingBatchSize: String(config.embeddingBatchSize),
        });
    }, [config.maxConcurrent, config.teacherConcurrency, config.judgeConcurrency, config.contextChunks, config.topK, config.temperature, config.topP, config.modelTopK, config.repetitionPenalty, config.maxTokens, config.numSamplesPerFile, config.embeddingBatchSize]);

    useEffect(() => {
        setJudgeThresholdValue(String(config.judgeThreshold ?? 7));
    }, [config.judgeThreshold]);

    const clearErrorForField = (field: string) => {
        setErrors(prev => {
            if (!(field in prev)) return prev;
            const { [field]: _removed, ...rest } = prev;
            return rest;
        });
    };

    const handleSimpleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        const { name, value, type } = e.target;

        if (numericFieldKeys.includes(name as NumericField)) {
            const field = name as NumericField;
            setNumericValues(prev => ({ ...prev, [field]: value }));

            if (value === '') {
                setErrors(prev => ({ ...prev, [field]: 'Value is required.' }));
                return;
            }

            const parsed = Number(value);
            if (!Number.isFinite(parsed)) {
                setErrors(prev => ({ ...prev, [field]: 'Enter a valid number.' }));
                return;
            }

            const allowMinusOne = field === 'modelTopK' && parsed === -1;
            if (!allowMinusOne && parsed <= 0) {
                setErrors(prev => ({ ...prev, [field]: 'Enter a positive number.' }));
                return;
            }

            clearErrorForField(field);
            updateConfig({ [field]: parsed } as Partial<AppConfig>);
            return;
        }

        if (name === 'customOpenAIEndpoint') {
            const trimmed = value.trim();
            const requiresEndpoint = [config.embeddingModel, config.teacherModel, config.judgeModel].some(model => model.provider === 'custom');

            if (trimmed === '' && requiresEndpoint) {
                setErrors(prev => ({ ...prev, [name]: 'Required when using a custom provider.' }));
            } else {
                clearErrorForField(name);
            }

            updateConfig({ customOpenAIEndpoint: trimmed } as Partial<AppConfig>);
            return;
        }

        clearErrorForField(name);
        updateConfig({ [name]: type === 'number' ? Number(value) : value } as any);
    };

    const handleBooleanChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, checked } = e.target;
        updateConfig({ [name]: checked } as Partial<AppConfig>);
    };

    const handleJudgeThresholdChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { value } = e.target;
        setJudgeThresholdValue(value);

        if (value === '') {
            setErrors(prev => ({ ...prev, judgeThreshold: 'Value is required.' }));
            return;
        }

        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10) {
            setErrors(prev => ({ ...prev, judgeThreshold: 'Enter a value between 0 and 10.' }));
            return;
        }

        clearErrorForField('judgeThreshold');
        updateConfig({ judgeThreshold: parsed } as Partial<AppConfig>);
    };

    const handleModelChange = (modelType: 'teacherModel' | 'judgeModel' | 'embeddingModel') => (newValue: ModelConfig) => {
        updateConfig({ [modelType]: newValue });
    };

    const handleExportSettings = () => {
        try {
            const exportPayload = {
                schemaVersion: 1,
                exportedAt: new Date().toISOString(),
                config,
            };
            const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `auldlangsynth-settings-${Date.now()}.json`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);
            setImportStatus({ type: 'success', message: 'Settings exported successfully.' });
        } catch (error) {
            console.error('Failed to export settings', error);
            setImportStatus({ type: 'error', message: 'Failed to export settings.' });
        }
    };

    const sanitiseImportedConfig = (rawConfig: unknown): AppConfig | null => {
        if (!rawConfig || typeof rawConfig !== 'object') {
            return null;
        }
        const candidate = rawConfig as Partial<AppConfig>;

            const ensureNumber = (value: unknown, fallback: number) =>
            typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;

        return {
            ...config,
            ...candidate,
            maxConcurrent: ensureNumber(candidate.maxConcurrent, config.maxConcurrent),
            teacherConcurrency: ensureNumber(candidate.teacherConcurrency ?? candidate.maxConcurrent, config.teacherConcurrency ?? config.maxConcurrent),
            judgeConcurrency: ensureNumber(candidate.judgeConcurrency ?? candidate.maxConcurrent, config.judgeConcurrency ?? config.maxConcurrent),
            topK: ensureNumber(candidate.topK, config.topK ?? 5),
            numSamplesPerFile: ensureNumber(candidate.numSamplesPerFile, config.numSamplesPerFile),
            autoScaleSamplesPerFile: typeof candidate.autoScaleSamplesPerFile === 'boolean'
                ? candidate.autoScaleSamplesPerFile
                : (config.autoScaleSamplesPerFile ?? true),
            embeddingBatchSize: ensureNumber(candidate.embeddingBatchSize, config.embeddingBatchSize),
            judgeThreshold: typeof candidate.judgeThreshold === 'number' && Number.isFinite(candidate.judgeThreshold) && candidate.judgeThreshold >= 0 && candidate.judgeThreshold <= 10
                ? candidate.judgeThreshold
                : (config.judgeThreshold ?? 7),
            teacherProviderOverride: candidate.teacherProviderOverride ?? config.teacherProviderOverride,
            embeddingModel: {
                ...config.embeddingModel,
                ...(candidate.embeddingModel ?? {}),
            },
            teacherModel: {
                ...config.teacherModel,
                ...(candidate.teacherModel ?? {}),
            },
            judgeModel: {
                ...config.judgeModel,
                ...(candidate.judgeModel ?? {}),
            },
            vectorDb: {
                ...config.vectorDb,
                ...(candidate.vectorDb ?? {}),
            },
            groundTruthPrompt: typeof candidate.groundTruthPrompt === 'string'
                ? candidate.groundTruthPrompt
                : config.groundTruthPrompt,
            customOpenAIEndpoint: typeof candidate.customOpenAIEndpoint === 'string'
                ? candidate.customOpenAIEndpoint.trim()
                : config.customOpenAIEndpoint,
            vllmHost: typeof candidate.vllmHost === 'string' ? candidate.vllmHost : config.vllmHost,
            ollamaHost: typeof candidate.ollamaHost === 'string' ? candidate.ollamaHost : config.ollamaHost,
            apiKeyOpenAI: typeof candidate.apiKeyOpenAI === 'string' ? candidate.apiKeyOpenAI : config.apiKeyOpenAI,
            apiKeyGoogle: typeof candidate.apiKeyGoogle === 'string' ? candidate.apiKeyGoogle : config.apiKeyGoogle,
            apiKeyOpenRouter: typeof candidate.apiKeyOpenRouter === 'string' ? candidate.apiKeyOpenRouter : config.apiKeyOpenRouter,
            datasetProfileId: candidate.datasetProfileId ?? config.datasetProfileId,
        };
    };

    const handleImportFile = async (file: File) => {
        try {
            const text = await file.text();
            const parsed = JSON.parse(text);
            const rawConfig = parsed?.config ?? parsed;
            const sanitisedConfig = sanitiseImportedConfig(rawConfig);
            if (!sanitisedConfig) {
                throw new Error('Invalid configuration file.');
            }
            updateConfig(sanitisedConfig);
            setImportStatus({ type: 'success', message: 'Settings imported successfully.' });
        } catch (error) {
            console.error('Failed to import settings', error);
            setImportStatus({ type: 'error', message: error instanceof Error ? error.message : 'Failed to import settings.' });
        }
    };

    const handleImportClick = () => {
        setImportStatus(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
            fileInputRef.current.click();
        }
    };

    const handleImportChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) {
            return;
        }
        handleImportFile(file);
    };

    const handleClearData = () => {
        if (window.confirm("Are you sure you want to clear all uploaded files, embeddings, and generated datasets? This action cannot be undone.")) {
            clearData();
        }
    }

    return (
        <div>
            <h1 className="text-4xl font-bold mb-2">Environment Configuration</h1>
            <p className="text-gray-400 mb-8">Adjust parameters for local models, external APIs, and generation.</p>

            <div className="space-y-8 max-w-3xl">
                <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json"
                    className="hidden"
                    onChange={handleImportChange}
                />

                <section className="bg-gray-800 p-6 rounded-lg">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                        <div>
                            <h2 className="text-xl font-semibold text-indigo-400">Export / Import Settings</h2>
                            <p className="text-sm text-gray-400 mt-1">Backup or restore all environment configuration values.</p>
                        </div>
                        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
                            <button
                                type="button"
                                onClick={handleExportSettings}
                                className="flex-1 sm:flex-none px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-100 text-sm font-medium rounded-lg border border-gray-600 transition-colors"
                            >
                                Export Settings
                            </button>
                            <button
                                type="button"
                                onClick={handleImportClick}
                                className="flex-1 sm:flex-none px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-lg transition-colors"
                            >
                                Import Settings
                            </button>
                        </div>
                    </div>
                    {importStatus && (
                        <AnimatedNotice
                            kind={importStatus.type === 'success' ? 'success' : 'error'}
                            className="mt-4"
                        >
                            {importStatus.message}
                        </AnimatedNotice>
                    )}
                </section>

                <section className="bg-gray-800 p-6 rounded-lg">
                    <h2 className="text-xl font-semibold mb-4 text-indigo-400">Local Model Hosts</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                        <ConfigInputWithTest label="vLLM Host" name="vllmHost" value={config.vllmHost} onChange={handleSimpleChange} description="Endpoint for local vLLM server." onTest={() => apiTests.testVllmHost(config.vllmHost)} testLabel="vLLM Host Test"/>
                        <ConfigInputWithTest label="Ollama Host" name="ollamaHost" value={config.ollamaHost} onChange={handleSimpleChange} description="Endpoint for local Ollama server." onTest={() => apiTests.testOllamaHost(config.ollamaHost)} testLabel="Ollama Host Test"/>
                        <ConfigInputWithTest label="KoboldCpp Host" name="koboldcppHost" value={config.koboldcppHost} onChange={handleSimpleChange} description="Endpoint for local KoboldCpp server." onTest={() => apiTests.testKoboldCppHost(config.koboldcppHost)} testLabel="KoboldCpp Host Test"/>
                    </div>
                </section>

                <section className="bg-gray-800 p-6 rounded-lg">
                    <h2 className="text-xl font-semibold mb-4 text-indigo-400">API Keys & External Services</h2>
                    <div className="space-y-6">
                        <ConfigInputWithTest type="password" label="OpenAI API Key" name="apiKeyOpenAI" value={config.apiKeyOpenAI} onChange={handleSimpleChange} description="For using models like GPT-4." placeholder="sk-..." onTest={() => apiTests.testOpenAI(config.apiKeyOpenAI)} testLabel="OpenAI API Test"/>
                        <ConfigInputWithTest type="password" label="Google Gemini API Key" name="apiKeyGoogle" value={config.apiKeyGoogle} onChange={handleSimpleChange} description="For using Gemini models." placeholder="AIzaSy..." onTest={() => apiTests.testGoogle(config.apiKeyGoogle)} testLabel="Google API Test"/>
                        <ConfigInputWithTest type="password" label="OpenRouter API Key" name="apiKeyOpenRouter" value={config.apiKeyOpenRouter} onChange={handleSimpleChange} description="For accessing a wide range of models." placeholder="sk-or-..." onTest={() => apiTests.testOpenRouter(config.apiKeyOpenRouter)} testLabel="OpenRouter API Test"/>
                        <ConfigInputWithTest label="Custom OpenAI-Compatible Endpoint" name="customOpenAIEndpoint" value={config.customOpenAIEndpoint} onChange={handleSimpleChange} description="URL for any other service using the OpenAI API spec (e.g., Groq, Together)." placeholder="https://api.example.com/v1/..." onTest={() => apiTests.testCustomEndpoint(config.customOpenAIEndpoint)} testLabel="Custom Endpoint Test" error={errors.customOpenAIEndpoint}/>
                    </div>
                </section>
                
                <section className="bg-gray-800 p-6 rounded-lg">
                    <h2 className="text-xl font-semibold mb-4 text-indigo-400">Model Selection</h2>
                    <div className="space-y-4">
                        <ModelConfigEditor label="Embedding Model" value={config.embeddingModel} onChange={handleModelChange('embeddingModel')} />
                        <ModelConfigEditor label="Teacher Model (For Ground Truth & Generation)" value={config.teacherModel} onChange={handleModelChange('teacherModel')} />
                        <div>
                            <label htmlFor="teacherProviderOverride" className="block text-sm font-medium text-gray-300">Teacher Server Type Override</label>
                            <select
                                name="teacherProviderOverride"
                                id="teacherProviderOverride"
                                value={config.teacherProviderOverride ?? config.teacherModel.provider}
                                onChange={handleSimpleChange}
                                className="mt-1 block w-full bg-gray-700 border border-gray-600 rounded-md py-2 px-3 text-white focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 text-sm"
                            >
                                <option value="">Auto (use model provider)</option>
                                <option value="vllm">vLLM</option>
                                <option value="koboldcpp">KoboldCpp</option>
                                <option value="ollama">Ollama</option>
                                <option value="openai">OpenAI</option>
                                <option value="openrouter">OpenRouter</option>
                                <option value="custom">Custom OpenAI-compatible</option>
                            </select>
                            <p className="mt-2 text-xs text-gray-500">Set explicitly if the teacher host is vLLM/KoboldCpp/etc. so grammar and requests align.</p>
                        </div>
                        <ModelConfigEditor label="Judge Model (For Evaluation)" value={config.judgeModel} onChange={handleModelChange('judgeModel')} />
                    </div>
                </section>

                 <section className="bg-gray-800 p-6 rounded-lg">
                    <h2 className="text-xl font-semibold mb-4 text-indigo-400">Ground Truth Prompt</h2>
                     <div>
                        <label htmlFor="groundTruthPrompt" className="block text-sm font-medium text-gray-300">Ground Truth Prompt</label>
                        <textarea
                            name="groundTruthPrompt"
                            id="groundTruthPrompt"
                            value={config.groundTruthPrompt}
                            onChange={handleSimpleChange}
                            rows={8}
                            className="mt-1 block w-full bg-gray-700 border border-gray-600 rounded-md shadow-sm py-2 px-3 text-white focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm font-mono"
                        />
                        <p className="mt-2 text-xs text-gray-500">The prompt used by the Teacher model to generate the reference answer. Use {`{summary}`} and {`{question}`} as placeholders.</p>
                    </div>
                </section>

                <section className="bg-gray-800 p-6 rounded-lg">
                    <h2 className="text-xl font-semibold mb-4 text-indigo-400">Evaluation Parameters</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label htmlFor="judgeThreshold" className="block text-sm font-medium text-gray-300">Judge Threshold</label>
                            <input
                                type="number"
                                name="judgeThreshold"
                                id="judgeThreshold"
                                min={0}
                                max={10}
                                step={0.1}
                                value={judgeThresholdValue}
                                onChange={handleJudgeThresholdChange}
                                className={`mt-1 block w-full bg-gray-700 border ${errors.judgeThreshold ? 'border-red-500 focus:border-red-500 focus:ring-red-500' : 'border-gray-600 focus:border-indigo-500 focus:ring-indigo-500'} rounded-md py-2 px-3 text-white`}
                            />
                            <p className="mt-2 text-xs text-gray-500">Scores below this value are treated as improvement candidates for auto refinement.</p>
                            {errors.judgeThreshold && <p className="mt-1 text-xs text-red-400">{errors.judgeThreshold}</p>}
                        </div>
                    </div>
                </section>
                
                <section className="bg-gray-800 p-6 rounded-lg">
                    <h2 className="text-xl font-semibold mb-4 text-indigo-400">Model Parameters</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div>
                            <label htmlFor="temperature" className="block text-sm font-medium text-gray-300">Temperature <span className="text-gray-500 text-xs">({numericValues.temperature})</span></label>
                            <input type="range" min="0" max="2" step="0.1" name="temperature" value={numericValues.temperature} onChange={handleSimpleChange} className="mt-1 block w-full"/>
                            <p className="mt-2 text-xs text-gray-500">Controls randomness. Higher is more creative.</p>
                        </div>
                        <div>
                            <label htmlFor="topP" className="block text-sm font-medium text-gray-300">Top P <span className="text-gray-500 text-xs">({numericValues.topP})</span></label>
                            <input type="range" min="0" max="1" step="0.05" name="topP" value={numericValues.topP} onChange={handleSimpleChange} className="mt-1 block w-full"/>
                            <p className="mt-2 text-xs text-gray-500">Nucleus sampling. Considers a smaller, more probable set of tokens.</p>
                        </div>
                        <div>
                            <label htmlFor="modelTopK" className="block text-sm font-medium text-gray-300">Top K (Model)</label>
                            <input
                                type="number"
                                name="modelTopK"
                                min={-1}
                                step="1"
                                value={numericValues.modelTopK}
                                onChange={handleSimpleChange}
                                className={`mt-1 block w-full bg-gray-700 border ${errors.modelTopK ? 'border-red-500 focus:border-red-500 focus:ring-red-500' : 'border-gray-600 focus:border-indigo-500 focus:ring-indigo-500'} rounded-md py-2 px-3 text-white`}
                            />
                            <p className="mt-2 text-xs text-gray-500">-1 to disable top-k; otherwise limits the vocabulary considered for the next token.</p>
                            {errors.modelTopK && <p className="mt-1 text-xs text-red-400">{errors.modelTopK}</p>}
                        </div>
                        <div>
                            <label htmlFor="repetitionPenalty" className="block text-sm font-medium text-gray-300">Repetition Penalty <span className="text-gray-500 text-xs">({numericValues.repetitionPenalty})</span></label>
                            <input type="range" min="0.5" max="2.5" step="0.1" name="repetitionPenalty" value={numericValues.repetitionPenalty} onChange={handleSimpleChange} className="mt-1 block w-full"/>
                            <p className="mt-2 text-xs text-gray-500">Penalizes repeated tokens to encourage diversity.</p>
                        </div>
                        <div>
                            <label htmlFor="maxTokens" className="block text-sm font-medium text-gray-300">Max Tokens</label>
                            <input type="number" name="maxTokens" value={numericValues.maxTokens} onChange={handleSimpleChange} className={`mt-1 block w-full bg-gray-700 border ${errors.maxTokens ? 'border-red-500 focus:border-red-500 focus:ring-red-500' : 'border-gray-600 focus:border-indigo-500 focus:ring-indigo-500'} rounded-md py-2 px-3 text-white`}/>
                            <p className="mt-2 text-xs text-gray-500">Max tokens for the model to generate.</p>
                            {errors.maxTokens && <p className="mt-1 text-xs text-red-400">{errors.maxTokens}</p>}
                        </div>
                    </div>
                </section>

                <section className="bg-gray-800 p-6 rounded-lg">
                    <h2 className="text-xl font-semibold mb-4 text-indigo-400">Generation Parameters</h2>
                     <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div>
                            <label htmlFor="maxConcurrent" className="block text-sm font-medium text-gray-300">Max Concurrent</label>
                            <input type="number" name="maxConcurrent" value={numericValues.maxConcurrent} onChange={handleSimpleChange} className={`mt-1 block w-full bg-gray-700 border ${errors.maxConcurrent ? 'border-red-500 focus:border-red-500 focus:ring-red-500' : 'border-gray-600 focus:border-indigo-500 focus:ring-indigo-500'} rounded-md py-2 px-3 text-white`}/>
                            <p className="mt-2 text-xs text-gray-500">Async LLM calls.</p>
                            {errors.maxConcurrent && <p className="mt-1 text-xs text-red-400">{errors.maxConcurrent}</p>}
                        </div>
                        <div>
                            <label htmlFor="teacherConcurrency" className="block text-sm font-medium text-gray-300">Teacher Concurrency</label>
                            <input type="number" name="teacherConcurrency" value={numericValues.teacherConcurrency} onChange={handleSimpleChange} className={`mt-1 block w-full bg-gray-700 border ${errors.teacherConcurrency ? 'border-red-500 focus:border-red-500 focus:ring-red-500' : 'border-gray-600 focus:border-indigo-500 focus:ring-indigo-500'} rounded-md py-2 px-3 text-white`}/>
                            <p className="mt-2 text-xs text-gray-500">Override generation parallelism (defaults to Max Concurrent).</p>
                            {errors.teacherConcurrency && <p className="mt-1 text-xs text-red-400">{errors.teacherConcurrency}</p>}
                        </div>
                        <div>
                            <label htmlFor="judgeConcurrency" className="block text-sm font-medium text-gray-300">Judge Concurrency</label>
                            <input type="number" name="judgeConcurrency" value={numericValues.judgeConcurrency} onChange={handleSimpleChange} className={`mt-1 block w-full bg-gray-700 border ${errors.judgeConcurrency ? 'border-red-500 focus:border-red-500 focus:ring-red-500' : 'border-gray-600 focus:border-indigo-500 focus:ring-indigo-500'} rounded-md py-2 px-3 text-white`}/>
                            <p className="mt-2 text-xs text-gray-500">Override judge parallelism (defaults to Max Concurrent).</p>
                            {errors.judgeConcurrency && <p className="mt-1 text-xs text-red-400">{errors.judgeConcurrency}</p>}
                        </div>
                         <div>
                            <label htmlFor="contextChunks" className="block text-sm font-medium text-gray-300">Context Chunks</label>
                            <input type="number" name="contextChunks" value={numericValues.contextChunks} onChange={handleSimpleChange} className={`mt-1 block w-full bg-gray-700 border ${errors.contextChunks ? 'border-red-500 focus:border-red-500 focus:ring-red-500' : 'border-gray-600 focus:border-indigo-500 focus:ring-indigo-500'} rounded-md py-2 px-3 text-white`}/>
                            <p className="mt-2 text-xs text-gray-500">Controls how many similar chunks are retrieved (applies to local & Qdrant).</p>
                            {errors.contextChunks && <p className="mt-1 text-xs text-red-400">{errors.contextChunks}</p>}
                        </div>
                        <div>
                            <label htmlFor="numSamplesPerFile" className="block text-sm font-medium text-gray-300">Max Samples Per File</label>
                            <input type="number" name="numSamplesPerFile" value={numericValues.numSamplesPerFile} onChange={handleSimpleChange} className={`mt-1 block w-full bg-gray-700 border ${errors.numSamplesPerFile ? 'border-red-500 focus:border-red-500 focus:ring-red-500' : 'border-gray-600 focus:border-indigo-500 focus:ring-indigo-500'} rounded-md py-2 px-3 text-white`}/>
                             <p className="mt-2 text-xs text-gray-500">Upper bound for any single file. Auto-scaling (below) keeps small files from over-producing.</p>
                            {errors.numSamplesPerFile && <p className="mt-1 text-xs text-red-400">{errors.numSamplesPerFile}</p>}
                        </div>
                        <div className="sm:col-span-2 lg:col-span-2">
                            <label htmlFor="autoScaleSamplesPerFile" className="block text-sm font-medium text-gray-300">Auto-Scale Samples</label>
                            <div className="mt-2 flex items-start gap-3">
                                <input
                                    id="autoScaleSamplesPerFile"
                                    name="autoScaleSamplesPerFile"
                                    type="checkbox"
                                    checked={config.autoScaleSamplesPerFile ?? true}
                                    onChange={handleBooleanChange}
                                    className="mt-0.5 h-4 w-4 rounded border-gray-600 bg-gray-700 text-indigo-500 focus:ring-indigo-500 focus:border-indigo-500"
                                />
                                <span className="text-xs text-gray-500">
                                    Scale sample counts using the file&apos;s chunk volume (top-k window) while respecting the max above.
                                </span>
                            </div>
                        </div>
                        <div>
                            <label htmlFor="embeddingBatchSize" className="block text-sm font-medium text-gray-300">Embedding Batch</label>
                            <input type="number" name="embeddingBatchSize" value={numericValues.embeddingBatchSize} onChange={handleSimpleChange} className={`mt-1 block w-full bg-gray-700 border ${errors.embeddingBatchSize ? 'border-red-500 focus:border-red-500 focus:ring-red-500' : 'border-gray-600 focus:border-indigo-500 focus:ring-indigo-500'} rounded-md py-2 px-3 text-white`}/>
                             <p className="mt-2 text-xs text-gray-500">Lower if OOM errors occur.</p>
                            {errors.embeddingBatchSize && <p className="mt-1 text-xs text-red-400">{errors.embeddingBatchSize}</p>}
                        </div>
                        <div>
                            <label htmlFor="chunkingMode" className="block text-sm font-medium text-gray-300">Chunking Mode</label>
                            <select
                                name="chunkingMode"
                                id="chunkingMode"
                                value={config.chunkingMode ?? 'standard'}
                                onChange={handleSimpleChange}
                                className="mt-1 block w-full bg-gray-700 border border-gray-600 rounded-md py-2 px-3 text-white focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 text-sm"
                            >
                                <option value="standard">Standard (faster)</option>
                                <option value="semantic">Semantic (boundary-aware)</option>
                            </select>
                            <p className="mt-2 text-xs text-gray-500">Semantic mode keeps paragraphs/sentences intact to avoid cutting concepts.</p>
                        </div>
                    </div>
                </section>

                 <section className="bg-gray-800 p-6 rounded-lg border border-red-500/30">
                    <h2 className="text-xl font-semibold mb-4 text-red-400">Danger Zone</h2>
                    <div className="space-y-4">
                        <p className="text-sm text-gray-400">These actions are irreversible. Please be certain.</p>
                        <button 
                            onClick={handleClearData}
                            className="px-4 py-2 bg-red-600 hover:bg-red-700 rounded-md text-white font-semibold transition-colors"
                        >
                            Clear All Application Data
                        </button>
                    </div>
                </section>
            </div>
        </div>
    );
};
