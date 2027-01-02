/**
 * @file src/utils/appConfigStore.ts
 * @description Facade over the split `~/.mindforge/appData/` files:
 *  - `settings.json`    (VS Code settings)
 *  - `keybindings.json` (VS Code keybindings array)
 *  - `themes.json`      (installed Open VSX themes)
 *  - `state.json`       (runtime/session state)
 */
import { flushAllAppDataNow, type AppDataFileName } from './appdata/appdataTransport';
import { getSettingsJsonRaw, hydrateSettingsFile, setSettingsJsonRaw } from './appdata/settingsFile';
import {
  getKeybindingsJsonRaw,
  hydrateKeybindingsFile,
  setKeybindingsJsonRaw,
} from './appdata/keybindingsFile';
import {
  clearThemesData,
  getThemesData,
  hydrateThemesFile,
  setThemesData,
  THEMES_STORAGE_KEY,
} from './appdata/themesFile';
import {
  getStateString,
  getStateValue,
  hydrateStateFile,
  MAX_STATE_KEY_BYTES,
  removeStateValue,
  setStateValue,
} from './appdata/stateFile';

export type { AppDataFileName };
export const MAX_CONFIG_KEY_BYTES = MAX_STATE_KEY_BYTES;
export {
  getSettingsJsonRaw,
  setSettingsJsonRaw,
  getKeybindingsJsonRaw,
  setKeybindingsJsonRaw,
};

let hydrated = false;
let unloadBound = false;

export function flushAppConfig(): void {
  void flushAllAppDataNow();
}

export function persistAppConfigNow(): void {
  void flushAllAppDataNow();
}

/** Loads all 4 AppData files in parallel once on startup. */
export async function hydrateAppConfig(): Promise<void> {
  if (hydrated || typeof window === 'undefined') return;
  hydrated = true;

  if (!unloadBound) {
    unloadBound = true;
    window.addEventListener('beforeunload', flushAppConfig);
  }

  await Promise.all([
    hydrateSettingsFile(),
    hydrateKeybindingsFile(),
    hydrateThemesFile(),
    hydrateStateFile(),
  ]);
}

export function getAppConfig<T>(key: string, fallback: T): T {
  if (key === THEMES_STORAGE_KEY) return getThemesData(fallback);
  return getStateValue(key, fallback);
}

export function getAppConfigString(key: string): string | null {
  return getStateString(key);
}

export function setAppConfig(key: string, value: unknown): void {
  if (key === THEMES_STORAGE_KEY) {
    setThemesData(value);
    return;
  }
  setStateValue(key, value);
}

export function removeAppConfig(key: string): void {
  if (key === THEMES_STORAGE_KEY) {
    clearThemesData();
    return;
  }
  removeStateValue(key);
}
