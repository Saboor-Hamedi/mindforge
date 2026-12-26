/**
 * @file src/features/settings/defaultSettingsRef.ts
 * @description Generates and protects the read-only `.mindforge/defaultSettings.json`
 * reference file (cannot be edited, renamed, or deleted by the user — just like VS Code's
 * Default Settings JSON reference).
 * @calledBy
 *  - src/components/CodeEditor.tsx (read-only lock + banner)
 *  - src/hooks/useNodeOperations.ts (blocks rename & delete)
 *  - src/appContainer/AppContainer.tsx (opens read-only reference tab)
 * @collaborators
 *  - src/utils/vscodeImport.ts (SETTINGS_SCHEMA_DOCS)
 */
import { SETTINGS_SCHEMA_DOCS } from '../../utils/vscodeImport';

export const DEFAULT_SETTINGS_PATH = '.mindforge/defaultSettings.json';

/** Returns true when a workspace path points to a protected read-only reference file. */
export function isProtectedReferencePath(rawPath?: string | null): boolean {
  if (!rawPath) return false;
  const norm = rawPath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  return norm === '.mindforge/defaultsettings.json' || norm.endsWith('/.mindforge/defaultsettings.json');
}

/** Generate a complete, commented JSONC reference of all MF IDE default settings. */
export function buildDefaultSettingsReferenceJson(): string {
  const lines: string[] = [
    '// ============================================================================',
    '// MF IDE — Complete Default Settings Reference (READ-ONLY)',
    '// This file cannot be edited, renamed, or deleted.',
    '// Copy any setting below into `.mindforge/settings.json` to customize it.',
    '// Neovim mode uses `.mindforge/init.lua` for editor/vim.opt keys.',
    '// ============================================================================',
    '{',
  ];

  const byCategory = new Map<string, typeof SETTINGS_SCHEMA_DOCS>();
  for (const item of SETTINGS_SCHEMA_DOCS) {
    const list = byCategory.get(item.category) ?? [];
    list.push(item);
    byCategory.set(item.category, list);
  }

  const entries: Array<{ category: string; docs: typeof SETTINGS_SCHEMA_DOCS }> = [];
  byCategory.forEach((docs, category) => entries.push({ category, docs }));

  entries.forEach(({ category, docs }) => {
    lines.push(`  // ── ${category} ───────────────────────────────────────────`);
    docs.forEach((doc) => {
      const allowed = doc.enumValues ? ` (${doc.enumValues.join(' | ')})` : '';
      lines.push(`  // ${doc.description}${allowed}`);
      lines.push(`  // Lua equivalent: ${doc.luaKey}`);
      lines.push(`  "${doc.key}": ${doc.defaultValue},`);
    });
    lines.push('');
  });

  // Extended MF IDE & VS Code-compatible defaults covering Terminal, LSP, Agent, Docs & Editing
  const extendedGroups: Array<{
    title: string;
    items: Array<{ key: string; value: string; comment: string; lua?: string }>;
  }> = [
    {
      title: 'Editor Behavior & Formatting',
      items: [
        { key: 'editor.dimInactiveLines', value: 'false', comment: 'Dim lines far from the cursor (always paused during Visual selection like ggVG).', lua: 'vim.opt.twilight = false' },
        { key: 'editor.cursorSmoothCaretAnimation', value: '"on"', comment: 'Smooth compositor cursor glide on j/k and arrow navigation ("on" | "off").' },
        { key: 'editor.cursorSurroundingLines', value: '4', comment: 'Minimum lines kept visible above and below the cursor while scrolling.', lua: 'vim.opt.scrolloff = 4' },
        { key: 'editor.formatOnSave', value: 'false', comment: 'Format active file automatically when pressing Ctrl+S / :w.' },
        { key: 'editor.insertSpaces', value: 'true', comment: 'Insert spaces instead of literal tab characters.', lua: 'vim.opt.expandtab = true' },
        { key: 'editor.autoClosingBrackets', value: '"always"', comment: 'Auto-close (), [], {}, "", and \'\' pairs (backspace removes empty pairs).' },
        { key: 'editor.bracketPairColorization.enabled', value: 'true', comment: 'Colorize matching nested brackets.' },
        { key: 'editor.guides.indentation', value: 'true', comment: 'Render subtle vertical indentation guides.' },
        { key: 'editor.renderWhitespace', value: '"none"', comment: 'Render whitespace characters ("none" | "boundary" | "all").' },
        { key: 'editor.smoothScrolling', value: 'true', comment: 'Enable smooth scrolling across editor and Docs views.' },
        { key: 'editor.fontLigatures', value: 'true', comment: 'Enable programming font ligatures (JetBrains Mono / Fira Code / Victor Mono).' },
        { key: 'editor.inlineSuggest.enabled', value: 'true', comment: 'Enable nvim-cmp style inline autocomplete & auto-import suggestions.' },
      ],
    },
    {
      title: 'Neovim & Keybindings',
      items: [
        { key: 'mindforge.vim.leaderKey', value: '" "', comment: 'Leader key used for custom init.lua keymaps (default: space).', lua: 'vim.g.mapleader = " "' },
        { key: 'mindforge.vim.clipboardSync', value: 'true', comment: 'Mirror every Vim yank/delete register update to the OS system clipboard.' },
        { key: 'mindforge.vim.showCmdHud', value: 'true', comment: 'Show pending operator/count keystrokes (e.g., 3j, ci", 2dd) in status bar.', lua: 'mindforge.setup({ show_cmd_hud = true })' },
        { key: 'mindforge.history.shortcuts', value: '["Alt+J", "Alt+K", "Alt+H"]', comment: 'Open seamless Code History & Diff switcher with Current pinned on top.' },
      ],
    },
    {
      title: 'Terminal (Git Bash Profile)',
      items: [
        { key: 'terminal.integrated.shellProfile', value: '"auto"', comment: 'Auto-detect MINGW64 Git Bash on Windows, zsh on macOS, bash on Linux.' },
        { key: 'terminal.integrated.loadBashrc', value: 'true', comment: 'Read ~/.bashrc profile metadata via /api/terminal/profile.' },
        { key: 'terminal.integrated.escapeFocusesEditor', value: 'true', comment: 'Press Esc inside the terminal prompt to return focus to the active editor.' },
        { key: 'terminal.integrated.unbufferedPython', value: 'true', comment: 'Run Python/FastAPI/Uvicorn with PYTHONUNBUFFERED=1 live SSE streaming.' },
      ],
    },
    {
      title: 'Mason LSP & Diagnostics',
      items: [
        { key: 'mindforge.lsp.installDir', value: '"~/.mindforge/lsp"', comment: 'Isolated directory for Mason-installed language servers (Pyright, Ruff, ts_ls).' },
        { key: 'mindforge.lsp.autoDiagnostics', value: 'true', comment: 'Stream real publishDiagnostics over JSON-RPC 2.0 stdio when an LSP is installed.' },
        { key: 'python.analysis.unusedImports', value: 'true', comment: 'Flag unused Python imports (F401), unused locals (F841), and undefined names (F821).' },
        { key: 'python.analysis.autoImportCompletions', value: 'true', comment: 'Suggest and auto-insert/merge imports for stdlib and workspace symbols.' },
      ],
    },
    {
      title: 'AI Engineering Mentor & SQLite FTS5',
      items: [
        { key: 'mindforge.agent.toggleShortcut', value: '"Ctrl+Shift+B"', comment: 'Toggle the AI Mentor Agent pane open/closed while preserving scroll position.' },
        { key: 'mindforge.agent.databasePath', value: '"~/.mindforge/appData/mindforge_agent.db"', comment: 'SQLite FTS5 database storing sessions, messages, and /brain docs (BM25 ranked).' },
        { key: 'mindforge.agent.brainPlaybook', value: '"brain/scale.md"', comment: 'Core reasoning & IDE playbook always loaded alongside FTS5 /brain matches.' },
        { key: 'mindforge.agent.preserveScrollPosition', value: 'true', comment: 'Restore exact scroll spot when reopening Agent with Ctrl+Shift+B.' },
      ],
    },
    {
      title: 'Files, Docs & Exclusions',
      items: [
        { key: 'files.autoSave', value: '"off"', comment: 'Config files (init.lua / settings.json) apply strictly on save (Ctrl+S / :w).' },
        { key: 'files.exclude', value: '{"**/.git": true, "**/node_modules": true, "**/.env": true}', comment: 'Hide & block excluded files from Explorer, Search, and AI Agent.' },
        { key: 'mindforge.docs.namespaces', value: '["neovim.doc", "python.doc", "postgresql.doc", "sql.doc", "sqlite.doc"]', comment: 'Open directly via :python.doc, :sqlite.doc, :postgresql.doc, :sql.doc, or :neovim.doc.' },
        { key: 'mindforge.docs.vimNavigation', value: 'true', comment: 'Enable j/k, Ctrl+D/U, and gg/G scrolling inside Docs & Brain.' },
      ],
    },
  ];

  extendedGroups.forEach((group, gIdx) => {
    lines.push(`  // ── ${group.title} ───────────────────────────────────────────`);
    group.items.forEach((it, iIdx) => {
      const isLastOverall = gIdx === extendedGroups.length - 1 && iIdx === group.items.length - 1;
      lines.push(`  // ${it.comment}`);
      if (it.lua) lines.push(`  // Lua equivalent: ${it.lua}`);
      lines.push(`  "${it.key}": ${it.value}${isLastOverall ? '' : ','}`);
    });
    if (gIdx < extendedGroups.length - 1) lines.push('');
  });

  lines.push('}');
  lines.push('');
  return lines.join('\n');
}
