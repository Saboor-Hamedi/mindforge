# Vim Navigation

MindForge is a pure Neovim-first modal editing IDE for users who prefer home-row navigation, composition, and precision text editing.

---

### Active Mode Indicator
Check the bottom status dock (LunaLine) anytime:
- **`NORMAL`** — Navigation, motions, operators, and commands.
- **`INSERT`** — Typing, auto-pairing, and completions (`Esc` returns to Normal).
- **`VISUAL` / `V-LINE`** — Character-wise and line-wise selection.

Click the mode indicator to open the quick menu for **Settings** and **Extensions**.

---

## Editor Submodes

In Vim mode, the editor operates across distinct submodes:
- **Normal Mode**: For navigation, paragraph traversal, text objects, and commands.
- **Insert Mode**: For standard typing and text insertion.
- **Visual Mode (v)**: For character-wise selection.
- **Visual Line Mode (V)**: For full-line selection and block actions.
- **Command-line Mode (:)**: For file, documentation, and app commands.

> Note: Following Neovim conventions, **Normal**, **Visual (`v`)**, and **Visual-Line (`V` / `V-LINE`)** all share a **Block** caret, while **Insert** uses a thin **Beam** (`|`) caret so you can tell at a glance when typing is active. To use a Block caret in Insert mode as well, set `vim.g.caret = "block"` in `init.lua` (or choose **Block** in **Settings → Appearance → Caret**).

---

## Home-Row Navigation

- **h / j / k / l**: Move cursor Left, Down, Up, and Right
- **w**: Jump forward to start of next word
- **b**: Jump backward to previous word
- **e**: Jump forward to end of current word
- **0**: Jump to beginning of line
- **$**: Jump to end of line
- **gg**: Jump to the very beginning of the document
- **G**: Jump to the very end of the document

---

## Mode Transitions

- **i**: Enter Insert mode before cursor
- **I**: Enter Insert mode at beginning of line
- **a**: Enter Insert mode after cursor
- **A**: Enter Insert mode at end of line
- **o**: Insert new line below and enter Insert mode
- **O**: Insert new line above and enter Insert mode
- **v**: Toggle Visual character selection mode
- **V**: Toggle Visual Line selection mode
- **Esc**: Return to Normal mode

---

## Task Checklists & Productivity Actions

- **Ctrl+Shift+X**: Toggle task checklist (`- [ ]` <-> `- [x]`)
  - Works on the current row in Normal mode.
  - In Visual and Visual Line modes, toggles every checklist row across your selection simultaneously.
  - Automatically triggers an immediate database save.
- **Ctrl + E**: Toggle between Inline Live Markdown rendering and Raw Monospace mode.
- **Ctrl + J**: Toggle the interactive Terminal panel dock.

---

## Customizing Keybindings & `keymap.json`

MindForge allows complete, interactive remapping of Vim commands:
- **Interactive UI**: Open Settings (`Ctrl + ,`) -> **Keybindings**. Click any key to rebind, `[+]` to add alternate bindings (like `ArrowUp` alongside `k`), or `[↺]` to restore defaults.
- **JSON Configuration**: All bindings are read from and saved to `keymap.json` in your local settings directory. You can edit this file directly or manage it in the app.
- **Conflict Safe**: The recorder warns you if a combination is already bound and reassigns cleanly upon confirmation.

---

## In-Buffer Search

- **/pattern**: Search forward in document for matching text
- **?pattern**: Search backward in document
- **n**: Jump to next search occurrence
- **N**: Jump to previous search occurrence

---

## Command Mode (: )

Press `:` from Normal mode to open the command palette:
- **:w**: Save active note immediately
- **:q**: Quit MindForge
- **:doc**: Open built-in Documentation viewer
- **:editor**: Return to Notes editor
- **:stats**: Open daily writing statistics
- **:d / :delete**: Delete active note with confirmation prompt
- **:help**: Open command quick reference

---

## ShowCmd Keystroke & Command HUD

---

## Modular `init.lua` Configuration (`require("plugins.*")`)

MindForge supports splitting your Neovim/IDE configuration into modular Lua files and loading them from your root `.mindforge/init.lua` using standard `require("...")` calls:

```lua
-- .mindforge/init.lua (root entry point)
vim.g.mapleader = " "

require("plugins.terminal")
require("plugins.editor")
require("plugins.keymaps")
```

### Module Resolution Search Order (Workspace + Global `~/.mindforge/lua/`)
When `init.lua` calls `require("plugins.terminal")`, MindForge automatically resolves modules across both the active workspace and your global `~/.mindforge/` config directory (loaded via Rust `read_user_lua_modules`, so modular `require("plugins.*")` works in **every** project workspace) with circular-require protection:
1. `.mindforge/lua/plugins/terminal.lua` (or `.../init.lua`)
2. `.mindforge/nvim/lua/plugins/terminal.lua` (or `.../init.lua`)
3. `.mindforge/plugins/terminal.lua` (or `.../init.lua`)
4. `lua/plugins/terminal.lua` (or `.../init.lua`)
5. `plugins/terminal.lua` (or `.../init.lua`)
6. Global `~/.mindforge/lua/`, `~/.mindforge/nvim/lua/`, and `~/.mindforge/plugins/`

### Live Apply & Scoped Diagnostics
- Pressing **`Ctrl + S`** or running **`:w`** / **`:source`** on `init.lua`, any modular `.lua` config file (e.g. `lua/plugins/terminal.lua`), or `settings.json` applies changes **live immediately**.
- Lua diagnostics are strictly scoped to the file that produced them (`init.lua` notices never bleed onto modular plugin files) and render inside compact, theme-matched tooltips (`max-width: 380px`).

### Available MindForge Lua Configuration Blocks
- `mindforge.terminal({ default_profile, cursor_style, cursor_blink, font_size, scrollback, confirm_kill_all })`
- `mindforge.editor({ auto_save, sidebar_font_size, dim_inactive_lines, selection_bg, font, font_size, tab_size, wrap, number, relativenumber, cursorline })`
- `mindforge.ui({ sidebar, sidebar_width, statusbar, lunaline_style, lunaline_color, show_cursor_pos, show_progress, show_word_count, zen, exclude })`
- `mindforge.setup({ inline_markdown, caret_animations, caret_blink })`
- `mindforge.keybindings({ saveFile = "<C-s>", quickOpen = "<C-p>" })` / `mindforge.keymap("actionId", "combo")`
- `mindforge.plugin("plugin.id")`

Press **`Ctrl + S`** or run **`:source`** after editing any Lua config file to apply changes live.


MindForge features a floating Heads-Up Display (HUD) in the bottom-right corner of the editor window:
- **`[VIM]` badge**: Real-time tracking of pending multi-key operators (e.g. `d`, `c`, `40j`, `ci"`, `ya)`).
- **`[VIS]` badge**: Visual mode selection chords (e.g. `vi"`, `va(`).
- **`[FIND]` badge**: Active forward and backward search queries (`/needle`, `?query`).
- **`[CMD]` badge**: Live command-line buffer tracking (`:w`, `:doc`, `:editor`).
- **Auto Fade-out**: Automatically fades after 2.0s for pending commands and 1.2s for completed actions.
