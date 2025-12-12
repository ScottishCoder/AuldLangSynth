import { EmbeddingResult } from '../types';

export const acquireEmbeddingResult = (
    id: string,
    fileId: string,
    textBytes: Uint8Array,
    embeddingVector: number[]
): EmbeddingResult => {
    return {
        id,
        fileId,
        textBytes,
        embedding: embeddingVector,
        x: embeddingVector[0] ?? 0,
        y: embeddingVector[1] ?? 0,
        z: embeddingVector[2] ?? 0,
        inVectorDb: false,
    };
};

export const releaseEmbeddingResults = (items: EmbeddingResult[]): void => {
    // No-op now; we rely on GC for simplicity/stability.
    void items;
};
