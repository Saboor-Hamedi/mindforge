# MindForge IDE — VS Code-Grade Storage Architecture Plan

Goal: Keep `~/.mindforge/appData/app_config.json` tiny (<16 KB), fast, and free of derived caches, unbounded histories, or orphaned window keys.

## Target `~/.mindforge/` Layout

```text
~/.mindforge/
├── init.lua                        # Real Neovim config file (not inside JSON)
├── settings.json                   # Tiny user preferences only (~2–8 KB)
├── keybindings.json                # User keybinding overrides
├── extensions/
│   ├── extensions.json             # Small registry (id, version, enabled)
│   └── <publisher>.<name>-<ver>/   # One folder per Open VSX theme/extension
├── lsp/                            # Mason per-server folders (already clean)
│   ├── mason.log
│   └── <server-id>/
├── workspaceStorage/
│   └── <workspace-hash>/
│       └── state.json              # Open tabs, cursors, expanded tree, split pane
├── data/
│   ├── mindforge.db                # SQLite (WAL): AI chats, activity, search index
│   └── history/                    # Per-file snapshots
└── cache/                          # Safe-to-delete derived indexes
```

## Phases

### Phase 1 — App Config Hygiene & Hard Size Guard
- [x] Stop persisting derived `mindforge_appdata_index_v1` inside `app_config.json` (recompute on startup / keep in memory).
- [x] Prune bloated legacy keys (`mindforge_ide_workspace_v3*`, `mf_file_history*`, `mf_local_git_state_v1`, `mindforge_appdata_index_v1`).
- [x] Prune orphaned `__win_*` scoped session/tab/AI keys on startup so `app_config.json` cannot accumulate keys indefinitely.
- [x] Add a hard per-key size guard (`MAX_CONFIG_KEY_BYTES = 64 * 1024`) in `appConfigStore.ts` so no single key can ever silently bloat `app_config.json` again.

### Phase 2 — Per-Workspace Storage (`workspaceStorage/<hash>/state.json`)
- [x] Add native async Tauri commands `read_workspace_state` / `write_workspace_state` in `src-tauri/src/lib.rs` storing tiny JSON files at `~/.mindforge/workspaceStorage/<hash>/state.json`.
- [x] Add `src/utils/workspaceStorage.ts` helper with deterministic `hashWorkspaceRoot`.
- [x] Mirror `saveWorkspaceSessionTabs` to per-workspace storage (with fallback compatibility in web mode).

### Phase 3 — Per-Extension Folders (`extensions/<id>/` + `extensions.json`)
- [x] Add native Tauri commands `read_extensions_manifest`, `write_extensions_manifest`, and `remove_extension_dir` under `~/.mindforge/extensions/`.
- [ ] Wire Open VSX extension/theme install & uninstall to write isolated per-extension folders and `extensions.json`.

### Phase 4 — Standalone `init.lua` & SQLite Migration for Chats / Activity
- [x] Add native Tauri commands `read_user_init_lua` / `write_user_init_lua` targeting `~/.mindforge/init.lua`.
- [x] Mirror `saveWorkspace` `init.lua` updates to `~/.mindforge/init.lua`.
- [ ] Migrate `mindforge_ide_ai_messages_v2*` and `mindforge_ide_activity_v2` into `mindforge_agent.db` (SQLite WAL).
