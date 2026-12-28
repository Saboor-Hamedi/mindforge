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
  learnerContext?: string;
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

/**
 * Bounded client-side cache mirroring server.ts so even if a caller sends delta-omitted
 * background files (`content` omitted for unchanged entries), `runDirectAgent` still
 * resolves their full text in packaged Tauri/browser builds.
 */
const MAX_DIRECT_DELTA_CACHE = 400;
const directDeltaFileCache = new Map<
  string,
  { content: string; language: string; hash?: string; touchedAt: number }
>();

function normalizeFiles(payload: DirectAgentPayload): AgentFile[] {
  if (!Array.isArray(payload.projectFiles)) return [];
  const now = Date.now();
  const out: AgentFile[] = [];

  for (const raw of payload.projectFiles) {
    if (!raw || typeof raw.path !== 'string') continue;
    const f = raw as { path: string; language?: string; content?: string; hash?: string };
    const lang = f.language || 'text';
    if (typeof f.content === 'string') {
      directDeltaFileCache.set(f.path, {
        content: f.content,
        language: lang,
        hash: f.hash,
        touchedAt: now,
      });
      out.push({ path: f.path, language: lang, content: f.content });
    } else {
      const cached = directDeltaFileCache.get(f.path);
      if (cached && (!f.hash || !cached.hash || cached.hash === f.hash)) {
        cached.touchedAt = now;
        out.push({ path: f.path, language: cached.language || lang, content: cached.content });
      }
    }
  }

  if (directDeltaFileCache.size > MAX_DIRECT_DELTA_CACHE) {
    const oldest = Array.from(directDeltaFileCache.entries()).sort(
      (a, b) => a[1].touchedAt - b[1].touchedAt
    );
    const drop = directDeltaFileCache.size - MAX_DIRECT_DELTA_CACHE;
    for (let i = 0; i < drop; i++) directDeltaFileCache.delete(oldest[i][0]);
  }

  return out;
}

function extractCompactOutline(content: string, language: string): string[] {
  const lines = content.split('\n');
  const lang = (language || '').toLowerCase();
  const out: string[] = [];
  let inFence = false;
  for (let i = 0; i < lines.length && out.length < 80; i++) {
    const line = lines[i];
    const t = line.trim();
    if (!t) continue;
    if (lang === 'markdown' || lang === 'md') {
      if (t.startsWith('```')) inFence = !inFence;
      else if (!inFence && /^#{1,4}\s+/.test(t)) out.push(`L${i + 1}: ${t.slice(0, 72)}`);
    } else if (lang === 'python' || lang === 'py') {
      const m = line.match(/^(\s*)(class\s+[A-Za-z_]\w*|(?:async\s+)?def\s+[A-Za-z_]\w*\s*\([^)]*\))/);
      if (m) out.push(`L${i + 1}: ${m[1].length > 0 ? '  ' : ''}${m[2].slice(0, 76)}`);
    } else if (lang === 'sql') {
      const m = t.match(/^(CREATE\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW|INDEX|FUNCTION)\s+(?:IF\s+NOT\s+EXISTS\s+)?[A-Za-z0-9_."`]+|WITH\s+[A-Za-z0-9_]+\s+AS\s*\(|ALTER\s+TABLE\s+[A-Za-z0-9_."`]+)/i);
      if (m) out.push(`L${i + 1}: ${m[1].slice(0, 76)}`);
    } else if (lang === 'rust' || lang === 'rs') {
      const m = t.match(/^((?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:fn|struct|enum|trait|impl)\s+[A-Za-z0-9_<>:]+)/);
      if (m) out.push(`L${i + 1}: ${m[1].slice(0, 76)}`);
    } else if (lang === 'lua') {
      const m = t.match(/^((?:local\s+)?function\s+[A-Za-z0-9_.:]+|vim\.keymap\.set\([^,]+,\s*["'][^"']+["'])/);
      if (m) out.push(`L${i + 1}: ${m[1].slice(0, 76)}`);
    } else {
      const m = t.match(/^(?:export\s+)?(?:default\s+)?((?:async\s+)?function\s+[A-Za-z_$][\w$]*|class\s+[A-Za-z_$][\w$]*|(?:interface|type|enum)\s+[A-Za-z_$][\w$]*|const\s+[A-Za-z_$][\w$]*\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>)/);
      if (m) out.push(`L${i + 1}: ${m[1].slice(0, 76)}`);
    }
  }
  return out;
}

function runLightweightDiagnostics(content: string, language: string): string[] {
  const lines = content.split('\n');
  const lang = (language || '').toLowerCase();
  const issues: string[] = [];
  const stack: Array<{ ch: string; line: number }> = [];
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const closers: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

  for (let i = 0; i < lines.length && issues.length < 25; i++) {
    const ln = lines[i];
    const trimmed = ln.trim();
    if (/\b(TODO|FIXME|HACK|BUG)\b/.test(ln)) {
      issues.push(`L${i + 1} [note]: ${trimmed.slice(0, 90)}`);
    }
    if (lang === 'python' || lang === 'py') {
      if (/^\s*except\s*:\s*$/.test(ln)) issues.push(`L${i + 1} [warn]: bare except clause catches SystemExit/KeyboardInterrupt`);
      if (/def\s+\w+\([^)]*=\s*(\[\]|\{\})/.test(ln)) issues.push(`L${i + 1} [warn]: mutable default argument in function signature`);
      if (/^\t+ +|^ +\t+/.test(ln)) issues.push(`L${i + 1} [warn]: mixed tabs and spaces in indentation`);
      if (/^(?:if|elif|else|for|while|def|class|try|except|finally|with)\b.*[^:\s\\#]\s*$/.test(trimmed) && !trimmed.includes('#') && !trimmed.includes('(') && !trimmed.includes('[') && !trimmed.includes('{')) {
        issues.push(`L${i + 1} [syntax]: statement may be missing trailing ':'`);
      }
      if (/\beval\(|\bexec\(|\bpickle\.loads?\(/.test(ln)) issues.push(`L${i + 1} [warn]: dynamic execution or unsafe deserialization call`);
    } else if (lang === 'sql') {
      if (/^\s*(DELETE\s+FROM|UPDATE)\s+\S+(?![\s\S]*\bWHERE\b)/i.test(trimmed) && !/WHERE/i.test(content.slice(0, 4000))) {
        issues.push(`L${i + 1} [warn]: ${trimmed.split(/\s+/)[0].toUpperCase()} without visible WHERE clause`);
      }
      if (/SELECT\s+\*/i.test(trimmed)) issues.push(`L${i + 1} [note]: SELECT * — consider explicit columns`);
    } else if (lang === 'typescript' || lang === 'javascript' || lang === 'ts' || lang === 'js') {
      if (/\beval\(|new\s+Function\(|dangerouslySetInnerHTML/.test(ln)) {
        issues.push(`L${i + 1} [warn]: potentially unsafe dynamic code or HTML sink`);
      }
      if (/catch\s*\([^)]*\)\s*\{\s*\}/.test(trimmed)) {
        issues.push(`L${i + 1} [note]: empty catch block swallows errors silently`);
      }
    }

    if (lang !== 'markdown' && lang !== 'md' && lang !== 'text') {
      let inStr: string | null = null;
      for (let c = 0; c < ln.length; c++) {
        const ch = ln[c];
        const prev = c > 0 ? ln[c - 1] : '';
        if (inStr) {
          if (ch === inStr && prev !== '\\') inStr = null;
          continue;
        }
        if ((lang === 'python' || lang === 'bash') && ch === '#') break;
        if ((lang === 'sql' || lang === 'lua') && ch === '-' && ln[c + 1] === '-') break;
        if (ch === '/' && ln[c + 1] === '/' && (lang === 'typescript' || lang === 'javascript' || lang === 'rust')) break;
        if (ch === '"' || ch === "'" || ch === '`') {
          inStr = ch;
          continue;
        }
        if (pairs[ch]) stack.push({ ch, line: i + 1 });
        else if (closers[ch]) {
          const top = stack[stack.length - 1];
          if (top && top.ch === closers[ch]) stack.pop();
          else if (issues.length < 25) issues.push(`L${i + 1} [syntax]: unmatched '${ch}'`);
        }
      }
    }
  }
  for (const rem of stack.slice(0, 3)) {
    if (issues.length < 25) issues.push(`L${rem.line} [syntax]: unclosed '${rem.ch}'`);
  }
  return issues;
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
          : `OUTLINE: ${found.path} (${totalLines} lines) — no top-level symbols detected; try get_file_slice_around or read_file.`,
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
      const defRe = new RegExp(
        `^\\s*(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?(?:def|class|function|interface|type|enum|const|let|var|CREATE\\s+TABLE|fn|struct)\\s+${escaped}\\b`
      );
      const defs: string[] = [];
      const refs: string[] = [];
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

    return { detail: name, result: `Unknown tool: ${name}` };
  };

  const openAiToolDefs = [
    {
      type: 'function',
      function: {
        name: 'get_file_outline',
        description: 'Return compact list of functions, classes, headings, or SQL tables with line numbers (lowest-token file scan).',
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
        description: 'Find definitions and references of an exact identifier across the workspace (max 22 hits).',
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
        description: 'Quick static checks (syntax balance, common Python/JS/SQL pitfalls, TODO/FIXME notes) without reading the whole file.',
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
    .map((m) => ({
      role: m.role,
      content: m.content.slice(0, m.role === 'assistant' ? 800 : 1000),
    }));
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
      const results = await Promise.all(
        orderedCalls.map(async (call) => {
          let parsedArgs: Record<string, unknown> = {};
          try {
            parsedArgs = JSON.parse(call.arguments || '{}') as Record<string, unknown>;
          } catch {
            parsedArgs = {};
          }
          const out = await toolExecutor.runTool(call.name, parsedArgs);
          onTool?.(out.detail);
          return `[${call.name} result]\n${out.result}`;
        })
      );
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

    const toolMsgs = await Promise.all(
      orderedCalls.map(async (call) => {
        let parsedArgs: Record<string, unknown> = {};
        try {
          parsedArgs = JSON.parse(call.arguments || '{}') as Record<string, unknown>;
        } catch {
          parsedArgs = {};
        }
        const out = await toolExecutor.runTool(call.name, parsedArgs);
        onTool?.(out.detail);
        return { role: 'tool', tool_call_id: call.id, content: out.result };
      })
    );
    convMessages.push(...toolMsgs);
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
      const responseParts = await Promise.all(
        functionCalls.map(async (call) => {
          const out = await toolExecutor.runTool(call.name, call.args);
          onTool?.(out.detail);
          return {
            text: `[${call.name} result]\n${out.result}\n\nUse this result to continue. Never print raw tool-call markup; if another tool is needed, call it properly.`,
          };
        })
      );
      contents.push({ role: 'user', parts: responseParts });
      continue;
    }

    contents.push({
      role: 'model',
      parts: functionCalls.map((c) => ({ functionCall: { name: c.name, args: c.args } })),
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
