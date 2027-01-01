/**
 * @file src/components/CodeEditor.tsx
 * @description Main CodeMirror 6 Editor orchestrator for MF IDE.
 * Partitioned cleanly into focused modules (every file strictly < 700 lines):
 *  - src/components/CodeEditor.tsx (main editor layout & hook wiring)
 *  - src/features/editor/hooks/useCodeMirrorView.ts (CM6 EditorView mount, Compartments, doc/cursor/diag/search sync)
 *  - src/features/editor/hooks/useEditorIntelligence.ts (native Rust LSP, diagnostics, autocomplete, Quick Fix)
 *  - src/features/editor/hooks/useEditorKeydown.ts (Modal Vim motions, IDE chords, and editor actions)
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
import { formatCss, formatHtml, formatJson } from '../features/editor/utils/webFormatter';
import { VimState } from '../utils/vimEngine';
import { KeySoundKind, soundEngine } from '../utils/soundEngine';
import { FileSnapshot } from '../utils/fileHistory';
import { SymbolLocation } from '../utils/symbolNav';
import { BreadcrumbBar } from '../features/breadcrumb';
import { EditorActionBar } from '../features/editorActions';
import { InputSearch } from '../features/inputSearch';
import { fsWriteTextFile, joinDiskPath } from '../utils/tauriBridge';
import { MenuContainer, MenuEntry } from './ui';
import { formatKeyComboDisplay } from '../utils/vscodeImport';
import {
  Code2,
  History,
  Keyboard,
  Play,
  Replace,
  Search,
  Sparkles,
  SplitSquareHorizontal,
  Wand2,
} from 'lucide-react';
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
  GITHUB_AUTH_CHANGED_EVENT,
  loadCachedGitHubProfile,
} from '../features/github/githubClient';
import { getAppConfig } from '../utils/appConfigStore';
import { hexWithAlpha } from '../data/themes';
import { useEditorLiveAndVim } from '../features/editor/hooks/useEditorLiveAndVim';
import { resolveEditorConfigForPath } from '../features/config/editorConfig';
import { getEnclosingScopesAtLine, StickyScope } from '../features/editor/cm6/stickyScrollExtension';
import { CursorEchoEntry, DocEchoEntry } from '../features/editor/cm6/editorEchoGuard';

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
  // An unrelated parent re-render (e.g., typing right after `i`/`a`/`o`/`c`, diagnostics,
  // or streaming) must NEVER overwrite a newer local `vimRef.current` back to 'normal'.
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
  if (!viewRef.current) {
    cursorRef.current = cursor;
  }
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
  const [ghAuthor, setGhAuthor] = useState<string | null>(() => loadCachedGitHubProfile()?.login ?? null);
  useEffect(() => {
    const sync = () => setGhAuthor(loadCachedGitHubProfile()?.login ?? null);
    window.addEventListener(GITHUB_AUTH_CHANGED_EVENT, sync);
    return () => window.removeEventListener(GITHUB_AUTH_CHANGED_EVENT, sync);
  }, []);
  const createdLabel = useMemo(() => {
    if (!file.createdAt) return null;
    const d = new Date(file.createdAt);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }, [file.createdAt]);
  const pushedRemote = useMemo(() => {
    const raw = getAppConfig<{ remoteUrl?: string; branch?: string } | null>('mf_local_git_state_v1', null);
    if (!raw?.remoteUrl) return null;
    const slug = raw.remoteUrl
      .replace(/\.git$/i, '')
      .replace(/^https?:\/\/[^/]+\//i, '')
      .replace(/^git@[^:]+:/i, '');
    return slug ? (raw.branch ? `${slug} · ${raw.branch}` : slug) : null;
  }, [file.id]);
  const [editorCtxMenu, setEditorCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const [popover, setPopover] = useState<ActivePopoverState | null>(null);

  const hoverTimerRef = useRef<number | null>(null);
  const hidePopoverTimerRef = useRef<number | null>(null);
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
  const deferredLines = useMemo(
    () => deferredContent.split('\n'),
    [deferredContent]
  );
  const lines = deferredLines;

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
    setLspHoverCard,
    setMatchStats,
    scheduleHidePopover,
  });

  // Sticky Scroll: track top visible line while scrolling inside large blocks/functions
  const [stickyScopes, setStickyScopes] = useState<StickyScope[]>([]);
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const scroller = view.scrollDOM;
    let rafId: number | null = null;
    const updateSticky = () => {
      rafId = null;
      const liveView = viewRef.current;
      if (!liveView || liveView.scrollDOM.scrollTop < 28) {
        setStickyScopes((prev) => (prev.length === 0 ? prev : []));
        return;
      }
      const topPos = liveView.lineBlockAtHeight(liveView.scrollDOM.scrollTop + 4).from;
      const topLine = liveView.state.doc.lineAt(topPos).number;
      const next = getEnclosingScopesAtLine(liveView.state.doc.toString(), topLine, 3);
      setStickyScopes((prev) =>
        prev.length === next.length && prev.every((s, i) => s.line === next[i].line && s.text === next[i].text)
          ? prev
          : next
      );
    };
    const onScroll = () => {
      if (rafId === null) rafId = window.requestAnimationFrame(updateSticky);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    updateSticky();
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [file.id, viewRef]);

  // Wire global keybinding events (Ctrl+F, Ctrl+H, F3, Shift+F3, Esc) dispatched by useIdeKeybindings
  // so Find & Replace always opens, steps, and closes reliably even though window capture intercepts first.
  useEffect(() => {
    const isTargetPane = () => {
      const container = containerRef.current;
      if (!container) return false;
      const allEditors = document.querySelectorAll('.cm-editor');
      if (allEditors.length <= 1) return true;
      const active = document.activeElement;
      return Boolean(active && container.contains(active));
    };

    const onFindInFile = (ev: Event) => {
      if (!isTargetPane()) return;
      const wantReplace = Boolean((ev as CustomEvent<{ replace?: boolean }>).detail?.replace);
      const view = viewRef.current;
      if (view) {
        const sel = view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);
        if (sel && !sel.includes('\n')) setSearchInput(sel);
      }
      setSearchOpen(true);
      if (wantReplace) setReplaceOpen(true);
      setSearchFocusSignal((s) => s + 1);
    };

    const onFindStep = (ev: Event) => {
      if (!searchOpen) return;
      if (!isTargetPane()) return;
      const dir = (ev as CustomEvent<{ dir?: number }>).detail?.dir === -1 ? -1 : 1;
      handleJumpMatch(dir);
    };

    const onCloseFindBar = () => {
      if (!searchOpen) return;
      if (!isTargetPane()) return;
      setSearchOpen(false);
      focusEditor();
    };

    window.addEventListener('mindforge:find-in-file', onFindInFile);
    window.addEventListener('mindforge:find-step', onFindStep);
    window.addEventListener('mindforge:close-find-bar', onCloseFindBar);
    return () => {
      window.removeEventListener('mindforge:find-in-file', onFindInFile);
      window.removeEventListener('mindforge:find-step', onFindStep);
      window.removeEventListener('mindforge:close-find-bar', onCloseFindBar);
    };
  }, [searchOpen, handleJumpMatch, focusEditor]);

  useEffect(() => {
    const onOpenEditorMenu = () => {
      const container = containerRef.current;
      if (!container) return;
      const allEditors = document.querySelectorAll('.cm-editor');
      if (allEditors.length > 1 && !container.contains(document.activeElement)) return;
      const view = viewRef.current;
      const coords = view?.coordsAtPos(view.state.selection.main.head);
      const rect = cmHostRef.current?.getBoundingClientRect();
      setEditorCtxMenu({
        x: coords ? coords.left : rect ? rect.left + 80 : 120,
        y: coords ? coords.bottom + 4 : rect ? rect.top + 80 : 120,
      });
    };
    window.addEventListener('mindforge:open-editor-menu', onOpenEditorMenu);
    return () => window.removeEventListener('mindforge:open-editor-menu', onOpenEditorMenu);
  }, []);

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
            canFormat={
              (isPythonFile && blackFormatterActive) ||
              isSqlFile ||
              file.language === 'html' ||
              file.language === 'css' ||
              file.language === 'json'
            }
            onFormat={() => {
              const tabSz = settings.tabSize || 2;
              const formatted = isSqlFile
                ? formatSqlCode(file.content, settings.sqlFormatUppercase ?? true)
                : file.language === 'html'
                  ? formatHtml(file.content, tabSz)
                  : file.language === 'css'
                    ? formatCss(file.content, tabSz)
                    : file.language === 'json'
                      ? formatJson(file.content, tabSz)
                      : formatPythonCode(file.content);
              if (formatted === file.content) {
                onStatusToast('Already formatted');
              } else {
                onChangeContent(formatted, Math.min(cursor, formatted.length));
                if (workspaceRootPath && !file.path.startsWith('.mindforge/')) {
                  void fsWriteTextFile(joinDiskPath(workspaceRootPath, file.path), formatted);
                }
                onStatusToast(
                  isSqlFile
                    ? `Formatted & saved SQL (${settings.sqlDialect})`
                    : `Formatted & saved ${file.language.toUpperCase()}`
                );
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
                    className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-1.5 py-0.5 whitespace-nowrap hover:bg-[var(--mf-hover)]"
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
        <InputSearch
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
        <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {createdLabel && (
            <button
              type="button"
              onClick={() =>
                onStatusToast(
                  `${file.path} · Created ${new Date(file.createdAt).toLocaleString()} by ${ghAuthor ? `@${ghAuthor}` : 'Local'}${pushedRemote ? ` · ${pushedRemote}` : ''}`
                )
              }
              className="flex shrink-0 cursor-pointer items-center gap-1.5 bg-transparent px-4 pt-1 pb-0 text-left font-mono text-[10px] leading-[14px] transition-opacity select-none hover:opacity-75"
              style={{
                color: hexWithAlpha(palette.muted, palette.isLight ? 0.55 : 0.42),
                backgroundColor: 'transparent',
              }}
              title="File creation metadata (preserved across edits)"
            >
              <span>{ghAuthor ? `@${ghAuthor}` : 'Local'}</span>
              <span aria-hidden="true">·</span>
              <span>created {createdLabel}</span>
              {pushedRemote && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{pushedRemote}</span>
                </>
              )}
            </button>
          )}
          {stickyScopes.length > 0 && (
            <div
              data-sticky-scroll="true"
              className="z-10 shrink-0 select-none"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, palette.isLight ? 0.94 : 0.92),
                backdropFilter: 'blur(8px)',
                borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.2)}`,
              }}
            >
              {stickyScopes.map((scope) => (
                <button
                  key={scope.line}
                  type="button"
                  onClick={() => jumpToLine(scope.line - 1)}
                  className="flex w-full cursor-pointer items-center gap-2 bg-transparent px-4 py-[1.5px] text-left font-mono text-[11px] leading-[16px] transition-colors hover:bg-[var(--mf-hover)]"
                  style={{ color: hexWithAlpha(palette.text, 0.72) }}
                  title={`Jump to line ${scope.line}`}
                >
                  <span
                    className="w-6 shrink-0 text-right text-[10px] tabular-nums opacity-45"
                    style={{ color: palette.muted }}
                  >
                    {scope.line}
                  </span>
                  <span className="truncate">{scope.text}</span>
                </button>
              ))}
            </div>
          )}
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

      <MenuContainer
        open={Boolean(editorCtxMenu)}
        point={editorCtxMenu}
        palette={palette}
        width={236}
        onClose={() => setEditorCtxMenu(null)}
        items={(() => {
          const kb = (id: string, fallback: string) => {
            const found = settings.keybindings.find((k) => k.id === id);
            return formatKeyComboDisplay(found?.keys || fallback);
          };
          const items: MenuEntry[] = [];
          if (isHtmlFile || isPythonFile || isSqlFile || file.language === 'javascript' || file.language === 'typescript') {
            items.push({
              id: 'ctx_run',
              label: isHtmlFile ? 'Preview in Browser' : 'Run File',
              shortcut: isSqlFile ? kb('runCode', 'ctrl+enter') : 'F5',
              icon: <Play className="h-3.5 w-3.5" />,
              onSelect: () => onRunCodeFile?.(),
            });
          }
          if (isPythonFile || isSqlFile || file.language === 'html' || file.language === 'css' || file.language === 'json') {
            items.push({
              id: 'ctx_format',
              label: 'Format Document',
              shortcut: kb('formatCode', 'ctrl+alt+l'),
              icon: <Wand2 className="h-3.5 w-3.5" />,
              onSelect: () => {
                const tabSz = settings.tabSize || 2;
                const formatted = isSqlFile
                  ? formatSqlCode(file.content, settings.sqlFormatUppercase ?? true)
                  : file.language === 'html'
                    ? formatHtml(file.content, tabSz)
                    : file.language === 'css'
                      ? formatCss(file.content, tabSz)
                      : file.language === 'json'
                        ? formatJson(file.content, tabSz)
                        : formatPythonCode(file.content);
                if (formatted !== file.content) {
                  onChangeContent(formatted, Math.min(cursor, formatted.length));
                  if (workspaceRootPath && !file.path.startsWith('.mindforge/')) {
                    void fsWriteTextFile(joinDiskPath(workspaceRootPath, file.path), formatted);
                  }
                  onStatusToast(`Formatted & saved ${file.language.toUpperCase()}`);
                } else {
                  onStatusToast('Already formatted');
                }
              },
            });
          }
          if (items.length > 0) items.push({ kind: 'separator', id: 'ctx_sep_1' });
          items.push(
            {
              id: 'ctx_find',
              label: 'Find in File',
              shortcut: kb('findInFile', 'ctrl+f'),
              icon: <Search className="h-3.5 w-3.5" />,
              onSelect: () => {
                setSearchOpen(true);
                setSearchFocusSignal((s) => s + 1);
              },
            },
            {
              id: 'ctx_replace',
              label: 'Replace in File',
              shortcut: kb('replaceInFile', 'ctrl+h'),
              icon: <Replace className="h-3.5 w-3.5" />,
              onSelect: () => {
                setSearchOpen(true);
                setReplaceOpen(true);
                setSearchFocusSignal((s) => s + 1);
              },
            },
            {
              id: 'ctx_def',
              label: 'Go to Definition',
              shortcut: kb('goToDefinition', 'f12'),
              icon: <Code2 className="h-3.5 w-3.5" />,
              onSelect: () => {
                const view = viewRef.current;
                if (!view) return;
                void handleLspJumpToDefinition(view.state.selection.main.head);
              },
            },
            {
              id: 'ctx_rename',
              label: 'Rename Symbol',
              shortcut: kb('renameSymbol', 'f2'),
              icon: <Sparkles className="h-3.5 w-3.5" />,
              onSelect: () => openRenameAtCursor(),
            },
            { kind: 'separator', id: 'ctx_sep_2' },
            {
              id: 'ctx_history',
              label: 'File History & Diff',
              icon: <History className="h-3.5 w-3.5" />,
              onSelect: () => setHistoryOpen(true),
            },
            {
              id: 'ctx_split',
              label: 'Split Editor',
              icon: <SplitSquareHorizontal className="h-3.5 w-3.5" />,
              onSelect: () => onSplitFile(file),
            },
            {
              id: 'ctx_shortcuts',
              label: 'Customize Shortcuts…',
              shortcut: kb('openShortcuts', 'ctrl+?'),
              icon: <Keyboard className="h-3.5 w-3.5" />,
              onSelect: () => {
                window.dispatchEvent(
                  new CustomEvent('mindforge:open-settings-tab', { detail: { section: 'keybindings' } })
                );
              },
            }
          );
          return items;
        })()}
      />
    </div>
  );
});
