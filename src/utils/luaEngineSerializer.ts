/**
 * luaEngineSerializer.ts
 * -----------------------------------------------------------------------------
 * Shared parsing primitives, module resolver, syntax balance checker, and
 * settings <-> `.mindforge/init.lua` serialization helpers for `luaEngine.ts`.
 *
 * Keeping scalar parsers, workspace `require()` resolution, and Lua source
 * generation in this dedicated module keeps `luaEngine.ts` focused purely on
 * line-by-line configuration evaluation while staying well below 700 lines.
 */

import {
  AppSettings,
  CaretKind,
  CustomKeymap,
  EditorFont,
  LuaDiagnostic,
  LunaColorMode,
  LunaStyle,
  SqlDialect,
} from '../types';
import { DEFAULT_KEYBINDINGS, normalizeKeyCombo } from '../features/settings/utils/settingsKeybindings';

export const VALID_CARETS = new Set<CaretKind>([
  'block', 'beam', 'underline', 'candle', 'fire', 'water', 'snow',
  'neon', 'rainbow', 'electric', 'comet', 'matrix', 'ice', 'glitch', 'heartbeat',
]);

export const VALID_LUNA_STYLES = new Set<LunaStyle>(['pill', 'powerline', 'floating', 'minimal']);
export const VALID_LUNA_COLORS = new Set<LunaColorMode>(['dynamic', 'theme_accent', 'monochrome']);

/**
 * Standard desktop Neovim options that should never emit red errors in the
 * browser/desktop MindForge runtime because the workbench manages them directly.
 */
export const KNOWN_NEOVIM_COMPAT_OPTS = new Set([
  'clipboard', 'termguicolors', 'signcolumn', 'scrolloff', 'sidescrolloff',
  'expandtab', 'smartindent', 'autoindent', 'cindent', 'ignorecase', 'smartcase',
  'incsearch', 'hlsearch', 'updatetime', 'timeoutlen', 'splitright', 'splitbelow',
  'swapfile', 'backup', 'undofile', 'hidden', 'mouse', 'completeopt', 'pumheight',
  'cmdheight', 'laststatus', 'showmode', 'fillchars', 'list', 'listchars',
  'colorcolumn', 'textwidth', 'linebreak', 'breakindent', 'foldmethod', 'foldenable',
  'foldlevel', 'conceallevel', 'fileencoding', 'encoding', 'autoread', 'confirm',
  'virtualedit', 'inccommand', 'winblend', 'pumblend',
]);

export interface LuaEvalOptions {
  /** Resolves a `require("plugins.terminal")` module name to a workspace Lua file, or null if external. */
  resolveModule?: (moduleName: string) => { path: string; content: string } | null;
  /** Internal cycle-detection set for recursive `require()`. */
  _visited?: Set<string>;
  /** Internal recursion depth cap (max 8). */
  _depth?: number;
}

/** Strips trailing `-- comment` outside single/double quoted string literals. */
export function stripLuaInlineComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"' && !inSingle && line[i - 1] !== '\\') inDouble = !inDouble;
    else if (ch === "'" && !inDouble && line[i - 1] !== '\\') inSingle = !inSingle;
    else if (ch === '-' && line[i + 1] === '-' && !inSingle && !inDouble) {
      return line.slice(0, i).trim();
    }
  }
  return line.trim();
}

export function unquote(val: string): string {
  const t = val.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  return t;
}

export function parseBool(val: string): boolean | null {
  const low = val.trim().toLowerCase();
  if (low === 'true') return true;
  if (low === 'false') return false;
  return null;
}

export function parseFont(val: string): EditorFont | null {
  const low = unquote(val).toLowerCase();
  if (low.includes('fira')) return 'Fira Code';
  if (low.includes('victor')) return 'Victor Mono';
  if (low.includes('jet') || low.includes('mono')) return 'JetBrains Mono';
  return null;
}

export function parseSqlDialect(val: string): SqlDialect | null {
  const low = unquote(val).toLowerCase();
  if (low.includes('maria')) return 'mariadb';
  if (low.includes('mysql')) return 'mysql';
  if (low.includes('sqlite')) return 'sqlite';
  if (low.includes('pg') || low.includes('postgres')) return 'postgresql';
  return null;
}

export function parseModes(rawMode: string): Array<'n' | 'i' | 'v'> {
  const trimmed = rawMode.trim();
  const out: Array<'n' | 'i' | 'v'> = [];
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    const inner = trimmed.slice(1, -1);
    for (const part of inner.split(',')) {
      const m = unquote(part).toLowerCase();
      if (m === 'n' || m === 'i' || m === 'v') out.push(m);
    }
  } else {
    const m = unquote(trimmed).toLowerCase();
    if (m === 'n' || m === 'i' || m === 'v') out.push(m);
  }
  return out.length > 0 ? out : ['n'];
}

/**
 * Builds a workspace-aware Lua module resolver supporting standard Neovim & MindForge layouts:
 * `.mindforge/lua/<mod>.lua`, `.mindforge/nvim/lua/<mod>.lua`, `.mindforge/<mod>.lua`,
 * `lua/<mod>.lua`, `<mod>.lua`, plus `<mod>/init.lua` package directories.
 */
export function createWorkspaceLuaModuleResolver(
  files: ReadonlyArray<{ path: string; content: string }>
): (moduleName: string) => { path: string; content: string } | null {
  const byPath = new Map<string, { path: string; content: string }>();
  for (const f of files) {
    const norm = f.path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    byPath.set(norm, { path: f.path, content: f.content });
  }

  return (moduleName: string) => {
    const clean = moduleName
      .trim()
      .replace(/\.lua$/i, '')
      .replace(/\./g, '/')
      .replace(/\\/g, '/')
      .replace(/^\/+|\/+$/g, '')
      .toLowerCase();
    if (!clean) return null;

    const candidates = [
      `.mindforge/lua/${clean}.lua`,
      `.mindforge/lua/${clean}/init.lua`,
      `.mindforge/nvim/lua/${clean}.lua`,
      `.mindforge/nvim/lua/${clean}/init.lua`,
      `.mindforge/${clean}.lua`,
      `.mindforge/${clean}/init.lua`,
      `lua/${clean}.lua`,
      `lua/${clean}/init.lua`,
      `${clean}.lua`,
      `${clean}/init.lua`,
    ];

    for (const cand of candidates) {
      const hit = byPath.get(cand);
      if (hit) return hit;
    }
    return null;
  };
}

/**
 * Lightweight syntax sanity check (unclosed quotes & unbalanced braces/parens)
 * so broken `init.lua` edits surface immediately on save without false-positiving
 * valid Neovim Lua tables or `--[[ block comments ]]`.
 */
export function validateLuaSyntaxBalance(source: string, diagnostics: LuaDiagnostic[]): void {
  const rawLines = source.split('\n');
  let parenDepth = 0;
  let braceDepth = 0;
  let inLongComment = false;

  for (let i = 0; i < rawLines.length; i++) {
    const ln = rawLines[i];
    if (inLongComment) {
      if (ln.includes(']]')) inLongComment = false;
      continue;
    }
    if (ln.trimStart().startsWith('--[[')) {
      if (!ln.includes(']]')) inLongComment = true;
      continue;
    }

    let inSingle = false;
    let inDouble = false;
    for (let j = 0; j < ln.length; j++) {
      const ch = ln[j];
      if (!inSingle && !inDouble && ch === '-' && ln[j + 1] === '-') break;
      if (ch === '"' && !inSingle && ln[j - 1] !== '\\') inDouble = !inDouble;
      else if (ch === "'" && !inDouble && ln[j - 1] !== '\\') inSingle = !inSingle;
      else if (!inSingle && !inDouble) {
        if (ch === '(') parenDepth++;
        else if (ch === ')') parenDepth--;
        else if (ch === '{') braceDepth++;
        else if (ch === '}') braceDepth--;
      }
    }

    if (inSingle || inDouble) {
      diagnostics.push({
        line: i + 1,
        severity: 'error',
        message: 'Unclosed string literal in init.lua',
      });
    }
  }

  if (braceDepth !== 0) {
    diagnostics.push({
      line: rawLines.length,
      severity: 'error',
      message:
        braceDepth > 0
          ? 'Unclosed `{` table brace in init.lua'
          : 'Unexpected closing `}` brace in init.lua',
    });
  }

  if (parenDepth !== 0) {
    diagnostics.push({
      line: rawLines.length,
      severity: 'error',
      message:
        parenDepth > 0
          ? 'Unclosed `(` parenthesis in init.lua'
          : 'Unexpected closing `)` parenthesis in init.lua',
    });
  }
}

/**
 * Generates a clean, fully commented `.mindforge/init.lua` snapshot representing
 * the user's current live IDE settings and custom Neovim keymaps.
 */
export function serializeSettingsToLua(settings: AppSettings, keymaps: CustomKeymap[]): string {
  const activePluginIds = settings.installedPlugins.filter(
    (id) => !settings.disabledPlugins.includes(id)
  );
  const pluginLines =
    activePluginIds.length > 0
      ? activePluginIds.map((id) => `mindforge.plugin("${id}")`)
      : ['-- Install plugins from the Marketplace (:plugins)'];

  const kmLines =
    keymaps.length > 0
      ? keymaps.map(
          (k) =>
            `vim.keymap.set("${k.mode}", "${k.lhs}", "${k.rhs}"${k.desc ? `, { desc = "${k.desc}" }` : ''})`
        )
      : [
          'vim.keymap.set("n", "<leader>w", ":w", { desc = "Save active buffer" })',
          'vim.keymap.set("n", "<leader>r", ":run", { desc = "Run active Python / JS file" })',
          'vim.keymap.set("n", "<leader>g", ":graph", { desc = "Open Knowledge Graph" })',
          'vim.keymap.set("n", "<leader>m", ":plugins", { desc = "Open Plugin Marketplace" })',
          'vim.keymap.set("n", "<leader>t", ":term", { desc = "Toggle Terminal" })',
          'vim.keymap.set("n", "<leader>p", ":preview", { desc = "Toggle Live Preview" })',
          'vim.keymap.set("n", "<leader>e", ":sidebar", { desc = "Toggle Explorer Sidebar" })',
        ];

  const defaultKeysMap = new Map(DEFAULT_KEYBINDINGS.map((d) => [d.id, d.keys]));
  const customIdeBindings = settings.keybindings.filter((kb) => {
    const def = defaultKeysMap.get(kb.id);
    return typeof def === 'string' && normalizeKeyCombo(def) !== normalizeKeyCombo(kb.keys);
  });
  const ideKeybindingLines =
    customIdeBindings.length > 0
      ? [
          'mindforge.keybindings({',
          ...customIdeBindings.map((kb) => `  ${kb.id} = "${kb.keys}", -- ${kb.label}`),
          '})',
        ]
      : [
          '-- Override any IDE shortcut below (works identically on Windows, macOS & Linux):',
          '-- mindforge.keymap("saveFile", "ctrl+s")      -- accepts ctrl+s or <C-s> or cmd+s',
          '-- mindforge.keymap("quickOpen", "<C-p>")',
          '-- mindforge.keymap("toggleWordWrap", "alt+z")',
        ];

  const excludeLua = (settings.excludePatterns ?? []).map((p) => `"${p}"`).join(', ');

  return [
    '-- MINDFORGE IDE — Live Neovim Lua Configuration',
    '-- Edit any option below and press Ctrl+S (or run :source) to apply immediately!',
    '-- Full settings reference: [[docs/Neovim Guide]] | JSON mirror: [[.mindforge/settings.json]]',
    '',
    `vim.g.mapleader = "${settings.leaderKey}"`,
    `vim.g.theme = "${settings.themeKind}"`,
    `vim.g.accent = ${settings.accentOverrides.accent ? `"${settings.accentOverrides.accent}"` : 'nil'}`,
    `vim.g.caret = "${settings.caretKind}"`,
    `vim.g.sound = "${settings.soundProfile}"`,
    `vim.g.sql_dialect = "${settings.sqlDialect}"`,
    `vim.g.lunaline_style = "${settings.lunaline.style}"`,
    `vim.g.wikilinks_in_comments = ${settings.wikilinksInComments}`,
    '',
    '-- Standard Neovim Editor Options',
    `vim.opt.number = ${settings.showLineNumbers}`,
    `vim.opt.relativenumber = ${settings.relativeLineNumbers}`,
    `vim.opt.tabstop = ${settings.tabSize}`,
    `vim.opt.fontsize = ${settings.fontSize}`,
    `vim.opt.zoom = ${Math.round(settings.zoomLevel * 100)}`,
    `vim.opt.font = "${settings.fontFamily}"`,
    `vim.opt.wrap = ${settings.wordWrap}`,
    `vim.opt.cursorline = ${settings.highlightActiveLine}`,
    `vim.opt.twilight = ${Boolean(settings.dimInactiveLines)}`,
    `vim.opt.selectionbg = ${settings.selectionBackground ? `"${settings.selectionBackground}"` : 'nil'}`,
    '',
    '-- Active IDE Extensions',
    ...pluginLines,
    '',
    '-- Custom Neovim Keymaps',
    ...kmLines,
    '',
    '-- IDE Shortcuts (Windows / macOS / Linux)',
    ...ideKeybindingLines,
    '',
    '-- Customizable IDE Layout, Status Bar & Behavior',
    'mindforge.setup({',
    `  inline_markdown = ${settings.inlineMode},`,
    `  caret_animations = ${settings.caretAnimations},`,
    `  caret_blink = ${settings.caretBlink},`,
    '})',
    '',
    'mindforge.ui({',
    `  sidebar = ${settings.sidebarOpen},`,
    `  sidebar_width = ${settings.sidebarWidth},`,
    `  statusbar = ${settings.lunaline.enabled},`,
    `  lunaline_color = "${settings.lunaline.colorMode}",`,
    `  show_cursor_pos = ${settings.lunaline.showCursorPos},`,
    `  show_progress = ${settings.lunaline.showProgress},`,
    `  show_word_count = ${settings.lunaline.showWordCount},`,
    `  zen = ${settings.zenMode},`,
    `  exclude = { ${excludeLua} },`,
    '})',
    '',
    '-- Integrated Terminal Configuration',
    'mindforge.terminal({',
    `  default_profile = ${settings.terminalDefaultProfile ? `"${settings.terminalDefaultProfile}"` : 'nil'},`,
    `  cursor_style = "${settings.terminalCursorStyle ?? 'block'}",`,
    `  cursor_blink = ${settings.terminalCursorBlink ?? true},`,
    `  font_size = ${settings.terminalFontSize ?? settings.fontSize ?? 13},`,
    `  scrollback = ${settings.terminalScrollback ?? 10000},`,
    `  confirm_kill_all = ${settings.terminalConfirmKillAll ?? true},`,
    '})',
    '',
  ].join('\n');
}

/**
 * Synchronizes a boolean `vim.opt.<key>` directive inside `.mindforge/init.lua` when toggled
 * from the Neovim command line (`Shift + :` / NvimCmdlinePopup):
 * - Turning OFF comments out an active `vim.opt.<key> = true` line (`-- vim.opt.<key> = true`).
 * - Turning ON uncomments `-- vim.opt.<key> = true`, flips `= false` to `= true`, or appends it.
 */
export function syncLuaBoolOptionInSource(
  luaSource: string,
  optKey: string,
  enabled: boolean
): string {
  const escaped = optKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const activeRe = new RegExp(`^([ \\t]*)((?:vim\\.opt|opt)\\.${escaped}\\s*=\\s*)(true|false)(.*)$`, 'm');
  const commentedRe = new RegExp(
    `^([ \\t]*)--[ \\t]*((?:vim\\.opt|opt)\\.${escaped}\\s*=\\s*)(true|false)(.*)$`,
    'm'
  );

  if (!enabled) {
    if (activeRe.test(luaSource)) {
      return luaSource.replace(activeRe, (_m, indent: string, lhs: string, val: string, tail: string) =>
        val === 'true' ? `${indent}-- ${lhs}true${tail}` : `${indent}${lhs}false${tail}`
      );
    }
    return luaSource;
  }

  // Enabling -> uncomment if commented out, or flip false -> true, or append cleanly
  if (commentedRe.test(luaSource)) {
    return luaSource.replace(commentedRe, `$1$2true$4`);
  }
  if (activeRe.test(luaSource)) {
    return luaSource.replace(activeRe, `$1$2true$4`);
  }
  const suffix = luaSource.endsWith('\n') ? '' : '\n';
  return `${luaSource}${suffix}vim.opt.${optKey} = true\n`;
}

/** Parses one `key = value` line inside `mindforge.terminal({ ... })`, returning 1 if applied. */
export function applyTerminalTableKey(
  cleanLine: string,
  settingsPatch: Partial<AppSettings>
): number {
  const kv = cleanLine.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+?)\s*,?$/);
  if (!kv) return 0;
  const [, k, vRaw] = kv;
  const v = vRaw.replace(/,$/, '').trim();
  const lowK = k.toLowerCase();

  if (lowK === 'cursor_style' || lowK === 'cursor') {
    const cs = unquote(v).toLowerCase();
    if (cs === 'block') {
      settingsPatch.terminalCursorStyle = 'block';
      return 1;
    }
    if (cs === 'bar' || cs === 'line') {
      settingsPatch.terminalCursorStyle = 'bar';
      return 1;
    }
    if (cs === 'underline') {
      settingsPatch.terminalCursorStyle = 'underline';
      return 1;
    }
    return 0;
  }
  if (lowK === 'cursor_blink' || lowK === 'blink') {
    const b = parseBool(v);
    if (b === null) return 0;
    settingsPatch.terminalCursorBlink = b;
    return 1;
  }
  if (lowK === 'font_size' || lowK === 'fontsize') {
    const num = Number(v);
    if (Number.isNaN(num) || num < 10 || num > 22) return 0;
    settingsPatch.terminalFontSize = Math.round(num);
    return 1;
  }
  if (lowK === 'scrollback') {
    const num = Number(v);
    if (Number.isNaN(num) || num < 1000 || num > 50000) return 0;
    settingsPatch.terminalScrollback = Math.round(num);
    return 1;
  }
  if (lowK === 'default_profile' || lowK === 'profile' || lowK === 'shell') {
    const raw = unquote(v).trim();
    settingsPatch.terminalDefaultProfile =
      v === 'nil' || raw === '' || raw === 'auto' ? null : raw;
    return 1;
  }
  if (lowK === 'confirm_kill_all') {
    const b = parseBool(v);
    if (b === null) return 0;
    settingsPatch.terminalConfirmKillAll = b;
    return 1;
  }
  return 0;
}

/** Detects known lazy.nvim plugin slugs like `"folke/tokyonight.nvim"` and maps to MindForge IDs. */
export function detectLazyPluginSlug(cleanLine: string): string | null {
  const lazyPlug = cleanLine.match(/["']([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+)["']/);
  if (!lazyPlug) return null;
  const slug = lazyPlug[1].toLowerCase();
  if (slug.includes('tokyonight')) return 'folke.tokyonight-pack';
  if (slug.includes('autopairs')) return 'windwp.nvim-autopairs';
  if (slug.includes('indent-blankline')) return 'lukas-reineke.indent-blankline';
  if (slug.includes('rainbow-delimiters')) return 'hiphish.rainbow-delimiters';
  if (slug.includes('gitsigns')) return 'lewis6991.gitsigns';
  if (slug.includes('todo-comments')) return 'folke.todo-comments';
  if (slug.includes('twilight')) return 'folke.twilight';
  return null;
}

