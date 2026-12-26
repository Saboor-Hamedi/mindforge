/**
 * @file src/features/lsp/lspClient.ts
 * @description Frontend client for MF IDE's Mason-style LSP Manager and live JSON-RPC stdio bridge.
 * Falls back gracefully when running in static browser preview without a local server.
 */
import { CodeDiagnostic, CodeLanguage } from '../../types';
import { LspServerId, LspServerStatus, MASON_LSP_SERVERS } from './lspRegistry';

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
        message: 'Local LSP bridge unavailable — start MF IDE with `npm run dev` to install Mason LSP servers.',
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
        message: 'Local LSP bridge unavailable — start MF IDE with `npm run dev` to uninstall Mason LSP servers.',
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

export async function restartLspServers(serverId?: LspServerId): Promise<{ ok: boolean; message: string }> {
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
