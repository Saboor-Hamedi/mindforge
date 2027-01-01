<div align="center">

<img src="assets/icon.png" width="88" alt="MindForge IDE Logo" />

# MindForge IDE

**A fast, minimal, multi-language desktop IDE with Neovim parity.**

Powered by **Tauri v2**, **Rust**, **CodeMirror 6**, and **React + TypeScript** — instant startup, multi-language syntax & Mason LSP support, real database connections, Open VSX themes & icon packs, a lightweight Git commit graph, a blazing-fast native terminal, and full Lua-driven Neovim parity.

[![Version](https://img.shields.io/badge/version-1.5.2-7AA2F7.svg)](CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Built with Tauri](https://img.shields.io/badge/Tauri-v2-24C8D8?logo=tauri&logoColor=white)](https://tauri.app)
[![Rust](https://img.shields.io/badge/Rust-1.92%2B-orange?logo=rust&logoColor=white)](https://www.rust-lang.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

[Features](#-features) · [Quick Start](#-quick-start) · [Keyboard Shortcuts](#-keyboard-shortcuts) · [Configuration](#-configuration-initlua) · [Contributing](CONTRIBUTING.md)

<br />

<img width="870" height="720" alt="MindForge IDE — Settings, Extensions, and Fast Editor Navigation" src="https://github.com/user-attachments/assets/dfccfb51-76b1-4a42-a814-85749677748f" />

<sub>Instant 0ms switching between Settings &amp; Extensions, smooth keyboard navigation, and zero-lag typing.</sub>

</div>

---

## Why MindForge?

Most editors force you to choose between **heavy Electron suites** bloated with extensions you never use, or **hours stitching together terminal configs** just to write code, query databases, and navigate Git history smoothly.

MindForge delivers a single, native-speed, **multi-language** workbench — supporting **TypeScript, JavaScript, Python, Rust, Lua, HTML/CSS/JSON, Markdown, Shell, SQL (PostgreSQL, MariaDB, MySQL, SQLite)**, and any toolchain via Mason LSP and the native multi-shell terminal.

<p align="center">
  <img src="images/editor.png" alt="MindForge IDE Editor" width="100%" />
</p>

## ✨ Features

| Area | What You Get |
| --- | --- |
| **🎨 Themes & Icon Packs** | **Tokyo Night** built-in default with automatic **theme history fallback** when uninstalling active themes. Install real color themes and file icon packs from **Open VSX**, preview icons live inside Extensions, and switch across `material`, `vscode`, `seti`, `catppuccin`, `symbols`, `minimal`, and installed packs. |
| **⚡ Neovim Engine** | Authentic modal editing (`viw`, `vaw`, `cw`, `d^`, `%`, `J`, `D/C/Y`, counts, WORD motions, visual-line fold deletion, registers) with a live bottom `:` command line (`:set wrap`, `:set rnu`, `:set nu`, `:source`, `:lua`, `:icontheme`, `:twilight`, `:minimap`). |
| **⌨️ 75 Cross-Platform Keybindings** | Conflict-free shortcuts across **Navigation**, **Files**, **View**, **Editor**, **Git**, and **Tools**. `ctrl+` automatically binds to `Ctrl` on Windows/Linux and `Cmd` on macOS. Customize every shortcut in **Settings → Shortcuts** or `.mindforge/init.lua`. |
| **🌿 Fast Git & Commit Graph** | Real disk branches (`git branch --format=%(refname:short)`), zero-dependency O(N) **SVG commit graph** with clickable branch ref pills, lazy `git show --numstat` file diffs, upstream `↑ahead ↓behind` counters, real conflict detection, and **infinite-scroll Changes** built for repos with thousands of commits & files. |
| **🌐 Multi-Language & Python Studio** | Syntax highlighting, Emmet, formatting, and Mason LSP across **TypeScript, JavaScript, Python, Rust, Lua, HTML, CSS, JSON, Markdown, SQL**, and more — plus built-in **Conda / Anaconda / venv** detection & switching, one-key code run (`F5` / `Ctrl+Enter`), and Python step debugging (`Shift+F5`). |
| **🗄️ SQL Workbench** | Live connections for **PostgreSQL**, **MariaDB**, **MySQL**, and **SQLite**. Execute statements with `Ctrl+Enter`, inspect live schemas, and explore table relationships via the built-in **ER diagram**. |
| **🗂️ Polished File Explorer** | Clean `+` / `-` folder toggles, vertical & horizontal tree connector lines, dashed drag-and-drop placeholders for files and folders, always-visible sidebar resize knobs, and GPU-composited caret rendering tuned for fast typing (98+ WPM). |
| **🧠 Bundled Agent Brain** | Built-in `brain/` documentation indexed on install so the AI Mentor always understands IDE shortcuts, workflows, architecture, and Neovim commands offline. |
| **🔍 Find & Replace** | Crisp `Ctrl+F` / `Ctrl+H` bar with regex, case, whole-word flags, and smooth `Tab` / `Shift+Tab` / `ArrowUp` / `ArrowDown` navigation directly between **Find** and **Replace**. |
| **🖥️ Blazing-Fast Native Terminal** | Always-visible, background-safe **xterm.js v6** + Rust `portable-pty` terminal that never hides or kills sessions when opening Settings, Extensions, or switching apps. Features sub-ms multi-shell auto-detection (`pwsh`, PowerShell, Git Bash, CMD, WSL, Zsh, Bash, Fish), VS Code-style `+ ▾` profile launcher & default profile management, resizable split panes, in-terminal `Ctrl+F` search, OSC 7 live CWD, clickable `file:line` links, drag-and-drop file paths, direct code execution, process-tree cleanup, and one-click Kill All with *"Never ask me again"*. |
| **👤 GitHub Profile & LSP** | Persistent, non-blocking **GitHub Profile** tab (never covers sidebar or terminal) with paginated repos and contribution heatmap, plus built-in **Mason LSP** server management (`pyright`, `ruff`, `ts_ls`, `lua_ls`, `rust-analyzer`) and compact theme-matched diagnostic tooltips. |

## 🚀 Quick Start

### Prerequisites

- **Node.js** 18+
- **Rust** 1.92+ (via [rustup](https://rustup.rs))
- **Tauri v2 system prerequisites** ([official guide](https://tauri.app/start/prerequisites/))

### Run in Development

```bash
git clone https://github.com/Saboor-Hamedi/mindforge.git
cd mindforge
npm install
npm run dev          # Native Tauri desktop app
# or: npm run dev:web
```

### Verify & Build

```bash
npm run lint         # TypeScript type-check (tsc --noEmit)
npm test             # Run unit & regression tests (95 tests)
npm run build        # Build production frontend bundle
npm run tauri:build  # Package native desktop app (Windows / macOS / Linux)
```

### Generate App Icons

Place your source icon at `assets/icon.png` and run:

```bash
npm run make:icons
```

This regenerates `.ico`, `.icns`, Linux PNGs, Appx, iOS, and Android icons inside `src-tauri/icons/` and syncs `public/icon.png`. Rebuild Tauri (`npm run tauri:dev` or `npm run tauri:build`) to update the taskbar executable icon.

## ⌨️ Keyboard Shortcuts

All 75 shortcuts work identically on **Windows, macOS (`Cmd` = `Ctrl`, `Opt` = `Alt`), and Linux**. Browse or rebind them in **Settings → Shortcuts** (`Ctrl+?`) or view the read-only **Settings → Default init.lua** reference.

| Shortcut (Win/Linux) | macOS | Action |
| --- | --- | --- |
| `Ctrl+P` | `Cmd+P` | Quick Open File |
| `Ctrl+Shift+P` | `Cmd+Shift+P` | Command Palette |
| `Ctrl+K` / `Ctrl+Shift+K` | `Cmd+K` / `Cmd+Shift+K` | Color Theme / File Icon Theme Picker |
| `Ctrl+S` / `Ctrl+Shift+S` | `Cmd+S` / `Cmd+Shift+S` | Save Active File / Save All |
| `Ctrl+F` / `Ctrl+H` | `Cmd+F` / `Cmd+H` | Find / Find & Replace in File |
| `Ctrl+Shift+F` | `Cmd+Shift+F` | Search Across Workspace |
| `Ctrl+B` / `Ctrl+\` | `Cmd+B` / `Cmd+\` | Toggle Sidebar / Toggle Right Inspector |
| `Ctrl+J` | `Cmd+J` | Toggle Embedded Terminal |
| `Ctrl+Shift+G` | `Cmd+Shift+G` | Open Git & Profile |
| `Ctrl+Alt+E` | `Cmd+Opt+E` | Refresh Git Status & Graph |
| `Ctrl+Shift+X` | `Cmd+Shift+X` | Open Extensions Marketplace |
| `Ctrl+,` / `Ctrl+?` | `Cmd+,` / `Cmd+?` | Open Settings / Keyboard Shortcuts |
| `Alt+Z` | `Opt+Z` | Toggle Word Wrap |
| `Alt+T` | `Opt+T` | Toggle Twilight (Dim Inactive Lines) |
| `Shift+Alt+F` | `Shift+Opt+F` | Format Document |
| `F5` / `Shift+F5` | `F5` / `Shift+F5` | Run Code / Start Python Debugger |
| `Ctrl+Enter` | `Cmd+Enter` | Run Active Python / JS / SQL |
| `:` (Normal mode) | `:` | Open Neovim Command Line |

## ⚙️ Configuration (`init.lua` & `settings.json`)

Open `.mindforge/init.lua` (`Ctrl+Alt+,` or `:lua`), split your config into modular files under `~/.mindforge/lua/plugins/` (or `.mindforge/lua/plugins/`), or inspect the read-only **Settings → Default init.lua** reference. Pressing **`Ctrl+S`** or **`:w`** on `init.lua`, any modular `.lua` file, or `settings.json` applies changes **live immediately**:

```lua
-- ~/.mindforge/init.lua (or .mindforge/init.lua)
vim.g.mapleader = " "
vim.g.theme = "tokyonight"
vim.opt.number = true
vim.opt.relativenumber = false
vim.opt.wrap = false

-- Load modular plugin configs (works globally across every project workspace)
require("plugins.terminal")
require("plugins.editor")

-- Configure the integrated terminal directly (live-synced with Settings → Terminal & settings.json)
mindforge.terminal({
  default_profile = "pwsh",   -- nil (auto) | "pwsh" | "powershell" | "git-bash" | "zsh" | "bash" | "cmd" | "wsl"
  cursor_style = "block",     -- "block" | "bar" | "underline"
  cursor_blink = true,
  font_size = 13,
  scrollback = 10000,
  confirm_kill_all = true,
})

-- Override any IDE shortcut (accepts ctrl+s, cmd+s, or <C-s>)
mindforge.keymap("saveFile", "<C-s>")
mindforge.keybindings({
  quickOpen = "<C-p>",
  toggleWordWrap = "alt+z",
  formatCode = "shift+alt+f",
})

-- Or map a MindForge action using Neovim syntax
vim.keymap.set("n", "<C-b>", "mindforge:toggleSidebar")
```

## 🗂️ Project Structure

```text
mindforge/
├── brain/              # Bundled & indexed IDE docs read by the AI Agent
├── src/
│   ├── appContainer/   # App orchestrator, editor pane, modals, persistence
│   ├── components/
│   │   ├── setting/    # Modular Settings tabs + read-only Default init.lua
│   │   └── ui/         # DropdownContainer, MenuContainer, GlobalViewLoader
│   ├── data/           # Tokyo Night default theme, brainDocs, plugins, seed
│   ├── features/
│   │   ├── commandPalette/ # Quick Open, Color & File Icon Theme pickers
│   │   ├── explorer/       # File tree (+/- connectors, DnD), iconThemeStore
│   │   ├── git/            # SVG commit graph, lazy numstat, branches, diffs
│   │   ├── github/         # OAuth Device Flow client & avatar button
│   │   ├── inputSearch/    # Find & Replace bar (Tab/Arrow navigation)
│   │   ├── lsp/            # Mason LSP registry & client
│   │   ├── marketplace/    # Open VSX client, VSIX parser & theme history
│   │   ├── nvim/           # Neovim command line popup & Lua helpers
│   │   ├── python/         # Conda / venv environment picker
│   │   ├── settings/       # Cross-platform keybindings & JSON sync
│   │   ├── sql/            # Database explorer, query parser & ER diagram
│   │   └── terminal/       # Multi-shell PTY profiles, search, split panes & runner
│   ├── hooks/          # Command executor, Git workflow, keybindings, sync
│   ├── styles/         # Theme-aware workbench CSS & shimmer skeletons
│   └── utils/          # Vim engine, Lua engine, localGit, syntax & storage
├── src-tauri/          # Rust / Tauri v2 native desktop shell
├── tests/              # Unit & regression test suite (tsx --test)
├── server.ts           # Local dev/DB/Open VSX proxy server
└── assets/             # Master app icon (source for make:icons)
```

## 🤝 Contributing

Contributions of all sizes are welcome! Check out [CONTRIBUTING.md](CONTRIBUTING.md) to get started, or open an issue for bugs and feature ideas.

## 📄 License

[MIT](LICENSE) © MindForge IDE
