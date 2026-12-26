# MF IDE — Complete Architecture & User Guide (`/brain/ide-guide.md`)

This document is indexed into MF IDE's SQLite FTS5 `/brain` knowledge base so the built-in AI Engineering Mentor understands every single feature, shortcut, setting, Neovim command, LSP server, and workflow across the IDE.

## 1. Editing Modes & Configuration Ownership
MF IDE supports two editing modes (`Settings → Editor → Editing mode`, or `:mode vim` / `:mode hybrid`):
- **Neovim Modal Mode (`vim`)**: Full modal grammar (`Normal`, `Insert`, `Visual`, `Visual-Line`) with sticky column (`curswant`) on `j`/`k`, `f`/`F`/`t`/`T` character find, `{`/`}` paragraph jumps, `*`/`#` word search, `r<char>`, `~`, `>>`/`<<`, marks (`m<a-z>`, `'<a-z>`), macros (`q<a-z>`, `@<a-z>`), and full per-file undo/redo (`u`, `Ctrl+R`, `Ctrl+Z`, `Ctrl+Shift+Z`).
  - While in `vim` mode, editor options live in `.mindforge/init.lua` (`:lua` to open, `:w` or `:source` to hot-reload):
    - `vim.opt.number = true` / `vim.opt.relativenumber = true`
    - `vim.opt.cursorline = true` (active line highlight)
    - `vim.opt.twilight = false` (dim inactive lines — off by default, never dims during Visual selection `ggVG`)
    - `vim.opt.wrap = false`, `vim.opt.tabstop = 4`, `vim.opt.showcmd = true`
- **Hybrid Mode (`hybrid`)**: Modeless VS Code-style editing owned by `.mindforge/settings.json` (`:settings` to open):
  - `"editor.lineNumbers": "on" | "relative" | "off"`
  - `"editor.renderLineHighlight": "all" | "none"`
  - `"editor.dimInactiveLines": false`
  - `"editor.fontSize": 14`, `"editor.tabSize": 4`, `"editor.wordWrap": "off"`

## 2. Editor Intelligence, LSP (Mason) & Quick Fixes
- **Mason LSP Manager (`:Mason` or Extensions → LSP Servers)**: 1-click install for real language servers into `~/.mindforge/lsp/` over standard LSP JSON-RPC 2.0 stdio:
  - `pyright` (Python type checking & completions)
  - `ruff` (Python Rust linter/formatter LSP)
  - `typescript-language-server` (`ts_ls`, TypeScript & JavaScript)
  - `vscode-langservers-extracted` (HTML, CSS, JSON)
  - `lua-language-server` (`lua_ls`) & `rust-analyzer`
  - Commands: `:LspInfo`, `:Mason`, `:LspInstall <server>`, `:LspRestart`.
- **Smart Path IntelliSense**: Type `./`, `../`, or `/` inside strings, `import ... from`, `require()`, `open()`, `Path()`, `src=`, or `href=` to browse workspace folders and files with automatic folder drill-down.
- **Emmet**: Expand HTML/TSX (`div.card>h2+p`, `ul>li*3`, `!`, `input:text`) and CSS (`df`, `jcc`, `aic`, `p16`, `m0`, `br8`) with live preview.
- **Auto-Imports & Quick Fixes (`Ctrl+.`)**:
  - Python & TS/JS unimported symbols show an `auto-import` badge and insert/merge imports at the top of the file automatically.
  - Press `Ctrl+.` on any diagnostic line (`F821` missing import, `F401` unused import, `E711`, `E722`) to apply 1-click Quick Fixes or remove all unused imports.
- **Python Static Diagnostics**: Always-on inline virtual-text diagnostics (`■ F401`, `F841`, `F821`, `W0101`, `E722`, `B006`) without popups or bloat.

## 3. Split Screen, Tabs & Drag-and-Drop
- **4-Way Split Screen**: Drag any open tab out of the tab bar — or drag any file from Explorer — onto the **Left**, **Right**, **Top**, or **Bottom** edge of the editor to split into that side, or drop in the **Center** to open in a tab.
- **Explorer → Tab Bar**: Dragging a file onto the tab bar shows a glowing ghost tab placeholder at the exact insertion slot.
- **Split Controls**: Every split tab has a direct close (`×`) button, middle-click close, orientation toggle (side-by-side ↔ top/bottom), pane swap, and smooth drag-resize divider (double-click to reset 50/50).

## 4. Databases, Graphs & Git Bash Terminal
- **Databases (`Settings → Databases` or Sidebar → DB)**: Supports PostgreSQL, MariaDB, MySQL, and SQLite with live schema inspection, SQL Results grid, `Ctrl+Enter` query execution, and **Schema Graph** (opens in a tab).
- **Project Graph**: Opens directly in the tab bar (`Ctrl+G` or title bar Graph icon) showing file relationships, wikilinks, and folder clusters.
- **Git Bash-Style Terminal (`Ctrl+J` / `Ctrl+\``)**:
  - Displays your real profile prompt (`(.venv) user@host MINGW64 ~/dir (branch) $`), loaded from `/api/terminal/profile` (`~/.bashrc` aware).
  - Supports stateful **`cd <dir>`**, **`cd ..`**, **`cd ~`**, **`pwd`**, directory-scoped **`ls`**, **`cat`**, **`grep`**, **`source ~/.bashrc`**, and Conda/`.venv` switching (`conda env list`, `conda activate <env>`).
  - **Focus switching**: Press **`Esc`** in the terminal to return focus straight to the active editor! Press **`Ctrl+J`** to toggle the terminal panel.
  - **Live Python / FastAPI Streaming**: `F5` / `:run` runs Python with `PYTHONUNBUFFERED=1` SSE streaming so FastAPI / Uvicorn logs appear immediately; click **Stop** in the Console header to kill the full process tree and free the port.

## 5. Deep Documentation & Agent Brain
- **Individual Official `.doc` Namespaces** (`:doc`, `:Learn`, `:python.doc`, `:sqlite.doc`, `:postgresql.doc`, `:sql.doc`, `:neovim.doc`): Structured deep-dive lessons with syntax-highlighted code blocks, Big-O/comparison tables, Gotcha & Tip callouts, completion tracking, and Quick Check quizzes — plus optional live upstream docs (CPython, PostgreSQL, Neovim `:Tutor`).
- **Reading Shortcuts in Docs**: Press **`j` / `k`** to scroll smoothly down/up, **`Ctrl+D` / `Ctrl+U`** for half-page jumps, and **`gg` / `G`** for top/bottom.
- **OS Clipboard Sync**: All Vim yanks/deletes (`y`, `yy`, `d`, `dd`, `x`) and `Ctrl+C` automatically sync to your OS system clipboard so you can paste freely outside MF IDE.
- **Code History (`Alt+J` / `Alt+K` / `Alt+H`)**: Opens the seamless History & Diff switcher with `Current` pinned at the top, `ArrowUp`/`ArrowDown` navigation, and `Enter` to checkout (auto-saving a `"Before checkout"` checkpoint).

## 6. AI Engineering Mentor & SQLite FTS5 Sessions
- **Toggle Shortcut**: Press **`Ctrl+Shift+B`** to toggle the AI Mentor panel open/closed (just like **`Ctrl+B`** toggles the left sidebar) while preserving your exact scroll position!
- **Providers (`Settings → AI Agent`)**: Supports Gemini, AI Studio, OpenAI, DeepSeek, and OpenCode, stored securely in `~/.mindforge/appData/app.json` (never inside your project repo).
- **Persistent SQLite FTS5 Sessions**: Every chat session and message is saved in `~/.mindforge/appData/mindforge_agent.db` with SQLite FTS5 full-text search (BM25 ranking) so you can create, switch, pin, rename, delete, and search across all past conversations instantly.
- **`/brain` Knowledge Grounding**: The agent always loads `brain/scale.md` + top SQLite FTS5 matches from `/brain/*.md` and can call `search_brain` to answer any question about MF IDE features, commands, or workflows.
