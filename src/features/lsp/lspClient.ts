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

interface NativeMasonRow {
  id: LspServerId;
  installed: boolean;
  source: 'mason' | 'system' | 'none';
  binaryPath: string | null;
  installDir: string;
}

function toServerStatus(row: NativeMasonRow): LspServerStatus {
  return {
    id: row.id,
    installed: row.installed,
    running: false,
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
      const rows = await invoke<NativeMasonRow[]>('mason_list_installed');
      return {
        ok: true,
        lspRoot: '~/.mindforge/lsp',
        servers: rows.map(toServerStatus),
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

export async function restartLspServers(serverId?: LspServerId): Promise<{ ok: boolean; message: string }> {
  if (isTauriRuntime()) {
    return { ok: true, message: serverId ? `✓ ${serverId} refreshed` : '✓ LSP refreshed' };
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
