import { CustomKeymap, VimSubMode } from '../types';
import {
  createInitialMarkMacroState,
  firstNonBlankOnLine,
  isLowerAlphaRegister,
} from '../features/nvim/vimMarksAndMacros';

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
  for (let i = 0; i < targetLine; i++) offset += lines[i].length + 1;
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

function findTextObjectRange(text: string, cursor: number, around: boolean, obj: string): [number, number] | null {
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
  vim: VimState,
  customKeymaps: CustomKeymap[] = [],
  leaderKey = ' '
): VimStepResult {
  const noOp = (nextVim = vim, nextCursor = cursor, handled = false): VimStepResult => {
    const [s, e] =
      nextVim.subMode === 'visual' || nextVim.subMode === 'visual_line'
        ? getVisualSelection(text, nextVim.subMode, nextVim.anchor, nextCursor)
        : [nextCursor, nextCursor];
    return { handled, text, cursor: nextCursor, selectionStart: s, selectionEnd: e, vim: nextVim };
  };

  if (key === 'Escape') {
    const nextCursor =
      vim.subMode === 'insert'
        ? Math.max(getLineBounds(text, cursor).start, cursor - 1)
        : cursor;
    return noOp({ ...vim, subMode: 'normal', pending: '', anchor: null, lastHudKey: 'ESC' }, nextCursor, true);
  }

  if (vim.subMode === 'insert') return noOp(vim, cursor, false);
  if (key === 'Shift' || key === 'Control' || key === 'Alt' || key === 'Meta') return noOp(vim, cursor, false);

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

  // Check Lua custom keymaps for both Normal ('n') and Visual ('v') modes (supporting <leader> prefix!)
  if ((vim.subMode === 'normal' || vim.subMode === 'visual' || vim.subMode === 'visual_line') && customKeymaps.length > 0) {
    const activeMode: 'n' | 'v' = vim.subMode === 'normal' ? 'n' : 'v';
    const token = key === leaderKey ? '<leader>' : key;
    const candidate = `${vim.pending}${token}`;
    const modeMaps = customKeymaps.filter((k) => k.mode === activeMode);
    const exactMap = modeMaps.find((k) => k.lhs === candidate);
    if (exactMap) {
      return {
        ...noOp({ ...vim, pending: '', lastHudKey: candidate }, cursor, true),
        dispatchCommand: exactMap.rhs,
        statusMessage: exactMap.desc || exactMap.rhs,
      };
    }
    const prefixMatch = modeMaps.some((k) => k.lhs.startsWith(candidate) && k.lhs.length > candidate.length);
    if (prefixMatch) {
      return noOp({ ...vim, pending: candidate, lastHudKey: candidate }, cursor, true);
    }
  }

  const hud = `${vim.pending}${key}`.slice(-8);

  if (key === ':' && !vim.pending) {
    return { ...noOp({ ...vim, pending: '', lastHudKey: ':' }, cursor, true), openCommandDock: true };
  }
  if (key === '/' && !vim.pending) {
    return { ...noOp({ ...vim, pending: '', lastHudKey: '/' }, cursor, true), openSearchPrompt: true };
  }

  // K in Normal mode -> hover preview for wikilink under cursor!
  if (vim.subMode === 'normal' && key === 'K' && !vim.pending) {
    return {
      ...noOp({ ...vim, pending: '', lastHudKey: 'K' }, cursor, true),
      previewWikilinkUnderCursor: true,
    };
  }

  // Neovim Marks (m<a-z>, '<a-z>, `<a-z>, '') & Macros (q<a-z>, @<a-z>, @@) in Normal mode
  if (vim.subMode === 'normal') {
    if (vim.pending === 'm') {
      if (isLowerAlphaRegister(key)) {
        const nextMarks = { ...(vim.marks ?? {}), [key]: cursor };
        return {
          ...noOp({ ...vim, pending: '', marks: nextMarks, lastHudKey: `m${key}` }, cursor, true),
          statusMessage: `Mark '${key}' set`,
        };
      }
      return noOp({ ...vim, pending: '', lastHudKey: hud }, cursor, true);
    }
    if (vim.pending === "'" || vim.pending === '`') {
      if (key === vim.pending && typeof vim.lastJumpCursor === 'number') {
        const target =
          vim.pending === "'"
            ? firstNonBlankOnLine(text, vim.lastJumpCursor)
            : Math.max(0, Math.min(vim.lastJumpCursor, Math.max(0, text.length - 1)));
        return {
          ...noOp({ ...vim, pending: '', lastJumpCursor: cursor, lastHudKey: `${vim.pending}${key}` }, target, true),
          statusMessage: 'Jumped to previous position',
        };
      }
      const markPos = vim.marks?.[key];
      if (typeof markPos === 'number') {
        const target =
          vim.pending === "'"
            ? firstNonBlankOnLine(text, markPos)
            : Math.max(0, Math.min(markPos, Math.max(0, text.length - 1)));
        return {
          ...noOp({ ...vim, pending: '', lastJumpCursor: cursor, lastHudKey: `${vim.pending}${key}` }, target, true),
          statusMessage: `Jumped to mark '${key}'`,
        };
      }
      return {
        ...noOp({ ...vim, pending: '', lastHudKey: hud }, cursor, true),
        statusMessage: `Mark '${key}' not set`,
      };
    }
    if (vim.pending === 'q') {
      if (isLowerAlphaRegister(key)) {
        const nextMacros = { ...(vim.macros ?? {}), [key]: [] };
        return {
          ...noOp({ ...vim, pending: '', recordingMacro: key, macros: nextMacros, lastHudKey: `rec @${key}` }, cursor, true),
          statusMessage: `Recording macro @${key}`,
        };
      }
      return noOp({ ...vim, pending: '', lastHudKey: hud }, cursor, true);
    }
    if (vim.pending === '@') {
      const reg = key === '@' ? vim.lastMacroReg : key;
      const seq = reg ? vim.macros?.[reg] : undefined;
      if (!reg || !seq || seq.length === 0) {
        return {
          ...noOp({ ...vim, pending: '', lastHudKey: hud }, cursor, true),
          statusMessage: reg ? `Macro @${reg} is empty` : 'No previous macro',
        };
      }
      let curText = text;
      let curPos = cursor;
      let curVim: VimState = { ...vim, pending: '', lastMacroReg: reg, recordingMacro: null };
      for (const stepKey of seq.slice(0, 64)) {
        const step = handleVimKey(stepKey, false, curText, curPos, curVim, customKeymaps, leaderKey);
        curText = step.text;
        curPos = step.cursor;
        curVim = step.vim;
      }
      return {
        handled: true,
        text: curText,
        cursor: curPos,
        selectionStart: curPos,
        selectionEnd: curPos,
        vim: { ...curVim, lastHudKey: `@${reg}` },
        statusMessage: `Replayed macro @${reg}`,
      };
    }
    if (!vim.pending) {
      if (key === 'm' || key === "'" || key === '`' || key === '@') {
        return noOp({ ...vim, pending: key, lastHudKey: key }, cursor, true);
      }
      if (key === 'q') {
        if (vim.recordingMacro) {
          const doneReg = vim.recordingMacro;
          return {
            ...noOp({ ...vim, pending: '', recordingMacro: null, lastMacroReg: doneReg, lastHudKey: `saved @${doneReg}` }, cursor, true),
            statusMessage: `Recorded macro @${doneReg}`,
          };
        }
        return noOp({ ...vim, pending: 'q', lastHudKey: 'q' }, cursor, true);
      }
    }
    // Capture keystrokes while recording a macro (excluding q stop)
    if (vim.recordingMacro && key.length === 1 && key !== 'q') {
      const reg = vim.recordingMacro;
      const nextMacros = {
        ...(vim.macros ?? {}),
        [reg]: [...(vim.macros?.[reg] ?? []), key],
      };
      vim = { ...vim, macros: nextMacros };
    }
  }

  // Visual / Visual-Line operations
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
    if (key === 'i' || key === 'a') return noOp({ ...vim, pending: key, lastHudKey: hud }, cursor, true);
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
        vim: { ...vim, subMode: 'normal', anchor: null, pending: '', register: yanked, registerLinewise: vim.subMode === 'visual_line', lastHudKey: hud },
        statusMessage: `Yanked ${yanked.length} chars`,
      };
    }
  }

  // Pending sequences
  if (vim.pending) {
    const seq = vim.pending + key;

    if (seq === 'gg') return noOp({ ...vim, pending: '', lastHudKey: 'gg' }, 0, true);
    if (seq === 'gd' || seq === 'gf') {
      return {
        ...noOp({ ...vim, pending: '', lastHudKey: seq }, cursor, true),
        jumpWikilinkUnderCursor: true,
      };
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

    if (/^[dcy][ia]$/.test(seq)) return noOp({ ...vim, pending: seq, lastHudKey: seq }, cursor, true);

    if (/^[dcy][ia].$/.test(seq)) {
      const op = seq[0];
      const range = findTextObjectRange(text, cursor, seq[1] === 'a', seq[2]);
      if (!range) return noOp({ ...vim, pending: '', lastHudKey: seq }, cursor, true);
      const [start, end] = range;
      const slice = text.slice(start, end);
      if (op === 'y') {
        return {
          ...noOp({ ...vim, pending: '', register: slice, registerLinewise: false, lastHudKey: seq }, start, true),
          statusMessage: `Yanked "${slice.slice(0, 24)}"`,
        };
      }
      const nextVim = pushUndo(vim, text, cursor);
      return {
        handled: true,
        text: text.slice(0, start) + text.slice(end),
        cursor: start,
        selectionStart: start,
        selectionEnd: start,
        vim: { ...nextVim, subMode: op === 'c' ? 'insert' : 'normal', pending: '', register: slice, registerLinewise: false, lastHudKey: seq },
      };
    }

    if (/^[dcy][wbe$0^]$/.test(seq)) {
      const op = seq[0];
      const m = seq[1];
      let target = cursor;
      if (m === 'w') {
        // Neovim exact rule: `cw` on a word stops at word end (does not consume trailing space)
        if (op === 'c' && cursor < text.length && isWordChar(text[cursor])) {
          let end = cursor;
          while (end < text.length && isWordChar(text[end])) end++;
          target = end;
        } else {
          target = nextWordStart(text, cursor);
        }
      } else if (m === 'b') target = prevWordStart(text, cursor);
      else if (m === 'e') target = Math.min(text.length, wordEnd(text, cursor) + 1);
      else if (m === '$') target = getLineBounds(text, cursor).end;
      else if (m === '0') target = getLineBounds(text, cursor).start;
      else if (m === '^') {
        const { start: ls, end: le } = getLineBounds(text, cursor);
        let i = ls;
        while (i < le && (text[i] === ' ' || text[i] === '\t')) i++;
        target = i;
      }
      const [start, end] = cursor <= target ? [cursor, target] : [target, cursor];
      const slice = text.slice(start, end);
      if (op === 'y') {
        return {
          ...noOp({ ...vim, pending: '', register: slice, registerLinewise: false, lastHudKey: seq }, start, true),
          statusMessage: `Yanked ${slice.length} chars`,
        };
      }
      const nextVim = pushUndo(vim, text, cursor);
      return {
        handled: true,
        text: text.slice(0, start) + text.slice(end),
        cursor: start,
        selectionStart: start,
        selectionEnd: start,
        vim: { ...nextVim, subMode: op === 'c' ? 'insert' : 'normal', pending: '', register: slice, registerLinewise: false, lastHudKey: seq },
      };
    }

    return noOp({ ...vim, pending: '', lastHudKey: seq }, cursor, true);
  }

  const move = (nextPos: number, label = key): VimStepResult =>
    noOp({ ...vim, lastHudKey: label }, Math.max(0, Math.min(nextPos, Math.max(0, text.length))), true);

  switch (key) {
    case 'h': case 'ArrowLeft': return move(Math.max(getLineBounds(text, cursor).start, cursor - 1), 'h');
    case 'l': case 'ArrowRight': {
      const { start, end } = getLineBounds(text, cursor);
      const maxPos = vim.subMode === 'normal' ? Math.max(start, end - 1) : end;
      return move(Math.min(maxPos, cursor + 1), 'l');
    }
    case '%': {
      const pairMap: Record<string, { match: string; dir: 1 | -1 }> = {
        '(': { match: ')', dir: 1 },
        '[': { match: ']', dir: 1 },
        '{': { match: '}', dir: 1 },
        ')': { match: '(', dir: -1 },
        ']': { match: '[', dir: -1 },
        '}': { match: '{', dir: -1 },
      };
      const ch = text[cursor];
      if (!pairMap[ch]) return noOp({ ...vim, lastHudKey: '%' }, cursor, true);
      const { match, dir } = pairMap[ch];
      let depth = 0;
      for (let i = cursor; i >= 0 && i < text.length; i += dir) {
        if (text[i] === ch) depth++;
        else if (text[i] === match) {
          depth--;
          if (depth === 0) return move(i, '%');
        }
      }
      return noOp({ ...vim, lastHudKey: '%' }, cursor, true);
    }
    case 'j': case 'ArrowDown': return move(moveVertical(text, cursor, 1), 'j');
    case 'k': case 'ArrowUp': return move(moveVertical(text, cursor, -1), 'k');
    case 'w': return move(nextWordStart(text, cursor), 'w');
    case 'b': return move(prevWordStart(text, cursor), 'b');
    case 'e': return move(wordEnd(text, cursor), 'e');
    case '0': case 'Home': return move(getLineBounds(text, cursor).start, '0');
    case '^': {
      const { start, end } = getLineBounds(text, cursor);
      let i = start;
      while (i < end && (text[i] === ' ' || text[i] === '\t')) i++;
      return move(i, '^');
    }
    case '$': case 'End': {
      const { start, end } = getLineBounds(text, cursor);
      return move(Math.max(start, end - (vim.subMode === 'normal' ? 1 : 0)), '$');
    }
    case 'G': return move(Math.max(0, text.length - 1), 'G');
    case 'g': return noOp({ ...vim, pending: 'g', lastHudKey: 'g' }, cursor, true);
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
      return noOp(
        {
          ...vim,
          subMode: vim.subMode === 'visual' ? 'normal' : 'visual',
          anchor: vim.subMode === 'visual' ? null : (vim.anchor ?? cursor),
          lastHudKey: 'v',
        },
        cursor,
        true
      );
    case 'V':
      return noOp(
        {
          ...vim,
          subMode: vim.subMode === 'visual_line' ? 'normal' : 'visual_line',
          anchor: vim.subMode === 'visual_line' ? null : (vim.anchor ?? cursor),
          lastHudKey: 'V',
        },
        cursor,
        true
      );
    case 'o':
      if ((vim.subMode === 'visual' || vim.subMode === 'visual_line') && vim.anchor !== null) {
        return noOp({ ...vim, anchor: cursor, lastHudKey: 'o' }, vim.anchor, true);
      }
      break;
  }

  if (vim.subMode === 'normal') {
    switch (key) {
      case 'i': return noOp({ ...vim, subMode: 'insert', lastHudKey: 'i' }, cursor, true);
      case 'a': return noOp({ ...vim, subMode: 'insert', lastHudKey: 'a' }, Math.min(getLineBounds(text, cursor).end, cursor + 1), true);
      case 'I': {
        const { start, end } = getLineBounds(text, cursor);
        let i = start;
        while (i < end && (text[i] === ' ' || text[i] === '\t')) i++;
        return noOp({ ...vim, subMode: 'insert', lastHudKey: 'I' }, i, true);
      }
      case 'A': return noOp({ ...vim, subMode: 'insert', lastHudKey: 'A' }, getLineBounds(text, cursor).end, true);
      case 'o': {
        const { end } = getLineBounds(text, cursor);
        const nextVim = pushUndo(vim, text, cursor);
        return {
          handled: true,
          text: text.slice(0, end) + '\n' + text.slice(end),
          cursor: end + 1,
          selectionStart: end + 1,
          selectionEnd: end + 1,
          vim: { ...nextVim, subMode: 'insert', lastHudKey: 'o' },
        };
      }
      case 'O': {
        const { start } = getLineBounds(text, cursor);
        const nextVim = pushUndo(vim, text, cursor);
        return {
          handled: true,
          text: text.slice(0, start) + '\n' + text.slice(start),
          cursor: start,
          selectionStart: start,
          selectionEnd: start,
          vim: { ...nextVim, subMode: 'insert', lastHudKey: 'O' },
        };
      }
      case 'x': {
        if (cursor >= text.length || text[cursor] === '\n') return noOp({ ...vim, lastHudKey: 'x' }, cursor, true);
        const nextVim = pushUndo(vim, text, cursor);
        const nextText = text.slice(0, cursor) + text.slice(cursor + 1);
        return {
          handled: true,
          text: nextText,
          cursor: Math.min(cursor, Math.max(0, nextText.length - 1)),
          selectionStart: cursor,
          selectionEnd: cursor,
          vim: { ...nextVim, register: text[cursor], registerLinewise: false, lastHudKey: 'x' },
        };
      }
      case 'd': case 'c': case 'y':
        return noOp({ ...vim, pending: key, lastHudKey: key }, cursor, true);
      case 'D': {
        const { end } = getLineBounds(text, cursor);
        const slice = text.slice(cursor, end);
        const nextVim = pushUndo(vim, text, cursor);
        const nextText = text.slice(0, cursor) + text.slice(end);
        const nextCursor = Math.max(getLineBounds(nextText, cursor).start, cursor - (cursor === end ? 0 : 1));
        return {
          handled: true,
          text: nextText,
          cursor: nextCursor,
          selectionStart: nextCursor,
          selectionEnd: nextCursor,
          vim: { ...nextVim, register: slice, registerLinewise: false, lastHudKey: 'D' },
        };
      }
      case 'C': {
        const { end } = getLineBounds(text, cursor);
        const slice = text.slice(cursor, end);
        const nextVim = pushUndo(vim, text, cursor);
        return {
          handled: true,
          text: text.slice(0, cursor) + text.slice(end),
          cursor,
          selectionStart: cursor,
          selectionEnd: cursor,
          vim: { ...nextVim, subMode: 'insert', register: slice, registerLinewise: false, lastHudKey: 'C' },
        };
      }
      case 'Y': {
        const { end } = getLineBounds(text, cursor);
        const slice = text.slice(cursor, end);
        return {
          ...noOp({ ...vim, register: slice, registerLinewise: false, lastHudKey: 'Y' }, cursor, true),
          statusMessage: `Yanked ${slice.length} chars`,
        };
      }
      case 's': {
        const { end } = getLineBounds(text, cursor);
        if (cursor >= end) return noOp({ ...vim, subMode: 'insert', lastHudKey: 's' }, cursor, true);
        const nextVim = pushUndo(vim, text, cursor);
        return {
          handled: true,
          text: text.slice(0, cursor) + text.slice(cursor + 1),
          cursor,
          selectionStart: cursor,
          selectionEnd: cursor,
          vim: { ...nextVim, subMode: 'insert', register: text[cursor], registerLinewise: false, lastHudKey: 's' },
        };
      }
      case 'S': {
        const { start, end } = getLineBounds(text, cursor);
        const nextVim = pushUndo(vim, text, cursor);
        return {
          handled: true,
          text: text.slice(0, start) + text.slice(end),
          cursor: start,
          selectionStart: start,
          selectionEnd: start,
          vim: { ...nextVim, subMode: 'insert', register: text.slice(start, end) + '\n', registerLinewise: true, lastHudKey: 'S' },
        };
      }
      case 'J': {
        const { end } = getLineBounds(text, cursor);
        if (end >= text.length) return noOp({ ...vim, lastHudKey: 'J' }, cursor, true);
        let nextStart = end + 1;
        while (nextStart < text.length && (text[nextStart] === ' ' || text[nextStart] === '\t')) nextStart++;
        const nextVim = pushUndo(vim, text, cursor);
        const nextText = text.slice(0, end) + ' ' + text.slice(nextStart);
        return {
          handled: true,
          text: nextText,
          cursor: end,
          selectionStart: end,
          selectionEnd: end,
          vim: { ...nextVim, lastHudKey: 'J' },
        };
      }
      case 'p': case 'P': {
        if (!vim.register) return noOp({ ...vim, lastHudKey: key }, cursor, true);
        const nextVim = pushUndo(vim, text, cursor);
        if (vim.registerLinewise) {
          const { start, end } = getLineBounds(text, cursor);
          const clean = vim.register.endsWith('\n') ? vim.register.slice(0, -1) : vim.register;
          if (key === 'p') {
            return {
              handled: true,
              text: text.slice(0, end) + '\n' + clean + text.slice(end),
              cursor: end + 1,
              selectionStart: end + 1,
              selectionEnd: end + 1,
              vim: { ...nextVim, lastHudKey: 'p' },
            };
          }
          return {
            handled: true,
            text: text.slice(0, start) + clean + '\n' + text.slice(start),
            cursor: start,
            selectionStart: start,
            selectionEnd: start,
            vim: { ...nextVim, lastHudKey: 'P' },
          };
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
          vim: { ...vim, undoStack: vim.undoStack.slice(0, -1), redoStack: [...vim.redoStack, { text, cursor }], lastHudKey: 'u' },
          statusMessage: 'Undo',
        };
      }
    }
  }

  return noOp({ ...vim, lastHudKey: hud }, cursor, true);
}
