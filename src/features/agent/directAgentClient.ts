/**
 * @file src/features/agent/directAgentClient.ts
 * @description Browser/Tauri-native AI Agent fallback. Used when the local Express
 * API server is unavailable (e.g. packaged Tauri desktop builds where `/api/*` returns
 * the SPA index.html instead of JSON). Talks directly to the selected provider and
 * runs the workspace tools against the files sent in the request payload.
 */
import type { AgentProviderId } from './agentConfig';
import { createInlineToolCallFilter, parseInlineToolCalls } from './inlineToolCalls';

export interface DirectAgentPayload {
  prompt?: string;
  messages?: Array<{ role?: string; content?: string }>;
  projectFiles?: Array<{ path?: string; language?: string; content?: string }>;
  activeFilePath?: string | null;
  activeCursorLine?: number | null;
  mentionedPaths?: string[];
  excludePatterns?: string[];
  sqlDialect?: string;
  scope?: string;
  ideKnowledgeContext?: string;
}

export interface DirectAgentOptions {
  payload: DirectAgentPayload;
  provider: AgentProviderId;
  apiKey: string;
  model: string;
  baseUrl?: string;
  signal?: AbortSignal;
  onDelta: (text: string) => void;
  onTool?: (detail: string) => void;
}

interface AgentFile {
  path: string;
  language: string;
  content: string;
}

function normalizeFiles(payload: DirectAgentPayload): AgentFile[] {
  if (!Array.isArray(payload.projectFiles)) return [];
  return payload.projectFiles
    .filter((f): f is { path: string; language?: string; content: string } =>
      Boolean(f) && typeof f.path === 'string' && typeof f.content === 'string'
    )
    .map((f) => ({ path: f.path, language: f.language || 'text', content: f.content }));
}

function buildSystemInstruction(payload: DirectAgentPayload, files: AgentFile[]): string {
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
  const ideKnowledgeContext =
    typeof payload.ideKnowledgeContext === 'string' ? payload.ideKnowledgeContext : null;

  const compactTree = files
    .slice(0, 60)
    .map((f) => `- ${f.path} (${f.language || 'text'}, ${f.content.split('\n').length}L)`)
    .join('\n');

  return [
    'You are the MINDFORGE IDE Engineering Mentor & Bug Investigator.',
    'Use your workspace tools (`list_files`, `read_file`, `search_files`, `get_active_excerpt`, `search_brain`) on demand to inspect ONLY the specific files/lines or MF IDE `/brain` docs needed — never guess file contents or IDE features.',
    '',
    'RULES:',
    '1. IDE Usage & Shortcuts First: When the user asks how to use, toggle, or customize an MF IDE feature, shortcut, theme, icon pack, LSP, or setting, answer using `search_brain` with the EXACT shortcut, the `:command`, and a ready-to-paste `init.lua` snippet (`vim.keymap.set(...)` / `vim.opt.*`). NEVER show internal MF IDE source code or `[[src/components/...]]` links for IDE usage questions unless the user explicitly asks to inspect or edit MF IDE source code.',
    "2. For coding/debugging questions in the user's project: pinpoint root causes with [[path/to/file]] + line numbers and give concise, actionable steps (at most 3-6 line focused snippets).",
    '3. Respect workspace exclusions: ' +
      (excludePatterns.length > 0 ? excludePatterns.join(', ') : '(none)') +
      '.',
    '4. Keep answers crisp, direct, and low-token.',
    '5. Invoke tools only through the native tool-calling interface. Never print raw tool-call XML/DSML markup in your reply.',
    '',
    'CONTEXT:',
    `- Scope: ${scope === 'active' ? 'Active & @mentioned files' : 'Workspace'}`,
    `- Active File: ${activeFilePath ?? '(none)'}${activeCursorLine ? ` (Line ${activeCursorLine})` : ''}`,
    `- SQL Dialect: ${sqlDialect.toUpperCase()}`,
    mentionedPaths.length > 0 ? `- Pinned @mentions: ${mentionedPaths.join(', ')}` : '',
    ideKnowledgeContext ? `\nIDE DOCS:\n${ideKnowledgeContext.slice(0, 4000)}` : '',
    `\nWORKSPACE INDEX (${files.length} files${files.length > 60 ? ', showing first 60 — use list_files/search_files for more' : ''}):`,
    compactTree || '(empty)',
  ]
    .filter(Boolean)
    .join('\n');
}

function createDirectToolExecutor(payload: DirectAgentPayload) {
  const files = normalizeFiles(payload);
  const activeFilePath = typeof payload.activeFilePath === 'string' ? payload.activeFilePath : null;
  const activeCursorLine =
    typeof payload.activeCursorLine === 'number' && Number.isFinite(payload.activeCursorLine)
      ? payload.activeCursorLine
      : null;

  const findFile = (rawPath: string) => {
    const norm = rawPath.trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    return (
      files.find((f) => f.path.toLowerCase() === norm) ??
      files.find((f) => f.path.toLowerCase().endsWith(`/${norm}`)) ??
      files.find((f) => f.path.toLowerCase().includes(norm))
    );
  };

  const runTool = async (
    name: string,
    args: Record<string, unknown>
  ): Promise<{ detail: string; result: string }> => {
    if (name === 'list_files') {
      const dir = typeof args.dir === 'string' ? args.dir.trim().replace(/\\/g, '/').toLowerCase() : '';
      const matched = files
        .filter((f) => !dir || f.path.toLowerCase().includes(dir))
        .slice(0, 80)
        .map((f) => `${f.path} (${f.language || 'text'}, ${f.content.split('\n').length} lines)`);
      return {
        detail: dir ? `Listing ${dir}` : `Listing ${matched.length} files`,
        result: matched.length ? matched.join('\n') : 'No matching files.',
      };
    }

    if (name === 'read_file') {
      const reqPath = typeof args.path === 'string' ? args.path : '';
      const found = findFile(reqPath);
      if (!found) {
        return { detail: `read_file(${reqPath})`, result: `File not found or excluded: ${reqPath}` };
      }
      const allLines = found.content.split('\n');
      const start = Math.max(1, Number(args.startLine) || 1);
      const maxEnd = Math.min(allLines.length, start + 139);
      const end = Math.min(maxEnd, Math.max(start, Number(args.endLine) || Math.min(allLines.length, start + 79)));
      const slice = allLines
        .slice(start - 1, end)
        .map((ln, idx) => `${String(start + idx).padStart(3, ' ')} | ${ln}`)
        .join('\n');
      return {
        detail: `Reading ${found.path} (L${start}-${end})`,
        result: `FILE: ${found.path} (lines ${start}-${end} of ${allLines.length})\n${slice}`,
      };
    }

    if (name === 'search_files') {
      const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
      const pathFilter = typeof args.pathFilter === 'string' ? args.pathFilter.trim().toLowerCase() : '';
      if (!q) return { detail: 'search_files', result: 'Query is required.' };
      const hits: string[] = [];
      for (const f of files) {
        if (pathFilter && !f.path.toLowerCase().includes(pathFilter)) continue;
        const fLines = f.content.split('\n');
        for (let i = 0; i < fLines.length; i++) {
          if (fLines[i].toLowerCase().includes(q)) {
            hits.push(`${f.path}:${i + 1}: ${fLines[i].trim().slice(0, 120)}`);
            if (hits.length >= 20) break;
          }
        }
        if (hits.length >= 20) break;
      }
      return {
        detail: `Searching "${q}"`,
        result: hits.length ? hits.join('\n') : `No matches for "${q}".`,
      };
    }

    if (name === 'get_active_excerpt') {
      if (!activeFilePath) {
        return { detail: 'Reading active file', result: 'No active file is currently open.' };
      }
      const found = findFile(activeFilePath);
      if (!found) return { detail: 'Reading active file', result: `Active file unavailable: ${activeFilePath}` };
      const radius = Math.max(10, Math.min(60, Number(args.radius) || 35));
      const center = activeCursorLine || 1;
      const allLines = found.content.split('\n');
      const start = Math.max(1, center - radius);
      const end = Math.min(allLines.length, center + radius);
      const slice = allLines
        .slice(start - 1, end)
        .map((ln, idx) => `${String(start + idx).padStart(3, ' ')} | ${ln}`)
        .join('\n');
      return {
        detail: `Reading ${found.path} around L${center}`,
        result: `ACTIVE FILE: ${found.path} (cursor L${center}, showing L${start}-${end} of ${allLines.length})\n${slice}`,
      };
    }

    if (name === 'search_brain') {
      const q = typeof args.query === 'string' ? args.query.trim() : '';
      if (!q) return { detail: 'search_brain', result: 'Query is required.' };
      const limit = Math.max(1, Math.min(6, Number(args.limit) || 4));
      // Try the local API when available; in packaged builds fall back to docs context already in payload.
      try {
        const resp = await fetch(`/api/brain/search?q=${encodeURIComponent(q)}`);
        const contentType = (resp.headers.get('content-type') || '').toLowerCase();
        if (resp.ok && contentType.includes('application/json')) {
          const data = (await resp.json()) as { hits?: Array<{ title?: string; relPath?: string; snippet?: string; content?: string }> };
          const hits = Array.isArray(data.hits) ? data.hits.slice(0, limit) : [];
          if (hits.length > 0) {
            return {
              detail: `Searching /brain "${q}"`,
              result: hits
                .map((h) => `### ${h.title ?? h.relPath ?? 'Doc'} (${h.relPath ?? ''})\n${h.snippet || (h.content ?? '').slice(0, 800)}`)
                .join('\n\n'),
            };
          }
        }
      } catch {
        // ignore and fall through
      }
      const docs = typeof payload.ideKnowledgeContext === 'string' ? payload.ideKnowledgeContext : '';
      return {
        detail: `Searching /brain "${q}"`,
        result: docs
          ? `Local FTS search unavailable in desktop mode. Use the embedded IDE docs excerpt:\n${docs.slice(0, 2400)}`
          : `No /brain documentation search available in this environment for "${q}".`,
      };
    }

    return { detail: name, result: `Unknown tool: ${name}` };
  };

  const openAiToolDefs = [
    {
      type: 'function',
      function: {
        name: 'list_files',
        description: 'List accessible workspace file paths and line counts.',
        parameters: {
          type: 'object',
          properties: { dir: { type: 'string', description: 'Optional path substring filter' } },
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'read_file',
        description: 'Read a line slice of a workspace file (max 140 lines per call).',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Relative workspace file path' },
            startLine: { type: 'number', description: '1-based start line (default 1)' },
            endLine: { type: 'number', description: '1-based end line (default startLine+79)' },
          },
          required: ['path'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'search_files',
        description: 'Search across workspace files for a keyword or symbol (max 20 hits).',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Search text' },
            pathFilter: { type: 'string', description: 'Optional file path filter' },
          },
          required: ['query'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'get_active_excerpt',
        description: 'Read lines around the user cursor in the currently open file.',
        parameters: {
          type: 'object',
          properties: { radius: { type: 'number', description: 'Lines above/below cursor (default 35)' } },
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'search_brain',
        description:
          'Full-text search over MF IDE /brain documentation (init.lua, Neovim commands, Mason LSP, shortcuts, splits, databases, sessions).',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Keywords to search in /brain docs' },
            limit: { type: 'number', description: 'Max doc excerpts to return (default 4)' },
          },
          required: ['query'],
        },
      },
    },
  ];

  return { runTool, openAiToolDefs };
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
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1200) }));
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

  for (let step = 0; step < maxSteps; step++) {
    if (signal?.aborted) break;
    const isFinalStep = step === maxSteps - 1;
    const upstream = await fetch(endpoint, {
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
    });

    if (!upstream.ok || !upstream.body) {
      const errText = await upstream.text().catch(() => '');
      throw new Error(`${opts.provider} returned HTTP ${upstream.status}${errText ? `: ${errText.slice(0, 240)}` : ''}`);
    }

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const toolCalls = new Map<number, { id: string; name: string; arguments: string }>();
    const inlineFilter = createInlineToolCallFilter();
    let rawStepText = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done || signal?.aborted) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const rawLine of lines) {
        const trimmed = rawLine.trim();
        if (!trimmed.startsWith('data:')) continue;
        const dataStr = trimmed.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(dataStr) as {
            choices?: Array<{
              delta?: {
                content?: string;
                tool_calls?: Array<{
                  index?: number;
                  id?: string;
                  function?: { name?: string; arguments?: string };
                }>;
              };
            }>;
          };
          const d = parsed.choices?.[0]?.delta;
          if (d?.content) {
            rawStepText += d.content;
            const visible = inlineFilter.push(d.content);
            if (visible) {
              fullText += visible;
              onDelta(visible);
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
      }
    }

    const tail = inlineFilter.finish();
    if (tail) {
      fullText += tail;
      onDelta(tail);
    }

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

    if (toolCalls.size === 0) break;

    const orderedCalls = Array.from(toolCalls.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v);

    if (inlineCalls.length > 0) {
      // Continue in plain-text form for providers/models that emit DSML/XML markup as text.
      convMessages.push({ role: 'assistant', content: rawStepText });
      const results: string[] = [];
      for (const call of orderedCalls) {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(call.arguments || '{}') as Record<string, unknown>;
        } catch {
          parsedArgs = {};
        }
        const out = await toolExecutor.runTool(call.name, parsedArgs);
        onTool?.(out.detail);
        results.push(`[${call.name} result]\n${out.result}`);
      }
      convMessages.push({
        role: 'user',
        content:
          `Tool results:\n\n${results.join('\n\n')}\n\n` +
          "Use these tool results to continue. If another tool is needed, call it properly; otherwise give the final answer directly. Never print raw tool-call markup.",
      });
      continue;
    }

    convMessages.push({
      role: 'assistant',
      content: null,
      tool_calls: orderedCalls.map((c) => ({
        id: c.id,
        type: 'function',
        function: { name: c.name, arguments: c.arguments },
      })),
    });

    for (const call of orderedCalls) {
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = JSON.parse(call.arguments || '{}') as Record<string, unknown>;
      } catch {
        parsedArgs = {};
      }
      const out = await toolExecutor.runTool(call.name, parsedArgs);
      onTool?.(out.detail);
      convMessages.push({ role: 'tool', tool_call_id: call.id, content: out.result });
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

  for (let step = 0; step < maxSteps; step++) {
    if (signal?.aborted) break;
    const upstream = await fetch(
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
      }
    );

    if (!upstream.ok || !upstream.body) {
      const errText = await upstream.text().catch(() => '');
      throw new Error(`Google Gemini returned HTTP ${upstream.status}${errText ? `: ${errText.slice(0, 240)}` : ''}`);
    }

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const functionCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
    const inlineFilter = createInlineToolCallFilter();
    let rawStepText = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done || signal?.aborted) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const rawLine of lines) {
        const trimmed = rawLine.trim();
        if (!trimmed.startsWith('data:')) continue;
        const dataStr = trimmed.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(dataStr) as {
            candidates?: Array<{
              content?: {
                parts?: Array<{
                  text?: string;
                  functionCall?: { name?: string; args?: Record<string, unknown> };
                }>;
              };
            }>;
          };
          const parts = parsed.candidates?.[0]?.content?.parts ?? [];
          for (const part of parts) {
            if (typeof part.text === 'string' && part.text) {
              rawStepText += part.text;
              const visible = inlineFilter.push(part.text);
              if (visible) {
                fullText += visible;
                onDelta(visible);
              }
            }
            if (part.functionCall?.name) {
              functionCalls.push({ name: part.functionCall.name, args: part.functionCall.args ?? {} });
            }
          }
        } catch {
          // skip malformed frames
        }
      }
    }

    const tail = inlineFilter.finish();
    if (tail) {
      fullText += tail;
      onDelta(tail);
    }
    const inlineCalls = parseInlineToolCalls(inlineFilter.getRawMarkup());
    for (const call of inlineCalls) {
      functionCalls.push({ name: call.name, args: call.args });
    }

    if (functionCalls.length === 0) break;

    if (inlineCalls.length > 0) {
      contents.push({ role: 'model', parts: [{ text: rawStepText }] });
      const responseParts: Array<Record<string, unknown>> = [];
      for (const call of functionCalls) {
        const out = await toolExecutor.runTool(call.name, call.args);
        onTool?.(out.detail);
        responseParts.push({
          text: `[${call.name} result]\n${out.result}\n\nUse this result to continue. Never print raw tool-call markup; if another tool is needed, call it properly.`,
        });
      }
      contents.push({ role: 'user', parts: responseParts });
      continue;
    }

    contents.push({
      role: 'model',
      parts: functionCalls.map((c) => ({ functionCall: { name: c.name, args: c.args } })),
    });
    const responseParts: Array<Record<string, unknown>> = [];
    for (const call of functionCalls) {
      const out = await toolExecutor.runTool(call.name, call.args);
      onTool?.(out.detail);
      responseParts.push({ functionResponse: { name: call.name, response: { result: out.result } } });
    }
    contents.push({ role: 'user', parts: responseParts });
  }

  return fullText;
}

/**
 * Runs the agent request directly from the webview when the local API server is absent.
 * Returns the accumulated assistant response text.
 */
export async function runDirectAgent(opts: DirectAgentOptions): Promise<string> {
  const files = normalizeFiles(opts.payload);
  const systemInstruction = buildSystemInstruction(opts.payload, files);
  const toolExecutor = createDirectToolExecutor(opts.payload);
  const isGemini = opts.provider === 'gemini' || opts.provider === 'ai_studio';
  const text = isGemini
    ? await runGemini(opts, systemInstruction, toolExecutor)
    : await runOpenAiCompatible(opts, systemInstruction, toolExecutor);
  return text;
}

export function isHtmlResponseText(text: string): boolean {
  const start = text.trimStart().slice(0, 200).toLowerCase();
  return start.startsWith('<!doctype') || start.startsWith('<html') || start.startsWith('<!--');
}
