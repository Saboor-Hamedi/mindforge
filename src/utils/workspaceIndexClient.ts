/**
 * @file src/utils/workspaceIndexClient.ts
 * @description Lightweight off-thread Web Worker client for workspace fuzzy file search
 * and backlink counting. Falls back cleanly to main-thread execution if Workers are unavailable.
 */

export interface IndexFileEntry {
  id: string;
  path: string;
  name: string;
  content: string;
}

export interface SearchHit {
  id: string;
  path: string;
  name: string;
  score: number;
}

const WORKER_SOURCE = `
let indexedFiles = [];
function fuzzyScore(query, target) {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const t = target.toLowerCase();
  let qi = 0;
  let score = 0;
  let streak = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t.charCodeAt(ti) === q.charCodeAt(qi)) {
      qi++;
      streak++;
      score += 2 + streak;
    } else {
      streak = 0;
    }
  }
  return qi === q.length ? score : -1;
}
self.onmessage = function(evt) {
  const msg = evt.data || {};
  if (msg.type === 'index') {
    indexedFiles = Array.isArray(msg.files) ? msg.files : [];
    self.postMessage({ type: 'indexed', id: msg.id, count: indexedFiles.length });
    return;
  }
  if (msg.type === 'search') {
    const q = String(msg.query || '');
    const limit = Number(msg.limit || 20);
    const hits = [];
    for (let i = 0; i < indexedFiles.length; i++) {
      const f = indexedFiles[i];
      const s = fuzzyScore(q, f.path + ' ' + f.name);
      if (s > 0) hits.push({ id: f.id, path: f.path, name: f.name, score: s });
    }
    hits.sort((a, b) => b.score - a.score);
    self.postMessage({ type: 'searchResult', id: msg.id, hits: hits.slice(0, limit) });
    return;
  }
  if (msg.type === 'backlinks') {
    const targetName = String(msg.name || '').toLowerCase().replace(/\\.md$/i, '');
    const excludeId = msg.excludeId || '';
    const matches = [];
    for (let i = 0; i < indexedFiles.length; i++) {
      const f = indexedFiles[i];
      if (f.id === excludeId || !f.content) continue;
      if (f.content.toLowerCase().includes('[[' + targetName)) {
        matches.push(f.id);
      }
    }
    self.postMessage({ type: 'backlinksResult', id: msg.id, ids: matches });
  }
};
`;

let workerInstance: Worker | null = null;
let workerFailed = false;
let reqSeq = 0;
const pending = new Map<number, (data: unknown) => void>();
let fallbackFiles: IndexFileEntry[] = [];

function getWorker(): Worker | null {
  if (workerFailed || typeof window === 'undefined' || typeof Worker === 'undefined' || typeof Blob === 'undefined') {
    return null;
  }
  if (workerInstance) return workerInstance;
  try {
    const blob = new Blob([WORKER_SOURCE], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = (evt) => {
      const id = evt.data?.id;
      const resolve = pending.get(id);
      if (resolve) {
        pending.delete(id);
        resolve(evt.data);
      }
    };
    w.onerror = () => {
      workerFailed = true;
      workerInstance = null;
      pending.clear();
    };
    workerInstance = w;
    return w;
  } catch {
    workerFailed = true;
    return null;
  }
}

export function syncWorkspaceIndex(files: IndexFileEntry[]): void {
  fallbackFiles = files;
  const w = getWorker();
  if (!w) return;
  const id = ++reqSeq;
  w.postMessage({
    type: 'index',
    id,
    files: files.map((f) => ({ id: f.id, path: f.path, name: f.name, content: f.content })),
  });
}

export function searchWorkspaceIndex(query: string, limit = 20): Promise<SearchHit[]> {
  const w = getWorker();
  if (!w) {
    const q = query.trim().toLowerCase();
    return Promise.resolve(
      fallbackFiles
        .filter((f) => !q || `${f.path} ${f.name}`.toLowerCase().includes(q))
        .slice(0, limit)
        .map((f) => ({ id: f.id, path: f.path, name: f.name, score: 1 }))
    );
  }
  return new Promise((resolve) => {
    const id = ++reqSeq;
    pending.set(id, (data) => {
      const hits = (data as { hits?: SearchHit[] })?.hits;
      resolve(Array.isArray(hits) ? hits : []);
    });
    w.postMessage({ type: 'search', id, query, limit });
  });
}
