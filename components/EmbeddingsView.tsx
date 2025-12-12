import React, { useState, useMemo, useEffect, useCallback } from 'react';
import Plot from 'react-plotly.js';
import { useAppStore } from '../store/useAppStore';
import { EmbeddingResult } from '../types';
import { motion } from 'framer-motion';
import { cosineSimilarity, decodeChunkText } from '../utils';
import { vectorDbApi } from '../services/api';

// Add a constant for the heatmap limit to prevent performance issues.
const HEATMAP_MAX_POINTS = 200;
const SCATTER_2D_MAX_POINTS = 1500;
const SCATTER_3D_MAX_POINTS = 2500;

const ContextBuilder: React.FC<{ selected: EmbeddingResult; similar: EmbeddingResult[] }> = ({ selected, similar }) => {
    const mergedContext = useMemo(() => {
        const decode = (embedding: EmbeddingResult) => decodeChunkText(embedding.textBytes);
        return [selected, ...similar].map(decode).join('\n\n---\n\n');
    }, [selected, similar]);

    return (
        <motion.div 
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="bg-gray-800 p-4 rounded-lg h-full overflow-y-auto"
        >
            <h3 className="text-lg font-bold mb-2 text-indigo-400">Context Builder</h3>
            <p className="text-sm text-gray-400">Top {similar.length + 1} most similar chunks merged for prompt generation.</p>
            <p className="text-xs text-gray-500 mb-4">Source: {selected.inVectorDb ? 'Qdrant (synced)' : 'Local cache'}</p>
            <div className="bg-gray-900 p-3 rounded text-xs text-gray-300 whitespace-pre-wrap font-mono h-96 overflow-y-auto">
                {mergedContext}
            </div>
        </motion.div>
    );
};

export const EmbeddingsView: React.FC = () => {
    const { embeddings, clearEmbeddings } = useAppStore();
    const vectorDbConfig = useAppStore(state => state.config.vectorDb);
    const hydrateEmbeddings = useAppStore(state => state.hydrateEmbeddingsFromVectorDb);
    const loadMoreEmbeddings = useAppStore(state => state.loadMoreEmbeddingsFromVectorDb);
    const embeddingsHydrated = useAppStore(state => state.embeddingsHydrated);
    const hydratedSampleCount = useAppStore(state => state.embeddingsHydratedSampleCount);
    const embeddingsNextOffset = useAppStore(state => state.embeddingsNextOffset);
    const embeddingsLoadingMore = useAppStore(state => state.embeddingsLoadingMore);
    const topK = useAppStore(state => state.config.topK ?? 5);
    const hasNextPage = embeddingsNextOffset !== null;
    const [selectedEmbedding, setSelectedEmbedding] = useState<EmbeddingResult | null>(null);
    const [viewMode, setViewMode] = useState<'scatter' | 'scatter3d' | 'heatmap'>('scatter');
    const [remoteSimilarIds, setRemoteSimilarIds] = useState<string[] | null>(null);
    const [isFetchingRemote, setIsFetchingRemote] = useState(false);
    const [remoteError, setRemoteError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        if (!vectorDbConfig.enabled || !selectedEmbedding) {
            setRemoteSimilarIds(null);
            setRemoteError(null);
            setIsFetchingRemote(false);
            return;
        }

        const fetchRemote = async () => {
            setIsFetchingRemote(true);
            setRemoteError(null);
            try {
                const results = await vectorDbApi.search(
                    vectorDbConfig,
                    selectedEmbedding.embedding,
                    Math.max(1, topK + 1)
                );
                if (cancelled) return;
                const ids = (results ?? [])
                    .map((item: any) => item.payload?.localId ?? item.id)
                    .filter((id: any): id is string => typeof id === 'string');
                setRemoteSimilarIds(ids);
            } catch (error) {
                if (!cancelled) {
                    console.error('Failed to fetch similar chunks from Qdrant:', error);
                    setRemoteError(error instanceof Error ? error.message : String(error));
                    setRemoteSimilarIds(null);
                }
            } finally {
                if (!cancelled) {
                    setIsFetchingRemote(false);
                }
            }
        };

        fetchRemote();

        return () => {
            cancelled = true;
        };
    }, [
        vectorDbConfig.enabled,
        vectorDbConfig.host,
        vectorDbConfig.collectionName,
        vectorDbConfig.apiKey,
        selectedEmbedding?.id,
        topK,
    ]);

    useEffect(() => {
        if (vectorDbConfig.enabled && !embeddingsHydrated) {
            hydrateEmbeddings().catch(error => {
                console.error('Failed to hydrate embeddings:', error);
            });
        }
    }, [vectorDbConfig.enabled, embeddingsHydrated, hydrateEmbeddings]);

    const similarEmbeddings = useMemo(() => {
        if (!selectedEmbedding) return [];
        if (vectorDbConfig.enabled && remoteSimilarIds && remoteSimilarIds.length > 0 && !remoteError) {
            const ids = remoteSimilarIds.filter(id => id !== selectedEmbedding.id);
            const mapped = ids
                .map(id => embeddings.find(e => e.id === id))
                .filter((e): e is EmbeddingResult => Boolean(e))
                .slice(0, topK);
            if (mapped.length > 0) {
                return mapped;
            }
        }
        return embeddings
            .filter(e => e.id !== selectedEmbedding.id)
            .map(e => ({
                ...e,
                similarity: cosineSimilarity(selectedEmbedding.embedding, e.embedding),
            }))
            .sort((a, b) => b.similarity - a.similarity)
            .slice(0, topK);
    }, [selectedEmbedding, embeddings, vectorDbConfig.enabled, remoteSimilarIds, remoteError, topK]);

    const { similarityMatrix, labels, isHeatmapTruncated } = useMemo(() => {
        if (embeddings.length === 0 || viewMode !== 'heatmap') {
            return { similarityMatrix: [], labels: [], isHeatmapTruncated: false };
        }
        
        const isTruncated = embeddings.length > HEATMAP_MAX_POINTS;
        const heatmapEmbeddings = isTruncated ? embeddings.slice(0, HEATMAP_MAX_POINTS) : embeddings;

        const matrix: number[][] = [];
        const lbls = heatmapEmbeddings.map((_, i) => `Chunk ${i + 1}`);
        for (let i = 0; i < heatmapEmbeddings.length; i++) {
            matrix[i] = [];
            for (let j = 0; j < heatmapEmbeddings.length; j++) {
                matrix[i][j] = cosineSimilarity(heatmapEmbeddings[i].embedding, heatmapEmbeddings[j].embedding);
            }
        }
        return { similarityMatrix: matrix, labels: lbls, isHeatmapTruncated: isTruncated };
    }, [embeddings, viewMode]);
    
    const { scatter2dData, scatter2dTruncated, scatter2dEmbeddings } = useMemo(() => {
        if (!embeddings.length || viewMode !== 'scatter') {
            return { scatter2dData: null, scatter2dTruncated: false, scatter2dEmbeddings: [] as EmbeddingResult[] };
        }

        let dataset = embeddings;
        let truncated = false;

        if (embeddings.length > SCATTER_2D_MAX_POINTS) {
            truncated = true;
            const slice = embeddings.slice(0, SCATTER_2D_MAX_POINTS);
            const idSet = new Set(slice.map(e => e.id));
            const ensured: EmbeddingResult[] = [...slice];

            if (selectedEmbedding && !idSet.has(selectedEmbedding.id)) {
                ensured.push(selectedEmbedding);
                idSet.add(selectedEmbedding.id);
            }

            similarEmbeddings.forEach(sim => {
                if (!idSet.has(sim.id)) {
                    ensured.push(sim);
                    idSet.add(sim.id);
                }
            });

            dataset = ensured;
        }

        const isSelectedMap = new Map(similarEmbeddings.map(e => [e.id, true]));

        const colors = dataset.map(embedding => {
            if (selectedEmbedding?.id === embedding.id) return '#6366F1';
            if (isSelectedMap.has(embedding.id)) return '#22D3EE';
            return embedding.inVectorDb ? '#38B2AC' : '#4A5568';
        });

        const opacities = dataset.map(embedding => {
            if (!selectedEmbedding) return embedding.inVectorDb ? 0.9 : 0.6;
            if (selectedEmbedding.id === embedding.id) return 1;
            if (isSelectedMap.has(embedding.id)) return 0.85;
            return 0.1;
        });

        const sizes = dataset.map(embedding => {
            if (selectedEmbedding?.id === embedding.id) return 16;
            if (isSelectedMap.has(embedding.id)) return 11;
            return 7;
        });

        const texts = dataset.map(embedding => {
            const snippet = decodeChunkText(embedding.textBytes).substring(0, 150);
            return `${snippet}...\nSource: ${embedding.inVectorDb ? 'Qdrant' : 'Local'}`;
        });

        return {
            scatter2dData: [{
                x: dataset.map(e => e.x),
                y: dataset.map(e => e.y),
                text: texts,
                hoverinfo: 'text' as const,
                type: 'scattergl' as const,
                mode: 'markers' as const,
                marker: {
                    color: colors,
                    size: sizes,
                    opacity: opacities,
                    line: {
                        color: dataset.map(embedding => (selectedEmbedding?.id === embedding.id ? '#E2E8F0' : '#1F2937')),
                        width: dataset.map(embedding => (selectedEmbedding?.id === embedding.id ? 2 : 1)),
                    } as any,
                },
            }],
            scatter2dTruncated: truncated,
            scatter2dEmbeddings: dataset,
        };
    }, [embeddings, selectedEmbedding, similarEmbeddings, viewMode]);

    const { plot3dData, scatter3dTruncated, scatter3dEmbeddings } = useMemo(() => {
        if (!embeddings.length || viewMode !== 'scatter3d') {
            return { plot3dData: null, scatter3dTruncated: false, scatter3dEmbeddings: [] as EmbeddingResult[] };
        }

        let dataset = embeddings;
        let truncated = false;

        if (embeddings.length > SCATTER_3D_MAX_POINTS) {
            truncated = true;
            const slice = embeddings.slice(0, SCATTER_3D_MAX_POINTS);
            const idSet = new Set(slice.map(e => e.id));
            const ensured: EmbeddingResult[] = [...slice];

            if (selectedEmbedding && !idSet.has(selectedEmbedding.id)) {
                ensured.push(selectedEmbedding);
                idSet.add(selectedEmbedding.id);
            }

            similarEmbeddings.forEach(sim => {
                if (!idSet.has(sim.id)) {
                    ensured.push(sim);
                    idSet.add(sim.id);
                }
            });

            dataset = ensured;
        }

        const isSelectedMap = new Map(similarEmbeddings.map(e => [e.id, true]));

        const colors = dataset.map(embedding => {
            if (selectedEmbedding?.id === embedding.id) return '#6366F1';
            if (isSelectedMap.has(embedding.id)) return '#22D3EE';
            return embedding.inVectorDb ? '#38B2AC' : '#4A5568';
        });

        const opacities = dataset.map(embedding => {
            if (!selectedEmbedding) return embedding.inVectorDb ? 0.9 : 0.6;
            if (selectedEmbedding.id === embedding.id) return 1;
            if (isSelectedMap.has(embedding.id)) return 0.85;
            return 0.1;
        });

        const sizes = dataset.map(embedding => {
            if (selectedEmbedding?.id === embedding.id) return 11;
            if (isSelectedMap.has(embedding.id)) return 9;
            return 6;
        });

        const texts = dataset.map(embedding => {
            const snippet = decodeChunkText(embedding.textBytes).substring(0, 100);
            return `${snippet}...\nSource: ${embedding.inVectorDb ? 'Qdrant' : 'Local'}`;
        });

        return {
            plot3dData: [{
                x: dataset.map(e => e.x),
                y: dataset.map(e => e.y),
                z: dataset.map(e => e.z),
                text: texts,
                hoverinfo: 'text' as const,
                mode: 'markers' as const,
                type: 'scatter3d' as const,
                marker: {
                    color: colors,
                    size: sizes,
                    opacity: opacities,
                },
            }],
            scatter3dTruncated: truncated,
            scatter3dEmbeddings: dataset,
        };
    }, [embeddings, selectedEmbedding, similarEmbeddings, viewMode]);

    const ViewToggle = () => (
        <div className="flex space-x-1 bg-gray-700 p-1 rounded-lg">
            <button
                onClick={() => setViewMode('scatter')}
                className={`px-4 py-2 text-sm font-medium rounded-md transition-colors ${viewMode === 'scatter' ? 'bg-indigo-500 text-white' : 'text-gray-300 hover:bg-gray-600'}`}
            >
                2D Scatter
            </button>
            <button
                onClick={() => setViewMode('scatter3d')}
                className={`px-4 py-2 text-sm font-medium rounded-md transition-colors ${viewMode === 'scatter3d' ? 'bg-indigo-500 text-white' : 'text-gray-300 hover:bg-gray-600'}`}
            >
                3D Scatter
            </button>
            <button
                onClick={() => setViewMode('heatmap')}
                className={`px-4 py-2 text-sm font-medium rounded-md transition-colors ${viewMode === 'heatmap' ? 'bg-indigo-500 text-white' : 'text-gray-300 hover:bg-gray-600'}`}
            >
                Heatmap
            </button>
        </div>
    );

    const showContextBuilder = selectedEmbedding && (viewMode === 'scatter' || viewMode === 'scatter3d');
    const placeholderMessage = () => {
        if (viewMode === 'scatter' || viewMode === 'scatter3d') return 'Select a point on the graph to begin.';
        if (viewMode === 'heatmap') return 'Hover over the heatmap for details.';
        return '';
    };

    const resetSelectionIfEmpty = useCallback(() => {
        if (embeddings.length === 0 && selectedEmbedding) {
            setSelectedEmbedding(null);
        }
    }, [embeddings.length, selectedEmbedding]);

    useEffect(() => {
        resetSelectionIfEmpty();
    }, [resetSelectionIfEmpty]);

    const renderEmbeddingsVisualization = useCallback(() => {
        if (!embeddings.length) {
            return (
                <div className="lg:col-span-3 bg-gray-800/60 border border-gray-700 rounded-lg p-6 text-center text-sm text-gray-400">
                    {embeddingsHydrated
                        ? vectorDbConfig.enabled
                            ? 'No embeddings are currently loaded. Try sampling again or upload new documents.'
                            : 'Vector DB is disabled. Enable Qdrant in Environment settings to hydrate existing embeddings.'
                        : 'Loading embeddings sample from Qdrant…'}
                </div>
            );
        }

        const scatter2d = (
            <>
                {scatter2dTruncated && (
                    <p className="text-xs text-amber-400 mb-2">
                        Showing first {SCATTER_2D_MAX_POINTS.toLocaleString()} embeddings. Refine selection to load more.
                    </p>
                )}
                <Plot
                    data={scatter2dData as any}
                    layout={{
                        title: { text: '2D Embedding Visualization', font: { color: '#E2E8F0' } },
                        paper_bgcolor: 'rgba(0,0,0,0)',
                        plot_bgcolor: 'rgba(0,0,0,0)',
                        margin: { l: 40, r: 10, t: 40, b: 40 },
                        xaxis: { visible: false },
                        yaxis: { visible: false },
                        hoverlabel: {
                            bgcolor: '#374151',
                            bordercolor: '#4B5563',
                            font: { color: '#E2E8F0', size: 12 },
                        },
                    }}
                    config={{ displayModeBar: false, responsive: true }}
                    style={{ width: '100%', height: '100%' }}
                    onClick={(event: any) => {
                        const pointIndex = event?.points?.[0]?.pointNumber;
                        if (typeof pointIndex === 'number' && pointIndex >= 0 && pointIndex < scatter2dEmbeddings.length) {
                            setSelectedEmbedding(scatter2dEmbeddings[pointIndex]);
                        }
                    }}
                />
            </>
        );

        const scatter3d = (
            <>
                {scatter3dTruncated && (
                    <p className="text-xs text-amber-400 mb-2">
                        Showing first {SCATTER_3D_MAX_POINTS.toLocaleString()} embeddings in 3D view.
                    </p>
                )}
                <Plot
                    data={plot3dData as any}
                    layout={{
                        title: { text: '3D Embedding Visualization' },
                        paper_bgcolor: 'rgba(0,0,0,0)',
                        plot_bgcolor: 'rgba(0,0,0,0)',
                        font: { color: '#e2e8f0' },
                        margin: { l: 0, r: 0, b: 0, t: 40 },
                        hoverlabel: {
                            bgcolor: '#374151',
                            bordercolor: '#4B5563',
                            font: {
                                color: '#e2e8f0',
                                size: 12,
                            },
                        },
                        scene: {
                            xaxis: { visible: false },
                            yaxis: { visible: false },
                            zaxis: { visible: false },
                            bgcolor: 'rgb(31 41 55)',
                        },
                    }}
                    style={{ width: '100%', height: '100%' }}
                    useResizeHandler={true}
                    config={{ responsive: true }}
                    onClick={(e: any) => {
                        if (e.points && e.points.length > 0) {
                            const pointIndex = e.points[0].pointNumber;
                            if (pointIndex >= 0 && pointIndex < scatter3dEmbeddings.length) {
                                setSelectedEmbedding(scatter3dEmbeddings[pointIndex]);
                            }
                        }
                    }}
                />
            </>
        );

        const heatmap = (
            <div className="w-full h-full flex flex-col">
                {isHeatmapTruncated && (
                    <div className="text-center text-xs text-yellow-400 bg-yellow-900/50 p-2 rounded-md mb-2">
                        Displaying first {HEATMAP_MAX_POINTS} of {embeddings.length} embeddings for performance.
                    </div>
                )}
                <div className="flex-1 w-full h-0">
                    <Plot
                        data={[
                            {
                                z: similarityMatrix,
                                x: labels,
                                y: labels,
                                type: 'heatmap',
                                colorscale: 'Viridis',
                                reversescale: true,
                                hoverongaps: false,
                            },
                        ]}
                        layout={{
                            title: { text: 'Cosine Similarity Matrix' },
                            paper_bgcolor: 'rgba(0,0,0,0)',
                            plot_bgcolor: 'rgba(0,0,0,0)',
                            font: { color: '#e2e8f0' },
                            xaxis: { automargin: true, showticklabels: false },
                            yaxis: { automargin: true, showticklabels: false },
                        }}
                        style={{ width: '100%', height: '100%' }}
                        useResizeHandler={true}
                        config={{ responsive: true }}
                    />
                </div>
            </div>
        );

        let visualization: JSX.Element;
        if (viewMode === 'scatter') visualization = scatter2d;
        else if (viewMode === 'scatter3d') visualization = scatter3d;
        else visualization = heatmap;

        return (
            <div className="lg:col-span-2 bg-gray-800 p-4 rounded-lg flex flex-col">
                {visualization}
            </div>
        );
    }, [
        embeddings.length,
        embeddingsHydrated,
        vectorDbConfig.enabled,
        scatter2dTruncated,
        scatter2dData,
        scatter2dEmbeddings,
        viewMode,
        scatter3dTruncated,
        plot3dData,
        scatter3dEmbeddings,
        isHeatmapTruncated,
        similarityMatrix,
        labels,
        setSelectedEmbedding,
    ]);

    return (
        <div>
            <div className="flex justify-between items-center mb-6">
                <div>
                    <h1 className="text-4xl font-bold mb-2">Embedding Visualization</h1>
                    <p className="text-gray-400">Explore semantic relationships between text chunks.</p>
                    {vectorDbConfig.enabled && (
                        <div className="space-y-1">
                            <p className="text-xs text-gray-500">
                                Similarity retrieval via Qdrant {isFetchingRemote ? '(fetching...)' : remoteError ? `(fallback – ${remoteError})` : '(active)'}
                            </p>
                            <p className="text-xs text-gray-500">
                                {embeddingsHydrated
                                    ? hydratedSampleCount > 0
                                        ? `Loaded ${hydratedSampleCount.toLocaleString()} embeddings from Qdrant${hasNextPage ? ' (partial)' : ''}.`
                                        : 'No embeddings were retrieved from Qdrant. Confirm the collection contains payload text.'
                                    : 'Sampling embeddings from Qdrant…'}
                            </p>
                            {embeddingsHydrated && hasNextPage && (
                                <p className="text-xs text-amber-400">
                                    Additional embeddings are available in Qdrant — load the next batch to continue streaming.
                                </p>
                            )}
                        </div>
                    )}
                </div>
                <div className="flex items-center space-x-2">
                    <button
                        onClick={() => {
                            if (embeddings.length === 0) return;
                            if (window.confirm('Clear all embeddings? You will need to reprocess documents to regenerate them.')) {
                                clearEmbeddings();
                                setSelectedEmbedding(null);
                            }
                        }}
                        disabled={embeddings.length === 0}
                        className="px-4 py-2 text-sm font-semibold rounded-md bg-red-600 hover:bg-red-700 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        Clear Embeddings
                    </button>
                    <button
                        onClick={() => {
                            loadMoreEmbeddings()
                                .then(resetSelectionIfEmpty)
                                .catch(error => console.error('Load more failed:', error));
                        }}
                        disabled={!vectorDbConfig.enabled || !embeddingsHydrated || !hasNextPage || embeddingsLoadingMore}
                        className="px-4 py-2 text-sm font-semibold rounded-md bg-teal-600 hover:bg-teal-700 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {embeddingsLoadingMore ? 'Loading…' : hasNextPage ? 'Load More from Vector DB' : 'All Synced'}
                    </button>
                    <button
                        onClick={() => {
                            hydrateEmbeddings(true).then(resetSelectionIfEmpty).catch(error => console.error('Resample failed:', error));
                        }}
                        disabled={!vectorDbConfig.enabled}
                        className="px-4 py-2 text-sm font-semibold rounded-md bg-indigo-600 hover:bg-indigo-700 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {embeddingsHydrated ? 'Resample' : 'Sampling…'}
                    </button>
                    <ViewToggle />
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 h-[600px]">
                {embeddings.length > 0 ? (
                    <>
                        <div className="lg:col-span-2 bg-gray-800 p-4 rounded-lg flex flex-col">
                            {renderEmbeddingsVisualization()}
                        </div>
                        <div className="lg:col-span-1">
                            {showContextBuilder ? (
                                <ContextBuilder selected={selectedEmbedding!} similar={similarEmbeddings} />
                            ) : (
                                <div className="flex items-center justify-center h-full bg-gray-800 rounded-lg">
                                    <p className="text-gray-500">{placeholderMessage()}</p>
                                </div>
                            )}
                        </div>
                    </>
                ) : (
                    <div className="lg:col-span-3 bg-gray-800/60 border border-gray-700 rounded-lg p-6 text-center text-sm text-gray-400">
                        {embeddingsHydrated
                            ? vectorDbConfig.enabled
                                ? 'No embeddings are currently loaded. Try sampling again or upload new documents.'
                                : 'Vector DB is disabled. Enable Qdrant in Environment settings to hydrate existing embeddings.'
                            : 'Loading embeddings sample from Qdrant…'}
                    </div>
                )}
            </div>
        </div>
    );
};
