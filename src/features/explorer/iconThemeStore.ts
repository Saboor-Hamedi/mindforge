/**
 * @file src/features/explorer/iconThemeStore.ts
 * @description VS Code-style File & Folder Icon Theme resolver for ExplorerSidebar and EditorTabBar.
 * Supports built-in icon themes (`material`, `vscode`, `seti`, `catppuccin`, `symbols`, `minimal`)
 * PLUS any installed Open VSX file icon theme extension (`ext:<extensionId>`), with persistent
 * history so uninstalling an active icon theme reverts to the previous icon theme.
 */
import { getAppConfig, getAppConfigString, setAppConfig } from '../../utils/appConfigStore';

export type BuiltinIconThemeId = 'material' | 'vscode' | 'seti' | 'catppuccin' | 'symbols' | 'minimal';
export type FileIconThemeId = BuiltinIconThemeId | (string & {});

export interface FileIconThemeEntry {
  id: FileIconThemeId;
  label: string;
  description: string;
  baseStyle: BuiltinIconThemeId;
  group: 'Built-in' | 'Installed Extensions';
  extensionId?: string;
  publisher?: string;
}

export const FILE_ICON_THEMES: FileIconThemeEntry[] = [
  {
    id: 'material',
    label: 'Material Icon Theme',
    description: 'Vibrant semantic folder & file colors (VS Code Material style)',
    baseStyle: 'material',
    group: 'Built-in',
  },
  {
    id: 'vscode',
    label: 'VS Code Classic',
    description: 'Classic slate-blue folders with language-colored file icons',
    baseStyle: 'vscode',
    group: 'Built-in',
  },
  {
    id: 'seti',
    label: 'Seti (Visual Studio Code)',
    description: 'Subtle folders with crisp Seti file-type glyphs',
    baseStyle: 'seti',
    group: 'Built-in',
  },
  {
    id: 'catppuccin',
    label: 'Catppuccin Mocha Icons',
    description: 'Soft pastel Mocha folder palette & soothing accents',
    baseStyle: 'catppuccin',
    group: 'Built-in',
  },
  {
    id: 'symbols',
    label: 'Symbols',
    description: 'Crisp minimalist outline folders & muted accents',
    baseStyle: 'symbols',
    group: 'Built-in',
  },
  {
    id: 'minimal',
    label: 'Minimal Monochrome',
    description: 'Distraction-free monochrome folders and files',
    baseStyle: 'minimal',
    group: 'Built-in',
  },
];

const BUILTIN_IDS = new Set<string>(FILE_ICON_THEMES.map((t) => t.id));
const ICON_THEME_KEY = 'mf_icon_theme_v1';
const ICON_THEME_HISTORY_KEY = 'mf_icon_theme_history_v1';
const EXT_STORAGE_KEY = 'mindforge_openvsx_extensions_v1';
const MAX_HISTORY = 20;

interface StoredExtensionLite {
  id: string;
  namespace?: string;
  name?: string;
  displayName?: string;
  description?: string;
  kind?: 'extension' | 'icon-theme';
}

function readInstalledIconExtensions(): StoredExtensionLite[] {
  const parsed = getAppConfig<unknown>(EXT_STORAGE_KEY, []);
  if (!Array.isArray(parsed)) return [];
  return (parsed as StoredExtensionLite[]).filter(
    (e) =>
      e &&
      typeof e.id === 'string' &&
      (e.kind === 'icon-theme' || /icon/i.test(`${e.name ?? ''} ${e.displayName ?? ''}`))
  );
}

export function makeExtensionIconThemeId(extensionId: string): FileIconThemeId {
  return `ext:${extensionId}`;
}

export function isExtensionIconThemeId(id: string): boolean {
  return id.startsWith('ext:');
}

export function getExtensionIdFromIconThemeId(id: string): string | null {
  return id.startsWith('ext:') ? id.slice(4) : null;
}

export function getInstalledIconThemeEntries(): FileIconThemeEntry[] {
  return readInstalledIconExtensions().map((ext) => {
    const label = ext.displayName || ext.name || ext.id;
    const baseStyle = detectIconThemeFromExtension(`${ext.id} ${label}`);
    return {
      id: makeExtensionIconThemeId(ext.id),
      label,
      description: ext.namespace ? `${ext.namespace} · File Icon Theme` : (ext.description || 'Installed file icon theme'),
      baseStyle,
      group: 'Installed Extensions' as const,
      extensionId: ext.id,
      publisher: ext.namespace,
    };
  });
}

export function getAllIconThemes(): FileIconThemeEntry[] {
  return [...FILE_ICON_THEMES, ...getInstalledIconThemeEntries()];
}

export function resolveIconStyle(theme: FileIconThemeId): BuiltinIconThemeId {
  if (BUILTIN_IDS.has(theme)) return theme as BuiltinIconThemeId;
  return detectIconThemeFromExtension(theme);
}

function readIconHistory(): string[] {
  const parsed = getAppConfig<unknown>(ICON_THEME_HISTORY_KEY, []);
  return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];
}

function pushIconHistory(prevId: string): void {
  if (!prevId) return;
  const current = readIconHistory().filter((id) => id !== prevId);
  const next = [prevId, ...current].slice(0, MAX_HISTORY);
  setAppConfig(ICON_THEME_HISTORY_KEY, next);
}

export function getActiveIconTheme(): FileIconThemeId {
  const saved = getAppConfigString(ICON_THEME_KEY);
  if (!saved) return 'material';
  if (BUILTIN_IDS.has(saved)) return saved as BuiltinIconThemeId;
  if (isExtensionIconThemeId(saved)) {
    const extId = getExtensionIdFromIconThemeId(saved);
    const stillInstalled = readInstalledIconExtensions().some((e) => e.id === extId);
    if (stillInstalled) return saved;
  }
  return 'material';
}

export function setActiveIconTheme(
  theme: FileIconThemeId,
  options?: { recordHistory?: boolean }
): void {
  const current = getActiveIconTheme();
  if (options?.recordHistory && current !== theme) {
    pushIconHistory(current);
  }
  setAppConfig(ICON_THEME_KEY, theme);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mindforge:icon-theme-changed', { detail: theme }));
  }
}

/**
 * Restores the user's previous still-available icon theme after uninstalling an icon theme extension.
 * Falls back to `material` if no previous icon theme is available.
 */
export function restorePreviousIconThemeAfterUninstall(removedExtensionId: string): FileIconThemeId {
  const removedThemeId = makeExtensionIconThemeId(removedExtensionId);
  const installedIds = new Set(
    readInstalledIconExtensions()
      .filter((e) => e.id !== removedExtensionId)
      .map((e) => makeExtensionIconThemeId(e.id))
  );

  const history = readIconHistory();
  for (const candidate of history) {
    if (candidate === removedThemeId) continue;
    if (BUILTIN_IDS.has(candidate) || installedIds.has(candidate)) {
      setActiveIconTheme(candidate, { recordHistory: false });
      setAppConfig(
        ICON_THEME_HISTORY_KEY,
        history.filter((id) => id !== removedThemeId)
      );
      return candidate;
    }
  }

  setAppConfig(
    ICON_THEME_HISTORY_KEY,
    history.filter((id) => id !== removedThemeId)
  );
  setActiveIconTheme('material', { recordHistory: false });
  return 'material';
}

export function detectIconThemeFromExtension(extIdOrName: string): BuiltinIconThemeId {
  const low = extIdOrName.toLowerCase();
  if (low.includes('seti') || low.includes('city')) return 'seti';
  if (low.includes('catppuccin') || low.includes('mocha') || low.includes('macchiato') || low.includes('frappe')) return 'catppuccin';
  if (low.includes('material') || low.includes('bearded') || low.includes('aura') || low.includes('tokyo')) return 'material';
  if (low.includes('symbol') || low.includes('fluent') || low.includes('codicon')) return 'symbols';
  if (low.includes('minimal') || low.includes('charmed') || low.includes('helium') || low.includes('mono')) return 'minimal';
  return 'vscode';
}

export function getIconThemeLabel(id: FileIconThemeId): string {
  const match = getAllIconThemes().find((t) => t.id === id);
  return match?.label ?? 'Material Icon Theme';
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

const CATPPUCCIN_FOLDER_COLORS: Record<string, string> = {
  src: '#A6E3A1',
  appcontainer: '#89B4FA',
  components: '#94E2D5',
  ui: '#94E2D5',
  hooks: '#CBA6F7',
  utils: '#89DCEB',
  helpers: '#89DCEB',
  lib: '#89DCEB',
  features: '#B4BEFE',
  tests: '#A6E3A1',
  test: '#A6E3A1',
  __tests__: '#A6E3A1',
  spec: '#A6E3A1',
  public: '#74C7EC',
  assets: '#F5C2E7',
  images: '#F5C2E7',
  img: '#F5C2E7',
  media: '#F5C2E7',
  styles: '#89B4FA',
  css: '#89B4FA',
  theme: '#CBA6F7',
  themes: '#CBA6F7',
  docs: '#89B4FA',
  doc: '#89B4FA',
  brain: '#89B4FA',
  data: '#F9E2AF',
  db: '#F9E2AF',
  database: '#F9E2AF',
  sql: '#F9E2AF',
  scripts: '#FAB387',
  'src-tauri': '#F9E2AF',
  server: '#A6E3A1',
  api: '#A6E3A1',
  routes: '#A6E3A1',
  config: '#A6ADC8',
  '.config': '#A6ADC8',
  '.mindforge': '#CBA6F7',
  '.github': '#9399B2',
  '.vscode': '#89B4FA',
  node_modules: '#A6E3A1',
  dist: '#FAB387',
  build: '#FAB387',
  icons: '#F9E2AF',
  types: '#74C7EC',
  state: '#CBA6F7',
  store: '#CBA6F7',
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
  const style = resolveIconStyle(theme);
  if (style === 'minimal') return muted;
  if (style === 'seti') return '#8E9AA4';
  if (style === 'vscode') return '#90A4AE';
  if (style === 'catppuccin') {
    return CATPPUCCIN_FOLDER_COLORS[folderName.toLowerCase()] ?? '#B4BEFE';
  }
  const meta = MATERIAL_FOLDER_META[folderName.toLowerCase()];
  if (style === 'symbols') return meta?.color ?? '#90A4AE';
  return meta?.color ?? (fallback && fallback !== '#94A3B8' ? '#90A4AE' : '#90A4AE');
}
