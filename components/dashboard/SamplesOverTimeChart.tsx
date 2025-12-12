import React, { useMemo } from 'react';
import Plot from 'react-plotly.js';
import { useAppStore } from '../../store/useAppStore';
import { DashboardChartContainer } from './DashboardChartContainer';

export const SamplesOverTimeChart: React.FC = () => {
    const dataset = useAppStore(state => state.dataset);

    const chartData = useMemo(() => {
        if (dataset.length === 0) return [];

        const validRecords = dataset
            .filter(record => typeof record.timestamp === 'number' && !Number.isNaN(record.timestamp));

        if (validRecords.length === 0) return [];

        const sortedData = [...validRecords].sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
        const aggregated = new Map<number, number>();

        sortedData.forEach(record => {
            if (typeof record.timestamp !== 'number') return;
            const date = new Date(record.timestamp);
            const bucketTime = new Date(
                date.getFullYear(),
                date.getMonth(),
                date.getDate(),
                date.getHours(),
                date.getMinutes(),
                0,
                0
            ).getTime();
            aggregated.set(bucketTime, (aggregated.get(bucketTime) ?? 0) + 1);
        });

        const buckets = Array.from(aggregated.entries()).sort((a, b) => a[0] - b[0]);
        let cumulativeCount = 0;

        return buckets.map(([bucketTime, count]) => {
            cumulativeCount += count;
            const labelDate = new Date(bucketTime);
            const label = labelDate.toLocaleString(undefined, {
                hour: '2-digit',
                minute: '2-digit',
                month: 'short',
                day: 'numeric'
            });
            return { time: label, count: cumulativeCount };
        });
    }, [dataset]);

    if (dataset.length === 0) {
        return <DashboardChartContainer title="Samples Generated Over Time"><p className="text-gray-500 text-center mt-8">No data available.</p></DashboardChartContainer>;
    }

    return (
        <DashboardChartContainer title="Samples Generated Over Time">
            <Plot
                data={[
                    {
                        x: chartData.map(point => point.time),
                        y: chartData.map(point => point.count),
                        type: 'scatter',
                        mode: 'lines+markers',
                        line: { color: '#8884d8', width: 3 },
                        marker: { color: '#8884d8', size: 8 },
                        name: 'Total Samples'
                    }
                ]}
                layout={{
                    margin: { l: 50, r: 20, t: 30, b: 60 },
                    paper_bgcolor: 'rgba(0,0,0,0)',
                    plot_bgcolor: 'rgba(0,0,0,0)',
                    font: { color: '#E2E8F0' },
                    xaxis: {
                        title: { text: '' },
                        tickfont: { color: '#A0AEC0' },
                        gridcolor: '#2D3748'
                    },
                    yaxis: {
                        title: { text: 'Samples' },
                        tickfont: { color: '#A0AEC0' },
                        gridcolor: '#2D3748'
                    },
                    legend: {
                        orientation: 'h',
                        x: 0,
                        y: 1.1,
                        font: { color: '#CBD5F5' }
                    }
                }}
                config={{ displayModeBar: false, responsive: true }}
                style={{ width: '100%', height: '100%' }}
            />
        </DashboardChartContainer>
    );
};
