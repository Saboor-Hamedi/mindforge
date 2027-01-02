# MindForge IDE — Workbench Guide

How the core surfaces of MindForge IDE connect in day-to-day engineering.

## 1. Workbench Layout

- **Left Sidebar (`Ctrl+B`)**: Switch between **Explorer** (`Ctrl+Shift+E`), **Search** (`Ctrl+Shift+F`), **Git** (`Ctrl+Shift+G`), **Database** (`Ctrl+Alt+Q`), and **Tests** (`Ctrl+Alt+T`). Hidden and `.gitignore` items stay dimmed.
- **Center Editor & Unified Tabs**: Hosts code buffers, split panes (`Ctrl+Alt+\`), Markdown live preview (`Ctrl+E`), Image Viewer, Knowledge Graph, Docs Hub, Settings, and Marketplace in one drag-to-reorder tab bar.
  - **Tab Customization (`settings.json`)**: Customize close button side (`"tabClosePosition": "left" | "right"`), tab layout (`"tabMode": "multiple" | "single"`), active tab elevation (`"tabStyle": "elevated" | "minimal"`), inactive hover highlight (`"tabShowHover": true | false`), and selectable tab titles (`"tabSelectableTitle": true | false`).
  - **Breadcrumb Customization (Settings → Editor → Breadcrumbs)**: Show or hide breadcrumbs (`"showBreadcrumbs": true | false`), control file path display (`"breadcrumbsFilePath": "on" | "last" | "off"`), toggle code symbols (`"breadcrumbsShowSymbols"`), toggle icons (`"breadcrumbsShowIcons"`), and choose whether selecting a file/symbol closes the picker (`"breadcrumbsCloseOnSelect"`).
  - Closing any view tab (Project Graph, GitHub Profile, Schema Graph) closes both the tab and its view together; pressing `Escape` never closes open workspace tabs.
- **Right Inspector (`Ctrl+\`)**: Hosts **Preview**, **Links** (backlinks & outgoing `[[wikilinks]]`), **Outline**, and the **AI Mentor Agent** (`Ctrl+Shift+B`).
- **Bottom Terminal (`Ctrl+J`) & Status Bar (`LunaLine`)**: Persistent multi-session terminal (`terminal.md`) with unified **Terminal | Problems | Debug** header tabs (right-click the terminal header to show/hide tabs, saved to `app_config.json`), plus mode badge, SQL dialect, Python environment, and cursor coordinates.
- **IDE Screen Recorder (`:record` / `:rec` / `:recorder` or `Ctrl+Shift+R`)**: Lightweight floating recorder bar (also accessible via the video camera icon inside the `:` command bar) that captures the MindForge window natively via `ffmpeg` with **zero browser permission modals**, **0–300% microphone boost**, **85 Hz–14 kHz voice noise filtering + limiting**, a live **bottom-border save progress bar** (`0% → 100%` until `Saved MP4`), crash-safe temp-file recording, and **high-quality H.264/AAC MP4 save-as export**. Rebind its shortcut in **Settings (`Ctrl+,`) → Shortcuts (`Ctrl+?`)** under *Toggle IDE Screen Recorder*.

## 2. Configuration Ownership

- **`.mindforge/init.lua`** (`:lua`, hot-reloaded on `Ctrl+S` or `:source`): Editor options (`vim.opt.*`), globals (`vim.g.*`), keymaps (`vim.keymap.set`, `mindforge.keybindings`), terminal/UI/editor blocks (including `dimInactiveLines` / Twilight focus mode, toggleable with `Alt+T` or `:twilight`, never dimming during `ggVG` Visual selection), and modular `require("plugins.*")`. Visual presets live in **Settings → init.lua Studio** (`init-lua-guide.md`).
- **AppData (`~/.mindforge/appData/`)**: Split into clean, dedicated VS Code-compatible files (never stored inside your repo):
  - `settings.json`: Exact VS Code JSON format (`workbench.colorTheme` as a single line even for installed extension themes, `editor.*`, `breadcrumbs.*`, `terminal.*`, `files.exclude`). Extra VS Code keys are preserved on save; files with JSON syntax errors freeze auto-writes so hand edits are never overwritten; `.bak` backups protect against crash truncation.
  - `keybindings.json`: Exact VS Code JSON keybindings array (`[{ "key", "command" }]`).
  - `themes.json`: Installed Open VSX theme palettes, isolated from `settings.json`.
  - `state.json`: Lightweight runtime/session state (tabs, recent projects, plugins, DB profiles, recorder/terminal/graph prefs).
  - `app.json`: AI provider keys and models.
  - **Precedence**: `settings.json` holds your global VS Code defaults; `.mindforge/init.lua` (and `require("plugins.*")`) applies on explicit save/`:source` without clobbering extra keys in `settings.json`.
- **Per-Project `.editorconfig`**: Automatically honored on manual save (`Ctrl+S`).

## 3. Navigation, History & Docs

- **Command Line (`:` or `Ctrl+Shift+;`)**: Available from Editor Normal mode, the Agent panel (outside composer/inputs), and the Sidebar (outside inputs).
- **Code Intelligence**: `F12` / `gd` / `Ctrl+Click` Go to Definition (with disk fallback), `Shift+F12` References, `F2` / `:rn` Rename Symbol, `K` Hover Docs, `Ctrl+.` Quick Fix (`lsp-mason.md`).
- **Code History (`Alt+H` / `Alt+J` / `Alt+K`)**: Syntax-highlighted snapshot & diff switcher with automatic `"Before checkout"` safety checkpoints.
- **Official `.doc` Learning Hub (`:doc`, `:Learn`)**: Structured guides for Python, SQL, PostgreSQL, SQLite, and Neovim with `j`/`k`, `Ctrl+D`/`Ctrl+U`, `gg`/`G` scrolling.
- **OS Clipboard Sync**: Vim yanks/deletes (`y`, `yy`, `d`, `dd`) sync directly to your system clipboard.
