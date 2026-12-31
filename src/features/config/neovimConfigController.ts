/**
 * @file src/features/config/neovimConfigController.ts
 * @description Single source-of-truth controller for Neovim (`init.lua`)
 * configuration ownership and comment-out revert tracking.
 * @calledBy src/hooks/useConfigSync.ts
 * @collaborators
 *  - src/utils/luaEngine.ts (evaluateLuaConfig)
 *  - src/types.ts (AppSettings, CustomKeymap, LuaDiagnostic)
 */
import { AppSettings, CustomKeymap, LuaDiagnostic } from '../../types';
import { evaluateLuaConfig, type LuaEvalOptions } from '../../utils/luaEngine';

/**
 * Editor/Neovim options owned exclusively by `.mindforge/init.lua`.
 * Shared UI & Theme keys (`themeKind`, `customThemeId`, `accentOverrides`, `fontFamily`,
 * `fontSize`, `sidebarWidth`, `lunaline`, `databaseConnections`, etc.) persist in AppData `app_config.json`.
 */
export const NEOVIM_OWNED_KEYS: ReadonlyArray<keyof AppSettings> = [
  'showLineNumbers',
  'relativeLineNumbers',
  'wordWrap',
  'tabSize',
  'highlightActiveLine',
  'dimInactiveLines',
  'showCmdHud',
  'leaderKey',
];

export const TRACKED_LUA_BOOL_KEYS = [
  'showLineNumbers',
  'relativeLineNumbers',
  'wordWrap',
  'highlightActiveLine',
  'dimInactiveLines',
  'showCmdHud',
] as const;

export type TrackedLuaBoolKey = (typeof TRACKED_LUA_BOOL_KEYS)[number];
export type TrackedLuaBoolMap = Partial<Record<TrackedLuaBoolKey, boolean>>;

export function extractTrackedLuaBools(patch: Partial<AppSettings>): TrackedLuaBoolMap {
  const out: TrackedLuaBoolMap = {};
  for (const k of TRACKED_LUA_BOOL_KEYS) {
    if (typeof patch[k] === 'boolean') out[k] = patch[k];
  }
  return out;
}

/**
 * Evaluates `init.lua` and reverts any previously-enabled boolean `vim.opt.*` option
 * that was commented out (`-- vim.opt.number = true`) back to `false` (Neovim default).
 */
export function resolveLuaPatchWithReverts(
  luaSource: string,
  prevTracked: TrackedLuaBoolMap | null,
  luaOptions?: LuaEvalOptions
): {
  patch: Partial<AppSettings>;
  nextTracked: TrackedLuaBoolMap;
  accentPatch: Partial<AppSettings['accentOverrides']>;
  lunalinePatch: Partial<AppSettings['lunaline']>;
  keymaps: CustomKeymap[];
  keybindingOverrides: Record<string, string>;
  plugins: string[];
  diagnostics: LuaDiagnostic[];
  appliedCount: number;
} {
  const res = evaluateLuaConfig(luaSource, luaOptions);
  const patch: Partial<AppSettings> = { ...res.settingsPatch };

  if (prevTracked) {
    for (const k of TRACKED_LUA_BOOL_KEYS) {
      if (prevTracked[k] === true && res.settingsPatch[k] === undefined) {
        patch[k] = false;
      }
    }
  }

  return {
    patch,
    nextTracked: extractTrackedLuaBools(res.settingsPatch),
    accentPatch: res.accentPatch,
    lunalinePatch: res.lunalinePatch,
    keymaps: res.keymaps,
    keybindingOverrides: res.keybindingOverrides ?? {},
    plugins: res.plugins,
    diagnostics: res.diagnostics,
    appliedCount: res.appliedCount,
  };
}

/**
 * Filters an imported VS Code JSON patch so it updates Themes & shared UI
 * without overwriting `init.lua`-owned Neovim options.
 */
export function filterImportedJsonPatch(
  patch: Partial<AppSettings>
): Partial<AppSettings> {
  const filtered: Partial<AppSettings> = { ...patch };
  for (const k of NEOVIM_OWNED_KEYS) {
    delete filtered[k];
  }
  return filtered;
}
