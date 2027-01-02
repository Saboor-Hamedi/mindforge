/**
 * @file src/features/editor/hooks/cmViewHelpers.ts
 * @description Pure and imperative helpers extracted from `useCodeMirrorView.ts`
 * (Vim caret styling, CM6 diagnostic range mapping, SearchQuery sync, self-cursor
 * echo tracking, minimal external doc sync diffing, keymap, DOM handlers, and
 * update listener) to keep editor lifecycle orchestration clean and under 700 lines.
 */
import React from 'react';
import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { defaultKeymap, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  getSearchQuery,
  SearchQuery,
  selectNextOccurrence,
  setSearchQuery,
} from '@codemirror/search';
import { closeBracketsKeymap } from '@codemirror/autocomplete';
import { Diagnostic as CmDiagnostic } from '@codemirror/lint';
import { AppSettings, CodeDiagnostic, ThemePalette, VimSubMode } from '../../../types';
import { VimState } from '../../../utils/vimEngine';
import { getIdentifierAtOffset } from '../../../utils/symbolNav';
import { hexWithAlpha } from '../../../data/themes';
import { setVisualLinesEffect } from '../cm6/cmExtensions';
import { computeMinimalChange } from '../cm6/editorDiff';
import { setEditorSelectionSnapshot } from '../../agent/editorSelectionStore';
import { LspHoverCardState } from './useEditorIntelligence';

export interface SelfCursorTracker {
  mark: (cur: number) => void;
  consume: (cur: number) => boolean;
  clear: () => void;
}

/**
 * Tracks exact cursor positions recently emitted by CM6 so out-of-order React
 * commits or auto-save re-renders never yank the caret backwards.
 */
export function createSelfCursorTracker(ttlMs = 15000): SelfCursorTracker {
  const map = new Map<number, number>();
  return {
    mark(cur: number) {
      const now = Date.now();
      map.set(cur, now);
      if (map.size > 128) {
        for (const [k, ts] of map) {
          if (now - ts > ttlMs) map.delete(k);
        }
      }
    },
    consume(cur: number): boolean {
      const ts = map.get(cur);
      if (ts === undefined) return false;
      map.delete(cur);
      return Date.now() - ts <= ttlMs;
    },
    clear() {
      map.clear();
    },
  };
}

/**
 * Applies Vim mode CSS classes and caret custom properties directly on `view.dom`
 * for 0ms mode switches without rebuilding the CodeMirror theme.
 */
export function applyVimCaretStyles(
  view: EditorView,
  subMode: VimSubMode,
  caretKind: AppSettings['caretKind'],
  palette: ThemePalette
): void {
  const cl = view.dom.classList;
  cl.remove('mf-vim-normal', 'mf-vim-insert', 'mf-vim-visual', 'mf-vim-visual_line');
  cl.add(`mf-vim-${subMode}`);

  const isLight = Boolean(palette.isLight);
  const isBlockCaret =
    subMode === 'normal' ||
    subMode === 'visual' ||
    subMode === 'visual_line' ||
    (subMode === 'insert' && caretKind === 'block');
  const isUnderlineCaret = subMode === 'insert' && caretKind === 'underline';

  const style = view.dom.style;
  if (isBlockCaret) {
    style.setProperty('--mf-cursor-bl', `0.62em solid ${hexWithAlpha(palette.accent, isLight ? 0.42 : 0.48)}`);
    style.setProperty('--mf-cursor-bb', 'none');
    style.setProperty('--mf-cursor-w', 'auto');
    style.setProperty('--mf-cursor-ml', '0');
  } else if (isUnderlineCaret) {
    style.setProperty('--mf-cursor-bl', 'none');
    style.setProperty('--mf-cursor-bb', `2px solid ${palette.accent}`);
    style.setProperty('--mf-cursor-w', '0.62em');
    style.setProperty('--mf-cursor-ml', '0');
  } else {
    style.setProperty('--mf-cursor-bl', `2px solid ${palette.accent}`);
    style.setProperty('--mf-cursor-bb', 'none');
    style.setProperty('--mf-cursor-w', 'auto');
    style.setProperty('--mf-cursor-ml', '-1px');
  }

  if (subMode !== 'visual_line') {
    cl.remove('mf-select-all');
    view.dispatch({ effects: setVisualLinesEffect.of(null) });
  }
}

/**
 * Maps MindForge `CodeDiagnostic` entries to clamped `@codemirror/lint` diagnostics.
 */
export function buildCmDiagnostics(state: EditorState, diagnostics: CodeDiagnostic[]): CmDiagnostic[] {
  const docLen = state.doc.length;
  const cmDiags: CmDiagnostic[] = [];
  if (docLen <= 0) return cmDiags;

  for (const d of diagnostics) {
    if (d.line < 1 || d.line > state.doc.lines) continue;
    const line = state.doc.line(d.line);
    let from = line.from;
    let to = line.to;
    if (typeof d.col === 'number' && d.col >= 1) {
      const lineLen = line.to - line.from;
      const startOff = Math.min(Math.max(0, d.col - 1), lineLen);
      const endOff =
        typeof d.endCol === 'number' && d.endCol > d.col
          ? Math.min(d.endCol - 1, lineLen)
          : Math.min(startOff + 1, lineLen);
      from = line.from + startOff;
      to = line.from + endOff;
      if (from === to && line.from < line.to) {
        from = Math.max(line.from, line.to - 1);
        to = line.to;
      }
    } else if (d.symbol) {
      const idx = line.text.indexOf(d.symbol);
      if (idx !== -1) {
        from = line.from + idx;
        to = from + d.symbol.length;
      }
    } else {
      const trimmedStart = line.text.search(/\S/);
      if (trimmedStart !== -1) from = line.from + trimmedStart;
    }
    const safeFrom = Math.max(0, Math.min(from, docLen));
    let safeTo = Math.max(safeFrom, Math.min(to, docLen));
    if (safeTo === safeFrom && safeFrom < docLen) {
      safeTo = safeFrom + 1;
    }
    cmDiags.push({
      from: safeFrom,
      to: safeTo,
      severity: d.severity === 'error' ? 'error' : d.severity === 'warning' ? 'warning' : 'info',
      source: d.source,
      message: d.message,
    });
  }

  return cmDiags;
}

/**
 * Computes the minimal CM6 change spec and mapped selection for an external document update.
 */
export function buildExternalDocSyncPatch(
  view: EditorView,
  currentDoc: string,
  nextContent: string,
  fileSwitched: boolean,
  cursorOffset: number
): {
  change: { from: number; to: number; insert: string } | null;
  nextSelection: EditorSelection;
  nextHead: number;
} {
  const clampedCur = Math.max(0, Math.min(cursorOffset, nextContent.length));
  const rawChange = fileSwitched
    ? { from: 0, to: currentDoc.length, insert: nextContent }
    : computeMinimalChange(currentDoc, nextContent);
  const change = rawChange
    ? {
        from: Math.max(0, Math.min(rawChange.from, currentDoc.length)),
        to: Math.max(0, Math.min(rawChange.to, currentDoc.length)),
        insert: rawChange.insert,
      }
    : null;
  if (change && change.to < change.from) change.to = change.from;

  let nextSelection = EditorSelection.single(clampedCur);
  let nextHead = clampedCur;
  if (!fileSwitched) {
    const liveSel = view.state.selection.main;
    if (change) {
      const cs = view.state.changes(change);
      const mappedAnchor = Math.max(0, Math.min(cs.mapPos(liveSel.anchor), nextContent.length));
      const mappedHead = Math.max(0, Math.min(cs.mapPos(liveSel.head), nextContent.length));
      nextSelection =
        mappedAnchor === mappedHead
          ? EditorSelection.single(mappedHead)
          : EditorSelection.single(mappedAnchor, mappedHead);
      nextHead = mappedHead;
    } else {
      nextHead = Math.max(0, Math.min(liveSel.head, nextContent.length));
      nextSelection = EditorSelection.single(nextHead);
    }
  }

  return { change, nextSelection, nextHead };
}

/**
 * Syncs Find/Replace bar state to native `@codemirror/search` and returns updated match stats.
 */
export function syncSearchQueryToView(params: {
  view: EditorView;
  searchOpen: boolean;
  searchInput: string;
  replaceInput: string;
  searchCaseSensitive: boolean;
  searchWholeWord: boolean;
  searchRegex: boolean;
  wasSearchActiveRef: React.MutableRefObject<boolean>;
  lastSearchQueryKeyRef: React.MutableRefObject<string>;
}): { count: number; active: number; error: string | null } {
  const {
    view,
    searchOpen,
    searchInput,
    replaceInput,
    searchCaseSensitive,
    searchWholeWord,
    searchRegex,
    wasSearchActiveRef,
    lastSearchQueryKeyRef,
  } = params;

  if (!searchOpen || !searchInput) {
    const sel = view.state.selection.main;
    const shouldCollapse = wasSearchActiveRef.current && sel.from !== sel.to;
    wasSearchActiveRef.current = false;
    lastSearchQueryKeyRef.current = '';
    view.dispatch({
      effects: setSearchQuery.of(new SearchQuery({ search: '' })),
      ...(shouldCollapse ? { selection: EditorSelection.cursor(sel.from) } : {}),
    });
    return { count: 0, active: 0, error: null };
  }

  const queryKey = JSON.stringify([searchOpen, searchInput, searchCaseSensitive, searchWholeWord, searchRegex]);
  const shouldJumpToMatch = !wasSearchActiveRef.current || queryKey !== lastSearchQueryKeyRef.current;
  wasSearchActiveRef.current = true;
  lastSearchQueryKeyRef.current = queryKey;

  if (searchRegex) {
    try {
      new RegExp(searchInput, searchCaseSensitive ? 'g' : 'gi');
    } catch (err) {
      return { count: 0, active: 0, error: err instanceof Error ? err.message : 'Invalid regex' };
    }
  }

  const query = new SearchQuery({
    search: searchInput,
    caseSensitive: searchCaseSensitive,
    wholeWord: searchWholeWord,
    regexp: searchRegex,
    replace: replaceInput,
  });
  view.dispatch({ effects: setSearchQuery.of(query) });

  const cursorIt = query.getCursor(view.state.doc);
  let count = 0;
  let active = 0;
  let firstMatch: { from: number; to: number } | null = null;
  let targetMatch: { from: number; to: number } | null = null;
  const selFrom = view.state.selection.main.from;
  let step = cursorIt.next();
  while (!step.done && count < 5000) {
    count++;
    if (!firstMatch) firstMatch = { from: step.value.from, to: step.value.to };
    if (!targetMatch && step.value.from >= selFrom) {
      active = count;
      targetMatch = { from: step.value.from, to: step.value.to };
    }
    step = cursorIt.next();
  }
  const chosen = targetMatch ?? firstMatch;
  if (chosen && shouldJumpToMatch) {
    view.dispatch({
      selection: EditorSelection.single(chosen.from, chosen.to),
      effects: EditorView.scrollIntoView(chosen.from, { y: 'center' }),
    });
  }
  return { count, active: active || (count > 0 ? 1 : 0), error: null };
}

/**
 * Counts active matches in the current CM6 SearchQuery after stepping next/prev.
 */
export function countCurrentSearchMatches(view: EditorView): { count: number; active: number } | null {
  const q = getSearchQuery(view.state);
  if (!q.valid || !q.search) return null;
  const it = q.getCursor(view.state.doc);
  let count = 0;
  let active = 0;
  const selFrom = view.state.selection.main.from;
  let step = it.next();
  while (!step.done && count < 5000) {
    count++;
    if (step.value.from === selFrom) active = count;
    step = it.next();
  }
  return { count, active };
}

/**
 * Standard CodeMirror keymap with MindForge's Mod-A full-file visual highlight
 * and protected Ctrl+? shortcut reservation.
 */
export function createMfEditorKeymap() {
  return keymap.of([
    {
      key: 'Mod-a',
      preventDefault: true,
      run: (view) => {
        const docLen = view.state.doc.length;
        if (docLen === 0) return true;
        view.dom.classList.add('mf-select-all');
        view.dispatch({
          selection: EditorSelection.single(0, docLen),
          effects: setVisualLinesEffect.of({ fromLine: 1, toLine: view.state.doc.lines }),
        });
        return true;
      },
    },
    { key: 'Mod-d', run: selectNextOccurrence, preventDefault: true },
    // Reserve Ctrl+? (Ctrl+Shift+/) strictly for Keyboard Shortcuts — never comment
    { key: 'Mod-Shift-/', run: () => true, preventDefault: true },
    { key: 'Mod-?', run: () => true, preventDefault: true },
    ...closeBracketsKeymap,
    ...historyKeymap,
    indentWithTab,
    ...defaultKeymap,
  ]);
}

export function createEditorUpdateListener(params: {
  isApplyingExternalRef: React.MutableRefObject<boolean>;
  vimRef: React.MutableRefObject<VimState>;
  cursorRef: React.MutableRefObject<number>;
  lastReportedCursorRef: React.MutableRefObject<number>;
  activeFilePathRef: React.MutableRefObject<string>;
  scheduleCursorMetrics: () => void;
  scheduleContentSync: (nextCursor: number) => void;
  scheduleCursorSyncRef: React.MutableRefObject<((pos: number) => void) | null>;
}) {
  const {
    isApplyingExternalRef,
    vimRef,
    cursorRef,
    lastReportedCursorRef,
    activeFilePathRef,
    scheduleCursorMetrics,
    scheduleContentSync,
    scheduleCursorSyncRef,
  } = params;

  return EditorView.updateListener.of((update) => {
    if (isApplyingExternalRef.current) return;
    if (update.view.dom.classList.contains('mf-select-all')) {
      const main = update.state.selection.main;
      if (!(main.from === 0 && main.to === update.state.doc.length && update.state.doc.length > 0)) {
        update.view.dom.classList.remove('mf-select-all');
        if (vimRef.current.subMode !== 'visual_line') {
          const liveView = update.view;
          queueMicrotask(() => {
            if (!liveView.dom.classList.contains('mf-select-all') && vimRef.current.subMode !== 'visual_line') {
              liveView.dispatch({ effects: setVisualLinesEffect.of(null) });
            }
          });
        }
      }
    }
    if (update.docChanged) {
      const main = update.state.selection.main;
      const nextCur = main.head;
      cursorRef.current = nextCur;
      lastReportedCursorRef.current = nextCur;
      scheduleCursorMetrics();
      scheduleContentSync(nextCur);
      if (main.from !== main.to) {
        const sLine = update.state.doc.lineAt(main.from).number;
        const eLine = update.state.doc.lineAt(main.to).number;
        setEditorSelectionSnapshot({
          filePath: activeFilePathRef.current,
          startLine: sLine,
          endLine: eLine,
          text: update.state.sliceDoc(main.from, main.to),
        });
      } else {
        setEditorSelectionSnapshot(null);
      }
    } else if (update.selectionSet) {
      const main = update.state.selection.main;
      const nextCur = main.head;
      if (main.from !== main.to) {
        const sLine = update.state.doc.lineAt(main.from).number;
        const eLine = update.state.doc.lineAt(main.to).number;
        setEditorSelectionSnapshot({
          filePath: activeFilePathRef.current,
          startLine: sLine,
          endLine: eLine,
          text: update.state.sliceDoc(main.from, main.to),
        });
      } else {
        setEditorSelectionSnapshot(null);
      }
      if (nextCur !== cursorRef.current) {
        if (main.from !== main.to) {
          cursorRef.current = nextCur;
          lastReportedCursorRef.current = nextCur;
          scheduleCursorMetrics();
        } else {
          scheduleCursorSyncRef.current?.(nextCur);
        }
      }
    }
  });
}

export function createEditorDomEventHandlers(params: {
  containerRef: React.MutableRefObject<HTMLDivElement | null>;
  hoverTimerRef: React.MutableRefObject<number | null>;
  wikilinksRef: React.MutableRefObject<Array<{ target: string; start: number; end: number; inComment: boolean }>>;
  jumpToDefRef: React.MutableRefObject<(realOffset: number, fallbackSymbol?: string) => Promise<void>>;
  triggerHoverRef: React.MutableRefObject<(realOffset: number, left: number, top: number, quiet?: boolean) => Promise<boolean>>;
  showPopoverRef: React.MutableRefObject<(target: string, x: number, y: number, inComment: boolean, pinned: boolean) => void>;
  onOpenWikilinkRef: React.MutableRefObject<(target: string) => void>;
  onFocusPaneRef: React.MutableRefObject<(() => void) | undefined>;
  setLspHoverCard: React.Dispatch<React.SetStateAction<LspHoverCardState | null>>;
  scheduleHidePopover: () => void;
  scheduleHideHoverCard?: () => void;
}) {
  const {
    containerRef,
    hoverTimerRef,
    wikilinksRef,
    jumpToDefRef,
    triggerHoverRef,
    showPopoverRef,
    onOpenWikilinkRef,
    onFocusPaneRef,
    setLspHoverCard,
    scheduleHidePopover,
    scheduleHideHoverCard,
  } = params;

  return EditorView.domEventHandlers({
    mousedown: (e, view) => {
      onFocusPaneRef.current?.();
      setLspHoverCard(null);
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        if (pos !== null) {
          const wikiHit = wikilinksRef.current.find((w) => pos >= w.start && pos <= w.end);
          if (wikiHit) {
            e.preventDefault();
            onOpenWikilinkRef.current(wikiHit.target);
            return true;
          }
          const line = view.state.doc.lineAt(pos);
          const ident = getIdentifierAtOffset(line.text, pos - line.from);
          if (ident) {
            e.preventDefault();
            void jumpToDefRef.current(pos, ident.name);
            return true;
          }
        }
      }
      return false;
    },
    mousemove: (e, view) => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
        hoverTimerRef.current = null;
      }
      const clientX = e.clientX;
      const clientY = e.clientY;
      hoverTimerRef.current = window.setTimeout(() => {
        hoverTimerRef.current = null;
        const pos = view.posAtCoords({ x: clientX, y: clientY });
        if (pos === null) return;
        const wikiHit = wikilinksRef.current.find((w) => pos >= w.start && pos <= w.end);
        if (wikiHit) {
          showPopoverRef.current(wikiHit.target, clientX, clientY + 8, wikiHit.inComment, false);
          return;
        }
        const line = view.state.doc.lineAt(pos);
        const rel = pos - line.from;
        const ch = line.text[rel] ?? line.text[rel - 1] ?? '';
        const isHoverableToken =
          Boolean(getIdentifierAtOffset(line.text, rel)) ||
          /[A-Za-z0-9_./"'`-]/i.test(ch);
        if (!isHoverableToken) return;
        const cRect = containerRef.current?.getBoundingClientRect();
        const left = cRect ? clientX - cRect.left : 60;
        const top = cRect ? clientY - cRect.top + 22 : 60;
        void triggerHoverRef.current(pos, left, top, true);
      }, 260);
      return false;
    },
    mouseleave: (e) => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
        hoverTimerRef.current = null;
      }
      const rel = e.relatedTarget as HTMLElement | null;
      if (!rel?.closest?.('[data-lsp-hover-card="true"]')) {
        if (scheduleHideHoverCard) scheduleHideHoverCard();
        else setLspHoverCard(null);
      }
      scheduleHidePopover();
      return false;
    },
  });
}
