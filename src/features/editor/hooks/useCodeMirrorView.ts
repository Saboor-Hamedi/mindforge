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
  rectangularSelection,
} from '@codemirror/view';
import { bracketMatching, indentOnInput, indentUnit } from '@codemirror/language';
import { history } from '@codemirror/commands';
import {
  findNext,
  findPrevious,
  highlightSelectionMatches,
  replaceAll,
  replaceNext,
  search,
} from '@codemirror/search';
import { closeBrackets } from '@codemirror/autocomplete';
import { setDiagnostics as setCmDiagnostics } from '@codemirror/lint';
import { AppSettings, CodeDiagnostic, FileWithPath, ThemePalette } from '../../../types';
import { VimState } from '../../../utils/vimEngine';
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
import {
  applyVimCaretStyles,
  buildCmDiagnostics,
  buildExternalDocSyncPatch,
  countCurrentSearchMatches,
  createEditorDomEventHandlers,
  createEditorUpdateListener,
  createMfEditorKeymap,
  createSelfCursorTracker,
  syncSearchQueryToView,
} from './cmViewHelpers';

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
  const previousCursorPropRef = useRef(cursor);
  const selfCursorsRef = useRef(createSelfCursorTracker(15000));

  const recordEchoDoc = (text: string, cur: number) => {
    recordDocEchoEntry(pendingDocEchoesRef.current, pendingCursorEchoesRef.current, text, cur);
    selfCursorsRef.current.mark(cur);
  };

  const recordEchoCursor = (cur: number) => {
    recordCursorEchoEntry(pendingCursorEchoesRef.current, cur);
    selfCursorsRef.current.mark(cur);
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
    pendingContentSyncRef.current = { cursor: nextCursor };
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
    const perf = getEditorPerfProfile(file.content);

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
        dimComp.of(createDimInactiveLines(Boolean(settingsRef.current.dimInactiveLines) && perf.enableDimInactive)),
        markupComp.of(
          perf.enableInlineMarkup
            ? createInlineMarkupPlugin(settingsRef.current.wikilinksInComments, true)
            : []
        ),
        indentComp.of(createIndentGuides(resolvedTabSize ?? settingsRef.current.tabSize, perf.enableIndentGuides)),
        mergeConflictComp.of(perf.enableMergeConflictLens ? createMergeConflictExtension() : []),
        gitGutterComp.of(createGitDiffGutter(perf.enableLiveDiagnostics)),
        bracketColorComp.of(createBracketPairColorizer(perf.enableIndentGuides, Boolean(palette.isLight))),
        langComp.of(getCmLanguageExtension(file.language, file.name, settingsRef.current.sqlDialect)),
        themeComp.of(
          buildMfEditorTheme({
            palette,
            settings: settingsRef.current,
            effectiveFontSize,
            vimSubMode: vimRef.current.subMode,
          })
        ),
        createMfEditorKeymap(),
        EditorView.contentAttributes.of({
          'data-editor-input': 'true',
          spellcheck: 'false',
          autocapitalize: 'off',
          autocomplete: 'off',
          autocorrect: 'off',
        }),
        createEditorUpdateListener({
          isApplyingExternalRef,
          vimRef,
          cursorRef,
          lastReportedCursorRef,
          activeFilePathRef,
          scheduleCursorMetrics,
          scheduleContentSync,
          scheduleCursorSyncRef,
        }),
        createEditorDomEventHandlers({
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

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    applyVimCaretStyles(view, vim.subMode, settings.caretKind, palette);
  }, [vim.subMode, settings.caretKind, palette, viewRef]);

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
        bracketColorComp.reconfigure(createBracketPairColorizer(perf.enableIndentGuides, Boolean(palette.isLight))),
      ],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveTabSize, effectiveIndentStr, perfTier, palette.isLight, file.id, tabSizeComp, indentComp, mergeConflictComp, gitGutterComp, bracketColorComp, viewRef]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (getEditorPerfProfile(file.content).enableLiveDiagnostics) {
      view.dispatch({ effects: setGitBaselineEffect.of(savedContentBaseline ?? '') });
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

  // Sync external document updates without replaying stale self-emitted echoes
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const fileSwitched = lastFileIdRef.current !== file.id;
    lastFileIdRef.current = file.id;
    if (fileSwitched) {
      pendingDocEchoesRef.current = [];
      pendingCursorEchoesRef.current = [];
      selfCursorsRef.current.clear();
    } else {
      if (contentRef.current === file.content && view.state.doc.length === file.content.length) {
        consumeMatchingDocEcho(pendingDocEchoesRef.current, file.content);
        return;
      }
      if (consumeMatchingDocEcho(pendingDocEchoesRef.current, file.content)) return;
      if (pendingContentSyncRef.current) return;
    }

    const currentDoc = view.state.doc.toString();
    if (!fileSwitched && currentDoc === file.content) {
      contentRef.current = file.content;
      return;
    }
    if (contentSyncTimerRef.current !== null) {
      window.clearTimeout(contentSyncTimerRef.current);
      contentSyncTimerRef.current = null;
    }
    pendingContentSyncRef.current = null;

    if (currentDoc !== file.content || fileSwitched) {
      const { change, nextSelection, nextHead } = buildExternalDocSyncPatch(
        view,
        currentDoc,
        file.content,
        fileSwitched,
        cursorRef.current
      );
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

  // Sync external cursor jumps (Ctrl+G, Ctrl+Shift+O, F12, etc.)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const cursorPropChanged = cursor !== previousCursorPropRef.current;
    previousCursorPropRef.current = cursor;
    if (!cursorPropChanged) return;
    const matchedFifo = consumeMatchingCursorEcho(pendingCursorEchoesRef.current, cursor);
    const matchedSelf = selfCursorsRef.current.consume(cursor);
    if (matchedFifo || matchedSelf || cursor === lastReportedCursorRef.current) return;
    if (pendingContentSyncRef.current || cursorSyncRafRef.current !== null) return;

    const currentHead = view.state.selection.main.head;
    const target = Math.max(0, Math.min(cursor, view.state.doc.length));
    if (target !== currentHead) {
      isApplyingExternalRef.current = true;
      view.dispatch({
        selection: EditorSelection.cursor(target),
        effects: EditorView.scrollIntoView(target, { y: 'center' }),
      });
      isApplyingExternalRef.current = false;
    }
    cursorRef.current = target;
    lastReportedCursorRef.current = target;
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
    const cmDiags = buildCmDiagnostics(view.state, diagnostics);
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

  const wasSearchActiveRef = useRef(false);
  const lastSearchQueryKeyRef = useRef('');
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const stats = syncSearchQueryToView({
      view,
      searchOpen,
      searchInput,
      replaceInput,
      searchCaseSensitive,
      searchWholeWord,
      searchRegex,
      wasSearchActiveRef,
      lastSearchQueryKeyRef,
    });
    setMatchStats(stats);
  }, [searchOpen, searchInput, replaceInput, searchCaseSensitive, searchWholeWord, searchRegex, file.content, viewRef, setMatchStats]);

  const handleJumpMatch = useCallback(
    (dir: 1 | -1, keepFocus = false) => {
      const view = viewRef.current;
      if (!view) return;
      if (dir === 1) findNext(view);
      else findPrevious(view);
      const counts = countCurrentSearchMatches(view);
      if (counts) {
        const selFrom = view.state.selection.main.from;
        view.dispatch({ effects: EditorView.scrollIntoView(selFrom, { y: 'center' }) });
        setMatchStats((prev) => ({
          ...prev,
          count: counts.count,
          active: counts.active || prev.active,
        }));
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
