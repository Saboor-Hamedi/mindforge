import {
  AppSettings,
  CaretKind,
  CustomKeymap,
  EditorFont,
  LuaDiagnostic,
  LuaEvalResult,
  LunaStyle,
} from '../types';
import { parseThemeKind } from '../data/themes';
import { parseSoundProfile } from './soundEngine';

const VALID_CARETS: CaretKind[] = [
  'block', 'beam', 'underline', 'candle', 'fire', 'water', 'snow',
  'neon', 'rainbow', 'electric', 'comet', 'matrix', 'ice', 'glitch', 'heartbeat',
];

const VALID_LUNA_STYLES: LunaStyle[] = ['pill', 'powerline', 'floating', 'minimal'];

function stripLuaComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble && line[i - 1] !== '\\') inSingle = !inSingle;
    else if (ch === '"' && !inSingle && line[i - 1] !== '\\') inDouble = !inDouble;
    else if (ch === '-' && line[i + 1] === '-' && !inSingle && !inDouble) {
      return line.slice(0, i);
    }
  }
  return line;
}

function parseLuaValue(raw: string): string | number | boolean | null {
  const s = raw.trim().replace(/,$/, '').trim();
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'nil') return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  const strMatch = s.match(/^["']([\s\S]*)["']$/);
  if (strMatch) return strMatch[1];
  return s;
}

function resolveFont(val: string): EditorFont | null {
  const low = val.toLowerCase();
  if (low.includes('fira')) return 'Fira Code';
  if (low.includes('victor')) return 'Victor Mono';
  if (low.includes('jet')) return 'JetBrains Mono';
  return null;
}

export function evaluateLuaConfig(source: string): LuaEvalResult {
  const settingsPatch: Partial<AppSettings> = {};
  const lunalinePatch: Partial<AppSettings['lunaline']> = {};
  const accentPatch: Partial<AppSettings['accentOverrides']> = {};
  const keymaps: CustomKeymap[] = [];
  const plugins: string[] = [];
  const diagnostics: LuaDiagnostic[] = [];
  let leader = ' ';
  let appliedCount = 0;

  const lines = source.split('\n');
  let inSetupBlock = false;

  const applyKeyValue = (key: string, val: string | number | boolean | null, lineNum: number) => {
    switch (key) {
      case 'mapleader':
        if (typeof val === 'string' && val.length > 0) {
          leader = val;
          settingsPatch.leaderKey = val;
          appliedCount++;
        }
        break;
      case 'theme':
        if (typeof val === 'string') {
          const parsed = parseThemeKind(val);
          if (parsed) {
            settingsPatch.themeKind = parsed;
            appliedCount++;
          } else {
            diagnostics.push({ line: lineNum, severity: 'warning', message: `Unknown theme "${val}"` });
          }
        }
        break;
      case 'accent':
        if (val === null || val === '') {
          accentPatch.accent = null;
          appliedCount++;
        } else if (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim())) {
          accentPatch.accent = val.trim().toUpperCase();
          appliedCount++;
        } else {
          diagnostics.push({ line: lineNum, severity: 'warning', message: `Expected 6-digit hex color for accent (e.g. "#F43F5E")` });
        }
        break;
      case 'text_color':
        if (val === null || val === '') {
          accentPatch.text = null;
          appliedCount++;
        } else if (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim())) {
          accentPatch.text = val.trim().toUpperCase();
          appliedCount++;
        }
        break;
      case 'caret':
        if (typeof val === 'string' && VALID_CARETS.includes(val.toLowerCase() as CaretKind)) {
          settingsPatch.caretKind = val.toLowerCase() as CaretKind;
          appliedCount++;
        } else {
          diagnostics.push({ line: lineNum, severity: 'warning', message: `Unknown caret style "${String(val)}"` });
        }
        break;
      case 'mode':
        if (val === 'vim' || val === 'hybrid') {
          settingsPatch.editorInputMode = val;
          appliedCount++;
        } else {
          diagnostics.push({ line: lineNum, severity: 'warning', message: `Mode must be "vim" or "hybrid"` });
        }
        break;
      case 'sound':
        if (typeof val === 'string') {
          const sp = parseSoundProfile(val);
          if (sp) {
            settingsPatch.soundProfile = sp;
            appliedCount++;
          } else {
            diagnostics.push({ line: lineNum, severity: 'warning', message: `Unknown sound profile "${val}"` });
          }
        }
        break;
      case 'lunaline_style':
        if (typeof val === 'string' && VALID_LUNA_STYLES.includes(val.toLowerCase() as LunaStyle)) {
          lunalinePatch.style = val.toLowerCase() as LunaStyle;
          appliedCount++;
        }
        break;
      case 'lunaline':
        if (typeof val === 'boolean') {
          lunalinePatch.enabled = val;
          appliedCount++;
        }
        break;
      case 'wikilinks_in_comments':
        if (typeof val === 'boolean') {
          settingsPatch.wikilinksInComments = val;
          appliedCount++;
        }
        break;
      case 'number':
      case 'nu':
        if (typeof val === 'boolean') {
          settingsPatch.showLineNumbers = val;
          appliedCount++;
        }
        break;
      case 'relativenumber':
      case 'rnu':
        if (typeof val === 'boolean') {
          settingsPatch.relativeLineNumbers = val;
          appliedCount++;
        }
        break;
      case 'tabstop':
      case 'shiftwidth':
        if (typeof val === 'number' && val >= 2 && val <= 8) {
          settingsPatch.tabSize = Math.round(val);
          appliedCount++;
        }
        break;
      case 'fontsize':
      case 'font_size':
        if (typeof val === 'number' && val >= 11 && val <= 24) {
          settingsPatch.fontSize = Math.round(val);
          appliedCount++;
        }
        break;
      case 'zoom':
      case 'zoom_level':
        if (typeof val === 'number') {
          const normalized = val > 5 ? val / 100 : val;
          if (normalized >= 0.7 && normalized <= 2.0) {
            settingsPatch.zoomLevel = Math.round(normalized * 100) / 100;
            appliedCount++;
          }
        }
        break;
      case 'font':
        if (typeof val === 'string') {
          const f = resolveFont(val);
          if (f) {
            settingsPatch.fontFamily = f;
            appliedCount++;
          } else {
            diagnostics.push({ line: lineNum, severity: 'warning', message: `Unknown font "${val}". Use JetBrains Mono, Fira Code, or Victor Mono.` });
          }
        }
        break;
      case 'wrap':
        if (typeof val === 'boolean') {
          settingsPatch.wordWrap = val;
          appliedCount++;
        }
        break;
      case 'cursorline':
        if (typeof val === 'boolean') {
          settingsPatch.highlightActiveLine = val;
          appliedCount++;
        }
        break;
      case 'show_cmd_hud':
      case 'showcmd':
        if (typeof val === 'boolean') {
          settingsPatch.showCmdHud = val;
          appliedCount++;
        }
        break;
      case 'inline_markdown':
        if (typeof val === 'boolean') {
          settingsPatch.inlineMode = val;
          appliedCount++;
        }
        break;
      case 'caret_animations':
        if (typeof val === 'boolean') {
          settingsPatch.caretAnimations = val;
          appliedCount++;
        }
        break;
      case 'caret_blink':
        if (typeof val === 'boolean') {
          settingsPatch.caretBlink = val;
          appliedCount++;
        }
        break;
      default:
        diagnostics.push({ line: lineNum, severity: 'info', message: `Unrecognized option "${key}" ignored` });
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const stripped = stripLuaComment(lines[i]).trim();
    if (!stripped) continue;

    if (/^mindforge\.setup\s*\(\s*\{/.test(stripped)) {
      inSetupBlock = true;
      continue;
    }
    if (inSetupBlock) {
      if (/^\}\s*\)/.test(stripped)) {
        inSetupBlock = false;
        continue;
      }
      const kv = stripped.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+)$/);
      if (kv) {
        applyKeyValue(kv[1].toLowerCase(), parseLuaValue(kv[2]), lineNum);
      }
      continue;
    }

    // mindforge.plugin("plugin-id")
    const pluginMatch = stripped.match(/^mindforge\.plugin\s*\(\s*["']([^"']+)["']\s*\)/);
    if (pluginMatch) {
      if (!plugins.includes(pluginMatch[1])) plugins.push(pluginMatch[1]);
      appliedCount++;
      continue;
    }

    // vim.keymap.set("n", "<leader>w", ":w", { desc = "..." })
    const keymapMatch = stripped.match(
      /^vim\.keymap\.set\s*\(\s*["']([niv])["']\s*,\s*["']([^"']+)["']\s*,\s*["']([^"']+)["'](?:\s*,\s*\{\s*desc\s*=\s*["']([^"']+)["']\s*\})?\s*\)/
    );
    if (keymapMatch) {
      keymaps.push({
        mode: keymapMatch[1] as 'n' | 'i' | 'v',
        lhs: keymapMatch[2],
        rhs: keymapMatch[3],
        desc: keymapMatch[4],
      });
      appliedCount++;
      continue;
    }

    // vim.g.<key> = <value> or vim.opt.<key> = <value>
    const assignMatch = stripped.match(/^vim\.(?:g|opt|o|wo|bo)\.([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+)$/);
    if (assignMatch) {
      applyKeyValue(assignMatch[1].toLowerCase(), parseLuaValue(assignMatch[2]), lineNum);
      continue;
    }

    // Warn on likely typo in vim.* line
    if (stripped.startsWith('vim.')) {
      diagnostics.push({
        line: lineNum,
        severity: 'error',
        message: `Could not parse Lua directive: ${stripped.slice(0, 48)}`,
      });
    }
  }

  return {
    settingsPatch,
    lunalinePatch,
    accentPatch,
    keymaps,
    plugins,
    leader,
    appliedCount,
    diagnostics,
  };
}

export function serializeSettingsToLua(settings: AppSettings, keymaps: CustomKeymap[]): string {
  const accentVal = settings.accentOverrides.accent ? `"${settings.accentOverrides.accent}"` : 'nil';
  const keymapLines = keymaps.map(
    (k) =>
      `vim.keymap.set("${k.mode}", "${k.lhs}", "${k.rhs}"${k.desc ? `, { desc = "${k.desc}" }` : ''})`
  );
  const pluginLines = settings.installedPlugins
    .filter((id) => !settings.disabledPlugins.includes(id))
    .map((id) => `mindforge.plugin("${id}")`);

  return [
    '-- MINDFORGE IDE — Live Neovim Lua Configuration',
    '-- Edit any option below and press Ctrl+S (or run :source) to apply live!',
    '-- Reference docs: [[docs/Architecture]] | [[docs/Neovim Guide]]',
    '',
    `vim.g.mapleader = "${settings.leaderKey}"`,
    `vim.g.theme = "${settings.themeKind}"`,
    `vim.g.accent = ${accentVal}`,
    `vim.g.caret = "${settings.caretKind}"`,
    `vim.g.mode = "${settings.editorInputMode}"`,
    `vim.g.sound = "${settings.soundProfile}"`,
    `vim.g.lunaline_style = "${settings.lunaline.style}"`,
    `vim.g.wikilinks_in_comments = ${settings.wikilinksInComments}`,
    '',
    '-- Editor options (Neovim vim.opt syntax)',
    `vim.opt.number = ${settings.showLineNumbers}`,
    `vim.opt.relativenumber = ${settings.relativeLineNumbers}`,
    `vim.opt.tabstop = ${settings.tabSize}`,
    `vim.opt.fontsize = ${settings.fontSize}`,
    `vim.opt.zoom = ${settings.zoomLevel}`,
    `vim.opt.font = "${settings.fontFamily}"`,
    `vim.opt.wrap = ${settings.wordWrap}`,
    `vim.opt.cursorline = ${settings.highlightActiveLine}`,
    '',
    '-- Installed Marketplace Plugins (live-synced)',
    ...(pluginLines.length > 0 ? pluginLines : ['-- mindforge.plugin("python-intellisense")']),
    '',
    '-- Custom Normal-mode keymaps',
    ...(keymapLines.length > 0
      ? keymapLines
      : [
          'vim.keymap.set("n", "<leader>w", ":w", { desc = "Save active buffer" })',
          'vim.keymap.set("n", "<leader>g", ":graph", { desc = "Open Knowledge Graph" })',
          'vim.keymap.set("n", "<leader>p", ":plugins", { desc = "Open Plugin Marketplace" })',
          'vim.keymap.set("n", "<leader>t", ":term", { desc = "Toggle Embedded Terminal" })',
        ]),
    '',
    'mindforge.setup({',
    `  show_cmd_hud = ${settings.showCmdHud},`,
    `  inline_markdown = ${settings.inlineMode},`,
    `  caret_animations = ${settings.caretAnimations},`,
    `  caret_blink = ${settings.caretBlink},`,
    '})',
    '',
  ].join('\n');
}
