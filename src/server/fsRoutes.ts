/**
 * @file src/server/fsRoutes.ts
 * @description Express router for confined local filesystem workspace endpoints (`/api/fs/*`).
 */
import express from 'express';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ConfinedPathResult } from './pathSecurity.ts';

const execFileAsync = promisify(execFile);

const FS_SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'target',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.vite',
  '.turbo',
  '.parcel-cache',
  '.output',
  '.cache',
  'coverage',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.ruff_cache',
  '.venv',
  'venv',
]);

const RAW_IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.icns': 'image/icns',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
};

async function scanDirRecursive(
  root: string,
  current: string,
  out: Array<{ path: string; name: string; isDir: boolean; content: string | null }>,
  maxEntries = 1500
) {
  if (out.length >= maxEntries) return;
  const items = await fs.readdir(current, { withFileTypes: true });
  for (const item of items) {
    if (out.length >= maxEntries) break;
    const full = path.join(current, item.name);
    const rel = path.relative(root, full).replace(/\\/g, '/');
    if (item.isDirectory()) {
      if (FS_SKIP_DIRS.has(item.name)) continue;
      out.push({ path: rel, name: item.name, isDir: true, content: null });
      await scanDirRecursive(root, full, out, maxEntries);
    } else if (item.isFile()) {
      try {
        const stat = await fs.stat(full);
        const lowerName = item.name.toLowerCase();
        const isBinaryOrLock =
          lowerName === 'package-lock.json' ||
          lowerName === 'cargo.lock' ||
          lowerName === 'pnpm-lock.yaml' ||
          lowerName === 'yarn.lock' ||
          /\.(png|jpe?g|gif|ico|icns|webp|bmp|woff2?|ttf|otf|pdf|zip|gz|tar|7z|exe|dll|so|dylib|rlib|wasm|sqlite|db|map|mp3|mp4|wav|avi)$/i.test(
            lowerName
          );
        if (!isBinaryOrLock && stat.size <= 256 * 1024) {
          const rawContent = await fs.readFile(full, 'utf-8');
          const content = rawContent.includes('\r') ? rawContent.replace(/\r\n?/g, '\n') : rawContent;
          out.push({ path: rel, name: item.name, isDir: false, content });
        } else {
          out.push({ path: rel, name: item.name, isDir: false, content: null });
        }
      } catch {
        out.push({ path: rel, name: item.name, isDir: false, content: null });
      }
    }
  }
}

export interface FsRouterDeps {
  registerWorkspaceRoot: (dirPath: string | null | undefined) => void;
  resolveConfinedPath: (
    rawPath: string,
    opts?: { allowRoot?: boolean; rootHint?: string; allowedRoots?: string[] }
  ) => Promise<ConfinedPathResult>;
}

export function createFsRouter({ registerWorkspaceRoot, resolveConfinedPath }: FsRouterDeps) {
  const router = express.Router();

  router.get('/api/fs/info', (_req, res) => {
    const homeDir = os.homedir();
    const defaultProjectsDir = path.join(homeDir, 'Documents', 'MindForgeProjects');
    res.json({ homeDir, defaultProjectsDir, cwd: process.cwd() });
  });

  router.post('/api/fs/pick-folder', async (_req, res) => {
    try {
      if (process.platform === 'win32') {
        const script = [
          'Add-Type -AssemblyName System.Windows.Forms',
          '$dlg = New-Object System.Windows.Forms.FolderBrowserDialog',
          "$dlg.Description = 'Choose a project folder for MindForge IDE'",
          '$dlg.ShowNewFolderButton = $true',
          'if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dlg.SelectedPath }',
        ].join('; ');
        const { stdout } = await execFileAsync('powershell', ['-NoProfile', '-STA', '-Command', script], {
          timeout: 120000,
        });
        const picked = stdout.trim() || null;
        registerWorkspaceRoot(picked);
        res.json({ path: picked });
        return;
      }
      if (process.platform === 'darwin') {
        const { stdout } = await execFileAsync('osascript', [
          '-e',
          'POSIX path of (choose folder with prompt "Choose a project folder for MindForge IDE")',
        ]);
        const picked = stdout.trim() || null;
        registerWorkspaceRoot(picked);
        res.json({ path: picked });
        return;
      }
      const { stdout } = await execFileAsync('zenity', ['--file-selection', '--directory']);
      const picked = stdout.trim() || null;
      registerWorkspaceRoot(picked);
      res.json({ path: picked });
    } catch {
      res.json({ path: null });
    }
  });

  router.post('/api/fs/read-dir', async (req, res) => {
    try {
      const rawRoot = typeof req.body?.rootPath === 'string' ? req.body.rootPath.trim() : '';
      const check = await resolveConfinedPath(rawRoot, { allowRoot: true, rootHint: rawRoot });
      if (!check.ok) {
        res.status(check.status).json({ error: check.error });
        return;
      }
      const rootPath = check.path;
      await fs.mkdir(rootPath, { recursive: true });
      const entries: Array<{ path: string; name: string; isDir: boolean; content: string | null }> = [];
      await scanDirRecursive(rootPath, rootPath, entries, 2000);
      res.json({ entries });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed reading directory' });
    }
  });

  router.post('/api/fs/read-file', async (req, res) => {
    try {
      const rawPath = typeof req.body?.filePath === 'string' ? req.body.filePath.trim() : '';
      const rawRoot = typeof req.body?.rootPath === 'string' ? req.body.rootPath.trim() : undefined;
      const check = await resolveConfinedPath(rawPath, { rootHint: rawRoot, allowRoot: false });
      if (!check.ok) {
        res.status(check.status).json({ error: check.error });
        return;
      }
      const stat = await fs.stat(check.path);
      if (!stat.isFile()) {
        res.status(404).json({ error: 'File not found' });
        return;
      }
      if (stat.size > 512 * 1024) {
        res.status(413).json({ error: 'File exceeds 512 KB limit' });
        return;
      }
      const content = await fs.readFile(check.path, 'utf-8');
      res.json({ path: check.path, content });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Failed reading file' });
    }
  });

  router.get('/api/fs/raw', async (req, res) => {
    try {
      const rawRel = typeof req.query.path === 'string' ? req.query.path.trim() : '';
      const rawRoot = typeof req.query.root === 'string' ? req.query.root.trim() : '';
      if (!rawRel) {
        res.status(400).json({ error: 'path is required' });
        return;
      }
      const cleanRel = rawRel
        .replace(/^file:\/\//i, '')
        .replace(/\\/g, '/')
        .replace(/^(\.\/)+/, '')
        .replace(/^\/+/, '');
      if (!cleanRel || cleanRel.includes('\0') || cleanRel.split('/').includes('..')) {
        res.status(400).json({ error: 'Invalid path' });
        return;
      }
      const ext = path.extname(cleanRel).toLowerCase();
      const mime = RAW_IMAGE_MIME[ext];
      if (!mime) {
        res.status(415).json({ error: 'Unsupported media type' });
        return;
      }

      const tryResolveInRoot = async (rootDir: string, rel: string): Promise<string | null> => {
        const resolvedRoot = path.resolve(rootDir);
        const target = path.resolve(resolvedRoot, rel);
        const relCheck = path.relative(resolvedRoot, target);
        if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) return null;
        const ok = await fs.stat(target).then((s) => s.isFile()).catch(() => false);
        if (ok) return target;
        // Case-insensitive filename fallback on case-sensitive filesystems
        const dir = path.dirname(target);
        const wantName = path.basename(target).toLowerCase();
        const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
        const match = entries.find((e) => e.isFile() && e.name.toLowerCase() === wantName);
        return match ? path.join(dir, match.name) : null;
      };

      const candidateRoots: Array<{ root: string; rel: string }> = [];
      if (rawRoot) {
        const rootCheck = await resolveConfinedPath(rawRoot, { allowRoot: true });
        if (rootCheck.ok) {
          candidateRoots.push({ root: rootCheck.path, rel: cleanRel });
          if (!cleanRel.startsWith('public/')) {
            candidateRoots.push({ root: path.join(rootCheck.path, 'public'), rel: cleanRel });
          }
        }
      }
      const cwdRoot = path.resolve(process.cwd());
      candidateRoots.push({ root: cwdRoot, rel: cleanRel });
      if (!cleanRel.startsWith('public/')) {
        candidateRoots.push({ root: path.join(cwdRoot, 'public'), rel: cleanRel });
      }

      let resolvedFile: string | null = null;
      for (const cand of candidateRoots) {
        resolvedFile = await tryResolveInRoot(cand.root, cand.rel);
        if (resolvedFile) break;
      }

      if (!resolvedFile) {
        res.status(404).json({ error: 'Image not found' });
        return;
      }
      const buf = await fs.readFile(resolvedFile);
      res.setHeader('Content-Type', mime);
      res.setHeader('Content-Length', String(buf.length));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(buf);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed reading image' });
    }
  });

  router.post('/api/fs/write-binary', async (req, res) => {
    try {
      const rawPath = typeof req.body?.filePath === 'string' ? req.body.filePath.trim() : '';
      const rawRoot = typeof req.body?.rootPath === 'string' ? req.body.rootPath.trim() : undefined;
      const rawData = typeof req.body?.base64 === 'string' ? req.body.base64.trim() : '';
      if (!rawPath || !rawData) {
        res.status(400).json({ error: 'filePath and base64 data are required' });
        return;
      }
      const ext = path.extname(rawPath).toLowerCase();
      if (!RAW_IMAGE_MIME[ext]) {
        res.status(415).json({ error: 'Unsupported binary image type' });
        return;
      }
      const check = await resolveConfinedPath(rawPath, { rootHint: rawRoot });
      if (!check.ok) {
        res.status(check.status).json({ error: check.error });
        return;
      }
      const commaIdx = rawData.indexOf(',');
      const pureBase64 = rawData.startsWith('data:') && commaIdx >= 0 ? rawData.slice(commaIdx + 1) : rawData;
      const buf = Buffer.from(pureBase64, 'base64');
      if (buf.length === 0) {
        res.status(400).json({ error: 'Invalid base64 image payload' });
        return;
      }
      await fs.mkdir(path.dirname(check.path), { recursive: true });
      await fs.writeFile(check.path, buf);
      res.json({ ok: true, bytes: buf.length });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed writing binary image' });
    }
  });

  router.post('/api/fs/write-file', async (req, res) => {
    try {
      const rawPath = typeof req.body?.filePath === 'string' ? req.body.filePath.trim() : '';
      const rawRoot = typeof req.body?.rootPath === 'string' ? req.body.rootPath.trim() : undefined;
      const content = typeof req.body?.content === 'string' ? req.body.content : '';
      const check = await resolveConfinedPath(rawPath, { rootHint: rawRoot });
      if (!check.ok) {
        res.status(check.status).json({ error: check.error });
        return;
      }
      await fs.mkdir(path.dirname(check.path), { recursive: true });
      await fs.writeFile(check.path, content, 'utf-8');
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed writing file' });
    }
  });

  router.post('/api/fs/mkdir', async (req, res) => {
    try {
      const rawPath = typeof req.body?.dirPath === 'string' ? req.body.dirPath.trim() : '';
      const rawRoot = typeof req.body?.rootPath === 'string' ? req.body.rootPath.trim() : undefined;
      const check = await resolveConfinedPath(rawPath, { rootHint: rawRoot });
      if (!check.ok) {
        res.status(check.status).json({ error: check.error });
        return;
      }
      await fs.mkdir(check.path, { recursive: true });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed creating directory' });
    }
  });

  router.post('/api/fs/rename', async (req, res) => {
    try {
      const fromRaw = typeof req.body?.fromPath === 'string' ? req.body.fromPath.trim() : '';
      const toRaw = typeof req.body?.toPath === 'string' ? req.body.toPath.trim() : '';
      const rawRoot = typeof req.body?.rootPath === 'string' ? req.body.rootPath.trim() : undefined;
      const [fromCheck, toCheck] = await Promise.all([
        resolveConfinedPath(fromRaw, { rootHint: rawRoot }),
        resolveConfinedPath(toRaw, { rootHint: rawRoot }),
      ]);
      if (!fromCheck.ok) {
        res.status(fromCheck.status).json({ error: fromCheck.error });
        return;
      }
      if (!toCheck.ok) {
        res.status(toCheck.status).json({ error: toCheck.error });
        return;
      }
      await fs.mkdir(path.dirname(toCheck.path), { recursive: true });
      await fs.rename(fromCheck.path, toCheck.path);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed renaming path' });
    }
  });

  router.post('/api/fs/delete', async (req, res) => {
    try {
      const rawPath = typeof req.body?.targetPath === 'string' ? req.body.targetPath.trim() : '';
      const rawRoot = typeof req.body?.rootPath === 'string' ? req.body.rootPath.trim() : undefined;
      const check = await resolveConfinedPath(rawPath, { rootHint: rawRoot, allowRoot: false });
      if (!check.ok) {
        res.status(check.status).json({ error: check.error });
        return;
      }
      await fs.rm(check.path, { recursive: true, force: true });
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed deleting path' });
    }
  });

  return router;
}
