# MindForge Integrated Terminal Architecture & Configuration Guide (`terminal.md`)

MindForge ships a high-speed, VS Code-style integrated terminal powered by **xterm.js v6** and a native Rust **`portable-pty`** backend in Tauri v2 (with a streaming SSE Bash fallback in browser mode).

---

## 1. Core Capabilities & Performance

- **Sub-Millisecond Shell Profile Detection (`pty_list_profiles`)**: Pure-Rust `PATH` & install-path scanner detects installed shells (`pwsh`, `powershell`, `git-bash`, `cmd`, `wsl`, `zsh`, `bash`, `fish`, `nu`, `sh`) in < 1 ms and caches them.
- **Fast Startup**: PowerShell 7 and Windows PowerShell launch with `-NoLogo -NoProfile` by default to skip slow OneDrive/cloud `profile.ps1` delays, and the first PTY pre-warms silently ~1.2 s after desktop boot so the first `Ctrl+J` opens in 0 ms.
- **Zero-Lag Typing & Adaptive Coalescing**: `pty_write` runs off the main IPC thread (`spawn_blocking`), interactive chunks (`<= 4 KB`) write directly to xterm, and burst output coalesces into 64 KB / 6 ms IPC frames with 256 KB / 64 KB write-queue backpressure (`pty_set_paused`).
- **Always Visible & Background-Safe**: The terminal drawer sits below `StudioMainSurface` in `WorkbenchMainSlot.tsx` — opening **Settings**, **Extensions**, **GitHub Profile**, **Docs**, or switching tabs **never hides, clears, or kills** running terminal sessions. Windows WebView2 background throttling flags are disabled so tests and dev servers continue running when you switch to a browser.
- **Full Process-Tree Cleanup**: Closing a tab, clicking **Kill All Terminals** (`pty_kill_all`), or exiting the IDE terminates the entire child process tree (`taskkill /T /F` on Windows; `pkill -P` + process group on Unix) so dev servers never leave orphaned ports locked.

---

## 2. VS Code-Style Terminal Features

- **Profile Split Button (`+ ▾`)**: Click `+` to open your Default Profile; click `▾` to launch any detected shell, set/reset your **Default Profile**, **Reset Active Profile (Clean Shell)** (`-NoProfile` / `--norc` / `-f`), re-scan shells, split terminal, open a SQL Console, or jump directly to **Terminal Settings…**.
- **Resizable Split Terminal**: Split side-by-side with a visible vertical border + centered `GripVertical` drag knob (drag 20%–80%, double-click to reset 50/50).
- **In-Terminal Find (`Ctrl+F`)**: Floating search bar backed by `@xterm/addon-search` with match count, case-sensitive (`Aa`), whole-word (`Ab`), and regex (`.*`).
- **Run Code Directly in Live PTY**: Clicking **Run** on `.py`, `.ts`, `.js`, `.sh`, or `.rs` workspace files dispatches the properly shell-quoted command directly into the active live xterm session.
- **Clickable `file:line` Links**: Click any `path/file.ts:42` or Python `File "app.py", line 12` directly in terminal output to jump to that line in the editor.
- **Drag & Drop File Paths**: Drag any file or folder from Explorer into the terminal to paste its shell-quoted path.
- **Live CWD Tracking (OSC 7)**: Automatically updates the terminal header path when your shell emits OSC 7 after `cd`.
- **Smart Scroll-Lock & Crash Recovery**: Floating **↓ Jump to Bottom** pill when scrolled up, plus an inline exit-code recovery bar (**Restart**, **Clean Profile**, **Default Shell**) when a shell exits without wiping scrollback.
- **One-Click Kill All Terminals**: Header trash button kills all open sessions after confirmation (using the shared `DialogMenuShell` modal), with a **"Never ask me again"** checkbox persisted in `~/.mindforge/appData/app_config.json` (`mindforge_terminal_skip_kill_all_confirm_v1`) and live-synced with `confirm_kill_all` in `init.lua`, `settings.json`, and **Settings → Terminal**.

---

## 3. Configuring the Terminal (`Settings UI`, `settings.json`, and `init.lua`)

All terminal settings sync **live and bidirectionally** between **Settings → Terminal**, `.mindforge/settings.json`, `.mindforge/init.lua`, modular `~/.mindforge/lua/plugins/*.lua` files, and `~/.mindforge/appData/app_config.json`. Saving any of those files with **`Ctrl+S`** or **`:w`** applies changes immediately without restarting — including `cursor_style`, `cursor_blink`, `font_size`, `scrollback`, `default_profile`, and `confirm_kill_all`.

### In `.mindforge/init.lua` (or modular `.mindforge/lua/plugins/terminal.lua`)
```lua
mindforge.terminal({
  default_profile = "pwsh",   -- nil (auto) | "pwsh" | "powershell" | "git-bash" | "zsh" | "bash" | "cmd" | "wsl"
  cursor_style = "block",     -- "block" | "bar" | "underline"
  cursor_blink = true,
  font_size = 13,             -- 10..22
  scrollback = 10000,         -- 1000..50000
  confirm_kill_all = true,
})
```

### In `.mindforge/settings.json` (VS Code-compatible keys)
```json
{
  "terminal.integrated.defaultProfile": "pwsh",
  "terminal.integrated.cursorStyle": "block",
  "terminal.integrated.cursorBlinking": true,
  "terminal.integrated.fontSize": 13,
  "terminal.integrated.scrollback": 10000,
  "mindforge.terminal.confirmKillAll": true
}
```

### Keyboard Shortcuts Inside Terminal
| Shortcut | Action |
| :--- | :--- |
| **`Ctrl + J`** | Toggle terminal panel (keeps running in background) |
| **`Ctrl + F`** | Open in-terminal Find bar |
| **`Ctrl + C`** | Copy selection if highlighted, otherwise send SIGINT |
| **`Ctrl + V` / Right-Click** | Paste from clipboard (right-click copies if text is selected) |
| **`Ctrl + L` / `Ctrl + K`** | Clear terminal screen |
| **`Ctrl + =` / `-` / `0`** | Independent terminal font zoom in / out / reset |
