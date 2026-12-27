/**
 * @file src/features/lsp/lspClient.ts
 * @description Frontend client for MF IDE's Mason-style LSP Manager and live JSON-RPC stdio bridge.
 * Falls back gracefully when running in static browser preview without a local server.
 */
import { CodeDiagnostic, CodeLanguage } from '../../types';
import { isTauriRuntime } from '../../utils/tauriBridge';
import { LspServerId, LspServerStatus, MASON_LSP_SERVERS, findLspServerByQuery } from './lspRegistry';

export interface LspStatusResponse {
  ok: boolean;
  lspRoot: string;
  servers: LspServerStatus[];
}

export interface LspInstallResponse {
  ok: boolean;
  serverId: LspServerId;
  message: string;
  status?: LspServerStatus;
}

export interface LspCompletionResultItem {
  label: string;
  insertText: string;
  kind: string;
  detail?: string;
  documentation?: string;
  sortText?: string;
}

export interface LspHoverResult {
  ok: boolean;
  contents: string;
  serverId?: string;
}

export interface LspDefinitionLocation {
  filePath: string;
  uri: string;
  line: number;
  col: number;
}

export interface LspDefinitionResult {
  ok: boolean;
  locations: LspDefinitionLocation[];
  serverId?: string;
}

export interface LspTextEdit {
  startLine: number;
  startCol: number;
  endLine: number;
  endCol: number;
  newText: string;
}

export interface LspFileEdit {
  filePath: string;
  uri: string;
  edits: LspTextEdit[];
}

export interface LspRenameResult {
  ok: boolean;
  files: LspFileEdit[];
  error?: string;
}

export interface LspSessionInfo {
  serverId: string;
  language: string;
  workspaceRoot: string;
  pid: number;
  running: boolean;
}

export interface LspDiagnosticsEvent {
  serverId: string;
  uri: string;
  filePath: string;
  diagnostics: CodeDiagnostic[];
}

interface NativeMasonRow {
  id: LspServerId;
  installed: boolean;
  source: 'mason' | 'system' | 'none';
  binaryPath: string | null;
  installDir: string;
}

function toServerStatus(row: NativeMasonRow, runningIds?: Set<string>): LspServerStatus {
  return {
    id: row.id,
    installed: row.installed,
    running: runningIds ? runningIds.has(row.id) : false,
    source: row.source,
    binaryPath: row.binaryPath,
    installDir: row.installDir,
    lastError: null,
  };
}

async function safeJson<T>(resp: Response): Promise<T | null> {
  const ct = resp.headers.get('content-type') ?? '';
  if (!ct.toLowerCase().includes('application/json')) return null;
  const text = await resp.text();
  const trimmed = text.trimStart();
  if (!trimmed || trimmed.startsWith('<')) return null;
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    return null;
  }
}

export async function fetchLspStatus(): Promise<LspStatusResponse> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const [rows, activeSessions] = await Promise.all([
        invoke<NativeMasonRow[]>('mason_list_installed'),
        invoke<LspSessionInfo[]>('lsp_list_sessions').catch(() => [] as LspSessionInfo[]),
      ]);
      const runningIds = new Set(activeSessions.filter((s) => s.running).map((s) => s.serverId));
      return {
        ok: true,
        lspRoot: '~/.mindforge/lsp',
        servers: rows.map((row) => toServerStatus(row, runningIds)),
      };
    } catch {
      // Fall through to HTTP bridge if needed
    }
  }
  try {
    const resp = await fetch('/api/lsp/status');
    if (resp.ok) {
      const data = await safeJson<LspStatusResponse>(resp);
      if (data) return data;
    }
  } catch {
    // offline / static preview fallback
  }
  return {
    ok: false,
    lspRoot: '~/.mindforge/lsp',
    servers: MASON_LSP_SERVERS.map((s) => ({
      id: s.id,
      installed: false,
      running: false,
      source: 'none',
      binaryPath: null,
      installDir: `~/.mindforge/lsp/${s.id}`,
      lastError: null,
    })),
  };
}

export async function installLspServer(serverId: LspServerId): Promise<LspInstallResponse> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const row = await invoke<NativeMasonRow>('mason_install_server', { serverId });
      const label = findLspServerByQuery(serverId)?.name ?? serverId;
      return {
        ok: true,
        serverId,
        message: `✓ ${label} installed`,
        status: toServerStatus(row),
      };
    } catch (err) {
      return {
        ok: false,
        serverId,
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }
  try {
    const resp = await fetch('/api/lsp/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serverId }),
    });
    const data = await safeJson<LspInstallResponse>(resp);
    if (!data) {
      return {
        ok: false,
        serverId,
        message: 'LSP installer requires the MF IDE desktop app or local dev server.',
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      serverId,
      message: err instanceof Error ? err.message : 'LSP installer bridge unavailable',
    };
  }
}

export async function uninstallLspServer(serverId: LspServerId): Promise<LspInstallResponse> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const row = await invoke<NativeMasonRow>('mason_uninstall_server', { serverId });
      const label = findLspServerByQuery(serverId)?.name ?? serverId;
      return {
        ok: true,
        serverId,
        message: `✓ ${label} uninstalled`,
        status: toServerStatus(row),
      };
    } catch (err) {
      return {
        ok: false,
        serverId,
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }
  try {
    const resp = await fetch('/api/lsp/uninstall', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serverId }),
    });
    const data = await safeJson<LspInstallResponse>(resp);
    if (!data) {
      return {
        ok: false,
        serverId,
        message: 'LSP uninstaller requires the MF IDE desktop app or local dev server.',
      };
    }
    return data;
  } catch (err) {
    return {
      ok: false,
      serverId,
      message: err instanceof Error ? err.message : 'LSP uninstall failed',
    };
  }
}

export async function fetchLspSessions(): Promise<LspSessionInfo[]> {
  if (!isTauriRuntime()) return [];
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<LspSessionInfo[]>('lsp_list_sessions');
  } catch {
    return [];
  }
}

export async function restartLspServers(serverId?: LspServerId): Promise<{ ok: boolean; message: string }> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const count = await invoke<number>('lsp_restart', { serverId: serverId ?? null });
      return {
        ok: true,
        message:
          count > 0
            ? `✓ Restarted ${count} LSP session${count === 1 ? '' : 's'}`
            : serverId
              ? `✓ ${serverId} refreshed`
              : '✓ LSP refreshed',
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'LSP restart failed',
      };
    }
  }
  try {
    const resp = await fetch('/api/lsp/restart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ serverId: serverId ?? null }),
    });
    const data = await safeJson<{ ok: boolean; message: string }>(resp);
    return data ?? { ok: false, message: 'LSP bridge unavailable' };
  } catch {
    return { ok: false, message: 'LSP bridge unavailable' };
  }
}

export async function syncLspDocument(opts: {
  language: CodeLanguage;
  filePath: string;
  content: string;
  workspaceRoot?: string | null;
}): Promise<{ ok: boolean; diagnostics: CodeDiagnostic[]; serverId?: LspServerId }> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const res = await invoke<{
        ok: boolean;
        diagnostics: CodeDiagnostic[];
        serverId?: LspServerId | null;
      }>('lsp_sync_document', {
        language: opts.language,
        filePath: opts.filePath,
        content: opts.content,
        workspaceRoot: opts.workspaceRoot ?? null,
      });
      return {
        ok: res.ok,
        diagnostics: Array.isArray(res.diagnostics) ? res.diagnostics : [],
        serverId: res.serverId ?? undefined,
      };
    } catch {
      // fall through to HTTP bridge if available
    }
  }
  try {
    const resp = await fetch('/api/lsp/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts),
    });
    if (!resp.ok) return { ok: false, diagnostics: [] };
    const data = await safeJson<{ ok: boolean; diagnostics: CodeDiagnostic[]; serverId?: LspServerId }>(resp);
    return data ?? { ok: false, diagnostics: [] };
  } catch {
    return { ok: false, diagnostics: [] };
  }
}

export async function requestLspCompletion(opts: {
  language: CodeLanguage;
  filePath: string;
  content: string;
  line: number;
  character: number;
  workspaceRoot?: string | null;
}): Promise<LspCompletionResultItem[]> {
  if (!isTauriRuntime()) return [];
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<LspCompletionResultItem[]>('lsp_completion', {
      language: opts.language,
      filePath: opts.filePath,
      content: opts.content,
      line: opts.line,
      character: opts.character,
      workspaceRoot: opts.workspaceRoot ?? null,
    });
  } catch {
    return [];
  }
}

export async function requestLspHover(opts: {
  language: CodeLanguage;
  filePath: string;
  content: string;
  line: number;
  character: number;
  workspaceRoot?: string | null;
}): Promise<LspHoverResult> {
  if (!isTauriRuntime()) return { ok: false, contents: '' };
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<LspHoverResult>('lsp_hover', {
      language: opts.language,
      filePath: opts.filePath,
      content: opts.content,
      line: opts.line,
      character: opts.character,
      workspaceRoot: opts.workspaceRoot ?? null,
    });
  } catch {
    return { ok: false, contents: '' };
  }
}

export async function requestLspDefinition(opts: {
  language: CodeLanguage;
  filePath: string;
  content: string;
  line: number;
  character: number;
  workspaceRoot?: string | null;
}): Promise<LspDefinitionResult> {
  if (!isTauriRuntime()) return { ok: false, locations: [] };
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<LspDefinitionResult>('lsp_definition', {
      language: opts.language,
      filePath: opts.filePath,
      content: opts.content,
      line: opts.line,
      character: opts.character,
      workspaceRoot: opts.workspaceRoot ?? null,
    });
  } catch {
    return { ok: false, locations: [] };
  }
}

export async function requestLspRename(opts: {
  language: CodeLanguage;
  filePath: string;
  content: string;
  line: number;
  character: number;
  newName: string;
  workspaceRoot?: string | null;
}): Promise<LspRenameResult> {
  if (!isTauriRuntime()) return { ok: false, files: [], error: 'LSP rename requires desktop app' };
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<LspRenameResult>('lsp_rename', {
      language: opts.language,
      filePath: opts.filePath,
      content: opts.content,
      line: opts.line,
      character: opts.character,
      newName: opts.newName,
      workspaceRoot: opts.workspaceRoot ?? null,
    });
  } catch (err) {
    return {
      ok: false,
      files: [],
      error: err instanceof Error ? err.message : 'LSP rename failed',
    };
  }
}

export function subscribeLspDiagnostics(
  handler: (event: LspDiagnosticsEvent) => void
): () => void {
  if (!isTauriRuntime()) return () => {};
  let disposed = false;
  let unlisten: (() => void) | null = null;
  void import('@tauri-apps/api/event')
    .then(({ listen }) => listen<LspDiagnosticsEvent>('lsp:diagnostics', (ev) => {
      if (!disposed && ev.payload) handler(ev.payload);
    }))
    .then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    })
    .catch(() => {});
  return () => {
    disposed = true;
    unlisten?.();
  };
}

/** Reads `~/.mindforge/lsp/mason.log` (for Neovim `:MasonLog`). */
export async function fetchMasonLog(): Promise<string> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<string>('mason_read_log');
    } catch (err) {
      return `# Mason Log\nFailed reading mason.log: ${err instanceof Error ? err.message : String(err)}\n`;
    }
  }
  try {
    const resp = await fetch('/api/lsp/log');
    const data = await safeJson<{ content?: string }>(resp);
    if (data?.content) return data.content;
  } catch {
    // fallback
  }
  return '# Mason Log\n(No Mason installs logged yet — run :MasonInstall <package>)\n';
}

/** Runs live environment & Mason diagnostics (for Neovim `:checkhealth`). */
export async function fetchCheckHealth(): Promise<string> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<string>('run_checkhealth');
    } catch (err) {
      return `MF IDE :checkhealth error: ${err instanceof Error ? err.message : String(err)}\n`;
    }
  }
  try {
    const resp = await fetch('/api/health/check');
    const data = await safeJson<{ content?: string }>(resp);
    if (data?.content) return data.content;
  } catch {
    // fallback
  }
  return 'MF IDE :checkhealth\n- OK Web runtime active\n';
}
