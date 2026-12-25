<div align="center">

<img src="assets/icon.png" width="84" alt="MindForge IDE Logo" />

# MindForge IDE

**A blazing-fast, minimal desktop IDE built for Python, SQL, and Neovim.**

Powered by **Tauri v2**, **Rust**, and **React + TypeScript** — zero bloat, instant startup, real database connections, and full Lua-driven Neovim parity.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Built with Tauri](https://img.shields.io/badge/Tauri-v2-24C8D8?logo=tauri&logoColor=white)](https://tauri.app)
[![Rust](https://img.shields.io/badge/Rust-1.92%2B-orange?logo=rust&logoColor=white)](https://www.rust-lang.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

[Features](#-features) · [Quick Start](#-quick-start) · [Keyboard Shortcuts](#-keyboard-shortcuts) · [Contributing](CONTRIBUTING.md)

</div>

---

## Why MindForge?

Most editors force you to choose between **heavy Electron suites** bloated with extensions you never use, or **spending hours stitching together terminal configs** just to run Python scripts and inspect PostgreSQL tables.

MindForge gives you a single, native-speed workbench tailored specifically for **Python**, **SQL (PostgreSQL, MariaDB, MySQL, SQLite)**, and **Neovim**.

<p align="center">
  <img src="images/editor.png" alt="MindForge IDE Editor" width="100%" />
</p>

## ✨ Features

| Area | What You Get |
| --- | --- |
| **🐍 Python Studio** | Real **Conda / Anaconda / venv** detection & instant switching, smart variable/import/symbol autocomplete, one-key run (`F5`), step debugger (`Shift+F5`), and learner-friendly error hints. |
| **🗄️ SQL Workbench** | Live connections for **PostgreSQL**, **MariaDB**, **MySQL**, and **SQLite**. Run queries with `Ctrl+Enter`, browse live schemas in the sidebar, and explore table relationships with the built-in **interactive ER diagram**. |
| **⚡ Neovim Engine** | Authentic modal editing (`viw`, `vaw`, `cw`, `d^`, `%`, `J`, `D/C/Y`, registers, visual mode) configured directly via `.mindforge/init.lua` and `vim.keymap.set`. |
| **🧭 Interactive Breadcrumbs** | Click any folder, file, or symbol in the top path bar. Navigate smoothly with `↑` / `↓` / `←` / `→`, press `Enter` to open files or jump straight to functions and classes. |
| **🖥️ Native Terminal** | Embedded resizable terminal with session tabs, Git Bash support on Windows, and live `conda activate` integration. |
| **🧩 Clean & Lightweight** | Tauri v2 + Rust backend, instant subtle boot loader, zero native context-menu clutter, non-intrusive global error bell dropdown, and customizable themes & physics carets. |

## 🚀 Quick Start

### Prerequisites

- **Node.js** 18+
- **Rust** 1.92+ (installed via [rustup](https://rustup.rs))
- **Tauri v2 system prerequisites** ([official guide](https://tauri.app/start/prerequisites/))

### Run in Development

```bash
git clone https://github.com/saboorhamedi/mindforge.git
cd mindforge
npm install
npm run dev
```

### Build for Production

```bash
npm run build        # Build frontend bundle
npm run tauri:build  # Package native desktop app (Windows / macOS / Linux)
```

### Generate App Icons

Place your source icon at `assets/icon.png` and run:

```bash
npm run make:icons
```

This generates `.ico`, `.icns`, Linux PNGs, iOS, and Android icons inside `src-tauri/icons/`.

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+P` / `Ctrl+Shift+P` | Toggle Command Palette / Quick Open |
| `F5` | Run active Python or SQL file |
| `Shift+F5` | Start Python step debugger |
| `Ctrl+Enter` | Execute selected SQL query or statement at cursor |
| `Ctrl+R` | Refresh active database schema (without leaving DB panel) |
| `Ctrl+S` | Save file (hot-reloads `init.lua` & `settings.json`) |
| `Ctrl+F` | Find & replace in file |
| `Ctrl+B` | Toggle sidebar explorer |
| `` Ctrl+` `` | Toggle embedded terminal |
| `Ctrl+,` | Open Settings Studio |
| `:` (Normal mode) | Open Neovim Command Dock |

## 🗂️ Project Structure

```text
mindforge/
├── src/
│   ├── appContainer/   # Modular app orchestrator, editor pane, modals, persistence
│   ├── components/     # Core editor, tab bar, terminal, docs hub, modals
│   ├── features/
│   │   ├── breadcrumb/ # Interactive breadcrumb bar & portaled UnifiedDropdown
│   │   ├── errors/     # Non-intrusive global error bell & boundary
│   │   ├── learn/      # Beginner-friendly hints & practice snippets
│   │   ├── nvim/       # Neovim Lua scaffold & config helpers
│   │   ├── python/     # Conda / venv environment picker
│   │   └── sql/        # Database explorer, query parser & ER diagram
│   ├── hooks/          # Modular state & workflow hooks
│   └── utils/          # Vim engine, syntax highlighter, LSP & SQL engine
├── src-tauri/          # Rust / Tauri v2 native desktop shell
├── server.ts           # Local dev/DB bridge (PostgreSQL, MariaDB, MySQL, SQLite)
└── assets/             # App icon & branding assets
```

## 🤝 Contributing

Contributions of all sizes are welcome! Check out [CONTRIBUTING.md](CONTRIBUTING.md) to get started, or open an issue for bugs and feature ideas.

## 📄 License

Distributed under the [MIT License](LICENSE).
