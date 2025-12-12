import React, { useMemo } from 'react';
import Plot from 'react-plotly.js';
import { useAppStore } from '../../store/useAppStore';
import { DashboardChartContainer } from '../dashboard/DashboardChartContainer';
import { getDatasetProfile } from '../../data/datasetProfiles';

const COLORS = ['#8884d8', '#82ca9d', '#ffc658', '#ff8042', '#0088fe', '#00c49f', '#ffbb28', '#ff8c00', '#d0ed57', '#a4de6c'];

export const ScoreDistributionHistogram: React.FC = () => {
    const { evaluatedDataset, datasetProfileId } = useAppStore();
    const profile = getDatasetProfile(datasetProfileId);
    const overallAxis = profile.evaluationAxes.find(axis => axis.key === 'overall');
    const overallLabel = overallAxis?.label ?? 'Overall Score';

    const histogramData = useMemo(() => {
        const counts: { [key: number]: number } = {};
        for (let i = 0; i <= 10; i++) {
            counts[i] = 0;
        }

        evaluatedDataset.forEach(record => {
            const score = Math.round(record.evaluation.overall || 0);
            if (counts[score] !== undefined) {
                counts[score]++;
            }
        });
        
        return Object.entries(counts).map(([score, count]) => ({ score: parseInt(score), count }));
    }, [evaluatedDataset]);

    if (evaluatedDataset.length === 0) {
        return (
            <DashboardChartContainer title="Overall Score Distribution">
                <div className="flex items-center justify-center h-full">
                    <p className="text-gray-500">No evaluation data available.</p>
                </div>
            </DashboardChartContainer>
        );
    }

    return (
        <DashboardChartContainer title="Overall Score Distribution">
            <Plot
                data={[
                    {
                        type: 'bar',
                        x: histogramData.map(item => item.score),
                        y: histogramData.map(item => item.count),
                        marker: {
                            color: histogramData.map((_, idx) => COLORS[idx % COLORS.length]),
                            line: { color: '#2D3748', width: 1 }
                        },
                        hoverinfo: 'x+y',
                        name: 'Number of Samples'
                    }
                ]}
                layout={{
                    margin: { l: 50, r: 20, t: 30, b: 50 },
                    paper_bgcolor: 'rgba(0,0,0,0)',
                    plot_bgcolor: 'rgba(0,0,0,0)',
                    font: { color: '#E2E8F0' },
                    xaxis: {
                        title: { text: overallLabel },
                        tickfont: { color: '#A0AEC0' },
                        gridcolor: '#2D3748'
                    },
                    yaxis: {
                        title: { text: 'Number of Samples' },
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
