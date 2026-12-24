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

/**
 * Returns true when running inside the compiled Tauri v2 native desktop webview.
 */
export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.__TAURI_INTERNALS__ || w.__TAURI__);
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

export async function tauriRunShellCommand(
  command: string,
  cwd?: string
): Promise<ShellExecResult> {
  if (!isTauriRuntime()) {
    throw new Error('Native OS shell requires the Tauri desktop runtime (`npm run tauri:dev`).');
  }
  return invoke<ShellExecResult>('run_shell_command', { command, cwd: cwd ?? null });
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
