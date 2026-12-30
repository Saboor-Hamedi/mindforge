# Contributing to MindForge IDE

Thank you for contributing to MindForge! We keep MindForge **fast, clean, minimal, and rock-solid** for Python, SQL, Git, and Neovim developers across Windows, macOS, and Linux.

## Getting Started

1. **Fork** the repository and create a feature branch:
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. **Install dependencies**:
   ```bash
   npm install
   ```
3. **Run in development**:
   ```bash
   npm run dev      # Native Tauri desktop app
   npm run dev:web  # Web dev server
   ```
4. **Verify before opening a PR**:
   ```bash
   npm run lint         # TypeScript type-check (tsc --noEmit)
   npm test             # Unit & regression tests (tsx --test tests/*.test.ts)
   npm run build        # Production Vite build
   npm run check:lines  # Check file size guidelines
   ```

## Design Principles

- **Zero bloat & instant feel**: Never run heavy synchronous work (full diffs, full workspace filtering, or JSON serialization) on the keystroke hot path. Use `useDeferredValue`, lazy loading, and windowed/infinite scrolling for large repositories.
- **Cross-platform parity**: Define shortcuts using canonical `ctrl+` notation (automatically mapped to `Ctrl` on Windows/Linux and `Cmd` on macOS) and keep every IDE shortcut customizable in both **Settings → Shortcuts** and `.mindforge/init.lua`.
- **Single source of truth**:
  - Default theme is **Tokyo Night** (`src/data/themes.ts`).
  - Default shortcuts live in `src/features/settings/utils/settingsKeybindings.ts` and feed **Settings**, `init.lua`, and **Settings → Default init.lua**.
  - Shared menus and popovers use `DropdownContainer` and `MenuContainer` (`src/components/ui/`).
  - View loading fallbacks use `GlobalViewLoader`.
- **Keep the Agent Brain in sync**: When adding or changing core IDE behaviors, update `brain/ide-architecture.md` (bundled via `src/data/brainDocs.ts`).
- **Keep modules focused**: Place domain logic in `src/features/<domain>/` or `src/hooks/` and keep new/refactored files clean and modular.
- **Never hide errors**: Surface runtime errors cleanly through the header error bell dropdown rather than silent swallows or blocking modals.

## App Icons

To update the app icon, replace `assets/icon.png` and run:

```bash
npm run make:icons
```

Then rebuild Tauri (`npm run tauri:dev` or `npm run tauri:build`) so the new `.ico` / `.icns` is embedded in the desktop executable.

## Pull Request Guidelines

- Keep PRs focused on a single feature or fix.
- Include screenshots or short GIFs for UI changes.
- Explain **what** changed, **why**, and how you verified it (`npm run lint`, `npm test`, `npm run build`).
- Add regression tests in `tests/` for new parsers, keybinding rules, or core state logic.

## Reporting Bugs & Requesting Features

Use the GitHub issue templates inside `.github/ISSUE_TEMPLATE/` and include:
- OS & runtime (Tauri desktop vs browser dev server)
- Steps to reproduce
- Relevant error text from the header error bell (one-click copyable)
