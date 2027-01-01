/**
 * @file src/workers/workspaceIndex.worker.ts
 * @description Dedicated Web Worker offloading heavy CPU indexing tasks
 * (Knowledge Graph topology/import/symbol extraction and workspace-wide diagnostics)
 * off the main UI thread so typing, scrolling, and canvas rendering stay instant.
 */
import type { FileWithPath, WorkspaceNode } from '../types';
import {
  buildGraphTopology,
  GraphTopology,
  summarizeProjectProfile,
} from '../features/graph/graphTopology';
import {
  scanWorkspaceDiagnostics,
  WorkspaceProblemsReport,
} from '../features/diagnostics/workspaceDiagnostics';

export interface GraphTopologyWorkerPayload {
  visibleNodes: WorkspaceNode[];
  visibleFiles: FileWithPath[];
  highlightColor: string;
  pathEntries: Array<[string, string]>;
}

export interface GraphTopologyWorkerResult {
  topology: GraphTopology;
  projectProfile: { title: string; subtitle: string };
}

export interface DiagnosticsWorkerPayload {
  files: FileWithPath[];
  enableRuff?: boolean;
  sqlDialect?: 'postgresql' | 'mysql' | 'mariadb' | 'sqlite';
  maxPerFile?: number;
}

export type WorkspaceIndexRequest =
  | { id: number; type: 'graphTopology'; payload: GraphTopologyWorkerPayload }
  | { id: number; type: 'diagnostics'; payload: DiagnosticsWorkerPayload };

export type WorkspaceIndexResponse =
  | { id: number; type: 'graphTopology'; ok: true; result: GraphTopologyWorkerResult }
  | { id: number; type: 'diagnostics'; ok: true; result: WorkspaceProblemsReport }
  | { id: number; ok: false; error: string };

interface WorkerScope {
  onmessage: ((event: MessageEvent<WorkspaceIndexRequest>) => void) | null;
  postMessage: (message: WorkspaceIndexResponse) => void;
}

const ctx: WorkerScope = self as unknown as WorkerScope;

ctx.onmessage = (event: MessageEvent<WorkspaceIndexRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'graphTopology') {
      const { visibleNodes, visibleFiles, highlightColor, pathEntries } = req.payload;
      const pathMap = new Map<string, string>(pathEntries);
      const topology = buildGraphTopology(visibleNodes, visibleFiles, visibleNodes, highlightColor, pathMap);
      const projectProfile = summarizeProjectProfile(visibleFiles);
      const resp: WorkspaceIndexResponse = {
        id: req.id,
        type: 'graphTopology',
        ok: true,
        result: { topology, projectProfile },
      };
      ctx.postMessage(resp);
      return;
    }

    if (req.type === 'diagnostics') {
      const { files, enableRuff, sqlDialect, maxPerFile } = req.payload;
      const result = scanWorkspaceDiagnostics(files, { enableRuff, sqlDialect, maxPerFile });
      const resp: WorkspaceIndexResponse = {
        id: req.id,
        type: 'diagnostics',
        ok: true,
        result,
      };
      ctx.postMessage(resp);
    }
  } catch (err) {
    const resp: WorkspaceIndexResponse = {
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    ctx.postMessage(resp);
  }
};
