import { fuzzyScore } from './wikilinks';

export interface CommandCatalogItem {
  cmd: string;
  aliases?: string[];
  usage: string;
  category: 'Files' | 'Neovim & Lua' | 'Appearance' | 'Views' | 'Tools';
  description: string;
  details: string;
  examples: string[];
}

export const COMMAND_CATALOG: CommandCatalogItem[] = [
  // Files
  {
    cmd: 'w',
    aliases: ['write'],
    usage: ':w',
    category: 'Files',
    description: 'Save active buffer (auto-sources init.lua / settings.json)',
    details: 'Persists the current workspace to storage and updates the Git diff baseline. If .mindforge/init.lua or settings.json is open, applies changes live.',
    examples: [':w', ':write'],
  },
  {
    cmd: 'q',
    aliases: ['quit'],
    usage: ':q',
    category: 'Files',
    description: 'Close active tab or return to editor',
    details: 'Exits the current studio view (Settings, Extensions, Graph, Docs) back to the editor, or closes the currently focused file tab.',
    examples: [':q', ':quit'],
  },
  {
    cmd: 'wq',
    aliases: ['x'],
    usage: ':wq',
    category: 'Files',
    description: 'Save file and close active tab',
    details: 'Saves the active buffer (applying init.lua or settings.json if open) and immediately closes the active editor tab.',
    examples: [':wq', ':x'],
  },
  {
    cmd: 'open',
    aliases: ['project'],
    usage: ':open',
    category: 'Files',
    description: 'Choose or switch project folder on disk',
    details: 'Opens the Project Folder dialog to pick an existing folder or create a new project directory on disk. All files you create and edit sync directly to this folder.',
    examples: [':open', ':project'],
  },
  {
    cmd: 'new',
    aliases: ['create'],
    usage: ':new [path/file.ext]',
    category: 'Files',
    description: 'Create a new file (supports nested folder paths)',
    details: 'Creates a file at the given relative path (creating parent folders automatically) and opens it. Run :new or :create without arguments to open the file creation dialog.',
    examples: [':create app.py', ':new src/index.ts', ':create'],
  },
  {
    cmd: 'mkdir',
    usage: ':mkdir [folder]',
    category: 'Files',
    description: 'Create a new directory in the workspace',
    details: 'Creates a folder (supports nested paths like src/api/routes). Run :mkdir without arguments to open the folder dialog.',
    examples: [':mkdir src/components', ':mkdir scripts'],
  },
  {
    cmd: 'r',
    aliases: ['rename'],
    usage: ':r [newname]',
    category: 'Files',
    description: 'Rename the active file',
    details: 'Renames the currently open file in place. Omit [newname] to open the interactive rename modal.',
    examples: [':r main.py', ':rename utils.ts'],
  },
  {
    cmd: 'd',
    aliases: ['delete'],
    usage: ':d',
    category: 'Files',
    description: 'Delete the active file',
    details: 'Opens the confirmation dialog to permanently remove the currently open file from the workspace.',
    examples: [':d', ':delete'],
  },
  {
    cmd: 'export',
    usage: ':export',
    category: 'Files',
    description: 'Download active file to disk',
    details: 'Exports the active editor buffer as a downloadable file with its current filename.',
    examples: [':export'],
  },
  {
    cmd: 'backup',
    usage: ':backup',
    category: 'Files',
    description: 'Download full IDE workspace JSON snapshot',
    details: 'Exports every file, folder, and configuration in the current workspace as a single portable JSON archive.',
    examples: [':backup'],
  },

  // Neovim & Lua
  {
    cmd: 'lua',
    usage: ':lua',
    category: 'Neovim & Lua',
    description: 'Open .mindforge/init.lua configuration file',
    details: 'Opens your live Neovim-compatible Lua config file in an editor tab. Saving (:w or Ctrl+S) hot-reloads every option.',
    examples: [':lua'],
  },
  {
    cmd: 'source',
    usage: ':source',
    category: 'Neovim & Lua',
    description: 'Reload & apply .mindforge/init.lua live',
    details: 'Re-evaluates .mindforge/init.lua (or .mindforge/settings.json if active) and applies themes, keymaps, plugins, and editor options immediately.',
    examples: [':source'],
  },
  {
    cmd: 'set nu',
    usage: ':set nu',
    category: 'Neovim & Lua',
    description: 'Show line numbers in the editor gutter',
    details: 'Enables standard absolute line numbering in the editor gutter.',
    examples: [':set nu', ':set number'],
  },
  {
    cmd: 'set rnu',
    usage: ':set rnu',
    category: 'Neovim & Lua',
    description: 'Toggle Neovim relative line numbers',
    details: 'Toggles relative line distances from the cursor line for fast vertical Vim motions like 5j or 12k.',
    examples: [':set rnu', ':set relativenumber'],
  },
  {
    cmd: 'set nonu',
    usage: ':set nonu',
    category: 'Neovim & Lua',
    description: 'Hide line numbers',
    details: 'Hides the line-number column in the editor gutter for a minimal writing view.',
    examples: [':set nonu'],
  },
  {
    cmd: 'set showcmd',
    usage: ':set showcmd',
    category: 'Neovim & Lua',
    description: 'Show floating keystroke HUD',
    details: 'Displays pending Vim operator keystrokes (like d, y, g, <leader>) in a floating HUD. Use :set noshowcmd to hide.',
    examples: [':set showcmd', ':set noshowcmd'],
  },
  {
    cmd: 'Tutor',
    usage: ':Tutor',
    category: 'Neovim & Lua',
    description: 'Launch official Neovim interactive :Tutor in the editor',
    details: 'Fetches the official Neovim beginner tutorial from neovim/neovim (with offline fallback) and opens it directly in an editable practice buffer.',
    examples: [':Tutor'],
  },
  {
    cmd: 'Learn',
    usage: ':Learn',
    category: 'Views',
    description: 'Open Official Language & Tool Docs (python.doc, neovim.doc, sql.doc, sqlite.doc, postgresql.doc)',
    details: 'Opens the isolated Official Docs viewer with structured offline+online documentation.',
    examples: [':Learn', ':python.doc', ':neovim.doc', ':sqlite.doc', ':postgresql.doc'],
  },
  {
    cmd: 'python.doc',
    usage: ':python.doc',
    category: 'Views',
    description: 'Official Docs: Python 3',
    details: 'Opens python.doc directly inside the isolated Official Docs viewer.',
    examples: [':python.doc'],
  },
  {
    cmd: 'sqlite.doc',
    usage: ':sqlite.doc',
    category: 'Views',
    description: 'Official Docs: SQLite, WAL & FTS5',
    details: 'Opens sqlite.doc directly inside the isolated Official Docs viewer.',
    examples: [':sqlite.doc'],
  },
  {
    cmd: 'postgresql.doc',
    usage: ':postgresql.doc',
    category: 'Views',
    description: 'Official Docs: PostgreSQL & Window Functions',
    details: 'Opens postgresql.doc directly inside the isolated Official Docs viewer.',
    examples: [':postgresql.doc'],
  },
  {
    cmd: 'sql.doc',
    usage: ':sql.doc',
    category: 'Views',
    description: 'Official Docs: SQL & Indexing',
    details: 'Opens sql.doc directly inside the isolated Official Docs viewer.',
    examples: [':sql.doc'],
  },
  {
    cmd: 'neovim.doc',
    usage: ':neovim.doc',
    category: 'Views',
    description: 'Official Docs: Neovim Motions & :Tutor',
    details: 'Opens neovim.doc directly inside the isolated Official Docs viewer.',
    examples: [':neovim.doc'],
  },
  {
    cmd: 'live',
    usage: ':live',
    category: 'Neovim & Lua',
    description: 'Toggle Live Server auto-reloading preview',
    details: 'Starts or stops the Live Server preview for HTML/CSS/JS files. Use :raw or :md to switch Markdown inline rendering.',
    examples: [':live', ':liveserver'],
  },
  {
    cmd: 'raw',
    usage: ':raw',
    category: 'Neovim & Lua',
    description: 'Raw syntax-highlighted mode for .md files',
    details: 'Displays raw Markdown syntax tokens without inline preview rendering.',
    examples: [':raw'],
  },
  {
    cmd: 'noh',
    usage: ':noh',
    category: 'Neovim & Lua',
    description: 'Clear active search highlight',
    details: 'Clears the current Vim / search highlight across the active file.',
    examples: [':noh'],
  },

  // Appearance
  {
    cmd: 'theme',
    usage: ':theme [name]',
    category: 'Appearance',
    description: 'Switch color theme live',
    details: 'Applies any built-in or plugin color palette immediately. Supports ayu, tokyonight, dracula, catppuccin, nord, gruvbox, kanagawa, everforest, monokai, onedark, rosepine, github_dark, and light themes.',
    examples: [':theme dracula', ':theme tokyonight', ':theme ayu'],
  },
  {
    cmd: 'font',
    usage: ':font [jetbrains|fira|victor]',
    category: 'Appearance',
    description: 'Switch editor monospace font family',
    details: 'Switches the active code editor and terminal font between JetBrains Mono, Fira Code, and Victor Mono.',
    examples: [':font jetbrains', ':font fira', ':font victor'],
  },
  {
    cmd: 'zoom',
    usage: ':zoom [in|out|reset|70-200]',
    category: 'Appearance',
    description: 'Zoom editor in/out while preserving autocomplete',
    details: 'Scales the editor typography smoothly between 70% and 200%, or resets to 100%.',
    examples: [':zoom in', ':zoom out', ':zoom 120', ':zoom reset'],
  },
  {
    cmd: 'caret',
    usage: ':caret [style]',
    category: 'Appearance',
    description: 'Switch animated caret style',
    details: 'Changes the cursor rendering style: block, beam, underline, neon, fire, water, electric, matrix, ice, glitch, comet, rainbow, snow, candle, heartbeat.',
    examples: [':caret neon', ':caret block', ':caret beam'],
  },
  {
    cmd: 'luna',
    usage: ':luna [pill|powerline|floating|minimal]',
    category: 'Appearance',
    description: 'Switch LunaLine status bar style',
    details: 'Changes the bottom status bar layout between pill, powerline, floating, and minimal.',
    examples: [':luna pill', ':luna minimal', ':luna powerline'],
  },
  {
    cmd: 'sound',
    usage: ':sound [profile]',
    category: 'Appearance',
    description: 'Set mechanical keyboard sound profile',
    details: 'Enables or disables synthesized mechanical switch audio: off, thocky, clacky, creamy, marbly, poppy, clicky.',
    examples: [':sound off', ':sound thocky', ':sound creamy'],
  },
  {
    cmd: 'settings',
    aliases: ['setting'],
    usage: ':settings',
    category: 'Appearance',
    description: 'Open Settings Studio & Lua Sync',
    details: 'Opens the full visual Settings Studio for appearance, editor behavior, databases, keybindings, exclusions, and Neovim Lua sync.',
    examples: [':settings', ':setting'],
  },
  {
    cmd: 'MasonInstall',
    aliases: ['LspInstall', 'masoninstall', 'lspinstall'],
    usage: ':MasonInstall <pkg1> [pkg2...]',
    category: 'Neovim & Lua',
    description: 'Install one or more Mason LSP servers or formatters',
    details: 'Dynamically installs Mason packages (e.g. html-lsp, css-lsp, emmet-language-server, prettier, pyright, ruff, ts_ls, or any npm LSP) into ~/.mindforge/lsp/.',
    examples: [':MasonInstall html-lsp css-lsp emmet-language-server prettier', ':MasonInstall pyright'],
  },
  {
    cmd: 'MasonUninstall',
    aliases: ['LspUninstall', 'masonuninstall'],
    usage: ':MasonUninstall <pkg1> [pkg2...]',
    category: 'Neovim & Lua',
    description: 'Uninstall Mason LSP packages from ~/.mindforge/lsp/',
    details: 'Removes one or more installed Mason packages cleanly from disk.',
    examples: [':MasonUninstall prettier'],
  },
  {
    cmd: 'MasonLog',
    aliases: ['masonlog'],
    usage: ':MasonLog',
    category: 'Neovim & Lua',
    description: 'Open ~/.mindforge/lsp/mason.log in an editor tab',
    details: 'Displays timestamped Mason install and uninstall logs.',
    examples: [':MasonLog'],
  },
  {
    cmd: 'checkhealth',
    aliases: ['health'],
    usage: ':checkhealth',
    category: 'Neovim & Lua',
    description: 'Run live MF IDE & Mason environment health check',
    details: 'Checks OS/arch, AppData config, Node/npm, Python, Git, Cargo, and all installed Mason packages.',
    examples: [':checkhealth'],
  },
  {
    cmd: 'twilight',
    usage: ':twilight [on|off]',
    category: 'Appearance',
    description: 'Toggle Twilight focus mode (dim inactive lines)',
    details: 'Dims code lines far from your cursor for distraction-free focus (automatically pauses during Visual selection). Shortcut Alt+T is customizable in Settings → Keyboard Shortcuts or init.lua.',
    examples: [':twilight', ':twilight on', ':twilight off'],
  },
  {
    cmd: 'newwin',
    usage: ':newwin',
    category: 'Files',
    description: 'Open a fresh empty window with no project loaded',
    details: 'Opens an isolated MF IDE window (?window=<id>&fresh=1) so your current project stays untouched.',
    examples: [':newwin'],
  },
  {
    cmd: 'reload',
    aliases: ['refresh'],
    usage: ':reload',
    category: 'Tools',
    description: 'Reload the entire app without losing files or settings',
    details: 'Flushes the current workspace files and settings to storage and cleanly refreshes the application window.',
    examples: [':reload', ':refresh'],
  },
  {
    cmd: 'keys',
    aliases: ['keybindings'],
    usage: ':keys',
    category: 'Appearance',
    description: 'Open Keyboard Shortcuts editor',
    details: 'Jumps directly to the Keybindings section in Settings Studio to customize IDE shortcuts.',
    examples: [':keys', ':keybindings'],
  },
  {
    cmd: 'exclude',
    aliases: ['ignore', 'exclusions'],
    usage: ':exclude',
    category: 'Appearance',
    description: 'Open File Exclusions & .gitignore rules',
    details: 'Opens the Exclusions panel in Settings Studio to configure files.exclude globs and hidden paths.',
    examples: [':exclude', ':ignore'],
  },

  // Views
  {
    cmd: 'plugins',
    aliases: ['marketplace', 'extension', 'extensions'],
    usage: ':plugins',
    category: 'Views',
    description: 'Open Plugin Marketplace (Extensions)',
    details: 'Opens the Extensions Marketplace to install, enable, disable, or uninstall IDE plugins (.gitignore, GitHub, Markdown, Python, SQL, Neovim).',
    examples: [':extension', ':extensions', ':plugins', ':marketplace'],
  },
  {
    cmd: 'graph',
    usage: ':graph',
    category: 'Views',
    description: 'Open Code ↔ Docs Knowledge Graph',
    details: 'Visualizes file relationships and comment [[wikilinks]] across your entire workspace as an interactive force graph.',
    examples: [':graph'],
  },
  {
    cmd: 'preview',
    usage: ':preview',
    category: 'Views',
    description: 'Toggle Right Inspector Live Preview',
    details: 'Opens the Right Inspector in Live Preview mode for Markdown rendering, Lua diagnostics, and comment wikilink cards.',
    examples: [':preview'],
  },
  {
    cmd: 'links',
    aliases: ['backlinks'],
    usage: ':links',
    category: 'Views',
    description: 'Open Comment & File Wikilinks panel',
    details: 'Shows outgoing wikilinks and incoming backlinks for the currently open file.',
    examples: [':links', ':backlinks'],
  },
  {
    cmd: 'outline',
    usage: ':outline',
    category: 'Views',
    description: 'Open Code Symbols & Headings outline',
    details: 'Lists functions, classes, types, SQL tables, and Markdown headings in the active file for instant jump navigation.',
    examples: [':outline'],
  },
  {
    cmd: 'ai',
    usage: ':ai',
    category: 'Views',
    description: 'Toggle AI Code & Vault Companion',
    details: 'Opens or closes the AI Engineering Mentor sidebar with full workspace awareness.',
    examples: [':ai'],
  },
  {
    cmd: 'sidebar',
    usage: ':sidebar',
    category: 'Views',
    description: 'Toggle Directory Explorer sidebar',
    details: 'Shows or hides the left workspace explorer panel.',
    examples: [':sidebar'],
  },
  {
    cmd: 'term',
    usage: ':term',
    category: 'Views',
    description: 'Toggle Integrated Terminal & SQL Panel',
    details: 'Opens or closes the resizable bottom terminal drawer with multi-session support and SQL Results grid.',
    examples: [':term'],
  },
  {
    cmd: 'brain',
    usage: ':brain',
    category: 'Views',
    description: 'Open Agent Brain Docs, init.lua Examples & Reference',
    details: 'Opens MindForge internal Agent Brain documentation, init.lua examples, Settings Schema, and keyboard-navigable Commands & Shortcuts.',
    examples: [':brain', ':doc'],
  },
  {
    cmd: 'wa',
    usage: ':wa',
    category: 'Files',
    description: 'Save all open workspace files to disk',
    details: 'Writes every workspace buffer to disk and updates saved baselines without closing tabs.',
    examples: [':wa'],
  },
  {
    cmd: 'wqa',
    usage: ':wqa',
    category: 'Files',
    description: 'Save all files and close all tabs',
    details: 'Writes every workspace buffer to disk, updates saved baselines, and closes all open tabs.',
    aliases: ['xa'],
    examples: [':wqa', ':xa'],
  },
  {
    cmd: 'qa',
    usage: ':qa',
    category: 'Files',
    description: 'Close all open tabs',
    details: 'Closes every open editor tab and returns to the welcome screen.',
    examples: [':qa'],
  },
  {
    cmd: 'doc',
    usage: ':doc',
    category: 'Views',
    description: 'Open Agent Brain Docs, init.lua Examples & Reference',
    details: 'Opens MindForge internal Agent Brain documentation, curated init.lua config examples, Settings Schema, and keyboard-navigable Commands & Shortcuts.',
    examples: [':doc', ':doc init.lua', ':doc shortcuts'],
  },
  {
    cmd: 'help',
    usage: ':help',
    category: 'Views',
    description: 'Open Shortcuts & Command Catalog',
    details: 'Displays the full reference sheet of keyboard shortcuts, Vim motions, and colon commands.',
    examples: [':help'],
  },
  {
    cmd: 'zen',
    usage: ':zen',
    category: 'Views',
    description: 'Toggle distraction-free Zen mode',
    details: 'Hides sidebars, tabs, and panels so only the active editor remains focused on screen.',
    examples: [':zen'],
  },
  {
    cmd: 'stats',
    usage: ':stats',
    category: 'Views',
    description: 'Open workspace coding statistics',
    details: 'Shows coding activity streaks, file/line breakdowns, and language metrics across your workspace.',
    examples: [':stats'],
  },

  // Tools
  {
    cmd: 'run',
    usage: ':run',
    category: 'Tools',
    description: 'Execute active Python, SQL, JavaScript, or Lua file',
    details: 'Runs the currently open file in the appropriate runtime (Python worker, live/sandbox SQL database, JS runner, or Lua config engine) and streams output to the terminal.',
    examples: [':run'],
  },
  {
    cmd: 'debug',
    usage: ':debug',
    category: 'Tools',
    description: 'Launch step-by-step Python Debugger',
    details: 'Starts the interactive Python debugger on the active .py file with breakpoints, call stack, and live local variable inspection.',
    examples: [':debug'],
  },
  {
    cmd: 'env',
    aliases: ['python-env', 'venv', 'conda'],
    usage: ':env',
    category: 'Tools',
    description: 'Select active Python / Conda / .venv interpreter',
    details: 'Opens the searchable Python environment picker to switch between Anaconda/Miniconda environments, project .venv folders, and system Python.',
    examples: [':env', ':conda', ':venv'],
  },
  {
    cmd: 'nvim-init',
    usage: ':nvim-init',
    category: 'Neovim & Lua',
    description: 'Scaffold standard .mindforge/nvim/ config folder',
    details: 'Creates .mindforge/nvim/init.lua along with lua/options.lua, lua/keymaps.lua, and lua/plugins.lua mirroring standard ~/.config/nvim/ structure.',
    examples: [':nvim-init'],
  },
  {
    cmd: 'db',
    aliases: ['database', 'databases'],
    usage: ':db',
    category: 'Tools',
    description: 'Open Database Connections manager',
    details: 'Opens Settings Studio > Databases to connect to real PostgreSQL, MariaDB, MySQL, or SQLite databases, test credentials, and inspect live schemas.',
    examples: [':db', ':database'],
  },
  {
    cmd: 'sql',
    usage: ':sql [postgresql|mariadb|mysql|sqlite]',
    category: 'Tools',
    description: 'Switch active SQL dialect & query engine',
    details: 'Sets the SQL syntax linter, autocomplete dialect, and formatter target. Run :sql with no argument to cycle dialects.',
    examples: [':sql postgresql', ':sql mariadb', ':sql mysql', ':sql sqlite'],
  },
  {
    cmd: 'format',
    usage: ':format',
    category: 'Tools',
    description: 'Format active Python (PEP 8) or SQL file',
    details: 'Runs Black-style formatting on .py files or SQL clause formatting on .sql files.',
    examples: [':format'],
  },
  {
    cmd: 'gitignore',
    usage: ':gitignore [node|python|rust|tauri|all]',
    category: 'Tools',
    description: 'Generate or open .gitignore (requires .gitignore plugin)',
    details: 'Creates or opens a project .gitignore with curated ignore patterns for Node, Python, Rust, Tauri, and OS files.',
    examples: [':gitignore', ':gitignore rust', ':gitignore node'],
  },
  {
    cmd: 'github',
    usage: ':github',
    category: 'Tools',
    description: 'Open Git & GitHub workflow panel',
    details: 'Opens the Source Control & GitHub panel to inspect changes, branches, and GitHub repository workflows.',
    examples: [':github'],
  },
  {
    cmd: 'md',
    usage: ':md [new|preview|raw]',
    category: 'Tools',
    description: 'Markdown (.md) tools — preview, raw, or create note',
    details: 'Quickly toggle Markdown live preview, switch to raw syntax, or create a new .md document.',
    examples: [':md preview', ':md raw', ':md new'],
  },
  {
    cmd: 'scan',
    usage: ':scan <url> [--full]',
    category: 'Tools',
    description: 'Run live WebScan security audit on a URL',
    details: 'Audits HTTP headers, cookies, TLS configuration, and server disclosures on a public URL. Add --full for deeper checks.',
    examples: [':scan https://example.com', ':scan https://example.com --full'],
  },
  {
    cmd: 'scans',
    usage: ':scans',
    category: 'Tools',
    description: 'View WebScan history',
    details: 'Opens the history of previous WebScan security audits.',
    examples: [':scans'],
  },
  {
    cmd: 'LspInfo',
    aliases: ['lspinfo', 'lsp'],
    usage: ':LspInfo',
    category: 'Neovim & Lua',
    description: 'Show active & installed LSP servers',
    details: 'Displays status of installed Mason LSP servers (pyright, ruff, typescript-language-server, html/css/json, lua, rust-analyzer) and running JSON-RPC sessions.',
    examples: [':LspInfo', ':lspinfo'],
  },
  {
    cmd: 'rn',
    aliases: ['renamesymbol'],
    usage: ':rn',
    category: 'Neovim & Lua',
    description: 'Rename symbol under cursor (LSP)',
    details: 'Opens the inline Rename Symbol popover at the cursor and applies native Rust LSP workspace edits (or smart word-boundary rename in web preview). Customize the key in Settings → Shortcuts or bind in init.lua.',
    examples: [':rn', ':renamesymbol'],
  },
  {
    cmd: 'record',
    aliases: ['rec', 'recorder'],
    usage: ':record',
    category: 'Tools',
    description: 'Toggle IDE Screen Recorder (MP4 · 0–300% mic · denoise)',
    details: 'Opens the lightweight IDE-only screen recorder bar with 0–300% microphone boost, 85Hz–14kHz voice noise filtering, crash-safe chunk capture, and high-quality MP4 save-as export. Rebind the shortcut (default Ctrl+Shift+R) in Settings → Shortcuts.',
    examples: [':record', ':rec', ':recorder'],
  },
  {
    cmd: 'Mason',
    aliases: ['mason'],
    usage: ':Mason',
    category: 'Neovim & Lua',
    description: 'Open Mason LSP Server Manager',
    details: 'Opens the Extensions & Mason LSP Manager to install, uninstall, or restart real language servers.',
    examples: [':Mason', ':mason'],
  },
  {
    cmd: 'LspInstall',
    aliases: ['lspinstall'],
    usage: ':LspInstall [server]',
    category: 'Neovim & Lua',
    description: 'Install a real LSP server (pyright, ruff, ts, html, rust, lua)',
    details: 'Downloads and installs a language server into ~/.mindforge/lsp/ without modifying your project.',
    examples: [':LspInstall pyright', ':LspInstall typescript-language-server', ':LspInstall ruff'],
  },
  {
    cmd: 'LspRestart',
    aliases: ['lsprestart'],
    usage: ':LspRestart',
    category: 'Neovim & Lua',
    description: 'Restart active LSP server processes',
    details: 'Cleanly restarts running JSON-RPC language server sessions for the current workspace.',
    examples: [':LspRestart'],
  },
  {
    cmd: 'update',
    aliases: ['updates'],
    usage: ':update',
    category: 'Tools',
    description: 'Check for MF IDE updates',
    details: 'Checks GitHub Releases for a newer version of MF IDE.',
    examples: [':update'],
  },
  {
    cmd: ':changelog',
    aliases: [':release', ':whatsnew', ':notes'],
    category: 'Views',
    usage: ':changelog',
    description: 'Open Release Notes (Preview Tab)',
    details: 'Opens the MindForge Release Notes and version changelog in a dedicated preview tab.',
    examples: [':changelog', ':release'],
  },
];

export interface CommandSuggestion {
  value: string;
  usage: string;
  category: CommandCatalogItem['category'] | 'History';
  description: string;
  details: string;
  aliases?: string[];
  examples: string[];
  fromHistory: boolean;
}

export function findCommandDoc(input: string): CommandCatalogItem | null {
  const clean = input.replace(/^:/, '').trim().toLowerCase();
  if (!clean) return null;
  // Exact match (including multi-word commands like "set rnu")
  const exact = COMMAND_CATALOG.find(
    (c) => c.cmd.toLowerCase() === clean || c.aliases?.some((a) => a.toLowerCase() === clean)
  );
  if (exact) return exact;
  // Base verb match (e.g. "theme dracula" -> "theme")
  const firstWord = clean.split(/\s+/)[0];
  return (
    COMMAND_CATALOG.find(
      (c) => c.cmd.toLowerCase() === firstWord || c.aliases?.some((a) => a.toLowerCase() === firstWord)
    ) ?? null
  );
}

export function getCommandSuggestions(input: string, history: string[]): CommandSuggestion[] {
  const q = input.replace(/^:/, '').trim();
  const baseWord = q.split(/\s+/)[0]?.toLowerCase() ?? '';
  const seen = new Set<string>();
  const scored: Array<{ score: number; item: CommandSuggestion }> = [];

  for (const h of history) {
    const clean = h.replace(/^:/, '').trim();
    if (!clean || seen.has(clean)) continue;
    const s = q ? fuzzyScore(q, clean) : 140;
    if (s !== null) {
      seen.add(clean);
      const doc = findCommandDoc(clean);
      scored.push({
        score: s + 25,
        item: {
          value: clean,
          usage: `:${clean}`,
          category: doc?.category ?? 'History',
          description: doc?.description ?? 'Recent command',
          details: doc?.details ?? 'Previously executed command from your session history.',
          aliases: doc?.aliases,
          examples: doc?.examples ?? [`:${clean}`],
          fromHistory: true,
        },
      });
    }
  }

  for (const c of COMMAND_CATALOG) {
    if (seen.has(c.cmd)) continue;
    const cmdLower = c.cmd.toLowerCase();
    const aliasList = (c.aliases ?? []).map((a) => a.toLowerCase());
    const exactMatch =
      baseWord && (cmdLower === baseWord || aliasList.some((a) => a === baseWord));
    const prefixMatch =
      baseWord && (cmdLower.startsWith(baseWord) || aliasList.some((a) => a.startsWith(baseWord)));

    // Strict command-name matching when user has typed a query: never force unrelated commands
    // just because random characters appeared in a description!
    let s: number | null = null;
    if (!q) {
      s = 100;
    } else if (exactMatch) {
      s = 500;
    } else if (prefixMatch) {
      s = 300 - Math.min(80, Math.abs(c.cmd.length - baseWord.length) * 4);
    } else {
      const nameScores = [
        fuzzyScore(q, c.cmd),
        ...aliasList.map((a) => fuzzyScore(q, a)),
      ].filter((v): v is number => v !== null);
      if (nameScores.length > 0) {
        s = Math.max(...nameScores);
      }
    }

    if (s !== null) {
      seen.add(c.cmd);
      scored.push({
        score: s,
        item: {
          value: c.cmd,
          usage: c.usage,
          category: c.category,
          description: c.description,
          details: c.details,
          aliases: c.aliases,
          examples: c.examples,
          fromHistory: false,
        },
      });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((x) => x.item);
}
