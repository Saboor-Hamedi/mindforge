/**
 * @file src/server/lspRoutes.ts
 * @description Express router for the Mason-style LSP manager and live JSON-RPC 2.0
 * stdio document sync endpoints (`/api/lsp/*`).
 * @calledBy server.ts
 */
import express from 'express';
import {
  getAllLspStatus,
  getLspRootDir,
  installServer,
  restartServers,
  syncDocumentWithLsp,
  uninstallServer,
} from '../../scripts/lspManager.ts';
import { MASON_LSP_SERVERS, type LspServerId } from '../features/lsp/lspRegistry.ts';
import type { CodeLanguage } from '../types.ts';

const ALLOWED_LSP_SERVER_IDS = new Set<string>(MASON_LSP_SERVERS.map((s) => s.id));

function isAllowedServerId(id: unknown): id is LspServerId {
  return typeof id === 'string' && ALLOWED_LSP_SERVER_IDS.has(id);
}

export function createLspRouter(): express.Router {
  const router = express.Router();

  router.get('/api/lsp/status', async (_req, res) => {
    try {
      const servers = await getAllLspStatus();
      res.json({ ok: true, lspRoot: getLspRootDir(), servers });
    } catch (err) {
      res.status(500).json({ ok: false, lspRoot: getLspRootDir(), servers: [], error: String(err) });
    }
  });

  router.post('/api/lsp/install', async (req, res) => {
    const serverId = req.body?.serverId;
    if (!isAllowedServerId(serverId)) {
      res.status(400).json({ ok: false, message: 'Invalid or missing serverId' });
      return;
    }
    try {
      const result = await installServer(serverId);
      res.json(result);
    } catch (err) {
      res.status(500).json({ ok: false, message: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/lsp/uninstall', async (req, res) => {
    const serverId = req.body?.serverId;
    if (!isAllowedServerId(serverId)) {
      res.status(400).json({ ok: false, message: 'Invalid or missing serverId' });
      return;
    }
    try {
      const result = await uninstallServer(serverId);
      res.json(result);
    } catch (err) {
      res.status(500).json({ ok: false, message: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/lsp/restart', (req, res) => {
    const rawId = req.body?.serverId;
    if (rawId != null && !isAllowedServerId(rawId)) {
      res.status(400).json({ ok: false, message: 'Invalid serverId' });
      return;
    }
    try {
      res.json(restartServers((rawId as LspServerId | null) ?? null));
    } catch (err) {
      res.status(500).json({ ok: false, message: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/api/lsp/sync', async (req, res) => {
    const { language, filePath, content, workspaceRoot } = req.body ?? {};
    if (typeof language !== 'string' || typeof filePath !== 'string' || typeof content !== 'string') {
      res.json({ ok: false, diagnostics: [] });
      return;
    }
    try {
      const result = await syncDocumentWithLsp({
        language: language as CodeLanguage,
        filePath,
        content,
        workspaceRoot: typeof workspaceRoot === 'string' ? workspaceRoot : null,
      });
      res.json(result);
    } catch {
      res.json({ ok: false, diagnostics: [] });
    }
  });

  return router;
}
