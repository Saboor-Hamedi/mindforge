export type AppMode = 'normal' | 'graph' | 'schema' | 'marketplace' | 'settings' | 'stats' | 'doc' | 'official_docs' | 'changelog' | 'help' | 'scan_report' | 'scan_history';

export type SidebarView = 'explorer' | 'search' | 'db' | 'git' | 'tests';

export type RightPaneTab = 'preview' | 'links' | 'outline' | 'ai';

export type VimSubMode = 'normal' | 'insert' | 'visual' | 'visual_line';

export type CodeLanguage =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'css'
  | 'lua'
  | 'markdown'
  | 'json'
  | 'html'
  | 'sql'
  | 'rust'
  | 'bash'
  | 'text';

export type SqlDialect = 'postgresql' | 'mariadb' | 'mysql' | 'sqlite';

export type DatabaseSslMode = 'disable' | 'prefer' | 'require' | 'verify-full';

export interface DatabaseConnection {
  id: string;
  name: string;
  dialect: SqlDialect;
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  sslMode: DatabaseSslMode;
  filePath?: string;
  uri?: string;
  poolSize: number;
  timeoutMs: number;
  readOnly: boolean;
  lastTestedAt?: string | null;
  lastStatus?: 'connected' | 'error' | 'idle';
  lastLatencyMs?: number | null;
  serverBanner?: string | null;
}

export interface AppDataDocChunk {
  id: string;
  source: 'doc' | 'setting' | 'shortcut' | 'command' | 'plugin' | 'database';
  title: string;
  section: string;
  content: string;
  keywords: string[];
}

export interface AppDataIndexSnapshot {
  version: string;
  appDataDir: string;
  indexedAt: string;
  files: {
    docsIndexPath: string;
    packagesManifestPath: string;
    databasesConfigPath: string;
  };
  stats: {
    docPages: number;
    docChunks: number;
    settingsCount: number;
    shortcutsCount: number;
    installedPackages: number;
    databaseConnections: number;
  };
  packages: Array<{
    id: string;
    name: string;
    publisher: string;
    category: string;
    enabled: boolean;
    installPath: string;
  }>;
  databases: Array<{
    id: string;
    name: string;
    dialect: SqlDialect;
    target: string;
    active: boolean;
    readOnly: boolean;
  }>;
  chunks: AppDataDocChunk[];
}

export type KeybindingActionId =
  // Navigation
  | 'quickOpen'
  | 'commandPalette'
  | 'goToLine'
  | 'goToSymbol'
  | 'globalSearch'
  | 'goToDefinition'
  | 'findReferences'
  | 'navigateBack'
  | 'nextTab'
  | 'prevTab'
  | 'focusPrimaryPane'
  | 'focusSplitPane'
  | 'switchPane'
  | 'openExplorer'
  | 'openSearchView'
  | 'tab1'
  | 'tab2'
  | 'tab3'
  // Files
  | 'saveFile'
  | 'saveAll'
  | 'newFile'
  | 'newFolder'
  | 'closeTab'
  | 'closeOtherTabs'
  | 'reopenTab'
  | 'renameFile'
  // View
  | 'openSettings'
  | 'openShortcuts'
  | 'openDocs'
  | 'openGraph'
  | 'openThemePicker'
  | 'openIconThemePicker'
  | 'toggleSidebar'
  | 'toggleInspector'
  | 'toggleZen'
  | 'toggleTwilight'
  | 'toggleMinimap'
  | 'toggleLineNumbers'
  | 'toggleRelativeNumbers'
  | 'toggleWordWrap'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomReset'
  | 'splitEditor'
  | 'newWindow'
  // Editor
  | 'findInFile'
  | 'replaceInFile'
  | 'findNext'
  | 'findPrev'
  | 'closeFindBar'
  | 'quickFix'
  | 'renameSymbol'
  | 'formatCode'
  | 'toggleInlineMd'
  | 'openEditorMenu'
  | 'foldBlock'
  | 'unfoldBlock'
  | 'foldAll'
  | 'unfoldAll'
  // Git
  | 'openGitProfile'
  | 'openGitView'
  | 'gitRefresh'
  // Tools
  | 'toggleTerminal'
  | 'focusTerminal'
  | 'cycleTerminalSession'
  | 'prevTerminalSession'
  | 'newTerminalSession'
  | 'splitTerminal'
  | 'clearTerminal'
  | 'closeTerminalSession'
  | 'toggleTerminalSessions'
  | 'openDbView'
  | 'openTestsView'
  | 'runCode'
  | 'openMarketplace'
  | 'openAi'
  | 'openInitLua'
  | 'reloadConfig'
  | 'openCommandDock'
  | 'toggleRecorder'
  | 'openHelp'
  | 'debugStart'
  | 'debugPython'
  | 'debugStepOver'
  | 'debugStepInto'
  | 'debugStepOut';

export interface IdeKeybinding {
  id: KeybindingActionId;
  label: string;
  category: 'Navigation' | 'Files' | 'View' | 'Editor' | 'Git' | 'Tools';
  keys: string;
  vscodeCommand: string;
}

export interface WorkspaceNode {
  id: string;
  name: string;
  kind: 'folder' | 'file';
  parentId: string | null;
  language?: CodeLanguage;
  content?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FileWithPath extends WorkspaceNode {
  kind: 'file';
  path: string;
  language: CodeLanguage;
  content: string;
}

export type ThemeKind =
  | 'cream'
  | 'latte'
  | 'white'
  | 'shell'
  | 'tokyonight'
  | 'dracula'
  | 'catppuccin'
  | 'nord'
  | 'rosepine'
  | 'cyberpunk'
  | 'green'
  | 'amber'
  | 'ice'
  | 'gruvbox'
  | 'everforest'
  | 'monokai'
  | 'onedark'
  | 'ayu'
  | 'kanagawa'
  | 'midnight'
  | 'palenight'
  | 'github_dark'
  | 'synthwave';

export interface ThemePalette {
  kind: ThemeKind;
  name: string;
  displayName: string;
  isLight: boolean;
  bg: string;
  text: string;
  accent: string;
  muted: string;
  highlight: string;
  surface: string;
  border: string;
  sidebarBg: string;
}

export interface AccentOverrides {
  accent: string | null;
  text: string | null;
}

export type BlurEffect = 'none' | 'mica' | 'acrylic';

export type CaretKind =
  | 'block'
  | 'beam'
  | 'underline'
  | 'candle'
  | 'fire'
  | 'water'
  | 'snow'
  | 'neon'
  | 'rainbow'
  | 'electric'
  | 'comet'
  | 'matrix'
  | 'ice'
  | 'glitch'
  | 'heartbeat';

export type SoundProfile =
  | 'off'
  | 'thocky'
  | 'clacky'
  | 'creamy'
  | 'marbly'
  | 'poppy'
  | 'clicky';

export type EditorFont = 'JetBrains Mono' | 'Fira Code' | 'Victor Mono';

export type LunaStyle = 'pill' | 'powerline' | 'floating' | 'minimal';
export type LunaColorMode = 'dynamic' | 'theme_accent' | 'monochrome';

export interface LunaLineConfig {
  enabled: boolean;
  style: LunaStyle;
  colorMode: LunaColorMode;
  showMode: boolean;
  showFileInfo: boolean;
  showWordCount: boolean;
  showCharCount: boolean;
  showReadingTime: boolean;
  showCursorPos: boolean;
  showProgress: boolean;
  showEncoding: boolean;
  showAiButton: boolean;
}

export interface CustomKeymap {
  mode: 'n' | 'i' | 'v';
  lhs: string;
  rhs: string;
  desc?: string;
}

export interface LuaDiagnostic {
  line: number;
  severity: 'info' | 'warning' | 'error';
  message: string;
}

export interface LuaEvalResult {
  settingsPatch: Partial<AppSettings>;
  lunalinePatch: Partial<LunaLineConfig>;
  accentPatch: Partial<AccentOverrides>;
  keymaps: CustomKeymap[];
  keybindingOverrides?: Record<string, string>;
  plugins: string[];
  leader: string;
  appliedCount: number;
  diagnostics: LuaDiagnostic[];
}

export type PluginCategory = 'Python' | 'SQL' | 'Editor' | 'Workflow' | 'Themes' | 'Neovim';

export interface PluginManifest {
  id: string;
  name: string;
  publisher: string;
  version: string;
  category: PluginCategory;
  description: string;
  luaSnippet: string;
  downloads: string;
  rating: string;
  effectSummary: string;
}

export interface CodeDiagnostic {
  line: number;
  col?: number; // 1-based start column
  endCol?: number; // 1-based exclusive end column
  severity: 'error' | 'warning' | 'info';
  source: 'pyforge' | 'ruff' | 'lua' | 'sql' | 'json' | 'ts' | 'js' | 'css' | 'html' | 'yaml' | 'toml';
  message: string;
  code?: string;
  symbol?: string;
  unused?: boolean;
}

export type CompletionKind =
  | 'keyword'
  | 'function'
  | 'class'
  | 'method'
  | 'module'
  | 'variable'
  | 'type'
  | 'snippet'
  | 'property'
  | 'wikilink';

export interface CompletionItem {
  id: string;
  label: string;
  insertText: string;
  kind: CompletionKind;
  detail: string;
  documentation?: string;
  cursorBack?: number;
  fileId?: string;
  autoImportText?: string;
  retriggerCompletion?: boolean;
}

export interface OpenTab {
  fileId: string;
  kind?: 'file' | 'graph' | 'stats' | 'schema';
  title: string;
  path: string;
  isDirty: boolean;
}

export interface Note {
  id: number;
  topic: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface DailyActivity {
  date: string;
  activeSeconds: number;
  keystrokes: number;
  wordsWritten: number;
  notesCreated: number;
  notesEdited: number;
}

export type ScanCategory = 'Headers' | 'Cookies' | 'Tls' | 'Disclosure' | 'Injection' | 'Outdated';
export type ScanSeverity = 'Low' | 'Medium' | 'High';

export interface ScanFinding {
  category: ScanCategory;
  severity: ScanSeverity;
  title: string;
  description: string;
}

export interface ScanResult {
  id: string;
  scannedAt: string;
  url: string;
  statusCode: number;
  responseTimeMs: number;
  tls: {
    protocol: string | null;
    cipher: string | null;
    issuer: string | null;
    expiry: string | null;
  } | null;
  serverHeader: string | null;
  pageSizeBytes: number;
  note: string | null;
  findings: ScanFinding[];
}

export interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export interface DocItem {
  id: string;
  title: string;
  filename: string;
  icon: string;
  content: string;
}

export interface WikiLinkMatch {
  raw: string;
  target: string;
  alias: string | null;
  section: string | null;
  start: number;
  end: number;
  lineIndex: number;
  colStart: number;
  colEnd: number;
  inComment: boolean;
}

export interface BacklinkItem {
  fileId: string;
  fileName: string;
  filePath: string;
  language: CodeLanguage;
  snippet: string;
  lineNumber: number;
  charOffset: number;
  inComment: boolean;
}

export interface OutlineHeading {
  level: number;
  text: string;
  kind: 'heading' | 'function' | 'class' | 'interface' | 'selector' | 'variable' | 'config';
  lineIndex: number;
  charOffset: number;
}

export interface AppSettings {
  themeKind: ThemeKind;
  customThemeId?: string | null;
  selectionBackground?: string | null;
  accentOverrides: AccentOverrides;
  opacity: number;
  blurEffect: BlurEffect;
  fontFamily: EditorFont;
  fontSize: number;
  zoomLevel: number;
  tabSize: number;
  wordWrap: boolean;
  relativeLineNumbers: boolean;
  highlightActiveLine: boolean;
  dimInactiveLines?: boolean;
  wikilinksInComments: boolean;
  inlineMode: boolean;
  showLineNumbers: boolean;
  showMinimap?: boolean;
  showCmdHud: boolean;
  showTitlebar: boolean;
  showTabs: boolean;
  tabClosePosition?: 'right' | 'left';
  tabMode?: 'multiple' | 'single';
  tabStyle?: 'minimal' | 'elevated';
  tabShowHover?: boolean;
  tabSelectableTitle?: boolean;
  showBreadcrumbs?: boolean;
  breadcrumbsFilePath?: 'on' | 'last' | 'off';
  breadcrumbsShowSymbols?: boolean;
  breadcrumbsShowIcons?: boolean;
  breadcrumbsCloseOnSelect?: boolean;
  recordingSaveDir?: string;
  sidebarOpen: boolean;
  sidebarWidth: number;
  sidebarFontSize?: number;
  zenMode: boolean;
  caretKind: CaretKind;
  caretAnimations: boolean;
  caretBlink: boolean;
  soundProfile: SoundProfile;
  leaderKey: string;
  sqlDialect: SqlDialect;
  sqlAutoLimit: number;
  sqlFormatUppercase: boolean;
  /** Automatically save dirty disk files after 5s idle or tab switch (default true). */
  autoSave?: boolean;
  terminalCursorStyle?: 'block' | 'bar' | 'underline';
  terminalCursorBlink?: boolean;
  terminalFontSize?: number;
  terminalScrollback?: number;
  terminalDefaultProfile?: string | null;
  terminalConfirmKillAll?: boolean;
  databaseConnections: DatabaseConnection[];
  activeDatabaseId: string | null;
  excludePatterns: string[];
  respectGitignore?: boolean;
  keybindings: IdeKeybinding[];
  installedPlugins: string[];
  disabledPlugins: string[];
  lunaline: LunaLineConfig;
}

export interface TerminalShellProfile {
  id: string;
  name: string;
  path: string;
  args: string[];
  icon: string;
  isDefault: boolean;
}

export interface TerminalSessionConfig {
  id: string;
  name: string;
  color: string;
  shell: 'bash' | 'python' | (string & {});
  profileId?: string;
  cwd?: string;
  /** Normalized workspace root key owning this session so project switches swap & remember terminals. */
  workspaceKey?: string;
}
