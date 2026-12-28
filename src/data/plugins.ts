/**
 * @file src/data/plugins.ts
 * @description Curated catalog of genuinely supported built-in extensions for MF IDE
 * (Python, Ruff, Black, SQLTools, SQL Formatter, Neovim editing helpers, .gitignore,
 * GitHub, and Markdown). Color themes are powered live by the Open VSX Registry.
 */
import { PluginManifest } from '../types';

export const DEFAULT_INSTALLED_PLUGINS: string[] = [
  'ms-python.python',
  'charliermarsh.ruff',
  'ms-python.black-formatter',
  'mtxr.sqltools',
  'adpyke.sql-formatter',
  'windwp.nvim-autopairs',
  'lukas-reineke.indent-blankline',
  'hiphish.rainbow-delimiters',
  'christian-kohler.path-intellisense',
  'emmet.emmet',
  'mindforge.auto-import',
];

// Maps legacy plugin IDs smoothly to canonical IDs
export const PLUGIN_ID_ALIASES: Record<string, string> = {
  'python-intellisense': 'ms-python.python',
  'pyforge-lsp': 'ms-python.python',
  'ruff-linter': 'charliermarsh.ruff',
  'ruff-lint': 'charliermarsh.ruff',
  'auto-pairs': 'windwp.nvim-autopairs',
  'indent-guides': 'lukas-reineke.indent-blankline',
  'bracket-match': 'hiphish.rainbow-delimiters',
  'bracket-rainbow': 'hiphish.rainbow-delimiters',
};

export function normalizePluginId(id: string): string {
  const clean = id.trim();
  return PLUGIN_ID_ALIASES[clean] ?? clean;
}

export const MARKETPLACE_PLUGINS: PluginManifest[] = [
  {
    id: 'ms-python.python',
    name: 'Python',
    publisher: 'Microsoft',
    version: '2025.2.0',
    category: 'Python',
    description:
      'Python IntelliSense, Conda & .venv environment switching, auto-indent, and integrated script execution.',
    luaSnippet: 'mindforge.plugin("ms-python.python")',
    downloads: '154M',
    rating: '4.9',
    effectSummary: 'Python IntelliSense, auto-indent, Conda/.venv picker & integrated runner',
  },
  {
    id: 'charliermarsh.ruff',
    name: 'Ruff',
    publisher: 'Astral Software',
    version: '2025.8.0',
    category: 'Python',
    description:
      'Fast Python linter detecting unused imports, bare except blocks, mutable defaults, and PEP 8 issues inline.',
    luaSnippet: 'mindforge.plugin("charliermarsh.ruff")',
    downloads: '14.2M',
    rating: '4.9',
    effectSummary: 'Inline PEP 8, unused import & mutable default argument diagnostics',
  },
  {
    id: 'ms-python.black-formatter',
    name: 'Black Formatter',
    publisher: 'Microsoft',
    version: '2025.1.0',
    category: 'Python',
    description:
      'PEP 8 Python formatter powering Alt+Shift+F and :format with clean 4-space indentation and spacing.',
    luaSnippet: 'mindforge.plugin("ms-python.black-formatter")',
    downloads: '12.6M',
    rating: '4.8',
    effectSummary: '1-click Format Python (Alt+Shift+F) & :format command',
  },
  {
    id: 'mtxr.sqltools',
    name: 'SQLTools (PostgreSQL · MariaDB · SQLite)',
    publisher: 'Matheus Teixeira',
    version: '0.28.4',
    category: 'SQL',
    description:
      'Live PostgreSQL, MariaDB, MySQL, and SQLite connections with schema explorer, ER diagram, and SQL Results grid.',
    luaSnippet: 'mindforge.plugin("mtxr.sqltools")',
    downloads: '9.4M',
    rating: '4.9',
    effectSummary: 'Live SQL execution (Ctrl+Enter), schema explorer & interactive results grid',
  },
  {
    id: 'adpyke.sql-formatter',
    name: 'SQL Formatter',
    publisher: 'VS Code SQL',
    version: '1.6.0',
    category: 'SQL',
    description:
      'Formats SELECT, JOIN, CTE, and CREATE TABLE queries across PostgreSQL, MariaDB, MySQL, and SQLite.',
    luaSnippet: 'mindforge.plugin("adpyke.sql-formatter")',
    downloads: '3.1M',
    rating: '4.8',
    effectSummary: '1-click Format SQL (Alt+Shift+F) & :format support for .sql files',
  },
  {
    id: 'windwp.nvim-autopairs',
    name: 'nvim-autopairs',
    publisher: 'Neovim',
    version: '3.1.0',
    category: 'Neovim',
    description:
      'Auto-closes (), [], {}, "", and \'\' as you type and skips cleanly over closing delimiters.',
    luaSnippet: 'mindforge.plugin("windwp.nvim-autopairs")',
    downloads: '2.9M',
    rating: '4.9',
    effectSummary: 'Auto-pairs brackets & quotes with smart closing skip-over',
  },
  {
    id: 'lukas-reineke.indent-blankline',
    name: 'indent-blankline.nvim',
    publisher: 'Neovim',
    version: '3.8.2',
    category: 'Editor',
    description:
      'Sub-pixel vertical indentation guides scaled to your tabstop width for Python blocks and nested code.',
    luaSnippet: 'mindforge.plugin("lukas-reineke.indent-blankline")',
    downloads: '3.4M',
    rating: '4.9',
    effectSummary: 'Vertical indentation guides aligned to tabstop width',
  },
  {
    id: 'hiphish.rainbow-delimiters',
    name: 'rainbow-delimiters.nvim',
    publisher: 'Neovim',
    version: '1.4.0',
    category: 'Editor',
    description:
      'Highlights the matching opening and closing (), [], and {} pair around the active cursor in real time.',
    luaSnippet: 'mindforge.plugin("hiphish.rainbow-delimiters")',
    downloads: '1.7M',
    rating: '4.8',
    effectSummary: 'Live matching bracket pair highlighting',
  },
  {
    id: 'mindforge.gitignore',
    name: '.gitignore Assistant',
    publisher: 'MINDFORGE',
    version: '1.0.0',
    category: 'Workflow',
    description:
      'Generates curated .gitignore templates for Python, Node, Rust, and Tauri via :gitignore and syncs exclusions.',
    luaSnippet: 'mindforge.plugin("mindforge.gitignore")',
    downloads: '1.4M',
    rating: '4.9',
    effectSummary: ':gitignore template generator & workspace exclusion sync',
  },
  {
    id: 'github.vscode-pull-request-github',
    name: 'GitHub',
    publisher: 'GitHub',
    version: '0.104.0',
    category: 'Workflow',
    description:
      'Git & GitHub workflow integration with Source Control panel (Ctrl+Shift+G), commits, remotes, and stashes.',
    luaSnippet: 'mindforge.plugin("github.vscode-pull-request-github")',
    downloads: '24.8M',
    rating: '4.9',
    effectSummary: 'Source Control panel, commits, branches & :github shortcuts',
  },
  {
    id: 'christian-kohler.path-intellisense',
    name: 'Path IntelliSense',
    publisher: 'Christian Kohler',
    version: '2.10.0',
    category: 'Editor',
    description:
      'Autocompletes workspace files and nested folders on ./, ../, /, import, require, open(), Path(), src, and href.',
    luaSnippet: 'mindforge.plugin("christian-kohler.path-intellisense")',
    downloads: '15.8M',
    rating: '4.9',
    effectSummary: 'Smart relative & root file/folder path completion with live drill-down',
  },
  {
    id: 'emmet.emmet',
    name: 'Emmet',
    publisher: 'Emmet',
    version: '2.4.0',
    category: 'Editor',
    description:
      'Expands HTML, JSX/TSX (className), and CSS abbreviations like div.card>h2+p, ul>li*3, !, df, jcc, and p16.',
    luaSnippet: 'mindforge.plugin("emmet.emmet")',
    downloads: '42.1M',
    rating: '4.9',
    effectSummary: 'Instant HTML/TSX/CSS abbreviation expansion with side preview',
  },
  {
    id: 'mindforge.auto-import',
    name: 'Auto-Import & Quick Fix',
    publisher: 'MINDFORGE',
    version: '1.2.0',
    category: 'Editor',
    description:
      'Auto-imports Python stdlib/workspace symbols and TS/JS relative modules on completion, plus Ctrl+. Quick Fixes.',
    luaSnippet: 'mindforge.plugin("mindforge.auto-import")',
    downloads: '6.2M',
    rating: '4.9',
    effectSummary: 'Auto-imports for Python & TS/JS + Ctrl+. missing/unused import Quick Fixes',
  },
  {
    id: 'vscode.typescript-language-features',
    name: 'TypeScript & JavaScript',
    publisher: 'Microsoft',
    version: '5.8.0',
    category: 'Editor',
    description:
      'TypeScript & JavaScript IntelliSense, relative auto-imports, member completions, and ts_ls Mason LSP support.',
    luaSnippet: 'mindforge.plugin("vscode.typescript-language-features")',
    downloads: '89.4M',
    rating: '4.9',
    effectSummary: 'TS/JS IntelliSense, relative auto-imports & ts_ls LSP integration',
  },
  {
    id: 'mindforge.react-tsx',
    name: 'React & JSX / TSX Snippets',
    publisher: 'MINDFORGE',
    version: '2.1.0',
    category: 'Editor',
    description:
      'React hooks (useState, useEffect, useMemo, useCallback), JSX/TSX Emmet className expansion, and component completions.',
    luaSnippet: 'mindforge.plugin("mindforge.react-tsx")',
    downloads: '31.5M',
    rating: '4.9',
    effectSummary: 'React hooks, JSX/TSX Emmet & component IntelliSense',
  },
  {
    id: 'mindforge.web-studio',
    name: 'HTML, CSS & Inline Style IntelliSense',
    publisher: 'MINDFORGE',
    version: '2.0.0',
    category: 'Editor',
    description:
      'Full HTML5 tag/attribute/value completions, smart </ closing tags, embedded <style> and inline style="..." CSS IntelliSense.',
    luaSnippet: 'mindforge.plugin("mindforge.web-studio")',
    downloads: '27.8M',
    rating: '4.9',
    effectSummary: 'HTML5 tags, attributes, 110+ CSS properties/values & inline style completion',
  },
  {
    id: 'yzhang.markdown-all-in-one',
    name: 'Markdown (.md) Studio',
    publisher: 'MINDFORGE',
    version: '3.6.2',
    category: 'Editor',
    description:
      'Live inline & split Markdown preview, GFM tables, interactive checklists, and heading outline sync.',
    luaSnippet: 'mindforge.plugin("yzhang.markdown-all-in-one")',
    downloads: '11.2M',
    rating: '4.9',
    effectSummary: 'Live .md preview, GFM tables, checklists & outline navigation',
  },
  {
    id: 'ritwickdey.liveserver',
    name: 'Live Server',
    publisher: 'Ritwick Dey',
    version: '5.7.9',
    category: 'Workflow',
    description:
      'Instant auto-reloading Live Preview for HTML, CSS, and JS files. Adds Go Live dynamically to the editor bar and workspace menu.',
    luaSnippet: 'mindforge.plugin("ritwickdey.liveserver")',
    downloads: '58.4M',
    rating: '4.9',
    effectSummary: 'Dynamic Go Live menu & auto-reloading HTML/CSS/JS preview pane',
  },
];
