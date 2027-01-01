/**
 * @file src/features/agent/applySuggestion.ts
 * @description Pure patch-application, target resolution, and compact inline diff helpers
 * for Engineering Mentor `suggest-edit` cards. Supports exact substring replacement,
 * whitespace-trimmed line matching, explicit line-range replacement, and safe undo keys.
 */
import type { FileWithPath } from '../../types';
import type { SuggestEditPayload } from './AgentSuggestionCard';

export interface SuggestionDiffLine {
  kind: 'context' | 'del' | 'add';
  text: string;
}

export interface ApplySuggestionResult {
  applied: boolean;
  nextContent: string;
  strategy: 'exact' | 'normalized' | 'range' | 'none';
  startLine?: number;
  reason?: string;
}

/** Normalizes a relative workspace path for flexible comparison. */
export function normalizeSuggestionPath(rawPath: string): string {
  return rawPath.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').toLowerCase();
}

/** Builds a deterministic key for tracking applied/undo snapshots per suggestion card. */
export function computeSuggestionKey(suggestion: SuggestEditPayload): string {
  const after = suggestion.after ?? '';
  let hash = 2166136261;
  for (let i = 0; i < after.length; i++) {
    hash ^= after.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return [
    suggestion.file ?? '',
    suggestion.startLine ?? '',
    suggestion.endLine ?? '',
    suggestion.title ?? '',
    after.length,
    (hash >>> 0).toString(36),
  ].join('|');
}

/** Resolves the workspace file targeted by a `suggest-edit` card. */
export function findSuggestionTargetFile(
  files: ReadonlyArray<FileWithPath>,
  suggestionFile?: string,
  activeFile?: FileWithPath | null
): FileWithPath | null {
  if (!suggestionFile || !suggestionFile.trim()) {
    return activeFile ?? null;
  }
  const target = normalizeSuggestionPath(suggestionFile);
  if (!target) return activeFile ?? null;

  return (
    files.find((f) => normalizeSuggestionPath(f.path) === target) ??
    files.find((f) => normalizeSuggestionPath(f.path).endsWith(`/${target}`)) ??
    files.find((f) => f.name.toLowerCase() === target) ??
    files.find((f) => normalizeSuggestionPath(f.path).includes(target)) ??
    null
  );
}

/** Returns 1-based line number of a 0-based character offset inside `content`. */
function offsetToLine1(content: string, offset: number): number {
  let line = 1;
  const end = Math.max(0, Math.min(content.length, offset));
  for (let i = 0; i < end; i++) {
    if (content.charCodeAt(i) === 10) line++;
  }
  return line;
}

/** Converts a 1-based line number to a 0-based character offset inside `content`. */
export function line1ToCharOffset(content: string, line1: number): number {
  const target = Math.max(1, Math.floor(line1));
  if (target === 1) return 0;
  let line = 1;
  for (let i = 0; i < content.length; i++) {
    if (content.charCodeAt(i) === 10) {
      line++;
      if (line === target) return i + 1;
    }
  }
  return content.length;
}

/** Preserves the file's dominant line ending when inserting/replacing lines. */
function matchLineEnding(content: string, snippet: string): string {
  const hasCrlf = content.includes('\r\n');
  const normalized = snippet.replace(/\r\n/g, '\n');
  return hasCrlf ? normalized.replace(/\n/g, '\r\n') : normalized;
}

/**
 * Applies a `SuggestEditPayload` to `currentContent` without mutating unrelated lines.
 * Ranking:
 *   1. Exact `before` match (preferring the occurrence closest to `startLine` if repeated).
 *   2. Trimmed-line match for `before` (handles minor indentation differences).
 *   3. Explicit `startLine`..`endLine` slice replacement when `before` is absent or unmatched.
 */
export function applySuggestionToContent(
  currentContent: string,
  suggestion: SuggestEditPayload
): ApplySuggestionResult {
  const beforeRaw = typeof suggestion.before === 'string' ? suggestion.before : '';
  const afterRaw = typeof suggestion.after === 'string' ? suggestion.after : '';
  const eolContent = currentContent.includes('\r\n');
  const normalizedContent = currentContent.replace(/\r\n/g, '\n');
  const normalizedBefore = beforeRaw.replace(/\r\n/g, '\n');
  const normalizedAfter = afterRaw.replace(/\r\n/g, '\n');

  const finalize = (nextNormalized: string, strategy: 'exact' | 'normalized' | 'range', startLine?: number): ApplySuggestionResult => ({
    applied: true,
    nextContent: eolContent ? nextNormalized.replace(/\n/g, '\r\n') : nextNormalized,
    strategy,
    startLine,
  });

  // Strategy 1: Exact substring replacement (closest to startLine when repeated)
  if (normalizedBefore.length > 0) {
    const matches: number[] = [];
    let searchFrom = 0;
    while (searchFrom <= normalizedContent.length) {
      const idx = normalizedContent.indexOf(normalizedBefore, searchFrom);
      if (idx === -1) break;
      matches.push(idx);
      searchFrom = idx + Math.max(1, normalizedBefore.length);
    }

    if (matches.length > 0) {
      let chosenIdx = matches[0];
      if (matches.length > 1 && suggestion.startLine && suggestion.startLine > 0) {
        let bestDist = Infinity;
        for (const m of matches) {
          const lineNum = offsetToLine1(normalizedContent, m);
          const dist = Math.abs(lineNum - suggestion.startLine);
          if (dist < bestDist) {
            bestDist = dist;
            chosenIdx = m;
          }
        }
      }
      const next =
        normalizedContent.slice(0, chosenIdx) +
        normalizedAfter +
        normalizedContent.slice(chosenIdx + normalizedBefore.length);
      return finalize(next, 'exact', offsetToLine1(normalizedContent, chosenIdx));
    }

    // Strategy 2: Trimmed-line match for indentation tolerance
    const contentLines = normalizedContent.split('\n');
    const beforeLines = normalizedBefore.split('\n');
    // Trim leading/trailing empty lines only if they make matching stricter unnecessarily
    const trimmedBefore = beforeLines.map((l) => l.trim());
    if (trimmedBefore.length > 0 && trimmedBefore.length <= contentLines.length) {
      let bestRow = -1;
      let bestDist = Infinity;
      for (let r = 0; r <= contentLines.length - trimmedBefore.length; r++) {
        let ok = true;
        for (let k = 0; k < trimmedBefore.length; k++) {
          if (contentLines[r + k].trim() !== trimmedBefore[k]) {
            ok = false;
            break;
          }
        }
        if (ok) {
          const dist = suggestion.startLine ? Math.abs(r + 1 - suggestion.startLine) : r;
          if (dist < bestDist) {
            bestDist = dist;
            bestRow = r;
          }
        }
      }
      if (bestRow !== -1) {
        const afterLines = normalizedAfter.split('\n');
        const nextLines = [
          ...contentLines.slice(0, bestRow),
          ...afterLines,
          ...contentLines.slice(bestRow + trimmedBefore.length),
        ];
        return finalize(nextLines.join('\n'), 'normalized', bestRow + 1);
      }
    }
  }

  // Strategy 3: Explicit line range replacement (when startLine is given)
  if (typeof suggestion.startLine === 'number' && suggestion.startLine >= 1) {
    const contentLines = normalizedContent.split('\n');
    const startIdx = Math.min(contentLines.length, Math.max(0, Math.floor(suggestion.startLine) - 1));
    const endLine1 =
      typeof suggestion.endLine === 'number' && suggestion.endLine >= suggestion.startLine
        ? Math.floor(suggestion.endLine)
        : suggestion.startLine;
    const endIdxExclusive = Math.min(contentLines.length, Math.max(startIdx, endLine1));
    const afterLines = normalizedAfter.split('\n');
    const nextLines = [
      ...contentLines.slice(0, startIdx),
      ...afterLines,
      ...contentLines.slice(endIdxExclusive),
    ];
    return finalize(nextLines.join('\n'), 'range', startIdx + 1);
  }

  void matchLineEnding;
  return {
    applied: false,
    nextContent: currentContent,
    strategy: 'none',
    reason: normalizedBefore
      ? 'Original snippet was not found in the target file. Use Preview or Insert instead.'
      : 'Suggestion needs a matching "before" snippet or line range to apply automatically.',
  };
}

/**
 * Computes a compact unified diff array for `AgentSuggestionCard`.
 * Uses a bounded LCS table when inputs are modest; falls back to sequential del/add for huge snippets.
 */
export function computeSuggestionDiffLines(
  before?: string,
  after = ''
): { lines: SuggestionDiffLine[]; added: number; removed: number } {
  const beforeLines = before && before.length > 0 ? before.replace(/\r\n/g, '\n').split('\n') : [];
  const afterLines = after.replace(/\r\n/g, '\n').split('\n');

  if (beforeLines.length === 0) {
    return {
      lines: afterLines.map((text) => ({ kind: 'add' as const, text })),
      added: afterLines.length,
      removed: 0,
    };
  }

  const n = beforeLines.length;
  const m = afterLines.length;

  // Bounded LCS keeps rendering O(1) even on large snippets.
  if (n * m > 1600) {
    return {
      lines: [
        ...beforeLines.map((text) => ({ kind: 'del' as const, text })),
        ...afterLines.map((text) => ({ kind: 'add' as const, text })),
      ],
      added: m,
      removed: n,
    };
  }

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (beforeLines[i] === afterLines[j]) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const lines: SuggestionDiffLine[] = [];
  let added = 0;
  let removed = 0;
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (beforeLines[i] === afterLines[j]) {
      lines.push({ kind: 'context', text: beforeLines[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ kind: 'del', text: beforeLines[i] });
      removed++;
      i++;
    } else {
      lines.push({ kind: 'add', text: afterLines[j] });
      added++;
      j++;
    }
  }
  while (i < n) {
    lines.push({ kind: 'del', text: beforeLines[i++] });
    removed++;
  }
  while (j < m) {
    lines.push({ kind: 'add', text: afterLines[j++] });
    added++;
  }

  return { lines, added, removed };
}
