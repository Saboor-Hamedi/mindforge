/**
 * @file src/features/explorer/iconThemeStore.ts
 * @description VS Code-style File & Folder Icon Theme resolver for ExplorerSidebar.
 * Supports `material` (Material Icon Theme), `vscode` (Classic VS Code), `symbols`, and `minimal`.
 */
import { getAppConfigString, setAppConfig } from '../../utils/appConfigStore';

export type FileIconThemeId = 'material' | 'vscode' | 'symbols' | 'minimal';

export const FILE_ICON_THEMES: Array<{ id: FileIconThemeId; label: string; description: string }> = [
  { id: 'material', label: 'Material Icon Theme', description: 'Vibrant semantic folder & file colors (VS Code Material style)' },
  { id: 'vscode', label: 'VS Code Classic', description: 'Classic blue folders with language-colored file icons' },
  { id: 'symbols', label: 'Symbols', description: 'Crisp minimalist glyphs & muted accents' },
  { id: 'minimal', label: 'Minimal Monochrome', description: 'Distraction-free monochrome folders and files' },
];

const ICON_THEME_KEY = 'mf_icon_theme_v1';

export function getActiveIconTheme(): FileIconThemeId {
  const saved = getAppConfigString(ICON_THEME_KEY);
  if (saved === 'material' || saved === 'vscode' || saved === 'symbols' || saved === 'minimal') {
    return saved;
  }
  return 'material';
}

export function setActiveIconTheme(theme: FileIconThemeId): void {
  setAppConfig(ICON_THEME_KEY, theme);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mindforge:icon-theme-changed', { detail: theme }));
  }
}

export function detectIconThemeFromExtension(extIdOrName: string): FileIconThemeId {
  const low = extIdOrName.toLowerCase();
  if (low.includes('material')) return 'material';
  if (low.includes('symbol')) return 'symbols';
  if (low.includes('minimal') || low.includes('charmed') || low.includes('helium')) return 'minimal';
  return 'vscode';
}

const MATERIAL_FOLDER_COLORS: Record<string, { color: string; badge?: string }> = {
  src: { color: '#38BDF8', badge: 'src' },
  components: { color: '#34D399' },
  hooks: { color: '#A78BFA' },
  utils: { color: '#FBBF24' },
  features: { color: '#818CF8' },
  tests: { color: '#FB7185' },
  test: { color: '#FB7185' },
  __tests__: { color: '#FB7185' },
  public: { color: '#F472B6' },
  assets: { color: '#F472B6' },
  images: { color: '#F472B6' },
  styles: { color: '#38BDF8' },
  css: { color: '#38BDF8' },
  docs: { color: '#60A5FA' },
  data: { color: '#2DD4BF' },
  scripts: { color: '#FB923C' },
  'src-tauri': { color: '#F97316' },
  server: { color: '#22C55E' },
  api: { color: '#22C55E' },
  routes: { color: '#22C55E' },
  config: { color: '#94A3B8' },
  '.mindforge': { color: '#F43F5E' },
  '.github': { color: '#94A3B8' },
  brain: { color: '#C084FC' },
  appcontainer: { color: '#38BDF8' },
};

export function getFolderIconColor(
  folderName: string,
  theme: FileIconThemeId,
  fallback: string,
  muted: string
): string {
  if (theme === 'minimal') return muted;
  if (theme === 'vscode') return '#60A5FA';
  if (theme === 'symbols') return MATERIAL_FOLDER_COLORS[folderName.toLowerCase()]?.color ?? muted;
  return MATERIAL_FOLDER_COLORS[folderName.toLowerCase()]?.color ?? fallback;
}
