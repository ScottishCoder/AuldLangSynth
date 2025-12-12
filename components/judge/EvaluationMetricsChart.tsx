import React from 'react';
import Plot from 'react-plotly.js';
import { useAppStore } from '../../store/useAppStore';
import { DashboardChartContainer } from '../dashboard/DashboardChartContainer';
import { getDatasetProfile } from '../../data/datasetProfiles';

export const EvaluationMetricsChart: React.FC = () => {
    const { evaluationMetrics, evaluatedDataset, datasetProfileId } = useAppStore();
    const profile = getDatasetProfile(datasetProfileId);
    const metricMap: Record<string, number> = {
        accuracy: evaluationMetrics.avgAccuracy,
        completeness: evaluationMetrics.avgCompleteness,
        clarity: evaluationMetrics.avgClarity,
        overall: evaluationMetrics.avgOverall,
    };

    const chartData = profile.evaluationAxes.map(axis => ({
        subject: axis.label,
        value: metricMap[axis.key] ?? 0,
    }));

    if (evaluatedDataset.length === 0) {
        return (
            <DashboardChartContainer title="Average Evaluation Scores">
                <div className="flex items-center justify-center h-full">
                    <p className="text-gray-500">No evaluation data available for {profile.name}. Run the judge to populate scores.</p>
                </div>
            </DashboardChartContainer>
        );
    }

    return (
        <DashboardChartContainer title="Average Evaluation Scores">
            <Plot
                data={[
                    {
                        type: 'scatterpolar',
                        r: chartData.map(item => item.value),
                        theta: chartData.map(item => item.subject),
                        fill: 'toself',
                        name: 'Average Score',
                        line: { color: '#8884d8', width: 2 },
                        marker: { color: '#8884d8' }
                    }
                ]}
                layout={{
                    polar: {
                        radialaxis: {
                            visible: true,
                            range: [0, 10],
                            gridcolor: '#2D3748',
                            tickfont: { color: '#A0AEC0' }
                        },
                        angularaxis: {
                            tickfont: { color: '#CBD5F5' },
                            gridcolor: '#2D3748'
                        },
                        bgcolor: 'rgba(0,0,0,0)'
                    },
                    margin: { l: 30, r: 30, t: 40, b: 30 },
                    paper_bgcolor: 'rgba(0,0,0,0)',
                    font: { color: '#E2E8F0' },
                    legend: {
                        orientation: 'h',
                        x: 0,
                        y: 1.05
                    }
                }}
                config={{ displayModeBar: false, responsive: true }}
                style={{ width: '100%', height: '100%' }}
            />
        </DashboardChartContainer>
    );
};
