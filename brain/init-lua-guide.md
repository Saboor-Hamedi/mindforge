# Configuring MindForge (`init.lua`)

Configure MindForge via **`.mindforge/init.lua`** (open with `:lua` or `Ctrl+Alt+,`, hot-reload with `Ctrl+S` or `:source`) or apply 1-click presets in **Settings (`Ctrl+,`) → init.lua Studio**.

## Globals & Editor Options

```lua
vim.g.mapleader = " "              -- Leader key for <leader> mappings
vim.g.theme = "tokyonight"         -- Built-in or Open VSX theme ID
vim.g.accent = nil                 -- Optional hex override (e.g. "#7AA2F7")
vim.g.caret = "neon"               -- neon | beam | block | underline | fire | water | ice | matrix
vim.g.sound = "off"                -- off | thocky | mechanical | typewriter
vim.g.sql_dialect = "postgresql"   -- postgresql | mariadb | mysql | sqlite

vim.opt.number = true
vim.opt.relativenumber = true
vim.opt.wrap = false
vim.opt.tabstop = 2                -- 2 | 4 | 8
vim.opt.fontsize = 13              -- 11..22
vim.opt.zoom = 100                 -- 70..200
vim.opt.font = "JetBrains Mono"    -- JetBrains Mono | Fira Code | Victor Mono
vim.opt.cursorline = true
vim.opt.showcmd = true
vim.opt.showtabs = true
```

## MindForge Blocks & Plugins

```lua
mindforge.setup({ inline_markdown = true, caret_animations = true, caret_blink = true })

mindforge.ui({
  sidebar = true,
  sidebar_width = 250,
  statusbar = true,
  lunaline_style = "minimal",      -- minimal | floating | pill | powerline
  lunaline_color = "dynamic",      -- dynamic | theme_accent | monochrome
  show_cursor_pos = true,
  show_progress = true,
  show_word_count = false,
})

mindforge.editor({
  auto_save = true,
  sidebar_font_size = 12,          -- 10..20
  dim_inactive_lines = false,      -- Toggle anytime with Alt+T
  selection_bg = nil,
})

mindforge.terminal({
  default_profile = nil,           -- nil (auto) | pwsh | powershell | git-bash | zsh | bash | cmd | wsl
  cursor_style = "block",          -- block | bar | underline
  cursor_blink = true,
  font_size = 13,
  scrollback = 10000,
  confirm_kill_all = true,
})

mindforge.breadcrumbs({
  enabled = true,                  -- Show or hide breadcrumb bar above editor
  file_path = "on",                -- "on" (full) | "last" (file only) | "off"
  show_symbols = true,             -- Show code symbols & outline dropdown
  show_icons = true,               -- Show folder/file/symbol icons
  close_on_select = false,         -- false: keep browsing | true: close on click
})

mindforge.plugin("lewis6991.gitsigns")
mindforge.plugin("wfxr.minimap")
mindforge.plugin("folke.twilight")
```

## Keymaps & IDE Shortcuts

```lua
-- Normal-mode leader keymaps
vim.keymap.set("n", "<leader>w", ":w", { desc = "Save" })
vim.keymap.set("n", "<leader>r", ":run", { desc = "Run file" })
vim.keymap.set("n", "<leader>g", ":graph", { desc = "Knowledge Graph" })
vim.keymap.set("n", "<leader>m", ":Mason", { desc = "Mason LSP" })

-- Rebind IDE shortcuts (accepts "ctrl+shift+p" or "<C-s>")
mindforge.keymap("saveFile", "<C-s>")
mindforge.keybindings({
  toggleSidebar = "ctrl+b",
  toggleTerminal = "ctrl+j",
  commandPalette = "ctrl+shift+p",
  openCommandDock = "ctrl+shift+;",
  toggleZen = "ctrl+shift+z",
})
```

## Modular `require("...")` & Live Validation

Split configs into dedicated plugin files under `.mindforge/lua/plugins/` (or global `~/.mindforge/lua/plugins/`) — for example `.mindforge/lua/plugins/breadcrumbs.lua` containing `mindforge.breadcrumbs({ ... })` — and load them from `.mindforge/init.lua` with:

```lua
require("plugins.breadcrumbs")
require("plugins.ui")
require("plugins.terminal")
require("plugins.keymaps")
```

You can also configure breadcrumbs via VS Code-compatible `.mindforge/settings.json` keys (`breadcrumbs.enabled`, `breadcrumbs.filePath`, `breadcrumbs.symbols`, `breadcrumbs.icons`, `breadcrumbs.closeOnSelect`) or visually in **Settings (`Ctrl+,`) → Editor → Breadcrumbs**.

While editing, built-in Lua diagnostics catch unclosed blocks, mismatched delimiters, and typos (`vim.op`, `minforge`, `===`, `!=`) with `Ctrl+.` Quick Fixes.
