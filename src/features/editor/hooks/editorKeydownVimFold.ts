/**
 * @file src/features/editor/hooks/editorKeydownVimFold.ts
 * @description Fold-aware Visual/Normal Vim operator helpers, visual line range
 * computation, clipboard write, keybinding cache matcher, and debounced Insert
 * autocomplete trigger extracted from `useEditorKeydown.ts`.
 */
import React from 'react';
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { AppSettings } from '../../../types';
import { normalizeKeyCombo } from '../../../utils/vscodeImport';
import { VimState } from '../../../utils/vimEngine';
import { getVisualSelection } from '../../nvim/utils/vimTypesAndMotions';
import { setVisualLinesEffect } from '../cm6/cmExtensions';
import {
  computeMinimalChange,
  expandLineRangeForFolds,
  getFoldedBlockAtLine,
  getLinewiseDeleteRange,
} from '../cm6/editorDiff';
import { CursorEchoEntry, recordCursorEchoEntry } from '../cm6/editorEchoGuard';
import { AutocompleteState } from './useEditorIntelligence';

export function writeToSystemClipboard(text: string): void {
  if (!text) return;
  try {
    void navigator.clipboard?.writeText(text).catch(() => {});
  } catch {
    // ignore clipboard errors in restricted iframes
  }
}

export interface KeybindingMapCache {
  source: AppSettings['keybindings'] | null;
  byCombo: Map<string, AppSettings['keybindings'][number]['id']>;
  boundIds: Set<AppSettings['keybindings'][number]['id']>;
}

export function matchesKeybindingAction(
  cacheRef: React.MutableRefObject<KeybindingMapCache>,
  kbs: AppSettings['keybindings'],
  pressedCombo: string,
  id: AppSettings['keybindings'][number]['id'],
  fallback: string
): boolean {
  if (!pressedCombo) return false;
  if (cacheRef.current.source !== kbs) {
    const byCombo = new Map<string, AppSettings['keybindings'][number]['id']>();
    const boundIds = new Set<AppSettings['keybindings'][number]['id']>();
    for (let i = 0; i < kbs.length; i++) {
      const kb = kbs[i];
      boundIds.add(kb.id);
      const norm = normalizeKeyCombo(kb.keys);
      if (norm && !byCombo.has(norm)) byCombo.set(norm, kb.id);
    }
    cacheRef.current = { source: kbs, byCombo, boundIds };
  }
  const { byCombo, boundIds } = cacheRef.current;
  const owner = byCombo.get(pressedCombo);
  if (owner) return owner === id;
  return !boundIds.has(id) && normalizeKeyCombo(fallback) === pressedCombo;
}

/**
 * Shared debounced Insert-mode autocomplete trigger used by both the fast typing
 * hot path and the fallback insert-mode handler.
 */
export function scheduleInsertAutocomplete(params: {
  key: string;
  acTimerRef: React.MutableRefObject<number | null>;
  viewRef: React.MutableRefObject<EditorView | null>;
  updateAutocompleteAt: (docText: string, offset: number, forceManual?: boolean) => void;
  hasOpenAutocomplete: boolean;
  onDismiss: () => void;
}): void {
  const { key, acTimerRef, viewRef, updateAutocompleteAt, hasOpenAutocomplete, onDismiss } = params;
  const isImmediateTrigger =
    key === '!' ||
    key === '.' ||
    key === '<' ||
    key === ':' ||
    key === '*' ||
    (key >= '0' && key <= '9');

  if (key.length === 1 && /[A-Za-z0-9_$.\/[\]<:!#@*+>-]/.test(key)) {
    if (acTimerRef.current !== null) window.clearTimeout(acTimerRef.current);
    acTimerRef.current = window.setTimeout(() => {
      acTimerRef.current = null;
      const liveView = viewRef.current;
      if (!liveView) return;
      const head = liveView.state.selection.main.head;
      if (!isImmediateTrigger) {
        const line = liveView.state.doc.lineAt(head);
        const lineBefore = line.text.slice(0, head - line.from);
        if (!/[A-Za-z0-9_]{2,}$|[!.<:*\/[\]-]$/.test(lineBefore)) {
          if (hasOpenAutocomplete) onDismiss();
          return;
        }
      }
      updateAutocompleteAt(liveView.state.doc.toString(), head, false);
    }, isImmediateTrigger ? 40 : 180);
  } else if (key === 'Backspace' && hasOpenAutocomplete) {
    if (acTimerRef.current !== null) window.clearTimeout(acTimerRef.current);
    acTimerRef.current = window.setTimeout(() => {
      acTimerRef.current = null;
      const liveView = viewRef.current;
      if (!liveView) return;
      updateAutocompleteAt(liveView.state.doc.toString(), liveView.state.selection.main.head, false);
    }, 120);
  } else if (key === ' ' || key === ';' || key === ',') {
    if (acTimerRef.current !== null) {
      window.clearTimeout(acTimerRef.current);
      acTimerRef.current = null;
    }
    if (hasOpenAutocomplete) onDismiss();
  }
}

export function copyActiveVisualSelection(params: {
  view: EditorView;
  vim: VimState;
  cursorPos: number;
  onStatusToast: (msg: string) => void;
}): void {
  const { view, vim, cursorPos, onStatusToast } = params;
  const docStr = view.state.doc.toString();
  const clampedCur = Math.max(0, Math.min(cursorPos, docStr.length));
  let copied = '';
  if (vim.subMode === 'visual_line') {
    const anchorPos = Math.max(0, Math.min(vim.anchor ?? clampedCur, docStr.length));
    const expanded = expandLineRangeForFolds(
      view.state,
      view.state.doc.lineAt(anchorPos).number,
      view.state.doc.lineAt(clampedCur).number
    );
    const delRange = getLinewiseDeleteRange(view.state, expanded.startLine, expanded.endLine);
    copied = docStr.slice(delRange.sliceFrom, delRange.sliceTo);
  } else {
    const [selS, selE] = getVisualSelection(docStr, vim.subMode, vim.anchor, clampedCur);
    copied = docStr.slice(selS, selE);
  }
  if (copied) {
    writeToSystemClipboard(copied);
    onStatusToast(`Copied ${copied.length} chars`);
  }
}

export function computeVisualLinesRange(
  view: EditorView,
  docStr: string,
  nextDoc: string,
  anchor: number | null,
  nextCur: number
): { fromLine: number; toLine: number } {
  const anchorPos = Math.max(0, Math.min(anchor ?? nextCur, nextDoc.length));
  if (nextDoc === docStr) {
    const l1 = view.state.doc.lineAt(anchorPos).number;
    const l2 = view.state.doc.lineAt(nextCur).number;
    const expanded = expandLineRangeForFolds(view.state, l1, l2);
    return { fromLine: expanded.startLine, toLine: expanded.endLine };
  }
  const countLine = (offset: number) => {
    let ln = 1;
    for (let i = 0; i < offset; i++) if (nextDoc.charCodeAt(i) === 10) ln++;
    return ln;
  };
  const l1 = countLine(anchorPos);
  const l2 = countLine(nextCur);
  return { fromLine: Math.min(l1, l2), toLine: Math.max(l1, l2) };
}

interface FoldOpSharedArgs {
  e: React.KeyboardEvent<HTMLDivElement>;
  view: EditorView;
  docStr: string;
  curPos: number;
  currentVim: VimState;
  isApplyingExternalRef: React.MutableRefObject<boolean>;
  contentRef: React.MutableRefObject<string>;
  cursorRef: React.MutableRefObject<number>;
  lastReportedCursorRef: React.MutableRefObject<number>;
  vimRef: React.MutableRefObject<VimState>;
  pendingCursorEchoesRef: React.MutableRefObject<CursorEchoEntry[]>;
  recordDocEcho: (text: string, cur: number) => void;
  onChangeContentRef: React.MutableRefObject<(nextContent: string, nextCursor?: number) => void>;
  onCursorChangeRef: React.MutableRefObject<(nextCursor: number, scrollPct: number) => void>;
  onVimChangeRef: React.MutableRefObject<(nextVim: VimState) => void>;
  onStatusToastRef: React.MutableRefObject<(msg: string) => void>;
}

/**
 * Handles fold-aware Visual / Visual-Line operators (`d`, `x`, `c`, `y`, `>`, `<`)
 * so operating on a folded block includes all folded lines.
 */
export function tryHandleFoldAwareVisualOp(args: FoldOpSharedArgs): boolean {
  const {
    e,
    view,
    docStr,
    curPos,
    currentVim,
    isApplyingExternalRef,
    contentRef,
    cursorRef,
    lastReportedCursorRef,
    vimRef,
    pendingCursorEchoesRef,
    recordDocEcho,
    onChangeContentRef,
    onCursorChangeRef,
    onVimChangeRef,
    onStatusToastRef,
  } = args;

  const anchorPos = Math.max(0, Math.min(currentVim.anchor ?? curPos, docStr.length));
  const anchorLine = view.state.doc.lineAt(anchorPos).number;
  const cursorLine = view.state.doc.lineAt(curPos).number;
  const expanded = expandLineRangeForFolds(view.state, anchorLine, cursorLine);
  if (!expanded.hasFolds) return false;

  e.preventDefault();
  e.stopPropagation();
  const totalLines = expanded.endLine - expanded.startLine + 1;
  const delRange = getLinewiseDeleteRange(view.state, expanded.startLine, expanded.endLine);
  const blockText = docStr.slice(delRange.sliceFrom, delRange.sliceTo);
  writeToSystemClipboard(blockText);

  if (e.key === 'y') {
    const nextCur = expanded.from;
    isApplyingExternalRef.current = true;
    view.dispatch({
      selection: EditorSelection.cursor(nextCur),
      effects: [setVisualLinesEffect.of(null)],
    });
    isApplyingExternalRef.current = false;
    cursorRef.current = nextCur;
    lastReportedCursorRef.current = nextCur;
    const nextVim: VimState = {
      ...currentVim,
      subMode: 'normal',
      anchor: null,
      pending: '',
      desiredCol: null,
      register: blockText,
      registerLinewise: true,
      lastHudKey: 'y',
    };
    vimRef.current = nextVim;
    const yankPct =
      view.state.doc.lines > 1
        ? Math.round(((view.state.doc.lineAt(nextCur).number - 1) / (view.state.doc.lines - 1)) * 100)
        : 0;
    recordCursorEchoEntry(pendingCursorEchoesRef.current, nextCur);
    onCursorChangeRef.current(nextCur, yankPct);
    onVimChangeRef.current(nextVim);
    onStatusToastRef.current(`Yanked ${totalLines} lines (incl. folded block)`);
    return true;
  }

  if (e.key === '>' || e.key === '<') {
    const allLines = docStr.split('\n');
    for (let ln = expanded.startLine; ln <= expanded.endLine; ln++) {
      const idx = ln - 1;
      if (e.key === '>') {
        if (allLines[idx].length > 0) allLines[idx] = '    ' + allLines[idx];
      } else {
        allLines[idx] = allLines[idx].replace(/^(?: {1,4}|\t)/, '');
      }
    }
    const nextDoc = allLines.join('\n');
    const diff = computeMinimalChange(docStr, nextDoc);
    const nextCur = Math.max(0, Math.min(expanded.from, nextDoc.length));
    isApplyingExternalRef.current = true;
    view.dispatch({
      ...(diff ? { changes: diff } : {}),
      selection: EditorSelection.cursor(nextCur),
      effects: [
        setVisualLinesEffect.of(null),
        EditorView.scrollIntoView(nextCur, { y: 'nearest' }),
      ],
    });
    isApplyingExternalRef.current = false;
    contentRef.current = nextDoc;
    cursorRef.current = nextCur;
    lastReportedCursorRef.current = nextCur;
    const nextVim: VimState = {
      ...currentVim,
      subMode: 'normal',
      anchor: null,
      pending: '',
      desiredCol: null,
      lastHudKey: e.key,
    };
    vimRef.current = nextVim;
    recordDocEcho(nextDoc, nextCur);
    onChangeContentRef.current(nextDoc, nextCur);
    onVimChangeRef.current(nextVim);
    return true;
  }

  const replaceFrom = e.key === 'c' ? expanded.from : delRange.from;
  const replaceTo = e.key === 'c' ? expanded.to : delRange.to;
  const nextDoc = docStr.slice(0, replaceFrom) + docStr.slice(replaceTo);
  const nextCur = Math.max(0, Math.min(replaceFrom, nextDoc.length));
  isApplyingExternalRef.current = true;
  view.dispatch({
    changes: { from: replaceFrom, to: replaceTo, insert: '' },
    selection: EditorSelection.cursor(nextCur),
    effects: [
      setVisualLinesEffect.of(null),
      EditorView.scrollIntoView(nextCur, { y: 'nearest' }),
    ],
  });
  isApplyingExternalRef.current = false;
  contentRef.current = nextDoc;
  cursorRef.current = nextCur;
  lastReportedCursorRef.current = nextCur;
  const nextVim: VimState = {
    ...currentVim,
    subMode: e.key === 'c' ? 'insert' : 'normal',
    anchor: null,
    pending: '',
    desiredCol: null,
    register: blockText,
    registerLinewise: true,
    lastHudKey: e.key,
  };
  vimRef.current = nextVim;
  recordDocEcho(nextDoc, nextCur);
  onChangeContentRef.current(nextDoc, nextCur);
  onVimChangeRef.current(nextVim);
  onStatusToastRef.current(
    `${e.key === 'c' ? 'Changed' : 'Deleted'} ${totalLines} lines (incl. folded block)`
  );
  return true;
}

/**
 * Handles fold-aware Normal-mode `dd`, `yy`, `cc`, and `D` operators on folded blocks.
 */
export function tryHandleFoldAwareNormalOp(args: FoldOpSharedArgs): boolean {
  const {
    e,
    view,
    docStr,
    curPos,
    currentVim,
    isApplyingExternalRef,
    contentRef,
    cursorRef,
    lastReportedCursorRef,
    vimRef,
    recordDocEcho,
    onChangeContentRef,
    onVimChangeRef,
    onStatusToastRef,
  } = args;

  const curLine = view.state.doc.lineAt(curPos);
  const fold = getFoldedBlockAtLine(view.state, curLine.number);
  if (!fold) return false;

  e.preventDefault();
  e.stopPropagation();
  const totalFoldLines = fold.endLine - fold.startLine + 1;
  const isDeleteToEol = !currentVim.pending && e.key === 'D';
  const delFrom = isDeleteToEol ? curPos : fold.from;
  const hasTrailingNl = !isDeleteToEol && fold.to < docStr.length;
  const delTo = isDeleteToEol ? fold.to : hasTrailingNl ? fold.to + 1 : fold.to;
  const effectiveFrom = !isDeleteToEol && !hasTrailingNl && delFrom > 0 ? delFrom - 1 : delFrom;
  const blockText = docStr.slice(delFrom, delTo);
  writeToSystemClipboard(blockText);

  if (e.key === 'y') {
    const nextVim: VimState = {
      ...currentVim,
      pending: '',
      register: blockText,
      registerLinewise: true,
      lastHudKey: 'yy',
    };
    vimRef.current = nextVim;
    onVimChangeRef.current(nextVim);
    onStatusToastRef.current(`Yanked folded block (${totalFoldLines} lines)`);
    return true;
  }

  const replaceTo = e.key === 'c' ? fold.to : delTo;
  const replaceFrom = e.key === 'c' ? fold.from : effectiveFrom;
  const nextDoc = docStr.slice(0, replaceFrom) + docStr.slice(replaceTo);
  const nextCur = Math.max(0, Math.min(replaceFrom, nextDoc.length));
  isApplyingExternalRef.current = true;
  view.dispatch({
    changes: { from: replaceFrom, to: replaceTo, insert: '' },
    selection: EditorSelection.cursor(nextCur),
    effects: EditorView.scrollIntoView(nextCur, { y: 'nearest' }),
  });
  isApplyingExternalRef.current = false;
  contentRef.current = nextDoc;
  cursorRef.current = nextCur;
  lastReportedCursorRef.current = nextCur;
  const nextVim: VimState = {
    ...currentVim,
    subMode: e.key === 'c' ? 'insert' : 'normal',
    pending: '',
    register: blockText,
    registerLinewise: !isDeleteToEol,
    lastHudKey: isDeleteToEol ? 'D' : `${e.key}${e.key}`,
  };
  vimRef.current = nextVim;
  recordDocEcho(nextDoc, nextCur);
  onChangeContentRef.current(nextDoc, nextCur);
  onVimChangeRef.current(nextVim);
  onStatusToastRef.current(
    `${e.key === 'c' ? 'Changed' : 'Deleted'} folded block (${totalFoldLines} lines)`
  );
  return true;
}

export type { AutocompleteState };
