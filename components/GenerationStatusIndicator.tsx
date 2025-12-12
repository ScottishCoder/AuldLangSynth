import React, { useEffect, useRef, useState } from 'react';
import anime, { AnimeInstance } from 'animejs';
import { useAppStore } from '../store/useAppStore';

export const GenerationStatusIndicator: React.FC = () => {
    const { state, progress, message } = useAppStore(state => state.generationStatus);
    
    const isVisible = state === 'running' || state === 'paused' || state === 'stopping';

    const [shouldRender, setShouldRender] = useState(isVisible);
    const cardRef = useRef<HTMLDivElement | null>(null);
    const progressBarRef = useRef<HTMLDivElement | null>(null);
    const glowRef = useRef<AnimeInstance | null>(null);

    useEffect(() => {
        if (isVisible) {
            setShouldRender(true);
        }
    }, [isVisible]);

    useEffect(() => {
        const el = cardRef.current;
        if (!el) return;

        anime.remove(el);

        if (isVisible) {
            anime({
                targets: el,
                opacity: [0, 1],
                translateY: [32, 0],
                scale: [0.96, 1],
                easing: 'easeOutExpo',
                duration: 520,
            });
        } else {
            anime({
                targets: el,
                opacity: [1, 0],
                translateY: [0, 24],
                easing: 'easeInQuad',
                duration: 260,
                complete: () => setShouldRender(false),
            });
        }
    }, [isVisible]);

    useEffect(() => {
        const el = cardRef.current;
        if (!el || !isVisible) {
            glowRef.current?.pause();
            glowRef.current = null;
            return;
        }

        const glowColor =
            state === 'paused'
                ? '255,196,61'
                : state === 'stopping'
                    ? '248,113,113'
                    : '99,102,241';

        glowRef.current?.pause();
        glowRef.current = anime({
            targets: el,
            boxShadow: [
                `0 0 0 rgba(${glowColor},0)`,
                `0 0 30px rgba(${glowColor},0.35)`,
            ],
            easing: 'easeInOutSine',
            direction: 'alternate',
            duration: 1800,
            loop: true,
        });

        return () => {
            glowRef.current?.pause();
            glowRef.current = null;
        };
    }, [isVisible, state]);

    useEffect(() => {
        const bar = progressBarRef.current;
        if (!bar) return;
        const clamped = Math.max(0, Math.min(progress, 100));
        anime({
            targets: bar,
            width: `${clamped}%`,
            easing: 'easeOutCubic',
            duration: 420,
        });
    }, [progress]);

    if (!shouldRender) {
        return null;
    }

    return (
        <div
            ref={cardRef}
            className="fixed bottom-8 right-8 bg-gray-900/95 backdrop-blur rounded-xl p-5 w-80 border border-indigo-500/40 shadow-2xl shadow-indigo-900/30"
        >
            <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-semibold text-white">{message}</p>
                <span className="text-xs uppercase tracking-widest text-indigo-300">
                    {state}
                </span>
            </div>
            <div className="mt-3 space-y-2">
                <div className="relative h-2.5 rounded-full bg-gray-800 overflow-hidden">
                    <div
                        ref={progressBarRef}
                        className="absolute inset-y-0 left-0 bg-gradient-to-r from-indigo-500 via-purple-500 to-violet-500 rounded-full shadow-lg"
                        style={{ width: `${Math.max(0, Math.min(progress, 100))}%` }}
                    />
                </div>
                <div className="flex justify-between text-xs text-gray-400">
                    <span>Pipeline activity</span>
                    <span>{progress.toFixed(1)}%</span>
                </div>
            </div>
        </div>
    );
};
