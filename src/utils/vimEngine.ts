import { VimSubMode } from '../types';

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
  statusMessage?: string;
}

function getLineBounds(text: string, pos: number): { start: number; end: number; lineIdx: number; col: number } {
  const clamped = Math.max(0, Math.min(pos, text.length));
  const start = text.lastIndexOf('\n', clamped - 1) + 1;
  const nextNl = text.indexOf('\n', clamped);
  const end = nextNl === -1 ? text.length : nextNl;
  const lineIdx = text.slice(0, start).split('\n').length - 1;
  return { start, end, lineIdx, col: clamped - start };
}

function moveVertical(text: string, pos: number, delta: number): number {
  const lines = text.split('\n');
  const { lineIdx, col } = getLineBounds(text, pos);
  const targetLine = Math.max(0, Math.min(lines.length - 1, lineIdx + delta));
  let offset = 0;
  for (let i = 0; i < targetLine; i++) {
    offset += lines[i].length + 1;
  }
  const maxCol = Math.max(0, lines[targetLine].length - 1);
  return offset + Math.min(col, maxCol);
}

function isWordChar(ch: string): boolean {
  return /[A-Za-z0-9_]/.test(ch);
}

function nextWordStart(text: string, pos: number): number {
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

function prevWordStart(text: string, pos: number): number {
  let i = Math.max(0, pos - 1);
  while (i > 0 && /\s/.test(text[i])) i--;
  if (i > 0 && isWordChar(text[i])) {
    while (i > 0 && isWordChar(text[i - 1])) i--;
  } else {
    while (i > 0 && !isWordChar(text[i - 1]) && !/\s/.test(text[i - 1])) i--;
  }
  return i;
}

function wordEnd(text: string, pos: number): number {
  let i = Math.min(text.length - 1, pos + 1);
  while (i < text.length && /\s/.test(text[i])) i++;
  if (i < text.length && isWordChar(text[i])) {
    while (i + 1 < text.length && isWordChar(text[i + 1])) i++;
  } else {
    while (i + 1 < text.length && !isWordChar(text[i + 1]) && !/\s/.test(text[i + 1])) i++;
  }
  return Math.min(i, Math.max(0, text.length - 1));
}

function findTextObjectRange(
  text: string,
  cursor: number,
  around: boolean,
  obj: string
): [number, number] | null {
  if (obj === 'w') {
    let start = cursor;
    let end = cursor;
    if (cursor >= text.length) return null;
    if (isWordChar(text[cursor])) {
      while (start > 0 && isWordChar(text[start - 1])) start--;
      while (end < text.length && isWordChar(text[end])) end++;
    } else {
      while (start > 0 && !isWordChar(text[start - 1]) && !/\s/.test(text[start - 1])) start--;
      while (end < text.length && !isWordChar(text[end]) && !/\s/.test(text[end])) end++;
    }
    if (around) {
      while (end < text.length && text[end] === ' ') end++;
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

  const quoteChars = ['"', "'", '`'];
  if (quoteChars.includes(obj)) {
    const { start: lineStart, end: lineEnd } = getLineBounds(text, cursor);
    const line = text.slice(lineStart, lineEnd);
    const localCol = cursor - lineStart;
    let left = line.lastIndexOf(obj, localCol);
    let right = line.indexOf(obj, localCol + (line[localCol] === obj ? 1 : 0));
    if (left === -1 || right === -1 || left === right) {
      const first = line.indexOf(obj);
      const second = first !== -1 ? line.indexOf(obj, first + 1) : -1;
      if (first === -1 || second === -1) return null;
      left = first;
      right = second;
    }
    return around
      ? [lineStart + left, lineStart + right + 1]
      : [lineStart + left + 1, lineStart + right];
  }

  const pairs: Record<string, [string, string]> = {
    '(': ['(', ')'],
    ')': ['(', ')'],
    '[': ['[', ']'],
    ']': ['[', ']'],
    '{': ['{', '}'],
    '}': ['{', '}'],
    '<': ['<', '>'],
    '>': ['<', '>'],
  };
  const pair = pairs[obj];
  if (pair) {
    const [open, close] = pair;
    let depth = 0;
    let left = -1;
    for (let i = cursor; i >= 0; i--) {
      if (text[i] === close && i !== cursor) depth++;
      else if (text[i] === open) {
        if (depth === 0) {
          left = i;
          break;
        }
        depth--;
      }
    }
    if (left === -1) return null;
    depth = 0;
    let right = -1;
    for (let i = left + 1; i < text.length; i++) {
      if (text[i] === open) depth++;
      else if (text[i] === close) {
        if (depth === 0) {
          right = i;
          break;
        }
        depth--;
      }
    }
    if (right === -1) return null;
    return around ? [left, right + 1] : [left + 1, right];
  }

  return null;
}

function getVisualSelection(text: string, subMode: VimSubMode, anchor: number | null, cursor: number): [number, number] {
  if (anchor === null) return [cursor, cursor];
  const low = Math.min(anchor, cursor);
  const high = Math.max(anchor, cursor);
  if (subMode === 'visual_line') {
    const a = getLineBounds(text, low).start;
    const b = getLineBounds(text, high).end;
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

function pushUndo(vim: VimState, text: string, cursor: number): VimState {
  return {
    ...vim,
    undoStack: [...vim.undoStack.slice(-79), { text, cursor }],
    redoStack: [],
  };
}

export function handleVimKey(
  key: string,
  ctrlKey: boolean,
  text: string,
  cursor: number,
  vim: VimState
): VimStepResult {
  const noOp = (nextVim = vim, nextCursor = cursor, handled = false): VimStepResult => {
    const [s, e] =
      nextVim.subMode === 'visual' || nextVim.subMode === 'visual_line'
        ? getVisualSelection(text, nextVim.subMode, nextVim.anchor, nextCursor)
        : [nextCursor, nextCursor];
    return {
      handled,
      text,
      cursor: nextCursor,
      selectionStart: s,
      selectionEnd: e,
      vim: nextVim,
    };
  };

  // Escape always returns to Normal mode
  if (key === 'Escape') {
    const nextCursor = vim.subMode === 'insert' ? Math.max(0, cursor - 1) : cursor;
    return noOp({ ...vim, subMode: 'normal', pending: '', anchor: null, lastHudKey: 'ESC' }, nextCursor, true);
  }

  // Insert mode passes through typing to textarea
  if (vim.subMode === 'insert') {
    return noOp(vim, cursor, false);
  }

  // Ignore pure modifier keys
  if (key === 'Shift' || key === 'Control' || key === 'Alt' || key === 'Meta') {
    return noOp(vim, cursor, false);
  }

  // Ctrl+R Redo in Normal mode
  if (ctrlKey && key.toLowerCase() === 'r') {
    if (vim.redoStack.length === 0) {
      return { ...noOp({ ...vim, lastHudKey: 'Ctrl+R' }, cursor, true), statusMessage: 'Already at newest change' };
    }
    const nextSnap = vim.redoStack[vim.redoStack.length - 1];
    return {
      handled: true,
      text: nextSnap.text,
      cursor: nextSnap.cursor,
      selectionStart: nextSnap.cursor,
      selectionEnd: nextSnap.cursor,
      vim: {
        ...vim,
        undoStack: [...vim.undoStack, { text, cursor }],
        redoStack: vim.redoStack.slice(0, -1),
        lastHudKey: 'Ctrl+R',
      },
      statusMessage: 'Redo',
    };
  }

  if (ctrlKey) return noOp(vim, cursor, false);

  const hud = `${vim.pending}${key}`.slice(-6);

  // Command dock trigger `:`
  if (key === ':' && !vim.pending) {
    return {
      ...noOp({ ...vim, pending: '', lastHudKey: ':' }, cursor, true),
      openCommandDock: true,
    };
  }

  // Search trigger `/`
  if (key === '/' && !vim.pending) {
    return {
      ...noOp({ ...vim, pending: '', lastHudKey: '/' }, cursor, true),
      openSearchPrompt: true,
    };
  }

  // Visual / Visual-Line actions
  if (vim.subMode === 'visual' || vim.subMode === 'visual_line') {
    const [selStart, selEnd] = getVisualSelection(text, vim.subMode, vim.anchor, cursor);

    if (vim.pending === 'i' || vim.pending === 'a') {
      const range = findTextObjectRange(text, cursor, vim.pending === 'a', key);
      if (range) {
        return {
          handled: true,
          text,
          cursor: Math.max(range[0], range[1] - 1),
          selectionStart: range[0],
          selectionEnd: range[1],
          vim: { ...vim, pending: '', anchor: range[0], lastHudKey: hud },
        };
      }
      return noOp({ ...vim, pending: '', lastHudKey: hud }, cursor, true);
    }

    if (key === 'i' || key === 'a') {
      return noOp({ ...vim, pending: key, lastHudKey: hud }, cursor, true);
    }

    if (key === 'd' || key === 'x' || key === 'c') {
      const removed = text.slice(selStart, selEnd);
      const nextText = text.slice(0, selStart) + text.slice(selEnd);
      const nextVim = pushUndo(vim, text, cursor);
      return {
        handled: true,
        text: nextText,
        cursor: selStart,
        selectionStart: selStart,
        selectionEnd: selStart,
        vim: {
          ...nextVim,
          subMode: key === 'c' ? 'insert' : 'normal',
          anchor: null,
          pending: '',
          register: removed,
          registerLinewise: vim.subMode === 'visual_line',
          lastHudKey: hud,
        },
        statusMessage: key === 'c' ? 'Change selection' : `Deleted ${removed.length} chars`,
      };
    }

    if (key === 'y') {
      const yanked = text.slice(selStart, selEnd);
      return {
        handled: true,
        text,
        cursor: selStart,
        selectionStart: selStart,
        selectionEnd: selStart,
        vim: {
          ...vim,
          subMode: 'normal',
          anchor: null,
          pending: '',
          register: yanked,
          registerLinewise: vim.subMode === 'visual_line',
          lastHudKey: hud,
        },
        statusMessage: `Yanked ${yanked.length} chars`,
      };
    }
  }

  // Pending 2/3-key operator sequences in Normal mode (d, c, y, g)
  if (vim.pending) {
    const seq = vim.pending + key;

    if (seq === 'gg') {
      return noOp({ ...vim, pending: '', lastHudKey: 'gg' }, 0, true);
    }

    if (seq === 'dd' || seq === 'yy' || seq === 'cc') {
      const { start, end } = getLineBounds(text, cursor);
      const lineWithNlEnd = end < text.length ? end + 1 : end;
      const lineStart = end === text.length && start > 0 && seq === 'dd' ? start - 1 : start;
      const lineContent = text.slice(start, end) + '\n';

      if (seq === 'yy') {
        return {
          ...noOp({ ...vim, pending: '', register: lineContent, registerLinewise: true, lastHudKey: 'yy' }, cursor, true),
          statusMessage: '1 line yanked',
        };
      }
      const nextVim = pushUndo(vim, text, cursor);
      if (seq === 'cc') {
        const nextText = text.slice(0, start) + text.slice(end);
        return {
          handled: true,
          text: nextText,
          cursor: start,
          selectionStart: start,
          selectionEnd: start,
          vim: { ...nextVim, subMode: 'insert', pending: '', register: lineContent, registerLinewise: true, lastHudKey: 'cc' },
        };
      }
      const nextText = text.slice(0, lineStart) + text.slice(lineWithNlEnd);
      const nextCursor = Math.min(start, Math.max(0, nextText.length - 1));
      return {
        handled: true,
        text: nextText,
        cursor: nextCursor,
        selectionStart: nextCursor,
        selectionEnd: nextCursor,
        vim: { ...nextVim, pending: '', register: lineContent, registerLinewise: true, lastHudKey: 'dd' },
        statusMessage: '1 line deleted',
      };
    }

    // Operator + i/a text object prefix (e.g., ci, di, yi, da, ca)
    if (/^[dcy][ia]$/.test(seq)) {
      return noOp({ ...vim, pending: seq, lastHudKey: seq }, cursor, true);
    }

    // Completed text object (e.g. ci", di(, daw, yip)
    if (/^[dcy][ia].$/.test(seq)) {
      const op = seq[0];
      const around = seq[1] === 'a';
      const obj = seq[2];
      const range = findTextObjectRange(text, cursor, around, obj);
      if (!range) {
        return noOp({ ...vim, pending: '', lastHudKey: seq }, cursor, true);
      }
      const [start, end] = range;
      const slice = text.slice(start, end);
      if (op === 'y') {
        return {
          ...noOp({ ...vim, pending: '', register: slice, registerLinewise: false, lastHudKey: seq }, start, true),
          statusMessage: `Yanked "${slice.slice(0, 24)}"`,
        };
      }
      const nextVim = pushUndo(vim, text, cursor);
      const nextText = text.slice(0, start) + text.slice(end);
      return {
        handled: true,
        text: nextText,
        cursor: start,
        selectionStart: start,
        selectionEnd: start,
        vim: {
          ...nextVim,
          subMode: op === 'c' ? 'insert' : 'normal',
          pending: '',
          register: slice,
          registerLinewise: false,
          lastHudKey: seq,
        },
      };
    }

    // Operator + simple motion (dw, cw, d$, c$, d0)
    if (/^[dcy][wbe$0]$/.test(seq)) {
      const op = seq[0];
      const motion = seq[1];
      let target = cursor;
      if (motion === 'w') target = nextWordStart(text, cursor);
      else if (motion === 'b') target = prevWordStart(text, cursor);
      else if (motion === 'e') target = Math.min(text.length, wordEnd(text, cursor) + 1);
      else if (motion === '$') target = getLineBounds(text, cursor).end;
      else if (motion === '0') target = getLineBounds(text, cursor).start;

      const [start, end] = cursor <= target ? [cursor, target] : [target, cursor];
      const slice = text.slice(start, end);
      if (op === 'y') {
        return {
          ...noOp({ ...vim, pending: '', register: slice, registerLinewise: false, lastHudKey: seq }, start, true),
          statusMessage: `Yanked ${slice.length} chars`,
        };
      }
      const nextVim = pushUndo(vim, text, cursor);
      const nextText = text.slice(0, start) + text.slice(end);
      return {
        handled: true,
        text: nextText,
        cursor: start,
        selectionStart: start,
        selectionEnd: start,
        vim: {
          ...nextVim,
          subMode: op === 'c' ? 'insert' : 'normal',
          pending: '',
          register: slice,
          registerLinewise: false,
          lastHudKey: seq,
        },
      };
    }

    return noOp({ ...vim, pending: '', lastHudKey: seq }, cursor, true);
  }

  // Single-key motions (work in Normal, Visual, Visual-Line)
  const move = (nextPos: number, label = key): VimStepResult =>
    noOp({ ...vim, lastHudKey: label }, Math.max(0, Math.min(nextPos, Math.max(0, text.length))), true);

  switch (key) {
    case 'h':
    case 'ArrowLeft':
      return move(Math.max(getLineBounds(text, cursor).start, cursor - 1), 'h');
    case 'l':
    case 'ArrowRight':
      return move(Math.min(getLineBounds(text, cursor).end, cursor + 1), 'l');
    case 'j':
    case 'ArrowDown':
      return move(moveVertical(text, cursor, 1), 'j');
    case 'k':
    case 'ArrowUp':
      return move(moveVertical(text, cursor, -1), 'k');
    case 'w':
      return move(nextWordStart(text, cursor), 'w');
    case 'b':
      return move(prevWordStart(text, cursor), 'b');
    case 'e':
      return move(wordEnd(text, cursor), 'e');
    case '0':
    case 'Home':
      return move(getLineBounds(text, cursor).start, '0');
    case '^': {
      const { start, end } = getLineBounds(text, cursor);
      let i = start;
      while (i < end && (text[i] === ' ' || text[i] === '\t')) i++;
      return move(i, '^');
    }
    case '$':
    case 'End': {
      const { start, end } = getLineBounds(text, cursor);
      return move(Math.max(start, end - (vim.subMode === 'normal' ? 1 : 0)), '$');
    }
    case 'G':
      return move(Math.max(0, text.length - 1), 'G');
    case 'g':
      return noOp({ ...vim, pending: 'g', lastHudKey: 'g' }, cursor, true);
    case 'n': {
      const match = findNextSearchMatch(text, vim.searchQuery, cursor, false);
      return match !== null
        ? { ...move(match, 'n'), statusMessage: `/${vim.searchQuery}` }
        : { ...noOp({ ...vim, lastHudKey: 'n' }, cursor, true), statusMessage: vim.searchQuery ? 'Pattern not found' : 'No search pattern' };
    }
    case 'N': {
      const match = findNextSearchMatch(text, vim.searchQuery, cursor, true);
      return match !== null
        ? { ...move(match, 'N'), statusMessage: `?${vim.searchQuery}` }
        : { ...noOp({ ...vim, lastHudKey: 'N' }, cursor, true), statusMessage: vim.searchQuery ? 'Pattern not found' : 'No search pattern' };
    }
    case 'v':
      if (vim.subMode === 'visual') {
        return noOp({ ...vim, subMode: 'normal', anchor: null, lastHudKey: 'v' }, cursor, true);
      }
      return noOp({ ...vim, subMode: 'visual', anchor: cursor, lastHudKey: 'v' }, cursor, true);
    case 'V':
      if (vim.subMode === 'visual_line') {
        return noOp({ ...vim, subMode: 'normal', anchor: null, lastHudKey: 'V' }, cursor, true);
      }
      return noOp({ ...vim, subMode: 'visual_line', anchor: cursor, lastHudKey: 'V' }, cursor, true);
  }

  // Normal-only commands
  if (vim.subMode === 'normal') {
    switch (key) {
      case 'i':
        return noOp({ ...vim, subMode: 'insert', lastHudKey: 'i' }, cursor, true);
      case 'a': {
        const { end } = getLineBounds(text, cursor);
        return noOp({ ...vim, subMode: 'insert', lastHudKey: 'a' }, Math.min(end, cursor + 1), true);
      }
      case 'I': {
        const { start, end } = getLineBounds(text, cursor);
        let i = start;
        while (i < end && (text[i] === ' ' || text[i] === '\t')) i++;
        return noOp({ ...vim, subMode: 'insert', lastHudKey: 'I' }, i, true);
      }
      case 'A': {
        const { end } = getLineBounds(text, cursor);
        return noOp({ ...vim, subMode: 'insert', lastHudKey: 'A' }, end, true);
      }
      case 'o': {
        const { end } = getLineBounds(text, cursor);
        const nextVim = pushUndo(vim, text, cursor);
        const nextText = text.slice(0, end) + '\n' + text.slice(end);
        return {
          handled: true,
          text: nextText,
          cursor: end + 1,
          selectionStart: end + 1,
          selectionEnd: end + 1,
          vim: { ...nextVim, subMode: 'insert', lastHudKey: 'o' },
        };
      }
      case 'O': {
        const { start } = getLineBounds(text, cursor);
        const nextVim = pushUndo(vim, text, cursor);
        const nextText = text.slice(0, start) + '\n' + text.slice(start);
        return {
          handled: true,
          text: nextText,
          cursor: start,
          selectionStart: start,
          selectionEnd: start,
          vim: { ...nextVim, subMode: 'insert', lastHudKey: 'O' },
        };
      }
      case 'x': {
        if (cursor >= text.length || text[cursor] === '\n') {
          return noOp({ ...vim, lastHudKey: 'x' }, cursor, true);
        }
        const nextVim = pushUndo(vim, text, cursor);
        const removed = text[cursor];
        const nextText = text.slice(0, cursor) + text.slice(cursor + 1);
        return {
          handled: true,
          text: nextText,
          cursor: Math.min(cursor, Math.max(0, nextText.length - 1)),
          selectionStart: cursor,
          selectionEnd: cursor,
          vim: { ...nextVim, register: removed, registerLinewise: false, lastHudKey: 'x' },
        };
      }
      case 'd':
      case 'c':
      case 'y':
        return noOp({ ...vim, pending: key, lastHudKey: key }, cursor, true);
      case 'p':
      case 'P': {
        if (!vim.register) return noOp({ ...vim, lastHudKey: key }, cursor, true);
        const nextVim = pushUndo(vim, text, cursor);
        if (vim.registerLinewise) {
          const { start, end } = getLineBounds(text, cursor);
          const clean = vim.register.endsWith('\n') ? vim.register.slice(0, -1) : vim.register;
          if (key === 'p') {
            const nextText = text.slice(0, end) + '\n' + clean + text.slice(end);
            return {
              handled: true,
              text: nextText,
              cursor: end + 1,
              selectionStart: end + 1,
              selectionEnd: end + 1,
              vim: { ...nextVim, lastHudKey: 'p' },
            };
          } else {
            const nextText = text.slice(0, start) + clean + '\n' + text.slice(start);
            return {
              handled: true,
              text: nextText,
              cursor: start,
              selectionStart: start,
              selectionEnd: start,
              vim: { ...nextVim, lastHudKey: 'P' },
            };
          }
        }
        const insertAt = key === 'p' ? Math.min(text.length, cursor + 1) : cursor;
        const nextText = text.slice(0, insertAt) + vim.register + text.slice(insertAt);
        const nextCursor = insertAt + Math.max(0, vim.register.length - 1);
        return {
          handled: true,
          text: nextText,
          cursor: nextCursor,
          selectionStart: nextCursor,
          selectionEnd: nextCursor,
          vim: { ...nextVim, lastHudKey: key },
        };
      }
      case 'u': {
        if (vim.undoStack.length === 0) {
          return { ...noOp({ ...vim, lastHudKey: 'u' }, cursor, true), statusMessage: 'Already at oldest change' };
        }
        const prev = vim.undoStack[vim.undoStack.length - 1];
        return {
          handled: true,
          text: prev.text,
          cursor: prev.cursor,
          selectionStart: prev.cursor,
          selectionEnd: prev.cursor,
          vim: {
            ...vim,
            undoStack: vim.undoStack.slice(0, -1),
            redoStack: [...vim.redoStack, { text, cursor }],
            lastHudKey: 'u',
          },
          statusMessage: 'Undo',
        };
      }
    }
  }

  return noOp({ ...vim, lastHudKey: hud }, cursor, true);
}
