/**
 * @file src/features/agent/suggestionCheckpointStore.ts
 * @description Durable persisted edit checkpoints for Engineering Mentor `suggest-edit`
 * patches. Uses `appConfigStore` so Undo history survives inspector closes, tab switches,
 * and full page reloads (bounded to the 40 most recent checkpoints).
 */
import { getAppConfig, setAppConfig } from '../../utils/appConfigStore';

export interface SuggestionDiagnosticDelta {
  beforeErrors: number;
  afterErrors: number;
  beforeWarnings: number;
  afterWarnings: number;
  errorDelta: number;
  warningDelta: number;
  topNewIssues: Array<{ line: number; col: number; severity: 'error' | 'warning' | 'info'; message: string }>;
}

export interface SuggestionCheckpoint {
  key: string;
  fileId: string;
  filePath: string;
  title: string;
  prevContent: string;
  nextContent: string;
  messageId?: string;
  appliedAt: number;
  diagDelta?: SuggestionDiagnosticDelta;
}

const STORAGE_KEY = 'mindforge_agent_checkpoints_v1';
const MAX_CHECKPOINTS = 12;
const MAX_CONTENT_BYTES = 12_000;
const MAX_SERIALIZED_BYTES = 56_000;

let memoryCache: Map<string, SuggestionCheckpoint> | null = null;
const listeners = new Set<() => void>();

function ensureLoaded(): Map<string, SuggestionCheckpoint> {
  if (memoryCache) return memoryCache;
  memoryCache = new Map();
  const raw = getAppConfig<unknown>(STORAGE_KEY, []);
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as SuggestionCheckpoint).key === 'string' &&
        typeof (item as SuggestionCheckpoint).fileId === 'string' &&
        typeof (item as SuggestionCheckpoint).prevContent === 'string'
      ) {
        const cp = item as SuggestionCheckpoint;
        memoryCache.set(cp.key, cp);
      }
    }
  }
  return memoryCache;
}

function persist(): void {
  if (!memoryCache) return;
  const sorted = Array.from(memoryCache.values())
    .sort((a, b) => b.appliedAt - a.appliedAt)
    .slice(0, MAX_CHECKPOINTS);
  // Keep memory map aligned with persisted cap
  memoryCache = new Map(sorted.map((cp) => [cp.key, cp]));
  // Only serialize reasonably sized snapshots and keep total JSON strictly under appConfigStore's 64KB key cap.
  const persistable = sorted.filter(
    (cp) => cp.prevContent.length <= MAX_CONTENT_BYTES && cp.nextContent.length <= MAX_CONTENT_BYTES
  );
  while (persistable.length > 0 && JSON.stringify(persistable).length > MAX_SERIALIZED_BYTES) {
    persistable.pop();
  }
  setAppConfig(STORAGE_KEY, persistable);
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      /* listener isolation */
    }
  });
}

export function recordSuggestionCheckpoint(cp: SuggestionCheckpoint): void {
  const map = ensureLoaded();
  map.set(cp.key, cp);
  persist();
}

export function removeSuggestionCheckpoint(key: string): SuggestionCheckpoint | null {
  const map = ensureLoaded();
  const existing = map.get(key) ?? null;
  if (!existing) return null;
  map.delete(key);
  persist();
  return existing;
}

export function getSuggestionCheckpoint(key: string): SuggestionCheckpoint | null {
  return ensureLoaded().get(key) ?? null;
}

export function listSuggestionCheckpoints(): SuggestionCheckpoint[] {
  return Array.from(ensureLoaded().values()).sort((a, b) => b.appliedAt - a.appliedAt);
}

export function getCheckpointsSnapshot(): ReadonlyMap<string, SuggestionCheckpoint> {
  return new Map(ensureLoaded());
}

export function clearSuggestionCheckpoints(): void {
  memoryCache = new Map();
  setAppConfig(STORAGE_KEY, []);
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      /* listener isolation */
    }
  });
}

export function subscribeSuggestionCheckpoints(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
