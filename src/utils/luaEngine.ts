import {
  AppSettings,
  CaretKind,
  CustomKeymap,
  EditorFont,
  LuaDiagnostic,
  LuaEvalResult,
  LunaColorMode,
  LunaStyle,
  SqlDialect,
} from '../types';
import { parseThemeKind } from '../data/themes';
import { parseSoundProfile } from './soundEngine';
import { DEFAULT_KEYBINDINGS, normalizeKeyCombo } from '../features/settings/utils/settingsKeybindings';

const VALID_CARETS = new Set<CaretKind>([
  'block', 'beam', 'underline', 'candle', 'fire', 'water', 'snow',
  'neon', 'rainbow', 'electric', 'comet', 'matrix', 'ice', 'glitch', 'heartbeat',
]);

const VALID_LUNA_STYLES = new Set<LunaStyle>(['pill', 'powerline', 'floating', 'minimal']);
const VALID_LUNA_COLORS = new Set<LunaColorMode>(['dynamic', 'theme_accent', 'monochrome']);

function stripLuaInlineComment(line: string): string {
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

function unquote(val: string): string {
  const t = val.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  return t;
}

function parseBool(val: string): boolean | null {
  const low = val.trim().toLowerCase();
  if (low === 'true') return true;
  if (low === 'false') return false;
  return null;
}

function parseFont(val: string): EditorFont | null {
  const low = unquote(val).toLowerCase();
  if (low.includes('fira')) return 'Fira Code';
  if (low.includes('victor')) return 'Victor Mono';
  if (low.includes('jet') || low.includes('mono')) return 'JetBrains Mono';
  return null;
}

function parseSqlDialect(val: string): SqlDialect | null {
  const low = unquote(val).toLowerCase();
  if (low.includes('maria')) return 'mariadb';
  if (low.includes('mysql')) return 'mysql';
  if (low.includes('sqlite')) return 'sqlite';
  if (low.includes('pg') || low.includes('postgres')) return 'postgresql';
  return null;
}

function parseModes(rawMode: string): Array<'n' | 'i' | 'v'> {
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

// Known standard Neovim desktop options that don't need to error in web MINDFORGE
const KNOWN_NEOVIM_COMPAT_OPTS = new Set([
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
  /** Internal cycle-detection set for recursive require(). */
  _visited?: Set<string>;
  /** Internal recursion depth cap (max 8). */
  _depth?: number;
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
 * Evaluates Neovim-compatible Lua configuration (`init.lua`) cleanly and deterministically.
 * Supports:
 * - Modular `require("plugins.terminal")`, `require("config.keymaps")`, `local x = require("...")`
 * - Standard Neovim aliases: `local opt = vim.opt`, `local g = vim.g`, `local o = vim.o`
 * - `vim.opt.*`, `vim.o.*`, `vim.wo.*`, `vim.bo.*`, `vim.g.*`
 * - `vim.cmd("colorscheme ...")`, `vim.cmd.colorscheme("...")`, `vim.cmd("set ...")`
 * - `vim.keymap.set("n" | {"n","v"}, lhs, rhs, { desc = "..." })`
 * - `vim.api.nvim_set_keymap("n", lhs, rhs, { ... })`
 * - `mindforge.plugin("...")`, `mindforge.setup({ ... })`, `mindforge.ui({ ... })`,
 *   `mindforge.editor({ ... })`, `mindforge.terminal({ ... })`, `mindforge.keybindings({ ... })`
 * - Graceful non-blocking `info` notices for external desktop-only Neovim directives
 */
export function evaluateLuaConfig(source: string, options?: LuaEvalOptions): LuaEvalResult {
  const settingsPatch: Partial<AppSettings> = {};
  const lunalinePatch: Partial<AppSettings['lunaline']> = {};
  const accentPatch: Partial<AppSettings['accentOverrides']> = {};
  const keymaps: CustomKeymap[] = [];
  const keybindingOverrides: Record<string, string> = {};
  const plugins: string[] = [];
  const diagnostics: LuaDiagnostic[] = [];

  let leader = ' ';
  let appliedCount = 0;
  let activeTableBlock: 'none' | 'setup' | 'ui' | 'editor' | 'terminal' | 'lazy' | 'keybindings' = 'none';
  let tableBraceDepth = 0;
  const visitedModules = options?._visited ?? new Set<string>();
  const depth = options?._depth ?? 0;

  // Track user aliases like `local opt = vim.opt`, `local g = vim.g`, `local map = vim.keymap.set`
  const aliases = new Map<string, string>();

  const applyOptSetting = (key: string, valRaw: string, lineNo: number) => {
    const lowKey = key.toLowerCase();
    if (lowKey === 'number' || lowKey === 'nu') {
      const b = parseBool(valRaw);
      if (b !== null) {
        settingsPatch.showLineNumbers = b;
        appliedCount++;
      }
    } else if (lowKey === 'relativenumber' || lowKey === 'rnu') {
      const b = parseBool(valRaw);
      if (b !== null) {
        settingsPatch.relativeLineNumbers = b;
        appliedCount++;
      }
    } else if (lowKey === 'wrap') {
      const b = parseBool(valRaw);
      if (b !== null) {
        settingsPatch.wordWrap = b;
        appliedCount++;
      }
    } else if (lowKey === 'tabstop' || lowKey === 'shiftwidth' || lowKey === 'softtabstop') {
      const num = Number(valRaw);
      if (!Number.isNaN(num) && num >= 2 && num <= 8) {
        settingsPatch.tabSize = Math.round(num);
        appliedCount++;
      }
    } else if (lowKey === 'fontsize' || lowKey === 'font_size') {
      const num = Number(valRaw);
      if (!Number.isNaN(num) && num >= 11 && num <= 22) {
        settingsPatch.fontSize = Math.round(num);
        appliedCount++;
      }
    } else if (lowKey === 'guifont') {
      const rawFont = unquote(valRaw);
      const parsedFont = parseFont(rawFont);
      if (parsedFont) {
        settingsPatch.fontFamily = parsedFont;
        appliedCount++;
      }
      const sizeMatch = rawFont.match(/:h(\d+)/i);
      if (sizeMatch) {
        const sz = Number(sizeMatch[1]);
        if (sz >= 11 && sz <= 22) {
          settingsPatch.fontSize = sz;
          appliedCount++;
        }
      }
    } else if (lowKey === 'zoom' || lowKey === 'zoom_level') {
      const num = Number(valRaw);
      if (!Number.isNaN(num)) {
        const normalized = num > 10 ? num / 100 : num;
        if (normalized >= 0.7 && normalized <= 2.0) {
          settingsPatch.zoomLevel = Math.round(normalized * 10) / 10;
          appliedCount++;
        }
      }
    } else if (lowKey === 'font' || lowKey === 'fontfamily') {
      const f = parseFont(valRaw);
      if (f) {
        settingsPatch.fontFamily = f;
        appliedCount++;
      } else {
        diagnostics.push({
          line: lineNo,
          severity: 'info',
          message: `Font ${valRaw} not bundled in web runtime — kept active monospace font.`,
        });
      }
    } else if (lowKey === 'cursorline' || lowKey === 'cul') {
      const b = parseBool(valRaw);
      if (b !== null) {
        settingsPatch.highlightActiveLine = b;
        appliedCount++;
      }
    } else if (lowKey === 'twilight' || lowKey === 'dim_inactive' || lowKey === 'diminactivelines') {
      const b = parseBool(valRaw);
      if (b !== null) {
        settingsPatch.dimInactiveLines = b;
        appliedCount++;
      }
    } else if (lowKey === 'showcmd') {
      const b = parseBool(valRaw);
      if (b !== null) {
        settingsPatch.showCmdHud = b;
        appliedCount++;
      }
    } else if (lowKey === 'selectionbg' || lowKey === 'selection_bg' || lowKey === 'visualbg') {
      const rawSel = unquote(valRaw);
      settingsPatch.selectionBackground =
        !rawSel || rawSel === 'nil' || rawSel === 'none' || rawSel === 'default' ? null : rawSel;
      appliedCount++;
    } else if (KNOWN_NEOVIM_COMPAT_OPTS.has(lowKey)) {
      // Standard Neovim desktop option — accept gracefully without red errors
      diagnostics.push({
        line: lineNo,
        severity: 'info',
        message: `Neovim compat: vim.opt.${key} acknowledged (browser IDE manages this automatically).`,
      });
    } else {
      diagnostics.push({
        line: lineNo,
        severity: 'info',
        message: `Neovim option vim.opt.${key} is not mapped in MINDFORGE — safely ignored.`,
      });
    }
  };

  const applyGlobalSetting = (key: string, valRaw: string, lineNo: number) => {
    const lowKey = key.toLowerCase();
    if (lowKey === 'mapleader' || lowKey === 'maplocalleader') {
      const str = unquote(valRaw);
      if (str.length > 0) {
        leader = str;
        settingsPatch.leaderKey = str;
        appliedCount++;
      }
    } else if (lowKey === 'theme' || lowKey === 'colorscheme') {
      const parsed = parseThemeKind(unquote(valRaw));
      if (parsed) {
        settingsPatch.themeKind = parsed;
        appliedCount++;
      } else {
        diagnostics.push({
          line: lineNo,
          severity: 'warning',
          message: `Theme "${unquote(valRaw)}" not found — try ayu, tokyonight, dracula, catppuccin, nord, gruvbox.`,
        });
      }
    } else if (lowKey === 'accent') {
      const hex = unquote(valRaw);
      if (hex === 'nil' || hex === 'none' || hex === '') {
        accentPatch.accent = null;
        appliedCount++;
      } else if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
        accentPatch.accent = hex;
        appliedCount++;
      } else {
        diagnostics.push({
          line: lineNo,
          severity: 'warning',
          message: `vim.g.accent expects a 6-digit hex color like "#F43F5E" or nil.`,
        });
      }
    } else if (lowKey === 'caret') {
      const c = unquote(valRaw).toLowerCase() as CaretKind;
      if (VALID_CARETS.has(c)) {
        settingsPatch.caretKind = c;
        appliedCount++;
      } else {
        diagnostics.push({
          line: lineNo,
          severity: 'warning',
          message: `Unknown caret "${c}". Valid styles: neon, beam, block, fire, water, electric, matrix.`,
        });
      }
    } else if (lowKey === 'sound') {
      const sp = parseSoundProfile(unquote(valRaw));
      if (sp) {
        settingsPatch.soundProfile = sp;
        appliedCount++;
      }
    } else if (lowKey === 'lunaline_style') {
      const st = unquote(valRaw).toLowerCase() as LunaStyle;
      if (VALID_LUNA_STYLES.has(st)) {
        lunalinePatch.style = st;
        appliedCount++;
      }
    } else if (lowKey === 'wikilinks_in_comments') {
      const b = parseBool(valRaw);
      if (b !== null) {
        settingsPatch.wikilinksInComments = b;
        appliedCount++;
      }
    } else if (lowKey === 'sql_dialect') {
      const d = parseSqlDialect(valRaw);
      if (d) {
        settingsPatch.sqlDialect = d;
        appliedCount++;
      }
    } else {
      diagnostics.push({
        line: lineNo,
        severity: 'info',
        message: `Global vim.g.${key} preserved (no MINDFORGE override needed).`,
      });
    }
  };

  const lines = source.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    let clean = stripLuaInlineComment(lines[i]);
    if (!clean) continue;

    // Track local aliases: `local opt = vim.opt`, `local g = vim.g`, `local keymap = vim.keymap.set`
    const aliasMatch = clean.match(
      /^local\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(vim\.(?:opt|o|wo|bo|g|keymap\.set|api\.nvim_set_keymap))$/
    );
    if (aliasMatch) {
      aliases.set(aliasMatch[1], aliasMatch[2]);
      continue;
    }

    // Resolve aliases at start of line
    for (const [alias, target] of aliases.entries()) {
      if (clean.startsWith(`${alias}.`) || clean.startsWith(`${alias}(`)) {
        clean = target + clean.slice(alias.length);
        break;
      }
    }

    // Track mindforge.setup({ ... }) and mindforge.ui({ ... }) table blocks
    if (/^mindforge\.setup\s*\(\s*\{/.test(clean)) {
      activeTableBlock = 'setup';
      tableBraceDepth = (clean.match(/\{/g)?.length ?? 0) - (clean.match(/\}/g)?.length ?? 0);
      if (tableBraceDepth <= 0) activeTableBlock = 'none';
      continue;
    }
    if (/^mindforge\.ui\s*\(\s*\{/.test(clean)) {
      activeTableBlock = 'ui';
      tableBraceDepth = (clean.match(/\{/g)?.length ?? 0) - (clean.match(/\}/g)?.length ?? 0);
      if (tableBraceDepth <= 0) activeTableBlock = 'none';
      continue;
    }
    if (/^mindforge\.editor\s*(?:\(\s*\{|=\s*\{)/.test(clean)) {
      activeTableBlock = 'editor';
      tableBraceDepth = (clean.match(/\{/g)?.length ?? 0) - (clean.match(/\}/g)?.length ?? 0);
      if (tableBraceDepth <= 0) activeTableBlock = 'none';
      continue;
    }
    if (/^mindforge\.terminal\s*(?:\(\s*\{|=\s*\{)/.test(clean)) {
      activeTableBlock = 'terminal';
      tableBraceDepth = (clean.match(/\{/g)?.length ?? 0) - (clean.match(/\}/g)?.length ?? 0);
      if (tableBraceDepth <= 0) activeTableBlock = 'none';
      continue;
    }

    // Modular `require("plugins.terminal")` / `local m = require("...")` / `pcall(require, "...")`
    const reqMatch =
      clean.match(/^(?:local\s+[a-zA-Z_][a-zA-Z0-9_]*\s*=\s*)?require\s*\(\s*["']([^"']+)["']\s*\)/) ||
      clean.match(/^(?:local\s+[^=]+=\s*)?pcall\s*\(\s*require\s*,\s*["']([^"']+)["']\s*\)/);
    if (reqMatch) {
      const modName = reqMatch[1].trim();
      const resolved = options?.resolveModule?.(modName) ?? null;
      if (resolved) {
        const modKey = resolved.path.toLowerCase();
        if (visitedModules.has(modKey) || depth >= 8) {
          diagnostics.push({
            line: lineNo,
            severity: 'warning',
            message: `Skipped circular or deeply nested require("${modName}")`,
          });
        } else {
          const nextVisited = new Set(visitedModules);
          nextVisited.add(modKey);
          const sub = evaluateLuaConfig(resolved.content, {
            resolveModule: options?.resolveModule,
            _visited: nextVisited,
            _depth: depth + 1,
          });
          Object.assign(settingsPatch, sub.settingsPatch);
          Object.assign(lunalinePatch, sub.lunalinePatch);
          Object.assign(accentPatch, sub.accentPatch);
          if (sub.leader && sub.leader !== ' ') leader = sub.leader;
          for (const km of sub.keymaps) keymaps.push(km);
          if (sub.keybindingOverrides) Object.assign(keybindingOverrides, sub.keybindingOverrides);
          for (const p of sub.plugins) {
            if (!plugins.includes(p)) plugins.push(p);
          }
          appliedCount += sub.appliedCount;
          for (const d of sub.diagnostics) {
            if (d.severity !== 'info') {
              diagnostics.push({
                ...d,
                message: `[${resolved.path}:${d.line}] ${d.message}`,
              });
            }
          }
        }
        continue;
      }
      if (clean.includes('{')) {
        const delta = (clean.match(/\{/g)?.length ?? 0) - (clean.match(/\}/g)?.length ?? 0);
        if (delta > 0) {
          activeTableBlock = 'lazy';
          tableBraceDepth = delta;
        }
      }
      diagnostics.push({
        line: lineNo,
        severity: 'info',
        message: `External Neovim require("${modName}") detected — handled gracefully in compatibility mode.`,
      });
      continue;
    }

    if (activeTableBlock !== 'none') {
      const openCount = clean.match(/\{/g)?.length ?? 0;
      const closeCount = clean.match(/\}/g)?.length ?? 0;
      tableBraceDepth += openCount - closeCount;

      if (activeTableBlock === 'setup' || activeTableBlock === 'ui' || activeTableBlock === 'editor') {
        const kv = clean.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+?)\s*,?$/);
        if (kv) {
          const [, k, vRaw] = kv;
          const v = vRaw.replace(/,$/, '').trim();
          const lowK = k.toLowerCase();
          if (lowK === 'theme') applyGlobalSetting('theme', v, lineNo);
          else if (lowK === 'accent') applyGlobalSetting('accent', v, lineNo);
          else if (lowK === 'caret') applyGlobalSetting('caret', v, lineNo);
          else if (lowK === 'mode' || lowK === 'input_mode') applyGlobalSetting('mode', v, lineNo);
          else if (lowK === 'sound') applyGlobalSetting('sound', v, lineNo);
          else if (lowK === 'sql_dialect') applyGlobalSetting('sql_dialect', v, lineNo);
          else if (lowK === 'font') applyOptSetting('font', v, lineNo);
          else if (lowK === 'fontsize' || lowK === 'font_size') applyOptSetting('fontsize', v, lineNo);
          else if (lowK === 'zoom') applyOptSetting('zoom', v, lineNo);
          else if (lowK === 'tabstop' || lowK === 'tab_size') applyOptSetting('tabstop', v, lineNo);
          else if (lowK === 'number') applyOptSetting('number', v, lineNo);
          else if (lowK === 'relativenumber') applyOptSetting('relativenumber', v, lineNo);
          else if (lowK === 'wrap') applyOptSetting('wrap', v, lineNo);
          else if (lowK === 'cursorline') applyOptSetting('cursorline', v, lineNo);
          else if (lowK === 'dim_inactive_lines' || lowK === 'twilight') applyOptSetting('twilight', v, lineNo);
          else if (lowK === 'selection_bg' || lowK === 'selectionbg') applyOptSetting('selectionbg', v, lineNo);
          else if (lowK === 'auto_save') {
            const b = parseBool(v);
            if (b !== null) {
              settingsPatch.autoSave = b;
              appliedCount++;
            }
          } else if (lowK === 'sidebar_font_size') {
            const num = Number(v);
            if (!Number.isNaN(num) && num >= 10 && num <= 20) {
              settingsPatch.sidebarFontSize = Math.round(num);
              appliedCount++;
            }
          } else if (lowK === 'inline_markdown') {
            const b = parseBool(v);
            if (b !== null) {
              settingsPatch.inlineMode = b;
              appliedCount++;
            }
          } else if (lowK === 'show_cmd_hud') {
            const b = parseBool(v);
            // Respect explicit vim.opt.showcmd if already set earlier in init.lua
            if (b !== null && settingsPatch.showCmdHud === undefined) {
              settingsPatch.showCmdHud = b;
              appliedCount++;
            }
          } else if (lowK === 'caret_animations') {
            const b = parseBool(v);
            if (b !== null) {
              settingsPatch.caretAnimations = b;
              appliedCount++;
            }
          } else if (lowK === 'caret_blink') {
            const b = parseBool(v);
            if (b !== null) {
              settingsPatch.caretBlink = b;
              appliedCount++;
            }
          } else if (lowK === 'sidebar') {
            const b = parseBool(v);
            if (b !== null) {
              settingsPatch.sidebarOpen = b;
              appliedCount++;
            }
          } else if (lowK === 'sidebar_width') {
            const num = Number(v);
            if (!Number.isNaN(num) && num >= 180 && num <= 420) {
              settingsPatch.sidebarWidth = Math.round(num);
              appliedCount++;
            }
          } else if (lowK === 'zen') {
            const b = parseBool(v);
            if (b !== null) {
              settingsPatch.zenMode = b;
              appliedCount++;
            }
          } else if (lowK === 'statusbar' || lowK === 'lunaline') {
            const b = parseBool(v);
            if (b !== null) {
              lunalinePatch.enabled = b;
              appliedCount++;
            }
          } else if (lowK === 'lunaline_style') {
            const st = unquote(v).toLowerCase() as LunaStyle;
            if (VALID_LUNA_STYLES.has(st)) {
              lunalinePatch.style = st;
              appliedCount++;
            }
          } else if (lowK === 'lunaline_color') {
            const cm = unquote(v).toLowerCase() as LunaColorMode;
            if (VALID_LUNA_COLORS.has(cm)) {
              lunalinePatch.colorMode = cm;
              appliedCount++;
            }
          } else if (lowK === 'show_cursor_pos') {
            const b = parseBool(v);
            if (b !== null) {
              lunalinePatch.showCursorPos = b;
              appliedCount++;
            }
          } else if (lowK === 'show_progress') {
            const b = parseBool(v);
            if (b !== null) {
              lunalinePatch.showProgress = b;
              appliedCount++;
            }
          } else if (lowK === 'show_word_count') {
            const b = parseBool(v);
            if (b !== null) {
              lunalinePatch.showWordCount = b;
              appliedCount++;
            }
          } else if (lowK === 'exclude' && v.startsWith('{') && v.endsWith('}')) {
            const items = v
              .slice(1, -1)
              .split(',')
              .map((s) => unquote(s).trim())
              .filter(Boolean);
            if (items.length > 0) {
              settingsPatch.excludePatterns = items;
              appliedCount++;
            }
          }
        }
      } else if (activeTableBlock === 'terminal') {
        const kv = clean.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+?)\s*,?$/);
        if (kv) {
          const [, k, vRaw] = kv;
          const v = vRaw.replace(/,$/, '').trim();
          const lowK = k.toLowerCase();
          if (lowK === 'cursor_style' || lowK === 'cursor') {
            const cs = unquote(v).toLowerCase();
            if (cs === 'block') {
              settingsPatch.terminalCursorStyle = 'block';
              appliedCount++;
            } else if (cs === 'bar' || cs === 'line') {
              settingsPatch.terminalCursorStyle = 'bar';
              appliedCount++;
            } else if (cs === 'underline') {
              settingsPatch.terminalCursorStyle = 'underline';
              appliedCount++;
            }
          } else if (lowK === 'cursor_blink' || lowK === 'blink') {
            const b = parseBool(v);
            if (b !== null) {
              settingsPatch.terminalCursorBlink = b;
              appliedCount++;
            }
          } else if (lowK === 'font_size' || lowK === 'fontsize') {
            const num = Number(v);
            if (!Number.isNaN(num) && num >= 10 && num <= 22) {
              settingsPatch.terminalFontSize = Math.round(num);
              appliedCount++;
            }
          } else if (lowK === 'scrollback') {
            const num = Number(v);
            if (!Number.isNaN(num) && num >= 1000 && num <= 50000) {
              settingsPatch.terminalScrollback = Math.round(num);
              appliedCount++;
            }
          } else if (lowK === 'default_profile' || lowK === 'profile' || lowK === 'shell') {
            const raw = unquote(v).trim();
            if (v === 'nil' || raw === '' || raw === 'auto') {
              settingsPatch.terminalDefaultProfile = null;
            } else {
              settingsPatch.terminalDefaultProfile = raw;
            }
            appliedCount++;
          } else if (lowK === 'confirm_kill_all') {
            const b = parseBool(v);
            if (b !== null) {
              settingsPatch.terminalConfirmKillAll = b;
              appliedCount++;
            }
          }
        }
      } else if (activeTableBlock === 'keybindings') {
        const body = clean.includes('}') ? clean.slice(0, clean.indexOf('}')) : clean;
        for (const pair of body.split(',')) {
          const kv = pair.match(/^\s*([a-zA-Z0-9_]+)\s*=\s*["']([^"']*)["']/);
          if (kv) {
            const actionId = kv[1].trim();
            const norm = kv[2].trim() ? normalizeKeyCombo(kv[2].trim()) : '';
            keybindingOverrides[actionId] = norm;
            appliedCount++;
          }
        }
      } else if (activeTableBlock === 'lazy') {
        // Detect recognizable plugin strings inside lazy.nvim tables like `"folke/tokyonight.nvim"`
        const lazyPlug = clean.match(/["']([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+)["']/);
        if (lazyPlug) {
          const slug = lazyPlug[1].toLowerCase();
          if (slug.includes('tokyonight')) plugins.push('folke.tokyonight-pack');
          else if (slug.includes('autopairs')) plugins.push('windwp.nvim-autopairs');
          else if (slug.includes('indent-blankline')) plugins.push('lukas-reineke.indent-blankline');
          else if (slug.includes('rainbow-delimiters')) plugins.push('hiphish.rainbow-delimiters');
          else if (slug.includes('gitsigns')) plugins.push('lewis6991.gitsigns');
          else if (slug.includes('todo-comments')) plugins.push('folke.todo-comments');
          else if (slug.includes('twilight')) plugins.push('folke.twilight');
        }
      }

      if (tableBraceDepth <= 0) {
        activeTableBlock = 'none';
        tableBraceDepth = 0;
      }
      continue;
    }

    // mindforge.keymap("actionId", "ctrl+s" | "<C-s>")
    const mfKeymapMatch = clean.match(
      /^mindforge\.keymap\s*\(\s*["']([^"']+)["']\s*,\s*["']([^"']*)["']\s*\)/
    );
    if (mfKeymapMatch) {
      const actionId = mfKeymapMatch[1].trim();
      const rawCombo = mfKeymapMatch[2].trim();
      const norm = rawCombo ? normalizeKeyCombo(rawCombo) : '';
      if (actionId) {
        keybindingOverrides[actionId] = norm;
        appliedCount++;
      }
      continue;
    }

    // mindforge.keybindings({ saveFile = "<C-s>", quickOpen = "ctrl+p" })
    if (/^mindforge\.keybindings\s*\(\s*\{/.test(clean)) {
      activeTableBlock = 'keybindings';
      const inner = clean.slice(clean.indexOf('{') + 1);
      const closesHere = inner.includes('}');
      const body = closesHere ? inner.slice(0, inner.indexOf('}')) : inner;
      for (const pair of body.split(',')) {
        const kv = pair.match(/^\s*([a-zA-Z0-9_]+)\s*=\s*["']([^"']*)["']/);
        if (kv) {
          const actionId = kv[1].trim();
          const norm = kv[2].trim() ? normalizeKeyCombo(kv[2].trim()) : '';
          keybindingOverrides[actionId] = norm;
          appliedCount++;
        }
      }
      if (closesHere) {
        activeTableBlock = 'none';
        tableBraceDepth = 0;
      } else {
        tableBraceDepth = 1;
      }
      continue;
    }

    // mindforge.plugin("...")
    const pluginMatch = clean.match(/^mindforge\.plugin\s*\(\s*["']([^"']+)["']\s*\)/);
    if (pluginMatch) {
      const pluginId = pluginMatch[1].trim();
      if (pluginId && !plugins.includes(pluginId)) {
        plugins.push(pluginId);
        appliedCount++;
      }
      continue;
    }

    // vim.cmd.colorscheme("tokyonight") or vim.cmd("colorscheme tokyonight") or vim.cmd[[colorscheme dracula]]
    const cmdColorMatch =
      clean.match(/^vim\.cmd\.colorscheme\s*\(\s*["']([^"']+)["']\s*\)/) ||
      clean.match(/^vim\.cmd\s*(?:\(\s*["']|\[\[)\s*colorscheme\s+([^\s"'\]\)]+)/);
    if (cmdColorMatch) {
      applyGlobalSetting('theme', `"${cmdColorMatch[1]}"`, lineNo);
      continue;
    }

    // vim.cmd("set relativenumber") / vim.cmd("set nowrap")
    const cmdSetMatch = clean.match(/^vim\.cmd\s*\(\s*["']set\s+([^"']+)["']\s*\)/);
    if (cmdSetMatch) {
      const arg = cmdSetMatch[1].trim().toLowerCase();
      if (arg === 'number' || arg === 'nu') applyOptSetting('number', 'true', lineNo);
      else if (arg === 'nonumber' || arg === 'nonu') applyOptSetting('number', 'false', lineNo);
      else if (arg === 'relativenumber' || arg === 'rnu') applyOptSetting('relativenumber', 'true', lineNo);
      else if (arg === 'norelativenumber' || arg === 'nornu') applyOptSetting('relativenumber', 'false', lineNo);
      else if (arg === 'wrap') applyOptSetting('wrap', 'true', lineNo);
      else if (arg === 'nowrap') applyOptSetting('wrap', 'false', lineNo);
      continue;
    }

    // vim.keymap.set(mode | {modes}, lhs, rhs, opts?) OR vim.api.nvim_set_keymap(mode, lhs, rhs, opts?)
    const kmMatch =
      clean.match(
        /^vim\.keymap\.set\s*\(\s*(\{[^}]+\}|["'][niv]["'])\s*,\s*["']([^"']+)["']\s*,\s*["']([^"']+)["'](?:\s*,\s*\{([^}]*)\})?\s*\)/
      ) ||
      clean.match(
        /^vim\.api\.nvim_set_keymap\s*\(\s*(["'][niv]["'])\s*,\s*["']([^"']+)["']\s*,\s*["']([^"']+)["'](?:\s*,\s*\{([^}]*)\})?\s*\)/
      );
    if (kmMatch) {
      const modes = parseModes(kmMatch[1]);
      const lhs = kmMatch[2];
      const rhs = kmMatch[3].replace(/<CR>$/i, '');
      const opts = kmMatch[4] ?? '';
      const descMatch = opts.match(/desc\s*=\s*["']([^"']+)["']/);
      if (/^mindforge:/i.test(rhs)) {
        const actionId = rhs.replace(/^mindforge:/i, '').trim();
        const norm = lhs ? normalizeKeyCombo(lhs) : '';
        if (actionId) {
          keybindingOverrides[actionId] = norm;
        }
      } else {
        for (const mode of modes) {
          keymaps.push({ mode, lhs, rhs, desc: descMatch?.[1] });
        }
      }
      appliedCount++;
      continue;
    }

    // vim.opt.* / vim.o.* / vim.wo.* / vim.bo.*
    const optMatch = clean.match(/^vim\.(?:opt|o|wo|bo)\.([a-zA-Z0-9_]+)\s*=\s*(.+)$/);
    if (optMatch) {
      applyOptSetting(optMatch[1], optMatch[2].trim(), lineNo);
      continue;
    }

    // vim.opt.foo:append(...) — standard Neovim list option modifier, silently accepted
    if (/^vim\.opt\.[a-zA-Z0-9_]+:(?:append|prepend|remove)\s*\(/.test(clean)) {
      continue;
    }

    // vim.g.*
    const gMatch = clean.match(/^vim\.g\.([a-zA-Z0-9_]+)\s*=\s*(.+)$/);
    if (gMatch) {
      applyGlobalSetting(gMatch[1], gMatch[2].trim(), lineNo);
      continue;
    }

    // Standard Neovim API directives (autocmds, highlights, lsp, diagnostics, require) — silently preserved
    if (/^(?:vim\.(?:api|diagnostic|lsp|fn|treesitter|cmd|loop|uv|schedule|defer_fn)|pcall|require)\b/.test(clean)) {
      continue;
    }
  }

  // Lightweight syntax sanity check (unclosed quotes & unbalanced braces/parens)
  // so broken edits are caught clearly on save without false-positiving valid Lua configs.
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
      message: braceDepth > 0 ? 'Unclosed `{` table brace in init.lua' : 'Unexpected closing `}` brace in init.lua',
    });
  }
  if (parenDepth !== 0) {
    diagnostics.push({
      line: rawLines.length,
      severity: 'error',
      message: parenDepth > 0 ? 'Unclosed `(` parenthesis in init.lua' : 'Unexpected closing `)` parenthesis in init.lua',
    });
  }

  return {
    settingsPatch,
    lunalinePatch,
    accentPatch,
    keymaps,
    keybindingOverrides,
    plugins,
    leader,
    appliedCount,
    diagnostics,
  };
}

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
  const commentedRe = new RegExp(`^([ \\t]*)--[ \\t]*((?:vim\\.opt|opt)\\.${escaped}\\s*=\\s*)(true|false)(.*)$`, 'm');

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
