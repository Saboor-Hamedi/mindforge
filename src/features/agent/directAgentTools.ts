/**
 * @file src/features/agent/directAgentTools.ts
 * @description Workspace file cache, lightweight diagnostics, compact symbol outline,
 * and tool runner for the browser/Tauri-native AI Agent fallback (`directAgentClient.ts`).
 * Mirrors the server-side Mentor toolset so packaged desktop builds have full parity.
 */
import { EXTRA_OPEN_AI_TOOL_DEFS, runExtraWorkspaceTool } from './sharedAgentTools';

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

export interface AgentFile {
  path: string;
  language: string;
  content: string;
}

/**
 * Bounded client-side cache mirroring server.ts so even when a caller sends delta-omitted
 * background files (`content` omitted for unchanged entries), `runDirectAgent` still
 * resolves their full text in packaged Tauri/browser builds.
 */
const MAX_DIRECT_DELTA_CACHE = 400;
const directDeltaFileCache = new Map<
  string,
  { content: string; language: string; hash?: string; touchedAt: number }
>();

/** Clears the direct-mode delta file cache (useful in tests or when switching workspaces). */
export function clearDirectDeltaFileCache(): void {
  directDeltaFileCache.clear();
}

export function normalizeDirectFiles(payload: DirectAgentPayload): AgentFile[] {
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

export const OPEN_AI_TOOL_DEFS = [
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
      description: 'Full-text search over MF IDE /brain documentation (init.lua, Neovim commands, Mason LSP, shortcuts, splits, databases, sessions).',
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
  ...EXTRA_OPEN_AI_TOOL_DEFS,
];

export function createDirectToolExecutor(payload: DirectAgentPayload, prenormalizedFiles?: AgentFile[]) {
  const files = prenormalizedFiles ?? normalizeDirectFiles(payload);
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

    if (name === 'search_brain') {
      const q = typeof args.query === 'string' ? args.query.trim() : '';
      if (!q) return { detail: 'search_brain', result: 'Query is required.' };
      const limit = Math.max(1, Math.min(6, Number(args.limit) || 4));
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
        // fall through to embedded docs excerpt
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
        if (Number.isInteger(asLine) && asLine >= 1 && asLine <= allLines.length) center = asLine;
        else {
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

    const extra = runExtraWorkspaceTool(files, name, args);
    if (extra) return extra;

    return { detail: name, result: `Unknown tool: ${name}` };
  };

  return { runTool, openAiToolDefs: OPEN_AI_TOOL_DEFS };
}
