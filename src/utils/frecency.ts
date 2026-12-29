/**
 * @file src/utils/frecency.ts
 * @description Lightweight frecency (frequency + recency) scorer for Quick Open (`Ctrl+P`).
 * Keeps only the top 120 entries in memory/appConfig so startup and search stay instant.
 */
import { getAppConfig, setAppConfig } from './appConfigStore';

export interface FrecencyEntry {
  hits: number;
  lastUsed: number;
}

const FRECENCY_KEY = 'mf_quick_open_frecency_v1';
const MAX_ENTRIES = 120;

let cache: Record<string, FrecencyEntry> | null = null;

function loadMap(): Record<string, FrecencyEntry> {
  if (cache) return cache;
  const raw = getAppConfig<Record<string, FrecencyEntry>>(FRECENCY_KEY, {});
  cache = raw && typeof raw === 'object' ? { ...raw } : {};
  return cache;
}

export function computeFrecencyScore(entry: FrecencyEntry | undefined, now = Date.now()): number {
  if (!entry || entry.hits <= 0) return 0;
  const ageHours = Math.max(0, (now - entry.lastUsed) / 3_600_000);
  const recencyWeight = ageHours < 1 ? 4 : ageHours < 24 ? 2.5 : ageHours < 168 ? 1.5 : 0.75;
  return Math.round(entry.hits * recencyWeight * 100) / 100;
}

export function recordFrecencyUse(key: string, now = Date.now()): void {
  if (!key) return;
  const map = loadMap();
  const prev = map[key];
  map[key] = { hits: (prev?.hits ?? 0) + 1, lastUsed: now };

  const entries = Object.entries(map);
  if (entries.length > MAX_ENTRIES) {
    entries.sort((a, b) => computeFrecencyScore(b[1], now) - computeFrecencyScore(a[1], now));
    cache = Object.fromEntries(entries.slice(0, MAX_ENTRIES));
  }
  setAppConfig(FRECENCY_KEY, cache ?? map);
}

export function getFrecencyScore(key: string, now = Date.now()): number {
  return computeFrecencyScore(loadMap()[key], now);
}
