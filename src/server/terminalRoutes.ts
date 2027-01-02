/**
 * @file src/server/terminalRoutes.ts
 * @description Express router for terminal profile discovery, SSE streaming execution,
 * interruption, cwd path resolution, and tab completion (`/api/terminal/*`).
 */
import express from 'express';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { PendingTermTask, TerminalShellManager } from './terminalShellManager.ts';

export function createTerminalRouter(shellManager: TerminalShellManager) {
  const router = express.Router();
  const {
    persistentShells,
    detectBashShell,
    detectProfileFiles,
    readGitBranchFast,
    checkOhMyPosh,
    flushShellQueue,
    getOrCreateShellSession,
  } = shellManager;

  router.get('/api/terminal/profiles', async (_req, res) => {
    const profiles: Array<{
      id: string;
      name: string;
      path: string;
      args: string[];
      icon: string;
      isDefault: boolean;
    }> = [];
    const seen = new Set<string>();
    const add = (id: string, name: string, p: string, args: string[], icon: string) => {
      if (seen.has(id)) return;
      seen.add(id);
      profiles.push({ id, name, path: p, args, icon, isDefault: profiles.length === 0 });
    };
    const isFile = async (p: string): Promise<boolean> => {
      try {
        const st = await fs.stat(p);
        return st.isFile();
      } catch {
        return false;
      }
    };
    const findFirstFile = async (candidates: string[]): Promise<string | null> => {
      for (const c of candidates) {
        if (await isFile(c)) return c;
      }
      return null;
    };
    const pathDirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
    const findInPath = async (bin: string): Promise<string | null> => {
      for (const d of pathDirs) {
        const full = path.join(d, bin);
        if (await isFile(full)) return full;
      }
      return null;
    };

    if (process.platform === 'win32') {
      const pwsh =
        (await findInPath('pwsh.exe')) ||
        (await findFirstFile(['C:\\Program Files\\PowerShell\\7\\pwsh.exe']));
      if (pwsh) add('pwsh', 'PowerShell 7', pwsh, ['-NoLogo'], 'powershell');
      const winPs =
        (await findInPath('powershell.exe')) ||
        'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
      if (await isFile(winPs)) add('powershell', 'Windows PowerShell', winPs, ['-NoLogo'], 'powershell');
      const gb = await findFirstFile([
        'C:\\Program Files\\Git\\usr\\bin\\bash.exe',
        'C:\\Program Files (x86)\\Git\\usr\\bin\\bash.exe',
      ]);
      if (gb) add('git-bash', 'Git Bash', gb, ['-l', '-i'], 'bash');
      const cmd = process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe';
      if (await isFile(cmd)) add('cmd', 'Command Prompt', cmd, [], 'cmd');
      if (await isFile('C:\\Windows\\System32\\wsl.exe')) {
        add('wsl', 'WSL', 'C:\\Windows\\System32\\wsl.exe', [], 'wsl');
      }
      const zsh =
        (await findInPath('zsh.exe')) ||
        (await findFirstFile(['C:\\msys64\\usr\\bin\\zsh.exe']));
      if (zsh) add('zsh', 'Zsh', zsh, ['-l', '-i'], 'zsh');
      const fish =
        (await findInPath('fish.exe')) ||
        (await findFirstFile(['C:\\msys64\\usr\\bin\\fish.exe']));
      if (fish) add('fish', 'Fish', fish, ['-l'], 'fish');
    } else {
      const candidates: Array<[string, string, string[], string[], string]> = [
        ['zsh', 'Zsh', ['/bin/zsh', '/usr/bin/zsh', '/opt/homebrew/bin/zsh'], ['-l'], 'zsh'],
        ['bash', 'Bash', ['/bin/bash', '/usr/bin/bash', '/opt/homebrew/bin/bash'], ['-l'], 'bash'],
        ['fish', 'Fish', ['/opt/homebrew/bin/fish', '/usr/local/bin/fish', '/usr/bin/fish'], ['-l'], 'fish'],
        ['pwsh', 'PowerShell', ['/opt/homebrew/bin/pwsh', '/usr/local/bin/pwsh', '/usr/bin/pwsh'], ['-NoLogo'], 'powershell'],
        ['sh', 'sh', ['/bin/sh', '/usr/bin/sh'], [], 'shell'],
      ];
      for (const [id, name, paths, args, icon] of candidates) {
        const found = (await findFirstFile(paths)) || (await findInPath(id));
        if (found) add(id, name, found, args, icon);
      }
    }
    res.json({ ok: true, profiles });
  });

  router.get('/api/terminal/profile', async (req, res) => {
    const requestedCwd =
      typeof req.query.cwd === 'string' && req.query.cwd.trim() ? req.query.cwd.trim() : process.cwd();
    const user = (() => {
      try {
        return os.userInfo().username || 'user';
      } catch {
        return 'user';
      }
    })();
    const host = os.hostname() || 'localhost';
    const homeDir = os.homedir();
    const bashrcPath = path.join(homeDir, '.bashrc');
    const [shellInfo, profileFiles, ohMyPosh] = await Promise.all([
      detectBashShell(),
      detectProfileFiles(),
      checkOhMyPosh(),
    ]);
    const bashrcExists = profileFiles.length > 0;
    const gitBranch = readGitBranchFast(requestedCwd);

    res.json({
      ok: true,
      user,
      host,
      homeDir,
      bashrcPath,
      bashrcExists,
      profileFiles,
      shellPath: shellInfo.path,
      gitBranch,
      shellLabel: shellInfo.label,
      ohMyPosh,
      cwd: requestedCwd,
    });
  });

  router.post('/api/terminal/exec-stream', async (req, res) => {
    const command = typeof req.body?.command === 'string' ? req.body.command : '';
    const sessionId =
      typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim().slice(0, 80)
        : 'sess_main';
    const requestedCwd =
      typeof req.body?.cwd === 'string' && req.body.cwd.trim() ? req.body.cwd.trim() : undefined;

    if (!command.trim()) {
      res.status(400).json({ ok: false, error: 'No command provided.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.socket?.setNoDelay?.(true);
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const session = await getOrCreateShellSession(sessionId, requestedCwd);
    const token = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    const task: PendingTermTask = {
      token,
      command,
      startedAt: Date.now(),
      onData: (stream, chunk) => {
        sendEvent('data', { stream, chunk });
      },
      onDone: (info) => {
        sendEvent('done', info);
        if (!res.writableEnded) res.end();
      },
      timer: setTimeout(() => {
        if (session.active === task) {
          session.active = null;
          try { session.proc.kill('SIGINT'); } catch { /* ignore */ }
          sendEvent('data', { stream: 'stderr', chunk: '\n[Timed out after 120s — process interrupted]\n' });
          sendEvent('done', { exitCode: 124, cwd: session.cwd, gitBranch: '', elapsedMs: Date.now() - task.startedAt });
          if (!res.writableEnded) res.end();
          flushShellQueue(session);
        }
      }, 120_000),
    };

    res.on('close', () => {
      if (!res.writableEnded && session.active === task) {
        clearTimeout(task.timer);
      }
    });

    session.queue.push(task);
    flushShellQueue(session);
  });

  router.post('/api/terminal/interrupt', async (req, res) => {
    const sessionId =
      typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim().slice(0, 80)
        : 'sess_main';
    const session = persistentShells.get(sessionId);
    if (!session) {
      res.json({ ok: true, interrupted: false });
      return;
    }
    const prevCwd = session.cwd;
    const hadActive = Boolean(session.active);
    if (session.active) {
      clearTimeout(session.active.timer);
      const t = session.active;
      session.active = null;
      t.onDone({ exitCode: 130, cwd: prevCwd, gitBranch: '', elapsedMs: Date.now() - t.startedAt });
    }
    while (session.queue.length > 0) {
      const q = session.queue.shift()!;
      clearTimeout(q.timer);
      q.onDone({ exitCode: 130, cwd: prevCwd, gitBranch: '', elapsedMs: Date.now() - q.startedAt });
    }
    try {
      session.proc.kill('SIGKILL');
    } catch {
      // ignore
    }
    persistentShells.delete(sessionId);
    res.json({ ok: true, interrupted: hadActive, cwd: prevCwd });
  });

  router.post('/api/terminal/close', (req, res) => {
    const sessionId =
      typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim().slice(0, 80)
        : '';
    const session = sessionId ? persistentShells.get(sessionId) : undefined;
    if (session) {
      session.alive = false;
      try { session.proc.kill('SIGTERM'); } catch { /* ignore */ }
      persistentShells.delete(sessionId);
    }
    res.json({ ok: true });
  });

  router.post('/api/terminal/resolve-path', async (req, res) => {
    const sessionId =
      typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim().slice(0, 80)
        : 'sess_main';
    const rawTarget = typeof req.body?.target === 'string' ? req.body.target.trim() : '.';
    if (!rawTarget || rawTarget.includes('\0')) {
      res.status(400).json({ ok: false, error: 'Invalid path' });
      return;
    }
    const session = persistentShells.get(sessionId);
    const baseCwd =
      session?.cwd ||
      (typeof req.body?.cwd === 'string' && req.body.cwd.trim() ? req.body.cwd.trim() : process.cwd());

    const expanded = rawTarget.startsWith('~/')
      ? path.join(os.homedir(), rawTarget.slice(2))
      : rawTarget === '~'
        ? os.homedir()
        : rawTarget;
    const resolved = path.resolve(baseCwd, expanded);

    try {
      const stat = await fs.stat(resolved);
      if (!stat.isDirectory()) {
        res.status(400).json({ ok: false, error: `Not a directory: ${resolved}` });
        return;
      }
      res.json({ ok: true, path: resolved });
    } catch {
      res.status(404).json({ ok: false, error: `Directory not found: ${resolved}` });
    }
  });

  router.post('/api/terminal/complete', async (req, res) => {
    const sessionId =
      typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim().slice(0, 80)
        : 'sess_main';
    const partial = typeof req.body?.partial === 'string' ? req.body.partial : '';
    const session = persistentShells.get(sessionId);
    const baseCwd = session?.cwd || (typeof req.body?.cwd === 'string' ? req.body.cwd : process.cwd());

    try {
      const normalized = partial.replace(/\\/g, '/');
      const lastSlash = normalized.lastIndexOf('/');
      const dirPart = lastSlash >= 0 ? normalized.slice(0, lastSlash + 1) : '';
      const prefix = lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
      const targetDir = dirPart.startsWith('~/')
        ? path.join(os.homedir(), dirPart.slice(2))
        : dirPart === '~'
          ? os.homedir()
          : path.isAbsolute(dirPart)
            ? dirPart
            : path.resolve(baseCwd, dirPart || '.');

      const entries = await fs.readdir(targetDir, { withFileTypes: true });
      const lowPrefix = prefix.toLowerCase();
      const matches = entries
        .filter((e) => e.name.toLowerCase().startsWith(lowPrefix) && (prefix.startsWith('.') || !e.name.startsWith('.')))
        .slice(0, 24)
        .map((e) => ({
          value: `${dirPart}${e.name}${e.isDirectory() ? '/' : ''}`,
          isDir: e.isDirectory(),
          name: e.name,
        }))
        .sort((a, b) => (a.isDir !== b.isDir ? (a.isDir ? -1 : 1) : a.name.localeCompare(b.name)));

      res.json({ ok: true, matches, cwd: baseCwd });
    } catch {
      res.json({ ok: true, matches: [], cwd: baseCwd });
    }
  });

  router.post('/api/terminal/exec', async (req, res) => {
    const command = typeof req.body?.command === 'string' ? req.body.command.trim() : '';
    const sessionId =
      typeof req.body?.sessionId === 'string' && req.body.sessionId.trim()
        ? req.body.sessionId.trim().slice(0, 80)
        : 'sess_default_exec';
    const requestedCwd =
      typeof req.body?.cwd === 'string' && req.body.cwd.trim() ? req.body.cwd.trim() : process.cwd();
    if (!command) {
      res.status(400).json({ ok: false, exitCode: 1, stdout: '', stderr: 'No command provided.' });
      return;
    }

    try {
      const session = await getOrCreateShellSession(sessionId, requestedCwd);
      let stdout = '';
      let stderr = '';
      const token = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

      const task: PendingTermTask = {
        token,
        command,
        startedAt: Date.now(),
        onData: (stream, chunk) => {
          if (stream === 'stdout') stdout += chunk;
          else stderr += chunk;
        },
        onDone: (info) => {
          if (res.writableEnded) return;
          res.json({
            ok: info.exitCode === 0,
            exitCode: info.exitCode,
            stdout,
            stderr,
            cwd: info.cwd,
            gitBranch: info.gitBranch,
            elapsedMs: info.elapsedMs,
          });
        },
        timer: setTimeout(() => {
          if (session.active === task) {
            session.active = null;
            try { session.proc.kill('SIGINT'); } catch { /* ignore */ }
            if (!res.writableEnded) {
              res.json({
                ok: false,
                exitCode: 124,
                stdout,
                stderr: stderr || 'Command timed out after 30s.',
              });
            }
            flushShellQueue(session);
          }
        }, 30_000),
      };

      session.queue.push(task);
      flushShellQueue(session);
    } catch (err) {
      res.json({
        ok: false,
        exitCode: 1,
        stdout: '',
        stderr: err instanceof Error ? err.message : String(err),
      });
    }
  });

  return router;
}
