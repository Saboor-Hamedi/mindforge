# LSP & Mason Language Server Guide (`lsp-mason.md`)

MindForge IDE includes a built-in **Mason-style Language Server Manager** (`~/.mindforge/lsp/`) alongside instant zero-dependency in-editor diagnostics. You can manage every server visually in **Settings (`Ctrl+,`) → LSP & Mason** or directly from Neovim Ex commands.

---

## 1. Visual Setup (Settings → LSP & Mason)

Open **Settings (`Ctrl+,`) → LSP & Mason** to:
- See live status (**Running**, **Installed**, **System PATH**, or **Not installed**) for all 8 registry servers.
- Install an entire stack in one click using **Quick Stack Setup**:
  - **React / TS Pack**: `typescript-language-server` (`ts_ls`), `vscode-langservers-extracted` (HTML/CSS/JSON), `emmet-language-server`, and `prettier`.
  - **Python Pack**: `pyright` (type checking & auto-imports) and `ruff` (ultra-fast Rust linter & formatter).
  - **Rust Check**: Detects or refreshes `rust-analyzer` from your `rustup` toolchain.
  - **Lua Config**: Detects `lua-language-server` (`lua_ls`) for `.mindforge/init.lua` completions.
- Run **`:checkhealth`** or inspect **`:MasonLog`** inline without leaving Settings.
- Restart a single language server or **Restart All** after switching Git branches, installing dependencies, or updating `tsconfig.json` / `Cargo.toml`.

---

## 2. Supported Language Servers

| Server | Mason / Alias | Languages | Installer | What It Powers |
| --- | --- | --- | --- | --- |
| **TypeScript LSP** | `ts_ls`, `ts`, `typescript` | TypeScript, TSX, JS, JSX | `npm` | Diagnostics, hover types, go-to-definition, auto-imports |
| **HTML / CSS / JSON LSP** | `html-lsp`, `css-lsp`, `json-lsp` | HTML, CSS, JSON | `npm` | Schema validation, CSS completions, tag matching |
| **Emmet Language Server** | `emmet`, `emmet-ls` | HTML, CSS, JSX, TSX | `npm` | Abbreviation expansion & completions |
| **Prettier Formatter** | `prettier` | TS, JS, HTML, CSS, JSON, MD | `npm` | Code formatting |
| **Pyright** | `pyright`, `python` | Python | `npm` | Static type checking, hover docs, auto-imports |
| **Ruff LSP** | `ruff`, `ruff-lsp` | Python | `pip` | Fast lint rules (`F401`, `E711`, `B006`) & formatting |
| **rust-analyzer** | `rust_analyzer`, `rust` | Rust | `system` | Cargo workspace analysis, macro expansion, borrow errors |
| **Lua Language Server** | `lua_ls`, `lua` | Lua | `system` | Diagnostics & API completions for `init.lua` |

---

## 3. Neovim Ex Commands for LSP & Mason

Press `:` in Normal mode (or open the Command Palette with `Ctrl+Shift+P`):

- `:Mason` — Open Mason LSP status overview.
- `:MasonInstall <name>` — Install a server (e.g. `:MasonInstall ts_ls`, `:MasonInstall pyright`, `:MasonInstall ruff`, `:MasonInstall prettier`).
- `:MasonUninstall <name>` — Remove a Mason-managed server from `~/.mindforge/lsp/`.
- `:LspInfo` — Show active LSP sessions, workspace roots, and PIDs.
- `:LspRestart` — Restart all active language servers (or `:LspRestart ts_ls` for one).
- `:MasonLog` — Inspect the installer log at `~/.mindforge/lsp/mason.log`.
- `:checkhealth` — Verify Node.js, npm, Python/pip, Git, Cargo/rust-analyzer, and Mason health.

---

## 4. Installing System Toolchains (Rust & Lua)

Two servers use your native system toolchain rather than npm/pip:

### Rust (`rust-analyzer`)
```bash
rustup component add rust-analyzer
```
Once installed on your `PATH`, click **Detect** (or **Refresh**) in **Settings → LSP & Mason** and open any `.rs` file inside a Cargo workspace.

### Lua (`lua-language-server`)
- **macOS (Homebrew)**: `brew install lua-language-server`
- **Windows (Scoop / Winget)**: `scoop install lua-language-server` or `winget install LuaLS.lua-language-server`
- **Linux**: Install `lua-language-server` via your distro package manager.

Even without `lua_ls` installed, MindForge's built-in Lua validator provides instant squiggles and `Ctrl+.` Quick Fixes for `.mindforge/init.lua` (catching `vim.op` typos, unclosed blocks, `===`/`!=`, and unknown `mindforge.*` APIs).

---

## 5. Troubleshooting

- **Browser preview vs. Desktop app**: In web-only preview without a local server, built-in TypeScript, Python, Rust, Lua, JSON, HTML, and CSS intelligence runs locally in the browser. Full stdio Mason installs run in the MindForge desktop app (Tauri) or local dev server.
- **Stale diagnostics after `npm install` or `cargo add`**: Run `:LspRestart` or click **Restart All** in **Settings → LSP & Mason**.
- **Slow indexing on huge repos**: Ensure build folders (`node_modules`, `target`, `dist`, `.next`, `.turbo`) are listed in `.gitignore` and **Settings → Exclusions → Respect .gitignore** is enabled.
