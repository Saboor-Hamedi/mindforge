# Integrated Terminal

MindForge ships a persistent **xterm.js** terminal backed by native Rust **`portable-pty`** on desktop (and inline xterm.js sessions in web mode).

## Highlights

- **Persistent Sessions**: Toggling with `Ctrl+J` or switching to Settings, Docs, or Graph never kills running shells or dev servers.
- **Profile Menu (`+ ▾`)**: Detects `pwsh`, `powershell`, `git-bash`, `cmd`, `wsl`, `zsh`, `bash`, `fish`, `nu`, and `sh`. Star any profile as default, split side-by-side, or clean-restart without rc scripts.
- **Run & Clickable Links**: `Ctrl+Enter` / `F5` runs `.py`, `.ts`, `.js`, `.sh`, `.rs`, `.go`, `.rb`, `.c`, `.cpp`, or `.lua` files directly in the active shell. Click `path/file.ts:42` or tracebacks to jump to that line; drag files from Explorer to paste shell-quoted paths.
- **CLI Launcher**: Run `mind .` or `mind <path>` from the terminal or OS shell (`scripts/mind.sh` / `scripts/mind.cmd`) to open a folder in MF IDE.

## Configuration (`init.lua`)

```lua
mindforge.terminal({
  default_profile = nil,      -- nil (auto) | "pwsh" | "git-bash" | "zsh" | "bash" | "wsl"
  cursor_style = "block",     -- "block" | "bar" | "underline"
  cursor_blink = true,
  font_size = 13,             -- 10..22
  scrollback = 10000,         -- 1000..50000
  confirm_kill_all = true,
})
```

## Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + J` | Toggle terminal drawer (keeps shells alive) |
| ``Ctrl + ` `` | Focus terminal (`Esc` returns to editor) |
| `Alt + M` | Cycle between terminal sessions |
| `Ctrl + Shift + 5` | Split terminal pane |
| `Ctrl + F` | Find in terminal output (`Aa`, `Ab`, `.*`) |
| `Ctrl + C` / `Ctrl + V` | Copy selection (or send SIGINT) / Paste |
| `Ctrl + Shift + L` | Clear terminal output |
