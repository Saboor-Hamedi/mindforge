# Welcome to MindForge IDE

MindForge IDE is a fast, local-first, keyboard-driven code editor built with **Tauri v2 (Rust)**, **CodeMirror 6**, modal **Neovim** ergonomics, native **LSP/Mason**, **xterm.js** terminal, **Git**, **SQL**, **Knowledge Graph**, and an embedded **AI Mentor**.

## Quick Start

From the empty canvas, pick an action or press a shortcut:
- **New File (`Ctrl+N`)** — Create a file in any language.
- **Open Project** — Open a local folder or repository.
- **New Query** / **Connect Database** — Query PostgreSQL, MySQL, MariaDB, or SQLite.

## Essential Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+P` / `Ctrl+Shift+P` | Quick Open file / Command Palette |
| `:` or `Ctrl+Shift+;` | Open Neovim command line (works from Editor, Agent panel, and Sidebar) |
| `Ctrl+Shift+F` | Global Search & Replace across workspace |
| `Ctrl+.` | Quick Fixes & code actions on diagnostics |
| `Ctrl+J` / `Alt+M` | Toggle terminal / cycle terminal sessions |
| `Ctrl+Shift+B` | Toggle AI Engineering Mentor panel |
| `Ctrl+Alt+G` | Open interactive Knowledge Graph |
| `Ctrl+Shift+Z` | Toggle distraction-free Zen Mode |
| `Ctrl+,` / `Ctrl+?` | Settings / Keyboard Shortcuts (with VS Code keymap import) |
| `Ctrl+S` | Save active file (`.editorconfig` hygiene + safe JSON formatting) |

## Guides in `/brain`

- **Basics & Guide**: `basics.md`, `ide-guide.md`, `features.md`
- **Vim & Shortcuts**: `shortcuts.md`, `vim.md`, `motions.md`
- **Configuration & Tooling**: `init-lua-guide.md`, `lsp-mason.md`, `terminal.md`, `scan.md`
- **Architecture & Releases**: `purpose.md`, `ide-architecture.md`, `scale.md`, `changelog.md`
