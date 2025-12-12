import React, { useMemo } from 'react';
import Plot from 'react-plotly.js';
import { useAppStore } from '../../store/useAppStore';
import { DashboardChartContainer } from './DashboardChartContainer';
import { isAlpacaRecord } from '../DatasetView';

export const OutputLengthHistogram: React.FC = () => {
    const dataset = useAppStore(state => state.dataset);

    const histogramData = useMemo(() => {
        if (dataset.length === 0) return [];
        
        const lengths = dataset.filter(isAlpacaRecord).map(record => record.output.length);
        const maxLen = Math.max(...lengths);
        const binSize = Math.ceil(maxLen / 10 / 50) * 50; // create about 10 bins rounded to 50
        if (binSize === 0) return [];

        const bins: { [key: string]: number } = {};

        lengths.forEach(len => {
            const binStart = Math.floor(len / binSize) * binSize;
            const binName = `${binStart}-${binStart + binSize - 1}`;
            bins[binName] = (bins[binName] || 0) + 1;
        });
        
        return Object.entries(bins)
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => parseInt(a.name.split('-')[0]) - parseInt(b.name.split('-')[0]));
            
    }, [dataset]);

    if (dataset.length === 0) {
        return <DashboardChartContainer title="Output Length Distribution (characters)"><p className="text-gray-500 text-center mt-8">No data available.</p></DashboardChartContainer>;
    }

    return (
        <DashboardChartContainer title="Output Length Distribution (characters)">
            <Plot
                data={[
                    {
                        type: 'bar',
                        x: histogramData.map(item => item.name),
                        y: histogramData.map(item => item.count),
                        marker: {
                            color: '#ffc658',
                            line: { color: '#2D3748', width: 1 }
                        },
                        hoverinfo: 'x+y',
                        name: 'Samples'
                    }
                ]}
                layout={{
                    margin: { l: 60, r: 20, t: 30, b: 80 },
                    paper_bgcolor: 'rgba(0,0,0,0)',
                    plot_bgcolor: 'rgba(0,0,0,0)',
                    font: { color: '#E2E8F0' },
                    xaxis: {
                        tickangle: -35,
                        tickfont: { color: '#A0AEC0' },
                        gridcolor: '#2D3748'
                    },
                    yaxis: {
                        title: { text: 'Samples' },
                        tickfont: { color: '#A0AEC0' },
                        gridcolor: '#2D3748'
                    },
                    showlegend: false
                }}
                config={{ displayModeBar: false, responsive: true }}
                style={{ width: '100%', height: '100%' }}
            />
        </DashboardChartContainer>
    );
};
