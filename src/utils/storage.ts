import {
  AiMessage,
  AppSettings,
  DailyActivity,
  DatabaseConnection,
  OpenTab,
  ScanResult,
  WorkspaceNode,
} from '../types';
import { SEED_WORKSPACE } from '../data/seedWorkspace';
import { DEFAULT_INSTALLED_PLUGINS, normalizePluginId } from '../data/plugins';
import { deduplicateWorkspaceNodes, getAllFilesWithPaths } from './workspace';
import {
  DEFAULT_KEYBINDINGS,
  importVsCodeKeybindingsJson,
  importVsCodeSettingsJson,
  serializeKeybindingsToVsCodeJson,
  serializeSettingsToVsCodeJson,
} from './vscodeImport';
import { DEFAULT_EXCLUDE_PATTERNS, isInternalIdePath } from './excludeFilter';
import { isViewTab } from './viewTabs';
import {
  getAppConfig,
  getAppConfigString,
  getKeybindingsJsonRaw,
  getSettingsJsonRaw,
  persistAppConfigNow,
  removeAppConfig,
  setAppConfig,
  setKeybindingsJsonRaw,
  setSettingsJsonRaw,
} from './appConfigStore';
import { writeStandaloneInitLua, writeWorkspaceStorage } from './workspaceStorage';
import { normalizeRelWorkspacePath, normalizeWorkspaceRootKey } from './workspacePath';

export function getCurrentWindowId(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const win = params.get('window')?.trim();
  return win ? win.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) : null;
}

export function createNewWindowUrl(winId?: string): string {
  const id = winId || `win_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  if (typeof window === 'undefined') return `?window=${id}`;
  const url = new URL(window.location.href);
  url.searchParams.set('window', id);
  url.searchParams.set('fresh', '1');
  return url.toString();
}

function scopedKey(base: string): string {
  const winId = getCurrentWindowId();
  return winId ? `${base}__${winId}` : base;
}

const KEYS = {
  initLua: 'mindforge_init_lua_v1',
  settings: 'mindforge_ide_settings_v2',
  tabs: 'mindforge_ide_tabs_v3',
  activeFileId: 'mindforge_ide_active_file_v3',
  activity: 'mindforge_ide_activity_v2',
  scans: 'mindforge_ide_scans_v2',
  cmdHistory: 'mindforge_ide_cmd_history_v2',
  aiMessages: 'mindforge_ide_ai_messages_v2',
};

export const DEFAULT_SETTINGS: AppSettings = {
  themeKind: 'ayu',
  customThemeId: null,
  selectionBackground: null,
  accentOverrides: {
    accent: '#F43F5E',
    text: null,
  },
  opacity: 1,
  blurEffect: 'none',
  fontFamily: 'JetBrains Mono',
  fontSize: 14,
  zoomLevel: 1,
  tabSize: 4,
  wordWrap: false,
  relativeLineNumbers: false,
  highlightActiveLine: true,
  dimInactiveLines: false,
  wikilinksInComments: true,
  inlineMode: true,
  showLineNumbers: true,
  showCmdHud: true,
  showTitlebar: true,
  showTabs: true,
  sidebarOpen: true,
  sidebarWidth: 228,
  sidebarFontSize: 12,
  zenMode: false,
  caretKind: 'beam',
  caretAnimations: false,
  caretBlink: true,
  soundProfile: 'off',
  leaderKey: ' ',
  sqlDialect: 'postgresql',
  sqlAutoLimit: 250,
  sqlFormatUppercase: true,
  autoSave: true,
  databaseConnections: [
    {
      id: 'db_pg_local',
      name: 'PostgreSQL Primary',
      dialect: 'postgresql',
      host: 'localhost',
      port: 5432,
      database: 'mindforge_dev',
      username: 'postgres',
      password: '',
      sslMode: 'prefer',
      poolSize: 10,
      timeoutMs: 8000,
      readOnly: false,
      lastStatus: 'connected',
      lastLatencyMs: 4,
      serverBanner: 'PostgreSQL 16.4 (Embedded IDE Engine)',
    },
    {
      id: 'db_mariadb_main',
      name: 'MariaDB Analytics',
      dialect: 'mariadb',
      host: '127.0.0.1',
      port: 3306,
      database: 'analytics_db',
      username: 'root',
      password: '',
      sslMode: 'prefer',
      poolSize: 8,
      timeoutMs: 8000,
      readOnly: false,
      lastStatus: 'idle',
      lastLatencyMs: null,
      serverBanner: 'MariaDB 11.4.2 LTS (Embedded IDE Engine)',
    },
    {
      id: 'db_mysql_app',
      name: 'MySQL App Store',
      dialect: 'mysql',
      host: '127.0.0.1',
      port: 3306,
      database: 'app_production',
      username: 'root',
      password: '',
      sslMode: 'prefer',
      poolSize: 8,
      timeoutMs: 8000,
      readOnly: false,
      lastStatus: 'idle',
      lastLatencyMs: null,
      serverBanner: 'MySQL 8.4.0 LTS (Embedded IDE Engine)',
    },
    {
      id: 'db_sqlite_local',
      name: 'SQLite Workspace',
      dialect: 'sqlite',
      host: 'local',
      port: 0,
      database: 'workspace.db',
      username: '',
      password: '',
      sslMode: 'disable',
      filePath: './data/workspace.db',
      poolSize: 1,
      timeoutMs: 5000,
      readOnly: false,
      lastStatus: 'connected',
      lastLatencyMs: 1,
      serverBanner: 'SQLite 3.46.0 (Embedded IDE Engine)',
    },
  ] as DatabaseConnection[],
  activeDatabaseId: 'db_pg_local',
  excludePatterns: DEFAULT_EXCLUDE_PATTERNS,
  respectGitignore: true,
  keybindings: DEFAULT_KEYBINDINGS,
  installedPlugins: DEFAULT_INSTALLED_PLUGINS,
  disabledPlugins: [],
  lunaline: {
    enabled: true,
    style: 'minimal',
    colorMode: 'dynamic',
    showMode: true,
    showFileInfo: true,
    showWordCount: true,
    showCharCount: true,
    showReadingTime: true,
    showCursorPos: true,
    showProgress: true,
    showEncoding: true,
    showAiButton: true,
  },
};

function safeRead<T>(key: string, fallback: T): T {
  return getAppConfig<T>(key, fallback);
}

function safeWrite(key: string, value: unknown): void {
  setAppConfig(key, value);
}

function createFreshWindowWorkspace(): WorkspaceNode[] {
  // Keep only hidden .mindforge Neovim config nodes; no hardcoded demo files.
  return SEED_WORKSPACE.filter(
    (n) => n.id === 'dir_mindforge' || n.id === 'file_init_lua'
  );
}

function sanitizeLoadedWorkspace(nodes: WorkspaceNode[]): WorkspaceNode[] {
  return deduplicateWorkspaceNodes(
    nodes
      .filter((n) => n.id !== 'file_settings_json' && n.id !== 'file_default_settings_json')
      .map((n) =>
        n.kind === 'file' && typeof n.content === 'string' && n.content.includes('\r')
          ? { ...n, content: n.content.replace(/\r\n?/g, '\n') }
          : n
      )
  );
}

export function loadWorkspace(): WorkspaceNode[] {
  const savedInitLua = getAppConfigString(KEYS.initLua);
  const base =
    getCurrentWindowId() || loadWorkspaceRootPath()
      ? createFreshWindowWorkspace()
      : SEED_WORKSPACE;
  const patched = savedInitLua
    ? base.map((n) => (n.id === 'file_init_lua' ? { ...n, content: savedInitLua } : n))
    : base;
  return sanitizeLoadedWorkspace(patched);
}

const WORKSPACE_ROOT_BASE_KEY = 'mindforge_workspace_root_v1';
const RECENT_PROJECTS_KEY = 'mindforge_recent_projects_v1';

export function loadRecentProjects(): string[] {
  try {
    const raw = getAppConfig<unknown>(RECENT_PROJECTS_KEY, []);
    if (!Array.isArray(raw)) return [];
    return raw.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).slice(0, 12);
  } catch {
    return [];
  }
}

export function recordRecentProject(rootPath: string): string[] {
  const clean = rootPath.trim();
  if (!clean) return loadRecentProjects();
  const norm = clean.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const next = [
    clean,
    ...loadRecentProjects().filter(
      (p) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() !== norm
    ),
  ].slice(0, 12);
  setAppConfig(RECENT_PROJECTS_KEY, next);
  return next;
}

export function removeRecentProject(rootPath: string): string[] {
  const norm = rootPath.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const next = loadRecentProjects().filter(
    (p) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() !== norm
  );
  setAppConfig(RECENT_PROJECTS_KEY, next);
  removeAppConfig(sessionKeyForRoot(rootPath));
  persistAppConfigNow();
  return next;
}

export function loadWorkspaceRootPath(): string | null {
  const scoped = getAppConfigString(scopedKey(WORKSPACE_ROOT_BASE_KEY));
  if (scoped) return scoped;
  // Unless this is an explicit `?fresh=1` new empty window, fall back to the main saved project
  // (or most recent project) so reloading never drops the workspace from Explorer.
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('fresh') === '1') return null;
  }
  return getAppConfigString(WORKSPACE_ROOT_BASE_KEY) ?? loadRecentProjects()[0] ?? null;
}

export function saveWorkspaceRootPath(rootPath: string | null): void {
  const winId = getCurrentWindowId();
  const key = scopedKey(WORKSPACE_ROOT_BASE_KEY);
  if (rootPath) {
    setAppConfig(key, rootPath);
    recordRecentProject(rootPath);
    // Always keep the main/default key synced to the most recently opened project so
    // closing a new window and restarting the app reopens the latest project, not the old one.
    if (winId) {
      setAppConfig(WORKSPACE_ROOT_BASE_KEY, rootPath);
    }
  } else {
    removeAppConfig(key);
    if (!winId) {
      removeAppConfig(WORKSPACE_ROOT_BASE_KEY);
    }
  }
  persistAppConfigNow();
}

export interface WorkspaceSessionTabs {
  openTabPaths: string[];
  activeTabPath: string | null;
  splitTabPath: string | null;
  cursors: Record<string, number>;
}

function sessionKeyForRoot(rootPath: string): string {
  const norm = normalizeWorkspaceRootKey(rootPath);
  return scopedKey(`mindforge_session_tabs_v1:${norm}`);
}

export function loadWorkspaceSessionTabs(rootPath: string): WorkspaceSessionTabs | null {
  try {
    const raw = getAppConfigString(sessionKeyForRoot(rootPath));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WorkspaceSessionTabs>;
    if (!Array.isArray(parsed.openTabPaths)) return null;
    return {
      openTabPaths: parsed.openTabPaths
        .filter((p): p is string => typeof p === 'string')
        .map((p) => normalizeRelWorkspacePath(p))
        .filter(Boolean)
        .slice(0, 60),
      activeTabPath:
        typeof parsed.activeTabPath === 'string'
          ? normalizeRelWorkspacePath(parsed.activeTabPath) || null
          : null,
      splitTabPath:
        typeof parsed.splitTabPath === 'string'
          ? normalizeRelWorkspacePath(parsed.splitTabPath) || null
          : null,
      cursors:
        parsed.cursors && typeof parsed.cursors === 'object'
          ? Object.fromEntries(
              Object.entries(parsed.cursors)
                .filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]))
                .map(([k, v]) => [normalizeRelWorkspacePath(k), v] as const)
                .filter(([k]) => Boolean(k))
                .slice(0, 60)
            )
          : {},
    };
  } catch {
    return null;
  }
}

export function saveWorkspaceSessionTabs(rootPath: string, session: WorkspaceSessionTabs): void {
  if (!rootPath) return;
  try {
    const normalizedSession: WorkspaceSessionTabs = {
      openTabPaths: session.openTabPaths
        .map((p) => normalizeRelWorkspacePath(p))
        .filter(Boolean)
        .slice(0, 60),
      activeTabPath: session.activeTabPath
        ? normalizeRelWorkspacePath(session.activeTabPath) || null
        : null,
      splitTabPath: session.splitTabPath
        ? normalizeRelWorkspacePath(session.splitTabPath) || null
        : null,
      cursors: Object.fromEntries(
        Object.entries(session.cursors)
          .filter((entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1]))
          .map(([k, v]) => [normalizeRelWorkspacePath(k), v] as const)
          .filter(([k]) => Boolean(k))
          .slice(0, 60)
      ),
    };
    // Mirror to isolated `~/.mindforge/workspaceStorage/<hash>/state.json` in Tauri desktop
    void writeWorkspaceStorage(rootPath, { rootPath, ...normalizedSession });
    setAppConfig(sessionKeyForRoot(rootPath), JSON.stringify(normalizedSession));
  } catch {
    // ignore quota errors
  }
}

let lastSavedInitLuaContent: string | null = null;

export function saveWorkspace(nodes: WorkspaceNode[]): void {
  // Never store project files inside app_config.json — project files live directly on disk.
  // Only persist the user's compact `.mindforge/init.lua` config string (and mirror to `~/.mindforge/init.lua`).
  const initLua = nodes.find((n) => n.id === 'file_init_lua');
  if (initLua && typeof initLua.content === 'string' && initLua.content !== lastSavedInitLuaContent) {
    lastSavedInitLuaContent = initLua.content;
    safeWrite(KEYS.initLua, initLua.content);
    void writeStandaloneInitLua(initLua.content);
  }
}

export function loadSettings(): AppSettings {
  let base: AppSettings = { ...DEFAULT_SETTINGS };

  // Primary source: clean VS Code-compatible ~/.mindforge/appData/settings.json
  const rawSettings = getSettingsJsonRaw();
  const runtimeExtras = safeRead<{
    installedPlugins?: string[];
    disabledPlugins?: string[];
    databaseConnections?: DatabaseConnection[];
    activeDatabaseId?: string | null;
  } | null>('mindforge_runtime_plugins_db_v1', null);

  if (rawSettings) {
    const imported = importVsCodeSettingsJson(rawSettings, DEFAULT_SETTINGS);
    if (imported.ok) {
      const installed = new Set(runtimeExtras?.installedPlugins ?? DEFAULT_SETTINGS.installedPlugins);
      const disabled = new Set(runtimeExtras?.disabledPlugins ?? DEFAULT_SETTINGS.disabledPlugins);
      for (const add of imported.pluginAdditions) {
        installed.add(add);
        disabled.delete(add);
      }
      for (const dis of imported.pluginDisables) {
        disabled.add(dis);
      }
      base = {
        ...DEFAULT_SETTINGS,
        ...imported.patch,
        installedPlugins: Array.from(installed),
        disabledPlugins: Array.from(disabled),
        databaseConnections:
          runtimeExtras?.databaseConnections ?? DEFAULT_SETTINGS.databaseConnections,
        activeDatabaseId:
          runtimeExtras?.activeDatabaseId !== undefined
            ? runtimeExtras.activeDatabaseId
            : DEFAULT_SETTINGS.activeDatabaseId,
        accentOverrides: {
          ...DEFAULT_SETTINGS.accentOverrides,
          ...(imported.patch.accentOverrides ?? {}),
        },
        lunaline: {
          ...DEFAULT_SETTINGS.lunaline,
          ...(imported.patch.lunaline ?? {}),
        },
      };
    }
  } else {
    const stored = safeRead<Partial<AppSettings> | null>(KEYS.settings, null);
    if (stored) {
      base = {
        ...DEFAULT_SETTINGS,
        ...stored,
        accentOverrides: {
          ...DEFAULT_SETTINGS.accentOverrides,
          ...(stored.accentOverrides ?? {}),
        },
        lunaline: {
          ...DEFAULT_SETTINGS.lunaline,
          ...(stored.lunaline ?? {}),
        },
      };
    }
  }

  // Dedicated VS Code-compatible ~/.mindforge/appData/keybindings.json
  const rawKb = getKeybindingsJsonRaw();
  if (rawKb) {
    const kbRes = importVsCodeKeybindingsJson(rawKb, DEFAULT_KEYBINDINGS);
    if (kbRes.ok) {
      base = { ...base, keybindings: kbRes.nextKeybindings };
    }
  }

  return {
    ...base,
    zoomLevel:
      typeof base.zoomLevel === 'number' && base.zoomLevel >= 0.7 && base.zoomLevel <= 2.0
        ? base.zoomLevel
        : 1,
    sidebarFontSize:
      typeof base.sidebarFontSize === 'number' && Number.isFinite(base.sidebarFontSize)
        ? Math.max(10, Math.min(20, Math.round(base.sidebarFontSize)))
        : 12,
    sqlDialect:
      base.sqlDialect === 'postgresql' ||
      base.sqlDialect === 'mariadb' ||
      base.sqlDialect === 'mysql' ||
      base.sqlDialect === 'sqlite'
        ? base.sqlDialect
        : 'postgresql',
    sqlAutoLimit:
      typeof base.sqlAutoLimit === 'number' && base.sqlAutoLimit >= 10 && base.sqlAutoLimit <= 10000
        ? base.sqlAutoLimit
        : DEFAULT_SETTINGS.sqlAutoLimit,
    sqlFormatUppercase:
      typeof base.sqlFormatUppercase === 'boolean'
        ? base.sqlFormatUppercase
        : DEFAULT_SETTINGS.sqlFormatUppercase,
    databaseConnections:
      Array.isArray(base.databaseConnections) && base.databaseConnections.length > 0
        ? base.databaseConnections
        : DEFAULT_SETTINGS.databaseConnections,
    activeDatabaseId:
      typeof base.activeDatabaseId === 'string' || base.activeDatabaseId === null
        ? base.activeDatabaseId
        : DEFAULT_SETTINGS.activeDatabaseId,
    excludePatterns: Array.isArray(base.excludePatterns)
      ? base.excludePatterns.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : DEFAULT_EXCLUDE_PATTERNS,
    respectGitignore: typeof base.respectGitignore === 'boolean' ? base.respectGitignore : true,
    keybindings:
      Array.isArray(base.keybindings) && base.keybindings.length > 0
        ? DEFAULT_KEYBINDINGS.map((def) => {
            const match = base.keybindings.find((k) => k.id === def.id);
            return match ? { ...def, keys: match.keys } : def;
          })
        : DEFAULT_KEYBINDINGS,
    installedPlugins: Array.isArray(base.installedPlugins)
      ? Array.from(new Set(base.installedPlugins.map(normalizePluginId)))
      : DEFAULT_INSTALLED_PLUGINS,
    disabledPlugins: Array.isArray(base.disabledPlugins)
      ? Array.from(new Set(base.disabledPlugins.map(normalizePluginId)))
      : [],
  };
}

export function saveSettings(settings: AppSettings): void {
  setSettingsJsonRaw(serializeSettingsToVsCodeJson(settings));
  setKeybindingsJsonRaw(serializeKeybindingsToVsCodeJson(settings.keybindings));
  safeWrite('mindforge_runtime_plugins_db_v1', {
    installedPlugins: settings.installedPlugins,
    disabledPlugins: settings.disabledPlugins,
    databaseConnections: settings.databaseConnections,
    activeDatabaseId: settings.activeDatabaseId,
  });
}

export function loadTabs(nodes: WorkspaceNode[]): OpenTab[] {
  const files = getAllFilesWithPaths(nodes);
  const byId = new Map(files.map((f) => [f.id, f]));
  const hasProject = Boolean(loadWorkspaceRootPath());
  const stored = safeRead<OpenTab[] | null>(scopedKey(KEYS.tabs), null);
  if (Array.isArray(stored)) {
    const seen = new Set<string>();
    const deduped: OpenTab[] = [];
    for (const t of stored) {
      if (!byId.has(t.fileId) || seen.has(t.fileId)) continue;
      const f = byId.get(t.fileId)!;
      if (!hasProject && (f.id === 'file_init_lua' || isInternalIdePath(f.path))) continue;
      seen.add(t.fileId);
      deduped.push({ fileId: f.id, title: f.name, path: f.path, isDirty: false });
    }
    return deduped;
  }
  if (getCurrentWindowId()) {
    const starter = files.find((f) => f.name === 'main.py');
    return starter ? [{ fileId: starter.id, title: starter.name, path: starter.path, isDirty: false }] : [];
  }
  // Open only real project source files on first load (never internal init.lua or IDE docs)
  const defaults = ['file_workspace_tsx', 'file_python_indexer', 'file_sql_analytics']
    .map((id) => byId.get(id))
    .filter((f): f is NonNullable<typeof f> => Boolean(f));
  return defaults.map((f) => ({ fileId: f.id, title: f.name, path: f.path, isDirty: false }));
}

export function saveTabs(tabs: OpenTab[]): void {
  const seen = new Set<string>();
  const unique = tabs.filter((t) => {
    if (isViewTab(t) || seen.has(t.fileId)) return false;
    seen.add(t.fileId);
    return true;
  });
  safeWrite(scopedKey(KEYS.tabs), unique);
}

export function loadActiveFileId(tabs: OpenTab[]): string | null {
  const stored = safeRead<string | null>(scopedKey(KEYS.activeFileId), undefined as unknown as null);
  if (stored === null) return null;
  if (typeof stored === 'string' && tabs.some((t) => !isViewTab(t) && t.fileId === stored)) return stored;
  return tabs.find((t) => !isViewTab(t))?.fileId ?? null;
}

export function saveActiveFileId(id: string | null): void {
  safeWrite(scopedKey(KEYS.activeFileId), id);
}

export function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function loadActivity(): DailyActivity[] {
  const stored = safeRead<DailyActivity[] | null>(KEYS.activity, null);
  if (Array.isArray(stored) && stored.length > 0) return stored;
  const list: DailyActivity[] = [];
  const today = new Date();
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const active = i === 0 || i % 2 === 0 || i === 3 || i === 5;
    list.push({
      date: key,
      activeSeconds: active ? (i === 0 ? 540 : 900 + ((i * 317) % 1800)) : 0,
      keystrokes: active ? (i === 0 ? 185 : 420 + ((i * 211) % 1400)) : 0,
      wordsWritten: active ? (i === 0 ? 48 : 85 + ((i * 97) % 340)) : 0,
      notesCreated: i === 0 ? 0 : i % 4 === 0 ? 1 : 0,
      notesEdited: active ? 1 + (i % 3) : 0,
    });
  }
  return list;
}

export function saveActivity(activity: DailyActivity[]): void {
  safeWrite(KEYS.activity, activity);
}

export function loadScans(): ScanResult[] {
  return safeRead<ScanResult[]>(KEYS.scans, []);
}

export function saveScans(scans: ScanResult[]): void {
  safeWrite(KEYS.scans, scans.slice(0, 50));
}

export function loadCmdHistory(): string[] {
  return safeRead<string[]>(KEYS.cmdHistory, []);
}

export function saveCmdHistory(history: string[]): void {
  safeWrite(KEYS.cmdHistory, history.slice(0, 200));
}

export function loadAiMessages(): AiMessage[] {
  return safeRead<AiMessage[]>(scopedKey(KEYS.aiMessages), []);
}

export function saveAiMessages(messages: AiMessage[]): void {
  safeWrite(scopedKey(KEYS.aiMessages), messages.slice(-60));
}
