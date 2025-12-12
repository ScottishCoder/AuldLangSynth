import React from 'react';
import { useAppStore } from '../store/useAppStore';

const ControlButton: React.FC<{ onClick: () => void; disabled?: boolean; className?: string; children: React.ReactNode }> = ({ onClick, disabled, className, children }) => (
    <button
        onClick={onClick}
        disabled={disabled}
        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
    >
        {children}
    </button>
);

export const GenerationControls: React.FC = () => {
    const { generationStatus, startGeneration, pauseGeneration, resumeGeneration, stopGeneration } = useAppStore();
    const { state, progress, message, samplesGenerated, totalSamplesToGenerate } = generationStatus;

    const isRunning = state === 'running';
    const isPaused = state === 'paused';
    const isIdle = state === 'idle' || state === 'completed' || state === 'error';

    return (
        <div className="bg-gray-800 p-3 rounded-lg flex flex-col items-end w-80">
            <div className="flex items-center space-x-2">
                {isIdle && (
                    <ControlButton onClick={startGeneration} className="bg-green-600 hover:bg-green-700 text-white">
                        Start Generation
                    </ControlButton>
                )}
                {isRunning && (
                    <ControlButton onClick={pauseGeneration} className="bg-yellow-500 hover:bg-yellow-600 text-white">
                        Pause
                    </ControlButton>
                )}
                {isPaused && (
                    <ControlButton onClick={resumeGeneration} className="bg-blue-500 hover:bg-blue-600 text-white">
                        Resume
                    </ControlButton>
                )}
                {(isRunning || isPaused) && (
                    <ControlButton onClick={stopGeneration} className="bg-red-600 hover:bg-red-700 text-white">
                        Stop
                    </ControlButton>
                )}
            </div>
            {(isRunning || isPaused || state === 'stopping') && (
                <div className="w-full mt-2">
                    <div className="flex justify-between text-xs text-gray-400 mb-1">
                        <span>{message}</span>
                        <span>{samplesGenerated}/{totalSamplesToGenerate}</span>
                    </div>
                    <div className="w-full bg-gray-700 rounded-full h-1">
                        <div className="bg-indigo-500 h-1 rounded-full" style={{ width: `${progress}%` }}></div>
                    </div>
                </div>
            )}
            {isIdle && state !== 'idle' && (
                 <p className="text-xs text-gray-400 mt-2">{message}</p>
            )}
        </div>
    );
};