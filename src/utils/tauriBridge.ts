import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';

export interface NativeFsEntry {
  path: string;
  name: string;
  isDir: boolean;
  content: string | null;
}

export interface ShellExecResult {
  ok: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface NativeSystemInfo {
  os: string;
  arch: string;
  appDataDir: string;
  cwd: string;
}

export interface PythonEnvInfo {
  id: string;
  name: string;
  kind: 'conda' | 'venv' | 'system';
  path: string;
  version: string | null;
}

export async function detectPythonEnvs(workspaceRoot?: string | null): Promise<PythonEnvInfo[]> {
  if (isTauriRuntime()) {
    try {
      return await invoke<PythonEnvInfo[]>('detect_python_envs', {
        workspaceRoot: workspaceRoot ?? null,
      });
    } catch {
      // fall through to HTTP bridge
    }
  }
  try {
    const resp = await fetch('/api/python/envs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceRoot: workspaceRoot ?? null }),
    });
    if (!resp.ok) return [];
    const data = (await resp.json()) as { envs?: PythonEnvInfo[] };
    return Array.isArray(data.envs) ? data.envs : [];
  } catch {
    return [];
  }
}

export interface StreamPythonCallbacks {
  onStart?: (info: { runId: string; pid: number | null }) => void;
  onStdout?: (chunk: string) => void;
  onStderr?: (chunk: string) => void;
  onExit?: (info: { exitCode: number; stopped: boolean }) => void;
}

/**
 * Stop a running Python / FastAPI / Uvicorn process tree on the local server.
 */
export async function stopRealPythonScript(runId?: string | null): Promise<boolean> {
  try {
    const resp = await fetch('/api/python/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runId: runId ?? '' }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

/**
 * Stream Python stdout/stderr in real time via SSE (essential for FastAPI / Uvicorn / Flask servers).
 * Returns `true` if handled by the local server, or `false` if unavailable (caller should fall back).
 */
export async function streamRealPythonScript(
  opts: {
    runId: string;
    pythonPath?: string | null;
    scriptPath?: string | null;
    code?: string | null;
    cwd?: string | null;
    signal?: AbortSignal;
  },
  callbacks: StreamPythonCallbacks
): Promise<boolean> {
  let resp: Response;
  try {
    resp = await fetch('/api/python/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        runId: opts.runId,
        pythonPath: opts.pythonPath ?? null,
        scriptPath: opts.scriptPath ?? null,
        code: opts.code ?? null,
        cwd: opts.cwd ?? null,
      }),
      signal: opts.signal,
    });
  } catch {
    return false;
  }

  const ct = (resp.headers.get('content-type') ?? '').toLowerCase();
  if (!resp.ok || !resp.body || !ct.includes('text/event-stream')) {
    return false;
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';

      for (const frame of frames) {
        const line = frame.split('\n').find((l) => l.startsWith('data:'));
        if (!line) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;
        try {
          const evt = JSON.parse(jsonStr) as {
            type?: string;
            runId?: string;
            pid?: number | null;
            text?: string;
            exitCode?: number;
            stopped?: boolean;
          };
          if (evt.type === 'start') {
            callbacks.onStart?.({ runId: evt.runId ?? opts.runId, pid: evt.pid ?? null });
          } else if (evt.type === 'stdout' && typeof evt.text === 'string') {
            callbacks.onStdout?.(evt.text);
          } else if (evt.type === 'stderr' && typeof evt.text === 'string') {
            callbacks.onStderr?.(evt.text);
          } else if (evt.type === 'exit') {
            callbacks.onExit?.({
              exitCode: typeof evt.exitCode === 'number' ? evt.exitCode : 0,
              stopped: Boolean(evt.stopped),
            });
          }
        } catch {
          // ignore malformed SSE chunk
        }
      }
    }
  } catch (err) {
    if (opts.signal?.aborted) {
      callbacks.onExit?.({ exitCode: 130, stopped: true });
    } else if (err instanceof Error) {
      callbacks.onStderr?.(`${err.message}\n`);
      callbacks.onExit?.({ exitCode: 1, stopped: false });
    }
  }

  return true;
}

export async function runRealPythonScript(opts: {
  pythonPath?: string | null;
  scriptPath?: string | null;
  code?: string | null;
  cwd?: string | null;
}): Promise<ShellExecResult | null> {
  if (isTauriRuntime()) {
    try {
      return await invoke<ShellExecResult>('run_python_script', {
        pythonPath: opts.pythonPath ?? null,
        scriptPath: opts.scriptPath ?? null,
        code: opts.code ?? null,
        cwd: opts.cwd ?? null,
      });
    } catch {
      // fall through
    }
  }
  try {
    const resp = await fetch('/api/python/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts),
    });
    if (!resp.ok) return null;
    return (await resp.json()) as ShellExecResult;
  } catch {
    return null;
  }
}

/**
 * Returns true when running inside the compiled Tauri v2 native desktop webview.
 */
export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.__TAURI_INTERNALS__ || w.__TAURI__);
}

/**
 * Open a brand-new isolated MF IDE window (with no project loaded inside).
 * Synchronous in browser mode so `window.open` preserves user-gesture activation
 * and is never blocked as an async popup; uses Tauri v2 `WebviewWindow` on desktop.
 */
export function openNewIdeWindow(url: string): boolean {
  if (isTauriRuntime()) {
    void import('@tauri-apps/api/webviewWindow')
      .then(({ WebviewWindow }) => {
        const label = `mf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const win = new WebviewWindow(label, {
          url,
          title: 'MF IDE',
          width: 1280,
          height: 820,
          minWidth: 960,
          minHeight: 640,
          center: true,
          decorations: false,
          shadow: true,
        });
        win.once('tauri://error', () => {
          window.open(url, '_blank', 'noopener,noreferrer');
        });
      })
      .catch(() => {
        window.open(url, '_blank', 'noopener,noreferrer');
      });
    return true;
  }
  try {
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    return Boolean(opened);
  } catch {
    return false;
  }
}

export async function openExternalUrl(url: string): Promise<boolean> {
  if (!/^https?:\/\//i.test(url)) return false;
  if (isTauriRuntime()) {
    try {
      await invoke<void>('open_in_browser', { target: url });
      return true;
    } catch {
      // fall through to window.open fallback
    }
  }
  try {
    return Boolean(window.open(url, '_blank', 'noopener,noreferrer'));
  } catch {
    return false;
  }
}

export async function tauriGetSystemInfo(): Promise<NativeSystemInfo | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<NativeSystemInfo>('get_system_info');
  } catch {
    return null;
  }
}

export async function tauriReadWorkspaceDir(rootPath: string): Promise<NativeFsEntry[]> {
  if (!isTauriRuntime()) {
    throw new Error('Native filesystem access requires the Tauri desktop runtime (`npm run tauri:dev`).');
  }
  return invoke<NativeFsEntry[]>('read_workspace_dir', { rootPath });
}

export async function tauriReadTextFile(filePath: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error('Native file read requires the Tauri desktop runtime.');
  }
  return invoke<string>('read_text_file', { filePath });
}

export async function tauriWriteTextFile(filePath: string, content: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>('write_text_file', { filePath, content });
}

export async function tauriDeleteFsPath(targetPath: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>('delete_fs_path', { targetPath });
}

export async function tauriCreateDirPath(dirPath: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>('create_dir_path', { dirPath });
}

export async function tauriRenameFsPath(fromPath: string, toPath: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>('rename_fs_path', { fromPath, toPath });
}

export async function tauriPickFolderDialog(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  return invoke<string | null>('pick_folder_dialog');
}

// Unified filesystem helpers (use Tauri IPC when available, otherwise local Express /api/fs bridge)
export function joinDiskPath(root: string, relPath: string): string {
  const sep = root.includes('\\') ? '\\' : '/';
  const cleanRoot = root.replace(/[\\/]+$/, '');
  const cleanRel = relPath.replace(/^[\\/]+/, '').replace(/[\\/]+/g, sep);
  return cleanRel ? `${cleanRoot}${sep}${cleanRel}` : cleanRoot;
}

export async function fsGetInfo(): Promise<{ homeDir: string; defaultProjectsDir: string; cwd: string }> {
  try {
    const resp = await fetch('/api/fs/info');
    if (resp.ok) {
      return (await resp.json()) as { homeDir: string; defaultProjectsDir: string; cwd: string };
    }
  } catch {
    // ignore
  }
  const sys = await tauriGetSystemInfo();
  return {
    homeDir: sys?.cwd ?? '.',
    defaultProjectsDir: sys?.cwd ?? '.',
    cwd: sys?.cwd ?? '.',
  };
}

export async function fsPickFolder(): Promise<string | null> {
  if (isTauriRuntime()) {
    try {
      return await tauriPickFolderDialog();
    } catch {
      // fall through to HTTP bridge
    }
  }
  const resp = await fetch('/api/fs/pick-folder', { method: 'POST' });
  if (!resp.ok) return null;
  const data = (await resp.json()) as { path?: string | null };
  return data.path ?? null;
}

export async function fsReadWorkspaceDir(rootPath: string): Promise<NativeFsEntry[]> {
  if (isTauriRuntime()) {
    try {
      await tauriCreateDirPath(rootPath);
      return await tauriReadWorkspaceDir(rootPath);
    } catch {
      // fall through to HTTP bridge
    }
  }
  const resp = await fetch('/api/fs/read-dir', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rootPath }),
  });
  const data = (await resp.json()) as { entries?: NativeFsEntry[]; error?: string };
  if (!resp.ok || data.error) throw new Error(data.error || 'Failed to read directory');
  return data.entries ?? [];
}

export async function fsReadTextFile(
  filePath: string,
  workspaceRoot?: string | null
): Promise<string | null> {
  if (isTauriRuntime()) {
    try {
      return await tauriReadTextFile(filePath);
    } catch {
      // fall through to HTTP bridge
    }
  }
  try {
    const resp = await fetch('/api/fs/read-file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath, rootPath: workspaceRoot ?? null }),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { content?: unknown };
    return typeof data.content === 'string' ? data.content : null;
  } catch {
    return null;
  }
}

export async function fsWriteTextFile(filePath: string, content: string): Promise<void> {
  if (isTauriRuntime()) {
    try {
      await tauriWriteTextFile(filePath, content);
      return;
    } catch {
      // fall through to HTTP bridge
    }
  }
  await fetch('/api/fs/write-file', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filePath, content }),
  });
}

export async function fsWriteBinaryFile(
  filePath: string,
  dataUriOrBase64: string,
  rootPath?: string | null
): Promise<boolean> {
  try {
    const resp = await fetch('/api/fs/write-binary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filePath,
        rootPath: rootPath ?? undefined,
        base64: dataUriOrBase64,
      }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export async function fsCreateDir(dirPath: string): Promise<void> {
  if (isTauriRuntime()) {
    try {
      await tauriCreateDirPath(dirPath);
      return;
    } catch {
      // fall through
    }
  }
  await fetch('/api/fs/mkdir', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dirPath }),
  });
}

export async function fsRenamePath(fromPath: string, toPath: string): Promise<void> {
  if (isTauriRuntime()) {
    try {
      await tauriRenameFsPath(fromPath, toPath);
      return;
    } catch {
      // fall through
    }
  }
  await fetch('/api/fs/rename', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fromPath, toPath }),
  });
}

export async function fsDeletePath(targetPath: string): Promise<void> {
  if (isTauriRuntime()) {
    try {
      await tauriDeleteFsPath(targetPath);
      return;
    } catch {
      // fall through
    }
  }
  await fetch('/api/fs/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetPath }),
  });
}

export async function tauriRunShellCommand(
  command: string,
  cwd?: string
): Promise<ShellExecResult> {
  if (!isTauriRuntime()) {
    throw new Error('Native OS shell requires the Tauri desktop runtime (`npm run tauri:dev`).');
  }
  return invoke<ShellExecResult>('run_shell_command', { command, cwd: cwd ?? null });
}

/**
 * Invoke `git` directly via Rust (skips slow `bash -lc` / Oh My Posh login-shell startup).
 * Falls back transparently to `run_shell_command` if an older desktop binary is running.
 */
export async function tauriRunGitCommand(
  args: string[],
  cwd?: string
): Promise<ShellExecResult> {
  if (!isTauriRuntime()) {
    throw new Error('Native git requires the Tauri desktop runtime (`npm run tauri:dev`).');
  }
  try {
    return await invoke<ShellExecResult>('run_git_command', { args, cwd: cwd ?? null });
  } catch {
    const escaped = args
      .map((a) => (/[\s"'`$\\]/.test(a) ? `"${a.replace(/["\\`$]/g, '\\$&')}"` : a))
      .join(' ');
    return tauriRunShellCommand(`git ${escaped}`, cwd);
  }
}

/**
 * Open an HTML file in the system's default browser (Tauri desktop) or a new browser tab (web).
 * Automatically flushes latest unsaved buffer content to disk when a workspaceRoot is active
 * so sibling CSS/JS/image relative paths resolve cleanly.
 */
export async function openHtmlInBrowser(opts: {
  relPath?: string | null;
  htmlContent?: string;
  workspaceRoot?: string | null;
}): Promise<{ ok: boolean; target: string; error?: string }> {
  const { relPath, htmlContent = '', workspaceRoot } = opts;

  if (isTauriRuntime()) {
    let absPath: string | null = null;
    if (workspaceRoot && relPath) {
      absPath = joinDiskPath(workspaceRoot, relPath);
    } else {
      try {
        const info = await invoke<{ appDataDir?: string }>('get_system_info');
        const baseName = (relPath?.split(/[\\/]/).pop() || 'preview.html').replace(/[^A-Za-z0-9._-]/g, '_');
        if (info?.appDataDir) {
          absPath = joinDiskPath(info.appDataDir, `preview/${baseName.endsWith('.html') || baseName.endsWith('.htm') ? baseName : `${baseName}.html`}`);
        }
      } catch {
        absPath = null;
      }
    }

    if (absPath) {
      try {
        if (htmlContent || !workspaceRoot) {
          await tauriWriteTextFile(absPath, htmlContent);
        }
        await invoke<void>('open_in_browser', { target: absPath });
        return { ok: true, target: absPath };
      } catch (err) {
        // Fallback to shell `start` if an older Rust binary hasn't compiled `open_in_browser` yet
        try {
          await tauriRunShellCommand(`start "" "${absPath}"`, workspaceRoot ?? undefined);
          return { ok: true, target: absPath };
        } catch {
          return {
            ok: false,
            target: absPath,
            error: err instanceof Error ? err.message : String(err),
          };
        }
      }
    }
  }

  try {
    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    if (opened) return { ok: true, target: relPath || 'preview.html' };
    return { ok: false, target: relPath || 'preview.html', error: 'Popup blocked by browser' };
  } catch (err) {
    return {
      ok: false,
      target: relPath || 'preview.html',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function tauriSetWindowTitle(title: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().setTitle(title);
  } catch {
    // ignore outside desktop window
  }
}

export async function tauriToggleFullscreen(fullscreen: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().setFullscreen(fullscreen);
  } catch {
    // ignore outside desktop window
  }
}

export async function tauriMinimizeWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().minimize();
  } catch {
    // ignore outside desktop window
  }
}

export async function tauriToggleMaximizeWindow(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    const win = getCurrentWindow();
    await win.toggleMaximize();
    return await win.isMaximized();
  } catch {
    return false;
  }
}

export async function tauriIsMaximized(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    return await getCurrentWindow().isMaximized();
  } catch {
    return false;
  }
}

export async function tauriCloseWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().close();
  } catch {
    // ignore outside desktop window
  }
}

export async function tauriStartDragging(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await getCurrentWindow().startDragging();
  } catch {
    // ignore outside desktop window
  }
}
