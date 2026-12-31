/**
 * @file src/components/setting/tabs/SettingDefaultInitLua.tsx
 * @description Read-only Default init.lua reference view inside Settings (modeled after
 * VS Code's un-editable Default Settings / Default Keybindings). Dynamically generated
 * from `DEFAULT_SETTINGS` and all `DEFAULT_KEYBINDINGS` organized by category.
 */
import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Lock, Search, X } from 'lucide-react';
import { IdeKeybinding, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import { DEFAULT_SETTINGS } from '../../../utils/storage';
import { DEFAULT_KEYBINDINGS } from '../../../features/settings/utils/settingsKeybindings';
import { settingButtonStyle } from '../SettingPrimitives';

interface SettingDefaultInitLuaProps {
  palette: ThemePalette;
  fontFamily: string;
  onOpenInitLua: () => void;
  onStatusToast?: (msg: string) => void;
}

const CATEGORY_ORDER: IdeKeybinding['category'][] = [
  'Navigation',
  'Files',
  'View',
  'Editor',
  'Git',
  'Tools',
];

export function buildDefaultInitLuaReference(): string {
  const lines: string[] = [
    '-- ============================================================================',
    '-- MindForge IDE — Default init.lua Reference (READ-ONLY)',
    '-- Copy any line you want to override into your editable .mindforge/init.lua',
    '-- Press Ctrl+S (or Cmd+S on macOS) or run :source to apply changes live.',
    '-- ============================================================================',
    '',
    '-- ── Core Globals & Theme ───────────────────────────────────────────────────',
    `vim.g.mapleader = "${DEFAULT_SETTINGS.leaderKey}"              -- Prefix for custom Vim <leader> keymaps`,
    'vim.g.theme = "tokyonight"            -- Built-in default theme (or install from Open VSX)',
    'vim.g.accent = nil                    -- Custom hex accent override, e.g. "#7AA2F7"',
    `vim.g.caret = "${DEFAULT_SETTINGS.caretKind}"                  -- neon | beam | block | underline | fire | water | ice | matrix`,
    `vim.g.sound = "${DEFAULT_SETTINGS.soundProfile}"                   -- Keystroke acoustic profile (or "off")`,
    `vim.g.sql_dialect = "${DEFAULT_SETTINGS.sqlDialect}"     -- postgresql | mariadb | mysql | sqlite`,
    '',
    '-- ── Editor Options ─────────────────────────────────────────────────────────',
    `vim.opt.number = ${DEFAULT_SETTINGS.showLineNumbers}                 -- Show absolute line numbers`,
    `vim.opt.relativenumber = ${DEFAULT_SETTINGS.relativeLineNumbers}        -- Show relative line numbers for Vim jumps`,
    `vim.opt.wrap = ${DEFAULT_SETTINGS.wordWrap}                  -- Soft wrap long lines (toggle with :set wrap)`,
    `vim.opt.tabstop = ${DEFAULT_SETTINGS.tabSize}                   -- Spaces per indent level (2 | 4 | 8)`,
    `vim.opt.fontsize = ${DEFAULT_SETTINGS.fontSize}                 -- Editor font size in px (11..22)`,
    `vim.opt.zoom = ${Math.round(DEFAULT_SETTINGS.zoomLevel * 100)}                   -- Interface zoom percentage (70..200)`,
    `vim.opt.font = "${DEFAULT_SETTINGS.fontFamily}"      -- JetBrains Mono | Fira Code | Victor Mono`,
    `vim.opt.cursorline = ${DEFAULT_SETTINGS.highlightActiveLine}             -- Highlight active editor line`,
    `vim.opt.showcmd = ${DEFAULT_SETTINGS.showCmdHud}                -- Show Vim keystroke HUD while typing`,
    `vim.opt.showtabs = ${DEFAULT_SETTINGS.showTabs}               -- Show open file tab bar`,
    'vim.opt.selectionbg = nil             -- Optional custom hex selection background',
    '',
    '-- ── Layout & Status Bar (LunaLine) ─────────────────────────────────────────',
    'mindforge.setup({',
    `  inline_markdown = ${DEFAULT_SETTINGS.inlineMode},`,
    `  caret_animations = ${DEFAULT_SETTINGS.caretAnimations},`,
    `  caret_blink = ${DEFAULT_SETTINGS.caretBlink},`,
    '})',
    '',
    'mindforge.ui({',
    `  sidebar = ${DEFAULT_SETTINGS.sidebarOpen},`,
    `  sidebar_width = ${DEFAULT_SETTINGS.sidebarWidth},`,
    `  statusbar = ${DEFAULT_SETTINGS.lunaline.enabled},`,
    `  lunaline_style = "${DEFAULT_SETTINGS.lunaline.style}",        -- minimal | floating | pill | powerline`,
    `  lunaline_color = "${DEFAULT_SETTINGS.lunaline.colorMode}",        -- dynamic | theme_accent | monochrome`,
    `  show_cursor_pos = ${DEFAULT_SETTINGS.lunaline.showCursorPos},`,
    `  show_progress = ${DEFAULT_SETTINGS.lunaline.showProgress},`,
    `  show_word_count = ${DEFAULT_SETTINGS.lunaline.showWordCount},`,
    '})',
    '',
    '-- ── Integrated Terminal ────────────────────────────────────────────────────',
    'mindforge.terminal({',
    '  default_profile = "pwsh",             -- nil (auto) | "pwsh" | "powershell" | "git-bash" | "zsh" | "bash" | "cmd" | "wsl"',
    '  cursor_style = "block",               -- "block" | "bar" | "underline"',
    '  cursor_blink = true,                  -- Animate terminal cursor',
    '  font_size = 13,                       -- Terminal font size in px (10..22)',
    '  scrollback = 10000,                   -- Max history lines (1000..50000)',
    '  confirm_kill_all = true,              -- Prompt before killing all terminal sessions',
    '})',
    '',
    '-- ── Extended Editor Customization ──────────────────────────────────────────',
    'mindforge.editor({',
    '  auto_save = true,                     -- Auto-save dirty disk files after 5s idle',
    '  sidebar_font_size = 12,               -- Explorer sidebar font size (10..20)',
    '  dim_inactive_lines = false,           -- Dim lines far from cursor (Twilight)',
    '  selection_bg = nil,                   -- Optional hex selection background override',
    '})',
    '',
    '-- ── Modular Config via require("...") ──────────────────────────────────────',
    '-- You can move sections into separate files and call them from root .mindforge/init.lua:',
    '--   .mindforge/lua/plugins/terminal.lua  ->  require("plugins.terminal")',
    '--   .mindforge/lua/plugins/keymaps.lua   ->  require("plugins.keymaps")',
    '--   .mindforge/lua/plugins/ui.lua        ->  require("plugins.ui")',
    '--   .mindforge/plugins/my_setup.lua      ->  require("plugins.my_setup")',
    '-- MindForge automatically resolves .mindforge/lua/, .mindforge/nvim/lua/, .mindforge/, lua/, and root.',
    '-- Example:',
    '-- require("plugins.terminal")',
    '-- require("plugins.keymaps")',
    '',
    '-- ── Custom Neovim Keymaps (Normal / Visual / Insert) ───────────────────────',
    'vim.keymap.set("n", "<leader>w", ":w", { desc = "Save active buffer" })',
    'vim.keymap.set("n", "<leader>r", ":run", { desc = "Run active Python / JS / SQL file" })',
    'vim.keymap.set("n", "<leader>g", ":graph", { desc = "Open Knowledge Graph" })',
    'vim.keymap.set("n", "<leader>m", ":plugins", { desc = "Open Plugin Marketplace" })',
    'vim.keymap.set("n", "<leader>t", ":term", { desc = "Toggle Embedded Terminal" })',
    'vim.keymap.set("n", "<leader>e", ":sidebar", { desc = "Toggle Explorer Sidebar" })',
    '',
    '-- ── All Default IDE Shortcuts (Windows / macOS / Linux) ────────────────────',
    '-- Accepts IDE notation ("ctrl+shift+p", "alt+z") or Vim notation ("<C-s>", "<M-z>").',
    '-- On macOS, "ctrl+" automatically binds to Cmd and "alt+" binds to Option.',
    '-- Override a single key:  mindforge.keymap("saveFile", "<C-s>")',
    '-- Or override a table:',
    'mindforge.keybindings({',
  ];

  for (const cat of CATEGORY_ORDER) {
    const items = DEFAULT_KEYBINDINGS.filter((kb) => kb.category === cat);
    if (items.length === 0) continue;
    lines.push(`  -- ${cat}`);
    for (const kb of items) {
      const entry = `  ${kb.id} = "${kb.keys}",`;
      const pad = Math.max(2, 38 - entry.length);
      lines.push(`${entry}${' '.repeat(pad)}-- ${kb.label}`);
    }
    lines.push('');
  }

  lines.push('})');
  lines.push('');
  lines.push('-- ── Alternative Vim-style Binding for IDE Actions ──────────────────────────');
  lines.push('-- vim.keymap.set("n", "<C-b>", "mindforge:toggleSidebar")');
  lines.push('');
  lines.push('-- ── Plugins ────────────────────────────────────────────────────────────────');
  lines.push('-- mindforge.plugin("folke.twilight")');
  lines.push('-- mindforge.plugin("wfxr.minimap")');
  lines.push('-- mindforge.plugin("lewis6991.gitsigns")');
  lines.push('');
  return lines.join('\n');
}

function renderLuaLine(line: string, palette: ThemePalette): React.ReactNode {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('--')) {
    return <span style={{ color: hexWithAlpha(palette.muted, 0.85) }}>{line || ' '}</span>;
  }
  const commentIdx = line.indexOf(' -- ');
  const codePart = commentIdx >= 0 ? line.slice(0, commentIdx) : line;
  const commentPart = commentIdx >= 0 ? line.slice(commentIdx) : '';

  const eqMatch = codePart.match(/^(\s*[a-zA-Z0-9_.]+\s*=\s*)(.+)$/);
  if (eqMatch) {
    return (
      <>
        <span style={{ color: palette.highlight }}>{eqMatch[1]}</span>
        <span style={{ color: palette.accent }}>{eqMatch[2]}</span>
        {commentPart && <span style={{ color: hexWithAlpha(palette.muted, 0.82) }}>{commentPart}</span>}
      </>
    );
  }

  return (
    <>
      <span style={{ color: palette.text }}>{codePart || ' '}</span>
      {commentPart && <span style={{ color: hexWithAlpha(palette.muted, 0.82) }}>{commentPart}</span>}
    </>
  );
}

export const SettingDefaultInitLua: React.FC<SettingDefaultInitLuaProps> = ({
  palette,
  fontFamily,
  onOpenInitLua,
  onStatusToast,
}) => {
  const [filter, setFilter] = useState('');
  const [copied, setCopied] = useState(false);

  const fullSource = useMemo(() => buildDefaultInitLuaReference(), []);
  const lines = useMemo(() => {
    const all = fullSource.split('\n');
    const q = filter.trim().toLowerCase();
    if (!q) return all.map((text, idx) => ({ num: idx + 1, text }));
    return all
      .map((text, idx) => ({ num: idx + 1, text }))
      .filter((item) => item.text.toLowerCase().includes(q));
  }, [fullSource, filter]);

  const handleCopyAll = () => {
    const content = filter.trim() ? lines.map((l) => l.text).join('\n') : fullSource;
    void navigator.clipboard?.writeText(content);
    setCopied(true);
    onStatusToast?.(filter.trim() ? 'Copied filtered default init.lua lines' : 'Copied default init.lua reference');
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-3">
      {/* Header banner: Read-only notice + actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex items-center gap-2 rounded-[5px] px-2.5 py-1.5 text-[11.5px]"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.55),
            border: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
            color: hexWithAlpha(palette.muted, 0.95),
          }}
        >
          <Lock className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
          <span>Read-only reference — copy snippets into your own</span>
          <span className="font-mono font-medium" style={{ color: palette.text }}>.mindforge/init.lua</span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopyAll}
            className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1.5 text-[11.5px] font-medium transition-opacity hover:opacity-90"
            style={settingButtonStyle(palette)}
          >
            {copied ? <Check className="h-3.5 w-3.5" style={{ color: palette.accent }} /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : filter.trim() ? 'Copy Filtered' : 'Copy All'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenInitLua}
            className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1.5 text-[11.5px] font-medium transition-opacity hover:opacity-90"
            style={{
              backgroundColor: palette.accent,
              color: palette.bg,
            }}
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Open My init.lua</span>
          </button>
        </div>
      </div>

      {/* Filter input */}
      <div
        className="flex items-center gap-2 rounded-[6px] px-3 py-1.5"
        style={{
          backgroundColor: palette.isLight
            ? hexWithAlpha('#FFFFFF', 0.9)
            : hexWithAlpha(palette.sidebarBg, 0.72),
          border: `1px solid ${hexWithAlpha(palette.border, 0.42)}`,
        }}
      >
        <Search className="h-3.5 w-3.5 opacity-60" style={{ color: palette.muted }} />
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Search options, keymap ids, or comments..."
          aria-label="Search default init.lua reference"
          className="w-full bg-transparent text-[12px] outline-none"
          style={{ color: palette.text }}
        />
        {filter && (
          <button
            type="button"
            onClick={() => setFilter('')}
            className="cursor-pointer opacity-60 hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Un-editable code viewer */}
      <div
        className="mf-no-scrollbar overflow-x-auto overflow-y-auto rounded-[6px] select-text"
        style={{
          maxHeight: 'calc(100vh - 245px)',
          backgroundColor: palette.sidebarBg,
          border: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
          fontFamily: `"${fontFamily}", monospace`,
        }}
        aria-readonly="true"
      >
        <pre className="m-0 py-3 text-[11.5px] leading-[1.6]">
          {lines.length === 0 ? (
            <div className="px-4 py-6 text-center text-[12px]" style={{ color: palette.muted }}>
              No lines match &ldquo;{filter}&rdquo;.
            </div>
          ) : (
            lines.map((ln) => (
              <div key={ln.num} className="flex px-3 hover:bg-[var(--mf-hover)]">
                <span
                  className="mr-4 w-8 shrink-0 text-right select-none tabular-nums opacity-45"
                  style={{ color: palette.muted }}
                >
                  {ln.num}
                </span>
                <code className="whitespace-pre">{renderLuaLine(ln.text, palette)}</code>
              </div>
            ))
          )}
        </pre>
      </div>
    </div>
  );
};
