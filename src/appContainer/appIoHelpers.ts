/**
 * @file src/appContainer/appIoHelpers.ts
 * @description Pure IO & browser utility helpers for importing/exporting workspace files,
 * generating backup JSON downloads, and running security WebScans via `/api/scan`.
 * @calledBy src/appContainer/AppContainer.tsx
 * @collaborators
 *  - src/types.ts (ScanResult, WorkspaceNode, AppSettings)
 *  - src/utils/workspace.ts (sanitizeNodeName)
 *  - src/utils/storage.ts (todayKey)
 */
import { AppSettings, ScanResult, WorkspaceNode } from '../types';
import { sanitizeNodeName } from '../utils/workspace';
import { todayKey } from '../utils/storage';

/** Trigger a browser download for a single text/code file. */
export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Export the full IDE workspace (nodes, scans, settings) as a dated JSON backup. */
export function downloadWorkspaceBackup(
  nodes: WorkspaceNode[],
  scans: ScanResult[],
  settings: AppSettings
): void {
  const payload = JSON.stringify({ exportedAt: new Date().toISOString(), nodes, scans, settings }, null, 2);
  downloadTextFile(`mindforge-ide-backup-${todayKey()}.json`, payload, 'application/json');
}

/** Read a FileList or File[] into sanitized `{ name, content }` payloads. */
export async function readImportedFilePayloads(
  fileList: FileList | File[]
): Promise<Array<{ name: string; content: string }>> {
  const arr = Array.from(fileList);
  const payloads: Array<{ name: string; content: string }> = [];
  for (const f of arr) {
    const clean = sanitizeNodeName(f.name);
    if (!clean) continue;
    payloads.push({ name: clean, content: await f.text() });
  }
  return payloads;
}

/** Run a WebScan audit against the local Express bridge `/api/scan`. */
export async function postWebScan(
  url: string,
  opts: { full: boolean; probeForms: boolean; note: string }
): Promise<ScanResult> {
  const res = await fetch('/api/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, ...opts }),
  });
  const data = (await res.json()) as ScanResult & { error?: string };
  if (!res.ok) throw new Error(data.error || 'WebScan failed');
  return data;
}
