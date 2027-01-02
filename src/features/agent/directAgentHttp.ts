/**
 * @file src/features/agent/directAgentHttp.ts
 * @description Shared HTTP retry, friendly error formatting, SSE reader, and prompt helpers
 * for the browser/Tauri direct AI Agent client.
 */
import type { AgentProviderId } from './agentConfig';
import type { AgentFile, DirectAgentPayload } from './directAgentTools';

export interface DirectAgentOptions {
  payload: DirectAgentPayload;
  provider: AgentProviderId;
  apiKey: string;
  model: string;
  baseUrl?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  maxRetries?: number;
  onDelta: (text: string) => void;
  onTool?: (detail: string) => void;
}

const DEFAULT_TIMEOUT_MS = 45_000;
const DEFAULT_MAX_RETRIES = 2;
const RETRYABLE_STATUSES = new Set([408, 429, 502, 503, 504]);

export function friendlyProviderError(provider: string, status: number, rawBody: string): string {
  const snippet = rawBody.trim().slice(0, 200);
  if (status === 401 || status === 403) {
    return `${provider} rejected your API key (HTTP ${status}). Check Settings → AI Agent and verify the key has access to this model.`;
  }
  if (status === 429) {
    return `${provider} rate-limited the request (HTTP 429). Wait a moment and retry.${snippet ? ` (${snippet})` : ''}`;
  }
  if (status >= 500) {
    return `${provider} is temporarily unavailable (HTTP ${status}).${snippet ? ` ${snippet}` : ''}`;
  }
  return `${provider} returned HTTP ${status}${snippet ? `: ${snippet}` : ''}`;
}

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Resilient fetch wrapper for packaged desktop / browser direct mode:
 * applies a per-attempt timeout and jittered exponential backoff on 429/5xx.
 */
export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  opts?: { provider?: string; timeoutMs?: number; maxRetries?: number }
): Promise<Response> {
  const provider = opts?.provider || 'Provider';
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = opts?.maxRetries ?? DEFAULT_MAX_RETRIES;
  const callerSignal = init.signal ?? undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (callerSignal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const attemptController = new AbortController();
    let timedOut = false;
    const onCallerAbort = () => attemptController.abort();
    callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      attemptController.abort();
    }, timeoutMs);

    try {
      const resp = await fetch(url, { ...init, signal: attemptController.signal });
      if (resp.ok || !RETRYABLE_STATUSES.has(resp.status) || attempt === maxRetries) {
        return resp;
      }
      const retryAfter = Number(resp.headers.get('retry-after') || '');
      const baseDelay = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(8000, retryAfter * 1000)
        : 450 * 2 ** attempt;
      await waitWithAbort(baseDelay + Math.round(Math.random() * 180), callerSignal);
    } catch (err) {
      if (callerSignal?.aborted) throw err;
      if (attempt < maxRetries) {
        await waitWithAbort(450 * 2 ** attempt + Math.round(Math.random() * 180), callerSignal);
        continue;
      }
      if (timedOut) {
        throw new Error(`${provider} timed out after ${Math.round(timeoutMs / 1000)}s. Try a shorter prompt or retry.`);
      }
      const rawMsg = err instanceof Error ? err.message : 'Network error';
      if (/failed to fetch|networkerror|load failed/i.test(rawMsg)) {
        throw new Error(
          `Could not reach ${provider} directly (network or CORS blocked). Check your connection or run the local server.`
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    }
  }
  throw new Error(`${provider} request failed after retries.`);
}

function isIdeWorkflowQuestion(prompt: string): boolean {
  return /\b(mindforge|mf\s+ide|init\.lua|shortcut|keybind|keymap|theme|icon\s*pack|marketplace|neovim|nvim|mason|lsp|command\s*dock|split|tab|terminal|lunaline|dim|twilight|setting|exclusion|brain|session|fts|emmet|checkhealth|live\s*server)\b/i.test(
    prompt
  );
}

export function buildSystemInstruction(payload: DirectAgentPayload, files: AgentFile[]): string {
  const userPrompt = typeof payload.prompt === 'string' ? payload.prompt : '';
  const activeFilePath = typeof payload.activeFilePath === 'string' ? payload.activeFilePath : null;
  const activeCursorLine =
    typeof payload.activeCursorLine === 'number' && Number.isFinite(payload.activeCursorLine)
      ? payload.activeCursorLine
      : null;
  const mentionedPaths = Array.isArray(payload.mentionedPaths)
    ? payload.mentionedPaths.filter((p): p is string => typeof p === 'string')
    : [];
  const excludePatterns = Array.isArray(payload.excludePatterns)
    ? payload.excludePatterns.filter((p): p is string => typeof p === 'string')
    : [];
  const sqlDialect = typeof payload.sqlDialect === 'string' ? payload.sqlDialect : 'postgresql';
  const scope = payload.scope === 'active' ? 'active' : 'project';
  const agentMode = payload.agentMode === 'edit' ? 'edit' : 'explain';
  const attachedContext =
    typeof payload.attachedContext === 'string' && payload.attachedContext.trim()
      ? payload.attachedContext.trim().slice(0, 3200)
      : null;
  const rawDocs = typeof payload.ideKnowledgeContext === 'string' ? payload.ideKnowledgeContext : '';
  const ideKnowledgeContext =
    rawDocs && isIdeWorkflowQuestion(userPrompt) ? rawDocs.slice(0, 2600) : null;

  const compactTree = files
    .slice(0, 45)
    .map((f) => `${f.path} (${f.content.split('\n').length}L)`)
    .join(', ');

  const modeRule =
    agentMode === 'edit'
      ? '1. Edit mode: propose minimal, ready-to-apply patches using `suggest_code_change` (or fenced ```suggest-edit JSON with `file`, `startLine`, `endLine`, `title`, `rationale`, `before`, `after`). Keep prose brief (1–2 lines explaining why) and end with one quick verification hint.'
      : '1. Explain mode (teach, do not auto-rewrite): NEVER write out an entire replacement file unless explicitly asked. State what needs to change & why (1–2 lines), cite [[path/to/file]] + line numbers, share a minimal focused snippet (3–12 lines), and end with one brief check/test hint.';

  return [
    'You are the MINDFORGE Engineering Mentor — a calm, concise coding teacher and bug investigator.',
    'Tools: `get_project_architecture`, `explain_file_role`, `get_symbol_definition`, `trace_execution_flow`, `analyze_code_complexity`, `get_test_coverage_map`, `get_file_outline`, `get_file_slice_around`, `get_symbol_usages`, `get_file_diagnostics`, `get_file_imports`, `find_todos_and_hotspots`, `get_sql_schema_summary`, `compare_files`, `suggest_code_change`, `read_file`, `search_files`, `get_active_excerpt`, `list_files`, `search_brain`.',
    'Token & mentoring discipline: start with `get_project_architecture` for repo overview, `explain_file_role` to orient on a file, `get_symbol_definition` for exact definitions + doc comments, `trace_execution_flow` for end-to-end "how does X work?" questions, `analyze_code_complexity` / `get_test_coverage_map` for coaching reviews, and `get_file_outline` / `get_file_slice_around` / `get_file_diagnostics` before larger reads with `read_file`.',
    '',
    'MENTORING RULES:',
    modeRule,
    '2. For IDE usage, shortcuts, themes, LSP, or settings questions, silently call `search_brain` and answer directly with the exact shortcut, `:command`, and minimal `init.lua` snippet. NEVER mention "the brain", `brain/`, or internal documentation filenames/paths to the user.',
    '3. Respect exclusions: ' + (excludePatterns.length > 0 ? excludePatterns.join(', ') : '(none)') + '.',
    '4. Be crisp, encouraging, and low-token. Invoke tools only through the native tool-calling interface.',
    '',
    `CONTEXT: mode=${agentMode} | scope=${scope === 'active' ? 'active+mentions' : 'workspace'} | active=${activeFilePath ?? '(none)'}${activeCursorLine ? `:L${activeCursorLine}` : ''} | sql=${sqlDialect.toUpperCase()}${mentionedPaths.length > 0 ? ` | pinned=${mentionedPaths.join(', ')}` : ''}`,
    attachedContext ? `\nATTACHED CONTEXT:\n${attachedContext}` : '',
    ideKnowledgeContext ? `\nIDE DOCS:\n${ideKnowledgeContext}` : '',
    `\nFILES (${files.length}${files.length > 45 ? ', first 45 — use list_files' : ''}): ${compactTree || '(empty)'}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildHistory(payload: DirectAgentPayload): Array<{ role: 'user' | 'assistant'; content: string }> {
  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  return messages
    .slice(-7, -1)
    .filter(
      (m): m is { role: 'user' | 'assistant'; content: string } =>
        Boolean(m) &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string' &&
        m.content.trim().length > 0
    )
    .map((m) => ({
      role: m.role,
      content: m.content.slice(0, m.role === 'assistant' ? 800 : 1000),
    }));
}

export async function readSseData(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal | undefined,
  onData: (dataStr: string) => void
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const handleLine = (rawLine: string) => {
    const trimmed = rawLine.trim();
    if (!trimmed.startsWith('data:')) return;
    const dataStr = trimmed.slice(5).trim();
    if (!dataStr || dataStr === '[DONE]') return;
    onData(dataStr);
  };
  while (true) {
    const { done, value } = await reader.read();
    if (done || signal?.aborted) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.replace(/\r\n/g, '\n').split('\n');
    buffer = lines.pop() ?? '';
    for (const rawLine of lines) handleLine(rawLine);
  }
  buffer += decoder.decode();
  if (buffer.trim()) handleLine(buffer);
}
