/**
 * @file src/features/agent/agentSessionsClient.ts
 * @description Frontend client for SQLite FTS5-backed AI Agent sessions & `/brain` search.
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

export async function fetchAgentSessions(query = ''): Promise<AgentSessionMeta[]> {
  try {
    const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
    const resp = await fetch(`/api/agent/sessions${qs}`);
    if (!resp.ok) return [];
    const data = (await resp.json()) as { sessions?: AgentSessionMeta[] };
    return Array.isArray(data.sessions) ? data.sessions : [];
  } catch {
    return [];
  }
}

export async function createAgentSessionApi(opts?: {
  title?: string;
  provider?: string;
  model?: string;
}): Promise<AgentSessionMeta | null> {
  try {
    const resp = await fetch('/api/agent/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts ?? {}),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { session?: AgentSessionMeta };
    return data.session ?? null;
  } catch {
    return null;
  }
}

export async function loadAgentSessionApi(
  sessionId: string
): Promise<{ session: AgentSessionMeta; messages: AiMessage[] } | null> {
  try {
    const resp = await fetch(`/api/agent/sessions/${encodeURIComponent(sessionId)}`);
    if (!resp.ok) return null;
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
  } catch {
    return null;
  }
}

export async function saveAgentMessageApi(
  sessionId: string,
  msg: { id?: string; role: 'user' | 'assistant'; content: string; createdAt?: string }
): Promise<boolean> {
  try {
    const resp = await fetch(`/api/agent/sessions/${encodeURIComponent(sessionId)}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(msg),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export async function patchAgentSessionApi(
  sessionId: string,
  patch: { title?: string; pinned?: boolean }
): Promise<AgentSessionMeta | null> {
  try {
    const resp = await fetch(`/api/agent/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { session?: AgentSessionMeta };
    return data.session ?? null;
  } catch {
    return null;
  }
}

export async function deleteAgentSessionApi(sessionId: string): Promise<boolean> {
  try {
    const resp = await fetch(`/api/agent/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    });
    return resp.ok;
  } catch {
    return false;
  }
}
