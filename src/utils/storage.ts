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
import { DEFAULT_KEYBINDINGS } from './vscodeImport';
import { DEFAULT_EXCLUDE_PATTERNS } from './excludeFilter';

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
  workspace: 'mindforge_ide_workspace_v2',
  settings: 'mindforge_ide_settings_v2',
  tabs: 'mindforge_ide_tabs_v2',
  activeFileId: 'mindforge_ide_active_file_v2',
  activity: 'mindforge_ide_activity_v2',
  scans: 'mindforge_ide_scans_v2',
  cmdHistory: 'mindforge_ide_cmd_history_v2',
  aiMessages: 'mindforge_ide_ai_messages_v2',
};

export const DEFAULT_SETTINGS: AppSettings = {
  themeKind: 'ayu',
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
  wikilinksInComments: true,
  editorInputMode: 'vim',
  inlineMode: true,
  showLineNumbers: true,
  showCmdHud: true,
  showTitlebar: true,
  showTabs: true,
  sidebarOpen: true,
  sidebarWidth: 228,
  zenMode: false,
  caretKind: 'neon',
  caretAnimations: true,
  caretBlink: true,
  soundProfile: 'off',
  leaderKey: ' ',
  sqlDialect: 'postgresql',
  sqlAutoLimit: 250,
  sqlFormatUppercase: true,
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
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota issues
  }
}

function createFreshWindowWorkspace(): WorkspaceNode[] {
  const now = new Date().toISOString();
  // Keep hidden .mindforge config nodes so Settings Studio still works, plus one clean starter folder/file
  const internalConfigs = SEED_WORKSPACE.filter(
    (n) => n.id === 'dir_mindforge' || n.id === 'file_init_lua' || n.id === 'file_settings_json'
  );
  return [
    ...internalConfigs,
    {
      id: `dir_workspace_${Date.now().toString(36)}`,
      name: 'src',
      kind: 'folder',
      parentId: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: `file_main_${Date.now().toString(36)}`,
      name: 'main.py',
      kind: 'file',
      parentId: null,
      language: 'python',
      createdAt: now,
      updatedAt: now,
      content: `# New Workspace Window\n\ndef main() -> None:\n    print("Ready in new MF workspace window.")\n\n\nif __name__ == "__main__":\n    main()\n`,
    },
  ];
}

export function loadWorkspace(): WorkspaceNode[] {
  const stored = safeRead<WorkspaceNode[] | null>(scopedKey(KEYS.workspace), null);
  if (Array.isArray(stored) && stored.length > 0) return deduplicateWorkspaceNodes(stored);
  if (getCurrentWindowId()) {
    return deduplicateWorkspaceNodes(createFreshWindowWorkspace());
  }
  return deduplicateWorkspaceNodes(SEED_WORKSPACE);
}

export function saveWorkspace(nodes: WorkspaceNode[]): void {
  safeWrite(scopedKey(KEYS.workspace), deduplicateWorkspaceNodes(nodes));
}

export function loadSettings(): AppSettings {
  const stored = safeRead<Partial<AppSettings> | null>(KEYS.settings, null);
  if (!stored) return DEFAULT_SETTINGS;
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    zoomLevel:
      typeof stored.zoomLevel === 'number' && stored.zoomLevel >= 0.7 && stored.zoomLevel <= 2.0
        ? stored.zoomLevel
        : 1,
    sqlDialect:
      stored.sqlDialect === 'postgresql' ||
      stored.sqlDialect === 'mariadb' ||
      stored.sqlDialect === 'mysql' ||
      stored.sqlDialect === 'sqlite'
        ? stored.sqlDialect
        : 'postgresql',
    sqlAutoLimit:
      typeof stored.sqlAutoLimit === 'number' && stored.sqlAutoLimit >= 10 && stored.sqlAutoLimit <= 10000
        ? stored.sqlAutoLimit
        : DEFAULT_SETTINGS.sqlAutoLimit,
    sqlFormatUppercase:
      typeof stored.sqlFormatUppercase === 'boolean'
        ? stored.sqlFormatUppercase
        : DEFAULT_SETTINGS.sqlFormatUppercase,
    databaseConnections:
      Array.isArray(stored.databaseConnections) && stored.databaseConnections.length > 0
        ? stored.databaseConnections
        : DEFAULT_SETTINGS.databaseConnections,
    activeDatabaseId:
      typeof stored.activeDatabaseId === 'string' || stored.activeDatabaseId === null
        ? stored.activeDatabaseId
        : DEFAULT_SETTINGS.activeDatabaseId,
    excludePatterns: Array.isArray(stored.excludePatterns)
      ? stored.excludePatterns.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : DEFAULT_EXCLUDE_PATTERNS,
    keybindings: Array.isArray(stored.keybindings) && stored.keybindings.length > 0
      ? DEFAULT_KEYBINDINGS.map((def) => {
          const match = stored.keybindings?.find((k) => k.id === def.id);
          return match ? { ...def, keys: match.keys } : def;
        })
      : DEFAULT_KEYBINDINGS,
    installedPlugins: Array.isArray(stored.installedPlugins)
      ? Array.from(new Set(stored.installedPlugins.map(normalizePluginId)))
      : DEFAULT_INSTALLED_PLUGINS,
    disabledPlugins: Array.isArray(stored.disabledPlugins)
      ? Array.from(new Set(stored.disabledPlugins.map(normalizePluginId)))
      : [],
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

export function saveSettings(settings: AppSettings): void {
  safeWrite(KEYS.settings, settings);
}

export function loadTabs(nodes: WorkspaceNode[]): OpenTab[] {
  const files = getAllFilesWithPaths(nodes);
  const byId = new Map(files.map((f) => [f.id, f]));
  const stored = safeRead<OpenTab[] | null>(scopedKey(KEYS.tabs), null);
  if (Array.isArray(stored)) {
    const seen = new Set<string>();
    const deduped: OpenTab[] = [];
    for (const t of stored) {
      if (!byId.has(t.fileId) || seen.has(t.fileId)) continue;
      seen.add(t.fileId);
      const f = byId.get(t.fileId)!;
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
  const initial = defaults.length > 0 ? defaults : files.slice(0, 2);
  return initial.map((f) => ({ fileId: f.id, title: f.name, path: f.path, isDirty: false }));
}

export function saveTabs(tabs: OpenTab[]): void {
  const seen = new Set<string>();
  const unique = tabs.filter((t) => {
    if (seen.has(t.fileId)) return false;
    seen.add(t.fileId);
    return true;
  });
  safeWrite(scopedKey(KEYS.tabs), unique);
}

export function loadActiveFileId(tabs: OpenTab[]): string | null {
  const stored = safeRead<string | null>(scopedKey(KEYS.activeFileId), undefined as unknown as null);
  if (stored === null) return null;
  if (typeof stored === 'string' && tabs.some((t) => t.fileId === stored)) return stored;
  return tabs[0]?.fileId ?? null;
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
