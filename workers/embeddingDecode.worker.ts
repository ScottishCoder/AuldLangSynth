/// <reference lib="webworker" />

const textEncoder = new TextEncoder();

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

type DecodeRequest = {
    id: string;
    points: Array<Record<string, unknown>>;
};

type DecodedEmbedding = {
    localId: string;
    fileId: string;
    vectorDbId: string;
    vector: number[];
    textBytes: Uint8Array;
};

type DecodeResponse =
    | { id: string; success: true; embeddings: DecodedEmbedding[] }
    | { id: string; success: false; error: string };

const ctx: DedicatedWorkerGlobalScope = self as any;

ctx.onmessage = (event: MessageEvent<DecodeRequest>) => {
    const request = event.data;
    const respond = (payload: DecodeResponse, transfer?: Transferable[]) => ctx.postMessage(payload, transfer ?? []);
    try {
        const embeddings: DecodedEmbedding[] = [];
        const transferables: Transferable[] = [];

        for (const point of request.points) {
            const payload = (point?.payload ?? {}) as Record<string, unknown>;
            const text = typeof payload.text === 'string' ? payload.text : '';
            const localIdSource = payload.localId != null ? String(payload.localId) : point.id != null ? String(point.id) : null;
            if (!localIdSource) continue;
            const fileId = payload.fileId != null ? String(payload.fileId) : 'unknown';
            const vector = extractPointVector(point.vector);
            if (!vector.length) continue;
            const textBytes = textEncoder.encode(text);
            transferables.push(textBytes.buffer);
            embeddings.push({
                localId: localIdSource,
                fileId,
                vectorDbId: point.id != null ? String(point.id) : localIdSource,
                vector,
                textBytes,
            });
        }

        respond({ id: request.id, success: true, embeddings }, transferables);
    } catch (error) {
        respond({
            id: request.id,
            success: false,
            error: error instanceof Error ? error.message : String(error),
        });
    }
};

export {}; // ensure module scope

