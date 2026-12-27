/**
 * @file src/components/CodeEditor.tsx
 * @description Virtualized CodeMirror 6 Editor Core for MF IDE.
 * Replaces the legacy <textarea> + <pre> overlay with CodeMirror 6's incremental viewport renderer
 * for 120fps scrolling on 50,000+ line files, pixel-exact caret alignment, native folding ({...}),
 * native Search/Replace, multi-cursor, Neovim modal keybindings, and native Rust LSP integration.
 */
import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Info,
  X,
} from 'lucide-react';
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
import {
  bracketMatching,
  foldAll,
  foldCode,
  indentOnInput,
  indentUnit,
  unfoldAll,
  unfoldCode,
} from '@codemirror/language';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  redo,
  undo,
} from '@codemirror/commands';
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
import {
  AppSettings,
  CodeDiagnostic,
  CompletionItem,
  CompletionKind,
  CustomKeymap,
  FileWithPath,
  LuaDiagnostic,
  SqlDialect,
  ThemePalette,
} from '../types';
import { hexWithAlpha } from '../data/themes';
import { fuzzyScore } from '../utils/wikilinks';
import {
  createWikilinkIndex,
  extractFileWikilinks,
  getLanguageBadge,
  isCursorInComment,
  resolveFileWikilinkFromIndex,
} from '../utils/workspace';
import {
  getCodeCompletions,
  getQuickFixesAtLine,
  insertAutoImportIntoPython,
  insertAutoImportIntoTsJs,
  QuickFixAction,
} from '../utils/completionEngine';
import { analyzePythonCode, formatPythonCode } from '../utils/pythonEngine';
import { analyzeSqlCode, formatSqlCode } from '../utils/sqlEngine';
import { eventToKeyCombo, normalizeKeyCombo } from '../utils/vscodeImport';
import { handleVimKey, VimState } from '../utils/vimEngine';
import { KeySoundKind, soundEngine } from '../utils/soundEngine';
import { FileSnapshot } from '../utils/fileHistory';
import { getIdentifierAtOffset, SymbolLocation } from '../utils/symbolNav';
import {
  LspCompletionResultItem,
  requestLspCompletion,
  requestLspDefinition,
  requestLspHover,
  subscribeLspDiagnostics,
  syncLspDocument,
} from '../features/lsp/lspClient';
import { BreadcrumbBar } from '../features/breadcrumb';
import { EditorActionBar } from '../features/editorActions';
import { EditorFindBar } from '../features/editor/EditorFindBar';
import { ActivePopoverState, WikilinkPopover } from './WikilinkPopover';
import { DiffHistoryPanel } from './DiffHistoryPanel';
import { buildMfEditorTheme } from '../features/editor/cm6/cmTheme';
import { getCmLanguageExtension } from '../features/editor/cm6/cmLanguages';
import {
  createBreakpointGutter,
  createDimInactiveLines,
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
} from '../features/editor/cm6/cmExtensions';
import {
  BreadcrumbSymbol,
  extractBreadcrumbSymbols,
  MemoizedMinimap,
  offsetToLspPosition,
} from '../features/editor/cm6/editorHelpers';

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
  workspaceRootPath?: string | null;
  gutterTests?: Array<{ id: string; name: string; line: number; status: 'idle' | 'running' | 'pass' | 'fail' }>;
  onRunSingleTest?: (testId: string) => void;
}

interface AutocompleteState {
  mode: 'code' | 'wikilink';
  triggerOffset: number;
  query: string;
  selectedIdx: number;
}

function writeToSystemClipboard(text: string): void {
  if (!text) return;
  try {
    void navigator.clipboard?.writeText(text).catch(() => {});
  } catch {
    // ignore clipboard errors in restricted iframes
  }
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

  // Dynamic CM6 Compartments (reconfigure in place without rebuilding EditorView)
  const themeComp = useRef(new Compartment()).current;
  const langComp = useRef(new Compartment()).current;
  const lineNumbersComp = useRef(new Compartment()).current;
  const wrapComp = useRef(new Compartment()).current;
  const tabSizeComp = useRef(new Compartment()).current;
  const activeLineComp = useRef(new Compartment()).current;
  const dimComp = useRef(new Compartment()).current;
  const markupComp = useRef(new Compartment()).current;

  // UI state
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
  const [autocomplete, setAutocomplete] = useState<AutocompleteState | null>(null);
  const [autocompletePos, setAutocompletePos] = useState<{ left: number; top: number }>({ left: 48, top: 64 });
  const [lspCompletions, setLspCompletions] = useState<LspCompletionResultItem[]>([]);
  const [quickFixMenu, setQuickFixMenu] = useState<{
    actions: QuickFixAction[];
    selectedIdx: number;
    left: number;
    top: number;
  } | null>(null);
  const [lspDiagnostics, setLspDiagnostics] = useState<CodeDiagnostic[]>([]);
  const [lspHoverCard, setLspHoverCard] = useState<{
    text: string;
    serverId?: string;
    left: number;
    top: number;
  } | null>(null);
  const [popover, setPopover] = useState<ActivePopoverState | null>(null);

  const hoverTimerRef = useRef<number | null>(null);
  const hidePopoverTimerRef = useRef<number | null>(null);
  const autocompleteListRef = useRef<HTMLDivElement | null>(null);

  const effectiveFontSize = Math.round(settings.fontSize * settings.zoomLevel * 10) / 10;
  const isPythonFile = file.language === 'python';
  const isSqlFile = file.language === 'sql';
  const isLuaConfig = file.language === 'lua' || file.name.toLowerCase().endsWith('.lua');
  const isRunnableJs = file.language === 'javascript' || file.language === 'typescript';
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

  const deferredContent = useDeferredValue(file.content);
  const lines = useMemo(() => file.content.split('\n'), [file.content]);
  const deferredLines = useMemo(() => deferredContent.split('\n'), [deferredContent]);

  const activeLineIdx = useMemo(() => {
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

  const wikilinkIndex = useMemo(() => createWikilinkIndex(files), [files]);
  const allWikilinks = useMemo(
    () => extractFileWikilinks(deferredContent, file.language, commentWikilinksEnabled),
    [deferredContent, file.language, commentWikilinksEnabled]
  );

  const playTypingSound = useCallback(
    (repeat: boolean, kind: KeySoundKind) => {
      if (repeat || settingsRef.current.soundProfile === 'off') return;
      soundEngine.play(settingsRef.current.soundProfile, { kind, isRepeat: repeat });
    },
    []
  );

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
      setPopover({
        target,
        x,
        y,
        inComment,
        pinned,
      });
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

  // Native Rust / Mason LSP integration
  useEffect(() => {
    setLspDiagnostics([]);
    setLspHoverCard(null);
    setLspCompletions([]);
    setAutocomplete(null);
    setQuickFixMenu(null);
  }, [file.id, file.language]);

  useEffect(() => {
    if (!isLspSupportedLang) return;
    const normCurrent = file.path.replace(/\\/g, '/').toLowerCase();
    return subscribeLspDiagnostics((ev) => {
      const normEv = ev.filePath.replace(/\\/g, '/').toLowerCase();
      if (normEv === normCurrent || normEv.endsWith(`/${normCurrent}`)) {
        setLspDiagnostics(ev.diagnostics);
      }
    });
  }, [file.path, isLspSupportedLang]);

  useEffect(() => {
    if (!isLspSupportedLang) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void syncLspDocument({
        language: file.language,
        filePath: file.path,
        content: deferredContent,
        workspaceRoot: workspaceRootPath,
      }).then((res) => {
        if (!cancelled && res.ok) setLspDiagnostics(res.diagnostics);
      });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [file.id, file.path, file.language, deferredContent, isLspSupportedLang, workspaceRootPath]);

  const builtinDiagnostics: CodeDiagnostic[] = useMemo(() => {
    if (
      isPythonFile &&
      (activePlugins.has('ms-python.python') ||
        activePlugins.has('ms-python.vscode-pylance') ||
        activePlugins.has('charliermarsh.ruff'))
    ) {
      return analyzePythonCode(deferredContent, activePlugins.has('charliermarsh.ruff'));
    }
    if (isSqlFile && sqlToolsActive) {
      return analyzeSqlCode(deferredContent, settings.sqlDialect);
    }
    if (isLuaConfig) {
      return luaDiagnostics.map((d) => ({
        line: d.line,
        severity: d.severity,
        source: 'lua',
        message: d.message,
      }));
    }
    return [];
  }, [isPythonFile, isSqlFile, sqlToolsActive, isLuaConfig, deferredContent, activePlugins, luaDiagnostics, settings.sqlDialect]);

  const diagnostics: CodeDiagnostic[] = useMemo(() => {
    if (lspDiagnostics.length === 0) return builtinDiagnostics;
    const seen = new Set<string>();
    const merged: CodeDiagnostic[] = [];
    for (const d of [...lspDiagnostics, ...builtinDiagnostics]) {
      const key = `${d.line}:${d.code ?? d.message.slice(0, 24)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(d);
    }
    return merged.sort((a, b) => a.line - b.line).slice(0, 80);
  }, [lspDiagnostics, builtinDiagnostics]);

  const diagnosticsByLine = useMemo(() => {
    const map = new Map<number, CodeDiagnostic>();
    for (const d of diagnostics) {
      if (!map.has(d.line - 1)) map.set(d.line - 1, d);
    }
    return map;
  }, [diagnostics]);

  const errorCount = useMemo(() => diagnostics.filter((d) => d.severity === 'error').length, [diagnostics]);
  const warnCount = useMemo(() => diagnostics.filter((d) => d.severity === 'warning').length, [diagnostics]);
  const infoCount = useMemo(() => diagnostics.filter((d) => d.severity === 'info').length, [diagnostics]);

  const handleLspJumpToDefinition = useCallback(
    async (realOffset: number, fallbackSymbol?: string) => {
      if (!isLspSupportedLang) {
        if (fallbackSymbol && onGoToDefinition) onGoToDefinition(fallbackSymbol);
        return;
      }
      const pos = offsetToLspPosition(contentRef.current, realOffset);
      const res = await requestLspDefinition({
        language: file.language,
        filePath: file.path,
        content: contentRef.current,
        line: pos.line,
        character: pos.character,
        workspaceRoot: workspaceRootPath,
      });
      if (res.ok && res.locations.length > 0 && onJumpToSymbolLocation) {
        const loc = res.locations[0];
        const normTarget = loc.filePath.replace(/\\/g, '/').toLowerCase();
        const normRoot = (workspaceRootPath ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
        const relTarget =
          normRoot && normTarget.startsWith(`${normRoot}/`)
            ? normTarget.slice(normRoot.length + 1)
            : normTarget;
        const matchedFile = filesRef.current.find((f) => {
          const fp = f.path.replace(/\\/g, '/').toLowerCase();
          return fp === relTarget || fp === normTarget || normTarget.endsWith(`/${fp}`);
        });
        if (matchedFile) {
          const targetLines = matchedFile.content.split('\n');
          const lineIdx = Math.max(0, Math.min(loc.line - 1, targetLines.length - 1));
          let off = 0;
          for (let i = 0; i < lineIdx; i++) off += (targetLines[i]?.length ?? 0) + 1;
          off += Math.max(0, loc.col - 1);
          onJumpToSymbolLocation({
            fileId: matchedFile.id,
            filePath: matchedFile.path,
            fileName: matchedFile.name,
            line: loc.line,
            col: loc.col,
            offset: off,
            preview: (targetLines[lineIdx] ?? '').trim(),
            kind: 'reference',
            isDefinition: true,
          });
          return;
        }
      }
      if (fallbackSymbol && onGoToDefinition) {
        onGoToDefinition(fallbackSymbol);
      }
    },
    [isLspSupportedLang, file.language, file.path, workspaceRootPath, onJumpToSymbolLocation, onGoToDefinition]
  );

  const handleTriggerLspHover = useCallback(
    async (realOffset: number, screenLeft: number, screenTop: number, quiet = false) => {
      if (!isLspSupportedLang) return false;
      const pos = offsetToLspPosition(contentRef.current, realOffset);
      const res = await requestLspHover({
        language: file.language,
        filePath: file.path,
        content: contentRef.current,
        line: pos.line,
        character: pos.character,
        workspaceRoot: workspaceRootPath,
      });
      if (res.ok && res.contents) {
        const cRect = containerRef.current?.getBoundingClientRect();
        const maxW = cRect ? cRect.width : 900;
        const maxH = cRect ? cRect.height : 600;
        setLspHoverCard({
          text: res.contents.length > 900 ? `${res.contents.slice(0, 900)}…` : res.contents,
          serverId: res.serverId,
          left: Math.max(12, Math.min(screenLeft, maxW - 390)),
          top: Math.max(8, Math.min(screenTop, maxH - 180)),
        });
        return true;
      }
      if (!quiet) setLspHoverCard(null);
      return false;
    },
    [isLspSupportedLang, file.language, file.path, workspaceRootPath]
  );

  // Ref for handlers accessed inside CM6 DOM event listeners
  const jumpToDefRef = useRef(handleLspJumpToDefinition);
  const triggerHoverRef = useRef(handleTriggerLspHover);
  const showPopoverRef = useRef(showPopoverAt);
  const wikilinksRef = useRef(allWikilinks);
  const autocompleteRef = useRef(autocomplete);
  jumpToDefRef.current = handleLspJumpToDefinition;
  triggerHoverRef.current = handleTriggerLspHover;
  showPopoverRef.current = showPopoverAt;
  wikilinksRef.current = allWikilinks;
  autocompleteRef.current = autocomplete;

  // Trigger autocomplete helper (Insert mode typing or Ctrl+Space)
  const updateAutocompleteAt = useCallback(
    (docText: string, offset: number, forceManual = false) => {
      const before = docText.slice(0, offset);
      // [[wikilink]] autocomplete
      if (commentWikilinksEnabled || file.language === 'markdown') {
        const wikiMatch = before.match(/\[\[([^\[\]\n]{0,60})$/);
        if (wikiMatch) {
          const allowWiki =
            file.language === 'markdown' || isCursorInComment(docText, offset, file.language);
          if (allowWiki) {
            const triggerOffset = offset - wikiMatch[1].length;
            setAutocomplete({
              mode: 'wikilink',
              triggerOffset,
              query: wikiMatch[1],
              selectedIdx: 0,
            });
            setAutocompletePos(getCoordsRelativeToContainer(offset));
            return;
          }
        }
      }

      const codeRes = getCodeCompletions(
        docText,
        offset,
        file.language,
        filesRef.current,
        activePlugins,
        forceManual,
        settingsRef.current.sqlDialect,
        file.path
      );
      if (codeRes && codeRes.items.length > 0) {
        const matchWord = before.match(/[A-Za-z0-9_$-]*$/);
        const query = matchWord ? matchWord[0] : '';
        setAutocomplete({
          mode: 'code',
          triggerOffset: offset - query.length,
          query,
          selectedIdx: 0,
        });
        setAutocompletePos(getCoordsRelativeToContainer(offset));
      } else if (!forceManual) {
        setAutocomplete(null);
      }
    },
    [commentWikilinksEnabled, file.language, file.path, activePlugins, getCoordsRelativeToContainer]
  );

  // Async live LSP completions (never blocks instant local suggestions)
  useEffect(() => {
    if (!autocomplete || autocomplete.mode !== 'code' || !isLspSupportedLang) {
      setLspCompletions([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const targetOffset = autocomplete.triggerOffset + autocomplete.query.length;
      const pos = offsetToLspPosition(contentRef.current, targetOffset);
      void requestLspCompletion({
        language: file.language,
        filePath: file.path,
        content: contentRef.current,
        line: pos.line,
        character: pos.character,
        workspaceRoot: workspaceRootPath,
      }).then((items) => {
        if (!cancelled) setLspCompletions(items);
      });
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    autocomplete?.mode,
    autocomplete?.triggerOffset,
    autocomplete?.query,
    isLspSupportedLang,
    file.language,
    file.path,
    workspaceRootPath,
  ]);

  const autocompleteItems: CompletionItem[] = useMemo(() => {
    if (!autocomplete) return [];
    if (autocomplete.mode === 'wikilink') {
      const q = autocomplete.query.trim();
      const matched = files
        .map((f) => ({ file: f, score: fuzzyScore(q, `${f.path} ${f.name}`) }))
        .filter((x): x is { file: FileWithPath; score: number } => x.score !== null)
        .sort((a, b) => b.score - a.score)
        .slice(0, 10)
        .map<CompletionItem>((x) => {
          const label =
            x.file.language === 'markdown' ? x.file.path.replace(/\.md$/i, '') : x.file.path;
          return {
            id: `wiki_${x.file.id}`,
            label: x.file.path,
            insertText: `[[${label}]]`,
            kind: 'wikilink',
            detail: getLanguageBadge(x.file.language).short,
            fileId: x.file.id,
          };
        });
      if (matched.length === 0 && q) {
        matched.push({
          id: `wiki_new_${q}`,
          label: `Create [[${q}]]`,
          insertText: `[[${q}]]`,
          kind: 'wikilink',
          detail: 'NEW',
        });
      }
      return matched;
    }

    const res = getCodeCompletions(
      file.content,
      autocomplete.triggerOffset + autocomplete.query.length,
      file.language,
      files,
      activePlugins,
      true,
      settings.sqlDialect,
      file.path
    );
    const localItems = res?.items ?? [];
    if (lspCompletions.length === 0) return localItems;

    const queryLower = autocomplete.query.trim().toLowerCase();
    const seen = new Set(localItems.map((i) => i.label));
    const validKinds = new Set<CompletionKind>([
      'keyword',
      'function',
      'class',
      'method',
      'module',
      'variable',
      'type',
      'snippet',
      'property',
      'wikilink',
    ]);
    const mappedLsp: CompletionItem[] = [];
    for (const item of lspCompletions) {
      if (seen.has(item.label)) continue;
      if (queryLower && !item.label.toLowerCase().includes(queryLower)) continue;
      seen.add(item.label);
      const kind: CompletionKind = validKinds.has(item.kind as CompletionKind)
        ? (item.kind as CompletionKind)
        : item.kind === 'interface' || item.kind === 'constructor'
          ? 'type'
          : item.kind === 'field' || item.kind === 'constant'
            ? 'property'
            : 'variable';
      mappedLsp.push({
        id: `lsp_${item.label}_${item.kind}`,
        label: item.label,
        insertText: item.insertText || item.label,
        kind,
        detail: item.detail || 'LSP',
        documentation: item.documentation,
      });
      if (mappedLsp.length >= 24) break;
    }
    return [...mappedLsp, ...localItems].slice(0, 40);
  }, [autocomplete, files, file.content, file.language, file.path, activePlugins, settings.sqlDialect, lspCompletions]);

  const applyAutocompleteItem = useCallback(
    (item: CompletionItem) => {
      const view = viewRef.current;
      const ac = autocompleteRef.current;
      if (!view || !ac) return;
      const from = ac.mode === 'wikilink' ? Math.max(0, ac.triggerOffset - 2) : ac.triggerOffset;
      const to = Math.min(view.state.doc.length, ac.triggerOffset + ac.query.length);
      const insertText = item.insertText;
      const cursorOffset = insertText.length - (item.cursorBack ?? 0);

      view.dispatch({
        changes: { from, to, insert: insertText },
        selection: EditorSelection.cursor(from + Math.max(0, cursorOffset)),
      });

      if (item.autoImportText) {
        const curDoc = view.state.doc.toString();
        const rawCur = from + Math.max(0, cursorOffset);
        const patched =
          file.language === 'python'
            ? insertAutoImportIntoPython(curDoc, item.autoImportText, rawCur)
            : insertAutoImportIntoTsJs(curDoc, item.autoImportText, rawCur);
        if (patched.nextText !== curDoc) {
          const nextCursor = Math.max(0, Math.min(patched.nextText.length, rawCur + patched.cursorDelta));
          isApplyingExternalRef.current = true;
          view.dispatch({
            changes: { from: 0, to: curDoc.length, insert: patched.nextText },
            selection: EditorSelection.cursor(nextCursor),
          });
          isApplyingExternalRef.current = false;
          onChangeContentRef.current(patched.nextText, nextCursor);
        }
      }

      setAutocomplete(null);
      view.focus();
    },
    [file.language]
  );

  const applyQuickFix = useCallback((action: QuickFixAction) => {
    const view = viewRef.current;
    if (!view) return;
    const res = action.apply();
    if (res.nextText !== view.state.doc.toString()) {
      const curPos = Math.max(0, Math.min(res.nextCursor, res.nextText.length));
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: res.nextText },
        selection: EditorSelection.cursor(curPos),
      });
      onStatusToastRef.current(res.toast || `Applied: ${action.title}`);
    }
    setQuickFixMenu(null);
    view.focus();
  }, []);

  // Build CodeMirror 6 EditorView ONCE per mounted editor pane (reconfigured via Compartments!)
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
        highlightSelectionMatches(),
        search({ top: true }),
        createMfFolding(),
        createBreakpointGutter((ln) => onToggleBreakpointRef.current?.(ln)),
        createTestGutter((id) => onRunSingleTestRef.current?.(id)),
        debugLineDecorations,
        inlineDiagnosticsDecorations,
        lineNumbersComp.of(createMfLineNumbers(settingsRef.current.showLineNumbers, settingsRef.current.relativeLineNumbers)),
        activeLineComp.of(
          settingsRef.current.highlightActiveLine
            ? [highlightActiveLine(), highlightActiveLineGutter()]
            : []
        ),
        wrapComp.of(settingsRef.current.wordWrap ? EditorView.lineWrapping : []),
        tabSizeComp.of([
          EditorState.tabSize.of(settingsRef.current.tabSize),
          indentUnit.of(' '.repeat(settingsRef.current.tabSize)),
        ]),
        dimComp.of(createDimInactiveLines(Boolean(settingsRef.current.dimInactiveLines))),
        markupComp.of(createInlineMarkupPlugin(settingsRef.current.wikilinksInComments, true)),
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
          { key: 'Mod-d', run: selectNextOccurrence, preventDefault: true },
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

          if (update.docChanged) {
            const nextText = update.state.doc.toString();
            const nextCur = update.state.selection.main.head;
            contentRef.current = nextText;
            cursorRef.current = nextCur;
            onChangeContentRef.current(nextText, nextCur);
          } else if (update.selectionSet) {
            const nextCur = update.state.selection.main.head;
            if (nextCur !== cursorRef.current) {
              cursorRef.current = nextCur;
              const scroller = update.view.scrollDOM;
              const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
              onCursorChangeRef.current(nextCur, Math.round((scroller.scrollTop / maxScroll) * 100));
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
                const ident = getIdentifierAtOffset(view.state.doc.toString(), pos);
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
              const ident = getIdentifierAtOffset(view.state.doc.toString(), pos);
              if (!ident) return;
              const cRect = containerRef.current?.getBoundingClientRect();
              const left = cRect ? clientX - cRect.left : 60;
              const top = cRect ? clientY - cRect.top + 22 : 60;
              void triggerHoverRef.current(pos, left, top, true);
            }, 480);
            return false;
          },
          mouseleave: () => {
            if (hoverTimerRef.current !== null) {
              window.clearTimeout(hoverTimerRef.current);
              hoverTimerRef.current = null;
            }
            scheduleHidePopover();
            return false;
          },
        }),
      ],
    });

    const view = new EditorView({
      state: startState,
      parent: host,
    });
    viewRef.current = view;

    // Auto-focus editor on mount unless a dialog or text input owns focus
    const activeEl = document.activeElement as HTMLElement | null;
    const tag = activeEl?.tagName;
    if (tag !== 'INPUT' && tag !== 'SELECT' && !(tag === 'TEXTAREA' && !activeEl?.closest('.cm-editor'))) {
      window.requestAnimationFrame(() => {
        if (!document.querySelector('[role="dialog"]')) {
          view.focus();
        }
      });
    }

    return () => {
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
    // Mount once per file tab (key={file.id} in parent ensures clean per-file history/undo stacks)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reconfigure CM6 compartments live on setting/theme/vim changes (zero editor rebuild!)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: [
        themeComp.reconfigure(
          buildMfEditorTheme({
            palette,
            settings,
            effectiveFontSize,
            vimSubMode: vim.subMode,
          })
        ),
        lineNumbersComp.reconfigure(
          createMfLineNumbers(settings.showLineNumbers, settings.relativeLineNumbers)
        ),
        activeLineComp.reconfigure(
          settings.highlightActiveLine ? [highlightActiveLine(), highlightActiveLineGutter()] : []
        ),
        wrapComp.reconfigure(settings.wordWrap ? EditorView.lineWrapping : []),
        tabSizeComp.reconfigure([
          EditorState.tabSize.of(settings.tabSize),
          indentUnit.of(' '.repeat(settings.tabSize)),
        ]),
        dimComp.reconfigure(createDimInactiveLines(Boolean(settings.dimInactiveLines))),
        markupComp.reconfigure(createInlineMarkupPlugin(settings.wikilinksInComments, highlightTodos)),
        langComp.reconfigure(getCmLanguageExtension(file.language, file.name, settings.sqlDialect)),
      ],
    });
  }, [
    palette,
    settings,
    effectiveFontSize,
    vim.subMode,
    file.language,
    file.name,
    highlightTodos,
    themeComp,
    lineNumbersComp,
    activeLineComp,
    wrapComp,
    tabSizeComp,
    dimComp,
    markupComp,
    langComp,
  ]);

  // Sync external document updates (e.g. Formatter, Restore Snapshot, AI edit, reload from disk)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const currentDoc = view.state.doc.toString();
    const fileSwitched = lastFileIdRef.current !== file.id;
    lastFileIdRef.current = file.id;

    if (currentDoc !== file.content || fileSwitched) {
      const clampedCur = Math.max(0, Math.min(cursor, file.content.length));
      isApplyingExternalRef.current = true;
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: file.content },
        selection: EditorSelection.cursor(clampedCur),
      });
      isApplyingExternalRef.current = false;
      contentRef.current = file.content;
      cursorRef.current = clampedCur;
    }
  }, [file.id, file.content, cursor]);

  // Sync external cursor jumps (e.g. Go-to-Definition, Search results, Error click)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const currentHead = view.state.selection.main.head;
    const target = Math.max(0, Math.min(cursor, view.state.doc.length));
    if (target !== currentHead && Math.abs(target - cursorRef.current) > 0) {
      isApplyingExternalRef.current = true;
      view.dispatch({
        selection: EditorSelection.cursor(target),
        effects: EditorView.scrollIntoView(target, { y: 'center' }),
      });
      isApplyingExternalRef.current = false;
      cursorRef.current = target;
    }
  }, [cursor]);

  // Sync breakpoints, debug line, gutter tests, and diagnostics into CM6 without re-rendering lines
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

    // Also push wavy underline ranges to @codemirror/lint
    const cmDiags: CmDiagnostic[] = [];
    for (const d of diagnostics) {
      if (d.line < 1 || d.line > view.state.doc.lines) continue;
      const line = view.state.doc.line(d.line);
      let from = line.from;
      let to = line.to;
      if (d.symbol) {
        const idx = line.text.indexOf(d.symbol);
        if (idx !== -1) {
          from = line.from + idx;
          to = from + d.symbol.length;
        }
      } else {
        const trimmedStart = line.text.search(/\S/);
        if (trimmedStart !== -1) from = line.from + trimmedStart;
      }
      cmDiags.push({
        from,
        to: Math.max(from, to),
        severity: d.severity === 'error' ? 'error' : d.severity === 'warning' ? 'warning' : 'info',
        source: d.source,
        message: d.message,
      });
    }
    view.dispatch(setCmDiagnostics(view.state, cmDiags));
  }, [breakpoints, debugActiveLine, gutterTests, diagnostics]);

  // Focus editor when parent bumps editorFocusSignal
  useEffect(() => {
    if (editorFocusSignal > 0) {
      window.requestAnimationFrame(() => viewRef.current?.focus());
    }
  }, [editorFocusSignal]);

  // Sync Find Bar -> native @codemirror/search SearchQuery
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (!searchOpen || !searchInput) {
      view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: '' })) });
      setMatchStats({ count: 0, active: 0, error: null });
      return;
    }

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

    // Count matches cleanly (capped at 5000 for instant response)
    const cursorIt = query.getCursor(view.state.doc);
    let count = 0;
    let active = 0;
    const selFrom = view.state.selection.main.from;
    let step = cursorIt.next();
    while (!step.done && count < 5000) {
      count++;
      if (active === 0 && step.value.from >= selFrom) {
        active = count;
      }
      step = cursorIt.next();
    }
    setMatchStats({ count, active: active || (count > 0 ? 1 : 0), error: null });
  }, [searchOpen, searchInput, replaceInput, searchCaseSensitive, searchWholeWord, searchRegex, file.content]);

  const handleJumpMatch = useCallback((dir: 1 | -1) => {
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
      setMatchStats((prev) => ({ ...prev, count, active: active || prev.active }));
    }
    view.focus();
  }, []);

  const handleReplaceCurrent = useCallback(() => {
    const view = viewRef.current;
    if (!view) return;
    replaceNext(view);
    view.focus();
  }, []);

  const handleReplaceAll = useCallback(() => {
    const view = viewRef.current;
    if (!view) return;
    replaceAll(view);
    onStatusToastRef.current('Replaced all matches');
    view.focus();
  }, []);

  // Capture-phase keydown handler: IDE shortcuts, Find, Quick Fix, F12, Autocomplete, and Modal Neovim engine
  const handleContainerKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const view = viewRef.current;
      if (!view) return;

      // Ignore events from nested inputs (Find bar input, Diff overlay inputs, etc.)
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT')) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // Zoom shortcuts
      if (mod && !e.altKey && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        onAdjustZoomRef.current(0.1);
        return;
      }
      if (mod && !e.altKey && e.key === '-') {
        e.preventDefault();
        onAdjustZoomRef.current(-0.1);
        return;
      }
      if (mod && !e.altKey && e.key === '0') {
        e.preventDefault();
        onAdjustZoomRef.current('reset');
        return;
      }

      // Ctrl+F / Ctrl+H in-editor Find & Replace
      if (mod && !e.shiftKey && !e.altKey && key === 'f') {
        e.preventDefault();
        e.stopPropagation();
        const sel = view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);
        if (sel && !sel.includes('\n')) setSearchInput(sel);
        setSearchOpen(true);
        setSearchFocusSignal((s) => s + 1);
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && key === 'h') {
        e.preventDefault();
        e.stopPropagation();
        setSearchOpen(true);
        setReplaceOpen(true);
        setSearchFocusSignal((s) => s + 1);
        return;
      }

      // F12 Go to Definition
      if (e.key === 'F12' && !e.shiftKey && !e.altKey && !mod) {
        e.preventDefault();
        const head = view.state.selection.main.head;
        const ident = getIdentifierAtOffset(view.state.doc.toString(), head);
        void handleLspJumpToDefinition(head, ident?.name);
        return;
      }

      // Ctrl+Space manual autocomplete
      if (mod && e.code === 'Space') {
        e.preventDefault();
        updateAutocompleteAt(view.state.doc.toString(), view.state.selection.main.head, true);
        return;
      }

      // Quick Fix (configurable, default Ctrl+.)
      const pressedCombo = eventToKeyCombo(e.nativeEvent);
      const qfKb = settingsRef.current.keybindings.find((k) => k.id === 'quickFix');
      const qfCombo = normalizeKeyCombo(qfKb ? qfKb.keys : 'ctrl+.');
      const qfClaimed =
        Boolean(pressedCombo) &&
        settingsRef.current.keybindings.some(
          (k) => k.id !== 'quickFix' && normalizeKeyCombo(k.keys) === pressedCombo
        );
      if (qfCombo && pressedCombo === qfCombo && !qfClaimed) {
        e.preventDefault();
        e.stopPropagation();
        const docStr = view.state.doc.toString();
        const head = view.state.selection.main.head;
        const ln = view.state.doc.lineAt(head).number;
        const fixes = getQuickFixesAtLine(docStr, head, ln, file.language, diagnostics, filesRef.current);
        if (fixes.length === 0) {
          onStatusToastRef.current('No quick fixes available on this line');
          setQuickFixMenu(null);
          return;
        }
        const coords = getCoordsRelativeToContainer(head);
        setAutocomplete(null);
        setQuickFixMenu({ actions: fixes, selectedIdx: 0, left: coords.left, top: coords.top });
        return;
      }

      // Active Quick Fix menu navigation
      if (quickFixMenu && quickFixMenu.actions.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setQuickFixMenu((p) => (p ? { ...p, selectedIdx: (p.selectedIdx + 1) % p.actions.length } : null));
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setQuickFixMenu((p) =>
            p ? { ...p, selectedIdx: (p.selectedIdx - 1 + p.actions.length) % p.actions.length } : null
          );
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          applyQuickFix(quickFixMenu.actions[quickFixMenu.selectedIdx]);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setQuickFixMenu(null);
          return;
        }
      }

      // Active Autocomplete menu navigation
      if (autocomplete && autocompleteItems.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          e.stopPropagation();
          setAutocomplete((p) => (p ? { ...p, selectedIdx: (p.selectedIdx + 1) % autocompleteItems.length } : null));
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopPropagation();
          setAutocomplete((p) =>
            p ? { ...p, selectedIdx: (p.selectedIdx - 1 + autocompleteItems.length) % autocompleteItems.length } : null
          );
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          e.stopPropagation();
          const chosen = autocompleteItems[Math.min(autocomplete.selectedIdx, autocompleteItems.length - 1)];
          if (chosen) applyAutocompleteItem(chosen);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setAutocomplete(null);
          return;
        }
      }

      if (e.key === 'Escape' && lspHoverCard) {
        setLspHoverCard(null);
      }

      // Typing sounds
      if (e.key === 'Backspace' || e.key === 'Delete') {
        playTypingSound(e.repeat, 'delete');
      } else if (e.key === 'Enter') {
        playTypingSound(e.repeat, 'enter');
      } else if (!mod && !e.altKey && e.key.length === 1) {
        playTypingSound(e.repeat, 'type');
        if (!e.repeat) onRecordKeystrokeRef.current();
      }

      // Never let Vim intercept global IDE chords (Alt+<key>, Ctrl+Shift+<key>)
      const currentVim = vimRef.current;
      if (
        !e.altKey &&
        !(mod && e.shiftKey) &&
        (currentVim.subMode !== 'insert' || e.key === 'Escape')
      ) {
        const docStr = view.state.doc.toString();
        const curPos = view.state.selection.main.head;
        const prevRegister = currentVim.register;

        // Intercept u / Ctrl+r in Normal mode to use CM6's rock-solid native undo/redo when history exists
        if (currentVim.subMode === 'normal' && !currentVim.pending && !mod && e.key === 'u') {
          e.preventDefault();
          e.stopPropagation();
          undo(view);
          onStatusToastRef.current('Undo');
          return;
        }
        if (currentVim.subMode === 'normal' && !currentVim.pending && mod && key === 'r') {
          e.preventDefault();
          e.stopPropagation();
          redo(view);
          onStatusToastRef.current('Redo');
          return;
        }

        const res = handleVimKey(
          e.key,
          mod,
          docStr,
          curPos,
          currentVim,
          customKeymapsRef.current,
          settingsRef.current.leaderKey
        );

        if (res.handled) {
          e.preventDefault();
          e.stopPropagation();

          if (res.vim.register && res.vim.register !== prevRegister) {
            writeToSystemClipboard(res.vim.register);
          }
          if (e.key === 'Escape') setAutocomplete(null);

          const nextDoc = res.text;
          const nextCur = Math.max(0, Math.min(res.cursor, nextDoc.length));
          const isVisual = res.vim.subMode === 'visual' || res.vim.subMode === 'visual_line';
          const selection = isVisual
            ? EditorSelection.range(
                Math.max(0, Math.min(res.selectionStart, nextDoc.length)),
                Math.max(0, Math.min(res.selectionEnd, nextDoc.length))
              )
            : EditorSelection.cursor(nextCur);

          isApplyingExternalRef.current = true;
          if (nextDoc !== docStr) {
            view.dispatch({
              changes: { from: 0, to: docStr.length, insert: nextDoc },
              selection,
              effects: EditorView.scrollIntoView(nextCur, { y: 'nearest', yMargin: 48 }),
            });
            contentRef.current = nextDoc;
            cursorRef.current = nextCur;
            onChangeContentRef.current(nextDoc, nextCur);
          } else {
            view.dispatch({
              selection,
              effects: EditorView.scrollIntoView(nextCur, { y: 'nearest', yMargin: 48 }),
            });
            cursorRef.current = nextCur;
            const scroller = view.scrollDOM;
            const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
            onCursorChangeRef.current(nextCur, Math.round((scroller.scrollTop / maxScroll) * 100));
          }
          isApplyingExternalRef.current = false;
          onVimChangeRef.current(res.vim);

          if (res.openCommandDock) onOpenCommandDockRef.current();
          if (res.openSearchPrompt) {
            setSearchOpen(true);
            setSearchFocusSignal((s) => s + 1);
          }
          if (res.dispatchCommand) onDispatchCommandRef.current(res.dispatchCommand);

          if (res.jumpWikilinkUnderCursor) {
            const hit = wikilinksRef.current.find((w) => nextCur >= w.start && w.end >= nextCur);
            if (hit) {
              onOpenWikilinkRef.current(hit.target);
            } else {
              const ident = getIdentifierAtOffset(nextDoc, nextCur);
              if (ident) void handleLspJumpToDefinition(nextCur, ident.name);
              else onStatusToastRef.current('No symbol or [[wikilink]] under cursor');
            }
          }

          if (res.previewWikilinkUnderCursor) {
            const hit = wikilinksRef.current.find((w) => nextCur >= w.start && w.end >= nextCur);
            if (hit && containerRef.current) {
              const rect = containerRef.current.getBoundingClientRect();
              const coords = getCoordsRelativeToContainer(nextCur);
              showPopoverAt(hit.target, rect.left + coords.left, rect.top + coords.top, hit.inComment, true);
            } else {
              const coords = getCoordsRelativeToContainer(nextCur);
              void handleTriggerLspHover(nextCur, coords.left, coords.top).then((shown) => {
                if (!shown) onStatusToastRef.current('No LSP hover info at cursor');
              });
            }
          }

          if (res.foldAction) {
            if (res.foldAction === 'closeAll') foldAll(view);
            else if (res.foldAction === 'openAll') unfoldAll(view);
            else if (res.foldAction === 'close') foldCode(view);
            else if (res.foldAction === 'open') unfoldCode(view);
            else {
              // toggle fold at current line
              if (!unfoldCode(view)) foldCode(view);
            }
          }

          if (res.statusMessage) onStatusToastRef.current(res.statusMessage);
          return;
        }
      }

      // Live Insert-mode autocomplete trigger after typing identifier chars / dot / slash
      if (currentVim.subMode === 'insert' && !mod && !e.altKey) {
        if (e.key.length === 1 && /[A-Za-z0-9_$.\/[\]]/.test(e.key)) {
          window.requestAnimationFrame(() => {
            const liveView = viewRef.current;
            if (!liveView) return;
            updateAutocompleteAt(liveView.state.doc.toString(), liveView.state.selection.main.head, false);
          });
        } else if (e.key === 'Backspace' && autocomplete) {
          window.requestAnimationFrame(() => {
            const liveView = viewRef.current;
            if (!liveView) return;
            updateAutocompleteAt(liveView.state.doc.toString(), liveView.state.selection.main.head, false);
          });
        } else if (e.key === ' ' || e.key === ';' || e.key === ',') {
          if (autocomplete) setAutocomplete(null);
        }
      }
    },
    [
      autocomplete,
      autocompleteItems,
      quickFixMenu,
      lspHoverCard,
      file.language,
      diagnostics,
      applyAutocompleteItem,
      applyQuickFix,
      handleLspJumpToDefinition,
      handleTriggerLspHover,
      getCoordsRelativeToContainer,
      playTypingSound,
      showPopoverAt,
      updateAutocompleteAt,
    ]
  );

  // Scroll active autocomplete item into view
  useEffect(() => {
    if (!autocomplete || !autocompleteListRef.current) return;
    const btn = autocompleteListRef.current.children[autocomplete.selectedIdx] as HTMLElement | undefined;
    btn?.scrollIntoView({ block: 'nearest' });
  }, [autocomplete?.selectedIdx, autocomplete]);

  const showMinimap = lines.length > 24 && !settings.zenMode;

  return (
    <div
      ref={containerRef}
      onKeyDownCapture={handleContainerKeyDown}
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{
        backgroundColor: 'transparent',
        color: palette.text,
      }}
    >
      {/* Unified Breadcrumb & Compact Actions Bar */}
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
            canRun={Boolean((isPythonFile || isRunnableJs || isSqlFile) && onRunCodeFile)}
            isSqlFile={isSqlFile}
            isPythonFile={isPythonFile}
            onRun={onRunCodeFile}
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

      {/* Native CM6-Powered Find & Replace Bar */}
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

      {/* Main CodeMirror 6 Virtualized Viewport + Canvas Minimap */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div
          ref={cmHostRef}
          className="h-full min-h-0 min-w-0 flex-1 overflow-hidden"
        />
        {showMinimap && (
          <MemoizedMinimap
            lines={lines}
            activeLineIdx={activeLineIdx}
            diagnosticsByLine={diagnosticsByLine}
            palette={palette}
            onJumpToLine={jumpToLine}
          />
        )}
      </div>

      {/* Autocomplete Popover (instant local + live native Rust LSP merged) */}
      {autocomplete && autocompleteItems.length > 0 && (() => {
        const clampedIdx = Math.min(autocomplete.selectedIdx, autocompleteItems.length - 1);
        const activeItem = autocompleteItems[clampedIdx];
        return (
          <div
            onMouseDown={(e) => e.preventDefault()}
            className="mf-tooltip-pop absolute z-35 flex overflow-hidden rounded-[6px]"
            style={{
              left: `${autocompletePos.left}px`,
              top: `${autocompletePos.top}px`,
              backgroundColor: palette.sidebarBg,
              border: `1px solid ${hexWithAlpha(palette.border, 0.72)}`,
              boxShadow: palette.isLight
                ? '0 10px 28px rgba(15, 23, 42, 0.16)'
                : '0 14px 36px rgba(0, 0, 0, 0.55)',
            }}
          >
            <div ref={autocompleteListRef} className="max-h-56 w-64 overflow-y-auto py-1">
              {autocompleteItems.map((item, idx) => {
                const selected = idx === clampedIdx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applyAutocompleteItem(item);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 px-2.5 py-1 text-left font-mono text-[11.5px] transition-colors"
                    style={{
                      backgroundColor: selected ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                      color: selected ? palette.text : hexWithAlpha(palette.text, 0.88),
                    }}
                  >
                    <span className="truncate">{item.label}</span>
                    <span className="shrink-0 text-[9.5px] uppercase opacity-60" style={{ color: palette.muted }}>
                      {item.detail || item.kind}
                    </span>
                  </button>
                );
              })}
            </div>
            {activeItem?.documentation && (
              <div
                className="hidden max-h-56 w-60 overflow-y-auto px-2.5 py-2 font-mono text-[10.5px] leading-relaxed sm:block"
                style={{
                  borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                  color: palette.muted,
                }}
              >
                {activeItem.documentation}
              </div>
            )}
          </div>
        );
      })()}

      {/* Quick Fix Menu (Ctrl+.) */}
      {quickFixMenu && quickFixMenu.actions.length > 0 && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="mf-tooltip-pop absolute z-35 w-72 overflow-hidden rounded-[6px] py-1"
          style={{
            left: `${quickFixMenu.left}px`,
            top: `${quickFixMenu.top}px`,
            backgroundColor: palette.sidebarBg,
            border: `1px solid ${hexWithAlpha(palette.border, 0.72)}`,
            boxShadow: palette.isLight
              ? '0 10px 28px rgba(15, 23, 42, 0.16)'
              : '0 14px 36px rgba(0, 0, 0, 0.55)',
          }}
        >
          {quickFixMenu.actions.map((action, idx) => (
            <button
              key={action.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                applyQuickFix(action);
              }}
              className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-left text-[11.5px]"
              style={{
                backgroundColor: idx === quickFixMenu.selectedIdx ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                color: palette.text,
              }}
            >
              <span className="truncate">{action.title}</span>
              <span className="shrink-0 font-mono text-[9.5px] uppercase opacity-60" style={{ color: palette.muted }}>
                {action.detail}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Sleek Flat LSP Hover Card (K / mouse hover) */}
      {lspHoverCard && (
        <div
          className="mf-tooltip-pop absolute z-35 max-h-[210px] max-w-[380px] overflow-y-auto rounded-[6px] px-3 py-2 text-[11.5px] leading-relaxed"
          style={{
            left: `${lspHoverCard.left}px`,
            top: `${lspHoverCard.top}px`,
            backgroundColor: palette.sidebarBg,
            border: `1px solid ${hexWithAlpha(palette.border, 0.72)}`,
            boxShadow: palette.isLight
              ? '0 10px 28px rgba(15, 23, 42, 0.14)'
              : '0 12px 32px rgba(0, 0, 0, 0.5)',
            color: palette.text,
          }}
        >
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="font-mono text-[9.5px] uppercase tracking-wider" style={{ color: palette.muted }}>
              {lspHoverCard.serverId || 'LSP'}
            </span>
            <button
              type="button"
              onClick={() => setLspHoverCard(null)}
              className="flex h-4 w-4 cursor-pointer items-center justify-center rounded opacity-60 hover:opacity-100"
              style={{ color: palette.muted }}
              aria-label="Close hover"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          <pre
            className="whitespace-pre-wrap break-words font-mono text-[11px] leading-[1.45]"
            style={{ color: palette.text }}
          >
            {lspHoverCard.text}
          </pre>
        </div>
      )}

      {/* Floating Comment & Markdown Wikilink Preview Popover */}
      <WikilinkPopover
        popover={popover}
        files={files}
        palette={palette}
        fontFamily={settings.fontFamily}
        onMouseEnter={cancelHidePopover}
        onMouseLeave={scheduleHidePopover}
        onOpenTarget={onOpenWikilink}
        onSplitTarget={onSplitFile}
        onClose={() => setPopover(null)}
      />

      {/* Inline File History & Diff Overlay */}
      {historyOpen && onRestoreSnapshot && (
        <DiffHistoryPanel
          fileName={file.name}
          language={file.language}
          currentContent={file.content}
          snapshots={snapshots ?? []}
          palette={palette}
          fontFamily={settings.fontFamily}
          onSaveSnapshot={(label) => onSaveSnapshot?.(label)}
          onRestoreSnapshot={(content, label) => {
            onRestoreSnapshot(content, label);
          }}
          onClose={() => setHistoryOpen(false)}
        />
      )}

      {/* Inline Symbol Definitions & References Peek Panel (F12 / Shift+F12) */}
      {referencesPeek && (
        <div
          className="mf-tooltip-pop absolute right-5 bottom-5 left-5 z-35 flex max-h-64 flex-col overflow-hidden rounded-xl backdrop-blur-md"
          style={{
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.96),
            border: `1px solid ${hexWithAlpha(palette.border, 0.72)}`,
            boxShadow: palette.isLight
              ? '0 18px 42px rgba(15, 23, 42, 0.18)'
              : '0 22px 52px rgba(0, 0, 0, 0.62)',
            fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
          }}
        >
          <div
            className="flex shrink-0 items-center justify-between gap-2 px-3.5 py-2 text-[11px]"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.45)}` }}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="font-semibold" style={{ color: palette.text }}>
                {referencesPeek.title}
              </span>
              <span
                className="rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums"
                style={{
                  backgroundColor: hexWithAlpha(palette.accent, 0.14),
                  color: palette.accent,
                }}
              >
                {referencesPeek.items.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                onCloseReferencesPeek?.();
                focusEditor();
              }}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-70 transition-opacity hover:opacity-100"
              style={{ color: palette.muted }}
              data-tooltip="Close peek (Esc)"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="overflow-y-auto py-1">
            {referencesPeek.items.map((item, idx) => (
              <button
                key={`${item.fileId}_${item.line}_${item.col}_${idx}`}
                type="button"
                onClick={() => {
                  onJumpToSymbolLocation?.(item);
                  onCloseReferencesPeek?.();
                }}
                className="flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-1.5 text-left transition-colors hover:bg-white/5"
              >
                <div className="flex min-w-0 items-center gap-2">
                  {item.isDefinition && (
                    <span
                      className="shrink-0 rounded px-1 py-0.5 font-mono text-[9px] font-bold tracking-wide"
                      style={{
                        backgroundColor: hexWithAlpha(palette.accent, 0.18),
                        color: palette.accent,
                      }}
                    >
                      DEF
                    </span>
                  )}
                  <span className="shrink-0 font-mono text-[11px] font-medium" style={{ color: palette.text }}>
                    {item.filePath}:{item.line}
                  </span>
                </div>
                <span className="truncate font-mono text-[11px]" style={{ color: palette.muted }}>
                  {item.preview}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Borderless Neovim showCmd HUD */}
      {settings.showCmdHud && (vim.pending || vim.lastHudKey) && (
        <div
          className="pointer-events-none absolute bottom-4 z-30 flex items-center gap-2 rounded-[5px] px-3 py-1.5 text-xs"
          style={{
            right: showMinimap ? '84px' : '16px',
            backgroundColor: hexWithAlpha(palette.surface, 0.94),
            boxShadow: '0 8px 22px -6px rgba(0, 0, 0, 0.5)',
            color: palette.text,
          }}
        >
          <span className="text-[10.5px] uppercase tracking-wider" style={{ color: palette.muted }}>
            {vim.subMode.replace('_', '-')}
          </span>
          <span className="font-mono text-[12px] font-semibold" style={{ color: palette.accent }}>
            {vim.pending || vim.lastHudKey}
          </span>
        </div>
      )}
    </div>
  );
};
