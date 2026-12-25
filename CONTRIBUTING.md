# Contributing to MindForge IDE

Thank you for contributing to MindForge! We want to keep MindForge **fast, clean, minimal, and rock-solid** for Python, SQL, and Neovim developers.

## Getting Started

1. **Fork** the repository and create a branch from `main`:
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. **Install dependencies**:
   ```bash
   npm install
   ```
3. **Run the dev environment**:
   ```bash
   npm run dev
   ```
4. **Verify before opening a PR**:
   ```bash
   npm run lint   # TypeScript type-check (tsc --noEmit)
   npm run build  # Production Vite build
   npm test       # Unit tests
   ```

## Design Principles

- **Zero bloat**: Favor focused features for Python, SQL (PostgreSQL, MariaDB, MySQL, SQLite), and Neovim over generic IDE clutter.
- **Keep modules small**: Aim to keep new and refactored components/hooks under **700 lines** inside `src/features/<domain>/` or `src/hooks/`.
- **Fast startup**: Avoid synchronous heavy work or duplicate `localStorage` parsing on initial mount.
- **Neovim parity**: Keep motions, text objects, and `.mindforge/init.lua` options faithful to Neovim.
- **Never hide errors**: Surface runtime errors cleanly through the header error bell dropdown rather than silent swallows or blocking modals.

## Pull Request Guidelines

- Keep PRs focused on a single feature or fix.
- Include screenshots or short GIFs for UI changes.
- Explain **what** changed and **why**, plus how you tested it.
- Follow existing TypeScript and Tailwind conventions.

## Reporting Bugs & Requesting Features

Use the GitHub issue templates inside `.github/ISSUE_TEMPLATE/` and include:
- OS & runtime (Tauri desktop vs browser dev server)
- Steps to reproduce
- Relevant error text from the header error bell (you can copy it with one click)
