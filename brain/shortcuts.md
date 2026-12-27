# Keyboard Shortcuts

MindForge provides an extensive suite of intuitive, ergonomic keyboard shortcuts so you can write, navigate, and edit at maximum speed without taking your hands off the keyboard.

---

## Global Shortcuts

- **Ctrl + N**: Create a new blank note
- **Ctrl + S**: Quick save active note to local SQLite database
- **Ctrl + W**: Close active tab
- **Ctrl + 1 .. 9**: Switch directly to tab 1 through 9
- **Ctrl + Tab**: Switch to next open tab
- **Ctrl + Shift + Tab**: Switch to previous open tab
- **Ctrl + B**: Toggle notes sidebar open or closed
- **Ctrl + I**: Toggle Backlinks reference tab in Right Pane (`:backlinks`, `:bl`, `:links`)
- **Ctrl + Shift + O**: Toggle Document Outline (H1-H6) tab in Right Pane (`:outline`, `:ol`, `:headings`)
- **Ctrl + .**: Open Quick Fix / Code Actions menu (customizable in Settings → Shortcuts)
- **Ctrl + P**: Open fast fuzzy search across all notes
- **Ctrl + R**: Quick rename active note (outside editor)
- **Ctrl + E**: Toggle Inline Live Markdown Mode vs Raw Monospace Editor
- **Ctrl + J**: Toggle integrated interactive Terminal dock (when autocomplete/hover inactive)
- **Ctrl + \\**: Toggle side-by-side Live Markdown Preview split
- **Ctrl + Shift + B**: Toggle AI Engineering Mentor / Agent right pane (immediately focuses the composer on open, and restores exact prior focus and editor position on close)
- **Ctrl + Shift + P**: Open centered Command Palette (with immediate typing focus)
- **Ctrl + Shift + X**: Open Extensions & Open VSX Marketplace tab (`ArrowUp`/`ArrowDown` to navigate)
- **Ctrl + Shift + M**: Toggle Editor Minimap ON/OFF (`:minimap`, `:minimap on`, `:minimap off`)
- **Ctrl + Shift + Z**: Toggle Zen Mode (`:zen`)
- **Ctrl + ,**: Open Settings & Preferences instantly (`SettingTabs` + `SettingPanel`)
- **Ctrl + ?**: Open Keyboard Shortcuts settings directly (`Settings → Shortcuts`)
- **Alt + T**: Toggle Twilight focus dimming (dims inactive lines; `:twilight`)
- **Alt + W** / **Ctrl + Alt + H/J/K/L**: Switch focus between split editor panes
- **F12** / **`gd`** / **Ctrl + Click**: Go to Definition (via native Rust LSP + cross-file disk fallback + workspace symbol search)
- **Shift + F12**: Find All References
- **F2** (inside editor) / **`:rn`** / **`:renamesymbol`**: Rename Symbol via native Rust LSP (or smart in-file word-boundary rename in web preview); **F2** outside the editor renames the active file
- **Alt + Left**: Navigate back after Go to Definition
- **`K`** (Normal mode): Show LSP Hover documentation card
- **Ctrl + .**: Open Quick Fix code actions menu
- **Ctrl + Alt + N** / `:newwin`: Open a fresh New Window
- **Alt + H / Alt + J / Alt + K**: Open syntax-highlighted Code History & Diff switcher
- **Ctrl + J / Ctrl + `**: Toggle persistent streaming Bash Terminal dock (supports `mind .`)
- **Ctrl + Shift + D**: Safely delete active note (with confirmation modal)
- **[[**: Open Wikilink Autocomplete popup in Insert mode
- **Ctrl + J / Ctrl + K** (in Autocomplete / Lists): Navigate suggestions down / up (does not conflict with Terminal)
- **Enter / Tab** (in Autocomplete): Insert clean wikilink without duplicate brackets
- **Enter on `[[link]]`**: When cursor is placed on or inside any wikilink in Normal mode, pressing `Enter` follows/opens the target note (hovering strictly displays preview, never opens a tab)
- **Esc**: Dismiss autocomplete, close hover preview, close modal, or return to Normal mode

---

## Zen Mode & Modular Interface Commands

MindForge gives you full control over every single piece of the interface. Hide or show any element on demand, and Zen mode is faithfully persisted across sessions:
- **Ctrl + .** or `:zen`: Toggle Zen mode (strictly hides titlebar, tabs, sidebar, preview, and terminal for an uninterrupted focus canvas; preserved in SQLite)
- `:titlebar` (or `:tb`, `:set titlebar` / `:set notitlebar`): Toggle the top window titlebar
- `:sidebar` (or `:sb`, `:set sidebar` / `:set nosidebar`): Toggle notes sidebar
- `:tabs` (or `:tabbar`, `:set tabs` / `:set notabs`): Toggle document tabs strip
- `:ai` (or `:agent`, `:set ai` / `:set noai`): Toggle AI Assistant pane
- `:backlinks` (or `:bl`, `:links`, `:set backlinks`): Toggle Backlinks panel in right pane (Ctrl+I)
- `:outline` (or `:ol`, `:headings`, `:set outline`): Toggle Document Outline in right pane (Ctrl+Shift+O)
- `:preview` (or `:set preview` / `:set nopreview`): Toggle live Markdown preview
- `:dashboard` (or `:welcome`): Toggle the Neovim-style ASCII dashboard
- `:blur` (or `:acrylic`, `:mica`, `:noblur`): Toggle Windows DWM Acrylic/Mica backdrop blur
- `:opacity <0.2-1.0>` (or `:set opacity <val>`): Set window opacity percentage
- `:font <name>`: Switch editor typography to JetBrains Mono, Iosevka, Victor Mono, Fira Code, Caskaydia Cove, or Berkeley Mono
- `:settings` (or `:pref`, `:set`): Open Preferences & Settings modal

---

## Window Navigation & Borderless Dragging

- **Alt + Left-Click Drag Anywhere**: Move the borderless window instantly from any position on the canvas or background without needing a titlebar.
- **Top-Edge Grab Strip (7px)**: Drag the window from the top boundary when the titlebar is hidden or in Zen mode.
- **Statusbar Drag**: Grab and drag the window from any unoccupied area of the bottom dock.

---

## Customizing Shortcuts & Options in `init.lua`

MF IDE is **pure Neovim (`init.lua`)** — you do **not** use `settings.json`. Open your config anytime with `:lua` (or `Ctrl + Shift + P` → `Preferences: Open Neovim Config (init.lua)`), edit, and save (`Ctrl + S` or `:w`) to apply live:

```lua
-- Leader key (default Space)
vim.g.mapleader = " "

-- Remap ANY IDE command or toggle in Normal mode with vim.keymap.set:
vim.keymap.set("n", "<leader>m", ":minimap", { desc = "Toggle Minimap" })
vim.keymap.set("n", "<leader>t", ":twilight", { desc = "Toggle Twilight dim" })
vim.keymap.set("n", "<leader>x", ":plugins", { desc = "Open Extensions" })
vim.keymap.set("n", "<leader>g", ":graph", { desc = "Open Project Graph" })
vim.keymap.set("n", "<leader>f", ":format", { desc = "Format active file" })
vim.keymap.set("n", "<leader>r", ":run", { desc = "Run active file" })
vim.keymap.set("n", "<leader>rn", ":rn", { desc = "Rename Symbol (LSP)" })
vim.keymap.set("n", "<leader>w", ":newwin", { desc = "Open New Window" })

-- Toggle core editor options in init.lua:
vim.opt.number = true           -- Line numbers
vim.opt.relativenumber = false  -- Relative line numbers
vim.opt.twilight = false        -- Dim inactive lines (Alt+T / :twilight)
vim.opt.showcmd = true          -- Bottom-right Vim key HUD
vim.opt.zoom = 100              -- Default zoom percentage (synced with Ctrl+0)
vim.opt.tabstop = 4             -- Indentation width
```

You can visually rebind **every** global and in-editor shortcut (including `Ctrl+F`, `Ctrl+H`, `Ctrl+=/- /0`, `F12`, `F2` Rename Symbol, and `Ctrl+.` Quick Fix) in **Settings (`Ctrl + ,`) → Shortcuts** (`Ctrl + ?`) — changes take effect immediately inside the CodeMirror 6 editor with zero restart.

---

## Code Minimap

- **Shortcut**: `Ctrl + Shift + M` (toggles Minimap ON/OFF immediately)
- **Neovim command**: `:minimap`, `:minimap on`, `:minimap off`
- **Custom `init.lua` keymap**:
  ```lua
  vim.keymap.set("n", "<leader>m", ":minimap", { desc = "Toggle Minimap" })
  ```
- **Visual toggle**: **Settings (`Ctrl + ,`) → Editor → Code minimap**

---

## Text Editing & Line Manipulation

- **Tab**: Indent line 4 spaces or advance to next table cell
- **Shift + Tab**: Dedent line 4 spaces or retreat to previous table cell
- **Ctrl + ]**: Indent line or selected block 4 spaces right
- **Ctrl + [**: Dedent line or selected block 4 spaces left
- **Ctrl + D**: Duplicate current line or selection directly below
- **Ctrl + C**: Copy selected text to system clipboard
- **Ctrl + X**: Cut selected text to system clipboard
- **Ctrl + V**: Paste text from system clipboard
- **Ctrl + A**: Select all text in active note (automatically switches Vim into Visual mode)
- **d / x after selection or Ctrl+A**: Deletes entire selected range immediately in Vim mode
- **Shift + D (`D`) in Vim**: Delete from cursor to end of current line (`d$`)
- **Shift + C (`C`) in Vim**: Change from cursor to end of current line (`c$`) and switch to Insert mode

---

## Markdown Tables & Code Blocks

- **Tab** (in table): Move to next cell; automatically appends a new row when pressed at the end of the table
- **Shift + Tab** (in table): Move to previous cell
- **Enter** (in table header): Automatically inserts markdown divider row (`|---|---|`) and starts the first body row
- **Enter** (in table body): Creates a new aligned table row without splitting text
- **Ctrl + Enter**: Cleanly exit a table or code fence block below

---

## Word & Cursor Navigation

- **Ctrl + Left**: Jump cursor one word to the left
- **Ctrl + Right**: Jump cursor one word to the right
- **Ctrl + Backspace**: Delete entire word behind cursor
- **Ctrl + Delete**: Delete entire word ahead of cursor
- **Home**: Jump cursor to start of current visual line
- **End**: Jump cursor to end of current visual line
- **Page Up / Page Down**: Scroll viewport by full page

---

## Code Folding (Functions, Classes, Blocks & Comments)

MindForge supports fast CodeMirror 6 code folding with inline `{...}` pills and folded line counts (e.g. `12 lines`) for functions, classes, control-flow blocks, brackets, and multi-line comments:
- **Gutter chevrons**: Hover the line-number gutter to reveal fold chevrons and click to collapse or expand any block.
- **Double-click**: Double-click a foldable line in the gutter to toggle folding.
- **Toolbar button**: Click **Fold All / Unfold** in the editor toolbar.
- **Keyboard shortcuts**:
  - **Ctrl + Shift + [**: Fold the enclosing block at cursor
  - **Ctrl + Shift + ]**: Unfold the enclosing block at cursor
  - **Ctrl + Alt + [**: Fold all top-level blocks
  - **Ctrl + Alt + ]**: Unfold all blocks
- **Vim Normal-mode motions**:
  - **`za`**: Toggle fold under cursor
  - **`zc`**: Close (fold) block under cursor
  - **`zo`**: Open (unfold) block under cursor
  - **`zM`**: Fold all top-level blocks
  - **`zR`**: Unfold all blocks

---

## Line Numbers & Live Preview

- `:nu` / `:set nu`: Show line numbers gutter
- `:nonu` / `:set nonu`: Hide line numbers gutter
- `:preview` / `:set preview`: Toggle live markdown preview side-by-side
- `:nopreview` / `:set nopreview`: Close live markdown preview
- Drag the center pill knob between the editor and preview to smoothly resize the split ratio
