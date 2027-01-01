# MindForge Integrated Terminal (`terminal.md`)

MindForge ships a persistent, VS Code-style integrated terminal powered by **xterm.js** and a native Rust **`portable-pty`** backend in Tauri desktop builds (with persistent inline **xterm.js** terminal sessions in web mode — no bottom prompt input bar).

---

## 1. Core Capabilities

- **Shell Profile Detection (`pty_list_profiles`)**: Detects installed shells (`pwsh`, `powershell`, `git-bash`, `cmd`, `wsl`, `zsh`, `bash`, `fish`, `nu`, `sh`) in desktop mode.
- **Persistent Background Sessions**: The terminal drawer sits below `StudioMainSurface` — opening **Settings**, **Extensions**, **Docs**, or switching tabs **never hides, clears, or kills** running sessions. Closing with `Ctrl+J` hides the drawer while keeping shells alive.
- **Inline xterm.js Sessions in Web Mode**: Both desktop and browser modes render interactive xterm.js panes directly inside the terminal drawer, including in-terminal **Find (`Ctrl+F`)** and **Split Terminal**.
- **Clean Session Switching**: Press **`Alt + M`** to cycle between terminal sessions (`Alt + Shift + M` is unbound by default).
- **Full Process-Tree Cleanup**: Closing a tab or clicking **Kill All Terminals** terminates child processes cleanly.

---

## 2. Header Controls & Anchored Profile Menu (`+ ▾`)

- **Plus (`+`)**: Launches a new terminal using your default shell profile.
- **Chevron (`▾`)**: Opens an anchored, borderless tonal profile dropdown positioned cleanly relative to the button (never overlapping `+`):
  - **Profiles**: Lists detected shells with a hover star / check icon to set your default profile (click refresh to re-scan).
  - **Split Terminal**: Opens a resizable side-by-side split pane (drag 20%–80%, double-click to reset 50/50).
  - **Clean Restart**: Restarts the active shell without rc/profile scripts (`-NoProfile` / `--norc`).
  - **Reset Default (Auto)**: Clears a pinned default profile back to auto-detect.
  - **Terminal Settings**: Jumps directly to Settings → Terminal.
- **Run Code Directly in Terminal**: Running `.py`, `.ts`, `.js`, `.sh`, `.rs`, `.go`, `.rb`, `.c`, `.cpp`, or `.lua` files sends the properly quoted command to the active terminal session.
- **Clickable `file:line` Links**: Click `path/file.ts:42` or Python tracebacks to jump directly to the file and line in the editor.
- **Drag & Drop File Paths**: Drag files or folders from Explorer into the terminal to paste shell-quoted paths.

---

## 3. Configuration (`Settings UI`, `settings.json`, and `init.lua`)

Terminal preferences sync live between **Settings → Terminal**, `.mindforge/settings.json`, and `.mindforge/init.lua`:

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

### Terminal Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| **`Ctrl + J`** | Toggle terminal drawer (keeps running in background) |
| **`Alt + M`** | Cycle between terminal sessions (`Alt+Shift+M` unbound by default) |
| **`Ctrl + F`** | Open in-terminal Find bar (`Aa`, `Ab`, `.*`) |
| **`Ctrl + C`** | Copy selection if highlighted, otherwise send SIGINT |
| **`Ctrl + V` / Right-Click** | Paste from clipboard |
| **`Ctrl + L` / `Ctrl + K`** | Clear terminal output |
| **`Ctrl + =` / `-` / `0`** | Adjust terminal font zoom |
