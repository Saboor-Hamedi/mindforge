/**
 * @file src/features/agent/agentSessionsClient.ts
 * @description Frontend client for SQLite FTS5-backed AI Agent sessions & `/brain` search.
 * Gracefully falls back to bounded localStorage persistence in packaged desktop builds
 * where `/api/agent/sessions` returns `index.html` or is unavailable.
 */
import { AiMessage } from '../../types';

export interface AgentSessionMeta {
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

interface LocalSessionRecord {
  session: AgentSessionMeta;
  messages: AiMessage[];
}

const LOCAL_SESSIONS_KEY = 'mindforge_agent_sessions_fallback_v1';
const MAX_LOCAL_SESSIONS = 40;
const SESSIONS_API_RETRY_COOLDOWN_MS = 30_000;
let sessionsApiPermanentlyDisabled = false;
let sessionsApiRetryAfter = 0;

function canProbeSessionsApi(): boolean {
  return !sessionsApiPermanentlyDisabled && Date.now() >= sessionsApiRetryAfter;
}

function recordSessionsApiSuccess(): void {
  sessionsApiPermanentlyDisabled = false;
  sessionsApiRetryAfter = 0;
}

function recordSessionsApiFailure(resp?: Response, allow404 = false): void {
  if (resp) {
    if (!isJsonResponse(resp) || resp.status === 405 || (!allow404 && resp.status === 404)) {
      sessionsApiPermanentlyDisabled = true;
      return;
    }
    if (allow404 && resp.status === 404) return;
  }
  sessionsApiRetryAfter = Date.now() + SESSIONS_API_RETRY_COOLDOWN_MS;
}

function isJsonResponse(resp: Response): boolean {
  const ct = resp.headers.get('content-type') || '';
  return ct.includes('application/json');
}

function readLocalSessions(): LocalSessionRecord[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(LOCAL_SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as LocalSessionRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalSessions(records: LocalSessionRecord[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const trimmed = records
      .sort((a, b) => Number(b.session.pinned) - Number(a.session.pinned) || b.session.updatedAt.localeCompare(a.session.updatedAt))
      .slice(0, MAX_LOCAL_SESSIONS);
    localStorage.setItem(LOCAL_SESSIONS_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore quota errors in constrained environments
  }
}

function makeLocalId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Exposed for testing to reset the cached backend probe state. */
export function resetAgentSessionsApiCache(): void {
  sessionsApiPermanentlyDisabled = false;
  sessionsApiRetryAfter = 0;
}

export async function fetchAgentSessions(query = ''): Promise<AgentSessionMeta[]> {
  if (canProbeSessionsApi()) {
    try {
      const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
      const resp = await fetch(`/api/agent/sessions${qs}`);
      if (resp.ok && isJsonResponse(resp)) {
        recordSessionsApiSuccess();
        const data = (await resp.json()) as { sessions?: AgentSessionMeta[] };
        return Array.isArray(data.sessions) ? data.sessions : [];
      }
      recordSessionsApiFailure(resp);
    } catch {
      recordSessionsApiFailure();
    }
  }

  const q = query.trim().toLowerCase();
  const records = readLocalSessions();
  return records
    .filter((rec) => {
      if (!q) return true;
      if (rec.session.title.toLowerCase().includes(q)) return true;
      return rec.messages.some((m) => m.content.toLowerCase().includes(q));
    })
    .map((rec) => {
      if (!q) return { ...rec.session, matchSnippet: null };
      const match = rec.messages.find((m) => m.content.toLowerCase().includes(q));
      const idx = match ? match.content.toLowerCase().indexOf(q) : -1;
      const snippet =
        match && idx >= 0
          ? match.content.slice(Math.max(0, idx - 24), Math.min(match.content.length, idx + q.length + 36))
          : null;
      return { ...rec.session, matchSnippet: snippet };
    });
}

export async function createAgentSessionApi(opts?: {
  title?: string;
  provider?: string;
  model?: string;
}): Promise<AgentSessionMeta | null> {
  if (canProbeSessionsApi()) {
    try {
      const resp = await fetch('/api/agent/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts ?? {}),
      });
      if (resp.ok && isJsonResponse(resp)) {
        recordSessionsApiSuccess();
        const data = (await resp.json()) as { session?: AgentSessionMeta };
        return data.session ?? null;
      }
      recordSessionsApiFailure(resp);
    } catch {
      recordSessionsApiFailure();
    }
  }

  const now = new Date().toISOString();
  const session: AgentSessionMeta = {
    id: makeLocalId('sess'),
    title: opts?.title?.trim() || 'New Chat',
    provider: opts?.provider || 'gemini',
    model: opts?.model || 'gemini-2.5-flash',
    pinned: false,
    messageCount: 0,
    createdAt: now,
    updatedAt: now,
    matchSnippet: null,
  };
  const records = readLocalSessions();
  records.unshift({ session, messages: [] });
  writeLocalSessions(records);
  return session;
}

export async function loadAgentSessionApi(
  sessionId: string
): Promise<{ session: AgentSessionMeta; messages: AiMessage[] } | null> {
  if (canProbeSessionsApi()) {
    try {
      const resp = await fetch(`/api/agent/sessions/${encodeURIComponent(sessionId)}`);
      if (resp.ok && isJsonResponse(resp)) {
        recordSessionsApiSuccess();
        const data = (await resp.json()) as {
          session?: AgentSessionMeta;
          messages?: Array<{ id: string; role: 'user' | 'assistant'; content: string; createdAt: string }>;
        };
        if (!data.session) return null;
        return {
          session: data.session,
          messages: (data.messages ?? []).map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            timestamp: m.createdAt,
          })),
        };
      }
      recordSessionsApiFailure(resp, true);
    } catch {
      recordSessionsApiFailure();
    }
  }

  const rec = readLocalSessions().find((r) => r.session.id === sessionId);
  return rec ? { session: rec.session, messages: rec.messages } : null;
}

export async function saveAgentMessageApi(
  sessionId: string,
  msg: { id?: string; role: 'user' | 'assistant'; content: string; createdAt?: string }
): Promise<boolean> {
  if (canProbeSessionsApi()) {
    try {
      const resp = await fetch(`/api/agent/sessions/${encodeURIComponent(sessionId)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(msg),
      });
      if (resp.ok && isJsonResponse(resp)) {
        recordSessionsApiSuccess();
        return true;
      }
      recordSessionsApiFailure(resp, true);
    } catch {
      recordSessionsApiFailure();
    }
  }

  const records = readLocalSessions();
  const idx = records.findIndex((r) => r.session.id === sessionId);
  if (idx < 0) return false;
  const now = msg.createdAt || new Date().toISOString();
  const rec = records[idx];
  rec.messages.push({
    id: msg.id || makeLocalId('msg'),
    role: msg.role,
    content: msg.content,
    timestamp: now,
  });
  rec.session.messageCount = rec.messages.length;
  rec.session.updatedAt = now;
  if (rec.session.title === 'New Chat' && msg.role === 'user') {
    rec.session.title = msg.content.trim().replace(/\s+/g, ' ').slice(0, 48) || 'Chat';
  }
  writeLocalSessions(records);
  return true;
}

export async function patchAgentSessionApi(
  sessionId: string,
  patch: { title?: string; pinned?: boolean }
): Promise<AgentSessionMeta | null> {
  if (canProbeSessionsApi()) {
    try {
      const resp = await fetch(`/api/agent/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (resp.ok && isJsonResponse(resp)) {
        recordSessionsApiSuccess();
        const data = (await resp.json()) as { session?: AgentSessionMeta };
        return data.session ?? null;
      }
      recordSessionsApiFailure(resp, true);
    } catch {
      recordSessionsApiFailure();
    }
  }

  const records = readLocalSessions();
  const rec = records.find((r) => r.session.id === sessionId);
  if (!rec) return null;
  if (typeof patch.title === 'string' && patch.title.trim()) rec.session.title = patch.title.trim();
  if (typeof patch.pinned === 'boolean') rec.session.pinned = patch.pinned;
  rec.session.updatedAt = new Date().toISOString();
  writeLocalSessions(records);
  return rec.session;
}

export async function deleteAgentSessionApi(sessionId: string): Promise<boolean> {
  if (canProbeSessionsApi()) {
    try {
      const resp = await fetch(`/api/agent/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
      });
      if (resp.ok && isJsonResponse(resp)) {
        recordSessionsApiSuccess();
        return true;
      }
      recordSessionsApiFailure(resp, true);
    } catch {
      recordSessionsApiFailure();
    }
  }

  const records = readLocalSessions();
  const next = records.filter((r) => r.session.id !== sessionId);
  if (next.length === records.length) return false;
  writeLocalSessions(next);
  return true;
}
