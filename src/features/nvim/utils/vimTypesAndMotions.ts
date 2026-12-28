/**
 * @file src/features/nvim/utils/vimTypesAndMotions.ts
 * @description Vim state types, text-object finders, word/vertical motions, visual ranges, search, and undo stack.
 * @structure feature: nvim / utils / css
 * @calledBy src/features/nvim/utils/vimEngine.ts
 */
import { VimSubMode } from '../../../types';
import { createInitialMarkMacroState } from '../vimMarksAndMacros';

export interface VimSnapshot {
  text: string;
  cursor: number;
}

export interface VimState {
  subMode: VimSubMode;
  pending: string;
  register: string;
  registerLinewise: boolean;
  anchor: number | null;
  undoStack: VimSnapshot[];
  redoStack: VimSnapshot[];
  searchQuery: string;
  lastHudKey: string;
  desiredCol?: number | null;
  lastFind?: { motion: 'f' | 'F' | 't' | 'T'; char: string } | null;
  marks?: Record<string, number>;
  lastJumpCursor?: number | null;
  recordingMacro?: string | null;
  macros?: Record<string, string[]>;
  lastMacroReg?: string | null;
}

export function createInitialVimState(): VimState {
  return {
    subMode: 'normal',
    pending: '',
    register: '',
    registerLinewise: false,
    anchor: null,
    undoStack: [],
    redoStack: [],
    searchQuery: '',
    lastHudKey: '',
    desiredCol: null,
    lastFind: null,
    ...createInitialMarkMacroState(),
  };
}

export interface VimStepResult {
  handled: boolean;
  text: string;
  cursor: number;
  selectionStart: number;
  selectionEnd: number;
  vim: VimState;
  openCommandDock?: boolean;
  openSearchPrompt?: boolean;
  jumpWikilinkUnderCursor?: boolean;
  previewWikilinkUnderCursor?: boolean;
  dispatchCommand?: string;
  foldAction?: 'toggle' | 'close' | 'open' | 'closeAll' | 'openAll';
  statusMessage?: string;
}

/** O(line length) line span helper — skips counting lineIdx from offset 0. */
export function getLineSpan(text: string, pos: number): { start: number; end: number; col: number } {
  const clamped = Math.max(0, Math.min(pos, text.length));
  const start = clamped === 0 ? 0 : text.lastIndexOf('\n', clamped - 1) + 1;
  const nextNl = text.indexOf('\n', clamped);
  const end = nextNl === -1 ? text.length : nextNl;
  return { start, end, col: clamped - start };
}

export function getLineBounds(text: string, pos: number): { start: number; end: number; lineIdx: number; col: number } {
  const { start, end, col } = getLineSpan(text, pos);
  let lineIdx = 0;
  for (let i = 0; i < start; i++) {
    if (text.charCodeAt(i) === 10) lineIdx++;
  }
  return { start, end, lineIdx, col };
}

export function moveVertical(
  text: string,
  pos: number,
  delta: number,
  preferredCol?: number | null
): number {
  const { start, end, col } = getLineSpan(text, pos);
  const wantCol = typeof preferredCol === 'number' ? preferredCol : col;

  let curStart = start;
  let curEnd = end;

  if (delta > 0) {
    for (let step = 0; step < delta; step++) {
      if (curEnd >= text.length) break;
      const nextStart = curEnd + 1;
      const nextNl = text.indexOf('\n', nextStart);
      curStart = nextStart;
      curEnd = nextNl === -1 ? text.length : nextNl;
    }
  } else if (delta < 0) {
    for (let step = 0; step < -delta; step++) {
      if (curStart <= 0) break;
      const prevEnd = curStart - 1;
      const prevNl = prevEnd === 0 ? -1 : text.lastIndexOf('\n', prevEnd - 1);
      curStart = prevNl + 1;
      curEnd = prevEnd;
    }
  }

  const lineLen = curEnd - curStart;
  const maxCol = Math.max(0, lineLen - 1);
  return curStart + Math.min(wantCol, maxCol);
}

export function isWordChar(ch: string): boolean {
  return /[A-Za-z0-9_]/.test(ch);
}

export function nextWordStart(text: string, pos: number): number {
  let i = pos;
  const n = text.length;
  if (i >= n) return n;
  if (isWordChar(text[i])) {
    while (i < n && isWordChar(text[i])) i++;
  } else if (!/\s/.test(text[i])) {
    while (i < n && !isWordChar(text[i]) && !/\s/.test(text[i])) i++;
  }
  while (i < n && /\s/.test(text[i])) i++;
  return Math.min(i, Math.max(0, n - 1));
}

export function prevWordStart(text: string, pos: number): number {
  let i = Math.max(0, pos - 1);
  while (i > 0 && /\s/.test(text[i])) i--;
  if (i > 0 && isWordChar(text[i])) {
    while (i > 0 && isWordChar(text[i - 1])) i--;
  } else {
    while (i > 0 && !isWordChar(text[i - 1]) && !/\s/.test(text[i - 1])) i--;
  }
  return i;
}

export function wordEnd(text: string, pos: number): number {
  let i = Math.min(text.length - 1, pos + 1);
  while (i < text.length && /\s/.test(text[i])) i++;
  if (i < text.length && isWordChar(text[i])) {
    while (i + 1 < text.length && isWordChar(text[i + 1])) i++;
  } else {
    while (i + 1 < text.length && !isWordChar(text[i + 1]) && !/\s/.test(text[i + 1])) i++;
  }
  return Math.min(i, Math.max(0, text.length - 1));
}

/** Whitespace-delimited WORD motions (`W`, `B`, `E`). */
export function nextBigWordStart(text: string, pos: number): number {
  let i = pos;
  const n = text.length;
  if (i >= n) return n;
  while (i < n && !/\s/.test(text[i])) i++;
  while (i < n && /\s/.test(text[i])) i++;
  return Math.min(i, Math.max(0, n - 1));
}

export function prevBigWordStart(text: string, pos: number): number {
  let i = Math.max(0, pos - 1);
  while (i > 0 && /\s/.test(text[i])) i--;
  while (i > 0 && !/\s/.test(text[i - 1])) i--;
  return i;
}

export function bigWordEnd(text: string, pos: number): number {
  let i = Math.min(text.length - 1, pos + 1);
  while (i < text.length && /\s/.test(text[i])) i++;
  while (i + 1 < text.length && !/\s/.test(text[i + 1])) i++;
  return Math.min(i, Math.max(0, text.length - 1));
}

export function findMatchingBracket(text: string, cursor: number): number | null {
  const pairMap: Record<string, { match: string; dir: 1 | -1 }> = {
    '(': { match: ')', dir: 1 },
    '[': { match: ']', dir: 1 },
    '{': { match: '}', dir: 1 },
    ')': { match: '(', dir: -1 },
    ']': { match: '[', dir: -1 },
    '}': { match: '{', dir: -1 },
  };
  let startPos = cursor;
  if (!pairMap[text[startPos]]) {
    // Neovim `%` searches forward on the current line for the next bracket if not standing on one
    const { end } = getLineSpan(text, cursor);
    let found = -1;
    for (let i = cursor + 1; i < end; i++) {
      if (pairMap[text[i]]) {
        found = i;
        break;
      }
    }
    if (found === -1) return null;
    startPos = found;
  }
  const ch = text[startPos];
  const { match, dir } = pairMap[ch];
  let depth = 0;
  for (let i = startPos; i >= 0 && i < text.length; i += dir) {
    if (text[i] === ch) depth++;
    else if (text[i] === match) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return null;
}

export function getLineOffset(text: string, targetLineIdx: number): number {
  if (targetLineIdx <= 0) return 0;
  let offset = 0;
  let line = 0;
  while (line < targetLineIdx) {
    const nl = text.indexOf('\n', offset);
    if (nl === -1) return offset;
    offset = nl + 1;
    line++;
  }
  return offset;
}

export function findTextObjectRange(text: string, cursor: number, around: boolean, obj: string): [number, number] | null {
  if (obj === 'w') {
    let start = cursor;
    let end = cursor;
    if (cursor >= text.length) return null;
    const ch = text[cursor];
    if (ch === '\n') {
      return [cursor, cursor + 1];
    }
    if (isWordChar(ch)) {
      while (start > 0 && isWordChar(text[start - 1])) start--;
      while (end < text.length && isWordChar(text[end])) end++;
    } else if (/[ \t]/.test(ch)) {
      while (start > 0 && /[ \t]/.test(text[start - 1])) start--;
      while (end < text.length && /[ \t]/.test(text[end])) end++;
    } else {
      while (start > 0 && !isWordChar(text[start - 1]) && !/\s/.test(text[start - 1])) start--;
      while (end < text.length && !isWordChar(text[end]) && !/\s/.test(text[end])) end++;
    }
    if (around) {
      if (isWordChar(ch) || !/\s/.test(ch)) {
        const after = end;
        while (end < text.length && /[ \t]/.test(text[end])) end++;
        if (end === after) {
          while (start > 0 && /[ \t]/.test(text[start - 1])) start--;
        }
      }
    }
    return [start, end];
  }

  if (obj === 'p') {
    let start = cursor;
    let end = cursor;
    while (start > 0 && !(text[start - 1] === '\n' && text[start - 2] === '\n')) start--;
    while (end < text.length && !(text[end] === '\n' && text[end + 1] === '\n')) end++;
    if (around && end < text.length) end = Math.min(text.length, end + 1);
    return [start, end];
  }

  if (['"', "'", '`'].includes(obj)) {
    const { start: lineStart, end: lineEnd } = getLineSpan(text, cursor);
    const line = text.slice(lineStart, lineEnd);
    const localCol = cursor - lineStart;
    const isEscaped = (idx: number) => {
      let slashes = 0;
      for (let k = idx - 1; k >= 0 && line[k] === '\\'; k--) slashes++;
      return slashes % 2 === 1;
    };
    const quotePositions: number[] = [];
    for (let i = 0; i < line.length; i++) {
      if (line[i] === obj && !isEscaped(i)) quotePositions.push(i);
    }
    if (quotePositions.length < 2) return null;
    let left = -1;
    let right = -1;
    for (let p = 0; p + 1 < quotePositions.length; p += 2) {
      const a = quotePositions[p];
      const b = quotePositions[p + 1];
      if (localCol >= a && localCol <= b) {
        left = a;
        right = b;
        break;
      }
      if (a > localCol) {
        left = a;
        right = b;
        break;
      }
    }
    if (left === -1 || right === -1) {
      // Fallback to nearest enclosing/first pair
      for (let p = 0; p + 1 < quotePositions.length; p++) {
        if (quotePositions[p] <= localCol && quotePositions[p + 1] >= localCol) {
          left = quotePositions[p];
          right = quotePositions[p + 1];
          break;
        }
      }
      if (left === -1) {
        left = quotePositions[0];
        right = quotePositions[1];
      }
    }
    return around ? [lineStart + left, lineStart + right + 1] : [lineStart + left + 1, lineStart + right];
  }

  const pairs: Record<string, [string, string]> = {
    '(': ['(', ')'], ')': ['(', ')'],
    '[': ['[', ']'], ']': ['[', ']'],
    '{': ['{', '}'], '}': ['{', '}'],
    '<': ['<', '>'], '>': ['<', '>'],
  };
  const pair = pairs[obj];
  if (pair) {
    const [open, close] = pair;
    let depth = 0;
    let left = -1;
    for (let i = cursor; i >= 0; i--) {
      if (text[i] === close && i !== cursor) depth++;
      else if (text[i] === open) {
        if (depth === 0) { left = i; break; }
        depth--;
      }
    }
    if (left === -1) return null;
    depth = 0;
    let right = -1;
    for (let i = left + 1; i < text.length; i++) {
      if (text[i] === open) depth++;
      else if (text[i] === close) {
        if (depth === 0) { right = i; break; }
        depth--;
      }
    }
    if (right === -1) return null;
    return around ? [left, right + 1] : [left + 1, right];
  }
  return null;
}

export function getVisualSelection(text: string, subMode: VimSubMode, anchor: number | null, cursor: number): [number, number] {
  if (anchor === null) return [cursor, cursor];
  const low = Math.min(anchor, cursor);
  const high = Math.max(anchor, cursor);
  if (subMode === 'visual_line') {
    const a = getLineSpan(text, low).start;
    const b = getLineSpan(text, high).end;
    return [a, Math.min(text.length, b + (b < text.length ? 1 : 0))];
  }
  return [low, Math.min(text.length, high + 1)];
}

export function findNextSearchMatch(text: string, query: string, from: number, backwards = false): number | null {
  if (!query) return null;
  const lower = text.toLowerCase();
  const q = query.toLowerCase();
  if (!backwards) {
    const idx = lower.indexOf(q, Math.min(text.length, from + 1));
    if (idx !== -1) return idx;
    const wrap = lower.indexOf(q, 0);
    return wrap !== -1 ? wrap : null;
  } else {
    const idx = lower.lastIndexOf(q, Math.max(0, from - 1));
    if (idx !== -1) return idx;
    const wrap = lower.lastIndexOf(q);
    return wrap !== -1 ? wrap : null;
  }
}

export function pushUndo(vim: VimState, text: string, cursor: number): VimState {
  return {
    ...vim,
    undoStack: [...vim.undoStack.slice(-79), { text, cursor }],
    redoStack: [],
  };
}
