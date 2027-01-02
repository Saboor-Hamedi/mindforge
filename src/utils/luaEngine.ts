/**
 * luaEngine.ts
 * -----------------------------------------------------------------------------
 * Deterministic Neovim-compatible Lua configuration evaluator (`init.lua`).
 *
 * Architecture:
 * - Parsing helpers, module resolution, syntax validation, and serialization
 *   live in `luaEngineSerializer.ts` and are re-exported here for backwards
 *   compatibility so existing callers keep importing from `src/utils/luaEngine`.
 * - This module focuses exclusively on `evaluateLuaConfig()`: resolving aliases,
 *   recursing into `require("...")` modules with cycle protection, and applying
 *   `vim.opt`, `vim.g`, `vim.keymap.set`, and `mindforge.*` tables into a typed
 *   `LuaEvalResult` patch.
 */

import {
  AppSettings,
  CaretKind,
  CustomKeymap,
  LuaDiagnostic,
  LuaEvalResult,
  LunaColorMode,
  LunaStyle,
} from '../types';
import { parseThemeKind } from '../data/themes';
import { parseSoundProfile } from './soundEngine';
import { normalizeKeyCombo } from '../features/settings/utils/settingsKeybindings';
import {
  KNOWN_NEOVIM_COMPAT_OPTS,
  LuaEvalOptions,
  VALID_CARETS,
  VALID_LUNA_COLORS,
  VALID_LUNA_STYLES,
  applyTerminalTableKey,
  createWorkspaceLuaModuleResolver,
  detectLazyPluginSlug,
  parseBool,
  parseFont,
  parseModes,
  parseSqlDialect,
  serializeSettingsToLua,
  stripLuaInlineComment,
  syncLuaBoolOptionInSource,
  unquote,
  validateLuaSyntaxBalance,
} from './luaEngineSerializer';

// Re-export companion APIs so all external imports from `src/utils/luaEngine` remain stable.
export {
  createWorkspaceLuaModuleResolver,
  serializeSettingsToLua,
  syncLuaBoolOptionInSource,
  type LuaEvalOptions,
};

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
  type LuaTableBlockKind = 'none' | 'setup' | 'ui' | 'editor' | 'terminal' | 'breadcrumbs' | 'lazy' | 'keybindings';
  let activeTableBlock: LuaTableBlockKind = 'none';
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
    } else if (lowKey === 'breadcrumbs' || lowKey === 'showbreadcrumbs') {
      const b = parseBool(valRaw);
      if (b !== null) {
        settingsPatch.showBreadcrumbs = b;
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

    // Track mindforge.setup / ui / editor / terminal / breadcrumbs table blocks
    const blockStarts: Array<[RegExp, LuaTableBlockKind]> = [
      [/^mindforge\.setup\s*\(\s*\{/, 'setup'],
      [/^mindforge\.ui\s*\(\s*\{/, 'ui'],
      [/^mindforge\.editor\s*(?:\(\s*\{|=\s*\{)/, 'editor'],
      [/^mindforge\.terminal\s*(?:\(\s*\{|=\s*\{)/, 'terminal'],
      [/^mindforge\.breadcrumbs\s*(?:\(\s*\{|=\s*\{)/, 'breadcrumbs'],
    ];
    let enteredBlock = false;
    for (const [re, kind] of blockStarts) {
      if (re.test(clean)) {
        activeTableBlock = kind;
        tableBraceDepth = (clean.match(/\{/g)?.length ?? 0) - (clean.match(/\}/g)?.length ?? 0);
        if (tableBraceDepth <= 0) activeTableBlock = 'none';
        enteredBlock = true;
        break;
      }
    }
    if (enteredBlock) continue;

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
              diagnostics.push({ ...d, message: `[${resolved.path}:${d.line}] ${d.message}` });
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
          } else if (lowK === 'breadcrumbs' || lowK === 'show_breadcrumbs') {
            const b = parseBool(v);
            if (b !== null) {
              settingsPatch.showBreadcrumbs = b;
              appliedCount++;
            }
          } else if (lowK === 'breadcrumbs_file_path') {
            const fp = unquote(v).toLowerCase();
            if (fp === 'on' || fp === 'last' || fp === 'off') {
              settingsPatch.breadcrumbsFilePath = fp;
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
        appliedCount += applyTerminalTableKey(clean, settingsPatch);
      } else if (activeTableBlock === 'breadcrumbs') {
        const kv = clean.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+?)\s*,?$/);
        if (kv) {
          const lowK = kv[1].toLowerCase();
          const v = kv[2].replace(/,$/, '').trim();
          if (lowK === 'enabled' || lowK === 'show') {
            const b = parseBool(v);
            if (b !== null) {
              settingsPatch.showBreadcrumbs = b;
              appliedCount++;
            }
          } else if (lowK === 'file_path' || lowK === 'filepath') {
            const fp = unquote(v).toLowerCase();
            if (fp === 'on' || fp === 'last' || fp === 'off') {
              settingsPatch.breadcrumbsFilePath = fp;
              appliedCount++;
            }
          } else if (lowK === 'show_symbols' || lowK === 'symbols') {
            const b = parseBool(v);
            if (b !== null) {
              settingsPatch.breadcrumbsShowSymbols = b;
              appliedCount++;
            }
          } else if (lowK === 'show_icons' || lowK === 'icons') {
            const b = parseBool(v);
            if (b !== null) {
              settingsPatch.breadcrumbsShowIcons = b;
              appliedCount++;
            }
          } else if (lowK === 'close_on_select' || lowK === 'closeonselect') {
            const b = parseBool(v);
            if (b !== null) {
              settingsPatch.breadcrumbsCloseOnSelect = b;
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
        const detected = detectLazyPluginSlug(clean);
        if (detected) plugins.push(detected);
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

    // vim.keymap.set(mode | {modes}, lhs, rhs, opts?) OR vim.api.nvim_set_keymap(...)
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
        if (actionId) keybindingOverrides[actionId] = norm;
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

  validateLuaSyntaxBalance(source, diagnostics);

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
