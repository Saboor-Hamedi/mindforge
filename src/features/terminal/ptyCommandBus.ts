/**
 * @file src/features/terminal/ptyCommandBus.ts
 * @description Lightweight dispatch bus allowing IDE actions (such as "Run Active File")
 * to execute commands directly inside the active live native xterm PTY session—even if
 * the terminal drawer is just booting for the first time.
 */
import type { CodeLanguage } from '../../types';

export interface ActivePtyHandle {
  writeLine: (cmd: string) => void;
  profileId: string;
}

let activeHandle: ActivePtyHandle | null = null;
let pendingQueue: Array<(profileId: string) => string> = [];

export function registerActivePtyHandle(handle: ActivePtyHandle): () => void {
  activeHandle = handle;
  if (pendingQueue.length > 0) {
    const drained = pendingQueue.splice(0, pendingQueue.length);
    // Give the shell a brief beat to finish painting its initial prompt before sending
    window.setTimeout(() => {
      if (activeHandle !== handle) return;
      for (const buildCmd of drained) {
        const cmd = buildCmd(handle.profileId);
        if (cmd) handle.writeLine(cmd);
      }
    }, 220);
  }
  return () => {
    if (activeHandle === handle) {
      activeHandle = null;
    }
  };
}

/**
 * Dispatches a shell command to the active native PTY.
 * Accepts a builder function receiving the active shell profile id (`pwsh`, `powershell`, `git-bash`, `cmd`, `zsh`, `bash`, etc.)
 * so quoting and invocation syntax always match the user's running shell.
 */
export function dispatchToLivePty(buildCommand: (profileId: string) => string): void {
  if (activeHandle) {
    const cmd = buildCommand(activeHandle.profileId);
    if (cmd) activeHandle.writeLine(cmd);
    return;
  }
  pendingQueue.push(buildCommand);
}

function quoteForShell(value: string, isPowerShell: boolean): string {
  if (isPowerShell) {
    return `'${value.replace(/'/g, "''")}'`;
  }
  return `"${value.replace(/"/g, '\\"')}"`;
}

export function buildRunCommandForShell(params: {
  relPath: string;
  language: CodeLanguage;
  activePythonPath?: string | null;
  profileId: string;
}): string | null {
  const { relPath, language, activePythonPath, profileId } = params;
  const lower = profileId.toLowerCase();
  const isPowerShell = lower === 'pwsh' || lower === 'powershell' || lower === 'ps';
  const isWinPlatform =
    typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('win');
  const normPath = isPowerShell || lower === 'cmd' ? relPath.replace(/\//g, '\\') : relPath.replace(/\\/g, '/');
  const quotedFile = quoteForShell(normPath, isPowerShell);

  if (language === 'python') {
    const pyBin = activePythonPath?.trim()
      ? isPowerShell
        ? `& ${quoteForShell(activePythonPath.trim(), true)}`
        : quoteForShell(activePythonPath.trim(), false)
      : isWinPlatform && lower !== 'wsl'
        ? 'python'
        : 'python3';
    return `${pyBin} ${quotedFile}`;
  }

  if (language === 'typescript') {
    return `npx tsx ${quotedFile}`;
  }

  if (language === 'javascript') {
    return `node ${quotedFile}`;
  }

  if (language === 'bash') {
    return `bash ${quotedFile}`;
  }

  if (language === 'rust') {
    return 'cargo run';
  }

  if (language === 'lua') {
    return `lua ${quotedFile}`;
  }

  const ext = relPath.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'go') {
    return `go run ${quotedFile}`;
  }
  if (ext === 'rb') {
    return `ruby ${quotedFile}`;
  }
  if (ext === 'c') {
    const out = isPowerShell ? '.\\a.exe' : './a.out';
    return `cc ${quotedFile} -o a.out && ${out}`;
  }
  if (ext === 'cpp' || ext === 'cc' || ext === 'cxx') {
    const out = isPowerShell ? '.\\a.exe' : './a.out';
    return `c++ -std=c++17 ${quotedFile} -o a.out && ${out}`;
  }

  return null;
}
