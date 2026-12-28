/**
 * @file src/utils/appConfigStore.ts
 * @description Disk-backed AppData configuration store (`~/.mindforge/appData/app_config.json`).
 * Zero browser localStorage usage: hydrates into memory once before React mounts from Tauri's
 * native Rust `read_app_config` command (or Express `GET /api/appdata/config` in web dev),
 * serves instant synchronous reads, and persists atomically on disk with debounce + unload flush.
 */
import { isTauriRuntime } from './tauriBridge';

const store = new Map<string, unknown>();
let hydrated = false;
let dirty = false;
let flushTimer: number | null = null;
let unloadBound = false;

function serializeStore(): string {
  const obj: Record<string, unknown> = {};
  for (const [k, v] of store.entries()) {
    obj[k] = v;
  }
  return `${JSON.stringify(obj, null, 2)}\n`;
}

function isBloatedLegacyKey(key: string): boolean {
  return (
    key.startsWith('mindforge_ide_workspace_v3') ||
    key.startsWith('mf_file_history')
  );
}

function storeAsObject(): Record<string, unknown> {
  const obj: Record<string, unknown> = {};
  for (const [k, v] of store.entries()) {
    obj[k] = v;
  }
  return obj;
}

async function persistToDiskNow(): Promise<void> {
  if (!dirty) return;
  dirty = false;
  if (typeof window === 'undefined') return;

  try {
    if (isTauriRuntime()) {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke<string>('write_app_config', { json: serializeStore() });
      return;
    }
    await fetch('/api/appdata/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ config: storeAsObject() }),
      keepalive: true,
    });
  } catch {
    // Non-fatal in headless tests or offline preview environments
  }
}

function scheduleFlush(): void {
  dirty = true;
  if (typeof window === 'undefined') return;
  if (flushTimer !== null) {
    window.clearTimeout(flushTimer);
  }
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    void persistToDiskNow();
  }, 450);
}

export function flushAppConfig(): void {
  if (flushTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (!dirty || typeof window === 'undefined') return;

  if (isTauriRuntime()) {
    void persistToDiskNow();
    return;
  }

  // Synchronous best-effort unload beacon for Express dev/web mode
  try {
    const payload = JSON.stringify({ config: storeAsObject() });
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'application/json' });
      navigator.sendBeacon('/api/appdata/config', blob);
      dirty = false;
      return;
    }
  } catch {
    // Fallback to keepalive fetch
  }
  void persistToDiskNow();
}

/**
 * Forces an immediate atomic disk write for critical state changes such as switching
 * or opening a project folder, so closing a window or restarting never loses it.
 */
export function persistAppConfigNow(): void {
  if (flushTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(flushTimer);
    flushTimer = null;
  }
  dirty = true;
  void persistToDiskNow();
}

/**
 * Loads `~/.mindforge/appData/app_config.json` into memory once on startup.
 */
export async function hydrateAppConfig(): Promise<void> {
  if (hydrated || typeof window === 'undefined') return;
  hydrated = true;

  if (!unloadBound) {
    unloadBound = true;
    window.addEventListener('beforeunload', flushAppConfig);
  }

  try {
    let prunedLegacy = false;
    const ingest = (record: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(record)) {
        if (isBloatedLegacyKey(k)) {
          prunedLegacy = true;
          continue;
        }
        store.set(k, v);
      }
      if (prunedLegacy) {
        // Immediately rewrite clean tiny app_config.json without legacy file/history blobs
        scheduleFlush();
      }
    };

    if (isTauriRuntime()) {
      const { invoke } = await import('@tauri-apps/api/core');
      const raw = await invoke<string>('read_app_config');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        ingest(parsed as Record<string, unknown>);
      }
      return;
    }

    const res = await fetch('/api/appdata/config');
    if (res.ok && (res.headers.get('content-type') ?? '').includes('application/json')) {
      const data = (await res.json()) as { config?: Record<string, unknown> };
      if (data.config && typeof data.config === 'object') {
        ingest(data.config);
      }
    }
  } catch {
    // Starts cleanly with defaults if backend/app_config.json is unavailable
  }
}

export function getAppConfig<T>(key: string, fallback: T): T {
  if (!store.has(key)) return fallback;
  const val = store.get(key);
  return (val === undefined ? fallback : val) as T;
}

export function getAppConfigString(key: string): string | null {
  const val = store.get(key);
  return typeof val === 'string' ? val : null;
}

export function setAppConfig(key: string, value: unknown): void {
  store.set(key, value);
  scheduleFlush();
}

export function removeAppConfig(key: string): void {
  if (!store.has(key)) return;
  store.delete(key);
  scheduleFlush();
}
