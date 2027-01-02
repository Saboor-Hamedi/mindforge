# MF IDE Release Notes

## v1.5.5 (2027-01-02)

### Highlights
- Several critical issues have solved including graphs, sidebars, and tabs.

## v1.5.3 (2027-01-01)

### Highlights
- package.json is the sourece of truth for our version.
- This version 1.5.2
- docs(brain): trim and condense brain documentation files
- feat(editor): enhance JS/TS diagnostics and graph view options
- feat(editor): enhance workspace diagnostics and LSP hover interactions
- refactor(scripts): update dev script to use tsx
- refactor(graph): compact sidebar layout and improve minimap interaction
- feat: update documentation and enhance filesystem workspace endpoints
- This is after the publication.

## v1.5.1 (2027-01-01)

### Highlights
- **Knowledge Graph Overhaul**: Re-engineered canvas rendering so color-coded nodes sit cleanly above edges, added a floating 2-column right inspector with minimap, click-to-open-beside-graph tabs, and streamlined folder/file exclusions.
- **Workspace Diagnostics & Hover Polish**: Eliminated false-positive TS/JSX/Rust/JSON diagnostics across large repositories, upgraded hover documentation cards, and displayed the active project name in the title bar when all tabs are closed.
- **Neovim Command Line & Docs Polish**: Enabled `:` (`Shift+;`) command bar from the Agent panel and Sidebar (outside text inputs), cleaned inline code styling, and tightened `/brain` documentation.
- **Git & Terminal Upgrades**: Added remote branch support in Git, per-workspace persistent terminal state, and improved image viewer loading.

## v1.4.8 (2026-12-31)

### Highlights
- Terminal startup latency and shell profile loading polished across platforms.
- General stability and error fixes across editor and workspace sync.

## v1.4.4 (2026-12-30)

### Highlights
- Cross-platform native releases (Windows, macOS, Linux) published via `npm run publish`.

## v1.4.3 (2026-12-29)

### Highlights
- Added GitHub profile connection and contribution view.
- Pruned legacy local git bloat, added Zustand editor store, improved LSP completion ranking, and resolved Vim state race conditions.

## v1.4.1 (2026-12-28)

### Highlights
- Modularized server routers, improved AI Agent inline tool call parsing and streaming resilience, and optimized editor render performance.

## v1.3.7 (2026-12-28)

### Highlights
- Added standalone packaged desktop support for AI Agent without requiring a local dev server.
- Added Update tab in Settings with live status bar percentage progress.

## v1.3.4 (2026-12-27)

### Highlights
- **CodeMirror 6 Polish**: Zero-layout-shift indent guides, inline `{...}` fold counts, and O(n) minimal diff-hunk edits.
- **Inline Rename Symbol (`F2` / `:rn`)** and cross-file Go-to-Definition disk fallback.
- **Dynamic Keybindings**: Live rebinding for in-editor shortcuts and split Vite vendor chunks for faster startup.

## v1.2.5 (2026-12-26)

### Highlights
- Added Mason-style LSP Manager, SQLite FTS5 Agent sessions & `/brain` search, Twilight inactive-line dimming, and `Alt+J/K` Code History switcher.

## v1.2.3 (2026-12-25)

### Highlights
- Automated cross-platform Tauri v2 builds with OS-aware live updater.
- SQL Workbench upgrades (query history, `EXPLAIN` plans, Markdown/JSON export, ER Schema Graph) and `React.lazy` code-splitting.

## v1.2.2 (2026-12-25)

### Highlights
- Unified Command Palette (`Ctrl+P` / `Ctrl+Shift+P`), portaled breadcrumbs & dropdowns, and modular `appContainer` architecture.
