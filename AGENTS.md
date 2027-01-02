---
description: Core engineering, performance, modularity, and UX rules for MindForge IDE.
---

# MindForge Engineering Standards

1. **Performance First, UI Second**
   - Always optimize for speed, low memory allocation, and instant responsiveness before visual polish.
   - Avoid O(N²) loops, redundant re-renders, and blocking main-thread work on large files or repositories.
   - Prefer typed arrays, caches, lazy loading, and Web Workers for heavy computation.

2. **Zero Bloat & Strictly DRY**
   - Reuse existing helpers, components, and patterns instead of duplicating logic or adding unnecessary dependencies/wrappers.
   - Keep views focused and isolated by domain (e.g., Agent Brain Docs separate from Official Language/Tool Docs).

3. **Modular Files (≤ 700 Non-Comment Lines) with Clear Comments**
   - Keep source files under 700 lines of code (excluding comments).
   - Always preserve clear, meaningful file headers and inline comments explaining non-obvious logic across all files.
   - Split growing features into well-named, single-responsibility modules inside cohesive feature folders.

4. **VS Code-Grade Keyboard & Tab Ergonomics**
   - Views opened as tabs (e.g., Knowledge Graph) behave like real tabs and must not close on `Escape`.
   - Searchable lists, docs, commands, and keymaps must support immediate `ArrowUp` / `ArrowDown` / `Enter` / `Escape` navigation right on open.
   - Support VS Code-compatible workflows (live disk updates, JSONC diagnostics, and direct VS Code settings/keybindings import).

5. **System Identity: Universal Neovim + VS Code Hybrid IDE**
   - Treat MindForge as an advanced, language-agnostic IDE supporting all languages, extensions/plugins, and live configuration via both Neovim (`init.lua`, `require()`, Vim motions, Ex commands) and VS Code workflows (`settings.json`, `keybindings.json`, JSONC diagnostics, direct import).
   - Register every new `:command` across `useCommandExecutor.ts`, `COMMAND_CATALOG` (`src/utils/commands.ts`), and `EXTRA_COMMANDS` (`src/features/commandPalette/paletteItems.ts`) with valid `CommandDoc['category']` values (`Files`, `Tools`, `Neovim & Lua`, `Appearance`, `Views`).
   - Every Vim write command (`:w`, `:wq`, `:x`, `:wa`, `:wqa`, `:xa`) must persist real workspace files via `fsWriteTextFile` and update `savedBaselines`; `:wq` / `:x` closes only the active tab, while `:wa` / `:wqa` / `:xa` operate on all open workspace files.

6. **Scalable Indexing & Silent Mentor Knowledge Base**
   - Design all workspace and documentation indexing (`brain/` / FTS5 / Web Workers) to scale smoothly to **thousands of files** with incremental updates, caching, and zero main-thread blocking.
   - The `brain/` docs power the AI Mentor's understanding of MindForge configuration, shortcuts, plugins, and workflows. The Mentor retrieves from them **silently** and explains how to configure/use the app directly — **never** mentioning "the brain", `brain/`, or internal documentation filenames/paths to the user.
   - Keep UI restrained and crisp: avoid duplicate status badges on the same row and cap Release Notes sidebars to the latest 10 releases.

7. **Canonical UI Primitives (No AI-Slop UI) & Clean Panel Anatomy**
   - Always reuse MindForge's existing shared UI primitives (`MenuContainer`, `DropdownContainer`, `WorkbenchSplitView`, `AppTitleBar`, `LunaLine`, `ScreenLoader`) instead of inventing ad-hoc menus, custom popovers, redundant `⋯` buttons, or glowing decorative clutter.
   - Use `MenuEntry` contracts strictly (`id`, `kind: 'label' | 'separator'`, `checked`, `icon`, `onSelect`) so every menu gets uniform styling and keyboard navigation automatically.
   - Separate complex panels into cohesive `Header`, main body, and `Footer` modules (e.g., `ExplorerHeader`, `ExplorerFooter`, and main `Explorer`), keeping each file clean and focused.
