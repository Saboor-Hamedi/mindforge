/**
 * @file src/workers/workspaceIndexClient.ts
 * @description Lazy singleton client for `workspaceIndex.worker.ts` with automatic
 * synchronous fallback (for Node tests or environments without Web Workers) and
 * request-ID correlation so stale responses are cleanly discarded.
 */
import type { FileWithPath, WorkspaceNode } from '../types';
import {
  buildGraphTopology,
  summarizeProjectProfile,
} from '../features/graph/graphTopology';
import {
  scanWorkspaceDiagnostics,
  WorkspaceProblemsReport,
} from '../features/diagnostics/workspaceDiagnostics';
import type {
  DiagnosticsWorkerPayload,
  GraphTopologyWorkerPayload,
  GraphTopologyWorkerResult,
  WorkspaceIndexRequest,
  WorkspaceIndexResponse,
} from './workspaceIndex.worker';

interface PendingEntry {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
}

let sharedWorker: Worker | null = null;
let workerUnavailable = false;
let nextReqId = 1;
const pending = new Map<number, PendingEntry>();

function getWorker(): Worker | null {
  if (workerUnavailable || typeof Worker === 'undefined') return null;
  if (sharedWorker) return sharedWorker;
  try {
    const w = new Worker(new URL('./workspaceIndex.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (event: MessageEvent<WorkspaceIndexResponse>) => {
      const msg = event.data;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.ok) entry.resolve(msg.result);
      else entry.reject(new Error(msg.error));
    };
    w.onerror = () => {
      workerUnavailable = true;
      sharedWorker = null;
      pending.forEach((entry) => entry.reject(new Error('Workspace index worker failed')));
      pending.clear();
    };
    sharedWorker = w;
    return w;
  } catch {
    workerUnavailable = true;
    return null;
  }
}

function sendRequest<T>(req: WorkspaceIndexRequest): Promise<T> {
  const w = getWorker();
  if (!w) {
    return Promise.reject(new Error('Worker unavailable'));
  }
  return new Promise<T>((resolve, reject) => {
    pending.set(req.id, {
      resolve: resolve as (v: unknown) => void,
      reject,
    });
    w.postMessage(req);
  });
}

/** Build Knowledge Graph topology and project profile in the Web Worker (or sync fallback). */
export async function buildGraphTopologyAsync(
  visibleNodes: WorkspaceNode[],
  visibleFiles: FileWithPath[],
  highlightColor: string,
  pathMap: Map<string, string>
): Promise<GraphTopologyWorkerResult> {
  const payload: GraphTopologyWorkerPayload = {
    visibleNodes,
    visibleFiles,
    highlightColor,
    pathEntries: Array.from(pathMap.entries()),
  };
  try {
    return await sendRequest<GraphTopologyWorkerResult>({
      id: nextReqId++,
      type: 'graphTopology',
      payload,
    });
  } catch {
    return {
      topology: buildGraphTopology(visibleNodes, visibleFiles, visibleNodes, highlightColor, pathMap),
      projectProfile: summarizeProjectProfile(visibleFiles),
    };
  }
}

/** Scan workspace diagnostics in the Web Worker (or sync fallback). */
export async function scanWorkspaceDiagnosticsAsync(
  files: ReadonlyArray<FileWithPath>,
  opts: Omit<DiagnosticsWorkerPayload, 'files'> = {}
): Promise<WorkspaceProblemsReport> {
  const payload: DiagnosticsWorkerPayload = {
    files: Array.from(files),
    enableRuff: opts.enableRuff,
    sqlDialect: opts.sqlDialect,
    maxPerFile: opts.maxPerFile,
  };
  try {
    return await sendRequest<WorkspaceProblemsReport>({
      id: nextReqId++,
      type: 'diagnostics',
      payload,
    });
  } catch {
    return scanWorkspaceDiagnostics(files, opts);
  }
}
