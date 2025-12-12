import React from 'react';
import { useAppStore } from '../../store/useAppStore';
import { JudgeRun } from '../../types';

const RunStatusBadge: React.FC<{ status: JudgeRun['status'] }> = ({ status }) => {
    const styles = {
        running: 'bg-blue-500/20 text-blue-300',
        completed: 'bg-green-500/20 text-green-300',
        failed: 'bg-red-500/20 text-red-300',
    };
    return <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${styles[status]}`}>{status}</span>;
}

export const RunHistoryPanel: React.FC = () => {
    const runs = useAppStore(state => state.judgeRuns);

    return (
        <div className="bg-gray-800 p-6 rounded-lg">
            <h2 className="text-xl font-semibold mb-4 text-indigo-400">Run History</h2>
            {runs.length > 0 ? (
                <div className="space-y-3 max-h-64 overflow-y-auto">
                    {runs.map(run => (
                        <div key={run.id} className="bg-gray-700 p-3 rounded">
                            <div className="flex justify-between items-center">
                                <p className="text-sm font-semibold text-white">{new Date(run.timestamp).toLocaleString()}</p>
                                <RunStatusBadge status={run.status} />
                            </div>
                            <div className="text-xs text-gray-400 mt-2 space-y-1">
                                <p className="truncate"><strong>Teacher:</strong> {run.teacherModel}</p>
                                <p className="truncate"><strong>Judge:</strong> {run.judgeModel}</p>
                                <p><strong>Samples:</strong> {run.totalSamples}, <strong>Avg Score:</strong> {run.avgScore.toFixed(2)}</p>
                            </div>
                        </div>
                    ))}
                </div>
            ) : (
                <p className="text-sm text-gray-500">No evaluation runs have been performed yet.</p>
            )}
        </div>
    );
};