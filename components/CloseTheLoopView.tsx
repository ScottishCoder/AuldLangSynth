import React, { useEffect, useRef, useState } from 'react';
import anime from 'animejs';
import { useAppStore } from '../store/useAppStore';
import DialAnimation, { ActiveProcess } from './DialAnimation';
import { CheckCircleIcon, XCircleIcon } from './Icons';
import './CloseTheLoop.css';

export const CloseTheLoopView: React.FC = () => {
    const { closeTheLoopStatus, startCloseTheLoop, stopCloseTheLoop, embeddings, loadMoreEmbeddingsFromVectorDb } = useAppStore();
    const { state, currentSample, lastEvaluation, loopCount } = closeTheLoopStatus;
    const [activeProcess, setActiveProcess] = useState<ActiveProcess>(null);
    const [metricsLines, setMetricsLines] = useState<string[]>([]);
    const [stageText, setStageText] = useState<string | null>(null);
    const [stageProcess, setStageProcess] = useState<ActiveProcess>(null);

    const stageRef = useRef<HTMLDivElement | null>(null);
    const metricsRef = useRef<HTMLDivElement | null>(null);
    const actionBtnRef = useRef<HTMLButtonElement | null>(null);
    const cardRef = useRef<HTMLDivElement | null>(null);

    const center = 150;
    const radius = 130;

    const stageOrigins: Record<Exclude<ActiveProcess, null>, { x: number; y: number }> = {
        teacher: { x: center, y: center - radius },
        judge: { x: center + radius * Math.cos(30 * (Math.PI / 180)), y: center + radius * Math.sin(30 * (Math.PI / 180)) },
        dataset: { x: center + radius * Math.cos(150 * (Math.PI / 180)), y: center + radius * Math.sin(150 * (Math.PI / 180)) },
    };

    useEffect(() => {
        let currentProcess: ActiveProcess = null;
        let currentStageText: string | null = null;

        switch (state) {
            case 'generating_started':
            case 'refining_started':
                currentProcess = 'teacher';
                currentStageText = 'Teacher';
                break;
            case 'judging_started':
                currentProcess = 'judge';
                currentStageText = 'Judge';
                break;
            case 'judging_finished':
                if (lastEvaluation && !lastEvaluation.isFlagged) {
                    currentProcess = 'dataset';
                    currentStageText = 'Dataset';
                } else {
                    currentProcess = 'teacher';
                }
                break;
            case 'idle':
            case 'stopping':
                currentProcess = null;
                break;
        }
        setActiveProcess(currentProcess);

        if (currentStageText) {
            setStageText(currentStageText);
            setStageProcess(currentProcess);
        } else {
            setStageText(null);
            setStageProcess(null);
        }

        if (state === 'judging_finished' && lastEvaluation) {
            setMetricsLines([
                `Accuracy: ${lastEvaluation.accuracy.toFixed(1)}`,
                `Completeness: ${lastEvaluation.completeness.toFixed(1)}`,
                `Clarity: ${lastEvaluation.clarity.toFixed(1)}`,
                `Overall: ${lastEvaluation.overall.toFixed(1)}`
            ]);
        } else {
            setMetricsLines([]);
        }

    }, [state, lastEvaluation]);

    useEffect(() => {
        const stageEl = stageRef.current;
        const metricsEl = metricsRef.current;

        if (!stageText || !stageProcess || !stageOrigins[stageProcess] || !stageEl) return;

        const origin = stageOrigins[stageProcess];
        anime.remove([stageEl, metricsEl]);

        const tl = anime.timeline({ easing: 'easeOutQuad' });

        tl.add({
            targets: stageEl,
            opacity: [0, 1],
            translateX: [origin.x - center, 0],
            translateY: [origin.y - center, 0],
            scale: [0.9, 1],
            duration: 750,
        });

        if (metricsLines.length && metricsEl) {
            const lines = metricsEl.querySelectorAll('.metric-line');
            tl.add({
                targets: stageEl,
                opacity: 0,
                duration: 420,
                delay: 180,
                easing: 'easeInQuad',
            });
            tl.add({
                targets: metricsEl,
                opacity: [0, 1],
                duration: 220,
                easing: 'easeOutQuad',
                begin: () => {
                    anime.set(lines, { opacity: 0, translateY: 10 });
                },
            });
            tl.add({
                targets: lines,
                opacity: [0, 1],
                translateY: [10, 0],
                delay: anime.stagger(80),
                duration: 420,
                easing: 'easeOutQuad',
            }, '-=120');
            tl.add({
                targets: metricsEl,
                opacity: 0,
                duration: 540,
                delay: 2200,
                easing: 'easeInQuad',
                complete: () => anime.set(metricsEl, { opacity: 0 }),
            });
        } else {
            tl.add({
                targets: stageEl,
                opacity: 0,
                duration: 380,
                delay: 600,
                easing: 'easeInQuad',
            });
        }

        return () => anime.remove([stageEl, metricsEl]);
    }, [stageText, stageProcess, metricsLines]);

    const animateActionButton = (mode: 'start' | 'stop') => {
        const btn = actionBtnRef.current;
        if (!btn) return;
        anime.remove(btn);
        anime({
            targets: btn,
            scale: [1, 1.06, 1],
            duration: 380,
            easing: 'easeOutQuad',
            backgroundColor: mode === 'start' ? ['#4338ca', '#6366f1', '#4338ca'] : ['#b91c1c', '#ef4444', '#b91c1c'],
        });
    };

    const animateBackgroundSweep = (direction: 'forward' | 'reverse') => {
        if (!cardRef.current) return;
        anime({
            targets: cardRef.current,
            backgroundPositionX: direction === 'forward' ? ['0%', '100%'] : ['100%', '0%'],
            duration: 1200,
            easing: 'easeInOutQuart',
        });
    };

    const handleStart = () => {
        animateActionButton('start');
        animateBackgroundSweep('forward');
        startCloseTheLoop();
    };

    const handleStop = () => {
        animateActionButton('stop');
        animateBackgroundSweep('reverse');
        stopCloseTheLoop();
    };

    return (
        <div>
            <h1 className="text-4xl font-bold">Close the Loop</h1>
            <p className="text-gray-400 mt-1">Fully automated data generation, judging, and refinement pipeline.</p>

            <div ref={cardRef} className="loop-card mt-8 p-8 rounded-lg flex flex-col items-center">
                <div className="relative flex justify-center items-center w-[300px] h-[300px]">
                    <DialAnimation activeProcess={activeProcess} />
                    <div className="stage-display absolute left-1/2 top-1/2">
                        <div ref={stageRef} className="stage-chip text-center text-white text-2xl font-bold px-5 py-3 opacity-0 pointer-events-none">
                            {stageText}
                        </div>
                    </div>
                    <div ref={metricsRef} className={`metrics-display absolute top-0 right-0 text-left text-white p-3 bg-gray-900/60 backdrop-blur-sm w-48 opacity-0 pointer-events-none border ${lastEvaluation?.isFlagged ? 'border-red-700 bg-red-900/30' : 'border-gray-700'}`}>
                        {metricsLines.map(line => (
                            <div key={line} className="metric-line text-sm py-1">{line}</div>
                        ))}
                    </div>
                </div>

                <div className="mt-8 text-center">
                    {state === 'idle' ? (
                        <button
                            ref={actionBtnRef}
                            onClick={handleStart}
                            disabled={embeddings.length === 0}
                            className="loop-button-glow px-6 py-3 bg-indigo-600 hover:bg-indigo-700 text-white text-lg font-semibold rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            Start Automation
                        </button>
                    ) : (
                        <button
                            ref={actionBtnRef}
                            onClick={handleStop}
                            className="loop-button-glow stop px-6 py-3 bg-red-600 hover:bg-red-700 text-white text-lg font-semibold rounded-md"
                        >
                            Stop Automation
                        </button>
                    )}
                    <p className="text-sm text-gray-400 mt-2">Status: {state}</p>
                </div>
                <div className="mt-4 flex justify-center items-center space-x-8">
                    <div className="text-center">
                        <p className="text-gray-400 text-sm">Loop Count</p>
                        <p className="text-2xl font-bold">{loopCount}</p>
                    </div>
                </div>
                <div className="mt-4 text-center">
                    <p className="text-gray-400">Embeddings available: {embeddings.length}</p>
                    <button onClick={loadMoreEmbeddingsFromVectorDb} className="text-sm text-indigo-400 hover:underline">Load more from Vector DB</button>
                </div>
            </div>

            {currentSample && (
                <div className="mt-8 p-8 bg-gray-800 rounded-lg">
                    <div className="flex justify-between items-start">
                        <h2 className="text-2xl font-bold mb-4">Live Data</h2>
                        {lastEvaluation && state === 'judging_finished' && (
                            <div>
                                {lastEvaluation.isFlagged ? <XCircleIcon className="w-12 h-12 text-red-400" /> : <CheckCircleIcon className="w-12 h-12 text-green-400" />}
                            </div>
                        )}
                    </div>
                    <div className="space-y-4">
                        <div><h3 className="text-lg font-semibold text-gray-400">Instruction</h3><p className="text-gray-300">{currentSample.instruction}</p></div>
                        <div><h3 className="text-lg font-semibold text-gray-400">Output</h3><p className="text-gray-300">{currentSample.output}</p></div>
                        {lastEvaluation && (
                            <div>
                                <h3 className="text-lg font-semibold text-gray-400">Evaluation</h3>
                                <p className="text-gray-300">Overall Score: {lastEvaluation.overall.toFixed(1)}p</p>
                                <p className="text-gray-300">Feedback: {lastEvaluation.feedback}</p>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};
