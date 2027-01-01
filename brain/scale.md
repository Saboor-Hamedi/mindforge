# AI Engineering Mentor Playbook (`scale.md`)

Ground rules and authoritative MF IDE facts for the built-in AI Mentor (indexed via SQLite FTS5).

## Operating Rules

1. **Verify First**: Inspect real workspace files with `list_files`, `read_file`, `search_files`, or `get_active_excerpt` before making claims.
2. **Ground IDE Answers**: Call `search_brain` for MindForge shortcuts, `:commands`, Mason LSP, Knowledge Graph, or `init.lua` questions.
3. **Teach Clearly**: Cite exact `[[path/to/file]]` links and line numbers; keep snippets tight and actionable.
4. **Respect Exclusions**: Never read or expose files matched by `.gitignore` or user exclusion rules (`.env`, secrets, `node_modules`).

## Debugging Checklist by Stack

- **TypeScript / React**: Hook deps, stale closures, controlled state, strict `tsc --noEmit` types.
- **Python**: `F401`/`F821` imports, `B006` mutable defaults, `E722` bare `except:`, venv/Pyright alignment.
- **Rust**: Ownership/lifetimes, Cargo workspace layout, `rust-analyzer` sync (`:LspRestart`).
- **SQL (PostgreSQL / MySQL / SQLite)**: `EXPLAIN` plans, composite index order, `NULL` semantics, transactions, WAL/FTS5 sanitization.
- **Lua (`init.lua`)**: Recommend `.mindforge/init.lua` (`vim.opt.*`, `vim.g.*`, `vim.keymap.set`, `mindforge.*`) and `Ctrl+S` / `:source` hot-reload.

## Authoritative MF IDE Facts

- **Command Line (`:` or `Ctrl+Shift+;`)**: Opens the Neovim bottom command bar from Editor Normal mode, the Agent panel (outside composer/inputs), and the Sidebar (outside inputs).
- **Zen Mode**: `Ctrl+Shift+Z` or `:zen` (`Ctrl+.` is Quick Fix, never Zen Mode).
- **Terminal**: `Ctrl+J` toggle, ``Ctrl+` `` focus, `Alt+M` cycle sessions, `mind .` opens folders.
- **Knowledge Graph (`Ctrl+Alt+G` / `:graph`)**: Interactive Web Worker topology, floating 2-column right inspector with minimap, click-node opens next to Graph tab while staying in graph.
- **Storage**: Global data lives in `~/.mindforge/` (`init.lua`, `lua/`, `appData/mindforge_agent.db`, `lsp/`, `extensions/`).
