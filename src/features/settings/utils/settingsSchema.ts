/**
 * @file src/features/settings/utils/settingsSchema.ts
 * @description Schema documentation and enum validators for settings.json keys.
 * @structure feature: settings / utils / css
 * @calledBy src/features/settings/utils/settingsJsonSync.ts
 */
import {
  CaretKind,
  EditorFont,
  LunaColorMode,
  LunaStyle,
  SoundProfile,
  SqlDialect,
} from '../../../types';
import { ALL_THEME_KINDS } from '../../../data/themes';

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

export const VALID_CARETS: CaretKind[] = [
  'block', 'beam', 'underline', 'candle', 'fire', 'water', 'snow',
  'neon', 'rainbow', 'electric', 'comet', 'matrix', 'ice', 'glitch', 'heartbeat',
];

export const VALID_SOUNDS: SoundProfile[] = ['off', 'thocky', 'clacky', 'creamy', 'marbly', 'poppy', 'clicky'];
export const VALID_FONTS: EditorFont[] = ['JetBrains Mono', 'Fira Code', 'Victor Mono'];
export const VALID_LUNA_STYLES: LunaStyle[] = ['pill', 'powerline', 'floating', 'minimal'];
export const VALID_LUNA_COLORS: LunaColorMode[] = ['dynamic', 'theme_accent', 'monochrome'];
export const VALID_SQL_DIALECTS: SqlDialect[] = ['postgresql', 'mariadb', 'mysql', 'sqlite'];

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
    key: 'editor.dimInactiveLines',
    luaKey: 'vim.opt.twilight',
    category: 'Editor',
    label: 'Dim Inactive Lines',
    type: 'boolean',
    defaultValue: 'false',
    description: 'Dim lines far from the cursor for focus mode (disabled by default and automatically paused during selections like ggVG).',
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

export const SCHEMA_KEY_MAP = new Map<string, SettingSchemaDoc>(
  SETTINGS_SCHEMA_DOCS.map((d) => [d.key, d])
);
