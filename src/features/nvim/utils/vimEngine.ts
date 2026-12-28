/**
 * @file src/features/nvim/utils/vimEngine.ts
 * @description Modal Neovim keystroke state machine (normal, insert, visual, visual-line, operators, marks, macros).
 * @structure feature: nvim / utils / css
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
  isWordChar,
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

  if (ctrlKey && (key.toLowerCase() === 'd' || key.toLowerCase() === 'u')) {
    const delta = key.toLowerCase() === 'd' ? 15 : -15;
    const wantCol = typeof vim.desiredCol === 'number' ? vim.desiredCol : getLineBounds(text, cursor).col;
    const nextPos = moveVertical(text, cursor, delta, wantCol);
    return noOp(
      { ...vim, pending: '', desiredCol: wantCol, lastHudKey: delta > 0 ? 'Ctrl+D' : 'Ctrl+U' },
      nextPos,
      true
    );
  }

  // Neovim Ctrl+A (increment) / Ctrl+X (decrement) integer on or after cursor on the current line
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
      const mEnd = mStart + match[0].length;
      if (mEnd > col) {
        chosen = { start: ls + mStart, end: ls + mEnd, raw: match[0] };
        break;
      }
    }
    if (!chosen) return noOp({ ...vim, pending: '', lastHudKey: step > 0 ? 'Ctrl+A' : 'Ctrl+X' }, cursor, true);
    const nextVal = String(parseInt(chosen.raw, 10) + step);
    const nextText = text.slice(0, chosen.start) + nextVal + text.slice(chosen.end);
    const nextCur = chosen.start + nextVal.length - 1;
    const nextVim = pushUndo(vim, text, cursor);
    return {
      handled: true,
      text: nextText,
      cursor: nextCur,
      selectionStart: nextCur,
      selectionEnd: nextCur,
      vim: { ...nextVim, pending: '', desiredCol: null, lastHudKey: step > 0 ? 'Ctrl+A' : 'Ctrl+X' },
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
    if (vim.pending === 'z') {
      const actionMap: Record<string, 'toggle' | 'close' | 'open' | 'closeAll' | 'openAll'> = {
        a: 'toggle',
        c: 'close',
        o: 'open',
        M: 'closeAll',
        R: 'openAll',
      };
      const foldAction = actionMap[key];
      if (foldAction) {
        return {
          ...noOp({ ...vim, pending: '', lastHudKey: `z${key}` }, cursor, true),
          foldAction,
        };
      }
      return noOp({ ...vim, pending: '', lastHudKey: hud }, cursor, true);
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
      let delStart = selStart;
      const delEnd = selEnd;
      const isLinewise = vim.subMode === 'visual_line';
      const removed = text.slice(delStart, delEnd);
      if (isLinewise && key !== 'c' && delEnd === text.length && delStart > 0 && text[delStart - 1] === '\n') {
        delStart -= 1;
      }
      const nextText = text.slice(0, delStart) + text.slice(delEnd);
      const nextVim = pushUndo(vim, text, cursor);
      const rawNextCur = Math.max(0, Math.min(delStart, Math.max(0, nextText.length - (nextText.length > 0 && key !== 'c' ? 1 : 0))));
      const nextCursor = isLinewise && key !== 'c' && nextText.length > 0
        ? firstNonBlankOnLine(nextText, getLineBounds(nextText, rawNextCur).start)
        : Math.max(0, Math.min(delStart, nextText.length));
      return {
        handled: true,
        text: nextText,
        cursor: nextCursor,
        selectionStart: nextCursor,
        selectionEnd: nextCursor,
        vim: {
          ...nextVim,
          subMode: key === 'c' ? 'insert' : 'normal',
          anchor: null,
          pending: '',
          desiredCol: null,
          register: removed,
          registerLinewise: isLinewise,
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
        vim: { ...vim, subMode: 'normal', anchor: null, pending: '', desiredCol: null, register: yanked, registerLinewise: vim.subMode === 'visual_line', lastHudKey: hud },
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

  // Numeric count prefix accumulation (e.g., `3j`, `5k`, `2w`, `4dd`, `10G`, `10gg`)
  // `0` starts line-start motion when no count is pending, but extends a count when pending is already digits (`10j`).
  const pendingCountMatch = vim.pending.match(/^([1-9]\d*)(.*)$/);
  const countPrefix = pendingCountMatch ? Math.min(999, parseInt(pendingCountMatch[1], 10)) : 1;
  const hasExplicitCount = Boolean(pendingCountMatch);
  const pendingOp = pendingCountMatch ? pendingCountMatch[2] : vim.pending;

  if (
    (!vim.pending && /^[1-9]$/.test(key)) ||
    (/^[1-9]\d*$/.test(vim.pending) && /^[0-9]$/.test(key))
  ) {
    const nextPending = `${vim.pending}${key}`.slice(0, 4);
    return noOp({ ...vim, pending: nextPending, lastHudKey: nextPending }, cursor, true);
  }

  // Pending sequences (after stripping optional leading numeric count)
  if (pendingOp) {
    const seq = pendingOp + key;

    // r<char>: replace single character under cursor in Normal mode
    if (pendingOp === 'r' && vim.subMode === 'normal' && key.length === 1) {
      if (cursor >= text.length || text[cursor] === '\n') {
        return noOp({ ...vim, pending: '', lastHudKey: seq }, cursor, true);
      }
      const nextVim = pushUndo(vim, text, cursor);
      const { end: le } = getLineSpan(text, cursor);
      const replaceLen = Math.min(countPrefix, Math.max(1, le - cursor));
      const nextText = text.slice(0, cursor) + key.repeat(replaceLen) + text.slice(cursor + replaceLen);
      const nextCur = cursor + replaceLen - 1;
      return {
        handled: true,
        text: nextText,
        cursor: nextCur,
        selectionStart: nextCur,
        selectionEnd: nextCur,
        vim: { ...nextVim, pending: '', desiredCol: null, lastHudKey: hasExplicitCount ? `${countPrefix}${seq}` : seq },
      };
    }

    // f/F/t/T<char> character find motions (standalone or operator-pending like dfx / ctx / yfx)
    if (/^(?:[dcy])?[fFtT]$/.test(pendingOp) && key.length === 1) {
      const hasOp = pendingOp.length === 2;
      const op = hasOp ? pendingOp[0] : '';
      const motion = (hasOp ? pendingOp[1] : pendingOp[0]) as 'f' | 'F' | 't' | 'T';
      const { start: ls, end: le } = getLineSpan(text, cursor);
      let found = -1;
      let remaining = countPrefix;
      if (motion === 'f' || motion === 't') {
        for (let i = cursor + 1; i < le; i++) {
          if (text[i] === key) {
            remaining--;
            if (remaining === 0) {
              found = motion === 'f' ? i : Math.max(cursor, i - 1);
              break;
            }
          }
        }
      } else {
        for (let i = cursor - 1; i >= ls; i--) {
          if (text[i] === key) {
            remaining--;
            if (remaining === 0) {
              found = motion === 'F' ? i : Math.min(cursor, i + 1);
              break;
            }
          }
        }
      }
      const nextFind = { motion, char: key };
      if (found === -1) return noOp({ ...vim, pending: '', lastFind: nextFind, lastHudKey: seq }, cursor, true);
      if (!hasOp) {
        return noOp({ ...vim, pending: '', desiredCol: null, lastFind: nextFind, lastHudKey: seq }, found, true);
      }
      const [s, e] = cursor <= found ? [cursor, found + 1] : [found, cursor];
      const slice = text.slice(s, e);
      if (op === 'y') {
        return {
          ...noOp({ ...vim, pending: '', lastFind: nextFind, register: slice, registerLinewise: false, lastHudKey: seq }, s, true),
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
        vim: { ...nextVim, subMode: op === 'c' ? 'insert' : 'normal', pending: '', desiredCol: null, lastFind: nextFind, register: slice, registerLinewise: false, lastHudKey: seq },
      };
    }

    if (/^[dcy][fFtT]$/.test(seq)) {
      return noOp({ ...vim, pending: `${hasExplicitCount ? countPrefix : ''}${seq}`, lastHudKey: seq }, cursor, true);
    }

    if (seq === '>>' || seq === '<<') {
      const startLine = getLineBounds(text, cursor).lineIdx;
      const allLines = text.split('\n');
      const endLine = Math.min(allLines.length - 1, startLine + countPrefix - 1);
      let changed = false;
      for (let li = startLine; li <= endLine; li++) {
        const line = allLines[li];
        const updated = seq === '>>' ? (line.length > 0 ? '    ' + line : line) : line.replace(/^(?: {1,4}|\t)/, '');
        if (updated !== line) {
          allLines[li] = updated;
          changed = true;
        }
      }
      if (!changed) return noOp({ ...vim, pending: '', lastHudKey: seq }, cursor, true);
      const nextVim = pushUndo(vim, text, cursor);
      const nextText = allLines.join('\n');
      const start = getLineOffset(nextText, startLine);
      let firstNonBlank = start;
      while (firstNonBlank < nextText.length && (nextText[firstNonBlank] === ' ' || nextText[firstNonBlank] === '\t')) {
        firstNonBlank++;
      }
      return {
        handled: true,
        text: nextText,
        cursor: firstNonBlank,
        selectionStart: firstNonBlank,
        selectionEnd: firstNonBlank,
        vim: { ...nextVim, pending: '', desiredCol: null, lastHudKey: hasExplicitCount ? `${countPrefix}${seq}` : seq },
      };
    }

    if (seq === 'gg') {
      const targetPos = hasExplicitCount ? getLineOffset(text, countPrefix - 1) : 0;
      return noOp(
        { ...vim, pending: '', desiredCol: null, lastJumpCursor: cursor, lastHudKey: hasExplicitCount ? `${countPrefix}gg` : 'gg' },
        targetPos,
        true
      );
    }
    if (seq === 'gd' || seq === 'gf') {
      return {
        ...noOp({ ...vim, pending: '', lastHudKey: seq }, cursor, true),
        jumpWikilinkUnderCursor: true,
      };
    }

    // Operator + multi-line motions: `dG`, `dgg`, `dj`, `dk`, `yG`, `ygg`, `yj`, `yk`, `cG`, `cgg`, `cj`, `ck`
    if (/^[dcy]g$/.test(seq)) {
      return noOp({ ...vim, pending: `${hasExplicitCount ? countPrefix : ''}${seq}`, lastHudKey: seq }, cursor, true);
    }
    if (/^[dcy](?:gg|G|j|k)$/.test(seq)) {
      const op = seq[0];
      const motion = seq.slice(1);
      const allLines = text.split('\n');
      const curLine = getLineBounds(text, cursor).lineIdx;
      let startLine = curLine;
      let endLine = curLine;
      if (motion === 'j') endLine = Math.min(allLines.length - 1, curLine + countPrefix);
      else if (motion === 'k') startLine = Math.max(0, curLine - countPrefix);
      else if (motion === 'G') endLine = allLines.length - 1;
      else if (motion === 'gg') startLine = 0;

      const removedLines = allLines.slice(startLine, endLine + 1);
      const lineContent = removedLines.join('\n') + '\n';
      if (op === 'y') {
        return {
          ...noOp({ ...vim, pending: '', register: lineContent, registerLinewise: true, lastHudKey: seq }, getLineOffset(text, startLine), true),
          statusMessage: `${removedLines.length} lines yanked`,
        };
      }
      const nextVim = pushUndo(vim, text, cursor);
      const remaining = [...allLines.slice(0, startLine), ...(op === 'c' ? [''] : []), ...allLines.slice(endLine + 1)];
      const nextText = remaining.join('\n');
      const nextCursor = getLineOffset(nextText, Math.min(startLine, Math.max(0, remaining.length - 1)));
      return {
        handled: true,
        text: nextText,
        cursor: nextCursor,
        selectionStart: nextCursor,
        selectionEnd: nextCursor,
        vim: { ...nextVim, subMode: op === 'c' ? 'insert' : 'normal', pending: '', register: lineContent, registerLinewise: true, lastHudKey: seq },
        statusMessage: `${removedLines.length} lines ${op === 'c' ? 'changed' : 'deleted'}`,
      };
    }

    if (seq === 'dd' || seq === 'yy' || seq === 'cc') {
      const allLines = text.split('\n');
      const startLine = getLineBounds(text, cursor).lineIdx;
      const endLine = Math.min(allLines.length - 1, startLine + countPrefix - 1);
      const sliceLines = allLines.slice(startLine, endLine + 1);
      const lineContent = sliceLines.join('\n') + '\n';
      if (seq === 'yy') {
        return {
          ...noOp({ ...vim, pending: '', register: lineContent, registerLinewise: true, lastHudKey: hasExplicitCount ? `${countPrefix}yy` : 'yy' }, cursor, true),
          statusMessage: `${sliceLines.length} ${sliceLines.length === 1 ? 'line' : 'lines'} yanked`,
        };
      }
      const nextVim = pushUndo(vim, text, cursor);
      if (seq === 'cc') {
        const leadingIndent = allLines[startLine]?.match(/^[ \t]*/)?.[0] ?? '';
        const remaining = [...allLines.slice(0, startLine), leadingIndent, ...allLines.slice(endLine + 1)];
        const nextText = remaining.join('\n');
        const nextCursor = getLineOffset(nextText, startLine) + leadingIndent.length;
        return {
          handled: true,
          text: nextText,
          cursor: nextCursor,
          selectionStart: nextCursor,
          selectionEnd: nextCursor,
          vim: { ...nextVim, subMode: 'insert', pending: '', register: lineContent, registerLinewise: true, lastHudKey: hasExplicitCount ? `${countPrefix}cc` : 'cc' },
        };
      }
      const remaining = [...allLines.slice(0, startLine), ...allLines.slice(endLine + 1)];
      const nextText = remaining.join('\n');
      const targetLineIdx = Math.min(startLine, Math.max(0, remaining.length - 1));
      const nextCursor = firstNonBlankOnLine(nextText, getLineOffset(nextText, targetLineIdx));
      return {
        handled: true,
        text: nextText,
        cursor: nextCursor,
        selectionStart: nextCursor,
        selectionEnd: nextCursor,
        vim: { ...nextVim, pending: '', desiredCol: null, register: lineContent, registerLinewise: true, lastHudKey: hasExplicitCount ? `${countPrefix}dd` : 'dd' },
        statusMessage: `${sliceLines.length} ${sliceLines.length === 1 ? 'line' : 'lines'} deleted`,
      };
    }

    if (/^[dcy][ia]$/.test(seq)) {
      return noOp({ ...vim, pending: `${hasExplicitCount ? countPrefix : ''}${seq}`, lastHudKey: seq }, cursor, true);
    }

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

    if (/^[dcy][wWbBeE$0^%]$/.test(seq)) {
      const op = seq[0];
      const m = seq[1];
      let target = cursor;
      if (m === 'w') {
        if (op === 'c' && countPrefix === 1 && cursor < text.length && isWordChar(text[cursor])) {
          let end = cursor;
          while (end < text.length && isWordChar(text[end])) end++;
          target = end;
        } else {
          for (let c = 0; c < countPrefix; c++) target = nextWordStart(text, target);
        }
      } else if (m === 'W') {
        for (let c = 0; c < countPrefix; c++) target = nextBigWordStart(text, target);
      } else if (m === 'b') {
        for (let c = 0; c < countPrefix; c++) target = prevWordStart(text, target);
      } else if (m === 'B') {
        for (let c = 0; c < countPrefix; c++) target = prevBigWordStart(text, target);
      } else if (m === 'e') {
        for (let c = 0; c < countPrefix; c++) target = wordEnd(text, target);
        target = Math.min(text.length, target + 1);
      } else if (m === 'E') {
        for (let c = 0; c < countPrefix; c++) target = bigWordEnd(text, target);
        target = Math.min(text.length, target + 1);
      } else if (m === '$') target = getLineBounds(text, cursor).end;
      else if (m === '0') target = getLineBounds(text, cursor).start;
      else if (m === '^') {
        const { start: ls, end: le } = getLineBounds(text, cursor);
        let i = ls;
        while (i < le && (text[i] === ' ' || text[i] === '\t')) i++;
        target = i;
      } else if (m === '%') {
        const matchPos = findMatchingBracket(text, cursor);
        if (matchPos === null) return noOp({ ...vim, pending: '', lastHudKey: seq }, cursor, true);
        target = matchPos >= cursor ? Math.min(text.length, matchPos + 1) : matchPos;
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
      { ...vim, pending: '', desiredCol: nextDesiredCol, lastHudKey: hasExplicitCount ? `${countPrefix}${label}` : label },
      Math.max(0, Math.min(nextPos, Math.max(0, text.length))),
      true
    );

  switch (key) {
    case 'h': case 'ArrowLeft': return move(Math.max(getLineSpan(text, cursor).start, cursor - countPrefix), 'h');
    case 'l': case 'ArrowRight': {
      const { start, end } = getLineSpan(text, cursor);
      const maxPos = vim.subMode === 'normal' ? Math.max(start, end - 1) : end;
      return move(Math.min(maxPos, cursor + countPrefix), 'l');
    }
    case '%': {
      const matchPos = findMatchingBracket(text, cursor);
      return matchPos !== null ? move(matchPos, '%') : noOp({ ...vim, pending: '', lastHudKey: '%' }, cursor, true);
    }
    case ';': case ',': {
      if (!vim.lastFind) return noOp({ ...vim, pending: '', lastHudKey: key }, cursor, true);
      const { motion, char } = vim.lastFind;
      const forward =
        key === ';' ? (motion === 'f' || motion === 't') : !(motion === 'f' || motion === 't');
      const till = motion === 't' || motion === 'T';
      const { start: ls, end: le } = getLineSpan(text, cursor);
      let found = -1;
      let remaining = countPrefix;
      if (forward) {
        const startIdx = till ? cursor + 2 : cursor + 1;
        for (let i = startIdx; i < le; i++) {
          if (text[i] === char) {
            remaining--;
            if (remaining === 0) {
              found = till ? Math.max(cursor, i - 1) : i;
              break;
            }
          }
        }
      } else {
        const startIdx = till ? cursor - 2 : cursor - 1;
        for (let i = startIdx; i >= ls; i--) {
          if (text[i] === char) {
            remaining--;
            if (remaining === 0) {
              found = till ? Math.min(cursor, i + 1) : i;
              break;
            }
          }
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
    case 'w': {
      let p = cursor;
      for (let c = 0; c < countPrefix; c++) p = nextWordStart(text, p);
      return move(p, 'w');
    }
    case 'W': {
      let p = cursor;
      for (let c = 0; c < countPrefix; c++) p = nextBigWordStart(text, p);
      return move(p, 'W');
    }
    case 'b': {
      let p = cursor;
      for (let c = 0; c < countPrefix; c++) p = prevWordStart(text, p);
      return move(p, 'b');
    }
    case 'B': {
      let p = cursor;
      for (let c = 0; c < countPrefix; c++) p = prevBigWordStart(text, p);
      return move(p, 'B');
    }
    case 'e': {
      let p = cursor;
      for (let c = 0; c < countPrefix; c++) p = wordEnd(text, p);
      return move(p, 'e');
    }
    case 'E': {
      let p = cursor;
      for (let c = 0; c < countPrefix; c++) p = bigWordEnd(text, p);
      return move(p, 'E');
    }
    case '0': case 'Home': return move(getLineSpan(text, cursor).start, '0');
    case '^': case '_': {
      const { start, end } = getLineSpan(text, cursor);
      let i = start;
      while (i < end && (text[i] === ' ' || text[i] === '\t')) i++;
      return move(i, key);
    }
    case '$': case 'End': {
      const { start, end } = getLineSpan(text, cursor);
      return move(Math.max(start, end - (vim.subMode === 'normal' ? 1 : 0)), '$', Number.MAX_SAFE_INTEGER);
    }
    case 'G': {
      let targetPos: number;
      if (hasExplicitCount) {
        targetPos = firstNonBlankOnLine(text, getLineOffset(text, countPrefix - 1));
      } else {
        const lastNl = text.lastIndexOf('\n');
        targetPos = firstNonBlankOnLine(text, lastNl === -1 ? 0 : lastNl + 1);
      }
      return noOp(
        { ...vim, pending: '', desiredCol: null, lastJumpCursor: cursor, lastHudKey: hasExplicitCount ? `${countPrefix}G` : 'G' },
        targetPos,
        true
      );
    }
    case 'g': return noOp({ ...vim, pending: `${hasExplicitCount ? countPrefix : ''}g`, lastHudKey: 'g' }, cursor, true);
    case 'f': case 'F': case 't': case 'T':
      return noOp({ ...vim, pending: `${hasExplicitCount ? countPrefix : ''}${key}`, lastHudKey: key }, cursor, true);
    case '{': {
      const isBlankSpan = (s: number, e: number) => {
        for (let i = s; i < e; i++) {
          const ch = text.charCodeAt(i);
          if (ch !== 32 && ch !== 9 && ch !== 13) return false;
        }
        return true;
      };
      let { start } = getLineSpan(text, cursor);
      let curEnd = start - 1;
      // Skip blank lines immediately above
      while (curEnd >= 0) {
        const prevNl = curEnd === 0 ? -1 : text.lastIndexOf('\n', curEnd - 1);
        const s = prevNl + 1;
        if (!isBlankSpan(s, curEnd)) { start = s; curEnd = prevNl; break; }
        start = s;
        curEnd = prevNl;
      }
      // Walk up through the paragraph to its preceding blank line
      while (curEnd >= 0) {
        const prevNl = curEnd === 0 ? -1 : text.lastIndexOf('\n', curEnd - 1);
        const s = prevNl + 1;
        if (isBlankSpan(s, curEnd)) { start = s; break; }
        start = s;
        curEnd = prevNl;
      }
      return move(Math.max(0, start), '{');
    }
    case '}': {
      const isBlankSpan = (s: number, e: number) => {
        for (let i = s; i < e; i++) {
          const ch = text.charCodeAt(i);
          if (ch !== 32 && ch !== 9 && ch !== 13) return false;
        }
        return true;
      };
      let { end } = getLineSpan(text, cursor);
      let target = end >= text.length ? getLineSpan(text, cursor).start : end + 1;
      let sawNonBlank = false;
      while (target < text.length) {
        const nl = text.indexOf('\n', target);
        const lineEnd = nl === -1 ? text.length : nl;
        const blank = isBlankSpan(target, lineEnd);
        if (!blank) sawNonBlank = true;
        else if (sawNonBlank) break;
        if (nl === -1) break;
        target = nl + 1;
      }
      return move(Math.min(text.length, target), '}');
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
          Math.min(getLineSpan(text, cursor).end, cursor + 1),
          true
        );
      }
      case 'I': {
        const { start, end } = getLineSpan(text, cursor);
        let i = start;
        while (i < end && (text[i] === ' ' || text[i] === '\t')) i++;
        const nextVim = pushUndo(vim, text, cursor);
        return noOp({ ...nextVim, subMode: 'insert', desiredCol: null, lastHudKey: 'I' }, i, true);
      }
      case 'A': {
        const nextVim = pushUndo(vim, text, cursor);
        return noOp(
          { ...nextVim, subMode: 'insert', desiredCol: null, lastHudKey: 'A' },
          getLineSpan(text, cursor).end,
          true
        );
      }
      case 'r': case '>': case '<':
        return noOp({ ...vim, pending: `${hasExplicitCount ? countPrefix : ''}${key}`, lastHudKey: key }, cursor, true);
      case '~': {
        const { start: ls, end: le } = getLineSpan(text, cursor);
        if (cursor >= le) return noOp({ ...vim, pending: '', lastHudKey: '~' }, cursor, true);
        const toggleLen = Math.min(countPrefix, le - cursor);
        const flipped = text
          .slice(cursor, cursor + toggleLen)
          .split('')
          .map((ch) => (ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase()))
          .join('');
        const nextVim = pushUndo(vim, text, cursor);
        const nextText = text.slice(0, cursor) + flipped + text.slice(cursor + toggleLen);
        const nextCur = Math.min(Math.max(ls, le - 1), cursor + toggleLen);
        return {
          handled: true,
          text: nextText,
          cursor: nextCur,
          selectionStart: nextCur,
          selectionEnd: nextCur,
          vim: { ...nextVim, pending: '', desiredCol: null, lastHudKey: hasExplicitCount ? `${countPrefix}~` : '~' },
        };
      }
      case 'X': {
        const { start } = getLineSpan(text, cursor);
        if (cursor <= start) return noOp({ ...vim, pending: '', lastHudKey: 'X' }, cursor, true);
        const delLen = Math.min(countPrefix, cursor - start);
        const nextVim = pushUndo(vim, text, cursor);
        const deleted = text.slice(cursor - delLen, cursor);
        const nextText = text.slice(0, cursor - delLen) + text.slice(cursor);
        const nextCur = cursor - delLen;
        return {
          handled: true,
          text: nextText,
          cursor: nextCur,
          selectionStart: nextCur,
          selectionEnd: nextCur,
          vim: { ...nextVim, pending: '', desiredCol: null, register: deleted, registerLinewise: false, lastHudKey: hasExplicitCount ? `${countPrefix}X` : 'X' },
        };
      }
      case 'o': {
        const { start, end } = getLineSpan(text, cursor);
        const indentMatch = text.slice(start, end).match(/^[ \t]*/);
        const indent = indentMatch ? indentMatch[0] : '';
        const nextVim = pushUndo(vim, text, cursor);
        const nextPos = end + 1 + indent.length;
        return {
          handled: true,
          text: text.slice(0, end) + '\n' + indent + text.slice(end),
          cursor: nextPos,
          selectionStart: nextPos,
          selectionEnd: nextPos,
          vim: { ...nextVim, subMode: 'insert', pending: '', lastHudKey: 'o' },
        };
      }
      case 'O': {
        const { start, end } = getLineSpan(text, cursor);
        const indentMatch = text.slice(start, end).match(/^[ \t]*/);
        const indent = indentMatch ? indentMatch[0] : '';
        const nextVim = pushUndo(vim, text, cursor);
        const nextPos = start + indent.length;
        return {
          handled: true,
          text: text.slice(0, start) + indent + '\n' + text.slice(start),
          cursor: nextPos,
          selectionStart: nextPos,
          selectionEnd: nextPos,
          vim: { ...nextVim, subMode: 'insert', pending: '', lastHudKey: 'O' },
        };
      }
      case 'x': {
        const { start: ls, end: le } = getLineSpan(text, cursor);
        if (cursor >= le) return noOp({ ...vim, pending: '', lastHudKey: 'x' }, cursor, true);
        const delLen = Math.min(countPrefix, le - cursor);
        const nextVim = pushUndo(vim, text, cursor);
        const removed = text.slice(cursor, cursor + delLen);
        const nextText = text.slice(0, cursor) + text.slice(cursor + delLen);
        const newLineEnd = le - delLen;
        const nextCur = Math.min(cursor, Math.max(ls, newLineEnd - 1));
        return {
          handled: true,
          text: nextText,
          cursor: nextCur,
          selectionStart: nextCur,
          selectionEnd: nextCur,
          vim: { ...nextVim, pending: '', desiredCol: null, register: removed, registerLinewise: false, lastHudKey: hasExplicitCount ? `${countPrefix}x` : 'x' },
        };
      }
      case 'd': case 'c': case 'y':
        return noOp({ ...vim, pending: `${hasExplicitCount ? countPrefix : ''}${key}`, lastHudKey: key }, cursor, true);
      case 'D': {
        const { end } = getLineSpan(text, cursor);
        if (cursor === end) {
          return noOp({ ...vim, pending: '', register: '', registerLinewise: false, lastHudKey: 'D' }, cursor, true);
        }
        const slice = text.slice(cursor, end);
        const nextVim = pushUndo(vim, text, cursor);
        const nextText = text.slice(0, cursor) + text.slice(end);
        const nextCursor = Math.max(getLineSpan(nextText, cursor).start, cursor - 1);
        return {
          handled: true,
          text: nextText,
          cursor: nextCursor,
          selectionStart: nextCursor,
          selectionEnd: nextCursor,
          vim: { ...nextVim, desiredCol: null, register: slice, registerLinewise: false, lastHudKey: 'D' },
        };
      }
      case 'C': {
        const { end } = getLineSpan(text, cursor);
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
        const { end } = getLineSpan(text, cursor);
        const slice = text.slice(cursor, end);
        return {
          ...noOp({ ...vim, register: slice, registerLinewise: false, lastHudKey: 'Y' }, cursor, true),
          statusMessage: `Yanked ${slice.length} chars`,
        };
      }
      case 's': {
        const { end } = getLineSpan(text, cursor);
        if (cursor >= end) return noOp({ ...vim, subMode: 'insert', pending: '', lastHudKey: 's' }, cursor, true);
        const delLen = Math.min(countPrefix, end - cursor);
        const nextVim = pushUndo(vim, text, cursor);
        return {
          handled: true,
          text: text.slice(0, cursor) + text.slice(cursor + delLen),
          cursor,
          selectionStart: cursor,
          selectionEnd: cursor,
          vim: { ...nextVim, subMode: 'insert', pending: '', register: text.slice(cursor, cursor + delLen), registerLinewise: false, lastHudKey: hasExplicitCount ? `${countPrefix}s` : 's' },
        };
      }
      case 'S': {
        const { start, end } = getLineSpan(text, cursor);
        const leadingIndent = text.slice(start, end).match(/^[ \t]*/)?.[0] ?? '';
        const nextVim = pushUndo(vim, text, cursor);
        const nextCur = start + leadingIndent.length;
        return {
          handled: true,
          text: text.slice(0, start) + leadingIndent + text.slice(end),
          cursor: nextCur,
          selectionStart: nextCur,
          selectionEnd: nextCur,
          vim: { ...nextVim, subMode: 'insert', pending: '', register: text.slice(start, end) + '\n', registerLinewise: true, lastHudKey: 'S' },
        };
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
        const nextVim = pushUndo(vim, text, cursor);
        return {
          handled: true,
          text: curText,
          cursor: lastJoinPos,
          selectionStart: lastJoinPos,
          selectionEnd: lastJoinPos,
          vim: { ...nextVim, pending: '', desiredCol: null, lastHudKey: hasExplicitCount ? `${countPrefix}J` : 'J' },
        };
      }
      case 'p': case 'P': {
        if (!vim.register) return noOp({ ...vim, pending: '', lastHudKey: key }, cursor, true);
        const nextVim = pushUndo(vim, text, cursor);
        const { start, end } = getLineSpan(text, cursor);
        if (vim.registerLinewise) {
          const clean = vim.register.endsWith('\n') ? vim.register.slice(0, -1) : vim.register;
          const block = Array(countPrefix).fill(clean).join('\n');
          if (key === 'p') {
            const nextText = text.slice(0, end) + '\n' + block + text.slice(end);
            const nextCur = firstNonBlankOnLine(nextText, end + 1);
            return {
              handled: true,
              text: nextText,
              cursor: nextCur,
              selectionStart: nextCur,
              selectionEnd: nextCur,
              vim: { ...nextVim, pending: '', desiredCol: null, lastHudKey: hasExplicitCount ? `${countPrefix}p` : 'p' },
            };
          }
          const nextText = text.slice(0, start) + block + '\n' + text.slice(start);
          const nextCur = firstNonBlankOnLine(nextText, start);
          return {
            handled: true,
            text: nextText,
            cursor: nextCur,
            selectionStart: nextCur,
            selectionEnd: nextCur,
            vim: { ...nextVim, pending: '', desiredCol: null, lastHudKey: hasExplicitCount ? `${countPrefix}P` : 'P' },
          };
        }
        const repeated = vim.register.repeat(countPrefix);
        // Clamp `p` to current line end so pasting on an empty line never spills onto the next line
        const insertAt = key === 'p' ? Math.min(end, cursor + 1) : cursor;
        const nextText = text.slice(0, insertAt) + repeated + text.slice(insertAt);
        const nextCursor = insertAt + Math.max(0, repeated.length - 1);
        return {
          handled: true,
          text: nextText,
          cursor: nextCursor,
          selectionStart: nextCursor,
          selectionEnd: nextCursor,
          vim: { ...nextVim, pending: '', desiredCol: null, lastHudKey: hasExplicitCount ? `${countPrefix}${key}` : key },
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

