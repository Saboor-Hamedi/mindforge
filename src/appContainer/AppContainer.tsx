/**
 * @file src/appContainer/AppContainer.tsx
 * @description Top-level state and workflow orchestrator for MindForge IDE.
 * Coordinates focused container hooks and passes assembled slot props to `AppWorkbenchLayout`.
 *
 * Modular architecture under `src/appContainer/`:
 *  - `useAppFocusAndWindow.ts`   → focus restoration, per-file Vim isolation, auto-save, Tauri chrome
 *  - `useWorkspaceDiskSync.ts`   → disk folder loading, session persistence, OS drag-and-drop
 *  - `useWorkspaceNodeActions.ts`→ open/create files, wikilinks, disk jump, snapshots, plugin install
 *  - `useEditorBufferActions.ts` → safe content edits, import/export, WebScan, quick actions
 *  - `buildAppWorkbenchProps.tsx`→ strongly typed prop bags for `AppWorkbenchLayout`
 *  - `useAppPersistence.ts`      → debounced AppData persistence & telemetry mirror
 *
 * @calledBy src/App.tsx
 */
import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmDialogHost } from '../components/ui/ConfirmDialogHost';
import {
  AiMessage,
  AppDataIndexSnapshot,
  AppMode,
  AppSettings,
  CustomKeymap,
  DailyActivity,
  DatabaseConnection,
  FileWithPath,
  KeybindingActionId,
  LuaDiagnostic,
  OpenTab,
  RightPaneTab,
  ScanResult,
  SidebarView,
  WorkspaceNode,
} from '../types';
import { getThemePalette } from '../data/themes';
import { syncAppDataIndex } from '../utils/appDataIndex';
import { countWords, getRowCol } from '../utils/wikilinks';
import { getAllFilesWithPaths } from '../utils/workspace';
import { countExcludedNodes, filterVisibleFiles } from '../utils/excludeFilter';
import { FileSnapshot, loadFileHistory } from '../utils/fileHistory';
import { formatKeyComboDisplay } from '../utils/vscodeImport';
import { createInitialVimState, VimState } from '../utils/vimEngine';
import { setEditorSelectionSnapshot } from '../features/agent/editorSelectionStore';
import {
  loadTerminalOpenForWorkspace,
  saveTerminalOpenForWorkspace,
} from '../features/terminal/terminalHelpers';
import {
  loadActiveFileId,
  loadActivity,
  loadAiMessages,
  loadCmdHistory,
  loadRecentProjects,
  loadScans,
  loadSettings,
  loadTabs,
  loadWorkspace,
  loadWorkspaceRootPath,
} from '../utils/storage';
import { TestRunResult } from '../utils/testRunner';
import { SymbolLocation } from '../utils/symbolNav';
import { SettingsSection } from '../components/SettingsStudio';
import { useNodeOperations } from '../hooks/useNodeOperations';
import { usePythonDebugger } from '../hooks/usePythonDebugger';
import { useTestRunner } from '../hooks/useTestRunner';
import { useGitWorkflow } from '../hooks/useGitWorkflow';
import { useTerminalRunner } from '../hooks/useTerminalRunner';
import { useCommandExecutor } from '../hooks/useCommandExecutor';
import { useIdeKeybindings } from '../hooks/useIdeKeybindings';
import { useConfigSync } from '../hooks/useConfigSync';
import { useWorkspaceTabs } from '../hooks/useWorkspaceTabs';
import { useSymbolNavigation } from '../hooks/useSymbolNavigation';
import { AppWorkbenchLayout } from './AppWorkbenchLayout';
import { useAppPersistence } from './useAppPersistence';
import { useAppFocusAndWindow } from './useAppFocusAndWindow';
import { useWorkspaceDiskSync } from './useWorkspaceDiskSync';
import { useWorkspaceNodeActions } from './useWorkspaceNodeActions';
import { useEditorBufferActions } from './useEditorBufferActions';
import { buildAppWorkbenchProps } from './buildAppWorkbenchProps';

export function AppContainer() {
  // Synchronously hydrate initial workspace, open tabs, scans, and saved baselines once
  const initialRef = useRef<{
    nodes: WorkspaceNode[];
    tabs: OpenTab[];
    scans: ScanResult[];
    baselines: Record<string, string>;
  } | null>(null);
  if (!initialRef.current) {
    const loadedNodes = loadWorkspace();
    const loadedTabs = loadTabs(loadedNodes);
    const loadedScans = loadScans();
    const baselines: Record<string, string> = {};
    for (const n of loadedNodes) {
      if (n.kind === 'file') baselines[n.id] = n.content ?? '';
    }
    initialRef.current = { nodes: loadedNodes, tabs: loadedTabs, scans: loadedScans, baselines };
  }
  const initData = initialRef.current;

  // --- Core workbench state ---
  const [nodes, setNodes] = useState<WorkspaceNode[]>(initData.nodes);
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [tabs, setTabs] = useState<OpenTab[]>(initData.tabs);
  const [closedTabsHistory, setClosedTabsHistory] = useState<string[]>([]);
  const [activeFileId, setActiveFileId] = useState<string | null>(() => loadActiveFileId(initData.tabs));
  const [activity, setActivity] = useState<DailyActivity[]>(() => loadActivity());
  const [scans, setScans] = useState<ScanResult[]>(initData.scans);
  const [activeScan, setActiveScan] = useState<ScanResult | null>(initData.scans[0] ?? null);
  const [schemaDiagramConn, setSchemaDiagramConn] = useState<DatabaseConnection | null>(null);
  const [cmdHistory, setCmdHistory] = useState<string[]>(() => loadCmdHistory());
  const [aiMessages, setAiMessages] = useState<AiMessage[]>(() => loadAiMessages());

  // --- Layout, split pane & overlay state ---
  const [appMode, setAppMode] = useState<AppMode>('normal');
  const [profileTabOpen, setProfileTabOpen] = useState(false);
  const [graphTabOpen, setGraphTabOpen] = useState(false);
  const [graphTabIndex, setGraphTabIndex] = useState(0);
  const [sidebarView, setSidebarView] = useState<SidebarView>('explorer');
  const [rightPaneOpen, setRightPaneOpen] = useState(false);
  const [rightPaneTab, setRightPaneTab] = useState<RightPaneTab>('ai');
  const [studioMenuOpen, setStudioMenuOpen] = useState(false);
  const [splitFileId, setSplitFileId] = useState<string | null>(null);
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [activePane, setActivePane] = useState<'primary' | 'split'>('primary');
  const [splitCursor, setSplitCursor] = useState(0);
  const [splitVim, setSplitVim] = useState<VimState>(() => createInitialVimState());
  const [splitFocusSignal, setSplitFocusSignal] = useState(0);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);

  // --- Modals, history & navigation state ---
  const [fileHistory, setFileHistory] = useState<Record<string, FileSnapshot[]>>(() => loadFileHistory());
  const [externalMentorPrompt, setExternalMentorPrompt] = useState<{ id: number; prompt: string } | null>(null);
  const [referencesPeek, setReferencesPeek] = useState<{
    symbol: string;
    title: string;
    items: SymbolLocation[];
  } | null>(null);
  const navHistoryRef = useRef<Array<{ fileId: string; offset: number }>>([]);
  const [isWindowMaximized, setIsWindowMaximized] = useState(false);
  const [commandDockOpen, setCommandDockOpen] = useState(false);
  const [paletteModal, setPaletteModal] = useState<{
    open: boolean;
    mode: 'files' | 'commands' | 'symbols' | 'line';
  }>({ open: false, mode: 'files' });
  const [settingsInitialSection, setSettingsInitialSection] = useState<SettingsSection>('appearance');
  const [docsInitialPageId, setDocsInitialPageId] = useState<string | undefined>(undefined);
  const [workspaceRootPath, setWorkspaceRootPath] = useState<string | null>(() => loadWorkspaceRootPath());
  const [recentProjects, setRecentProjects] = useState<string[]>(() => loadRecentProjects());
  const [isWorkspaceLoading, setIsWorkspaceLoading] = useState<boolean>(() => {
    const savedRoot = loadWorkspaceRootPath();
    if (!savedRoot) return false;
    return !initData.nodes.some(
      (n) => n.id !== 'dir_mindforge' && n.id !== 'file_init_lua' && n.parentId !== 'dir_mindforge'
    );
  });
  const [pythonEnvPickerOpen, setPythonEnvPickerOpen] = useState(false);
  const [createRequest, setCreateRequest] = useState<{
    kind: 'file' | 'folder';
    parentId: string | null;
    parentPath: string;
  } | null>(null);
  const [renameTarget, setRenameTarget] = useState<WorkspaceNode | null>(null);
  const [deleteTargets, setDeleteTargets] = useState<WorkspaceNode[]>([]);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [savedBaselines, setSavedBaselines] = useState<Record<string, string>>(initData.baselines);

  // --- Editor cursor, Vim, Lua & status state ---
  const [cursor, setCursor] = useState(0);
  const [scrollPct, setScrollPct] = useState(0);
  const [vim, setVim] = useState<VimState>(() => createInitialVimState());
  const [customKeymaps, setCustomKeymaps] = useState<CustomKeymap[]>([]);
  const [luaDiagnostics, setLuaDiagnostics] = useState<LuaDiagnostic[]>([]);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [editorFocusSignal, setEditorFocusSignal] = useState(0);
  const [appDataIndex, setAppDataIndex] = useState<AppDataIndexSnapshot>(() => syncAppDataIndex(settings));
  const [testResultsById, setTestResultsById] = useState<Record<string, TestRunResult>>({});

  // Keep GitHub Profile tab pinned open once opened until explicitly closed with ×
  React.useEffect(() => {
    if (appMode === 'stats' && !profileTabOpen) {
      setProfileTabOpen(true);
    }
  }, [appMode, profileTabOpen]);

  // Keep Project Graph tab pinned open at the position where it was opened until explicitly closed with ×
  const tabsLenRef = useRef(tabs.length);
  tabsLenRef.current = tabs.length;
  const graphTabIndexRef = useRef(graphTabIndex);
  graphTabIndexRef.current = graphTabIndex;

  React.useEffect(() => {
    if (appMode === 'graph' && !graphTabOpen) {
      setGraphTabIndex(tabsLenRef.current);
      setGraphTabOpen(true);
    }
  }, [appMode, graphTabOpen]);

  // Keep graphTabIndex clamped if tabs are closed or cleared
  React.useEffect(() => {
    if (graphTabOpen && graphTabIndex > tabs.length) {
      setGraphTabIndex(tabs.length);
    }
  }, [graphTabOpen, graphTabIndex, tabs.length]);

  // --- Shared mutable refs for zero-lag callbacks ---
  const toastTimerRef = useRef<number | null>(null);
  const pendingKeystrokesRef = useRef(0);
  const hydratedRootRef = useRef<string | null>(null);
  const latestNodesRef = useRef(nodes);
  latestNodesRef.current = nodes;
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  const cursorByFileRef = useRef<Record<string, number>>({});
  const vimByFileRef = useRef<Record<string, VimState>>({});
  const preModalFocusRef = useRef<{ pane: 'primary' | 'split'; fileId: string | null; cursor: number } | null>(null);
  const executeCommandRef = useRef<(raw: string) => void>(() => {});

  const showToast = useCallback((msg: string) => {
    setStatusToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setStatusToast(null), 3000);
  }, []);

  const recordKeystroke = useCallback(() => {
    pendingKeystrokesRef.current += 1;
  }, []);

  // --- Debounced AppData persistence & telemetry ---
  useAppPersistence({
    workspaceRootPath,
    isWorkspaceLoading,
    nodes,
    latestNodesRef,
    settings,
    tabs,
    activeFileId,
    splitFileId,
    cursor,
    splitCursor,
    cursorByFileRef,
    activity,
    scans,
    cmdHistory,
    aiMessages,
    fileHistory,
    pendingKeystrokesRef,
    setActivity,
    setAppDataIndex,
  });

  // --- Structural cache: patch only modified content entries in O(N) on typing ---
  const filesCacheRef = useRef<{ nodes: WorkspaceNode[]; files: FileWithPath[]; pathMap: Map<string, string> } | null>(null);
  const { files, nodePathMap } = useMemo(() => {
    const prev = filesCacheRef.current;
    if (prev && prev.nodes.length === nodes.length) {
      let structuralMatch = true;
      for (let i = 0; i < nodes.length; i++) {
        const a = prev.nodes[i];
        const b = nodes[i];
        if (a.id !== b.id || a.parentId !== b.parentId || a.name !== b.name || a.kind !== b.kind || a.language !== b.language) {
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

  // --- Derived workspace & theme selectors ---
  const activeDatabase = useMemo(() => {
    const list = settings.databaseConnections ?? [];
    return (
      list.find((c) => c.id === settings.activeDatabaseId) ??
      list.find((c) => c.dialect === settings.sqlDialect) ??
      list[0] ??
      null
    );
  }, [settings.databaseConnections, settings.activeDatabaseId, settings.sqlDialect]);

  const visibleFiles = useMemo(() => filterVisibleFiles(deferredFiles, settings.excludePatterns), [deferredFiles, settings.excludePatterns]);
  const excludedInfo = useMemo(() => countExcludedNodes(deferredNodes, settings.excludePatterns), [deferredNodes, settings.excludePatterns]);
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
  const anyModalOpen = Boolean(
    createRequest || renameTarget || deleteTargets.length > 0 || paletteModal.open || commandDockOpen
  );

  // --- Modular container hooks ---
  const configSync = useConfigSync({
    nodes,
    settings,
    customKeymaps,
    initLuaFile,
    setNodes,
    setSettings,
    setCustomKeymaps,
    setLuaDiagnostics,
    setSavedBaselines,
    showToast,
  });

  const terminalOpenControlRef = useRef<{
    open: boolean;
    setOpen: (next: boolean) => void;
    wsRoot: string | null;
  }>({ open: false, setOpen: () => {}, wsRoot: null });

  const handleCrossProjectSwitch = useCallback((nextRootPath: string) => {
    const outgoingRoot = terminalOpenControlRef.current.wsRoot;
    if (outgoingRoot) {
      saveTerminalOpenForWorkspace(outgoingRoot, terminalOpenControlRef.current.open);
    }
    const nextTerminalOpen = loadTerminalOpenForWorkspace(nextRootPath);
    terminalOpenControlRef.current.setOpen(nextTerminalOpen);

    // Reset all transient, project-scoped UI and editor state so nothing leaks from the old project.
    setClosedTabsHistory([]);
    setReferencesPeek(null);
    navHistoryRef.current = [];
    vimByFileRef.current = {};
    preModalFocusRef.current = null;
    setScrollPct(0);
    setTestResultsById({});
    setScanError(null);
    setActiveScan(null);
    setSchemaDiagramConn(null);
    setCreateRequest(null);
    setRenameTarget(null);
    setDeleteTargets([]);
    setCommandDockOpen(false);
    setPaletteModal((prev) => (prev.open ? { ...prev, open: false } : prev));
    setActivePane('primary');
    setAppMode('normal');
    setEditorSelectionSnapshot(null);
    setSettings((prev) => (prev.sidebarOpen ? prev : { ...prev, sidebarOpen: true }));
    setSidebarView('explorer');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('mindforge:workspace-switched', { detail: { rootPath: nextRootPath } })
      );
    }
    const parts = nextRootPath.replace(/\\/g, '/').replace(/\/+$/, '').split('/').filter(Boolean);
    const folderName = parts[parts.length - 1] || nextRootPath;
    showToast(`Switched to ${folderName}`);
  }, [showToast]);

  const { loadDiskWorkspaceFromRoot, loadingProjectPath } = useWorkspaceDiskSync({
    nodes,
    tabs,
    activeFileId,
    splitFileId,
    cursor,
    nodePathMap,
    workspaceRootPath,
    isWorkspaceLoading,
    savedBaselines,
    cursorRef,
    cursorByFileRef,
    hydratedRootRef,
    setNodes,
    setSavedBaselines,
    setTabs,
    setActiveFileId,
    setSplitFileId,
    setCursor,
    setSplitCursor,
    setAppMode,
    setWorkspaceRootPath,
    setRecentProjects,
    setIsWorkspaceLoading,
    setDraggingFiles,
    onCrossProjectSwitch: handleCrossProjectSwitch,
    showToast,
  });

  const nodeActions = useWorkspaceNodeActions({
    nodes,
    files,
    activeFileId,
    cursor,
    workspaceRootPath,
    sqlDialect: settings.sqlDialect,
    latestNodesRef,
    cursorByFileRef,
    navHistoryRef,
    preModalFocusRef,
    setNodes,
    setTabs,
    setActiveFileId,
    setAppMode,
    setCursor,
    setScrollPct,
    setVim,
    setSavedBaselines,
    setEditorFocusSignal,
    setActivity,
    setFileHistory,
    loadDiskWorkspaceFromRoot,
    handleInstallPlugin: configSync.handleInstallPlugin,
    showToast,
  });

  // Open a file tab strictly AFTER the Project Graph tab; optionally stay inside the graph tab.
  const tabsRefForGraph = useRef(tabs);
  tabsRefForGraph.current = tabs;
  const graphTabOpenRef = useRef(graphTabOpen);
  graphTabOpenRef.current = graphTabOpen;

  const openFileAfterGraphTab = useCallback(
    (fileId: string, opts?: { switchToEditor?: boolean }) => {
      const found = files.find((f) => f.id === fileId);
      if (!found) return;
      const switchToEditor = opts?.switchToEditor ?? false;
      const prevTabs = tabsRefForGraph.current;
      const isGraphPinned = graphTabOpenRef.current;
      const gIdx = Math.max(0, Math.min(graphTabIndexRef.current, prevTabs.length));
      const existingIdx = prevTabs.findIndex((t) => t.fileId === fileId);

      if (existingIdx !== -1) {
        if (isGraphPinned && existingIdx < gIdx) {
          const moved = prevTabs[existingIdx];
          const without = [...prevTabs.slice(0, existingIdx), ...prevTabs.slice(existingIdx + 1)];
          const nextGIdx = Math.max(0, gIdx - 1);
          const nextTabs = [...without.slice(0, nextGIdx), moved, ...without.slice(nextGIdx)];
          graphTabIndexRef.current = nextGIdx;
          tabsRefForGraph.current = nextTabs;
          setGraphTabIndex(nextGIdx);
          setTabs(nextTabs);
        }
      } else {
        const newTab: OpenTab = { fileId, title: found.name, path: found.path, isDirty: false };
        setTabs((prev) => {
          if (prev.some((t) => t.fileId === fileId)) return prev;
          const insertAt = isGraphPinned ? Math.max(0, Math.min(graphTabIndexRef.current, prev.length)) : prev.length;
          const nextTabs = [...prev.slice(0, insertAt), newTab, ...prev.slice(insertAt)];
          tabsRefForGraph.current = nextTabs;
          return nextTabs;
        });
      }

      if (switchToEditor) {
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
          existingIdx !== -1 && (!isGraphPinned || existingIdx >= gIdx)
            ? `${found.name} is already open`
            : `Opened ${found.name} after Project Graph`
        );
      }
    },
    [files, activeFileId, cursor, cursorByFileRef, setTabs, setActiveFileId, setAppMode, setCursor, setScrollPct, setVim, setEditorFocusSignal, showToast]
  );

  const { handleToggleMaximizeWindow } = useAppFocusAndWindow({
    appMode,
    setAppMode,
    rightPaneOpen,
    activePane,
    activeFileId,
    splitFileId,
    activeFile,
    initLuaFile,
    cursor,
    splitCursor,
    setCursor,
    vim,
    setVim,
    setSplitVim,
    setCustomKeymaps,
    setLuaDiagnostics,
    setActivity,
    setEditorFocusSignal,
    setSplitFocusSignal,
    setIsWindowMaximized,
    setSavedBaselines,
    savedBaselines,
    activePlugins,
    nodes,
    settings,
    palette,
    anyModalOpen,
    cursorByFileRef,
    vimByFileRef,
    preModalFocusRef,
    onInstallPluginById: nodeActions.handleInstallPluginById,
  });

  const bufferActions = useEditorBufferActions({
    nodes,
    files,
    activeFile,
    activeFileId,
    scans,
    settings,
    latestNodesRef,
    cursorRef,
    vimByFileRef,
    setNodes,
    setTabs,
    setActiveFileId,
    setSplitFileId,
    setRightPaneTab,
    setRightPaneOpen,
    setExternalMentorPrompt,
    setCursor,
    setSplitCursor,
    setFileHistory,
    setAppMode,
    setScanning,
    setScanError,
    setActiveScan,
    setScans,
    openFileById: nodeActions.openFileById,
    updateSettings: configSync.updateSettings,
    showToast,
  });

  // --- Feature workflow hooks ---
  const tabsHook = useWorkspaceTabs({
    tabs,
    files,
    activeFileId,
    splitFileId,
    closedTabsHistory,
    savedBaselines,
    splitContainerRef,
    setTabs,
    setClosedTabsHistory,
    setActiveFileId,
    setAppMode,
    setSplitFileId,
    setSplitCursor,
    setActivePane,
    setSplitRatio,
    setEditorFocusSignal,
    setSplitFocusSignal,
    openFileById: nodeActions.openFileById,
    showToast,
  });

  const debuggerHook = usePythonDebugger({
    activeFile,
    activeFileId,
    splitFileId,
    files,
    activeDatabase,
    setRightPaneOpen,
    setAppMode,
    setCursor,
    setSplitCursor,
    setEditorFocusSignal,
    setSplitFocusSignal,
    openFileById: nodeActions.openFileById,
    showToast,
  });

  const nodeOps = useNodeOperations({
    nodes,
    workspaceRootPath,
    activeFileId,
    splitFileId,
    latestNodesRef,
    setNodes,
    setTabs,
    setActiveFileId,
    setSplitFileId,
    setFileHistory,
    setSavedBaselines,
    setSettingsInitialSection,
    setAppMode,
    updateSettings: configSync.updateSettings,
    createNodeByPath: nodeActions.createNodeByPath,
    showToast,
  });

  const terminalHook = useTerminalRunner({
    files,
    activeFile,
    activeDatabase,
    sqlDialect: settings.sqlDialect ?? 'postgresql',
    sqlAutoLimit: settings.sqlAutoLimit,
    workspaceRootPath,
    applyLuaConfig: configSync.applyLuaConfig,
    setTestResultsById,
    executeCommandRef,
    showToast,
  });

  terminalOpenControlRef.current = {
    open: terminalHook.terminalOpen,
    setOpen: terminalHook.setTerminalOpen,
    wsRoot: workspaceRootPath,
  };

  const prevTerminalWsRef = useRef<string | null>(workspaceRootPath);
  useEffect(() => {
    if (isWorkspaceLoading) return;
    if (prevTerminalWsRef.current !== workspaceRootPath) {
      prevTerminalWsRef.current = workspaceRootPath;
      return;
    }
    saveTerminalOpenForWorkspace(workspaceRootPath, terminalHook.terminalOpen);
  }, [workspaceRootPath, isWorkspaceLoading, terminalHook.terminalOpen]);

  const executeCommand = useCommandExecutor({
    nodes,
    files,
    activeFile,
    activeFileId,
    appMode,
    workspaceRootPath,
    initLuaFile,
    settings,
    customKeymaps,
    cursor,
    rightPaneOpen,
    rightPaneTab,
    setCmdHistory,
    setSavedBaselines,
    setAppMode,
    setCreateRequest,
    setRenameTarget,
    setDeleteTargets,
    setPythonEnvPickerOpen,
    setSidebarView,
    setSplitFileId,
    setRightPaneTab,
    setRightPaneOpen,
    setTerminalOpen: terminalHook.setTerminalOpen,
    setSettingsInitialSection,
    setVim,
    loadDiskWorkspaceFromRoot,
    applyLuaConfig: configSync.applyLuaConfig,
    syncLuaBoolOption: configSync.syncLuaBoolOption,
    closeTab: tabsHook.closeTab,
    createNodeByPath: nodeActions.createNodeByPath,
    handleRenameNode: nodeOps.handleRenameNode,
    handleAdjustZoom: configSync.handleAdjustZoom,
    handleChangeContent: bufferActions.handleChangeContent,
    runActiveCodeFile: terminalHook.runActiveCodeFile,
    startPythonDebug: debuggerHook.startPythonDebug,
    openFileById: nodeActions.openFileById,
    exportActiveFile: bufferActions.exportActiveFile,
    exportVaultJson: bufferActions.exportVaultJson,
    updateSettings: configSync.updateSettings,
    runWebScan: bufferActions.runWebScan,
    showToast,
  });
  executeCommandRef.current = executeCommand;

  const handleOpenInitLua = useCallback(() => {
    if (initLuaFile) nodeActions.openFileById(initLuaFile.id);
    else executeCommand(':lua');
  }, [initLuaFile, nodeActions, executeCommand]);

  const gitHook = useGitWorkflow({
    initialFiles: files,
    nodes,
    files,
    visibleFiles,
    workspaceRootPath,
    createNodeByPath: nodeActions.createNodeByPath,
    handleChangeFileContent: bufferActions.handleChangeFileContent,
    setDeleteTargets,
    setTerminalOpen: terminalHook.setTerminalOpen,
    appendTerminalEntry: terminalHook.appendTerminalEntry,
    showToast,
  });

  const symbolNav = useSymbolNavigation({
    activeFile,
    activeFileId,
    cursor,
    files,
    excludePatterns: settings.excludePatterns,
    navHistoryRef,
    setReferencesPeek,
    openFileById: nodeActions.openFileById,
    showToast,
  });

  const testsHook = useTestRunner({
    visibleFiles,
    files,
    activeFile,
    splitFile,
    activeDatabase,
    testResultsById,
    setTestResultsById,
    createNodeByPath: nodeActions.createNodeByPath,
    setSidebarView,
    showToast,
  });

  const getShortcutLabel = useCallback(
    (actionId: KeybindingActionId): string | undefined => {
      const found = settings.keybindings.find((k) => k.id === actionId);
      return found?.keys ? formatKeyComboDisplay(found.keys) : undefined;
    },
    [settings.keybindings]
  );

  useIdeKeybindings({
    nodes,
    files,
    onApplyFileContent: (fileId, nextContent) => bufferActions.handleChangeFileContent(fileId, nextContent),
    settings,
    appMode,
    activeFile,
    activeFileId,
    splitFile,
    activePane,
    setActivePane,
    setEditorFocusSignal,
    setSplitFocusSignal,
    tabs,
    workspaceRootPath,
    debugSession: debuggerHook.debugSession,
    navHistoryRef,
    setPaletteModal,
    sidebarView,
    setSidebarView,
    setSavedBaselines,
    setCreateRequest,
    setAppMode,
    setSettingsInitialSection,
    setRightPaneOpen,
    setRightPaneTab,
    setSplitFileId,
    setTerminalOpen: terminalHook.setTerminalOpen,
    setRenameTarget,
    setCommandDockOpen,
    applyLuaConfig: configSync.applyLuaConfig,
    updateSettings: configSync.updateSettings,
    handleAdjustZoom: configSync.handleAdjustZoom,
    closeTab: tabsHook.closeTab,
    reopenClosedTab: tabsHook.reopenClosedTab,
    openFileById: nodeActions.openFileById,
    executeCommand,
    runActiveCodeFile: terminalHook.runActiveCodeFile,
    runQuickSql: terminalHook.runQuickSql,
    cursor,
    toggleSplitEditor: tabsHook.toggleSplitEditor,
    recordFileSnapshot: nodeActions.recordFileSnapshot,
    startPythonDebug: debuggerHook.startPythonDebug,
    debugContinue: debuggerHook.debugContinue,
    debugStepOver: debuggerHook.debugStepOver,
    debugStepInto: debuggerHook.debugStepInto,
    debugStepOut: debuggerHook.debugStepOut,
    handleGoToDefinition: symbolNav.handleGoToDefinition,
    handleFindReferences: symbolNav.handleFindReferences,
    handleNavigateBack: symbolNav.handleNavigateBack,
    showToast,
  });

  // --- Deferred cursor & word metrics for the LunaLine status bar (zero typing/j/k lag) ---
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

  // --- Stable RightInspector callbacks & memoized prop bag (prevents caret/typing re-renders) ---
  const applyLuaConfigRef = useRef(configSync.applyLuaConfig);
  applyLuaConfigRef.current = configSync.applyLuaConfig;
  const onClearSplit = useCallback(() => setSplitFileId(null), []);
  const onCloseRightPane = useCallback(() => setRightPaneOpen(false), []);
  const onJumpToOffset = useCallback((offset: number) => { setAppMode('normal'); setCursor(offset); setEditorFocusSignal((s) => s + 1); }, []);
  const onApplyLuaConfigStable = useCallback(() => applyLuaConfigRef.current(), []);
  const onOpenAgentSettings = useCallback(() => { setSettingsInitialSection('agent'); setAppMode('settings'); }, []);
  const onConsumeExternalPrompt = useCallback(() => setExternalMentorPrompt(null), []);
  const stableRowForInspector = rightPaneTab === 'ai' ? 1 : row;
  const hiddenNodeCount = excludedInfo.hiddenFiles + excludedInfo.hiddenFolders;
  const hasDebugSession = Boolean(debuggerHook.debugSession);
  const rightInspectorProps = useMemo(() => (!rightPaneOpen || hasDebugSession) ? null : {
    open: true, activeTab: rightPaneTab, splitFile: null, onClearSplit, onSelectTab: setRightPaneTab,
    onClose: onCloseRightPane, activeFile: deferredActiveFile, activeCursorLine: stableRowForInspector,
    files: deferredFiles, excludePatterns: settings.excludePatterns, hiddenNodeCount,
    sqlDialect: settings.sqlDialect, appDataIndex, palette, fontFamily: settings.fontFamily,
    fontSize: settings.fontSize, customKeymaps, luaDiagnostics, aiMessages,
    onAiMessagesChange: setAiMessages, onOpenWikilink: nodeActions.openWikilink,
    onOpenFileById: nodeActions.openFileById,
    onApplyFileContent: bufferActions.handleChangeFileContent,
    onJumpToOffset,
    onToggleCheckbox: bufferActions.toggleCheckboxAtLine, onApplyLuaConfig: onApplyLuaConfigStable,
    onOpenExcludeSettings: nodeOps.handleOpenExcludeSettings, onOpenAgentSettings,
    externalPromptRequest: externalMentorPrompt, onConsumeExternalPrompt,
  }, [
    rightPaneOpen, hasDebugSession, rightPaneTab, onClearSplit, onCloseRightPane, deferredActiveFile,
    stableRowForInspector, deferredFiles, settings.excludePatterns, hiddenNodeCount, settings.sqlDialect,
    appDataIndex, palette, settings.fontFamily, settings.fontSize, customKeymaps, luaDiagnostics, aiMessages,
    nodeActions.openWikilink, nodeActions.openFileById, bufferActions.handleChangeFileContent, onJumpToOffset, bufferActions.toggleCheckboxAtLine,
    onApplyLuaConfigStable, nodeOps.handleOpenExcludeSettings, onOpenAgentSettings, externalMentorPrompt, onConsumeExternalPrompt,
  ]);

  const layoutProps = buildAppWorkbenchProps({
    nodes, deferredNodes, files, deferredFiles, visibleFiles, activeFile, activeFileId, splitFile, initLuaFile,
    tabs, closedTabsHistory, settings, palette, activePlugins, activeDatabase, excludedInfo, savedBaselines,
    appMode, profileTabOpen, graphTabOpen, graphTabIndex, sidebarView, rightPaneOpen, rightPaneTab, studioMenuOpen, isWindowMaximized, commandDockOpen,
    paletteModal, settingsInitialSection, docsInitialPageId, workspaceRootPath, isWorkspaceLoading, loadingProjectPath, recentProjects,
    pythonEnvPickerOpen, createRequest, renameTarget, deleteTargets, draggingFiles, schemaDiagramConn,
    activePane, splitContainerRef, splitRatio, cursor, splitCursor, scrollPct, vim, splitVim, customKeymaps,
    luaDiagnostics, fileHistory, editorFocusSignal, splitFocusSignal, referencesPeek, externalMentorPrompt,
    cmdHistory, aiMessages, activity, scans, activeScan, scanning, scanError, appDataIndex, statusToast,
    testResultsById, row, col, wordCount, charCount, rightInspectorProps,
    setNodes, setTabs, setActiveFileId, setSplitFileId, setAppMode, setProfileTabOpen, setGraphTabOpen, setGraphTabIndex, setSidebarView, setRightPaneOpen, setRightPaneTab,
    openFileAfterGraphTab,
    setStudioMenuOpen, setCommandDockOpen, setPaletteModal, setSettingsInitialSection, setDocsInitialPageId,
    setRecentProjects, setPythonEnvPickerOpen, setCreateRequest, setRenameTarget,
    setDeleteTargets, setDraggingFiles, setSchemaDiagramConn, setActivePane, setCursor, setSplitCursor,
    setScrollPct, setVim, setSplitVim, setEditorFocusSignal, setSplitFocusSignal, setReferencesPeek,
    setExternalMentorPrompt, setAiMessages, setScans, setActiveScan, setAppDataIndex,
    configSync, nodeActions, bufferActions, tabsHook, nodeOps, debuggerHook, gitHook, testsHook, terminalHook, symbolNav,
    loadDiskWorkspaceFromRoot, executeCommand, handleOpenInitLua, handleToggleMaximizeWindow,
    getShortcutLabel, recordKeystroke, showToast,
  });

  return (
    <>
      <AppWorkbenchLayout {...layoutProps} />
      <ConfirmDialogHost palette={palette} />
    </>
  );
}
