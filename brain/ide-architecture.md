# MindForge IDE — Architecture & Core Behavior Reference

> Bundled inside `brain/` and always indexed on install so the MindForge AI Agent understands the IDE accurately.

## Themes & Extensions
- **Built-in Default Theme**: **Tokyo Night** (`kind: 'tokyonight'`, `#1A1B26` bg, `#16161E` sidebar, `#24283B` surface, `#C0CAF5` text, `#7AA2F7` accent).
- **Theme History & Uninstall Fallback**: Switching or installing a color theme records the previous theme in persistent history (`mindforge_theme_history_v1`). Uninstalling the active Open VSX theme restores the most recent still-installed previous theme, or falls back to **Tokyo Night**.
- **File Icon Themes**: Built-in styles include `material`, `vscode`, `seti`, `catppuccin`, `symbols`, and `minimal`. Installed Open VSX icon theme extensions register under `ext:<extensionId>` and appear live in both the Command Palette **File Icon Themes** picker and the extension detail pane (with live **File Icon Preview** and **Switch File Icon Theme** buttons). Uninstalling an active icon pack reverts to the previous icon theme (fallback: `material`).

## Find & Replace (`InputSearch`)
- `Ctrl+F` (`Cmd+F` on macOS) opens **Find**; `Ctrl+H` (`Cmd+H`) opens **Find & Replace**.
- **Keyboard Focus Navigation**:
  - From **Find**: `Tab` or `ArrowDown` jumps straight to **Replace** (when open) and selects text.
  - From **Replace**: `Tab`, `Shift+Tab`, or `ArrowUp` jumps back to **Find** and selects text.
  - `Enter` / `Shift+Enter` moves to the next/previous match in Find, or replaces the current match in Replace.
  - `Esc` closes the Find bar cleanly.

## Keybindings & `init.lua` Customization
- MindForge ships **75 conflict-free cross-platform shortcuts** across 6 categories: **Navigation**, **Files**, **View**, **Editor**, **Git**, and **Tools**.
- Canonical modifier `ctrl+` automatically binds to **Ctrl** on Windows/Linux and **Cmd** on macOS. Both IDE notation (`ctrl+shift+p`, `alt+z`) and Vim notation (`<C-s>`, `<M-z>`, `<D-p>`) are accepted.
- Every shortcut is customizable in **Settings → Shortcuts** and in `.mindforge/init.lua`:
  - Single override: `mindforge.keymap("saveFile", "<C-s>")`
  - Table override: `mindforge.keybindings({ toggleWordWrap = "alt+z", quickOpen = "<C-p>" })`
  - Vim style: `vim.keymap.set("n", "<C-b>", "mindforge:toggleSidebar")`
- **Settings → Default init.lua** provides a read-only, searchable reference of every default option and keybinding (modeled after VS Code's Default Settings).

## Neovim Command Line (`:`)
- `:set wrap` / `:set wrap!` toggles soft word wrap on/off (matching `:set rnu` and `:set showcmd`). `:set nowrap` explicitly disables it.
- `:icontheme [name]` switches or cycles across both built-in and installed icon themes.

## Explorer & Sidebars
- Folders use framed **`+` / `-`** toggle icons (`+` when open/uncollapsed, `-` when closed/collapsed) with crisp vertical indent guides and horizontal branch connectors.
- Dragging a file or folder shows a dashed **`Drop into <folder>`** placeholder (even on collapsed folders).
- All sidebars (Explorer, Settings, Extensions, Right Inspector) share an always-visible vertical resize knob that expands and highlights on hover/drag.

## High-Performance Git
- Authoritative local branches are loaded from disk via `git branch --format=%(refname:short)` (never leaving a phantom `main` branch).
- Commit history uses a fast, zero-dependency O(N) **SVG commit graph** (`gitCommitGraph.ts`) loaded in compact pages (`--max-count=150`, windowed to 80 rows initially). Clicking a commit lazily loads `git show --numstat`.
- Local branch ref pills in the graph are clickable to checkout; upstream `↑ahead ↓behind` counters and unmerged conflict paths update live from disk.
- The **Changes** tab uses infinite scroll (60 rows per batch + `IntersectionObserver`) and a fast `countLinesFast` status path so repos with 1,500+ changes never freeze the UI.

## Menus, Dropdowns & Settings UI
- `DropdownContainer` and `MenuContainer` share a slim, balanced glass surface (`0.96` dark / `0.975` light opacity, `blur(12px) saturate(118%)`, `rounded-[6px]`).
- Selected segmented controls in **Settings** highlight cleanly with foreground accent color only (no heavy accent background fill) and calm, borderless row hovers.
- **Files Breakdown** caps output to the top 10 files with a `Top 10 of N` counter.
- **GitHub Profile Tab**: Opens as a persistent, non-blocking editor tab (never covers the sidebar or terminal), with chunked workspace stats, 5-minute cache TTL, 30-repo paginated fetches, and a single-`<svg>` contribution heatmap.

## Workspace Reliability, Storage & Window UX
- **Clean Global Storage (`~/.mindforge/`)**: All persistent IDE data lives cleanly under `~/.mindforge/` (`init.lua`, `lua/`, `appData/app_config.json`, `appData/app.json`, `appData/mindforge_agent.db`, `extensions/`, `workspaceStorage/`).
- **Unsaved Buffer Protection**: Both background window-focus disk sync and manual Explorer refreshes strictly preserve dirty (unsaved) in-memory buffers against `savedBaselines` so switching apps or clicking Refresh never loses unsaved edits.
- **Resilient Explorer Reload**: Rust `collect_entries_recursive` skips locked/unreadable entries and SQLite `-wal`/`-shm` sidecars, and `loadWorkspaceRootPath` falls back cleanly to the main/recent workspace root so projects never vanish from Explorer on launch.
- **Desktop Window & ScreenLoader**: Launches maximized by default, centers the ScreenLoader pulse, supports **`Alt + Left-Click`** drag anywhere on the window, and supports **double-click** maximize/restore on the loader and title bar.
- **Compact Editor Tooltips**: CodeMirror lint/diagnostic tooltips are theme-styled with `max-width: 380px`, word-wrapping, and severity left-borders so diagnostics stay crisp and readable.
