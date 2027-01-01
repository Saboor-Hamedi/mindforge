# MindForge IDE — Architecture Reference

Technical overview of storage, workers, Git, themes, and workbench reliability.

## Storage Layout (`~/.mindforge/`)

- `init.lua` & `lua/` — User Neovim config and modular `require("plugins.*")` files.
- `appData/app_config.json` & `appData/app.json` — UI state, themes, exclusions, DB profiles, and private AI keys (never stored inside project repos).
- `appData/mindforge_agent.db` — Persistent SQLite FTS5 store for Agent chat sessions and `/brain` search.
- `lsp/` & `extensions/` — Mason-managed language servers and Open VSX packages.

## Performance & Offloading

- **Web Workers**: Knowledge Graph topology extraction and multi-file workspace diagnostics run off the main thread so typing never stalls.
- **Lazy-Loaded Surfaces**: Settings, Extensions Marketplace, Knowledge Graph, Terminal, Right Inspector, Python Debugger, Problems Panel, and Command Palette load via `React.lazy`.
- **Explorer Virtualization**: Large React/Rust repos keep deep subtrees collapsed by default, skip heavy build folders (`node_modules`, `target`, `dist`, `.next`, `.turbo`), and virtualize visible rows.
- **Fast Git**: Direct Rust `git` runner, O(N) SVG commit graph (`--max-count=150`), lazy commit diffs (`git show --numstat`), and infinite-scrolled Changes lists.

## Themes, Icons & Reliability

- **Default Theme**: **Tokyo Night** (`#1A1B26` bg, `#16161E` sidebar, `#24283B` surface, `#C0CAF5` text, `#7AA2F7` accent). Uninstalling an active Open VSX theme or icon pack automatically reverts to the previous theme/icon pack (fallback: `tokyonight` / `material`).
- **Unsaved Buffer Protection**: Disk sync and Explorer refreshes strictly preserve dirty in-memory buffers against `savedBaselines`.
- **Find & Replace**: `Ctrl+F` / `Ctrl+H` with `Tab` / `ArrowDown` / `ArrowUp` focus switching and `Esc` dismiss.
- **Desktop Window**: Launches maximized, supports `Alt+Left-Click` drag anywhere, and renders compact theme-matched tooltips (`max-width: 380px`).
