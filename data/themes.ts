import { ThemeDefinition, ThemeId } from '../types';

export const THEMES: ThemeDefinition[] = [
    {
        id: 'midnight',
        name: 'Midnight',
        description: 'Original deep indigo accent palette.',
        accent: '#4f46e5',
    },
    {
        id: 'sunset',
        name: 'Sunset',
        description: 'Warm oranges inspired by twilight.',
        accent: '#f97316',
    },
    {
        id: 'emerald',
        name: 'Emerald',
        description: 'Vibrant greens with a calming glow.',
        accent: '#10b981',
    },
];

export const THEME_MAP: Record<ThemeId, ThemeDefinition> = THEMES.reduce((acc, theme) => {
    acc[theme.id] = theme;
    return acc;
}, {} as Record<ThemeId, ThemeDefinition>);

export const THEME_IDS: ThemeId[] = THEMES.map(theme => theme.id);
