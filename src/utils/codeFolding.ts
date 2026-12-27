import { CodeLanguage } from '../types';

export interface MultiCursorRange {
  start: number;
  end: number;
}

export interface FoldProjection {
  isFolded: boolean;
  viewText: string;
  visibleLines: string[];
  /** Maps visible line index -> 0-based real line index in full document */
  viewToRealLine: number[];
  /** Maps 0-based real line index -> visible line index (or folded header line index) */
  realToViewLine: number[];
  /** Maps 0-based real startLine -> number of hidden lines underneath */
  hiddenCountByRealStart: Map<number, number>;
  viewLineStarts: number[];
  realLineStarts: number[];
}

const EMPTY_INDEX_MAP: number[] = [];
const EMPTY_HIDDEN_COUNTS = new Map<number, number>();

export function findEnclosingFoldStart(foldRanges: Map<number, number>, line: number): number {
  if (foldRanges.has(line)) return line;
  let best = -1;
  for (const [start, end] of foldRanges.entries()) {
    if (start <= line && line <= end && start > best) {
      best = start;
    }
  }
  return best;
}

export function getTopLevelFoldStarts(foldRanges: Map<number, number>): number[] {
  const entries = Array.from(foldRanges.entries()).sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const out: number[] = [];
  let coverEnd = -1;
  for (const [start, end] of entries) {
    if (start > coverEnd) {
      out.push(start);
      coverEnd = end;
    }
  }
  return out;
}

export interface FoldPlaceholder {
  /** Exact opening delimiter matched at the trimmed end of the header line (if any) */
  opener: string;
  /** Closing delimiter to show after ellipsis (e.g. '}', ']', ')', block comment end) */
  close: string;
  /** Full compact summary token (e.g. '{...}', '[...]', '(...)', '...') */
  label: string;
  /** Whether the opener sits directly at the end of the header line (so we can merge cleanly with zero duplicate opener) */
  replacesTrailingOpener: boolean;
}

/**
 * Returns a crisp, language-accurate fold placeholder such as `{...}`, `[...]`, `(...)`,
 * `/* ... *\/`, `<!-- ... -->`, or `... end` so folded lines always clearly communicate
 * the collapsed block shape instead of displaying a bare `{`.
 */
export function getFoldPlaceholder(headerLine: string, language: CodeLanguage): FoldPlaceholder {
  const trimmed = headerLine.trimEnd();
  const trimStart = trimmed.trimStart();

  if (trimmed.endsWith('{')) {
    return { opener: '{', close: '}', label: '{...}', replacesTrailingOpener: true };
  }
  if (trimmed.endsWith('[')) {
    if (language === 'lua' && trimmed.endsWith('--[[')) {
      return { opener: '--[[', close: ']]', label: '--[[ ... ]]', replacesTrailingOpener: true };
    }
    return { opener: '[', close: ']', label: '[...]', replacesTrailingOpener: true };
  }
  if (trimmed.endsWith('(')) {
    return { opener: '(', close: ')', label: '(...)', replacesTrailingOpener: true };
  }
  if (trimStart.startsWith('/**') && !trimmed.includes('*/')) {
    return { opener: '/**', close: '*/', label: '/** ... */', replacesTrailingOpener: trimmed === '/**' };
  }
  if (trimStart.startsWith('/*') && !trimmed.includes('*/')) {
    return { opener: '/*', close: '*/', label: '/* ... */', replacesTrailingOpener: trimmed === '/*' };
  }
  if (trimStart.startsWith('<!--') && !trimmed.includes('-->')) {
    return { opener: '<!--', close: '-->', label: '<!-- ... -->', replacesTrailingOpener: trimmed === '<!--' };
  }
  if (language === 'lua') {
    if (trimStart.startsWith('--[[') && !trimmed.includes(']]')) {
      return { opener: '--[[', close: ']]', label: '--[[ ... ]]', replacesTrailingOpener: trimmed === '--[[' };
    }
    if (/\brepeat\b/.test(trimStart) && !/\buntil\b/.test(trimStart)) {
      return { opener: '', close: 'until', label: '... until', replacesTrailingOpener: false };
    }
    if (/\b(function|if|for|while|do)\b/.test(trimStart)) {
      return { opener: '', close: 'end', label: '... end', replacesTrailingOpener: false };
    }
  }
  if (language === 'python' || trimmed.endsWith(':')) {
    return { opener: '', close: '', label: '...', replacesTrailingOpener: false };
  }
  if (trimmed.includes('{') && !trimmed.includes('}')) {
    return { opener: '{', close: '}', label: '{...}', replacesTrailingOpener: false };
  }
  if (trimmed.includes('[') && !trimmed.includes(']')) {
    return { opener: '[', close: ']', label: '[...]', replacesTrailingOpener: false };
  }
  if (trimmed.includes('(') && !trimmed.includes(')')) {
    return { opener: '(', close: ')', label: '(...)', replacesTrailingOpener: false };
  }
  return { opener: '', close: '', label: '...', replacesTrailingOpener: false };
}

/**
 * Computes foldable block ranges (0-based startLine -> 0-based endLine) for Python,
 * TypeScript/JavaScript/CSS/JSON/Rust, Lua, SQL, HTML, and Markdown.
 */
export function computeFoldRanges(lines: string[], language: CodeLanguage): Map<number, number> {
  const ranges = new Map<number, number>();
  const n = lines.length;
  if (n < 2) return ranges;

  if (language === 'python') {
    const indentOf = (s: string) => {
      let c = 0;
      for (let i = 0; i < s.length; i++) {
        if (s[i] === ' ') c++;
        else if (s[i] === '\t') c += 4;
        else break;
      }
      return c;
    };

    for (let i = 0; i < n - 1; i++) {
      const trimmed = lines[i].trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      if (!trimmed.endsWith(':')) continue;
      const baseIndent = indentOf(lines[i]);
      let lastBodyLine = i;
      for (let j = i + 1; j < n; j++) {
        const t = lines[j].trim();
        if (!t) continue;
        const ind = indentOf(lines[j]);
        if (ind > baseIndent) {
          lastBodyLine = j;
        } else {
          break;
        }
      }
      if (lastBodyLine > i) {
        ranges.set(i, lastBodyLine);
      }
    }
    return ranges;
  }

  if (language === 'markdown') {
    for (let i = 0; i < n - 1; i++) {
      const m = lines[i].match(/^(#{1,6})\s+/);
      if (!m) continue;
      const level = m[1].length;
      let end = n - 1;
      for (let j = i + 1; j < n; j++) {
        const nextH = lines[j].match(/^(#{1,6})\s+/);
        if (nextH && nextH[1].length <= level) {
          end = j - 1;
          break;
        }
      }
      while (end > i && lines[end].trim() === '') end--;
      if (end > i) ranges.set(i, end);
    }
    return ranges;
  }

  if (language === 'lua') {
    const stack: Array<{ kind: 'end' | 'until'; line: number }> = [];
    let commentStart = -1;
    for (let i = 0; i < n; i++) {
      const raw = lines[i];
      if (commentStart !== -1) {
        if (raw.includes(']]')) {
          if (i > commentStart) ranges.set(commentStart, i);
          commentStart = -1;
        }
        continue;
      }
      const blockOpenIdx = raw.indexOf('--[[');
      if (blockOpenIdx !== -1 && raw.indexOf(']]', blockOpenIdx + 4) === -1) {
        commentStart = i;
        continue;
      }
      // Strip single-line comments and string literals before counting keywords
      const code = raw
        .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, ' ')
        .replace(/--.*$/, '');
      // Avoid double-counting `for ... do` / `while ... do`
      const sanitized = code
        .replace(/\bfor\b.*?\bdo\b/g, ' for_do ')
        .replace(/\bwhile\b.*?\bdo\b/g, ' while_do ');
      const endOpens = (sanitized.match(/\b(function|if|for_do|while_do|do)\b/g) ?? []).length;
      const repeatOpens = (sanitized.match(/\brepeat\b/g) ?? []).length;
      const endCloses = (sanitized.match(/\bend\b/g) ?? []).length;
      const untilCloses = (sanitized.match(/\buntil\b/g) ?? []).length;

      for (let k = 0; k < endOpens; k++) stack.push({ kind: 'end', line: i });
      for (let k = 0; k < repeatOpens; k++) stack.push({ kind: 'until', line: i });
      for (let k = 0; k < endCloses; k++) {
        for (let s = stack.length - 1; s >= 0; s--) {
          if (stack[s].kind === 'end') {
            const popped = stack.splice(s, 1)[0];
            if (i > popped.line && !ranges.has(popped.line)) ranges.set(popped.line, i);
            break;
          }
        }
      }
      for (let k = 0; k < untilCloses; k++) {
        for (let s = stack.length - 1; s >= 0; s--) {
          if (stack[s].kind === 'until') {
            const popped = stack.splice(s, 1)[0];
            if (i > popped.line && !ranges.has(popped.line)) ranges.set(popped.line, i);
            break;
          }
        }
      }
    }
    // Also detect multi-line Lua tables `{ ... }`
    const braceStack: number[] = [];
    for (let i = 0; i < n; i++) {
      const code = lines[i]
        .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, ' ')
        .replace(/--.*$/, '');
      for (let c = 0; c < code.length; c++) {
        if (code[c] === '{') braceStack.push(i);
        else if (code[c] === '}') {
          const start = braceStack.pop();
          if (start !== undefined && i > start && !ranges.has(start)) {
            ranges.set(start, i);
          }
        }
      }
    }
    return ranges;
  }

  // Brace, bracket, paren & multi-line comment languages: TS, JS, JSON, CSS, Rust, HTML, SQL, Bash, Text
  const stack: Array<{ ch: string; line: number }> = [];
  let blockCommentStart = -1;
  let htmlCommentStart = -1;
  for (let i = 0; i < n; i++) {
    const line = lines[i];
    let inStr: string | null = null;
    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      if (blockCommentStart !== -1) {
        if (ch === '*' && line[c + 1] === '/') {
          if (i > blockCommentStart && !ranges.has(blockCommentStart)) {
            ranges.set(blockCommentStart, i);
          }
          blockCommentStart = -1;
          c++;
        }
        continue;
      }
      if (htmlCommentStart !== -1) {
        if (ch === '-' && line[c + 1] === '-' && line[c + 2] === '>') {
          if (i > htmlCommentStart && !ranges.has(htmlCommentStart)) {
            ranges.set(htmlCommentStart, i);
          }
          htmlCommentStart = -1;
          c += 2;
        }
        continue;
      }
      if (inStr) {
        if (ch === '\\') {
          c++;
          continue;
        }
        if (ch === inStr) inStr = null;
        continue;
      }
      if (ch === '/' && line[c + 1] === '*') {
        blockCommentStart = i;
        c++;
        continue;
      }
      if (ch === '<' && line[c + 1] === '!' && line[c + 2] === '-' && line[c + 3] === '-') {
        htmlCommentStart = i;
        c += 3;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        inStr = ch;
        continue;
      }
      if (ch === '/' && line[c + 1] === '/') break;
      if (ch === '{' || ch === '[' || ch === '(') {
        stack.push({ ch, line: i });
      } else if (ch === '}' || ch === ']' || ch === ')') {
        const expected = ch === '}' ? '{' : ch === ']' ? '[' : '(';
        for (let s = stack.length - 1; s >= 0; s--) {
          if (stack[s].ch === expected) {
            const popped = stack.splice(s, 1)[0];
            if (i > popped.line && !ranges.has(popped.line)) {
              ranges.set(popped.line, i);
            }
            break;
          }
        }
      }
    }
  }

  return ranges;
}

function buildLineStarts(lines: string[]): number[] {
  const starts = new Array<number>(lines.length);
  let acc = 0;
  for (let i = 0; i < lines.length; i++) {
    starts[i] = acc;
    acc += lines[i].length + 1;
  }
  return starts;
}

/**
 * Builds a zero-desync bidirectional document projection when any code blocks are folded.
 * Zero-allocation fast-path returns empty index maps when `foldedStarts.size === 0`
 * (every caller falls back to identity index when `!isFolded`).
 */
export function buildFoldProjection(
  fullText: string,
  fullLines: string[],
  foldRanges: Map<number, number>,
  foldedStarts: Set<number>,
  precomputedRealLineStarts?: number[]
): FoldProjection {
  const realLineStarts = precomputedRealLineStarts ?? buildLineStarts(fullLines);

  if (foldedStarts.size === 0) {
    return {
      isFolded: false,
      viewText: fullText,
      visibleLines: fullLines,
      viewToRealLine: EMPTY_INDEX_MAP,
      realToViewLine: EMPTY_INDEX_MAP,
      hiddenCountByRealStart: EMPTY_HIDDEN_COUNTS,
      viewLineStarts: realLineStarts,
      realLineStarts,
    };
  }

  const visibleLines: string[] = [];
  const viewToRealLine: number[] = [];
  const realToViewLine = new Array<number>(fullLines.length).fill(0);
  const hiddenCountByRealStart = new Map<number, number>();

  let i = 0;
  while (i < fullLines.length) {
    const viewIdx = visibleLines.length;
    visibleLines.push(fullLines[i]);
    viewToRealLine.push(i);
    realToViewLine[i] = viewIdx;

    if (foldedStarts.has(i)) {
      const end = foldRanges.get(i);
      if (end !== undefined && end > i) {
        const clampedEnd = Math.min(end, fullLines.length - 1);
        hiddenCountByRealStart.set(i, clampedEnd - i);
        for (let hidden = i + 1; hidden <= clampedEnd; hidden++) {
          realToViewLine[hidden] = viewIdx;
        }
        i = clampedEnd + 1;
        continue;
      }
    }
    i++;
  }

  const viewText = visibleLines.join('\n');
  const viewLineStarts = buildLineStarts(visibleLines);

  return {
    isFolded: hiddenCountByRealStart.size > 0,
    viewText,
    visibleLines,
    viewToRealLine,
    realToViewLine,
    hiddenCountByRealStart,
    viewLineStarts,
    realLineStarts,
  };
}

export function realOffsetToViewOffset(
  realOffset: number,
  fullLines: string[],
  proj: FoldProjection
): number {
  if (!proj.isFolded) return Math.max(0, Math.min(realOffset, proj.viewText.length));
  const clamped = Math.max(0, Math.min(realOffset, proj.realLineStarts[fullLines.length - 1] + (fullLines[fullLines.length - 1]?.length ?? 0)));
  // Binary search real line
  let lo = 0;
  let hi = fullLines.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (proj.realLineStarts[mid] <= clamped) lo = mid;
    else hi = mid - 1;
  }
  const realLine = lo;
  const viewLine = proj.realToViewLine[realLine] ?? 0;
  const col = clamped - proj.realLineStarts[realLine];
  const viewLineText = proj.visibleLines[viewLine] ?? '';
  return proj.viewLineStarts[viewLine] + Math.min(col, viewLineText.length);
}

export function viewOffsetToRealOffset(
  viewOffset: number,
  fullLines: string[],
  proj: FoldProjection
): number {
  if (!proj.isFolded) return Math.max(0, Math.min(viewOffset, proj.viewText.length));
  const clamped = Math.max(0, Math.min(viewOffset, proj.viewText.length));
  let lo = 0;
  let hi = proj.visibleLines.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (proj.viewLineStarts[mid] <= clamped) lo = mid;
    else hi = mid - 1;
  }
  const viewLine = lo;
  const realLine = proj.viewToRealLine[viewLine] ?? 0;
  const col = clamped - proj.viewLineStarts[viewLine];
  const realLineText = fullLines[realLine] ?? '';
  return proj.realLineStarts[realLine] + Math.min(col, realLineText.length);
}

/**
 * Reconciles an edited viewText (while folded blocks exist) back into fullText
 * without ever losing hidden folded lines.
 */
export function reconcileFoldedEdit(
  nextViewText: string,
  fullLines: string[],
  proj: FoldProjection
): { nextFullText: string; shiftedFoldStarts: Set<number> | null } {
  if (!proj.isFolded) {
    return { nextFullText: nextViewText, shiftedFoldStarts: null };
  }
  const oldVis = proj.visibleLines;
  const newVis = nextViewText.split('\n');

  // Find changed slice [prefix .. oldEnd/newEnd] in visible line coordinates
  let prefix = 0;
  while (prefix < oldVis.length && prefix < newVis.length && oldVis[prefix] === newVis[prefix]) {
    prefix++;
  }
  let oldSuffix = oldVis.length - 1;
  let newSuffix = newVis.length - 1;
  while (oldSuffix >= prefix && newSuffix >= prefix && oldVis[oldSuffix] === newVis[newSuffix]) {
    oldSuffix--;
    newSuffix--;
  }

  const outLines: string[] = [];
  const shiftedFoldStarts = new Set<number>();
  const lineDelta = newVis.length - oldVis.length;

  // Emit unchanged prefix (including hidden lines beneath any folded prefix headers)
  for (let v = 0; v < prefix; v++) {
    const realStart = proj.viewToRealLine[v];
    const hidden = proj.hiddenCountByRealStart.get(realStart) ?? 0;
    if (hidden > 0) shiftedFoldStarts.add(outLines.length);
    for (let r = realStart; r <= realStart + hidden; r++) {
      outLines.push(fullLines[r]);
    }
  }

  // Emit newly edited visible lines; if a single folded header line was edited in-place, preserve its hidden body
  const singleEditedViewLine = oldSuffix === prefix && newSuffix === prefix;
  if (singleEditedViewLine) {
    const realStart = proj.viewToRealLine[prefix];
    const hidden = proj.hiddenCountByRealStart.get(realStart) ?? 0;
    if (hidden > 0) shiftedFoldStarts.add(outLines.length);
    outLines.push(newVis[prefix]);
    for (let r = realStart + 1; r <= realStart + hidden; r++) {
      outLines.push(fullLines[r]);
    }
  } else {
    for (let nv = prefix; nv <= newSuffix; nv++) {
      outLines.push(newVis[nv]);
    }
    // Preserve any hidden blocks that were attached inside the changed visible span by unfolding them cleanly
    for (let ov = prefix; ov <= oldSuffix; ov++) {
      const realStart = proj.viewToRealLine[ov];
      const hidden = proj.hiddenCountByRealStart.get(realStart) ?? 0;
      for (let r = realStart + 1; r <= realStart + hidden; r++) {
        outLines.push(fullLines[r]);
      }
    }
  }

  // Emit unchanged suffix (preserving folded headers with updated indices)
  for (let v = oldSuffix + 1; v < oldVis.length; v++) {
    const realStart = proj.viewToRealLine[v];
    const hidden = proj.hiddenCountByRealStart.get(realStart) ?? 0;
    if (hidden > 0) shiftedFoldStarts.add(outLines.length);
    for (let r = realStart; r <= realStart + hidden; r++) {
      outLines.push(fullLines[r]);
    }
  }

  return {
    nextFullText: outLines.join('\n'),
    shiftedFoldStarts: lineDelta !== 0 || !singleEditedViewLine ? shiftedFoldStarts : null,
  };
}

/* ── MULTI-CURSOR ENGINE (Ctrl+D / Ctrl+Shift+L / Alt+Click) ── */

export function getWordBoundsAt(text: string, offset: number): MultiCursorRange {
  const isWord = (ch: string | undefined) => Boolean(ch && /[A-Za-z0-9_$]/.test(ch));
  const clamped = Math.max(0, Math.min(offset, text.length));
  let s = clamped;
  let e = clamped;
  if (!isWord(text[s]) && s > 0 && isWord(text[s - 1])) {
    s--;
    e = s;
  }
  while (s > 0 && isWord(text[s - 1])) s--;
  while (e < text.length && isWord(text[e])) e++;
  return { start: s, end: e };
}

export function findNextOccurrence(
  text: string,
  needle: string,
  existing: MultiCursorRange[]
): MultiCursorRange | null {
  if (!needle) return null;
  const sorted = [...existing].sort((a, b) => a.start - b.start);
  const lastEnd = sorted.length > 0 ? sorted[sorted.length - 1].end : 0;

  const overlapsExisting = (s: number, e: number) =>
    sorted.some((r) => !(e <= r.start || s >= r.end));

  // Search forward from last selection, then wrap around from 0
  let idx = text.indexOf(needle, lastEnd);
  while (idx !== -1) {
    if (!overlapsExisting(idx, idx + needle.length)) {
      return { start: idx, end: idx + needle.length };
    }
    idx = text.indexOf(needle, idx + 1);
  }

  idx = text.indexOf(needle, 0);
  while (idx !== -1 && idx < lastEnd) {
    if (!overlapsExisting(idx, idx + needle.length)) {
      return { start: idx, end: idx + needle.length };
    }
    idx = text.indexOf(needle, idx + 1);
  }
  return null;
}

export function findAllOccurrences(text: string, needle: string, maxCount = 200): MultiCursorRange[] {
  if (!needle) return [];
  const out: MultiCursorRange[] = [];
  let pos = 0;
  while (pos <= text.length - needle.length && out.length < maxCount) {
    const idx = text.indexOf(needle, pos);
    if (idx === -1) break;
    out.push({ start: idx, end: idx + needle.length });
    pos = idx + Math.max(1, needle.length);
  }
  return out;
}

export function normalizeMultiRanges(ranges: MultiCursorRange[]): MultiCursorRange[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: MultiCursorRange[] = [];
  for (const r of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && r.start <= prev.end && (prev.end > prev.start || r.end > r.start || r.start === prev.start)) {
      prev.end = Math.max(prev.end, r.end);
    } else {
      merged.push({ start: r.start, end: r.end });
    }
  }
  return merged;
}

export type MultiEditOp =
  | { kind: 'insert'; text: string }
  | { kind: 'backspace' }
  | { kind: 'delete' }
  | { kind: 'moveLeft' }
  | { kind: 'moveRight' };

export function applyMultiCursorOp(
  text: string,
  ranges: MultiCursorRange[],
  op: MultiEditOp
): { nextText: string; nextRanges: MultiCursorRange[] } {
  const sorted = normalizeMultiRanges(ranges);
  if (sorted.length === 0) return { nextText: text, nextRanges: [] };

  if (op.kind === 'moveLeft') {
    return {
      nextText: text,
      nextRanges: normalizeMultiRanges(
        sorted.map((r) => {
          const p = r.start === r.end ? Math.max(0, r.start - 1) : r.start;
          return { start: p, end: p };
        })
      ),
    };
  }

  if (op.kind === 'moveRight') {
    return {
      nextText: text,
      nextRanges: normalizeMultiRanges(
        sorted.map((r) => {
          const p = r.start === r.end ? Math.min(text.length, r.end + 1) : r.end;
          return { start: p, end: p };
        })
      ),
    };
  }

  // Apply text edits forward with cumulative delta tracking
  let out = '';
  let lastIdx = 0;
  let delta = 0;
  const nextRanges: MultiCursorRange[] = [];

  for (const r of sorted) {
    let delStart = r.start;
    let delEnd = r.end;
    let insertStr = '';

    if (op.kind === 'insert') {
      insertStr = op.text;
    } else if (op.kind === 'backspace') {
      if (delStart === delEnd && delStart > lastIdx) {
        delStart = delStart - 1;
      }
    } else if (op.kind === 'delete') {
      if (delStart === delEnd && delEnd < text.length) {
        delEnd = delEnd + 1;
      }
    }

    delStart = Math.max(lastIdx, delStart);
    delEnd = Math.max(delStart, delEnd);

    out += text.slice(lastIdx, delStart) + insertStr;
    const newCaret = delStart + delta + insertStr.length;
    nextRanges.push({ start: newCaret, end: newCaret });
    delta += insertStr.length - (delEnd - delStart);
    lastIdx = delEnd;
  }

  out += text.slice(lastIdx);
  return { nextText: out, nextRanges: normalizeMultiRanges(nextRanges) };
}
