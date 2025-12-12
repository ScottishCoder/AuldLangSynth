import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { EvaluatedAlpacaRecord } from '../../types';
import { CloseIcon } from '../Icons';
import { useAppStore } from '../../store/useAppStore';
import { buildMetricSuggestions } from '../../utils';
import { getDatasetProfile } from '../../data/datasetProfiles';

interface RefineSampleModalProps {
    record: EvaluatedAlpacaRecord | null;
    onClose: () => void;
}

const METRIC_THRESHOLD = 7;

export const RefineSampleModal: React.FC<RefineSampleModalProps> = ({ record, onClose }) => {
    const refineSample = useAppStore(state => state.refineSample);
    const datasetProfileId = useAppStore(state => state.datasetProfileId);
    const baseProfile = getDatasetProfile(datasetProfileId);
    const recordProfile = record?.profileId ? getDatasetProfile(record.profileId) : baseProfile;
    const axes = recordProfile.evaluationAxes;
    const [instruction, setInstruction] = useState('');
    const [guidance, setGuidance] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    const isOpen = Boolean(record);

    useEffect(() => {
        if (record) {
            setInstruction(record.instruction);
            setGuidance(record.evaluation.feedback ?? '');
            setIsSubmitting(false);
        } else {
            setInstruction('');
            setGuidance('');
            setIsSubmitting(false);
        }
    }, [record]);

    const axisLabelByKey = useMemo(() => {
        return axes.reduce<Record<string, string>>((acc, axis) => {
            acc[axis.key] = axis.label;
            return acc;
        }, {});
    }, [axes]);

    const metricSuggestions = useMemo(() => {
        if (!record) return [];
        return buildMetricSuggestions(record, METRIC_THRESHOLD, axes);
    }, [record, axes]);

    const metricSnapshot = useMemo(() => {
        if (!record) return [];
        return [
            { key: 'accuracy', score: record.evaluation.accuracy },
            { key: 'completeness', score: record.evaluation.completeness },
            { key: 'clarity', score: record.evaluation.clarity },
            { key: 'overall', score: record.evaluation.overall },
        ].map(metric => ({
            ...metric,
            label: axisLabelByKey[metric.key] ?? metric.key,
        }));
    }, [record, axisLabelByKey]);

    const handleAddSuggestion = (message: string) => {
        setGuidance(prev => {
            const trimmedPrev = prev.trim();
            if (!trimmedPrev) return message;
            if (trimmedPrev.includes(message)) return trimmedPrev;
            return `${trimmedPrev}\n\n${message}`;
        });
    };

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!record || !instruction.trim()) return;
        setIsSubmitting(true);
        const success = await refineSample({
            recordId: record.id,
            instruction,
            guidance,
        });
        setIsSubmitting(false);
        if (success) {
            onClose();
        }
    };

    return (
        <AnimatePresence>
            {isOpen && record && (
                <motion.div
                    className="fixed inset-0 bg-black bg-opacity-75 z-50 flex justify-center items-center p-4"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={onClose}
                >
                    <motion.div
                        className="bg-gray-800 rounded-lg shadow-xl w-full max-w-3xl h-full max-h-[90vh] flex flex-col border border-gray-700"
                        initial={{ scale: 0.95, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.95, opacity: 0 }}
                        transition={{ type: 'spring', stiffness: 260, damping: 22 }}
                        onClick={e => e.stopPropagation()}
                    >
                        <header className="flex justify-between items-center p-4 border-b border-gray-700">
                            <div>
                                <h2 className="text-xl font-bold text-gray-100">Refine Instruction &amp; Regenerate</h2>
                                <p className="text-sm text-gray-400 mt-1">Tailor the instruction and provide regeneration guidance based on the evaluation results.</p>
                            </div>
                            <button onClick={onClose} className="text-gray-400 hover:text-white">
                                <CloseIcon className="w-6 h-6" />
                            </button>
                        </header>

                        <form className="flex-1 overflow-y-auto p-6 space-y-6" onSubmit={handleSubmit}>
                            <section>
                                <h3 className="text-sm font-semibold text-indigo-300 mb-2">Evaluation Snapshot</h3>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                                    {metricSnapshot.map(metric => (
                                        <div key={metric.key} className="bg-gray-900/80 border border-gray-700 rounded-md p-3 text-center">
                                            <p className="text-gray-400 text-xs uppercase">{metric.label}</p>
                                            <p className="text-gray-100 text-lg font-semibold">{metric.score.toFixed(1)}</p>
                                        </div>
                                    ))}
                                </div>
                            </section>

                            <section>
                                <label className="block text-sm font-semibold text-indigo-300 mb-2">Context</label>
                                <div className="bg-gray-900 border border-gray-700 rounded-md p-3 text-xs text-gray-300 max-h-48 overflow-y-auto whitespace-pre-wrap">
                                    {record.context ? (record.context.length > 2000 ? `${record.context.slice(0, 2000)}…` : record.context) : 'No context captured for this sample.'}
                                </div>
                            </section>

                            <section className="space-y-3">
                                <div>
                                    <label className="block text-sm font-semibold text-indigo-300 mb-2">Instruction</label>
                                    <textarea
                                        value={instruction}
                                        onChange={e => setInstruction(e.target.value)}
                                        className="w-full bg-gray-900 border border-gray-700 rounded-md p-3 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                        rows={4}
                                        required
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-semibold text-indigo-300 mb-2">Regeneration Guidance</label>
                                    <textarea
                                        value={guidance}
                                        onChange={e => setGuidance(e.target.value)}
                                        className="w-full bg-gray-900 border border-gray-700 rounded-md p-3 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                        rows={4}
                                        placeholder="Summarize the improvements you want from the regenerated answer."
                                    />
                                </div>

                                <div className="bg-gray-900 border border-gray-700 rounded-md p-3">
                                    <h4 className="text-sm font-semibold text-indigo-300">Guidance Suggestions</h4>
                                    {metricSuggestions.length > 0 ? (
                                        <div className="space-y-2 mt-2">
                                            {metricSuggestions.map(suggestion => (
                                                <div key={suggestion.key} className="flex items-start justify-between gap-3 bg-gray-800/80 border border-gray-700 rounded-md p-3">
                                                    <div>
                                                        <p className="text-sm text-gray-200 font-semibold">{suggestion.label} score {suggestion.score.toFixed(1)}</p>
                                                        <p className="text-xs text-gray-400 mt-1">{suggestion.message}</p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleAddSuggestion(suggestion.message)}
                                                        className="shrink-0 px-3 py-1 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-md transition-colors"
                                                    >
                                                        Add
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <p className="text-xs text-gray-400 mt-2">All metrics scored well, but you can still provide custom guidance if you want further improvements.</p>
                                    )}
                                </div>
                            </section>

                            <section className="bg-gray-900 border border-gray-700 rounded-md p-3">
                                <h3 className="text-sm font-semibold text-indigo-300 mb-2">Original Judge Feedback</h3>
                                <p className="text-sm text-gray-300 whitespace-pre-wrap">{record.evaluation.feedback}</p>
                            </section>

                            <footer className="flex justify-end space-x-3">
                                <button
                                    type="button"
                                    onClick={onClose}
                                    className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-200 rounded-md transition-colors"
                                    disabled={isSubmitting}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                    disabled={isSubmitting || !instruction.trim()}
                                >
                                    {isSubmitting ? 'Regenerating…' : 'Regenerate Sample'}
                                </button>
                            </footer>
                        </form>
                    </motion.div>
                </motion.div>
            )}
        </AnimatePresence>
    );
};
