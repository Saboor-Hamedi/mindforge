/**
 * @file src/components/CodeEditor.tsx
 * @description Main CodeMirror 6 Editor orchestrator for MF IDE.
 * Partitioned cleanly into focused modules (every file strictly < 700 lines):
 *  - src/components/CodeEditor.tsx (main editor layout & hook wiring)
 *  - src/features/editor/hooks/useCodeMirrorView.ts (CM6 EditorView mount, Compartments, doc/cursor/diag/search sync)
 *  - src/features/editor/hooks/useEditorIntelligence.ts (native Rust LSP, diagnostics, autocomplete, Quick Fix)
 *  - src/features/editor/hooks/useEditorKeydown.ts (O(1) 120fps Vim j/k/h/l, Modal Neovim engine, IDE chords)
 *  - src/features/editor/components/EditorOverlays.tsx (Autocomplete, Quick Fix, Hover, Wikilink, Diff, Peek, HUD)
 */
import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, Info } from 'lucide-react';
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  AppSettings,
  CustomKeymap,
  FileWithPath,
  LuaDiagnostic,
  SqlDialect,
  ThemePalette,
} from '../types';
import { extractFileWikilinks } from '../utils/workspace';
import { formatPythonCode } from '../utils/pythonEngine';
import { formatSqlCode } from '../utils/sqlEngine';
import { VimState } from '../utils/vimEngine';
import { KeySoundKind, soundEngine } from '../utils/soundEngine';
import { FileSnapshot } from '../utils/fileHistory';
import { SymbolLocation } from '../utils/symbolNav';
import { BreadcrumbBar } from '../features/breadcrumb';
import { EditorActionBar } from '../features/editorActions';
import { EditorFindBar } from '../features/editor/EditorFindBar';
import { ActivePopoverState } from './WikilinkPopover';
import {
  BreadcrumbSymbol,
  extractBreadcrumbSymbols,
  MemoizedMinimap,
} from '../features/editor/cm6/editorHelpers';
import { useEditorIntelligence } from '../features/editor/hooks/useEditorIntelligence';
import { useEditorKeydown } from '../features/editor/hooks/useEditorKeydown';
import { useCodeMirrorView } from '../features/editor/hooks/useCodeMirrorView';
import { EditorOverlays } from '../features/editor/components/EditorOverlays';
import { LivePreviewPane } from '../features/editor/components/LivePreviewPane';
import {
  DynamicMenuAction,
  isLiveServerInstalled,
  resolveDynamicEditorActions,
} from '../features/menus/dynamicMenuRegistry';
import {
  loadPersistedVimData,
  pushVimJump,
  savePersistedVimData,
  stepVimJump,
} from '../utils/vimPersistence';

interface CodeEditorProps {
  file: FileWithPath;
  files: FileWithPath[];
  settings: AppSettings;
  activePlugins: Set<string>;
  palette: ThemePalette;
  cursor: number;
  vim: VimState;
  customKeymaps: CustomKeymap[];
  luaDiagnostics: LuaDiagnostic[];
  savedContentBaseline: string;
  onChangeContent: (nextContent: string, nextCursor?: number) => void;
  onCursorChange: (nextCursor: number, scrollPct: number) => void;
  onVimChange: (nextVim: VimState) => void;
  onOpenWikilink: (target: string) => void;
  onOpenFileById?: (fileId: string) => void;
  onSplitFile: (file: FileWithPath) => void;
  onOpenCommandDock: () => void;
  onDispatchCommand: (cmd: string) => void;
  onApplyLuaConfig: () => void;
  onRunCodeFile?: () => void;
  onDebugCodeFile?: () => void;
  onChangeSqlDialect?: (dialect: SqlDialect) => void;
  onAdjustZoom: (deltaOrReset: number | 'reset') => void;
  onStatusToast: (msg: string) => void;
  onRecordKeystroke: () => void;
  editorFocusSignal: number;
  breakpoints?: number[];
  debugActiveLine?: number | null;
  onToggleBreakpoint?: (line1Based: number) => void;
  snapshots?: FileSnapshot[];
  onSaveSnapshot?: (label?: string) => void;
  onRestoreSnapshot?: (content: string, label: string) => void;
  onFocusPane?: () => void;
  onGoToDefinition?: (symbolName: string) => void;
  onFindReferences?: (symbolName: string) => void;
  onAskMentorSelection?: (selectedCode: string, startLine: number, endLine: number) => void;
  referencesPeek?: { symbol: string; title: string; items: SymbolLocation[] } | null;
  onCloseReferencesPeek?: () => void;
  onJumpToSymbolLocation?: (loc: SymbolLocation) => void;
  onOpenDiskFile?: (absPath: string, relPath: string, content: string, line1Based: number, col1Based: number) => void;
  onApplyFileContent?: (fileId: string, nextContent: string) => void;
  workspaceRootPath?: string | null;
  gutterTests?: Array<{ id: string; name: string; line: number; status: 'idle' | 'running' | 'pass' | 'fail' }>;
  onRunSingleTest?: (testId: string) => void;
}

export const CodeEditor: React.FC<CodeEditorProps> = ({
  file: rawFile,
  files,
  settings,
  activePlugins,
  palette,
  cursor,
  vim,
  customKeymaps,
  luaDiagnostics,
  savedContentBaseline: _savedContentBaseline,
  onChangeContent,
  onCursorChange,
  onVimChange,
  onOpenWikilink,
  onOpenFileById,
  onSplitFile,
  onOpenCommandDock,
  onDispatchCommand,
  onApplyLuaConfig: _onApplyLuaConfig,
  onRunCodeFile,
  onDebugCodeFile,
  onChangeSqlDialect: _onChangeSqlDialect,
  onAdjustZoom,
  onStatusToast,
  onRecordKeystroke,
  editorFocusSignal,
  breakpoints = [],
  debugActiveLine = null,
  onToggleBreakpoint,
  snapshots,
  onSaveSnapshot,
  onRestoreSnapshot,
  onFocusPane,
  onGoToDefinition,
  onFindReferences: _onFindReferences,
  onAskMentorSelection: _onAskMentorSelection,
  referencesPeek,
  onCloseReferencesPeek,
  onJumpToSymbolLocation,
  onOpenDiskFile,
  onApplyFileContent,
  workspaceRootPath = null,
  gutterTests = [],
  onRunSingleTest,
}) => {
  // Normalize CRLF -> LF so offsets stay consistent across Windows/macOS/Linux
  const file = useMemo(
    () =>
      rawFile.content.includes('\r')
        ? { ...rawFile, content: rawFile.content.replace(/\r\n?/g, '\n') }
        : rawFile,
    [rawFile]
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const cmHostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const isApplyingExternalRef = useRef(false);
  const lastFileIdRef = useRef<string>(file.id);

  // Live refs for event handlers so CodeMirror never re-mounts on keystrokes
  const vimRef = useRef(vim);
  const cursorRef = useRef(cursor);
  const contentRef = useRef(file.content);
  const filesRef = useRef(files);
  const settingsRef = useRef(settings);
  const customKeymapsRef = useRef(customKeymaps);
  const onChangeContentRef = useRef(onChangeContent);
  const onCursorChangeRef = useRef(onCursorChange);
  const onVimChangeRef = useRef(onVimChange);
  const onOpenCommandDockRef = useRef(onOpenCommandDock);
  const onDispatchCommandRef = useRef(onDispatchCommand);
  const onOpenWikilinkRef = useRef(onOpenWikilink);
  const onStatusToastRef = useRef(onStatusToast);
  const onRecordKeystrokeRef = useRef(onRecordKeystroke);
  const onToggleBreakpointRef = useRef(onToggleBreakpoint);
  const onRunSingleTestRef = useRef(onRunSingleTest);
  const onFocusPaneRef = useRef(onFocusPane);
  const onAdjustZoomRef = useRef(onAdjustZoom);

  vimRef.current = vim;
  cursorRef.current = cursor;
  contentRef.current = file.content;
  filesRef.current = files;
  settingsRef.current = settings;
  customKeymapsRef.current = customKeymaps;
  onChangeContentRef.current = onChangeContent;
  onCursorChangeRef.current = onCursorChange;
  onVimChangeRef.current = onVimChange;
  onOpenCommandDockRef.current = onOpenCommandDock;
  onDispatchCommandRef.current = onDispatchCommand;
  onOpenWikilinkRef.current = onOpenWikilink;
  onStatusToastRef.current = onStatusToast;
  onRecordKeystrokeRef.current = onRecordKeystroke;
  onToggleBreakpointRef.current = onToggleBreakpoint;
  onRunSingleTestRef.current = onRunSingleTest;
  onFocusPaneRef.current = onFocusPane;
  onAdjustZoomRef.current = onAdjustZoom;

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replaceInput, setReplaceInput] = useState('');
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  const [searchWholeWord, setSearchWholeWord] = useState(false);
  const [searchRegex, setSearchRegex] = useState(false);
  const [searchFocusSignal, setSearchFocusSignal] = useState(0);
  const [matchStats, setMatchStats] = useState<{ count: number; active: number; error: string | null }>({
    count: 0,
    active: 0,
    error: null,
  });
  const [historyOpen, setHistoryOpen] = useState(false);
  const [livePreviewOpen, setLivePreviewOpen] = useState(false);
  const [popover, setPopover] = useState<ActivePopoverState | null>(null);

  const hoverTimerRef = useRef<number | null>(null);
  const hidePopoverTimerRef = useRef<number | null>(null);
  const cursorSyncRafRef = useRef<number | null>(null);
  const lastReportedCursorRef = useRef<number>(cursor);

  const effectiveFontSize = Math.round(settings.fontSize * settings.zoomLevel * 10) / 10;
  const isPythonFile = file.language === 'python';
  const isSqlFile = file.language === 'sql';
  const isLuaConfig = file.language === 'lua' || file.name.toLowerCase().endsWith('.lua');
  const isRunnableJs = file.language === 'javascript' || file.language === 'typescript';
  const isHtmlFile = file.language === 'html' || /\.html?$/i.test(file.name);
  const liveServerInstalled = isLiveServerInstalled(activePlugins);
  const blackFormatterActive = activePlugins.has('ms-python.black-formatter');
  const sqlToolsActive =
    activePlugins.has('mtxr.sqltools') || activePlugins.has('inferrinizzard.prettier-sql-vscode');
  const commentWikilinksEnabled = settings.wikilinksInComments;
  const highlightTodos = true;
  const isLspSupportedLang =
    file.language === 'python' ||
    file.language === 'typescript' ||
    file.language === 'javascript' ||
    file.language === 'html' ||
    file.language === 'css' ||
    file.language === 'json' ||
    file.language === 'lua' ||
    file.language === 'rust';

  // Close Live Preview automatically if Live Server is uninstalled or user switches away from HTML
  useEffect(() => {
    if (livePreviewOpen && (!isHtmlFile || !liveServerInstalled)) {
      setLivePreviewOpen(false);
    }
  }, [isHtmlFile, liveServerInstalled, livePreviewOpen]);

  // Listen for dynamic menu toggle event emitted by StudioMenuDropdown
  useEffect(() => {
    if (!isHtmlFile) return;
    const onToggleLive = () => {
      if (!isLiveServerInstalled(activePlugins)) {
        window.dispatchEvent(new CustomEvent('mindforge:install-plugin', { detail: { pluginId: 'ritwickdey.liveserver' } }));
        return;
      }
      setLivePreviewOpen((prev) => !prev);
    };
    window.addEventListener('mindforge:toggle-live-preview', onToggleLive);
    return () => window.removeEventListener('mindforge:toggle-live-preview', onToggleLive);
  }, [activePlugins, isHtmlFile]);

  // Listen for Mentor one-click snippet insertions at the active cursor position
  useEffect(() => {
    const onInsertSnippet = (evt: Event) => {
      const code = (evt as CustomEvent<{ code?: string }>).detail?.code;
      if (!code || typeof code !== 'string') return;
      const view = viewRef.current;
      const hasMultipleEditors = document.querySelectorAll('.cm-editor').length > 1;
      if (hasMultipleEditors && containerRef.current && !containerRef.current.contains(document.activeElement)) {
        return;
      }
      if (view) {
        const { from, to } = view.state.selection.main;
        const insertEnd = from + code.length;
        view.dispatch({
          changes: { from, to, insert: code },
          selection: EditorSelection.cursor(insertEnd),
          scrollIntoView: true,
        });
        view.focus();
      } else {
        const before = file.content.slice(0, cursor);
        const after = file.content.slice(cursor);
        onChangeContent(before + code + after, cursor + code.length);
      }
      onStatusToast('Inserted snippet at cursor');
    };
    window.addEventListener('mindforge:insert-snippet', onInsertSnippet);
    return () => window.removeEventListener('mindforge:insert-snippet', onInsertSnippet);
  }, [file.content, cursor, onChangeContent, onStatusToast]);

  // Record persistent cross-file Vim jump list entries & support Ctrl+O / Ctrl+I
  const vimPersistRef = useRef(loadPersistedVimData());
  useEffect(() => {
    const next = pushVimJump(vimPersistRef.current, {
      fileId: file.id,
      path: file.path,
      offset: cursor,
    });
    if (next !== vimPersistRef.current) {
      vimPersistRef.current = next;
      savePersistedVimData(next);
    }
  }, [file.id, file.path, cursor]);

  useEffect(() => {
    const onJumpKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const k = e.key.toLowerCase();
      if (k !== 'o' && k !== 'i') return;
      if (vim.subMode !== 'normal') return;
      if (containerRef.current && !containerRef.current.contains(document.activeElement)) return;
      const { next, target } = stepVimJump(vimPersistRef.current, k === 'o' ? 'back' : 'forward');
      if (!target) return;
      e.preventDefault();
      vimPersistRef.current = next;
      savePersistedVimData(next);
      if (target.fileId !== file.id && onOpenFileById) {
        onOpenFileById(target.fileId);
      } else if (viewRef.current) {
        const pos = Math.min(Math.max(0, target.offset), viewRef.current.state.doc.length);
        viewRef.current.dispatch({
          selection: EditorSelection.cursor(pos),
          scrollIntoView: true,
        });
      }
    };
    window.addEventListener('keydown', onJumpKey);
    return () => window.removeEventListener('keydown', onJumpKey);
  }, [vim.subMode, file.id, onOpenFileById]);

  const dynamicActions = useMemo(
    () =>
      resolveDynamicEditorActions({
        activePlugins,
        language: file.language,
        fileName: file.name,
        isHtmlFile,
        isPythonFile,
        isSqlFile,
        livePreviewOpen,
      }),
    [activePlugins, file.language, file.name, isHtmlFile, isPythonFile, isSqlFile, livePreviewOpen]
  );

  const handleDynamicAction = useCallback(
    (action: DynamicMenuAction) => {
      if (action.kind === 'run-live') {
        setLivePreviewOpen((prev) => {
          const next = !prev;
          onStatusToast(next ? 'Live Server started — auto-reloading' : 'Live Server stopped');
          return next;
        });
      } else if (action.kind === 'install-plugin') {
        window.dispatchEvent(
          new CustomEvent('mindforge:install-plugin', { detail: { pluginId: action.pluginId } })
        );
      } else if (action.kind === 'open-marketplace') {
        window.dispatchEvent(new CustomEvent('mindforge:open-marketplace'));
      }
    },
    [onStatusToast]
  );

  const deferredContent = useDeferredValue(file.content);
  const lines = useMemo(() => file.content.split('\n'), [file.content]);
  const deferredLines = useMemo(
    () => (deferredContent === file.content ? lines : deferredContent.split('\n')),
    [deferredContent, file.content, lines]
  );

  const activeLineIdx = useMemo(() => {
    const view = viewRef.current;
    if (view && cursor >= 0 && cursor <= view.state.doc.length) {
      return Math.max(0, view.state.doc.lineAt(cursor).number - 1);
    }
    const clamped = Math.max(0, Math.min(cursor, file.content.length));
    let line = 0;
    for (let i = 0; i < clamped; i++) {
      if (file.content.charCodeAt(i) === 10) line++;
    }
    return Math.min(line, Math.max(0, lines.length - 1));
  }, [cursor, file.content, lines.length]);

  const breadcrumbSymbols = useMemo(
    () => extractBreadcrumbSymbols(deferredLines, file.language),
    [deferredLines, file.language]
  );

  const activeBreadcrumbChain = useMemo(() => {
    const chain: BreadcrumbSymbol[] = [];
    for (const sym of breadcrumbSymbols) {
      if (sym.line > activeLineIdx) break;
      while (chain.length > 0 && chain[chain.length - 1].indent >= sym.indent) {
        chain.pop();
      }
      chain.push(sym);
    }
    return chain;
  }, [breadcrumbSymbols, activeLineIdx]);

  const allWikilinks = useMemo(
    () => extractFileWikilinks(deferredContent, file.language, commentWikilinksEnabled),
    [deferredContent, file.language, commentWikilinksEnabled]
  );

  const playTypingSound = useCallback((repeat: boolean, kind: KeySoundKind) => {
    if (repeat || settingsRef.current.soundProfile === 'off') return;
    soundEngine.play(settingsRef.current.soundProfile, { kind, isRepeat: repeat });
  }, []);

  const cancelHidePopover = useCallback(() => {
    if (hidePopoverTimerRef.current !== null) {
      window.clearTimeout(hidePopoverTimerRef.current);
      hidePopoverTimerRef.current = null;
    }
  }, []);

  const scheduleHidePopover = useCallback(() => {
    cancelHidePopover();
    hidePopoverTimerRef.current = window.setTimeout(() => {
      setPopover((prev) => (prev && prev.pinned ? prev : null));
    }, 180);
  }, [cancelHidePopover]);

  const showPopoverAt = useCallback(
    (target: string, x: number, y: number, inComment: boolean, pinned: boolean) => {
      cancelHidePopover();
      setPopover({ target, x, y, inComment, pinned });
    },
    [cancelHidePopover]
  );

  const getCoordsRelativeToContainer = useCallback((pos: number) => {
    const view = viewRef.current;
    const container = containerRef.current;
    if (!view || !container) return { left: 48, top: 64 };
    const safePos = Math.max(0, Math.min(pos, view.state.doc.length));
    const coords = view.coordsAtPos(safePos);
    const cRect = container.getBoundingClientRect();
    if (!coords) return { left: 48, top: 64 };
    return {
      left: Math.max(12, Math.min(coords.left - cRect.left, Math.max(40, cRect.width - 340))),
      top: Math.max(12, Math.min(coords.bottom - cRect.top + 4, Math.max(40, cRect.height - 200))),
    };
  }, []);

  const focusEditor = useCallback(() => {
    viewRef.current?.focus();
  }, []);

  const jumpToLine = useCallback((line0Based: number) => {
    const view = viewRef.current;
    if (!view) return;
    const targetLineNum = Math.max(1, Math.min(line0Based + 1, view.state.doc.lines));
    const lineInfo = view.state.doc.line(targetLineNum);
    view.dispatch({
      selection: EditorSelection.cursor(lineInfo.from),
      effects: EditorView.scrollIntoView(lineInfo.from, { y: 'center' }),
    });
    cursorRef.current = lineInfo.from;
    onCursorChangeRef.current(lineInfo.from, Math.round((targetLineNum / Math.max(1, view.state.doc.lines)) * 100));
    view.focus();
  }, []);

  const {
    diagnostics,
    diagnosticsByLine,
    errorCount,
    warnCount,
    infoCount,
    lspHoverCard,
    setLspHoverCard,
    autocomplete,
    setAutocomplete,
    autocompletePos,
    autocompleteItems,
    autocompleteListRef,
    quickFixMenu,
    setQuickFixMenu,
    renameState,
    setRenameState,
    openRenameAtCursor,
    submitRename,
    handleLspJumpToDefinition,
    handleTriggerLspHover,
    updateAutocompleteAt,
    applyAutocompleteItem,
    applyQuickFix,
  } = useEditorIntelligence({
    file,
    files,
    deferredContent,
    settings,
    activePlugins,
    luaDiagnostics,
    workspaceRootPath,
    isPythonFile,
    isSqlFile,
    isLuaConfig,
    sqlToolsActive,
    isLspSupportedLang,
    commentWikilinksEnabled,
    containerRef,
    viewRef,
    contentRef,
    filesRef,
    settingsRef,
    isApplyingExternalRef,
    onChangeContentRef,
    onStatusToastRef,
    onGoToDefinition,
    onJumpToSymbolLocation,
    onOpenDiskFile,
    onApplyFileContent,
    getCoordsRelativeToContainer,
  });

  const jumpToDefRef = useRef(handleLspJumpToDefinition);
  const triggerHoverRef = useRef(handleTriggerLspHover);
  const showPopoverRef = useRef(showPopoverAt);
  const wikilinksRef = useRef(allWikilinks);
  jumpToDefRef.current = handleLspJumpToDefinition;
  triggerHoverRef.current = handleTriggerLspHover;
  showPopoverRef.current = showPopoverAt;
  wikilinksRef.current = allWikilinks;

  const { handleJumpMatch, handleReplaceCurrent, handleReplaceAll } = useCodeMirrorView({
    file,
    settings,
    palette,
    effectiveFontSize,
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
    setLspHoverCard,
    setMatchStats,
    scheduleHidePopover,
  });

  const handleContainerKeyDown = useEditorKeydown({
    file,
    diagnostics,
    autocomplete,
    autocompleteItems,
    quickFixMenu,
    lspHoverCard,
    containerRef,
    viewRef,
    contentRef,
    cursorRef,
    vimRef,
    filesRef,
    settingsRef,
    customKeymapsRef,
    isApplyingExternalRef,
    cursorSyncRafRef,
    lastReportedCursorRef,
    wikilinksRef,
    onChangeContentRef,
    onCursorChangeRef,
    onVimChangeRef,
    onOpenWikilinkRef,
    onOpenCommandDockRef,
    onDispatchCommandRef,
    onAdjustZoomRef,
    onStatusToastRef,
    onRecordKeystrokeRef,
    setSearchOpen,
    setReplaceOpen,
    setSearchInput,
    setSearchFocusSignal,
    setAutocomplete,
    setQuickFixMenu,
    setLspHoverCard,
    playTypingSound,
    getCoordsRelativeToContainer,
    showPopoverAt,
    handleLspJumpToDefinition,
    handleTriggerLspHover,
    openRenameAtCursor,
    updateAutocompleteAt,
    applyAutocompleteItem,
    applyQuickFix,
  });

  const showMinimap = (settings.showMinimap ?? true) && lines.length > 24 && !settings.zenMode;

  return (
    <div
      ref={containerRef}
      onKeyDownCapture={handleContainerKeyDown}
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{ backgroundColor: 'transparent', color: palette.text }}
    >
      <BreadcrumbBar
        file={file}
        files={files}
        activeBreadcrumbChain={activeBreadcrumbChain}
        breadcrumbSymbols={breadcrumbSymbols}
        palette={palette}
        searchOpen={searchOpen}
        lineCount={lines.length}
        virtualized={true}
        onToggleSearch={() => {
          setSearchOpen((v) => !v);
          setSearchFocusSignal((s) => s + 1);
        }}
        onJumpToLine={jumpToLine}
        onOpenFileById={onOpenFileById}
        onOpenWikilink={onOpenWikilink}
        onFocusEditor={focusEditor}
        trailingActions={
          <EditorActionBar
            palette={palette}
            canFormat={(isPythonFile && blackFormatterActive) || isSqlFile}
            onFormat={() => {
              const formatted = isSqlFile
                ? formatSqlCode(file.content, settings.sqlFormatUppercase ?? true)
                : formatPythonCode(file.content);
              if (formatted === file.content) {
                onStatusToast(isSqlFile ? 'SQL already formatted' : 'Already formatted');
              } else {
                onChangeContent(formatted, Math.min(cursor, formatted.length));
                onStatusToast(isSqlFile ? `Formatted SQL (${settings.sqlDialect})` : 'Formatted Python');
              }
            }}
            canShowHistory={Boolean(onRestoreSnapshot)}
            historyOpen={historyOpen}
            onToggleHistory={() => setHistoryOpen((v) => !v)}
            canDebug={Boolean(isPythonFile && onDebugCodeFile)}
            isDebugging={Boolean(debugActiveLine)}
            onDebug={onDebugCodeFile}
            canRun={Boolean((isPythonFile || isRunnableJs || isSqlFile || isHtmlFile) && onRunCodeFile)}
            isSqlFile={isSqlFile}
            isPythonFile={isPythonFile}
            isHtmlFile={isHtmlFile}
            onRun={onRunCodeFile}
            dynamicActions={dynamicActions}
            onDynamicAction={handleDynamicAction}
            leading={
              <>
                {(errorCount > 0 || warnCount > 0 || infoCount > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      const first = diagnostics[0];
                      if (first) jumpToLine(first.line - 1);
                    }}
                    data-tooltip={diagnostics[0]?.message || 'Jump to first diagnostic'}
                    className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-1.5 py-0.5 whitespace-nowrap hover:bg-white/6"
                  >
                    {errorCount > 0 && (
                      <span className="flex items-center gap-0.5 text-rose-400 tabular-nums">
                        <AlertCircle className="h-3 w-3" />
                        {errorCount}
                      </span>
                    )}
                    {warnCount > 0 && (
                      <span className="flex items-center gap-0.5 text-amber-400 tabular-nums">
                        <AlertTriangle className="h-3 w-3" />
                        {warnCount}
                      </span>
                    )}
                    {infoCount > 0 && (
                      <span className="flex items-center gap-0.5 text-sky-400 tabular-nums">
                        <Info className="h-3 w-3" />
                        {infoCount}
                      </span>
                    )}
                  </button>
                )}
              </>
            }
          />
        }
      />

      {searchOpen && (
        <EditorFindBar
          palette={palette}
          keybindings={settings.keybindings}
          searchInput={searchInput}
          onSearchChange={setSearchInput}
          replaceOpen={replaceOpen}
          onToggleReplace={() => setReplaceOpen((v) => !v)}
          replaceInput={replaceInput}
          onReplaceChange={setReplaceInput}
          caseSensitive={searchCaseSensitive}
          onToggleCase={() => setSearchCaseSensitive((v) => !v)}
          wholeWord={searchWholeWord}
          onToggleWholeWord={() => setSearchWholeWord((v) => !v)}
          regex={searchRegex}
          onToggleRegex={() => setSearchRegex((v) => !v)}
          matchCount={matchStats.count}
          activeMatchIdx={matchStats.active > 0 ? matchStats.active - 1 : 0}
          regexError={matchStats.error}
          focusSignal={searchFocusSignal}
          onJumpMatch={handleJumpMatch}
          onReplaceCurrent={handleReplaceCurrent}
          onReplaceAll={handleReplaceAll}
          onClose={() => {
            setSearchOpen(false);
            focusEditor();
          }}
        />
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div ref={cmHostRef} className="h-full min-h-0 min-w-0 flex-1 overflow-hidden" />
        {showMinimap && !livePreviewOpen && (
          <MemoizedMinimap
            lines={lines}
            activeLineIdx={activeLineIdx}
            diagnosticsByLine={diagnosticsByLine}
            palette={palette}
            onJumpToLine={jumpToLine}
          />
        )}
        {livePreviewOpen && isHtmlFile && liveServerInstalled && (
          <LivePreviewPane
            file={file}
            files={files}
            palette={palette}
            onClose={() => {
              setLivePreviewOpen(false);
              onStatusToast('Live Server stopped');
            }}
          />
        )}
      </div>

      <EditorOverlays
        file={file}
        files={files}
        settings={settings}
        palette={palette}
        vim={vim}
        showMinimap={showMinimap}
        autocomplete={autocomplete}
        autocompletePos={autocompletePos}
        autocompleteItems={autocompleteItems}
        autocompleteListRef={autocompleteListRef}
        applyAutocompleteItem={applyAutocompleteItem}
        quickFixMenu={quickFixMenu}
        applyQuickFix={applyQuickFix}
        renameState={renameState}
        onChangeRenameValue={(next) =>
          setRenameState((prev) => (prev ? { ...prev, newName: next, error: null } : null))
        }
        onSubmitRename={(next) => void submitRename(next)}
        onCloseRename={() => setRenameState(null)}
        lspHoverCard={lspHoverCard}
        onCloseLspHover={() => setLspHoverCard(null)}
        popover={popover}
        onCancelHidePopover={cancelHidePopover}
        onScheduleHidePopover={scheduleHidePopover}
        onClosePopover={() => setPopover(null)}
        onOpenWikilink={onOpenWikilink}
        onSplitFile={onSplitFile}
        historyOpen={historyOpen}
        snapshots={snapshots}
        onSaveSnapshot={onSaveSnapshot}
        onRestoreSnapshot={onRestoreSnapshot}
        onCloseHistory={() => setHistoryOpen(false)}
        referencesPeek={referencesPeek}
        onJumpToSymbolLocation={onJumpToSymbolLocation}
        onCloseReferencesPeek={onCloseReferencesPeek}
        onFocusEditor={focusEditor}
      />
    </div>
  );
};
