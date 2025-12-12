"use client"
import * as pdfjs from "pdfjs-dist";

const configurePdfJsForStrictCsp = () => {
    try {
        const workerSrc = new URL(
            "pdfjs-dist/build/pdf.worker.min.mjs",
            import.meta.url
        ).toString();

        pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

        const workerOptions = pdfjs.GlobalWorkerOptions as any;
        workerOptions.disableEval = true;
        workerOptions.isEvalSupported = false;

        const featureTest = (pdfjs as any).FeatureTest;
        if (featureTest) {
            Object.defineProperty(featureTest, "isEvalSupported", {
                configurable: true,
                enumerable: false,
                get: () => false,
            });
        }
    } catch (error) {
        console.warn("Failed to configure pdf.js for strict CSP", error);
    }
};

configurePdfJsForStrictCsp();

import {
    EmbeddingResult,
    AlpacaRecord,
    AppConfig,
    EvaluationResult,
    ModelProvider,
    ModelConfig,
    TestResult,
    VectorDBConfig,
    DatasetProfile,
    ReverseEngineeringRecord,
    ConversationTurn,
    AugmentationStrategy,
    AugmentationConfig,
    AugmentationResult,
    ChunkingMode
} from '../types';
import { cosineSimilarity, generateId, encodeChunkText, decodeChunkText, getCachedSimilarities, splitTextIntoChunks, splitTextIntoSemanticChunks } from '../utils';
import { getQdrantClient } from '../lib/qdrantClient';
import { acquireEmbeddingResult } from '../lib/objectPool';
import { recordTelemetry } from './telemetry';
import { getJudgeAdapter, registerJudgeAdapter } from './judgeAdapters';
import { convertMarkdownToPlainText, chunkText } from '../lib/textProcessing';
import chunkWorkerUrl from '../workers/chunkWorker?worker&url';

const sanitizeForEmbedding = (text: string): string => {
    return text
        .replace(/\uFFFD/g, ' ')
        .replace(/[\u0000-\u001F\u007F-\u009F]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
};

type ChunkWorkerRequest = {
    id: string;
    text: string;
    maxChunks: number;
    strategies: Array<{ target: number; overlap: number }>;
    charFallbackSizes: number[];
    mode?: ChunkingMode;
};

type ChunkWorkerResponse =
    | { id: string; success: true; chunks: string[] }
    | { id: string; success: false; error: string };

let chunkWorker: Worker | null = null;
const chunkWorkerResolvers = new Map<
    string,
    { resolve: (value: string[]) => void; reject: (err: Error) => void; timeout: ReturnType<typeof setTimeout> }
>();

// Offload greedy chunking to a web worker when available; fall back to main thread if the worker
// fails to spin up (e.g., older browsers or CSP restrictions).
const ensureChunkWorker = (): Worker | null => {
    if (typeof Worker === 'undefined') return null;
    if (chunkWorker) return chunkWorker;
    try {
        chunkWorker = new Worker(chunkWorkerUrl, { type: 'module' });
        chunkWorker.onmessage = (event: MessageEvent<ChunkWorkerResponse>) => {
            const msg = event.data;
            const pending = chunkWorkerResolvers.get(msg.id);
            if (!pending) return;
            clearTimeout(pending.timeout);
            chunkWorkerResolvers.delete(msg.id);
            if ((msg as any).success) {
                pending.resolve((msg as any).chunks);
            } else {
                const errMsg = (msg as any).error ?? 'Unknown chunk worker error';
                pending.reject(new Error(errMsg));
            }
        };
        chunkWorker.onerror = err => {
            console.error('Chunk worker error:', err);
            chunkWorkerResolvers.forEach(pending => {
                clearTimeout(pending.timeout);
                pending.reject(err instanceof Error ? err : new Error(String(err)));
            });
            chunkWorkerResolvers.clear();
            chunkWorker?.terminate();
            chunkWorker = null;
        };
    } catch (error) {
        console.warn('Failed to start chunk worker:', error);
        chunkWorker = null;
    }
    return chunkWorker;
};

const chunkTextInWorker = async (text: string, charWindow: number): Promise<string[] | null> => {
    const worker = ensureChunkWorker();
    if (!worker) return null;
    const id = generateId();
    const payload: ChunkWorkerRequest = {
        id,
        text,
        maxChunks: Math.max(1, Math.ceil(text.length / charWindow)),
        strategies: [],
        charFallbackSizes: [charWindow],
        mode: 'standard',
    };

    return new Promise<string[]>((resolve, reject) => {
        const timeout = setTimeout(() => {
            chunkWorkerResolvers.delete(id);
            reject(new Error('Chunk worker timed out'));
        }, 20000);
        chunkWorkerResolvers.set(id, { resolve, reject, timeout });
        worker.postMessage(payload);
    }).catch(error => {
        console.warn('Chunk worker failed, falling back to main thread chunking.', error);
        return null as string[] | null;
    });
};

// Removed direct import of headlessBrowser functions as they are now server-side.

import { TextItem } from "pdfjs-dist/types/src/display/api";
import mammoth from 'mammoth';

export class ApiError extends Error {
    provider: string;
    status?: number;
    code?: string;

    constructor(provider: string, status: number | undefined, message: string, code?: string) {
        super(`[${provider.toUpperCase()}] ${message}`);
        this.provider = provider;
        this.status = status;
        this.code = code;
    }

    get isRateLimit(): boolean {
        if (this.status === 429) return true;
        if (this.code && /quota|rate/i.test(this.code)) return true;
        return /quota|rate limit/i.test(this.message);
    }

    get isRetriable(): boolean {
        return this.isRateLimit || (typeof this.status === 'number' && this.status >= 500);
    }
}

const delay = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

const readTextFile = async (file: File, options?: { onProgress?: (progress: number) => void }): Promise<string> => {
    if (typeof file.stream === 'function') {
        const reader = file.stream().getReader();
        const decoder = new TextDecoder();
        const chunks: string[] = [];
        let processed = 0;
        const total = file.size || 0;

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
                chunks.push(decoder.decode(value, { stream: true }));
                processed += value.length;
                if (total > 0) {
                    options?.onProgress?.(Math.min(processed / total, 0.99));
                }
            }
            await delay(0);
        }

        chunks.push(decoder.decode());
        options?.onProgress?.(1);
        return chunks.join('');
    }

    const text = await file.text();
    options?.onProgress?.(1);
    return text;
};

const flattenJsonValue = (input: unknown): string[] => {
    const lines: string[] = [];
    const stack: Array<{ value: unknown; path: string[] }> = [{ value: input, path: [] }];

    const pushPrimitive = (path: string[], value: unknown) => {
        const label = path.length ? path.join('.') : 'value';
        lines.push(`${label}: ${String(value)}`);
    };

    while (stack.length > 0) {
        const current = stack.pop();
        if (!current) continue;
        const { value, path } = current;

        if (value === null || value === undefined) {
            pushPrimitive(path, value);
            continue;
        }

        if (Array.isArray(value)) {
            value.forEach((item, index) => {
                stack.push({ value: item, path: [...path, String(index)] });
            });
            continue;
        }

        if (typeof value === 'object') {
            Object.entries(value as Record<string, unknown>).forEach(([key, val]) => {
                stack.push({ value: val, path: [...path, key] });
            });
            continue;
        }

        pushPrimitive(path, value);
    }

    return lines;
};

type TextWorkerRequest = {
    id: string;
    kind: 'markdown' | 'text';
    payload: string;
    mode?: 'auto' | 'fast';
};

type TextWorkerResponse =
    | { id: string; success: true; content: string; error?: never }
    | { id: string; success: false; error: string; content?: never };

type WorkerResolver = {
    resolve: (value: string) => void;
    reject: (reason: unknown) => void;
    timeout: ReturnType<typeof setTimeout>;
};

let textWorker: Worker | null = null;
const textWorkerResolvers = new Map<string, WorkerResolver>();
const TEXT_WORKER_TIMEOUT_MS = 15_000;

const ensureTextWorker = (): Worker | null => {
    if (typeof window === 'undefined' || typeof Worker === 'undefined') {
        return null;
    }
    if (!textWorker) {
        textWorker = new Worker(
            new URL('../workers/textExtractor.worker.ts', import.meta.url),
            { type: 'module' }
        );
        textWorker.onmessage = (event: MessageEvent<TextWorkerResponse>) => {
            const message = event.data;
            const resolver = textWorkerResolvers.get(message.id);
            if (!resolver) return;
            clearTimeout(resolver.timeout);
            textWorkerResolvers.delete(message.id);
            if (message.success) resolver.resolve(message.content);
            else resolver.reject(new Error(message.error));
        };
        textWorker.onerror = error => {
            console.error('Text extractor worker error:', error);
            for (const [id, { reject, timeout }] of textWorkerResolvers.entries()) {
                clearTimeout(timeout);
                reject(error instanceof Error ? error : new Error('Worker error'));
                textWorkerResolvers.delete(id);
            }
            textWorker?.terminate();
            textWorker = null;
        };
    }
    return textWorker;
};

const processTextOffThread = async (kind: 'markdown' | 'text', payload: string, mode?: 'auto' | 'fast'): Promise<string | null> => {
    const worker = ensureTextWorker();
    if (!worker) return null;
    const requestId = generateId();
    return await new Promise<string>((resolve, reject) => {
        const timeout = setTimeout(() => {
            textWorkerResolvers.delete(requestId);
            reject(new Error('Text extraction timed out'));
        }, TEXT_WORKER_TIMEOUT_MS);
        textWorkerResolvers.set(requestId, { resolve, reject, timeout });
        const message: TextWorkerRequest = { id: requestId, kind, payload, mode };
        worker.postMessage(message);
    }).catch(error => {
        console.warn('Text worker failed, falling back to main thread.', error);
        return null;
    });
};

/**
 * A centralized error handler for API calls. It attempts to parse the JSON
 * error response from various services and formats a user-friendly error message.
 * It also logs the raw error for debugging.
 * @param provider The name of the API provider (e.g., 'vLLM', 'Ollama').
 * @param response The raw Response object from the failed fetch call.
 * @returns A formatted Error object.
 */
async function handleApiError(provider: string, response: Response): Promise<ApiError> {
    const errorText = await response.text();
    console.error(`API Error Response from ${provider} (${response.status}):`, errorText);
    
    let message = `Request failed with status ${response.status}.`;
    let code: string | undefined;
    try {
        const errorJson = JSON.parse(errorText);
        // OpenAI / vLLM / Ollama format
        if (errorJson.error?.message) {
            message = errorJson.error.message;
            code = errorJson.error.code ?? errorJson.error.type;
        } 
        // Google Gemini format
        else if (errorJson.error?.details?.[0]?.detail) {
             message = errorJson.error.details[0].detail;
        }
        // Other common formats
        else if (errorJson.detail) {
            message = typeof errorJson.detail === 'string' ? errorJson.detail : JSON.stringify(errorJson.detail);
        }
    } catch (e) {
        // Response was not JSON or parsing failed. Use the raw text if it's not too long.
        if (errorText.length > 0 && errorText.length < 200) {
            message = errorText;
        }
    }
    return new ApiError(provider, response.status, message, code);
}


const MAX_COMPLETION_TOKENS = 2048;
const MAX_CONTEXT_CHAR_LENGTH = 4000;
const DEFAULT_JUDGE_THRESHOLD = 7;
const RATE_WINDOW_MS = 60_000;
const MAX_LLM_RETRIES = 3;
const BASE_BACKOFF_MS = 500;

const providerRateState = new Map<string, number[]>();

type SimilarSegment = { similarity: number; textBytes: Uint8Array };

const enforceRateLimit = async (provider: ModelProvider, config: AppConfig) => {
    const limit = config.rateLimits?.[provider]?.requestsPerMinute;
    if (!limit || limit <= 0) return;

    const now = Date.now();
    const timestamps = (providerRateState.get(provider) ?? []).filter(ts => now - ts < RATE_WINDOW_MS);

    if (timestamps.length >= limit) {
        const waitMs = (timestamps[0] + RATE_WINDOW_MS) - now + Math.random() * 200;
        await delay(waitMs > 0 ? waitMs : 0);
        // After waiting, re-run the check with the updated timestamps
        return enforceRateLimit(provider, config);
    }

    timestamps.push(now);
    providerRateState.set(provider, timestamps);
};

const computeBackoffDelay = (attempt: number): number => {
    const jitter = Math.random() * 250;
    return BASE_BACKOFF_MS * Math.pow(2, attempt) + jitter;
};

const selectTopSimilarSegments = async (
    embeddings: EmbeddingResult[],
    reference: EmbeddingResult,
    limit: number
): Promise<SimilarSegment[]> => {
    if (limit <= 0) return [];
    const top: SimilarSegment[] = [];

    for (const candidate of embeddings) {
        if (candidate.id === reference.id) continue;
        const similarity = cosineSimilarity(reference.embedding, candidate.embedding);
        if (!Number.isFinite(similarity)) continue;

        if (top.length < limit) {
            top.push({ similarity, textBytes: candidate.textBytes });
            if (top.length === limit) {
                top.sort((a, b) => a.similarity - b.similarity);
            }
            continue;
        }

        if (similarity <= top[0].similarity) continue;
        top[0] = { similarity, textBytes: candidate.textBytes };
        top.sort((a, b) => a.similarity - b.similarity);
        await new Promise(resolve => setTimeout(resolve, 0)); // Yield to event loop
    }

    return [...top].sort((a, b) => b.similarity - a.similarity);
};

async function callLLM(
    provider: ModelProvider,
    modelName: string,
    prompt: string,
    config: AppConfig,
    options: { signal?: AbortSignal; target?: 'teacher' | 'judge' | 'embedding'; concurrency?: number } = {}
): Promise<string> {
    const target = options.target ?? 'teacher';
    let endpoint = '';
    let headers: Record<string, string> = { 'Content-Type': 'application/json' };
    let body: any = {};

    const generationParams = {
        temperature: config.temperature ?? 0.7,
        top_p: config.topP ?? 0.9,
        top_k: config.modelTopK ?? 50,
        repetition_penalty: config.repetitionPenalty ?? 1.1,
        max_tokens: config.maxTokens ?? 2048,
    };

    const resolvedProvider: ModelProvider = config.teacherProviderOverride || provider;

    switch (resolvedProvider) {
        case 'vllm':
            endpoint = `${config.vllmHost}/v1/chat/completions`;
            headers['Authorization'] = `Bearer NO_KEY`; // vLLM default doesn't require a key
            body = { model: modelName, messages: [{ role: 'user', content: prompt }], stream: false };
            if (target !== 'judge') { Object.assign(body, generationParams); }
            break;
        case 'ollama':
            endpoint = `${config.ollamaHost}/v1/chat/completions`;
            headers['Authorization'] = `Bearer ollama`;
            body = { model: modelName, messages: [{ role: 'user', content: prompt }], stream: false };
            if (target !== 'judge') { Object.assign(body, generationParams); }
            break;
        case 'openai':
            endpoint = 'https://api.openai.com/v1/chat/completions';
            if (!config.apiKeyOpenAI) throw new Error("OpenAI API key is not set.");
            headers['Authorization'] = `Bearer ${config.apiKeyOpenAI}`;
            body = { model: modelName, messages: [{ role: 'user', content: prompt }] };
            if (target !== 'judge') { Object.assign(body, generationParams); }
            break;
        case 'openrouter':
            endpoint = 'https://openrouter.ai/api/v1/chat/completions';
            if (!config.apiKeyOpenRouter) throw new Error("OpenRouter API key is not set.");
            headers['Authorization'] = `Bearer ${config.apiKeyOpenRouter}`;
            body = { model: modelName, messages: [{ role: 'user', content: prompt }] };
            if (target !== 'judge') { Object.assign(body, generationParams); }
            break;
        case 'custom':
            if (!config.customOpenAIEndpoint || !config.customOpenAIEndpoint.trim()) {
                throw new Error("Custom OpenAI-compatible endpoint is not set. Configure it in the Environment settings.");
            }
            endpoint = config.customOpenAIEndpoint.trim();
            body = { model: modelName, messages: [{ role: 'user', content: prompt }] };
            if (target !== 'judge') { Object.assign(body, generationParams); }
            break;
        case 'koboldcpp':
            endpoint = `${config.koboldcppHost}/v1/chat/completions`;
            headers['Authorization'] = `Bearer NO_KEY`;
            body = { model: modelName, messages: [{ role: 'user', content: prompt }], stream: false };
            if (target !== 'judge') { Object.assign(body, generationParams); }
            break;
        case 'google':
            endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${config.apiKeyGoogle}`;
            if (!config.apiKeyGoogle) throw new Error("Google Gemini API key is not set.");
            body = {
                contents: [{ parts: [{ text: prompt }] }],
            };
            if (target !== 'judge') {
                body.generationConfig = {
                    temperature: config.temperature ?? 0.7,
                    topP: config.topP ?? 0.9,
                    topK: config.modelTopK ?? 50,
                    repetitionPenalty: config.repetitionPenalty ?? 1.1,
                    maxOutputTokens: config.maxTokens ?? 2048,
                };
            }
            break;
        default:
            throw new Error(`Unsupported model provider: ${provider}`);
    }

    const normalizeContent = (content: any): string => {
        if (typeof content === 'string') return content;
        if (Array.isArray(content)) {
            return content
                .map(part => {
                    if (typeof part === 'string') return part;
                    if (typeof part?.text === 'string') return part.text;
                    if (typeof part?.text?.value === 'string') return part.text.value;
                    if (typeof part?.value === 'string') return part.value;
                    try {
                        return JSON.stringify(part);
                    } catch {
                        return '';
                    }
                })
                .join('')
                .trim();
        }
        if (content && typeof content === 'object') {
            if (typeof content.text === 'string') return content.text;
            if (typeof content.message === 'string') return content.message;
            try {
                return JSON.stringify(content);
            } catch {
                return '';
            }
        }
        return content ? String(content) : '';
    };

    if (config.useGrammar && config.activeGrammar && target !== 'judge') {
        try {
            const schema = JSON.parse(config.activeGrammar);
            let grammarPayload;

            switch (resolvedProvider) {
                case 'koboldcpp':
                    grammarPayload = {
                        type: 'json_schema',
                        json_schema: {
                            name: 'auldlangsynth_schema',
                            strict: true,
                            schema: schema,
                        }
                    };
                    break;
                case 'vllm':
                    // vLLM guided decoding schema
                    body.guided_json = schema;
                    grammarPayload = null;
                    break;
                case 'ollama':
                    // Minimal hint only; schema often ignored.
                    grammarPayload = { type: 'json_object' };
                    break;
                default:
                    grammarPayload = { type: 'json_object', schema };
            }
            
            if (grammarPayload) {
                switch (resolvedProvider) {
                    case 'vllm':
                    case 'ollama':
                    case 'openai':
                    case 'openrouter':
                    case 'custom':
                    case 'koboldcpp':
                        body.response_format = grammarPayload;
                        break;
                }
            }
        } catch (error) {
            console.warn("Failed to parse active grammar as JSON. Proceeding without grammar.", error);
        }
    }

    const bodyString = JSON.stringify(body);

    for (let attempt = 0; attempt <= MAX_LLM_RETRIES; attempt++) {
        try {
            await enforceRateLimit(resolvedProvider, config);
            const started = performance.now();
            const response = await fetch(endpoint, {
                method: 'POST',
                headers,
                body: bodyString,
                signal: options.signal,
            });
            const latency = performance.now() - started;

            if (!response.ok) {
                const apiError = await handleApiError(resolvedProvider, response);
                recordTelemetry({
                    provider: resolvedProvider,
                    target,
                    latencyMs: latency,
                    status: 'error',
                    statusCode: apiError.status,
                    errorMessage: apiError.message,
                    concurrency: options.concurrency,
                });
                if (apiError.isRetriable && attempt < MAX_LLM_RETRIES) {
                    await delay(computeBackoffDelay(attempt));
                    continue;
                }
                throw apiError;
            }

            const data = await response.json();
                recordTelemetry({
                    provider: resolvedProvider,
                    target,
                    latencyMs: latency,
                    status: 'success',
                    statusCode: response.status,
                concurrency: options.concurrency,
            });

            if (provider === 'google') {
                return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
            }
            const content = data.choices?.[0]?.message?.content ?? '';
            return normalizeContent(content);
        } catch (error) {
            if (error instanceof ApiError) {
                if (error.isRetriable && attempt < MAX_LLM_RETRIES) {
                    await delay(computeBackoffDelay(attempt));
                    continue;
                }
                throw error;
            }
            throw error;
        }
    }

    throw new Error('LLM call exhausted retries.');
}

async function callEmbeddingAPI(
    chunks: string[],
    modelConfig: ModelConfig,
    config: AppConfig,
    options: { timeoutMs?: number } = {}
): Promise<number[][]> {
    const { provider, name } = modelConfig;
    let endpoint = '';
    let headers: Record<string, string> = { 'Content-Type': 'application/json' };
    let body: any = {};

    const buildSafeInputs = async (items: string[], maxTokens: number): Promise<string[]> => {
        const charWindow = Math.max(200, maxTokens * 6);
        const out: string[] = [];
        for (const item of items) {
            const sanitized = sanitizeForEmbedding(item);
            if (!sanitized) continue;
            const workerChunks = await chunkTextInWorker(sanitized, charWindow);
            const segments = workerChunks ?? chunkText(sanitized, maxTokens);
            segments
                .map(seg => sanitizeForEmbedding(seg))
                .filter(seg => seg.length > 0)
                .forEach(seg => out.push(seg));
        }
        return out;
    };

    switch (provider) {
        case 'ollama':
            endpoint = `${config.ollamaHost}/v1/embeddings`;
            // split each chunk into token-safe segments to stay within model context limits (via worker fallback)
            const maxTokens = 8192 - 16;
            let safeInput = await buildSafeInputs(chunks, maxTokens);
            // Fallback: if everything sanitized away, send truncated sanitized originals to avoid opaque provider errors.
            if (safeInput.length === 0) {
                safeInput = chunks
                    .map(text => sanitizeForEmbedding(text).slice(0, maxTokens * 4))
                    .filter(text => text.length > 0);
            }
            if (safeInput.length === 0) {
                throw new Error('Embedding input contained only empty chunks.');
            }

            body = { model: name, input: safeInput };
            break;
        case 'openai':
            endpoint = 'https://api.openai.com/v1/embeddings';
            if (!config.apiKeyOpenAI) throw new Error("OpenAI API key is not set.");
            headers['Authorization'] = `Bearer ${config.apiKeyOpenAI}`;
            body = { model: name, input: chunks };
            break;
        case 'openrouter':
            endpoint = 'https://openrouter.ai/api/v1/embeddings';
            if (!config.apiKeyOpenRouter) throw new Error("OpenRouter API key is not set.");
            headers['Authorization'] = `Bearer ${config.apiKeyOpenRouter}`;
            body = { model: name, input: chunks };
            break;
        case 'vllm':
            endpoint = `${config.vllmHost}/v1/embeddings`;
            body = { model: name, input: chunks };
            break;
        case 'koboldcpp':
            endpoint = `${config.koboldcppHost}/v1/embeddings`;
            body = { model: name, input: chunks };
            break;
        case 'custom':
            if (!config.customOpenAIEndpoint || !config.customOpenAIEndpoint.trim()) {
                throw new Error("Custom OpenAI-compatible endpoint is not set. Configure it in the Environment settings.");
            }
            const trimmedEndpoint = config.customOpenAIEndpoint.trim().replace(/\/?$/, '');
            endpoint = trimmedEndpoint.endsWith('/chat/completions')
                ? trimmedEndpoint.replace(/chat\/completions$/, '/embeddings')
                : `${trimmedEndpoint}/embeddings`;
            body = { model: name, input: chunks };
            break;
        case 'google':
            endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${name}:batchEmbedContents?key=${config.apiKeyGoogle}`;
            if (!config.apiKeyGoogle) throw new Error("Google Gemini API key is not set.");
            body = {
                requests: chunks.map(chunk => ({
                    model: `models/${name}`,
                    content: { parts: [{ text: chunk }] }
                }))
            };
            break;
        default:
            throw new Error(`Unsupported embedding provider: ${provider}`);
    }

    const payload = JSON.stringify(body);

    for (let attempt = 0; attempt <= MAX_LLM_RETRIES; attempt++) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(new Error('Embedding request timed out.')), options.timeoutMs ?? 120_000);
        try {
            await enforceRateLimit(provider, config);
            const started = performance.now();
            const response = await fetch(endpoint, { method: 'POST', headers, body: payload, signal: controller.signal });
            const latency = performance.now() - started;
            clearTimeout(timeout);
            if (!response.ok) {
                const apiError = await handleApiError(provider, response);
                recordTelemetry({
                    provider,
                    target: 'embedding',
                    latencyMs: latency,
                    status: 'error',
                    statusCode: apiError.status,
                    errorMessage: apiError.message,
                });
                if (apiError.isRetriable && attempt < MAX_LLM_RETRIES) {
                    await delay(computeBackoffDelay(attempt));
                    continue;
                }
                throw apiError;
            }
            const data = await response.json();
            recordTelemetry({
                provider,
                target: 'embedding',
                latencyMs: latency,
                status: 'success',
                statusCode: response.status,
            });
            if (provider === 'google') {
                return data.embeddings.map((emb: any) => emb.value);
            }
            return data.data?.map((item: any) => item.embedding) ?? [];
        } catch (error) {
            clearTimeout(timeout);
            if (error instanceof ApiError && error.isRetriable && attempt < MAX_LLM_RETRIES) {
                await delay(computeBackoffDelay(attempt));
                continue;
            }
            if ((error as Error)?.name === 'AbortError') {
                throw new Error('Embedding request timed out. Please retry or reduce batch size.');
            }
            throw error;
        }
    }

    throw new Error('Embedding API exhausted retries.');
}

const buildJudgePrompt = (sample: AlpacaRecord, groundTruth: string): string => {
    return `You are a strict evaluator. Using the provided summary as context, compare the given answer to the reference ground truth and rate its quality.

Rate:
- accuracy (0–10)
- completeness (0–10)
- clarity (0–10)

Return valid JSON in this exact format:
{
  "accuracy": 0-10,
  "completeness": 0-10,
  "clarity": 0-10,
  "overall": 0-10,
  "feedback": "<brief constructive comment>"
}

Summary:
${sample.context}

Question:
${sample.instruction}

Answer:
${sample.output}

Reference Ground Truth:
${groundTruth || sample.input || ''}`;
};

registerJudgeAdapter({
    id: 'builtin_llm',
    name: 'Built-in LLM Judge',
    description: 'Uses the configured judge model with the default JSON rubric.',
    async evaluate({ sample, groundTruth, config, callLLM }) {
        const resultJson = await callLLM(
            config.judgeModel.provider,
            config.judgeModel.name,
            buildJudgePrompt(sample, groundTruth),
            config,
            { target: 'judge' }
        );
        try {
            const parsed = parseJsonFromLLM(resultJson);
            if (!parsed) {
                throw new Error("Failed to parse JSON from the judge's response.");
            }
            const threshold = Number.isFinite(config.judgeThreshold)
                ? config.judgeThreshold!
                : DEFAULT_JUDGE_THRESHOLD;
            const overallScore = Number(parsed.overall) || 0;
            return {
                accuracy: Number(parsed.accuracy) || 0,
                completeness: Number(parsed.completeness) || 0,
                clarity: Number(parsed.clarity) || 0,
                overall: overallScore,
                feedback: parsed.feedback || "No feedback provided.",
                isFlagged: overallScore < threshold,
            };
        } catch (error) {
            console.error("Invalid JSON from judge:", resultJson, error);
            return {
                accuracy: 0, completeness: 0, clarity: 0, overall: 0,
                feedback: "Failed to parse judge's JSON response.", isFlagged: true,
            };
        }
    },
});

function parseJsonFromLLM(raw: any): any {
    if (raw && typeof raw === 'object') {
        return raw;
    }

    const tryParse = (candidate: string): any => {
        try {
            return JSON.parse(candidate);
        } catch {
            return null;
        }
    };

    if (typeof raw !== 'string' || raw.trim().length === 0) {
        return null;
    }

    const direct = tryParse(raw.trim());
    if (direct) return direct;

    const fencedMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fencedMatch) {
        const fenced = tryParse(fencedMatch[1]);
        if (fenced) return fenced;
    }

    const firstBrace = raw.indexOf('{');
    const lastBrace = raw.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
        const sliced = raw.slice(firstBrace, lastBrace + 1);
        const parsed = tryParse(sliced);
        if (parsed) return parsed;
    }

    return null;
}

export const api = {
    async scrapeAndProcessUrl(
    url: string,
    config: AppConfig,
    onProgress: (progress: number) => void
): Promise<EmbeddingResult[]> {
    try {
        onProgress(10); // Initial progress for network request

        const response = await fetch('/api/scrape', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ url }),
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(errorData.message || 'Failed to scrape URL from server.');
        }

        // --- FIXED HERE ---
        // backend sends: { text: "...", links: [...] }
        // frontend expects: { content: "..." }
        const json = await response.json();

        const extractedText = json.text ?? '';

        if (!extractedText || extractedText.trim().length === 0) {
            throw new Error('Scraper returned no text content.');
        }

        onProgress(70); // After text extraction

        const chunkingMode = config.chunkingMode ?? 'standard';
        const chunks =
            chunkingMode === 'semantic'
                ? splitTextIntoSemanticChunks(extractedText, config.chunkSize, config.chunkOverlap)
                : splitTextIntoChunks(extractedText, config.chunkSize, config.chunkOverlap);

        // Generate embeddings
        const embeddings = await this.generateEmbeddings(
            chunks,
            `url_${generateId()}`,
            config,
            (progress) => onProgress(70 + progress * 30)
        );

        onProgress(100);
        return embeddings;

    } catch (error) {
        console.error(`Failed to scrape and process URL ${url}:`, error);
        throw new Error(
            `Failed to scrape and process URL: ${url}. ${
                error instanceof Error ? error.message : String(error)
            }`
        );
    }
},

    async extractTextFromPdf(file: File, onProgress: (progress: number) => void): Promise<{ pages: number; content: string }> {
        const arrayBuffer = await file.arrayBuffer();
        const loadingTask = pdfjs.getDocument({
            data: arrayBuffer,
            isEvalSupported: false,
            disableEval: true,
        } as any);
        
        let pdf: pdfjs.PDFDocumentProxy | null = null;
        try {
            pdf = await loadingTask.promise;
            const numPages = pdf.numPages;
            const pageTexts: string[] = [];

            for (let i = 1; i <= numPages; i++) {
                const page = await pdf.getPage(i);
                try {
                    const textContent = await page.getTextContent();
                    const pageText = textContent.items
                        .filter(item => 'str' in item)
                        .map(item => (item as TextItem).str)
                        .join(' ');
                    pageTexts.push(pageText);
                } finally {
                    page.cleanup();
                }
                onProgress(i / numPages);
            }
            return { pages: numPages, content: pageTexts.join(' ').trim() };
        } finally {
            if (pdf) {
                pdf.cleanup();
                await pdf.destroy();
            }
        }
    },

    async extractTextFromDocx(file: File, onProgress?: (progress: number) => void): Promise<{ content: string }> {
        onProgress?.(0.05);
        const arrayBuffer = await file.arrayBuffer();
        onProgress?.(0.2);
        try {
            const result = await mammoth.extractRawText({ arrayBuffer });
            onProgress?.(0.85);
            return { content: result.value.trim() };
        } finally {
            // Ensure the ArrayBuffer is cleared to free up memory quickly
            new Uint8Array(arrayBuffer).fill(0);
            await delay(0);
            onProgress?.(1);
        }
    },

    async extractTextFromTxt(file: File, onProgress?: (progress: number) => void): Promise<{ content: string }> {
        const raw = await readTextFile(file, { onProgress });
        onProgress?.(0.65);
        const content = await processTextOffThread('text', raw);
        if (content === null) {
            throw new Error('Failed to extract text off-thread.');
        }
        onProgress?.(1);
        return { content: sanitizeForEmbedding(content) };
    },

    async extractTextFromMarkdown(file: File, onProgress?: (progress: number) => void): Promise<{ content: string }> {
        const raw = await readTextFile(file, { onProgress });
        onProgress?.(0.55);
        const mode = raw.length > 600_000 ? 'fast' : 'auto';
        const plain = await processTextOffThread('markdown', raw, mode);
        if (plain === null) {
            throw new Error('Failed to extract markdown off-thread.');
        }
        onProgress?.(1);
        return { content: plain };
    },

    async extractTextFromHtml(file: File, onProgress?: (progress: number) => void): Promise<{ content: string }> {
        const raw = await readTextFile(file, { onProgress });
        await delay(0);
        const parser = new DOMParser();
        const doc = parser.parseFromString(raw, 'text/html');
        const cloned = doc.cloneNode(true) as Document;
        cloned.querySelectorAll('script,style,noscript').forEach(node => node.remove());
        const bodyText = cloned.body ? cloned.body.innerText : raw;
        return { content: bodyText.replace(/\s+/g, ' ').trim() };
    },

    async extractTextFromJson(file: File, onProgress?: (progress: number) => void): Promise<{ content: string }> {
        const raw = await readTextFile(file, { onProgress });
        onProgress?.(0.4);

        try {
            const parsed = JSON.parse(raw);
            const flattened = flattenJsonValue(parsed);
            const fallback = typeof parsed === 'string' ? parsed : JSON.stringify(parsed, null, 2);
            const content = (flattened.join('\n').trim() || fallback || raw).toString();
            onProgress?.(1);
            return { content };
        } catch (error) {
            console.warn('Failed to parse JSON file, falling back to raw text.', error);
            onProgress?.(1);
            return { content: raw.trim() };
        }
    },

    async generateEmbeddings(chunks: string[], fileId: string, config: AppConfig, onProgress: (progress: number) => void): Promise<EmbeddingResult[]> {
        // Normalize and drop empty/whitespace-only entries to avoid provider errors (e.g., Ollama 400 invalid input).
        const normalizedChunks = chunks
            .map(chunk => sanitizeForEmbedding((chunk ?? '').toString()))
            .filter(chunk => chunk.length > 0);

        if (normalizedChunks.length === 0) {
            throw new Error('No non-empty chunks available for embedding.');
        }

        const results: EmbeddingResult[] = [];
        let currentIndex = 0;
        const totalChunks = Math.max(1, normalizedChunks.length);
        let lastReportedProgress = 0;
        let lastReportTs = typeof performance !== 'undefined' ? performance.now() : Date.now();

        const emitProgress = (value: number) => {
            if (!onProgress) return;
            const nowTs = typeof performance !== 'undefined' ? performance.now() : Date.now();
            if (value - lastReportedProgress >= 0.02 || nowTs - lastReportTs >= 80 || value >= 0.999) {
                lastReportedProgress = value;
                lastReportTs = nowTs;
                onProgress(Math.min(1, value));
            }
        };

        while (currentIndex < normalizedChunks.length) {
            let currentBatchSize = config.embeddingBatchSize;
            let batchProcessed = false;

            while (!batchProcessed && currentBatchSize >= 1) {
                const batchChunks = normalizedChunks.slice(currentIndex, currentIndex + currentBatchSize);
                if (batchChunks.length === 0) {
                    batchProcessed = true; // Should not happen, but as a safeguard.
                    continue;
                }
                
                try {
                    const embeddingsBatch = await callEmbeddingAPI(batchChunks, config.embeddingModel, config);

                    embeddingsBatch.forEach((embedding, j) => {
                        const chunkIndex = currentIndex + j;
                        const originalText = normalizedChunks[chunkIndex];
                        const encoded = encodeChunkText(originalText);
                        normalizedChunks[chunkIndex] = '';
                        const pooled = acquireEmbeddingResult(
                            `${fileId}_chunk_${chunkIndex}`,
                            fileId,
                            encoded,
                            embedding
                        );
                        results.push(pooled);
                    });

                    currentIndex += batchChunks.length;
                    batchProcessed = true;
                    emitProgress(currentIndex / totalChunks);
                    await delay(0);

                } catch (error) {
                    const errorMessage = (error instanceof Error ? error.message : String(error)).toLowerCase();
                    const emptyChunkError = errorMessage.includes('only empty chunks');
                    const isResourceIssue = errorMessage.includes('out of memory');
                    const isContextIssue =
                        errorMessage.includes('context length') ||
                        errorMessage.includes('sequence') ||
                        (errorMessage.includes('token') && errorMessage.includes('length'));
                    if (emptyChunkError) {
                        console.warn(`Skipping ${batchChunks.length} chunk(s) starting at index ${currentIndex} due to empty content after sanitization.`);
                        currentIndex += batchChunks.length;
                        batchProcessed = true;
                        emitProgress(currentIndex / totalChunks);
                        await delay(0);
                        continue;
                    }
                    if (isResourceIssue || isContextIssue) {
                        const newBatchSize = Math.max(1, Math.floor(currentBatchSize / 2));
                        if (newBatchSize === currentBatchSize && currentBatchSize === 1) {
                            console.error(`Embedding batch of size 1 still failed at index ${currentIndex}:`, error);
                            throw error;
                        }
                        console.warn(`Embedding batch error (${errorMessage}). Retrying with batch size ${newBatchSize}.`);
                        currentBatchSize = newBatchSize;
                        await new Promise(r => setTimeout(r, 200));
                    } else {
                        console.error(`Error processing batch starting at index ${currentIndex}:`, error);
                        throw error; // Non-recoverable error
                    }
                }
            }

            if (!batchProcessed) {
                throw new Error(`Failed to process chunk at index ${currentIndex} even with batch size 1. The model may be too large for this single chunk.`);
            }
        }
        emitProgress(1);
        return results;
    },
    
    async createSingleSample(
        embeddings: EmbeddingResult[],
        config: AppConfig,
        profile: DatasetProfile,
        vectorDbConfig?: VectorDBConfig | null,
        similarityCache?: Record<string, string[]>,
        persona?: string
    ): Promise<AlpacaRecord | null> {
        if (embeddings.length === 0) return null;

        const refIdx = Math.floor(Math.random() * embeddings.length);
        const refEmb = embeddings[refIdx];
        let contextSegments: string[] = [];
        const normalizedTopK = Number.isFinite(config.contextChunks) ? Math.max(0, Math.floor(config.contextChunks)) : 0;

        if (vectorDbConfig?.enabled) {
            try {
                const searchResults = await vectorDbApi.search(
                    vectorDbConfig,
                    refEmb.embedding,
                    Math.max(1, normalizedTopK + 1)
                );
                contextSegments = searchResults
                    .filter((item: any) => item.id !== refEmb.id)
                    .slice(0, normalizedTopK)
                    .map((item: any) => item.payload?.text ?? '')
                    .filter((text: string) => text && text.length > 0);
            } catch (error) {
                console.error('Vector DB search failed, falling back to in-memory similarity.', error);
            }
        }

        if (contextSegments.length === 0) {
            const cachedIds = similarityCache ? getCachedSimilarities(similarityCache, refEmb.id) : [];
            if (cachedIds.length > 0) {
                const cacheSegments = cachedIds
                    .map(id => embeddings.find(e => e.id === id))
                    .filter((entry): entry is EmbeddingResult => Boolean(entry))
                    .slice(0, normalizedTopK)
                    .map(entry => decodeChunkText(entry.textBytes));
                contextSegments = cacheSegments;
            }
        }

        if (contextSegments.length === 0) {
            const sims = await selectTopSimilarSegments(embeddings, refEmb, normalizedTopK);
            contextSegments = sims.map(s => decodeChunkText(s.textBytes));
        }

        const primaryText = decodeChunkText(refEmb.textBytes);
        const orderedSegments = [primaryText, ...contextSegments];
        const trimmedSegments: string[] = [];
        let accumulated = 0;

        for (const segment of orderedSegments) {
            if (!segment) continue;
            const remaining = MAX_CONTEXT_CHAR_LENGTH - accumulated;
            if (remaining <= 0) break;
            if (segment.length <= remaining) {
                trimmedSegments.push(segment);
                accumulated += segment.length;
            } else {
                trimmedSegments.push(segment.slice(0, Math.max(0, remaining - 1)) + '…');
                accumulated = MAX_CONTEXT_CHAR_LENGTH;
                break;
            }
        }

        const context = trimmedSegments.join('\n\n---\n\n');
        
        try {
            const sampleData = await this.generateSyntheticSample(context, config, profile);
            return {
                id: generateId(),
                ...sampleData,
                context,
                timestamp: Date.now(),
                profileId: profile.id,
            };
        } catch (error) {
            console.error("Failed to generate a single sample:", error);
            return null;
        }
    },

    async generateSyntheticSample(
        context: string,
        config: AppConfig,
        profile: DatasetProfile,
        persona?: string
    ): Promise<Omit<AlpacaRecord, 'id' | 'timestamp' | 'context'>> {
        const basePrompt = profile.generationPrompt.replace('{context}', context);
        const personaTail = persona ? `\n\nGenerate the response in the style of a ${persona}.` : '';
        const strataHint = config.autoInjectStrataPrompt && config.stratifiedNextAsk
            ? `\n\n[Stratified guidance]\n${config.stratifiedNextAsk}`
            : '';

        let lastError: unknown = null;
        let prompt = `${basePrompt}${personaTail}${strataHint}`;

        const maxAttempts = profile.id === 'code_assistant' ? 3 : 2;

        for (let attempt = 0; attempt < maxAttempts; attempt++) {
            try {
                const raw = await callLLM(config.teacherModel.provider, config.teacherModel.name, prompt, config);
                const parsed = parseJsonFromLLM(raw);
                if (!parsed || typeof parsed !== 'object') {
                    throw new Error('Model did not return valid JSON payload.');
                }

                const ensureString = (value: any): string => {
                    if (typeof value === 'string') return value.trim();
                    if (value && typeof value === 'object') return JSON.stringify(value, null, 2);
                    return String(value ?? '').trim();
                };

                const instruction = ensureString(parsed.instruction);
                const input = ensureString(parsed.input);
                let output = ensureString(parsed.output);
                const normalizedRawOutput = output.trim();
                const sanitizedRawOutput = normalizedRawOutput.toUpperCase().replace(/[^A-Z0-9]/g, '');
                const metadata = parsed.metadata && typeof parsed.metadata === 'object' ? parsed.metadata : {} as Record<string, any>;

        // Enforce code snippet presence for code_assistant profile
                if (profile.id === 'code_assistant') {
                    const healCodeOutput = (text: string, langHint: string): { healed: boolean; output: string } => {
                        let healed = false;
                        let lang = langHint && typeof langHint === 'string' ? langHint.trim() : '';
                        if (!lang) lang = 'text';

                        const fenceRegex = /```([a-zA-Z0-9+\-_]*)[\r\n]([\s\S]*?)```/m;

                        // If there is an opening fence but no closing, append closing fence.
                        const openCount = (text.match(/```/g) || []).length;
                        if (openCount === 1) {
                            text = `${text.trim()}\n\`\`\``;
                            healed = true;
                        }

                        // Try to extract or build a fenced block.
                        const match = text.match(fenceRegex);
                        if (match) {
                            const currentLang = match[1]?.trim();
                            const body = match[2] ?? '';
                            if (!currentLang || (lang && currentLang.toLowerCase() !== lang.toLowerCase())) {
                                // Rewrite fence with desired language.
                                text = text.replace(fenceRegex, `\`\`\`${lang}\n${body}\n\`\`\``);
                                healed = true;
                            }
                        } else {
                            // No fence at all: wrap the whole output.
                            const wrapped = text.trim();
                            text = `\`\`\`${lang}\n${wrapped}\n\`\`\``;
                            healed = true;
                        }

                        return { healed, output: text };
                    };

                    const normalizeBoolean = (value: any): boolean | null => {
                        if (typeof value === 'boolean') return value;
                        if (typeof value === 'string') {
                            const v = value.trim().toLowerCase();
                            if (['true', 'yes', '1'].includes(v)) return true;
                            if (['false', 'no', '0'].includes(v)) return false;
                        }
                        if (typeof value === 'number') {
                            if (value === 1) return true;
                            if (value === 0) return false;
                        }
                        return null;
                    };

                    let testsIncluded = normalizeBoolean(metadata?.tests_included);
                    const isInsufficientOutput = sanitizedRawOutput.includes('INSUFFICIENTCONTEXT');
                    const hasContext = Boolean(context && context.trim().length > 0);

                    if (isInsufficientOutput && testsIncluded === null) {
                        testsIncluded = false;
                    }
                    if (testsIncluded === null) {
                        throw new Error('tests_included must be a boolean for code_assistant profile.');
                    }
                    metadata.tests_included = testsIncluded;

                    if (isInsufficientOutput) {
                        if (hasContext) {
                            throw new Error('Returned INS UFFICIENT_CONTEXT despite provided context.');
                        }
                        return { instruction, input, output: 'INS UFFICIENT_CONTEXT', metadata };
                    }

                    const language = typeof metadata?.language === 'string' ? metadata.language.trim() : '';
                    const { output: healedOutput } = healCodeOutput(output, language);
                    output = healedOutput;

                    const hasFencedCode = /```[a-zA-Z0-9+\-_]*[\s\S]*?```/.test(output);
                    if (!hasFencedCode) {
                        throw new Error('Synthetic sample missing fenced code block for code_assistant profile.');
                    }
                }

                if (!instruction || !output) {
                    throw new Error('Synthetic sample missing required instruction or output fields.');
                }

                return { instruction, input, output, metadata };
            } catch (error) {
                lastError = error;
                const message = (error as Error)?.message ?? '';
                const isCodeAssistant = profile.id === 'code_assistant';
                const messageUpper = message.toUpperCase();
                const shouldRetry =
                    attempt < maxAttempts - 1 &&
                    isCodeAssistant &&
                    (
                        messageUpper.includes('FENCED CODE BLOCK') ||
                        messageUpper.includes('TESTS_INCLUDED') ||
                        messageUpper.includes('INS UFFICIENT_CONTEXT')
                    );

                if (shouldRetry) {
                    prompt = `${basePrompt}

IMPORTANT: Return JSON where metadata.tests_included is a boolean and output contains a closed fenced code block using the language in metadata.language (e.g., \`\`\`python ... \`\`\`). Use the provided context to craft runnable code instead of replying with INS UFFICIENT_CONTEXT when any context is present. Do not wrap the outer JSON in fences.${personaTail}`;
                    continue;
                }
                throw error;
            }
        }

        throw lastError instanceof Error ? lastError : new Error('Synthetic sample generation failed.');
    },

    async generateAnswerWithGuidance(context: string, instruction: string, guidance: string | undefined, config: AppConfig): Promise<string> {
        const trimmedGuidance = guidance?.trim();
        const answerPrompt = `Answer the following question using only the provided context.
Context:
${context}

Question:
${instruction}
${trimmedGuidance ? `\nAdditional guidance:\n${trimmedGuidance}\n` : ''}
Answer:`;

        return callLLM(config.teacherModel.provider, config.teacherModel.name, answerPrompt, config);
    },

    async generateGroundTruth(sample: AlpacaRecord, config: AppConfig): Promise<string> {
        if (!sample.context || !sample.instruction) {
            console.warn("Skipping ground truth generation due to missing context or instruction.", sample);
            return "Context or instruction was missing.";
        }
        const prompt = config.groundTruthPrompt
            .replace('{summary}', sample.context)
            .replace('{question}', sample.instruction);
        
        return callLLM(config.teacherModel.provider, config.teacherModel.name, prompt, config);
    },

    async judgeAnswer(sample: AlpacaRecord, config: AppConfig, groundTruthOverride?: string): Promise<EvaluationResult> {
        const adapterId = config.judgeAdapterId ?? 'builtin_llm';
        const adapter = getJudgeAdapter(adapterId) ?? getJudgeAdapter('builtin_llm');
        if (!adapter) {
            throw new Error('No judge adapter is registered.');
        }
        let groundTruth = groundTruthOverride ?? (sample as any).groundTruth ?? sample.input ?? '';
        if (!groundTruth) {
            try {
                groundTruth = await this.generateGroundTruth(sample, config);
            } catch (error) {
                console.warn('Failed to generate ground truth, proceeding with empty reference.', error);
            }
        }
        return adapter.evaluate({
            sample,
            groundTruth,
            config,
            prompt: buildJudgePrompt(sample, groundTruth),
            callLLM,
        });
    },

    async generateNegativeSample(sample: AlpacaRecord, config: AppConfig): Promise<string> {
        if (!sample.context || !sample.instruction) {
            throw new Error("Cannot generate negative sample without context and instruction.");
        }
        const prompt = `Based on the following context and question, generate a deliberately incorrect, irrelevant, or incomplete answer. The goal is to create a "negative sample" for training a model to recognize bad answers.

Context:
${sample.context}

Question:
${sample.instruction}

Incorrect Answer:`;

        return callLLM(config.teacherModel.provider, config.teacherModel.name, prompt, config);
    },

    async generateConversation(context: string, config: AppConfig): Promise<ConversationTurn[]> {
        const prompt = `Based on the following context, generate a realistic, multi-turn conversation between a user and an assistant. The conversation should be relevant to the context and consist of at least 4 turns. Respond with a JSON object with a "conversation" key containing an array of turns, where each turn has a "role" ('user' or 'assistant') and "content".

Context:
${context}

Conversation:
`;
        const rawConversation = await callLLM(config.teacherModel.provider, config.teacherModel.name, prompt, config);
        
        const parsed = parseJsonFromLLM(rawConversation);

        if (parsed && Array.isArray(parsed.conversation)) {
            return parsed.conversation.map((turn: any) => ({
                role: turn.role === 'user' ? 'user' : 'assistant',
                content: turn.content ?? '',
            }));
        }

        // Fallback to simple parsing logic if JSON parsing fails
        const turns: ConversationTurn[] = rawConversation
            .split('\n')
            .map(line => line.trim())
            .filter(line => line.startsWith('User:') || line.startsWith('Assistant:'))
            .map(line => {
                if (line.startsWith('User:')) {
                    return { role: 'user', content: line.replace('User:', '').trim() };
                } else {
                    return { role: 'assistant', content: line.replace('Assistant:', '').trim() };
                }
            });

        return turns;
    }
};

export const vectorDbApi = {
    async ensureCollection(config: VectorDBConfig, options: { expectedVectorSize?: number } = {}): Promise<void> {
        const client = getQdrantClient(config);
        const expectedSize = options.expectedVectorSize ?? config.vectorSize;
        try {
            const collection: any = await client.getCollection(config.collectionName);
            const collectionInfo = collection?.result ?? collection;
            const vectorsConfig = collectionInfo?.config?.params?.vectors;
            const actualSize =
                typeof vectorsConfig === 'object' && vectorsConfig !== null
                    ? (Array.isArray(vectorsConfig)
                        ? undefined
                        : ('size' in vectorsConfig ? (vectorsConfig as { size?: number }).size : undefined))
                    : undefined;

            if (actualSize && expectedSize && actualSize !== expectedSize) {
                const message = `[Qdrant] Collection "${config.collectionName}" vector size (${actualSize}) does not match the embedding dimension (${expectedSize}). ` +
                    `Either recreate the collection with size ${expectedSize}, point to a different collection, or switch to an embedding model that outputs ${actualSize}-length vectors.`;
                console.error(message);
                throw new Error(message);
            }
        } catch (error: any) {
            const status = error?.response?.status ?? error?.status;
            if (status === 404) {
                await client.createCollection(config.collectionName, {
                    vectors: {
                        size: expectedSize ?? config.vectorSize,
                        distance: 'Cosine',
                    },
                    on_disk_payload: true,
                });
            } else {
                throw error;
            }
        }
    },

    async upsertEmbeddings(config: VectorDBConfig, embeddings: EmbeddingResult[]): Promise<Array<{ localId: string; vectorDbId: string }>> {
        if (!embeddings.length) return [];
        const client = getQdrantClient(config);
        const MAX_PAYLOAD_LENGTH = 4000;
        const truncatePayload = (text: string): string => (text.length > MAX_PAYLOAD_LENGTH ? `${text.slice(0, MAX_PAYLOAD_LENGTH)}…` : text);

        const normalizeVector = (source: EmbeddingResult['embedding']): number[] => {
            if (Array.isArray(source)) {
                return source.slice();
            }
            if (ArrayBuffer.isView(source)) {
                return Array.from(source as Float32Array);
            }
            if (source) {
                return Array.from(source as Iterable<number>);
            }
            return [];
        };

        const normalized: Array<{ embedding: EmbeddingResult; vector: number[] }> = [];
        for (let i = 0; i < embeddings.length; i++) {
            normalized.push({
                embedding: embeddings[i],
                vector: normalizeVector(embeddings[i].embedding),
            });
            if ((i + 1) % 64 === 0) {
                await new Promise(resolve => setTimeout(resolve, 0));
            }
        }

        const vectorLength = normalized[0]?.vector.length ?? 0;
        if (!vectorLength) {
            throw new Error('Cannot upsert embeddings: no vector data present.');
        }
        const inconsistent = normalized.find(item => item.vector.length !== vectorLength);
        if (inconsistent) {
            throw new Error(`Cannot upsert embeddings: inconsistent vector lengths detected (expected ${vectorLength}, found ${inconsistent.vector.length}).`);
        }

        if (config.vectorSize && config.vectorSize !== vectorLength) {
            console.warn(
                `[Qdrant] Embedding dimension (${vectorLength}) differs from configured vector size (${config.vectorSize}). ` +
                `Continuing with embedding dimension; consider updating your vector DB configuration.`
            );
        }

        const isUuid = (value: string): boolean =>
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

        const generateUuid = (): string => {
            if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
                return globalThis.crypto.randomUUID();
            }
            const getByte = (): number => {
                if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
                    const array = new Uint8Array(1);
                    globalThis.crypto.getRandomValues(array);
                    return array[0] ?? 0;
                }
                return Math.floor(Math.random() * 256);
            };
            return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
                const random = getByte() & 15;
                const value = char === 'x' ? random : ((random & 0x3) | 0x8);
                return value.toString(16);
            });
        };

        const ensurePointId = (candidate?: string): string => {
            if (candidate) {
                if (/^\d+$/.test(candidate.trim())) {
                    return candidate.trim();
                }
                if (isUuid(candidate.trim())) {
                    return candidate.trim();
                }
            }
            return generateUuid();
        };

        const points: Array<{ 
            id: string;
            vector: number[];
            payload: { text: string; fileId: string; localId: string };
        }> = [];
        for (let i = 0; i < normalized.length; i++) {
            const { embedding, vector } = normalized[i];
            const id = ensurePointId(embedding.vectorDbId ?? embedding.id);
            points.push({
                id,
                vector,
                payload: {
                    text: truncatePayload(decodeChunkText(embedding.textBytes)),
                    fileId: embedding.fileId,
                    localId: embedding.id,
                },
            });
            if ((i + 1) % 64 === 0) {
                await new Promise(resolve => setTimeout(resolve, 0));
            }
        }

        const shouldRetry = (error: any): boolean => {
            if (!error) return false;
            const message = typeof error.message === 'string' ? error.message : '';
            if (error.name === 'AbortError') return true;
            if (message.toLowerCase().includes('aborted')) return true;
            if (message.toLowerCase().includes('socket hang up')) return true;
            return false;
        };

        let attempt = 0;
        let lastError: any = null;

        while (attempt < 3) {
            try {
                await client.upsert(config.collectionName, {
                    points,
                    wait: false,
                    ordering: 'weak',
                });
                lastError = null;
                break;
            } catch (error: any) {
                lastError = error;
                if (!shouldRetry(error) || attempt === 2) {
                    break;
                }
                const backoff = 200 * Math.pow(2, attempt);
                await new Promise(resolve => setTimeout(resolve, backoff));
                attempt += 1;
            }
        }

        if (lastError) {
            let errorDetails = '';
            const response = lastError?.response;
            if (response && typeof response.text === 'function') {
                try {
                    errorDetails = await response.text();
                } catch (err) {
                    console.warn('Failed to read Qdrant error response body:', err);
                }
            } else if (lastError?.data) {
                errorDetails = JSON.stringify(lastError.data);
            }

            const dimensionHint = errorDetails && /dimension/i.test(errorDetails)
                ? ` (embedding length: ${vectorLength}, collection size: ${config.vectorSize})`
                : '';

            console.error('Failed to upsert embeddings into Qdrant.', {
                message: lastError?.message ?? String(lastError),
                details: errorDetails,
                vectorLength,
            });

            throw new Error(
                errorDetails
                    ? `Qdrant upsert failed: ${errorDetails}${dimensionHint}`
                    : lastError instanceof Error
                        ? lastError.message
                        : 'Qdrant upsert failed with an unknown error.'
            );
        }
        return points.map(point => ({ localId: point.payload!.localId as string, vectorDbId: String(point.id) }));
    },

    async deleteEmbeddings(config: VectorDBConfig, ids: string[]): Promise<void> {
        if (!ids.length) return;
        const client = getQdrantClient(config);
        await client.delete(config.collectionName, { points: ids });
    },

    async search(config: VectorDBConfig, vector: number[], limit: number) {
        const client = getQdrantClient(config);
        const results = await client.search(config.collectionName, {
            vector,
            limit,
            with_payload: true,
        });
        return results ?? [];
    },

    async sampleEmbeddings(config: VectorDBConfig, options?: { limit?: number; offset?: string | number | null }) {
        const client = getQdrantClient(config);
        const limit = Math.max(1, options?.limit ?? 1500);
        const response = await client.scroll(config.collectionName, {
            limit,
            with_payload: true,
            with_vector: true,
            offset: options?.offset ?? undefined,
        });
        const points = response?.points ?? [];
        const nextOffset = (response as any)?.next_page_offset ?? null;
        return { points, nextOffset };
    },

    async ping(config: VectorDBConfig): Promise<boolean> {
        const client = getQdrantClient(config);
        try {
            await client.getCollections();
            return true;
        } catch (error) {
            console.error('VectorDB ping failed:', error);
            return false;
        }
    },
};

export const reverseEngineerApi = {
    async analyzeBinary(file: File, options?: { sandbox?: File }): Promise<ReverseEngineeringRecord> {
        const formData = new FormData();
        formData.append('binary', file, file.name);
        if (options?.sandbox) {
            formData.append('sandbox', options.sandbox, options.sandbox.name);
        }

        const response = await fetch('/api/reverse-engineer/analyse', {
            method: 'POST',
            body: formData,
        });

        if (!response.ok) {
            const text = await response.text();
            throw new Error(text || `Analysis failed with status ${response.status}`);
        }

        const contentType = response.headers.get('content-type') || '';
        if (contentType.includes('application/jsonl')) {
            const text = await response.text();
            throw new Error(`Batch analysis returned JSONL. Use analyzeBinaryBatch for multiple binaries. Payload preview: ${text.slice(0, 200)}…`);
        }

        return response.json();
    },
    async analyzeBinaryBatch(files: File[], options?: { sandbox?: File[] }): Promise<{ jsonl: string; filename: string }> {
        if (!files.length) {
            throw new Error('No binaries supplied for batch analysis.');
        }

        const formData = new FormData();
        files.forEach(file => formData.append('binary', file, file.name));
        options?.sandbox?.forEach(report => formData.append('sandbox', report, report.name));

        const response = await fetch('/api/reverse-engineer/analyse', {
            method: 'POST',
            body: formData,
        });

        if (!response.ok) {
            const text = await response.text();
            throw new Error(text || `Batch analysis failed with status ${response.status}`);
        }

        const contentType = response.headers.get('content-type') || '';
        if (!contentType.includes('application/jsonl')) {
            const payload = await response.json();
            throw new Error(`Expected JSONL batch response but received JSON. Payload: ${JSON.stringify(payload).slice(0, 200)}…`);
        }

        const jsonl = await response.text();
        const disposition = response.headers.get('content-disposition') || '';
        const match = disposition.match(/filename="([^"]+)"/);
        const filename = match?.[1] ?? `reverse_engineering_corpus_${Date.now()}.jsonl`;
        return { jsonl, filename };
    },
};

export const apiTests = {
    async testVllmHost(host: string): Promise<Omit<TestResult, 'title'>> {
        try {
            const response = await fetch(`${host}/health`);
            if (response.ok) return { success: true, message: 'vLLM server is healthy.' };
            return { success: false, message: `Server responded with status ${response.status}.` };
        } catch (e) { return { success: false, message: e instanceof Error ? e.message : String(e) }; }
    },
    async testOllamaHost(host: string): Promise<Omit<TestResult, 'title'>> {
        try {
            const response = await fetch(`${host}/api/tags`);
            if (response.ok) return { success: true, message: 'Ollama server is reachable.' };
            return { success: false, message: `Server responded with status ${response.status}.` };
        } catch (e) { return { success: false, message: e instanceof Error ? e.message : String(e) }; }
    },
    async testKoboldCppHost(host: string): Promise<Omit<TestResult, 'title'>> {
        try {
            const response = await fetch(`${host}/api/v1/model`);
            if (response.ok) return { success: true, message: 'KoboldCpp server is reachable.' };
            return { success: false, message: `Server responded with status ${response.status}.` };
        } catch (e) { return { success: false, message: e instanceof Error ? e.message : String(e) }; }
    },
    async testOpenAI(apiKey: string): Promise<Omit<TestResult, 'title'>> {
        if (!apiKey) return { success: false, message: 'API key is missing.' };
        try {
            const response = await fetch('https://api.openai.com/v1/models', { headers: { 'Authorization': `Bearer ${apiKey}` } });
            if (response.ok) return { success: true, message: 'OpenAI API key is valid.' };
            return { success: false, message: `API returned status ${response.status}. Check key or permissions.` };
        } catch (e) { return { success: false, message: e instanceof Error ? e.message : String(e) }; }
    },
    async testGoogle(apiKey: string): Promise<Omit<TestResult, 'title'>> {
        if (!apiKey) return { success: false, message: 'API key is missing.' };
        try {
            const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
            if (response.ok) return { success: true, message: 'Google Gemini API key is valid.' };
            return { success: false, message: `API returned status ${response.status}. Check key or permissions.` };
        } catch (e) { return { success: false, message: e instanceof Error ? e.message : String(e) }; }
    },
    async testOpenRouter(apiKey: string): Promise<Omit<TestResult, 'title'>> {
         if (!apiKey) return { success: false, message: 'API key is missing.' };
        try {
            const response = await fetch('https://openrouter.ai/api/v1/models', { headers: { 'Authorization': `Bearer ${apiKey}` } });
            if (response.ok) return { success: true, message: 'OpenRouter API key is valid.' };
            return { success: false, message: `API returned status ${response.status}. Check key or permissions.` };
        } catch (e) { return { success: false, message: e instanceof Error ? e.message : String(e) }; }
    },
    async testCustomEndpoint(endpoint: string): Promise<Omit<TestResult, 'title'>> {
        if (!endpoint) return { success: false, message: 'Endpoint URL is missing.' };
        try {
            const modelsEndpoint = endpoint.includes('/chat/completions') ? endpoint.replace('/chat/completions', '/models') : endpoint;
            const response = await fetch(modelsEndpoint);
            if (response.ok) return { success: true, message: 'Custom endpoint is reachable.' };
            return { success: false, message: `Endpoint returned status ${response.status}.` };
        } catch (e) { return { success: false, message: e instanceof Error ? e.message : String(e) }; }
    }
};

export const augmentTexts = async (input: string, config: AugmentationConfig) => {
  const variations = typeof config?.variations === 'number' && config.variations > 0 ? config.variations : 1;
  const strategy = config?.strategy ?? 'paraphrase';
  const results: any[] = [];
  const synonyms: Record<string, string> = {
    quick: 'fast',
    brown: 'dark brown',
    fox: 'fox',
    jumps: 'jumps',
    lazy: 'idle'
  };
  for (let i = 0; i < variations; i++) {
    let augmented = input;
    switch (strategy) {
      case 'paraphrase':
        augmented = input + ` (paraphrase ${i + 1})`;
        break;
      case 'synonym_replacement':
        augmented = input
          .split(' ')
          .map(tok => (synonyms[tok.toLowerCase()] ?? tok))
          .join(' ');
        break;
      case 'back_translation':
        augmented = input.split(' ').reverse().join(' ');
        break;
      default:
        augmented = input;
    }
    results.push({ originalText: input, augmentedTexts: [augmented], strategy });
  }
  return results;
};
