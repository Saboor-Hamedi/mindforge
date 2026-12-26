/**
 * @file src/features/nvim/utils/vimEngine.ts
 * @description Modal Neovim keystroke state machine (normal, insert, visual, visual-line, operators, marks, macros).
 * @structure feature: nvim / utils / css
 * @calledBy src/utils/vimEngine.ts (barrel re-export)
 */
import { CustomKeymap } from '../../../types';
import {
  findNextSearchMatch,
  findTextObjectRange,
  getLineBounds,
  getVisualSelection,
  isWordChar,
  moveVertical,
  nextWordStart,
  prevWordStart,
  pushUndo,
  VimState,
  VimStepResult,
  wordEnd,
} from './vimTypesAndMotions';
import {
  firstNonBlankOnLine,
  isLowerAlphaRegister,
} from '../vimMarksAndMacros';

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
    // If insert mode was entered and exited without changing buffer text, pop the no-op undo snapshot
    let nextUndo = vim.undoStack;
    if (
      vim.subMode === 'insert' &&
      nextUndo.length > 0 &&
      nextUndo[nextUndo.length - 1].text === text
    ) {
      nextUndo = nextUndo.slice(0, -1);
    }
    return noOp(
      {
        ...vim,
        subMode: 'normal',
        pending: '',
        anchor: null,
        desiredCol: null,
        undoStack: nextUndo,
        lastHudKey: 'ESC',
      },
      nextCursor,
      true
    );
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
    if (key === '>' || key === '<') {
      const startLine = getLineBounds(text, selStart).lineIdx;
      const endPosForLine = Math.max(selStart, selEnd - 1);
      const endLine = getLineBounds(text, endPosForLine).lineIdx;
      const allLines = text.split('\n');
      for (let li = startLine; li <= endLine && li < allLines.length; li++) {
        if (key === '>') {
          if (allLines[li].length > 0) allLines[li] = '    ' + allLines[li];
        } else {
          allLines[li] = allLines[li].replace(/^(?: {1,4}|\t)/, '');
        }
      }
      const nextText = allLines.join('\n');
      const nextVim = pushUndo(vim, text, cursor);
      let nextCursor = 0;
      for (let i = 0; i < startLine; i++) nextCursor += allLines[i].length + 1;
      return {
        handled: true,
        text: nextText,
        cursor: nextCursor,
        selectionStart: nextCursor,
        selectionEnd: nextCursor,
        vim: { ...nextVim, subMode: 'normal', anchor: null, pending: '', lastHudKey: key },
      };
    }
  }

  // Pending sequences
  if (vim.pending) {
    const seq = vim.pending + key;

    // r<char>: replace single character under cursor in Normal mode
    if (vim.pending === 'r' && vim.subMode === 'normal' && key.length === 1) {
      if (cursor >= text.length || text[cursor] === '\n') {
        return noOp({ ...vim, pending: '', lastHudKey: seq }, cursor, true);
      }
      const nextVim = pushUndo(vim, text, cursor);
      const nextText = text.slice(0, cursor) + key + text.slice(cursor + 1);
      return {
        handled: true,
        text: nextText,
        cursor,
        selectionStart: cursor,
        selectionEnd: cursor,
        vim: { ...nextVim, pending: '', desiredCol: null, lastHudKey: seq },
      };
    }

    // f/F/t/T<char> character find motions (standalone or operator-pending like dfx / ctx / yfx)
    if (/^(?:[dcy])?[fFtT]$/.test(vim.pending) && key.length === 1) {
      const hasOp = vim.pending.length === 2;
      const op = hasOp ? vim.pending[0] : '';
      const motion = hasOp ? vim.pending[1] : vim.pending[0];
      const { start: ls, end: le } = getLineBounds(text, cursor);
      let found = -1;
      if (motion === 'f' || motion === 't') {
        for (let i = cursor + 1; i < le; i++) {
          if (text[i] === key) {
            found = motion === 'f' ? i : Math.max(cursor, i - 1);
            break;
          }
        }
      } else {
        for (let i = cursor - 1; i >= ls; i--) {
          if (text[i] === key) {
            found = motion === 'F' ? i : Math.min(cursor, i + 1);
            break;
          }
        }
      }
      if (found === -1) return noOp({ ...vim, pending: '', lastHudKey: seq }, cursor, true);
      if (!hasOp) {
        return noOp({ ...vim, pending: '', desiredCol: null, lastHudKey: seq }, found, true);
      }
      const [s, e] = cursor <= found ? [cursor, found + 1] : [found, cursor];
      const slice = text.slice(s, e);
      if (op === 'y') {
        return {
          ...noOp({ ...vim, pending: '', register: slice, registerLinewise: false, lastHudKey: seq }, s, true),
          statusMessage: `Yanked ${slice.length} chars`,
        };
      }
      const nextVim = pushUndo(vim, text, cursor);
      return {
        handled: true,
        text: text.slice(0, s) + text.slice(e),
        cursor: s,
        selectionStart: s,
        selectionEnd: s,
        vim: { ...nextVim, subMode: op === 'c' ? 'insert' : 'normal', pending: '', desiredCol: null, register: slice, registerLinewise: false, lastHudKey: seq },
      };
    }

    if (/^[dcy][fFtT]$/.test(seq)) {
      return noOp({ ...vim, pending: seq, lastHudKey: seq }, cursor, true);
    }

    if (seq === '>>' || seq === '<<') {
      const { start, end } = getLineBounds(text, cursor);
      const line = text.slice(start, end);
      const updated = seq === '>>' ? (line.length > 0 ? '    ' + line : line) : line.replace(/^(?: {1,4}|\t)/, '');
      if (updated === line) return noOp({ ...vim, pending: '', lastHudKey: seq }, cursor, true);
      const nextVim = pushUndo(vim, text, cursor);
      const nextText = text.slice(0, start) + updated + text.slice(end);
      let firstNonBlank = start;
      while (firstNonBlank < start + updated.length && (nextText[firstNonBlank] === ' ' || nextText[firstNonBlank] === '\t')) {
        firstNonBlank++;
      }
      return {
        handled: true,
        text: nextText,
        cursor: firstNonBlank,
        selectionStart: firstNonBlank,
        selectionEnd: firstNonBlank,
        vim: { ...nextVim, pending: '', desiredCol: null, lastHudKey: seq },
      };
    }

    if (seq === 'gg') return noOp({ ...vim, pending: '', desiredCol: null, lastHudKey: 'gg' }, 0, true);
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

  const move = (nextPos: number, label = key, nextDesiredCol: number | null = null): VimStepResult =>
    noOp(
      { ...vim, desiredCol: nextDesiredCol, lastHudKey: label },
      Math.max(0, Math.min(nextPos, Math.max(0, text.length))),
      true
    );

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
    case 'j': case 'ArrowDown': {
      const wantCol = typeof vim.desiredCol === 'number' ? vim.desiredCol : getLineBounds(text, cursor).col;
      return move(moveVertical(text, cursor, 1, wantCol), 'j', wantCol);
    }
    case 'k': case 'ArrowUp': {
      const wantCol = typeof vim.desiredCol === 'number' ? vim.desiredCol : getLineBounds(text, cursor).col;
      return move(moveVertical(text, cursor, -1, wantCol), 'k', wantCol);
    }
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
      return move(Math.max(start, end - (vim.subMode === 'normal' ? 1 : 0)), '$', Number.MAX_SAFE_INTEGER);
    }
    case 'G': return move(Math.max(0, text.length - 1), 'G');
    case 'g': return noOp({ ...vim, pending: 'g', lastHudKey: 'g' }, cursor, true);
    case 'f': case 'F': case 't': case 'T':
      return noOp({ ...vim, pending: key, lastHudKey: key }, cursor, true);
    case '{': {
      const linesArr = text.split('\n');
      let li = getLineBounds(text, cursor).lineIdx - 1;
      while (li > 0 && linesArr[li].trim() === '') li--;
      while (li > 0 && linesArr[li].trim() !== '') li--;
      let off = 0;
      for (let k = 0; k < Math.max(0, li); k++) off += linesArr[k].length + 1;
      return move(off, '{');
    }
    case '}': {
      const linesArr = text.split('\n');
      let li = getLineBounds(text, cursor).lineIdx + 1;
      while (li < linesArr.length - 1 && linesArr[li].trim() === '') li++;
      while (li < linesArr.length - 1 && linesArr[li].trim() !== '') li++;
      let off = 0;
      for (let k = 0; k < Math.min(linesArr.length - 1, li); k++) off += linesArr[k].length + 1;
      return move(off, '}');
    }
    case '*': case '#': {
      const range = findTextObjectRange(text, cursor, false, 'w');
      const word = range ? text.slice(range[0], range[1]).trim() : '';
      if (!word) return noOp({ ...vim, lastHudKey: key }, cursor, true);
      const match = findNextSearchMatch(text, word, cursor, key === '#');
      const nextPos = match !== null ? match : cursor;
      return {
        ...noOp({ ...vim, searchQuery: word, desiredCol: null, lastHudKey: key }, nextPos, true),
        statusMessage: `${key === '*' ? '/' : '?'}${word}`,
      };
    }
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
      case 'i': {
        const nextVim = pushUndo(vim, text, cursor);
        return noOp({ ...nextVim, subMode: 'insert', desiredCol: null, lastHudKey: 'i' }, cursor, true);
      }
      case 'a': {
        const nextVim = pushUndo(vim, text, cursor);
        return noOp(
          { ...nextVim, subMode: 'insert', desiredCol: null, lastHudKey: 'a' },
          Math.min(getLineBounds(text, cursor).end, cursor + 1),
          true
        );
      }
      case 'I': {
        const { start, end } = getLineBounds(text, cursor);
        let i = start;
        while (i < end && (text[i] === ' ' || text[i] === '\t')) i++;
        const nextVim = pushUndo(vim, text, cursor);
        return noOp({ ...nextVim, subMode: 'insert', desiredCol: null, lastHudKey: 'I' }, i, true);
      }
      case 'A': {
        const nextVim = pushUndo(vim, text, cursor);
        return noOp(
          { ...nextVim, subMode: 'insert', desiredCol: null, lastHudKey: 'A' },
          getLineBounds(text, cursor).end,
          true
        );
      }
      case 'r': case '>': case '<':
        return noOp({ ...vim, pending: key, lastHudKey: key }, cursor, true);
      case '~': {
        if (cursor >= text.length || text[cursor] === '\n') return noOp({ ...vim, lastHudKey: '~' }, cursor, true);
        const ch = text[cursor];
        const toggled = ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase();
        const nextVim = pushUndo(vim, text, cursor);
        const nextText = text.slice(0, cursor) + toggled + text.slice(cursor + 1);
        const { start, end } = getLineBounds(nextText, cursor);
        const nextCur = Math.min(Math.max(start, end - 1), cursor + 1);
        return {
          handled: true,
          text: nextText,
          cursor: nextCur,
          selectionStart: nextCur,
          selectionEnd: nextCur,
          vim: { ...nextVim, desiredCol: null, lastHudKey: '~' },
        };
      }
      case 'X': {
        const { start } = getLineBounds(text, cursor);
        if (cursor <= start) return noOp({ ...vim, lastHudKey: 'X' }, cursor, true);
        const nextVim = pushUndo(vim, text, cursor);
        const deleted = text[cursor - 1];
        const nextText = text.slice(0, cursor - 1) + text.slice(cursor);
        const nextCur = cursor - 1;
        return {
          handled: true,
          text: nextText,
          cursor: nextCur,
          selectionStart: nextCur,
          selectionEnd: nextCur,
          vim: { ...nextVim, desiredCol: null, register: deleted, registerLinewise: false, lastHudKey: 'X' },
        };
      }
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

