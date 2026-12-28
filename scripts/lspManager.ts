/**
 * @file scripts/lspManager.ts
 * @description Real Mason-style LSP installer + JSON-RPC 2.0 stdio bridge for MF IDE.
 * Installs language servers into `~/.mindforge/lsp/<serverId>` without polluting user repos,
 * spawns them over stdio, runs the standard LSP `initialize` handshake, syncs buffers via
 * `textDocument/didOpen` + `textDocument/didChange`, and returns real `publishDiagnostics`.
 */
import { spawn, execFile, ChildProcessWithoutNullStreams } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { CodeDiagnostic, CodeLanguage } from '../src/types';
import { LspServerId, LspServerStatus, MASON_LSP_SERVERS } from '../src/features/lsp/lspRegistry';

const execFileAsync = promisify(execFile);
const IS_WIN = process.platform === 'win32';

/**
 * Spawn a CLI installer (npm/pip) safely on Windows & Unix.
 * On Node 20.12+/22/26 (CVE-2024-27980), spawning `.cmd`/`.bat` shims without
 * `shell: true` throws `spawn EINVAL` on Windows. Running with `shell: IS_WIN`
 * and `cwd: installDir` avoids both `EINVAL` and spaces-in-path issues.
 */
function sanitizedInstallerEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  // Strip npm 12+ allow-scripts env vars leaked by parent `npm run dev`
  for (const key of Object.keys(env)) {
    const lower = key.toLowerCase();
    if (lower.includes('allow_scripts') || lower === 'npm_config_ignore_scripts') {
      delete env[key];
    }
  }
  return env;
}

function runInstallerCommand(
  cmd: string,
  args: string[],
  opts: { cwd: string; timeoutMs?: number }
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: sanitizedInstallerEnv(),
      shell: IS_WIN,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill();
      } catch {
        // ignore
      }
      reject(new Error(`Timed out after ${Math.round((opts.timeoutMs ?? 180_000) / 1000)}s`));
    }, opts.timeoutMs ?? 180_000);

    child.stdout?.on('data', (d: Buffer) => {
      stdout += d.toString('utf8');
    });
    child.stderr?.on('data', (d: Buffer) => {
      stderr += d.toString('utf8');
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        const detail = (stderr || stdout).trim().split(/\r?\n/).slice(-3).join(' | ');
        reject(new Error(detail || `Exited with code ${code}`));
      }
    });
  });
}

export function getLspRootDir(): string {
  return path.join(os.homedir(), '.mindforge', 'lsp');
}

function getInstallDir(id: LspServerId): string {
  return path.join(getLspRootDir(), id);
}

async function whichBinary(cmd: string): Promise<string | null> {
  try {
    const finder = IS_WIN ? 'where' : 'which';
    const { stdout } = await execFileAsync(finder, [cmd], { timeout: 4000 });
    const first = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean);
    return first || null;
  } catch {
    return null;
  }
}

function resolveMasonBin(id: LspServerId, lang?: CodeLanguage): { cmd: string; args: string[] } | null {
  const dir = getInstallDir(id);
  const npmBin = path.join(dir, 'node_modules', '.bin');
  const ext = IS_WIN ? '.cmd' : '';

  if (id === 'pyright') {
    const bin = path.join(npmBin, `pyright-langserver${ext}`);
    if (fsSync.existsSync(bin)) return { cmd: bin, args: ['--stdio'] };
  }
  if (id === 'typescript-language-server') {
    const bin = path.join(npmBin, `typescript-language-server${ext}`);
    if (fsSync.existsSync(bin)) return { cmd: bin, args: ['--stdio'] };
  }
  if (id === 'vscode-langservers-extracted') {
    const binName =
      lang === 'css'
        ? `vscode-css-language-server${ext}`
        : lang === 'json'
          ? `vscode-json-language-server${ext}`
          : `vscode-html-language-server${ext}`;
    const bin = path.join(npmBin, binName);
    if (fsSync.existsSync(bin)) return { cmd: bin, args: ['--stdio'] };
  }
  if (id === 'emmet-language-server') {
    const bin = path.join(npmBin, `emmet-language-server${ext}`);
    if (fsSync.existsSync(bin)) return { cmd: bin, args: ['--stdio'] };
  }
  if (id === 'prettier') {
    const bin = path.join(npmBin, `prettier${ext}`);
    if (fsSync.existsSync(bin)) return { cmd: bin, args: [] };
  }
  if (id === 'ruff') {
    const winBin = path.join(dir, 'bin', 'ruff.exe');
    const unixBin = path.join(dir, 'bin', 'ruff');
    const directWin = path.join(dir, 'ruff.exe');
    if (fsSync.existsSync(winBin)) return { cmd: winBin, args: ['server'] };
    if (fsSync.existsSync(unixBin)) return { cmd: unixBin, args: ['server'] };
    if (fsSync.existsSync(directWin)) return { cmd: directWin, args: ['server'] };
  }
  // Dynamic fallback: detect any binary installed under node_modules/.bin
  if (fsSync.existsSync(npmBin)) {
    try {
      const bins = fsSync.readdirSync(npmBin).filter((f) => (IS_WIN ? f.endsWith('.cmd') : !f.endsWith('.ps1')));
      if (bins.length > 0) {
        return { cmd: path.join(npmBin, bins[0]), args: ['--stdio'] };
      }
    } catch {
      // ignore
    }
  }
  return null;
}

async function resolveServerBinary(
  id: LspServerId,
  lang?: CodeLanguage
): Promise<{ cmd: string; args: string[]; source: 'mason' | 'system' } | null> {
  const mason = resolveMasonBin(id, lang);
  if (mason) return { ...mason, source: 'mason' };

  if (id === 'pyright') {
    const sys = await whichBinary('pyright-langserver');
    if (sys) return { cmd: sys, args: ['--stdio'], source: 'system' };
  } else if (id === 'ruff') {
    const sys = await whichBinary('ruff');
    if (sys) return { cmd: sys, args: ['server'], source: 'system' };
  } else if (id === 'typescript-language-server') {
    const sys = await whichBinary('typescript-language-server');
    if (sys) return { cmd: sys, args: ['--stdio'], source: 'system' };
  } else if (id === 'vscode-langservers-extracted') {
    const binName =
      lang === 'css'
        ? 'vscode-css-language-server'
        : lang === 'json'
          ? 'vscode-json-language-server'
          : 'vscode-html-language-server';
    const sys = await whichBinary(binName);
    if (sys) return { cmd: sys, args: ['--stdio'], source: 'system' };
  } else if (id === 'lua-language-server') {
    const sys = await whichBinary('lua-language-server');
    if (sys) return { cmd: sys, args: [], source: 'system' };
  } else if (id === 'rust-analyzer') {
    const sys = await whichBinary('rust-analyzer');
    if (sys) return { cmd: sys, args: [], source: 'system' };
  }
  return null;
}

// ── REAL LSP JSON-RPC 2.0 STDIO SESSION ───────────────────────────────────────────────────

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

class LspSession {
  readonly serverId: LspServerId;
  readonly proc: ChildProcessWithoutNullStreams;
  private buffer: Buffer = Buffer.alloc(0);
  private nextId = 1;
  private pending = new Map<number, PendingRpc>();
  private openDocs = new Map<string, number>();
  readonly diagnosticsByUri = new Map<string, CodeDiagnostic[]>();
  private diagWaiters = new Map<string, Array<() => void>>();
  initialized = false;
  lastError: string | null = null;

  constructor(serverId: LspServerId, cmd: string, args: string[], cwd: string) {
    this.serverId = serverId;
    const needsShell = IS_WIN && /\.(cmd|bat)$/i.test(cmd);
    const spawnCmd = needsShell && cmd.includes(' ') ? `"${cmd}"` : cmd;
    this.proc = spawn(spawnCmd, args, {
      cwd,
      shell: needsShell,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    this.proc.stdout.on('data', (chunk: Buffer) => this.onStdout(chunk));
    this.proc.stderr.on('data', (chunk: Buffer) => {
      const msg = chunk.toString('utf8').trim();
      if (msg && msg.length < 300) this.lastError = msg;
    });
    this.proc.on('exit', () => {
      this.initialized = false;
      for (const [, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(new Error(`LSP ${serverId} exited`));
      }
      this.pending.clear();
    });
  }

  private onStdout(chunk: Buffer) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (true) {
      const headerEnd = this.buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) return;
      const header = this.buffer.subarray(0, headerEnd).toString('ascii');
      const m = header.match(/Content-Length:\s*(\d+)/i);
      if (!m) {
        this.buffer = this.buffer.subarray(headerEnd + 4);
        continue;
      }
      const len = parseInt(m[1], 10);
      const total = headerEnd + 4 + len;
      if (this.buffer.length < total) return;
      const body = this.buffer.subarray(headerEnd + 4, total).toString('utf8');
      this.buffer = this.buffer.subarray(total);
      try {
        const msg = JSON.parse(body) as {
          id?: number;
          method?: string;
          params?: unknown;
          result?: unknown;
          error?: { message?: string };
        };
        this.handleMessage(msg);
      } catch {
        // ignore malformed frame
      }
    }
  }

  private handleMessage(msg: {
    id?: number;
    method?: string;
    params?: unknown;
    result?: unknown;
    error?: { message?: string };
  }) {
    if (typeof msg.id === 'number' && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id)!;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(msg.error.message || 'LSP error'));
      else p.resolve(msg.result);
      return;
    }

    if (msg.method === 'textDocument/publishDiagnostics' && msg.params && typeof msg.params === 'object') {
      const p = msg.params as {
        uri?: string;
        diagnostics?: Array<{
          range?: { start?: { line?: number } };
          severity?: number;
          code?: string | number;
          source?: string;
          message?: string;
          tags?: number[];
        }>;
      };
      if (p.uri && Array.isArray(p.diagnostics)) {
        const mapped: CodeDiagnostic[] = p.diagnostics.slice(0, 60).map((d) => ({
          line: (d.range?.start?.line ?? 0) + 1,
          severity: d.severity === 1 ? 'error' : d.severity === 2 ? 'warning' : 'info',
          source: this.serverId === 'ruff' ? 'ruff' : this.serverId === 'lua-language-server' ? 'lua' : 'pyforge',
          code: d.code !== undefined ? String(d.code) : undefined,
          unused: Array.isArray(d.tags) && d.tags.includes(1),
          message: d.code ? `${d.code}: ${d.message ?? ''}` : (d.message ?? ''),
        }));
        this.diagnosticsByUri.set(p.uri, mapped);
        const waiters = this.diagWaiters.get(p.uri);
        if (waiters) {
          this.diagWaiters.delete(p.uri);
          waiters.forEach((fn) => fn());
        }
      }
    }
  }

  private writeFrame(payload: object) {
    const json = JSON.stringify(payload);
    const bytes = Buffer.byteLength(json, 'utf8');
    this.proc.stdin.write(`Content-Length: ${bytes}\r\n\r\n${json}`);
  }

  request(method: string, params: unknown, timeoutMs = 4500): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`LSP timeout: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.writeFrame({ jsonrpc: '2.0', id, method, params });
    });
  }

  notify(method: string, params: unknown) {
    this.writeFrame({ jsonrpc: '2.0', method, params });
  }

  async initialize(rootUri: string) {
    if (this.initialized) return;
    await this.request(
      'initialize',
      {
        processId: process.pid,
        rootUri,
        capabilities: {
          textDocument: {
            publishDiagnostics: { tagSupport: { valueSet: [1, 2] } },
            completion: { completionItem: { snippetSupport: false } },
          },
        },
      },
      6000
    );
    this.notify('initialized', {});
    this.initialized = true;
  }

  async syncDocument(uri: string, languageId: string, text: string): Promise<CodeDiagnostic[]> {
    const prevVer = this.openDocs.get(uri);
    const waiter = new Promise<void>((resolve) => {
      const t = setTimeout(resolve, 320);
      const list = this.diagWaiters.get(uri) ?? [];
      list.push(() => {
        clearTimeout(t);
        resolve();
      });
      this.diagWaiters.set(uri, list);
    });

    if (prevVer === undefined) {
      this.openDocs.set(uri, 1);
      this.notify('textDocument/didOpen', {
        textDocument: { uri, languageId, version: 1, text },
      });
    } else {
      const nextVer = prevVer + 1;
      this.openDocs.set(uri, nextVer);
      this.notify('textDocument/didChange', {
        textDocument: { uri, version: nextVer },
        contentChanges: [{ text }],
      });
    }

    await waiter;
    return this.diagnosticsByUri.get(uri) ?? [];
  }

  kill() {
    try {
      this.proc.kill();
    } catch {
      // ignore
    }
  }
}

const sessions = new Map<string, LspSession>();

export async function getAllLspStatus(): Promise<LspServerStatus[]> {
  const results: LspServerStatus[] = [];
  for (const spec of MASON_LSP_SERVERS) {
    const resolved = await resolveServerBinary(spec.id);
    const running = Array.from(sessions.values()).some(
      (s) => s.serverId === spec.id && s.initialized && !s.proc.killed
    );
    const activeSession = Array.from(sessions.values()).find((s) => s.serverId === spec.id);
    results.push({
      id: spec.id,
      installed: Boolean(resolved),
      running,
      source: resolved?.source ?? 'none',
      binaryPath: resolved?.cmd ?? null,
      installDir: getInstallDir(spec.id),
      lastError: activeSession?.lastError ?? null,
    });
  }
  return results;
}

export async function installServer(serverId: LspServerId): Promise<{
  ok: boolean;
  serverId: LspServerId;
  message: string;
  status?: LspServerStatus;
}> {
  const spec = MASON_LSP_SERVERS.find((s) => s.id === serverId);
  const displayName = spec?.name ?? serverId;
  const installer = spec?.installer ?? 'npm';
  const packages = spec?.packages ?? [serverId];

  const installDir = getInstallDir(serverId);
  await fs.mkdir(installDir, { recursive: true });

  if (installer === 'npm') {
    // Ensure a local package.json exists so `npm install` installs cleanly inside `installDir`
    // without needing `--prefix` (which can break on Windows paths with spaces).
    const pkgJsonPath = path.join(installDir, 'package.json');
    if (!fsSync.existsSync(pkgJsonPath)) {
      await fs.writeFile(
        pkgJsonPath,
        JSON.stringify({ name: `mf-lsp-${serverId.replace(/[^a-z0-9-]/gi, '-')}`, private: true }, null, 2),
        'utf8'
      );
    }
    const baseArgs = ['install', '--no-audit', '--no-fund', '--ignore-scripts', ...packages];
    try {
      await runInstallerCommand('npm', baseArgs, { cwd: installDir, timeoutMs: 180_000 });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('EALLOWSCRIPTS')) {
        // Retry with isolated clean npmrc if user's ~/.npmrc sets allow-scripts
        const cleanRc = path.join(installDir, '.npmrc-mason');
        await fs.writeFile(cleanRc, 'ignore-scripts=true\n', 'utf8');
        try {
          await runInstallerCommand(
            'npm',
            ['install', '--no-audit', '--no-fund', '--ignore-scripts', '--userconfig', cleanRc, '--globalconfig', cleanRc, ...packages],
            { cwd: installDir, timeoutMs: 180_000 }
          );
        } catch (retryErr) {
          const rMsg = retryErr instanceof Error ? retryErr.message : String(retryErr);
          return { ok: false, serverId, message: `${displayName} install failed: ${rMsg.slice(0, 140)}` };
        }
      } else {
        return { ok: false, serverId, message: `${displayName} install failed: ${msg.slice(0, 140)}` };
      }
    }
  } else if (installer === 'pip') {
    const existing = await whichBinary('ruff');
    if (!existing) {
      const pipCmd = (await whichBinary('pip')) || (await whichBinary('pip3')) || 'pip';
      try {
        await runInstallerCommand(
          pipCmd,
          ['install', '--upgrade', '--target', installDir, ...packages],
          { cwd: installDir, timeoutMs: 180_000 }
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          ok: false,
          serverId,
          message: `${displayName} install failed: ${msg.slice(0, 140)}`,
        };
      }
    }
  } else {
    const existing = await resolveServerBinary(serverId);
    if (!existing) {
      const hint =
        serverId === 'rust-analyzer'
          ? 'Run `rustup component add rust-analyzer` in Terminal'
          : 'Install `lua-language-server` via winget / brew / scoop and restart';
      return { ok: false, serverId, message: `${displayName} not found. ${hint}.` };
    }
  }

  const all = await getAllLspStatus();
  const status = all.find((s) => s.id === serverId);
  const installed = Boolean(status?.installed || resolveMasonBin(serverId));
  return {
    ok: installed,
    serverId,
    message: installed ? `✓ ${displayName} installed` : `${displayName} binary not found`,
    status,
  };
}

export async function uninstallServer(serverId: LspServerId): Promise<{
  ok: boolean;
  serverId: LspServerId;
  message: string;
  removedPath?: string;
  status?: LspServerStatus;
}> {
  let killed = 0;
  for (const [k, s] of sessions.entries()) {
    if (s.serverId === serverId) {
      try {
        s.kill();
      } catch {
        // ignore
      }
      sessions.delete(k);
      killed++;
    }
  }
  if (killed > 0) {
    // Allow OS file handles to close before removing the install folder.
    await new Promise((r) => setTimeout(r, 60));
  }
  const installDir = getInstallDir(serverId);
  const spec = MASON_LSP_SERVERS.find((s) => s.id === serverId);
  const displayName = spec?.name ?? serverId;
  try {
    let existed = false;
    try {
      await fs.access(installDir);
      existed = true;
    } catch {
      existed = false;
    }
    await fs.rm(installDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 80 });
    const all = await getAllLspStatus();
    const status = all.find((s) => s.id === serverId);
    if (status?.installed && status.source === 'system') {
      return {
        ok: true,
        serverId,
        removedPath: existed ? installDir : undefined,
        status,
        message: existed
          ? `Removed ${displayName} cache; system PATH binary remains`
          : `${displayName} is installed globally on system PATH`,
      };
    }
    return {
      ok: true,
      serverId,
      removedPath: existed ? installDir : undefined,
      status,
      message: existed ? `✓ ${displayName} uninstalled and removed from disk` : `✓ ${displayName} uninstalled`,
    };
  } catch (err) {
    return {
      ok: false,
      serverId,
      message: err instanceof Error ? err.message : 'Uninstall failed',
    };
  }
}

export function restartServers(serverId?: LspServerId | null): { ok: boolean; message: string } {
  let count = 0;
  for (const [k, s] of sessions.entries()) {
    if (!serverId || s.serverId === serverId) {
      s.kill();
      sessions.delete(k);
      count++;
    }
  }
  return {
    ok: true,
    message: count > 0 ? `✓ Restarted ${count} LSP` : '✓ LSP refreshed',
  };
}

function pickServerForLanguage(language: CodeLanguage): LspServerId | null {
  if (language === 'python') return 'pyright';
  if (language === 'typescript' || language === 'javascript') return 'typescript-language-server';
  if (language === 'html' || language === 'css' || language === 'json') return 'vscode-langservers-extracted';
  if (language === 'lua') return 'lua-language-server';
  if (language === 'rust') return 'rust-analyzer';
  return null;
}

export async function syncDocumentWithLsp(opts: {
  language: CodeLanguage;
  filePath: string;
  content: string;
  workspaceRoot?: string | null;
}): Promise<{ ok: boolean; diagnostics: CodeDiagnostic[]; serverId?: LspServerId }> {
  const serverId = pickServerForLanguage(opts.language);
  if (!serverId) return { ok: false, diagnostics: [] };

  const resolved = await resolveServerBinary(serverId, opts.language);
  if (!resolved) return { ok: false, diagnostics: [] };

  const rootDir = opts.workspaceRoot && fsSync.existsSync(opts.workspaceRoot) ? opts.workspaceRoot : process.cwd();
  const sessionKey = `${serverId}:${opts.language}:${rootDir}`;

  let session = sessions.get(sessionKey);
  if (!session || session.proc.killed) {
    session = new LspSession(serverId, resolved.cmd, resolved.args, rootDir);
    sessions.set(sessionKey, session);
    try {
      await session.initialize(pathToFileURL(rootDir).toString());
    } catch {
      session.kill();
      sessions.delete(sessionKey);
      return { ok: false, diagnostics: [] };
    }
  }

  const absFile = path.isAbsolute(opts.filePath)
    ? opts.filePath
    : path.join(rootDir, opts.filePath);
  const uri = pathToFileURL(absFile).toString();
  const diagnostics = await session.syncDocument(uri, opts.language, opts.content);
  return { ok: true, diagnostics, serverId };
}
