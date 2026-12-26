/**
 * @file src/features/config/modeConfigController.ts
 * @description Single source-of-truth controller for Hybrid (`settings.json`) vs
 * Neovim (`init.lua`) configuration ownership and atomic mode switching.
 * Ensures zero silent overrides, zero flicker on mode switch, and shared Theme/UI
 * persistence in `settings.json` across both modes.
 * @calledBy src/hooks/useConfigSync.ts
 * @collaborators
 *  - src/utils/luaEngine.ts (evaluateLuaConfig)
 *  - src/utils/vscodeImport.ts (importVsCodeSettingsJson)
 *  - src/types.ts (AppSettings, CustomKeymap, EditorInputMode, LuaDiagnostic)
 */
import { AppSettings, CustomKeymap, EditorInputMode, LuaDiagnostic } from '../../types';
import { evaluateLuaConfig } from '../../utils/luaEngine';
import { importVsCodeSettingsJson } from '../../utils/vscodeImport';

/**
 * Editor/Neovim options owned exclusively by `.mindforge/init.lua` while in Neovim (`vim`) mode.
 * Shared UI & Theme keys (`themeKind`, `customThemeId`, `accentOverrides`, `fontFamily`,
 * `fontSize`, `sidebarWidth`, `lunaline`, `databaseConnections`, etc.) remain in `settings.json`.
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
  prevTracked: TrackedLuaBoolMap | null
): {
  patch: Partial<AppSettings>;
  nextTracked: TrackedLuaBoolMap;
  accentPatch: Partial<AppSettings['accentOverrides']>;
  lunalinePatch: Partial<AppSettings['lunaline']>;
  keymaps: CustomKeymap[];
  plugins: string[];
  diagnostics: LuaDiagnostic[];
  appliedCount: number;
} {
  const res = evaluateLuaConfig(luaSource);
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
    plugins: res.plugins,
    diagnostics: res.diagnostics,
    appliedCount: res.appliedCount,
  };
}

/**
 * Filters a parsed `settings.json` patch so that while Neovim (`vim`) mode is active,
 * `settings.json` updates Themes & shared UI without overwriting `init.lua`-owned options.
 */
export function filterSettingsJsonPatchForMode(
  patch: Partial<AppSettings>,
  targetMode: EditorInputMode
): Partial<AppSettings> {
  if (targetMode !== 'vim') return patch;
  const filtered: Partial<AppSettings> = { ...patch };
  for (const k of NEOVIM_OWNED_KEYS) {
    delete filtered[k];
  }
  return filtered;
}

/**
 * Layout, panel geometry, and theme keys that stay locked to the user's live session
 * when switching between Hybrid and Neovim modes so neither the sidebar nor the active
 * theme changes — only the editor mode & behavior update.
 */
const PRESERVED_LAYOUT_ON_MODE_SWITCH: ReadonlyArray<keyof AppSettings> = [
  'sidebarWidth',
  'sidebarOpen',
  'zenMode',
  'showTitlebar',
  'themeKind',
  'customThemeId',
  'accentOverrides',
];

function stripLayoutKeys(patch: Partial<AppSettings>): Partial<AppSettings> {
  const out: Partial<AppSettings> = { ...patch };
  for (const k of PRESERVED_LAYOUT_ON_MODE_SWITCH) {
    delete out[k];
  }
  return out;
}

/**
 * Atomically resolves all settings, keymaps, and diagnostics when switching between
 * Hybrid (`settings.json`) and Neovim (`init.lua`) modes.
 */
export function resolveModeSwitch(args: {
  nextMode: EditorInputMode;
  currentSettings: AppSettings;
  initLuaContent?: string | null;
  settingsJsonContent?: string | null;
}): {
  settingsPatch: Partial<AppSettings>;
  accentPatch?: Partial<AppSettings['accentOverrides']>;
  lunalinePatch?: Partial<AppSettings['lunaline']>;
  keymaps?: CustomKeymap[];
  diagnostics?: LuaDiagnostic[];
  nextTrackedBools?: TrackedLuaBoolMap;
  toastMessage: string;
} {
  const { nextMode, currentSettings, initLuaContent, settingsJsonContent } = args;

  if (nextMode === 'vim') {
    if (initLuaContent) {
      const luaRes = resolveLuaPatchWithReverts(initLuaContent, null);
      return {
        settingsPatch: { ...stripLayoutKeys(luaRes.patch), editorInputMode: 'vim' },
        lunalinePatch: luaRes.lunalinePatch,
        keymaps: luaRes.keymaps,
        diagnostics: luaRes.diagnostics,
        nextTrackedBools: luaRes.nextTracked,
        toastMessage: 'Switched to Neovim mode · Config owned by init.lua',
      };
    }
    return {
      settingsPatch: { editorInputMode: 'vim' },
      toastMessage: 'Switched to Neovim mode · Config owned by init.lua',
    };
  }

  // Switching to Hybrid mode -> settings.json owns all editor & UI settings (preserving live sidebar geometry)
  if (settingsJsonContent) {
    const jsonRes = importVsCodeSettingsJson(settingsJsonContent, currentSettings);
    if (jsonRes.ok) {
      return {
        settingsPatch: { ...stripLayoutKeys(jsonRes.patch), editorInputMode: 'hybrid' },
        toastMessage: 'Switched to Hybrid mode · Config owned by settings.json',
      };
    }
  }
  return {
    settingsPatch: { editorInputMode: 'hybrid' },
    toastMessage: 'Switched to Hybrid mode · Config owned by settings.json',
  };
}
