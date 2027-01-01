# Features & Capabilities (`features.md`)

This document describes the real, implemented features of MindForge IDE as of the current codebase.

---

## Live Universal Diagnostics & Problems Panel

MindForge provides instant, zero-dependency, VS Code-style wavy underlines (`textDecorationThickness: 1.5px`) while typing across languages:
- **JSON & `package.json`**: Missing commas, trailing commas, missing colons, unquoted keys, duplicate keys, invalid strings, typoed fields (e.g. `"dependecies"`, `"script"`), and non-string script/dependency values.
- **JSONC**: Allows comments in `tsconfig.json`, `jsconfig.json`, `.vscode/*.json`, and `*.jsonc`.
- **Lua & `init.lua`**: Unclosed blocks (`function`/`if`/`for`/`while`/`repeat`), mismatched delimiters, `===`/`!=` errors, namespace typos (`vim.op`, `minforge`, `vm`), unknown `mindforge.*` methods, and live config validation.
- **JS / TS / JSX / TSX**: Unbalanced delimiters, unterminated strings/template literals, keyword typos (`funtion`, `retrun`, `cosnt`, `improt`, `exprot`), `console.lg`, `documnet`, and uninitialized `const`.
- **CSS / SCSS, HTML, YAML, TOML, Python, SQL**: Balanced delimiters/tags, missing CSS semicolons, YAML tabs/missing space after `:`, TOML headers, always-on Python static analysis, and SQL dialect validation.
- **Workspace Problems Panel**: Open via Command Palette (`View: Problems`) or the **Problems** button in the footer (`LunaLine`). Aggregates diagnostics across project files with **All / Errors / Warnings** filters, live search, and one-click jump to `file:line:col`.

---

## One-Click Quick Fixes (`Ctrl + .`)

Press **`Ctrl + .`** on any diagnostic line to open the Quick Fix popover:
- **Python**: Auto-import missing stdlib/workspace symbols (`F821`), remove unused imports (`F401`), replace `== None` / `!= None` (`E711`), fix bare `except:` (`E722`), or remove all unused imports at once.
- **JSON / `package.json`**: Insert missing comma, remove trailing comma, quote unquoted key, insert missing colon, or rename typoed fields (`dependecies` → `dependencies`, `script` → `scripts`).
- **Lua / `init.lua`**: Fix `vim.op` → `vim.opt`, `minforge` → `mindforge`, `vm` → `vim`, `===` → `==`, `!=` → `~=`.
- **JS / TS**: Fix misspelled keywords (`funtion`, `retrun`, `cosnt`, etc.), `console.lg` → `console.log`, `documnet` → `document`.
- **CSS**: Insert missing trailing semicolon (`;`).

---

## CodeMirror 6 Editor Polish

- **Inline Git / Baseline Diff Gutter**: Crisp green (added), amber (modified), and rose (deleted) gutter bars compare the live buffer against the saved baseline.
- **Bracket Pair Colorization**: Viewport-only colorization for nested `()`, `{}`, and `[]`, skipping strings and comments.
- **Sticky Scroll**: Displays up to 3 enclosing function/class/block headers pinned at the top while scrolling; click any row to jump directly to its line.
- **Merge Conflict CodeLens**: Detects Git conflict markers (standard & diff3) with inline **`Accept Current | Accept Incoming | Accept Both`** actions and `1/N` conflict count badge.
- **Large-File Performance Guard**: Automatically disables heavy markup/indent/dim decorators on large files (>5k lines / 300KB) and pauses live diagnostics/conflict lenses on huge files (>25k lines / 2MB).
- **`.editorconfig` & Manual-Save Hygiene**: Reads `.editorconfig` and `.vscode/settings.json` for per-file indentation. Trimming trailing whitespace, adding final newlines, and safe JSON formatting run **strictly on manual save (`Ctrl+S`)** — never during background auto-save — so the caret never jumps while typing.
- **Code Folding & Twilight**: Gutter chevrons, `Ctrl+Shift+[` / `]`, `Ctrl+Alt+[` / `]`, Vim `za`/`zc`/`zo`/`zM`/`zR`, and `Alt+T` Twilight inactive-line dimming.

---

## Search, Navigation & Project Tasks

- **Global Search & Replace (`Ctrl + Shift + F`)**: Match case (`Aa`), whole word (`ab`), regex (`.*`) with `$1` capture group replacement, **Include** and **Exclude** globs (e.g. `*.ts, src/**` and `*.test.ts, dist/**`), grouped file results, single-file replace, and Replace All.
- **Command Palette (`Ctrl + P` / `Ctrl + Shift + P`)**: Fuzzy file search, commands, **Tasks: Run Task** (detects npm, Cargo, Python, Go, Make, and `.mindforge/tasks.json` scripts), **Go to Symbol in Workspace**, **Go to Symbol in File (`Ctrl+Shift+O`)**, **View: Problems**, **Color Theme**, and **File Icon Theme**.
- **Explorer Polish**: `.gitignore` entries are automatically dimmed alongside manual exclude patterns. Changed files display subtle tonal Git status letters (`M`, `A`, `D`, `U`) with a propagated dirty indicator dot on parent folders. Right-click files/folders for inline create, rename, duplicate, move, exclude, or delete.
- **Welcome Screen**: Clean, centered actions in order: **New File**, **Open Project**, **New Query**, **Connect Database**.

---

## Dynamic Keybindings & VS Code Import

Open **Settings (`Ctrl + ,`) → Shortcuts (`Ctrl + ?`)** to rebind any IDE command with conflict detection, single-action reset, full reset, or **import your VS Code `keybindings.json`**. Keymaps and options can also be configured in `.mindforge/init.lua` and `.mindforge/settings.json`.
- **`Alt + M`** cycles between terminal sessions (`Alt + Shift + M` is unbound by default).
- **`Ctrl + .`** triggers Quick Fixes.
- **`Ctrl + Shift + Z`** (or **`:zen`**) toggles Zen Mode.

---

## AI Engineering Mentor, SQL & Extensions

- **AI Mentor (`Ctrl + Shift + B`)**: Context-aware coding assistant with SQLite FTS5 indexing over `/brain/*.md`, live markdown rendering during and after streaming, and zero skill-level clutter in the header.
- **Explain / Edit Modes & Model Quick-Switch**: Toggle between **Explain** (concise teaching/walkthroughs) and **Edit** (ready-to-apply `suggest-edit` diff patches) and swap providers/models directly from the bottom of the composer.
- **Inline Diff Cards, Diff Preview Modal & Durable Checkpoints**: Every `suggest-edit` card shows unified `+ / −` diff stats, **Diff** (opens a full-width line-numbered diff preview modal), **Apply**, and durable **Undo** checkpoints that survive reloads. Multi-patch responses include an **Apply all / Revert turn** bar.
- **Automatic Post-Apply Verification**: Applying a patch immediately re-runs live diagnostics on the file to show resolved errors (`N errors fixed`), `Verified clean`, or newly introduced issues with one-click **Fix with Mentor**.
- **Active Context Attach Bar**: Toggle attaching the **Active file**, highlighted editor **Selection** (`Lx–Ly`), workspace **Problems** diagnostics count, and ANSI-stripped **Terminal** output (with exit code highlighting) directly from the composer, plus `@file` mentions.
- **`/slash` Commands & Turn Actions**: Type `/fix`, `/explain`, `/test`, `/review`, `/diff`, or `/clear` in the composer. Hover past turns to **Edit & Resend**, **Retry / Regenerate**, **Fork** into a new session, or **Copy**.
- **SQL & Multi-Database Support**: Query PostgreSQL, MySQL, MariaDB, and SQLite with dialect switching in the footer.
- **Extensions & Open VSX Marketplace (`Ctrl + Shift + X`)**: Browse, filter, install, enable/disable, and uninstall themes, icon themes, LSP servers, and plugins.
- **Integrated Terminal (`Ctrl + J`)**: Persistent inline xterm.js sessions (native Rust PTY on desktop, xterm.js in web mode), anchored profile dropdown (`+ ▾`), split panes, in-terminal find (`Ctrl+F`), and clickable `file:line` links.

---

## Knowledge Graph, Exclusions & Configuration Studio

- **Knowledge Graph & Floating Inspector (`Ctrl + G`)**: Interactive canvas visualizing imports, symbol references, SQL tables, and `[[wikilinks]]`. Clicking a node opens that file right next to the Graph tab while keeping you in the graph, and **Graph + Live Code Split** lets you inspect and edit code beside the live graph. The floating right-side inspector overlays cleanly without pushing or reflowing the canvas.
- **`.gitignore` Auto-Sync & Quick Exclusions**: **Settings → Exclusions** automatically merges patterns from your workspace `.gitignore` files (toggleable via **Respect `.gitignore`**) into Explorer dimming, Global Search, AI Mentor context, and Knowledge Graph filtering. You can also exclude any folder or file directly from the Graph sidebar.
- **Unified Drag-to-Reorder Tabs**: File tabs and view tabs (Knowledge Graph, Settings, Extensions, Docs Hub) live in one unified tab strip with smooth drag-to-reorder.
- **Visual LSP & Mason Manager (`Settings → LSP & Mason`)**: One-click stack packs for React/TS, Python, Rust, and Lua, live server install/uninstall/restart, inline `:checkhealth`, and `:MasonLog` viewer (see `lsp-mason.md`).
- **`init.lua` Studio (`Settings → init.lua Studio`)**: Apply curated `.mindforge/init.lua` recipes in one click or search the full read-only reference (see `init-lua-guide.md`).

---

## Large React & Rust Repository Performance

- **Virtualized Explorer Tree & Smart Auto-Expand**: Workspaces with hundreds of folders or thousands of files automatically keep deep subtrees collapsed until needed and virtualize visible Explorer rows so scrolling stays fluid at 60–120fps.
- **Off-Main-Thread Graph & Diagnostics**: Heavy Knowledge Graph topology extraction and multi-file diagnostics offload to a dedicated Web Worker so typing never stutters.
- **Lazy-Loaded IDE Surfaces**: Heavy panels (Settings, Extensions Marketplace, Knowledge Graph, Interactive Terminal, Right Inspector, Python Debugger, Problems Panel, and Command Palette) load on demand via `React.lazy` to keep initial startup fast.
- **Heavy Build Directory Skipping**: Disk scanners automatically skip `node_modules`, `target`, `dist`, `.next`, `.turbo`, `.vite`, `coverage`, and cache folders so large monorepos open cleanly.

