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
- **GitHub Avatar** in the top title bar preserves valid cached avatars across transient errors and dispatches updates immediately when profiles are saved.
