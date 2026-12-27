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

export type FolderBadgeKind =
  | 'src'
  | 'components'
  | 'hooks'
  | 'utils'
  | 'features'
  | 'tests'
  | 'media'
  | 'styles'
  | 'docs'
  | 'data'
  | 'scripts'
  | 'tauri'
  | 'server'
  | 'config'
  | 'github'
  | 'mindforge'
  | 'node';

const MATERIAL_FOLDER_META: Record<string, { color: string; openColor?: string; badge?: FolderBadgeKind }> = {
  src: { color: '#66BB6A', badge: 'src' },
  appcontainer: { color: '#42A5F5', badge: 'src' },
  components: { color: '#26C6DA', badge: 'components' },
  ui: { color: '#26C6DA', badge: 'components' },
  hooks: { color: '#7E57C2', badge: 'hooks' },
  utils: { color: '#26A69A', badge: 'utils' },
  helpers: { color: '#26A69A', badge: 'utils' },
  lib: { color: '#26A69A', badge: 'utils' },
  features: { color: '#5C6BC0', badge: 'features' },
  tests: { color: '#66BB6A', badge: 'tests' },
  test: { color: '#66BB6A', badge: 'tests' },
  __tests__: { color: '#66BB6A', badge: 'tests' },
  spec: { color: '#66BB6A', badge: 'tests' },
  public: { color: '#26A69A', badge: 'media' },
  assets: { color: '#EC407A', badge: 'media' },
  images: { color: '#EC407A', badge: 'media' },
  img: { color: '#EC407A', badge: 'media' },
  media: { color: '#EC407A', badge: 'media' },
  styles: { color: '#29B6F6', badge: 'styles' },
  css: { color: '#29B6F6', badge: 'styles' },
  theme: { color: '#AB47BC', badge: 'styles' },
  themes: { color: '#AB47BC', badge: 'styles' },
  docs: { color: '#42A5F5', badge: 'docs' },
  doc: { color: '#42A5F5', badge: 'docs' },
  brain: { color: '#42A5F5', badge: 'docs' },
  data: { color: '#FFCA28', badge: 'data' },
  db: { color: '#FFCA28', badge: 'data' },
  database: { color: '#FFCA28', badge: 'data' },
  sql: { color: '#FFCA28', badge: 'data' },
  scripts: { color: '#FF7043', badge: 'scripts' },
  'src-tauri': { color: '#FF8F00', badge: 'tauri' },
  server: { color: '#43A047', badge: 'server' },
  api: { color: '#43A047', badge: 'server' },
  routes: { color: '#43A047', badge: 'server' },
  config: { color: '#78909C', badge: 'config' },
  '.config': { color: '#78909C', badge: 'config' },
  '.mindforge': { color: '#7C4DFF', badge: 'mindforge' },
  '.github': { color: '#546E7A', badge: 'github' },
  '.vscode': { color: '#1E88E5', badge: 'config' },
  node_modules: { color: '#8BC34A', badge: 'node' },
  casks: { color: '#EF5350' },
  dist: { color: '#FF7043' },
  build: { color: '#FF7043' },
  icons: { color: '#FFCA28', badge: 'media' },
  types: { color: '#29B6F6', badge: 'src' },
  state: { color: '#7E57C2', badge: 'hooks' },
  store: { color: '#7E57C2', badge: 'hooks' },
};

export function getFolderBadge(folderName: string): FolderBadgeKind | undefined {
  return MATERIAL_FOLDER_META[folderName.toLowerCase()]?.badge;
}

export function getFolderIconColor(
  folderName: string,
  theme: FileIconThemeId,
  fallback: string,
  muted: string
): string {
  if (theme === 'minimal') return muted;
  if (theme === 'vscode') return '#90A4AE';
  const meta = MATERIAL_FOLDER_META[folderName.toLowerCase()];
  if (theme === 'symbols') return meta?.color ?? '#90A4AE';
  return meta?.color ?? (fallback && fallback !== '#94A3B8' ? '#90A4AE' : '#90A4AE');
}
