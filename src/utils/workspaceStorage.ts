/**
 * @file src/utils/workspaceStorage.ts
 * @description VS Code-style per-workspace storage (`~/.mindforge/workspaceStorage/<hash>/state.json`)
 * and standalone storage helpers for `~/.mindforge/extensions/extensions.json` and `~/.mindforge/init.lua`.
 * Keeps `app_config.json` strictly for tiny global user preferences.
 */
import { isTauriRuntime } from './tauriBridge';

/** Deterministic, filesystem-safe hash for a workspace root path (FNV-1a 32-bit hex). */
export function hashWorkspaceRoot(rootPath: string): string {
  const norm = rootPath.trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  let h = 2166136261;
  for (let i = 0; i < norm.length; i++) {
    h ^= norm.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `ws_${(h >>> 0).toString(16).padStart(8, '0')}`;
}

export async function readWorkspaceStorage<T extends Record<string, unknown>>(
  rootPath: string
): Promise<T | null> {
  if (!rootPath || typeof window === 'undefined') return null;
  const hash = hashWorkspaceRoot(rootPath);
  if (!isTauriRuntime()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const raw = await invoke<string>('read_workspace_state', { workspaceHash: hash });
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as T) : null;
  } catch {
    return null;
  }
}

export async function writeWorkspaceStorage(
  rootPath: string,
  state: Record<string, unknown>
): Promise<void> {
  if (!rootPath || typeof window === 'undefined' || !isTauriRuntime()) return;
  const hash = hashWorkspaceRoot(rootPath);
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke<string>('write_workspace_state', {
      workspaceHash: hash,
      json: JSON.stringify(state),
    });
  } catch {
    // Non-fatal in web/test environments
  }
}

export async function readExtensionsManifest<T = unknown>(): Promise<T[] | null> {
  if (typeof window === 'undefined' || !isTauriRuntime()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const raw = await invoke<string>('read_extensions_manifest');
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : null;
  } catch {
    return null;
  }
}

export async function writeExtensionsManifest(entries: unknown[]): Promise<void> {
  if (typeof window === 'undefined' || !isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke<string>('write_extensions_manifest', {
      json: JSON.stringify(entries, null, 2),
    });
  } catch {
    // Non-fatal in web/test environments
  }
}

export async function readStandaloneInitLua(): Promise<string | null> {
  if (typeof window === 'undefined' || !isTauriRuntime()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<string | null>('read_user_init_lua');
  } catch {
    return null;
  }
}

export async function writeStandaloneInitLua(content: string): Promise<void> {
  if (typeof window === 'undefined' || !isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke<string>('write_user_init_lua', { content });
  } catch {
    // Non-fatal in web/test environments
  }
}
