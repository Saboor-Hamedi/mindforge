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
