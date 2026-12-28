/**
 * @file src/features/nvim/utils/vimEngine.ts
 * @description Modal Neovim keystroke state machine (normal, insert, visual, visual-line, operators, marks, macros).
 * Delegates operator-pending/visual logic to vimPendingOps.ts and normal edits to vimNormalEdits.ts.
 * @calledBy src/utils/vimEngine.ts (barrel re-export)
 */
import { CustomKeymap } from '../../../types';
import {
  bigWordEnd,
  findMatchingBracket,
  findNextSearchMatch,
  findTextObjectRange,
  getLineBounds,
  getLineOffset,
  getLineSpan,
  getVisualSelection,
  moveVertical,
  nextBigWordStart,
  nextWordStart,
  prevBigWordStart,
  prevWordStart,
  pushUndo,
  VimState,
  VimStepResult,
  wordEnd,
} from './vimTypesAndMotions';
import { firstNonBlankOnLine, isLowerAlphaRegister } from '../vimMarksAndMacros';
import {
  findParagraphNext,
  findParagraphPrev,
  handlePendingSequence,
  handleVisualModeKey,
} from './vimPendingOps';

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
    let nextUndo = vim.undoStack;
    if (vim.subMode === 'insert' && nextUndo.length > 0 && nextUndo[nextUndo.length - 1].text === text) {
      nextUndo = nextUndo.slice(0, -1);
    }
    return noOp(
      { ...vim, subMode: 'normal', pending: '', anchor: null, desiredCol: null, undoStack: nextUndo, lastHudKey: 'ESC' },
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
      vim: { ...vim, undoStack: [...vim.undoStack, { text, cursor }], redoStack: vim.redoStack.slice(0, -1), lastHudKey: 'Ctrl+R' },
      statusMessage: 'Redo',
    };
  }

  if (ctrlKey && (key.toLowerCase() === 'd' || key.toLowerCase() === 'u')) {
    const delta = key.toLowerCase() === 'd' ? 15 : -15;
    const wantCol = typeof vim.desiredCol === 'number' ? vim.desiredCol : getLineBounds(text, cursor).col;
    return noOp(
      { ...vim, pending: '', desiredCol: wantCol, lastHudKey: delta > 0 ? 'Ctrl+D' : 'Ctrl+U' },
      moveVertical(text, cursor, delta, wantCol),
      true
    );
  }

  if (ctrlKey && vim.subMode === 'normal' && (key.toLowerCase() === 'a' || key.toLowerCase() === 'x')) {
    const countMatch = vim.pending.match(/^([1-9]\d*)$/);
    const step = (countMatch ? Math.min(999, parseInt(countMatch[1], 10)) : 1) * (key.toLowerCase() === 'a' ? 1 : -1);
    const { start: ls, end: le } = getLineBounds(text, cursor);
    const lineText = text.slice(ls, le);
    const col = cursor - ls;
    const numRe = /-?\d+/g;
    let match: RegExpExecArray | null = null;
    let chosen: { start: number; end: number; raw: string } | null = null;
    while ((match = numRe.exec(lineText)) !== null) {
      const mStart = match.index;
      if (mStart + match[0].length > col) {
        chosen = { start: ls + mStart, end: ls + mStart + match[0].length, raw: match[0] };
        break;
      }
    }
    if (!chosen) return noOp({ ...vim, pending: '', lastHudKey: step > 0 ? 'Ctrl+A' : 'Ctrl+X' }, cursor, true);
    const nextVal = String(parseInt(chosen.raw, 10) + step);
    const nextCur = chosen.start + nextVal.length - 1;
    return {
      handled: true,
      text: text.slice(0, chosen.start) + nextVal + text.slice(chosen.end),
      cursor: nextCur,
      selectionStart: nextCur,
      selectionEnd: nextCur,
      vim: { ...pushUndo(vim, text, cursor), pending: '', desiredCol: null, lastHudKey: step > 0 ? 'Ctrl+A' : 'Ctrl+X' },
    };
  }

  if (ctrlKey) return noOp(vim, cursor, false);

  // Lua custom keymaps for Normal ('n') and Visual ('v') modes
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
    if (modeMaps.some((k) => k.lhs.startsWith(candidate) && k.lhs.length > candidate.length)) {
      return noOp({ ...vim, pending: candidate, lastHudKey: candidate }, cursor, true);
    }
  }

  const hud = `${vim.pending}${key}`.slice(-8);
  if (key === ':' && !vim.pending) return { ...noOp({ ...vim, pending: '', lastHudKey: ':' }, cursor, true), openCommandDock: true };
  if (key === '/' && !vim.pending) return { ...noOp({ ...vim, pending: '', lastHudKey: '/' }, cursor, true), openSearchPrompt: true };
  if (vim.subMode === 'normal' && key === 'K' && !vim.pending) {
    return { ...noOp({ ...vim, pending: '', lastHudKey: 'K' }, cursor, true), previewWikilinkUnderCursor: true };
  }

  // Marks, macros, and folds in Normal mode
  if (vim.subMode === 'normal') {
    if (vim.pending === 'm') {
      if (isLowerAlphaRegister(key)) {
        return {
          ...noOp({ ...vim, pending: '', marks: { ...(vim.marks ?? {}), [key]: cursor }, lastHudKey: `m${key}` }, cursor, true),
          statusMessage: `Mark '${key}' set`,
        };
      }
      return noOp({ ...vim, pending: '', lastHudKey: hud }, cursor, true);
    }
    if (vim.pending === "'" || vim.pending === '`') {
      const targetPos = key === vim.pending ? vim.lastJumpCursor : vim.marks?.[key];
      if (typeof targetPos === 'number') {
        const target =
          vim.pending === "'"
            ? firstNonBlankOnLine(text, targetPos)
            : Math.max(0, Math.min(targetPos, Math.max(0, text.length - 1)));
        return {
          ...noOp({ ...vim, pending: '', lastJumpCursor: cursor, lastHudKey: `${vim.pending}${key}` }, target, true),
          statusMessage: key === vim.pending ? 'Jumped to previous position' : `Jumped to mark '${key}'`,
        };
      }
      return { ...noOp({ ...vim, pending: '', lastHudKey: hud }, cursor, true), statusMessage: `Mark '${key}' not set` };
    }
    if (vim.pending === 'q') {
      if (isLowerAlphaRegister(key)) {
        return {
          ...noOp({ ...vim, pending: '', recordingMacro: key, macros: { ...(vim.macros ?? {}), [key]: [] }, lastHudKey: `rec @${key}` }, cursor, true),
          statusMessage: `Recording macro @${key}`,
        };
      }
      return noOp({ ...vim, pending: '', lastHudKey: hud }, cursor, true);
    }
    if (vim.pending === '@') {
      const reg = key === '@' ? vim.lastMacroReg : key;
      const seq = reg ? vim.macros?.[reg] : undefined;
      if (!reg || !seq || seq.length === 0) {
        return { ...noOp({ ...vim, pending: '', lastHudKey: hud }, cursor, true), statusMessage: reg ? `Macro @${reg} is empty` : 'No previous macro' };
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
    if (vim.pending === 'z') {
      const actionMap: Record<string, 'toggle' | 'close' | 'open' | 'closeAll' | 'openAll'> = { a: 'toggle', c: 'close', o: 'open', M: 'closeAll', R: 'openAll' };
      const foldAction = actionMap[key];
      return foldAction
        ? { ...noOp({ ...vim, pending: '', lastHudKey: `z${key}` }, cursor, true), foldAction }
        : noOp({ ...vim, pending: '', lastHudKey: hud }, cursor, true);
    }
    if (!vim.pending) {
      if (key === 'm' || key === "'" || key === '`' || key === '@' || key === 'z') {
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
    if (vim.recordingMacro && key.length === 1 && key !== 'q') {
      const reg = vim.recordingMacro;
      vim = { ...vim, macros: { ...(vim.macros ?? {}), [reg]: [...(vim.macros?.[reg] ?? []), key] } };
    }
  }

  if (vim.subMode === 'visual' || vim.subMode === 'visual_line') {
    const res = handleVisualModeKey(key, text, cursor, vim, hud, noOp);
    if (res) return res;
  }

  const pendingCountMatch = vim.pending.match(/^([1-9]\d*)(.*)$/);
  const countPrefix = pendingCountMatch ? Math.min(999, parseInt(pendingCountMatch[1], 10)) : 1;
  const hasExplicitCount = Boolean(pendingCountMatch);
  const pendingOp = pendingCountMatch ? pendingCountMatch[2] : vim.pending;

  if ((!vim.pending && /^[1-9]$/.test(key)) || (/^[1-9]\d*$/.test(vim.pending) && /^[0-9]$/.test(key))) {
    const nextPending = `${vim.pending}${key}`.slice(0, 4);
    return noOp({ ...vim, pending: nextPending, lastHudKey: nextPending }, cursor, true);
  }

  if (pendingOp) {
    return handlePendingSequence(pendingOp, key, countPrefix, hasExplicitCount, text, cursor, vim, noOp);
  }

  const move = (nextPos: number, label = key, nextDesiredCol: number | null = null): VimStepResult =>
    noOp(
      { ...vim, pending: '', desiredCol: nextDesiredCol, lastHudKey: hasExplicitCount ? `${countPrefix}${label}` : label },
      Math.max(0, Math.min(nextPos, Math.max(0, text.length))),
      true
    );

  // Motions & Visual toggles
  switch (key) {
    case 'Backspace': return move(Math.max(0, cursor - countPrefix), 'BS');
    case 'h': case 'ArrowLeft': return move(Math.max(getLineSpan(text, cursor).start, cursor - countPrefix), 'h');
    case 'l': case 'ArrowRight': {
      const { start, end } = getLineSpan(text, cursor);
      return move(Math.min(vim.subMode === 'normal' ? Math.max(start, end - 1) : end, cursor + countPrefix), 'l');
    }
    case '%': {
      const matchPos = findMatchingBracket(text, cursor);
      return matchPos !== null ? move(matchPos, '%') : noOp({ ...vim, pending: '', lastHudKey: '%' }, cursor, true);
    }
    case ';': case ',': {
      if (!vim.lastFind) return noOp({ ...vim, pending: '', lastHudKey: key }, cursor, true);
      const { motion, char } = vim.lastFind;
      const forward = key === ';' ? (motion === 'f' || motion === 't') : !(motion === 'f' || motion === 't');
      const till = motion === 't' || motion === 'T';
      const { start: ls, end: le } = getLineSpan(text, cursor);
      let found = -1;
      let remaining = countPrefix;
      if (forward) {
        for (let i = till ? cursor + 2 : cursor + 1; i < le; i++) {
          if (text[i] === char && --remaining === 0) { found = till ? Math.max(cursor, i - 1) : i; break; }
        }
      } else {
        for (let i = till ? cursor - 2 : cursor - 1; i >= ls; i--) {
          if (text[i] === char && --remaining === 0) { found = till ? Math.min(cursor, i + 1) : i; break; }
        }
      }
      return found !== -1 ? move(found, key) : noOp({ ...vim, pending: '', lastHudKey: key }, cursor, true);
    }
    case 'j': case 'ArrowDown': {
      const wantCol = typeof vim.desiredCol === 'number' ? vim.desiredCol : getLineSpan(text, cursor).col;
      return move(moveVertical(text, cursor, countPrefix, wantCol), 'j', wantCol);
    }
    case 'k': case 'ArrowUp': {
      const wantCol = typeof vim.desiredCol === 'number' ? vim.desiredCol : getLineSpan(text, cursor).col;
      return move(moveVertical(text, cursor, -countPrefix, wantCol), 'k', wantCol);
    }
    case 'w': { let p = cursor; for (let c = 0; c < countPrefix; c++) p = nextWordStart(text, p); return move(p, 'w'); }
    case 'W': { let p = cursor; for (let c = 0; c < countPrefix; c++) p = nextBigWordStart(text, p); return move(p, 'W'); }
    case 'b': { let p = cursor; for (let c = 0; c < countPrefix; c++) p = prevWordStart(text, p); return move(p, 'b'); }
    case 'B': { let p = cursor; for (let c = 0; c < countPrefix; c++) p = prevBigWordStart(text, p); return move(p, 'B'); }
    case 'e': { let p = cursor; for (let c = 0; c < countPrefix; c++) p = wordEnd(text, p); return move(p, 'e'); }
    case 'E': { let p = cursor; for (let c = 0; c < countPrefix; c++) p = bigWordEnd(text, p); return move(p, 'E'); }
    case '0': case 'Home': return move(getLineSpan(text, cursor).start, '0');
    case '^': case '_': return move(firstNonBlankOnLine(text, getLineSpan(text, cursor).start), key);
    case '$': case 'End': {
      const { start, end } = getLineSpan(text, cursor);
      return move(Math.max(start, end - (vim.subMode === 'normal' ? 1 : 0)), '$', Number.MAX_SAFE_INTEGER);
    }
    case 'G': {
      const lastNl = text.lastIndexOf('\n');
      const targetPos = hasExplicitCount
        ? firstNonBlankOnLine(text, getLineOffset(text, countPrefix - 1))
        : firstNonBlankOnLine(text, lastNl === -1 ? 0 : lastNl + 1);
      return noOp({ ...vim, pending: '', desiredCol: null, lastJumpCursor: cursor, lastHudKey: hasExplicitCount ? `${countPrefix}G` : 'G' }, targetPos, true);
    }
    case 'g': return noOp({ ...vim, pending: `${hasExplicitCount ? countPrefix : ''}g`, lastHudKey: 'g' }, cursor, true);
    case 'f': case 'F': case 't': case 'T': return noOp({ ...vim, pending: `${hasExplicitCount ? countPrefix : ''}${key}`, lastHudKey: key }, cursor, true);
    case '{': return move(findParagraphPrev(text, cursor), '{');
    case '}': return move(findParagraphNext(text, cursor), '}');
    case '*': case '#': {
      const range = findTextObjectRange(text, cursor, false, 'w');
      const word = range ? text.slice(range[0], range[1]).trim() : '';
      if (!word) return noOp({ ...vim, lastHudKey: key }, cursor, true);
      const match = findNextSearchMatch(text, word, cursor, key === '#');
      return {
        ...noOp({ ...vim, searchQuery: word, desiredCol: null, lastHudKey: key }, match !== null ? match : cursor, true),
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
    case 'v': return noOp({ ...vim, subMode: vim.subMode === 'visual' ? 'normal' : 'visual', anchor: vim.subMode === 'visual' ? null : (vim.anchor ?? cursor), lastHudKey: 'v' }, cursor, true);
    case 'V': return noOp({ ...vim, subMode: vim.subMode === 'visual_line' ? 'normal' : 'visual_line', anchor: vim.subMode === 'visual_line' ? null : (vim.anchor ?? cursor), lastHudKey: 'V' }, cursor, true);
    case 'o':
      if ((vim.subMode === 'visual' || vim.subMode === 'visual_line') && vim.anchor !== null) {
        return noOp({ ...vim, anchor: cursor, lastHudKey: 'o' }, vim.anchor, true);
      }
      break;
  }

  // Normal-mode edits
  if (vim.subMode === 'normal') {
    const { start: ls, end: le } = getLineSpan(text, cursor);
    switch (key) {
      case 'i': return noOp({ ...pushUndo(vim, text, cursor), subMode: 'insert', desiredCol: null, lastHudKey: 'i' }, cursor, true);
      case 'a': return noOp({ ...pushUndo(vim, text, cursor), subMode: 'insert', desiredCol: null, lastHudKey: 'a' }, Math.min(le, cursor + 1), true);
      case 'I': return noOp({ ...pushUndo(vim, text, cursor), subMode: 'insert', desiredCol: null, lastHudKey: 'I' }, firstNonBlankOnLine(text, ls), true);
      case 'A': return noOp({ ...pushUndo(vim, text, cursor), subMode: 'insert', desiredCol: null, lastHudKey: 'A' }, le, true);
      case 'r': case '>': case '<': case 'd': case 'c': case 'y':
        return noOp({ ...vim, pending: `${hasExplicitCount ? countPrefix : ''}${key}`, lastHudKey: key }, cursor, true);
      case '~': {
        if (cursor >= le) return noOp({ ...vim, pending: '', lastHudKey: '~' }, cursor, true);
        const toggleLen = Math.min(countPrefix, le - cursor);
        const flipped = text.slice(cursor, cursor + toggleLen).split('').map((ch) => (ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase())).join('');
        const nextCur = Math.min(Math.max(ls, le - 1), cursor + toggleLen);
        return { handled: true, text: text.slice(0, cursor) + flipped + text.slice(cursor + toggleLen), cursor: nextCur, selectionStart: nextCur, selectionEnd: nextCur, vim: { ...pushUndo(vim, text, cursor), pending: '', desiredCol: null, lastHudKey: hasExplicitCount ? `${countPrefix}~` : '~' } };
      }
      case 'X': {
        if (cursor <= ls) return noOp({ ...vim, pending: '', lastHudKey: 'X' }, cursor, true);
        const delLen = Math.min(countPrefix, cursor - ls);
        const nextCur = cursor - delLen;
        return { handled: true, text: text.slice(0, nextCur) + text.slice(cursor), cursor: nextCur, selectionStart: nextCur, selectionEnd: nextCur, vim: { ...pushUndo(vim, text, cursor), pending: '', desiredCol: null, register: text.slice(nextCur, cursor), registerLinewise: false, lastHudKey: hasExplicitCount ? `${countPrefix}X` : 'X' } };
      }
      case 'o': {
        const indent = text.slice(ls, le).match(/^[ \t]*/)?.[0] ?? '';
        const nextPos = le + 1 + indent.length;
        return { handled: true, text: text.slice(0, le) + '\n' + indent + text.slice(le), cursor: nextPos, selectionStart: nextPos, selectionEnd: nextPos, vim: { ...pushUndo(vim, text, cursor), subMode: 'insert', pending: '', lastHudKey: 'o' } };
      }
      case 'O': {
        const indent = text.slice(ls, le).match(/^[ \t]*/)?.[0] ?? '';
        const nextPos = ls + indent.length;
        return { handled: true, text: text.slice(0, ls) + indent + '\n' + text.slice(ls), cursor: nextPos, selectionStart: nextPos, selectionEnd: nextPos, vim: { ...pushUndo(vim, text, cursor), subMode: 'insert', pending: '', lastHudKey: 'O' } };
      }
      case 'x': {
        if (cursor >= le) return noOp({ ...vim, pending: '', lastHudKey: 'x' }, cursor, true);
        const delLen = Math.min(countPrefix, le - cursor);
        const nextCur = Math.min(cursor, Math.max(ls, le - delLen - 1));
        return { handled: true, text: text.slice(0, cursor) + text.slice(cursor + delLen), cursor: nextCur, selectionStart: nextCur, selectionEnd: nextCur, vim: { ...pushUndo(vim, text, cursor), pending: '', desiredCol: null, register: text.slice(cursor, cursor + delLen), registerLinewise: false, lastHudKey: hasExplicitCount ? `${countPrefix}x` : 'x' } };
      }
      case 'D': {
        if (cursor === le) return noOp({ ...vim, pending: '', register: '', registerLinewise: false, lastHudKey: 'D' }, cursor, true);
        const nextText = text.slice(0, cursor) + text.slice(le);
        const nextCursor = Math.max(getLineSpan(nextText, cursor).start, cursor - 1);
        return { handled: true, text: nextText, cursor: nextCursor, selectionStart: nextCursor, selectionEnd: nextCursor, vim: { ...pushUndo(vim, text, cursor), desiredCol: null, register: text.slice(cursor, le), registerLinewise: false, lastHudKey: 'D' } };
      }
      case 'C': return { handled: true, text: text.slice(0, cursor) + text.slice(le), cursor, selectionStart: cursor, selectionEnd: cursor, vim: { ...pushUndo(vim, text, cursor), subMode: 'insert', register: text.slice(cursor, le), registerLinewise: false, lastHudKey: 'C' } };
      case 'Y': { const slice = text.slice(cursor, le); return { ...noOp({ ...vim, register: slice, registerLinewise: false, lastHudKey: 'Y' }, cursor, true), statusMessage: `Yanked ${slice.length} chars` }; }
      case 's': {
        if (cursor >= le) return noOp({ ...vim, subMode: 'insert', pending: '', lastHudKey: 's' }, cursor, true);
        const delLen = Math.min(countPrefix, le - cursor);
        return { handled: true, text: text.slice(0, cursor) + text.slice(cursor + delLen), cursor, selectionStart: cursor, selectionEnd: cursor, vim: { ...pushUndo(vim, text, cursor), subMode: 'insert', pending: '', register: text.slice(cursor, cursor + delLen), registerLinewise: false, lastHudKey: hasExplicitCount ? `${countPrefix}s` : 's' } };
      }
      case 'S': {
        const leadingIndent = text.slice(ls, le).match(/^[ \t]*/)?.[0] ?? '';
        const nextCur = ls + leadingIndent.length;
        return { handled: true, text: text.slice(0, ls) + leadingIndent + text.slice(le), cursor: nextCur, selectionStart: nextCur, selectionEnd: nextCur, vim: { ...pushUndo(vim, text, cursor), subMode: 'insert', pending: '', register: text.slice(ls, le) + '\n', registerLinewise: true, lastHudKey: 'S' } };
      }
      case 'J': {
        const joins = Math.max(1, hasExplicitCount ? countPrefix - 1 : 1);
        let curText = text;
        let lastJoinPos = cursor;
        let didJoin = false;
        for (let j = 0; j < joins; j++) {
          const { end } = getLineSpan(curText, lastJoinPos);
          if (end >= curText.length) break;
          let nextStart = end + 1;
          while (nextStart < curText.length && (curText[nextStart] === ' ' || curText[nextStart] === '\t')) nextStart++;
          const prevChar = end > 0 ? curText[end - 1] : '';
          const nextChar = curText[nextStart] ?? '';
          const needsSpace = prevChar !== '' && prevChar !== '\n' && prevChar !== ' ' && prevChar !== '\t' && nextChar !== '' && nextChar !== '\n';
          curText = curText.slice(0, end) + (needsSpace ? ' ' : '') + curText.slice(nextStart);
          lastJoinPos = end;
          didJoin = true;
        }
        if (!didJoin) return noOp({ ...vim, pending: '', lastHudKey: 'J' }, cursor, true);
        return { handled: true, text: curText, cursor: lastJoinPos, selectionStart: lastJoinPos, selectionEnd: lastJoinPos, vim: { ...pushUndo(vim, text, cursor), pending: '', desiredCol: null, lastHudKey: hasExplicitCount ? `${countPrefix}J` : 'J' } };
      }
      case 'p': case 'P': {
        if (!vim.register) return noOp({ ...vim, pending: '', lastHudKey: key }, cursor, true);
        const nextVim = pushUndo(vim, text, cursor);
        if (vim.registerLinewise) {
          const clean = vim.register.endsWith('\n') ? vim.register.slice(0, -1) : vim.register;
          const block = Array(countPrefix).fill(clean).join('\n');
          const nextText = key === 'p' ? text.slice(0, le) + '\n' + block + text.slice(le) : text.slice(0, ls) + block + '\n' + text.slice(ls);
          const nextCur = firstNonBlankOnLine(nextText, key === 'p' ? le + 1 : ls);
          return { handled: true, text: nextText, cursor: nextCur, selectionStart: nextCur, selectionEnd: nextCur, vim: { ...nextVim, pending: '', desiredCol: null, lastHudKey: hasExplicitCount ? `${countPrefix}${key}` : key } };
        }
        const repeated = vim.register.repeat(countPrefix);
        const insertAt = key === 'p' ? Math.min(le, cursor + 1) : cursor;
        const nextCur = insertAt + Math.max(0, repeated.length - 1);
        return { handled: true, text: text.slice(0, insertAt) + repeated + text.slice(insertAt), cursor: nextCur, selectionStart: nextCur, selectionEnd: nextCur, vim: { ...nextVim, pending: '', desiredCol: null, lastHudKey: hasExplicitCount ? `${countPrefix}${key}` : key } };
      }
      case 'u': {
        if (vim.undoStack.length === 0) return { ...noOp({ ...vim, lastHudKey: 'u' }, cursor, true), statusMessage: 'Already at oldest change' };
        const prev = vim.undoStack[vim.undoStack.length - 1];
        return { handled: true, text: prev.text, cursor: prev.cursor, selectionStart: prev.cursor, selectionEnd: prev.cursor, vim: { ...vim, undoStack: vim.undoStack.slice(0, -1), redoStack: [...vim.redoStack, { text, cursor }], lastHudKey: 'u' }, statusMessage: 'Undo' };
      }
    }
  }

  return noOp({ ...vim, lastHudKey: hud }, cursor, true);
}
