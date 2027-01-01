/**
 * @file src/features/editor/hooks/useCodeMirrorView.ts
 * @description Manages the CodeMirror 6 EditorView lifecycle for CodeEditor:
 *  - One-time EditorState/EditorView mount with auto-focus on boot
 *  - Live Compartment reconfiguration (theme, language, line numbers, wrap, tabSize, twilight, markup)
 *  - External document, cursor, breakpoint, debug-line, gutter-test, and diagnostic sync
 *  - Native @codemirror/search Find & Replace query sync and match navigation
 * @calledBy src/components/CodeEditor.tsx
 */
import React, { useCallback, useEffect, useRef } from 'react';
import { Compartment, EditorSelection, EditorState } from '@codemirror/state';
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  rectangularSelection,
} from '@codemirror/view';
import { bracketMatching, indentOnInput, indentUnit } from '@codemirror/language';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  findNext,
  findPrevious,
  getSearchQuery,
  highlightSelectionMatches,
  replaceAll,
  replaceNext,
  search,
  SearchQuery,
  selectNextOccurrence,
  setSearchQuery,
} from '@codemirror/search';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { Diagnostic as CmDiagnostic, setDiagnostics as setCmDiagnostics } from '@codemirror/lint';
import { AppSettings, CodeDiagnostic, FileWithPath, ThemePalette } from '../../../types';
import { VimState } from '../../../utils/vimEngine';
import { getIdentifierAtOffset } from '../../../utils/symbolNav';
import { hexWithAlpha } from '../../../data/themes';
import { buildMfEditorTheme } from '../cm6/cmTheme';
import { getCmLanguageExtension } from '../cm6/cmLanguages';
import {
  createBreakpointGutter,
  createDimInactiveLines,
  createIndentGuides,
  createInlineMarkupPlugin,
  createMfFolding,
  createMfLineNumbers,
  createTestGutter,
  debugLineDecorations,
  inlineDiagnosticsDecorations,
  setBreakpointsEffect,
  setDebugLineEffect,
  setDiagnosticsEffect,
  setGutterTestsEffect,
  setVisualLinesEffect,
  visualLinesDecorations,
} from '../cm6/cmExtensions';
import { computeMinimalChange } from '../cm6/editorDiff';
import { getEditorPerfProfile } from '../cm6/largeFileGuard';
import { createMergeConflictExtension } from '../cm6/mergeConflictExtension';
import { createGitDiffGutter, setGitBaselineEffect } from '../cm6/gitGutterExtension';
import { createBracketPairColorizer } from '../cm6/bracketColorizerExtension';
import {
  consumeMatchingCursorEcho,
  consumeMatchingDocEcho,
  CursorEchoEntry,
  DocEchoEntry,
  recordCursorEchoEntry,
  recordDocEchoEntry,
} from '../cm6/editorEchoGuard';
import { LspHoverCardState } from './useEditorIntelligence';
import { reportAppError } from '../../errors/GlobalErrorBell';
import { useEditorStore } from '../../../stores/useEditorStore';
import { setEditorSelectionSnapshot } from '../../agent/editorSelectionStore';

interface UseCodeMirrorViewArgs {
  file: FileWithPath;
  settings: AppSettings;
  palette: ThemePalette;
  effectiveFontSize: number;
  resolvedTabSize?: number;
  resolvedIndentStyle?: 'space' | 'tab';
  savedContentBaseline?: string;
  cursor: number;
  vim: VimState;
  highlightTodos: boolean;
  editorFocusSignal: number;
  breakpoints: number[];
  debugActiveLine: number | null;
  gutterTests: Array<{ id: string; name: string; line: number; status: 'idle' | 'running' | 'pass' | 'fail' }>;
  diagnostics: CodeDiagnostic[];
  searchOpen: boolean;
  searchInput: string;
  replaceInput: string;
  searchCaseSensitive: boolean;
  searchWholeWord: boolean;
  searchRegex: boolean;
  containerRef: React.MutableRefObject<HTMLDivElement | null>;
  cmHostRef: React.MutableRefObject<HTMLDivElement | null>;
  viewRef: React.MutableRefObject<EditorView | null>;
  isApplyingExternalRef: React.MutableRefObject<boolean>;
  lastFileIdRef: React.MutableRefObject<string>;
  vimRef: React.MutableRefObject<VimState>;
  cursorRef: React.MutableRefObject<number>;
  contentRef: React.MutableRefObject<string>;
  settingsRef: React.MutableRefObject<AppSettings>;
  hoverTimerRef: React.MutableRefObject<number | null>;
  hidePopoverTimerRef: React.MutableRefObject<number | null>;
  cursorSyncRafRef: React.MutableRefObject<number | null>;
  lastReportedCursorRef: React.MutableRefObject<number>;
  pendingDocEchoesRef: React.MutableRefObject<DocEchoEntry[]>;
  pendingCursorEchoesRef: React.MutableRefObject<CursorEchoEntry[]>;
  wikilinksRef: React.MutableRefObject<Array<{ target: string; start: number; end: number; inComment: boolean }>>;
  jumpToDefRef: React.MutableRefObject<(realOffset: number, fallbackSymbol?: string) => Promise<void>>;
  triggerHoverRef: React.MutableRefObject<(realOffset: number, left: number, top: number, quiet?: boolean) => Promise<boolean>>;
  showPopoverRef: React.MutableRefObject<(target: string, x: number, y: number, inComment: boolean, pinned: boolean) => void>;
  onChangeContentRef: React.MutableRefObject<(nextContent: string, nextCursor?: number) => void>;
  onCursorChangeRef: React.MutableRefObject<(nextCursor: number, scrollPct: number) => void>;
  onOpenWikilinkRef: React.MutableRefObject<(target: string) => void>;
  onStatusToastRef: React.MutableRefObject<(msg: string) => void>;
  onToggleBreakpointRef: React.MutableRefObject<((line1Based: number) => void) | undefined>;
  onRunSingleTestRef: React.MutableRefObject<((testId: string) => void) | undefined>;
  onFocusPaneRef: React.MutableRefObject<(() => void) | undefined>;
  onFastDocChangeRef?: React.MutableRefObject<(nextText: string) => void>;
  setLspHoverCard: React.Dispatch<React.SetStateAction<LspHoverCardState | null>>;
  setMatchStats: React.Dispatch<React.SetStateAction<{ count: number; active: number; error: string | null }>>;
  scheduleHidePopover: () => void;
  scheduleHideHoverCard?: () => void;
}

export function useCodeMirrorView({
  file,
  settings,
  palette,
  effectiveFontSize,
  resolvedTabSize,
  resolvedIndentStyle,
  savedContentBaseline,
  cursor,
  vim,
  highlightTodos,
  editorFocusSignal,
  breakpoints,
  debugActiveLine,
  gutterTests,
  diagnostics,
  searchOpen,
  searchInput,
  replaceInput,
  searchCaseSensitive,
  searchWholeWord,
  searchRegex,
  containerRef,
  cmHostRef,
  viewRef,
  isApplyingExternalRef,
  lastFileIdRef,
  vimRef,
  cursorRef,
  contentRef,
  settingsRef,
  hoverTimerRef,
  hidePopoverTimerRef,
  cursorSyncRafRef,
  lastReportedCursorRef,
  pendingDocEchoesRef,
  pendingCursorEchoesRef,
  wikilinksRef,
  jumpToDefRef,
  triggerHoverRef,
  showPopoverRef,
  onChangeContentRef,
  onCursorChangeRef,
  onOpenWikilinkRef,
  onStatusToastRef,
  onToggleBreakpointRef,
  onRunSingleTestRef,
  onFocusPaneRef,
  onFastDocChangeRef,
  setLspHoverCard,
  setMatchStats,
  scheduleHidePopover,
  scheduleHideHoverCard,
}: UseCodeMirrorViewArgs) {
  const activeFilePathRef = useRef(file.path);
  activeFilePathRef.current = file.path;
  // Dynamic CM6 Compartments (reconfigure in place without rebuilding EditorView)
  const themeComp = useRef(new Compartment()).current;
  const langComp = useRef(new Compartment()).current;
  const lineNumbersComp = useRef(new Compartment()).current;
  const wrapComp = useRef(new Compartment()).current;
  const tabSizeComp = useRef(new Compartment()).current;
  const activeLineComp = useRef(new Compartment()).current;
  const dimComp = useRef(new Compartment()).current;
  const markupComp = useRef(new Compartment()).current;
  const indentComp = useRef(new Compartment()).current;
  const mergeConflictComp = useRef(new Compartment()).current;
  const gitGutterComp = useRef(new Compartment()).current;
  const bracketColorComp = useRef(new Compartment()).current;
  const scheduleCursorSyncRef = useRef<((pos: number) => void) | null>(null);
  const contentSyncTimerRef = useRef<number | null>(null);
  const fastDiagTimerRef = useRef<number | null>(null);
  const metricsRafRef = useRef<number | null>(null);
  const pendingContentSyncRef = useRef<{ cursor: number } | null>(null);
  // Only treat an actual cursor prop change as an external navigation request.
  // The parent may re-render for diagnostics, streaming, or other state while the
  // throttled cursor report is pending; replaying that unchanged prop snaps CM6 back.
  const previousCursorPropRef = useRef(cursor);
  // Exact self-emitted cursor positions (never wiped out by out-of-order FIFO splice)
  // so delayed React commits or auto-save re-renders never yank the caret backwards.
  const selfEmittedCursorsRef = useRef<Map<number, number>>(new Map());
  const SELF_CURSOR_TTL_MS = 15000;

  const markSelfCursor = (cur: number) => {
    const now = Date.now();
    const map = selfEmittedCursorsRef.current;
    map.set(cur, now);
    if (map.size > 128) {
      for (const [k, ts] of map) {
        if (now - ts > SELF_CURSOR_TTL_MS) map.delete(k);
      }
    }
  };

  const consumeSelfCursor = (cur: number): boolean => {
    const map = selfEmittedCursorsRef.current;
    const ts = map.get(cur);
    if (ts === undefined) return false;
    map.delete(cur);
    return Date.now() - ts <= SELF_CURSOR_TTL_MS;
  };

  const recordEchoDoc = (text: string, cur: number) => {
    recordDocEchoEntry(pendingDocEchoesRef.current, pendingCursorEchoesRef.current, text, cur);
    markSelfCursor(cur);
  };

  const recordEchoCursor = (cur: number) => {
    recordCursorEchoEntry(pendingCursorEchoesRef.current, cur);
    markSelfCursor(cur);
  };

  const scheduleCursorMetrics = useCallback(() => {
    if (metricsRafRef.current !== null) return;
    metricsRafRef.current = window.requestAnimationFrame(() => {
      metricsRafRef.current = null;
      const liveView = viewRef.current;
      if (!liveView) return;
      const safeCur = Math.max(0, Math.min(cursorRef.current, liveView.state.doc.length));
      const lineObj = liveView.state.doc.lineAt(safeCur);
      const totalLines = Math.max(1, liveView.state.doc.lines);
      const pct = totalLines <= 1 ? 0 : Math.round(((lineObj.number - 1) / (totalLines - 1)) * 100);
      useEditorStore.getState().setCursorMetrics({
        cursorOffset: safeCur,
        row: lineObj.number,
        col: safeCur - lineObj.from + 1,
        scrollPct: pct,
        lineCount: totalLines,
        charCount: liveView.state.doc.length,
      });
    });
  }, [viewRef, cursorRef]);

  scheduleCursorSyncRef.current = (nextCur: number) => {
    cursorRef.current = nextCur;
    lastReportedCursorRef.current = nextCur;
    scheduleCursorMetrics();
    if (cursorSyncRafRef.current === null) {
      cursorSyncRafRef.current = window.setTimeout(() => {
        cursorSyncRafRef.current = null;
        const liveView = viewRef.current;
        if (!liveView) return;
        const safeCur = Math.max(0, Math.min(cursorRef.current, liveView.state.doc.length));
        const lineNum = liveView.state.doc.lineAt(safeCur).number;
        const totalLines = Math.max(1, liveView.state.doc.lines);
        const pct = totalLines <= 1 ? 0 : Math.round(((lineNum - 1) / (totalLines - 1)) * 100);
        lastReportedCursorRef.current = safeCur;
        recordEchoCursor(safeCur);
        onCursorChangeRef.current(safeCur, pct);
      }, 350);
    }
  };

  const flushContentSync = useCallback(() => {
    if (contentSyncTimerRef.current !== null) {
      window.clearTimeout(contentSyncTimerRef.current);
      contentSyncTimerRef.current = null;
    }
    const pending = pendingContentSyncRef.current;
    pendingContentSyncRef.current = null;
    const liveView = viewRef.current;
    if (!pending || !liveView) return;
    const nextText = liveView.state.doc.toString();
    const nextCur = liveView.state.selection.main.head;
    contentRef.current = nextText;
    cursorRef.current = nextCur;
    lastReportedCursorRef.current = nextCur;
    recordEchoDoc(nextText, nextCur);
    onChangeContentRef.current(nextText, nextCur);
  }, [viewRef, contentRef, cursorRef, lastReportedCursorRef, onChangeContentRef]);

  const scheduleContentSync = (nextCursor: number) => {
    // Only record cursor flag on the hot keystroke path — NEVER call doc.toString() per keystroke!
    pendingContentSyncRef.current = { cursor: nextCursor };

    // Fast 80ms diagnostic snapshot so JSON/syntax squiggles feel truly instantaneous while typing
    if (fastDiagTimerRef.current !== null) {
      window.clearTimeout(fastDiagTimerRef.current);
    }
    fastDiagTimerRef.current = window.setTimeout(() => {
      fastDiagTimerRef.current = null;
      const liveView = viewRef.current;
      if (liveView && onFastDocChangeRef?.current) {
        onFastDocChangeRef.current(liveView.state.doc.toString());
      }
    }, 80);

    if (contentSyncTimerRef.current !== null) {
      window.clearTimeout(contentSyncTimerRef.current);
    }
    contentSyncTimerRef.current = window.setTimeout(() => {
      contentSyncTimerRef.current = null;
      flushContentSync();
    }, 200);
  };

  // Mount CodeMirror 6 EditorView ONCE per mounted editor pane
  useEffect(() => {
    const host = cmHostRef.current;
    if (!host) return;

    const initialDoc = contentRef.current;
    const initialCursor = Math.max(0, Math.min(cursorRef.current, initialDoc.length));

    const startState = EditorState.create({
      doc: initialDoc,
      selection: EditorSelection.cursor(initialCursor),
      extensions: [
        EditorState.allowMultipleSelections.of(true),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        rectangularSelection(),
        highlightSelectionMatches({ minSelectionLength: 2, maxMatches: 120 }),
        search({ top: true }),
        EditorView.scrollMargins.of(() => ({ top: 32, bottom: 48 })),
        createMfFolding(),
        createBreakpointGutter((ln) => onToggleBreakpointRef.current?.(ln)),
        createTestGutter((id) => onRunSingleTestRef.current?.(id)),
        debugLineDecorations,
        inlineDiagnosticsDecorations,
        visualLinesDecorations,
        lineNumbersComp.of(createMfLineNumbers(settingsRef.current.showLineNumbers, settingsRef.current.relativeLineNumbers)),
        activeLineComp.of(
          settingsRef.current.highlightActiveLine
            ? [highlightActiveLine(), highlightActiveLineGutter()]
            : []
        ),
        wrapComp.of(settingsRef.current.wordWrap ? EditorView.lineWrapping : []),
        tabSizeComp.of([
          EditorState.tabSize.of(resolvedTabSize ?? settingsRef.current.tabSize),
          indentUnit.of(
            resolvedIndentStyle === 'tab'
              ? '\t'
              : ' '.repeat(resolvedTabSize ?? settingsRef.current.tabSize)
          ),
        ]),
        dimComp.of(createDimInactiveLines(Boolean(settingsRef.current.dimInactiveLines) && getEditorPerfProfile(file.content).enableDimInactive)),
        markupComp.of(
          getEditorPerfProfile(file.content).enableInlineMarkup
            ? createInlineMarkupPlugin(settingsRef.current.wikilinksInComments, true)
            : []
        ),
        indentComp.of(
          createIndentGuides(
            resolvedTabSize ?? settingsRef.current.tabSize,
            getEditorPerfProfile(file.content).enableIndentGuides
          )
        ),
        mergeConflictComp.of(
          getEditorPerfProfile(file.content).enableMergeConflictLens
            ? createMergeConflictExtension()
            : []
        ),
        gitGutterComp.of(createGitDiffGutter(getEditorPerfProfile(file.content).enableLiveDiagnostics)),
        bracketColorComp.of(
          createBracketPairColorizer(
            getEditorPerfProfile(file.content).enableIndentGuides,
            Boolean(palette.isLight)
          )
        ),
        langComp.of(getCmLanguageExtension(file.language, file.name, settingsRef.current.sqlDialect)),
        themeComp.of(
          buildMfEditorTheme({
            palette,
            settings: settingsRef.current,
            effectiveFontSize,
            vimSubMode: vimRef.current.subMode,
          })
        ),
        keymap.of([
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
        ]),
        EditorView.contentAttributes.of({
          'data-editor-input': 'true',
          spellcheck: 'false',
          autocapitalize: 'off',
          autocomplete: 'off',
          autocorrect: 'off',
        }),
        EditorView.updateListener.of((update) => {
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
        }),
        EditorView.domEventHandlers({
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
              // Trigger rich hover for identifiers, CSS hyphenated tokens, JSON keys, and quoted import paths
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
        }),
      ],
    });

    const view = new EditorView({ state: startState, parent: host });
    viewRef.current = view;

    const tryFocusEditor = () => {
      if (!viewRef.current) return;
      if (document.querySelector('[role="dialog"]')) return;
      const activeEl = document.activeElement as HTMLElement | null;
      const tag = activeEl?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT') return;
      if (tag === 'TEXTAREA' && !activeEl?.closest('.cm-editor')) return;
      if (activeEl?.closest('.xterm')) return;
      viewRef.current.focus();
    };
    const rafFocus = window.requestAnimationFrame(tryFocusEditor);
    const bootFocusTimer = window.setTimeout(tryFocusEditor, 180);

    const onBlurFlush = () => flushContentSync();
    view.dom.addEventListener('focusout', onBlurFlush);
    window.addEventListener('beforeunload', onBlurFlush);

    return () => {
      view.dom.removeEventListener('focusout', onBlurFlush);
      window.removeEventListener('beforeunload', onBlurFlush);
      window.cancelAnimationFrame(rafFocus);
      window.clearTimeout(bootFocusTimer);
      if (contentSyncTimerRef.current !== null) {
        window.clearTimeout(contentSyncTimerRef.current);
        contentSyncTimerRef.current = null;
      }
      if (fastDiagTimerRef.current !== null) {
        window.clearTimeout(fastDiagTimerRef.current);
        fastDiagTimerRef.current = null;
      }
      if (metricsRafRef.current !== null) {
        window.cancelAnimationFrame(metricsRafRef.current);
        metricsRafRef.current = null;
      }
      const pendingContent = pendingContentSyncRef.current;
      pendingContentSyncRef.current = null;
      if (pendingContent) {
        const finalText = view.state.doc.toString();
        const finalCur = view.state.selection.main.head;
        recordEchoDoc(finalText, finalCur);
        queueMicrotask(() => onChangeContentRef.current(finalText, finalCur));
      }
      if (cursorSyncRafRef.current !== null) {
        window.clearTimeout(cursorSyncRafRef.current);
        cursorSyncRafRef.current = null;
      }
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
        hoverTimerRef.current = null;
      }
      if (hidePopoverTimerRef.current !== null) {
        window.clearTimeout(hidePopoverTimerRef.current);
        hidePopoverTimerRef.current = null;
      }
      view.destroy();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Toggle Vim mode / caret style via CSS custom properties on view.dom (0ms, zero theme rebuilds,
  // zero selector-prefixing bugs — exact block, underline, and beam carets in every mode!)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const cl = view.dom.classList;
    cl.remove('mf-vim-normal', 'mf-vim-insert', 'mf-vim-visual', 'mf-vim-visual_line');
    cl.add(`mf-vim-${vim.subMode}`);

    const isLight = Boolean(palette.isLight);
    const isBlockCaret =
      vim.subMode === 'normal' ||
      vim.subMode === 'visual' ||
      vim.subMode === 'visual_line' ||
      (vim.subMode === 'insert' && settings.caretKind === 'block');
    const isUnderlineCaret = vim.subMode === 'insert' && settings.caretKind === 'underline';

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

    if (vim.subMode !== 'visual_line') {
      cl.remove('mf-select-all');
      view.dispatch({ effects: setVisualLinesEffect.of(null) });
    }
  }, [vim.subMode, settings.caretKind, palette.accent, palette.isLight, viewRef]);

  // Reconfigure CM6 theme only when visual palette/settings/font actually change (never on Vim mode switches).
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: [
        themeComp.reconfigure(
          buildMfEditorTheme({ palette, settings, effectiveFontSize, vimSubMode: vimRef.current.subMode })
        ),
      ],
    });
  }, [palette, settings, effectiveFontSize, themeComp, vimRef, viewRef]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: lineNumbersComp.reconfigure(
        createMfLineNumbers(settings.showLineNumbers, settings.relativeLineNumbers)
      ),
    });
  }, [settings.showLineNumbers, settings.relativeLineNumbers, lineNumbersComp, viewRef]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: activeLineComp.reconfigure(
        settings.highlightActiveLine ? [highlightActiveLine(), highlightActiveLineGutter()] : []
      ),
    });
  }, [settings.highlightActiveLine, activeLineComp, viewRef]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: wrapComp.reconfigure(settings.wordWrap ? EditorView.lineWrapping : []),
    });
  }, [settings.wordWrap, wrapComp, viewRef]);

  const perfTier = getEditorPerfProfile(file.content).tier;
  const effectiveTabSize = resolvedTabSize ?? settings.tabSize;
  const effectiveIndentStr = resolvedIndentStyle === 'tab' ? '\t' : ' '.repeat(effectiveTabSize);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const perf = getEditorPerfProfile(file.content);
    view.dispatch({
      effects: [
        tabSizeComp.reconfigure([
          EditorState.tabSize.of(effectiveTabSize),
          indentUnit.of(effectiveIndentStr),
        ]),
        indentComp.reconfigure(createIndentGuides(effectiveTabSize, perf.enableIndentGuides)),
        mergeConflictComp.reconfigure(perf.enableMergeConflictLens ? createMergeConflictExtension() : []),
        gitGutterComp.reconfigure(createGitDiffGutter(perf.enableLiveDiagnostics)),
        bracketColorComp.reconfigure(
          createBracketPairColorizer(perf.enableIndentGuides, Boolean(palette.isLight))
        ),
      ],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveTabSize, effectiveIndentStr, perfTier, palette.isLight, file.id, tabSizeComp, indentComp, mergeConflictComp, gitGutterComp, bracketColorComp, viewRef]);

  // Keep inline Git/baseline diff gutter synced with saved baseline
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (getEditorPerfProfile(file.content).enableLiveDiagnostics) {
      view.dispatch({
        effects: setGitBaselineEffect.of(savedContentBaseline ?? ''),
      });
    }
  }, [savedContentBaseline, file.id, file.content.length, viewRef]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: dimComp.reconfigure(
        createDimInactiveLines(Boolean(settings.dimInactiveLines) && perfTier === 'normal')
      ),
    });
  }, [settings.dimInactiveLines, perfTier, dimComp, viewRef]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: markupComp.reconfigure(
        perfTier === 'normal'
          ? createInlineMarkupPlugin(settings.wikilinksInComments, highlightTodos)
          : []
      ),
    });
  }, [settings.wikilinksInComments, highlightTodos, perfTier, markupComp, viewRef]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: langComp.reconfigure(getCmLanguageExtension(file.language, file.name, settings.sqlDialect)),
    });
  }, [file.language, file.name, settings.sqlDialect, langComp, viewRef]);

  // Sync external document updates (NEVER replay stale self-emitted echoes during key repeat!)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const fileSwitched = lastFileIdRef.current !== file.id;
    lastFileIdRef.current = file.id;
    if (fileSwitched) {
      pendingDocEchoesRef.current = [];
      pendingCursorEchoesRef.current = [];
      selfEmittedCursorsRef.current.clear();
    } else {
      if (contentRef.current === file.content && view.state.doc.length === file.content.length) {
        consumeMatchingDocEcho(pendingDocEchoesRef.current, file.content);
        return;
      }
      // If React just committed an earlier edit that CM6 emitted moments ago while the user
      // kept holding Backspace or typing, consume it and keep CM6's newer live buffer intact.
      if (consumeMatchingDocEcho(pendingDocEchoesRef.current, file.content)) {
        return;
      }
      // Also guard while a debounced flush from CM6 is still waiting to land.
      if (pendingContentSyncRef.current) {
        return;
      }
    }
    const currentDoc = view.state.doc.toString();
    if (!fileSwitched && currentDoc === file.content) {
      // Live CM6 document already matches React state — never cancel timers or touch selection.
      contentRef.current = file.content;
      return;
    }
    if (contentSyncTimerRef.current !== null) {
      window.clearTimeout(contentSyncTimerRef.current);
      contentSyncTimerRef.current = null;
    }
    pendingContentSyncRef.current = null;
    if (currentDoc !== file.content || fileSwitched) {
      const clampedCur = Math.max(0, Math.min(cursorRef.current, file.content.length));
      const rawChange = fileSwitched
        ? { from: 0, to: currentDoc.length, insert: file.content }
        : computeMinimalChange(currentDoc, file.content);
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
          const mappedAnchor = Math.max(0, Math.min(cs.mapPos(liveSel.anchor), file.content.length));
          const mappedHead = Math.max(0, Math.min(cs.mapPos(liveSel.head), file.content.length));
          nextSelection =
            mappedAnchor === mappedHead
              ? EditorSelection.single(mappedHead)
              : EditorSelection.single(mappedAnchor, mappedHead);
          nextHead = mappedHead;
        } else {
          nextHead = Math.max(0, Math.min(liveSel.head, file.content.length));
          nextSelection = EditorSelection.single(nextHead);
        }
      }
      isApplyingExternalRef.current = true;
      try {
        view.dispatch({
          ...(change ? { changes: change } : {}),
          selection: nextSelection,
          effects: setVisualLinesEffect.of(null),
        });
      } catch (err) {
        reportAppError({
          kind: 'runtime',
          message: err instanceof Error ? err.message : String(err),
          stack: err instanceof Error ? err.stack : undefined,
        });
        // Safe recovery: replace full doc with valid cursor 0
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: file.content },
          selection: EditorSelection.cursor(Math.min(nextHead, file.content.length)),
          effects: setVisualLinesEffect.of(null),
        });
      } finally {
        isApplyingExternalRef.current = false;
      }
      contentRef.current = file.content;
      cursorRef.current = nextHead;
      lastReportedCursorRef.current = nextHead;
    }
  }, [file.id, file.content, viewRef, lastFileIdRef, isApplyingExternalRef, contentRef, cursorRef, pendingDocEchoesRef, pendingCursorEchoesRef, lastReportedCursorRef]);

  // Sync external cursor jumps (Ctrl+G Go to Line, Ctrl+Shift+O Symbols, F12 Go to Definition, etc.)
  // Ignore echoed cursors emitted by CM6 or Vim keydown so rapid typing, auto-save, held Backspace,
  // and held j/k/Arrow keys NEVER snap the caret back or center-jitter the viewport.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const cursorPropChanged = cursor !== previousCursorPropRef.current;
    previousCursorPropRef.current = cursor;
    if (!cursorPropChanged) return;
    const matchedFifo = consumeMatchingCursorEcho(pendingCursorEchoesRef.current, cursor);
    const matchedSelf = consumeSelfCursor(cursor);
    if (matchedFifo || matchedSelf || cursor === lastReportedCursorRef.current) {
      return;
    }
    if (pendingContentSyncRef.current || cursorSyncRafRef.current !== null) {
      return;
    }
    const currentHead = view.state.selection.main.head;
    const target = Math.max(0, Math.min(cursor, view.state.doc.length));
    if (target !== currentHead) {
      isApplyingExternalRef.current = true;
      view.dispatch({
        selection: EditorSelection.cursor(target),
        effects: EditorView.scrollIntoView(target, { y: 'center' }),
      });
      isApplyingExternalRef.current = false;
      cursorRef.current = target;
      lastReportedCursorRef.current = target;
    }
    if (target === currentHead) {
      cursorRef.current = target;
      lastReportedCursorRef.current = target;
    }
  }, [cursor, viewRef, cursorRef, cursorSyncRafRef, lastReportedCursorRef, isApplyingExternalRef, pendingCursorEchoesRef]);

  // Sync breakpoints, debug line, gutter tests, and diagnostics into CM6
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: [
        setBreakpointsEffect.of(breakpoints),
        setDebugLineEffect.of(debugActiveLine),
        setGutterTestsEffect.of(gutterTests),
        setDiagnosticsEffect.of(diagnostics),
      ],
    });
    const docLen = view.state.doc.length;
    const cmDiags: CmDiagnostic[] = [];
    if (docLen > 0) {
      for (const d of diagnostics) {
        if (d.line < 1 || d.line > view.state.doc.lines) continue;
        const line = view.state.doc.line(d.line);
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
    }
    try {
      view.dispatch(setCmDiagnostics(view.state, cmDiags));
    } catch {
      // Ignore transient lint range mismatch during rapid document switches
    }
  }, [breakpoints, debugActiveLine, gutterTests, diagnostics, viewRef]);

  useEffect(() => {
    if (editorFocusSignal > 0) {
      window.requestAnimationFrame(() => viewRef.current?.focus());
    }
  }, [editorFocusSignal, viewRef]);

  // Restore CM6 focus & caret when returning from external browser preview (e.g. HTML Run)
  useEffect(() => {
    const onWinFocus = () => {
      const view = viewRef.current;
      const container = containerRef.current;
      if (!view || !container) return;
      const active = document.activeElement as HTMLElement | null;
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) {
        return;
      }
      if (!active || active === document.body || container.contains(active)) {
        window.requestAnimationFrame(() => {
          view.focus();
          view.requestMeasure();
        });
      }
    };
    window.addEventListener('focus', onWinFocus);
    return () => window.removeEventListener('focus', onWinFocus);
  }, [viewRef, containerRef]);

  // Sync Find Bar -> native @codemirror/search SearchQuery
  const wasSearchActiveRef = useRef(false);
  const lastSearchQueryKeyRef = useRef('');
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (!searchOpen || !searchInput) {
      const sel = view.state.selection.main;
      const shouldCollapse = wasSearchActiveRef.current && sel.from !== sel.to;
      wasSearchActiveRef.current = false;
      lastSearchQueryKeyRef.current = '';
      view.dispatch({
        effects: setSearchQuery.of(new SearchQuery({ search: '' })),
        ...(shouldCollapse ? { selection: EditorSelection.cursor(sel.from) } : {}),
      });
      setMatchStats({ count: 0, active: 0, error: null });
      return;
    }
    const queryKey = JSON.stringify([searchOpen, searchInput, searchCaseSensitive, searchWholeWord, searchRegex]);
    const shouldJumpToMatch = !wasSearchActiveRef.current || queryKey !== lastSearchQueryKeyRef.current;
    wasSearchActiveRef.current = true;
    lastSearchQueryKeyRef.current = queryKey;
    if (searchRegex) {
      try {
        new RegExp(searchInput, searchCaseSensitive ? 'g' : 'gi');
      } catch (err) {
        setMatchStats({ count: 0, active: 0, error: err instanceof Error ? err.message : 'Invalid regex' });
        return;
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
    setMatchStats({ count, active: active || (count > 0 ? 1 : 0), error: null });
  }, [searchOpen, searchInput, replaceInput, searchCaseSensitive, searchWholeWord, searchRegex, file.content, viewRef, setMatchStats]);

  const handleJumpMatch = useCallback(
    (dir: 1 | -1, keepFocus = false) => {
      const view = viewRef.current;
      if (!view) return;
      if (dir === 1) findNext(view);
      else findPrevious(view);
      const q = getSearchQuery(view.state);
      if (q.valid && q.search) {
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
        view.dispatch({
          effects: EditorView.scrollIntoView(selFrom, { y: 'center' }),
        });
        setMatchStats((prev) => ({ ...prev, count, active: active || prev.active }));
      }
      if (!keepFocus) view.focus();
    },
    [viewRef, setMatchStats]
  );

  const handleReplaceCurrent = useCallback(() => {
    const view = viewRef.current;
    if (!view) return;
    replaceNext(view);
    view.focus();
  }, [viewRef]);

  const handleReplaceAll = useCallback(() => {
    const view = viewRef.current;
    if (!view) return;
    replaceAll(view);
    onStatusToastRef.current('Replaced all matches');
    view.focus();
  }, [viewRef, onStatusToastRef]);

  return { handleJumpMatch, handleReplaceCurrent, handleReplaceAll };
}
