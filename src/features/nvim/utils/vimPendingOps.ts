/**
 * @file src/features/nvim/utils/vimPendingOps.ts
 * @description Visual-mode operations, paragraph boundary helpers, and operator-pending
 * sequences (`r`, `f/F/t/T`, `>>`/`<<`, `gg`, `d/c/y` + motions & text objects) for Neovim mode.
 */
import {
  bigWordEnd,
  findMatchingBracket,
  findTextObjectRange,
  getLineBounds,
  getLineOffset,
  getLineSpan,
  getVisualSelection,
  isWordChar,
  nextBigWordStart,
  nextWordStart,
  prevBigWordStart,
  prevWordStart,
  pushUndo,
  VimState,
  VimStepResult,
  wordEnd,
} from './vimTypesAndMotions';
import { firstNonBlankOnLine } from '../vimMarksAndMacros';

export type NoOpFn = (nextVim?: VimState, nextCursor?: number, handled?: boolean) => VimStepResult;

export function isBlankSpan(text: string, s: number, e: number): boolean {
  for (let i = s; i < e; i++) {
    const ch = text.charCodeAt(i);
    if (ch !== 32 && ch !== 9 && ch !== 13) return false;
  }
  return true;
}

export function findParagraphPrev(text: string, cursor: number): number {
  let { start } = getLineSpan(text, cursor);
  let curEnd = start - 1;
  while (curEnd >= 0) {
    const prevNl = curEnd === 0 ? -1 : text.lastIndexOf('\n', curEnd - 1);
    const s = prevNl + 1;
    if (!isBlankSpan(text, s, curEnd)) {
      start = s;
      curEnd = prevNl;
      break;
    }
    start = s;
    curEnd = prevNl;
  }
  while (curEnd >= 0) {
    const prevNl = curEnd === 0 ? -1 : text.lastIndexOf('\n', curEnd - 1);
    const s = prevNl + 1;
    if (isBlankSpan(text, s, curEnd)) {
      start = s;
      break;
    }
    start = s;
    curEnd = prevNl;
  }
  return Math.max(0, start);
}

export function findParagraphNext(text: string, cursor: number): number {
  const { end } = getLineSpan(text, cursor);
  let target = end >= text.length ? getLineSpan(text, cursor).start : end + 1;
  let sawNonBlank = false;
  while (target < text.length) {
    const nl = text.indexOf('\n', target);
    const lineEnd = nl === -1 ? text.length : nl;
    const blank = isBlankSpan(text, target, lineEnd);
    if (!blank) sawNonBlank = true;
    else if (sawNonBlank) break;
    if (nl === -1) break;
    target = nl + 1;
  }
  return Math.min(text.length, target);
}

export function handleVisualModeKey(
  key: string,
  text: string,
  cursor: number,
  vim: VimState,
  hud: string,
  noOp: NoOpFn
): VimStepResult | null {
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
    const nextCursor =
      isLinewise && key !== 'c' && nextText.length > 0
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
      vim: {
        ...vim,
        subMode: 'normal',
        anchor: null,
        pending: '',
        desiredCol: null,
        register: yanked,
        registerLinewise: vim.subMode === 'visual_line',
        lastHudKey: hud,
      },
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
  return null;
}

export function handlePendingSequence(
  pendingOp: string,
  key: string,
  countPrefix: number,
  hasExplicitCount: boolean,
  text: string,
  cursor: number,
  vim: VimState,
  noOp: NoOpFn
): VimStepResult {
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
        if (text[i] === key && --remaining === 0) {
          found = motion === 'f' ? i : Math.max(cursor, i - 1);
          break;
        }
      }
    } else {
      for (let i = cursor - 1; i >= ls; i--) {
        if (text[i] === key && --remaining === 0) {
          found = motion === 'F' ? i : Math.min(cursor, i + 1);
          break;
        }
      }
    }
    const nextFind = { motion, char: key };
    if (found === -1) return noOp({ ...vim, pending: '', lastFind: nextFind, lastHudKey: seq }, cursor, true);
    if (!hasOp) return noOp({ ...vim, pending: '', desiredCol: null, lastFind: nextFind, lastHudKey: seq }, found, true);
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
    let firstNonBlank = getLineOffset(nextText, startLine);
    while (firstNonBlank < nextText.length && (nextText[firstNonBlank] === ' ' || nextText[firstNonBlank] === '\t')) firstNonBlank++;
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
    return { ...noOp({ ...vim, pending: '', lastHudKey: seq }, cursor, true), jumpWikilinkUnderCursor: true };
  }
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
