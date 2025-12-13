import React, { useState, useEffect, useRef } from 'react';
import { Sidebar } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { UploadsView } from './components/UploadsView';
import { EmbeddingsView } from './components/EmbeddingsView';
import { DatasetView } from './components/DatasetView';
import { GenerationStatusIndicator } from './components/GenerationStatusIndicator';
import { EnvironmentView } from './components/EnvironmentView';
import { JudgeView } from './components/JudgeView';
import { ExportView } from './components/ExportView';
import { useAppStore } from './store/useAppStore';
import { TestResultModal } from './components/TestResultModal';
import { VectorDbIntegrationView } from './components/VectorDbIntegrationView';
import { GenerateView } from './components/GenerateView';
import { ReverseEngineerView } from './components/ReverseEngineerView';
import { GrammarTab } from './components/GrammarTab';
import { THEME_IDS } from './data/themes';
import ProfilesView from './components/ProfilesView';
import { CloseTheLoopView } from './components/CloseTheLoopView';
import { TranscribeView } from './components/TranscribeView';
import { DedupView } from './components/DedupView';
import { StratifiedPlannerView } from './components/StratifiedPlannerView';
import type { ThemeVariables } from './types';

const THEME_VAR_ENTRIES: Array<[keyof ThemeVariables, string]> = [
    ['accent500', '--accent-500'],
    ['accent600', '--accent-600'],
    ['accent400', '--accent-400'],
    ['accent300', '--accent-300'],
    ['accent200', '--accent-200'],
    ['bg900', '--bg-900'],
    ['bg800', '--bg-800'],
    ['bg700', '--bg-700'],
    ['border700', '--border-700'],
];

export type View =
    | 'dashboard'
    | 'generate'
    | 'profiles'
    | 'reverse'
    | 'transcribe'
    | 'dedupe'
    | 'strata'
    | 'uploads'
    | 'embeddings'
    | 'dataset'
    | 'grammar'
    | 'environment'
    | 'judge'
    | 'close-the-loop'
    | 'vectordb'
    | 'export';

const App: React.FC = () => {
    const [activeView, setActiveView] = useState<View>('dashboard');
    const prevDatasetLength = useRef(0);
    const vectorDbEnabled = useAppStore(state => state.config.vectorDb.enabled);
    const vectorDbConfig = useAppStore(state => state.config.vectorDb);
    const checkVectorDbConnectivity = useAppStore(state => state.checkVectorDbConnectivity);
    const setVectorDbStatus = useAppStore(state => state.setVectorDbStatus);
    const themeId = useAppStore(state => state.themeId);
    const customTheme = useAppStore(state => state.customTheme);

    useEffect(() => {
        // Initialize the ref with the initial dataset length
        prevDatasetLength.current = useAppStore.getState().dataset.length;

        const interval = setInterval(() => {
            const state = useAppStore.getState();

            // 1. Calculate real Generation Rate
            const currentLength = state.dataset.length;
            const samplesAdded = currentLength - prevDatasetLength.current;
            // Calculate rate over the 5-second interval
            const rate = samplesAdded > 0 ? parseFloat((samplesAdded / 5).toFixed(2)) : 0;
            prevDatasetLength.current = currentLength;

            // 2. Simulate Async Tasks based on generation status and config
            const tasks = state.generationStatus.state === 'running'
                ? Math.floor(Math.random() * state.config.maxConcurrent) + 1
                : 0;

            // Update the store with new metrics
            useAppStore.setState({
                metrics: { rate, tasks }
            });

        }, 5000); // Poll every 5 seconds

        return () => clearInterval(interval);
    }, []); // Run only once on mount

    useEffect(() => {
        const classList = document.body.classList;
        THEME_IDS.forEach(id => classList.remove(`theme-${id}`));
        classList.add(`theme-${themeId}`);
        return () => {
            classList.remove(`theme-${themeId}`);
        };
    }, [themeId]);

    useEffect(() => {
        const vars = themeId === 'custom' ? customTheme?.variables : null;
        THEME_VAR_ENTRIES.forEach(([key, cssVar]) => {
            const value = vars?.[key];
            if (value) {
                document.body.style.setProperty(cssVar, value);
            } else {
                document.body.style.removeProperty(cssVar);
            }
        });
    }, [themeId, customTheme]);

    const renderView = () => {
        switch (activeView) {
            case 'dashboard':
                return <DashboardView />;
            case 'generate':
                return <GenerateView />;
            case 'profiles':
                return <ProfilesView />;
            case 'reverse':
                return <ReverseEngineerView />;
            case 'dedupe':
                return <DedupView />;
            case 'transcribe':
                return <TranscribeView />;
            case 'strata':
                return <StratifiedPlannerView />;
            case 'uploads':
                return <UploadsView />;
            case 'embeddings':
                return <EmbeddingsView />;
            case 'dataset':
                return <DatasetView />;
            case 'grammar':
                return <GrammarTab />;
            case 'environment':
                return <EnvironmentView />;
            case 'judge':
                return <JudgeView />;
            case 'close-the-loop':
                return <CloseTheLoopView />;
            case 'vectordb':
                return <VectorDbIntegrationView />;
            case 'export':
                return <ExportView />;
            default:
                return <DashboardView />;
        }
    };

    return (
        <div className="flex h-screen bg-gray-900 text-gray-200 font-sans">
            <Sidebar activeView={activeView} setActiveView={setActiveView} />
            <main className="flex-1 p-8 overflow-y-auto">
                {renderView()}
            </main>
            <GenerationStatusIndicator />
            <TestResultModal />
        </div>
    );
};

export default App;
