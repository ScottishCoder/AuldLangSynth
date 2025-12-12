import React, { useCallback, useMemo, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import type { DatasetRecord } from '../types';
import { isAlpacaRecord } from './DatasetView';

type ExactCluster = { hash: string; records: DatasetRecord[] };
type NearCluster = { ids: string[]; scoreRange: [number, number]; representative: DatasetRecord };

const normalizeText = (record: DatasetRecord): string => {
    const metadataText = JSON.stringify(record.metadata ?? {});

    if (isAlpacaRecord(record)) {
        const parts = [
            record.instruction ?? '',
            record.input ?? '',
            record.output ?? '',
            record.context ?? '',
            metadataText,
        ];
        return parts
            .join('\n')
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim();
    }

    const turnsText =
        record.turns
            ?.map(turn =>
                `${turn.role}: ${
                    typeof turn.content === 'string' ? turn.content : JSON.stringify(turn.content)
                }`
            )
            .join('\n') ?? '';

    return [record.context ?? '', turnsText, metadataText]
        .join('\n')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
};

const getRecordLabel = (record: DatasetRecord): string => {
    if (record.id) return record.id;
    if (isAlpacaRecord(record)) return record.instruction?.slice(0, 12) || 'record';
    const firstTurn = record.turns?.find(t => t.role === 'user') ?? record.turns?.[0];
    const content =
        firstTurn?.content && typeof firstTurn.content === 'string'
            ? firstTurn.content
            : firstTurn?.content
            ? JSON.stringify(firstTurn.content)
            : '';
    return content.slice(0, 12) || 'record';
};

const hashString = async (value: string): Promise<string> => {
    if (globalThis.crypto?.subtle) {
        const encoder = new TextEncoder();
        const buffer = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(value));
        return Array.from(new Uint8Array(buffer))
            .map(byte => byte.toString(16).padStart(2, '0'))
            .join('');
    }
    // Fallback (non-cryptographic) for environments without SubtleCrypto
    let hash = 0;
    for (let i = 0; i < value.length; i++) {
        hash = (hash << 5) - hash + value.charCodeAt(i);
        hash |= 0;
    }
    return `fallback-${hash >>> 0}`;
};

const shingle = (text: string, size = 4): Set<string> => {
    const tokens = text.split(' ');
    const shingles = new Set<string>();
    for (let i = 0; i <= tokens.length - size; i++) {
        shingles.add(tokens.slice(i, i + size).join(' '));
    }
    return shingles;
};

const jaccard = (a: Set<string>, b: Set<string>): number => {
    if (a.size === 0 && b.size === 0) return 1;
    let intersection = 0;
    for (const item of a) {
        if (b.has(item)) intersection += 1;
    }
    const union = a.size + b.size - intersection;
    return union === 0 ? 0 : intersection / union;
};

export const DedupView: React.FC = () => {
    const dataset = useAppStore(state => state.dataset);
    const removeDatasetRecords = useAppStore(state => state.removeDatasetRecords);
    const [similarityCutoff, setSimilarityCutoff] = useState(0.92);
    const [maxPairs, setMaxPairs] = useState(30);
    const [isScanning, setIsScanning] = useState(false);
    const [exactClusters, setExactClusters] = useState<ExactCluster[]>([]);
    const [nearClusters, setNearClusters] = useState<NearCluster[]>([]);
    const [log, setLog] = useState<string[]>([]);

    const pushLog = useCallback((msg: string) => {
        setLog(prev => [...prev.slice(-60), `${new Date().toLocaleTimeString()} — ${msg}`]);
    }, []);

    const runScan = useCallback(async () => {
        setIsScanning(true);
        setExactClusters([]);
        setNearClusters([]);
        pushLog('Starting deduplication scan…');

        try {
            const normalized = dataset.map(record => ({
                record,
                normalized: normalizeText(record),
            }));

            // Exact clusters
            const hashMap = new Map<string, ExactCluster>();
            for (const item of normalized) {
                const hash = await hashString(item.normalized);
                const cluster = hashMap.get(hash) ?? { hash, records: [] };
                cluster.records.push(item.record);
                hashMap.set(hash, cluster);
            }
            const exact = Array.from(hashMap.values()).filter(c => c.records.length > 1);
            setExactClusters(exact);
            pushLog(`Exact duplicates: ${exact.reduce((sum, c) => sum + (c.records.length - 1), 0)} extra copies found.`);

            // Near-duplicate detection using shingles + Jaccard
            const signatures = normalized.map(item => ({
                id: getRecordLabel(item.record),
                record: item.record,
                sig: shingle(item.normalized, 4),
            }));

            const edges: Array<{ a: number; b: number; score: number }> = [];
            for (let i = 0; i < signatures.length; i++) {
                const limit = Math.min(signatures.length, i + 1 + maxPairs);
                for (let j = i + 1; j < limit; j++) {
                    const score = jaccard(signatures[i].sig, signatures[j].sig);
                    if (score >= similarityCutoff) {
                        edges.push({ a: i, b: j, score });
                    }
                }
            }

            // Build clusters (connected components)
            const parent = Array.from({ length: signatures.length }, (_, i) => i);
            const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
            const unite = (x: number, y: number) => {
                const rx = find(x);
                const ry = find(y);
                if (rx !== ry) parent[ry] = rx;
            };
            edges.forEach(e => unite(e.a, e.b));

            const buckets = new Map<number, number[]>();
            signatures.forEach((_, idx) => {
                const root = find(idx);
                const arr = buckets.get(root) ?? [];
                arr.push(idx);
                buckets.set(root, arr);
            });

            const near: NearCluster[] = [];
            for (const members of buckets.values()) {
                if (members.length < 2) continue;
                let min = 1;
                let max = 0;
                for (const a of members) {
                    for (const b of members) {
                        if (a >= b) continue;
                        const score = jaccard(signatures[a].sig, signatures[b].sig);
                        min = Math.min(min, score);
                        max = Math.max(max, score);
                    }
                }
                near.push({
                    ids: members.map(i => signatures[i].id),
                    scoreRange: [parseFloat(min.toFixed(2)), parseFloat(max.toFixed(2))],
                    representative: signatures[members[0]].record,
                });
            }
            near.sort((a, b) => b.scoreRange[1] - a.scoreRange[1]);
            setNearClusters(near);
            pushLog(`Near-duplicate clusters: ${near.length} groups at cutoff ${similarityCutoff}.`);
        } catch (error) {
            console.error('Dedup scan failed:', error);
            pushLog(error instanceof Error ? error.message : String(error));
        } finally {
            setIsScanning(false);
        }
    }, [dataset, maxPairs, pushLog, similarityCutoff]);

    const sampleCount = dataset.length;
    const dupCount = useMemo(
        () => exactClusters.reduce((sum, cluster) => sum + (cluster.records.length - 1), 0),
        [exactClusters]
    );

    const handleRemoveExactDuplicates = useCallback(() => {
        const ids = exactClusters.flatMap(cluster => cluster.records.slice(1).map(r => r.id).filter(Boolean));
        if (!ids.length) {
            pushLog('No duplicate copies to remove.');
            return;
        }
        removeDatasetRecords(ids);
        setExactClusters([]);
        setNearClusters([]);
        pushLog(`Removed ${ids.length} duplicate record(s).`);
    }, [exactClusters, pushLog, removeDatasetRecords]);

    return (
        <div className="space-y-6">
            <header className="space-y-1">
                <p className="text-sm uppercase tracking-wide text-indigo-300 font-semibold">Data hygiene</p>
                <h1 className="text-4xl font-bold">Deduplication</h1>
                <p className="text-gray-400 max-w-3xl">
                    Find exact and near-duplicate samples in your dataset. Uses fast hashing for exact matches and
                    shingle-based Jaccard similarity for near matches.
                </p>
            </header>

            <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="bg-gray-800 border border-gray-700 rounded-lg p-4 space-y-3">
                    <h2 className="text-lg font-semibold text-white">Settings</h2>
                    <label className="block text-sm text-gray-300 space-y-1">
                        <span>Similarity cutoff (near-duplicates)</span>
                        <input
                            type="range"
                            min={0.7}
                            max={0.99}
                            step={0.01}
                            value={similarityCutoff}
                            onChange={e => setSimilarityCutoff(parseFloat(e.target.value))}
                            className="w-full"
                        />
                        <span className="text-xs text-gray-400">Current: {similarityCutoff.toFixed(2)}</span>
                    </label>
                    <label className="block text-sm text-gray-300 space-y-1">
                        <span>Max neighbor comparisons per sample</span>
                        <input
                            type="number"
                            min={5}
                            max={200}
                            value={maxPairs}
                            onChange={e => setMaxPairs(Number(e.target.value) || 0)}
                            className="w-full bg-gray-900 border border-gray-700 rounded-md px-3 py-2 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <span className="text-xs text-gray-400">
                            Limits pairwise checks to keep scans responsive. Larger values find more neighbors.
                        </span>
                    </label>
                    <button
                        onClick={() => void runScan()}
                        disabled={isScanning || sampleCount === 0}
                        className="w-full px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {isScanning ? 'Scanning…' : 'Run scan'}
                    </button>
                    <p className="text-xs text-gray-400">Samples: {sampleCount}</p>
                </div>

                <div className="bg-gray-800 border border-gray-700 rounded-lg p-4 space-y-2">
                    <h3 className="text-lg font-semibold text-white">Exact duplicates</h3>
                    <div className="flex items-center justify-between text-sm text-gray-400">
                        <p>
                            {exactClusters.length} clusters · {dupCount} extra copies
                        </p>
                        <button
                            onClick={handleRemoveExactDuplicates}
                            disabled={dupCount === 0 || isScanning}
                            className="px-3 py-1 rounded-md bg-red-600 hover:bg-red-500 text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            Remove duplicates
                        </button>
                    </div>
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                        {exactClusters.length === 0 && <p className="text-sm text-gray-500">None found yet.</p>}
                        {exactClusters.map(cluster => (
                            <div key={cluster.hash} className="border border-gray-700 rounded-md p-2 bg-gray-900">
                                <p className="text-xs text-gray-400">Hash: {cluster.hash.slice(0, 12)}…</p>
                                <p className="text-sm text-gray-200">
                                    {cluster.records.length} records (showing first):
                                </p>
                                <p className="text-xs text-gray-300 line-clamp-2">
                                    {normalizeText(cluster.records[0]).slice(0, 240)}
                                </p>
                            </div>
                        ))}
                    </div>
                </div>

                <div className="bg-gray-800 border border-gray-700 rounded-lg p-4 space-y-2">
                    <h3 className="text-lg font-semibold text-white">Near-duplicate clusters</h3>
                    <p className="text-sm text-gray-400">{nearClusters.length} clusters</p>
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                        {nearClusters.length === 0 && <p className="text-sm text-gray-500">None found yet.</p>}
                        {nearClusters.slice(0, 10).map((cluster, idx) => (
                            <div key={idx} className="border border-gray-700 rounded-md p-2 bg-gray-900">
                                <p className="text-xs text-gray-400">
                                    {cluster.ids.length} records · similarity {cluster.scoreRange[0]} - {cluster.scoreRange[1]}
                                </p>
                                <p className="text-xs text-gray-300 line-clamp-2">
                                    {normalizeText(cluster.representative).slice(0, 240)}
                                </p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            <section className="bg-gray-800 border border-gray-700 rounded-lg p-4 space-y-2">
                <div className="flex items-center justify-between">
                    <h3 className="text-lg font-semibold text-white">Activity</h3>
                    <button
                        onClick={() => setLog([])}
                        className="text-xs text-indigo-300 hover:text-indigo-200"
                    >
                        Clear
                    </button>
                </div>
                <div className="max-h-48 overflow-y-auto space-y-1 text-xs text-gray-300 font-mono">
                    {log.length === 0 && <p className="text-gray-500">Run a scan to see logs.</p>}
                    {log.slice().reverse().map((entry, idx) => (
                        <p key={idx}>{entry}</p>
                    ))}
                </div>
            </section>
        </div>
    );
};
