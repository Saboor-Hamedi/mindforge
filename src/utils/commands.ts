import { fuzzyScore } from './wikilinks';

export interface CommandCatalogItem {
  cmd: string;
  usage: string;
  category: 'Files' | 'Neovim & Lua' | 'Appearance' | 'Views' | 'Tools';
  description: string;
}

export const COMMAND_CATALOG: CommandCatalogItem[] = [
  { cmd: 'w', usage: ':w', category: 'Files', description: 'Save active buffer (auto-sources init.lua)' },
  { cmd: 'q', usage: ':q', category: 'Files', description: 'Close active tab or return to editor' },
  { cmd: 'wq', usage: ':wq', category: 'Files', description: 'Save file and close tab' },
  { cmd: 'new', usage: ':new [path/file.ts]', category: 'Files', description: 'Create a new file (supports folder paths)' },
  { cmd: 'mkdir', usage: ':mkdir [folder]', category: 'Files', description: 'Create a new directory in the workspace' },
  { cmd: 'r', usage: ':r [newname]', category: 'Files', description: 'Rename the active file' },
  { cmd: 'd', usage: ':d', category: 'Files', description: 'Delete the active file' },
  { cmd: 'export', usage: ':export', category: 'Files', description: 'Download active file' },
  { cmd: 'backup', usage: ':backup', category: 'Files', description: 'Download full IDE workspace JSON snapshot' },

  { cmd: 'lua', usage: ':lua', category: 'Neovim & Lua', description: 'Open .mindforge/init.lua configuration file' },
  { cmd: 'source', usage: ':source', category: 'Neovim & Lua', description: 'Reload & apply .mindforge/init.lua live' },
  { cmd: 'set nu', usage: ':set nu', category: 'Neovim & Lua', description: 'Show line numbers' },
  { cmd: 'set rnu', usage: ':set rnu', category: 'Neovim & Lua', description: 'Toggle Neovim relative line numbers' },
  { cmd: 'set nonu', usage: ':set nonu', category: 'Neovim & Lua', description: 'Hide line numbers' },
  { cmd: 'set showcmd', usage: ':set showcmd', category: 'Neovim & Lua', description: 'Show floating keystroke HUD' },
  { cmd: 'mode', usage: ':mode [vim|hybrid]', category: 'Neovim & Lua', description: 'Switch between Vim modal and Hybrid editing' },
  { cmd: 'live', usage: ':live', category: 'Neovim & Lua', description: 'Inline Markdown rendering for .md files' },
  { cmd: 'raw', usage: ':raw', category: 'Neovim & Lua', description: 'Raw syntax-highlighted mode for .md files' },
  { cmd: 'noh', usage: ':noh', category: 'Neovim & Lua', description: 'Clear active search highlight' },

  { cmd: 'theme', usage: ':theme [name]', category: 'Appearance', description: 'Switch theme (ayu, tokyonight, dracula, catppuccin, nord, gruvbox...)' },
  { cmd: 'font', usage: ':font [name]', category: 'Appearance', description: 'Switch font (jetbrains, fira, victor)' },
  { cmd: 'zoom', usage: ':zoom [in|out|reset|120]', category: 'Appearance', description: 'Zoom editor in/out while preserving autocomplete state' },
  { cmd: 'caret', usage: ':caret [style]', category: 'Appearance', description: 'Switch animated caret (neon, fire, water, electric, matrix, block...)' },
  { cmd: 'luna', usage: ':luna [style]', category: 'Appearance', description: 'Switch LunaLine style (pill, powerline, floating, minimal)' },
  { cmd: 'sound', usage: ':sound [profile]', category: 'Appearance', description: 'Mechanical sound (off, thocky, clacky, creamy, marbly, poppy, clicky)' },
  { cmd: 'settings', usage: ':settings', category: 'Appearance', description: 'Open IDE Settings & Lua Sync modal' },
  { cmd: 'settings-json', usage: ':settings-json', category: 'Appearance', description: 'Open .mindforge/settings.json directly in the CodeEditor tab' },
  { cmd: 'update', usage: ':update', category: 'Tools', description: 'Open guided MINDFORGE Updater & macOS Universal Installer' },

  { cmd: 'plugins', usage: ':plugins', category: 'Views', description: 'Open Plugin Marketplace to install & toggle IDE extensions' },
  { cmd: 'graph', usage: ':graph', category: 'Views', description: 'Open interactive Code ↔ Docs Knowledge Graph' },
  { cmd: 'preview', usage: ':preview', category: 'Views', description: 'Toggle Right Inspector Live Preview' },
  { cmd: 'links', usage: ':links', category: 'Views', description: 'Open Comment & File Wikilinks panel' },
  { cmd: 'outline', usage: ':outline', category: 'Views', description: 'Open Code Symbols & Headings outline' },
  { cmd: 'ai', usage: ':ai', category: 'Views', description: 'Toggle AI Code & Vault Companion' },
  { cmd: 'sidebar', usage: ':sidebar', category: 'Views', description: 'Toggle Directory Explorer sidebar' },
  { cmd: 'term', usage: ':term', category: 'Views', description: 'Toggle Embedded Terminal & Python/JS Runner' },
  { cmd: 'doc', usage: ':doc', category: 'Views', description: 'Open built-in reference guides' },
  { cmd: 'help', usage: ':help', category: 'Views', description: 'Open shortcuts & command catalog' },
  { cmd: 'zen', usage: ':zen', category: 'Views', description: 'Toggle distraction-free Zen mode' },
  { cmd: 'stats', usage: ':stats', category: 'Views', description: 'Open workspace coding statistics' },

  { cmd: 'run', usage: ':run', category: 'Tools', description: 'Execute active Python (.py), SQL (.sql), JavaScript, or Lua file' },
  { cmd: 'debug', usage: ':debug', category: 'Tools', description: 'Launch step-by-step Python Debugger with breakpoints & locals' },
  { cmd: 'db', usage: ':db', category: 'Tools', description: 'Open Database Connections (PostgreSQL, MariaDB, MySQL, SQLite)' },
  { cmd: 'sql', usage: ':sql [postgresql|mariadb|mysql|sqlite]', category: 'Tools', description: 'Switch active SQL dialect & query engine' },
  { cmd: 'format', usage: ':format', category: 'Tools', description: 'Format active Python (Black PEP 8) or SQL file' },
  { cmd: 'scan', usage: ':scan <url> [--full]', category: 'Tools', description: 'Run live WebScan security audit on a URL' },
  { cmd: 'scans', usage: ':scans', category: 'Tools', description: 'View WebScan history' },
];

export interface CommandSuggestion {
  value: string;
  usage: string;
  description: string;
  fromHistory: boolean;
}

export function getCommandSuggestions(input: string, history: string[]): CommandSuggestion[] {
  const q = input.replace(/^:/, '').trim();
  const seen = new Set<string>();
  const scored: Array<{ score: number; item: CommandSuggestion }> = [];

  for (const h of history) {
    const clean = h.replace(/^:/, '').trim();
    if (!clean || seen.has(clean)) continue;
    const s = q ? fuzzyScore(q, clean) : 200;
    if (s !== null) {
      seen.add(clean);
      scored.push({
        score: s + 40,
        item: { value: clean, usage: `:${clean}`, description: 'Recent command', fromHistory: true },
      });
    }
  }

  for (const c of COMMAND_CATALOG) {
    if (seen.has(c.cmd)) continue;
    const s = q ? fuzzyScore(q, `${c.cmd} ${c.description}`) : 100;
    if (s !== null) {
      seen.add(c.cmd);
      scored.push({
        score: s,
        item: { value: c.cmd, usage: c.usage, description: c.description, fromHistory: false },
      });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 9)
    .map((x) => x.item);
}
