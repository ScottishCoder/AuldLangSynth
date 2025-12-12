/// <reference lib="webworker" />

type ExtractRequest = {
    id: string;
    kind: 'markdown' | 'text';
    payload: string;
    mode?: 'auto' | 'fast';
};

type ExtractResponse =
    | { id: string; success: true; content: string }
    | { id: string; success: false; error: string };

const ctx: DedicatedWorkerGlobalScope = self as any;

ctx.onmessage = async event => {
    const request = event.data as ExtractRequest;
    const payload = (request as any).payload ?? '';
    const content = typeof payload === 'string' ? payload : '';
    const respond = (message: ExtractResponse) => ctx.postMessage(message);
    respond({ id: request.id, success: true, content });
};

export {}; // ensure module scope
