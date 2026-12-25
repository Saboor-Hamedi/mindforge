/**
 * Standard Neovim config folder structure (`.mindforge/nvim/`)
 * Users can drop in or customize their own options.lua, keymaps.lua, and plugins.lua.
 */
export const NVIM_CONFIG_FILES: Array<{ path: string; content: string }> = [
  {
    path: '.mindforge/nvim/init.lua',
    content: `-- MINDFORGE Neovim Entry Point
-- Mirrors standard ~/.config/nvim/init.lua layout.
-- Edit lua/options.lua, lua/keymaps.lua, or lua/plugins.lua to customize.

vim.g.mapleader = " "
vim.g.maplocalleader = " "

require("options")
require("keymaps")
require("plugins")
`,
  },
  {
    path: '.mindforge/nvim/lua/options.lua',
    content: `-- Standard Neovim Editor Options
local opt = vim.opt

opt.number = true
opt.relativenumber = true
opt.tabstop = 4
opt.shiftwidth = 4
opt.expandtab = true
opt.wrap = false
opt.cursorline = true
opt.termguicolors = true
opt.signcolumn = "yes"
opt.scrolloff = 6
opt.ignorecase = true
opt.smartcase = true
`,
  },
  {
    path: '.mindforge/nvim/lua/keymaps.lua',
    content: `-- Standard Neovim Keymaps (<leader> = Space)
local map = vim.keymap.set

map("n", "<leader>w", ":w", { desc = "Save active file" })
map("n", "<leader>q", ":q", { desc = "Close active tab" })
map("n", "<leader>r", ":run", { desc = "Run Python / SQL file" })
map("n", "<leader>e", ":sidebar", { desc = "Toggle file explorer" })
map("n", "<leader>t", ":term", { desc = "Toggle terminal / SQL grid" })
map("n", "<leader>d", ":db", { desc = "Open database connections" })
map("v", "<leader>r", ":run", { desc = "Run selection / active file" })
`,
  },
  {
    path: '.mindforge/nvim/lua/plugins.lua',
    content: `-- Active MindForge Extensions (Python + SQL + Neovim)
mindforge.plugin("ms-python.python")
mindforge.plugin("ms-python.vscode-pylance")
mindforge.plugin("charliermarsh.ruff")
mindforge.plugin("ms-python.black-formatter")
mindforge.plugin("mtxr.sqltools")
mindforge.plugin("adpyke.sql-formatter")
mindforge.plugin("windwp.nvim-autopairs")
mindforge.plugin("lukas-reineke.indent-blankline")
mindforge.plugin("lewis6991.gitsigns")
`,
  },
];
