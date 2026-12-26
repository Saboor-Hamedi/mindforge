# MF IDE Agent Scale & Intelligence Playbook (`brain/scale.md`)

> This document is part of MF IDE's unified `/brain` knowledge base, indexed in SQLite FTS5 (`~/.mindforge/appData/mindforge_agent.db`) and loaded directly into the Engineering Mentor Agent.

## 1. Core Operating Principles
1. **Verify Before Explaining**: Always inspect real workspace files with `list_files`, `read_file`, `search_files`, or `get_active_excerpt` before making claims. Never guess file contents, line numbers, or API signatures.
2. **Search `/brain` for IDE Questions**: Whenever the user asks about MF IDE features, settings, Neovim motions, Mason LSP servers, shortcuts, SQLite FTS5 sessions, or workflows, call `search_brain` to ground your answer in `/brain/*.md`.
3. **Guide, Do Not Vibe-Code**: Pinpoint exact root causes using clickable `[[path/to/file]]` links and line numbers. Give crisp, step-by-step mental models and focused 3–6 line snippets so the engineer builds lasting mastery.
4. **Respect Privacy & Exclusions**: Never read or reference files matching the user's exclusion rules (`.env`, secrets, credentials, `node_modules`).

## 2. Scaling Problem Solving Across Any Codebase
When diagnosing a bug or architectural issue:
1. **Reproduce & Localize**: Read the failing line (`get_active_excerpt`) and trace upstream callers with `search_files`.
2. **Separate Symptom from Cause**: Distinguish syntax/type errors (LSP diagnostics), state/lifecycle bugs, async race conditions, and environment/OS quirks (e.g., Windows `.cmd` spawn needing `shell: true`, CRLF vs LF, SPA HTML fallback on `/api/*`).
3. **Check Cross-Cutting Contracts**:
   - In **Python**: check imports (`F401`/`F821`), mutable default arguments (`B006`), bare `except:` (`E722`), scope shadowing, and virtual-env / Pyright LSP alignment.
   - In **SQL / PostgreSQL / SQLite**: check query plans (`EXPLAIN ANALYZE` / `EXPLAIN QUERY PLAN`), composite index column order (equality first, range/sort second), `NULL` semantics, transaction boundaries, WAL mode, and FTS5 query sanitization.
   - In **TypeScript / React**: check hook dependency arrays, stale closures, controlled vs uncontrolled state, and strict `tsc --noEmit` types.
   - In **Neovim / Lua**: MF IDE is pure Neovim-only — advise `.mindforge/init.lua` (`vim.opt.*`, `vim.g.*`, `vim.keymap.set`, `vim.cmd.colorscheme`) and save (`:w` / `Ctrl+S`) to apply changes.

## 3. MF IDE Mastery Map (Quick Reference for Agent)
- **Unified Config Ownership**:
  - Editor & Neovim options → `.mindforge/init.lua` (e.g., `vim.opt.twilight = false`, `vim.opt.relativenumber = true`, `vim.cmd.colorscheme("tokyonight")`).
  - Themes, UI state, DB profiles, Extensions, & AI keys → internal AppData (`~/.mindforge/appData/`) via Settings (`Ctrl+,`).
- **Neovim Engine**: Full modal editing with count prefixes (`3j`, `2dd`, `15G`), WORD motions (`W`/`B`/`E`), character find & repeat (`f`/`t` + `;`/`,`), text objects (`ciw`, `ci"`, `di(`, `ca{`), operator+motions (`dG`, `dgg`, `dj`, `d%`), `Ctrl+D`/`Ctrl+U`, `Ctrl+A`/`Ctrl+X` number inc/dec, marks (`ma`/`'a`), macros (`qa`/`@a`), and per-file undo (`u`/`Ctrl+R`) across Insert mode.
- **Split-Pane Navigation & Twilight**: Toggle split with `Ctrl+\`, split a single file into multiple horizontal/vertical instances via drag-drop or `+`, switch panes with `Alt+W` or `Ctrl+Alt+H/J/K/L` (`Ctrl+Alt+Arrows`), close only the focused pane with `Ctrl+W`, toggle Twilight focus dimming with **`Alt+T`** or `:twilight` (customizable in Settings → Keyboard Shortcuts or `init.lua`), and open Color Theme Picker via `Ctrl+Shift+P` → `Preferences: Color Theme`.
- **LSP & IntelliSense**:
  - Mason LSP Manager (`:Mason`, `:LspInstall pyright`, `:LspInfo`, `:LspRestart`) installs real language servers into `~/.mindforge/lsp/<serverId>`.
  - Built-in Smart Path IntelliSense, Emmet expansion, Auto-Imports (Python & TS/JS), and `Ctrl+.` Quick Fixes.
- **Code History (`Alt+J` / `Alt+K` / `Alt+H`)**: Opens the seamless History & Diff switcher with `Current` pinned at the top, `ArrowUp`/`ArrowDown` navigation, and `Enter` to checkout (auto-saving a `"Before checkout"` safety snapshot).
- **Documentation & Tutorials (`:doc`, `:Learn`, `:Tutor`)**:
  - Personal IDE docs live unified in `/brain/*.md` (feeding the Agent via SQLite FTS5).
  - Official external language/DB docs are available individually online + offline as `neovim.doc`, `python.doc`, `postgresql.doc`, `sql.doc`, and `sqlite.doc`.
- **Persistent Sessions**: Every Agent conversation is saved and FTS5-indexed in SQLite (`~/.mindforge/appData/mindforge_agent.db`) with BM25 search, pinning, and instant switching.
