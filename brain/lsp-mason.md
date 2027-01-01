# LSP & Mason Guide

MindForge pairs zero-dependency built-in diagnostics with a **Mason Language Server Manager** (`~/.mindforge/lsp/`). Manage servers visually in **Settings (`Ctrl+,`) → LSP & Mason** or via Neovim Ex commands.

## Quick Stack Setup

In **Settings → LSP & Mason**, install full stacks in one click:
- **React / TS Pack**: `ts_ls`, `vscode-langservers-extracted` (HTML/CSS/JSON), `emmet-language-server`, `prettier`
- **Python Pack**: `pyright` (types & auto-imports) + `ruff` (fast Rust linter/formatter)
- **Rust / Lua**: Detects `rust-analyzer` (`rustup component add rust-analyzer`) and `lua-language-server` (`brew` / `scoop` / `winget`) from `PATH`.

## Supported Servers

| Server | Aliases | Languages | Installer |
| :--- | :--- | :--- | :--- |
| TypeScript LSP | `ts_ls`, `ts`, `typescript` | TS, TSX, JS, JSX | `npm` |
| HTML / CSS / JSON | `html-lsp`, `css-lsp`, `json-lsp` | HTML, CSS, JSON | `npm` |
| Emmet LSP | `emmet`, `emmet-ls` | HTML, CSS, JSX, TSX | `npm` |
| Prettier | `prettier` | TS, JS, HTML, CSS, JSON, MD | `npm` |
| Pyright | `pyright`, `python` | Python | `npm` |
| Ruff LSP | `ruff`, `ruff-lsp` | Python | `pip` |
| rust-analyzer | `rust_analyzer`, `rust` | Rust | `system` |
| Lua LSP | `lua_ls`, `lua` | Lua | `system` |

## Ex Commands

- `:Mason` — Open Mason LSP status overview.
- `:MasonInstall <name>` / `:MasonUninstall <name>` — Install or remove a server.
- `:LspInfo` / `:LspRestart [name]` — Inspect active sessions or restart servers after dependency/branch changes.
- `:MasonLog` / `:checkhealth` — Inspect install logs and verify Node, Python, Git, Cargo, and Mason toolchains.

## Tips

- **Web preview vs. Desktop**: In web preview, built-in JS/TS, Python, Rust, Lua, JSON, HTML, and CSS intelligence runs locally. Full stdio Mason installs run in the desktop app or local dev server.
- **Large Repos**: Keep **Settings → Exclusions → Respect `.gitignore`** enabled so `node_modules`, `target`, and `dist` are skipped.
