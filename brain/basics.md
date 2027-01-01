# MindForge Basics

Core everyday workflows for working with projects and files in MindForge IDE.

## Files, Projects & Saving

- **Open Project**: Open any folder from the Welcome screen, title bar project picker, or `mind .` in the terminal.
- **Create Files & Folders**: Press `Ctrl+N` (file) or `Ctrl+Shift+N` (folder) in the active Explorer folder, or right-click any folder.
- **Manual Save (`Ctrl+S` / `:w`)**: Writes to disk, updates saved baselines, and applies `.editorconfig` rules and safe JSON formatting.
- **Auto-Save**: Optionally enabled via `mindforge.editor({ auto_save = true })` or the `vscode.auto-save` plugin without moving your cursor.

## Tabs & Split Panes

- **Switch Tabs**: `Ctrl+Tab` / `Ctrl+Shift+Tab`, `Ctrl+1..9`, or drag tabs to reorder (file tabs and view tabs like Graph or Settings share one strip).
- **Split Editor**: Press `Ctrl+Alt+\` (or drag a tab/file onto any editor edge).
- **Move Between Splits**: `Alt+W` cycles panes; `Ctrl+Alt+ArrowLeft/Right` jumps directly.
- **Close (`Ctrl+W`)**: Closes only the currently focused pane or tab; reopen with `Ctrl+Shift+T`.

## Navigation & Search

- **Quick Open (`Ctrl+P`)**: Fuzzy-jump to any workspace file.
- **Command Palette (`Ctrl+Shift+P`)**: Run commands, workspace tasks, symbol search, and theme pickers.
- **Go to Line (`Ctrl+G`)** / **Go to Symbol (`Ctrl+Shift+O`)**: Jump cleanly inside the current file.
- **Global Search & Replace (`Ctrl+Shift+F`)**: Case, whole-word, regex (`$1` capture groups), and include/exclude globs.

## Neovim Command Line (`:`) & Zen Mode

- **Command Line (`:` or `Ctrl+Shift+;`)**: Opens the bottom Neovim command bar from the **Editor** (Normal mode), **Agent panel** (outside the composer input), or **Sidebar** (outside search/rename inputs).
- **Zen Mode (`Ctrl+Shift+Z` or `:zen`)**: Hides sidebars, terminal, and extra chrome for pure focus. Press `Esc` (outside modals/inputs) or `Ctrl+Shift+Z` to exit.
- **Live Markdown (`Ctrl+E`)**: Toggle between inline rendered Markdown and raw monospace editing.
