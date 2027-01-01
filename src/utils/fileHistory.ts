/**
 * Local File History Snapshots & Fast LCS Line Diff Engine
 * Stored in dedicated `~/.mindforge/appData/history/snapshots.json` (never bloats `app_config.json`).
 */
import { isTauriRuntime } from './tauriBridge';

export interface FileSnapshot {
  id: string;
  fileId: string;
  timestamp: number;
  label: string;
  content: string;
  added: number;
  removed: number;
}

export interface DiffLine {
  kind: 'equal' | 'added' | 'removed';
  text: string;
  oldLine: number | null;
  newLine: number | null;
}

export interface LineDiffResult {
  lines: DiffLine[];
  added: number;
  removed: number;
}

const MAX_SNAPSHOTS_PER_FILE = 18;
const MAX_TRACKED_FILES = 40;
const MAX_SNAPSHOT_CHARS = 120_000;
let historyCache: Record<string, FileSnapshot[]> = {};
let historyHydrated = false;
let historyFlushTimer: number | null = null;

function isPersistableSnapshotContent(content: string): boolean {
  if (content.length > MAX_SNAPSHOT_CHARS) return false;
  if (/^\s*data:[a-z0-9/+.-]+;base64,/i.test(content)) return false;
  if (content.includes('\0')) return false;
  return true;
}

/** Keeps file history bounded to the most recently snapshotted text files. */
export function pruneFileHistory(
  history: Record<string, FileSnapshot[]>,
  maxFiles = MAX_TRACKED_FILES,
  maxPerFile = MAX_SNAPSHOTS_PER_FILE
): Record<string, FileSnapshot[]> {
  const entries = Object.entries(history)
    .map(([fileId, snaps]) => {
      const clean = (Array.isArray(snaps) ? snaps : [])
        .filter((s) => s && typeof s.content === 'string' && isPersistableSnapshotContent(s.content))
        .slice(0, maxPerFile);
      const newestTs = clean[0]?.timestamp ?? 0;
      return { fileId, clean, newestTs };
    })
    .filter((entry) => entry.clean.length > 0)
    .sort((a, b) => b.newestTs - a.newestTs)
    .slice(0, maxFiles);
  return Object.fromEntries(entries.map((entry) => [entry.fileId, entry.clean]));
}

async function persistHistoryToDisk(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if (isTauriRuntime()) {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke<string>('write_file_history', { json: JSON.stringify(historyCache) });
      return;
    }
    await fetch('/api/appdata/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ history: historyCache }),
      keepalive: true,
    });
  } catch {
    // Non-fatal in headless tests or offline preview
  }
}

export async function hydrateFileHistory(): Promise<void> {
  if (historyHydrated || typeof window === 'undefined') return;
  historyHydrated = true;
  try {
    if (isTauriRuntime()) {
      const { invoke } = await import('@tauri-apps/api/core');
      const raw = await invoke<string>('read_file_history');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        historyCache = parsed as Record<string, FileSnapshot[]>;
      }
      return;
    }
    const res = await fetch('/api/appdata/history');
    if (res.ok && (res.headers.get('content-type') ?? '').includes('application/json')) {
      const data = (await res.json()) as { history?: Record<string, FileSnapshot[]> };
      if (data.history && typeof data.history === 'object') {
        historyCache = data.history;
      }
    }
  } catch {
    // Start with empty history if file does not exist yet
  }
}

/**
 * Computes an exact line-by-line diff between oldText and newText using
 * prefix/suffix trimming + bounded LCS DP fallback so large files stay < 2ms.
 */
export function computeLineDiff(oldText: string, newText: string): LineDiffResult {
  if (oldText === newText) {
    const raw = newText.split('\n');
    return {
      lines: raw.map((text, idx) => ({
        kind: 'equal',
        text,
        oldLine: idx + 1,
        newLine: idx + 1,
      })),
      added: 0,
      removed: 0,
    };
  }

  const a = oldText.replace(/\r\n/g, '\n').split('\n');
  const b = newText.replace(/\r\n/g, '\n').split('\n');

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix++;
  }

  let aEnd = a.length - 1;
  let bEnd = b.length - 1;
  while (aEnd >= prefix && bEnd >= prefix && a[aEnd] === b[bEnd]) {
    aEnd--;
    bEnd--;
  }

  const out: DiffLine[] = [];
  for (let i = 0; i < prefix; i++) {
    out.push({ kind: 'equal', text: a[i], oldLine: i + 1, newLine: i + 1 });
  }

  const midA = a.slice(prefix, aEnd + 1);
  const midB = b.slice(prefix, bEnd + 1);
  let added = 0;
  let removed = 0;

  // Bounded LCS DP (if middle region is huge > 450x450, emit clean block replacement)
  if (midA.length * midB.length <= 160000) {
    const m = midA.length;
    const n = midB.length;
    const dp = new Int32Array((m + 1) * (n + 1));
    const stride = n + 1;

    for (let i = m - 1; i >= 0; i--) {
      const rowOff = i * stride;
      const nextOff = (i + 1) * stride;
      for (let j = n - 1; j >= 0; j--) {
        if (midA[i] === midB[j]) {
          dp[rowOff + j] = dp[nextOff + j + 1] + 1;
        } else {
          const down = dp[nextOff + j];
          const right = dp[rowOff + j + 1];
          dp[rowOff + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        out.push({
          kind: 'equal',
          text: midA[i],
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
        });
        i++;
        j++;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
        out.push({
          kind: 'removed',
          text: midA[i],
          oldLine: prefix + i + 1,
          newLine: null,
        });
        removed++;
        i++;
      } else {
        out.push({
          kind: 'added',
          text: midB[j],
          oldLine: null,
          newLine: prefix + j + 1,
        });
        added++;
        j++;
      }
    }
    while (i < m) {
      out.push({ kind: 'removed', text: midA[i], oldLine: prefix + i + 1, newLine: null });
      removed++;
      i++;
    }
    while (j < n) {
      out.push({ kind: 'added', text: midB[j], oldLine: null, newLine: prefix + j + 1 });
      added++;
      j++;
    }
  } else {
    for (let i = 0; i < midA.length; i++) {
      out.push({ kind: 'removed', text: midA[i], oldLine: prefix + i + 1, newLine: null });
      removed++;
    }
    for (let j = 0; j < midB.length; j++) {
      out.push({ kind: 'added', text: midB[j], oldLine: null, newLine: prefix + j + 1 });
      added++;
    }
  }

  const suffixCount = a.length - 1 - aEnd;
  for (let s = 0; s < suffixCount; s++) {
    const oldIdx = aEnd + 1 + s;
    const newIdx = bEnd + 1 + s;
    out.push({
      kind: 'equal',
      text: a[oldIdx],
      oldLine: oldIdx + 1,
      newLine: newIdx + 1,
    });
  }

  return { lines: out, added, removed };
}

export function loadFileHistory(): Record<string, FileSnapshot[]> {
  return historyCache;
}

export function saveFileHistory(history: Record<string, FileSnapshot[]>): void {
  historyCache = pruneFileHistory(history);
  if (typeof window === 'undefined') return;
  if (historyFlushTimer !== null) window.clearTimeout(historyFlushTimer);
  historyFlushTimer = window.setTimeout(() => {
    historyFlushTimer = null;
    void persistHistoryToDisk();
  }, 600);
}

export function appendFileSnapshot(
  history: Record<string, FileSnapshot[]>,
  fileId: string,
  content: string,
  label: string
): Record<string, FileSnapshot[]> {
  if (!isPersistableSnapshotContent(content)) {
    return history;
  }
  const existing = history[fileId] ?? [];
  const latest = existing[0];
  if (latest && latest.content === content) {
    return history;
  }
  const delta = latest ? computeLineDiff(latest.content, content) : { added: content.split('\n').length, removed: 0 };
  const snap: FileSnapshot = {
    id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    fileId,
    timestamp: Date.now(),
    label,
    content,
    added: delta.added,
    removed: delta.removed,
  };
  return pruneFileHistory({
    ...history,
    [fileId]: [snap, ...existing].slice(0, MAX_SNAPSHOTS_PER_FILE),
  });
}

export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 12) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(timestamp).toLocaleDateString();
}
