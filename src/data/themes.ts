/**
 * @file src/data/themes.ts
 * @description Single built-in Default Dark theme + Open VSX Marketplace theme resolver.
 * All additional color themes are installed on demand from the Open VSX Marketplace.
 */
import { AccentOverrides, ThemeKind, ThemePalette } from '../types';
import { getInstalledOpenVsxThemeById } from '../features/marketplace/openVsxThemes';

interface DefaultThemeDef {
  kind: ThemeKind;
  name: string;
  displayName: string;
  tagline: string;
  isLight: boolean;
  bg: [number, number, number];
  sidebar: [number, number, number];
  surface: [number, number, number];
  border: [number, number, number];
  text: [number, number, number];
  accent: [number, number, number];
  muted: [number, number, number];
  highlight: [number, number, number];
  syntaxString: [number, number, number];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function hexWithAlpha(hex: string, alpha: number): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

/** Single clean built-in default theme (all other themes come from Open VSX Marketplace). */
const DEFAULT_THEME: DefaultThemeDef = {
  kind: 'ayu',
  name: 'default',
  displayName: 'Default Dark',
  tagline: 'Built-in obsidian studio theme',
  isLight: false,
  bg: [13, 16, 23],
  sidebar: [9, 12, 18],
  surface: [19, 23, 33],
  border: [34, 41, 56],
  text: [226, 224, 216],
  accent: [245, 178, 86],
  muted: [122, 134, 154],
  highlight: [102, 194, 245],
  syntaxString: [170, 217, 116],
};

export const CORE_THEME_KINDS: ThemeKind[] = ['ayu'];
export const PACK_THEME_KINDS: ThemeKind[] = [];
export const ALL_THEME_KINDS: ThemeKind[] = ['ayu'];

export const PALETTE_SWATCHES: Array<{ hex: string; name: string }> = [
  { hex: '#2AA198', name: 'Solarized Cyan' },
  { hex: '#10B981', name: 'Emerald Green' },
  { hex: '#F59E0B', name: 'Warm Amber' },
  { hex: '#F97316', name: 'Sunset Coral' },
  { hex: '#F43F5E', name: 'Crimson Rose' },
  { hex: '#A855F7', name: 'Soft Violet' },
  { hex: '#38BDF8', name: 'Sky Blue' },
  { hex: '#3B82F6', name: 'Royal Blue' },
  { hex: '#FFFFFF', name: 'Pure White' },
  { hex: '#CBD5E1', name: 'Soft Silver' },
];

export function getThemeMetadata(_kind?: ThemeKind): {
  tagline: string;
  syntaxString: string;
} {
  return {
    tagline: DEFAULT_THEME.tagline,
    syntaxString: rgbToHex(...DEFAULT_THEME.syntaxString),
  };
}

export function getThemePalette(
  _kind?: ThemeKind,
  overrides?: AccentOverrides,
  customThemeId?: string | null
): ThemePalette {
  if (customThemeId) {
    const installed = getInstalledOpenVsxThemeById(customThemeId);
    if (installed) {
      const p = installed.palette;
      return {
        ...p,
        text: overrides?.text || p.text,
        accent: overrides?.accent || p.accent,
        highlight: overrides?.accent || p.highlight,
      };
    }
  }

  return {
    kind: DEFAULT_THEME.kind,
    name: DEFAULT_THEME.name,
    displayName: DEFAULT_THEME.displayName,
    isLight: DEFAULT_THEME.isLight,
    bg: rgbToHex(...DEFAULT_THEME.bg),
    text: overrides?.text || rgbToHex(...DEFAULT_THEME.text),
    accent: overrides?.accent || rgbToHex(...DEFAULT_THEME.accent),
    muted: rgbToHex(...DEFAULT_THEME.muted),
    highlight: overrides?.accent || rgbToHex(...DEFAULT_THEME.highlight),
    surface: rgbToHex(...DEFAULT_THEME.surface),
    border: rgbToHex(...DEFAULT_THEME.border),
    sidebarBg: rgbToHex(...DEFAULT_THEME.sidebar),
  };
}

export function parseThemeKind(input: string): ThemeKind | null {
  const norm = input.trim().toLowerCase();
  if (!norm) return null;
  return 'ayu';
}
