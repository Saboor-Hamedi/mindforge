/**
 * @file src/components/setting/tabs/initLuaRecipes.ts
 * @description Curated, validated `.mindforge/init.lua` recipes exposed in the interactive
 * `init.lua Studio` Settings tab. Every snippet uses only real MindForge Lua engine APIs
 * (`vim.g.*`, `vim.opt.*`, `mindforge.setup`, `mindforge.ui`, `mindforge.editor`,
 * `mindforge.terminal`, `mindforge.keybindings`, `mindforge.plugin`, `vim.keymap.set`)
 * so applying any recipe immediately updates the running IDE without errors.
 */

export interface InitLuaRecipe {
  id: string;
  title: string;
  stack: 'React / TS' | 'Rust' | 'Python' | 'Focus' | 'Vim' | 'Modular';
  summary: string;
  highlights: string;
  code: string;
}

export const INIT_LUA_RECIPES: InitLuaRecipe[] = [
  {
    id: 'react-ts-studio',
    title: 'React & TypeScript Studio',
    stack: 'React / TS',
    summary: '2-space indentation, clean JetBrains Mono layout, auto-save, and fast workspace keymaps.',
    highlights: '2 spaces · JetBrains Mono · Auto-save · Leader shortcuts',
    code: `-- React & TypeScript Studio preset
vim.g.mapleader = " "
vim.g.caret = "neon"

vim.opt.number = true
vim.opt.relativenumber = false
vim.opt.wrap = false
vim.opt.tabstop = 2
vim.opt.fontsize = 13
vim.opt.font = "JetBrains Mono"
vim.opt.cursorline = true

mindforge.editor({
  auto_save = true,
  sidebar_font_size = 12,
  dim_inactive_lines = false,
})

mindforge.ui({
  statusbar = true,
  lunaline_style = "minimal",
  lunaline_color = "theme_accent",
})

vim.keymap.set("n", "<leader>w", ":w", { desc = "Save active file" })
vim.keymap.set("n", "<leader>g", ":graph", { desc = "Open Knowledge Graph" })
vim.keymap.set("n", "<leader>t", ":term", { desc = "Toggle Terminal" })
vim.keymap.set("n", "<leader>m", ":Mason", { desc = "Open Mason LSP status" })
`,
  },
  {
    id: 'rustacean-minimal',
    title: 'Rustacean Minimal',
    stack: 'Rust',
    summary: '4-space Cargo-standard indentation, relative Vim line numbers, and crisp distraction-free chrome.',
    highlights: '4 spaces · Relative numbers · Block cursor · Minimal statusbar',
    code: `-- Rustacean Minimal preset
vim.g.mapleader = " "
vim.g.caret = "block"
vim.g.sound = "off"

vim.opt.number = true
vim.opt.relativenumber = true
vim.opt.wrap = false
vim.opt.tabstop = 4
vim.opt.fontsize = 13
vim.opt.font = "JetBrains Mono"
vim.opt.cursorline = true

mindforge.ui({
  statusbar = true,
  lunaline_style = "minimal",
  lunaline_color = "monochrome",
  show_cursor_pos = true,
})

mindforge.terminal({
  cursor_style = "block",
  scrollback = 20000,
})

vim.keymap.set("n", "<leader>w", ":w", { desc = "Save Rust buffer" })
vim.keymap.set("n", "<leader>t", ":term", { desc = "Open Cargo terminal" })
vim.keymap.set("n", "<leader>l", ":LspInfo", { desc = "Inspect rust-analyzer status" })
`,
  },
  {
    id: 'python-data-lab',
    title: 'Python & SQL Data Lab',
    stack: 'Python',
    summary: 'PEP-8 4-space tabs, PostgreSQL dialect default, and one-key script execution.',
    highlights: '4 spaces · PostgreSQL · <leader>r Run · Fira Code',
    code: `-- Python & SQL Data Lab preset
vim.g.mapleader = " "
vim.g.caret = "beam"
vim.g.sql_dialect = "postgresql"

vim.opt.number = true
vim.opt.relativenumber = false
vim.opt.wrap = true
vim.opt.tabstop = 4
vim.opt.fontsize = 14
vim.opt.font = "Fira Code"
vim.opt.cursorline = true

mindforge.editor({
  auto_save = true,
  sidebar_font_size = 12,
})

vim.keymap.set("n", "<leader>r", ":run", { desc = "Run Python or SQL script" })
vim.keymap.set("n", "<leader>w", ":w", { desc = "Save buffer" })
vim.keymap.set("n", "<leader>g", ":graph", { desc = "Open Knowledge Graph" })
`,
  },
  {
    id: 'zen-focus-writer',
    title: 'Zen Focus & Reading',
    stack: 'Focus',
    summary: 'Soft line wrap, Twilight inactive-line dimming, larger readable type, and calm cursor.',
    highlights: '15px type · Word wrap · Twilight focus · Clean UI',
    code: `-- Zen Focus & Reading preset
vim.g.mapleader = " "
vim.g.caret = "beam"
vim.g.sound = "off"

vim.opt.number = false
vim.opt.relativenumber = false
vim.opt.wrap = true
vim.opt.fontsize = 15
vim.opt.font = "Victor Mono"
vim.opt.cursorline = true

mindforge.setup({
  inline_markdown = true,
  caret_animations = false,
  caret_blink = true,
})

mindforge.editor({
  auto_save = true,
  dim_inactive_lines = true,
})

mindforge.ui({
  statusbar = true,
  lunaline_style = "minimal",
  show_word_count = true,
})
`,
  },
  {
    id: 'neovim-power-user',
    title: 'Neovim Power User',
    stack: 'Vim',
    summary: 'Relative jumps, keystroke HUD, Powerline LunaLine, gitsigns, minimap, and full leader chords.',
    highlights: 'Relative jumps · Powerline · Gitsigns + Minimap · Vim chords',
    code: `-- Neovim Power User preset
vim.g.mapleader = " "
vim.g.caret = "block"

vim.opt.number = true
vim.opt.relativenumber = true
vim.opt.showcmd = true
vim.opt.tabstop = 2
vim.opt.fontsize = 13

mindforge.ui({
  statusbar = true,
  lunaline_style = "powerline",
  lunaline_color = "dynamic",
  show_cursor_pos = true,
  show_progress = true,
})

mindforge.plugin("lewis6991.gitsigns")
mindforge.plugin("wfxr.minimap")

vim.keymap.set("n", "<leader>w", ":w", { desc = "Save buffer" })
vim.keymap.set("n", "<leader>e", ":sidebar", { desc = "Toggle Explorer" })
vim.keymap.set("n", "<leader>t", ":term", { desc = "Toggle Terminal" })
vim.keymap.set("n", "<leader>g", ":graph", { desc = "Open Knowledge Graph" })
vim.keymap.set("n", "<leader>m", ":plugins", { desc = "Open Extensions" })
`,
  },
  {
    id: 'modular-require-starter',
    title: 'Modular require("...") Entry',
    stack: 'Modular',
    summary: 'Split a growing config into .mindforge/lua/plugins/*.lua files just like lazy.nvim.',
    highlights: 'Multi-file config · require() loader · Clean entrypoint',
    code: `-- Modular .mindforge/init.lua entrypoint
-- Create optional sub-files under .mindforge/lua/plugins/ and load them below.
vim.g.mapleader = " "

vim.opt.number = true
vim.opt.tabstop = 2
vim.opt.fontsize = 13

-- Uncomment modules as you create them under .mindforge/lua/plugins/:
-- require("plugins.ui")
-- require("plugins.terminal")
-- require("plugins.keymaps")

vim.keymap.set("n", "<leader>w", ":w", { desc = "Save buffer" })
vim.keymap.set("n", "<leader>g", ":graph", { desc = "Open Knowledge Graph" })
`,
  },
];
