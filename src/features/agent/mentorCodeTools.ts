/**
 * @file src/features/agent/mentorCodeTools.ts
 * @description Read-only mentoring and deep code-reading tools shared between `server.ts`
 * and `directAgentTools.ts` so the Engineering Mentor understands architecture, traces
 * flows, reads definitions with doc comments, reviews complexity, and maps test coverage.
 */
import type { ExtraToolResult, SharedWorkspaceFile } from './sharedAgentTools';
import { extractCompactOutline, runLightweightDiagnostics } from './sharedAgentTools';

const MAX_LIST_ITEMS = 24;

function isBinaryContent(file: SharedWorkspaceFile): boolean {
  const c = file.content || '';
  return c.startsWith('data:') || c.includes('\u0000');
}

function textFiles(files: SharedWorkspaceFile[]): SharedWorkspaceFile[] {
  return files.filter((f) => !isBinaryContent(f));
}

function findWorkspaceFile(files: SharedWorkspaceFile[], rawPath: string): SharedWorkspaceFile | undefined {
  const norm = rawPath.trim().replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  if (!norm) return undefined;
  return (
    files.find((f) => f.path.toLowerCase() === norm) ??
    files.find((f) => f.path.toLowerCase().endsWith(`/${norm}`)) ??
    files.find((f) => f.path.toLowerCase().includes(norm))
  );
}

function normalizePosix(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

function dirName(p: string): string {
  const idx = p.lastIndexOf('/');
  return idx === -1 ? '' : p.slice(0, idx);
}

function stemName(p: string): string {
  const base = p.split('/').pop() ?? p;
  return base.replace(/\.(?:test|spec)\.[^.]+$/i, '').replace(/\.[^.]+$/, '');
}

function isTestFile(p: string): boolean {
  return (
    /(?:^|\/)(?:__tests__|tests?)\//i.test(p) ||
    /\.(?:test|spec)\.[a-z0-9]+$/i.test(p) ||
    /(?:^|\/)test_[^/]+\.py$/i.test(p) ||
    /_test\.(?:go|rs|py)$/i.test(p)
  );
}

const IMPORT_SPEC_RE =
  /(?:import\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]|export\s+[\s\S]*?\s+from\s+['"]([^'"]+)['"]|require\(\s*['"]([^'"]+)['"]\s*\)|from\s+(\.{0,2}[A-Za-z0-9_.]+)\s+import\s+)/g;

function extractRawImportSpecs(content: string): string[] {
  const specs = new Set<string>();
  IMPORT_SPEC_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = IMPORT_SPEC_RE.exec(content)) !== null && specs.size < 60) {
    const raw = (m[1] || m[2] || m[3] || m[4] || '').trim();
    if (raw) specs.add(raw);
  }
  return Array.from(specs);
}

function resolveImportToFile(
  fromPath: string,
  spec: string,
  byLowerPath: Map<string, SharedWorkspaceFile>
): SharedWorkspaceFile | undefined {
  let candidateBase: string | null = null;
  if (spec.startsWith('./') || spec.startsWith('../')) {
    candidateBase = normalizePosix(`${dirName(fromPath)}/${spec}`);
  } else if (spec.startsWith('@/')) {
    candidateBase = normalizePosix(`src/${spec.slice(2)}`);
  } else if (spec.startsWith('~/')) {
    candidateBase = normalizePosix(spec.slice(2));
  } else if (spec.startsWith('.') && !spec.includes('/')) {
    // Python relative dotted import like `.utils`
    const trimmed = spec.replace(/^\.+/, '').replace(/\./g, '/');
    candidateBase = normalizePosix(`${dirName(fromPath)}/${trimmed}`);
  } else {
    return undefined;
  }

  const clean = candidateBase.replace(/\.(js|jsx|mjs|cjs)$/i, '');
  const tries = [
    candidateBase,
    clean,
    `${clean}.ts`,
    `${clean}.tsx`,
    `${clean}.js`,
    `${clean}.jsx`,
    `${clean}.mjs`,
    `${clean}.py`,
    `${clean}.rs`,
    `${clean}.lua`,
    `${clean}/index.ts`,
    `${clean}/index.tsx`,
    `${clean}/index.js`,
    `${clean}/index.jsx`,
    `${clean}/__init__.py`,
  ];
  for (const t of tries) {
    const hit = byLowerPath.get(t.toLowerCase());
    if (hit) return hit;
  }
  return undefined;
}

function buildImportGraph(files: SharedWorkspaceFile[]) {
  const byLower = new Map<string, SharedWorkspaceFile>();
  for (const f of files) byLower.set(f.path.toLowerCase(), f);
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const f of files) {
    outgoing.set(f.path, []);
    incoming.set(f.path, []);
  }
  for (const f of files) {
    const seen = new Set<string>();
    const specs = extractRawImportSpecs(f.content);
    for (const spec of specs) {
      const target = resolveImportToFile(f.path, spec, byLower);
      if (!target || target.path === f.path || seen.has(target.path)) continue;
      seen.add(target.path);
      outgoing.get(f.path)!.push(target.path);
      incoming.get(target.path)!.push(f.path);
    }
  }
  return { outgoing, incoming };
}

function classifyFileRole(file: SharedWorkspaceFile): string {
  const p = file.path.toLowerCase();
  const base = p.split('/').pop() ?? p;
  if (isTestFile(p)) return 'test';
  if (/^(package\.json|tsconfig.*\.json|vite\.config\..+|cargo\.toml|pyproject\.toml|requirements\.txt|dockerfile|docker-compose\..+|\.env.*)$/i.test(base)) {
    return 'config';
  }
  if (/^(main|index|app|server)\.(ts|tsx|js|jsx|mjs|py|rs)$/i.test(base) || p.endsWith('src/main.tsx') || p.endsWith('src/lib.rs')) {
    return 'entry';
  }
  if (/\.(sql|prisma)$/i.test(base) || p.includes('/schema') || p.includes('/migrations/')) return 'schema/sql';
  if (/\.(md|mdx|txt)$/i.test(base)) return 'doc';
  if (/\.(css|scss|less|sass)$/i.test(base)) return 'style';
  if (/^use[A-Z]/.test(file.path.split('/').pop() ?? '')) return 'hook';
  if (p.includes('/types') || base.endsWith('.d.ts') || base === 'types.ts') return 'types';
  if (p.includes('/components/') || (/\.(tsx|jsx)$/.test(base) && /[A-Z]/.test((file.path.split('/').pop() ?? '')[0] ?? ''))) {
    return 'component';
  }
  if (p.includes('/routes/') || p.includes('/api/') || p.includes('server')) return 'route/server';
  if (p.includes('store') || p.includes('client') || p.includes('service')) return 'service/store';
  if (p.includes('/scripts/')) return 'script';
  if (p.includes('/utils/') || p.includes('/helpers/') || p.includes('/lib/')) return 'utility';
  return 'module';
}

function extractLeadingDocComment(content: string): string {
  const lines = content.split('\n').slice(0, 22);
  const out: string[] = [];
  let inBlock = false;
  for (const raw of lines) {
    const t = raw.trim();
    if (!t) {
      if (out.length > 0 && !inBlock) break;
      continue;
    }
    if (t.startsWith('/**') || t.startsWith('/*')) {
      inBlock = true;
      const cleaned = t.replace(/^\/\*+\s?/, '').replace(/\*\/$/, '').trim();
      if (cleaned) out.push(cleaned);
      if (t.includes('*/')) inBlock = false;
      continue;
    }
    if (inBlock) {
      const cleaned = t.replace(/^\*\s?/, '').replace(/\*\/$/, '').trim();
      if (cleaned) out.push(cleaned);
      if (t.includes('*/')) inBlock = false;
      continue;
    }
    if (t.startsWith('//') || t.startsWith('#') || t.startsWith('--')) {
      const cleaned = t.replace(/^(?:\/\/\/?|#|--)\s?/, '').trim();
      if (cleaned && !cleaned.startsWith('!')) out.push(cleaned);
      continue;
    }
    if (t.startsWith('"""') || t.startsWith("'''")) {
      const quote = t.slice(0, 3);
      const rest = t.slice(3);
      if (rest.includes(quote)) {
        const inner = rest.replace(quote, '').trim();
        if (inner) out.push(inner);
        break;
      }
      inBlock = true;
      if (rest.trim()) out.push(rest.trim());
      continue;
    }
    break;
  }
  return out.slice(0, 6).join(' ').slice(0, 420);
}

function extractPrecedingDoc(lines: string[], defIdx: number): string[] {
  const doc: string[] = [];
  for (let i = defIdx - 1; i >= Math.max(0, defIdx - 12); i--) {
    const t = lines[i].trim();
    if (!t) {
      if (doc.length > 0) break;
      continue;
    }
    if (t.startsWith('//') || t.startsWith('///') || t.startsWith('#') || t.startsWith('*') || t.startsWith('/**') || t.endsWith('*/') || t.startsWith('--')) {
      doc.unshift(`${String(i + 1).padStart(3, ' ')} | ${lines[i].slice(0, 110)}`);
      if (t.startsWith('/**')) break;
    } else {
      break;
    }
  }
  return doc;
}

export const MENTOR_OPEN_AI_TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'get_project_architecture',
      description:
        'Map the whole workspace in one call: folder/line breakdown, languages, entry points, config files, and most-imported hub files.',
      parameters: {
        type: 'object',
        properties: {
          maxFolders: { type: 'number', description: 'Max folders to list (default 14, max 25)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'explain_file_role',
      description:
        'Get a structured reading digest for one file: role classification, header comment, line count, key exports, imports, dependents, and quick diagnostics.',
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
      name: 'get_symbol_definition',
      description:
        'Locate exact definition(s) of a function, class, component, hook, type, struct, or SQL table across the workspace with doc comment and body snippet.',
      parameters: {
        type: 'object',
        properties: {
          symbol: { type: 'string', description: 'Exact symbol/identifier name' },
          pathFilter: { type: 'string', description: 'Optional path substring filter' },
          contextLines: { type: 'number', description: 'Lines to show after definition line (default 18, max 40)' },
        },
        required: ['symbol'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'trace_execution_flow',
      description:
        'Trace downstream imports (what a file calls/depends on) and upstream callers (what imports it) as a compact tree to explain end-to-end flow.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Starting relative workspace file path' },
          depth: { type: 'number', description: 'Traversal depth (default 2, max 3)' },
          direction: {
            type: 'string',
            enum: ['both', 'downstream', 'upstream'],
            description: 'Trace direction (default both)',
          },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'analyze_code_complexity',
      description:
        'Identify mentoring-worthy maintainability signals in a file or folder: oversized files, long functions, deep nesting, high parameter counts, `any` density, and empty catches.',
      parameters: {
        type: 'object',
        properties: {
          pathFilter: { type: 'string', description: 'Optional file or folder substring filter' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_test_coverage_map',
      description:
        'Map source files to matching test files and surface untested hub modules so you can coach the user on what to test next.',
      parameters: {
        type: 'object',
        properties: {
          pathFilter: { type: 'string', description: 'Optional path substring filter' },
        },
      },
    },
  },
] as const;

function runGetProjectArchitecture(allFiles: SharedWorkspaceFile[], args: Record<string, unknown>): ExtraToolResult {
  const files = textFiles(allFiles);
  const maxFolders = Math.max(5, Math.min(25, Number(args.maxFolders) || 14));
  const folderStats = new Map<string, { files: number; lines: number }>();
  const langStats = new Map<string, { files: number; lines: number }>();
  const entryPoints: string[] = [];
  const configFiles: string[] = [];
  let totalLines = 0;

  for (const f of files) {
    const lineCount = f.content ? f.content.split('\n').length : 0;
    totalLines += lineCount;
    const parts = f.path.split('/');
    const folder = parts.length > 1 ? parts.slice(0, Math.min(2, parts.length - 1)).join('/') : '(root)';
    const fsEntry = folderStats.get(folder) ?? { files: 0, lines: 0 };
    fsEntry.files += 1;
    fsEntry.lines += lineCount;
    folderStats.set(folder, fsEntry);

    const lang = (f.language || f.path.split('.').pop() || 'text').toLowerCase();
    const lsEntry = langStats.get(lang) ?? { files: 0, lines: 0 };
    lsEntry.files += 1;
    lsEntry.lines += lineCount;
    langStats.set(lang, lsEntry);

    const role = classifyFileRole(f);
    if (role === 'entry' && entryPoints.length < 12) entryPoints.push(`${f.path} (${lineCount}L)`);
    if (role === 'config' && configFiles.length < 12) configFiles.push(f.path);
  }

  const { incoming, outgoing } = buildImportGraph(files);
  const hubs = files
    .map((f) => ({
      path: f.path,
      inCount: incoming.get(f.path)?.length ?? 0,
      outCount: outgoing.get(f.path)?.length ?? 0,
    }))
    .filter((h) => h.inCount > 0)
    .sort((a, b) => b.inCount - a.inCount || b.outCount - a.outCount)
    .slice(0, 10);

  const topFolders = Array.from(folderStats.entries())
    .sort((a, b) => b[1].lines - a[1].lines)
    .slice(0, maxFolders)
    .map(([dir, s]) => `  - ${dir}: ${s.files} files, ${s.lines}L`);

  const topLangs = Array.from(langStats.entries())
    .sort((a, b) => b[1].lines - a[1].lines)
    .slice(0, 8)
    .map(([lang, s]) => `${lang} (${s.files}f/${s.lines}L)`);

  const sections = [
    `ARCHITECTURE: ${files.length} text files, ${totalLines} lines`,
    `Languages: ${topLangs.join(', ') || '(none)'}`,
    `Entry points: ${entryPoints.join(', ') || '(none detected)'}`,
    `Config files: ${configFiles.join(', ') || '(none detected)'}`,
    `Top folders:\n${topFolders.join('\n') || '  (empty)'}`,
    `Most-imported hubs:\n${hubs.length ? hubs.map((h) => `  - ${h.path} (in:${h.inCount}, out:${h.outCount})`).join('\n') : '  (no internal import links resolved)'}`,
  ];
  return { detail: `Architecture (${files.length} files)`, result: sections.join('\n\n') };
}

function runExplainFileRole(allFiles: SharedWorkspaceFile[], args: Record<string, unknown>): ExtraToolResult {
  const files = textFiles(allFiles);
  const reqPath = typeof args.path === 'string' ? args.path : '';
  const target = findWorkspaceFile(files, reqPath);
  if (!target) {
    return { detail: `Role ${reqPath}`, result: `File not found or excluded: ${reqPath}` };
  }
  const lineCount = target.content.split('\n').length;
  const role = classifyFileRole(target);
  const doc = extractLeadingDocComment(target.content);
  const outline = extractCompactOutline(target.content, target.language);
  const diagnostics = runLightweightDiagnostics(target.content, target.language);
  const { incoming, outgoing } = buildImportGraph(files);
  const imports = outgoing.get(target.path) ?? [];
  const dependents = incoming.get(target.path) ?? [];
  const rawSpecs = extractRawImportSpecs(target.content);
  const externalSpecs = rawSpecs.filter(
    (s) => !s.startsWith('./') && !s.startsWith('../') && !s.startsWith('@/') && !s.startsWith('~/') && !s.startsWith('.')
  );

  const parts = [
    `FILE ROLE: ${target.path}`,
    `Role: ${role} | Language: ${target.language || 'text'} | Lines: ${lineCount}`,
    doc ? `Summary comment: ${doc}` : 'Summary comment: (none)',
    `Key symbols (${outline.length}):\n${outline.length ? outline.slice(0, 18).map((s) => `  ${s}`).join('\n') : '  (none detected)'}`,
    `Local imports (${imports.length}):\n${imports.length ? imports.slice(0, 14).map((p) => `  - ${p}`).join('\n') : '  (none)'}`,
    externalSpecs.length ? `External packages: ${externalSpecs.slice(0, 14).join(', ')}` : 'External packages: (none)',
    `Imported by (${dependents.length}):\n${dependents.length ? dependents.slice(0, 14).map((p) => `  - ${p}`).join('\n') : '  (no workspace dependents)'}`,
    `Quick diagnostics (${diagnostics.length}):\n${diagnostics.length ? diagnostics.slice(0, 8).map((d) => `  - ${d}`).join('\n') : '  (clean)'}`,
  ];
  return { detail: `Role ${target.path}`, result: parts.join('\n\n') };
}

function runGetSymbolDefinition(allFiles: SharedWorkspaceFile[], args: Record<string, unknown>): ExtraToolResult {
  const files = textFiles(allFiles);
  const symbol = typeof args.symbol === 'string' ? args.symbol.trim() : '';
  const pathFilter = typeof args.pathFilter === 'string' ? args.pathFilter.trim().toLowerCase() : '';
  const contextLines = Math.max(4, Math.min(40, Number(args.contextLines) || 18));
  if (!symbol) return { detail: 'Symbol definition', result: 'symbol is required.' };

  const escaped = symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const defRe = new RegExp(
    `^\\s*(?:export\\s+)?(?:default\\s+)?(?:pub(?:\\([^)]*\\))?\\s+)?(?:async\\s+)?(?:local\\s+)?(?:function|class|interface|type|enum|const|let|var|def|fn|struct|trait|CREATE\\s+(?:OR\\s+REPLACE\\s+)?(?:TABLE|VIEW|INDEX|FUNCTION)(?:\\s+IF\\s+NOT\\s+EXISTS)?)\\s+(?:[A-Za-z0-9_."\`]+\\.)?${escaped}\\b`,
    'i'
  );
  const matches: string[] = [];

  for (const f of files) {
    if (pathFilter && !f.path.toLowerCase().includes(pathFilter)) continue;
    const lines = f.content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (!defRe.test(lines[i])) continue;
      const docLines = extractPrecedingDoc(lines, i);
      const end = Math.min(lines.length, i + contextLines);
      const snippet = lines
        .slice(i, end)
        .map((ln, offset) => `${String(i + 1 + offset).padStart(3, ' ')} | ${ln.slice(0, 120)}`)
        .join('\n');
      const block = [
        `DEFINITION: ${f.path}:${i + 1}`,
        ...(docLines.length ? docLines : []),
        snippet,
      ].join('\n');
      matches.push(block);
      if (matches.length >= 4) break;
    }
    if (matches.length >= 4) break;
  }

  return {
    detail: `Definition ${symbol}`,
    result: matches.length
      ? matches.join('\n\n---\n\n')
      : `No exact definition found for "${symbol}". Try get_symbol_usages or search_files.`,
  };
}

function runTraceExecutionFlow(allFiles: SharedWorkspaceFile[], args: Record<string, unknown>): ExtraToolResult {
  const files = textFiles(allFiles);
  const reqPath = typeof args.path === 'string' ? args.path : '';
  const target = findWorkspaceFile(files, reqPath);
  if (!target) {
    return { detail: `Trace ${reqPath}`, result: `File not found or excluded: ${reqPath}` };
  }
  const depth = Math.max(1, Math.min(3, Number(args.depth) || 2));
  const direction =
    args.direction === 'downstream' || args.direction === 'upstream' ? args.direction : 'both';
  const { outgoing, incoming } = buildImportGraph(files);

  const renderTree = (
    adjacency: Map<string, string[]>,
    root: string,
    maxDepth: number
  ): string[] => {
    const lines: string[] = [];
    let count = 0;
    const walk = (node: string, level: number, stack: Set<string>) => {
      if (level >= maxDepth || count >= MAX_LIST_ITEMS) return;
      const next = (adjacency.get(node) ?? []).slice(0, 8);
      for (const child of next) {
        if (count >= MAX_LIST_ITEMS) break;
        count += 1;
        const indent = '  '.repeat(level + 1);
        const cyclic = stack.has(child);
        lines.push(`${indent}→ ${child}${cyclic ? ' (cycle)' : ''}`);
        if (!cyclic) {
          stack.add(child);
          walk(child, level + 1, stack);
          stack.delete(child);
        }
      }
    };
    walk(root, 0, new Set([root]));
    return lines;
  };

  const parts = [`FLOW TRACE: ${target.path} (depth=${depth}, direction=${direction})`];
  if (direction === 'both' || direction === 'downstream') {
    const down = renderTree(outgoing, target.path, depth);
    parts.push(`Downstream (imports / calls into):\n${down.length ? down.join('\n') : '  (leaf module — no resolved local imports)'}`);
  }
  if (direction === 'both' || direction === 'upstream') {
    const up = renderTree(incoming, target.path, depth);
    parts.push(`Upstream (imported by / callers):\n${up.length ? up.join('\n') : '  (root/unreferenced — no resolved local dependents)'}`);
  }
  return { detail: `Trace ${target.path}`, result: parts.join('\n\n') };
}

interface FunctionFinding {
  file: string;
  name: string;
  startLine: number;
  endLine: number;
  length: number;
  maxNesting: number;
  params: number;
}

function scanFunctionComplexity(file: SharedWorkspaceFile): {
  functions: FunctionFinding[];
  anyCount: number;
  emptyCatches: number;
} {
  const lines = file.content.split('\n');
  const lang = (file.language || '').toLowerCase();
  const isPython = lang === 'python' || lang === 'py';
  const functions: FunctionFinding[] = [];
  let anyCount = 0;
  let emptyCatches = 0;

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const anyMatches = ln.match(/(?::\s*any\b|\bas\s+any\b|<any>)/g);
    if (anyMatches) anyCount += anyMatches.length;
    if (/catch\s*\([^)]*\)\s*\{\s*\}/.test(ln) || /^\s*except\s*:\s*$/.test(ln)) emptyCatches += 1;

    if (isPython) {
      const m = ln.match(/^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/);
      if (!m) continue;
      const baseIndent = m[1].length;
      const params = m[3].trim() ? m[3].split(',').filter((p) => p.trim() && p.trim() !== 'self' && p.trim() !== 'cls').length : 0;
      let endIdx = i;
      let maxNest = 0;
      for (let j = i + 1; j < lines.length; j++) {
        const t = lines[j].trim();
        if (!t || t.startsWith('#')) continue;
        const ind = lines[j].match(/^(\s*)/)?.[1].length ?? 0;
        if (ind <= baseIndent) break;
        endIdx = j;
        maxNest = Math.max(maxNest, Math.floor((ind - baseIndent) / 4));
      }
      functions.push({
        file: file.path,
        name: m[2],
        startLine: i + 1,
        endLine: endIdx + 1,
        length: endIdx - i + 1,
        maxNesting: maxNest,
        params,
      });
      continue;
    }

    const fnMatch = ln.match(
      /(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(([^)]*)\)\s*(?::[^=]+)?=>/
    );
    if (!fnMatch) continue;
    const name = fnMatch[1] || fnMatch[3] || 'anonymous';
    const rawParams = (fnMatch[2] ?? fnMatch[4] ?? '').trim();
    const params = rawParams ? rawParams.split(',').filter((p) => p.trim()).length : 0;
    let braceDepth = 0;
    let seenOpen = false;
    let maxNest = 0;
    let endIdx = i;
    for (let j = i; j < Math.min(lines.length, i + 450); j++) {
      for (const ch of lines[j]) {
        if (ch === '{') {
          braceDepth += 1;
          seenOpen = true;
          maxNest = Math.max(maxNest, braceDepth - 1);
        } else if (ch === '}' && seenOpen) {
          braceDepth -= 1;
        }
      }
      endIdx = j;
      if (seenOpen && braceDepth <= 0) break;
    }
    if (seenOpen) {
      functions.push({
        file: file.path,
        name,
        startLine: i + 1,
        endLine: endIdx + 1,
        length: endIdx - i + 1,
        maxNesting: maxNest,
        params,
      });
    }
  }
  return { functions, anyCount, emptyCatches };
}

function runAnalyzeCodeComplexity(allFiles: SharedWorkspaceFile[], args: Record<string, unknown>): ExtraToolResult {
  const pathFilter = typeof args.pathFilter === 'string' ? args.pathFilter.trim().toLowerCase() : '';
  const files = textFiles(allFiles).filter((f) => !pathFilter || f.path.toLowerCase().includes(pathFilter));
  if (files.length === 0) {
    return {
      detail: `Complexity ${pathFilter || 'workspace'}`,
      result: `No matching text files found${pathFilter ? ` for "${pathFilter}"` : ''}.`,
    };
  }

  const bigFiles: string[] = [];
  const fnAlerts: Array<{ score: number; line: string }> = [];
  const qualityNotes: string[] = [];

  for (const f of files) {
    const lineCount = f.content.split('\n').length;
    if (lineCount >= 350) bigFiles.push(`  - ${f.path} (${lineCount}L)`);
    const { functions, anyCount, emptyCatches } = scanFunctionComplexity(f);
    for (const fn of functions) {
      const reasons: string[] = [];
      let score = 0;
      if (fn.length >= 60) {
        reasons.push(`${fn.length}L long`);
        score += fn.length;
      }
      if (fn.maxNesting >= 4) {
        reasons.push(`depth ${fn.maxNesting}`);
        score += fn.maxNesting * 15;
      }
      if (fn.params >= 5) {
        reasons.push(`${fn.params} params`);
        score += fn.params * 8;
      }
      if (reasons.length > 0) {
        fnAlerts.push({
          score,
          line: `  - ${fn.file}:${fn.startLine}-${fn.endLine} \`${fn.name}\` (${reasons.join(', ')})`,
        });
      }
    }
    if (anyCount >= 3) qualityNotes.push(`  - ${f.path}: ${anyCount} explicit \`any\` usages`);
    if (emptyCatches > 0) qualityNotes.push(`  - ${f.path}: ${emptyCatches} empty catch / bare except block(s)`);
  }

  fnAlerts.sort((a, b) => b.score - a.score);
  const sections = [`COMPLEXITY REPORT (${files.length} file${files.length === 1 ? '' : 's'})`];
  if (bigFiles.length) sections.push(`Large files (≥350L):\n${bigFiles.slice(0, 10).join('\n')}`);
  if (fnAlerts.length) sections.push(`Complex functions:\n${fnAlerts.slice(0, 14).map((a) => a.line).join('\n')}`);
  if (qualityNotes.length) sections.push(`Type / error-handling notes:\n${qualityNotes.slice(0, 12).join('\n')}`);
  if (sections.length === 1) sections.push('Clean — no major complexity or error-handling smells flagged.');
  return {
    detail: pathFilter ? `Complexity ${pathFilter}` : `Complexity (${files.length} files)`,
    result: sections.join('\n\n'),
  };
}

function runGetTestCoverageMap(allFiles: SharedWorkspaceFile[], args: Record<string, unknown>): ExtraToolResult {
  const pathFilter = typeof args.pathFilter === 'string' ? args.pathFilter.trim().toLowerCase() : '';
  const files = textFiles(allFiles);
  const tests = files.filter((f) => isTestFile(f.path));
  const sources = files.filter(
    (f) =>
      !isTestFile(f.path) &&
      (!pathFilter || f.path.toLowerCase().includes(pathFilter)) &&
      ['module', 'component', 'hook', 'utility', 'service/store', 'route/server', 'entry'].includes(
        classifyFileRole(f)
      )
  );
  const { incoming } = buildImportGraph(files);

  const covered: string[] = [];
  const untested: Array<{ path: string; inCount: number; lines: number }> = [];

  for (const src of sources) {
    const stem = stemName(src.path).toLowerCase();
    const matchedTests = tests.filter((t) => {
      const tStem = stemName(t.path).toLowerCase();
      if (tStem === stem || tStem === `test_${stem}` || tStem === `${stem}_test`) return true;
      if (stem.length >= 4 && t.content.toLowerCase().includes(stem)) return true;
      return false;
    });
    if (matchedTests.length > 0) {
      covered.push(`  - ${src.path} ← ${matchedTests.slice(0, 2).map((t) => t.path).join(', ')}`);
    } else {
      untested.push({
        path: src.path,
        inCount: incoming.get(src.path)?.length ?? 0,
        lines: src.content.split('\n').length,
      });
    }
  }

  untested.sort((a, b) => b.inCount - a.inCount || b.lines - a.lines);
  const pct = sources.length > 0 ? Math.round((covered.length / sources.length) * 100) : 0;
  const sections = [
    `TEST COVERAGE MAP: ${covered.length}/${sources.length} source files (${pct}%) linked to ${tests.length} test file(s)`,
  ];
  if (untested.length) {
    sections.push(
      `Highest-priority untested files:\n${untested
        .slice(0, 14)
        .map((u) => `  - ${u.path} (${u.lines}L, imported by ${u.inCount})`)
        .join('\n')}`
    );
  }
  if (covered.length) {
    sections.push(`Covered examples:\n${covered.slice(0, 10).join('\n')}`);
  }
  return {
    detail: `Test map (${covered.length}/${sources.length})`,
    result: sections.join('\n\n'),
  };
}

/** Dispatches any mentoring/code-reading tool; returns null if `name` is not handled here. */
export function runMentorCodeTool(
  files: SharedWorkspaceFile[],
  name: string,
  args: Record<string, unknown>
): ExtraToolResult | null {
  switch (name) {
    case 'get_project_architecture':
      return runGetProjectArchitecture(files, args);
    case 'explain_file_role':
      return runExplainFileRole(files, args);
    case 'get_symbol_definition':
      return runGetSymbolDefinition(files, args);
    case 'trace_execution_flow':
      return runTraceExecutionFlow(files, args);
    case 'analyze_code_complexity':
      return runAnalyzeCodeComplexity(files, args);
    case 'get_test_coverage_map':
      return runGetTestCoverageMap(files, args);
    default:
      return null;
  }
}
