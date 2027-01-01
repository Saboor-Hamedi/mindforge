# MindForge IDE — Purpose & Design Vision

MindForge IDE (**MF IDE**) is a lightweight, local-first, Neovim-native desktop IDE built on **Tauri v2 (Rust)**, **React 19**, **TypeScript**, and **CodeMirror 6**.

## Why MindForge Exists

- **Native Speed**: Rust backend + CodeMirror 6 + Web Workers keep editing, scrolling, diagnostics, and Knowledge Graph analysis fluid even in large React or Rust repositories.
- **Pure Neovim Ergonomics**: Modal editing (`NORMAL`, `INSERT`, `VISUAL`, `V-LINE`, `:COMMAND`), counts, text objects, macros, and live-reloaded `.mindforge/init.lua` configuration.
- **Local-First & Private**: Project files stay on disk. Settings, extensions, and SQLite FTS5 AI chat sessions live cleanly under `~/.mindforge/` with zero telemetry.
- **Full-Stack Ready**: Built-in LSP/Mason management, real Rust PTY terminal, native Git with SVG commit graph, multi-DB SQL workbench, Open VSX themes/icons, and an embedded AI Engineering Mentor.

## Design Principles

- **Quiet Chrome**: Subtle luminance hierarchy, compact floating popovers, and keyboard-first panels that return caret focus cleanly when closed.
- **Manual-Save Safety**: Formatting and `.editorconfig` cleanup run only on explicit `Ctrl+S` saves—never jumping the cursor while typing.
- **Modular & Lazy-Loaded**: Heavy panels (Settings, Marketplace, Graph, Terminal, Debugger, Problems) load on demand so startup stays fast.
