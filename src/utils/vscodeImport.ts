import {
  AppSettings,
  CaretKind,
  CodeDiagnostic,
  EditorFont,
  EditorInputMode,
  IdeKeybinding,
  KeybindingActionId,
  LunaColorMode,
  LunaStyle,
  SoundProfile,
  SqlDialect,
  ThemeKind,
} from '../types';
import { ALL_THEME_KINDS, parseThemeKind } from '../data/themes';
import { parseSoundProfile } from './soundEngine';

export interface SettingSchemaDoc {
  key: string;
  luaKey: string;
  category: 'Appearance' | 'Editor' | 'Neovim & Caret' | 'Layout & Status Bar' | 'SQL & Privacy' | 'Extensions';
  label: string;
  type: 'string' | 'number' | 'boolean' | 'enum' | 'object';
  defaultValue: string;
  enumValues?: string[];
  description: string;
  vscodeCompatible: boolean;
}

const VALID_CARETS: CaretKind[] = [
  'block', 'beam', 'underline', 'candle', 'fire', 'water', 'snow',
  'neon', 'rainbow', 'electric', 'comet', 'matrix', 'ice', 'glitch', 'heartbeat',
];

const VALID_SOUNDS: SoundProfile[] = ['off', 'thocky', 'clacky', 'creamy', 'marbly', 'poppy', 'clicky'];
const VALID_FONTS: EditorFont[] = ['JetBrains Mono', 'Fira Code', 'Victor Mono'];
const VALID_LUNA_STYLES: LunaStyle[] = ['pill', 'powerline', 'floating', 'minimal'];
const VALID_LUNA_COLORS: LunaColorMode[] = ['dynamic', 'theme_accent', 'monochrome'];
const VALID_SQL_DIALECTS: SqlDialect[] = ['postgresql', 'mariadb', 'mysql', 'sqlite'];

/**
 * Single source of truth for EVERY customizable setting in MINDFORGE IDE.
 * Powers:
 *  1) Live JSON LSP autocompletion in .mindforge/settings.json
 *  2) Live JSONC diagnostics & validation inside CodeEditor
 *  3) Complete searchable Settings Reference in DocsHubView
 */
export const SETTINGS_SCHEMA_DOCS: SettingSchemaDoc[] = [
  // Appearance
  {
    key: 'workbench.colorTheme',
    luaKey: 'vim.g.theme',
    category: 'Appearance',
    label: 'Color Theme',
    type: 'enum',
    defaultValue: '"ayu"',
    enumValues: ALL_THEME_KINDS,
    description: 'Active IDE color palette. Supports all 23 built-in & Neovim pack themes (plus VS Code theme names like "Tokyo Night", "Catppuccin Mocha", "Dracula", "Nord").',
    vscodeCompatible: true,
  },
  {
    key: 'workbench.colorCustomizations',
    luaKey: 'vim.g.accent',
    category: 'Appearance',
    label: 'Accent Color Override',
    type: 'object',
    defaultValue: '{ "focusBorder": "#F43F5E" }',
    description: 'Override the IDE primary accent via focusBorder / statusBar.background / activityBarBadge.background hex values.',
    vscodeCompatible: true,
  },
  {
    key: 'mindforge.accent',
    luaKey: 'vim.g.accent',
    category: 'Appearance',
    label: 'Direct Accent Hex',
    type: 'string',
    defaultValue: 'null',
    description: 'Hex color string (e.g. "#38BDF8") overriding the theme accent, or null to restore theme default.',
    vscodeCompatible: false,
  },
  {
    key: 'mindforge.sound',
    luaKey: 'vim.g.sound',
    category: 'Appearance',
    label: 'Mechanical Key Sound',
    type: 'enum',
    defaultValue: '"off"',
    enumValues: VALID_SOUNDS,
    description: 'Synthesized Web Audio mechanical keyboard acoustics played on each keystroke.',
    vscodeCompatible: false,
  },

  // Editor
  {
    key: 'editor.fontFamily',
    luaKey: 'vim.opt.font',
    category: 'Editor',
    label: 'Editor Font Family',
    type: 'enum',
    defaultValue: '"JetBrains Mono"',
    enumValues: VALID_FONTS,
    description: 'Monospace coding typeface with ligatures. Recognizes JetBrains Mono, Fira Code, and Victor Mono.',
    vscodeCompatible: true,
  },
  {
    key: 'editor.fontSize',
    luaKey: 'vim.opt.fontsize',
    category: 'Editor',
    label: 'Editor Font Size',
    type: 'number',
    defaultValue: '14',
    description: 'Base code editor font size in pixels (11–22).',
    vscodeCompatible: true,
  },
  {
    key: 'window.zoomLevel',
    luaKey: 'vim.opt.zoom',
    category: 'Editor',
    label: 'Editor Zoom Level',
    type: 'number',
    defaultValue: '0',
    description: 'VS Code-compatible relative zoom offset (0 = 100%, 1 = 110%, -1 = 90%). Preserves open autocomplete state while zooming.',
    vscodeCompatible: true,
  },
  {
    key: 'editor.tabSize',
    luaKey: 'vim.opt.tabstop',
    category: 'Editor',
    label: 'Tab / Indent Width',
    type: 'enum',
    defaultValue: '4',
    enumValues: ['2', '4', '8'],
    description: 'Number of spaces per indentation level (2, 4, or 8). Syncs with vim.opt.tabstop & shiftwidth.',
    vscodeCompatible: true,
  },
  {
    key: 'editor.wordWrap',
    luaKey: 'vim.opt.wrap',
    category: 'Editor',
    label: 'Word Wrap',
    type: 'enum',
    defaultValue: '"off"',
    enumValues: ['off', 'on', 'bounded'],
    description: 'Controls whether long lines wrap within the editor viewport ("off" or "on").',
    vscodeCompatible: true,
  },
  {
    key: 'editor.lineNumbers',
    luaKey: 'vim.opt.number / relativenumber',
    category: 'Editor',
    label: 'Line Numbers Mode',
    type: 'enum',
    defaultValue: '"on"',
    enumValues: ['on', 'off', 'relative'],
    description: 'Display absolute line numbers ("on"), Neovim relative distance ("relative"), or hide gutter ("off").',
    vscodeCompatible: true,
  },
  {
    key: 'editor.renderLineHighlight',
    luaKey: 'vim.opt.cursorline',
    category: 'Editor',
    label: 'Active Line Highlight',
    type: 'enum',
    defaultValue: '"all"',
    enumValues: ['all', 'line', 'gutter', 'none'],
    description: 'Highlight the row containing the cursor ("all" / "line") or disable ("none").',
    vscodeCompatible: true,
  },
  {
    key: 'editor.cursorBlinking',
    luaKey: 'mindforge.setup({ caret_blink })',
    category: 'Editor',
    label: 'Cursor Blinking',
    type: 'enum',
    defaultValue: '"blink"',
    enumValues: ['blink', 'smooth', 'phase', 'solid'],
    description: 'Controls caret blinking cadence ("solid" disables blink).',
    vscodeCompatible: true,
  },
  {
    key: 'editor.cursorStyle',
    luaKey: 'vim.g.caret',
    category: 'Editor',
    label: 'Cursor Style (VS Code)',
    type: 'enum',
    defaultValue: '"line"',
    enumValues: ['line', 'block', 'underline'],
    description: 'Standard VS Code cursor geometry ("line" maps to beam, "block", "underline").',
    vscodeCompatible: true,
  },

  // Neovim & Caret
  {
    key: 'mindforge.inputMode',
    luaKey: 'vim.g.mode',
    category: 'Neovim & Caret',
    label: 'Editing Input Mode',
    type: 'enum',
    defaultValue: '"vim"',
    enumValues: ['vim', 'hybrid'],
    description: 'Switch between modal Neovim editing ("vim") and modeless direct typing ("hybrid").',
    vscodeCompatible: false,
  },
  {
    key: 'vim.leader',
    luaKey: 'vim.g.mapleader',
    category: 'Neovim & Caret',
    label: 'Neovim Leader Key',
    type: 'string',
    defaultValue: '" "',
    description: 'Prefix key for custom vim.keymap.set("<leader>...") shortcuts (default Space). Compatible with VSCodeVim.',
    vscodeCompatible: true,
  },
  {
    key: 'mindforge.caret',
    luaKey: 'vim.g.caret',
    category: 'Neovim & Caret',
    label: 'Animated Caret Style',
    type: 'enum',
    defaultValue: '"neon"',
    enumValues: VALID_CARETS,
    description: 'Select any of 15 high-FPS GPU caret styles (neon, beam, block, fire, water, electric, matrix, glitch, etc.).',
    vscodeCompatible: false,
  },
  {
    key: 'mindforge.caretAnimations',
    luaKey: 'mindforge.setup({ caret_animations })',
    category: 'Neovim & Caret',
    label: 'Caret Physics & Glow',
    type: 'boolean',
    defaultValue: 'true',
    description: 'Enable smooth GPU particle/glow effects on the custom caret.',
    vscodeCompatible: false,
  },
  {
    key: 'mindforge.showCmdHud',
    luaKey: 'mindforge.setup({ show_cmd_hud })',
    category: 'Neovim & Caret',
    label: 'Vim Keystroke HUD',
    type: 'boolean',
    defaultValue: 'true',
    description: 'Display pending Neovim motions/operators (e.g., ci", daw, <leader>) in the bottom-right corner.',
    vscodeCompatible: false,
  },
  {
    key: 'mindforge.wikilinksInComments',
    luaKey: 'vim.g.wikilinks_in_comments',
    category: 'Neovim & Caret',
    label: 'Comment Wikilinks',
    type: 'boolean',
    defaultValue: 'true',
    description: 'Parse [[target]] links inside code comments for hover previews, gd jumping, and Knowledge Graph edges.',
    vscodeCompatible: false,
  },
  {
    key: 'mindforge.inlineMarkdown',
    luaKey: 'mindforge.setup({ inline_markdown })',
    category: 'Neovim & Caret',
    label: 'Inline Markdown Mode',
    type: 'boolean',
    defaultValue: 'true',
    description: 'Render rich inline Markdown cues and interactive task checkboxes.',
    vscodeCompatible: false,
  },

  // Layout & Status Bar
  {
    key: 'workbench.sideBar.visible',
    luaKey: 'mindforge.ui({ sidebar = true })',
    category: 'Layout & Status Bar',
    label: 'Explorer Sidebar Visible',
    type: 'boolean',
    defaultValue: 'true',
    description: 'Show or hide the left workspace Explorer & Search sidebar.',
    vscodeCompatible: true,
  },
  {
    key: 'mindforge.sidebarWidth',
    luaKey: 'mindforge.ui({ sidebar_width = 250 })',
    category: 'Layout & Status Bar',
    label: 'Sidebar Width (px)',
    type: 'number',
    defaultValue: '250',
    description: 'Width of the left Explorer sidebar in pixels (180–420).',
    vscodeCompatible: false,
  },
  {
    key: 'workbench.statusBar.visible',
    luaKey: 'mindforge.ui({ statusbar = true })',
    category: 'Layout & Status Bar',
    label: 'Status Bar (LunaLine) Visible',
    type: 'boolean',
    defaultValue: 'true',
    description: 'Show or hide the bottom LunaLine status bar.',
    vscodeCompatible: true,
  },
  {
    key: 'mindforge.lunaline.style',
    luaKey: 'vim.g.lunaline_style',
    category: 'Layout & Status Bar',
    label: 'LunaLine Style',
    type: 'enum',
    defaultValue: '"pill"',
    enumValues: VALID_LUNA_STYLES,
    description: 'Visual geometry of the bottom status bar: pill, powerline, floating, or minimal.',
    vscodeCompatible: false,
  },
  {
    key: 'mindforge.lunaline.colorMode',
    luaKey: 'mindforge.ui({ lunaline_color = "dynamic" })',
    category: 'Layout & Status Bar',
    label: 'LunaLine Color Mode',
    type: 'enum',
    defaultValue: '"dynamic"',
    enumValues: VALID_LUNA_COLORS,
    description: 'Color mode for status bar segments: dynamic (mode-reactive), theme_accent, or monochrome.',
    vscodeCompatible: false,
  },
  {
    key: 'mindforge.lunaline.showCursorPos',
    luaKey: 'mindforge.ui({ show_cursor_pos = true })',
    category: 'Layout & Status Bar',
    label: 'Show Cursor Line/Col',
    type: 'boolean',
    defaultValue: 'true',
    description: 'Show clickable Ln:Col indicator in LunaLine.',
    vscodeCompatible: false,
  },
  {
    key: 'mindforge.lunaline.showProgress',
    luaKey: 'mindforge.ui({ show_progress = true })',
    category: 'Layout & Status Bar',
    label: 'Show Scroll Percentage',
    type: 'boolean',
    defaultValue: 'true',
    description: 'Show document scroll percentage in LunaLine.',
    vscodeCompatible: false,
  },
  {
    key: 'mindforge.lunaline.showWordCount',
    luaKey: 'mindforge.ui({ show_word_count = true })',
    category: 'Layout & Status Bar',
    label: 'Show Word Count',
    type: 'boolean',
    defaultValue: 'true',
    description: 'Show active file word count in LunaLine.',
    vscodeCompatible: false,
  },
  {
    key: 'mindforge.zenMode',
    luaKey: 'mindforge.ui({ zen = false })',
    category: 'Layout & Status Bar',
    label: 'Zen Focus Mode',
    type: 'boolean',
    defaultValue: 'false',
    description: 'Hide titlebar, sidebar, inspector, and status bar for pure distraction-free coding.',
    vscodeCompatible: false,
  },

  // SQL & Privacy
  {
    key: 'sqltools.defaultDialect',
    luaKey: 'vim.g.sql_dialect',
    category: 'SQL & Privacy',
    label: 'Default SQL Dialect',
    type: 'enum',
    defaultValue: '"postgresql"',
    enumValues: VALID_SQL_DIALECTS,
    description: 'Active SQL engine dialect for linting, completions, and in-IDE query execution (postgresql, mariadb, mysql, sqlite).',
    vscodeCompatible: true,
  },
  {
    key: 'files.exclude',
    luaKey: 'mindforge.ui({ exclude = { ... } })',
    category: 'SQL & Privacy',
    label: 'Files & Agent Exclusions',
    type: 'object',
    defaultValue: '{ "**/node_modules": true, "**/.git": true, ".gitignore": true }',
    description: 'VS Code glob map hiding matching files/folders from Explorer, Global Search, Knowledge Graph, AND the AI Agent (enforced server-side).',
    vscodeCompatible: true,
  },
  {
    key: 'search.exclude',
    luaKey: 'mindforge.ui({ exclude = { ... } })',
    category: 'SQL & Privacy',
    label: 'Search Exclusions',
    type: 'object',
    defaultValue: '{ "**/dist": true, "**/__pycache__": true }',
    description: 'Additional VS Code search exclusion globs merged into MINDFORGE workspace exclusions.',
    vscodeCompatible: true,
  },

  // Extensions
  {
    key: 'editor.minimap.enabled',
    luaKey: 'mindforge.plugin("wfxr.minimap")',
    category: 'Extensions',
    label: 'Code Minimap Plugin',
    type: 'boolean',
    defaultValue: 'false',
    description: 'Enables or disables the wfxr.minimap vertical code overview plugin.',
    vscodeCompatible: true,
  },
  {
    key: 'editor.guides.indentation',
    luaKey: 'mindforge.plugin("lukas-reineke.indent-blankline")',
    category: 'Extensions',
    label: 'Indent Guides Plugin',
    type: 'boolean',
    defaultValue: 'true',
    description: 'Enables or disables vertical indentation guide rails.',
    vscodeCompatible: true,
  },
  {
    key: 'editor.bracketPairColorization.enabled',
    luaKey: 'mindforge.plugin("hiphish.rainbow-delimiters")',
    category: 'Extensions',
    label: 'Bracket Match Highlighting',
    type: 'boolean',
    defaultValue: 'true',
    description: 'Highlights matching (), [], {} pairs under cursor.',
    vscodeCompatible: true,
  },
  {
    key: 'python.formatting.provider',
    luaKey: 'mindforge.plugin("ms-python.black-formatter")',
    category: 'Extensions',
    label: 'Python Formatter Provider',
    type: 'enum',
    defaultValue: '"black"',
    enumValues: ['black', 'ruff'],
    description: 'Selects PEP 8 Python formatter (black or ruff).',
    vscodeCompatible: true,
  },
];

const SCHEMA_KEY_MAP = new Map<string, SettingSchemaDoc>(
  SETTINGS_SCHEMA_DOCS.map((d) => [d.key, d])
);

export const DEFAULT_KEYBINDINGS: IdeKeybinding[] = [
  { id: 'quickOpen', label: 'Quick Open File', category: 'Navigation', keys: 'ctrl+p', vscodeCommand: 'workbench.action.quickOpen' },
  { id: 'commandPalette', label: 'Command Palette', category: 'Navigation', keys: 'ctrl+shift+p', vscodeCommand: 'workbench.action.showCommands' },
  { id: 'globalSearch', label: 'Search Across Workspace', category: 'Navigation', keys: 'ctrl+shift+f', vscodeCommand: 'workbench.action.findInFiles' },
  { id: 'saveFile', label: 'Save Active File', category: 'Files', keys: 'ctrl+s', vscodeCommand: 'workbench.action.files.save' },
  { id: 'newFile', label: 'New File (in Selected Folder / Root)', category: 'Files', keys: 'ctrl+n', vscodeCommand: 'workbench.action.files.newUntitledFile' },
  { id: 'newFolder', label: 'New Folder (in Selected Folder / Root)', category: 'Files', keys: 'ctrl+shift+n', vscodeCommand: 'explorer.newFolder' },
  { id: 'closeTab', label: 'Close Active Tab', category: 'Files', keys: 'ctrl+w', vscodeCommand: 'workbench.action.closeActiveEditor' },
  { id: 'nextTab', label: 'Switch to Next Tab', category: 'Navigation', keys: 'ctrl+tab', vscodeCommand: 'workbench.action.nextEditor' },
  { id: 'prevTab', label: 'Switch to Previous Tab', category: 'Navigation', keys: 'ctrl+shift+tab', vscodeCommand: 'workbench.action.previousEditor' },
  { id: 'openSettings', label: 'Open Settings', category: 'View', keys: 'ctrl+,', vscodeCommand: 'workbench.action.openSettings' },
  { id: 'toggleSidebar', label: 'Toggle Sidebar', category: 'View', keys: 'ctrl+b', vscodeCommand: 'workbench.action.toggleSidebarVisibility' },
  { id: 'toggleInspector', label: 'Toggle Right Inspector', category: 'View', keys: 'ctrl+\\', vscodeCommand: 'workbench.action.toggleAuxiliaryBar' },
  { id: 'toggleTerminal', label: 'Toggle Embedded Terminal', category: 'Tools', keys: 'ctrl+j', vscodeCommand: 'workbench.action.terminal.toggleTerminal' },
  { id: 'toggleZen', label: 'Toggle Zen Focus Mode', category: 'View', keys: 'ctrl+shift+z', vscodeCommand: 'workbench.action.toggleZenMode' },
  { id: 'openMarketplace', label: 'Open Plugin Marketplace', category: 'Tools', keys: 'ctrl+shift+x', vscodeCommand: 'workbench.view.extensions' },
  { id: 'toggleInlineMd', label: 'Toggle Live Markdown', category: 'Editor', keys: 'ctrl+e', vscodeCommand: 'markdown.showPreview' },
  { id: 'findInFile', label: 'Find in File', category: 'Editor', keys: 'ctrl+f', vscodeCommand: 'actions.find' },
  { id: 'replaceInFile', label: 'Find & Replace in File', category: 'Editor', keys: 'ctrl+h', vscodeCommand: 'editor.action.startFindReplaceAction' },
  { id: 'findNext', label: 'Find Next Match', category: 'Editor', keys: 'f3', vscodeCommand: 'editor.action.nextMatchFindAction' },
  { id: 'findPrev', label: 'Find Previous Match', category: 'Editor', keys: 'shift+f3', vscodeCommand: 'editor.action.previousMatchFindAction' },
  { id: 'closeFindBar', label: 'Close Find / Replace Bar', category: 'Editor', keys: 'escape', vscodeCommand: 'closeFindWidget' },
  { id: 'formatCode', label: 'Format Python / SQL File', category: 'Editor', keys: 'alt+shift+f', vscodeCommand: 'editor.action.formatDocument' },
  { id: 'runCode', label: 'Run Active Python / JS / SQL', category: 'Tools', keys: 'ctrl+enter', vscodeCommand: 'python.execInTerminal' },
  { id: 'zoomIn', label: 'Zoom In Editor', category: 'View', keys: 'ctrl+=', vscodeCommand: 'workbench.action.zoomIn' },
  { id: 'zoomOut', label: 'Zoom Out Editor', category: 'View', keys: 'ctrl+-', vscodeCommand: 'workbench.action.zoomOut' },
  { id: 'zoomReset', label: 'Reset Editor Zoom', category: 'View', keys: 'ctrl+0', vscodeCommand: 'workbench.action.zoomReset' },
  { id: 'openAi', label: 'Toggle AI Mentor', category: 'Tools', keys: 'ctrl+shift+a', vscodeCommand: 'workbench.panel.chat.view.copilot.focus' },
  { id: 'goToDefinition', label: 'Go to Definition', category: 'Navigation', keys: 'f12', vscodeCommand: 'editor.action.revealDefinition' },
  { id: 'findReferences', label: 'Find All References', category: 'Navigation', keys: 'shift+f12', vscodeCommand: 'editor.action.goToReferences' },
  { id: 'navigateBack', label: 'Navigate Back', category: 'Navigation', keys: 'alt+arrowleft', vscodeCommand: 'workbench.action.navigateBack' },
  { id: 'newWindow', label: 'Open New Window', category: 'View', keys: 'ctrl+alt+n', vscodeCommand: 'workbench.action.newWindow' },
];

export function normalizeKeyCombo(raw: string): string {
  const parts = raw
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/cmd\+|meta\+|command\+/g, 'ctrl+')
    .replace(/option\+/g, 'alt+')
    .split('+')
    .filter(Boolean);

  if (parts.length === 0) return '';
  const mods: string[] = [];
  let key = '';
  for (const p of parts) {
    if (p === 'ctrl' || p === 'control') {
      if (!mods.includes('ctrl')) mods.push('ctrl');
    } else if (p === 'alt') {
      if (!mods.includes('alt')) mods.push('alt');
    } else if (p === 'shift') {
      if (!mods.includes('shift')) mods.push('shift');
    } else {
      key = p === 'plus' ? '=' : p === 'minus' ? '-' : p === 'space' ? 'space' : p;
    }
  }
  const orderedMods = ['ctrl', 'alt', 'shift'].filter((m) => mods.includes(m));
  return key ? [...orderedMods, key].join('+') : '';
}

export function eventToKeyCombo(e: KeyboardEvent): string | null {
  const k = e.key;
  if (k === 'Control' || k === 'Shift' || k === 'Alt' || k === 'Meta') return null;
  const mods: string[] = [];
  if (e.ctrlKey || e.metaKey) mods.push('ctrl');
  if (e.altKey) mods.push('alt');
  if (e.shiftKey) mods.push('shift');

  let normalizedKey = k.toLowerCase();
  if (normalizedKey === ' ') normalizedKey = 'space';
  else if (normalizedKey === '+') normalizedKey = '=';
  else if (normalizedKey === '_') normalizedKey = '-';

  if (mods.length === 0 && normalizedKey.length === 1) return null;
  return normalizeKeyCombo([...mods, normalizedKey].join('+'));
}

export function formatKeyComboDisplay(combo: string): string {
  if (!combo) return 'Unbound';
  return normalizeKeyCombo(combo)
    .split('+')
    .map((p) => {
      if (p === 'ctrl') return 'Ctrl';
      if (p === 'shift') return 'Shift';
      if (p === 'alt') return 'Alt';
      if (p === 'enter') return 'Enter';
      if (p === 'space') return 'Space';
      if (p === 'arrowleft') return 'Left';
      if (p === 'arrowright') return 'Right';
      if (p === 'arrowup') return 'Up';
      if (p === 'arrowdown') return 'Down';
      return p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1);
    })
    .join('+');
}

export function findDuplicateKeybinding(
  keybindings: IdeKeybinding[],
  targetId: KeybindingActionId,
  candidateCombo: string
): IdeKeybinding | null {
  const norm = normalizeKeyCombo(candidateCombo);
  if (!norm) return null;
  return (
    keybindings.find(
      (kb) => kb.id !== targetId && normalizeKeyCombo(kb.keys) === norm
    ) ?? null
  );
}

/**
 * Strips JSONC comments (`// ...`, `/* ... *\/`) and trailing commas while preserving line numbers.
 */
export function stripJsonComments(input: string): string {
  let out = '';
  let inString = false;
  let escape = false;
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    const next = input[i + 1];
    if (inString) {
      out += ch;
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      i++;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < input.length && input[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) {
        if (input[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

function mapVsCodeThemeName(raw: string): ThemeKind | null {
  const direct = parseThemeKind(raw);
  if (direct) return direct;
  const low = raw.toLowerCase();
  if (low.includes('tokyo')) return 'tokyonight';
  if (low.includes('dracula')) return 'dracula';
  if (low.includes('catppuccin') && low.includes('latte')) return 'latte';
  if (low.includes('catppuccin')) return 'catppuccin';
  if (low.includes('nord')) return 'nord';
  if (low.includes('rose') || low.includes('rosé')) return 'rosepine';
  if (low.includes('gruvbox')) return 'gruvbox';
  if (low.includes('everforest')) return 'everforest';
  if (low.includes('monokai')) return 'monokai';
  if (low.includes('one dark') || low.includes('onedark')) return 'onedark';
  if (low.includes('kanagawa')) return 'kanagawa';
  if (low.includes('ayu')) return 'ayu';
  if (low.includes('github')) return 'github_dark';
  if (low.includes('synthwave')) return 'synthwave';
  if (low.includes('palenight')) return 'palenight';
  if (low.includes('dark+') || low.includes('default dark')) return 'midnight';
  if (low.includes('light+') || low.includes('default light')) return 'white';
  return null;
}

function mapVsCodeFont(raw: string): EditorFont | null {
  const low = raw.toLowerCase();
  if (low.includes('fira')) return 'Fira Code';
  if (low.includes('victor')) return 'Victor Mono';
  if (low.includes('jetbrains')) return 'JetBrains Mono';
  return null;
}

function findKeyLineNumber(rawJson: string, key: string): number {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`"${escaped}"\\s*:`);
  const lines = rawJson.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (re.test(lines[i])) return i + 1;
  }
  return 1;
}

export interface VsCodeSettingsImportResult {
  ok: boolean;
  error?: string;
  appliedKeys: string[];
  unsupportedKeys: string[];
  warnings: string[];
  patch: Partial<AppSettings>;
  pluginAdditions: string[];
  pluginDisables: string[];
}

export function importVsCodeSettingsJson(
  rawJson: string,
  current: AppSettings
): VsCodeSettingsImportResult {
  let parsed: Record<string, unknown>;
  try {
    const cleaned = stripJsonComments(rawJson);
    const val = JSON.parse(cleaned);
    if (!val || typeof val !== 'object' || Array.isArray(val)) {
      return {
        ok: false,
        error: 'settings.json must be a JSON object { ... }.',
        appliedKeys: [],
        unsupportedKeys: [],
        warnings: [],
        patch: {},
        pluginAdditions: [],
        pluginDisables: [],
      };
    }
    parsed = val as Record<string, unknown>;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON syntax.',
      appliedKeys: [],
      unsupportedKeys: [],
      warnings: [],
      patch: {},
      pluginAdditions: [],
      pluginDisables: [],
    };
  }

  const patch: Partial<AppSettings> = {};
  const appliedKeys: string[] = [];
  const unsupportedKeys: string[] = [];
  const warnings: string[] = [];
  const pluginAdditions: string[] = [];
  const pluginDisables: string[] = [];
  const lunalineNext = { ...current.lunaline };
  let lunalineChanged = false;

  const handledKeys = new Set<string>();
  const mark = (k: string) => {
    handledKeys.add(k);
    appliedKeys.push(k);
  };

  if (typeof parsed['workbench.colorTheme'] === 'string') {
    handledKeys.add('workbench.colorTheme');
    const rawTheme = parsed['workbench.colorTheme'].trim();
    if (rawTheme.startsWith('openvsx:')) {
      patch.customThemeId = rawTheme;
      appliedKeys.push('workbench.colorTheme');
    } else if (!current.customThemeId) {
      const mapped = mapVsCodeThemeName(rawTheme);
      if (mapped && mapped !== current.themeKind) {
        patch.themeKind = mapped;
        appliedKeys.push('workbench.colorTheme');
      }
    }
  }

  if (typeof parsed['editor.fontFamily'] === 'string') {
    handledKeys.add('editor.fontFamily');
    const mapped = mapVsCodeFont(parsed['editor.fontFamily']);
    if (mapped) {
      patch.fontFamily = mapped;
      appliedKeys.push('editor.fontFamily');
    } else {
      warnings.push(`Font "${parsed['editor.fontFamily']}" unavailable in web runtime — kept ${current.fontFamily}.`);
    }
  }

  if (typeof parsed['editor.fontSize'] === 'number') {
    patch.fontSize = Math.max(11, Math.min(22, Math.round(parsed['editor.fontSize'])));
    mark('editor.fontSize');
  }

  if (typeof parsed['editor.tabSize'] === 'number') {
    patch.tabSize = Math.max(2, Math.min(8, Math.round(parsed['editor.tabSize'])));
    mark('editor.tabSize');
  }

  if (typeof parsed['editor.wordWrap'] === 'string' || typeof parsed['editor.wordWrap'] === 'boolean') {
    patch.wordWrap = parsed['editor.wordWrap'] === true || (parsed['editor.wordWrap'] !== 'off' && parsed['editor.wordWrap'] !== false);
    mark('editor.wordWrap');
  }

  if (typeof parsed['editor.lineNumbers'] === 'string') {
    const ln = parsed['editor.lineNumbers'].toLowerCase();
    if (ln === 'off') {
      patch.showLineNumbers = false;
      patch.relativeLineNumbers = false;
    } else if (ln === 'relative') {
      patch.showLineNumbers = true;
      patch.relativeLineNumbers = true;
    } else {
      patch.showLineNumbers = true;
      patch.relativeLineNumbers = false;
    }
    mark('editor.lineNumbers');
  }

  if (typeof parsed['editor.renderLineHighlight'] === 'string') {
    const v = parsed['editor.renderLineHighlight'].trim().toLowerCase();
    patch.highlightActiveLine = v !== 'none' && v !== 'off' && v !== 'false';
    mark('editor.renderLineHighlight');
  } else if (typeof parsed['editor.renderLineHighlight'] === 'boolean') {
    patch.highlightActiveLine = parsed['editor.renderLineHighlight'];
    mark('editor.renderLineHighlight');
  }

  if (typeof parsed['editor.cursorBlinking'] === 'string') {
    patch.caretBlink = parsed['editor.cursorBlinking'] !== 'solid';
    mark('editor.cursorBlinking');
  }

  if (typeof parsed['editor.cursorStyle'] === 'string') {
    const cs = parsed['editor.cursorStyle'].toLowerCase();
    if (cs === 'block') patch.caretKind = 'block';
    else if (cs === 'underline') patch.caretKind = 'underline';
    else if (cs === 'line') patch.caretKind = 'beam';
    mark('editor.cursorStyle');
  }

  if (typeof parsed['window.zoomLevel'] === 'number') {
    const nextZoom = Math.max(0.7, Math.min(2.0, Math.round((1 + parsed['window.zoomLevel'] * 0.1) * 10) / 10));
    patch.zoomLevel = nextZoom;
    mark('window.zoomLevel');
  }

  if (typeof parsed['mindforge.accent'] === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed['mindforge.accent'])) {
    patch.accentOverrides = { ...current.accentOverrides, accent: parsed['mindforge.accent'] };
    mark('mindforge.accent');
  } else if (parsed['mindforge.accent'] === null) {
    patch.accentOverrides = { accent: null, text: null };
    mark('mindforge.accent');
  }

  if (parsed['workbench.colorCustomizations'] && typeof parsed['workbench.colorCustomizations'] === 'object') {
    const cc = parsed['workbench.colorCustomizations'] as Record<string, unknown>;
    const accentHex =
      (typeof cc['focusBorder'] === 'string' && cc['focusBorder']) ||
      (typeof cc['statusBar.background'] === 'string' && cc['statusBar.background']) ||
      (typeof cc['activityBarBadge.background'] === 'string' && cc['activityBarBadge.background']);
    if (accentHex && /^#[0-9a-fA-F]{6}$/.test(accentHex)) {
      patch.accentOverrides = { ...current.accentOverrides, accent: accentHex };
      mark('workbench.colorCustomizations');
    } else {
      handledKeys.add('workbench.colorCustomizations');
    }
  }

  // MINDFORGE native customizable settings
  if (typeof parsed['mindforge.inputMode'] === 'string') {
    const mode = parsed['mindforge.inputMode'].toLowerCase();
    if (mode === 'vim' || mode === 'hybrid') {
      patch.editorInputMode = mode as EditorInputMode;
      mark('mindforge.inputMode');
    }
  }

  if (typeof parsed['vim.leader'] === 'string' && parsed['vim.leader'].length > 0) {
    patch.leaderKey = parsed['vim.leader'];
    mark('vim.leader');
  }

  if (typeof parsed['mindforge.caret'] === 'string') {
    handledKeys.add('mindforge.caret');
    const c = parsed['mindforge.caret'].toLowerCase() as CaretKind;
    if (VALID_CARETS.includes(c)) {
      patch.caretKind = c;
      appliedKeys.push('mindforge.caret');
    } else {
      warnings.push(`Unknown caret "${parsed['mindforge.caret']}". Valid: ${VALID_CARETS.slice(0, 6).join(', ')}...`);
    }
  }

  if (typeof parsed['mindforge.caretAnimations'] === 'boolean') {
    patch.caretAnimations = parsed['mindforge.caretAnimations'];
    mark('mindforge.caretAnimations');
  }

  if (typeof parsed['mindforge.sound'] === 'string') {
    handledKeys.add('mindforge.sound');
    const sp = parseSoundProfile(parsed['mindforge.sound']);
    if (sp) {
      patch.soundProfile = sp;
      appliedKeys.push('mindforge.sound');
    } else {
      warnings.push(`Unknown sound "${parsed['mindforge.sound']}".`);
    }
  }

  if (typeof parsed['mindforge.showCmdHud'] === 'boolean') {
    patch.showCmdHud = parsed['mindforge.showCmdHud'];
    mark('mindforge.showCmdHud');
  }

  if (typeof parsed['mindforge.wikilinksInComments'] === 'boolean') {
    patch.wikilinksInComments = parsed['mindforge.wikilinksInComments'];
    mark('mindforge.wikilinksInComments');
  }

  if (typeof parsed['mindforge.inlineMarkdown'] === 'boolean') {
    patch.inlineMode = parsed['mindforge.inlineMarkdown'];
    mark('mindforge.inlineMarkdown');
  }

  if (typeof parsed['workbench.sideBar.visible'] === 'boolean') {
    patch.sidebarOpen = parsed['workbench.sideBar.visible'];
    mark('workbench.sideBar.visible');
  }

  if (typeof parsed['mindforge.sidebarWidth'] === 'number') {
    patch.sidebarWidth = Math.max(180, Math.min(420, Math.round(parsed['mindforge.sidebarWidth'])));
    mark('mindforge.sidebarWidth');
  }

  if (typeof parsed['mindforge.zenMode'] === 'boolean') {
    patch.zenMode = parsed['mindforge.zenMode'];
    mark('mindforge.zenMode');
  }

  if (typeof parsed['workbench.statusBar.visible'] === 'boolean') {
    lunalineNext.enabled = parsed['workbench.statusBar.visible'];
    lunalineChanged = true;
    mark('workbench.statusBar.visible');
  }

  if (typeof parsed['mindforge.lunaline.style'] === 'string') {
    const st = parsed['mindforge.lunaline.style'].toLowerCase() as LunaStyle;
    if (VALID_LUNA_STYLES.includes(st)) {
      lunalineNext.style = st;
      lunalineChanged = true;
      mark('mindforge.lunaline.style');
    }
  }

  if (typeof parsed['mindforge.lunaline.colorMode'] === 'string') {
    const cm = parsed['mindforge.lunaline.colorMode'].toLowerCase() as LunaColorMode;
    if (VALID_LUNA_COLORS.includes(cm)) {
      lunalineNext.colorMode = cm;
      lunalineChanged = true;
      mark('mindforge.lunaline.colorMode');
    }
  }

  if (typeof parsed['mindforge.lunaline.showCursorPos'] === 'boolean') {
    lunalineNext.showCursorPos = parsed['mindforge.lunaline.showCursorPos'];
    lunalineChanged = true;
    mark('mindforge.lunaline.showCursorPos');
  }

  if (typeof parsed['mindforge.lunaline.showProgress'] === 'boolean') {
    lunalineNext.showProgress = parsed['mindforge.lunaline.showProgress'];
    lunalineChanged = true;
    mark('mindforge.lunaline.showProgress');
  }

  if (typeof parsed['mindforge.lunaline.showWordCount'] === 'boolean') {
    lunalineNext.showWordCount = parsed['mindforge.lunaline.showWordCount'];
    lunalineChanged = true;
    mark('mindforge.lunaline.showWordCount');
  }

  if (lunalineChanged) {
    patch.lunaline = lunalineNext;
  }

  if (typeof parsed['editor.minimap.enabled'] === 'boolean') {
    if (parsed['editor.minimap.enabled']) pluginAdditions.push('wfxr.minimap');
    else pluginDisables.push('wfxr.minimap');
    mark('editor.minimap.enabled');
  }

  if (typeof parsed['editor.guides.indentation'] === 'boolean') {
    if (parsed['editor.guides.indentation']) pluginAdditions.push('lukas-reineke.indent-blankline');
    else pluginDisables.push('lukas-reineke.indent-blankline');
    mark('editor.guides.indentation');
  }

  if (typeof parsed['editor.bracketPairColorization.enabled'] === 'boolean') {
    if (parsed['editor.bracketPairColorization.enabled']) pluginAdditions.push('hiphish.rainbow-delimiters');
    else pluginDisables.push('hiphish.rainbow-delimiters');
    mark('editor.bracketPairColorization.enabled');
  }

  if (typeof parsed['python.formatting.provider'] === 'string') {
    if (parsed['python.formatting.provider'].toLowerCase().includes('black')) {
      pluginAdditions.push('ms-python.black-formatter');
    } else if (parsed['python.formatting.provider'].toLowerCase().includes('ruff')) {
      pluginAdditions.push('charliermarsh.ruff');
    }
    mark('python.formatting.provider');
  }

  if (typeof parsed['sqltools.defaultDialect'] === 'string') {
    const low = parsed['sqltools.defaultDialect'].toLowerCase();
    if (low.includes('maria')) patch.sqlDialect = 'mariadb';
    else if (low.includes('mysql')) patch.sqlDialect = 'mysql';
    else if (low.includes('sqlite')) patch.sqlDialect = 'sqlite';
    else patch.sqlDialect = 'postgresql';
    mark('sqltools.defaultDialect');
  }

  const excludeObj = parsed['files.exclude'];
  const searchExcludeObj = parsed['search.exclude'];
  if (
    (excludeObj && typeof excludeObj === 'object' && !Array.isArray(excludeObj)) ||
    (searchExcludeObj && typeof searchExcludeObj === 'object' && !Array.isArray(searchExcludeObj))
  ) {
    const merged = new Set<string>(current.excludePatterns ?? []);
    const ingest = (obj: unknown) => {
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
      for (const [pattern, enabled] of Object.entries(obj as Record<string, unknown>)) {
        const clean = pattern.replace(/^\*\*\//, '').replace(/\/\*\*$/, '').trim();
        if (!clean) continue;
        if (enabled === true) merged.add(clean);
        else if (enabled === false) {
          for (const existing of Array.from(merged)) {
            if (existing.toLowerCase() === clean.toLowerCase()) merged.delete(existing);
          }
        }
      }
    };
    ingest(excludeObj);
    ingest(searchExcludeObj);
    patch.excludePatterns = Array.from(merged);
    if (excludeObj) mark('files.exclude');
    if (searchExcludeObj) mark('search.exclude');
  }

  // Graceful handling for ANY VS Code / extension keys not natively mapped
  for (const key of Object.keys(parsed)) {
    if (!handledKeys.has(key)) {
      unsupportedKeys.push(key);
    }
  }

  return {
    ok: true,
    appliedKeys,
    unsupportedKeys,
    warnings,
    patch,
    pluginAdditions,
    pluginDisables,
  };
}

/**
 * Live JSONC diagnostics for `.mindforge/settings.json` inside CodeEditor.
 * Reports JSON syntax errors with line numbers, invalid enum warnings, and
 * non-blocking `info` compatibility notices for VS Code-only keys.
 */
export function analyzeSettingsJson(rawJson: string, current: AppSettings): CodeDiagnostic[] {
  const diags: CodeDiagnostic[] = [];
  const res = importVsCodeSettingsJson(rawJson, current);

  if (!res.ok) {
    let line = 1;
    const posMatch = res.error?.match(/position\s+(\d+)/i);
    if (posMatch) {
      const pos = Number(posMatch[1]);
      if (!Number.isNaN(pos)) {
        line = rawJson.slice(0, pos).split('\n').length;
      }
    }
    diags.push({
      line,
      severity: 'error',
      source: 'json',
      message: res.error ?? 'Invalid JSON syntax',
    });
    return diags;
  }

  for (const w of res.warnings) {
    diags.push({
      line: 1,
      severity: 'warning',
      source: 'json',
      message: w,
    });
  }

  for (const key of res.unsupportedKeys) {
    const line = findKeyLineNumber(rawJson, key);
    diags.push({
      line,
      severity: 'info',
      source: 'json',
      message: `Compatibility notice: "${key}" is preserved in settings.json (no direct MINDFORGE web equivalent).`,
    });
  }

  return diags;
}

const VSCODE_CMD_TO_ACTION: Record<string, KeybindingActionId> = DEFAULT_KEYBINDINGS.reduce(
  (acc, item) => {
    acc[item.vscodeCommand.toLowerCase()] = item.id;
    return acc;
  },
  {} as Record<string, KeybindingActionId>
);

export interface VsCodeKeybindingsImportResult {
  ok: boolean;
  error?: string;
  importedCount: number;
  skippedCount: number;
  conflicts: string[];
  nextKeybindings: IdeKeybinding[];
}

export function importVsCodeKeybindingsJson(
  rawJson: string,
  current: IdeKeybinding[]
): VsCodeKeybindingsImportResult {
  let arr: unknown[];
  try {
    const cleaned = stripJsonComments(rawJson);
    const val = JSON.parse(cleaned);
    if (!Array.isArray(val)) {
      return {
        ok: false,
        error: 'keybindings.json must be a JSON array [ { "key": "...", "command": "..." } ].',
        importedCount: 0,
        skippedCount: 0,
        conflicts: [],
        nextKeybindings: current,
      };
    }
    arr = val;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid keybindings.json syntax.',
      importedCount: 0,
      skippedCount: 0,
      conflicts: [],
      nextKeybindings: current,
    };
  }

  const next = current.map((k) => ({ ...k }));
  let importedCount = 0;
  let skippedCount = 0;
  const conflicts: string[] = [];

  for (const entry of arr) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const rawCmd = typeof rec.command === 'string' ? rec.command.replace(/^-/, '').toLowerCase() : '';
    const rawKey = typeof rec.key === 'string' ? rec.key : '';
    const actionId = VSCODE_CMD_TO_ACTION[rawCmd];
    if (!actionId) {
      skippedCount++;
      continue;
    }
    const norm = normalizeKeyCombo(rawKey);
    if (!norm) continue;

    const dup = findDuplicateKeybinding(next, actionId, norm);
    if (dup) {
      conflicts.push(`${formatKeyComboDisplay(norm)} conflicted with "${dup.label}" (reassigned).`);
      const dupIdx = next.findIndex((k) => k.id === dup.id);
      if (dupIdx !== -1) next[dupIdx] = { ...next[dupIdx], keys: '' };
    }

    const targetIdx = next.findIndex((k) => k.id === actionId);
    if (targetIdx !== -1) {
      next[targetIdx] = { ...next[targetIdx], keys: norm };
      importedCount++;
    }
  }

  return { ok: true, importedCount, skippedCount, conflicts, nextKeybindings: next };
}

export function serializeSettingsToVsCodeJson(settings: AppSettings): string {
  const excludeObj: Record<string, boolean> = {};
  for (const pat of settings.excludePatterns ?? []) {
    const key = pat.includes('/') || pat.startsWith('*') ? pat : `**/${pat}`;
    excludeObj[key] = true;
  }

  const out: Record<string, unknown> = {
    'workbench.colorTheme': settings.customThemeId || settings.themeKind,
    ...(settings.accentOverrides.accent
      ? {
          'mindforge.accent': settings.accentOverrides.accent,
          'workbench.colorCustomizations': {
            focusBorder: settings.accentOverrides.accent,
          },
        }
      : {}),
    'editor.fontFamily': settings.fontFamily,
    'editor.fontSize': settings.fontSize,
    'window.zoomLevel': Math.round((settings.zoomLevel - 1) * 10),
    'editor.tabSize': settings.tabSize,
    'editor.wordWrap': settings.wordWrap ? 'on' : 'off',
    'editor.lineNumbers': !settings.showLineNumbers
      ? 'off'
      : settings.relativeLineNumbers
      ? 'relative'
      : 'on',
    'editor.renderLineHighlight': settings.highlightActiveLine ? 'all' : 'none',
    'editor.cursorBlinking': settings.caretBlink ? 'blink' : 'solid',
    'mindforge.inputMode': settings.editorInputMode,
    'vim.leader': settings.leaderKey,
    'mindforge.caret': settings.caretKind,
    'mindforge.caretAnimations': settings.caretAnimations,
    'mindforge.sound': settings.soundProfile,
    'mindforge.showCmdHud': settings.showCmdHud,
    'mindforge.wikilinksInComments': settings.wikilinksInComments,
    'mindforge.inlineMarkdown': settings.inlineMode,
    'workbench.sideBar.visible': settings.sidebarOpen,
    'mindforge.sidebarWidth': settings.sidebarWidth,
    'workbench.statusBar.visible': settings.lunaline.enabled,
    'mindforge.lunaline.style': settings.lunaline.style,
    'mindforge.lunaline.colorMode': settings.lunaline.colorMode,
    'mindforge.lunaline.showCursorPos': settings.lunaline.showCursorPos,
    'mindforge.lunaline.showProgress': settings.lunaline.showProgress,
    'mindforge.lunaline.showWordCount': settings.lunaline.showWordCount,
    'mindforge.zenMode': settings.zenMode,
    'sqltools.defaultDialect': settings.sqlDialect,
    'editor.minimap.enabled':
      settings.installedPlugins.includes('wfxr.minimap') &&
      !settings.disabledPlugins.includes('wfxr.minimap'),
    'editor.guides.indentation':
      settings.installedPlugins.includes('lukas-reineke.indent-blankline') &&
      !settings.disabledPlugins.includes('lukas-reineke.indent-blankline'),
    'editor.bracketPairColorization.enabled':
      settings.installedPlugins.includes('hiphish.rainbow-delimiters') &&
      !settings.disabledPlugins.includes('hiphish.rainbow-delimiters'),
    'files.exclude': excludeObj,
  };
  return JSON.stringify(out, null, 2) + '\n';
}

export function getSettingSchemaByKey(key: string): SettingSchemaDoc | undefined {
  return SCHEMA_KEY_MAP.get(key);
}
