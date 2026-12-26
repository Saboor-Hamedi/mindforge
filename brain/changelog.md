# MF IDE Release Notes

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
