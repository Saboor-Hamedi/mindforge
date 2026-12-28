/**
 * @file src/features/agent/sharedAgentTools.ts
 * @description Shared workspace analysis & suggestion tools used identically by both
 * `server.ts` and `src/features/agent/directAgentTools.ts` so web and desktop builds
 * share full tool parity with zero duplication.
 */

export interface SharedWorkspaceFile {
  path: string;
  language?: string;
  content: string;
}

export interface ExtraToolResult {
  detail: string;
  result: string;
}

export const EXTRA_OPEN_AI_TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'get_file_imports',
      description:
        'List imports, requires, exports, and reverse dependents for a file across the workspace to trace architecture quickly.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative workspace file path' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'find_todos_and_hotspots',
      description:
        'Scan workspace files for TODO/FIXME/HACK/BUG notes, large files (>350 lines), empty catches, bare except clauses, SELECT *, and unsafe dynamic sinks.',
      parameters: {
        type: 'object',
        properties: {
          pathFilter: { type: 'string', description: 'Optional path substring filter' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_sql_schema_summary',
      description:
        'Summarize SQL CREATE TABLE / VIEW / INDEX definitions, columns, and foreign keys across workspace SQL files.',
      parameters: {
        type: 'object',
        properties: {
          pathFilter: { type: 'string', description: 'Optional path substring filter' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'compare_files',
      description:
        'Compare two workspace files line-by-line and return compact added/removed hunks and line counts.',
      parameters: {
        type: 'object',
        properties: {
          pathA: { type: 'string', description: 'First relative file path' },
          pathB: { type: 'string', description: 'Second relative file path' },
        },
        required: ['pathA', 'pathB'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'suggest_code_change',
      description:
        'Format a structured, non-destructive code suggestion block (with file, line range, rationale, before, after) that the IDE renders as an interactive diff card.',
      parameters: {
        type: 'object',
        properties: {
          file: { type: 'string', description: 'Target relative workspace file path' },
          startLine: { type: 'number', description: '1-based start line' },
          endLine: { type: 'number', description: '1-based end line' },
          title: { type: 'string', description: 'Short summary title for the suggestion' },
          rationale: { type: 'string', description: 'Why this change improves clarity, safety, or correctness' },
          before: { type: 'string', description: 'Current snippet before the change' },
          after: { type: 'string', description: 'Suggested replacement snippet' },
          language: { type: 'string', description: 'Optional language identifier' },
        },
        required: ['file', 'title', 'rationale', 'after'],
      },
    },
  },
] as const;

function findFile(files: SharedWorkspaceFile[], rawPath: string): SharedWorkspaceFile | undefined {
  const norm = rawPath.trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  if (!norm) return undefined;
  return (
    files.find((f) => f.path.toLowerCase() === norm) ??
    files.find((f) => f.path.toLowerCase().endsWith(`/${norm}`)) ??
    files.find((f) => f.path.toLowerCase().includes(norm))
  );
}

function extractImportsAndExports(content: string, language?: string): { imports: string[]; exports: string[] } {
  const lang = (language || '').toLowerCase();
  const imports: string[] = [];
  const exports: string[] = [];
  const lines = content.split('\n');
  for (let i = 0; i < lines.length && imports.length < 40; i++) {
    const t = lines[i].trim();
    if (!t) continue;
    if (lang === 'python' || lang === 'py') {
      if (/^(?:from\s+\S+\s+import\s+.+|import\s+.+)/.test(t)) imports.push(`L${i + 1}: ${t.slice(0, 100)}`);
      else if (/^(?:def|class)\s+[A-Za-z_]\w*/.test(t) && !/^(?:def|class)\s+_/.test(t)) {
        exports.push(`L${i + 1}: ${t.slice(0, 80)}`);
      }
    } else if (lang === 'rust' || lang === 'rs') {
      if (/^use\s+.+;/.test(t)) imports.push(`L${i + 1}: ${t.slice(0, 100)}`);
      if (/^pub\s+(?:async\s+)?(?:fn|struct|enum|trait|mod|type|const)\s+[A-Za-z0-9_]+/.test(t)) {
        exports.push(`L${i + 1}: ${t.slice(0, 80)}`);
      }
    } else if (lang === 'lua') {
      if (/require\s*\(/.test(t)) imports.push(`L${i + 1}: ${t.slice(0, 100)}`);
      if (/^return\s+/.test(t)) exports.push(`L${i + 1}: ${t.slice(0, 80)}`);
    } else {
      if (/^import\s+/.test(t) || /require\s*\(['"`]/.test(t)) imports.push(`L${i + 1}: ${t.slice(0, 110)}`);
      if (/^export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|interface|type|enum)\s+[A-Za-z_$][\w$]*/.test(t)) {
        exports.push(`L${i + 1}: ${t.slice(0, 90)}`);
      }
    }
  }
  return { imports, exports };
}

function runGetFileImports(files: SharedWorkspaceFile[], args: Record<string, unknown>): ExtraToolResult {
  const reqPath = typeof args.path === 'string' ? args.path : '';
  const target = findFile(files, reqPath);
  if (!target) {
    return { detail: `Imports ${reqPath}`, result: `File not found or excluded: ${reqPath}` };
  }
  const { imports, exports } = extractImportsAndExports(target.content, target.language);
  const stem = target.path.split('/').pop()?.replace(/\.[^.]+$/, '') ?? '';
  const stemLow = stem.toLowerCase();
  const dependents: string[] = [];
  if (stemLow.length >= 2) {
    const escaped = stemLow.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const depRe = new RegExp(`(?:from\\s+['"\`][^'"\`]*${escaped}\\b|import\\s+[^\\n]*\\b${escaped}\\b|require\\(['"\`][^'"\`]*${escaped}\\b)`, 'i');
    for (const f of files) {
      if (f.path === target.path) continue;
      if (depRe.test(f.content)) {
        dependents.push(f.path);
        if (dependents.length >= 20) break;
      }
    }
  }
  const parts = [
    `DEPS: ${target.path}`,
    `Imports (${imports.length}):\n${imports.length ? imports.join('\n') : '  (none detected)'}`,
    `Exports (${exports.length}):\n${exports.length ? exports.slice(0, 20).join('\n') : '  (none detected)'}`,
    `Imported by (${dependents.length}):\n${dependents.length ? dependents.map((d) => `  - ${d}`).join('\n') : '  (no workspace dependents found)'}`,
  ];
  return { detail: `Deps ${target.path}`, result: parts.join('\n\n') };
}

function runFindTodosAndHotspots(files: SharedWorkspaceFile[], args: Record<string, unknown>): ExtraToolResult {
  const pathFilter = typeof args.pathFilter === 'string' ? args.pathFilter.trim().toLowerCase() : '';
  const findings: string[] = [];
  const largeFiles: string[] = [];

  for (const f of files) {
    if (pathFilter && !f.path.toLowerCase().includes(pathFilter)) continue;
    const lines = f.content.split('\n');
    if (lines.length >= 350) {
      largeFiles.push(`${f.path} (${lines.length} lines)`);
    }
    const lang = (f.language || '').toLowerCase();
    for (let i = 0; i < lines.length && findings.length < 36; i++) {
      const ln = lines[i];
      const t = ln.trim();
      if (/\b(TODO|FIXME|HACK|BUG)\b/.test(ln)) {
        findings.push(`[note] ${f.path}:${i + 1}: ${t.slice(0, 96)}`);
      } else if ((lang === 'python' || lang === 'py') && /^\s*except\s*:\s*$/.test(ln)) {
        findings.push(`[warn] ${f.path}:${i + 1}: bare except swallows KeyboardInterrupt/SystemExit`);
      } else if ((lang === 'python' || lang === 'py') && /\b(?:eval|exec)\(|\bpickle\.loads?\(/.test(ln)) {
        findings.push(`[warn] ${f.path}:${i + 1}: unsafe dynamic call (${t.slice(0, 80)})`);
      } else if ((lang === 'typescript' || lang === 'javascript' || lang === 'ts' || lang === 'js') && /catch\s*\([^)]*\)\s*\{\s*\}/.test(t)) {
        findings.push(`[note] ${f.path}:${i + 1}: empty catch block`);
      } else if ((lang === 'typescript' || lang === 'javascript' || lang === 'ts' || lang === 'js') && /\beval\(|new\s+Function\(|dangerouslySetInnerHTML/.test(ln)) {
        findings.push(`[warn] ${f.path}:${i + 1}: unsafe dynamic sink (${t.slice(0, 80)})`);
      } else if (lang === 'sql' && /\bSELECT\s+\*/i.test(t)) {
        findings.push(`[note] ${f.path}:${i + 1}: SELECT * — consider explicit columns`);
      }
    }
  }

  const sections: string[] = [];
  if (largeFiles.length) {
    sections.push(`Large files (≥350 lines):\n${largeFiles.slice(0, 12).map((s) => `  - ${s}`).join('\n')}`);
  }
  if (findings.length) {
    sections.push(`Hotspots & notes (${findings.length}):\n${findings.join('\n')}`);
  }
  return {
    detail: pathFilter ? `Hotspots in ${pathFilter}` : `Scanning ${files.length} files`,
    result: sections.length ? sections.join('\n\n') : 'No TODOs, hotspots, or oversized files detected.',
  };
}

function runGetSqlSchemaSummary(files: SharedWorkspaceFile[], args: Record<string, unknown>): ExtraToolResult {
  const pathFilter = typeof args.pathFilter === 'string' ? args.pathFilter.trim().toLowerCase() : '';
  const blocks: string[] = [];
  const createRe =
    /CREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMP(?:ORARY)?\s+)?(TABLE|VIEW|INDEX|UNIQUE\s+INDEX)\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z0-9_."`]+)([\s\S]{0,600}?;)/gi;

  for (const f of files) {
    if (pathFilter && !f.path.toLowerCase().includes(pathFilter)) continue;
    if (!/\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMP(?:ORARY)?\s+)?(?:TABLE|VIEW|INDEX|UNIQUE\s+INDEX)\b/i.test(f.content)) {
      continue;
    }
    let m: RegExpExecArray | null;
    createRe.lastIndex = 0;
    while ((m = createRe.exec(f.content)) !== null && blocks.length < 24) {
      const lineNum = f.content.slice(0, m.index).split('\n').length;
      const body = m[0].replace(/\s+/g, ' ').trim().slice(0, 260);
      blocks.push(`${f.path}:${lineNum} [${m[1].toUpperCase()} ${m[2]}]\n  ${body}`);
    }
  }

  return {
    detail: 'SQL schema summary',
    result: blocks.length ? blocks.join('\n\n') : 'No CREATE TABLE / VIEW / INDEX definitions found in workspace.',
  };
}

function runCompareFiles(files: SharedWorkspaceFile[], args: Record<string, unknown>): ExtraToolResult {
  const rawA = typeof args.pathA === 'string' ? args.pathA : '';
  const rawB = typeof args.pathB === 'string' ? args.pathB : '';
  const fileA = findFile(files, rawA);
  const fileB = findFile(files, rawB);
  if (!fileA || !fileB) {
    return {
      detail: `Compare ${rawA} vs ${rawB}`,
      result: `Missing file(s): ${!fileA ? rawA : ''} ${!fileB ? rawB : ''}`.trim(),
    };
  }
  const linesA = fileA.content.split('\n');
  const linesB = fileB.content.split('\n');
  const maxLen = Math.max(linesA.length, linesB.length);
  const diffs: string[] = [];
  for (let i = 0; i < maxLen && diffs.length < 40; i++) {
    const a = linesA[i];
    const b = linesB[i];
    if (a === b) continue;
    if (a !== undefined) diffs.push(`- A:L${i + 1}: ${a.slice(0, 110)}`);
    if (b !== undefined) diffs.push(`+ B:L${i + 1}: ${b.slice(0, 110)}`);
  }
  return {
    detail: `Compare ${fileA.path} ↔ ${fileB.path}`,
    result:
      `COMPARE: ${fileA.path} (${linesA.length}L) vs ${fileB.path} (${linesB.length}L)\n` +
      (diffs.length ? diffs.join('\n') : 'Files are identical line-for-line.'),
  };
}

function runSuggestCodeChange(args: Record<string, unknown>): ExtraToolResult {
  const file = typeof args.file === 'string' ? args.file.trim() : 'snippet';
  const startLine = Number.isFinite(Number(args.startLine)) ? Number(args.startLine) : undefined;
  const endLine = Number.isFinite(Number(args.endLine)) ? Number(args.endLine) : undefined;
  const title = typeof args.title === 'string' ? args.title.trim() : 'Suggested improvement';
  const rationale = typeof args.rationale === 'string' ? args.rationale.trim() : '';
  const before = typeof args.before === 'string' ? args.before : '';
  const after = typeof args.after === 'string' ? args.after : '';
  const language = typeof args.language === 'string' ? args.language.trim() : '';
  const payload = { file, startLine, endLine, title, rationale, before, after, language };
  return {
    detail: `Suggest ${file}`,
    result:
      'Include this exact fenced block in your answer so the user gets an interactive suggestion card:\n' +
      '```suggest-edit\n' +
      JSON.stringify(payload, null, 2) +
      '\n```',
  };
}

/** Dispatches any of the extra shared Agent tools; returns null if `name` is not handled here. */
export function runExtraWorkspaceTool(
  files: SharedWorkspaceFile[],
  name: string,
  args: Record<string, unknown>
): ExtraToolResult | null {
  switch (name) {
    case 'get_file_imports':
      return runGetFileImports(files, args);
    case 'find_todos_and_hotspots':
      return runFindTodosAndHotspots(files, args);
    case 'get_sql_schema_summary':
      return runGetSqlSchemaSummary(files, args);
    case 'compare_files':
      return runCompareFiles(files, args);
    case 'suggest_code_change':
      return runSuggestCodeChange(args);
    default:
      return null;
  }
}
