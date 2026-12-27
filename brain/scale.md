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
- **Unified Config Ownership & Modular Settings (`Ctrl+,`)**:
  - Editor & Neovim options → `.mindforge/init.lua` (e.g., `vim.opt.twilight = false`, `vim.opt.relativenumber = true`, `vim.cmd.colorscheme("tokyonight")`).
  - Themes, UI state, DB profiles, Extensions, Exclusions, & AI keys → internal AppData via the eager, zero-flash modular Settings studio (`Setting` main container, `SettingTabs` left rail, `SettingPanel` right view, dedicated `Setting*` tabs).
  - **Sidebar Font Size**: Uniform file & folder font size control (`10–20px`, default `12px`) inside Settings → Editor.
- **Neovim Engine & Synchronized Active Line**:
  - Full modal editing with count prefixes (`3j`, `2dd`, `15G`), WORD motions (`W`/`B`/`E`), character find & repeat (`f`/`t` + `;`/`,`), text objects (`ciw`, `ci"`, `di(`, `ca{`), operator+motions (`dG`, `dgg`, `dj`, `d%`), `Ctrl+D`/`Ctrl+U`, `Ctrl+A`/`Ctrl+X` number inc/dec, marks (`ma`/`'a`), macros (`qa`/`@a`), and per-file undo (`u`/`Ctrl+R`) across Insert mode.
  - Deterministic frame-synced cursor caret, gutter accent bar, and active line highlight across rapid key repeats (zero transition lag or `startTransition` drop).
- **Split-Pane Navigation & Twilight (`Alt+T`)**:
  - Toggle split with `Ctrl+\`, switch panes with `Alt+W` or `Ctrl+Alt+H/J/K/L`, close only the focused pane with `Ctrl+W`, toggle Twilight focus dimming with **`Alt+T`** or `:twilight` (handles macOS Option-key `e.code` reliably).
- **Explorer, Material/VS Code Icons & Exclusions Parity**:
  - Authentic Material Icon Theme / VS Code file & folder icons with uniform sizing.
  - Right-click **Hide / Show** in **both Explorer and Settings → Exclusions** (plus click toggles and a searchable project files/folders browser) using identical normalized path rules. Hidden items stay dimmed in Explorer and are excluded from Search, Graph, and AI context.
  - Built-in **Image Viewer** renders PNG, JPG, GIF, SVG, WebP, BMP, and ICO files directly from disk via `GET /api/fs/raw`.
- **Extensions / Marketplace (`Ctrl+Shift+X`)**:
  - Eagerly loaded split view with live Open VSX infinite scroll (50/page), Mason LSP servers, and built-in plugins.
  - Category filter chips (`All`, `LSP`, `Themes`, `Plugins`, `Disabled`), sort selector (`Popular`, `Top Rated`, `Recent`), hover Enable/Disable toggle, Installed summary bar with 1-click `Enable all`, and `ArrowUp`/`ArrowDown` keyboard navigation.
- **Streaming Bash Terminal & `mind .` CLI Launcher (`Ctrl+J` / ``Ctrl+` ``)**:
  - Persistent low-latency Bash sessions that load user profiles (`~/.bash_profile`, `~/.bashrc`), stream stdout/stderr in real time, and persist custom session names & colors in app settings.
  - **`mind .` / `mind <path>`**: Works directly inside the in-app Bash terminal (resolved via `POST /api/terminal/resolve-path` to open that folder in the IDE) and from OS shells via `scripts/mind.sh` (macOS/Linux, symlinked by `scripts/install-macos.sh`) and `scripts/mind.cmd` (Windows).
- **LSP & IntelliSense**:
  - Mason LSP Manager (`:Mason`, `:LspInstall pyright`, `:LspInfo`, `:LspRestart`) installs real language servers into `~/.mindforge/lsp/<serverId>`.
  - Built-in Smart Path IntelliSense, Emmet expansion, Auto-Imports (Python & TS/JS), and `Ctrl+.` Quick Fixes.
- **Syntax-Highlighted Code History (`Alt+J` / `Alt+K` / `Alt+H`)**:
  - Opens the History & Diff switcher with full syntax highlighting across Code, Diff, and Split views (including Lua `--[[ ... ]]` multi-line comments and document caching), `Current` pinned at the top, and auto-saved `"Before checkout"` snapshots.
- **Documentation & Tutorials (`:doc`, `:Learn`, `:Tutor`)**:
  - Personal IDE docs live unified in `/brain/*.md` (feeding the Scale Agent via SQLite FTS5).
  - Official external language/DB docs are available as `neovim.doc`, `python.doc`, `postgresql.doc`, `sql.doc`, and `sqlite.doc`.
- **Persistent Sessions**: Every Agent conversation is saved and FTS5-indexed in SQLite (`~/.mindforge/appData/mindforge_agent.db`) with BM25 search, pinning, and instant switching.
