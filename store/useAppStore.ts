import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { StateStorage } from 'zustand/middleware';
import { setAutoFreeze } from 'immer';
import {
    AppFile,
    EmbeddingResult,
    AlpacaRecord,
    SystemMetrics,
    GenerationStatus,
    AppConfig,
    EvaluatedAlpacaRecord,
    JudgeRun,
    TestResult,
    DatasetProfileId,
    DatasetProfile,
    ThemeId,
    CustomTheme,
    ThemeVariables,
    EvaluationController,
    AutoRefineController,
    TelemetryEvent,
    TelemetrySummary,
    VectorDBConfig,
    ConversationRecord,
    DatasetRecord,
    EvaluationResult,
    ChunkingMode,
} from '../types';
import { AugmentationStrategy, AugmentationConfig, AugmentationTask, AugmentationResult } from '../types';
import { api, vectorDbApi, ApiError, augmentTexts } from '../services/api';
import { generateId, splitTextIntoChunks, composeGuidanceForRecord, buildMetricSuggestions, encodeChunkText, decodeChunkText, buildSimilarityCache, splitTextIntoSemanticChunks } from '../utils';
import { releaseEmbeddingResults, acquireEmbeddingResult } from '../lib/objectPool';
import { immer } from 'zustand/middleware/immer';
import { subscribeTelemetry } from '../services/telemetry';
import {
    DATASET_PROFILES,
    DEFAULT_DATASET_PROFILE_ID,
    getDatasetProfile,
    registerCustomDatasetProfile,
    registerCustomDatasetProfiles,
    unregisterCustomDatasetProfile,
} from '../data/datasetProfiles';
import { THEME_MAP } from '../data/themes';

// Avoid freezing ArrayBuffer views (e.g., Uint8Array) which can throw in some environments.
setAutoFreeze(false);

const STORAGE_KEY = 'auldlangsynth-store';
const STORAGE_DB_NAME = 'AuldLangSynth';
const STORAGE_STORE_NAME = 'kv';

const createInitialEvaluationMetrics = () => ({
    avgAccuracy: 0,
    avgCompleteness: 0,
    avgClarity: 0,
    avgOverall: 0,
});

const createInitialEvaluationController = (): EvaluationController => ({
    runId: null,
    state: 'idle',
    total: 0,
    processed: 0,
    source: 'dataset',
    lastError: undefined,
});

const createInitialAutoRefineController = (): AutoRefineController => ({
    state: 'idle',
    total: 0,
    processed: 0,
    successCount: 0,
    failureCount: 0,
    lastError: undefined,
});

interface AutoRefineTask {
    recordId: string;
    instruction: string;
    guidance: string;
}

const bufferToHex = (buffer: ArrayBuffer): string => {
    return Array.from(new Uint8Array(buffer))
        .map(byte => byte.toString(16).padStart(2, '0'))
        .join('');
};

const hashFileContents = async (file: File): Promise<string> => {
    const data = await file.arrayBuffer();
    if (!(globalThis.crypto && globalThis.crypto.subtle)) {
        throw new Error('Crypto API unavailable for hashing uploaded files.');
    }
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
    return bufferToHex(digest);
};

const DEFAULT_CUSTOM_THEME: CustomTheme = {
    id: 'custom',
    name: 'Custom',
    description: 'Your palette',
    accent: '#6366f1',
    variables: {
        accent500: '#6366f1',
        accent600: '#4f46e5',
        accent400: '#818cf8',
        accent300: '#a5b4fc',
        accent200: '#c7d2fe',
        bg900: '#0f172a',
        bg800: '#111827',
        bg700: '#1f2937',
        border700: '#334155',
    },
};

let evaluationQueueActive = false;
let autoRefineQueueActive = false;
let augmentationQueueActive = false;
let adaptiveConcurrencyCap: number | null = null;
let concurrencyRecoveryTimer: ReturnType<typeof setTimeout> | null = null;
interface VectorSyncTask {
    fileId: string;
    embeddings: EmbeddingResult[];
    vectorConfig: VectorDBConfig;
    releaseAfterProcessing: boolean;
}
const vectorSyncQueue: VectorSyncTask[] = [];
let vectorSyncQueueActive = false;
const throttledProgressMap = new Map<string, number>();
const shouldUpdateFileProgress = (fileId: string, progress: number): boolean => {
    if (progress >= 99) return true;
    const now = performance.now();
    const last = throttledProgressMap.get(fileId) ?? 0;
    if (now - last >= 200) {
        throttledProgressMap.set(fileId, now);
        return true;
    }
    return false;
};

const cloneRecord = (record: AlpacaRecord): AlpacaRecord =>
    JSON.parse(JSON.stringify(record)) as AlpacaRecord;

const chunkArray = <T,>(items: T[], size: number): T[][] => {
    if (size <= 0) return [items.slice()];
    const chunks: T[][] = [];
    for (let i = 0; i < items.length; i += size) {
        chunks.push(items.slice(i, i + size));
    }
    return chunks;
};

const enforceChunkCap = (chunks: string[], maxChunks: number): string[] => {
    if (chunks.length <= maxChunks) return chunks;
    const mergeFactor = Math.ceil(chunks.length / maxChunks);
    const merged: string[] = [];
    for (let i = 0; i < chunks.length; i += mergeFactor) {
        merged.push(chunks.slice(i, i + mergeFactor).join('\n').trim());
    }
    return merged.filter(Boolean);
};

const SIMILARITY_CACHE_MAX_ENTRIES = 400;

const recomputeSimilarityCache = async (embeddings: EmbeddingResult[]): Promise<Record<string, string[]>> => {
    if (!embeddings.length) return {};
    try {
        return await buildSimilarityCache(embeddings, 5, SIMILARITY_CACHE_MAX_ENTRIES);
    } catch (error) {
        console.warn('Failed to rebuild similarity cache:', error);
        return {};
    }
};

const yieldToBrowser = async (timeout = 24): Promise<void> => {
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
        await new Promise<void>(resolve => (window as any).requestIdleCallback(() => resolve(), { timeout }));
        return;
    }
    await new Promise(resolve => setTimeout(resolve, Math.min(timeout, 24)));
};

type ChunkWorkerRequestPayload = {
    text: string;
    maxChunks: number;
    strategies: Array<{ target: number; overlap: number }>;
    charFallbackSizes: number[];
    mode?: ChunkingMode;
};

type ChunkWorkerResponsePayload =
    | { id: string; success: true; chunks: string[]; error?: never }
    | { id: string; success: false; error: string; chunks?: never };

type ChunkWorkerResolver = {
    resolve: (value: string[]) => void;
    reject: (reason: unknown) => void;
    timeout: ReturnType<typeof setTimeout>;
};

let chunkWorker: Worker | null = null;
const chunkWorkerResolvers = new Map<string, ChunkWorkerResolver>();
const CHUNK_WORKER_TIMEOUT_MS = 20_000;

const ensureChunkWorker = (): Worker | null => {
    if (typeof window === 'undefined' || typeof Worker === 'undefined') {
        return null;
    }
    if (!chunkWorker) {
        chunkWorker = new Worker(new URL('../workers/chunkWorker.ts', import.meta.url), { type: 'module' });
        chunkWorker.onmessage = (event: MessageEvent<ChunkWorkerResponsePayload>) => {
            const message = event.data;
            const resolver = chunkWorkerResolvers.get(message.id);
            if (!resolver) return;
            clearTimeout(resolver.timeout);
            chunkWorkerResolvers.delete(message.id);
            if (message.success) resolver.resolve(message.chunks);
            else resolver.reject(new Error(message.error));
        };
        chunkWorker.onerror = error => {
            console.error('Chunk worker error:', error);
            for (const [id, { reject, timeout }] of chunkWorkerResolvers.entries()) {
                clearTimeout(timeout);
                reject(error instanceof Error ? error : new Error('Chunk worker error'));
                chunkWorkerResolvers.delete(id);
            }
            chunkWorker?.terminate();
            chunkWorker = null;
        };
    }
    return chunkWorker;
};

const chunkTextOffThread = async (payload: ChunkWorkerRequestPayload): Promise<string[] | null> => {
    const worker = ensureChunkWorker();
    if (!worker) return null;
    const requestId = generateId();
    return await new Promise<string[]>((resolve, reject) => {
        const timeout = setTimeout(() => {
            chunkWorkerResolvers.delete(requestId);
            reject(new Error('Chunk worker timed out'));
        }, CHUNK_WORKER_TIMEOUT_MS);
        chunkWorkerResolvers.set(requestId, { resolve, reject, timeout });
        worker.postMessage({ ...payload, id: requestId });
    }).catch(error => {
        console.warn('Chunk worker failed, falling back to main thread chunking.', error);
        return null;
    });
};

type DecodedEmbeddingPayload = {
    localId: string;
    fileId: string;
    vectorDbId: string;
    vector: number[];
    textBytes: Uint8Array;
};

type DecodeWorkerRequestPayload = {
    points: Array<Record<string, unknown>>;
};

type DecodeWorkerResponsePayload =
    | { id: string; success: true; embeddings: DecodedEmbeddingPayload[]; error?: never }
    | { id: string; success: false; error: string; embeddings?: never };

type DecodeWorkerResolver = {
    resolve: (value: DecodedEmbeddingPayload[]) => void;
    reject: (reason: unknown) => void;
    timeout: ReturnType<typeof setTimeout>;
};

let decodeWorker: Worker | null = null;
const decodeWorkerResolvers = new Map<string, DecodeWorkerResolver>();
const DECODE_WORKER_TIMEOUT_MS = 20_000;

const ensureDecodeWorker = (): Worker | null => {
    if (typeof window === 'undefined' || typeof Worker === 'undefined') {
        return null;
    }
    if (!decodeWorker) {
        decodeWorker = new Worker(new URL('../workers/embeddingDecode.worker.ts', import.meta.url), { type: 'module' });
        decodeWorker.onmessage = (event: MessageEvent<DecodeWorkerResponsePayload>) => {
            const message = event.data;
            const resolver = decodeWorkerResolvers.get(message.id);
            if (!resolver) return;
            clearTimeout(resolver.timeout);
            decodeWorkerResolvers.delete(message.id);
            if (message.success) resolver.resolve(message.embeddings);
            else resolver.reject(new Error(message.error));
        };
        decodeWorker.onerror = error => {
            console.error('Embedding decode worker error:', error);
            for (const [id, { reject, timeout }] of decodeWorkerResolvers.entries()) {
                clearTimeout(timeout);
                reject(error instanceof Error ? error : new Error('Embedding decode worker error'));
                decodeWorkerResolvers.delete(id);
            }
            decodeWorker?.terminate();
            decodeWorker = null;
        };
    }
    return decodeWorker;
};

const decodeEmbeddingsOffThread = async (points: Array<Record<string, unknown>>): Promise<DecodedEmbeddingPayload[] | null> => {
    if (!points.length) return [];
    const worker = ensureDecodeWorker();
    if (!worker) return null;
    const requestId = generateId();
    return await new Promise<DecodedEmbeddingPayload[]>((resolve, reject) => {
        const timeout = setTimeout(() => {
            decodeWorkerResolvers.delete(requestId);
            reject(new Error('Embedding decode worker timed out'));
        }, DECODE_WORKER_TIMEOUT_MS);
        decodeWorkerResolvers.set(requestId, { resolve, reject, timeout });
        const payload: DecodeWorkerRequestPayload = { points };
        worker.postMessage({ ...payload, id: requestId });
    }).catch(error => {
        console.warn('Embedding decode worker failed, falling back to main thread decode.', error);
        return null;
    });
};

const decodeEmbeddingsOnMainThread = (points: Array<Record<string, unknown>>): DecodedEmbeddingPayload[] => {
    const result: DecodedEmbeddingPayload[] = [];
    for (const point of points) {
        const payload = (point?.payload ?? {}) as Record<string, unknown>;
        const text = typeof payload.text === 'string' ? payload.text : '';
        const localIdSource = payload.localId != null ? String(payload.localId) : point.id != null ? String(point.id) : null;
        if (!localIdSource) continue;
        const fileId = payload.fileId != null ? String(payload.fileId) : 'unknown';
        const vector = extractPointVector(point.vector);
        if (!vector.length) continue;
        const textBytes = encodeChunkText(text);
        result.push({
            localId: localIdSource,
            fileId,
            vectorDbId: point.id != null ? String(point.id) : localIdSource,
            vector,
            textBytes,
        });
    }
    return result;
};

const createIndexedDBStorage = (): StateStorage => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
        const memoryStorage = new Map<string, string>();
        return {
            getItem: async (name: string) => memoryStorage.get(name) ?? null,
            setItem: async (name: string, value: string) => {
                memoryStorage.set(name, value);
            },
            removeItem: async (name: string) => {
                memoryStorage.delete(name);
            },
        };
    }

    const dbPromise: Promise<IDBDatabase> = new Promise((resolve, reject) => {
        const request = window.indexedDB.open(STORAGE_DB_NAME, 1);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORAGE_STORE_NAME)) {
                db.createObjectStore(STORAGE_STORE_NAME);
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
    });

    const getItem = async (name: string): Promise<string | null> => {
        const db = await dbPromise;
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORAGE_STORE_NAME, 'readonly');
            const store = tx.objectStore(STORAGE_STORE_NAME);
            const request = store.get(name);
            request.onsuccess = () => {
                const value = request.result;
                resolve(typeof value === 'string' ? value : value ? JSON.stringify(value) : null);
            };
            request.onerror = () => reject(request.error ?? new Error('IndexedDB get failed'));
        });
    };

    const setItem = async (name: string, value: string): Promise<void> => {
        const db = await dbPromise;
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORAGE_STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORAGE_STORE_NAME);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error ?? new Error('IndexedDB put failed'));
            store.put(value, name);
        });
    };

    const removeItem = async (name: string): Promise<void> => {
        const db = await dbPromise;
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORAGE_STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORAGE_STORE_NAME);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed'));
            store.delete(name);
        });
    };

    return { getItem, setItem, removeItem };
};



const indexedDBStorage = createIndexedDBStorage();

const extractPointVector = (value: unknown): number[] => {
    if (Array.isArray(value) && value.every(item => typeof item === 'number')) {
        return value.slice() as number[];
    }

    if (typeof value === 'object' && value !== null) {
        const maybeData = (value as { data?: unknown }).data;
        if (Array.isArray(maybeData) && maybeData.every(item => typeof item === 'number')) {
            return maybeData.slice() as number[];
        }

        if (ArrayBuffer.isView(maybeData) && maybeData instanceof Float32Array) {
            return Array.from(maybeData);
        }

        if (ArrayBuffer.isView(value) && value instanceof Float32Array) {
            return Array.from(value);
        }

        for (const nested of Object.values(value as Record<string, unknown>)) {
            const resolved = extractPointVector(nested);
            if (resolved.length) return resolved;
        }
    }

    if (ArrayBuffer.isView(value) && value instanceof Float32Array) {
        return Array.from(value);
    }

    return [];
};


/**
 * Silent save: writes the current Zustand state to IndexedDB only.
 * This ensures refinements persist without showing any file picker.
 */
export const persistToIndexedDB = async (getState: () => any) => {
  try {
    await indexedDBStorage.setItem("auldlangsynth-store", JSON.stringify(getState()));
    console.log("✅ Silent save to IndexedDB complete.");
  } catch (err) {
    console.warn("⚠️ Failed to persist to IndexedDB:", err);
  }
};

// const persistToIndexedDB = async () => {
//   try {
//     await indexedDBStorage.setItem('auldlangsynth-store', JSON.stringify(get()));
//   } catch (e) {
//     console.warn('Silent persist failed:', e);
//   }
// };

interface AppState {
    files: AppFile[];
    embeddings: EmbeddingResult[];
    embeddingLookup: Record<string, EmbeddingResult>;
    embeddingsHydrated: boolean;
    embeddingsHydratedSampleCount: number;
    embeddingsNextOffset: string | number | null;
    embeddingsLoadingMore: boolean;
    dataset: DatasetRecord[];
    customProfiles: DatasetProfile[];
    metrics: SystemMetrics;
    vectorDbStatus: {
        reachable: boolean;
        lastChecked: number | null;
    };
    generationStatus: GenerationStatus;
    config: AppConfig;
    testResult: TestResult | null;
    datasetProfileId: DatasetProfileId;
    themeId: ThemeId;
    customTheme: CustomTheme | null;
    retainEvaluationsOnReset: boolean;
    
    perProfilePopulation: Record<DatasetProfileId, boolean>;
    augmentationQueue: AugmentationTask[];
    augmentationResults: AugmentationResult[];
    enqueueAugmentationTask: (text: string, config: AugmentationConfig, profileId?: DatasetProfileId) => string | null;
    processAugmentations: () => Promise<void>;
    
    // Judge-specific state
    datasetForJudging: AlpacaRecord[] | null;
    judgingFileName: string | null;
    evaluatedDataset: EvaluatedAlpacaRecord[];
    evaluationMetrics: {
        avgAccuracy: number;
        avgCompleteness: number;
        avgClarity: number;
        avgOverall: number;
    };
    judgeRuns: JudgeRun[];
    evaluationController: EvaluationController;
    evaluationQueue: AlpacaRecord[];
    autoRefineController: AutoRefineController;
    autoRefineQueue: AutoRefineTask[];
    negativeSamplesController: AutoRefineController;
    closeTheLoopStatus: {
        state: 'idle' | 'generating_started' | 'generating_finished' | 'judging_started' | 'judging_finished' | 'refining_started' | 'refining_finished' | 'stopping';
        currentSample: AlpacaRecord | null;
        lastEvaluation: EvaluationResult | null;
        loopCount: number;
    };

    fileHandleForDataset?: FileSystemFileHandle | null;
    telemetry: TelemetryEvent[];
    telemetrySummary: TelemetrySummary;
    embeddingSimilarityCache: Record<string, string[]>;
    fileHashIndex: Record<string, string>;
    generationRuntime: {
        tasks: Array<{ fileName: string; embeddingIds: string[] }>;
        cursor: number;
    } | null;

    conversations: ConversationRecord[];
    appendDatasetRecords: (records: DatasetRecord[]) => void;
    removeDatasetRecords: (ids: string[]) => void;
    addFile: (file: File) => Promise<{ fileId: string; duplicateOf?: string; reused: boolean }>;
    removeFile: (id: string) => void;
    startFileProcessing: (fileId: string, options?: { releaseAfterProcessing?: boolean }) => Promise<void>;
    scrapeAndProcessUrl: (
    url: string,
    config: AppConfig,
    onProgress: (progress: number) => void,
    scrapeOptions: {
        pattern: string;
        includeKeywords: string[];
        excludeKeywords: string[];
        includeSelector: string;
        excludeSelector: string;
        allowExternal: boolean;
        crawlDepth?: number;
        maxPages?: number;
    }
) => Promise<EmbeddingResult[]>;    
    ingestTranscription: (options: { text: string; source?: string; pushToVectorDb?: boolean; chunkSize?: number; chunkOverlap?: number; chunkingMode?: ChunkingMode }) => Promise<{ embeddings: EmbeddingResult[]; fileId: string }>;
    // Generation actions
    startGeneration: (persona?: string) => void;
    pauseGeneration: () => void;
    resumeGeneration: () => void;
    stopGeneration: () => void;
    generateNewSample: () => Promise<void>;
    generateNegativeSamples: (sampleSize: number) => Promise<void>;
    generateConversations: (sampleSize: number) => Promise<void>;
    
    // Judge actions
    loadJsonlForJudging: (file: File) => Promise<void>;
    clearDatasetForJudging: () => void;
    runEvaluation: (sampleSize: number) => Promise<void>;
    runEvaluationFlagged: () => Promise<void>;
    resumeGenerationFromState: () => Promise<void>;
    applyTelemetryEvent: (event: TelemetryEvent) => void;

    // General actions
    updateConfig: (newConfig: Partial<AppConfig>) => void;
    setTestResult: (result: TestResult | null) => void;
    setEvaluationRetention: (retain: boolean) => void;
    clearEvaluationHistory: () => void;
    refineSample: (options: { recordId: string; instruction: string; guidance?: string }) => Promise<boolean>;
    autoRefineEvaluated: (options?: { threshold?: number }) => Promise<void>;
    pauseAutoRefine: () => void;
    resumeAutoRefine: () => Promise<void>;
    pauseEvaluationRun: () => void;
    resumeEvaluationRun: () => Promise<void>;
    startCloseTheLoop: () => Promise<void>;
    stopCloseTheLoop: () => void;
    clearEmbeddings: () => void;
    clearDataset: () => void;
    addCustomProfile: (profile: DatasetProfile) => void;
    removeCustomProfile: (id: string) => void;
    loadMoreEmbeddingsFromVectorDb: () => Promise<void>;
    setVectorDbEnabled: (enabled: boolean) => void;
    setVectorDbCollectionSize: (size: number) => void;
    checkVectorDbConnectivity: () => Promise<void>;
    hydrateEmbeddingsFromVectorDb: (force?: boolean) => Promise<void>;
    clearData: () => void;
    setVectorDbStatus: (reachable: boolean) => void;
    setDatasetProfile: (id: DatasetProfileId) => void;
    setTheme: (id: ThemeId) => void;
    setCustomTheme: (theme: CustomTheme) => void;
    saveDatasetToFile: (source?: 'judging' | 'main') => Promise<void>;

}

const initialConfig: AppConfig = {
    vllmHost: "http://localhost:8000",
    ollamaHost: "http://127.0.0.1:11434",
    koboldcppHost: "http://127.0.0.1:5001",
    apiKeyOpenAI: "",
    apiKeyGoogle: "",
    apiKeyOpenRouter: "",
    customOpenAIEndpoint: "",
    embeddingModel: { provider: 'ollama', name: 'nomic-embed-text' },
    teacherModel: { provider: 'vllm', name: "solidrust/Mistral-7B-Instruct-v0.3-AWQ" },
    judgeModel: { provider: 'vllm', name: "solidrust/Mistral-7B-Instruct-v0.3-AWQ" },
    teacherProviderOverride: undefined,
    vectorDb: {
        host: 'http://localhost:6333',
        apiKey: '',
        collectionName: 'auldlangsynth',
        vectorSize: 768,
        enabled: false,
        useTls: false,
    },
    rateLimits: {
        openai: { requestsPerMinute: 60 },
        google: { requestsPerMinute: 30 },
    },
    judgeAdapterId: 'builtin_llm',
    maxConcurrent: 5,
    teacherConcurrency: 5,
    judgeConcurrency: 3,
    contextChunks: 5,
    topK: 5,
    temperature: 0.7,
    topP: 0.9,
    modelTopK: 50,
    repetitionPenalty: 1.1,
    maxTokens: 2048,
    activeGrammar: '',
    useGrammar: false,
    numSamplesPerFile: 100,
    autoScaleSamplesPerFile: true,
    embeddingBatchSize: 16, // Safer default to prevent OOM errors
    chunkSize: 512, // Default chunk size
    chunkOverlap: 128, // Default chunk overlap
    chunkingMode: 'standard',
    judgeThreshold: 7,
    groundTruthPrompt: DATASET_PROFILES[DEFAULT_DATASET_PROFILE_ID].groundTruthPrompt,
    datasetProfileId: DEFAULT_DATASET_PROFILE_ID,
    autoInjectStrataPrompt: false,
    stratifiedNextAsk: '',
};

const initialGenerationStatus: GenerationStatus = {
    state: 'idle',
    progress: 0,
    message: 'Ready to generate.',
    currentFile: '',
    samplesGenerated: 0,
    totalSamplesToGenerate: 0,
};

const calculateAverageMetrics = (dataset: EvaluatedAlpacaRecord[]) => {
    if (dataset.length === 0) {
        return { avgAccuracy: 0, avgCompleteness: 0, avgClarity: 0, avgOverall: 0 };
    }
    const total = dataset.reduce((acc, item) => {
        acc.accuracy += item.evaluation.accuracy;
        acc.completeness += item.evaluation.completeness;
        acc.clarity += item.evaluation.clarity;
        acc.overall += item.evaluation.overall;
        return acc;
    }, { accuracy: 0, completeness: 0, clarity: 0, overall: 0 });

    return {
        avgAccuracy: total.accuracy / dataset.length,
        avgCompleteness: total.completeness / dataset.length,
        avgClarity: total.clarity / dataset.length,
        avgOverall: total.overall / dataset.length,
    };
};

export const useAppStore = create<AppState>()(
    persist(
        immer((set, get) => {
            let similarityCacheTimeout: ReturnType<typeof setTimeout> | null = null;
            const requestSimilarityCacheRebuild = (options?: { immediate?: boolean }) => {
                const immediate = options?.immediate ?? false;
                const flush = async () => {
                    similarityCacheTimeout = null;
                    const embeddings = get().embeddings;
                    const newCache = await recomputeSimilarityCache(embeddings);
                    set({ embeddingSimilarityCache: newCache });
                };
                if (immediate) {
                    if (similarityCacheTimeout) {
                        clearTimeout(similarityCacheTimeout);
                        similarityCacheTimeout = null;
                    }
                }
                if (immediate) {
                    flush();
                    return;
                }
                if (similarityCacheTimeout) return;
                similarityCacheTimeout = setTimeout(flush, 80);
            };

            const runEvaluationQueue = async (): Promise<void> => {
                if (evaluationQueueActive) return;
                evaluationQueueActive = true;
                try {
                    const getBaseWorkerCount = () => Math.max(1, Math.floor(get().config.maxConcurrent || 1));
                    const getJudgeWorkerCount = () => Math.max(1, Math.floor(get().config.judgeConcurrency || get().config.maxConcurrent || 1));
                    
                    const markRateLimit = () => {
                        const currentCap = adaptiveConcurrencyCap ?? getJudgeWorkerCount();
                        adaptiveConcurrencyCap = Math.max(1, Math.floor(currentCap / 2));
                        if (concurrencyRecoveryTimer) clearTimeout(concurrencyRecoveryTimer);
                        concurrencyRecoveryTimer = setTimeout(() => {
                            adaptiveConcurrencyCap = null; // Gradually recover
                        }, 60_000);
                    };

                    const computeWorkerCount = () => {
                        const base = getJudgeWorkerCount();
                        return adaptiveConcurrencyCap ? Math.min(base, adaptiveConcurrencyCap) : base;
                    };

                    let workerCount = computeWorkerCount();

                    const worker = async () => {
                        while (true) {
                            let sample: AlpacaRecord | null = null;
                            set(state => {
                                if (state.evaluationController.state !== 'running') {
                                    sample = null;
                                    return;
                                }
                                const next = state.evaluationQueue.shift();
                                if (next) {
                                    sample = cloneRecord(next);
                                } else {
                                    sample = null;
                                }
                            });

                            if (!sample) break;

                            try {
                                const config = get().config;
                                const groundTruth = (sample as any).groundTruth ?? sample.input ?? sample.output ?? '';
                                const evaluation = await api.judgeAnswer(sample, config, groundTruth);
                                const evaluatedRecord: EvaluatedAlpacaRecord = { ...sample, groundTruth, evaluation };
                                set(state => {
                                    const prevCount = state.evaluatedDataset.length;
                                    state.evaluatedDataset.push(evaluatedRecord);
                                    const nextCount = prevCount + 1;
                                    const prevMetrics = state.evaluationMetrics;
                                    state.evaluationMetrics = {
                                        avgAccuracy: (prevMetrics.avgAccuracy * prevCount + evaluation.accuracy) / nextCount,
                                        avgCompleteness: (prevMetrics.avgCompleteness * prevCount + evaluation.completeness) / nextCount,
                                        avgClarity: (prevMetrics.avgClarity * prevCount + evaluation.clarity) / nextCount,
                                        avgOverall: (prevMetrics.avgOverall * prevCount + evaluation.overall) / nextCount,
                                    };
                                    state.evaluationController.processed += 1;
                                    const run = state.judgeRuns.find(r => r.id === state.evaluationController.runId);
                                    if (run) {
                                        run.avgScore = state.evaluationMetrics.avgOverall;
                                    }
                                });
                            } catch (error) {
                                console.error('Failed to evaluate sample:', error);
                                const message = error instanceof Error ? error.message : String(error);
                                set(state => {
                                    state.evaluationController.lastError = message;
                                    state.evaluationController.processed += 1;

                                    if (sample) {
                                        const prevCount = state.evaluatedDataset.length;
                                        const fallbackEvaluation = {
                                            accuracy: 0,
                                            completeness: 0,
                                            clarity: 0,
                                            overall: 0,
                                            feedback: `Evaluation failed: ${message}`,
                                            isFlagged: true,
                                        };
                                        state.evaluatedDataset.push({
                                            ...sample,
                                            groundTruth: 'Ground truth unavailable due to evaluation error.',
                                            evaluation: fallbackEvaluation,
                                        });
                                        const nextCount = prevCount + 1;
                                        if (nextCount === 1) {
                                            state.evaluationMetrics = {
                                                avgAccuracy: fallbackEvaluation.accuracy,
                                                avgCompleteness: fallbackEvaluation.completeness,
                                                avgClarity: fallbackEvaluation.clarity,
                                                avgOverall: fallbackEvaluation.overall,
                                            };
                                        } else {
                                            state.evaluationMetrics.avgAccuracy = (state.evaluationMetrics.avgAccuracy * prevCount) / nextCount;
                                            state.evaluationMetrics.avgCompleteness = (state.evaluationMetrics.avgCompleteness * prevCount) / nextCount;
                                            state.evaluationMetrics.avgClarity = (state.evaluationMetrics.avgClarity * prevCount) / nextCount;
                                            state.evaluationMetrics.avgOverall = (state.evaluationMetrics.avgOverall * prevCount) / nextCount;
                                        }
                                        const run = state.judgeRuns.find(r => r.id === state.evaluationController.runId);
                                        if (run) {
                                            run.avgScore = state.evaluationMetrics.avgOverall;
                                        }
                                    }
                                });
                                if (error instanceof ApiError && error.isRateLimit) {
                                    markRateLimit();
                                }
                            }
                        }
                    };

                    await Promise.all(Array.from({ length: workerCount }, () => worker()));

                    set(state => {
                        if (state.evaluationController.state === 'running') {
                            state.evaluationQueue = [];
                            state.evaluationController.state = 'completed';
                            const run = state.judgeRuns.find(r => r.id === state.evaluationController.runId);
                            if (run) {
                                run.status = 'completed';
                                run.avgScore = state.evaluationMetrics.avgOverall;
                            }
                        }
                    });
                    await persistToIndexedDB(get);
                } finally {
                    evaluationQueueActive = false;
                }
            };

            const runVectorSyncQueue = async (): Promise<void> => {
                if (vectorSyncQueueActive) return;
                vectorSyncQueueActive = true;
                const processTask = async (task: VectorSyncTask): Promise<void> => {
                    const { fileId, embeddings, vectorConfig, releaseAfterProcessing } = task;
                    const totalEmbeddings = Math.max(1, embeddings.length);
                    try {
                        const vectorSizeHint = embeddings[0]?.embedding.length;
                        if (vectorSizeHint && vectorSizeHint !== vectorConfig.vectorSize) {
                            set(state => {
                                state.config.vectorDb.vectorSize = vectorSizeHint;
                            });
                        }
                        await vectorDbApi.ensureCollection(vectorConfig, { expectedVectorSize: vectorSizeHint });
                        const computeSyncBatchSize = () => {
                            if (totalEmbeddings > 6000) return 16;
                            if (totalEmbeddings > 4000) return 24;
                            if (totalEmbeddings > 2500) return 32;
                            if (totalEmbeddings > 1500) return 48;
                            return Math.min(64, Math.max(16, totalEmbeddings));
                        };
                        const batchSize = computeSyncBatchSize();
                        let synced = 0;
                        for (const chunk of chunkArray(embeddings, batchSize)) {
                            const chunkMapping = await vectorDbApi.upsertEmbeddings(vectorConfig, chunk);
                            const mappingById = new Map(chunkMapping.map(item => [item.localId, item.vectorDbId]));
                            synced += chunk.length;
                            const syncProgress = 95 + (synced / totalEmbeddings) * 5;
                            set(state => {
                                mappingById.forEach((vectorDbId, embeddingId) => {
                                    const embedding = state.embeddingLookup[embeddingId];
                                    if (embedding) {
                                        embedding.inVectorDb = true;
                                        embedding.vectorDbId = vectorDbId;
                                    }
                                });
                                const target = state.files.find(f => f.id === fileId);
                                if (target && (shouldUpdateFileProgress(fileId, syncProgress) || syncProgress >= 99.5)) {
                                    target.progress = Math.min(100, syncProgress);
                                }
                            });
                            await yieldToBrowser();
                        }
                        set(state => {
                            const target = state.files.find(f => f.id === fileId);
                            if (target) {
                                target.status = 'done';
                                target.progress = 100;
                                target.error = undefined;
                                if (releaseAfterProcessing) {
                                    target.contentPreview = undefined;
                                    target.file = null;
                                    target.sourceReleased = true;
                                }
                            }
                        });
                        throttledProgressMap.delete(fileId);
                        get().setVectorDbStatus(true);
                    } catch (error) {
                        console.error('Failed to sync embeddings with vector DB:', error);
                        set(state => {
                            const target = state.files.find(f => f.id === fileId);
                            if (target) {
                                target.status = 'error';
                                target.error = error instanceof Error ? error.message : String(error);
                            }
                        });
                        throttledProgressMap.delete(fileId);
                        get().setVectorDbStatus(false);
                    }
                };

                try {
                    while (true) {
                        const task = vectorSyncQueue.shift();
                        if (!task) break;
                        await processTask(task);
                    }
                } finally {
                    vectorSyncQueueActive = false;
                    if (vectorSyncQueue.length > 0) {
                        void runVectorSyncQueue();
                    }
                }
            };

            const enqueueVectorSyncTask = (task: VectorSyncTask) => {
                vectorSyncQueue.push(task);
                if (!vectorSyncQueueActive) {
                    void runVectorSyncQueue();
                }
            };

            const runAutoRefineQueue = async (): Promise<void> => {
                if (autoRefineQueueActive) return;
                autoRefineQueueActive = true;
                try {
                    const teacherConcurrency = get().config.teacherConcurrency ?? get().config.maxConcurrent ?? 1;
                    const workerCount = Math.max(1, Math.min(teacherConcurrency, 8));

                    const worker = async () => {
                        while (true) {
                            let task: AutoRefineTask | undefined;
                            set(state => {
                                if (state.autoRefineController.state !== 'running') {
                                    task = undefined;
                                    return;
                                }
                                const next = state.autoRefineQueue.shift();
                                task = next ? { ...next } : undefined;
                            });

                            if (!task) break;

                            const result = await get().refineSample({
                                recordId: task.recordId,
                                instruction: task.instruction,
                                guidance: task.guidance,
                            });

                            set(state => {
                                state.autoRefineController.processed += 1;
                                if (result) state.autoRefineController.successCount += 1;
                                else state.autoRefineController.failureCount += 1;
                            });
                        }
                    };

                    await Promise.all(Array.from({ length: workerCount }, () => worker()));

                    set(state => {
                        if (state.autoRefineController.state === 'running') {
                            state.autoRefineQueue = [];
                            state.autoRefineController.state = 'completed';
                            const { successCount, failureCount } = state.autoRefineController;
                            state.testResult = {
                                success: failureCount === 0,
                                title: 'Auto Refinement Completed',
                                message:
                                    successCount > 0
                                        ? `Regenerated ${successCount} sample${successCount === 1 ? '' : 's'}.` +
                                          (failureCount
                                              ? ` ${failureCount} sample${failureCount === 1 ? ' was' : 's were'} skipped due to errors.`
                                              : '')
                                        : 'All candidates were skipped due to errors. Check logs for details.',
                            };
                        }
                    });
                    await persistToIndexedDB(get);
                } finally {
                    autoRefineQueueActive = false;
                }
            };

    return {
    files: [],
    embeddings: [],
    embeddingLookup: {},
    embeddingsHydrated: false,
    embeddingsHydratedSampleCount: 0,
    embeddingsNextOffset: null,
    embeddingsLoadingMore: false,
    dataset: [],
    customProfiles: [],
    metrics: { rate: 0, tasks: 0 },
    vectorDbStatus: { reachable: false, lastChecked: null },
    generationStatus: initialGenerationStatus,
    config: initialConfig,
    testResult: null,
    datasetProfileId: DEFAULT_DATASET_PROFILE_ID,
    themeId: 'cyber',
    customTheme: DEFAULT_CUSTOM_THEME,
    retainEvaluationsOnReset: true,
    
    datasetForJudging: null,
    judgingFileName: null,
    evaluatedDataset: [],
    evaluationMetrics: createInitialEvaluationMetrics(),
    judgeRuns: [],
    evaluationController: createInitialEvaluationController(),
    evaluationQueue: [],
    autoRefineController: createInitialAutoRefineController(),
    autoRefineQueue: [],
    negativeSamplesController: createInitialAutoRefineController(),
    closeTheLoopStatus: {
        state: 'idle',
        currentSample: null,
        lastEvaluation: null,
        loopCount: 0,
    },
    fileHandleForDataset: null,
    telemetry: [],
    telemetrySummary: { providerStats: {} },
    embeddingSimilarityCache: {},
    fileHashIndex: {},
    generationRuntime: null,
    conversations: [],
    perProfilePopulation: Object.values(DATASET_PROFILES).reduce((acc: Record<DatasetProfileId, boolean>, p: any) => { acc[p.id] = true; return acc; }, {} as Record<DatasetProfileId, boolean>),
    augmentationQueue: [],
    augmentationResults: [],
    addFile: async (file: File) => {
        const relativePath =
            typeof (file as { webkitRelativePath?: string }).webkitRelativePath === 'string' &&
            (file as { webkitRelativePath?: string }).webkitRelativePath.length > 0
                ? (file as { webkitRelativePath?: string }).webkitRelativePath
                : undefined;

        const hash = await hashFileContents(file);
        const existingId = get().fileHashIndex[hash];
        if (existingId) {
            const existingFile = get().files.find(f => f.id === existingId);
            if (existingFile && existingFile.status === 'done' && (existingFile.embeddingCount ?? 0) > 0) {
                console.info(`[dedupe] Reusing existing upload "${existingFile.name}" for ${file.name}`);
                return { fileId: existingId, duplicateOf: existingId, reused: true };
            }
        }

        const newFile: AppFile = {
            id: generateId(),
            name: file.name,
            size: file.size,
            file,
            status: 'idle',
            progress: 0,
            pages: 0,
            relativePath,
            chunkCount: 0,
            embeddingCount: 0,
            sourceReleased: false,
            hash,
            duplicateOf: existingId,
        };
        set(state => {
            state.files.push(newFile);
            state.fileHashIndex[hash] = newFile.id;
        });
        return { fileId: newFile.id, duplicateOf: existingId, reused: false };
    },

    removeFile: (id: string) => {
        set(state => {
            const fileToRemove = state.files.find(f => f.id === id);
            const removedEmbeddings = state.embeddings.filter(e => e.fileId === id);
            if (removedEmbeddings.length > 0) {
                releaseEmbeddingResults(removedEmbeddings);
            }
            state.files = state.files.filter(f => f.id !== id);
            state.embeddings = state.embeddings.filter(e => e.fileId !== id);
            removedEmbeddings.forEach(embedding => {
                delete state.embeddingLookup[embedding.id];
            });
            if (fileToRemove?.hash && state.fileHashIndex[fileToRemove.hash] === id) {
                delete state.fileHashIndex[fileToRemove.hash];
            }
        });
        requestSimilarityCacheRebuild();
    },

    startFileProcessing: async (fileId: string, options: { releaseAfterProcessing?: boolean } = {}) => {
        const { releaseAfterProcessing = false } = options;
        const { files, config } = get();
        const fileIndex = files.findIndex(f => f.id === fileId);
        if (fileIndex === -1) return;
        const getFileSnapshot = () => get().files.find(f => f.id === fileId);

        const alreadyProcessed = getFileSnapshot();
        if (alreadyProcessed && alreadyProcessed.status === 'done' && (alreadyProcessed.embeddingCount ?? 0) > 0) {
            console.info(`[dedupe] Skipping processing for ${alreadyProcessed.name} (already embedded).`);
            return;
        }

        try {
            set(state => {
                const target = state.files.find(f => f.id === fileId);
                if (!target) return;
                target.status = 'processing';
                target.progress = 0;
                target.error = undefined;
            });
            const updateFileProgress = (value: number) => {
                set(state => {
                    const target = state.files.find(f => f.id === fileId);
                    if (!target) return;
                    const next = Math.max(0, Math.min(100, value));
                    if (target.progress === next) return;
                    if (next < 99 && !shouldUpdateFileProgress(fileId, next)) return;
                    target.progress = next;
                });
            };

            // 1. Extract text from PDF
            const currentFileEntry = getFileSnapshot();
            const fileObj = currentFileEntry?.file;
            if (!fileObj) {
                set(state => {
                    const target = state.files.find(f => f.id === fileId);
                    if (!target) return;
                    target.status = 'error';
                    target.progress = 0;
                    target.error = 'Original file data is no longer available for processing.';
                });
                return;
            }
            const fileNameLower = fileObj.name.toLowerCase();
            let extractedContent = '';
            let totalPages = 1;

            if (fileNameLower.endsWith('.pdf')) {
                const { content, pages } = await api.extractTextFromPdf(fileObj, (progress) => {
                    updateFileProgress(progress * 50);
                });
                extractedContent = content;
                totalPages = pages;
            } else if (fileNameLower.endsWith('.docx')) {
                const { content } = await api.extractTextFromDocx(fileObj, progress => {
                    updateFileProgress(progress * 50);
                });
                extractedContent = content;
                totalPages = 1;
            } else if (fileNameLower.endsWith('.md')) {
                const { content } = await api.extractTextFromMarkdown(fileObj, progress => {
                    updateFileProgress(progress * 50);
                });
                extractedContent = content;
                totalPages = 1;
            } else if (fileNameLower.endsWith('.txt')) {
                const { content } = await api.extractTextFromTxt(fileObj, progress => {
                    updateFileProgress(progress * 50);
                });
                extractedContent = content;
                totalPages = 1;
            } else if (fileNameLower.endsWith('.html') || fileNameLower.endsWith('.htm')) {
                const { content } = await api.extractTextFromHtml(fileObj, progress => {
                    updateFileProgress(progress * 50);
                });
                extractedContent = content;
                totalPages = 1;
            } else if (fileNameLower.endsWith('.json')) {
                const { content } = await api.extractTextFromJson(fileObj, progress => {
                    updateFileProgress(progress * 50);
                });
                extractedContent = content;
                totalPages = 1;
            } else {
                throw new Error(`Unsupported file type: ${fileObj.name}`);
            }

            const previewLimit = 1500;
            const preview =
                extractedContent.length > previewLimit
                    ? `${extractedContent.slice(0, previewLimit)}…`
                    : extractedContent;
            set(state => {
                const target = state.files.find(f => f.id === fileId);
                if (!target) return;
                target.pages = totalPages;
                target.contentPreview = preview;
            });

            const buildChunkStrategies = (charLength: number) => {
                const base = [
                    { target: 1200, overlap: 200 },
                    { target: 900, overlap: 150 },
                    { target: 600, overlap: 120 },
                    { target: 420, overlap: 80 },
                    { target: 300, overlap: 60 },
                    { target: 200, overlap: 40 },
                    { target: 150, overlap: 30 },
                    { target: 90, overlap: 20 },
                    { target: 60, overlap: 16 },
                    { target: 45, overlap: 12 },
                    { target: 30, overlap: 8 },
                ];

                if (charLength > 600_000) {
                    return [
                        { target: 3200, overlap: 400 },
                        { target: 2400, overlap: 320 },
                        { target: 1800, overlap: 240 },
                        { target: 1400, overlap: 200 },
                        ...base,
                    ];
                }
                if (charLength > 360_000) {
                    return [
                        { target: 2200, overlap: 280 },
                        { target: 1600, overlap: 210 },
                        { target: 1200, overlap: 170 },
                        ...base,
                    ];
                }
                if (charLength > 220_000) {
                    return [
                        { target: 1600, overlap: 200 },
                        { target: 1200, overlap: 160 },
                        { target: 900, overlap: 130 },
                        ...base,
                    ];
                }
                if (charLength > 150_000) {
                    return [
                        { target: 1400, overlap: 180 },
                        { target: 1000, overlap: 140 },
                        ...base,
                    ];
                }
                return base;
            };
            const chunkStrategies = buildChunkStrategies(extractedContent.length);
            const chunkingMode: ChunkingMode = config.chunkingMode ?? 'standard';
            const desiredMaxChunks = Math.max(600, Math.min(2000, Math.floor(extractedContent.length / 180)));
            const charChunkSizes = extractedContent.length > 400_000
                ? [3600, 2400, 1800, 1200, 800, 600, 400, 240, 160, 120, 80, 60, 45, 30, 20, 12, 8]
                : extractedContent.length > 220_000
                ? [2200, 1600, 1200, 900, 600, 420, 300, 200, 150, 90, 60, 45, 30, 20, 12, 8]
                : [1200, 800, 600, 400, 240, 160, 120, 80, 60, 45, 30, 20, 12, 8];

            const computeChunksWithStrategies = async (strategies: Array<{ target: number; overlap: number }>): Promise<string[]> => {
                if (!strategies.length) return [];
                const workerChunks = await chunkTextOffThread({
                    text: extractedContent,
                    maxChunks: desiredMaxChunks,
                    strategies,
                    charFallbackSizes: [],
                    mode: chunkingMode,
                });
                if (workerChunks && workerChunks.length) return workerChunks;
                for (const strategy of strategies) {
                    let attemptChunks =
                        chunkingMode === 'semantic'
                            ? splitTextIntoSemanticChunks(extractedContent, strategy.target, strategy.overlap)
                            : splitTextIntoChunks(extractedContent, strategy.target, strategy.overlap);
                    if (attemptChunks.length === 0) continue;
                    attemptChunks = enforceChunkCap(attemptChunks, desiredMaxChunks);
                    if (attemptChunks.length) return attemptChunks;
                }
                return [];
            };

            const computeChunksFromCharSizes = async (sizes: number[]): Promise<string[]> => {
                if (!sizes.length) return [];
                const workerChunks = await chunkTextOffThread({
                    text: extractedContent,
                    maxChunks: desiredMaxChunks,
                    strategies: [],
                    charFallbackSizes: sizes,
                    mode: chunkingMode,
                });
                if (workerChunks && workerChunks.length) return workerChunks;
                for (const size of sizes) {
                    const charChunks: string[] = [];
                    for (let idx = 0; idx < extractedContent.length; idx += size) {
                        const slice = extractedContent.slice(idx, idx + size).trim();
                        if (slice.length > 0) {
                            charChunks.push(slice);
                        }
                    }
                    if (charChunks.length === 0) continue;
                    const capped = enforceChunkCap(charChunks, desiredMaxChunks);
                    if (capped.length) return capped;
                }
                return [];
            };

            let finalEmbeddings: EmbeddingResult[] | null = null;
            let finalChunkCount = 0;
            let lastChunkError: unknown = null;

            const attemptEmbedding = async (chunks: string[]) => {
                if (!chunks.length) {
                    throw new Error('No chunks were generated for embedding.');
                }

                set(state => {
                    const target = state.files.find(f => f.id === fileId);
                    if (!target) return;
                    target.status = 'embedding';
                    target.chunkCount = chunks.length;
                });
                updateFileProgress(50);

                const embeddings = await api.generateEmbeddings(chunks, fileId, config, (progress) => {
                    updateFileProgress(50 + progress * 50);
                });

                return embeddings;
            };

            for (const strategy of chunkStrategies) {
                const attemptChunks = await computeChunksWithStrategies([strategy]);
                if (attemptChunks.length === 0) continue;
                finalChunkCount = attemptChunks.length;

                try {
                    finalEmbeddings = await attemptEmbedding(attemptChunks);
                    break;
                } catch (error) {
                    lastChunkError = error;
                    const message = (error instanceof Error ? error.message : String(error)).toLowerCase();
                    const contextLimitHit =
                        message.includes('context length') ||
                        message.includes('sequence') ||
                        (message.includes('token') && message.includes('length'));

                    if (contextLimitHit) {
                        console.warn(
                            `Embedding input exceeded model context with target length ${strategy.target}. Retrying with smaller chunks.`
                        );
                        await new Promise(resolve => setTimeout(resolve, 150));
                        continue;
                    }

                    throw error;
                }
            }

            if (!finalEmbeddings) {
                const charChunks = await computeChunksFromCharSizes(charChunkSizes);
                if (charChunks.length) {
                    try {
                        finalEmbeddings = await attemptEmbedding(charChunks);
                        finalChunkCount = charChunks.length;
                    } catch (error) {
                        lastChunkError = error;
                        const message = (error instanceof Error ? error.message : String(error)).toLowerCase();
                        const contextLimitHit =
                            message.includes('context length') ||
                            message.includes('sequence') ||
                            (message.includes('token') && message.includes('length'));

                        if (!contextLimitHit) {
                            throw error;
                        }
                        await new Promise(resolve => setTimeout(resolve, 150));
                    }
                }
            }

            if (!finalEmbeddings) {
                throw (lastChunkError instanceof Error
                    ? lastChunkError
                    : new Error('Unable to generate embeddings for this file with the available chunk sizes.'));
            }

            extractedContent = '';

            set(state => {
                if (state.embeddings.length) {
                    const removed = state.embeddings.filter(e => e.fileId === fileId);
                    if (removed.length) {
                        releaseEmbeddingResults(removed);
                    }
                    state.embeddings = state.embeddings.filter(e => e.fileId !== fileId);
                    removed.forEach(embedding => {
                        delete state.embeddingLookup[embedding.id];
                    });
                }
                state.embeddings.push(...finalEmbeddings);
                finalEmbeddings.forEach(embedding => {
                    state.embeddingLookup[embedding.id] = embedding;
                });
                const target = state.files.find(f => f.id === fileId);
                if (!target) return;
                const needsVectorSync = config.vectorDb.enabled;
                target.status = needsVectorSync ? 'syncing' : 'done';
                target.progress = needsVectorSync ? 95 : 100;
                target.embeddingCount = finalEmbeddings.length;
                target.chunkCount = finalChunkCount;
                target.processedAt = Date.now();
                target.error = undefined;
                if (target.hash) {
                    state.fileHashIndex[target.hash] = fileId;
                }
                state.embeddingsHydrated = true;
                state.embeddingsHydratedSampleCount = state.embeddings.length;
            });
            requestSimilarityCacheRebuild();

            if (config.vectorDb.enabled) {
                enqueueVectorSyncTask({
                    fileId,
                    embeddings: finalEmbeddings,
                    vectorConfig: { ...config.vectorDb },
                    releaseAfterProcessing,
                });
            } else {
                set(state => {
                    const target = state.files.find(f => f.id === fileId);
                    if (target) {
                        target.status = 'done';
                        target.progress = 100;
                        if (releaseAfterProcessing) {
                            target.contentPreview = undefined;
                            target.file = null;
                            target.sourceReleased = true;
                        }
                    }
                });
            }

        } catch (error) {
            console.error("Failed to process file:", error);
            set(state => {
                const target = state.files.find(f => f.id === fileId);
                if (!target) return;
                target.status = 'error';
                target.error = error instanceof Error ? error.message : String(error);
            });
        }
    },

 // 🔥 PUT IT HERE — replacing your old version
        scrapeAndProcessUrl: async (
            url: string,
            config: AppConfig,
            onProgress: (progress: number) => void,
            scrapeOptions: {
                pattern: string;
                includeKeywords: string[];
                excludeKeywords: string[];
                includeSelector: string;
                excludeSelector: string;
                allowExternal: boolean;
                crawlDepth?: number;
                maxPages?: number;
            }
        ): Promise<EmbeddingResult[]> => {

            try {
                onProgress(5);

                const response = await fetch("/api/scrape", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        url,
                        ...scrapeOptions
                    })
                });

                const statusDetails = `${response.status} ${response.statusText || ""}`.trim();
                const rawBody = await response.text();

                if (!response.ok) {
                    let message = `Scrape failed (${statusDetails}).`;
                    try {
                        const parsed = JSON.parse(rawBody);
                        if (parsed?.message) message += ` ${parsed.message}`;
                    } catch {
                        if (rawBody) message += ` Response: ${rawBody.slice(0, 400)}`;
                    }
                    throw new Error(message);
                }

                let parsedText = "";
                try {
                    const parsedJson = JSON.parse(rawBody);
                    parsedText = parsedJson?.text ?? "";
                } catch (parseError) {
                    throw new Error(`Scrape response was not valid JSON (${statusDetails}). Body: ${rawBody.slice(0, 400)}`);
                }

                if (!parsedText || parsedText.trim().length === 0) {
                    throw new Error("Scraper returned no text content. Check path wildcard, depth, and site access (may require different selectors or a User-Agent).");
                }

                onProgress(40);

                const mode: ChunkingMode = config.chunkingMode ?? "standard";
                const chunks =
                    mode === "semantic"
                        ? splitTextIntoSemanticChunks(parsedText, config.chunkSize, config.chunkOverlap)
                        : splitTextIntoChunks(parsedText, config.chunkSize, config.chunkOverlap);

                if (!chunks.length) {
                    throw new Error("Scraped text produced zero chunks. Try loosening selectors/keywords or reducing exclusions.");
                }

                onProgress(55);

                const fileId = `url_${generateId()}`;

                const embeddings = await api.generateEmbeddings(
                    chunks,
                    fileId,
                    config,
                    (p) => onProgress(55 + p * 45)
                );

                onProgress(100);

                set((state) => {
                    state.embeddings.push(...embeddings);
                    embeddings.forEach((e) => {
                        state.embeddingLookup[e.id] = e;
                    });
                });

                return embeddings;

            } catch (error: any) {
                console.error("scrapeAndProcessUrl failed:", error);
                throw new Error(error.message || "Failed to scrape and process URL. Check console for details.");
            }
        },

        ingestTranscription: async ({ text, source, pushToVectorDb = false, chunkSize, chunkOverlap, chunkingMode }) => {
            const normalized = (text ?? '').trim();
            if (!normalized) {
                throw new Error('No transcript provided to embed.');
            }

            const config = get().config;
            const effectiveChunkSize = Math.max(64, Math.floor(chunkSize ?? config.chunkSize));
            const effectiveChunkOverlap = Math.max(0, Math.floor(chunkOverlap ?? config.chunkOverlap));
            const mode: ChunkingMode = chunkingMode ?? config.chunkingMode ?? 'standard';
            const chunks =
                mode === 'semantic'
                    ? splitTextIntoSemanticChunks(normalized, effectiveChunkSize, effectiveChunkOverlap)
                    : splitTextIntoChunks(normalized, effectiveChunkSize, effectiveChunkOverlap);
            if (!chunks.length) {
                throw new Error('Transcript could not be split into chunks for embedding.');
            }

            const fileId = `transcript_${generateId()}`;
            const embeddings = await api.generateEmbeddings(chunks, fileId, config, () => {});

            set(state => {
                state.embeddings.push(...embeddings);
                embeddings.forEach(e => {
                    state.embeddingLookup[e.id] = e;
                });
            });
            requestSimilarityCacheRebuild({ immediate: true });

            if (pushToVectorDb && config.vectorDb.enabled) {
                const vectorConfig = { ...config.vectorDb };
                const vectorSizeHint = embeddings[0]?.embedding?.length;
                if (vectorSizeHint && vectorConfig.vectorSize !== vectorSizeHint) {
                    set(state => { state.config.vectorDb.vectorSize = vectorSizeHint; });
                }

                try {
                    await vectorDbApi.ensureCollection(vectorConfig, { expectedVectorSize: vectorSizeHint });
                    const mapping = await vectorDbApi.upsertEmbeddings(vectorConfig, embeddings);
                    const idMap = new Map(mapping.map(item => [item.localId, item.vectorDbId]));

                    set(state => {
                        embeddings.forEach(embedding => {
                            const vectorId = idMap.get(embedding.id);
                            if (!vectorId) return;
                            const target = state.embeddingLookup[embedding.id];
                            if (target) {
                                target.inVectorDb = true;
                                target.vectorDbId = vectorId;
                            }
                        });
                    });
                    get().setVectorDbStatus(true);
                } catch (error) {
                    get().setVectorDbStatus(false);
                    throw error instanceof Error ? error : new Error(String(error));
                }
            }

            return { embeddings, fileId: source ? `${fileId}:${source}` : fileId };
        },

        startGeneration: async (persona?: string) => {
            const { files, config, embeddings, generationStatus } = get();
            if (generationStatus.state === 'running') return;

        const processableFiles = files.filter(f => f.status === 'done' && (f.embeddingCount ?? 0) > 0);
        if (processableFiles.length === 0 && embeddings.length === 0) {
            set(state => { state.generationStatus.message = "No processed files to generate from."; });
            return;
        }

        const tasks: Array<{ fileName: string; embeddings: EmbeddingResult[] }> = [];
        const autoScaleSamples = config.autoScaleSamplesPerFile ?? true;
        const maxSamplesPerFile = Math.max(1, config.numSamplesPerFile);
        const retrievalWindow = Math.max(1, config.contextChunks);

        const scheduleSamplesForEmbeddings = (label: string, fileEmbeddings: EmbeddingResult[]) => {
            if (!fileEmbeddings.length) return;
            let samplesForFile = maxSamplesPerFile;
            if (autoScaleSamples) {
                const estimatedByChunkVolume = Math.ceil(fileEmbeddings.length / retrievalWindow);
                samplesForFile = Math.max(1, Math.min(maxSamplesPerFile, estimatedByChunkVolume));
            }
            for (let i = 0; i < samplesForFile; i++) {
                tasks.push({ fileName: label, embeddings: fileEmbeddings });
            }
        };

        const processedFileIdSet = new Set<string>();
        for (const file of processableFiles) {
            processedFileIdSet.add(file.id);
            const fileEmbeddings = embeddings.filter(e => e.fileId === file.id);
            scheduleSamplesForEmbeddings(file.name, fileEmbeddings);
        }

        if (tasks.length === 0 && embeddings.length) {
            const grouped = new Map<string, EmbeddingResult[]>();
            for (const embedding of embeddings) {
                if (processedFileIdSet.has(embedding.fileId)) continue;
                if (!grouped.has(embedding.fileId)) {
                    grouped.set(embedding.fileId, []);
                }
                grouped.get(embedding.fileId)!.push(embedding);
            }

            for (const [fileId, fileEmbeddings] of grouped.entries()) {
                const fileName =
                    files.find(f => f.id === fileId)?.name
                    ?? (fileId && fileId !== 'unknown' ? `Embeddings from ${fileId}` : 'Hydrated Embeddings');
                scheduleSamplesForEmbeddings(fileName, fileEmbeddings);
            }
        }

        if (tasks.length === 0) {
            set(state => {
                state.generationStatus.message = embeddings.length
                    ? "No embeddings are associated with processed files. Try reprocessing files or rehydrate from Vector DB."
                    : "No embeddings available for processed files.";
                state.generationStatus.state = 'idle';
                state.generationStatus.progress = 0;
                state.generationStatus.totalSamplesToGenerate = 0;
            });
            return;
        }

        const totalSamples = tasks.length;
        set(state => {
            state.generationStatus = {
                state: 'running',
                progress: 0,
                message: 'Starting generation...',
                currentFile: tasks[0]?.fileName ?? '',
                samplesGenerated: 0,
                totalSamplesToGenerate: totalSamples,
            };
        });

        const generationLoop = async () => {
            let nextTaskIndex = 0;
            const teacherConcurrency = config.teacherConcurrency ?? config.maxConcurrent;
            const concurrency = Math.max(1, Math.min(teacherConcurrency, tasks.length));

            const worker = async () => {
                while (true) {
                    if (get().generationStatus.state === 'stopping') break;

                    const currentIndex = nextTaskIndex++;
                    if (currentIndex >= tasks.length) break;

                    const task = tasks[currentIndex];
                    if (!task) continue;

                    while (get().generationStatus.state === 'paused') {
                        if (get().generationStatus.state === 'stopping') break;
                        await new Promise(r => setTimeout(r, 500));
                    }

                    if (get().generationStatus.state === 'stopping') break;

                    const { config: conf, datasetProfileId: activeProfileId } = get();
                    const activeProfile = getDatasetProfile(activeProfileId);
                    const newRecord = await api.createSingleSample(
                        task.embeddings,
                        conf,
                        activeProfile,
                        conf.vectorDb?.enabled ? conf.vectorDb : null,
                        get().embeddingSimilarityCache,
                        persona
                    );
                    if (newRecord) {
                        set(state => {
                            state.dataset.unshift(newRecord);
                            const generated = state.generationStatus.samplesGenerated + 1;
                            state.generationStatus.samplesGenerated = generated;
                            state.generationStatus.progress = (generated / totalSamples) * 100;
                            state.generationStatus.message = `Generated ${generated}/${totalSamples} samples.`;
                            state.generationStatus.currentFile = task.fileName;
                        });
                    } else {
                        console.error("Sample generation returned null, skipping.");
                    }
                }
            };

            await Promise.all(Array.from({ length: concurrency }, () => worker()));

            const finalState = get().generationStatus.state;
            if (finalState !== 'stopping') {
                set(state => {
                    state.generationStatus.state = 'completed';
                    state.generationStatus.message = "Generation complete.";
                    state.generationStatus.currentFile = '';
                });
            } else {
                set(state => {
                    state.generationStatus.state = 'idle';
                    state.generationStatus.message = "Generation stopped.";
                    state.generationStatus.progress = 0;
                    state.generationStatus.currentFile = '';
                });
            }
        };

        generationLoop();
    },
    
    pauseGeneration: () => {
        set(state => { if (state.generationStatus.state === 'running') {
            state.generationStatus.state = 'paused';
            state.generationStatus.message = "Generation paused.";
        }});
    },

    resumeGeneration: () => {
        set(state => { if (state.generationStatus.state === 'paused') {
            state.generationStatus.state = 'running';
        }});
    },

    stopGeneration: () => {
        set(state => { if (state.generationStatus.state === 'running' || state.generationStatus.state === 'paused') {
            state.generationStatus.state = 'stopping';
            state.generationStatus.message = "Stopping generation...";
        }});
    },

    resumeGenerationFromState: async () => {
        console.warn('Resume generation from persisted state is not yet implemented.');
    },

    appendDatasetRecords: (records: DatasetRecord[]) => {
        if (!records?.length) return;
        set(state => {
            state.dataset = [...records, ...state.dataset];
        });
    },

    removeDatasetRecords: (ids: string[]) => {
        if (!ids?.length) return;
        const idSet = new Set(ids);
        set(state => {
            state.dataset = state.dataset.filter(record => !idSet.has(record.id));
        });
    },

    generateNewSample: async () => {
        const { embeddings, config } = get();
        if (embeddings.length === 0) {
            console.warn("Cannot generate sample, no embeddings available.");
            return;
        }
        const profile = getDatasetProfile(get().datasetProfileId);
        const newRecord = await api.createSingleSample(
            embeddings,
            config,
            profile,
            config.vectorDb?.enabled ? config.vectorDb : null,
            get().embeddingSimilarityCache
        );
        if (newRecord) {
            set(state => {
                state.dataset.unshift(newRecord);
            });
        }
    },

    generateNegativeSamples: async (sampleSize: number) => {
        const { dataset, config } = get();
        const alpacaSamples = dataset.filter((r): r is AlpacaRecord => 'instruction' in r);

        if (alpacaSamples.length === 0) {
            console.warn("Cannot generate negative samples, no instruction-based data available.");
            return;
        }

        const samples = alpacaSamples.slice(0, sampleSize);
        set(state => {
            state.negativeSamplesController = {
                ...createInitialAutoRefineController(),
                state: 'running',
                total: samples.length,
            };
        });

        for (const sample of samples) {
            try {
                const negativeOutput = await api.generateNegativeSample(sample, config);
                const newRecord: AlpacaRecord = {
                    ...sample,
                    id: generateId(),
                    output: negativeOutput,
                    metadata: {
                        ...sample.metadata,
                        is_negative_sample: true,
                    },
                };
                set(state => {
                    state.dataset.unshift(newRecord);
                    state.negativeSamplesController.processed++;
                    state.negativeSamplesController.successCount++;
                });
            } catch (error) {
                console.error(`Failed to generate negative sample for record ${sample.id}:`, error);
                set(state => {
                    state.negativeSamplesController.processed++;
                    state.negativeSamplesController.failureCount++;
                });
            }
        }

        set(state => {
            state.negativeSamplesController.state = 'completed';
        });
    },

    generateConversations: async (sampleSize: number) => {
        const { embeddings, config, dataset } = get();
        if (embeddings.length === 0) {
            console.warn("Cannot generate conversations, no embeddings available.");
            return;
        }

        const samplesToProcess = Math.min(sampleSize, embeddings.length);
        let nextIndex = 0;
        const worker = async () => {
            while (nextIndex < samplesToProcess) {
                const idx = nextIndex++;
                const embedding = embeddings[idx];
                const context = decodeChunkText(embedding.textBytes);
                try {
                    const turns = await api.generateConversation(context, config);
                    if (turns.length > 0) {
                        const newRecord: ConversationRecord = {
                            id: generateId(),
                            turns,
                            timestamp: Date.now(),
                            context,
                        };
                        set(state => {
                            state.conversations.unshift(newRecord);
                            const shouldPopulate = get().perProfilePopulation[get().datasetProfileId] ?? true;
                            if (shouldPopulate) {
                                state.dataset.unshift(newRecord);
                            }
                        });
                    }
                    // Update progress after each item, regardless of result
                    set(state => {
                        const generated = idx + 1;
                        state.generationStatus.samplesGenerated = generated;
                        state.generationStatus.progress = (generated / samplesToProcess) * 100;
                        state.generationStatus.message = `Generated ${generated}/${samplesToProcess} conversations.`;
                    });
                } catch (error) {
                    console.error(`Failed to generate conversation for embedding ${embedding.id}:`, error);
                }
            }
        };

        await worker();

        set(state => {
            state.generationStatus.state = 'completed';
        });
    },
    
    setDatasetProfile: (id: DatasetProfileId) => {
        set(state => {
            const previousProfile = getDatasetProfile(state.datasetProfileId);
            const nextProfile = getDatasetProfile(id);
            state.datasetProfileId = id;
            state.config.datasetProfileId = id;
            const currentPrompt = state.config.groundTruthPrompt?.trim();
            if (!currentPrompt || currentPrompt === previousProfile.groundTruthPrompt.trim()) {
                state.config.groundTruthPrompt = nextProfile.groundTruthPrompt;
            }
        });
    },
    
    setTheme: (id: ThemeId) => {
        if (!THEME_MAP[id]) return;
        set(state => {
            state.themeId = id;
        });
    },

    setCustomTheme: (theme: CustomTheme) => {
        set(state => {
            state.customTheme = theme;
            state.themeId = 'custom';
        });
    },
    
    setPopulateInDataset: (id: DatasetProfileId, value: boolean) => {
            set(state => {
                state.perProfilePopulation[id] = value;
            });
        },
        
    enqueueAugmentationTask: (text: string, config: AugmentationConfig, profileId?: DatasetProfileId) => {
            if (!text?.trim()) return null;
            const id = `aug_${Date.now()}_${Math.random().toString(36).slice(2)}`;
            set(state => {
                const list = (state as any).augmentationQueue ?? [];
                (state as any).augmentationQueue = [
                    ...list,
                    { id, text, profileId, config, status: 'queued', createdAt: Date.now() }
                ];
            });
            void (async () => {
                try {
                    await (get() as any).processAugmentations?.();
                } catch {
                    // swallow
                }
            })();
            return id;
        },
        
    processAugmentations: async () => {
            if (augmentationQueueActive) return;
            augmentationQueueActive = true;
            try {
                const _queue: any[] = (get() as any).augmentationQueue ?? [];
                while (_queue.length > 0) {
                    const head: any = _queue[0];
                    set((state: any) => {
                        state.augmentationQueue = (state.augmentationQueue ?? []).slice(1);
                    });
                    try {
                        const results = await (augmentTexts(head.text, head.config) as any);
                        const items = (Array.isArray(results) ? results : [results]).map((r: any) => ({
                            originalText: r.originalText ?? head.text,
                            augmentedTexts: r.augmentedTexts ?? (r as any).augmented ?? [],
                            strategy: (r.strategy ?? head.config.strategy) as AugmentationStrategy,
                        })) as AugmentationResult[];
                        set((state: any) => {
                            state.augmentationResults.push(...items);
                        });
                    } catch (error) {
                        console.error('Augmentation failed', error);
                    }
                    _queue.shift();
                }
            } finally {
                augmentationQueueActive = false;
            }
        },
    
    updateConfig: (newConfig: Partial<AppConfig>) => {
        set(state => {
            if (newConfig.datasetProfileId && newConfig.datasetProfileId !== state.datasetProfileId) {
                const previousProfile = getDatasetProfile(state.datasetProfileId);
                const nextProfile = getDatasetProfile(newConfig.datasetProfileId);
                state.datasetProfileId = newConfig.datasetProfileId;
                state.config.datasetProfileId = newConfig.datasetProfileId;
                const currentPrompt = state.config.groundTruthPrompt?.trim();
                if ((!newConfig.groundTruthPrompt || !newConfig.groundTruthPrompt.trim()) && currentPrompt === previousProfile.groundTruthPrompt.trim()) {
                    state.config.groundTruthPrompt = nextProfile.groundTruthPrompt;
                }
            }
            state.config = { ...state.config, ...newConfig };
        });
    },

    setTestResult: (result: TestResult | null) => {
        set({ testResult: result });
    },

    setEvaluationRetention: (retain: boolean) => {
        set(state => {
            state.retainEvaluationsOnReset = retain;
        });
    },

    clearEvaluationHistory: () => {
        set(state => {
            state.evaluatedDataset = [];
            state.evaluationMetrics = createInitialEvaluationMetrics();
            state.judgeRuns = [];
            state.evaluationController = createInitialEvaluationController();
            state.evaluationQueue = [];
            state.autoRefineController = createInitialAutoRefineController();
            state.autoRefineQueue = [];
            state.testResult = null;
        });
    },

/* ---------------------- Manual refinement ---------------------- */
refineSample: async ({ recordId, instruction, guidance }) => {
  const trimmedInstruction = instruction.trim();
  if (!trimmedInstruction) {
    console.warn("Cannot refine sample without a valid instruction.");
    return false;
  }

  const { evaluatedDataset, config } = get();
  const targetRecord = evaluatedDataset.find((r) => r.id === recordId);
  if (!targetRecord) {
    console.warn(`No evaluated record found with id ${recordId}`);
    return false;
  }

  if (!targetRecord.context) {
    console.warn("Cannot refine sample without context.");
    return false;
  }

  try {
    const newOutput = await api.generateAnswerWithGuidance(
      targetRecord.context,
      trimmedInstruction,
      guidance,
      config
    );

    const updatedTimestamp = Date.now();
    const updatedRecord: AlpacaRecord = {
      id: recordId,
      instruction: trimmedInstruction,
      input: targetRecord.input,
      output: newOutput,
      timestamp: updatedTimestamp,
      context: targetRecord.context,
      profileId: targetRecord.profileId,
      metadata: targetRecord.metadata,
    };

    set((state) => {
      const applyUpdate = (collection?: AlpacaRecord[] | null): boolean => {
        if (!collection) return false;
        const idx = collection.findIndex((item) => item.id === recordId);
        if (idx !== -1) {
          collection[idx] = {
            ...collection[idx],
            instruction: trimmedInstruction,
            output: newOutput,
            timestamp: updatedTimestamp,
            context: targetRecord.context,
          };
          return true;
        }
        return false;
      };

      const updatedPrimary = applyUpdate(state.dataset.filter((r): r is AlpacaRecord => 'instruction' in r));
      const updatedJudging = applyUpdate(state.datasetForJudging);

      if (!updatedPrimary && !updatedJudging) {
        state.dataset.unshift(updatedRecord);
      }

      state.evaluatedDataset = state.evaluatedDataset.filter((r) => r.id !== recordId);
      state.evaluationMetrics = calculateAverageMetrics(state.evaluatedDataset);
      state.testResult = {
        success: true,
        title: "Sample Refined",
        message:
          "Instruction updated and a new answer was generated. Rerun evaluation to score the refined sample.",
      };
    });

    await persistToIndexedDB(get);

    // // 💾 Silent autosave to IndexedDB (no popup)
    // try {
    //   await indexedDBStorage.setItem("auldlangsynth-store", JSON.stringify(get()));
    //   console.log(`✅ Silent autosave to IndexedDB after record ${recordId}`);
    // } catch (err) {
    //   console.warn("⚠️ Failed to persist to IndexedDB:", err);
    // }

    return true;
  } catch (error) {
    console.error("Failed to refine sample:", error);
    const message = error instanceof Error ? error.message : String(error);
    set((state) => {
      state.testResult = {
        success: false,
        title: "Refinement Failed",
        message,
      };
    });
    return false;
  }
},


/* ---------------------- Auto refinement ------------------------ */
autoRefineEvaluated: async (options = {}) => {
  const configuredThreshold = get().config.judgeThreshold ?? 7;
  const threshold = options.threshold ?? configuredThreshold;
  const baseProfile = getDatasetProfile(get().datasetProfileId);
  const evaluatedSnapshot = [...get().evaluatedDataset];
  const tasks: AutoRefineTask[] = [];

  for (const record of evaluatedSnapshot) {
    if (record.evaluation.isFlagged) {
      tasks.push({
        recordId: record.id,
        instruction: record.instruction,
        guidance: composeGuidanceForRecord(record, threshold, (record.profileId ? getDatasetProfile(record.profileId) : baseProfile).evaluationAxes),
      });
      continue;
    }
    const recordProfile = record.profileId ? getDatasetProfile(record.profileId) : baseProfile;
    const suggestions = buildMetricSuggestions(record, threshold, recordProfile.evaluationAxes);
    if (suggestions.length > 0) {
      tasks.push({
        recordId: record.id,
        instruction: record.instruction,
        guidance: composeGuidanceForRecord(record, threshold, recordProfile.evaluationAxes),
      });
    }
  }

  if (tasks.length === 0) {
    set(state => {
      state.testResult = {
        success: true,
        title: 'Auto Refinement',
        message: 'No samples met the criteria for automated refinement.',
      };
      state.autoRefineController = createInitialAutoRefineController();
      state.autoRefineQueue = [];
    });
    return;
  }

  set(state => {
    state.autoRefineQueue = tasks;
    state.autoRefineController = {
      ...createInitialAutoRefineController(),
      state: 'running',
      total: tasks.length,
    };
    state.testResult = null;
  });

  await runAutoRefineQueue();
},

pauseAutoRefine: () => {
  set(state => {
    if (state.autoRefineController.state === 'running') {
      state.autoRefineController.state = 'paused';
    }
  });
},

resumeAutoRefine: async () => {
  const { autoRefineController, autoRefineQueue } = get();
  if (autoRefineController.state !== 'paused') return;
  if (autoRefineQueue.length === 0) {
    set(state => {
      state.autoRefineController.state = 'completed';
    });
    return;
  }
  set(state => {
                state.autoRefineController.state = 'running';
            });
            await runAutoRefineQueue();
        },
    
                        startCloseTheLoop: async () => {
    
                            if (get().closeTheLoopStatus.state !== 'idle') return;
    
                    
    
                            const { embeddings, config } = get();
    
                            if (embeddings.length === 0) {
    
                                console.warn("Cannot start Close the Loop, no embeddings available.");
    
                                return;
    
                            }
    
                    
    
                            set(state => {
                                state.closeTheLoopStatus = {
                                    ...state.closeTheLoopStatus,
                                    state: 'generating_started',
                                    currentSample: null,
                                    lastEvaluation: null,
                                    loopCount: 0,
                                };
                            });
    
                    
    
                            const embeddingPool = [...embeddings];
    
                    
    
                                                        while (embeddingPool.length > 0) {
    
                    
    
                                
    
                    
    
                                                            if (get().closeTheLoopStatus.state === 'stopping') {
    
                    
    
                                
    
                    
    
                                                                break;
    
                    
    
                                
    
                    
    
                                                            }
    
                    
    
                                
    
                    
    
                                                            try {
    
                    
    
                                
    
                    
    
                                                                let sample = await api.createSingleSample(
    
                    
    
                                
    
                    
    
                                                                    embeddingPool,
    
                    
    
                                
    
                    
    
                                                                    config,
    
                    
    
                                
    
                    
    
                                                                    getDatasetProfile(get().datasetProfileId),
    
                    
    
                                
    
                    
    
                                                                    config.vectorDb?.enabled ? config.vectorDb : null,
    
                    
    
                                
    
                    
    
                                                                    get().embeddingSimilarityCache
    
                    
    
                                
    
                    
    
                                                                );
    
                    
    
                                
    
                    
    
                                                
    
                    
    
                                
    
                    
    
                                                                if (!sample) {
    
                    
    
                                
    
                    
    
                                                                    throw new Error("Failed to generate a sample.");
    
                    
    
                                
    
                    
    
                                                                }
    
                    
    
                                
    
                    
    
                                                
    
                    
    
                                
    
                    
    
                                                                set(state => {
    
                    
    
                                
    
                    
    
                                                                    state.closeTheLoopStatus.state = 'generating_finished';
    
                    
    
                                
    
                    
    
                                                                    state.closeTheLoopStatus.currentSample = sample;
    
                    
    
                                
    
                    
    
                                                                });
    
                    
    
                                
    
                    
    
                                                
    
                    
    
                                                                if (get().closeTheLoopStatus.state === 'stopping') break;
    
                    
    
                                                                await new Promise(resolve => setTimeout(resolve, 500)); // Pause for animation
    
                    
    
                                                
    
                    
    
                                                                set(state => {
    
                    
    
                                
    
                    
    
                                                                    state.closeTheLoopStatus.state = 'judging_started';
    
                    
    
                                
    
                    
    
                                                                });
    
                    
    
                                
    
                    
    
                                                
    
                    
    
                                                                const groundTruth = (sample as any).groundTruth ?? sample.input ?? sample.output ?? '';
                                                                let evaluation = await api.judgeAnswer(sample, config, groundTruth);
    
                    
    
                                                                if (get().closeTheLoopStatus.state === 'stopping') break;
    
                    
    
                                
    
                    
    
                                                                let score = evaluation.overall;
    
                    
    
                                
    
                    
    
                                                                set(state => {
    
                    
    
                                
    
                    
    
                                                                    state.closeTheLoopStatus.lastEvaluation = evaluation;
    
                    
    
                                
    
                    
    
                                                                    state.closeTheLoopStatus.state = 'judging_finished';
    
                    
    
                                
    
                    
    
                                                                });
    
                    
    
                                
    
                    
    
                                                
    
                    
    
                                                                if (get().closeTheLoopStatus.state === 'stopping') break;
    
                    
    
                                                                await new Promise(resolve => setTimeout(resolve, 500)); // Pause for animation
    
                    
    
                                                
    
                    
    
                                                
    
                    
    
                                                                let attempts = 0;
    
                    
    
                                
    
                    
    
                                                                const maxAttempts = 5;
    
                    
    
                                                
    
                    
    
                                
    
                    
    
                                                                while (score < (config.judgeThreshold ?? 7) && attempts < maxAttempts) {
    
                    
    
                                
    
                    
    
                                                                    if (get().closeTheLoopStatus.state === 'stopping') break;
    
                    
    
                                
    
                    
    
                                                                    attempts++;
    
                    
    
                                
    
                    
    
                                                                    set(state => {
    
                    
    
                                
    
                    
    
                                                                        state.closeTheLoopStatus.state = 'refining_started';
    
                    
    
                                
    
                    
    
                                                                    });
    
                    
    
                                
    
                    
    
                                                
    
                    
    
                                                                    const newOutput = await api.generateAnswerWithGuidance(
    
                    
    
                                
    
                    
    
                                                                        sample.context,
    
                    
    
                                
    
                    
    
                                                                        sample.instruction,
    
                    
    
                                
    
                    
    
                                                                        evaluation.feedback,
    
                    
    
                                
    
                    
    
                                                                        config
    
                    
    
                                
    
                    
    
                                                                    );
    
                    
    
                                                                    if (get().closeTheLoopStatus.state === 'stopping') break;
    
                    
    
                                
    
                    
    
                                                
    
                    
    
                                                                    sample = {
    
                    
    
                                                                        ...sample,
    
                    
    
                                                                        output: newOutput,
    
                    
    
                                                                        timestamp: Date.now(),
    
                    
    
                                                                    };
    
                    
    
                                
    
                    
    
                                                
    
                    
    
                                                                    set(state => {
    
                    
    
                                
    
                    
    
                                                                        state.closeTheLoopStatus.currentSample = sample;
    
                    
    
                                
    
                    
    
                                                                        state.closeTheLoopStatus.state = 'refining_finished';
    
                    
    
                                
    
                    
    
                                                                    });
    
                    
    
                                
    
                    
    
                                                
    
                    
    
                                                                    if (get().closeTheLoopStatus.state === 'stopping') break;
    
                    
    
                                                                    await new Promise(resolve => setTimeout(resolve, 500)); // Pause for animation
    
                    
    
                                                
    
                    
    
                                                
    
                    
    
                                                                    set(state => {
    
                    
    
                                
    
                    
    
                                                                        state.closeTheLoopStatus.state = 'judging_started';
    
                    
    
                                
    
                    
    
                                                                    });
    
                    
    
                                
    
                    
    
                                                
    
                    
    
                                                                    const groundTruth = (sample as any).groundTruth ?? sample.input ?? sample.output ?? '';
                                                                    evaluation = await api.judgeAnswer(sample, config, groundTruth);
    
                    
    
                                                                    if (get().closeTheLoopStatus.state === 'stopping') break;
    
                    
    
                                
    
                    
    
                                                                    score = evaluation.overall;
    
                    
    
                                
    
                    
    
                                                                    set(state => {
    
                    
    
                                
    
                    
    
                                                                        state.closeTheLoopStatus.lastEvaluation = evaluation;
    
                    
    
                                
    
                    
    
                                                                        state.closeTheLoopStatus.state = 'judging_finished';
    
                    
    
                                
    
                    
    
                                                                    });
    
                    
    
                                
    
                    
    
                                                
    
                    
    
                                                                    if (get().closeTheLoopStatus.state === 'stopping') break;
    
                    
    
                                                                    await new Promise(resolve => setTimeout(resolve, 500)); // Pause for animation
    
                    
    
                                
    
                    
    
                                                                }
    
                    
    
                                
    
                    
    
                                                
    
                    
    
                                
    
                    
    
                                                                if (get().closeTheLoopStatus.state !== 'stopping') {
    
                    
    
                                                                    const finalScore = get().closeTheLoopStatus.lastEvaluation?.overall;
    
                    
    
                                                                    const threshold = get().config.judgeThreshold ?? 7;
    
                    
    
                            
    
                    
    
                                                                    if (finalScore && finalScore >= threshold) {
    
                    
    
                                                                        set(state => {
    
                    
    
                                                                            state.dataset.unshift(sample);
    
                    
    
                                                                            state.closeTheLoopStatus.loopCount += 1;
    
                    
    
                                                                        });
    
                    
    
                                                                    } else {
    
                    
    
                                                                        console.warn(`Sample failed refinement after maximum attempts with score ${finalScore}. Discarding.`);
    
                    
    
                                                                    }
    
                    
    
                                                                }
    
                                    
    
                                    embeddingPool.shift();
    
                    
    
                                } catch (error) {
    
                                    console.error("Close the Loop iteration failed:", error);
    
                                }
    
                            }
    
                    
    
                            if (get().closeTheLoopStatus.state === 'stopping') {
                                set(state => {
                                    state.closeTheLoopStatus.state = 'idle';
                                });
                                return;
                            }
    
                            set(state => {
    
                                state.closeTheLoopStatus.state = 'idle';
    
                                state.testResult = {
    
                                    success: true,
    
                                    title: "Close the Loop Finished",
    
                                    message: "Processed all available embeddings.",
    
                                };
    
                            });
    
                        },
    
                    
    
                        stopCloseTheLoop: () => {
    
                            set(state => {
    
                                if (state.closeTheLoopStatus.state !== 'idle') {
    
                                    state.closeTheLoopStatus.state = 'stopping';
    
                                }
    
                            });

                        },

    clearEmbeddings: () => {
        const conf = get().config.vectorDb;
        const existingEmbeddings = get().embeddings;
        const idsToDelete = conf.enabled
            ? get().embeddings
                .map(e => e.vectorDbId)
                .filter((id): id is string => typeof id === 'string' && id.length > 0)
            : [];
        if (conf.enabled && idsToDelete.length) {
            vectorDbApi.deleteEmbeddings(conf, idsToDelete)
                .catch(error => console.error('Failed to delete embeddings from Qdrant:', error));
        }
        if (existingEmbeddings.length) {
            releaseEmbeddingResults(existingEmbeddings);
        }
        set(state => {
            state.embeddings = [];
            state.embeddingLookup = {};
            state.embeddingsHydrated = false;
            state.embeddingsHydratedSampleCount = 0;
            state.embeddingsNextOffset = null;
            state.embeddingsLoadingMore = false;
            state.embeddingSimilarityCache = {};
            state.files.forEach(file => {
                if (file.status === 'done') {
                    file.status = 'idle';
                    file.progress = 0;
                    file.embeddingCount = 0;
                    file.chunkCount = 0;
                    file.contentPreview = undefined;
                    file.processedAt = undefined;
                    file.sourceReleased = file.sourceReleased ?? true;
                }
            });
        });
        requestSimilarityCacheRebuild({ immediate: true });
    },

    clearDataset: () => {
        set(state => {
            if (!state.dataset.length) return;
            state.dataset = [];
            state.generationStatus = { ...initialGenerationStatus };
        });
    },

    addCustomProfile: (profile: DatasetProfile) => {
        if (!profile?.id) return;
        registerCustomDatasetProfile(profile);
        set(state => {
            const next = state.customProfiles.filter(item => item.id !== profile.id);
            next.push(profile);
            state.customProfiles = next;
        });
    },

    removeCustomProfile: (id: string) => {
        if (!id) return;
        unregisterCustomDatasetProfile(id);
        set(state => {
            state.customProfiles = state.customProfiles.filter(profile => profile.id !== id);
            if (state.datasetProfileId === id) {
                state.datasetProfileId = DEFAULT_DATASET_PROFILE_ID;
            }
        });
    },

    hydrateEmbeddingsFromVectorDb: async (force = false) => {
        const { config, embeddingsHydrated } = get();
        if (!config.vectorDb.enabled || (embeddingsHydrated && !force)) return;

        if (force) {
            set(state => {
                state.embeddingsHydrated = false;
                state.embeddingsHydratedSampleCount = 0;
                state.embeddingsNextOffset = null;
            });
        }

        set(state => {
            state.embeddingsLoadingMore = true;
        });

        try {
            const HYDRATE_LIMIT = 1500;
            const { points, nextOffset } = await vectorDbApi.sampleEmbeddings(config.vectorDb, { limit: HYDRATE_LIMIT });
            const decoded = (await decodeEmbeddingsOffThread(points as any)) ?? decodeEmbeddingsOnMainThread(points as any);
            const newEmbeddings: EmbeddingResult[] = decoded.map(item => {
                const embedding = acquireEmbeddingResult(item.localId, item.fileId, item.textBytes, item.vector);
                embedding.inVectorDb = true;
                embedding.vectorDbId = item.vectorDbId;
                return embedding;
            });

            set(state => {
                if (state.embeddings.length) {
                    releaseEmbeddingResults(state.embeddings);
                }
                state.embeddings = newEmbeddings;
                state.embeddingLookup = {};
                newEmbeddings.forEach(embedding => {
                    state.embeddingLookup[embedding.id] = embedding;
                });
                state.embeddingsHydrated = true;
                state.embeddingsHydratedSampleCount = newEmbeddings.length;
                state.embeddingsNextOffset = nextOffset ?? null;
                state.embeddingsLoadingMore = false;
            });
            requestSimilarityCacheRebuild({ immediate: true });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            console.error('Failed to hydrate embeddings from vector DB:', message);
            set(state => {
                state.embeddingsHydrated = true;
                state.embeddingsHydratedSampleCount = 0;
                state.embeddingsNextOffset = null;
                state.embeddingsLoadingMore = false;
            });
        }
    },

    loadMoreEmbeddingsFromVectorDb: async () => {
        const { config, embeddingsHydrated, embeddingsNextOffset, embeddings, embeddingLookup } = get();
        if (!config.vectorDb.enabled || !embeddingsHydrated) return;
        if (!embeddingsNextOffset) return;
        if (get().embeddingsLoadingMore) return;

        set(state => {
            state.embeddingsLoadingMore = true;
        });

        try {
            const CHUNK_LIMIT = 1500;
            const { points, nextOffset } = await vectorDbApi.sampleEmbeddings(config.vectorDb, {
                limit: CHUNK_LIMIT,
                offset: embeddingsNextOffset,
            });

            if (!points.length) {
                set(state => {
                    state.embeddingsNextOffset = nextOffset ?? null;
                    state.embeddingsLoadingMore = false;
                });
                return;
            }

            const decoded = (await decodeEmbeddingsOffThread(points as any)) ?? decodeEmbeddingsOnMainThread(points as any);
            const newEmbeddings: EmbeddingResult[] = [];
            const addedIds = new Set<string>();
            for (const item of decoded) {
                if (embeddingLookup[item.localId] || addedIds.has(item.localId)) {
                    continue;
                }
                addedIds.add(item.localId);
                const embedding = acquireEmbeddingResult(item.localId, item.fileId, item.textBytes, item.vector);
                embedding.inVectorDb = true;
                embedding.vectorDbId = item.vectorDbId;
                newEmbeddings.push(embedding);
            }

            set(state => {
                if (newEmbeddings.length) {
                    state.embeddings.push(...newEmbeddings);
                    newEmbeddings.forEach(embedding => {
                        state.embeddingLookup[embedding.id] = embedding;
                    });
                    state.embeddingsHydratedSampleCount += newEmbeddings.length;
                }
                state.embeddingsNextOffset = nextOffset ?? null;
                state.embeddingsLoadingMore = false;
            });
            if (newEmbeddings.length) {
                requestSimilarityCacheRebuild();
            }
        } catch (error) {
            console.error('Failed to load additional embeddings from vector DB:', error);
            set(state => {
                state.embeddingsLoadingMore = false;
            });
        }
    },

    setVectorDbEnabled: (enabled: boolean) => {
        set(state => {
            state.config.vectorDb.enabled = enabled;
            if (enabled) {
                state.embeddingsHydrated = false;
                state.embeddingsHydratedSampleCount = 0;
                state.embeddingsNextOffset = null;
                state.embeddingsLoadingMore = false;
            } else {
                state.embeddingsNextOffset = null;
                state.embeddingsLoadingMore = false;
            }
        });
        if (enabled) {
            (async () => {
                try {
                    const conf = get().config.vectorDb;
                    const allEmbeddings = get().embeddings;
                    const vectorHint = allEmbeddings[0]?.embedding.length;
                    if (vectorHint && vectorHint !== conf.vectorSize) {
                        set(state => {
                            state.config.vectorDb.vectorSize = vectorHint;
                        });
                    }
                    await vectorDbApi.ensureCollection(conf, { expectedVectorSize: vectorHint });
                    if (allEmbeddings.length) {
                        const mapping = await vectorDbApi.upsertEmbeddings(conf, allEmbeddings);
                        const idMap = new Map(mapping.map(item => [item.localId, item.vectorDbId]));
                        set(state => {
                            state.embeddings.forEach(embedding => {
                                if (idMap.has(embedding.id)) {
                                    embedding.inVectorDb = true;
                                    embedding.vectorDbId = idMap.get(embedding.id);
                                }
                            });
                        });
                    }
                    await get().checkVectorDbConnectivity();
                } catch (error) {
                    console.error('Failed to prepare vector DB:', error);
                    get().setVectorDbStatus(false);
                }
            })();
        } else {
            get().setVectorDbStatus(false);
        }
    },

    setVectorDbCollectionSize: (size: number) => {
        if (!Number.isFinite(size) || size <= 0) return;
        set(state => {
            state.config.vectorDb.vectorSize = Math.floor(size);
        });
    },

    setVectorDbStatus: (reachable: boolean) => {
        set(state => {
            state.vectorDbStatus = {
                reachable,
                lastChecked: Date.now(),
            };
        });
    },

    checkVectorDbConnectivity: async () => {
        const conf = get().config.vectorDb;
        if (!conf.enabled) {
            set(state => {
                state.vectorDbStatus = {
                    reachable: false,
                    lastChecked: Date.now(),
                };
            });
            return;
        }
        try {
            const reachable = await vectorDbApi.ping(conf);
            set(state => {
                state.vectorDbStatus = {
                    reachable,
                    lastChecked: Date.now(),
                };
            });
        } catch (error) {
            console.error('Vector DB connectivity check failed:', error);
            set(state => {
                state.vectorDbStatus = {
                    reachable: false,
                    lastChecked: Date.now(),
                };
            });
        }
    },


    loadJsonlForJudging: async (file: File) => {
        try {
            const text = await file.text();
            const records: AlpacaRecord[] = text.split('\n')
                .filter(line => line.trim() !== '')
                .map(line => {
                    const data = JSON.parse(line);
                    const fallbackContextSegments = [
                        data.context,
                        data.input,
                        data.output
                    ].filter((segment: string | undefined) => typeof segment === 'string' && segment.trim().length > 0);
                    const fallbackContext = fallbackContextSegments.length > 0
                        ? fallbackContextSegments.join('\n\n---\n\n')
                        : (data.instruction || '');

                    const derivedProfileId = (data.dataset_profile || data.profileId) as DatasetProfileId | undefined;

                    return {
                        id: generateId(),
                        instruction: data.instruction || '',
                        input: data.input || '',
                        output: data.output || '',
                        context: fallbackContext,
                        timestamp: Date.now(),
                        profileId: derivedProfileId,
                        metadata: typeof data.metadata === 'object' ? data.metadata : undefined,
                    };
                });
            if (records.length === 0) {
                set(state => {
                    state.datasetForJudging = null;
                    state.judgingFileName = null;
                    state.testResult = {
                        success: false,
                        title: 'Import Failed',
                        message: 'The selected JSONL file did not contain any records.',
                    };
                });
                return;
            }
            set(state => {
                state.datasetForJudging = records;
                state.judgingFileName = file.name;
                state.testResult = {
                    success: true,
                    title: 'Custom Dataset Loaded',
                    message: `Ready to judge ${records.length} imported records.`,
                };
            });
        } catch (error) {
            console.error("Failed to load or parse JSONL file:", error);
            set(state => {
                state.datasetForJudging = null;
                state.judgingFileName = null;
                state.testResult = {
                    success: false,
                    title: 'Import Failed',
                    message: 'The JSONL file could not be parsed. Check console logs for details.',
                };
            });
        }
    },

    clearDatasetForJudging: () => {
        set(state => {
            state.datasetForJudging = null;
            state.judgingFileName = null;
        });
    },

    runEvaluation: async (sampleSize: number) => {
        const { dataset, datasetForJudging, evaluationController } = get();
        if (evaluationController.state === 'running') {
            console.warn('An evaluation run is already in progress. Pause it before starting another.');
            return;
        }

        const sourceDataset =
            Array.isArray(datasetForJudging) && datasetForJudging.length > 0
                ? datasetForJudging
                : dataset.filter((r): r is AlpacaRecord => 'instruction' in r);
        if (sourceDataset.length === 0) return;

        const total = Math.min(sampleSize, sourceDataset.length);
        if (total <= 0) return;

        const runId = generateId();
        const config = get().config;
        const newRun: JudgeRun = {
            id: runId,
            timestamp: Date.now(),
            judgeModel: `${config.judgeModel.provider}/${config.judgeModel.name}`,
            teacherModel: `${config.teacherModel.provider}/${config.teacherModel.name}`,
            totalSamples: total,
            avgScore: 0,
            status: 'running',
        };

        set(state => {
            state.judgeRuns.unshift(newRun);
            state.evaluationQueue = sourceDataset.slice(0, total).map(record => ({ ...record }));
            state.evaluatedDataset = [];
            state.evaluationMetrics = createInitialEvaluationMetrics();
            state.evaluationController = {
                runId,
                state: 'running',
                total,
                processed: 0,
                source: datasetForJudging ? 'judging' : 'dataset',
                lastError: undefined,
            };
        });

        await runEvaluationQueue();
    },

    runEvaluationFlagged: async () => {
        const { evaluatedDataset, evaluationController } = get();
        if (evaluationController.state === 'running') {
            console.warn('An evaluation run is already in progress. Pause it before starting another.');
            return;
        }

        const flagged = evaluatedDataset.filter(rec => rec.evaluation?.isFlagged);
        if (flagged.length === 0) {
            set(state => {
                state.testResult = {
                    success: true,
                    title: 'Re-evaluate Flagged',
                    message: 'No flagged samples to re-evaluate.',
                };
            });
            return;
        }

        const runId = generateId();
        const config = get().config;
        const newRun: JudgeRun = {
            id: runId,
            timestamp: Date.now(),
            judgeModel: `${config.judgeModel.provider}/${config.judgeModel.name}`,
            teacherModel: `${config.teacherModel.provider}/${config.teacherModel.name}`,
            totalSamples: flagged.length,
            avgScore: 0,
            status: 'running',
        };

        const retained = evaluatedDataset.filter(rec => !rec.evaluation?.isFlagged);
        const seededMetrics = calculateAverageMetrics(retained);

        set(state => {
            state.judgeRuns.unshift(newRun);
            state.evaluationQueue = flagged.map(record => ({ ...record }));
            state.evaluatedDataset = [...retained];
            state.evaluationMetrics = seededMetrics;
            state.evaluationController = {
                runId,
                state: 'running',
                total: flagged.length,
                processed: 0,
                source: 'dataset',
                lastError: undefined,
            };
        });

        await runEvaluationQueue();
    },

    pauseEvaluationRun: () => {
        set(state => {
            if (state.evaluationController.state === 'running') {
                state.evaluationController.state = 'paused';
            }
        });
    },

    resumeEvaluationRun: async () => {
        const { evaluationController, evaluationQueue } = get();
        if (evaluationController.state !== 'paused') return;
        if (evaluationQueue.length === 0) {
            set(state => {
                state.evaluationController.state = 'completed';
                const run = state.judgeRuns.find(r => r.id === state.evaluationController.runId);
                if (run) {
                    run.status = 'completed';
                    run.avgScore = state.evaluationMetrics.avgOverall;
                }
            });
            return;
        }
        set(state => {
            state.evaluationController.state = 'running';
        });
        await runEvaluationQueue();
    },

    saveDatasetToFile: async (source?: 'judging' | 'main') => {
  const { dataset, datasetForJudging, judgingFileName } = get();
  const records =
    source === 'judging' && datasetForJudging ? datasetForJudging : dataset;

  if (!records || records.length === 0) {
    alert('No records to save.');
    return;
  }

  const jsonl = records
    .map((r) =>
      JSON.stringify({
        instruction: 'instruction' in r ? r.instruction : (r.turns[0]?.content || ''),
        input: 'input' in r ? r.input : '',
        output: 'output' in r ? r.output : (r.turns[r.turns.length - 1]?.content || ''),
        context: r.context,
        profileId: r.profileId,
        metadata: r.metadata,
      })
    )
    .join('\n');

  // 🧩 Detect Brave (works in Brave 1.50+)
  let isBrave = false;
  try {
    if ((navigator as any).brave && (await (navigator as any).brave.isBrave())) {
      isBrave = true;
    }
  } catch {
    isBrave = false;
  }

  // 🧩 If Brave or File System API unsupported, fallback to download
  if (isBrave || !('showSaveFilePicker' in window)) {
    console.warn('Brave or unsupported browser detected — using download fallback.');
    const blob = new Blob([jsonl], { type: 'application/jsonl' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      source === 'judging' && judgingFileName
        ? `evaluated_${judgingFileName}`
        : `dataset_backup_${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`;
    a.click();
    URL.revokeObjectURL(url);
    alert('💾 Dataset downloaded as backup.');
    return;
  }

  // ✅ Chrome / Edge File System Access API path
  try {
    const handle = await (window as any).showSaveFilePicker({
      suggestedName:
        source === 'judging' && judgingFileName
          ? `evaluated_${judgingFileName}`
          : `dataset_${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`,
      types: [
        {
          description: 'JSON Lines',
          accept: { 'application/jsonl': ['.jsonl'] },
        },
      ],
    });
    const writable = await handle.createWritable();
    await writable.write(jsonl);
    await writable.close();
    alert('✅ Dataset saved successfully.');
  } catch (err) {
    console.warn('File save canceled or failed:', err);
    // Fallback to download on cancellation or failure
    const blob = new Blob([jsonl], { type: 'application/jsonl' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      source === 'judging' && judgingFileName
        ? `evaluated_${judgingFileName}`
        : `dataset_backup.jsonl`;
    a.click();
    URL.revokeObjectURL(url);
  }
},
    
    applyTelemetryEvent: (event: TelemetryEvent) => {
        set(state => {
            state.telemetry.push(event);
            if (state.telemetry.length > 500) {
                state.telemetry.shift();
            }
            const current = state.telemetrySummary.providerStats[event.provider] ?? { count: 0, errors: 0, avgLatency: 0 };
            const nextCount = current.count + 1;
            const avgLatency = current.avgLatency + (event.latencyMs - current.avgLatency) / nextCount;
            state.telemetrySummary.providerStats[event.provider] = {
                count: nextCount,
                errors: current.errors + (event.status === 'error' ? 1 : 0),
                avgLatency,
            };
        });
    },

    clearData: () => {
      const retainEvaluations = get().retainEvaluationsOnReset;
      set(state => {
        state.files = [];
        state.embeddings = [];
        state.embeddingsHydrated = false;
        state.embeddingsHydratedSampleCount = 0;
        state.embeddingsNextOffset = null;
        state.embeddingsLoadingMore = false;
        state.embeddingSimilarityCache = {};
        state.dataset = [];
        state.datasetForJudging = null;
        state.judgingFileName = null;
        state.generationStatus = initialGenerationStatus;
        state.vectorDbStatus = { reachable: false, lastChecked: null };
        if (!retainEvaluations) {
          state.evaluatedDataset = [];
          state.evaluationMetrics = createInitialEvaluationMetrics();
          state.judgeRuns = [];
        }
        state.evaluationController = createInitialEvaluationController();
        state.evaluationQueue = [];
        state.autoRefineController = createInitialAutoRefineController();
        state.autoRefineQueue = [];
      });
      if (!retainEvaluations) {
        void indexedDBStorage.removeItem(STORAGE_KEY);
      }
    },
    };
        }),
        {
            name: STORAGE_KEY,
            storage: createJSONStorage(() => indexedDBStorage),
            partialize: (state) => {
                const { fileHandleForDataset, ...rest } = state; // 🧠 exclude handle
                return {
                    dataset: rest.dataset,
                    config: rest.config,
                    datasetProfileId: rest.datasetProfileId,
                    themeId: rest.themeId,
                    customTheme: rest.customTheme ?? DEFAULT_CUSTOM_THEME,
                    customProfiles: rest.customProfiles ?? [],
                    evaluatedDataset: rest.evaluatedDataset ?? [],
                    evaluationMetrics: rest.evaluationMetrics ?? createInitialEvaluationMetrics(),
                    judgeRuns: rest.judgeRuns ?? [],
                    retainEvaluationsOnReset: rest.retainEvaluationsOnReset ?? true,
                };
            },
            onRehydrateStorage: () => (state) => {
                if (!state) return;
                if (Array.isArray(state.embeddings)) {
                    state.embeddings = state.embeddings.map(embedding => {
                        const raw = (embedding as any).textBytes;
                        let textBytes: Uint8Array;
                        if (raw instanceof Uint8Array) {
                            textBytes = raw;
                        } else if (Array.isArray(raw)) {
                            textBytes = new Uint8Array(raw);
                        } else if (raw && typeof raw === 'object') {
                            textBytes = new Uint8Array(Object.values(raw));
                        } else {
                            textBytes = new Uint8Array(0);
                        }
                        return {
                            ...embedding,
                            textBytes,
                        };
                    });
                }
                if (Array.isArray(state.files)) {
                    state.files = state.files.map(file => ({
                        ...file,
                        file: file.file ?? null,
                        sourceReleased: file.sourceReleased ?? false,
                    }));
                }
                if (Array.isArray(state.customProfiles) && state.customProfiles.length) {
                    registerCustomDatasetProfiles(state.customProfiles);
                }
                if (!state.customTheme) {
                    state.customTheme = DEFAULT_CUSTOM_THEME;
                }
            },
        }
    )
);

subscribeTelemetry(event => {
    try {
        useAppStore.getState().applyTelemetryEvent(event);
    } catch (error) {
        console.warn('Failed to record telemetry event.', error);
    }
});
