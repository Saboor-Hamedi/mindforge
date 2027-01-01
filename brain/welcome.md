# Welcome to MindForge IDE

MindForge IDE is a fast, keyboard-first code editor and development workspace combining **CodeMirror 6**, modal **Vim/Neovim** editing, live diagnostics, an integrated **xterm.js** terminal, **Git**, multi-database **SQL**, and an embedded **AI Mentor**.

---

## Welcome Screen Actions

When no file is open, the centered Welcome dashboard provides four quick actions:
- **New File**: Create a new file of any language.
- **Open Project**: Open a folder or workspace from disk.
- **New Query**: Start a SQL query.
- **Connect Database**: Configure PostgreSQL, MySQL, MariaDB, or SQLite connections.

---

## Essential Shortcuts

- **Ctrl + P**: Quick open files across the workspace.
- **Ctrl + Shift + P**: Open the Command Palette (`Tasks: Run Task`, `Go to Symbol in Workspace`, `View: Problems`, themes).
- **Ctrl + Shift + F**: Global Search & Replace across files (case, whole word, regex, include/exclude globs).
- **Ctrl + .**: Quick Fix menu on lines with diagnostics (Python, JSON/`package.json`, Lua/`init.lua`, JS/TS, CSS).
- **Ctrl + J**: Toggle persistent integrated terminal (`Alt + M` cycles sessions).
- **Ctrl + Shift + B**: Toggle the AI Mentor panel.
- **Ctrl + Shift + X**: Open Extensions & Open VSX Marketplace.
- **Ctrl + Shift + Z**: Toggle distraction-free Zen Mode.
- **Ctrl + ,**: Open Settings (or **Ctrl + ?** for Keyboard Shortcuts & VS Code keymap import).
- **Ctrl + S**: Manual save (applies `.editorconfig` hygiene and safe JSON formatting).

---

## Built-in Guides (`/brain`)

- **Features**: Diagnostics, Problems panel, Quick Fixes, Git diff gutter, Sticky Scroll, Bracket Colorizer, Search & Replace, and `.editorconfig`.
- **Shortcuts**: Full keyboard shortcut reference and `init.lua` configuration.
- **Terminal**: Persistent xterm.js terminal, anchored profile dropdown, split panes, and multi-language Run support.
- **Vim & Motions**: Modal editing, counts, text objects, and code folding.
- **IDE Architecture & Guide**: High-level design and module overview.
