# Keyboard Shortcuts

On macOS, `Ctrl` automatically maps to `Cmd` and `Alt` maps to `Option`. Rebind any shortcut in **Settings (`Ctrl+,`) → Shortcuts (`Ctrl+?`)**, import VS Code `keybindings.json`, or configure overrides in `.mindforge/init.lua`.

## Navigation & Files

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+P` | Quick Open file |
| `Ctrl+Shift+P` | Command Palette (Commands, Tasks, Workspace Symbols, Themes) |
| `:` / `Ctrl+Shift+;` | Open Neovim command line (Editor Normal mode, Agent panel, or Sidebar) |
| `Ctrl+G` / `Ctrl+Shift+O` | Go to Line / Go to Symbol in File |
| `Ctrl+Shift+F` | Global Search & Replace across workspace |
| `Ctrl+S` / `Ctrl+Shift+S` | Save active file / Save all files |
| `Ctrl+N` / `Ctrl+Shift+N` | New File / New Folder |
| `Ctrl+W` / `Ctrl+Shift+T` | Close active tab or split pane / Reopen closed tab |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / Previous tab (`Ctrl+1..9` jumps directly) |
| `Ctrl+Alt+\` | Split Editor |
| `Alt+W` | Cycle focus between Primary and Split panes |
| `Ctrl+Alt+ArrowLeft/Right` | Focus Primary / Split pane |
| `Alt+H` / `Alt+J` / `Alt+K` | Open Code History & Diff switcher |

## Editor, LSP & Folding

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+F` / `Ctrl+H` | Find / Find & Replace in file (`F3` / `Shift+F3` next/prev) |
| `Ctrl+.` | Quick Fix / Code Actions |
| `F12` / `gd` / `Ctrl+Click` | Go to Definition (`Alt+Left` navigates back) |
| `Shift+F12` | Find All References |
| `F2` / `:rn` | Rename Symbol (LSP) |
| `K` (Normal mode) | Show Hover documentation card |
| `Shift+Alt+F` | Format Document |
| `Ctrl+E` | Toggle Live Markdown preview |
| `Alt+Z` | Toggle Word Wrap |
| `Ctrl+Shift+[` / `]` | Fold / Unfold block (`Ctrl+Alt+[` / `]` fold/unfold all) |
| `Ctrl+Shift+M` | Toggle Code Minimap |
| `Alt+T` | Toggle Twilight (dim inactive lines) |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | Zoom In / Zoom Out / Reset Zoom |

## Panels, Views & Tools

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+B` / `Ctrl+\` | Toggle Left Sidebar / Toggle Right Inspector |
| `Ctrl+Shift+E` / `Ctrl+Shift+G` | Focus Explorer / Focus Source Control (Git) |
| `Ctrl+Shift+B` | Toggle AI Engineering Mentor |
| `Ctrl+J` / ``Ctrl+` `` | Toggle Terminal / Focus Terminal (`Alt+M` cycles sessions) |
| `Ctrl+Shift+X` | Extensions & Open VSX Marketplace |
| `Ctrl+Alt+G` / `Ctrl+Alt+D` | Open Knowledge Graph / Open Documentation Hub |
| `Ctrl+Alt+Q` / `Ctrl+Alt+T` | Focus Database Sidebar / Focus Tests Sidebar |
| `Ctrl+Shift+Z` | Toggle Zen Mode |
| `Ctrl+,` / `Ctrl+?` | Settings / Keyboard Shortcuts |
| `Ctrl+Alt+,` / `Ctrl+Alt+S` | Open `init.lua` / Reload `init.lua` |
| `Ctrl+Enter` / `F5` | Run active file or SQL statement / Run & Debug (`F10`/`F11` step) |
| `Ctrl+Alt+N` / `F1` | New Window / Help & Shortcuts |
| `Ctrl+Shift+R` | Toggle IDE Screen Recorder (`:record`) |
| `Alt+Left-Click Drag` | Drag frameless desktop window from anywhere |

## Common Neovim Ex Commands (`:`)

- **Files & Config**: `:w`, `:q`, `:lua`, `:source`, `:settings`, `:set wrap!`, `:set rnu`, `:set showcmd`
- **Views**: `:zen`, `:sidebar`, `:tabs`, `:ai`, `:graph`, `:doc`, `:plugins`, `:theme <id>`, `:icontheme [id]`
- **Editor & Tools**: `:minimap`, `:twilight`, `:format`, `:run`, `:rn`, `:term`, `:record` (`:rec` / `:recorder`), `:scan <url>`
- **LSP & Mason**: `:Mason`, `:MasonInstall <server>`, `:LspInfo`, `:LspRestart`, `:MasonLog`, `:checkhealth`
