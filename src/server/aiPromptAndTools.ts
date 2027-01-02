/**
 * @file src/server/aiPromptAndTools.ts
 * @description Server-side AI prompt builder, workspace tool executor, delta-file cache,
 * request preparation, and retry-enabled upstream fetch helper.
 */
import { jsonSchema, tool, type ToolSet } from 'ai';
import {
  EXTRA_OPEN_AI_TOOL_DEFS,
  extractCompactOutline,
  runExtraWorkspaceTool,
  runLightweightDiagnostics,
} from '../features/agent/sharedAgentTools.ts';
import { searchBrainFts } from '../../scripts/agentDb.ts';
import { getVercelGoogleProvider, resolveProviderCredentials } from './appConfig.ts';
import { isServerPathExcluded } from './pathSecurity.ts';

export interface ProjectFilePayload {
  path: string;
  language?: string;
  content: string;
}

const MAX_DELTA_CACHE_ENTRIES = 400;
const deltaFileCache = new Map<string, { content: string; language: string; hash: string; touchedAt: number }>();

const UPSTREAM_TIMEOUT_MS = 45_000;
const UPSTREAM_RETRY_STATUSES = new Set([408, 429, 502, 503, 504]);

export function isIdeWorkflowQuestion(prompt: string): boolean {
  return /\b(mindforge|mf\s+ide|init\.lua|shortcut|keybind|keymap|theme|icon\s*pack|marketplace|neovim|nvim|mason|lsp|command\s*dock|split|tab|terminal|lunaline|dim|twilight|setting|exclusion|brain|session|fts|emmet|checkhealth)\b/i.test(
    prompt
  );
}

export function buildProjectSystemInstruction(params: {
  files: ProjectFilePayload[];
  activeFilePath: string | null;
  activeCursorLine: number | null;
  mentionedPaths: string[];
  excludePatterns: string[];
  sqlDialect: string;
  scope: 'project' | 'active';
  agentMode?: 'explain' | 'edit';
  attachedContext?: string | null;
  ideKnowledgeContext?: string | null;
}): string {
  const {
    files,
    activeFilePath,
    activeCursorLine,
    mentionedPaths,
    excludePatterns,
    sqlDialect,
    scope,
    agentMode = 'explain',
    attachedContext,
    ideKnowledgeContext,
  } = params;

  const compactTree = files
    .slice(0, 45)
    .map((f) => `${f.path} (${f.content.split('\n').length}L)`)
    .join(', ');

  const modeRule =
    agentMode === 'edit'
      ? '1. Edit mode: propose minimal, ready-to-apply patches using `suggest_code_change` (or fenced ```suggest-edit JSON with `file`, `startLine`, `endLine`, `title`, `rationale`, `before`, `after`). Keep prose brief (1–2 lines explaining why) and end with one quick verification hint.'
      : '1. Explain mode (teach, do not auto-rewrite): when the user asks to update or fix a file (e.g., updating a Python script), NEVER write out the entire replacement file unless they explicitly ask for the full file. Instead: (a) state what needs to change & why in 1–2 lines, (b) point to exact [[path/to/file]] + line numbers, (c) show only the minimal focused snippet (typically 3–12 lines) they can type/adapt themselves, and (d) end with one brief check/test step or hint so they truly learn.';

  return [
    'You are the MINDFORGE Engineering Mentor — a calm, concise coding teacher and bug investigator.',
    'Tools: `get_project_architecture`, `explain_file_role`, `get_symbol_definition`, `trace_execution_flow`, `analyze_code_complexity`, `get_test_coverage_map`, `get_file_outline`, `get_file_slice_around`, `get_symbol_usages`, `get_file_diagnostics`, `get_file_imports`, `find_todos_and_hotspots`, `get_sql_schema_summary`, `compare_files`, `suggest_code_change`, `read_file`, `search_files`, `get_active_excerpt`, `list_files`, `search_brain`.',
    'Token & mentoring discipline: start with `get_project_architecture` for repo overview, `explain_file_role` to orient on a file, `get_symbol_definition` for exact definitions + doc comments, `trace_execution_flow` for end-to-end flow questions, `analyze_code_complexity` / `get_test_coverage_map` for coaching reviews, and `get_file_outline` / `get_file_slice_around` / `get_file_diagnostics` before larger reads with `read_file`.',
    '',
    'MENTORING RULES:',
    modeRule,
    '2. For IDE usage, shortcuts, themes, LSP, or settings questions, call `search_brain` and give the exact shortcut, `:command`, and minimal `init.lua` snippet. Do NOT cite internal IDE source files unless asked.',
    '3. Respect exclusions: ' + (excludePatterns.length > 0 ? excludePatterns.join(', ') : '(none)') + '.',
    '4. Be crisp, encouraging, and low-token.',
    '',
    `CONTEXT: mode=${agentMode} | scope=${scope === 'active' ? 'active+mentions' : 'workspace'} | active=${activeFilePath ?? '(none)'}${activeCursorLine ? `:L${activeCursorLine}` : ''} | sql=${sqlDialect.toUpperCase()}${mentionedPaths.length > 0 ? ` | pinned=${mentionedPaths.join(', ')}` : ''}`,
    attachedContext ? `\nATTACHED CONTEXT:\n${attachedContext.slice(0, 3200)}` : '',
    ideKnowledgeContext ? `\nIDE DOCS:\n${ideKnowledgeContext.slice(0, 2800)}` : '',
    `\nFILES (${files.length}${files.length > 45 ? ', first 45 — use list_files' : ''}): ${compactTree || '(empty)'}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function createWorkspaceToolExecutor(params: {
  files: ProjectFilePayload[];
  activeFilePath: string | null;
  activeCursorLine: number | null;
}) {
  const { files, activeFilePath, activeCursorLine } = params;

  const findFile = (rawPath: string) => {
    const norm = rawPath.trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    return (
      files.find((f) => f.path.toLowerCase() === norm) ??
      files.find((f) => f.path.toLowerCase().endsWith(`/${norm}`)) ??
      files.find((f) => f.path.toLowerCase().includes(norm))
    );
  };

  const runTool = (name: string, args: Record<string, unknown>): { detail: string; result: string } => {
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
      if (!found) return { detail: `read_file(${reqPath})`, result: `File not found or excluded: ${reqPath}` };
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
      if (!activeFilePath) return { detail: 'Reading active file', result: 'No active file is currently open.' };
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

    if (name === 'get_file_outline') {
      const reqPath = typeof args.path === 'string' ? args.path : '';
      const found = findFile(reqPath);
      if (!found) return { detail: `Outline ${reqPath}`, result: `File not found or excluded: ${reqPath}` };
      const totalLines = found.content.split('\n').length;
      const outline = extractCompactOutline(found.content, found.language || '');
      return {
        detail: `Outline ${found.path}`,
        result: outline.length
          ? `OUTLINE: ${found.path} (${totalLines} lines)\n${outline.join('\n')}`
          : `OUTLINE: ${found.path} (${totalLines} lines) — no top-level symbols detected; use get_file_slice_around or read_file.`,
      };
    }

    if (name === 'get_file_slice_around') {
      const reqPath = typeof args.path === 'string' ? args.path : '';
      const found = findFile(reqPath);
      if (!found) return { detail: `Slice ${reqPath}`, result: `File not found or excluded: ${reqPath}` };
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      const allLines = found.content.split('\n');
      const radius = Math.max(8, Math.min(50, Number(args.radius) || 20));
      let center = Number(args.line) || 0;
      if (!center && query) {
        const asLine = Number(query);
        if (Number.isInteger(asLine) && asLine >= 1 && asLine <= allLines.length) {
          center = asLine;
        } else {
          const qLow = query.toLowerCase();
          const hitIdx = allLines.findIndex((ln) => ln.toLowerCase().includes(qLow));
          if (hitIdx >= 0) center = hitIdx + 1;
        }
      }
      if (!center) {
        return {
          detail: `Slice ${found.path} ("${query}")`,
          result: `"${query}" not found in ${found.path} (${allLines.length} lines). Try get_file_outline first.`,
        };
      }
      const start = Math.max(1, center - radius);
      const end = Math.min(allLines.length, center + radius);
      const slice = allLines
        .slice(start - 1, end)
        .map((ln, idx) => `${String(start + idx).padStart(3, ' ')} | ${ln}`)
        .join('\n');
      return {
        detail: `Slice ${found.path} L${start}-${end}`,
        result: `FILE: ${found.path} (around L${center}, showing L${start}-${end} of ${allLines.length})\n${slice}`,
      };
    }

    if (name === 'get_symbol_usages') {
      const symbol = typeof args.symbol === 'string' ? args.symbol.trim() : '';
      const pathFilter = typeof args.pathFilter === 'string' ? args.pathFilter.trim().toLowerCase() : '';
      if (!symbol) return { detail: 'Symbol usages', result: 'symbol is required.' };
      const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`\\b${escaped}\\b`);
      const defs: string[] = [];
      const refs: string[] = [];
      const defRe = new RegExp(
        `^\\s*(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?(?:def|class|function|interface|type|enum|const|let|var|CREATE\\s+TABLE|fn|struct)\\s+${escaped}\\b`
      );
      for (const f of files) {
        if (pathFilter && !f.path.toLowerCase().includes(pathFilter)) continue;
        const lines = f.content.split('\n');
        for (let i = 0; i < lines.length; i++) {
          const ln = lines[i];
          if (!re.test(ln)) continue;
          const entry = `${f.path}:${i + 1}: ${ln.trim().slice(0, 110)}`;
          if (defRe.test(ln) && defs.length < 6) defs.push(`[def] ${entry}`);
          else if (refs.length < 16) refs.push(`[ref] ${entry}`);
          if (defs.length >= 6 && refs.length >= 16) break;
        }
        if (defs.length >= 6 && refs.length >= 16) break;
      }
      const combined = [...defs, ...refs];
      return {
        detail: `Usages of ${symbol}`,
        result: combined.length ? combined.join('\n') : `No exact word usages found for "${symbol}".`,
      };
    }

    if (name === 'get_file_diagnostics') {
      const reqPath = typeof args.path === 'string' ? args.path : activeFilePath || '';
      const found = findFile(reqPath);
      if (!found) return { detail: `Diagnose ${reqPath}`, result: `File not found or excluded: ${reqPath}` };
      const issues = runLightweightDiagnostics(found.content, found.language || '');
      return {
        detail: `Diagnostics ${found.path}`,
        result: issues.length
          ? `DIAGNOSTICS: ${found.path} (${issues.length} item${issues.length === 1 ? '' : 's'})\n${issues.join('\n')}`
          : `DIAGNOSTICS: ${found.path} — no quick static issues detected.`,
      };
    }

    if (name === 'search_brain') {
      const q = typeof args.query === 'string' ? args.query.trim() : '';
      if (!q) return { detail: 'search_brain', result: 'Query is required.' };
      const limit = Math.max(1, Math.min(6, Number(args.limit) || 3));
      const hits = searchBrainFts(q, limit);
      if (hits.length === 0) {
        return { detail: `Searching /brain "${q}"`, result: `No /brain documentation matches for "${q}".` };
      }
      return {
        detail: `Searching /brain "${q}"`,
        result: hits
          .map((h) => `### ${h.title} (${h.relPath})\n${h.snippet || h.content.slice(0, 650)}`)
          .join('\n\n'),
      };
    }

    const extra = runExtraWorkspaceTool(files, name, args);
    if (extra) return extra;

    return { detail: name, result: `Unknown tool: ${name}` };
  };

  const openAiToolDefs = [
    {
      type: 'function',
      function: {
        name: 'get_file_outline',
        description: 'Return compact list of functions, classes, headings, or SQL tables with line numbers (lowest-token way to inspect a file).',
        parameters: {
          type: 'object',
          properties: { path: { type: 'string', description: 'Relative workspace file path' } },
          required: ['path'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'get_file_slice_around',
        description: 'Jump directly to a function name, keyword, or line number in a file and return a tight window around it.',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: 'Relative workspace file path' },
            query: { type: 'string', description: 'Function/symbol name, keyword, or 1-based line number' },
            radius: { type: 'number', description: 'Lines above/below match (default 20, max 50)' },
          },
          required: ['path', 'query'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'get_symbol_usages',
        description: 'Find definitions and references of an exact identifier across the workspace (compact, max 22 hits).',
        parameters: {
          type: 'object',
          properties: {
            symbol: { type: 'string', description: 'Exact identifier name' },
            pathFilter: { type: 'string', description: 'Optional path filter' },
          },
          required: ['symbol'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'get_file_diagnostics',
        description: 'Run fast static checks (syntax balance, common Python/JS/SQL pitfalls, TODO/FIXME notes) on a file without reading the whole file.',
        parameters: {
          type: 'object',
          properties: { path: { type: 'string', description: 'File path (defaults to active file)' } },
        },
      },
    },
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
          'Full-text (SQLite FTS5) search over MF IDE /brain documentation (init.lua, Neovim commands, Mason LSP, shortcuts, splits, databases, sessions).',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Keywords to search in /brain docs' },
            limit: { type: 'number', description: 'Max doc excerpts to return (default 3)' },
          },
          required: ['query'],
        },
      },
    },
    ...EXTRA_OPEN_AI_TOOL_DEFS,
  ];

  // Auto-generate Vercel AI SDK tool wrappers directly from the single openAiToolDefs schema list.
  const makeVercelTools = (onToolCall?: (name: string, detail: string) => void) => {
    const out: ToolSet = {};
    for (const def of openAiToolDefs) {
      const fn = def.function;
      out[fn.name] = tool({
        description: fn.description,
        inputSchema: jsonSchema<Record<string, unknown>>(
          fn.parameters as unknown as Parameters<typeof jsonSchema<Record<string, unknown>>>[0]
        ),
        execute: async (args) => {
          try {
            const res = runTool(fn.name, args as Record<string, unknown>);
            onToolCall?.(fn.name, res.detail);
            return res.result;
          } catch (err) {
            return `Tool error: ${err instanceof Error ? err.message : String(err)}`;
          }
        },
      });
    }
    return out;
  };

  return { runTool, openAiToolDefs, makeVercelTools };
}

export async function prepareAiRequest(
  body: Record<string, unknown>,
  headerApiKey?: string,
  headerProvider?: string
) {
  const {
    prompt,
    messages,
    projectFiles,
    activeFilePath,
    activeCursorLine,
    mentionedPaths,
    excludePatterns,
    sqlDialect,
    scope,
    agentMode,
    attachedContext,
    ideKnowledgeContext,
    workspaceKey,
  } = body ?? {};

  const userPrompt = typeof prompt === 'string' ? prompt.trim() : '';
  if (!userPrompt) {
    return { error: 'Prompt is required.', status: 400 as const };
  }

  const creds = await resolveProviderCredentials({
    provider: body?.provider ?? headerProvider,
    apiKey: headerApiKey,
    model: body?.model,
    baseUrl: body?.baseUrl,
  });
  if (!creds.apiKey) {
    return {
      error: `No API key configured for ${creds.provider}. Add it in Settings → AI Agent (saved in ~/.mindforge/appData/app.json) or via the Key button in the Agent panel.`,
      status: 503 as const,
    };
  }

  const google =
    creds.provider === 'gemini' || creds.provider === 'ai_studio'
      ? getVercelGoogleProvider(creds.apiKey)
      : null;

  const safeExcludes: string[] = Array.isArray(excludePatterns)
    ? excludePatterns.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    : [];

  const cacheScope =
    typeof workspaceKey === 'string' && workspaceKey.trim()
      ? workspaceKey.trim().slice(0, 64)
      : 'default';
  const rawFiles: ProjectFilePayload[] = [];
  if (Array.isArray(projectFiles)) {
    const now = Date.now();
    for (const f of projectFiles) {
      if (!f || typeof f !== 'object') continue;
      const entry = f as { path?: unknown; language?: unknown; content?: unknown; hash?: unknown };
      if (typeof entry.path !== 'string' || isServerPathExcluded(entry.path, safeExcludes)) continue;
      const lang = typeof entry.language === 'string' ? entry.language : 'text';
      const hash = typeof entry.hash === 'string' ? entry.hash : '';
      const cacheKey = `${cacheScope}\0${entry.path}`;
      if (typeof entry.content === 'string') {
        deltaFileCache.set(cacheKey, { content: entry.content, language: lang, hash, touchedAt: now });
        rawFiles.push({ path: entry.path, language: lang, content: entry.content });
      } else {
        const cached = deltaFileCache.get(cacheKey);
        if (cached && (!hash || cached.hash === hash)) {
          cached.touchedAt = now;
          rawFiles.push({ path: entry.path, language: cached.language, content: cached.content });
        }
      }
    }
    if (deltaFileCache.size > MAX_DELTA_CACHE_ENTRIES) {
      const sorted = Array.from(deltaFileCache.entries()).sort((a, b) => a[1].touchedAt - b[1].touchedAt);
      const dropCount = deltaFileCache.size - MAX_DELTA_CACHE_ENTRIES;
      for (let i = 0; i < dropCount; i++) {
        deltaFileCache.delete(sorted[i][0]);
      }
    }
  }

  const safeActivePath =
    typeof activeFilePath === 'string' && !isServerPathExcluded(activeFilePath, safeExcludes)
      ? activeFilePath
      : null;

  const safeMentions: string[] = Array.isArray(mentionedPaths)
    ? mentionedPaths.filter(
        (p): p is string => typeof p === 'string' && !isServerPathExcluded(p, safeExcludes)
      )
    : [];

  let safeIdeKnowledge: string | null = null;
  const includeIdeDocs =
    isIdeWorkflowQuestion(userPrompt) ||
    Boolean(typeof ideKnowledgeContext === 'string' && ideKnowledgeContext.trim());
  if (includeIdeDocs) {
    const brainHits = searchBrainFts(userPrompt, 2);
    const brainContextBlock = brainHits
      .map((h) => `### [${h.relPath}] ${h.title}\n${h.content.slice(0, 900)}`)
      .join('\n\n');
    const combined = [
      typeof ideKnowledgeContext === 'string' ? ideKnowledgeContext.slice(0, 1800) : '',
      brainContextBlock,
    ]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 2800);
    safeIdeKnowledge = combined || null;
  }

  const safeAgentMode: 'explain' | 'edit' = agentMode === 'edit' ? 'edit' : 'explain';
  const safeAttachedContext =
    typeof attachedContext === 'string' && attachedContext.trim()
      ? attachedContext.trim().slice(0, 3200)
      : null;

  const systemInstruction = buildProjectSystemInstruction({
    files: rawFiles,
    activeFilePath: safeActivePath,
    activeCursorLine: typeof activeCursorLine === 'number' ? activeCursorLine : null,
    mentionedPaths: safeMentions,
    excludePatterns: safeExcludes,
    sqlDialect: typeof sqlDialect === 'string' ? sqlDialect : 'postgresql',
    scope: scope === 'active' ? 'active' : 'project',
    agentMode: safeAgentMode,
    attachedContext: safeAttachedContext,
    ideKnowledgeContext: safeIdeKnowledge,
  });

  const toolExecutor = createWorkspaceToolExecutor({
    files: rawFiles,
    activeFilePath: safeActivePath,
    activeCursorLine: typeof activeCursorLine === 'number' ? activeCursorLine : null,
  });

  const historyMessages = Array.isArray(messages)
    ? messages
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
        }))
    : [];

  return {
    creds,
    google,
    toolExecutor,
    systemInstruction,
    modelMessages: [...historyMessages, { role: 'user' as const, content: userPrompt }],
    indexedFiles: rawFiles.length,
    excludedPatterns: safeExcludes.length,
  };
}

export async function fetchUpstreamWithRetry(
  url: string,
  init: RequestInit,
  callerSignal?: AbortSignal,
  maxRetries = 2
): Promise<Response> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (callerSignal?.aborted) throw new Error('Request aborted');
    const attemptController = new AbortController();
    let timedOut = false;
    const onAbort = () => attemptController.abort();
    callerSignal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      attemptController.abort();
    }, UPSTREAM_TIMEOUT_MS);
    try {
      const resp = await fetch(url, { ...init, signal: attemptController.signal });
      if (resp.ok || !UPSTREAM_RETRY_STATUSES.has(resp.status) || attempt === maxRetries) {
        return resp;
      }
      const retryAfter = Number(resp.headers.get('retry-after') || '');
      const delayMs =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(8000, retryAfter * 1000)
          : 450 * 2 ** attempt;
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => {
          callerSignal?.removeEventListener('abort', onWaitAbort);
          resolve();
        }, delayMs);
        const onWaitAbort = () => {
          clearTimeout(t);
          reject(new Error('Request aborted'));
        };
        callerSignal?.addEventListener('abort', onWaitAbort, { once: true });
      });
    } catch (err) {
      if (callerSignal?.aborted) throw err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 450 * 2 ** attempt));
        continue;
      }
      if (timedOut) {
        throw new Error(`Upstream AI provider timed out after ${Math.round(UPSTREAM_TIMEOUT_MS / 1000)}s. Please retry.`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener('abort', onAbort);
    }
  }
  throw new Error('Upstream AI request failed after retries.');
}
