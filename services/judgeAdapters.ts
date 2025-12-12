import { AlpacaRecord, AppConfig, EvaluationResult } from '../types';

export interface JudgeAdapterParams {
    sample: AlpacaRecord;
    groundTruth: string;
    config: AppConfig;
    prompt: string;
    callLLM: (
        provider: any,
        modelName: string,
        prompt: string,
        config: AppConfig,
        options?: { signal?: AbortSignal; target?: 'teacher' | 'judge' | 'embedding'; concurrency?: number }
    ) => Promise<string>;
}

export interface JudgeAdapter {
    id: string;
    name: string;
    description?: string;
    evaluate(params: JudgeAdapterParams): Promise<EvaluationResult>;
}

const registry = new Map<string, JudgeAdapter>();

// Lightweight plugin registry so providers can register their own judge implementations
// without importing one another. Keeps adapters tree-shakeable and discoverable at runtime.
export const registerJudgeAdapter = (adapter: JudgeAdapter): void => {
    registry.set(adapter.id, adapter);
};

export const getJudgeAdapter = (id: string): JudgeAdapter | undefined => {
    return registry.get(id);
};

export const listJudgeAdapters = (): JudgeAdapter[] => {
    return Array.from(registry.values());
};
