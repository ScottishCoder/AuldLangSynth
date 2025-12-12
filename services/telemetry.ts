import { TelemetryEvent } from '../types';
import { generateId } from '../utils';

type TelemetryListener = (event: TelemetryEvent) => void;

const telemetryBuffer: TelemetryEvent[] = [];
const listeners = new Set<TelemetryListener>();
const MAX_BUFFER = 1000;

export const recordTelemetry = (event: Omit<TelemetryEvent, 'id' | 'timestamp'> & { timestamp?: number; id?: string }) => {
    const enriched: TelemetryEvent = {
        id: event.id ?? generateId(),
        timestamp: event.timestamp ?? Date.now(),
        provider: event.provider,
        target: event.target,
        latencyMs: event.latencyMs,
        status: event.status,
        statusCode: event.statusCode,
        errorMessage: event.errorMessage,
        concurrency: event.concurrency,
    };
    telemetryBuffer.push(enriched);
    if (telemetryBuffer.length > MAX_BUFFER) {
        telemetryBuffer.shift();
    }
    listeners.forEach(listener => {
        try {
            listener(enriched);
        } catch (error) {
            console.warn('Telemetry listener failed:', error);
        }
    });
};

export const subscribeTelemetry = (listener: TelemetryListener): (() => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

export const getTelemetrySnapshot = (): TelemetryEvent[] => {
    return telemetryBuffer.slice();
};
