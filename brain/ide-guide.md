# MindForge IDE — Workbench Guide

How the core surfaces of MindForge IDE connect in day-to-day engineering.

## 1. Workbench Layout

- **Left Sidebar (`Ctrl+B`)**: Switch between **Explorer** (`Ctrl+Shift+E`), **Search** (`Ctrl+Shift+F`), **Git** (`Ctrl+Shift+G`), **Database** (`Ctrl+Alt+Q`), and **Tests** (`Ctrl+Alt+T`). Hidden and `.gitignore` items stay dimmed.
- **Center Editor & Unified Tabs**: Hosts code buffers, split panes (`Ctrl+Alt+\`), Markdown live preview (`Ctrl+E`), Image Viewer, Knowledge Graph, Docs Hub, Settings, and Marketplace in one drag-to-reorder tab bar.
  - **Tab Customization (`settings.json`)**: Customize close button side (`"tabClosePosition": "left" | "right"`), tab layout (`"tabMode": "multiple" | "single"`), active tab elevation (`"tabStyle": "elevated" | "minimal"`), inactive hover highlight (`"tabShowHover": true | false`), and selectable tab titles (`"tabSelectableTitle": true | false`).
  - Closing any view tab (Project Graph, GitHub Profile, Schema Graph) closes both the tab and its view together; pressing `Escape` never closes open workspace tabs.
- **Right Inspector (`Ctrl+\`)**: Hosts **Preview**, **Links** (backlinks & outgoing `[[wikilinks]]`), **Outline**, and the **AI Mentor Agent** (`Ctrl+Shift+B`).
- **Bottom Terminal (`Ctrl+J`) & Status Bar (`LunaLine`)**: Persistent multi-session terminal (`terminal.md`) plus mode badge, Git branch, Problems counter, SQL dialect, and cursor coordinates.

## 2. Configuration Ownership

- **`.mindforge/init.lua`** (`:lua`, hot-reloaded on `Ctrl+S` or `:source`): Editor options (`vim.opt.*`), globals (`vim.g.*`), keymaps (`vim.keymap.set`, `mindforge.keybindings`), terminal/UI/editor blocks (including `dimInactiveLines` / Twilight focus mode, toggleable with `Alt+T` or `:twilight`, never dimming during `ggVG` Visual selection), and modular `require("plugins.*")`. Visual presets live in **Settings → init.lua Studio** (`init-lua-guide.md`).
- **AppData (`~/.mindforge/appData/`)**: Themes, icon packs, extensions, exclusions, DB profiles, and AI provider keys (never stored inside your repo).
- **Per-Project `.editorconfig`**: Automatically honored on manual save (`Ctrl+S`).

## 3. Navigation, History & Docs

- **Command Line (`:` or `Ctrl+Shift+;`)**: Available from Editor Normal mode, the Agent panel (outside composer/inputs), and the Sidebar (outside inputs).
- **Code Intelligence**: `F12` / `gd` / `Ctrl+Click` Go to Definition (with disk fallback), `Shift+F12` References, `F2` / `:rn` Rename Symbol, `K` Hover Docs, `Ctrl+.` Quick Fix (`lsp-mason.md`).
- **Code History (`Alt+H` / `Alt+J` / `Alt+K`)**: Syntax-highlighted snapshot & diff switcher with automatic `"Before checkout"` safety checkpoints.
- **Official `.doc` Learning Hub (`:doc`, `:Learn`)**: Structured guides for Python, SQL, PostgreSQL, SQLite, and Neovim with `j`/`k`, `Ctrl+D`/`Ctrl+U`, `gg`/`G` scrolling.
- **OS Clipboard Sync**: Vim yanks/deletes (`y`, `yy`, `d`, `dd`) sync directly to your system clipboard.
