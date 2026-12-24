# MINDFORGE IDE

A modal Neovim-powered IDE and knowledge workbench built from the ground up with multi-language syntax highlighting, live Lua configuration (`.mindforge/init.lua`), comment wikilinks with floating hover previews, nested directory workspaces, and an interactive Code ↔ Docs Knowledge Graph.

## Core Capabilities

- **Multi-Language Syntax Engine**: Dedicated tokenizers for **TypeScript / TSX**, **JavaScript / JSX**, **Python**, **CSS & Tailwind CSS** (`@apply`, `@theme`, `@layer`, and utility class highlighting), **Lua**, **Markdown**, plus JSON, HTML, SQL, Rust, and Bash.
- **Comment Wikilinks & Live Previews**:
  - Write `[[target]]` or `[[target|alias]]` inside any code comment (`//`, `/* */`, `#`, `"""..."""`, `--`, `<!-- -->`) or Markdown document.
  - **Hover** over any comment wikilink—or press `K` in Neovim Normal mode—to open a live floating preview card showing rendered Markdown or syntax-highlighted source code with one-click **Open**, **Split**, or **Create** actions.
  - **Jump** directly to linked files with `Ctrl/Cmd + Click`, Neovim `gd` / `gf`, or the quick Comment Links bar beneath the editor.
  - **Fuzzy `[[` Autocomplete** triggers automatically inside code comments and Markdown files.
- **Live Editable Neovim Lua (`.mindforge/init.lua`)**:
  - Edit `.mindforge/init.lua` directly inside the IDE to configure `vim.g.theme`, `vim.g.accent`, `vim.g.caret`, `vim.g.sound`, `vim.g.lunaline`, `vim.g.comment_wikilinks`, `vim.opt.number`, `vim.opt.relativenumber`, `vim.opt.tabstop`, `vim.opt.fontsize`, `mindforge.setup({ ... })`, and custom Normal-mode `<leader>` bindings via `vim.keymap.set('n', '<leader>...', ':cmd')`.
  - Apply live with `Ctrl+S`, `:w`, `:source`, or the inline **Apply init.lua** bar; changes in the visual Settings modal can also be written back to `init.lua`.
- **Unique IDE Workspace Architecture**:
  - **Activity Rail** & **Nested Directory Explorer**: Create, rename, and delete folders and source files, drag-and-drop local files to import, or run global cross-file search.
  - **Code ↔ Docs Knowledge Graph**: Visualize every connection across source comments (solid links) and Markdown docs (dashed links) with clickable navigation.
  - **Adaptive Right Inspector & Split Viewer**: Context-aware preview (rendered Markdown, live Lua runtime diagnostics, or Comment Wikilinks preview deck), bi-directional Backlinks & Outgoing links, multi-language Symbol Outline, AI Code Assistant, and side-by-side Split File Viewer.
  - **Embedded IDE Terminal & JS Runner**: Built-in commands (`tree`, `ls`, `cat`, `touch`, `mkdir`, `grep`, `run` sandboxed JS execution, `source`, `theme`, `scan`, `wc`, `clear`).
  - **19 Color Themes, 15 Animated Physics Carets, 7 Mechanical Switch Sound Profiles, & LunaLine Status Bar**.

## Key Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+P` | Fuzzy Quick Open (files & commands) |
| `Ctrl+S` | Save file (hot-reloads `.mindforge/init.lua` when open) |
| `:` (Normal mode) | Open floating Command Dock (`:lua`, `:source`, `:mkdir`, `:graph`, `:set rnu`, `:w`, `:q`) |
| `gd` / `gf` (Normal mode) | Jump to comment or Markdown wikilink under cursor |
| `K` (Normal mode) | Open floating preview for wikilink under cursor |
| `Ctrl/Cmd + Click` | Jump directly to a `[[wikilink]]` inside comments or docs |
| `` Ctrl+` `` | Toggle Embedded Terminal |
| `Ctrl+B` / `Ctrl+Shift+P` | Toggle Explorer / Right Inspector |
| `Ctrl+,` | Open IDE Settings & Neovim Lua Inspector |

## Development

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
npm start
```
