/// <reference lib="webworker" />

import { splitTextIntoChunks, splitTextIntoSemanticChunks } from '../utils';
import { ChunkingMode } from '../types';

interface Strategy {
    target: number;
    overlap: number;
}

type ChunkRequest = {
    id: string;
    text: string;
    maxChunks: number;
    strategies: Strategy[];
    charFallbackSizes: number[];
    mode?: ChunkingMode;
};

type ChunkResponse =
    | { id: string; success: true; chunks: string[] }
    | { id: string; success: false; error: string };

const ctx: DedicatedWorkerGlobalScope = self as any;

const enforceChunkCap = (chunks: string[], maxChunks: number): string[] => {
    if (chunks.length <= maxChunks) return chunks;
    const mergeFactor = Math.ceil(chunks.length / maxChunks);
    const merged: string[] = [];
    for (let i = 0; i < chunks.length; i += mergeFactor) {
        merged.push(chunks.slice(i, i + mergeFactor).join('\n').trim());
    }
    return merged.filter(Boolean);
};

const splitByCharWindow = (text: string, windowSize: number): string[] => {
    if (!windowSize || windowSize <= 0) return [];
    const segments: string[] = [];
    for (let idx = 0; idx < text.length; idx += windowSize) {
        const slice = text.slice(idx, idx + windowSize).trim();
        if (slice.length > 0) segments.push(slice);
    }
    return segments;
};

const processRequest = (request: ChunkRequest): string[] => {
    const { text, strategies, maxChunks, charFallbackSizes, mode = 'standard' } = request;
    if (!text.trim()) return [];

    for (const strategy of strategies) {
        const chunks =
            mode === 'semantic'
                ? splitTextIntoSemanticChunks(text, strategy.target, strategy.overlap)
                : splitTextIntoChunks(text, strategy.target, strategy.overlap);
        if (chunks.length === 0) continue;
        const capped = enforceChunkCap(chunks, maxChunks);
        if (capped.length > 0) {
            return capped;
        }
    }

    for (const size of charFallbackSizes) {
        let chunks = splitByCharWindow(text, size);
        if (chunks.length === 0) continue;
        chunks = enforceChunkCap(chunks, maxChunks);
        if (chunks.length > 0) {
            return chunks;
        }
    }

    return [];
};

ctx.onmessage = (event: MessageEvent<ChunkRequest>) => {
    const request = event.data;
    const respond = (payload: ChunkResponse) => ctx.postMessage(payload);
    try {
        const chunks = processRequest(request);
        respond({ id: request.id, success: true, chunks });
    } catch (error) {
        respond({
            id: request.id,
            success: false,
            error: error instanceof Error ? error.message : String(error),
        });
    }
};

export {}; // ensure module scope
