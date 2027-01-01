/**
 * @file scripts/agentDb.ts
 * @description Persistent SQLite FTS5 database (`~/.mindforge/appData/mindforge_agent.db`)
 * powering:
 *  1. AI Agent Sessions & Messages with FTS5 full-text search (BM25 ranking + snippets)
 *  2. `/brain/*.md` IDE Knowledge Base indexed in FTS5 so the AI Agent understands
 *     every feature, command, setting, LSP server, and workflow in MF IDE.
 *
 * Uses Node's native `node:sqlite` (`DatabaseSync`) with WAL mode & foreign keys,
 * sharing the exact same schema and file path as Rust `rusqlite` FTS5.
 */
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export interface AgentSessionRow {
  id: string;
  title: string;
  provider: string;
  model: string;
  pinned: boolean;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
  matchSnippet?: string | null;
}

export interface AgentMessageRow {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

export interface BrainSearchHit {
  slug: string;
  title: string;
  relPath: string;
  snippet: string;
  content: string;
  rank: number;
}

let dbInstance: DatabaseSync | null = null;
let dbFilePathOverride: string | null = null;

export function getAgentDbPath(): string {
  if (dbFilePathOverride) return dbFilePathOverride;
  return path.join(os.homedir(), '.mindforge', 'appData', 'mindforge_agent.db');
}

/** Allow tests to use an isolated temporary SQLite FTS5 file. */
export function setAgentDbPathForTests(customPath: string | null): void {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore
    }
    dbInstance = null;
  }
  dbFilePathOverride = customPath;
}

/** Sanitizes arbitrary user/code search strings into safe FTS5 MATCH queries. */
export function sanitizeFtsQuery(raw: string): string {
  const tokens = raw
    .toLowerCase()
    .replace(/[^a-z0-9_./:-]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''))
    .filter((t) => t.length >= 2)
    .slice(0, 10);

  if (tokens.length === 0) return '';
  return tokens.map((t) => `"${t.replace(/"/g, '""')}"*`).join(' OR ');
}

export function getAgentDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const dbPath = getAgentDbPath();
  fsSync.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS agent_sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'gemini',
      model TEXT NOT NULL DEFAULT '',
      pinned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_agent_messages_session_created
      ON agent_messages(session_id, created_at);

    CREATE VIRTUAL TABLE IF NOT EXISTS agent_sessions_fts USING fts5(
      session_id UNINDEXED,
      title,
      tokenize = 'porter unicode61'
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS agent_messages_fts USING fts5(
      message_id UNINDEXED,
      session_id UNINDEXED,
      role UNINDEXED,
      content,
      tokenize = 'porter unicode61'
    );

    CREATE TABLE IF NOT EXISTS brain_docs (
      slug TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      rel_path TEXT NOT NULL,
      content TEXT NOT NULL,
      mtime_ms REAL NOT NULL
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS brain_docs_fts USING fts5(
      slug UNINDEXED,
      title,
      content,
      tokenize = 'porter unicode61'
    );
  `);
  dbInstance = db;
  return db;
}

// ── SESSION CRUD + FTS5 SEARCH ────────────────────────────────────────────────────────────

export function createAgentSession(opts?: {
  id?: string;
  title?: string;
  provider?: string;
  model?: string;
}): AgentSessionRow {
  const db = getAgentDb();
  const id = opts?.id?.trim() || `sess_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const title = (opts?.title ?? 'New Chat').trim() || 'New Chat';
  const provider = (opts?.provider ?? 'gemini').trim();
  const model = (opts?.model ?? '').trim();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO agent_sessions (id, title, provider, model, pinned, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, ?, ?)`
  ).run(id, title, provider, model, now, now);

  db.prepare(`INSERT INTO agent_sessions_fts (session_id, title) VALUES (?, ?)`).run(id, title);

  return {
    id,
    title,
    provider,
    model,
    pinned: false,
    messageCount: 0,
    createdAt: now,
    updatedAt: now,
  };
}

export function listAgentSessions(query = '', limit = 50): AgentSessionRow[] {
  const db = getAgentDb();
  const fts = sanitizeFtsQuery(query);

  if (!fts) {
    const rows = db
      .prepare(
        `SELECT s.id, s.title, s.provider, s.model, s.pinned, s.created_at, s.updated_at,
                (SELECT COUNT(*) FROM agent_messages m WHERE m.session_id = s.id) AS msg_count
         FROM agent_sessions s
         ORDER BY s.pinned DESC, s.updated_at DESC
         LIMIT ?`
      )
      .all(limit) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      provider: String(r.provider),
      model: String(r.model),
      pinned: Boolean(r.pinned),
      messageCount: Number(r.msg_count ?? 0),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      matchSnippet: null,
    }));
  }

  // FTS5 BM25 search across BOTH session titles and full message bodies!
  const rows = db
    .prepare(
      `WITH hits AS (
         SELECT session_id, bm25(agent_sessions_fts) AS score, title AS snip
         FROM agent_sessions_fts
         WHERE agent_sessions_fts MATCH ?
         UNION ALL
         SELECT session_id, bm25(agent_messages_fts) AS score,
                snippet(agent_messages_fts, 3, '[', ']', '…', 14) AS snip
         FROM agent_messages_fts
         WHERE agent_messages_fts MATCH ?
       ),
       ranked AS (
         SELECT session_id, MIN(score) AS best_score, MAX(snip) AS best_snip
         FROM hits
         GROUP BY session_id
       )
       SELECT s.id, s.title, s.provider, s.model, s.pinned, s.created_at, s.updated_at,
              (SELECT COUNT(*) FROM agent_messages m WHERE m.session_id = s.id) AS msg_count,
              r.best_snip
       FROM ranked r
       JOIN agent_sessions s ON s.id = r.session_id
       ORDER BY r.best_score ASC, s.updated_at DESC
       LIMIT ?`
    )
    .all(fts, fts, limit) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    provider: String(r.provider),
    model: String(r.model),
    pinned: Boolean(r.pinned),
    messageCount: Number(r.msg_count ?? 0),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    matchSnippet: typeof r.best_snip === 'string' ? r.best_snip : null,
  }));
}

export function getAgentSessionWithMessages(
  sessionId: string
): { session: AgentSessionRow; messages: AgentMessageRow[] } | null {
  const db = getAgentDb();
  const s = db
    .prepare(
      `SELECT id, title, provider, model, pinned, created_at, updated_at
       FROM agent_sessions WHERE id = ?`
    )
    .get(sessionId) as Record<string, unknown> | undefined;

  if (!s) return null;

  const msgs = db
    .prepare(
      `SELECT id, session_id, role, content, created_at
       FROM agent_messages
       WHERE session_id = ?
       ORDER BY created_at ASC, rowid ASC`
    )
    .all(sessionId) as Array<Record<string, unknown>>;

  return {
    session: {
      id: String(s.id),
      title: String(s.title),
      provider: String(s.provider),
      model: String(s.model),
      pinned: Boolean(s.pinned),
      messageCount: msgs.length,
      createdAt: String(s.created_at),
      updatedAt: String(s.updated_at),
    },
    messages: msgs.map((m) => ({
      id: String(m.id),
      sessionId: String(m.session_id),
      role: m.role === 'user' ? 'user' : 'assistant',
      content: String(m.content),
      createdAt: String(m.created_at),
    })),
  };
}

export function updateAgentSession(
  sessionId: string,
  patch: { title?: string; pinned?: boolean; provider?: string; model?: string }
): AgentSessionRow | null {
  const db = getAgentDb();
  const existing = getAgentSessionWithMessages(sessionId);
  if (!existing) return null;

  const nextTitle = patch.title !== undefined ? patch.title.trim() || existing.session.title : existing.session.title;
  const nextPinned = patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : existing.session.pinned ? 1 : 0;
  const nextProvider = patch.provider ?? existing.session.provider;
  const nextModel = patch.model ?? existing.session.model;
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE agent_sessions
     SET title = ?, pinned = ?, provider = ?, model = ?, updated_at = ?
     WHERE id = ?`
  ).run(nextTitle, nextPinned, nextProvider, nextModel, now, sessionId);

  if (patch.title !== undefined) {
    db.prepare(`DELETE FROM agent_sessions_fts WHERE session_id = ?`).run(sessionId);
    db.prepare(`INSERT INTO agent_sessions_fts (session_id, title) VALUES (?, ?)`).run(sessionId, nextTitle);
  }

  return {
    ...existing.session,
    title: nextTitle,
    pinned: Boolean(nextPinned),
    provider: nextProvider,
    model: nextModel,
    updatedAt: now,
  };
}

export function deleteAgentSession(sessionId: string): boolean {
  const db = getAgentDb();
  db.prepare(`DELETE FROM agent_sessions_fts WHERE session_id = ?`).run(sessionId);
  db.prepare(`DELETE FROM agent_messages_fts WHERE session_id = ?`).run(sessionId);
  const res = db.prepare(`DELETE FROM agent_sessions WHERE id = ?`).run(sessionId);
  return Number(res.changes ?? 0) > 0;
}

export function appendAgentMessage(opts: {
  sessionId: string;
  id?: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt?: string;
}): AgentMessageRow {
  const db = getAgentDb();
  const id = opts.id?.trim() || `msg_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const createdAt = opts.createdAt || new Date().toISOString();

  // Auto-create session if missing
  const exists = db.prepare(`SELECT id, title FROM agent_sessions WHERE id = ?`).get(opts.sessionId) as
    | { id: string; title: string }
    | undefined;
  if (!exists) {
    createAgentSession({
      id: opts.sessionId,
      title: opts.role === 'user' ? opts.content.slice(0, 56).replace(/\s+/g, ' ').trim() : 'New Chat',
    });
  } else if (exists.title === 'New Chat' && opts.role === 'user' && opts.content.trim()) {
    const autoTitle = opts.content.replace(/\s+/g, ' ').trim().slice(0, 56);
    updateAgentSession(opts.sessionId, { title: autoTitle });
  }

  db.prepare(
    `INSERT OR REPLACE INTO agent_messages (id, session_id, role, content, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(id, opts.sessionId, opts.role, opts.content, createdAt);

  db.prepare(`DELETE FROM agent_messages_fts WHERE message_id = ?`).run(id);
  db.prepare(
    `INSERT INTO agent_messages_fts (message_id, session_id, role, content)
     VALUES (?, ?, ?, ?)`
  ).run(id, opts.sessionId, opts.role, opts.content);

  db.prepare(`UPDATE agent_sessions SET updated_at = ? WHERE id = ?`).run(createdAt, opts.sessionId);

  return {
    id,
    sessionId: opts.sessionId,
    role: opts.role,
    content: opts.content,
    createdAt,
  };
}

// ── `/brain` FOLDER FTS5 INDEXING & BM25 SEARCH ───────────────────────────────────────────

export async function syncBrainFolderToFts(brainDir: string): Promise<{ indexed: number }> {
  const db = getAgentDb();
  let entries: string[] = [];
  try {
    const dirents = await fs.readdir(brainDir, { withFileTypes: true });
    entries = dirents
      .filter((d) => d.isFile() && /\.(md|txt)$/i.test(d.name))
      .map((d) => d.name);
  } catch {
    return { indexed: 0 };
  }

  let indexed = 0;
  const activeSlugs = new Set<string>();
  for (const name of entries) {
    const fullPath = path.join(brainDir, name);
    try {
      const stat = await fs.stat(fullPath);
      const slug = name.replace(/\.(md|txt)$/i, '');
      activeSlugs.add(slug);
      const content = await fs.readFile(fullPath, 'utf8');
      const existing = db
        .prepare(`SELECT mtime_ms, content FROM brain_docs WHERE slug = ?`)
        .get(slug) as { mtime_ms: number; content: string } | undefined;

      if (existing && existing.content === content && Math.abs(existing.mtime_ms - stat.mtimeMs) < 1) {
        indexed++;
        continue;
      }

      const headingMatch = content.match(/^#\s+(.+)$/m);
      const title = headingMatch ? headingMatch[1].trim() : slug;
      const relPath = `brain/${name}`;

      db.prepare(
        `INSERT OR REPLACE INTO brain_docs (slug, title, rel_path, content, mtime_ms)
         VALUES (?, ?, ?, ?, ?)`
      ).run(slug, title, relPath, content, stat.mtimeMs);

      db.prepare(`DELETE FROM brain_docs_fts WHERE slug = ?`).run(slug);
      db.prepare(
        `INSERT INTO brain_docs_fts (slug, title, content)
         VALUES (?, ?, ?)`
      ).run(slug, title, content);

      indexed++;
    } catch {
      // skip unreadable file
    }
  }

  // Prune stale docs removed from /brain so the agent never retrieves deleted facts
  const existingRows = db.prepare(`SELECT slug FROM brain_docs`).all() as Array<{ slug: string }>;
  for (const row of existingRows) {
    if (!activeSlugs.has(row.slug)) {
      db.prepare(`DELETE FROM brain_docs WHERE slug = ?`).run(row.slug);
      db.prepare(`DELETE FROM brain_docs_fts WHERE slug = ?`).run(row.slug);
    }
  }

  return { indexed };
}

export function searchBrainFts(query: string, limit = 4): BrainSearchHit[] {
  const db = getAgentDb();
  const fts = sanitizeFtsQuery(query);
  if (!fts) return [];

  const rows = db
    .prepare(
      `SELECT d.slug, d.title, d.rel_path, d.content,
              snippet(brain_docs_fts, 2, '[', ']', '…', 24) AS snip,
              bm25(brain_docs_fts, 2.0, 1.0) AS rank
       FROM brain_docs_fts
       JOIN brain_docs d ON d.slug = brain_docs_fts.slug
       WHERE brain_docs_fts MATCH ?
       ORDER BY rank ASC
       LIMIT ?`
    )
    .all(fts, limit) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    slug: String(r.slug),
    title: String(r.title),
    relPath: String(r.rel_path),
    snippet: String(r.snip ?? ''),
    content: String(r.content ?? ''),
    rank: Number(r.rank ?? 0),
  }));
}
