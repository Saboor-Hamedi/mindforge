# MindForge IDE — Deep Code Quality, Performance & Weakness Audit

> **Scope:** Static audit of the repository at `A:\rust\mindforge` (commit `9fc6ba0`, v1.3.6).
> **Method:** Code-line counts exclude blank lines and comment-only lines (`//`, `/* ... */`, `<!-- ... -->`), and exclude `node_modules`, `dist`, `.git`, `src-tauri/target`, assets/images. Raw line counts are shown for reference.
> **Constraint:** This file is a report/prompt only. **No source code was changed.**

---

## 1. Executive Summary

- **25 source files are ≥ 700 code lines** (~30,500 code lines combined), led by `server.ts` (3,081), `AppContainer.tsx` (2,278), `KnowledgeGraphView.tsx` (2,254), and `MarketplaceView.tsx` (1,811). Several hooks/components exceed 1,000 lines and should be split.
- **Biggest performance risks**
  1. `server.ts`: recursive directory scan reads the **full contents** of up to 2,000 files on every workspace open (`/api/fs/read-dir`) and returns one giant JSON payload; serial `await` file I/O on the single Node event loop.
  2. `KnowledgeGraphView.tsx`: monolithic 2,254-line component running a **continuous 120 FPS triple-pass render loop** (2D canvas + WebGL + 2D label/minimap canvas) plus main-thread force simulation and graph construction over the whole workspace.
  3. `AppContainer.tsx`: 33 hook calls (14 `useState`, 19 `useEffect`) and a **duplicate 30-second active-time interval** also implemented in `useAppPersistence.ts` (double counting / duplicate state writes).
  4. `MarketplaceView.tsx`: frequent Open VSX network fetches on search/filter changes with large inline-styled lists and 159 palette references, re-rendering a 1,800-line component tree.
  5. Vite production bundle: main chunk is **1.235 MB (350 KB gzip)**, exceeding the 900 KB warning limit; ~15 dynamic-vs-static import warnings mean `React.lazy()` code-splitting is largely defeated.
- **Biggest correctness / security weaknesses**
  1. **P0:** `server.ts` binds to `0.0.0.0` (all network interfaces, no auth) and `/api/fs/write-file`, `/api/fs/mkdir`, `/api/fs/rename`, `/api/fs/delete` accept **arbitrary unrestricted filesystem paths** (no workspace-root containment check). `/api/update/launch` spawns an arbitrary path passed in the request body. `/api/update/download` downloads an arbitrary HTTPS URL into memory without size/timeout limits.
  2. **P1:** Stale-closure bug in `AppContainer.tsx` `useEffect(..., [])` reading `initLuaFile` — Lua keymaps/diagnostics are computed once at mount and never recomputed when `init.lua` loads/changes.
  3. **P1:** Hardcoded version fallbacks remain (`'1.2.5'` in `useTerminalRunner.ts:820`, `'1.2.3'` in `server.ts:2032`) despite the new `getAppVersion()` helper.
  4. **P1:** Tauri Rust commands perform synchronous blocking filesystem I/O (`fs::read_to_string`, `fs::write`, full log read+rewrite) and a blocking `curl` child process with polling in `download_update_installer`.
- **Duplication & cleanup**
  - Duplicate `stripJsonComments`, `stripExt`, `escapeRx`, `handleCopy`, picker helpers, pointer/wheel handlers, duplicated active-time heartbeat, duplicated AI request plumbing, and 591 inline `className + style` usages with palette prop drilling (129–159 palette references per file in the biggest panels).
  - Type checking is the only "lint" (`tsc --noEmit`); no ESLint/Prettier config; `noUnusedLocals`/`noUnusedParameters` disabled; only 44 tests in a single heavy integration file.

---

## 2. Files Over 700 Code Lines (Complete List)

| # | File | Code lines | Raw lines | Type | Main weakness |
|---|------|-----------:|----------:|------|---------------|
| 1 | `server.ts` | **3,081** | 3,350 | Node/Express server | Monolith: 30+ routes, tools, AI, DB, terminal, FS in one file; security gaps |
| 2 | `src/appContainer/AppContainer.tsx` | **2,278** | 2,420 | React container | 33 hooks, stale-closure effects, duplicate heartbeat, giant prop drilling |
| 3 | `src/components/KnowledgeGraphView.tsx` | **2,254** | 2,513 | Graph view | 120 FPS triple-canvas render loop, main-thread graph layout, 2.2k-line component |
| 4 | `src/components/MarketplaceView.tsx` | **1,811** | 1,902 | Marketplace UI | 20 hooks, network search logic + UI mixed, 159 palette refs, huge inline styles |
| 5 | `src/components/RightInspector.tsx` | **1,632** | 1,712 | AI Agent chat panel | Streaming chat + sessions + composer + menus in one component; 129 palette refs |
| 6 | `src/components/InteractiveTerminal.tsx` | **1,479** | 1,579 | PTY terminal UI | Session/runtime/resize/drag/menu state all in one file |
| 7 | `src/components/GitPanel.tsx` | **1,426** | 1,468 | Git source control | 13 `useState`, 0 `useEffect`, whole panel re-renders; many inline sub-views |
| 8 | `src-tauri/src/lsp.rs` | **1,209** | 1,321 | Rust LSP manager | Many `Mutex` locks, thread-per-session, manual JSON-RPC framing; needs split |
| 9 | `src-tauri/src/lib.rs` | **1,137** | 1,236 | Rust Tauri commands | Sync blocking FS I/O in commands, log file rewrite, curl download loop |
| 10 | `src/features/nvim/utils/vimEngine.ts` | **1,115** | 1,168 | Vim emulation engine | Large state machine in one module; needs motion/operator/command split |
| 11 | `src/components/EditorTabBar.tsx` | **1,103** | 1,186 | Tab bar | Tab rendering, menus, drag, wheel, context actions mixed |
| 12 | `src/appContainer/AppEditorPane.tsx` | **1,040** | 1,090 | Editor pane | Smart-intelligence wiring, splits, overlays in one file |
| 13 | `src/features/python/utils/pythonDiagnostics.ts` | **948** | 1,101 | Static analyzer | Hand-written tokenizer/parser + checker in one file |
| 14 | `src/components/ExplorerSidebar.tsx` | **947** | 1,011 | File explorer | 17 hooks; tree, search, drag, icon themes, context menus mixed |
| 15 | `src/hooks/useTerminalRunner.ts` | **891** | 961 | Terminal hook | Command execution + shell integration + hardcoded `'1.2.5'` fallback |
| 16 | `src/components/DocsHubView.tsx` | **889** | 953 | Docs/tutorials UI | Markdown loading + lesson UI mixed; duplicate `fetchLesson` |
| 17 | `src/utils/syntaxHighlighter.ts` | **874** | 992 | Tokenizer | Large language grammar tables/logic in one module |
| 18 | `src/components/setting/Setting.tsx` | **853** | 884 | Settings shell | Tab registry + nav + quick search + rendering in one component |
| 19 | `src/components/DatabaseSettingsPanel.tsx` | **851** | 897 | DB settings UI | Connection form + preview SQL + test flow in one file |
| 20 | `src/features/editor/hooks/useEditorKeydown.ts` | **847** | 923 | Editor key handler | Large key-event dispatch; should delegate to command table |
| 21 | `src/features/explorer/FileTypeIcon.tsx` | **821** | 933 | Icon mapping | Huge inline SVG/icon mapping data; should be data module / sprite |
| 22 | `src/hooks/useCommandExecutor.ts` | **806** | 811 | Command dispatcher | Giant switch of command implementations |
| 23 | `src/features/editor/hooks/useEditorIntelligence.ts` | **752** | 816 | Editor intelligence | Completion/hover/diagnostics wiring in one hook |
| 24 | `src/components/DiffHistoryPanel.tsx` | **715** | 762 | Diff/history UI | Diff rendering + tokenization + history UI combined |
| 25 | `src/utils/commands.ts` | **708** | 731 | Command catalog | Large static catalog + helpers |

**Total: 25 files, ~30,467 code lines.**

### 2.1 Just below threshold (600–699 code lines) — watchlist

| File | Code | Raw |
|------|-----:|----:|
| `src/hooks/useIdeKeybindings.ts` | 699 | 740 |
| `tests/ide.test.ts` | 688 | 854 |
| `src/utils/luaEngine.ts` | 688 | 765 |
| `src/utils/localGit.ts` | 674 | 745 |
| `src/features/tutorials/curriculumData.ts` | 666 | 723 |
| `src/features/editor/utils/completionEngine.ts` | 655 | 741 |
| `src/features/editor/utils/smartIntelligence.ts` | 652 | 757 |
| `src/features/sql/DatabaseSchemaDiagram.tsx` | 633 | 675 |
| `src/components/AppTitleBar.tsx` | 629 | 651 |
| `src/components/CodeEditor.tsx` | 619 | 660 |
| `src/features/settings/utils/settingsJsonSync.ts` | 613 | 691 |
| `src/features/marketplace/openVsxThemes.ts` | 604 | 718 |
| `src/features/editor/hooks/useCodeMirrorView.ts` | 603 | 650 |

---

## 3. Performance Hot Spots

### 3.1 `server.ts` — blocking scan, unbounded payloads, monolithic routes
- `scanDirRecursive` (around lines 880–915) reads the **entire content** of every non-binary file ≤ 256 KB while recursing, for up to 2,000 entries (`/api/fs/read-dir` passes `2000`). Consequences:
  - Opening a workspace blocks the single Node event loop with serial `fs.stat` / `fs.readFile` awaits.
  - The response payload can be hundreds of MB, causing memory spikes, JSON serialization cost, and a frozen renderer on parse.
  - **Fix:** return directory metadata only (lazy file loading), cap total bytes, stream/parallelize with `Promise.all` limit, move scanning to worker thread or Rust side.
- `/api/fs/read-file` reads files up to 512 KB fully into memory per request; no caching/ETag.
- Persistent shells map (`persistentShells`) + 5-minute pruning timer: fine, but sessions hold child processes and queues; ensure cleanup on server shutdown and cap session count.
- AI routes `POST /api/ai/stream` and `POST /api/ai` both funnel through `prepareAiRequest`, which on every request reads `brain/scale.md`, runs `searchBrainFts`, builds a system instruction over all project files. For large projects this constructs giant prompts and does synchronous FTS + file read per request; cache/limit context.
- `/api/update/download` calls `fetch()` then `arrayBuffer()` with **no size cap, no timeout, redirects followed** — memory exhaustion risk.
- `server.ts:3169` calls `void syncBrainFolderToFts(...)` fire-and-forget at startup with no error handling; repeated sync on `/api/brain/search` (line 3173) can re-index on every search.

### 3.2 `KnowledgeGraphView.tsx` — continuous GPU/CPU rendering
- Massive 3-canvas pipeline (`edgeCanvas`, `glCanvas`, `labelCanvas`) + minimap canvas inside a 2,254-line component.
- Render loop uses `requestAnimationFrame` at up to 120 FPS with an idle-skip only when completely static; pulses/animations keep it running.
- Graph construction (`useMemo` building node index, edges, symbols, imports, two-hop neighbor sets) and force simulation run on the **main thread** on every files change.
- Layout management (`computeStructuredTargets`, position init, camera fitting) sits directly in the component.
- **Fix:** move graph model + simulation into a Web Worker; throttle render to display refresh/visible tab; render labels only at high zoom; split into `useGraphModel`, `useForceSimulation`, `GraphCanvas`, `GraphToolbar`, `NodeInspector`; pause `rAF` when `document.visibilityState !== 'visible'`.

### 3.3 `AppContainer.tsx` — hook overload and duplicate timers
- 14 `useState`, 19 `useEffect` in a 2,278-line container; nearly all app state lives here, so any state change risks re-rendering huge subtrees.
- **Duplicate active-time timer:** `AppContainer.tsx:629` runs a 30s `setInterval` incrementing `activity.activeSeconds`, and `src/appContainer/useAppPersistence.ts:141` runs another 30s `setInterval` also incrementing `activeSeconds` — both are mounted, causing double counting/extra persistence writes.
- Auto-save effect (around lines 650–665) depends on `activeFile` and `savedBaselines` and calls `saveWorkspace(nodes)` after 2.5 s; `saveWorkspace` likely serializes the entire workspace, and effect re-runs when `savedBaselines`/`nodes` change.
- `localStorage.setItem('mf_boot_theme_v1', JSON.stringify(...))` runs on each palette change (acceptable, but uses sync storage).
- **Fix:** split context/state providers (workspace, settings/theme, terminal, agent), use selectors or `useSyncExternalStore`, remove the duplicate timer, debounce persistence.

### 3.4 `MarketplaceView.tsx` — search/fetch/re-render pressure
- `useEffect` refetches Open VSX (`searchOpenVsxThemes`) on every `cleanQuery`, category, sort, filter, or `refreshTick` change; debounce only 220 ms for non-empty queries (0 ms for empty), no response cache.
- `filteredLspServers`, installed/custom theme maps recomputed via `useMemo` — mostly fine, but the entire 1,811-line JSX tree (sidebar + list + detail panel) rerenders on any state change (20 hooks).
- 159 `palette.*` references and heavy inline styling produce huge reconciliation cost; batch logos into avatar component and memoize list rows (`React.memo`).
- **Fix:** extract `useOpenVsxSearch` hook with request cancellation + cache; virtualize lists if results exceed ~50; memoize rows; split Browse/Installed/Themes views.

### 3.5 `RightInspector.tsx` — streaming chat rerenders
- 1,632 lines combining agent config, sessions list, composer, mention picker, message list, markdown rendering, tool call cards.
- Streaming content is stored in component state (`streamingContent`) and updates frequently, re-rendering the entire inspector including message history.
- 129 palette references, lots of inline styles/tooltips.
- **Fix:** isolate streaming message into a memoized leaf, virtualize long histories, extract `useAgentSession`/`useAgentStream`, `MessageList`, `Composer`, `AgentConfigMenu`.

### 3.6 `GitPanel.tsx` / `InteractiveTerminal.tsx` / `ExplorerSidebar.tsx`
- `GitPanel.tsx`: 13 `useState`, no memoized subcomponents; any git state update re-renders all tabs/changes/history/stash views. Split into per-tab components + `useGitPanelState`.
- `InteractiveTerminal.tsx`: 1,479 lines with pointer resize handlers on `window` for every drag; PTY metadata maps in React state. Extract terminal session hook, resize hook, and memoized panes.
- `ExplorerSidebar.tsx`: 17 hook calls; tree building, fuzzy search, drag/drop, context menus in one component; extract tree row (`React.memo`) and virtualize large workspaces.

### 3.7 Rust backend (`src-tauri/src/lib.rs`, `lsp.rs`)
- `lib.rs` sync Tauri commands (`read_text_file`, `write_text_file`, `delete_fs_path`, `create_dir_path`, `rename_fs_path`, `read_app_config`, `read_file_history`, `append_mason_log`) do blocking FS work. In Tauri v2 sync commands run on the main thread (or must be `async`); make heavy ones `async` + `spawn_blocking` or offload to workers.
- `append_mason_log` (line ~830) reads the entire log file, appends a line, rewrites the whole file per log entry — O(n²) growth and unbounded disk usage; use `OpenOptions::append`.
- `download_update_installer` (line ~671) spawns `curl` and polls output in a blocking loop, parsing progress from stdout; no cancellation timeout on process, temp file cleanup is partial.
- `lsp.rs`: per-session reader thread + `spawn_blocking` for LSP requests; every request clones/parses full JSON; `Mutex` poisoning is ignored via `.ok()` / `if let Ok(...)` which can silently drop responses. Add request timeouts so callers don't hang forever when LSP dies.

### 3.8 Bundle / build performance
- `vite build` warns:
  - `dist/assets/index-*.js` is **1,235 kB (350 kB gzip)**, over the 900 kB chunk limit.
  - Many modules are both dynamically and statically imported (`@tauri-apps/api/*`, `lspClient.ts`, `releaseClient.ts`, `iconThemeStore.ts`, `lspRegistry.ts`) — lazy loading is canceled by eager imports elsewhere.
  - Only 7 views are `React.lazy()` in `StudioMainSurface.tsx`; `MarketplaceView`, `RightInspector`, `InteractiveTerminal`, etc. are presumably eagerly imported.
- **Fix:** configure `build.rollupOptions.output.manualChunks` for vendors (CodeMirror, xterm, React, icons), lazy-load heavy panels, remove static imports of lazily loaded modules, tree-shake icons (use specific lucide deep imports if possible).

---

## 4. Correctness & Security Weaknesses

### 4.1 P0 — Unrestricted filesystem and process access over network
- `server.ts:36` binds `HOST = '0.0.0.0'` and Express has **no authentication**.
- Path containment validation exists only in `/api/fs/read-file` and `/api/fs/raw`. Missing from:
  - `POST /api/fs/write-file` (line ~1077) — arbitrary file write.
  - `POST /api/fs/mkdir` (~1093) — arbitrary directory creation.
  - `POST /api/fs/rename` (~1107) — arbitrary move/rename.
  - `POST /api/fs/delete` (~1123) — recursive `fs.rm(targetPath, { recursive: true, force: true })` on any path.
- `POST /api/terminal/complete` (~1683) reads arbitrary directories from client-supplied `cwd`/`partial` (info disclosure when exposed on LAN).
- `POST /api/update/launch` (~2173) runs `spawn('cmd', ['/C', 'start', '', installerPath])` / `open` / `xdg-open` on any path from the request body (after `fs.access` only).
- `POST /api/fs/read-dir` creates directories (`fs.mkdir(rootPath, { recursive: true })`) implicitly and scans any root path supplied.
- **Fix:** bind `127.0.0.1` by default, add a shared-secret/origin check for web-dev endpoints, and enforce a single `resolveInsideRoot(root, path)` helper on every FS route. Restrict installer launch to files inside `~/.mindforge/updates` with expected extension/signature checks. Cap request sizes and add timeouts.

### 4.2 P1 — Frontend correctness
- **Stale closure bug:** `src/appContainer/AppContainer.tsx` lines ~624–630:
  ```ts
  useEffect(() => {
    if (!initLuaFile) return;
    const res = evaluateLuaConfig(initLuaFile.content);
    setCustomKeymaps(res.keymaps);
    setLuaDiagnostics(res.diagnostics);
  }, []);
  ```
  Empty dependency array means this runs only on mount; if `init.lua` is not present yet or edited later, Lua keymaps/diagnostics go stale. Depend on `initLuaFile?.content` (or path + content) and handle removal.
- **Duplicate heartbeat** between `AppContainer.tsx:629` and `useAppPersistence.ts:141` (see §3.3) — likely double-counts `activeSeconds`.
- **Hardcoded version fallbacks:**
  - `src/hooks/useTerminalRunner.ts:820` — `data.version ?? '1.2.5'`.
  - `server.ts:2032` — `pkg.version ?? manifest.version ?? '1.2.3'`.
  - Replace with `getAppVersion()` / manifest-only fallback or fail explicitly.
- `src/appContainer/AppModalsLayer.tsx` previously had `void Suspense` etc.; check dead imports/variables (`void` statements hide unused symbols).
- `src/components/MarketplaceView.tsx`: logo `useEffect(() => setFailed(false), [url])` causes extra render per image URL change; minor.
- `useTerminalRunner.ts` / terminal sessions: verify cleanup of listeners/processes on unmount.
- `Tab`/panel persistence (`useAppPersistence.ts`) effect dependencies are coarse (`[activity]` etc. saves whole payload on every activity update every 30 s; fine but consider debouncing).

### 4.3 P1 — Rust / Tauri
- Sync commands blocking as noted in §3.7.
- `lsp.rs` swallows mutex errors (`.ok()`), lacks request timeout; a dead server can leave pending map entries and hanging `recv` calls; ensure stale pending entries are drained on timeout/kill.
- Shell command execution (`run_shell_command` with `Command::new("sh").arg("-c")` / `cmd /C`) and `run_git_command` pass user-supplied strings — ensure callers only pass trusted workspace commands; document trust boundary.
- `lib.rs` `read_file_history` / `read_app_config` return raw JSON strings; large config parse happens in JS on every read — acceptable, but avoid rewriting whole config on every small change.
- `mason_install_server` writes `ignore-scripts=true` config and runs `npm` — verify timeout/network failure cleanup.

### 4.4 Testing & tooling gaps
- `npm run lint` is only `tsc --noEmit`; no ESLint, no React hooks lint (which would have caught the stale closure), no Prettier.
- `tsconfig.json`: `noUnusedLocals: false`, `noUnusedParameters: false`.
- Only 44 tests, all in `tests/ide.test.ts` (688 code lines), mostly integration tests spawning Python/SQL/git; no unit tests for `server.ts` routes, React components, updater/client, or Rust (`cargo test` not in scripts).
- Zero `any` and zero `@ts-ignore`/`@ts-expect-error` in `src` (good), but 3 `eslint-disable` comments and 10 `TODO`/`FIXME`/`HACK` markers.
- Vite dev server config sets `hmr: false` in middleware mode, slowing dev feedback.

---

## 5. Duplicate & Redundant Code

| Pattern | Locations | Recommendation |
|---|---|---|
| `stripJsonComments` | `src/features/settings/utils/settingsJsonSync.ts:39`, `src/features/marketplace/openVsxThemes.ts:18` (and `src/utils/vscodeImport.ts` re-exports first) | Extract to `src/utils/jsonc.ts` and import everywhere |
| `stripExt` | `src/utils/workspace.ts:313`, `src/components/KnowledgeGraphView.tsx:118` | Export from `src/utils/path.ts` |
| `escapeRx` | `src/features/explorer/explorerSearch.tsx`, `src/utils/symbolNav.ts` | Shared `escapeRegExp` util |
| `fetchLesson` | `src/components/DocsHubView.tsx`, `src/features/tutorials/TutorialsHubTab.tsx` | Extract `useLesson` / API client |
| `handleCopy` | `DocsHubView`, `SqlRowInspectorModal`, `TerminalOutputEntry`, `CurriculumLessonView` | Single `copyToClipboard` helper with toast |
| Theme picker helpers (`commitItem`, `revertAndBack`, `revertAndClose`) | `ThemePickerPalette.tsx` + `IconThemePickerPalette.tsx` | Shared base component/hook |
| Pointer/wheel graph handlers (`handlePointerMove/Up/Wheel`) | `KnowledgeGraphView.tsx`, `features/sql/DatabaseSchemaDiagram.tsx` | Shared pan/zoom gesture hook |
| 30-second active-time heartbeat | `AppContainer.tsx:629`, `useAppPersistence.ts:141` | Keep a single timer in persistence hook |
| Hardcoded version fallbacks | `server.ts:2032` (`1.2.3`), `useTerminalRunner.ts:820` (`1.2.5`), `getAppVersion()` | Single source from `package.json`/`appVersion.ts` |
| Small helpers (`clamp`, `alias`, `cleanup`, `data`) | multiple files (`openVsxThemes` + `pythonRuntimeHelpers`; `completionSymbols` + `pythonDiagnostics`; etc.) | Consolidate in shared `utils` |
| Palette/theme styling + prop drilling | 591 `className="..." style={{...}}` usages; `MarketplaceView` has 159 `palette.*`, `GitPanel` 144, `RightInspector` 129, `KnowledgeGraphView` 65 | Introduce CSS variables / theme context / shared style tokens instead of passing `palette` and building inline styles everywhere |
| Repeated root-containment checks | `/api/fs/read-file`, `/api/fs/raw`, `/api/terminal/complete`, etc. | One `resolveSafePath()` server util (and apply it consistently) |
| Repeated AI request setup | `/api/ai/stream` and `/api/ai` share `prepareAiRequest`, but tool-loop/stream logic is long inline code | Extract `runAgentStream()` / `runAgentOnce()` service |
| Repeated DB dialect connect logic | `POST /api/db/test` (long dialect switch) and `POST /api/db/query` | Extract `withConnection(conn, fn)` adapter module |
| Hardcoded home paths & JSON persistence | `getAppConfigJsonPath`, `getAppDataJsonPath`, history path, etc. | Single `store.ts` abstraction with atomic writes + backups |

---

## 6. Prioritized Remediation Roadmap

### P0 — Secure & stabilize (do first)
1. Bind Express to `127.0.0.1` (opt-in env `HOST=0.0.0.0` with warning) and add a single path-containment validator used by **all** `/api/fs/*`, `/api/update/launch`, `/api/terminal/complete` routes.
2. Cap `/api/update/download` size and add timeout; validate URL host allowlist (GitHub releases) and redirect targets.
3. Restrict `/api/update/launch` to downloaded installers inside `~/.mindforge/updates` with a known allowlist of filenames/extensions.
4. Fix the stale-closure `useEffect` in `AppContainer.tsx` and remove duplicate active-time timer.
5. Make Rust sync FS commands `async`/`spawn_blocking`; replace rewrite-the-whole-log with append; add timeouts to LSP pending requests.

### P1 — Major performance wins
1. Rework `/api/fs/read-dir` to return metadata only (no file content), add lazy per-file fetch; add workspace scan cache.
2. Split `KnowledgeGraphView` into worker-backed graph model/simulation + render components; pause rendering when hidden and when graph is static; reduce canvas passes.
3. Split `AppContainer` into focused providers/hooks; memoize heavy children; coalesce persistence writes.
4. `MarketplaceView`: extract VSX search hook with cache and cancellation; memoize/virtualize list rows; stop fetching when panel hidden.
5. `RightInspector`: isolate streaming bubble; virtualize message list; memoize message items.
6. Fix Vite chunking (`manualChunks` for CM6/xterm/icons/React) and remove dynamic/static import overlap; lazy-load heavy panels.

### P2 — Code quality & decomposition
1. Break `server.ts` into route modules (`fsRoutes.ts`, `terminalRoutes.ts`, `pythonRoutes.ts`, `aiRoutes.ts`, `dbRoutes.ts`, `updateRoutes.ts`, `lspRoutes.ts`) + shared `pathSafety.ts`, `jsonStore.ts`, `processUtils.ts`.
2. Split oversized components/hooks (>700 lines) along the boundaries listed in §2 (extract subcomponents + hooks per feature folder).
3. Deduplicate §5 items and consolidate theme styling (CSS variables/theme context; remove `palette` prop drilling and inline style objects).
4. Introduce ESLint (`react-hooks/exhaustive-deps` at minimum) + Prettier; enable `noUnusedLocals`/`noUnusedParameters` incrementally; remove `void` dead-code workarounds.
5. Add unit tests for server utils/routes (supertest or direct handler tests), version helper, release client, and key hooks; add `cargo test` to CI; consider splitting `tests/ide.test.ts`.
6. Replace hardcoded fallbacks (`1.2.3`, `1.2.5`) with `getAppVersion()`/manifest single source.

---

## 7. Verification Checklist for the Implementation Task

- [ ] `npm run lint` (`tsc --noEmit`) passes with stricter unused checks enabled where feasible.
- [ ] `npm test` passes (existing 44 tests) + new unit tests for path safety, version helper, duplicate-logic utilities.
- [ ] `npm run build` succeeds with no chunk > 900 KB warning; verify code-splitting warnings resolved.
- [ ] Manual smoke: web server only reachable on loopback; `/api/fs/*` rejects paths outside workspace root; `/api/update/launch` rejects arbitrary paths.
- [ ] Graph view FPS/memory improved and pauses when tab hidden; workspace scan payload size measured before/after.
- [ ] No duplicate 30s active-time increment; Lua config changes re-evaluate keymaps/diagnostics.
- [ ] All version displays derive from `package.json` (`v1.3.6` → future releases).
