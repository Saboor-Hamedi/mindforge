export interface DocCodeExample {
  title: string;
  language: 'python' | 'lua' | 'markdown' | 'json' | 'shell' | 'sql';
  code: string;
  actionLabel?: string;
  actionKind?:
    | 'create_python'
    | 'open_lua'
    | 'open_settings_json'
    | 'open_updater'
    | 'open_marketplace'
    | 'open_graph'
    | 'open_databases';
  actionPayload?: string;
}

export interface DocSection {
  id: string;
  heading: string;
  body: string;
  bullets?: string[];
  example?: DocCodeExample;
}

export type DocPageIconId =
  | 'book'
  | 'code'
  | 'database'
  | 'folder'
  | 'file-code'
  | 'git-fork'
  | 'settings'
  | 'download'
  | 'keyboard'
  | 'layers';

export interface DocPageData {
  id: string;
  group: 'Start' | 'Python' | 'Databases' | 'Workspace' | 'Neovim' | 'Reference';
  title: string;
  subtitle: string;
  readMinutes: number;
  iconId: DocPageIconId;
  sections: DocSection[];
}

export const IDE_DOC_PAGES: DocPageData[] = [
  {
    id: 'quickstart',
    group: 'Start',
    title: 'Getting Started',
    subtitle:
      'A high-speed Python, SQL, and Neovim workspace with live Lua config, comment wikilinks, multi-database engines, and indexed AppData documentation.',
    readMinutes: 2,
    iconId: 'book',
    sections: [
      {
        id: 'architecture',
        heading: 'How the Workspace Fits Together',
        body: 'MINDFORGE combines a virtual file system, a pixel-aligned syntax editor with multi-cursor and folding, a live Python 3 runtime + step debugger, multi-dialect SQL execution (PostgreSQL, MariaDB, MySQL, SQLite), and a Neovim-compatible Lua runtime. All documentation, installed packages, and database profiles are automatically indexed inside ~/.mindforge/appData so the AI Agent can answer questions about the IDE directly.',
        bullets: [
          'Click the unified MF avatar + sidebar button in the top-left (or press Ctrl+B) to toggle the Explorer sidebar.',
          'Write [[file]] links right inside Python, SQL, TypeScript, CSS, or Lua comments to preview linked docs on hover and visualize them in the Knowledge Graph.',
          'Customize themes, fonts, zoom, carets, database connections, and plugins visually in Settings (Ctrl+,) or directly inside .mindforge/init.lua and .mindforge/settings.json.',
          'Modals and quick file creation remember your exact editor caret position and restore focus cleanly when closed.',
        ],
      },
      {
        id: 'first-script',
        heading: 'Run Your First Python Script',
        body: 'Open any .py file and press the Run or Debug icon in the editor header (or run :run / :debug in the command dock). Syntax is checked live via PyForge and Ruff before execution.',
        example: {
          title: 'hello_pipeline.py',
          language: 'python',
          code: `# Linked architecture spec: [[docs/Architecture]]
from dataclasses import dataclass

@dataclass
class TaskMetric:
    name: str
    latency_ms: float

tasks = [TaskMetric("tokenize", 1.4), TaskMetric("index", 2.8)]
avg = round(sum(t.latency_ms for t in tasks) / len(tasks), 2)
print(f"Processed {len(tasks)} stages · avg {avg}ms")`,
          actionLabel: 'Create & Open in Editor',
          actionKind: 'create_python',
          actionPayload: 'python/hello_pipeline.py',
        },
      },
    ],
  },
  {
    id: 'python-ide',
    group: 'Python',
    title: 'Python IntelliSense, Debugger & DB Drivers',
    subtitle:
      'Full Python authoring with step-by-step debugging, Ruff/Black tooling, and built-in PostgreSQL, MariaDB, MySQL, and SQLite drivers.',
    readMinutes: 4,
    iconId: 'code',
    sections: [
      {
        id: 'autocomplete-zoom',
        heading: 'Zoom-Invariant Autocompletion & Step Debugger',
        body: 'Press Ctrl+Space (or type any symbol or dot member such as conn., cur., Path., or self.) to trigger Python completions. Click the gutter to place red breakpoints, then open the Python Debugger to step line-by-line (Step Over, Step Into, Continue) with live local variable inspection, call stack frames, and watch expressions.',
        bullets: [
          'Standard library & data modules: pathlib, json, re, csv, hashlib, datetime, time, random, statistics, collections, itertools, os, and sys.',
          'Live database drivers wired to the IDE SQL engine: sqlite3, psycopg2 / psycopg, mariadb, pymysql, and mysql.connector.',
          'os.environ automatically exposes DATABASE_URL, DB_DIALECT, DB_HOST, DB_PORT, DB_NAME, and DB_USER from your active IDE Database Connection.',
        ],
      },
      {
        id: 'python-db-example',
        heading: 'Query PostgreSQL, MariaDB, MySQL & SQLite from Python',
        body: 'Connect straight from any .py script using standard DB-API 2.0 cursors (execute, executemany, fetchone, fetchmany, fetchall, commit, context managers). Parameterized %s and ? placeholders work across all four SQL engines.',
        example: {
          title: 'db_query.py',
          language: 'python',
          code: `import os
import mariadb  # Also supports psycopg2, pymysql, mysql.connector, sqlite3

print("Active DB:", os.environ["DB_DIALECT"], os.environ["DATABASE_URL"])

with mariadb.connect(host="127.0.0.1", port=3306, database="analytics_db") as conn:
    cur = conn.cursor()
    cur.execute("SELECT name, language, stars FROM projects WHERE stars > %s ORDER BY stars DESC", (2000,))
    for name, lang, stars in cur.fetchall():
        print(f"  {name:18s} ({lang}) -> {stars:,} stars")`,
          actionLabel: 'Create & Open in Editor',
          actionKind: 'create_python',
          actionPayload: 'python/db_query.py',
        },
      },
      {
        id: 'ruff-black',
        heading: 'Ruff Linting & Black Formatting',
        body: 'With Astral Ruff and Microsoft Black Formatter enabled, unused imports, bare except blocks, and mutable default arguments surface directly in the line-number gutter. Click Format or run :format to normalize indentation and spacing to PEP 8.',
        example: {
          title: 'Try Ruff & Black diagnostics',
          language: 'python',
          code: `import math  # Ruff flags unused import
from pathlib import Path

def collect_names(items=[]):  # Ruff warns on mutable default
    return [Path(x).stem for x in items]`,
          actionLabel: 'Open Extensions Marketplace',
          actionKind: 'open_marketplace',
        },
      },
    ],
  },
  {
    id: 'databases-sql',
    group: 'Databases',
    title: 'Databases: PostgreSQL, MariaDB, MySQL & SQLite',
    subtitle:
      'Configure multiple database profiles, switch SQL dialects in one click, inspect schemas, and run queries in SQL or Python.',
    readMinutes: 3,
    iconId: 'database',
    sections: [
      {
        id: 'multi-dialect',
        heading: 'Four First-Class SQL Dialects',
        body: 'MINDFORGE ships dialect-aware syntax highlighting, autocompletion, formatting, diagnostics, and an embedded query runner tailored to PostgreSQL, MariaDB, MySQL, and SQLite. Switch dialects from Settings → Databases, the floating SQL toolbar, LunaLine, or :sql <dialect>.',
        bullets: [
          'PostgreSQL (port 5432): SERIAL/BIGSERIAL, JSONB, ILIKE, RETURNING *, $1 parameters, EXPLAIN ANALYZE, CTEs, and ON CONFLICT DO NOTHING.',
          'MariaDB (port 3306): AUTO_INCREMENT, ENGINE=InnoDB, SEQUENCE / NEXT VALUE FOR, RETURNING *, JSON_TABLE, SHOW TABLES, DESCRIBE, and backtick identifiers.',
          'MySQL (port 3306): AUTO_INCREMENT, UTF8MB4, JSON_EXTRACT, GROUP_CONCAT, SHOW TABLES, DESCRIBE, and strict compatibility checks.',
          'SQLite (file path): INTEGER PRIMARY KEY AUTOINCREMENT, PRAGMA table_info(), WITHOUT ROWID, sqlite_master, and ? positional parameters.',
        ],
      },
      {
        id: 'connection-profiles',
        heading: 'Connection Profiles, URI Parsing & Read-Only Guard',
        body: 'Manage multiple database connections in Settings → Databases. Paste any standard connection URI (postgresql://, mariadb://, mysql://, or sqlite:///) to auto-populate host, port, user, and database name, test latency, inspect live table schemas, and toggle Read-Only protection to block accidental writes.',
        example: {
          title: 'mariadb_analytics.sql',
          language: 'sql',
          code: `-- MariaDB / PostgreSQL / MySQL / SQLite live query
SHOW TABLES;

SELECT u.username, p.name AS project, p.stars
FROM users u
INNER JOIN projects p ON u.id = p.owner_id
WHERE p.stars >= 2000
ORDER BY p.stars DESC
LIMIT 10;`,
          actionLabel: 'Open Database Settings',
          actionKind: 'open_databases',
        },
      },
    ],
  },
  {
    id: 'pro-editing',
    group: 'Workspace',
    title: 'Multi-Cursor, Folding, Split Panes & Diff History',
    subtitle:
      'Power-user editing tools built directly into the code editor: multi-selection, collapsible code blocks, side-by-side editing, and snapshot diffs.',
    readMinutes: 3,
    iconId: 'layers',
    sections: [
      {
        id: 'multicursor-folding',
        heading: 'Multi-Cursor Editing & Code Folding',
        body: 'Edit repeating identifiers simultaneously with multi-cursor selection and fold functions, classes, or blocks cleanly from the line-number gutter.',
        bullets: [
          'Ctrl/Cmd+D selects the word under cursor and adds the next matching occurrence; Ctrl/Cmd+Shift+L selects every occurrence in the file.',
          'Alt+Click places additional carets anywhere in the buffer; press Escape to collapse back to a single caret.',
          'Click the chevron next to any def, class, function, or brace block in the gutter to fold or unfold code regions.',
        ],
      },
      {
        id: 'split-diff',
        heading: 'Side-by-Side Split Editor & Diff History',
        body: 'Split your workspace horizontally to edit two files simultaneously—each pane tracks its own cursor, scroll position, and live edits. Open Diff & History from the editor toolbar to compare your current file against saved snapshots in unified or side-by-side mode and restore any earlier version in one click.',
      },
    ],
  },
  {
    id: 'explorer-fs',
    group: 'Workspace',
    title: 'Folder Structure & Bulk File Ops',
    subtitle:
      'Fast inline file creation, nested directory paths, drag-and-drop reorganization, and safe bulk delete.',
    readMinutes: 2,
    iconId: 'folder',
    sections: [
      {
        id: 'inline-create',
        heading: 'Inline Creation & Nested Paths',
        body: 'Click any folder in the Explorer to target it, then click New File or New Folder in the header (or hover any folder row). Type a single name like models.py or a nested path like services/auth/tokens.py to create intermediate directories automatically. Cancelling or closing any modal automatically restores your cursor back to where you were typing.',
        bullets: [
          'Press F2 (or Right-Click -> Rename) to rename any file or directory inline with automatic extension-preserving selection.',
          'Use the Filter icon in the Explorer header to narrow deep directory trees without losing folder hierarchy.',
          'Drag the right edge of the Explorer panel to resize its width cleanly.',
        ],
      },
      {
        id: 'drag-bulk',
        heading: 'Drag-and-Drop & Multi-Select Bulk Actions',
        body: 'Hold Ctrl/Cmd while clicking items—or Shift+Click to select a contiguous range—to activate the Bulk Action Bar. You can drag an entire selection into any folder (collapsed folders auto-expand on hover), duplicate items, move them to root, or bulk delete them with confirmation.',
      },
    ],
  },
  {
    id: 'neovim-lua',
    group: 'Neovim',
    title: 'Neovim Motions & init.lua',
    subtitle:
      'Full modal workflow paired with a live Lua configuration file that reloads themes, options, keymaps, SQL dialects, and plugins.',
    readMinutes: 3,
    iconId: 'file-code',
    sections: [
      {
        id: 'lua-runtime',
        heading: 'Live .mindforge/init.lua Configuration',
        body: 'Edit .mindforge/init.lua directly inside the IDE and press Ctrl+S (or run :source) to hot-reload your setup without restarting. Preferences changed in the UI can also be written back into init.lua in one click.',
        example: {
          title: '.mindforge/init.lua',
          language: 'lua',
          code: `vim.g.theme = "tokyonight"
vim.g.sql_dialect = "mariadb"
vim.opt.number = true
vim.opt.relativenumber = true
vim.opt.tabstop = 4
vim.opt.zoom = 110

-- Microsoft Python & Neovim plugins
mindforge.plugin("ms-python.python")
mindforge.plugin("charliermarsh.ruff")
mindforge.plugin("ms-python.black-formatter")
mindforge.plugin("lewis6991.gitsigns")

-- Custom Normal-mode <leader> shortcuts
vim.keymap.set("n", "<leader>r", ":run", { desc = "Run Python / SQL / JS" })
vim.keymap.set("n", "<leader>f", ":format", { desc = "Format with Black / SQL" })`,
          actionLabel: 'Open .mindforge/init.lua',
          actionKind: 'open_lua',
        },
      },
      {
        id: 'modal-motions',
        heading: 'Essential Modal Motions',
        body: 'In Vim mode (toggleable anytime from the bottom LunaLine or :mode hybrid), you have standard Normal, Insert, Visual, and Visual-Line modes plus IDE-aware wikilink jumps.',
        bullets: [
          'Navigation: h j k l, w / b / e, 0 / $, gg / G, and /pattern search with n / N.',
          'Editing: i / a / o / O, dd, yy, p, u (undo), x, and operator motions like dw / cw.',
          'Code-to-Docs: Press K on a comment [[wikilink]] to open a hover preview, or gd / gf to jump straight to the target file.',
        ],
      },
      {
        id: 'bring-your-own-config',
        heading: 'Bringing Existing Neovim & VS Code Configs',
        body: 'Paste or import your existing Neovim init.lua or VS Code settings.json directly in Preferences → Config & Sync or edit .mindforge/settings.json in the main editor. Supported idioms apply immediately; desktop-only options are preserved as calm info notices instead of errors.',
        bullets: [
          'Neovim idioms supported natively: local opt = vim.opt, vim.o.*, vim.wo.*, vim.bo.*, vim.cmd.colorscheme("..."), vim.opt.guifont, vim.keymap.set({"n","v"}, ...), vim.api.nvim_set_keymap, and mindforge.ui({ ... }).',
          'Desktop-only calls like require("lazy"), vim.opt.clipboard, vim.opt.termguicolors, or vim.api.nvim_create_autocmd never error out—they display a subtle compat notice in the gutter.',
          'VS Code settings.json opens directly in the unified CodeEditor tab with JSONC comments, key/value IntelliSense, live diagnostics, and Ctrl+S hot-reload.',
        ],
        example: {
          title: 'Compatible Neovim + MINDFORGE init.lua',
          language: 'lua',
          code: `local opt = vim.opt
opt.number = true
opt.relativenumber = true
opt.tabstop = 2
opt.clipboard = "unnamedplus" -- Handled gracefully in compat mode

vim.cmd.colorscheme("tokyonight")
vim.keymap.set({"n", "v"}, "<leader>w", ":w", { desc = "Save" })

mindforge.ui({
  sidebar = true,
  statusbar = true,
  lunaline_color = "dynamic",
})`,
          actionLabel: 'Open .mindforge/init.lua',
          actionKind: 'open_lua',
        },
      },
    ],
  },
  {
    id: 'comment-wikilinks',
    group: 'Workspace',
    title: 'Comment Wikilinks & Knowledge Graph',
    subtitle:
      'Connect Python modules, SQL schemas, TypeScript components, and architecture docs using interactive [[wikilinks]] inside comments.',
    readMinutes: 2,
    iconId: 'git-fork',
    sections: [
      {
        id: 'how-it-works',
        heading: 'Linking Code to Documentation',
        body: 'Write [[docs/Architecture]] or [[src/utils/lexer.js]] inside any # Python comment, -- SQL comment, // TypeScript comment, /* CSS */ block, or -- Lua comment. Hovering displays a rich floating preview card, and Ctrl+Click opens the target file or creates it if it does not yet exist. The spatial Knowledge Graph uses Quadtree + Barnes-Hut physics and Viewport LOD culling to scale smoothly.',
        example: {
          title: 'Comment Wikilinks in Action',
          language: 'python',
          code: `# Pipeline specification: [[docs/Architecture]]
# Styling tokens: [[styles/ide.css]]
# Editor configuration: [[.mindforge/init.lua]]`,
          actionLabel: 'Open Knowledge Graph',
          actionKind: 'open_graph',
        },
      },
    ],
  },
  {
    id: 'settings-reference',
    group: 'Reference',
    title: 'Settings Reference (JSON & Lua)',
    subtitle:
      'Complete live-searchable catalog of every customizable IDE setting across Preferences UI, .mindforge/settings.json, and .mindforge/init.lua.',
    readMinutes: 3,
    iconId: 'settings',
    sections: [],
  },
  {
    id: 'release-updates',
    group: 'Reference',
    title: 'Releases, macOS Install & Auto-Update',
    subtitle:
      'One-command npm run publish releases, automated GitHub Actions CI/CD for all macOS architectures, and guided in-app updates.',
    readMinutes: 2,
    iconId: 'download',
    sections: [
      {
        id: 'one-command-publish',
        heading: 'One-Command Release (npm run publish)',
        body: 'Releasing a new version requires only one command. The release script runs TypeScript lint and production build verification, bumps package.json, release-manifest.json, and CHANGELOG.md, commits, tags vX.Y.Z, and pushes to trigger automated CI/CD.',
        example: {
          title: 'Automated Release CLI',
          language: 'shell',
          code: `# Bump patch version (e.g. 0.1.14 -> 0.1.15), tag, and trigger CI/CD
npm run publish

# Bump minor or major, or specify an explicit version
npm run publish -- minor
npm run publish -- 1.0.0`,
          actionLabel: 'Open Update Wizard',
          actionKind: 'open_updater',
        },
      },
      {
        id: 'macos-universal',
        heading: 'Universal macOS Global Installation (Apple Silicon + Intel)',
        body: 'Every tagged release is automatically packaged by GitHub Actions into universal macOS artifacts (arm64 + x86_64) compatible across macOS 12 Monterey through macOS 15 Sequoia+, complete with SHA-256 checksums, Homebrew Cask auto-updates, and a zero-config shell installer.',
        bullets: [
          'In-App Guided Updater (:update): Check version → Pick macOS Universal / Homebrew / CLI → Verify SHA-256 → Done.',
          'Homebrew Cask: brew install --cask mindforge (auto-updated on every v*.*.* tag).',
          'Universal Shell Script: scripts/install-macos.sh detects Apple Silicon vs Intel and installs the global mindforge CLI.',
        ],
        example: {
          title: 'macOS Universal Install',
          language: 'shell',
          code: `# Homebrew Cask (all macOS versions, Apple Silicon & Intel)
brew install --cask mindforge

# Direct universal shell installer
curl -fsSL https://raw.githubusercontent.com/mindforge-ide/mindforge/main/scripts/install-macos.sh | bash`,
          actionLabel: 'Launch Guided Updater',
          actionKind: 'open_updater',
        },
      },
    ],
  },
  {
    id: 'shortcuts-commands',
    group: 'Reference',
    title: 'Shortcuts & Command Reference',
    subtitle: 'Complete filterable index of keyboard shortcuts and floating colon commands.',
    readMinutes: 1,
    iconId: 'keyboard',
    sections: [],
  },
];

export const KEYBOARD_SHORTCUTS: Array<{ keys: string[]; action: string; category: string }> = [
  { keys: ['Ctrl', 'P'], action: 'Quick open file by fuzzy path', category: 'Navigation' },
  { keys: ['Ctrl', 'Shift', 'P'], action: 'Open Command Palette', category: 'Navigation' },
  { keys: ['Ctrl', 'Shift', 'F'], action: 'Search across all workspace files', category: 'Navigation' },
  { keys: ['Ctrl', 'Space'], action: 'Trigger Python / SQL / Code IntelliSense', category: 'Editor' },
  { keys: ['Ctrl', 'D'], action: 'Add next matching occurrence (multi-cursor)', category: 'Editor' },
  { keys: ['Ctrl', 'Shift', 'L'], action: 'Select all occurrences of word (multi-cursor)', category: 'Editor' },
  { keys: ['Alt', 'Click'], action: 'Add additional cursor at click position', category: 'Editor' },
  { keys: ['Ctrl', '='], action: 'Zoom editor in (preserves autocomplete)', category: 'Editor' },
  { keys: ['Ctrl', '-'], action: 'Zoom editor out (preserves autocomplete)', category: 'Editor' },
  { keys: ['Ctrl', '0'], action: 'Reset editor zoom to 100%', category: 'Editor' },
  { keys: ['Ctrl', 'S'], action: 'Save buffer & hot-reload init.lua / settings.json', category: 'Files' },
  { keys: ['Ctrl', 'N'], action: 'Create new file', category: 'Files' },
  { keys: ['F2'], action: 'Rename selected file or folder inline', category: 'Files' },
  { keys: ['Ctrl', 'B'], action: 'Toggle Explorer sidebar (unified MF avatar button)', category: 'Layout' },
  { keys: ['Ctrl', 'J'], action: 'Toggle integrated terminal & Python/SQL runner', category: 'Layout' },
  { keys: ['Ctrl', ','], action: 'Open Settings Studio (Appearance, Editor, Databases, Sync)', category: 'Layout' },
  { keys: ['Ctrl', '.'], action: 'Toggle distraction-free Zen mode', category: 'Layout' },
  { keys: [':'], action: 'Open floating Neovim command dock', category: 'Neovim' },
  { keys: ['g', 'd'], action: 'Jump to [[wikilink]] under cursor (Normal mode)', category: 'Neovim' },
  { keys: ['K'], action: 'Hover preview [[wikilink]] under cursor (Normal mode)', category: 'Neovim' },
];
