import React, { useState, useRef } from 'react';
import { EvaluationMetricsChart } from './judge/EvaluationMetricsChart';
import { ScoreDistributionHistogram } from './judge/ScoreDistributionHistogram';
import { RunHistoryPanel } from './judge/RunHistoryPanel';
import { FeedbackAnalysisView } from './judge/FeedbackAnalysisView';
import { useAppStore } from '../store/useAppStore';
import { UploadIcon, CloseIcon } from './Icons';
import { getDatasetProfile } from '../data/datasetProfiles';

export const JudgeView: React.FC = () => {
    const {
        runEvaluation,
        dataset,
        datasetForJudging,
        judgingFileName,
        loadJsonlForJudging,
        clearDatasetForJudging,
        config,
        autoRefineEvaluated,
        evaluatedDataset,
        datasetProfileId,
        saveDatasetToFile,
        evaluationController,
        autoRefineController,
        pauseEvaluationRun,
        resumeEvaluationRun,
        pauseAutoRefine,
        resumeAutoRefine,
        retainEvaluationsOnReset,
        setEvaluationRetention,
        clearEvaluationHistory,
    } = useAppStore();
    const profile = getDatasetProfile(datasetProfileId);
    const [sampleSize, setSampleSize] = useState(25);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const sourceDataset = datasetForJudging ?? dataset;
    const evaluationRunning = evaluationController.state === 'running';
    const evaluationPaused = evaluationController.state === 'paused';
    const evaluationHasProgress = evaluationController.total > 0;
    const autoRefineRunning = autoRefineController.state === 'running';
    const autoRefinePaused = autoRefineController.state === 'paused';
    const autoRefineHasProgress = autoRefineController.total > 0;
    const canClearEvaluations = evaluatedDataset.length > 0 || evaluationHasProgress;

    const handleRunEvaluation = async () => {
        if (sourceDataset.length === 0) return;
        const targetSize = Math.max(1, Math.min(sampleSize, sourceDataset.length));
        await runEvaluation(targetSize);
    };

    const handleAutoRefine = async () => {
        await autoRefineEvaluated();
    };

    const toggleRetention = () => {
        setEvaluationRetention(!retainEvaluationsOnReset);
    };

    const handleClearEvaluationHistory = () => {
        clearEvaluationHistory();
    };

    const handleFileImport = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (file) {
            loadJsonlForJudging(file);
        }
    };

    const triggerFileSelect = () => {
        fileInputRef.current?.click();
    };

    return (
        <div>
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-4">
                <div>
                    <h1 className="text-4xl font-bold">LLM as a Judge</h1>
                    <p className="text-gray-400 mt-1">Scoring focus: <span className="text-indigo-300 font-semibold">{profile.name}</span></p>
                </div>
                <div className="bg-gray-800 border border-gray-700 rounded-md px-4 py-2 text-sm text-gray-300 max-w-md">
                    <p className="text-indigo-300 font-semibold">Judge Guidance</p>
                    <p className="text-gray-400 mt-1">{profile.judgeGuidance}</p>
                </div>
            </div>
            
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-1 space-y-6">
                    <div className="bg-gray-800 p-6 rounded-lg">
                        <h2 className="text-xl font-semibold mb-4 text-indigo-400">Data Source</h2>
                        <input
                            id="judge-jsonl-input"
                            name="judgingJsonlFile"
                            type="file"
                            accept=".jsonl"
                            ref={fileInputRef}
                            onChange={handleFileImport}
                            className="hidden"
                        />
                        <button onClick={triggerFileSelect} className="w-full flex items-center justify-center px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded-md text-white font-semibold transition-colors">
                            <UploadIcon className="w-5 h-5 mr-2" />
                            Import .jsonl File
                        </button>
                        <div className="mt-4 text-center text-sm">
                            {datasetForJudging ? (
                                <div className="flex items-center justify-center bg-gray-700/50 p-2 rounded-md">
                                    <span className="text-gray-300 truncate">Using: <span className="font-semibold">{judgingFileName}</span> ({datasetForJudging.length} records)</span>
                                    <button onClick={clearDatasetForJudging} className="ml-2 text-gray-500 hover:text-red-400">
                                        <CloseIcon className="w-4 h-4" />
                                    </button>
                                </div>
                            ) : (
                                <p className="text-gray-400">Using internally generated dataset ({dataset.length} records)</p>
                            )}
                        </div>
                    </div>

                    <button
                        onClick={() => saveDatasetToFile('judging')}
                        disabled={sourceDataset.length === 0}
                        className="w-full mt-3 px-4 py-2 bg-green-600 hover:bg-green-700 rounded-md text-white font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        💾 Save Current Dataset
                    </button>
                    <p className="text-xs text-gray-500 mt-1 text-center">
                        Manually save your refined or evaluated dataset to a JSONL file.
                    </p>

                    <div className="bg-gray-800 p-6 rounded-lg">
                        <h2 className="text-xl font-semibold mb-4 text-indigo-400">Evaluation Setup</h2>
                        <div className="space-y-4">
                             <div>
                                <label htmlFor="judge-sample-size" className="block text-sm font-medium text-gray-300">Sample Size (max {sourceDataset.length})</label>
                                <input
                                    id="judge-sample-size"
                                    type="number"
                                    name="sampleSize"
                                    min={1}
                                    step={1}
                                    value={sampleSize}
                                    max={Math.max(1, sourceDataset.length)}
                                    onChange={(e) => {
                                        const next = Number(e.target.value);
                                        setSampleSize(Number.isFinite(next) ? next : 1);
                                    }}
                                    className="mt-1 block w-full bg-gray-700 border border-gray-600 rounded-md py-2 px-3 text-white"
                                />
                            </div>
                            <div className="text-xs text-gray-400 border-t border-gray-700 pt-2">
                                <p><strong>Teacher Model:</strong> {config.teacherModel.provider} / {config.teacherModel.name}</p>
                                <p><strong>Judge Model:</strong> {config.judgeModel.provider} / {config.judgeModel.name}</p>
                                <p className="mt-2">Models can be changed in the <span className="font-semibold text-indigo-300">Environment</span> view.</p>
                            </div>
                            <div className="text-xs text-gray-400 border-t border-gray-700 pt-3">
                                <p className="font-semibold text-gray-300 mb-1">Metrics Captured</p>
                                <ul className="space-y-1">
                                    {profile.evaluationAxes.map(axis => (
                                        <li key={axis.key} className="flex items-start gap-2">
                                            <span className="mt-1 h-1.5 w-1.5 rounded-full bg-indigo-400/80" />
                                            <span><span className="font-semibold text-white">{axis.label}:</span> {axis.description}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </div>
                        <button
                            onClick={handleRunEvaluation}
                            disabled={evaluationRunning || sourceDataset.length === 0}
                            className="w-full mt-6 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 rounded-md text-white font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {evaluationRunning ? 'Evaluating...' : 'Run Evaluation'}
                        </button>
                        {evaluationRunning && (
                            <button
                                onClick={pauseEvaluationRun}
                                className="w-full mt-3 px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded-md text-white font-semibold transition-colors"
                            >
                                Pause Evaluation
                            </button>
                        )}
                        {evaluationPaused && (
                            <button
                                onClick={() => {
                                    void resumeEvaluationRun();
                                }}
                                className="w-full mt-3 px-4 py-2 bg-amber-600 hover:bg-amber-700 rounded-md text-white font-semibold transition-colors"
                            >
                                Resume Evaluation
                            </button>
                        )}
                        {evaluationHasProgress && (
                            <p className="text-xs text-gray-500 mt-2">
                                Status: {evaluationController.state.charAt(0).toUpperCase() + evaluationController.state.slice(1)} · {evaluationController.processed}/{evaluationController.total} samples scored
                            </p>
                        )}
                        <button
                            onClick={handleAutoRefine}
                            disabled={autoRefineRunning || evaluatedDataset.length === 0}
                            className="w-full mt-4 px-4 py-2 bg-purple-600 hover:bg-purple-700 rounded-md text-white font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {autoRefineRunning ? 'Refining...' : 'Auto Refine Low Scores'}
                        </button>
                        {autoRefineRunning && (
                            <button
                                onClick={pauseAutoRefine}
                                className="w-full mt-3 px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded-md text-white font-semibold transition-colors"
                            >
                                Pause Auto Refine
                            </button>
                        )}
                        {autoRefinePaused && autoRefineHasProgress && (
                            <button
                                onClick={() => {
                                    void resumeAutoRefine();
                                }}
                                className="w-full mt-3 px-4 py-2 bg-amber-600 hover:bg-amber-700 rounded-md text-white font-semibold transition-colors"
                            >
                                Resume Auto Refine
                            </button>
                        )}
                        {autoRefineHasProgress && (
                            <p className="text-xs text-gray-500 mt-2">
                                Auto-refine progress: {autoRefineController.processed}/{autoRefineController.total} · Regenerated {autoRefineController.successCount} · Skipped {autoRefineController.failureCount}
                            </p>
                        )}
                        <p className="text-xs text-gray-500 mt-3">
                            Regenerates flagged or low-scoring samples using evaluation feedback and metric-specific guidance.
                        </p>
                        <div className="mt-6 border-t border-gray-700 pt-4 space-y-3">
                            <div className="flex items-start justify-between gap-3">
                                <div>
                                    <p className="text-sm font-semibold text-gray-200">Retain Judge Results</p>
                                    <p className="text-xs text-gray-400">
                                        Keep evaluations across resets so refinement can continue immediately.
                                    </p>
                                </div>
                                <button
                                    onClick={toggleRetention}
                                    className={`px-3 py-1 text-xs font-semibold rounded-full ${
                                        retainEvaluationsOnReset ? 'bg-green-600 text-white' : 'bg-gray-600 text-gray-200'
                                    }`}
                                >
                                    {retainEvaluationsOnReset ? 'On' : 'Off'}
                                </button>
                            </div>
                            <button
                                onClick={handleClearEvaluationHistory}
                                disabled={!canClearEvaluations}
                                className="w-full px-4 py-2 bg-gray-700 hover:bg-gray-600 rounded-md text-white font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                                Clear Evaluation History
                            </button>
                        </div>
                    </div>
                    <RunHistoryPanel />
                </div>
                
                <div className="lg:col-span-2 space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <EvaluationMetricsChart />
                        <ScoreDistributionHistogram />
                    </div>
                    <FeedbackAnalysisView />
                </div>
            </div>
        </div>
    );
};
