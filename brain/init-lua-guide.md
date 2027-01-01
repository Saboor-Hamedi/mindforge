# Configuring MindForge with `init.lua` (`init-lua-guide.md`)

MindForge IDE uses a Neovim-compatible Lua configuration file at **`.mindforge/init.lua`**. You can either apply a ready-made preset in **Settings (`Ctrl+,`) → init.lua Studio** or edit `.mindforge/init.lua` directly and press **`Ctrl+S`** (or run **`:source`**) to apply changes live without restarting.

---

## 1. Fastest Way to Start: `init.lua Studio`

Open **Settings (`Ctrl+,`) → init.lua Studio** to:
- **Quick Recipes**: Preview and apply curated setups in one click — **React & TypeScript Studio**, **Rustacean Minimal**, **Python & SQL Data Lab**, **Zen Focus & Reading**, **Neovim Power User**, or **Modular `require("...")` Starter**.
- **Default Reference**: Browse and search every built-in option, LunaLine property, terminal option, plugin ID, and keybinding ID in a read-only reference view.

---

## 2. Core Globals (`vim.g.*`)

```lua
vim.g.mapleader = " "            -- Leader key for <leader> mappings
vim.g.theme = "tokyonight"       -- Theme ID (built-in or Open VSX theme)
vim.g.accent = "#7AA2F7"         -- Optional hex accent override (or nil)
vim.g.caret = "neon"             -- neon | beam | block | underline | fire | water | ice | matrix
vim.g.sound = "off"              -- off | thocky | mechanical | typewriter
vim.g.sql_dialect = "postgresql" -- postgresql | mariadb | mysql | sqlite
```

---

## 3. Editor Options (`vim.opt.*`)

```lua
vim.opt.number = true            -- Absolute line numbers
vim.opt.relativenumber = true    -- Relative line numbers for fast Vim jumps (10j, 5k)
vim.opt.wrap = false             -- Soft word wrap
vim.opt.tabstop = 2              -- Indentation spaces (2 | 4 | 8)
vim.opt.fontsize = 13            -- Editor font size in px (11..22)
vim.opt.zoom = 100               -- UI zoom percentage (70..200)
vim.opt.font = "JetBrains Mono"  -- JetBrains Mono | Fira Code | Victor Mono
vim.opt.cursorline = true        -- Highlight active cursor line
vim.opt.showcmd = true           -- Show Vim keystroke HUD while typing chords
vim.opt.showtabs = true          -- Show top file & view tab bar
vim.opt.selectionbg = nil        -- Optional hex selection background override
```

---

## 4. Layout, Editor, Terminal & Plugins (`mindforge.*`)

### Core Behavior (`mindforge.setup`)
```lua
mindforge.setup({
  inline_markdown = true,        -- Live inline markdown rendering
  caret_animations = true,       -- Smooth animated caret trail
  caret_blink = true,            -- Caret blink animation
})
```

### UI & LunaLine Status Bar (`mindforge.ui`)
```lua
mindforge.ui({
  sidebar = true,                -- Show left Explorer sidebar on startup
  sidebar_width = 250,           -- Explorer width in px
  statusbar = true,              -- Show LunaLine footer bar
  lunaline_style = "minimal",    -- minimal | floating | pill | powerline
  lunaline_color = "dynamic",    -- dynamic | theme_accent | monochrome
  show_cursor_pos = true,        -- Line:Col readout
  show_progress = true,          -- File scroll percentage
  show_word_count = false,       -- Word count for markdown/prose
})
```

### Extended Editor (`mindforge.editor`)
```lua
mindforge.editor({
  auto_save = true,              -- Auto-save dirty disk files after 5s idle
  sidebar_font_size = 12,        -- Explorer tree font size (10..20)
  dim_inactive_lines = false,    -- Twilight focus mode (toggle anytime with Alt+T)
  selection_bg = nil,            -- Optional hex selection background
})
```

### Integrated Terminal (`mindforge.terminal`)
```lua
mindforge.terminal({
  default_profile = "pwsh",      -- nil (auto) | pwsh | powershell | git-bash | zsh | bash | cmd | wsl
  cursor_style = "block",        -- block | bar | underline
  cursor_blink = true,
  font_size = 13,                -- 10..22
  scrollback = 10000,            -- 1000..50000 lines
  confirm_kill_all = true,       -- Confirm before killing all sessions
})
```

### Built-In Plugins (`mindforge.plugin`)
```lua
mindforge.plugin("lewis6991.gitsigns") -- Inline Git diff gutter bars
mindforge.plugin("wfxr.minimap")       -- Code minimap overview
mindforge.plugin("folke.twilight")     -- Dim inactive lines focus mode
```

---

## 5. Keymaps (`vim.keymap.set` & `mindforge.keybindings`)

### Neovim Modal Keymaps
Bind leader sequences or mode-specific chords to Ex commands or IDE actions:
```lua
vim.keymap.set("n", "<leader>w", ":w", { desc = "Save active buffer" })
vim.keymap.set("n", "<leader>r", ":run", { desc = "Run Python / JS / SQL file" })
vim.keymap.set("n", "<leader>g", ":graph", { desc = "Open Knowledge Graph" })
vim.keymap.set("n", "<leader>t", ":term", { desc = "Toggle Terminal" })
vim.keymap.set("n", "<leader>e", ":sidebar", { desc = "Toggle Explorer" })
vim.keymap.set("n", "<leader>m", ":Mason", { desc = "Open Mason LSP status" })
vim.keymap.set("n", "<C-b>", "mindforge:toggleSidebar")
```

### Rebinding IDE Shortcuts
Accepts IDE notation (`"ctrl+shift+p"`, `"alt+z"`) or Vim notation (`"<C-s>"`, `"<M-z>"`). On macOS, `ctrl+` automatically maps to `Cmd` and `alt+` maps to `Option`.
```lua
-- Single override:
mindforge.keymap("saveFile", "<C-s>")

-- Table override:
mindforge.keybindings({
  toggleSidebar = "ctrl+b",
  toggleTerminal = "ctrl+j",
  commandPalette = "ctrl+shift+p",
  openGraph = "ctrl+g",
  zenMode = "ctrl+shift+z",
})
```

---

## 6. Modular Multi-File Config with `require("...")`

Just like `lazy.nvim`, you can split a large config into smaller Lua files under `.mindforge/lua/`:

```text
.mindforge/
├── init.lua
└── lua/
    └── plugins/
        ├── ui.lua
        ├── terminal.lua
        └── keymaps.lua
```

Inside `.mindforge/init.lua`:
```lua
vim.g.mapleader = " "
require("plugins.ui")
require("plugins.terminal")
require("plugins.keymaps")
```

MindForge searches `.mindforge/lua/`, `.mindforge/nvim/lua/`, `.mindforge/`, `lua/`, and workspace root automatically, with cycle protection and live diagnostics if a required module has a syntax error.

---

## 7. Live Validation & Quick Fixes

While editing `.mindforge/init.lua`, MindForge checks your config live:
- Catches unclosed `function`/`if`/`for`/`while`/`repeat` blocks and mismatched braces.
- Flags common typos like `vim.op` (should be `vim.opt`), `minforge` (`mindforge`), `===` (`==`), and `!=` (`~=`).
- Press **`Ctrl+.`** on any highlighted line to apply an instant Quick Fix.
- Save with **`Ctrl+S`** or run **`:source`** to reload immediately.
