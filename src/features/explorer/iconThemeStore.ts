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
  src: { color: '#6BA8C9', badge: 'src' },
  components: { color: '#68B09A' },
  hooks: { color: '#9D8EC9' },
  utils: { color: '#C9A86A' },
  features: { color: '#7D90C9' },
  tests: { color: '#C47D88' },
  test: { color: '#C47D88' },
  __tests__: { color: '#C47D88' },
  public: { color: '#BA85A2' },
  assets: { color: '#BA85A2' },
  images: { color: '#BA85A2' },
  styles: { color: '#6BA8C9' },
  css: { color: '#6BA8C9' },
  docs: { color: '#789EC4' },
  data: { color: '#64ACA5' },
  scripts: { color: '#C4946E' },
  'src-tauri': { color: '#C28A68' },
  server: { color: '#72AA84' },
  api: { color: '#72AA84' },
  routes: { color: '#72AA84' },
  config: { color: '#8A94A3' },
  '.mindforge': { color: '#B87C86' },
  '.github': { color: '#8A94A3' },
  brain: { color: '#A38CC4' },
  appcontainer: { color: '#6BA8C9' },
};

export function getFolderIconColor(
  folderName: string,
  theme: FileIconThemeId,
  fallback: string,
  muted: string
): string {
  if (theme === 'minimal') return muted;
  if (theme === 'vscode') return '#8A9BAE';
  if (theme === 'symbols') return MATERIAL_FOLDER_COLORS[folderName.toLowerCase()]?.color ?? muted;
  return MATERIAL_FOLDER_COLORS[folderName.toLowerCase()]?.color ?? muted;
}
