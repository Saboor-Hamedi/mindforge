/**
 * @file src/utils/appdata/settingsFile.ts
 * @description Manages `~/.mindforge/appData/settings.json` in exact VS Code JSON format.
 * Preserves unrecognized VS Code keys when saving so hand-edited settings are never lost.
 */
import {
  markAppDataFileCorrupt,
  readAppDataFileFromDisk,
  registerAppDataFile,
  scheduleAppDataWrite,
  stripJsoncComments,
} from './appdataTransport';

let settingsRaw: string | null = null;
let preservedExtraKeys: Record<string, unknown> = {};

registerAppDataFile('settings.json', () => settingsRaw ?? '{}\n');

/** Hydrates `settings.json` and records any custom/unrecognized VS Code keys. */
export async function hydrateSettingsFile(): Promise<void> {
  const raw = await readAppDataFileFromDisk('settings.json');
  if (!raw || !raw.trim() || raw.trim() === '{}') return;
  try {
    const parsed = JSON.parse(stripJsoncComments(raw));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      settingsRaw = raw;
      preservedExtraKeys = parsed as Record<string, unknown>;
      markAppDataFileCorrupt('settings.json', false);
    }
  } catch {
    // Freeze auto-writes so MindForge never clobbers a file with a user typo
    markAppDataFileCorrupt('settings.json', true);
    if (typeof console !== 'undefined') {
      console.warn('[settings.json] Invalid JSON syntax — auto-save paused until fixed.');
    }
  }
}

export function getSettingsJsonRaw(): string | null {
  return settingsRaw;
}

/**
 * Merges serialized MindForge/VS Code keys onto any existing extra user keys
 * so unknown VS Code settings remain intact across saves.
 */
export function setSettingsJsonRaw(nextSerialized: string): void {
  let finalJson = nextSerialized;
  try {
    const nextObj = JSON.parse(nextSerialized) as Record<string, unknown>;
    if (Object.keys(preservedExtraKeys).length > 0) {
      const merged: Record<string, unknown> = { ...preservedExtraKeys, ...nextObj };
      finalJson = `${JSON.stringify(merged, null, 2)}\n`;
      preservedExtraKeys = merged;
    } else {
      preservedExtraKeys = nextObj;
    }
  } catch {
    // Fallback to raw string if serialization is already pre-formatted
  }
  if (settingsRaw === finalJson) return;
  settingsRaw = finalJson;
  markAppDataFileCorrupt('settings.json', false);
  scheduleAppDataWrite('settings.json');
}
