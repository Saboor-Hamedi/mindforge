/**
 * @file src/utils/appdata/stateFile.ts
 * @description Manages `~/.mindforge/appData/state.json` for lightweight runtime/session state
 * (open tabs, recent projects, terminal/recorder/graph prefs, plugins, DB profiles).
 */
import {
  readAppDataFileFromDisk,
  registerAppDataFile,
  scheduleAppDataWrite,
} from './appdataTransport';

export const MAX_STATE_KEY_BYTES = 64 * 1024;

const stateStore = new Map<string, unknown>();

function isBloatedLegacyKey(key: string): boolean {
  return (
    key.startsWith('mindforge_ide_workspace_v3') ||
    key.startsWith('mf_file_history') ||
    key.startsWith('mf_local_git_state_v1') ||
    key.startsWith('mindforge_appdata_index_v1') ||
    key.includes('__win_')
  );
}

function byteLengthUtf8(str: string): number {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str).byteLength;
  return str.length * 2;
}

function serializeState(): string {
  const obj: Record<string, unknown> = {};
  for (const [k, v] of stateStore.entries()) obj[k] = v;
  return JSON.stringify(obj);
}

registerAppDataFile('state.json', serializeState);

export async function hydrateStateFile(): Promise<void> {
  const raw = await readAppDataFileFromDisk('state.json');
  if (!raw || !raw.trim()) return;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (!isBloatedLegacyKey(k)) stateStore.set(k, v);
      }
    }
  } catch {
    // Recover cleanly with empty runtime state
  }
}

export function getStateValue<T>(key: string, fallback: T): T {
  if (!stateStore.has(key)) return fallback;
  const val = stateStore.get(key);
  return (val === undefined ? fallback : val) as T;
}

export function getStateString(key: string): string | null {
  const val = stateStore.get(key);
  return typeof val === 'string' ? val : null;
}

export function setStateValue(key: string, value: unknown): void {
  try {
    const encoded = typeof value === 'string' ? value : JSON.stringify(value);
    if (encoded && byteLengthUtf8(encoded) > MAX_STATE_KEY_BYTES) return;
  } catch {
    // Allow fallback in tests
  }
  stateStore.set(key, value);
  scheduleAppDataWrite('state.json');
}

export function removeStateValue(key: string): void {
  if (!stateStore.has(key)) return;
  stateStore.delete(key);
  scheduleAppDataWrite('state.json');
}
