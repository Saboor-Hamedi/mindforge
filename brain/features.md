# Customization & Features

MindForge provides deep personalization settings and built-in power features to match your exact workspace preferences.

---

## Dynamic Keybindings Manager

MindForge features a comprehensive, VSCode-style keyboard shortcut manager in Settings (`Ctrl + ,`):
- **Live Keystroke Recorder**: Click any key slot to rebind. The centered recorder modal listens to your real keystroke combination with zero interference.
- **Multiple Keys Per Command**: Bind multiple alternative keys to a single action (e.g. `k` and `ArrowUp` for Move Up) using the `[+]` button.
- **Conflict Detection**: Real-time warnings alert you if a key combination is already bound to another command, with seamless reassignment on Enter.
- **Fast Continuous Editing**: Click any key slot or `[+]` button while the recorder is open to switch immediately without closing and reopening.
- **Factory Reset**: Revert any single command with its `[↺]` button, or restore all default shortcuts with **`↺ Reset All Defaults`**.
- **JSON Configuration**: All bindings are read from and automatically saved to `keymap.json` in your configuration directory.

---

## Inline Live Markdown vs Raw Monospace Mode

Press **`Ctrl + E`** to toggle between two distinct writing modes:
- **Inline Live Markdown Mode**: Renders headings, bold, italic, code spans, blockquotes, and tables in-place while you type.
- **Checklist Checkmarks**: Task items (`- [ ]` and `- [x]`) render as beautiful interactive checkboxes with green completed marks.
- **Raw Monospace Mode**: Pure plaintext monospace editor for distraction-free code and markdown editing.

---

## Zen Mode & Modular Interface Control

Press **`Ctrl + .`** or type **`:zen`** to enter distraction-free Zen mode:
- **Maximized Canvas**: Strictly hides the titlebar, tabs, sidebar, and right panes so only your active editor and bottom statusbar remain.
- **Persistent State**: Zen mode is saved directly to your local SQLite database and faithfully remembered across app restarts.
- **Independent Surface Commands**: Hide or show any individual surface at any time using `:titlebar`, `:sidebar`, `:tabs`, `:ai`, `:preview`, or `:settings`.

---

## Neovim-Style Welcome Dashboard

Type **`:dashboard`** or **`:welcome`** (or launch MindForge with no open documents) to display the minimalist welcome page:
- **ASCII Banner**: Centered MindForge typography header with document count and version statistics.
- **Single-Key Hotkeys**: Press `[n]` for New Note, `[f]` for Find Note, `[t]` for Terminal, `[a]` for AI Assistant, `[d]` for Docs, `[s]` for Preferences, `[z]` for Zen Mode, or `[q]` to Quit.
- **Recent Notes**: Directly launch any of your 5 most recent documents with `[1]` through `[5]`.

---

## Editor Typography & Font Customization

Open Settings (`Ctrl + ,`) and select the **Fonts & Type** tab (or access it directly from the Carets panel):
- **Curated Developer Typefaces**: Switch in real-time between `JetBrains Mono` (embedded default), `Iosevka`, `Victor Mono`, `Fira Code`, `Caskaydia Cove Nerd Font`, and `Berkeley Mono`.
- **Zero-Install Fallback**: Embedded JetBrains Mono ensures a flawless coding experience out-of-the-box with zero operating system dependencies.
- **System Detection**: Automatically detects and loads installed typefaces from `C:\Windows\Fonts` and local user font directories.
- **Interactive Font Size Slider**: Granular font size adjustment from 12px to 28px with immediate live text updates.

---

## Window Backdrop Blur & Dragging Control

- **Windows DWM Backdrop Blur**: Support for native hardware-accelerated Acrylic and Mica frosted-glass blur (`:blur`, `:acrylic`, `:mica`, `:noblur`).
- **Adjustable Opacity**: Dial in your preferred window transparency with `:opacity <val>` (e.g. `:opacity 85` or `:set opacity 0.88`).
- **Alt + Left-Click Drag Anywhere**: Move the borderless window instantly from any position on the canvas or background without hunting for a titlebar.
- **Top 7px Edge Strip & Statusbar Drag**: Move the window even in borderless Zen mode.

---

## DeepSeek Pro AI Assistant

Toggle with **`Ctrl + Shift + B`**, click the **`AI Agent`** badge in the statusbar, or type **`:ai`**:
- **Smart Focus Handoff**: Opening with **`Ctrl + Shift + B`** immediately focuses the composer input; closing restores focus to your exact previous element or editor caret position.
- **Context-Aware Pair Programming & Writing**: Chat with local and cloud models with active note context.
- **Starter Prompt Suggestions**: Quick-start buttons to immediately analyze your notes without intrusive borders or heavy highlights.
- **Unified Text Color**: Markdown headings, lists, code blocks, and tables in the AI pane use the same theme text color as your editor and preview.
- **Quick Copy**: Click the copy icon on any response to copy markdown directly to your clipboard, confirmed with a clean green checkmark.
- **Seamless Split**: Resizable side-by-side layout with a tactile divider knob enforcing a minimum 150px safety width.

---

## Integrated Streaming Bash Terminal & `mind .` CLI

Press **`Ctrl + J`** (or ``Ctrl + ` ``) to toggle the built-in persistent Bash terminal dock at the bottom of the screen:
- Loads your real shell profile (`~/.bash_profile`, `~/.bashrc`) and streams output in real time with low latency.
- Customize **session name** and **session color** per session (persisted across restarts).
- Run **`mind .`** or **`mind <path>`** directly inside the terminal (or from OS Bash via `scripts/mind.sh` / `scripts/mind.cmd`) to open that folder as your active workspace.

---

## Modular Settings, Minimap, Exclusions & Image Viewer

Open Settings with **`Ctrl + ,`** (renders instantaneously with zero blank flash; leaving Settings or Extensions returns focus straight to the active editor):
- **Structured Settings Architecture**: Left `SettingTabs` rail paired with the high-contrast right `SettingPanel` and dedicated `Setting*` tabs (Appearance, Editor, Shortcuts, Exclusions, Databases, Agent, Sync).
- **Code Minimap Toggle (No `settings.json` needed)**: Toggle the canvas-rendered minimap directly in **Settings (`Ctrl + ,`) → Editor → Code minimap** (synced with the built-in `wfxr.minimap` plugin in Extensions). `settings.json` is not used for general UI toggles.
- **Uniform Sidebar Font Size**: Scale both file and folder names uniformly from `10px` to `20px` in Settings → Editor.
- **Hide / Show Exclusions Parity**: Right-click any file or folder in **Explorer** or **Settings → Exclusions** (or use the searchable project list in Settings) to dim and exclude it from Search, Graph, and AI context.
- **Built-in Image Viewer**: Click PNG, JPG, GIF, SVG, WebP, BMP, or ICO files in Explorer to preview them directly in an editor tab.

---

## CodeMirror 6 Editor, Folding, LSP & Large-File Performance

- **CodeMirror 6 Engine**: Virtualized editing with zero-shift viewport-only **indent guides**, inline `{...}` fold badges with **folded line counts** (e.g. `12 lines`), and O(n) **minimal diff-hunk edits** so Vim motions, auto-imports, and Quick Fixes preserve granular undo history even on huge files.
- **Native Rust LSP & Cross-File Navigation**: `F12` / `gd` / `Ctrl+Click` Go-to-Definition now falls back to reading unloaded workspace files from disk, and **`F2`** (or **`:rn`** / **`:renamesymbol`**) opens an inline **Rename Symbol** popover backed by native LSP workspace edits (with smart word-boundary fallback in web preview).
- **100% Dynamic Keymaps**: Rebind `F2` Rename Symbol, `F12` Go-to-Definition, `Ctrl+.` Quick Fix, `Ctrl+F`/`Ctrl+H`, and `Ctrl+=/- /0` zoom in **Settings (`Ctrl + ,`) → Shortcuts** (`Ctrl + ?`) or map commands in `init.lua` — updates apply live inside the editor.
- **Code Folding**: Collapse/expand functions, classes, blocks, and multi-line comments via gutter hover chevrons, gutter double-click, **`Ctrl+Shift+[`** / **`Ctrl+Shift+]`** (block), **`Ctrl+Alt+[`** / **`Ctrl+Alt+]`** (all top-level), or Vim Normal-mode **`za`** / **`zc`** / **`zo`** / **`zM`** / **`zR`**.
- **Lightweight Session Tab Restore**: Open tabs, active tab, split tab, and cursor offsets are saved per workspace root (paths & offsets only—never duplicating file contents) and restored cleanly after startup with a smooth workspace loading indicator.

---

## Extensions & Open VSX Marketplace

Press **`Ctrl + Shift + X`** for a fast, lightweight split-pane Marketplace:
- Browse live Open VSX extensions & themes (50/page infinite scroll), Mason LSP servers, and built-in plugins.
- Filter instantly with **`All`**, **`LSP`**, **`Themes`**, **`Plugins`**, and **`Disabled`** chips, and sort Open VSX results by **Popular**, **Top Rated**, or **Recent**.
- Hover any installed plugin to **Enable/Disable** or **Uninstall** quickly, view Installed summary counts with 1-click **Enable all**, and navigate rows with `ArrowUp` / `ArrowDown`.

---

## Twilight Focus & Syntax-Highlighted Code History

- **`Alt + T`** toggles Twilight focus dimming so surrounding inactive lines softly fade while you code (works across macOS Option-key layouts).
- **`Alt + H` / `Alt + J` / `Alt + K`** opens Code History & Diff with full syntax highlighting preserved across Code, Diff, and Split views (including multi-line Lua comments).

---

## Themes & Visual Design

Open Settings with `Ctrl + ,` to customize your visual palette:
- **Color Themes**: Amber, Emerald, Indigo, Rose, Teal, Cyan, Violet, and Monochrome.
- **Accent Colors**: Select from a rich palette of accent colors with real-time UI previews.
- **Code Ligatures**: High-performance vector drawing for arrows (`->`, `=>`), comparisons (`!=`, `<=`, `>=`), and programming symbols.

---

## Caret Styles & Effects

Choose from over 12 distinct caret styles with smooth physics and particle animations:
- **Classic**: Block, Beam, and Underline.
- **Elemental**: Fire, Water, Ice, Electric, and Comet.
- **Futuristic**: Neon, Matrix, Glitch, and Rainbow.
- **Caret Width & Glow**: Fully customizable sliders in the Carets tab.

---

## Mechanical Keyboard Audio

MindForge features synthesized mechanical switch audio feedback:
- **Sound Profiles**: Blue, Brown, Red, and Black switch acoustics.
- **Volume & Mute**: Adjust audio volume or mute completely.
- **Zero Lag**: Audio is synthesized in real-time with zero external latency.

---

## Atomic Database Backups

Your data is stored in an ACID-compliant local SQLite database:
- Press "Create Backup Now" in Settings to create a timestamped snapshot of your entire notes library.
- Configure custom backup directory destinations.
- Database integrity checks and WAL journaling ensure zero data corruption.

---

## Writing Statistics & Tracking

Switch to the Stats view from the sidebar (or type `:stats`) to monitor your writing habits:
- Track today's word count, keystrokes, and active editing duration.
- View 30-day activity histories and lifetime totals.
- All statistics are computed and saved locally without third-party tracking.
