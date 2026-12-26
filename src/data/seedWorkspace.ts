import { WorkspaceNode } from '../types';
import { buildDefaultSettingsReferenceJson } from '../features/settings/defaultSettingsRef';

const now = new Date().toISOString();

/**
 * Minimal internal configuration seed only (.mindforge/init.lua & settings.json).
 * No hardcoded demo folders or sample source files are placed in the user's workspace.
 */
export const SEED_WORKSPACE: WorkspaceNode[] = [
  { id: 'dir_mindforge', name: '.mindforge', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },
  {
    id: 'file_init_lua',
    name: 'init.lua',
    kind: 'file',
    parentId: 'dir_mindforge',
    language: 'lua',
    createdAt: now,
    updatedAt: now,
    content: `-- MINDFORGE IDE — Live Neovim Lua Configuration
-- Edit any option below and press Ctrl+S (or run :source) to apply live!

vim.g.mapleader = " "
vim.g.theme = "ayu"                 -- Try: tokyonight, catppuccin, dracula, nord, gruvbox, kanagawa
vim.g.accent = "#F43F5E"            -- Custom highlight accent hex (or nil for theme default)
vim.g.caret = "neon"                -- fire, water, electric, matrix, ice, glitch, neon, block, beam
vim.g.mode = "vim"                  -- "vim" (modal) or "hybrid" (modeless)
vim.g.sound = "off"                 -- off, thocky, clacky, creamy, marbly, poppy, clicky
vim.g.lunaline_style = "pill"       -- pill, powerline, floating, minimal
vim.g.wikilinks_in_comments = true  -- Preview & jump [[wikilinks]] directly inside code comments

-- Editor options (Neovim vim.opt syntax)
vim.opt.number = true
vim.opt.relativenumber = false
vim.opt.tabstop = 4
vim.opt.fontsize = 14
vim.opt.zoom = 100
vim.opt.font = "JetBrains Mono"
vim.opt.wrap = false
vim.opt.cursorline = true

-- Active IDE Extensions
mindforge.plugin("ms-python.python")
mindforge.plugin("ms-python.vscode-pylance")
mindforge.plugin("charliermarsh.ruff")
mindforge.plugin("ms-python.black-formatter")
mindforge.plugin("windwp.nvim-autopairs")
mindforge.plugin("lukas-reineke.indent-blankline")
mindforge.plugin("hiphish.rainbow-delimiters")
mindforge.plugin("lewis6991.gitsigns")
mindforge.plugin("mindforge.comment-wikilinks")

-- Custom Normal-mode keymaps
vim.keymap.set("n", "<leader>w", ":w", { desc = "Save active buffer" })
vim.keymap.set("n", "<leader>r", ":run", { desc = "Run active Python / JS / SQL file" })
vim.keymap.set("n", "<leader>g", ":graph", { desc = "Open Code-to-Docs Knowledge Graph" })
vim.keymap.set("n", "<leader>m", ":plugins", { desc = "Open Plugin Marketplace" })
vim.keymap.set("n", "<leader>t", ":term", { desc = "Toggle Embedded Terminal" })
vim.keymap.set("n", "<leader>p", ":preview", { desc = "Toggle Live Preview Pane" })
vim.keymap.set("n", "<leader>e", ":sidebar", { desc = "Toggle Directory Explorer" })

mindforge.setup({
  show_cmd_hud = true,
  inline_markdown = true,
})
`,
  },
  {
    id: 'file_settings_json',
    name: 'settings.json',
    kind: 'file',
    parentId: 'dir_mindforge',
    language: 'json',
    createdAt: now,
    updatedAt: now,
    content: `{
  // MINDFORGE IDE — VS Code-Compatible Settings (Press Ctrl+S or click Apply to hot-reload)
  "workbench.colorTheme": "ayu",
  "editor.fontFamily": "JetBrains Mono",
  "editor.fontSize": 14,
  "window.zoomLevel": 0,
  "editor.tabSize": 4,
  "editor.wordWrap": "off",
  "editor.lineNumbers": "on",
  "editor.renderLineHighlight": "all",
  "editor.cursorBlinking": "blink",
  "mindforge.inputMode": "vim",
  "vim.leader": " ",
  "mindforge.caret": "neon",
  "mindforge.caretAnimations": true,
  "mindforge.sound": "off",
  "mindforge.showCmdHud": true,
  "mindforge.wikilinksInComments": true,
  "mindforge.inlineMarkdown": true,
  "workbench.sideBar.visible": true,
  "mindforge.sidebarWidth": 228,
  "workbench.statusBar.visible": true,
  "mindforge.lunaline.style": "pill",
  "mindforge.lunaline.colorMode": "dynamic",
  "sqltools.defaultDialect": "postgresql",
  "files.exclude": {
    "**/node_modules": true,
    "**/.git": true,
    ".gitignore": true,
    "**/dist": true,
    "**/__pycache__": true,
    "**/.venv": true,
    "**/.env": true
  }
}
`,
  },
  {
    id: 'file_default_settings_json',
    name: 'defaultSettings.json',
    kind: 'file',
    parentId: 'dir_mindforge',
    language: 'json',
    createdAt: now,
    updatedAt: now,
    content: buildDefaultSettingsReferenceJson(),
  },
];
