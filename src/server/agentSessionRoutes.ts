/**
 * @file src/server/agentSessionRoutes.ts
 * @description Express router for SQLite FTS5-backed AI Agent sessions and `/brain`
 * documentation search endpoints (`/api/brain/search`, `/api/agent/sessions*`).
 * @calledBy server.ts
 */
import express from 'express';
import path from 'node:path';
import {
  appendAgentMessage,
  createAgentSession,
  deleteAgentSession,
  getAgentDbPath,
  getAgentSessionWithMessages,
  listAgentSessions,
  searchBrainFts,
  syncBrainFolderToFts,
  updateAgentSession,
} from '../../scripts/agentDb.ts';

export function createAgentSessionRouter(brainDir: string): express.Router {
  const router = express.Router();
  void syncBrainFolderToFts(path.resolve(brainDir));

  router.get('/api/brain/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    await syncBrainFolderToFts(path.resolve(brainDir));
    const hits = searchBrainFts(q, 8);
    res.json({ ok: true, dbPath: getAgentDbPath(), hits });
  });

  router.get('/api/agent/sessions', (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const sessions = listAgentSessions(q, 60);
      res.json({ ok: true, dbPath: getAgentDbPath(), sessions });
    } catch (err) {
      res.status(500).json({ ok: false, sessions: [], error: String(err) });
    }
  });

  router.post('/api/agent/sessions', (req, res) => {
    try {
      const { id, title, provider, model } = req.body ?? {};
      const session = createAgentSession({
        id: typeof id === 'string' ? id : undefined,
        title: typeof title === 'string' ? title : undefined,
        provider: typeof provider === 'string' ? provider : undefined,
        model: typeof model === 'string' ? model : undefined,
      });
      res.json({ ok: true, session });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err) });
    }
  });

  router.get('/api/agent/sessions/:id', (req, res) => {
    try {
      const data = getAgentSessionWithMessages(req.params.id);
      if (!data) {
        res.status(404).json({ ok: false, error: 'Session not found' });
        return;
      }
      res.json({ ok: true, ...data });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err) });
    }
  });

  router.patch('/api/agent/sessions/:id', (req, res) => {
    try {
      const { title, pinned, provider, model } = req.body ?? {};
      const updated = updateAgentSession(req.params.id, {
        title: typeof title === 'string' ? title : undefined,
        pinned: typeof pinned === 'boolean' ? pinned : undefined,
        provider: typeof provider === 'string' ? provider : undefined,
        model: typeof model === 'string' ? model : undefined,
      });
      if (!updated) {
        res.status(404).json({ ok: false, error: 'Session not found' });
        return;
      }
      res.json({ ok: true, session: updated });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err) });
    }
  });

  router.delete('/api/agent/sessions/:id', (req, res) => {
    try {
      const deleted = deleteAgentSession(req.params.id);
      res.json({ ok: deleted });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err) });
    }
  });

  router.post('/api/agent/sessions/:id/messages', (req, res) => {
    try {
      const { id, role, content, createdAt } = req.body ?? {};
      if (typeof content !== 'string') {
        res.status(400).json({ ok: false, error: 'Message content required' });
        return;
      }
      const msg = appendAgentMessage({
        sessionId: req.params.id,
        id: typeof id === 'string' ? id : undefined,
        role: role === 'user' ? 'user' : 'assistant',
        content,
        createdAt: typeof createdAt === 'string' ? createdAt : undefined,
      });
      res.json({ ok: true, message: msg });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err) });
    }
  });

  return router;
}
