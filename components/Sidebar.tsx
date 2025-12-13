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
  const customTheme = useAppStore(state => state.customTheme);
  const setCustomTheme = useAppStore(state => state.setCustomTheme);
  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);
  const [isCustomizing, setIsCustomizing] = useState(false);
  type ThemeForm = {
    name: string;
    description: string;
    accent500: string;
    accent600: string;
    accent400: string;
    accent300: string;
    accent200: string;
    bg900: string;
    bg800: string;
    bg700: string;
    border700: string;
  };
  const [customForm, setCustomForm] = useState<ThemeForm>({
    name: customTheme?.name ?? 'Custom',
    description: customTheme?.description ?? 'Your palette',
    accent500: customTheme?.variables.accent500 ?? '#6366f1',
    accent600: customTheme?.variables.accent600 ?? '#4f46e5',
    accent400: customTheme?.variables.accent400 ?? '#818cf8',
    accent300: customTheme?.variables.accent300 ?? '#a5b4fc',
    accent200: customTheme?.variables.accent200 ?? '#c7d2fe',
    bg900: customTheme?.variables.bg900 ?? '#0f172a',
    bg800: customTheme?.variables.bg800 ?? '#111827',
    bg700: customTheme?.variables.bg700 ?? '#1f2937',
    border700: customTheme?.variables.border700 ?? '#334155',
  });
  const THEME_VAR_ENTRIES: Array<[keyof ThemeForm, string]> = [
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
  const themeMenuRef = useRef<HTMLDivElement | null>(null);
  const themes = THEMES.map(theme => {
    if (theme.id === 'custom' && customTheme) {
      return { ...theme, ...customTheme, accent: customTheme.accent || customTheme.variables.accent500 };
    }
    return theme;
  });
  const activeTheme = themes.find(theme => theme.id === themeId) ?? themes[0];
  const previewAccent = isCustomizing ? customForm.accent500 : activeTheme.accent;

  useEffect(() => {
    if (!isThemeMenuOpen) return;
    const handleClick = (event: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(event.target as Node)) {
        setIsThemeMenuOpen(false);
        setIsCustomizing(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [isThemeMenuOpen]);

  const handleThemeSelect = (id: ThemeId) => {
    setIsCustomizing(false);
    setTheme(id);
    setIsThemeMenuOpen(false);
  };

  useEffect(() => {
    setCustomForm({
      name: customTheme?.name ?? 'Custom',
      description: customTheme?.description ?? 'Your palette',
      accent500: customTheme?.variables.accent500 ?? '#6366f1',
      accent600: customTheme?.variables.accent600 ?? '#4f46e5',
      accent400: customTheme?.variables.accent400 ?? '#818cf8',
      accent300: customTheme?.variables.accent300 ?? '#a5b4fc',
      accent200: customTheme?.variables.accent200 ?? '#c7d2fe',
      bg900: customTheme?.variables.bg900 ?? '#0f172a',
      bg800: customTheme?.variables.bg800 ?? '#111827',
      bg700: customTheme?.variables.bg700 ?? '#1f2937',
      border700: customTheme?.variables.border700 ?? '#334155',
    });
  }, [customTheme]);

  const handleCustomChange = (key: keyof typeof customForm, value: string) => {
    setCustomForm(prev => ({ ...prev, [key]: value }));
  };

  const applyThemeVariables = (vars?: Partial<ThemeForm>) => {
    THEME_VAR_ENTRIES.forEach(([key, cssVar]) => {
      const value = vars?.[key];
      if (value) {
        document.body.style.setProperty(cssVar, value);
      } else {
        document.body.style.removeProperty(cssVar);
      }
    });
  };

  useEffect(() => {
    if (!isCustomizing) {
      applyThemeVariables(themeId === 'custom' ? { ...customTheme?.variables, accent500: customTheme?.accent ?? customTheme?.variables.accent500 } : undefined);
      return;
    }
    applyThemeVariables(customForm);
    return () => {
      applyThemeVariables(themeId === 'custom' ? { ...customTheme?.variables, accent500: customTheme?.accent ?? customTheme?.variables.accent500 } : undefined);
    };
  }, [isCustomizing, customForm, customTheme, themeId]);

  const handleSaveCustomTheme = () => {
    const themePayload = {
      id: 'custom' as const,
      name: customForm.name.trim() || 'Custom',
      description: customForm.description.trim() || 'Your palette',
      accent: customForm.accent500,
      variables: {
        accent500: customForm.accent500,
        accent600: customForm.accent600,
        accent400: customForm.accent400,
        accent300: customForm.accent300,
        accent200: customForm.accent200,
        bg900: customForm.bg900,
        bg800: customForm.bg800,
        bg700: customForm.bg700,
        border700: customForm.border700,
      },
    };
    setCustomTheme(themePayload);
    setTheme('custom');
    setIsCustomizing(false);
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
              onClick={() => {
                setIsCustomizing(false);
                setIsThemeMenuOpen(prev => !prev);
              }}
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
              <div className="mt-3 max-h-80 overflow-y-auto space-y-2 bg-gray-900 border border-gray-700 rounded-lg p-3 shadow-lg scrollbar-thin scrollbar-track-gray-900 scrollbar-thumb-gray-700">
                {themes.map(theme => {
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
                {isCustomizing ? (
                  <div className="w-full rounded-md border border-dashed border-indigo-500/40 bg-gray-800/80 p-3 space-y-3">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        className="flex-1 rounded-md bg-gray-900 border border-gray-700 px-2 py-1 text-sm text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        placeholder="Theme name"
                        value={customForm.name}
                        onChange={(e) => handleCustomChange('name', e.target.value)}
                      />
                      <input
                        type="text"
                        className="flex-1 rounded-md bg-gray-900 border border-gray-700 px-2 py-1 text-sm text-gray-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        placeholder="Description"
                        value={customForm.description}
                        onChange={(e) => handleCustomChange('description', e.target.value)}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        ['Primary accent', 'accent500'],
                        ['Accent strong', 'accent600'],
                        ['Accent soft', 'accent400'],
                        ['Accent muted', 'accent300'],
                        ['Accent subtle', 'accent200'],
                        ['Main window bg', 'bg900'],
                        ['Panel bg', 'bg800'],
                        ['Card/button bg', 'bg700'],
                        ['Borders', 'border700'],
                      ].map(([label, key]) => (
                        <label key={key} className="flex items-center justify-between gap-2 rounded-md bg-gray-900 border border-gray-800 px-2 py-1 text-xs text-gray-300">
                          <span>{label}</span>
                          <input
                            type="color"
                            className="h-8 w-10 rounded border border-gray-700 bg-gray-800"
                            value={customForm[key as keyof typeof customForm]}
                            onChange={(e) => handleCustomChange(key as keyof typeof customForm, e.target.value)}
                          />
                        </label>
                      ))}
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => setIsCustomizing(false)}
                        className="px-3 py-2 rounded-md border border-gray-700 text-sm text-gray-300 hover:bg-gray-800"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handleSaveCustomTheme}
                        className="px-3 py-2 rounded-md bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-700"
                      >
                        Save &amp; Apply
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => setIsCustomizing(true)}
                    className="w-full px-3 py-2 rounded-md text-left border border-dashed border-gray-600 text-gray-300 hover:bg-gray-800 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-gray-600 text-xs font-bold text-gray-400">
                        +
                      </span>
                      <div className="flex-1">
                        <p className="text-sm font-semibold">Create custom theme</p>
                        <p className="text-xs text-gray-400">Design your own palette.</p>
                      </div>
                    </div>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
};
