import React, { useEffect, useRef, useState } from 'react';
import { SystemMetricsPanel } from './SystemMetricsPanel';
import {
  DashboardIcon,
  UploadsIcon,
  EmbeddingsIcon,
  DatasetIcon,
  SettingsIcon,
  JudgeIcon,
  ExportIcon,
  VectorDbIcon,
  PlusIcon,
  ThemeIcon,
  SampleIcon,
  DocumentIcon,
  ProfileIcon,
  AudioIcon,
} from './Icons';
import { View } from '../App';
import { useAppStore } from '../store/useAppStore';
import { THEMES } from '../data/themes';
import type { ThemeId } from '../types';

interface SidebarProps {
  activeView: View;
  setActiveView: (view: View) => void;
}

const navItems = [
  { id: 'dashboard', label: 'Dashboard', icon: DashboardIcon },
  { id: 'generate', label: 'Generate', icon: PlusIcon },
  { id: 'profiles', label: 'Profiles', icon: ProfileIcon },
  { id: 'reverse', label: 'Reverse Engineer', icon: SampleIcon },
  { id: 'transcribe', label: 'Transcribe', icon: AudioIcon },
  { id: 'dedupe', label: 'Deduplication', icon: DocumentIcon },
  { id: 'strata', label: 'Stratified Mix', icon: DatasetIcon },
  { id: 'uploads', label: 'Uploads', icon: UploadsIcon },
  { id: 'embeddings', label: 'Embeddings', icon: EmbeddingsIcon },
  { id: 'dataset', label: 'Dataset', icon: DatasetIcon },
  { id: 'grammar', label: 'Grammar', icon: DocumentIcon },
  { id: 'judge', label: 'LLM As a Judge', icon: JudgeIcon },
  { id: 'close-the-loop', label: 'Close the Loop', icon: SampleIcon },
  { id: 'vectordb', label: 'Vector DB', icon: VectorDbIcon },
  { id: 'export', label: 'Fine-Tune Export', icon: ExportIcon },
];

const NavItem: React.FC<{
  item: typeof navItems[0],
  isActive: boolean,
  onClick: () => void
}> = ({ item, isActive, onClick }) => {
  const Icon = item.icon;
  return (
    <button
      onClick={onClick}
      className={`flex items-center w-full px-4 py-3 text-sm font-medium transition-colors duration-200 rounded-lg ${
        isActive
          ? 'bg-gray-700 text-white'
          : 'text-gray-400 hover:bg-gray-700 hover:text-white'
      }`}
    >
      <Icon className="w-6 h-6 mr-3" />
      <span>{item.label}</span>
    </button>
  );
};

export const Sidebar: React.FC<SidebarProps> = ({ activeView, setActiveView }) => {
  const themeId = useAppStore(state => state.themeId);
  const setTheme = useAppStore(state => state.setTheme);
  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);
  const activeTheme = THEMES.find(theme => theme.id === themeId) ?? THEMES[0];

  useEffect(() => {
    if (!isThemeMenuOpen) return;
    const handleClick = (event: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(event.target as Node)) {
        setIsThemeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [isThemeMenuOpen]);

  const handleThemeSelect = (id: ThemeId) => {
    setTheme(id);
    setIsThemeMenuOpen(false);
  };

  // const logo = import.meta.env.VITE_LOGO_BASE64;
  return (
    <aside className="w-64 flex-shrink-0 bg-gray-800 flex flex-col overflow-hidden">
      <div className="h-28 flex flex-col items-center justify-center border-b border-gray-700 text-center px-2">
        <div className="flex items-center justify-center">

       <img
          src="/icon.png"
          alt="App Logo"
          className="w-8 h-8 mr-3 object-contain shrink-0"
        />

          <h1 className="text-xl font-bold text-white">AuldLangSynth</h1>
        </div>
        <p className="text-xs text-gray-400 mt-1">Bridging past knowledge with future intelligence.</p>
      </div>

      <nav className="flex-1 px-2 py-4 space-y-2 overflow-y-auto scrollbar-thin scrollbar-track-gray-800 scrollbar-thumb-gray-600">
        {navItems.map(item => (
          <NavItem
            key={item.id}
            item={item}
            isActive={activeView === item.id}
            onClick={() => setActiveView(item.id as View)}
          />
        ))}
      </nav>

      <div className="px-4 py-4 border-t border-gray-700">
        <SystemMetricsPanel />
        <div className="mt-4 space-y-2">
          <button
            onClick={() => setActiveView('environment')}
            className="flex items-center w-full px-4 py-3 text-sm font-medium text-gray-400 transition-colors duration-200 hover:bg-gray-700 hover:text-white rounded-lg"
          >
            <SettingsIcon className="w-6 h-6 mr-3" />
            <span>Environment</span>
          </button>
          <div ref={themeMenuRef} className="relative">
            <button
              onClick={() => setIsThemeMenuOpen(prev => !prev)}
              className="flex items-center w-full px-4 py-3 text-sm font-medium text-gray-400 transition-colors duration-200 hover:bg-gray-700 hover:text-white rounded-lg"
            >
              <ThemeIcon className="w-6 h-6 mr-3" />
              <span>Theme</span>
              <span
                className="ml-auto inline-flex h-3 w-3 rounded-full border border-gray-600"
                style={{ backgroundColor: activeTheme.accent }}
                aria-hidden="true"
              />
            </button>
            {isThemeMenuOpen && (
              <div className="mt-3 space-y-2 bg-gray-900 border border-gray-700 rounded-lg p-3 shadow-lg">
                {THEMES.map(theme => {
                  const isActive = theme.id === themeId;
                  return (
                    <button
                      key={theme.id}
                      onClick={() => handleThemeSelect(theme.id)}
                      className={`w-full px-3 py-2 rounded-md text-left transition-colors ${
                        isActive
                          ? 'bg-gray-800 text-white border border-indigo-500/40'
                          : 'bg-gray-800/60 text-gray-300 border border-transparent hover:bg-gray-700'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className="inline-flex h-4 w-4 rounded-full border border-gray-600"
                          style={{ backgroundColor: theme.accent }}
                          aria-hidden="true"
                        />
                        <div className="flex-1">
                          <p className="text-sm font-semibold">{theme.name}</p>
                          <p className="text-xs text-gray-400">{theme.description}</p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
};
