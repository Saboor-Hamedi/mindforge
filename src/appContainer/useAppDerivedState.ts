/**
 * @file src/appContainer/useAppDerivedState.ts
 * @description Derived workspace selectors, structural file cache, effective exclusion resolution
 * (.gitignore + manual patterns), unified view-tab synchronization, and graph-adjacent tab opening.
 * @calledBy src/appContainer/AppContainer.tsx
 */
import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef } from 'react';
import { AppMode, AppSettings, FileWithPath, OpenTab, WorkspaceNode } from '../types';
import { getThemePalette } from '../data/themes';
import { countWords, getRowCol } from '../utils/wikilinks';
import { getAllFilesWithPaths } from '../utils/workspace';
import { countExcludedNodes, filterVisibleFiles } from '../utils/excludeFilter';
import { resolveEffectiveExcludePatterns } from '../utils/gitignoreParser';
import { createInitialVimState, VimState } from '../utils/vimEngine';
import {
  getViewTabKind,
  makeViewTab,
  recordFileOriginView,
  UnifiedViewTabKind,
  VIEW_TAB_IDS,
} from '../utils/viewTabs';

interface UseAppDerivedStateArgs {
  nodes: WorkspaceNode[];
  tabs: OpenTab[];
  appMode: AppMode;
  activeFileId: string | null;
  splitFileId: string | null;
  cursor: number;
  settings: AppSettings;
  cursorByFileRef: React.MutableRefObject<Record<string, number>>;
  setTabs: React.Dispatch<React.SetStateAction<OpenTab[]>>;
  setActiveFileId: React.Dispatch<React.SetStateAction<string | null>>;
  setAppMode: React.Dispatch<React.SetStateAction<AppMode>>;
  setCursor: React.Dispatch<React.SetStateAction<number>>;
  setScrollPct: React.Dispatch<React.SetStateAction<number>>;
  setVim: React.Dispatch<React.SetStateAction<VimState>>;
  setEditorFocusSignal: React.Dispatch<React.SetStateAction<number>>;
  showToast: (msg: string) => void;
}

export function useAppDerivedState({
  nodes,
  tabs,
  appMode,
  activeFileId,
  splitFileId,
  cursor,
  settings,
  cursorByFileRef,
  setTabs,
  setActiveFileId,
  setAppMode,
  setCursor,
  setScrollPct,
  setVim,
  setEditorFocusSignal,
  showToast,
}: UseAppDerivedStateArgs) {
  // Structural cache: patch only modified content entries in O(N) on typing
  const filesCacheRef = useRef<{
    nodes: WorkspaceNode[];
    files: FileWithPath[];
    pathMap: Map<string, string>;
  } | null>(null);

  const { files, nodePathMap } = useMemo(() => {
    const prev = filesCacheRef.current;
    if (prev && prev.nodes.length === nodes.length) {
      let structuralMatch = true;
      for (let i = 0; i < nodes.length; i++) {
        const a = prev.nodes[i];
        const b = nodes[i];
        if (
          a.id !== b.id ||
          a.parentId !== b.parentId ||
          a.name !== b.name ||
          a.kind !== b.kind ||
          a.language !== b.language
        ) {
          structuralMatch = false;
          break;
        }
      }
      if (structuralMatch) {
        let changed: Map<string, WorkspaceNode> | null = null;
        for (let i = 0; i < nodes.length; i++) {
          if (nodes[i] !== prev.nodes[i] && nodes[i].kind === 'file') {
            if (!changed) changed = new Map();
            changed.set(nodes[i].id, nodes[i]);
          }
        }
        if (!changed) return { files: prev.files, nodePathMap: prev.pathMap };
        const nextFiles = prev.files.map((f) => {
          const u = changed!.get(f.id);
          return u ? { ...f, content: u.content ?? '', updatedAt: u.updatedAt } : f;
        });
        filesCacheRef.current = { nodes, files: nextFiles, pathMap: prev.pathMap };
        return { files: nextFiles, nodePathMap: prev.pathMap };
      }
    }
    const nextPathMap = new Map<string, string>();
    const nextFiles = getAllFilesWithPaths(nodes);
    for (let i = 0; i < nextFiles.length; i++) nextPathMap.set(nextFiles[i].id, nextFiles[i].path);
    filesCacheRef.current = { nodes, files: nextFiles, pathMap: nextPathMap };
    return { files: nextFiles, nodePathMap: nextPathMap };
  }, [nodes]);

  const deferredNodes = useDeferredValue(nodes);
  const deferredFiles = useDeferredValue(files);

  const activeDatabase = useMemo(() => {
    const list = settings.databaseConnections ?? [];
    return (
      list.find((c) => c.id === settings.activeDatabaseId) ??
      list.find((c) => c.dialect === settings.sqlDialect) ??
      list[0] ??
      null
    );
  }, [settings.databaseConnections, settings.activeDatabaseId, settings.sqlDialect]);

  // Auto-merge workspace .gitignore rules with manual excludePatterns when enabled
  const effectiveExcludeInfo = useMemo(
    () =>
      resolveEffectiveExcludePatterns(
        settings.excludePatterns,
        deferredFiles,
        settings.respectGitignore ?? true
      ),
    [settings.excludePatterns, deferredFiles, settings.respectGitignore]
  );
  const effectiveExcludePatterns = effectiveExcludeInfo.effective;

  const visibleFiles = useMemo(
    () => filterVisibleFiles(deferredFiles, effectiveExcludePatterns),
    [deferredFiles, effectiveExcludePatterns]
  );
  const excludedInfo = useMemo(
    () => countExcludedNodes(deferredNodes, effectiveExcludePatterns),
    [deferredNodes, effectiveExcludePatterns]
  );

  const activeFile = useMemo(() => files.find((f) => f.id === activeFileId) ?? null, [files, activeFileId]);
  const splitFile = useMemo(() => files.find((f) => f.id === splitFileId) ?? null, [files, splitFileId]);
  const initLuaFile = useMemo(
    () =>
      files.find((f) => f.path.toLowerCase() === 'init.lua') ??
      files.find((f) => f.path.toLowerCase().endsWith('init.lua')) ??
      null,
    [files]
  );
  const activePlugins = useMemo(
    () => new Set(settings.installedPlugins.filter((id) => !settings.disabledPlugins.includes(id))),
    [settings.installedPlugins, settings.disabledPlugins]
  );
  const palette = useMemo(
    () => getThemePalette(settings.themeKind, settings.accentOverrides, settings.customThemeId),
    [settings.themeKind, settings.accentOverrides, settings.customThemeId]
  );

  // Unified View Tabs: automatically pin Project Graph, GitHub Profile, or Schema Graph into `tabs`
  useEffect(() => {
    if (appMode !== 'graph' && appMode !== 'stats' && appMode !== 'schema') return;
    const viewTab = makeViewTab(appMode);
    setTabs((prev) => {
      if (prev.some((t) => t.fileId === viewTab.fileId)) return prev;
      return [...prev, viewTab];
    });
  }, [appMode, setTabs]);

  // Open a file tab strictly AFTER the Project Graph tab; optionally stay inside the graph tab.
  const tabsRefForGraph = useRef(tabs);
  tabsRefForGraph.current = tabs;

  const openFileAfterGraphTab = useCallback(
    (fileId: string, opts?: { switchToEditor?: boolean; originView?: UnifiedViewTabKind }) => {
      const found = files.find((f) => f.id === fileId);
      if (!found) return;
      const switchToEditor = opts?.switchToEditor ?? false;
      const originView: UnifiedViewTabKind = opts?.originView ?? 'graph';
      const anchorTabId = VIEW_TAB_IDS[originView];
      const anchorLabel =
        originView === 'stats' ? 'GitHub Profile' : originView === 'schema' ? 'Schema Graph' : 'Project Graph';

      let alreadyAfterAnchor = false;
      setTabs((prev) => {
        const anchorIdx = prev.findIndex((t) => t.fileId === anchorTabId);
        const existingIdx = prev.findIndex((t) => t.fileId === fileId);
        const newTab: OpenTab = { fileId, title: found.name, path: found.path, isDirty: false };

        if (anchorIdx === -1) {
          if (existingIdx !== -1) {
            alreadyAfterAnchor = true;
            return prev;
          }
          return [...prev, newTab];
        }

        if (existingIdx !== -1) {
          if (existingIdx > anchorIdx) {
            alreadyAfterAnchor = true;
            return prev;
          }
          // Move existing tab to sit immediately after the origin view tab
          const moved = prev[existingIdx];
          const without = [...prev.slice(0, existingIdx), ...prev.slice(existingIdx + 1)];
          const nextAnchorIdx = without.findIndex((t) => t.fileId === anchorTabId);
          const insertAt = nextAnchorIdx === -1 ? without.length : nextAnchorIdx + 1;
          return [...without.slice(0, insertAt), moved, ...without.slice(insertAt)];
        }

        const insertAt = anchorIdx + 1;
        return [...prev.slice(0, insertAt), newTab, ...prev.slice(insertAt)];
      });

      if (switchToEditor) {
        recordFileOriginView(fileId, originView);
        if (activeFileId) cursorByFileRef.current[activeFileId] = cursor;
        setActiveFileId(fileId);
        setAppMode('normal');
        const restoredOffset = Math.max(0, Math.min(cursorByFileRef.current[fileId] ?? 0, found.content.length));
        setCursor(restoredOffset);
        setScrollPct(0);
        setVim((v) => ({ ...createInitialVimState(), register: v.register, registerLinewise: v.registerLinewise }));
        setEditorFocusSignal((s) => s + 1);
      } else {
        setActiveFileId(fileId);
        showToast(
          alreadyAfterAnchor ? `${found.name} is already open` : `Opened ${found.name} after ${anchorLabel}`
        );
      }
    },
    [
      files,
      activeFileId,
      cursor,
      cursorByFileRef,
      setTabs,
      setActiveFileId,
      setAppMode,
      setCursor,
      setScrollPct,
      setVim,
      setEditorFocusSignal,
      showToast,
    ]
  );

  // Deferred cursor & word metrics for the LunaLine status bar (zero typing/j/k lag)
  const deferredActiveFile = useDeferredValue(activeFile);
  const deferredCursor = useDeferredValue(cursor);
  const { row, col } = useMemo(
    () => (deferredActiveFile ? getRowCol(deferredActiveFile.content, deferredCursor) : { row: 1, col: 1 }),
    [deferredActiveFile, deferredCursor]
  );
  const wordCount = useMemo(
    () => (deferredActiveFile ? countWords(deferredActiveFile.content) : 0),
    [deferredActiveFile]
  );
  const charCount = deferredActiveFile ? deferredActiveFile.content.length : 0;

  const isTabViewId = useCallback((id: string) => getViewTabKind({ fileId: id }), []);

  return {
    files,
    nodePathMap,
    deferredNodes,
    deferredFiles,
    activeDatabase,
    effectiveExcludePatterns,
    visibleFiles,
    excludedInfo,
    activeFile,
    splitFile,
    initLuaFile,
    activePlugins,
    palette,
    deferredActiveFile,
    row,
    col,
    wordCount,
    charCount,
    openFileAfterGraphTab,
    isTabViewId,
  };
}
