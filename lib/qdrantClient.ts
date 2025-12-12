import { QdrantClient } from '@qdrant/js-client-rest';
import { VectorDBConfig } from '../types';

const clientCache = new Map<string, QdrantClient>();

const cacheKey = (config: VectorDBConfig): string => {
    const base = config.host.replace(/\/+$/, '');
    return config.apiKey ? `${base}|${config.apiKey}` : base;
};

// Reuse Qdrant client instances per host/apiKey combo so reconnects don't thrash the pool.
export const getQdrantClient = (config: VectorDBConfig): QdrantClient => {
    const key = cacheKey(config);
    if (clientCache.has(key)) {
        return clientCache.get(key)!;
    }
    const client = new QdrantClient({
        url: config.host.replace(/\/+$/, ''),
        apiKey: config.apiKey || undefined,
    });
    clientCache.set(key, client);
    return client;
};
