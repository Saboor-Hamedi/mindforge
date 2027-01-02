/**
 * @file src/utils/appdata/themesFile.ts
 * @description Manages `~/.mindforge/appData/themes.json` for installed Open VSX theme palettes,
 * keeping `settings.json` clean with only a single `"workbench.colorTheme"` line.
 */
import {
  readAppDataFileFromDisk,
  registerAppDataFile,
  scheduleAppDataWrite,
} from './appdataTransport';

export const THEMES_STORAGE_KEY = 'mindforge_openvsx_themes_v1';

let themesData: unknown = [];

registerAppDataFile('themes.json', () => `${JSON.stringify(themesData ?? [], null, 2)}\n`);

export async function hydrateThemesFile(): Promise<void> {
  const raw = await readAppDataFileFromDisk('themes.json');
  if (!raw || !raw.trim()) return;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) themesData = parsed;
  } catch {
    themesData = [];
  }
}

export function getThemesData<T>(fallback: T): T {
  return (themesData === undefined ? fallback : themesData) as T;
}

export function setThemesData(value: unknown): void {
  themesData = value;
  scheduleAppDataWrite('themes.json');
}

export function clearThemesData(): void {
  themesData = [];
  scheduleAppDataWrite('themes.json');
}
