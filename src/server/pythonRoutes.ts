/**
 * @file src/server/pythonRoutes.ts
 * @description Express router for Conda/venv/system Python environment detection and
 * confined script execution/streaming (`/api/python/*`).
 */
import express from 'express';
import { ChildProcess, execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ConfinedPathResult } from './pathSecurity.ts';

const execFileAsync = promisify(execFile);

export interface PythonRouterDeps {
  resolveConfinedPath: (
    rawPath: string,
    opts?: { allowRoot?: boolean; rootHint?: string; allowedRoots?: string[] }
  ) => Promise<ConfinedPathResult>;
  isValidPythonBin: (bin: string) => boolean;
}

const findPyExeInDir = async (dir: string): Promise<string | null> => {
  const candidates =
    process.platform === 'win32'
      ? [path.join(dir, 'python.exe'), path.join(dir, 'Scripts', 'python.exe')]
      : [path.join(dir, 'bin', 'python3'), path.join(dir, 'bin', 'python')];
  for (const c of candidates) {
    try {
      await fs.access(c);
      return c;
    } catch {
      // continue
    }
  }
  return null;
};

const probePyVer = async (exe: string): Promise<string | null> => {
  try {
    const { stdout, stderr } = await execFileAsync(exe, ['--version'], { timeout: 4000 });
    return (stdout || stderr).trim() || null;
  } catch {
    return null;
  }
};

const killProcessTree = (proc: ChildProcess) => {
  const pid = proc.pid;
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
    } else {
      proc.kill('SIGTERM');
      setTimeout(() => {
        try {
          if (!proc.killed) proc.kill('SIGKILL');
        } catch {
          // ignore
        }
      }, 800);
    }
  } catch {
    try {
      proc.kill();
    } catch {
      // ignore
    }
  }
};

export function createPythonRouter({ resolveConfinedPath, isValidPythonBin }: PythonRouterDeps) {
  const router = express.Router();
  const activePythonProcs = new Map<string, ChildProcess>();

  router.post('/api/python/envs', async (req, res) => {
    const workspaceRoot = typeof req.body?.workspaceRoot === 'string' ? req.body.workspaceRoot.trim() : '';
    const envs: Array<{ id: string; name: string; kind: 'conda' | 'venv' | 'system'; path: string; version: string | null }> = [];
    const seen = new Set<string>();
    const pushEnv = async (name: string, kind: 'conda' | 'venv' | 'system', exe: string) => {
      const key = exe.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      const version = await probePyVer(exe);
      envs.push({ id: `${kind}:${name}`, name, kind, path: exe, version });
    };

    if (workspaceRoot) {
      for (const folder of ['.venv', 'venv', 'env']) {
        const exe = await findPyExeInDir(path.join(workspaceRoot, folder));
        if (exe) await pushEnv(folder, 'venv', exe);
      }
    }

    if (process.env.CONDA_PREFIX) {
      const exe = await findPyExeInDir(process.env.CONDA_PREFIX);
      if (exe) await pushEnv(path.basename(process.env.CONDA_PREFIX) || 'conda-active', 'conda', exe);
    }

    const home = os.homedir();
    const condaRoots = [
      path.join(home, 'anaconda3'),
      path.join(home, 'miniconda3'),
      path.join(home, 'miniforge3'),
      path.join(home, 'mambaforge'),
      ...(process.platform === 'win32'
        ? ['C:\\ProgramData\\anaconda3', 'C:\\ProgramData\\miniconda3', 'C:\\Anaconda3', 'C:\\Miniconda3']
        : []),
    ];
    for (const root of condaRoots) {
      const baseExe = await findPyExeInDir(root);
      if (baseExe) await pushEnv('base', 'conda', baseExe);
      try {
        const subdirs = await fs.readdir(path.join(root, 'envs'), { withFileTypes: true });
        for (const d of subdirs) {
          if (!d.isDirectory()) continue;
          const exe = await findPyExeInDir(path.join(root, 'envs', d.name));
          if (exe) await pushEnv(d.name, 'conda', exe);
        }
      } catch {
        // ignore missing envs dir
      }
    }

    for (const bin of process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python']) {
      const ver = await probePyVer(bin);
      if (ver) {
        await pushEnv(bin, 'system', bin);
        break;
      }
    }

    res.json({ envs });
  });

  router.post('/api/python/stream', async (req, res) => {
    const pythonPath =
      typeof req.body?.pythonPath === 'string' && req.body.pythonPath.trim()
        ? req.body.pythonPath.trim()
        : process.platform === 'win32'
          ? 'python'
          : 'python3';
    if (!isValidPythonBin(pythonPath)) {
      res.status(400).json({ ok: false, error: 'Only valid Python executables are allowed.' });
      return;
    }
    const rawScriptPath = typeof req.body?.scriptPath === 'string' ? req.body.scriptPath.trim() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const cwd =
      typeof req.body?.cwd === 'string' && req.body.cwd.trim() ? req.body.cwd.trim() : undefined;
    const runId =
      typeof req.body?.runId === 'string' && req.body.runId.trim()
        ? req.body.runId.trim()
        : `py_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    let scriptPath = '';
    if (rawScriptPath) {
      const scriptCheck = await resolveConfinedPath(rawScriptPath, { rootHint: cwd });
      if (!scriptCheck.ok) {
        res.status(scriptCheck.status).json({ ok: false, error: scriptCheck.error });
        return;
      }
      scriptPath = scriptCheck.path;
    }

    const args = scriptPath ? ['-u', scriptPath] : code ? ['-u', '-c', code] : [];
    if (args.length === 0) {
      res.status(400).json({ ok: false, error: 'No scriptPath or code provided.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const sendEvent = (payload: Record<string, unknown>) => {
      if (res.writableEnded) return;
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    const proc = spawn(pythonPath, args, {
      cwd,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PYTHONUNBUFFERED: '1',
        PYTHONIOENCODING: 'utf-8',
      },
    });
    activePythonProcs.set(runId, proc);
    sendEvent({ type: 'start', runId, pid: proc.pid ?? null });

    let ended = false;
    let stoppedByUser = false;

    const finish = (exitCode: number | null) => {
      if (ended) return;
      ended = true;
      activePythonProcs.delete(runId);
      sendEvent({
        type: 'exit',
        runId,
        exitCode: typeof exitCode === 'number' ? exitCode : stoppedByUser ? 130 : 1,
        stopped: stoppedByUser,
      });
      if (!res.writableEnded) res.end();
    };

    proc.stdout?.on('data', (chunk: Buffer) => {
      sendEvent({ type: 'stdout', runId, text: chunk.toString('utf8') });
    });
    proc.stderr?.on('data', (chunk: Buffer) => {
      sendEvent({ type: 'stderr', runId, text: chunk.toString('utf8') });
    });
    proc.on('error', (err) => {
      sendEvent({ type: 'stderr', runId, text: `Failed to start Python: ${err.message}\n` });
      finish(1);
    });
    proc.on('close', (closeCode) => {
      finish(closeCode);
    });

    res.on('close', () => {
      if (!res.writableEnded && !ended) {
        stoppedByUser = true;
        killProcessTree(proc);
      }
    });
  });

  router.post('/api/python/stop', (req, res) => {
    const runId = typeof req.body?.runId === 'string' ? req.body.runId.trim() : '';
    let killed = 0;
    if (runId) {
      const proc = activePythonProcs.get(runId);
      if (proc) {
        killProcessTree(proc);
        activePythonProcs.delete(runId);
        killed++;
      }
    } else {
      for (const [id, proc] of activePythonProcs.entries()) {
        killProcessTree(proc);
        activePythonProcs.delete(id);
        killed++;
      }
    }
    res.json({ ok: true, killed });
  });

  router.post('/api/python/run', async (req, res) => {
    const pythonPath =
      typeof req.body?.pythonPath === 'string' && req.body.pythonPath.trim()
        ? req.body.pythonPath.trim()
        : process.platform === 'win32'
          ? 'python'
          : 'python3';
    if (!isValidPythonBin(pythonPath)) {
      res.status(400).json({ ok: false, exitCode: 1, stdout: '', stderr: 'Only valid Python executables are allowed.' });
      return;
    }
    const rawScriptPath = typeof req.body?.scriptPath === 'string' ? req.body.scriptPath.trim() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const cwd = typeof req.body?.cwd === 'string' && req.body.cwd.trim() ? req.body.cwd.trim() : undefined;

    let scriptPath = '';
    if (rawScriptPath) {
      const scriptCheck = await resolveConfinedPath(rawScriptPath, { rootHint: cwd });
      if (!scriptCheck.ok) {
        res.status(scriptCheck.status).json({ ok: false, exitCode: 1, stdout: '', stderr: scriptCheck.error });
        return;
      }
      scriptPath = scriptCheck.path;
    }

    const args = scriptPath ? [scriptPath] : code ? ['-c', code] : [];
    if (args.length === 0) {
      res.status(400).json({ ok: false, exitCode: 1, stdout: '', stderr: 'No scriptPath or code provided.' });
      return;
    }

    try {
      const { stdout, stderr } = await execFileAsync(pythonPath, args, {
        cwd,
        timeout: 60000,
        maxBuffer: 4 * 1024 * 1024,
      });
      res.json({ ok: true, exitCode: 0, stdout: stdout ?? '', stderr: stderr ?? '' });
    } catch (err) {
      const e = err as { code?: number; stdout?: string; stderr?: string; message?: string };
      res.json({
        ok: false,
        exitCode: typeof e.code === 'number' ? e.code : 1,
        stdout: e.stdout ?? '',
        stderr: e.stderr || e.message || String(err),
      });
    }
  });

  return router;
}
