/**
 * @file src/features/search/workspaceSearch.ts
 * @description Pure, high-speed workspace-wide Search & Replace engine supporting
 * match-case, whole-word, regex (with capture-group replacement), and include/exclude globs.
 */
import type { FileWithPath } from '../../types';

export interface WorkspaceSearchOptions {
  query: string;
  caseSensitive?: boolean;
  wholeWord?: boolean;
  regex?: boolean;
  include?: string;
  exclude?: string;
  maxHits?: number;
}

export interface WorkspaceSearchHit {
  file: FileWithPath;
  lineNumber: number;
  text: string;
  offset: number;
  matchStart: number;
  matchEnd: number;
}

export interface WorkspaceSearchResult {
  hits: WorkspaceSearchHit[];
  groups: Array<{ file: FileWithPath; hits: WorkspaceSearchHit[] }>;
  invalidRegex: boolean;
  compiledRegex: RegExp | null;
  totalMatches: number;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function globToRegex(glob: string): RegExp {
  const norm = glob.trim().replace(/\\/g, '/').toLowerCase();
  let re = '';
  let i = 0;
  while (i < norm.length) {
    const ch = norm[i];
    if (ch === '*') {
      if (norm[i + 1] === '*') {
        re += '.*';
        i += 2;
        if (norm[i] === '/') i++;
        continue;
      }
      re += '[^/]*';
      i++;
      continue;
    }
    if (ch === '?') {
      re += '[^/]';
      i++;
      continue;
    }
    re += escapeRegExp(ch);
    i++;
  }
  if (!norm.includes('/')) {
    return new RegExp(`(^|/)${re}(/|$)`, 'i');
  }
  return new RegExp(`^${re}`, 'i');
}

export function parseGlobList(raw: string | undefined): RegExp[] {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .map((tok) => {
      if (tok.includes('*') || tok.includes('?')) return globToRegex(tok);
      const escaped = escapeRegExp(tok.replace(/\\/g, '/').toLowerCase());
      return new RegExp(escaped, 'i');
    });
}

export function fileMatchesGlobs(filePath: string, includeRes: RegExp[], excludeRes: RegExp[]): boolean {
  const norm = filePath.replace(/\\/g, '/');
  if (includeRes.length > 0 && !includeRes.some((r) => r.test(norm))) return false;
  if (excludeRes.length > 0 && excludeRes.some((r) => r.test(norm))) return false;
  return true;
}

export function runWorkspaceSearch(
  files: ReadonlyArray<FileWithPath>,
  opts: WorkspaceSearchOptions
): WorkspaceSearchResult {
  const raw = opts.query;
  if (!raw.trim()) {
    return { hits: [], groups: [], invalidRegex: false, compiledRegex: null, totalMatches: 0 };
  }

  const patternBody = opts.regex ? raw : escapeRegExp(raw);
  const wrapped = opts.wholeWord ? `\\b(?:${patternBody})\\b` : patternBody;
  let rx: RegExp;
  try {
    rx = new RegExp(wrapped, opts.caseSensitive ? 'g' : 'gi');
  } catch {
    return { hits: [], groups: [], invalidRegex: true, compiledRegex: null, totalMatches: 0 };
  }

  const includeRes = parseGlobList(opts.include);
  const excludeRes = parseGlobList(opts.exclude);
  const maxHits = opts.maxHits ?? 300;
  const hits: WorkspaceSearchHit[] = [];
  let totalMatches = 0;

  for (const file of files) {
    if (!fileMatchesGlobs(file.path, includeRes, excludeRes)) continue;
    const lines = file.content.split('\n');
    let offset = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmedStart = line.length - line.trimStart().length;
      const trimmedLine = line.trim();
      rx.lastIndex = 0;
      const m = rx.exec(trimmedLine);
      if (m && m[0].length > 0) {
        totalMatches++;
        if (hits.length < maxHits) {
          hits.push({
            file,
            lineNumber: i + 1,
            text: trimmedLine.slice(0, 120),
            offset: offset + trimmedStart + m.index,
            matchStart: m.index,
            matchEnd: Math.min(120, m.index + m[0].length),
          });
        }
      }
      offset += line.length + 1;
    }
  }

  const groupMap = new Map<string, { file: FileWithPath; hits: WorkspaceSearchHit[] }>();
  for (const h of hits) {
    const g = groupMap.get(h.file.id);
    if (g) g.hits.push(h);
    else groupMap.set(h.file.id, { file: h.file, hits: [h] });
  }

  return {
    hits,
    groups: Array.from(groupMap.values()),
    invalidRegex: false,
    compiledRegex: rx,
    totalMatches,
  };
}

export function buildWorkspaceReplaceUpdates(
  groups: ReadonlyArray<{ file: FileWithPath }>,
  compiledRegex: RegExp,
  replacement: string,
  options?: { useRegexGroups?: boolean; targetFileIds?: Set<string> }
): Array<{ fileId: string; nextContent: string; count: number }> {
  const rx = new RegExp(compiledRegex.source, compiledRegex.flags);
  const updates: Array<{ fileId: string; nextContent: string; count: number }> = [];
  for (const group of groups) {
    if (options?.targetFileIds && !options.targetFileIds.has(group.file.id)) continue;
    let count = 0;
    const nextContent = options?.useRegexGroups
      ? group.file.content.replace(rx, (...args) => {
          count++;
          const full = String(args[0] ?? '');
          return replacement.replace(/\$(\$|&|[1-9]\d?)/g, (_, tok) => {
            if (tok === '$') return '$';
            if (tok === '&') return full;
            const grp = args[Number(tok)];
            return grp === undefined ? '' : String(grp);
          });
        })
      : group.file.content.replace(rx, () => {
          count++;
          return replacement;
        });
    if (count > 0 && nextContent !== group.file.content) {
      updates.push({ fileId: group.file.id, nextContent, count });
    }
  }
  return updates;
}
