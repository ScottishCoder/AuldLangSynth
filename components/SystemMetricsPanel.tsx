import React from 'react';
import { useAppStore } from '../store/useAppStore';

export const SystemMetricsPanel: React.FC = () => {
    const metrics = useAppStore(state => state.metrics);

    return (
        <div className="flex items-center space-x-4 bg-gray-800 px-4 py-2 rounded-lg">
            <div className="text-center">
                <p className="text-xs text-gray-400">Gen Rate</p>
                <p className="text-sm font-semibold text-green-400">{metrics.rate}/s</p>
            </div>
            <div className="border-l border-gray-700 h-8"></div>
            <div className="text-center">
                <p className="text-xs text-gray-400">Async Tasks</p>
                <p className="text-sm font-semibold text-blue-400">{metrics.tasks}</p>
            </div>
        </div>
    );
};
