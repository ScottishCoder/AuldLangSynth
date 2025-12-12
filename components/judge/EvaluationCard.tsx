import React, { useMemo, useState } from 'react';
import { EvaluatedAlpacaRecord } from '../../types';
import { motion, AnimatePresence } from 'framer-motion';
import { RefineSampleModal } from './RefineSampleModal';
import { useAppStore } from '../../store/useAppStore';
import { getDatasetProfile } from '../../data/datasetProfiles';

const MetricBadge: React.FC<{ label: string; score: number }> = ({ label, score }) => {
    const getColor = (s: number) => {
        if (s >= 8) return 'bg-green-500/20 text-green-300';
        if (s >= 5) return 'bg-yellow-500/20 text-yellow-300';
        return 'bg-red-500/20 text-red-300';
    };
    return (
        <div className={`px-2 py-1 rounded text-xs font-medium ${getColor(score)}`}>
            {label}: <span className="font-bold">{score.toFixed(1)}</span>
        </div>
    );
};


export const EvaluationCard: React.FC<{ record: EvaluatedAlpacaRecord }> = ({ record }) => {
    const [isOpen, setIsOpen] = useState(false);
    const [isRefineModalOpen, setIsRefineModalOpen] = useState(false);
    const { evaluation } = record;
    const datasetProfileId = useAppStore(state => state.datasetProfileId);
    const activeProfile = getDatasetProfile(datasetProfileId);
    const profile = record.profileId ? getDatasetProfile(record.profileId) : activeProfile;
    const axisLabelByKey = useMemo(() => {
        return profile.evaluationAxes.reduce<Record<string, string>>((acc, axis) => {
            acc[axis.key] = axis.label;
            return acc;
        }, {});
    }, [profile.evaluationAxes]);

    const metricThreshold = 7;
    const lowMetrics = useMemo(() => {
        return [
            { key: 'accuracy', score: evaluation.accuracy },
            { key: 'completeness', score: evaluation.completeness },
            { key: 'clarity', score: evaluation.clarity },
            { key: 'overall', score: evaluation.overall }
        ]
            .map(metric => ({
                ...metric,
                label: axisLabelByKey[metric.key] ?? metric.key,
            }))
            .filter(metric => metric.score < metricThreshold);
    }, [evaluation, axisLabelByKey]);

    const canRefine = evaluation.isFlagged || lowMetrics.length > 0;

    const metadataEntries = useMemo(() => {
        if (!record.metadata || typeof record.metadata !== 'object') return [];
        return Object.entries(record.metadata).map(([key, value]) => {
            let display: string;
            if (Array.isArray(value)) {
                display = value.map(item => (typeof item === 'string' ? item : JSON.stringify(item))).join(', ');
            } else if (value && typeof value === 'object') {
                display = JSON.stringify(value, null, 2);
            } else {
                display = String(value);
            }
            return {
                key,
                label: profile.recordSchema.metadataFields.find(field => field.key === key)?.label ?? key,
                value: display,
            };
        });
    }, [record.metadata, profile.recordSchema.metadataFields]);

    return (
        <>
        <motion.div
            layout
            className="bg-gray-800 rounded-lg overflow-hidden border border-gray-700"
        >
            <div className="p-4">
                <p className="text-sm font-semibold text-indigo-400">INSTRUCTION</p>
                <p className="text-gray-100 mt-1">{record.instruction}</p>
                
                <div className="flex items-center justify-between mt-4">
                    <div className="flex flex-wrap items-center gap-2">
                        <MetricBadge label={axisLabelByKey.accuracy ?? 'Accuracy'} score={evaluation.accuracy} />
                        <MetricBadge label={axisLabelByKey.completeness ?? 'Completeness'} score={evaluation.completeness} />
                        <MetricBadge label={axisLabelByKey.clarity ?? 'Clarity'} score={evaluation.clarity} />
                        <MetricBadge label={axisLabelByKey.overall ?? 'Overall'} score={evaluation.overall} />
                    </div>
                    <div className="flex items-center space-x-2">
                        {canRefine && (
                            <button
                                onClick={() => setIsRefineModalOpen(true)}
                                className="text-xs px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white transition-colors"
                            >
                                Refine &amp; Regenerate
                            </button>
                        )}
                        <button onClick={() => setIsOpen(!isOpen)} className="text-xs text-gray-400 hover:text-white">
                            {isOpen ? 'Hide Details' : 'Show Details'}
                        </button>
                    </div>
                </div>
                {lowMetrics.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                        <span className="text-xs uppercase tracking-wide text-gray-500">Low metrics</span>
                        {lowMetrics.map(metric => (
                            <span key={metric.key} className="text-xs bg-red-500/10 text-red-300 border border-red-500/40 px-2 py-0.5 rounded-full">
                                {metric.label}: {metric.score.toFixed(1)}
                            </span>
                        ))}
                    </div>
                )}
            </div>

            <AnimatePresence>
                {isOpen && (
                    <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                    >
                        <div className="p-4 border-t border-gray-700 bg-black/20">
                             <p className="text-sm font-semibold text-indigo-400">ORIGINAL OUTPUT</p>
                            <pre className="mt-1 text-gray-300 whitespace-pre-wrap font-mono text-sm bg-gray-900 p-2 rounded">
                                <code>{record.output}</code>
                            </pre>

                            {metadataEntries.length > 0 && (
                                <div className="mt-4">
                                    <p className="text-sm font-semibold text-indigo-400">METADATA</p>
                                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                                        {metadataEntries.map(entry => {
                                            const isMultiline = entry.value.includes('\n');
                                            return (
                                                <div key={entry.key} className="bg-gray-900/60 border border-gray-700 rounded-md p-2 text-xs text-gray-300">
                                                    <p className="text-gray-400 uppercase tracking-wide">{entry.label}</p>
                                                    {isMultiline ? (
                                                        <pre className="text-white mt-1 whitespace-pre-wrap">{entry.value}</pre>
                                                    ) : (
                                                        <p className="text-white mt-1">{entry.value}</p>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                            
                            <p className="text-sm font-semibold text-indigo-400 mt-4">JUDGE FEEDBACK</p>
                            <p className="mt-1 text-gray-300 text-sm italic">"{evaluation.feedback}"</p>
                            {evaluation.isFlagged && <p className="mt-2 text-xs font-bold text-red-400">** This sample was flagged for potential issues.</p>}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

        </motion.div>
        <RefineSampleModal
            record={isRefineModalOpen ? record : null}
            onClose={() => setIsRefineModalOpen(false)}
        />
        </>
    );
};
