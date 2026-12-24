import { DatabaseConnection, FileWithPath } from '../types';
import { runPythonSnippet } from '../utils/pythonEngine';

export type IdeWorkerRequest =
  | {
      type: 'run_python';
      id: number;
      source: string;
      filePath: string;
      workspaceFiles: FileWithPath[];
      activeDatabase?: DatabaseConnection | null;
    }
  | {
      type: 'search_workspace';
      id: number;
      files: Array<{ id: string; path: string; name: string; content: string }>;
      query: string;
      caseSensitive: boolean;
      regex: boolean;
      maxMatches?: number;
    };

export interface WorkspaceSearchHit {
  fileId: string;
  filePath: string;
  line: number; // 1-based
  col: number; // 1-based
  preview: string;
}

export type IdeWorkerResponse =
  | {
      type: 'run_python_result';
      id: number;
      output: string;
      ok: boolean;
      elapsedMs: number;
    }
  | {
      type: 'search_workspace_result';
      id: number;
      hits: WorkspaceSearchHit[];
      error?: string;
    };

const ctx = self as unknown as Worker;

ctx.onmessage = (event: MessageEvent<IdeWorkerRequest>) => {
  const msg = event.data;

  if (msg.type === 'run_python') {
    try {
      const res = runPythonSnippet(
        msg.source,
        msg.filePath,
        msg.workspaceFiles,
        msg.activeDatabase
      );
      const reply: IdeWorkerResponse = {
        type: 'run_python_result',
        id: msg.id,
        output: res.output,
        ok: res.ok,
        elapsedMs: res.elapsedMs,
      };
      ctx.postMessage(reply);
    } catch (err) {
      const reply: IdeWorkerResponse = {
        type: 'run_python_result',
        id: msg.id,
        output: `Worker Execution Error: ${err instanceof Error ? err.message : String(err)}`,
        ok: false,
        elapsedMs: 1,
      };
      ctx.postMessage(reply);
    }
    return;
  }

  if (msg.type === 'search_workspace') {
    const q = msg.query.trim();
    if (!q) {
      ctx.postMessage({ type: 'search_workspace_result', id: msg.id, hits: [] } satisfies IdeWorkerResponse);
      return;
    }
    const maxMatches = msg.maxMatches ?? 300;
    let rx: RegExp;
    try {
      const pattern = msg.regex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      rx = new RegExp(pattern, msg.caseSensitive ? 'g' : 'gi');
    } catch (err) {
      ctx.postMessage({
        type: 'search_workspace_result',
        id: msg.id,
        hits: [],
        error: err instanceof Error ? err.message : 'Invalid regex',
      } satisfies IdeWorkerResponse);
      return;
    }

    const hits: WorkspaceSearchHit[] = [];
    for (const file of msg.files) {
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

    ctx.postMessage({ type: 'search_workspace_result', id: msg.id, hits } satisfies IdeWorkerResponse);
  }
};
