import React from 'react';
import { useAppStore } from '../store/useAppStore';
import { SummaryCard } from './dashboard/SummaryCard';
import { SamplesOverTimeChart } from './dashboard/SamplesOverTimeChart';
import { InstructionTypePieChart } from './dashboard/InstructionTypePieChart';
import { WordFrequencyChart } from './dashboard/WordFrequencyChart';
import { OutputLengthHistogram } from './dashboard/OutputLengthHistogram';
import { DocumentIcon, EmbeddingIcon, SampleIcon } from './Icons';
import { GenerationControls } from './GenerationControls';

export const DashboardView: React.FC = () => {
    const dataset = useAppStore(s => s.dataset);
    const files = useAppStore(s => s.files);
    const embeddings = useAppStore(s => s.embeddings);
    const vectorDbEnabled = useAppStore(s => s.config.vectorDb.enabled);
    const vectorDbStatus = useAppStore(s => s.vectorDbStatus);

    const statusColor = !vectorDbEnabled
        ? 'bg-gray-600'
        : vectorDbStatus.reachable
            ? 'bg-green-500'
            : 'bg-red-500';
    const statusText = !vectorDbEnabled
        ? 'Qdrant Disabled'
        : vectorDbStatus.reachable
            ? 'Qdrant Connected'
            : 'Qdrant Unreachable';

    return (
        <div className="min-h-0"> {/* <-- ensure page-level shrinkability */}
            <div className="flex justify-between items-start mb-6">
                <h1 className="text-4xl font-bold">Dashboard</h1>
                <div className="flex flex-col items-end space-y-3">
                    <GenerationControls />
                    <div className="flex items-center space-x-2">
                        <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-semibold text-white ${statusColor}`}>
                            {statusText}
                        </span>
                        {vectorDbStatus.lastChecked && vectorDbEnabled && (
                            <span className="text-xs text-gray-400">
                                Checked {new Date(vectorDbStatus.lastChecked).toLocaleTimeString()}
                            </span>
                        )}
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                <SummaryCard
                    title="Total Samples"
                    value={dataset.length.toLocaleString()}
                    icon={SampleIcon}
                    color="text-indigo-400"
                />
                <SummaryCard
                    title="Documents Processed"
                    value={files.length.toLocaleString()}
                    icon={DocumentIcon}
                    color="text-green-400"
                />
                <SummaryCard
                    title="Embeddings Generated"
                    value={embeddings.length.toLocaleString()}
                    icon={EmbeddingIcon}
                    color="text-purple-400"
                />
            </div>

            {/* ✅ Critical Fix: allow chart containers to compute height */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-8 min-h-0">
                <SamplesOverTimeChart />
                <InstructionTypePieChart />
                <WordFrequencyChart />
                <OutputLengthHistogram />
            </div>
        </div>
    );
};
