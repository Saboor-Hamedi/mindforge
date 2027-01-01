# MF IDE Release Notes

## v1.5.1 (2027-01-01)

### Highlights
- This is version 1.5.0, we have covered huge features in this update.
- refactor(workbench): streamline tab bar layout and graph view rendering
- refactor: enhance file exclusion paths and graph tab management
- refactor(graph): optimize rendering pipeline and modularize sidebar
- feat(graph): add index management and background opening for graph tab
- perf(graph): optimize rendering and topology computation
- feat(ui): add persistent Project Graph tab to editor bar
- feat(git): add remote branches support to git panel and workflow
- refactor(explorer): remove unused multi-select feature and clean up graph view analysis modules
- feat(graph): enhance knowledge graph renderer and topology
- feat(graph): optimize knowledge graph performance and rendering
- fix: prevent state and search index leakage on workspace switch
- feat(terminal): persist terminal open state per workspace
- feat(ui): improve UI indicators for active projects and git status
- feat(image-viewer): improve image loading and binary file writing

## v1.4.8 (2026-12-31)

### Highlights
- all errors have fixed.
- Version and readme has updated.
- IDE: has polished to the limit, users can create their files to make the terminal look more great.
- Polish: terminal has become the best of the IDE.

## v1.4.6 (2026-12-31)

### Highlights
- Fixed: Terminal has fixed, it used to take long time to open.

## v1.4.4 (2026-12-30)

### Highlights
- Cross-platform native release (Windows, macOS, Linux) published via `npm run publish`.

## v1.4.3 (2026-12-29)

### Highlights
- Polish, several critical issues have solved.;
- Polish, the app has polished more, now users are allowed to connect to github.
- The app has update, it has became a truely great ide.
- The app has improved, and search and other components are working fine.
- chore(release): v1.4.2
- perf(editor): prune 17MB localGit bloat, add Zustand editor store, fix cursor & LSP ranking
- refactor(editor,ui): improve editor echo management and UI themes
- fix(editor): resolve vim state race conditions and improve lsp management
- fuck this.
- The fucking key is still the same.
- there is fucking bug not fixing.

## v1.4.2 (2026-12-29)

### Highlights
- perf(editor): prune 17MB localGit bloat, add Zustand editor store, fix cursor & LSP ranking
- fix(editor): resolve vim state race conditions and improve lsp management
- fuck this.
- The fucking key is still the same.
- there is fucking bug not fixing.

## v1.4.1 (2026-12-28)

### Highlights
- testing has fixed.
- again trying to improve the performance.
- Several issues have solved related to typing.
- Codex have changed several things for moving up and down.
- refactor: modularize server routers and enhance theme variables
- refactor: update UI typography, clean scripts, and terminal components
- cargo lock has pushed.
- feat(agent): enhance workspace tools and refine AI chat UI
- chore(config): keep tauri dev as npm run dev
- refactor: optimize editor performance and workspace persistence
- feat(agent): enhance inline tool call parsing and streaming resilience
- fix(commands): remove duplicate :live case clause
- chore(config): keep tauri dev as npm run dev
- refactor: modularize server routes and optimize workspace syncing
- refactor: optimize render performance and inline tool handling

## v1.3.9 (2026-12-28)

### Highlights
- fix(agent): execute tool calls emitted as inline DSML/XML text

## v1.3.8 (2026-12-28)

### Highlights
- fix(ui): show only percentage on updating button

## v1.3.7 (2026-12-28)

### Highlights
- fix(agent): support packaged desktop builds without local API server
- refactor(config): update dev script and reorder environment variables

## v1.3.6 (2026-12-28)

### Highlights
- feat(settings): add Update tab, dynamic Version component, and statusbar version
- Polish: app has polished, definition, go to line, terminal all has polished.
- feat(editor): add v1.3.4 updates including inline rename, disk fallback, and CM6 polish

## v1.3.4 (2026-12-27)

### Highlights
- **CodeMirror 6 Polish**: Added zero-layout-shift viewport indent guides, inline `{...}` fold line counts, and O(n) minimal diff-hunk edits for Vim, auto-imports, Quick Fixes, and external document syncs.
- **Inline Rename Symbol (`F2` / `:rn`)**: Wired native Rust LSP cross-file `lsp_rename` edits (with smart word-boundary fallback in web preview) into a sleek cursor-anchored popover.
- **Cross-File Go-to-Definition Disk Fallback**: `F12` / `gd` / `Ctrl+Click` now reads and opens unloaded workspace files from disk via Tauri IPC or safe `/api/fs/read-file`.
- **Dynamic Customizable Keymaps**: Added `renameSymbol` to Settings → Shortcuts and made in-editor shortcuts (`Ctrl+F`, `Ctrl+H`, `Ctrl+=/- /0`, `F12`, `F2`, `Ctrl+.`) read live from `settings.keybindings` (plus `:rn` / `:renamesymbol` for `init.lua`).
- **Faster Bundle Loading**: Split Vite output into cached vendor chunks (`vendor-react`, `vendor-cm-core`, `vendor-cm-langs`, `vendor-xterm`, `vendor-icons`, `vendor-ai`).

## v1.3.2 (2026-12-26)

### Highlights
- lsp has sovled.

## v1.2.6 (2026-12-26)

### Highlights
- fix: guard updater, changelog, and LSP API JSON parsing against HTML fallback

## v1.2.5 (2026-12-26)

### Highlights
- feat: dimInactiveLines config, SQLite FTS5 Agent sessions & /brain, Windows LSP fix, Installed tab, Alt+J/K history
- Mason-Style LSP Manager have addeds
- this is the most clenest update.
- setting and marketplace has improve.
- setting improves more, the marketplace is getting way good.
- Hybrid and nvim has totally change.
- IDE has became more clean. The setting and keys more making sense .

## v1.2.4 (2026-12-25)

### Highlights
- feat: OS-aware live updater, Release Notes tab (brain/changelog.md), consistent gutter borders, and read-only defaultSettings.json

## v1.2.3 (2026-12-25)

### Highlights
- **Cross-Platform Native Releases**: Automated Tauri v2 builds for Windows (`-setup.exe`, `.msi`), macOS Universal (`.dmg`), and Linux (`.AppImage`, `.deb`) with `latest.json` update feed and `SHA256SUMS.txt`.
- **OS-Aware Live Updater**: Update wizard now detects Windows, macOS, and Linux automatically, checks GitHub Releases live, and offers 1-click native installer downloads.
- **SQL Workbench Upgrades**: Added persistent query history with starring, one-click `EXPLAIN` query plans, Markdown & JSON exports, and click-to-inspect cell viewer.
- **Database ER Diagram**: Added table search & focus, standalone `.svg` diagram export, and 1-click `CREATE TABLE` DDL copy.
- **Python Quick-Install**: `ModuleNotFoundError` hints now offer a 1-click `pip install <package>` button directly in the terminal.
- **Visual & Startup Polish**: Minimalist empty editor canvas, centered unified Command Palette, resizable right sidebar, portaled menus outside Tauri drag regions, and `React.lazy` code-splitting (~180 kB smaller boot bundle).

## v1.2.2 (2026-12-25)

### Highlights
- **Unified Command Palette**: Merged Command Dock and Quick Palette into a single `CommandPalette` supporting Files, Commands (`>`), Neovim (`:`), Symbols (`@`), and Go-to-Line (`#`).
- **Modular Breadcrumbs & Portaled Dropdowns**: Rebuilt `BreadcrumbBar` and `UnifiedDropdown` using React Portals for crisp hover, click, and 1-by-1 arrow-key navigation across both breadcrumbs and the Open Tabs switcher.
- **Modular `appContainer` Architecture**: Slimmed `App.tsx` to a 6-line entry point and split layout, modals, editor panes, and persistence into focused modules.

## v1.2.1 (2026-12-24)

### Highlights
- **Interactive Database Structure Viewer**: Introduced draggable ER diagram cards with SVG foreign-key connectors for PostgreSQL, MariaDB, MySQL, and SQLite.
- **Instant Subtle Boot Loader**: Added zero-flash inline HTML splash loader and eliminated duplicate synchronous `localStorage` parsing on startup.
- **Real Conda / venv & Git Bash Integration**: Native Python environment detection and Git Bash terminal execution in Tauri v2.
