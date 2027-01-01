# Features & Capabilities

An overview of implemented features across MindForge IDE.

## Diagnostics, Problems & Quick Fixes

- **Instant Built-In Diagnostics**: Live squiggles across JSON/`package.json`, JSONC, Lua/`init.lua`, JS/TS/JSX/TSX, CSS/SCSS, HTML, YAML, TOML, Python, Rust, and SQL—offloaded cleanly to a Web Worker for large projects.
- **Problems Panel**: Open from the footer (`LunaLine`) or `Ctrl+Shift+P` → `View: Problems`. Filter by All, Errors, or Warnings and jump directly to `file:line:col`.
- **Quick Fixes (`Ctrl+.`)**: One-click fixes for Python (`F821` auto-imports, `F401` unused imports, `E711`, `E722`), JSON/`package.json` syntax & typoed fields, Lua/`init.lua` typos, JS/TS typos, and missing CSS semicolons.
- **Rich Hover Docs & Autocomplete**: Hover symbols or press `K` in Normal mode for JSDoc/type cards; get smart path IntelliSense, Emmet expansion, and LSP completions (`lsp-mason.md`).

## Editor Polish (CodeMirror 6)

- **Git / Baseline Diff Gutter**: Added, modified, and deleted line bars compared live against the saved baseline.
- **Sticky Scroll & Bracket Colorizer**: Pins enclosing function/class headers while scrolling and colorizes nested `()`, `{}`, `[]`.
- **Merge Conflict CodeLens**: Inline `Accept Current | Accept Incoming | Accept Both` actions on Git conflict blocks.
- **Folding, Minimap & Twilight**: Gutter chevrons + `za`/`zM`/`zR` folds, Minimap (`Ctrl+Shift+M`), and Twilight inactive-line dimming (`Alt+T`).
- **Large-File Guards**: Automatically scales back heavy decorators above 5k lines / 300KB and pauses live lint above 25k lines / 2MB.

## Knowledge Graph (`Ctrl+Alt+G` / `:graph`)

- **Interactive Topology Canvas**: Maps imports, symbol links, SQL tables, and `[[wikilinks]]` with clear color-coded nodes rendered cleanly above edges.
- **Floating 2-Column Inspector**: Overlays on the right without pushing or reflowing the canvas, with a bottom minimap, layout switcher, edge/filter toggles, and one-click folder/file exclusion.
- **Stay-in-Graph Opening & Live Split**: Clicking a node opens that file right beside the Graph tab while keeping you in the graph, or inspect code side-by-side in Graph + Code Split.

## AI Engineering Mentor (`Ctrl+Shift+B`)

- **Explain & Edit Modes**: Concise walkthroughs or ready-to-apply `suggest-edit` diff cards with full-screen diff preview, Apply/Undo checkpoints, and automatic post-apply diagnostic verification.
- **Context Controls & Slash Commands**: Attach Active File, Selection, Problems, Terminal output, or `@file` mentions; use `/fix`, `/explain`, `/test`, `/review`, `/diff`, `/clear`; Edit & Resend, Retry, or Fork any turn.
- **SQLite FTS5 Memory & `/brain`**: Conversations persist in `~/.mindforge/appData/mindforge_agent.db` with BM25 search, and `/brain/*.md` grounds IDE answers.

## Terminal, Git, SQL & Extensions

- **Integrated Terminal (`Ctrl+J`)**: Persistent `xterm.js` + native Rust `portable-pty` sessions, profile dropdown (`+ ▾`), splits, `Alt+M` session cycling, and clickable `file:line` links (`terminal.md`).
- **Native Git**: Direct Rust `git` runner, virtualized Changes list, SVG commit graph, local/remote branch checkout, and ahead/behind tracking.
- **Multi-DB SQL**: PostgreSQL, MySQL, MariaDB, and SQLite schema explorer, `Ctrl+Enter` query execution, results grid, and ER Schema Graph.
- **Extensions & Open VSX (`Ctrl+Shift+X`)**: Live Open VSX themes, file icon packs, Mason LSP servers, and built-in plugins.
- **`.gitignore` Auto-Sync**: Automatically dims and excludes ignored/hidden paths across Explorer, Search, Graph, and AI Mentor.
