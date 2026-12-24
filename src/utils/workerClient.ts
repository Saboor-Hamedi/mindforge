import { DatabaseConnection, FileWithPath } from '../types';
import { runPythonSnippet } from './pythonEngine';
import type { IdeWorkerRequest, IdeWorkerResponse, WorkspaceSearchHit } from '../workers/ideWorker';

export type { WorkspaceSearchHit };

interface PendingPythonRun {
  id: number;
  resolve: (res: { output: string; ok: boolean; elapsedMs: number; cancelled?: boolean }) => void;
}

interface PendingSearch {
  id: number;
  resolve: (res: { hits: WorkspaceSearchHit[]; error?: string }) => void;
}

let pythonWorker: Worker | null = null;
let searchWorker: Worker | null = null;
let nextRequestId = 1;
let activePythonRun: PendingPythonRun | null = null;
const pendingSearches = new Map<number, PendingSearch>();

function spawnWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  try {
    return new Worker(new URL('../workers/ideWorker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
}

function getPythonWorker(): Worker | null {
  if (pythonWorker) return pythonWorker;
  const w = spawnWorker();
  if (!w) return null;
  w.onmessage = (event: MessageEvent<IdeWorkerResponse>) => {
    const msg = event.data;
    if (msg.type === 'run_python_result' && activePythonRun && activePythonRun.id === msg.id) {
      const pending = activePythonRun;
      activePythonRun = null;
      pending.resolve({
        output: msg.output,
        ok: msg.ok,
        elapsedMs: msg.elapsedMs,
      });
    }
  };
  w.onerror = (err) => {
    if (activePythonRun) {
      const pending = activePythonRun;
      activePythonRun = null;
      pending.resolve({
        output: `Python Worker Error: ${err.message || 'Execution failed'}`,
        ok: false,
        elapsedMs: 1,
      });
    }
    pythonWorker?.terminate();
    pythonWorker = null;
  };
  pythonWorker = w;
  return w;
}

function getSearchWorker(): Worker | null {
  if (searchWorker) return searchWorker;
  const w = spawnWorker();
  if (!w) return null;
  w.onmessage = (event: MessageEvent<IdeWorkerResponse>) => {
    const msg = event.data;
    if (msg.type === 'search_workspace_result') {
      const pending = pendingSearches.get(msg.id);
      if (pending) {
        pendingSearches.delete(msg.id);
        pending.resolve({ hits: msg.hits, error: msg.error });
      }
    }
  };
  w.onerror = () => {
    for (const [, p] of pendingSearches) {
      p.resolve({ hits: [], error: 'Search worker crashed' });
    }
    pendingSearches.clear();
    searchWorker?.terminate();
    searchWorker = null;
  };
  searchWorker = w;
  return w;
}

/**
 * Terminates any running Python script immediately (e.g. infinite loops)
 * by killing and resetting the dedicated background Web Worker.
 */
export function cancelActivePythonRun(): boolean {
  if (!activePythonRun) return false;
  const pending = activePythonRun;
  activePythonRun = null;
  if (pythonWorker) {
    pythonWorker.terminate();
    pythonWorker = null;
  }
  pending.resolve({
    output: 'KeyboardInterrupt: Execution cancelled by user (worker terminated cleanly).',
    ok: false,
    elapsedMs: 0,
    cancelled: true,
  });
  return true;
}

/**
 * Executes Python off the main thread in a dedicated Web Worker so typing,
 * scrolling, and caret animation never stall, and infinite loops can be stopped.
 */
export function runPythonInWorker(
  source: string,
  filePath: string,
  workspaceFiles: FileWithPath[] = [],
  activeDatabase?: DatabaseConnection | null
): Promise<{ output: string; ok: boolean; elapsedMs: number; cancelled?: boolean }> {
  // Cancel any stale prior run cleanly
  if (activePythonRun) {
    cancelActivePythonRun();
  }

  const worker = getPythonWorker();
  if (!worker) {
    // Graceful main-thread fallback if browser/environment blocks module workers
    const res = runPythonSnippet(source, filePath, workspaceFiles, activeDatabase);
    return Promise.resolve(res);
  }

  const id = nextRequestId++;
  return new Promise((resolve) => {
    activePythonRun = { id, resolve };
    const req: IdeWorkerRequest = {
      type: 'run_python',
      id,
      source,
      filePath,
      workspaceFiles,
      activeDatabase,
    };
    worker.postMessage(req);
  });
}

/**
 * Runs regex or literal workspace search off the main thread.
 */
export function searchWorkspaceInWorker(
  files: FileWithPath[],
  query: string,
  options?: { caseSensitive?: boolean; regex?: boolean; maxMatches?: number }
): Promise<{ hits: WorkspaceSearchHit[]; error?: string }> {
  const q = query.trim();
  if (!q) return Promise.resolve({ hits: [] });

  const worker = getSearchWorker();
  if (!worker) {
    // Fallback synchronous search
    const hits: WorkspaceSearchHit[] = [];
    const maxMatches = options?.maxMatches ?? 300;
    let rx: RegExp;
    try {
      const pattern = options?.regex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      rx = new RegExp(pattern, options?.caseSensitive ? 'g' : 'gi');
    } catch (err) {
      return Promise.resolve({
        hits: [],
        error: err instanceof Error ? err.message : 'Invalid regex',
      });
    }
    for (const file of files) {
      const lines = file.content.split('\n');
      for (let li = 0; li < lines.length; li++) {
        rx.lastIndex = 0;
        const m = rx.exec(lines[li]);
        if (m) {
          hits.push({
            fileId: file.id,
            filePath: file.path,
            line: li + 1,
            col: m.index + 1,
            preview: lines[li].trim().slice(0, 140),
          });
          if (hits.length >= maxMatches) break;
        }
      }
      if (hits.length >= maxMatches) break;
    }
    return Promise.resolve({ hits });
  }

  const id = nextRequestId++;
  return new Promise((resolve) => {
    pendingSearches.set(id, { id, resolve });
    const req: IdeWorkerRequest = {
      type: 'search_workspace',
      id,
      files: files.map((f) => ({ id: f.id, path: f.path, name: f.name, content: f.content })),
      query: q,
      caseSensitive: Boolean(options?.caseSensitive),
      regex: Boolean(options?.regex),
      maxMatches: options?.maxMatches ?? 300,
    };
    worker.postMessage(req);
  });
}
