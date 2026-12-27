/**
 * @file src/features/editor/cm6/editorDiff.ts
 * @description Pure text-diff & LSP TextEdit helpers for CodeMirror 6:
 *  - computeMinimalChange: O(n) common-prefix/suffix hunk so Vim edits, auto-imports,
 *    quick fixes, and external syncs preserve undo granularity and large-file speed.
 *  - lspPositionToOffset / applyLspTextEdits: safe reverse-order LSP TextEdit applier
 *    for cross-file Rename Symbol (F2) and code actions.
 */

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
