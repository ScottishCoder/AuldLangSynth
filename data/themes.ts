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
    {
        id: 'ocean',
        name: 'Ocean',
        description: 'Cool blues with a crisp marine edge.',
        accent: '#0ea5e9',
    },
    {
        id: 'rose',
        name: 'Rose',
        description: 'Soft pinks with confident highlights.',
        accent: '#ec4899',
    },
    {
        id: 'slate',
        name: 'Slate',
        description: 'Neutral grays with a balanced accent.',
        accent: '#94a3b8',
    },
    {
        id: 'amber',
        name: 'Amber',
        description: 'Bright amber accents for energy.',
        accent: '#f59e0b',
    },
    {
        id: 'violet',
        name: 'Violet',
        description: 'Bold purples tuned for contrast.',
        accent: '#8b5cf6',
    },
    {
        id: 'teal',
        name: 'Teal',
        description: 'Calming teals with a modern pop.',
        accent: '#14b8a6',
    },
    {
        id: 'mono',
        name: 'Monochrome',
        description: 'Greyscale with subtle chrome highlights.',
        accent: '#9ca3af',
    },
];

export const THEME_MAP: Record<ThemeId, ThemeDefinition> = THEMES.reduce((acc, theme) => {
    acc[theme.id] = theme;
    return acc;
}, {} as Record<ThemeId, ThemeDefinition>);

export const THEME_IDS: ThemeId[] = THEMES.map(theme => theme.id);
