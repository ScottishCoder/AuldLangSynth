import React, { useMemo } from 'react';
import Plot from 'react-plotly.js';
import { useAppStore } from '../../store/useAppStore';
import { DashboardChartContainer } from './DashboardChartContainer';
import { isAlpacaRecord } from '../DatasetView';

const STOP_WORDS = new Set(['the', 'a', 'an', 'in', 'is', 'it', 'and', 'of', 'to', 'for', 'on', 'with', 'as', 'by', 'that', 'this', 'from', 'or', 'are', 'was', 'be', 'at']);

export const WordFrequencyChart: React.FC = () => {
    const dataset = useAppStore(state => state.dataset);

    const wordFrequency = useMemo(() => {
        const counts: { [key: string]: number } = {};
        dataset.filter(isAlpacaRecord).forEach(record => {
            const text = `${record.instruction} ${record.output}`;
            const words: string[] = text.toLowerCase().match(/\b(\w+)\b/g) ?? [];
            words.forEach(word => {
                if (!STOP_WORDS.has(word) && word.length > 2) {
                    counts[word] = (counts[word] || 0) + 1;
                }
            });
        });

        return Object.entries(counts)
            .sort(([, a], [, b]) => b - a)
            .slice(0, 15)
            .map(([name, value]) => ({ name, value }));
    }, [dataset]);

    if (dataset.length === 0) {
        return <DashboardChartContainer title="Top Word Frequency"><p className="text-gray-500 text-center mt-8">No data available.</p></DashboardChartContainer>;
    }

    return (
        <DashboardChartContainer title="Top Word Frequency">
            <Plot
                data={[
                    {
                        type: 'bar',
                        orientation: 'h',
                        x: wordFrequency.map(item => item.value),
                        y: wordFrequency.map(item => item.name),
                        marker: {
                            color: '#82ca9d',
                            line: { color: '#2D3748', width: 1 }
                        },
                        hoverinfo: 'y+x',
                        name: 'Frequency'
                    }
                ]}
                layout={{
                    margin: { l: 100, r: 20, t: 30, b: 30 },
                    paper_bgcolor: 'rgba(0,0,0,0)',
                    plot_bgcolor: 'rgba(0,0,0,0)',
                    font: { color: '#E2E8F0' },
                    xaxis: {
                        title: { text: 'Occurrences' },
                        tickfont: { color: '#A0AEC0' },
                        gridcolor: '#2D3748'
                    },
                    yaxis: {
                        automargin: true,
                        tickfont: { color: '#CBD5F5' }
                    },
                    showlegend: false
                }}
                config={{ displayModeBar: false, responsive: true }}
                style={{ width: '100%', height: '100%' }}
            />
        </DashboardChartContainer>
    );
};
