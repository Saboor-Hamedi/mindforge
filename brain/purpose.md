# MindForge IDE (MF IDE): Purpose, Architecture & Design Vision

MindForge IDE (**MF IDE**) is a fast, local-first, Pure-Neovim desktop IDE built with **Tauri v2 (Rust)**, **React 19**, **TypeScript**, and **CodeMirror 6**. It combines modal Neovim ergonomics, native Rust LSP + Mason tooling, a real interactive Rust PTY terminal, Open VSX themes & icons, multi-database SQL tooling, live web preview, and an embedded AI pair-programming assistant in a single lightweight workspace.

---

## 1. Core Purpose & Mission

Modern IDEs often suffer from sluggish startup, heavy Electron overhead, sprawling menus, or fragmented tooling. MF IDE delivers the opposite:

- **Native Speed & Responsiveness**: Tauri v2 Rust backend + CodeMirror 6 editor with O(1) single-step Normal-mode motions (`j`/`k`/`h`/`l`), modular code architecture, and isolated pane error boundaries.
- **Flexible Configuration (`init.lua` + VS Code Compatibility)**: Configure editor options and keymaps in `.mindforge/init.lua`, `.mindforge/settings.json`, or **Settings (`Ctrl+,`)** — including importing VS Code `keybindings.json` and per-file `.editorconfig` indentation.
- **Local-First Storage**: Your project files live on disk at `workspaceRootPath` (with browser fallback in web mode). AI sessions and `/brain` search run on local SQLite + FTS5.
- **Full-Stack Ready**: Built-in support for Python, TypeScript/JavaScript, JSON/`package.json`, HTML/CSS/Emmet, YAML, TOML, Rust, Lua, SQL (PostgreSQL, MySQL, MariaDB, SQLite), Git, and live web preview.

---

## 2. Core Architecture & Capabilities

### Modal Neovim + CodeMirror 6 Editor
- Full modal editing (`NORMAL`, `INSERT`, `VISUAL`, `VISUAL LINE`, `:COMMAND`) with counts (`3j`, `2dd`, `10G`), text objects (`ci"`, `da(`), marks, macros, and uniform full-width Visual Line highlights.
- Native CodeMirror 6 syntax highlighting, **universal live diagnostics** (`JSON`/`package.json`, `Lua`/`init.lua`, `JS/TS`, `CSS`, `HTML`, `YAML`, `TOML`, `Python`, `SQL`), **Problems Panel**, **Quick Fixes (`Ctrl+.`)**, **inline Git/baseline diff gutter**, **Bracket Pair Colorization**, **Sticky Scroll**, **Merge Conflict CodeLens**, large-file performance guards, Twilight dimming (`Alt+T`), and Minimap (`Ctrl+Shift+M`).
- Manual-save-only hygiene (`Ctrl+S` applies `.editorconfig` rules and safe JSON formatting without ever jumping the caret during background auto-save).
- Multi-instance horizontal and vertical split screens with clean active-pane focus switching (`Alt+W`, `Ctrl+Alt+H/J/K/L`).

### Native Rust LSP, Mason & Web Intelligence
- Built-in Rust LSP bridge with dynamic **Mason** package management directly from `:command` mode (`:MasonInstall html-lsp css-lsp emmet-language-server live-server`, `:MasonUninstall`, `:MasonLog`, `:checkhealth`).
- Instant local + live LSP autocomplete, `F12` / `gd` Go to Definition, `F2` Rename Symbol, `Ctrl+.` Quick Fixes, clean markdown hover cards (`K` / mouse hover), and full HTML/CSS/inline `style="..."`/Emmet intelligence.
- **Open in Browser / Live Preview**: Run any `.html` file (`index.html`, etc.) directly from the editor Run button (`Ctrl+Enter`), Explorer right-click menu (**Open in Browser**), or `:MasonInstall live-server`.

### Native Rust PTY Terminal (`xterm.js`)
- Real cross-platform PTY terminal (`Git Bash`, `PowerShell`, `pwsh`, `zsh`, `bash`) with full `.bashrc` / Oh My Posh profile support, opening directly inside your active project directory.
- Persistent across `Ctrl+J` toggles so reopening is instant and running dev servers, scrollback, and working directories stay alive.

### Fast Native Git & Open VSX Marketplace
- Direct Rust `git` runner (zero shell-startup overhead) with memo-isolated commit composer, auto-detected branch/remote, `HEAD` pushing, and auto-dismissing floating status pills.
- **Open VSX Marketplace** tab for installing Color Themes, File Icon Themes (Material Icon Theme, VS Code Icons), and extensions, switchable live via `Ctrl+Shift+P` (`Preferences: Color Theme` / `Preferences: File Icon Theme`).

### Navigation, Command Palette & AI Agent
- Unified floating Command Palette (`Ctrl+P` Files, `Ctrl+Shift+P` Commands, `Ctrl+Shift+O` Symbols, `:` Neovim commands) plus standalone `Ctrl+G` Go to Line (`line:col`, `↑↓` / `j`/`k` stepping, 3-line monospace preview).
- Tauri-safe pointer drag-and-drop file/folder moving in Explorer (updates both UI and disk) plus native OS folder drag-and-drop to open projects.
- Embedded **AI Agent** (`Ctrl+Shift+B`) backed by SQLite FTS5 `/brain` indexing, giving exact MF IDE shortcuts, `:commands`, and `init.lua` recipes.

---

## 3. Aesthetic & Engineering Principles

- **Clean, Distraction-Free Chrome**: Subtle luminance contrast, compact floating menus (`MenuContainer`), keyboard-first toggles that restore editor caret focus on close, and silent background updates with live `%` progress in the title bar.
- **Modular Codebase**: Core workbench, editor, command palette, and explorer modules are cleanly partitioned into focused sub-files for long-term maintainability.
