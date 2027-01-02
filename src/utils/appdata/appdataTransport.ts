/**
 * @file src/utils/appdata/appdataTransport.ts
 * @description Disk transport and debounced per-file write queue for `~/.mindforge/appData/`.
 * Protects hand-edited JSON files by freezing auto-writes if a file failed to parse on load.
 */
import { isTauriRuntime } from '../tauriBridge';

export type AppDataFileName = 'settings.json' | 'keybindings.json' | 'themes.json' | 'state.json';

type Serializer = () => string;

const serializers = new Map<AppDataFileName, Serializer>();
const dirtyFiles = new Set<AppDataFileName>();
const frozenCorruptFiles = new Set<AppDataFileName>();
const writeVersions: Record<AppDataFileName, number> = {
  'settings.json': 0,
  'keybindings.json': 0,
  'themes.json': 0,
  'state.json': 0,
};

let flushTimer: number | null = null;

/** Registers a serializer callback for a specific AppData file. */
export function registerAppDataFile(name: AppDataFileName, serialize: Serializer): void {
  serializers.set(name, serialize);
}

/** Prevents auto-writes from overwriting a file that currently has a user syntax error. */
export function markAppDataFileCorrupt(name: AppDataFileName, corrupt: boolean): void {
  if (corrupt) frozenCorruptFiles.add(name);
  else frozenCorruptFiles.delete(name);
}

export function isAppDataFileCorrupt(name: AppDataFileName): boolean {
  return frozenCorruptFiles.has(name);
}

/** Lightweight JSONC comment & trailing-comma stripper (zero external imports). */
export function stripJsoncComments(input: string): string {
  let out = '';
  let inString = false;
  let escape = false;
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    const next = input[i + 1];
    if (inString) {
      out += ch;
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      i++;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < input.length && input[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) {
        if (input[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

/** Reads a whitelisted AppData file from Tauri (or returns empty default in web dev). */
export async function readAppDataFileFromDisk(name: AppDataFileName): Promise<string> {
  const empty = name === 'keybindings.json' || name === 'themes.json' ? '[]' : '{}';
  if (typeof window === 'undefined') return empty;
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<string>('read_appdata_file', { name });
    } catch {
      return empty;
    }
  }
  return empty;
}

async function writeSingleFileNow(name: AppDataFileName): Promise<void> {
  if (!dirtyFiles.has(name) || frozenCorruptFiles.has(name) || typeof window === 'undefined') return;
  const serialize = serializers.get(name);
  if (!serialize) return;

  const savingVersion = writeVersions[name];
  const content = serialize();

  try {
    if (isTauriRuntime()) {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke<string>('write_appdata_file', { name, content });
      if (writeVersions[name] === savingVersion) dirtyFiles.delete(name);
      return;
    }
    dirtyFiles.delete(name);
  } catch {
    // Keep file dirty so the next scheduled flush or unload retries cleanly.
  }
}

export async function flushAllAppDataNow(): Promise<void> {
  if (flushTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (dirtyFiles.size === 0) return;
  await Promise.all(Array.from(dirtyFiles).map((f) => writeSingleFileNow(f)));
}

export function scheduleAppDataWrite(name: AppDataFileName): void {
  if (frozenCorruptFiles.has(name)) return;
  dirtyFiles.add(name);
  writeVersions[name] += 1;
  if (typeof window === 'undefined') return;
  if (flushTimer !== null) window.clearTimeout(flushTimer);
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    void flushAllAppDataNow();
  }, 450);
}
