/**
 * @file src/components/CodeEditor.tsx
 * @description Main CodeMirror 6 Editor orchestrator for MF IDE.
 * Partitioned cleanly into focused modules (every file strictly <= 700 lines):
 *  - src/components/CodeEditor.tsx (main editor layout & hook wiring)
 *  - src/features/editor/hooks/useCodeMirrorView.ts (CM6 EditorView mount, Compartments, doc/cursor/diag/search sync)
 *  - src/features/editor/hooks/useEditorIntelligence.ts (native Rust LSP, diagnostics, autocomplete, Quick Fix)
 *  - src/features/editor/hooks/useEditorKeydown.ts (Modal Vim motions, IDE chords, and editor actions)
 *  - src/features/editor/hooks/useEditorWindowEvents.ts (Sticky Scroll & global find/menu events)
 *  - src/features/editor/components/EditorDocumentChrome.tsx (BreadcrumbBar, ActionBar, Search, Sticky Scroll)
 *  - src/features/editor/components/EditorContextMenu.tsx (Right-click menu & shared document formatter)
 *  - src/features/editor/components/EditorOverlays.tsx (Autocomplete, Quick Fix, Hover, Wikilink, Diff, Peek, HUD)
 */

import React, { useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { KeySoundKind, soundEngine } from '../utils/soundEngine';
import { MemoizedMinimap } from '../features/editor/cm6/editorHelpers';
import { useEditorIntelligence } from '../features/editor/hooks/useEditorIntelligence';
import { useEditorKeydown } from '../features/editor/hooks/useEditorKeydown';
import { useCodeMirrorView } from '../features/editor/hooks/useCodeMirrorView';
import {
  CodeEditorProps,
  useEditorDocumentMetadata,
  useEditorWindowEvents,
  useWikilinkPopoverState,
} from '../features/editor/hooks/useEditorWindowEvents';
import { EditorOverlays } from '../features/editor/components/EditorOverlays';
import {
  EditorContextMenu,
  formatAndSaveDocument,
} from '../features/editor/components/EditorContextMenu';
import {
  EditorMetadataAndStickyHeader,
  EditorTopBar,
} from '../features/editor/components/EditorDocumentChrome';
import { LivePreviewPane } from '../features/editor/components/LivePreviewPane';
import { useEditorLiveAndVim } from '../features/editor/hooks/useEditorLiveAndVim';
import { resolveEditorConfigForPath } from '../features/config/editorConfig';
import { CursorEchoEntry, DocEchoEntry } from '../features/editor/cm6/editorEchoGuard';

export const CodeEditor: React.FC<CodeEditorProps> = React.memo(({
  file: rawFile,
  files,
  settings,
  activePlugins,
  palette,
  cursor,
  vim,
  customKeymaps,
  luaDiagnostics,
  savedContentBaseline,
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
  const previousVimPropRef = useRef(vim);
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

  // Only adopt a new `vim` prop reference when React actually committed a Vim update.
  // An unrelated parent re-render must NEVER overwrite a newer local `vimRef.current` back to 'normal'.
  if (vim !== previousVimPropRef.current) {
    const keepLocalDesiredCol =
      vim.subMode === vimRef.current.subMode &&
      vim.pending === vimRef.current.pending &&
      vimRef.current.desiredCol != null;
    previousVimPropRef.current = vim;
    vimRef.current = keepLocalDesiredCol
      ? { ...vim, desiredCol: vimRef.current.desiredCol }
      : vim;
  }
  if (!viewRef.current) cursorRef.current = cursor;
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
  const [editorCtxMenu, setEditorCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const {
    popover,
    setPopover,
    hidePopoverTimerRef,
    cancelHidePopover,
    scheduleHidePopover,
    showPopoverAt,
  } = useWikilinkPopoverState();

  const hoverTimerRef = useRef<number | null>(null);
  const cursorSyncRafRef = useRef<number | null>(null);
  const lastReportedCursorRef = useRef<number>(cursor);
  const pendingDocEchoesRef = useRef<DocEchoEntry[]>([]);
  const pendingCursorEchoesRef = useRef<CursorEchoEntry[]>([]);

  const effectiveFontSize = Math.round(settings.fontSize * settings.zoomLevel * 10) / 10;
  const isPythonFile = file.language === 'python';
  const isSqlFile = file.language === 'sql';
  const isLuaConfig = file.language === 'lua' || file.name.toLowerCase().endsWith('.lua');
  const isRunnableJs = file.language === 'javascript' || file.language === 'typescript';
  const isHtmlFile = file.language === 'html' || /\.html?$/i.test(file.name);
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

  const {
    livePreviewOpen,
    setLivePreviewOpen,
    liveServerInstalled,
    dynamicActions,
    handleDynamicAction,
  } = useEditorLiveAndVim({
    file,
    activePlugins,
    isHtmlFile,
    isPythonFile,
    isSqlFile,
    cursor,
    vim,
    containerRef,
    viewRef,
    onChangeContent,
    onOpenFileById,
    onStatusToast,
  });

  const deferredContent = useDeferredValue(file.content);
  const {
    ghAuthor,
    createdLabel,
    pushedRemote,
    lines,
    activeLineIdx,
    breadcrumbSymbols,
    activeBreadcrumbChain,
    allWikilinks,
  } = useEditorDocumentMetadata({
    file,
    deferredContent,
    cursor,
    commentWikilinksEnabled,
    viewRef,
  });

  const playTypingSound = useCallback((repeat: boolean, kind: KeySoundKind) => {
    if (repeat || settingsRef.current.soundProfile === 'off') return;
    soundEngine.play(settingsRef.current.soundProfile, { kind, isRepeat: repeat });
  }, []);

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
    onCursorChangeRef.current(
      lineInfo.from,
      Math.round((targetLineNum / Math.max(1, view.state.doc.lines)) * 100)
    );
    view.focus();
  }, []);

  const handleFormatDocument = useCallback(() => {
    formatAndSaveDocument({
      file,
      settings,
      cursor,
      workspaceRootPath,
      onChangeContent,
      onStatusToast,
    });
  }, [cursor, file, onChangeContent, onStatusToast, settings, workspaceRootPath]);

  const {
    diagnostics,
    diagnosticsByLine,
    errorCount,
    warnCount,
    infoCount,
    lspHoverCard,
    setLspHoverCard,
    cancelHideHoverCard,
    scheduleHideHoverCard,
    notifyLiveDocForDiagnostics,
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
  const fastDocChangeRef = useRef(notifyLiveDocForDiagnostics);
  jumpToDefRef.current = handleLspJumpToDefinition;
  triggerHoverRef.current = handleTriggerLspHover;
  showPopoverRef.current = showPopoverAt;
  wikilinksRef.current = allWikilinks;
  fastDocChangeRef.current = notifyLiveDocForDiagnostics;

  const handleJumpToHoverTarget = useCallback(
    (targetFileId: string, targetOffset: number, line1Based: number) => {
      const target = filesRef.current.find((f) => f.id === targetFileId);
      if (!target) return;
      if (target.id === file.id) {
        jumpToLine(Math.max(0, line1Based - 1));
        return;
      }
      if (onJumpToSymbolLocation) {
        onJumpToSymbolLocation({
          fileId: target.id,
          filePath: target.path,
          fileName: target.name,
          line: line1Based,
          col: 1,
          offset: targetOffset,
          preview: target.name,
          kind: 'reference',
          isDefinition: true,
        });
      } else {
        onOpenFileById?.(target.id);
      }
    },
    [file.id, filesRef, jumpToLine, onJumpToSymbolLocation, onOpenFileById]
  );

  const editorConfigRules = useMemo(
    () => resolveEditorConfigForPath(file.path, files),
    [file.path, files]
  );

  const { handleJumpMatch, handleReplaceCurrent, handleReplaceAll } = useCodeMirrorView({
    file,
    settings,
    palette,
    effectiveFontSize,
    resolvedTabSize: editorConfigRules.indentSize ?? editorConfigRules.tabWidth,
    resolvedIndentStyle: editorConfigRules.indentStyle,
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
    onFastDocChangeRef: fastDocChangeRef,
    setLspHoverCard,
    setMatchStats,
    scheduleHidePopover,
    scheduleHideHoverCard,
  });

  const stickyScopes = useEditorWindowEvents({
    fileId: file.id,
    searchOpen,
    containerRef,
    cmHostRef,
    viewRef,
    handleJumpMatch,
    focusEditor,
    setSearchOpen,
    setReplaceOpen,
    setSearchInput,
    setSearchFocusSignal,
    setEditorCtxMenu,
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
    pendingDocEchoesRef,
    pendingCursorEchoesRef,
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
      <EditorTopBar
        file={file}
        files={files}
        settings={settings}
        palette={palette}
        activeBreadcrumbChain={activeBreadcrumbChain}
        breadcrumbSymbols={breadcrumbSymbols}
        lineCount={lines.length}
        searchOpen={searchOpen}
        searchInput={searchInput}
        replaceOpen={replaceOpen}
        replaceInput={replaceInput}
        searchCaseSensitive={searchCaseSensitive}
        searchWholeWord={searchWholeWord}
        searchRegex={searchRegex}
        searchFocusSignal={searchFocusSignal}
        matchStats={matchStats}
        canFormat={
          (isPythonFile && blackFormatterActive) ||
          isSqlFile ||
          file.language === 'html' ||
          file.language === 'css' ||
          file.language === 'json'
        }
        canShowHistory={Boolean(onRestoreSnapshot)}
        historyOpen={historyOpen}
        canDebug={Boolean(isPythonFile && onDebugCodeFile)}
        isDebugging={Boolean(debugActiveLine)}
        canRun={Boolean((isPythonFile || isRunnableJs || isSqlFile || isHtmlFile) && onRunCodeFile)}
        isSqlFile={isSqlFile}
        isPythonFile={isPythonFile}
        isHtmlFile={isHtmlFile}
        dynamicActions={dynamicActions}
        onDynamicAction={handleDynamicAction}
        errorCount={errorCount}
        warnCount={warnCount}
        infoCount={infoCount}
        firstDiagnostic={diagnostics[0]}
        onToggleSearch={() => {
          setSearchOpen((v) => !v);
          setSearchFocusSignal((s) => s + 1);
        }}
        onJumpToLine={jumpToLine}
        onOpenFileById={onOpenFileById}
        onOpenWikilink={onOpenWikilink}
        onFocusEditor={focusEditor}
        onFormatDocument={handleFormatDocument}
        onToggleHistory={() => setHistoryOpen((v) => !v)}
        onDebug={onDebugCodeFile}
        onRun={onRunCodeFile}
        onSearchChange={setSearchInput}
        onToggleReplace={() => setReplaceOpen((v) => !v)}
        onReplaceChange={setReplaceInput}
        onToggleCase={() => setSearchCaseSensitive((v) => !v)}
        onToggleWholeWord={() => setSearchWholeWord((v) => !v)}
        onToggleRegex={() => setSearchRegex((v) => !v)}
        onJumpMatch={handleJumpMatch}
        onReplaceCurrent={handleReplaceCurrent}
        onReplaceAll={handleReplaceAll}
        onCloseSearch={() => {
          setSearchOpen(false);
          focusEditor();
        }}
      />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <EditorMetadataAndStickyHeader
            file={file}
            palette={palette}
            ghAuthor={ghAuthor}
            createdLabel={createdLabel}
            pushedRemote={pushedRemote}
            stickyScopes={stickyScopes}
            onStatusToast={onStatusToast}
            onJumpToLine={jumpToLine}
          />
          <div
            ref={cmHostRef}
            onKeyDownCapture={(e) => {
              if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') {
                e.preventDefault();
                e.stopPropagation();
                const view = viewRef.current;
                const coords = view?.coordsAtPos(view.state.selection.main.head);
                const rect = cmHostRef.current?.getBoundingClientRect();
                setEditorCtxMenu({
                  x: coords ? coords.left : rect ? rect.left + 80 : 120,
                  y: coords ? coords.bottom + 4 : rect ? rect.top + 80 : 120,
                });
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setEditorCtxMenu({ x: e.clientX, y: e.clientY });
            }}
            className="min-h-0 min-w-0 flex-1 overflow-hidden"
          />
        </div>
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
        onHoverCardMouseEnter={cancelHideHoverCard}
        onHoverCardMouseLeave={scheduleHideHoverCard}
        onJumpToHoverTarget={handleJumpToHoverTarget}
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

      <EditorContextMenu
        point={editorCtxMenu}
        file={file}
        settings={settings}
        palette={palette}
        isHtmlFile={isHtmlFile}
        isPythonFile={isPythonFile}
        isSqlFile={isSqlFile}
        viewRef={viewRef}
        onClose={() => setEditorCtxMenu(null)}
        onRunCodeFile={onRunCodeFile}
        onFormatDocument={handleFormatDocument}
        onOpenFind={(withReplace) => {
          setSearchOpen(true);
          if (withReplace) setReplaceOpen(true);
          setSearchFocusSignal((s) => s + 1);
        }}
        onGoToDefinitionAtHead={(pos) => void handleLspJumpToDefinition(pos)}
        onOpenRename={openRenameAtCursor}
        onOpenHistory={() => setHistoryOpen(true)}
        onSplitFile={onSplitFile}
      />
    </div>
  );
});
