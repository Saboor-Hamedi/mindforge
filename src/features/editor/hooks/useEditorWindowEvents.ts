/**
 * useEditorWindowEvents.ts
 * -----------------------------------------------------------------------------
 * Connects CodeEditor to:
 * 1. Sticky Scroll (passive rAF scroll tracking on the CodeMirror scroller).
 * 2. Global IDE find/replace events (`mindforge:find-in-file`, `find-step`, `close-find-bar`).
 * 3. Keyboard context menu event (`mindforge:open-editor-menu`).
 *
 * Isolating these window/DOM listeners keeps `CodeEditor.tsx` concise and easy
 * to audit for listener cleanup.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorView } from '@codemirror/view';
import {
  AppSettings,
  CustomKeymap,
  FileWithPath,
  LuaDiagnostic,
  SqlDialect,
  ThemePalette,
} from '../../../types';
import { VimState } from '../../../utils/vimEngine';
import { FileSnapshot } from '../../../utils/fileHistory';
import { SymbolLocation } from '../../../utils/symbolNav';
import { ActivePopoverState } from '../../../components/WikilinkPopover';
import { extractFileWikilinks } from '../../../utils/workspace';
import { BreadcrumbSymbol, extractBreadcrumbSymbols } from '../cm6/editorHelpers';
import { getEnclosingScopesAtLine, StickyScope } from '../cm6/stickyScrollExtension';
import { GITHUB_AUTH_CHANGED_EVENT, loadCachedGitHubProfile } from '../../github/githubClient';
import { getAppConfig } from '../../../utils/appConfigStore';

export interface CodeEditorProps {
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
  onOpenDiskFile?: (
    absPath: string,
    relPath: string,
    content: string,
    line1Based: number,
    col1Based: number
  ) => void;
  onApplyFileContent?: (fileId: string, nextContent: string) => void;
  workspaceRootPath?: string | null;
  gutterTests?: Array<{
    id: string;
    name: string;
    line: number;
    status: 'idle' | 'running' | 'pass' | 'fail';
  }>;
  onRunSingleTest?: (testId: string) => void;
}

interface UseEditorWindowEventsParams {
  fileId: string;
  searchOpen: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  cmHostRef: React.RefObject<HTMLDivElement | null>;
  viewRef: React.RefObject<EditorView | null>;
  handleJumpMatch: (dir: 1 | -1) => void;
  focusEditor: () => void;
  setSearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setReplaceOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setSearchInput: React.Dispatch<React.SetStateAction<string>>;
  setSearchFocusSignal: React.Dispatch<React.SetStateAction<number>>;
  setEditorCtxMenu: React.Dispatch<React.SetStateAction<{ x: number; y: number } | null>>;
}

export function useEditorWindowEvents({
  fileId,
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
}: UseEditorWindowEventsParams): StickyScope[] {
  const [stickyScopes, setStickyScopes] = useState<StickyScope[]>([]);

  // Sticky Scroll: track top visible enclosing functions/classes while scrolling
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
        prev.length === next.length &&
        prev.every((s, i) => s.line === next[i].line && s.text === next[i].text)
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
  }, [fileId, viewRef]);

  // Global keybinding events dispatched by useIdeKeybindings (Ctrl+F, Ctrl+H, F3, Shift+F3, Esc)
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
      if (!searchOpen || !isTargetPane()) return;
      const dir = (ev as CustomEvent<{ dir?: number }>).detail?.dir === -1 ? -1 : 1;
      handleJumpMatch(dir);
    };

    const onCloseFindBar = () => {
      if (!searchOpen || !isTargetPane()) return;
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
  }, [
    containerRef,
    focusEditor,
    handleJumpMatch,
    searchOpen,
    setReplaceOpen,
    setSearchFocusSignal,
    setSearchInput,
    setSearchOpen,
    viewRef,
  ]);

  // Keyboard shortcut for opening the editor context menu at caret coordinates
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
  }, [cmHostRef, containerRef, setEditorCtxMenu, viewRef]);

  return stickyScopes;
}

/**
 * Computes deferred document metadata (GitHub author, creation timestamp, remote
 * slug, breadcrumb symbol chain, active line index, and comment wikilinks) so
 * `CodeEditor.tsx` stays focused on CodeMirror orchestration.
 */
export function useEditorDocumentMetadata(params: {
  file: FileWithPath;
  deferredContent: string;
  cursor: number;
  commentWikilinksEnabled: boolean;
  viewRef: React.RefObject<EditorView | null>;
}) {
  const { file, deferredContent, cursor, commentWikilinksEnabled, viewRef } = params;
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

  const lines = useMemo(() => deferredContent.split('\n'), [deferredContent]);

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
  }, [cursor, file.content, lines.length, viewRef]);

  const breadcrumbSymbols = useMemo(
    () => extractBreadcrumbSymbols(lines, file.language),
    [lines, file.language]
  );

  const activeBreadcrumbChain = useMemo(() => {
    const chain: BreadcrumbSymbol[] = [];
    for (const sym of breadcrumbSymbols) {
      if (sym.line > activeLineIdx) break;
      while (chain.length > 0 && chain[chain.length - 1].indent >= sym.indent) chain.pop();
      chain.push(sym);
    }
    return chain;
  }, [breadcrumbSymbols, activeLineIdx]);

  const allWikilinks = useMemo(
    () => extractFileWikilinks(deferredContent, file.language, commentWikilinksEnabled),
    [deferredContent, file.language, commentWikilinksEnabled]
  );

  return {
    ghAuthor,
    createdLabel,
    pushedRemote,
    lines,
    activeLineIdx,
    breadcrumbSymbols,
    activeBreadcrumbChain,
    allWikilinks,
  };
}

/** Manages wikilink hover popover visibility and delayed auto-dismiss timers. */
export function useWikilinkPopoverState() {
  const [popover, setPopover] = useState<ActivePopoverState | null>(null);
  const hidePopoverTimerRef = useRef<number | null>(null);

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

  return {
    popover,
    setPopover,
    hidePopoverTimerRef,
    cancelHidePopover,
    scheduleHidePopover,
    showPopoverAt,
  };
}


