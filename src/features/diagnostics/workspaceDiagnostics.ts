/**
 * @file src/features/diagnostics/workspaceDiagnostics.ts
 * @description Pure workspace-wide diagnostic aggregator combining universal syntax/config
 * validators (JSON, package.json, Lua/init.lua, JS/TS, CSS, HTML, YAML, TOML),
 * Python static analysis, and SQL validation across every openable file in the project.
 */
import type { CodeDiagnostic, FileWithPath } from '../../types';
import { analyzePythonCode } from '../python/utils/pythonDiagnostics';
import { analyzeSqlCode } from '../../utils/sqlEngine';
import { analyzeUniversalCode } from '../editor/utils/universalDiagnostics';
import { getEditorPerfProfile } from '../editor/cm6/largeFileGuard';

export interface WorkspaceProblem {
  id: string;
  fileId: string;
  fileName: string;
  filePath: string;
  line: number;
  col: number;
  severity: 'error' | 'warning' | 'info';
  source: CodeDiagnostic['source'];
  code?: string;
  message: string;
}

export interface WorkspaceProblemsReport {
  problems: WorkspaceProblem[];
  fileGroups: Array<{ fileId: string; fileName: string; filePath: string; items: WorkspaceProblem[] }>;
  errorCount: number;
  warningCount: number;
  infoCount: number;
}

const SEVERITY_ORDER: Record<'error' | 'warning' | 'info', number> = {
  error: 0,
  warning: 1,
  info: 2,
};

const MAX_DIAG_CACHE_ENTRIES = 1500;
const FILE_DIAG_CACHE = new Map<string, { content: string; diags: CodeDiagnostic[] }>();

/** Clears the per-file workspace diagnostic cache (useful for tests or full workspace reloads). */
export function clearWorkspaceDiagnosticsCache(): void {
  FILE_DIAG_CACHE.clear();
}

export function scanWorkspaceDiagnostics(
  files: ReadonlyArray<FileWithPath>,
  opts: { enableRuff?: boolean; sqlDialect?: 'postgresql' | 'mysql' | 'mariadb' | 'sqlite'; maxPerFile?: number } = {}
): WorkspaceProblemsReport {
  const enableRuff = opts.enableRuff ?? true;
  const sqlDialect = opts.sqlDialect ?? 'postgresql';
  const maxPerFile = opts.maxPerFile ?? 25;
  const luaCtx = files
    .filter((f) => f.language === 'lua' || f.path.toLowerCase().endsWith('.lua'))
    .map((f) => ({ path: f.path, content: f.content }));

  // Lightweight fingerprint so cross-file Lua require() diagnostics invalidate if any Lua file changes
  const luaFingerprint =
    luaCtx.length === 0
      ? '0'
      : `${luaCtx.length}:${luaCtx.reduce((acc, f) => acc + f.path.length + f.content.length, 0)}`;

  const problems: WorkspaceProblem[] = [];
  const groupMap = new Map<string, { fileId: string; fileName: string; filePath: string; items: WorkspaceProblem[] }>();

  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;

  for (const file of files) {
    if (!getEditorPerfProfile(file.content).enableLiveDiagnostics) continue;

    const isLua = file.language === 'lua' || file.path.toLowerCase().endsWith('.lua');
    const cacheKey = isLua
      ? `${file.path}|${file.language}|lua:${luaFingerprint}`
      : `${file.path}|${file.language}|r:${enableRuff ? 1 : 0}|sql:${sqlDialect}`;

    const cached = FILE_DIAG_CACHE.get(cacheKey);
    let diags: CodeDiagnostic[];
    if (cached && cached.content === file.content) {
      diags = cached.diags;
    } else {
      if (file.language === 'python') {
        diags = analyzePythonCode(file.content, enableRuff);
      } else if (file.language === 'sql') {
        diags = analyzeSqlCode(file.content, sqlDialect);
      } else {
        diags = analyzeUniversalCode(file.content, file.path, file.language, luaCtx);
      }
      if (FILE_DIAG_CACHE.size >= MAX_DIAG_CACHE_ENTRIES) {
        FILE_DIAG_CACHE.clear();
      }
      FILE_DIAG_CACHE.set(cacheKey, { content: file.content, diags });
    }

    if (diags.length === 0) continue;

    const sliced = diags
      .slice()
      .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.line - b.line)
      .slice(0, maxPerFile);

    const group = {
      fileId: file.id,
      fileName: file.name,
      filePath: file.path,
      items: [] as WorkspaceProblem[],
    };

    for (let i = 0; i < sliced.length; i++) {
      const d = sliced[i];
      if (d.severity === 'error') errorCount++;
      else if (d.severity === 'warning') warningCount++;
      else infoCount++;

      const item: WorkspaceProblem = {
        id: `${file.id}:${d.line}:${d.col ?? 1}:${i}`,
        fileId: file.id,
        fileName: file.name,
        filePath: file.path,
        line: Math.max(1, d.line),
        col: Math.max(1, d.col ?? 1),
        severity: d.severity,
        source: d.source,
        code: d.code,
        message: d.message,
      };
      group.items.push(item);
      problems.push(item);
    }

    groupMap.set(file.id, group);
  }

  const fileGroups = Array.from(groupMap.values()).sort((a, b) => {
    const aErr = a.items.filter((i) => i.severity === 'error').length;
    const bErr = b.items.filter((i) => i.severity === 'error').length;
    return bErr - aErr || b.items.length - a.items.length || a.filePath.localeCompare(b.filePath);
  });

  return { problems, fileGroups, errorCount, warningCount, infoCount };
}

/** Convert 1-based (line, col) into a 0-based character offset inside `content`. */
export function lineColToOffset(content: string, line1Based: number, col1Based: number): number {
  const targetLine = Math.max(1, line1Based);
  const targetCol = Math.max(1, col1Based);
  let line = 1;
  let idx = 0;
  while (line < targetLine && idx < content.length) {
    const nl = content.indexOf('\n', idx);
    if (nl === -1) return content.length;
    idx = nl + 1;
    line++;
  }
  const nextNl = content.indexOf('\n', idx);
  const lineEnd = nextNl === -1 ? content.length : nextNl;
  return Math.min(lineEnd, idx + targetCol - 1);
}
