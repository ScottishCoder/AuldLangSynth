import React, { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { EvaluationCard } from './EvaluationCard';
import { AnimatePresence, motion } from 'framer-motion';

const INITIAL_LOAD_COUNT = 15;
const LOAD_MORE_COUNT = 10;

export const FeedbackAnalysisView: React.FC = () => {
    const { evaluatedDataset } = useAppStore();
    const [filter, setFilter] = useState<'all' | 'flagged' | 'best' | 'worst'>('all');
    const [visibleCount, setVisibleCount] = useState(INITIAL_LOAD_COUNT);
    const loadMoreRef = useRef<HTMLDivElement | null>(null);
    const scrollContainerRef = useRef<HTMLDivElement | null>(null);

    const filteredData = useMemo(() => {
        const sorted = [...evaluatedDataset].sort((a, b) => b.evaluation.overall - a.evaluation.overall);
        switch (filter) {
            case 'flagged':
                return evaluatedDataset.filter(d => d.evaluation.isFlagged);
            case 'best':
                return sorted.slice(0, 10);
            case 'worst':
                return sorted.slice(-10).reverse();
            case 'all':
            default:
                return evaluatedDataset;
        }
    }, [evaluatedDataset, filter]);

    const visibleData = useMemo(() => {
        return filteredData.slice(0, visibleCount);
    }, [filteredData, visibleCount]);
    
    useEffect(() => {
        setVisibleCount(INITIAL_LOAD_COUNT);
    }, [filter]);

    const handleObserver = useCallback((entries: IntersectionObserverEntry[]) => {
        const [target] = entries;
        if (target.isIntersecting) {
            setVisibleCount(prev => Math.min(prev + LOAD_MORE_COUNT, filteredData.length));
        }
    }, [filteredData.length]);

    useEffect(() => {
        const observer = new IntersectionObserver(handleObserver, {
            root: scrollContainerRef.current,
            rootMargin: '200px 0px',
            threshold: 0,
        });

        if (loadMoreRef.current) {
            observer.observe(loadMoreRef.current);
        }

        const currentRef = loadMoreRef.current;
        return () => {
            if (currentRef) {
                observer.unobserve(currentRef);
            }
        };
    }, [handleObserver, visibleData.length]);

    const FilterButton: React.FC<{ type: typeof filter, children: React.ReactNode }> = ({ type, children }) => (
        <button
            onClick={() => setFilter(type)}
            className={`px-3 py-1.5 text-sm rounded-md transition-colors ${filter === type ? 'bg-indigo-500 text-white' : 'bg-gray-700 hover:bg-gray-600 text-gray-300'}`}
        >
            {children}
        </button>
    );

    return (
        <div className="bg-gray-800 p-6 rounded-lg">
            <h2 className="text-xl font-semibold mb-4 text-indigo-400">Feedback Analysis</h2>
            
            <div className="flex space-x-2 mb-4">
                <FilterButton type="all">All ({evaluatedDataset.length})</FilterButton>
                <FilterButton type="best">Best</FilterButton>
                <FilterButton type="worst">Worst</FilterButton>
                <FilterButton type="flagged">Flagged ({evaluatedDataset.filter(d => d.evaluation.isFlagged).length})</FilterButton>
            </div>

            {filteredData.length > 0 ? (
                <div ref={scrollContainerRef} className="space-y-4 max-h-[600px] overflow-y-auto pr-2">
                    <AnimatePresence>
                        {visibleData.map(record => (
                            <motion.div
                                key={record.id}
                                layout
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -20 }}
                            >
                                <EvaluationCard record={record} />
                            </motion.div>
                        ))}
                    </AnimatePresence>
                    {visibleCount < filteredData.length && (
                        <div ref={loadMoreRef} className="h-10 w-full" />
                    )}
                </div>
            ) : (
                <p className="text-sm text-gray-500 text-center py-8">
                    {evaluatedDataset.length > 0 ? "No samples match the current filter." : "Run an evaluation to see feedback."}
                </p>
            )}
        </div>
    );
};