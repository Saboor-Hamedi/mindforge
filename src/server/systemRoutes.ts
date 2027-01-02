/**
 * @file src/server/systemRoutes.ts
 * @description Express router for release/changelog metadata, Open VSX proxy, web scan,
 * Mason/checkhealth logs, updater installer download/launch, and AppData persistence endpoints.
 * @calledBy server.ts
 */
import express from 'express';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

export interface SystemRouteDeps {
  baseDir: string;
  fetchWithSafeRedirects: (
    url: string,
    isAllowedHost: (host: string) => boolean,
    maxBytes: number,
    timeoutMs: number
  ) => Promise<
    | { ok: true; status: number; contentType: string; buffer: Buffer }
    | { ok: false; status: number; error: string }
  >;
  runWebScan: (
    url: string,
    opts: { full: boolean; probeForms: boolean; delayMs: number; timeoutSecs: number; note: string | null }
  ) => Promise<unknown>;
  isPathInsideRoot: (targetPath: string, rootPath: string) => boolean;
  resolveConfinedPath: (
    rawPath: string,
    opts: { allowedRoots: string[]; allowRoot: boolean }
  ) => Promise<{ ok: true; path: string } | { ok: false; error: string }>;
  getAppConfigJsonPath: () => string;
  readAppConfigJson: () => Promise<Record<string, unknown>>;
  writeAppConfigJson: (next: Record<string, unknown>) => Promise<string>;
  getAppDataJsonPath: () => string;
  readAppDataJson: () => Promise<Record<string, unknown>>;
  writeAppDataJson: (patch: Record<string, unknown>) => Promise<string>;
  normalizeServerAgentConfig: (raw: unknown) => unknown;
}

const ALLOWED_UPDATE_EXTS = new Set(['.dmg', '.exe', '.msi', '.appimage', '.deb', '.rpm', '.pkg', '.zip']);
const isAllowedUpdateHost = (h: string) =>
  h === 'github.com' ||
  h === 'api.github.com' ||
  h === 'objects.githubusercontent.com' ||
  h === 'release-assets.githubusercontent.com';

export function createSystemRouter(deps: SystemRouteDeps): express.Router {
  const {
    baseDir,
    fetchWithSafeRedirects,
    runWebScan,
    isPathInsideRoot,
    resolveConfinedPath,
    getAppConfigJsonPath,
    readAppConfigJson,
    writeAppConfigJson,
    getAppDataJsonPath,
    readAppDataJson,
    writeAppDataJson,
    normalizeServerAgentConfig,
  } = deps;

  const router = express.Router();

  router.get('/api/release', async (_req, res) => {
    try {
      const [pkgRaw, manifestRaw] = await Promise.all([
        fs.readFile(path.resolve(baseDir, 'package.json'), 'utf-8'),
        fs.readFile(path.resolve(baseDir, 'release-manifest.json'), 'utf-8').catch(() => '{}'),
      ]);
      const pkg = JSON.parse(pkgRaw) as { version?: string };
      const manifest = JSON.parse(manifestRaw) as Record<string, unknown>;
      res.json({
        ...manifest,
        version: pkg.version ?? manifest.version ?? '1.2.3',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to read release manifest';
      res.status(500).json({ error: message });
    }
  });

  router.get('/api/changelog', async (_req, res) => {
    try {
      const brainPath = path.resolve(baseDir, 'brain', 'changelog.md');
      const rootPath = path.resolve(baseDir, 'CHANGELOG.md');
      const md = await fs
        .readFile(brainPath, 'utf-8')
        .catch(() => fs.readFile(rootPath, 'utf-8').catch(() => '# MF IDE Release Notes\n'));
      res.type('text/markdown; charset=utf-8').send(md);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to read changelog';
      res.status(500).json({ error: message });
    }
  });

  router.get('/api/openvsx/proxy', async (req, res) => {
    try {
      const target = String(req.query.url ?? '').trim();
      const result = await fetchWithSafeRedirects(
        target,
        (h) =>
          h === 'open-vsx.org' ||
          h.endsWith('.open-vsx.org') ||
          h === 'openvsxorg.blob.core.windows.net',
        25 * 1024 * 1024,
        20000
      );
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.status(result.status).type(result.contentType).send(result.buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Open VSX proxy request failed';
      res.status(502).json({ error: message });
    }
  });

  router.post('/api/scan', async (req, res) => {
    try {
      const { url, full, probeForms, delayMs, timeoutSecs, note } = req.body ?? {};
      if (!url || typeof url !== 'string') {
        res.status(400).json({ error: 'URL is required.' });
        return;
      }
      const result = await runWebScan(url.trim(), {
        full: Boolean(full),
        probeForms: Boolean(probeForms),
        delayMs: typeof delayMs === 'number' ? delayMs : 150,
        timeoutSecs: typeof timeoutSecs === 'number' ? timeoutSecs : 10,
        note: typeof note === 'string' && note.trim() ? note.trim() : null,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Scan failed';
      res.status(400).json({ error: message });
    }
  });

  router.get('/api/lsp/log', async (_req, res) => {
    const logPath = path.join(os.homedir(), '.mindforge', 'lsp', 'mason.log');
    try {
      const text = await fs.readFile(logPath, 'utf8');
      res.json({ ok: true, content: text, path: logPath });
    } catch {
      res.json({
        ok: true,
        content: `# Mason Log (${logPath})\n(No Mason installs logged yet — run :MasonInstall <package>)\n`,
        path: logPath,
      });
    }
  });

  router.get('/api/health/check', async (_req, res) => {
    const cfgPath = getAppConfigJsonPath();
    const lspRoot = path.join(os.homedir(), '.mindforge', 'lsp');
    let cfgExists = false;
    try {
      await fs.access(cfgPath);
      cfgExists = true;
    } catch {
      cfgExists = false;
    }
    const lines = [
      '==============================================================================',
      'MF IDE: :checkhealth',
      '==============================================================================',
      '',
      'mindforge: runtime & storage',
      `- OK OS / Node: ${process.platform} (${process.arch}) · Node ${process.version}`,
      `- ${cfgExists ? 'OK' : 'WARNING'} AppData config: ${cfgPath}`,
      '',
      `mason: LSP root (${lspRoot})`,
    ];
    try {
      const entries = await fs.readdir(lspRoot, { withFileTypes: true });
      const dirs = entries.filter((e) => e.isDirectory()).map((e) => e.name);
      if (dirs.length === 0) {
        lines.push('- WARNING No Mason packages installed yet. Run :MasonInstall html-lsp css-lsp emmet-language-server prettier');
      } else {
        for (const d of dirs) lines.push(`- OK ${d} -> ${path.join(lspRoot, d)}`);
      }
    } catch {
      lines.push('- WARNING No Mason packages installed yet. Run :MasonInstall html-lsp css-lsp emmet-language-server prettier');
    }
    res.json({ ok: true, content: `${lines.join('\n')}\n` });
  });

  router.post('/api/update/download', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { url?: string; filename?: string };
      const url = typeof body.url === 'string' ? body.url.trim() : '';
      if (!url || !/^https:\/\//i.test(url)) {
        return res.status(400).json({ error: 'Valid https download URL required' });
      }
      const rawName = typeof body.filename === 'string' && body.filename.trim() ? body.filename.trim() : 'MF-IDE-update';
      const safeName = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_');
      const updatesDir = path.resolve(os.homedir(), '.mindforge', 'updates');
      await fs.mkdir(updatesDir, { recursive: true });
      const destPath = path.resolve(updatesDir, safeName);
      if (!isPathInsideRoot(destPath, updatesDir) || destPath === updatesDir) {
        return res.status(400).json({ error: 'Invalid installer filename.' });
      }

      const dl = await fetchWithSafeRedirects(url, isAllowedUpdateHost, 250 * 1024 * 1024, 60000);
      if (!dl.ok) {
        return res.status(dl.status >= 400 ? dl.status : 502).json({ error: dl.error });
      }
      if (dl.buffer.length < 1024) {
        return res.status(502).json({ error: 'Downloaded installer was empty or invalid' });
      }
      await fs.writeFile(destPath, dl.buffer);
      res.json({ ok: true, path: destPath, sizeBytes: dl.buffer.length });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Update download failed' });
    }
  });

  router.post('/api/update/launch', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { path?: string };
      const rawInstaller = typeof body.path === 'string' ? body.path.trim() : '';
      const updatesDir = path.resolve(os.homedir(), '.mindforge', 'updates');
      const check = await resolveConfinedPath(rawInstaller, {
        allowedRoots: [updatesDir],
        allowRoot: false,
      });
      if (!check.ok) {
        return res.status(403).json({ error: 'Only verified installers inside the updates folder can be launched.' });
      }
      const ext = path.extname(check.path).toLowerCase();
      if (!ALLOWED_UPDATE_EXTS.has(ext)) {
        return res.status(400).json({ error: 'Unsupported installer file type.' });
      }
      await fs.access(check.path);
      const child =
        process.platform === 'win32'
          ? ext === '.msi'
            ? spawn('msiexec.exe', ['/i', check.path], { detached: true, stdio: 'ignore', windowsHide: true })
            : ext === '.exe'
              ? spawn(check.path, [], { detached: true, stdio: 'ignore' })
              : spawn('explorer.exe', [check.path], { detached: true, stdio: 'ignore', windowsHide: true })
          : process.platform === 'darwin'
            ? spawn('open', [check.path], { detached: true, stdio: 'ignore' })
            : spawn('xdg-open', [check.path], { detached: true, stdio: 'ignore' });
      child.unref();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to launch installer' });
    }
  });

  router.get('/api/appdata/config', async (_req, res) => {
    try {
      const config = await readAppConfigJson();
      res.json({ ok: true, config, path: getAppConfigJsonPath() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to read app_config.json' });
    }
  });

  router.post('/api/appdata/config', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { config?: Record<string, unknown>; patch?: Record<string, unknown> };
      let next: Record<string, unknown>;
      if (body.config && typeof body.config === 'object') {
        next = body.config;
      } else if (body.patch && typeof body.patch === 'object') {
        const existing = await readAppConfigJson();
        next = { ...existing, ...body.patch };
      } else {
        return res.status(400).json({ error: 'Expected { config } or { patch } object' });
      }
      const savedPath = await writeAppConfigJson(next);
      res.json({ ok: true, path: savedPath });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to write app_config.json' });
    }
  });

  const getHistoryJsonPath = () => path.join(os.homedir(), '.mindforge', 'appData', 'history', 'snapshots.json');
  router.get('/api/appdata/history', async (_req, res) => {
    try {
      const p = getHistoryJsonPath();
      const raw = await fs.readFile(p, 'utf8').catch(() => '{}');
      res.json({ ok: true, history: JSON.parse(raw), path: p });
    } catch {
      res.json({ ok: true, history: {}, path: getHistoryJsonPath() });
    }
  });

  router.post('/api/appdata/history', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { history?: Record<string, unknown> };
      const p = getHistoryJsonPath();
      const dir = path.dirname(p);
      await fs.mkdir(dir, { recursive: true });
      const tmp = path.join(dir, `.snapshots.${process.pid}.${Date.now()}.tmp`);
      await fs.writeFile(tmp, JSON.stringify(body.history ?? {}), 'utf8');
      await fs.rename(tmp, p);
      res.json({ ok: true, path: p });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to write file history' });
    }
  });

  router.get('/api/appdata/agent', async (_req, res) => {
    try {
      const appData = await readAppDataJson();
      res.json({
        agent: normalizeServerAgentConfig(appData.agent),
        path: getAppDataJsonPath(),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to read app.json' });
    }
  });

  router.post('/api/appdata/agent', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { agent?: unknown };
      const normalized = normalizeServerAgentConfig(body.agent);
      const savedPath = await writeAppDataJson({ agent: normalized });
      res.json({ ok: true, agent: normalized, path: savedPath });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to write app.json' });
    }
  });

  return router;
}
