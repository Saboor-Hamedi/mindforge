/**
 * @file src/server/terminalShellManager.ts
 * @description Persistent high-speed shell session engine powering `/api/terminal/*`.
 * Keeps long-lived shell processes alive per session with sentinel framing,
 * sub-millisecond `.git/HEAD` branch reads, and idle pruning.
 */
import { ChildProcess, execFile, spawn } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface PendingTermTask {
  token: string;
  command: string;
  startedAt: number;
  onData: (stream: 'stdout' | 'stderr', chunk: string) => void;
  onDone: (info: { exitCode: number; cwd: string; gitBranch: string; elapsedMs: number }) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface PersistentShellSession {
  id: string;
  proc: ChildProcess;
  cwd: string;
  shellPath: string;
  shellLabel: string;
  profileLoaded: boolean;
  profileFiles: string[];
  stdoutBuf: string;
  active: PendingTermTask | null;
  queue: PendingTermTask[];
  lastUsed: number;
  alive: boolean;
}

export function createTerminalShellManager() {
  const persistentShells = new Map<string, PersistentShellSession>();
  let cachedBashInfo: { path: string; label: string; isWindowsGitBash: boolean } | null = null;
  let cachedOhMyPosh: boolean | null = null;

  const detectBashShell = async (): Promise<{ path: string; label: string; isWindowsGitBash: boolean }> => {
    if (cachedBashInfo) return cachedBashInfo;
    if (process.platform === 'win32') {
      const candidates = [
        'C:\\Program Files\\Git\\bin\\bash.exe',
        'C:\\Program Files\\Git\\usr\\bin\\bash.exe',
        'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
        path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'bin', 'bash.exe'),
        path.join(process.env.USERPROFILE || '', 'scoop', 'apps', 'git', 'current', 'bin', 'bash.exe'),
      ];
      for (const c of candidates) {
        if (!c) continue;
        const ok = await fs.access(c).then(() => true).catch(() => false);
        if (ok) {
          cachedBashInfo = { path: c, label: 'MINGW64', isWindowsGitBash: true };
          return cachedBashInfo;
        }
      }
      try {
        const { stdout } = await execFileAsync('where', ['bash.exe'], { timeout: 2000 });
        const found = stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
        if (found) {
          cachedBashInfo = { path: found, label: 'bash', isWindowsGitBash: found.toLowerCase().includes('git') };
          return cachedBashInfo;
        }
      } catch {
        // fallback below
      }
      cachedBashInfo = { path: 'cmd.exe', label: 'cmd', isWindowsGitBash: false };
      return cachedBashInfo;
    }

    const unixCandidates = process.platform === 'darwin'
      ? ['/opt/homebrew/bin/bash', '/usr/local/bin/bash', '/bin/bash', '/bin/zsh', '/bin/sh']
      : ['/usr/bin/bash', '/bin/bash', '/bin/sh'];
    for (const c of unixCandidates) {
      const ok = await fs.access(c).then(() => true).catch(() => false);
      if (ok) {
        const label = path.basename(c);
        cachedBashInfo = { path: c, label, isWindowsGitBash: false };
        return cachedBashInfo;
      }
    }
    cachedBashInfo = { path: '/bin/sh', label: 'sh', isWindowsGitBash: false };
    return cachedBashInfo;
  };

  const detectProfileFiles = async (): Promise<string[]> => {
    const homeDir = os.homedir();
    const candidates = ['.bash_profile', '.bashrc', '.profile'];
    const found: string[] = [];
    for (const name of candidates) {
      const full = path.join(homeDir, name);
      const ok = await fs.access(full).then(() => true).catch(() => false);
      if (ok) found.push(full);
    }
    return found;
  };

  // Sub-millisecond .git/HEAD reader — avoids spawning a `git` subprocess on every terminal command
  const readGitBranchFast = (startDir: string): string => {
    try {
      let dir = startDir;
      for (let i = 0; i < 8; i++) {
        const headPath = path.join(dir, '.git', 'HEAD');
        if (fsSync.existsSync(headPath)) {
          const raw = fsSync.readFileSync(headPath, 'utf8').trim();
          if (raw.startsWith('ref: refs/heads/')) {
            return raw.slice('ref: refs/heads/'.length).trim();
          }
          if (/^[0-9a-f]{7,40}$/i.test(raw)) {
            return raw.slice(0, 7);
          }
          return '';
        }
        const parent = path.dirname(dir);
        if (parent === dir) break;
        dir = parent;
      }
    } catch {
      // ignore missing/unreadable git metadata
    }
    return '';
  };

  const checkOhMyPosh = async (): Promise<boolean> => {
    if (cachedOhMyPosh === null) {
      try {
        const finder = process.platform === 'win32' ? 'where' : 'which';
        await execFileAsync(finder, ['oh-my-posh'], { timeout: 1200 });
        cachedOhMyPosh = true;
      } catch {
        cachedOhMyPosh = false;
      }
    }
    return cachedOhMyPosh;
  };

  const flushShellQueue = (session: PersistentShellSession) => {
    if (!session.alive || session.active || session.queue.length === 0) return;
    const task = session.queue.shift()!;
    session.active = task;
    session.lastUsed = Date.now();
    // Ultra-fast sentinel wrapper: zero subshell forks (git branch is read directly from .git/HEAD in Node!)
    const sentinel = `__MF_END_${task.token}__`;
    const wrapped =
      `{\n${task.command}\n}\n` +
      `__mf_ec=$?\n` +
      `printf '\\n${sentinel}:%d:%s\\n' "$__mf_ec" "$PWD"\n`;
    try {
      session.proc.stdin?.write(wrapped);
    } catch {
      clearTimeout(task.timer);
      session.active = null;
      task.onDone({ exitCode: 1, cwd: session.cwd, gitBranch: '', elapsedMs: Date.now() - task.startedAt });
      flushShellQueue(session);
    }
  };

  const getOrCreateShellSession = async (
    sessionId: string,
    requestedCwd?: string
  ): Promise<PersistentShellSession> => {
    const existing = persistentShells.get(sessionId);
    if (existing && existing.alive && !existing.proc.killed) {
      existing.lastUsed = Date.now();
      return existing;
    }
    if (existing) {
      try { existing.proc.kill(); } catch { /* ignore */ }
      persistentShells.delete(sessionId);
    }

    const shellInfo = await detectBashShell();
    const profileFiles = await detectProfileFiles();
    let startCwd = process.cwd();
    if (requestedCwd && requestedCwd.trim()) {
      const ok = await fs.access(requestedCwd.trim()).then(() => true).catch(() => false);
      if (ok) startCwd = requestedCwd.trim();
    }

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      TERM: 'xterm-256color',
      CLICOLOR: '1',
      FORCE_COLOR: '1',
      PYTHONUNBUFFERED: '1',
      GIT_PAGER: 'cat',
      PAGER: 'cat',
      HISTSIZE: '2000',
      ...(shellInfo.isWindowsGitBash ? { MSYSTEM: 'MINGW64' } : {}),
    };

    const lowerShellPath = shellInfo.path.toLowerCase();
    const isBashShell = lowerShellPath.includes('bash');
    const isZshShell = lowerShellPath.includes('zsh');
    const shellArgs = isBashShell ? ['--noprofile', '--norc'] : isZshShell ? ['-f'] : [];
    const proc = spawn(shellInfo.path, shellArgs, {
      cwd: startCwd,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env,
    });

    const session: PersistentShellSession = {
      id: sessionId,
      proc,
      cwd: startCwd,
      shellPath: shellInfo.path,
      shellLabel: shellInfo.label,
      profileLoaded: profileFiles.length > 0,
      profileFiles,
      stdoutBuf: '',
      active: null,
      queue: [],
      lastUsed: Date.now(),
      alive: true,
    };

    const drainAll = (exitCode: number) => {
      session.alive = false;
      if (session.active) {
        const t = session.active;
        session.active = null;
        clearTimeout(t.timer);
        t.onDone({ exitCode, cwd: session.cwd, gitBranch: '', elapsedMs: Date.now() - t.startedAt });
      }
      while (session.queue.length > 0) {
        const q = session.queue.shift()!;
        clearTimeout(q.timer);
        q.onDone({ exitCode, cwd: session.cwd, gitBranch: '', elapsedMs: Date.now() - q.startedAt });
      }
      persistentShells.delete(sessionId);
    };

    proc.on('error', () => drainAll(127));

    if (isBashShell) {
      const initCmds = [
        'shopt -s expand_aliases 2>/dev/null || true',
        'export LS_COLORS="${LS_COLORS:-di=1;34:ln=1;36:so=1;35:pi=33:ex=1;32}"',
        "alias ls='ls --color=auto' 2>/dev/null || true",
        "alias grep='grep --color=auto' 2>/dev/null || true",
        "alias ll='ls -la --color=auto' 2>/dev/null || true",
        "alias la='ls -A --color=auto' 2>/dev/null || true",
      ].join('\n') + '\n';
      try {
        proc.stdin?.write(initCmds);
      } catch {
        // ignore init failure
      }
    }

    proc.stdout?.on('data', (chunk: Buffer) => {
      const task = session.active;
      if (!task) return;
      session.stdoutBuf += chunk.toString('utf8');
      const sentinel = `__MF_END_${task.token}__`;
      const marker = `${sentinel}:`;
      const idx = session.stdoutBuf.indexOf(marker);
      if (idx === -1) {
        const prefixIdx = session.stdoutBuf.lastIndexOf('__MF_');
        if (prefixIdx === -1) {
          let hold = 0;
          for (const tail of ['__MF', '__M', '__', '_']) {
            if (session.stdoutBuf.endsWith(tail)) {
              hold = tail.length;
              break;
            }
          }
          const safeLen = session.stdoutBuf.length - hold;
          if (safeLen > 0) {
            const emit = session.stdoutBuf.slice(0, safeLen);
            session.stdoutBuf = session.stdoutBuf.slice(safeLen);
            task.onData('stdout', emit);
          }
        } else if (prefixIdx > 0) {
          const emit = session.stdoutBuf.slice(0, prefixIdx);
          session.stdoutBuf = session.stdoutBuf.slice(prefixIdx);
          task.onData('stdout', emit);
        }
        return;
      }

      const endLineIdx = session.stdoutBuf.indexOf('\n', idx);
      if (endLineIdx === -1) return;

      const beforeRaw = session.stdoutBuf.slice(0, idx);
      const beforeClean = beforeRaw.endsWith('\n') ? beforeRaw.slice(0, -1) : beforeRaw;
      if (beforeClean) task.onData('stdout', beforeClean);

      const metaLine = session.stdoutBuf.slice(idx + marker.length, endLineIdx).trim();
      session.stdoutBuf = session.stdoutBuf.slice(endLineIdx + 1);

      const firstColon = metaLine.indexOf(':');
      const exitCode = firstColon >= 0 ? Number(metaLine.slice(0, firstColon)) || 0 : 0;
      const nextCwd =
        firstColon >= 0 ? metaLine.slice(firstColon + 1).trim() || session.cwd : session.cwd;
      session.cwd = nextCwd;
      const gitBranch = readGitBranchFast(nextCwd);

      clearTimeout(task.timer);
      session.active = null;
      task.onDone({ exitCode, cwd: nextCwd, gitBranch, elapsedMs: Date.now() - task.startedAt });
      flushShellQueue(session);
    });

    proc.stderr?.on('data', (chunk: Buffer) => {
      const task = session.active;
      if (!task) return;
      task.onData('stderr', chunk.toString('utf8'));
    });

    proc.on('exit', () => drainAll(130));

    persistentShells.set(sessionId, session);
    return session;
  };

  // Prune idle terminal sessions every 5 minutes (sessions unused > 45 minutes)
  setInterval(() => {
    const cutoff = Date.now() - 45 * 60 * 1000;
    for (const [id, sess] of persistentShells) {
      if (!sess.active && sess.lastUsed < cutoff) {
        try { sess.proc.kill(); } catch { /* ignore */ }
        persistentShells.delete(id);
      }
    }
  }, 5 * 60 * 1000).unref?.();

  return {
    persistentShells,
    detectBashShell,
    detectProfileFiles,
    readGitBranchFast,
    checkOhMyPosh,
    flushShellQueue,
    getOrCreateShellSession,
  };
}

export type TerminalShellManager = ReturnType<typeof createTerminalShellManager>;
