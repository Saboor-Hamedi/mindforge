/**
 * @file src/features/editor/cm6/editorDiff.ts
 * @description Pure text-diff & LSP TextEdit helpers for CodeMirror 6:
 *  - computeMinimalChange: O(n) common-prefix/suffix hunk so Vim edits, auto-imports,
 *    quick fixes, and external syncs preserve undo granularity and large-file speed.
 *  - lspPositionToOffset / applyLspTextEdits: safe reverse-order LSP TextEdit applier
 *    for cross-file Rename Symbol (F2) and code actions.
 */

import { EditorState } from '@codemirror/state';
import { foldedRanges } from '@codemirror/language';

export interface MinimalChangeSpec {
  from: number;
  to: number;
  insert: string;
}

export interface LspEditRange {
  startLine: number; // 1-based or 0-based depending on caller flag
  startCol: number;
  endLine: number;
  endCol: number;
  newText: string;
}

/**
 * Computes the single smallest contiguous change `{ from, to, insert }` that transforms
 * `prev` into `next`. Returns `null` when both strings are identical.
 */
export function computeMinimalChange(prev: string, next: string): MinimalChangeSpec | null {
  if (prev === next) return null;

  const prevLen = prev.length;
  const nextLen = next.length;
  const minLen = Math.min(prevLen, nextLen);

  let prefix = 0;
  while (prefix < minLen && prev.charCodeAt(prefix) === next.charCodeAt(prefix)) {
    prefix++;
  }

  let prevEnd = prevLen;
  let nextEnd = nextLen;
  while (
    prevEnd > prefix &&
    nextEnd > prefix &&
    prev.charCodeAt(prevEnd - 1) === next.charCodeAt(nextEnd - 1)
  ) {
    prevEnd--;
    nextEnd--;
  }

  return {
    from: prefix,
    to: prevEnd,
    insert: next.slice(prefix, nextEnd),
  };
}

/**
 * Converts a 1-based LSP line/column (matching MF IDE's Rust bridge `LspTextEdit`)
 * into a clamped UTF-16 character offset within `content`.
 */
export function lspLineColToOffset(content: string, line1Based: number, col1Based: number): number {
  const targetLine = Math.max(1, line1Based);
  const targetCol = Math.max(0, col1Based - 1);
  let curLine = 1;
  let lineStart = 0;

  for (let i = 0; i < content.length; i++) {
    if (curLine === targetLine) break;
    if (content.charCodeAt(i) === 10) {
      curLine++;
      lineStart = i + 1;
    }
  }

  // If targetLine is beyond EOF, clamp to end of document
  if (curLine < targetLine) return content.length;

  let lineEnd = content.indexOf('\n', lineStart);
  if (lineEnd === -1) lineEnd = content.length;

  return Math.min(lineEnd, lineStart + targetCol);
}

/**
 * Applies a list of LSP text edits (1-based line & col) to `content` safely in reverse order.
 */
export function applyLspTextEdits(content: string, edits: LspEditRange[]): string {
  if (edits.length === 0) return content;

  const resolved = edits
    .map((e) => {
      const from = lspLineColToOffset(content, e.startLine, e.startCol);
      const to = Math.max(from, lspLineColToOffset(content, e.endLine, e.endCol));
      return { from, to, newText: e.newText };
    })
    .sort((a, b) => b.from - a.from || b.to - a.to);

  let out = content;
  let lastFrom = Infinity;
  for (const edit of resolved) {
    // Guard against overlapping edits from misbehaving language servers
    if (edit.to > lastFrom) continue;
    out = out.slice(0, edit.from) + edit.newText + out.slice(edit.to);
    lastFrom = edit.from;
  }
  return out;
}

/**
 * Returns the full enclosing folded line range when `lineNum` (1-based) touches a CM6 fold,
 * so Neovim linewise operators (`dd`, `yy`, `cc`, `D`) and `j`/`k` act on the whole folded block.
 */
export function getFoldedBlockAtLine(
  state: EditorState,
  lineNum: number
): { startLine: number; endLine: number; from: number; to: number } | null {
  if (state.doc.lines === 0) return null;
  const folds = foldedRanges(state);
  if (folds.size === 0) return null;
  const clamped = Math.max(1, Math.min(lineNum, state.doc.lines));
  const line = state.doc.line(clamped);
  let foldFrom = -1;
  let foldTo = -1;
  folds.between(line.from, line.to, (f, t) => {
    if (foldTo === -1 || t > foldTo) {
      foldFrom = f;
      foldTo = t;
    }
  });
  if (foldTo === -1) return null;
  const startLine = state.doc.lineAt(foldFrom).number;
  const endLine = state.doc.lineAt(foldTo).number;
  return {
    startLine,
    endLine,
    from: state.doc.line(startLine).from,
    to: state.doc.line(endLine).to,
  };
}

/**
 * Expands a 1-based line range `[startLine, endLine]` to include any CM6 folded blocks
 * touched by the range, so visual-line (`V`) selection, delete (`d`/`x`), yank (`y`),
 * change (`c`), and indent (`>`/`<`) act on the entire folded block.
 */
export function expandLineRangeForFolds(
  state: EditorState,
  startLine: number,
  endLine: number
): { startLine: number; endLine: number; from: number; to: number; hasFolds: boolean } {
  if (state.doc.lines === 0) {
    return { startLine: 1, endLine: 1, from: 0, to: 0, hasFolds: false };
  }
  let lo = Math.max(1, Math.min(Math.min(startLine, endLine), state.doc.lines));
  let hi = Math.max(lo, Math.min(Math.max(startLine, endLine), state.doc.lines));
  const folds = foldedRanges(state);
  let hasFolds = false;
  let changed = true;
  while (changed) {
    changed = false;
    const rangeFrom = state.doc.line(lo).from;
    const rangeTo = state.doc.line(hi).to;
    folds.between(rangeFrom, rangeTo, (f, t) => {
      hasFolds = true;
      const fStart = state.doc.lineAt(f).number;
      const fEnd = state.doc.lineAt(t).number;
      if (fStart < lo) {
        lo = fStart;
        changed = true;
      }
      if (fEnd > hi) {
        hi = fEnd;
        changed = true;
      }
    });
  }
  return {
    startLine: lo,
    endLine: hi,
    from: state.doc.line(lo).from,
    to: state.doc.line(hi).to,
    hasFolds,
  };
}

/**
 * Returns the linewise deletion range `[from, to]` for a 1-based line span `[startLine, endLine]`,
 * consuming the trailing newline when possible or the preceding newline when deleting at EOF.
 */
export function getLinewiseDeleteRange(
  state: EditorState,
  startLine: number,
  endLine: number
): { from: number; to: number; sliceFrom: number; sliceTo: number } {
  const docLen = state.doc.length;
  const start = Math.max(1, Math.min(startLine, state.doc.lines));
  const end = Math.max(start, Math.min(endLine, state.doc.lines));
  const lineStart = state.doc.line(start).from;
  const lineEnd = state.doc.line(end).to;
  if (lineEnd < docLen) {
    return { from: lineStart, to: lineEnd + 1, sliceFrom: lineStart, sliceTo: lineEnd + 1 };
  }
  if (lineStart > 0) {
    return { from: lineStart - 1, to: lineEnd, sliceFrom: lineStart, sliceTo: lineEnd };
  }
  return { from: lineStart, to: lineEnd, sliceFrom: lineStart, sliceTo: lineEnd };
}
