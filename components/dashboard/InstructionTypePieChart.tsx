import React, { useMemo } from 'react';
import Plot from 'react-plotly.js';
import { useAppStore } from '../../store/useAppStore';
import { DashboardChartContainer } from './DashboardChartContainer';
import { AlpacaRecord } from '../../types';

const classifyInstruction = (instruction: string): string => {
    const lower = instruction.toLowerCase();
    if (lower.includes('summarize') || lower.includes('summary')) return 'Summarization';
    if (lower.includes('explain') || lower.includes('describe')) return 'Explanation';
    if (lower.includes('what are') || lower.includes('what is')) return 'Definition';
    if (lower.includes('list') || lower.includes('provide')) return 'Listing';
    if (lower.includes('how to') || lower.includes('how does')) return 'Process';
    return 'Other';
};

const COLORS = ['#8884d8', '#82ca9d', '#ffc658', '#ff8042', '#0088fe', '#00c49f'];

export const InstructionTypePieChart: React.FC = () => {
    const dataset = useAppStore(state => state.dataset);

    const chartData = useMemo(() => {
        const counts: { [key: string]: number } = {};
        dataset.forEach((record: AlpacaRecord) => {
            const type = classifyInstruction(record.instruction);
            counts[type] = (counts[type] || 0) + 1;
        });

        return Object.entries(counts).map(([name, value]) => ({ name, value }));
    }, [dataset]);

    if (dataset.length === 0) {
        return <DashboardChartContainer title="Instruction Types"><p className="text-gray-500 text-center mt-8">No data available.</p></DashboardChartContainer>;
    }

    return (
        <DashboardChartContainer title="Instruction Types">
            <Plot
                data={[
                    {
                        type: 'pie',
                        labels: chartData.map(item => item.name),
                        values: chartData.map(item => item.value),
                        marker: { colors: chartData.map((_, idx) => COLORS[idx % COLORS.length]) },
                        textinfo: 'label+percent',
                        hoverinfo: 'label+value+percent',
                        hole: 0.35,
                        pull: 0.02
                    }
                ]}
                layout={{
                    margin: { l: 20, r: 20, t: 40, b: 20 },
                    paper_bgcolor: 'rgba(0,0,0,0)',
                    plot_bgcolor: 'rgba(0,0,0,0)',
                    font: { color: '#E2E8F0' },
                    legend: {
                        orientation: 'h',
                        x: 0,
                        y: -0.1,
                        font: { color: '#CBD5F5' }
                    }
                }}
                config={{ displayModeBar: false, responsive: true }}
                style={{ width: '100%', height: '100%' }}
            />
        </DashboardChartContainer>
    );
};
