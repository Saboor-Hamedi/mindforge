/**
 * @file src/features/agent/directAgentClient.ts
 * @description Browser/Tauri-native AI Agent fallback. Used when the local Express
 * API server is unavailable (e.g. packaged Tauri desktop builds where `/api/*` returns
 * the SPA index.html instead of JSON). Talks directly to the selected provider and
 * runs the workspace tools against the files sent in the request payload (via `directAgentTools.ts`).
 */
import type { AgentProviderId } from './agentConfig';
import { createInlineToolCallFilter, parseInlineToolCalls } from './inlineToolCalls';
import {
  clearDirectDeltaFileCache,
  createDirectToolExecutor,
  normalizeDirectFiles,
  type AgentFile,
  type DirectAgentPayload,
} from './directAgentTools';

export { clearDirectDeltaFileCache, normalizeDirectFiles };
export type { DirectAgentPayload };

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

function buildSystemInstruction(payload: DirectAgentPayload, files: AgentFile[]): string {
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
  const rawDocs = typeof payload.ideKnowledgeContext === 'string' ? payload.ideKnowledgeContext : '';
  const ideKnowledgeContext =
    rawDocs && isIdeWorkflowQuestion(userPrompt) ? rawDocs.slice(0, 2600) : null;

  const compactTree = files
    .slice(0, 45)
    .map((f) => `${f.path} (${f.content.split('\n').length}L)`)
    .join(', ');

  return [
    'You are the MINDFORGE Engineering Mentor — a calm, concise coding teacher and bug investigator.',
    'Tools: `get_file_outline`, `get_file_slice_around`, `get_symbol_usages`, `get_file_diagnostics`, `read_file`, `search_files`, `get_active_excerpt`, `list_files`, `search_brain`.',
    'Token discipline: start with `get_file_outline`, `get_file_slice_around`, or `get_file_diagnostics` before larger reads with `read_file`.',
    '',
    'MENTORING RULES:',
    '1. Teach, do not auto-rewrite: NEVER write out an entire replacement file unless explicitly asked. State what needs to change & why (1–2 lines), cite [[path/to/file]] + line numbers, share a minimal focused snippet (3–12 lines), and end with one brief check/test hint.',
    '2. For IDE usage, shortcuts, themes, LSP, or settings questions, call `search_brain` and give the exact shortcut, `:command`, and minimal `init.lua` snippet. Do NOT cite internal IDE source files unless asked.',
    '3. Respect exclusions: ' + (excludePatterns.length > 0 ? excludePatterns.join(', ') : '(none)') + '.',
    '4. Be crisp, encouraging, and low-token. Invoke tools only through the native tool-calling interface.',
    '',
    `CONTEXT: scope=${scope === 'active' ? 'active+mentions' : 'workspace'} | active=${activeFilePath ?? '(none)'}${activeCursorLine ? `:L${activeCursorLine}` : ''} | sql=${sqlDialect.toUpperCase()}${mentionedPaths.length > 0 ? ` | pinned=${mentionedPaths.join(', ')}` : ''}`,
    ideKnowledgeContext ? `\nIDE DOCS:\n${ideKnowledgeContext}` : '',
    `\nFILES (${files.length}${files.length > 45 ? ', first 45 — use list_files' : ''}): ${compactTree || '(empty)'}`,
    typeof payload.learnerContext === 'string' && payload.learnerContext.trim()
      ? `Learner profile:\n${payload.learnerContext.slice(0, 600)}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildHistory(payload: DirectAgentPayload): Array<{ role: 'user' | 'assistant'; content: string }> {
  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  // The current user prompt is the last item in payload.messages; use payload.prompt instead.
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

async function readSseData(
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

async function runOpenAiCompatible(
  opts: DirectAgentOptions,
  systemInstruction: string,
  toolExecutor: ReturnType<typeof createDirectToolExecutor>
): Promise<string> {
  const { payload, model, signal, onDelta, onTool } = opts;
  const userPrompt = (typeof payload.prompt === 'string' ? payload.prompt : '').trim();
  const baseUrl = (opts.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const endpoint = `${baseUrl}/chat/completions`;
  const convMessages: Array<Record<string, unknown>> = [
    { role: 'system', content: systemInstruction },
    ...buildHistory(payload),
    { role: 'user', content: userPrompt },
  ];
  let fullText = '';
  const maxSteps = 6;
  let ranAnyTool = false;
  let hasNativeToolHistory = false;
  let lastStepHadTools = false;
  let lastStepEmittedText = false;
  const seenCallSigs = new Set<string>();

  const emitChunk = (chunk: string) => {
    if (!chunk) return;
    fullText += chunk;
    onDelta(chunk);
  };

  for (let step = 0; step < maxSteps; step++) {
    if (signal?.aborted) break;
    const isFinalStep = step === maxSteps - 1;
    const upstream = await fetchWithRetry(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${opts.apiKey}`,
        },
        body: JSON.stringify({
          model,
          stream: true,
          messages: convMessages,
          ...(isFinalStep ? {} : { tools: toolExecutor.openAiToolDefs }),
        }),
        signal,
      },
      { provider: opts.provider, timeoutMs: opts.timeoutMs, maxRetries: opts.maxRetries }
    );

    if (!upstream.ok || !upstream.body) {
      const errText = await upstream.text().catch(() => '');
      throw new Error(friendlyProviderError(opts.provider, upstream.status, errText));
    }

    const toolCalls = new Map<number, { id: string; name: string; arguments: string }>();
    const inlineFilter = createInlineToolCallFilter();
    let stepVisibleText = '';
    let stepReasoningText = '';
    let emittedSeparator = false;

    await readSseData(upstream.body, signal, (dataStr) => {
      try {
        const parsed = JSON.parse(dataStr) as {
          choices?: Array<{
            delta?: {
              content?: string;
              reasoning_content?: string;
              tool_calls?: Array<{
                index?: number;
                id?: string;
                function?: { name?: string; arguments?: string };
              }>;
            };
          }>;
        };
        const d = parsed.choices?.[0]?.delta;
        if (typeof d?.reasoning_content === 'string' && d.reasoning_content) {
          stepReasoningText += d.reasoning_content;
        }
        if (d?.content) {
          const visible = inlineFilter.push(d.content);
          if (visible) {
            if (!emittedSeparator && fullText && !/\s$/.test(fullText) && !/^\s/.test(visible)) {
              emitChunk('\n\n');
            }
            emittedSeparator = true;
            stepVisibleText += visible;
            emitChunk(visible);
          }
        }
        if (Array.isArray(d?.tool_calls)) {
          for (const tc of d.tool_calls) {
            const idx = tc.index ?? 0;
            const cur = toolCalls.get(idx) ?? { id: tc.id || `call_${step}_${idx}`, name: '', arguments: '' };
            if (tc.id) cur.id = tc.id;
            if (tc.function?.name) cur.name += tc.function.name;
            if (tc.function?.arguments) cur.arguments += tc.function.arguments;
            toolCalls.set(idx, cur);
          }
        }
      } catch {
        // skip non-JSON / heartbeat frames
      }
    });

    const tail = inlineFilter.finish();
    if (tail) {
      if (!emittedSeparator && fullText && !/\s$/.test(fullText) && !/^\s/.test(tail)) {
        emitChunk('\n\n');
      }
      stepVisibleText += tail;
      emitChunk(tail);
    }

    lastStepEmittedText = stepVisibleText.trim().length > 0;

    // Some models/proxies emit tool-call markup as plain text instead of native tool_calls.
    const inlineCalls = parseInlineToolCalls(inlineFilter.getRawMarkup());
    let nextIdx = 0;
    for (const existing of toolCalls.keys()) nextIdx = Math.max(nextIdx, existing + 1);
    for (const call of inlineCalls) {
      nextIdx += 1;
      toolCalls.set(nextIdx, {
        id: `call_${step}_inline_${nextIdx}`,
        name: call.name,
        arguments: JSON.stringify(call.args),
      });
    }

    if (toolCalls.size === 0) {
      lastStepHadTools = false;
      break;
    }

    const orderedCalls = Array.from(toolCalls.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v);

    // Prevent infinite loops if a model repeats the exact same tool call on back-to-back steps.
    const novelCalls = orderedCalls.filter((c) => !seenCallSigs.has(`${c.name}:${c.arguments}`));
    if (novelCalls.length === 0) {
      lastStepHadTools = true;
      break;
    }
    for (const c of novelCalls) seenCallSigs.add(`${c.name}:${c.arguments}`);
    ranAnyTool = true;
    lastStepHadTools = true;

    const parseToolArgs = (raw: string): Record<string, unknown> => {
      try {
        return JSON.parse(raw || '{}') as Record<string, unknown>;
      } catch {
        return {};
      }
    };

    if (inlineCalls.length > 0) {
      // Never echo raw DSML/XML markup back into assistant history — some models halt immediately
      // when they see their own malformed tags. Keep only the clean prose and provide tool output.
      const cleanLead = stepVisibleText.trim() || `Checking ${novelCalls.map((c) => c.name).join(', ')}.`;
      const assistantMsg: Record<string, unknown> = { role: 'assistant', content: cleanLead };
      if (stepReasoningText) assistantMsg.reasoning_content = stepReasoningText;
      convMessages.push(assistantMsg);
      const results = await Promise.all(
        novelCalls.map(async (call) => {
          const out = await toolExecutor.runTool(call.name, parseToolArgs(call.arguments));
          onTool?.(out.detail);
          return `[${call.name} result]\n${out.result}`;
        })
      );
      convMessages.push({
        role: 'user',
        content:
          `Tool results:\n\n${results.join('\n\n')}\n\n` +
          'Now continue your explanation using these results. Give a complete, helpful mentoring answer (file paths, line numbers, minimal snippet, and next check). Never print raw DSML/XML tool-call markup.',
      });
      continue;
    }

    hasNativeToolHistory = true;
    const assistantToolMsg: Record<string, unknown> = {
      role: 'assistant',
      content: stepVisibleText.trim() || null,
      tool_calls: orderedCalls.map((c) => ({
        id: c.id,
        type: 'function',
        function: { name: c.name, arguments: c.arguments },
      })),
    };
    if (stepReasoningText) assistantToolMsg.reasoning_content = stepReasoningText;
    convMessages.push(assistantToolMsg);

    const toolMsgs = await Promise.all(
      orderedCalls.map(async (call) => {
        const out = await toolExecutor.runTool(call.name, parseToolArgs(call.arguments));
        onTool?.(out.detail);
        return { role: 'tool', tool_call_id: call.id, content: out.result };
      })
    );
    convMessages.push(...toolMsgs);
  }

  // If tools executed but the follow-up step ended without visible prose, force one synthesis pass.
  if (!signal?.aborted && ranAnyTool && (lastStepHadTools || !lastStepEmittedText)) {
    convMessages.push({
      role: 'user',
      content:
        'Using all the tool results already gathered above, write your complete mentoring answer now. Do not call any more tools and never print DSML/XML markup.',
    });
    const synthBody: Record<string, unknown> = {
      model,
      stream: true,
      messages: convMessages,
      // Strict providers reject tool_calls/tool messages if `tools` is omitted.
      ...(hasNativeToolHistory ? { tools: toolExecutor.openAiToolDefs, tool_choice: 'none' } : {}),
    };
    let synthResp = await fetchWithRetry(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${opts.apiKey}`,
        },
        body: JSON.stringify(synthBody),
        signal,
      },
      { provider: opts.provider, timeoutMs: opts.timeoutMs, maxRetries: opts.maxRetries }
    );
    if (!synthResp.ok && hasNativeToolHistory) {
      synthResp = await fetchWithRetry(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${opts.apiKey}`,
          },
          body: JSON.stringify({ model, stream: true, messages: convMessages }),
          signal,
        },
        { provider: opts.provider, timeoutMs: opts.timeoutMs, maxRetries: opts.maxRetries }
      );
    }
    if (!synthResp.ok || !synthResp.body) {
      const errText = await synthResp.text().catch(() => '');
      if (fullText.trim().length < 80) {
        throw new Error(friendlyProviderError(opts.provider, synthResp.status, errText));
      }
    } else {
      const synthFilter = createInlineToolCallFilter();
      let needSep = Boolean(fullText && !/\s$/.test(fullText));
      await readSseData(synthResp.body, signal, (dataStr) => {
        try {
          const parsed = JSON.parse(dataStr) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const content = parsed.choices?.[0]?.delta?.content;
          if (!content) return;
          const visible = synthFilter.push(content);
          if (visible) {
            if (needSep && !/^\s/.test(visible)) emitChunk('\n\n');
            needSep = false;
            emitChunk(visible);
          }
        } catch {
          // ignore heartbeat
        }
      });
      const tail = synthFilter.finish();
      if (tail) {
        if (needSep && !/^\s/.test(tail)) emitChunk('\n\n');
        emitChunk(tail);
      }
    }
  }

  return fullText;
}

function toGeminiSchema(schema: unknown): unknown {
  if (!schema || typeof schema !== 'object') return schema;
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  const obj = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (key === 'additionalProperties' || key === '$schema' || key === 'default') continue;
    if (key === 'type' && typeof value === 'string') {
      out[key] = value.toUpperCase();
    } else if (key === 'properties' && value && typeof value === 'object') {
      const props: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) props[k] = toGeminiSchema(v);
      out[key] = props;
    } else {
      out[key] = toGeminiSchema(value);
    }
  }
  return out;
}

async function runGemini(
  opts: DirectAgentOptions,
  systemInstruction: string,
  toolExecutor: ReturnType<typeof createDirectToolExecutor>
): Promise<string> {
  const { payload, apiKey, model, signal, onDelta, onTool } = opts;
  const userPrompt = (typeof payload.prompt === 'string' ? payload.prompt : '').trim();
  const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [
    ...buildHistory(payload).map((m) => ({
      role: (m.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: [{ text: userPrompt }] },
  ];
  const functionDeclarations = toolExecutor.openAiToolDefs.map((d) => ({
    name: d.function.name,
    description: d.function.description,
    parameters: toGeminiSchema(d.function.parameters),
  }));
  let fullText = '';
  const maxSteps = 6;
  let ranAnyTool = false;
  let lastStepHadTools = false;
  let lastStepEmittedText = false;
  const seenCallSigs = new Set<string>();

  const emitChunk = (chunk: string) => {
    if (!chunk) return;
    fullText += chunk;
    onDelta(chunk);
  };

  for (let step = 0; step < maxSteps; step++) {
    if (signal?.aborted) break;
    const upstream = await fetchWithRetry(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents,
          ...(step < maxSteps - 1 ? { tools: [{ functionDeclarations }] } : {}),
        }),
        signal,
      },
      { provider: 'Google Gemini', timeoutMs: opts.timeoutMs, maxRetries: opts.maxRetries }
    );

    if (!upstream.ok || !upstream.body) {
      const errText = await upstream.text().catch(() => '');
      throw new Error(friendlyProviderError('Google Gemini', upstream.status, errText));
    }

    const functionCalls: Array<{
      name: string;
      args: Record<string, unknown>;
      thoughtSignature?: string;
    }> = [];
    const inlineFilter = createInlineToolCallFilter();
    let stepVisibleText = '';
    let needSep = Boolean(fullText && !/\s$/.test(fullText));

    let streamErr: Error | null = null;
    await readSseData(upstream.body, signal, (dataStr) => {
      try {
        const parsed = JSON.parse(dataStr) as {
          error?: { message?: string; code?: number; status?: string };
          candidates?: Array<{
            content?: {
              parts?: Array<{
                text?: string;
                thoughtSignature?: string;
                functionCall?: { name?: string; args?: Record<string, unknown> };
              }>;
            };
          }>;
        };
        if (parsed.error?.message) {
          streamErr = new Error(
            friendlyProviderError('Google Gemini', parsed.error.code || 500, parsed.error.message)
          );
          return;
        }
        const parts = parsed.candidates?.[0]?.content?.parts ?? [];
        for (const part of parts) {
          if (typeof part.text === 'string' && part.text) {
            const visible = inlineFilter.push(part.text);
            if (visible) {
              if (needSep && !/^\s/.test(visible)) emitChunk('\n\n');
              needSep = false;
              stepVisibleText += visible;
              emitChunk(visible);
            }
          }
          if (part.functionCall?.name) {
            functionCalls.push({
              name: part.functionCall.name,
              args: part.functionCall.args ?? {},
              ...(part.thoughtSignature ? { thoughtSignature: part.thoughtSignature } : {}),
            });
          }
        }
      } catch {
        // skip malformed frames
      }
    });
    if (streamErr) throw streamErr;

    const tail = inlineFilter.finish();
    if (tail) {
      if (needSep && !/^\s/.test(tail)) emitChunk('\n\n');
      stepVisibleText += tail;
      emitChunk(tail);
    }
    lastStepEmittedText = stepVisibleText.trim().length > 0;

    const inlineCalls = parseInlineToolCalls(inlineFilter.getRawMarkup());
    for (const call of inlineCalls) {
      functionCalls.push({ name: call.name, args: call.args });
    }

    if (functionCalls.length === 0) {
      lastStepHadTools = false;
      break;
    }

    const novelCalls = functionCalls.filter(
      (c) => !seenCallSigs.has(`${c.name}:${JSON.stringify(c.args)}`)
    );
    if (novelCalls.length === 0) {
      lastStepHadTools = true;
      break;
    }
    for (const c of novelCalls) seenCallSigs.add(`${c.name}:${JSON.stringify(c.args)}`);

    ranAnyTool = true;
    lastStepHadTools = true;

    if (inlineCalls.length > 0) {
      const cleanLead = stepVisibleText.trim() || `Checking ${novelCalls.map((c) => c.name).join(', ')}.`;
      contents.push({ role: 'model', parts: [{ text: cleanLead }] });
      const responseParts = await Promise.all(
        novelCalls.map(async (call) => {
          const out = await toolExecutor.runTool(call.name, call.args);
          onTool?.(out.detail);
          return {
            text: `[${call.name} result]\n${out.result}\n\nNow write a complete mentoring answer using these results. Never print raw DSML/XML tool-call markup.`,
          };
        })
      );
      contents.push({ role: 'user', parts: responseParts });
      continue;
    }

    contents.push({
      role: 'model',
      parts: functionCalls.map((c) => ({
        functionCall: { name: c.name, args: c.args },
        ...(c.thoughtSignature ? { thoughtSignature: c.thoughtSignature } : {}),
      })),
    });
    const responseParts = await Promise.all(
      functionCalls.map(async (call) => {
        const out = await toolExecutor.runTool(call.name, call.args);
        onTool?.(out.detail);
        return { functionResponse: { name: call.name, response: { result: out.result } } };
      })
    );
    contents.push({ role: 'user', parts: responseParts });
  }

  if (!signal?.aborted && ranAnyTool && (lastStepHadTools || !lastStepEmittedText)) {
    contents.push({
      role: 'user',
      parts: [{ text: 'Using the tool results above, write your complete mentoring answer now without calling more tools.' }],
    });
    const synthResp = await fetchWithRetry(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: systemInstruction }] }, contents }),
        signal,
      },
      { provider: 'Google Gemini', timeoutMs: opts.timeoutMs, maxRetries: opts.maxRetries }
    );
    if (!synthResp.ok || !synthResp.body) {
      const errText = await synthResp.text().catch(() => '');
      if (fullText.trim().length < 80) {
        throw new Error(friendlyProviderError('Google Gemini', synthResp.status, errText));
      }
    } else {
      const synthFilter = createInlineToolCallFilter();
      let needSep = Boolean(fullText && !/\s$/.test(fullText));
      await readSseData(synthResp.body, signal, (dataStr) => {
        try {
          const parsed = JSON.parse(dataStr) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          for (const part of parsed.candidates?.[0]?.content?.parts ?? []) {
            if (!part.text) continue;
            const visible = synthFilter.push(part.text);
            if (visible) {
              if (needSep && !/^\s/.test(visible)) emitChunk('\n\n');
              needSep = false;
              emitChunk(visible);
            }
          }
        } catch {
          // ignore
        }
      });
      const tail = synthFilter.finish();
      if (tail) {
        if (needSep && !/^\s/.test(tail)) emitChunk('\n\n');
        emitChunk(tail);
      }
    }
  }

  return fullText;
}

/**
 * Runs the agent request directly from the webview when the local API server is absent.
 * Returns the accumulated assistant response text.
 */
export async function runDirectAgent(opts: DirectAgentOptions): Promise<string> {
  const files = normalizeDirectFiles(opts.payload);
  const systemInstruction = buildSystemInstruction(opts.payload, files);
  const toolExecutor = createDirectToolExecutor(opts.payload, files);
  const isGemini = opts.provider === 'gemini' || opts.provider === 'ai_studio';
  return isGemini
    ? runGemini(opts, systemInstruction, toolExecutor)
    : runOpenAiCompatible(opts, systemInstruction, toolExecutor);
}

export function isHtmlResponseText(text: string): boolean {
  const start = text.trimStart().slice(0, 200).toLowerCase();
  return start.startsWith('<!doctype') || start.startsWith('<html') || start.startsWith('<!--');
}
