/**
 * @file src/utils/appdata/keybindingsFile.ts
 * @description Manages `~/.mindforge/appData/keybindings.json` in exact VS Code JSON array format.
 */
import {
  markAppDataFileCorrupt,
  readAppDataFileFromDisk,
  registerAppDataFile,
  scheduleAppDataWrite,
  stripJsoncComments,
} from './appdataTransport';

let keybindingsRaw: string | null = null;

registerAppDataFile('keybindings.json', () => keybindingsRaw ?? '[]\n');

/** Hydrates `keybindings.json` and freezes writes if the user's JSON has a syntax error. */
export async function hydrateKeybindingsFile(): Promise<void> {
  const raw = await readAppDataFileFromDisk('keybindings.json');
  if (!raw || !raw.trim() || raw.trim() === '[]') return;
  try {
    const parsed = JSON.parse(stripJsoncComments(raw));
    if (Array.isArray(parsed)) {
      keybindingsRaw = raw;
      markAppDataFileCorrupt('keybindings.json', false);
    }
  } catch {
    markAppDataFileCorrupt('keybindings.json', true);
    if (typeof console !== 'undefined') {
      console.warn('[keybindings.json] Invalid JSON syntax — auto-save paused until fixed.');
    }
  }
}

export function getKeybindingsJsonRaw(): string | null {
  return keybindingsRaw;
}

export function setKeybindingsJsonRaw(raw: string): void {
  if (keybindingsRaw === raw) return;
  keybindingsRaw = raw;
  markAppDataFileCorrupt('keybindings.json', false);
  scheduleAppDataWrite('keybindings.json');
}
