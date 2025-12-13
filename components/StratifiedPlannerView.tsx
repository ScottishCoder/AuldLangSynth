import React, { useEffect, useMemo, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import { getDatasetProfile } from '../data/datasetProfiles';
import type { DatasetRecord, DatasetProfile } from '../types';

type AxisKey = 'length' | 'domain' | 'difficulty';
type TargetConfig = Record<AxisKey, Record<string, number>>;

const DEFAULT_TARGETS: TargetConfig = {
    length: { short: 30, medium: 50, long: 20 },
    domain: { security: 40, productivity: 30, general: 30 },
    difficulty: { easy: 40, medium: 40, hard: 20 },
};

const STORAGE_KEY = 'stratified-targets';
const buildStorageKey = (profileId: string) => `${STORAGE_KEY}-${profileId || 'default'}`;

const clamp = (value: number) => Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));

const normalizeTargets = (axisTargets: Record<string, number>) => {
    const entries = Object.entries(axisTargets);
    const total = entries.reduce((sum, [, v]) => sum + v, 0);
    if (!total) return axisTargets;
    return Object.fromEntries(entries.map(([k, v]) => [k, Number((v / total * 100).toFixed(2))]));
};

const bucketLength = (record: DatasetRecord): 'short' | 'medium' | 'long' => {
    const text = 'turns' in record
        ? record.turns.map(t => t.content).join(' ')
        : [record.instruction, record.input, record.output].filter(Boolean).join(' ');
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    if (words <= 80) return 'short';
    if (words <= 200) return 'medium';
    return 'long';
};

const getDomain = (record: DatasetRecord): string => {
    return (record as any)?.metadata?.domain
        || (record as any)?.profileId
        || 'unlabeled';
};

const getDifficulty = (record: DatasetRecord): string => {
    return (record as any)?.metadata?.difficulty || 'unlabeled';
};

const buildDomainTargets = (profile: DatasetProfile | null, records: DatasetRecord[]): Record<string, number> => {
    const fromTopics = profile?.topics && profile.topics.length > 0
        ? profile.topics.map(topic => topic.toString().toLowerCase())
        : null;
    if (fromTopics) {
        const even = 100 / fromTopics.length;
        return fromTopics.reduce<Record<string, number>>((acc, key) => {
            acc[key] = Number(even.toFixed(2));
            return acc;
        }, {});
    }

    const domainCounts: Record<string, number> = {};
    records.forEach(record => {
        const domainKey = getDomain(record).toString().toLowerCase();
        domainCounts[domainKey] = (domainCounts[domainKey] || 0) + 1;
    });
    const domainKeys = Object.keys(domainCounts);
    if (domainKeys.length === 0) return DEFAULT_TARGETS.domain;

    const evenSplit = domainKeys.reduce<Record<string, number>>((acc, key) => {
        acc[key] = Number((100 / domainKeys.length).toFixed(2));
        return acc;
    }, {});

    return evenSplit;
};

export const StratifiedPlannerView: React.FC = () => {
    const dataset = useAppStore(state => state.dataset);
    const datasetProfileId = useAppStore(state => state.datasetProfileId);
    const updateConfig = useAppStore(state => state.updateConfig);
    const autoInject = useAppStore(state => state.config.autoInjectStrataPrompt ?? false);
    const lastHint = useAppStore(state => state.config.stratifiedNextAsk ?? '');

    const filteredDataset = useMemo(() => {
        return dataset.filter(record => (record as any)?.profileId === datasetProfileId);
    }, [dataset, datasetProfileId]);

    const storageKey = useMemo(() => buildStorageKey(String(datasetProfileId ?? 'default')), [datasetProfileId]);

    const [targets, setTargets] = useState<TargetConfig>(DEFAULT_TARGETS);
    const [hasCustomTargets, setHasCustomTargets] = useState<boolean>(false);
    const [promptPreview, setPromptPreview] = useState<string>('');
    const [autoInjectEnabled, setAutoInjectEnabled] = useState<boolean>(autoInject);
    const activeProfile = useMemo(() => getDatasetProfile(datasetProfileId), [datasetProfileId]);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        try {
            const raw = window.localStorage.getItem(storageKey);
            if (!raw) {
                setTargets({
                    ...DEFAULT_TARGETS,
                    domain: buildDomainTargets(activeProfile, filteredDataset),
                });
                setHasCustomTargets(false);
                return;
            }
            const parsed = JSON.parse(raw);
            setTargets({ ...DEFAULT_TARGETS, ...parsed });
            setHasCustomTargets(true);
        } catch {
            setTargets({
                ...DEFAULT_TARGETS,
                domain: buildDomainTargets(activeProfile, filteredDataset),
            });
            setHasCustomTargets(false);
        }
    }, [storageKey, filteredDataset, activeProfile]);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            window.localStorage.setItem(storageKey, JSON.stringify(targets));
        }
    }, [targets, storageKey]);

    useEffect(() => {
        setAutoInjectEnabled(autoInject);
    }, [autoInject]);

    useEffect(() => {
        if (hasCustomTargets) return;
        if (!filteredDataset.length && !(activeProfile?.topics?.length)) return;
        const dynamicDefaults = {
            ...DEFAULT_TARGETS,
            domain: buildDomainTargets(activeProfile, filteredDataset),
        };
        const currentDomain = targets.domain;
        const nextDomain = dynamicDefaults.domain;
        const sameKeys = Object.keys(currentDomain).length === Object.keys(nextDomain).length &&
            Object.keys(currentDomain).every(key => Math.abs((currentDomain[key] ?? 0) - (nextDomain[key] ?? 0)) < 0.001);
        if (!sameKeys) {
            setTargets(prev => ({ ...prev, domain: nextDomain }));
        }
    }, [filteredDataset, hasCustomTargets, targets.domain, activeProfile]);

    const stats = useMemo(() => {
        const totals: Record<AxisKey, Record<string, number>> = {
            length: {},
            domain: {},
            difficulty: {},
        };
        filteredDataset.forEach(record => {
            const lengthBucket = bucketLength(record);
            totals.length[lengthBucket] = (totals.length[lengthBucket] || 0) + 1;

            const domain = getDomain(record).toString().toLowerCase();
            totals.domain[domain] = (totals.domain[domain] || 0) + 1;

            const difficulty = getDifficulty(record).toString().toLowerCase();
            totals.difficulty[difficulty] = (totals.difficulty[difficulty] || 0) + 1;
        });
        const totalRecords = filteredDataset.length || 1;
        const toPercent = (counts: Record<string, number>) =>
            Object.fromEntries(
                Object.entries(counts).map(([k, v]) => [k, Number(((v / totalRecords) * 100).toFixed(2))])
            );
        return {
            counts: totals,
            percents: {
                length: toPercent(totals.length),
                domain: toPercent(totals.domain),
                difficulty: toPercent(totals.difficulty),
            },
        };
    }, [filteredDataset]);

    const computeGaps = (axis: AxisKey) => {
        const desired = targets[axis];
        const current = stats.percents[axis];
        const keys = Array.from(
            new Set([...Object.keys(desired), ...Object.keys(current)])
        );
        const gaps = keys.map(key => {
            const target = desired[key] ?? 0;
            const have = current[key] ?? 0;
            return { key, target, have, gap: Number((target - have).toFixed(2)) };
        });

        // Prefer under-filled strata (positive gaps). If none, fall back to the largest overshoot.
        const positives = gaps.filter(g => g.gap > 0).sort((a, b) => b.gap - a.gap);
        if (positives.length) return positives;

        return gaps.sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
    };

    const recomputePrompt = () => {
        const lengthGap = computeGaps('length')[0];
        const domainGap = computeGaps('domain')[0];
        const difficultyGap = computeGaps('difficulty')[0];

        const ask = [
            domainGap?.key ?? 'any domain',
            difficultyGap?.key ?? 'any difficulty',
            `${lengthGap?.key ?? 'medium'} length`,
        ].join(', ');

        const prompt = [
            `Target strata (under-filled first): domain=${domainGap?.key ?? 'any'}, difficulty=${difficultyGap?.key ?? 'any'}, length=${lengthGap?.key ?? 'medium'}.`,
            `Generate samples that satisfy all three; reject anything outside these bins.`,
            `Ensure outputs meet judge criteria; discard if safety or format fails.`,
            `Stop once strata targets are met; otherwise continue filling underrepresented bins first.`,
        ].join(' ');

        const next = `Next ask (${ask}): ${prompt}`;
        setPromptPreview(next);
        updateConfig({ stratifiedNextAsk: next });
    };

    useEffect(() => {
        recomputePrompt();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filteredDataset, targets]);

    useEffect(() => {
        if (promptPreview && promptPreview !== lastHint) {
            updateConfig({ stratifiedNextAsk: promptPreview });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [promptPreview]);

    const handleTargetChange = (axis: AxisKey, bucket: string, value: number) => {
        setHasCustomTargets(true);
        setTargets(prev => ({
            ...prev,
            [axis]: {
                ...prev[axis],
                [bucket]: clamp(value),
            },
        }));
    };

    const handleNormalize = (axis: AxisKey) => {
        setTargets(prev => ({
            ...prev,
            [axis]: normalizeTargets(prev[axis]),
        }));
    };

    const renderAxisCard = (axis: AxisKey, title: string, description: string) => {
        const gaps = computeGaps(axis);
        return (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                    <div>
                        <p className="text-sm text-indigo-200 font-semibold uppercase tracking-wide">{title}</p>
                        <p className="text-xs text-gray-400 mt-1">{description}</p>
                    </div>
                    <button
                        className="text-xs px-3 py-1 rounded-md bg-gray-800 border border-gray-700 text-gray-200 hover:border-indigo-500"
                        onClick={() => handleNormalize(axis)}
                    >
                        Normalize
                    </button>
                </div>
                <div className="space-y-3">
                    {gaps.map(({ key, target, have, gap }) => (
                        <div key={key} className="bg-gray-800/70 border border-gray-700 rounded-lg p-3">
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <span className="inline-flex px-2 py-1 rounded-full text-xs font-semibold bg-gray-900 text-gray-200 border border-gray-700">
                                        {key}
                                    </span>
                                    <span className="text-xs text-gray-400">Target {target}%</span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <input
                                        type="number"
                                        className="w-20 bg-gray-900 border border-gray-700 rounded-md px-2 py-1 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                        value={target}
                                        min={0}
                                        max={100}
                                        step={1}
                                        onChange={e => handleTargetChange(axis, key, Number(e.target.value))}
                                    />
                                    <span className="text-xs text-gray-400">Seen {have}%</span>
                                    <span
                                        className={`text-xs font-semibold ${gap > 0 ? 'text-amber-300' : 'text-emerald-300'}`}
                                    >
                                        Gap {gap > 0 ? '+' : ''}{gap}%
                                    </span>
                                </div>
                            </div>
                            <div className="mt-2 h-2 bg-gray-900 rounded-full overflow-hidden border border-gray-800">
                                <div
                                    className="h-full bg-indigo-500"
                                    style={{ width: `${Math.min(100, have)}%` }}
                                />
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        );
    };

    return (
        <div className="space-y-6">
            <header className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-bold text-white">Stratified Generation Planner</h1>
                    <p className="text-gray-400 mt-2">
                        Steer the teacher toward under-filled strata while keeping the judge as the gatekeeper. Toggle auto-injection to feed the next ask into the teacher automatically.
                    </p>
                </div>
                <div className="bg-gray-800 border border-gray-700 rounded-lg px-4 py-2 text-sm text-gray-200">
                    Dataset size: <span className="font-semibold text-white">{filteredDataset.length.toLocaleString()}</span> records
                </div>
            </header>

            <section className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                {renderAxisCard('length', 'Length Buckets', 'Balance short/medium/long outputs to hit downstream distribution needs.')}
                {renderAxisCard('domain', 'Domain / Topic', 'Keep coverage across domains; set targets to avoid overfitting to one area.')}
                {renderAxisCard('difficulty', 'Difficulty', 'Mix easy/medium/hard cases to smooth curriculum and avoid brittleness.')}
            </section>

            <section className="grid grid-cols-1 xl:grid-cols-[2fr,1fr] gap-4">
                <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-4">
                    <div className="flex items-center justify-between">
                        <div>
                            <p className="text-sm font-semibold text-indigo-200 uppercase tracking-wide">Recommended Next Ask</p>
                            <p className="text-xs text-gray-400">We pick the highest gaps across axes and build a steering prompt for the teacher.</p>
                        </div>
                        <button
                            onClick={recomputePrompt}
                            className="px-3 py-1 text-sm rounded-md bg-indigo-600 hover:bg-indigo-700 text-white font-semibold transition-colors"
                        >
                            Refresh
                        </button>
                    </div>
                    <div className="bg-gray-800/70 border border-gray-700 rounded-lg p-4">
                        <p className="text-sm text-gray-200 whitespace-pre-wrap">{promptPreview}</p>
                    </div>
                    <div className="flex items-center justify-between">
                        <div className="text-xs text-gray-400">
                            Paste this into your teacher prompt block, or enable auto-injection to add it for you. Only accept samples that pass judge thresholds and move the live mix toward targets.
                        </div>
                        <label className="inline-flex items-center gap-2 text-sm text-gray-200">
                            <input
                                type="checkbox"
                                className="h-4 w-4 text-indigo-600 focus:ring-indigo-500 border-gray-600 rounded"
                                checked={autoInjectEnabled}
                                onChange={e => {
                                    const next = e.target.checked;
                                    setAutoInjectEnabled(next);
                                    updateConfig({ autoInjectStrataPrompt: next, stratifiedNextAsk: promptPreview || lastHint });
                                }}
                            />
                            Auto-inject into teacher
                        </label>
                    </div>
                </div>
                <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 space-y-3">
                    <p className="text-sm font-semibold text-indigo-200 uppercase tracking-wide">How to use</p>
                    <ul className="list-disc list-inside text-xs text-gray-300 space-y-2">
                        <li>Set target proportions per axis (values auto-normalize).</li>
                        <li>Watch live coverage; gaps show where the generator should focus.</li>
                        <li>Use the recommended prompt to steer the teacher; keep the judge as the acceptance gate.</li>
                        <li>Toggle auto-injection to have the app append the next ask to teacher prompts automatically.</li>
                        <li>Without auto-injection enabled, this page is read-only; with it on, we append the hint to teacher prompts.</li>
                    </ul>
                </div>
            </section>
        </div>
    );
};
