/**
 * @file src/appContainer/AppContainer.tsx
 * @description Top-level state and workflow orchestrator for MindForge IDE. Connects
 * workspace state, persistence, IO helpers, custom IDE hooks, and renders the layout
 * via AppWorkbenchLayout.
 * @calledBy src/App.tsx
 * @collaborators
 *  - src/appContainer/AppWorkbenchLayout.tsx (visual workbench shell)
 *  - src/appContainer/AppEditorPane.tsx (primary & split CodeEditor panes)
 *  - src/appContainer/AppModalsLayer.tsx (global modals, ER diagram, overlays)
 *  - src/appContainer/useAppPersistence.ts (debounced AppData app_config.json & telemetry)
 *  - src/appContainer/appIoHelpers.ts (file import/export & WebScan API)
 */
import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { getAppConfigString, removeAppConfig, setAppConfig } from '../utils/appConfigStore';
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
  SqlDialect,
  WorkspaceNode,
} from '../types';
import { AppWorkbenchLayout } from './AppWorkbenchLayout';
import { useAppPersistence } from './useAppPersistence';
import {
  downloadTextFile,
  downloadWorkspaceBackup,
  postWebScan,
  readImportedFilePayloads,
} from './appIoHelpers';
import { syncAppDataIndex } from '../utils/appDataIndex';
import { getThemePalette, hexWithAlpha, PACK_THEME_KINDS, parseThemeKind } from '../data/themes';
import { MARKETPLACE_PLUGINS, normalizePluginId } from '../data/plugins';
import { SEED_WORKSPACE } from '../data/seedWorkspace';
import { parseSoundProfile, soundEngine } from '../utils/soundEngine';
import { countWords, getRowCol } from '../utils/wikilinks';
import {
  buildNodePath,
  collectDescendantIds,
  duplicateNodeSubtree,
  getAllFilesWithPaths,
  hasSiblingWithName,
  inferLanguageFromName,
  moveNodesToParent,
  resolveFileWikilink,
  sanitizeNodeName,
} from '../utils/workspace';
import { countExcludedNodes, filterVisibleFiles } from '../utils/excludeFilter';
import { evaluateLuaConfig, serializeSettingsToLua } from '../utils/luaEngine';
import {
  formatPythonCode,
  PythonDebugTrace,
  tracePythonSnippet,
} from '../utils/pythonEngine';
import {
  cancelActivePythonRun,
  runPythonInWorker,
  searchWorkspaceInWorker,
} from '../utils/workerClient';
import {
  appendFileSnapshot,
  FileSnapshot,
  loadFileHistory,
  saveFileHistory,
} from '../utils/fileHistory';
import {
  executeLiveSqlQuery,
  formatSqlCode,
  resetSqlSandboxDb,
  runSqlScript,
  SQL_DIALECT_META,
  SqlResultSet,
} from '../utils/sqlEngine';
import {
  eventToKeyCombo,
  formatKeyComboDisplay,
  importVsCodeSettingsJson,
  normalizeKeyCombo,
} from '../utils/vscodeImport';
import { createInitialVimState, VimState } from '../utils/vimEngine';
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
  removeRecentProject,
  loadWorkspaceRootPath,
  loadWorkspaceSessionTabs,
  saveActiveFileId,
  saveActivity,
  saveAiMessages,
  saveCmdHistory,
  saveScans,
  saveSettings,
  saveTabs,
  saveWorkspace,
  saveWorkspaceRootPath,
  saveWorkspaceSessionTabs,
  todayKey,
} from '../utils/storage';
import { ExplorerSidebar, MINDFORGE_DRAG_MIME } from '../components/ExplorerSidebar';
import { CodeEditor } from '../components/CodeEditor';
import { RightInspector } from '../components/RightInspector';
import { KnowledgeGraphView } from '../components/KnowledgeGraphView';
import { MarketplaceView } from '../components/MarketplaceView';
import { SettingsSection, SettingsStudio } from '../components/SettingsStudio';
import { DocsHubView } from '../components/DocsHubView';
import { LunaLine } from '../components/LunaLine';
import { WelcomeDashboard } from '../components/WelcomeDashboard';
import { HelpView, StatsView, WebScanView } from '../components/SecondaryViews';
import { InteractiveTerminal, TerminalEntry } from '../components/InteractiveTerminal';
import { CreateRepoPayload, GitPanel } from '../components/GitPanel';
import { TestRunnerPanel } from '../components/TestRunnerPanel';
import {
  computeGitStatus,
  createLocalCommit,
  createLocalStash,
  deleteLocalBranch,
  GitFileStatus,
  initLocalRepo,
  loadLocalGitState,
  LocalGitState,
  markCommitsPushed,
  popLocalStash,
  saveLocalGitState,
  setGitRemote,
} from '../utils/localGit';
import {
  DiscoveredTest,
  discoverWorkspaceTests,
  executeDiscoveredTest,
  TestRunResult,
} from '../utils/testRunner';
import {
  findSymbolDefinitions,
  findSymbolReferences,
  getIdentifierAtOffset,
  SymbolLocation,
} from '../utils/symbolNav';
import {
  fsCreateDir,
  fsDeletePath,
  fsPickFolder,
  fsReadWorkspaceDir,
  fsRenamePath,
  fsWriteTextFile,
  isTauriRuntime,
  joinDiskPath,
  tauriCloseWindow,
  tauriGetSystemInfo,
  tauriIsMaximized,
  tauriMinimizeWindow,
  tauriRunShellCommand,
  tauriSetWindowTitle,
  tauriStartDragging,
  tauriToggleMaximizeWindow,
} from '../utils/tauriBridge';
import { AppTitleBar } from '../components/AppTitleBar';
import { StudioMainSurface } from '../components/StudioMainSurface';
import { useNodeOperations } from '../hooks/useNodeOperations';
import { EditorTabBar } from '../components/EditorTabBar';
import { CommandDock } from '../components/CommandDock';
import { GlobalTooltipLayer } from '../components/IdeTooltip';
import { PythonDebugPane } from '../components/PythonDebugPane';
import { usePythonDebugger } from '../hooks/usePythonDebugger';
import { useTestRunner } from '../hooks/useTestRunner';
import { useGitWorkflow } from '../hooks/useGitWorkflow';
import { useTerminalRunner } from '../hooks/useTerminalRunner';
import { useCommandExecutor } from '../hooks/useCommandExecutor';
import { useIdeKeybindings } from '../hooks/useIdeKeybindings';
import { useConfigSync } from '../hooks/useConfigSync';
import { useWorkspaceTabs } from '../hooks/useWorkspaceTabs';
import { useSymbolNavigation } from '../hooks/useSymbolNavigation';
import { DatabaseExplorerPanel } from '../features/sql/DatabaseExplorerPanel';
import { DatabaseSchemaDiagram } from '../features/sql/DatabaseSchemaDiagram';
import { AppEditorPane } from './AppEditorPane';
import { AppModalsLayer } from './AppModalsLayer';
import { PythonEnvPickerModal } from '../features/python/PythonEnvPickerModal';
import { LearnerWelcomeCard } from '../features/learn/LearnerWelcomeCard';
import {
  CreateNodeModal,
  DeleteConfirmModal,
  QuickPaletteModal,
  RenameModal,
} from '../components/Modals';

export function AppContainer() {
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
    initialRef.current = {
      nodes: loadedNodes,
      tabs: loadedTabs,
      scans: loadedScans,
      baselines,
    };
  }
  const initData = initialRef.current;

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

  const [appMode, setAppMode] = useState<AppMode>('normal');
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
  }>({
    open: false,
    mode: 'files',
  });
  const [settingsInitialSection, setSettingsInitialSection] = useState<SettingsSection>('appearance');
  const [docsInitialPageId, setDocsInitialPageId] = useState<string | undefined>(undefined);
  const [workspaceRootPath, setWorkspaceRootPath] = useState<string | null>(() =>
    loadWorkspaceRootPath()
  );
  const [recentProjects, setRecentProjects] = useState<string[]>(() => loadRecentProjects());
  const [isWorkspaceLoading, setIsWorkspaceLoading] = useState<boolean>(() => {
    const savedRoot = loadWorkspaceRootPath();
    if (!savedRoot) return false;
    return !initData.nodes.some(
      (n) => n.id !== 'dir_mindforge' && n.id !== 'file_init_lua' && n.parentId !== 'dir_mindforge'
    );
  });
  const hydratedRootRef = useRef<string | null>(null);
  const [updateWizardOpen, setUpdateWizardOpen] = useState(false);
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

  const toastTimerRef = useRef<number | null>(null);
  const pendingKeystrokesRef = useRef(0);
  const latestNodesRef = useRef(nodes);
  latestNodesRef.current = nodes;

  // Remember exact caret offset & per-buffer Vim undo/marks state across tabs, modals, and studio views
  const cursorByFileRef = useRef<Record<string, number>>({});
  const vimByFileRef = useRef<Record<string, VimState>>({});
  const prevPrimaryFileIdForVimRef = useRef<string | null>(activeFileId);
  const prevSplitFileIdForVimRef = useRef<string | null>(splitFileId);
  const preModalFocusRef = useRef<{ pane: 'primary' | 'split'; fileId: string | null; cursor: number } | null>(null);
  const wasModalOpenRef = useRef(false);
  const prevAppModeRef = useRef<AppMode>(appMode);
  const prevRightPaneOpenRef = useRef<boolean>(rightPaneOpen);
  const lastNonInspectorElRef = useRef<HTMLElement | null>(null);
  const preInspectorFocusRef = useRef<{
    el: HTMLElement | null;
    isEditorTextarea: boolean;
    pane: 'primary' | 'split';
  } | null>(null);

  // Track the most recently focused element outside the Right Inspector so Ctrl+Shift+B can restore exact focus on close
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.closest('[data-right-inspector="true"]')) return;
      if (target === document.body || target === document.documentElement) return;
      lastNonInspectorElRef.current = target;
    };
    document.addEventListener('focusin', onFocusIn, true);
    return () => document.removeEventListener('focusin', onFocusIn, true);
  }, []);

  // Save prior focus on AI Agent / Right Inspector open, and restore exact prior focus/position on close
  useEffect(() => {
    const wasOpen = prevRightPaneOpenRef.current;
    prevRightPaneOpenRef.current = rightPaneOpen;

    if (!wasOpen && rightPaneOpen) {
      const priorEl = lastNonInspectorElRef.current;
      const isEditorTextarea = Boolean(priorEl?.classList.contains('mf-editor-textarea'));
      preInspectorFocusRef.current = {
        el: priorEl,
        isEditorTextarea,
        pane: activePane,
      };
      return;
    }

    if (wasOpen && !rightPaneOpen) {
      const saved = preInspectorFocusRef.current;
      preInspectorFocusRef.current = null;
      const rafId = window.requestAnimationFrame(() => {
        if (saved && !saved.isEditorTextarea && saved.el && saved.el.isConnected) {
          saved.el.focus({ preventScroll: true });
          return;
        }
        if (appMode === 'normal') {
          const targetPane = saved?.pane ?? activePane;
          if (targetPane === 'split' && splitFileId) {
            setSplitFocusSignal((s) => s + 1);
          } else if (activeFileId) {
            setEditorFocusSignal((s) => s + 1);
          }
        }
      });
      return () => window.cancelAnimationFrame(rafId);
    }
  }, [rightPaneOpen, appMode, activePane, activeFileId, splitFileId]);

  const activeDatabase = useMemo(() => {
    const list = settings.databaseConnections ?? [];
    return (
      list.find((c) => c.id === settings.activeDatabaseId) ??
      list.find((c) => c.dialect === settings.sqlDialect) ??
      list[0] ??
      null
    );
  }, [settings.databaseConnections, settings.activeDatabaseId, settings.sqlDialect]);

  const showToast = useCallback((msg: string) => {
    setStatusToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setStatusToast(null), 3000);
  }, []);

  const recordKeystroke = useCallback(() => {
    pendingKeystrokesRef.current += 1;
  }, []);

  useAppPersistence({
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

  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;

  // Structural cache: when typing modifies only file content/updatedAt without adding/removing/renaming/moving nodes,
  // reuse the existing sorted FileWithPath[] and patch only changed entries in O(N) instead of rebuilding paths & re-sorting.
  const filesCacheRef = useRef<{ nodes: WorkspaceNode[]; files: FileWithPath[]; pathMap: Map<string, string> } | null>(null);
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
        let changedContentMap: Map<string, WorkspaceNode> | null = null;
        for (let i = 0; i < nodes.length; i++) {
          if (nodes[i] !== prev.nodes[i] && nodes[i].kind === 'file') {
            if (!changedContentMap) changedContentMap = new Map();
            changedContentMap.set(nodes[i].id, nodes[i]);
          }
        }
        if (!changedContentMap) {
          return { files: prev.files, nodePathMap: prev.pathMap };
        }
        const nextFiles = prev.files.map((f) => {
          const updated = changedContentMap!.get(f.id);
          if (!updated) return f;
          return {
            ...f,
            content: updated.content ?? '',
            updatedAt: updated.updatedAt,
          };
        });
        filesCacheRef.current = { nodes, files: nextFiles, pathMap: prev.pathMap };
        return { files: nextFiles, nodePathMap: prev.pathMap };
      }
    }
    const nextPathMap = new Map<string, string>();
    const nextFiles = getAllFilesWithPaths(nodes);
    for (let i = 0; i < nextFiles.length; i++) {
      nextPathMap.set(nextFiles[i].id, nextFiles[i].path);
    }
    filesCacheRef.current = { nodes, files: nextFiles, pathMap: nextPathMap };
    return { files: nextFiles, nodePathMap: nextPathMap };
  }, [nodes]);
  const deferredNodes = useDeferredValue(nodes);
  const deferredFiles = useDeferredValue(files);

  const anyModalOpen = Boolean(
    createRequest ||
      renameTarget ||
      deleteTargets.length > 0 ||
      paletteModal.open ||
      commandDockOpen ||
      updateWizardOpen
  );
  const anyModalOpenRef = useRef(anyModalOpen);
  anyModalOpenRef.current = anyModalOpen;

  useEffect(() => {
    if (anyModalOpen && !wasModalOpenRef.current) {
      preModalFocusRef.current = {
        pane: activePane,
        fileId: activePane === 'split' ? splitFileId : activeFileId,
        cursor: activePane === 'split' ? splitCursor : cursor,
      };
    } else if (!anyModalOpen && wasModalOpenRef.current) {
      const snap = preModalFocusRef.current;
      preModalFocusRef.current = null;
      if (snap && appMode === 'normal') {
        const rafId = window.requestAnimationFrame(() => {
          if (anyModalOpenRef.current) return;
          if (snap.pane === 'split' && splitFileId && splitFileId === snap.fileId) {
            setSplitFocusSignal((s) => s + 1);
          } else if (activeFileId && activeFileId === snap.fileId) {
            setEditorFocusSignal((s) => s + 1);
          } else if (activeFileId) {
            setEditorFocusSignal((s) => s + 1);
          }
        });
        wasModalOpenRef.current = anyModalOpen;
        return () => window.cancelAnimationFrame(rafId);
      }
    }
    wasModalOpenRef.current = anyModalOpen;
  }, [anyModalOpen, activePane, activeFileId, splitFileId, cursor, splitCursor, appMode, files]);

  // Keep vimByFileRef always synchronized with the active file's latest undo/redo/marks state
  useEffect(() => {
    if (activeFileId && prevPrimaryFileIdForVimRef.current === activeFileId) {
      vimByFileRef.current[activeFileId] = vim;
    }
  }, [activeFileId, vim]);

  // Per-file Vim buffer isolation: each file keeps its own undoStack, redoStack, marks & mode,
  // while sharing Neovim's global unnamed register, macro bank, and active search query.
  useEffect(() => {
    const prevId = prevPrimaryFileIdForVimRef.current;
    if (prevId === activeFileId) return;
    setVim((curVim) => {
      if (prevId) {
        vimByFileRef.current[prevId] = curVim;
      }
      if (!activeFileId) return curVim;
      const saved = vimByFileRef.current[activeFileId] ?? createInitialVimState();
      return {
        ...saved,
        subMode: saved.subMode === 'insert' ? 'normal' : saved.subMode,
        pending: '',
        anchor: null,
        register: curVim.register,
        registerLinewise: curVim.registerLinewise,
        macros: curVim.macros,
        lastMacroReg: curVim.lastMacroReg,
        recordingMacro: curVim.recordingMacro,
        searchQuery: curVim.searchQuery,
      };
    });
    prevPrimaryFileIdForVimRef.current = activeFileId;
  }, [activeFileId]);

  useEffect(() => {
    const prevId = prevSplitFileIdForVimRef.current;
    if (prevId === splitFileId) return;
    setSplitVim((curVim) => {
      if (prevId) {
        vimByFileRef.current[`split:${prevId}`] = curVim;
      }
      if (!splitFileId) return curVim;
      const saved =
        vimByFileRef.current[`split:${splitFileId}`] ??
        vimByFileRef.current[splitFileId] ??
        createInitialVimState();
      return {
        ...saved,
        subMode: saved.subMode === 'insert' ? 'normal' : saved.subMode,
        pending: '',
        anchor: null,
        register: curVim.register,
        registerLinewise: curVim.registerLinewise,
        macros: curVim.macros,
        lastMacroReg: curVim.lastMacroReg,
        recordingMacro: null,
        searchQuery: curVim.searchQuery,
      };
    });
    prevSplitFileIdForVimRef.current = splitFileId;
  }, [splitFileId]);

  // Restore focus & remembered caret whenever returning from Settings / Docs / Graph / Marketplace
  useEffect(() => {
    if (prevAppModeRef.current !== 'normal' && appMode === 'normal' && !rightPaneOpen) {
      if (activeFileId) {
        const remembered = cursorByFileRef.current[activeFileId];
        if (typeof remembered === 'number') {
          setCursor(remembered);
        }
      }
      const rafId = window.requestAnimationFrame(() => {
        if (activePane === 'split' && splitFileId) {
          setSplitFocusSignal((s) => s + 1);
        } else if (activeFileId) {
          setEditorFocusSignal((s) => s + 1);
        }
      });
      prevAppModeRef.current = appMode;
      return () => window.cancelAnimationFrame(rafId);
    }
    prevAppModeRef.current = appMode;
  }, [appMode, rightPaneOpen, activePane, activeFileId, splitFileId]);

  const visibleFiles = useMemo(
    () => filterVisibleFiles(files, settings.excludePatterns),
    [files, settings.excludePatterns]
  );
  const excludedInfo = useMemo(
    () => countExcludedNodes(nodes, settings.excludePatterns),
    [nodePathMap, settings.excludePatterns]
  );
  const activeFile = useMemo(() => files.find((f) => f.id === activeFileId) ?? null, [files, activeFileId]);
  const splitFile = useMemo(() => files.find((f) => f.id === splitFileId) ?? null, [files, splitFileId]);
  const initLuaFile = useMemo(
    () => files.find((f) => f.path.toLowerCase().endsWith('init.lua')) ?? null,
    [files]
  );

  // Initialize Lua keymaps & diagnostics on mount
  useEffect(() => {
    const onOpenMarketplace = () => setAppMode('marketplace');
    window.addEventListener('mindforge:open-marketplace', onOpenMarketplace);
    return () => window.removeEventListener('mindforge:open-marketplace', onOpenMarketplace);
  }, []);
  useEffect(() => {
    if (!initLuaFile) return;
    const res = evaluateLuaConfig(initLuaFile.content);
    setCustomKeymaps(res.keymaps);
    setLuaDiagnostics(res.diagnostics);
  }, []);

  // Track active seconds every 30s
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const key = todayKey();
      setActivity((prev) => {
        const exists = prev.some((d) => d.date === key);
        if (!exists) return [...prev, { date: key, activeSeconds: 30, keystrokes: 0, wordsWritten: 0, notesCreated: 0, notesEdited: 0 }];
        return prev.map((d) => (d.date === key ? { ...d, activeSeconds: d.activeSeconds + 30 } : d));
      });
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

  const activePlugins = useMemo(
    () => new Set(settings.installedPlugins.filter((id) => !settings.disabledPlugins.includes(id))),
    [settings.installedPlugins, settings.disabledPlugins]
  );

  // Auto-save plugin (Microsoft Auto Save): silently commit saved baselines after 2.5s idle
  useEffect(() => {
    if (!activePlugins.has('vscode.auto-save') || !activeFile) return;
    const baseline = savedBaselines[activeFile.id];
    if (baseline === activeFile.content) return;
    const timer = window.setTimeout(() => {
      saveWorkspace(nodes);
      setSavedBaselines((prev) => ({ ...prev, [activeFile.id]: activeFile.content }));
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [activePlugins, activeFile, savedBaselines, nodes]);

  const palette = useMemo(
    () => getThemePalette(settings.themeKind, settings.accentOverrides, settings.customThemeId),
    [settings.themeKind, settings.accentOverrides, settings.customThemeId]
  );

  // Sync a tiny paint-hint mirror for index.html's synchronous pre-hydration boot loader
  // so light/marketplace themes never flash dark on startup.
  useEffect(() => {
    try {
      const root = document.documentElement;
      root.style.setProperty('--mf-boot-bg', palette.bg);
      root.style.setProperty('--mf-boot-fg', palette.text);
      root.style.setProperty('--mf-boot-accent', palette.accent);
      root.classList.toggle('mf-boot-light', Boolean(palette.isLight));
      localStorage.setItem(
        'mf_boot_theme_v1',
        JSON.stringify({
          bg: palette.bg,
          text: palette.text,
          accent: palette.accent,
          isLight: Boolean(palette.isLight),
        })
      );
    } catch {
      // ignore storage errors in restricted contexts
    }
  }, [palette.bg, palette.text, palette.accent, palette.isLight]);

  const {
    updateSettings,
    handleAdjustZoom,
    handleInstallPlugin,
    handleUninstallPlugin,
    handleTogglePluginEnabled,
    applyLuaConfig,
    syncSettingsToLua,
    syncLuaBoolOption,
    importInitLuaSource,
  } = useConfigSync({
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

  const handleInstallPluginById = useCallback(
    (pluginId: string) => {
      const canonical = normalizePluginId(pluginId);
      const manifest = MARKETPLACE_PLUGINS.find((p) => p.id === canonical);
      if (manifest) {
        handleInstallPlugin(manifest);
      } else {
        setAppMode('marketplace');
      }
    },
    [handleInstallPlugin]
  );

  // Allow dynamic plugin-driven menus anywhere in the editor to install an extension in one click
  useEffect(() => {
    const onInstallEvent = (evt: Event) => {
      const pluginId = (evt as CustomEvent<{ pluginId?: string }>).detail?.pluginId;
      if (pluginId) handleInstallPluginById(pluginId);
    };
    window.addEventListener('mindforge:install-plugin', onInstallEvent);
    return () => window.removeEventListener('mindforge:install-plugin', onInstallEvent);
  }, [handleInstallPluginById]);

  const bumpActivity = useCallback((delta: Partial<DailyActivity>) => {
    const key = todayKey();
    setActivity((prev) => {
      const idx = prev.findIndex((d) => d.date === key);
      if (idx === -1) {
        return [
          ...prev,
          {
            date: key,
            activeSeconds: delta.activeSeconds ?? 0,
            keystrokes: delta.keystrokes ?? 0,
            wordsWritten: delta.wordsWritten ?? 0,
            notesCreated: delta.notesCreated ?? 0,
            notesEdited: delta.notesEdited ?? 0,
          },
        ];
      }
      const next = [...prev];
      const cur = next[idx];
      next[idx] = {
        ...cur,
        activeSeconds: cur.activeSeconds + (delta.activeSeconds ?? 0),
        keystrokes: cur.keystrokes + (delta.keystrokes ?? 0),
        wordsWritten: Math.max(0, cur.wordsWritten + (delta.wordsWritten ?? 0)),
        notesCreated: cur.notesCreated + (delta.notesCreated ?? 0),
        notesEdited: cur.notesEdited + (delta.notesEdited ?? 0),
      };
      return next;
    });
  }, []);

  const openFileById = useCallback(
    (id: string, jumpOffset?: number) => {
      const found = files.find((f) => f.id === id);
      if (!found) return;
      if (activeFileId) {
        cursorByFileRef.current[activeFileId] = cursor;
      }
      setTabs((prev) =>
        prev.some((t) => t.fileId === id)
          ? prev
          : [...prev, { fileId: id, title: found.name, path: found.path, isDirty: false }]
      );
      setActiveFileId(id);
      setAppMode('normal');
      const restoredOffset =
        jumpOffset !== undefined
          ? Math.max(0, Math.min(jumpOffset, found.content.length))
          : Math.max(0, Math.min(cursorByFileRef.current[id] ?? 0, found.content.length));
      if (jumpOffset !== undefined) {
        // Explicit navigation jump (Ctrl+G, Ctrl+Shift+O, etc.): never let modal-close restore old cursor
        preModalFocusRef.current = null;
        cursorByFileRef.current[id] = restoredOffset;
      }
      setCursor(restoredOffset);
      setScrollPct(0);
      setVim((v) => ({ ...createInitialVimState(), register: v.register, registerLinewise: v.registerLinewise }));
      setEditorFocusSignal((s) => s + 1);
    },
    [files, activeFileId, cursor]
  );

  // Real disk folder loader & sync helper
  const loadDiskWorkspaceFromRoot = useCallback(
    async (rootPath: string, opts?: { restoreSession?: boolean }): Promise<WorkspaceNode[]> => {
      setIsWorkspaceLoading(true);
      try {
        const entries = await fsReadWorkspaceDir(rootPath);
        const now = new Date().toISOString();
        // Preserve internal hidden .mindforge config nodes
        const internalConfigNodes = nodes.filter(
          (n) =>
            n.id === 'dir_mindforge' ||
            n.id === 'file_init_lua' ||
            n.id === 'file_settings_json' ||
            n.parentId === 'dir_mindforge'
        );
        const baseConfigs =
          internalConfigNodes.length > 0
            ? internalConfigNodes
            : SEED_WORKSPACE.filter(
                (n) => n.id === 'dir_mindforge' || n.id === 'file_init_lua' || n.id === 'file_settings_json'
              );

        const folderIdByRel = new Map<string, string>();
        const diskNodes: WorkspaceNode[] = [];

        const ensureFolderChain = (relDir: string): string | null => {
          if (!relDir) return null;
          const cached = folderIdByRel.get(relDir);
          if (cached) return cached;
          const parts = relDir.split('/').filter(Boolean);
          let curParent: string | null = null;
          let acc = '';
          for (const seg of parts) {
            acc = acc ? `${acc}/${seg}` : seg;
            const existingId = folderIdByRel.get(acc);
            if (existingId) {
              curParent = existingId;
            } else {
              const id = `dir_disk_${acc.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
              folderIdByRel.set(acc, id);
              diskNodes.push({
                id,
                name: seg,
                kind: 'folder',
                parentId: curParent,
                createdAt: now,
                updatedAt: now,
              });
              curParent = id;
            }
          }
          return curParent;
        };

        for (const entry of entries) {
          if (entry.path === '.mindforge' || entry.path.startsWith('.mindforge/')) continue;
          if (entry.isDir) {
            ensureFolderChain(entry.path);
          } else {
            const lastSlash = entry.path.lastIndexOf('/');
            const parentRel = lastSlash === -1 ? '' : entry.path.slice(0, lastSlash);
            const parentId = ensureFolderChain(parentRel);
            diskNodes.push({
              id: `file_disk_${entry.path.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
              name: entry.name,
              kind: 'file',
              parentId,
              language: inferLanguageFromName(entry.name),
              content: entry.content ?? '',
              createdAt: now,
              updatedAt: now,
            });
          }
        }

        const merged = [...baseConfigs, ...diskNodes];
        const nextBaselines: Record<string, string> = {};
        const byId = new Map<string, WorkspaceNode>();
        for (const n of merged) {
          byId.set(n.id, n);
          if (n.kind === 'file') nextBaselines[n.id] = n.content ?? '';
        }

        const pathToFile = new Map<string, WorkspaceNode>();
        for (const n of merged) {
          if (n.kind !== 'file') continue;
          const segs: string[] = [n.name];
          let p = n.parentId;
          let guard = 0;
          while (p && guard++ < 64) {
            const parent = byId.get(p);
            if (!parent) break;
            segs.push(parent.name);
            p = parent.parentId;
          }
          segs.reverse();
          pathToFile.set(segs.join('/'), n);
        }

        let restoredTabs: OpenTab[] = [];
        let restoredActiveId: string | null = null;
        let restoredSplitId: string | null = null;
        let restoredActiveCursor = 0;
        let restoredSplitCursor = 0;

        if (opts?.restoreSession !== false) {
          const session = loadWorkspaceSessionTabs(rootPath);
          if (session) {
            const seen = new Set<string>();
            for (const relPath of session.openTabPaths) {
              const target = pathToFile.get(relPath);
              if (target && !seen.has(target.id)) {
                seen.add(target.id);
                restoredTabs.push({ fileId: target.id, title: target.name, path: relPath, isDirty: false });
              }
            }
            for (const [relPath, offset] of Object.entries(session.cursors)) {
              const target = pathToFile.get(relPath);
              if (target) {
                const maxLen = (target.content ?? '').length;
                cursorByFileRef.current[target.id] = Math.max(0, Math.min(Math.round(offset), maxLen));
              }
            }
            if (session.activeTabPath) {
              const activeTarget = pathToFile.get(session.activeTabPath);
              if (activeTarget) {
                restoredActiveId = activeTarget.id;
                if (!seen.has(activeTarget.id)) {
                  restoredTabs.push({
                    fileId: activeTarget.id,
                    title: activeTarget.name,
                    path: session.activeTabPath,
                    isDirty: false,
                  });
                }
                restoredActiveCursor = cursorByFileRef.current[activeTarget.id] ?? 0;
              }
            }
            if (!restoredActiveId && restoredTabs.length > 0) {
              restoredActiveId = restoredTabs[0].fileId;
              restoredActiveCursor = cursorByFileRef.current[restoredActiveId] ?? 0;
            }
            if (session.splitTabPath) {
              const splitTarget = pathToFile.get(session.splitTabPath);
              if (splitTarget) {
                restoredSplitId = splitTarget.id;
                restoredSplitCursor = cursorByFileRef.current[splitTarget.id] ?? 0;
              }
            }
          }
        }

        hydratedRootRef.current = rootPath;
        setNodes(merged);
        setSavedBaselines(nextBaselines);
        setTabs(restoredTabs);
        setActiveFileId(restoredActiveId);
        setSplitFileId(restoredSplitId);
        setCursor(restoredActiveCursor);
        setSplitCursor(restoredSplitCursor);
        setWorkspaceRootPath(rootPath);
        saveWorkspaceRootPath(rootPath);
        setRecentProjects(loadRecentProjects());
        return merged;
      } finally {
        setIsWorkspaceLoading(false);
      }
    },
    [nodes]
  );

  // Re-hydrate real disk workspace on app launch (since disk files are no longer duplicated in app_config.json)
  const diskBootLoadedRef = useRef(false);
  useEffect(() => {
    if (diskBootLoadedRef.current || !workspaceRootPath) return;
    diskBootLoadedRef.current = true;
    const hasNonInternal = nodes.some(
      (n) => n.id !== 'dir_mindforge' && n.id !== 'file_init_lua' && n.parentId !== 'dir_mindforge'
    );
    if (!hasNonInternal) {
      void loadDiskWorkspaceFromRoot(workspaceRootPath, { restoreSession: true }).catch(() => {
        // Folder may have been moved/deleted; keep clean workspace
      });
    } else {
      hydratedRootRef.current = workspaceRootPath;
      setIsWorkspaceLoading(false);
    }
  }, [workspaceRootPath, nodes, loadDiskWorkspaceFromRoot]);

  // Lightweight per-workspace session persistence (tab paths + cursor offsets only, ZERO file contents)
  const saveSessionNow = useCallback(() => {
    if (!workspaceRootPath || isWorkspaceLoading || hydratedRootRef.current !== workspaceRootPath) return;
    const openTabPaths: string[] = [];
    const cursors: Record<string, number> = {};
    for (const t of tabs) {
      const rel = nodePathMap.get(t.fileId);
      if (!rel) continue;
      openTabPaths.push(rel);
      const savedOffset =
        t.fileId === activeFileId ? cursorRef.current : cursorByFileRef.current[t.fileId];
      if (typeof savedOffset === 'number' && Number.isFinite(savedOffset) && savedOffset > 0) {
        cursors[rel] = Math.round(savedOffset);
      }
    }
    const activeTabPath = activeFileId ? nodePathMap.get(activeFileId) ?? null : null;
    const splitTabPath = splitFileId ? nodePathMap.get(splitFileId) ?? null : null;
    saveWorkspaceSessionTabs(workspaceRootPath, {
      openTabPaths,
      activeTabPath,
      splitTabPath,
      cursors,
    });
  }, [workspaceRootPath, isWorkspaceLoading, tabs, activeFileId, splitFileId, nodePathMap]);

  useEffect(() => {
    if (!workspaceRootPath || isWorkspaceLoading || hydratedRootRef.current !== workspaceRootPath) return;
    const timer = window.setTimeout(saveSessionNow, 250);
    return () => window.clearTimeout(timer);
  }, [workspaceRootPath, isWorkspaceLoading, tabs, activeFileId, splitFileId, cursor, saveSessionNow]);

  useEffect(() => {
    const onUnload = () => saveSessionNow();
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [saveSessionNow]);

  // Native OS Drag-and-Drop (Tauri v2 Webview): drop a whole project folder onto MF IDE like VS Code!
  const loadDiskWorkspaceRef = useRef(loadDiskWorkspaceFromRoot);
  loadDiskWorkspaceRef.current = loadDiskWorkspaceFromRoot;
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | null = null;
    let cancelled = false;
    void (async () => {
      try {
        const { getCurrentWebview } = await import('@tauri-apps/api/webview');
        const { invoke } = await import('@tauri-apps/api/core');
        const stop = await getCurrentWebview().onDragDropEvent((event) => {
          const payload = event.payload;
          if (payload.type === 'enter' || payload.type === 'over') {
            setDraggingFiles(true);
            return;
          }
          if (payload.type === 'leave') {
            setDraggingFiles(false);
            return;
          }
          if (payload.type === 'drop') {
            setDraggingFiles(false);
            const droppedPaths = payload.paths ?? [];
            if (droppedPaths.length === 0) return;
            void (async () => {
              try {
                const first = await invoke<{
                  exists: boolean;
                  isDir: boolean;
                  path: string;
                  parentDir: string;
                  name: string;
                }>('inspect_fs_path', { targetPath: droppedPaths[0] });

                if (first.exists && first.isDir) {
                  showToast(`Opening ${first.name}…`);
                  await loadDiskWorkspaceRef.current(first.path);
                  showToast(`✓ Opened ${first.name}`);
                  return;
                }

                // Dropped one or more files: open their parent folder or read into workspace
                if (first.exists && first.parentDir && droppedPaths.length === 1) {
                  const loaded = await loadDiskWorkspaceRef.current(first.parentDir);
                  const targetNode = loaded.find((n) => n.kind === 'file' && n.name === first.name);
                  if (targetNode) {
                    setTabs([{ fileId: targetNode.id, title: targetNode.name, path: targetNode.name, isDirty: false }]);
                    setActiveFileId(targetNode.id);
                    setAppMode('normal');
                  }
                  showToast(`✓ Opened ${first.name}`);
                }
              } catch (err) {
                showToast(`✗ ${err instanceof Error ? err.message : 'Failed to open dropped item'}`);
              }
            })();
          }
        });
        if (cancelled) stop();
        else unlisten = stop;
      } catch {
        // Non-Tauri or webview drag-drop unavailable
      }
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [showToast]);

  // Create file or directory — supports nested paths like "src/services/api.ts" with strict zero-duplicate guarantee
  const createNodeByPath = useCallback(
    (
      kind: 'file' | 'folder',
      parentId: string | null,
      rawName: string,
      initialContent?: string,
      overrideRootPath?: string | null,
      overrideNodes?: WorkspaceNode[]
    ) => {
      const effectiveRoot = overrideRootPath !== undefined ? overrideRootPath : workspaceRootPath;
      const isInternalConfig = rawName.trim().startsWith('.mindforge/');

      // If no project folder is linked on disk yet, open the native OS folder picker directly (like VS Code)
      if (!effectiveRoot && !isInternalConfig) {
        void fsPickFolder().then(async (picked) => {
          if (!picked) return;
          try {
            const loadedNodes = await loadDiskWorkspaceFromRoot(picked);
            showToast(`Opened folder: ${picked}`);
            createNodeByPath(kind, parentId, rawName, initialContent, picked, loadedNodes);
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Failed to open project folder');
          }
        });
        return;
      }

      const segments = rawName
        .split('/')
        .map((s) => sanitizeNodeName(s))
        .filter(Boolean);
      if (segments.length === 0) {
        showToast('Enter a valid file or folder name');
        return;
      }

      const now = new Date().toISOString();
      let currentParent = parentId;
      let createdAnyFolder = false;
      const working = [...(overrideNodes ?? nodes)];

      const folderSegments = kind === 'folder' ? segments : segments.slice(0, -1);
      for (const seg of folderSegments) {
        const existing = working.find(
          (n) => n.parentId === currentParent && n.name.toLowerCase() === seg.toLowerCase()
        );
        if (existing) {
          if (existing.kind !== 'folder') {
            showToast(`Cannot create folder "${seg}" — a file with that name already exists`);
            return;
          }
          currentParent = existing.id;
        } else {
          const folderNode: WorkspaceNode = {
            id: `dir_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: seg,
            kind: 'folder',
            parentId: currentParent,
            createdAt: now,
            updatedAt: now,
          };
          working.push(folderNode);
          createdAnyFolder = true;
          currentParent = folderNode.id;
        }
      }

      if (kind === 'folder') {
        if (!createdAnyFolder) {
          showToast(`Folder "${segments.join('/')}" already exists`);
          setEditorFocusSignal((s) => s + 1);
          return;
        }
        setNodes(working);
        if (effectiveRoot && currentParent) {
          const relFolder = buildNodePath(currentParent, working);
          void fsCreateDir(joinDiskPath(effectiveRoot, relFolder));
        }
        showToast(`Created directory "${segments.join('/')}"`);
        setEditorFocusSignal((s) => s + 1);
        return;
      }

      const fileName = segments[segments.length - 1];
      const existingSibling = working.find(
        (n) => n.parentId === currentParent && n.name.toLowerCase() === fileName.toLowerCase()
      );
      if (existingSibling) {
        if (existingSibling.kind === 'file') {
          const existingPath = buildNodePath(existingSibling.id, working);
          setTabs((prev) =>
            prev.some((t) => t.fileId === existingSibling.id)
              ? prev
              : [...prev, { fileId: existingSibling.id, title: existingSibling.name, path: existingPath, isDirty: false }]
          );
          setActiveFileId(existingSibling.id);
          setAppMode('normal');
          showToast(`Already exists — opened ${existingPath}`);
        } else {
          showToast(`A folder named "${fileName}" already exists here`);
        }
        return;
      }

      const lang = inferLanguageFromName(fileName);
      const starter =
        initialContent ??
        (lang === 'markdown'
          ? `# ${fileName.replace(/\.md$/i, '')}\n\n`
          : lang === 'python'
          ? `# ${fileName} — Linked to [[docs/Architecture]]\n\ndef main() -> None:\n    pass\n`
          : lang === 'sql'
          ? `-- ${fileName} (${settings.sqlDialect.toUpperCase()}) — Linked to [[docs/Architecture]]\n\nSELECT * FROM users LIMIT 10;\n`
          : lang === 'typescript' || lang === 'javascript'
          ? `// ${fileName} — Reference: [[docs/Architecture]]\n\nexport function init() {\n  return true;\n}\n`
          : lang === 'css'
          ? `/* ${fileName} — Tokens from [[.mindforge/init.lua]] */\n\n`
          : lang === 'lua'
          ? `-- ${fileName}\n`
          : '');

      const fileNode: WorkspaceNode = {
        id: `file_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: fileName,
        kind: 'file',
        parentId: currentParent,
        language: lang,
        content: starter,
        createdAt: now,
        updatedAt: now,
      };
      const nextNodes = [...working, fileNode];
      const fullPath = buildNodePath(fileNode.id, nextNodes);
      if (activeFileId) {
        cursorByFileRef.current[activeFileId] = cursor;
      }
      setNodes(nextNodes);
      if (effectiveRoot && !fullPath.startsWith('.mindforge/')) {
        void fsWriteTextFile(joinDiskPath(effectiveRoot, fullPath), starter);
      }
      setTabs((prev) =>
        prev.some((t) => t.fileId === fileNode.id)
          ? prev
          : [...prev, { fileId: fileNode.id, title: fileName, path: fullPath, isDirty: false }]
      );
      setActiveFileId(fileNode.id);
      setAppMode('normal');
      cursorByFileRef.current[fileNode.id] = starter.length;
      setCursor(starter.length);
      setVim((v) => ({ ...createInitialVimState(), subMode: 'insert', register: v.register }));
      bumpActivity({ notesCreated: 1 });
      showToast(
        effectiveRoot && !fullPath.startsWith('.mindforge/')
          ? `Created ${joinDiskPath(effectiveRoot, fullPath)}`
          : `Created ${fullPath}`
      );
      setEditorFocusSignal((s) => s + 1);
    },
    [nodes, workspaceRootPath, settings.sqlDialect, activeFileId, cursor, bumpActivity, showToast]
  );

  const openWikilink = useCallback(
    (target: string) => {
      const resolved = resolveFileWikilink(target, files);
      if (resolved) {
        openFileById(resolved.id);
      } else {
        const hasExt = /\.[a-z0-9]+$/i.test(target);
        const targetPath = hasExt ? target : target.includes('/') ? `${target}.md` : `docs/${target}.md`;
        createNodeByPath('file', null, targetPath);
      }
    },
    [files, openFileById, createNodeByPath]
  );

  const handleOpenDiskFile = useCallback(
    (_absPath: string, relPath: string, content: string, line1Based: number, col1Based: number) => {
      const normalizedRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
      const targetLines = content.split('\n');
      const lineIdx = Math.max(0, Math.min(line1Based - 1, targetLines.length - 1));
      let offset = 0;
      for (let i = 0; i < lineIdx; i++) offset += (targetLines[i]?.length ?? 0) + 1;
      offset += Math.max(0, col1Based - 1);
      const clampedOffset = Math.min(offset, content.length);

      const existing = files.find(
        (f) => f.path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase() === normalizedRel.toLowerCase()
      );
      if (existing) {
        if (activeFileId) cursorByFileRef.current[activeFileId] = cursor;
        navHistoryRef.current.push({ fileId: activeFileId ?? existing.id, offset: cursor });
        cursorByFileRef.current[existing.id] = clampedOffset;
        openFileById(existing.id);
        setCursor(clampedOffset);
        setEditorFocusSignal((s) => s + 1);
        return;
      }

      const parts = normalizedRel.split('/').filter(Boolean);
      if (parts.length === 0) return;
      const now = new Date().toISOString();
      const working = [...latestNodesRef.current];
      let parentId: string | null = null;
      for (let i = 0; i < parts.length - 1; i++) {
        const seg = parts[i];
        const foundDir = working.find(
          (n) => n.kind === 'folder' && n.parentId === parentId && n.name.toLowerCase() === seg.toLowerCase()
        );
        if (foundDir) {
          parentId = foundDir.id;
        } else {
          const folderNode: WorkspaceNode = {
            id: `dir_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: seg,
            kind: 'folder',
            parentId,
            createdAt: now,
            updatedAt: now,
          };
          working.push(folderNode);
          parentId = folderNode.id;
        }
      }
      const fileName = parts[parts.length - 1];
      const fileNode: WorkspaceNode = {
        id: `file_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: fileName,
        kind: 'file',
        parentId,
        language: inferLanguageFromName(fileName),
        content,
        createdAt: now,
        updatedAt: now,
      };
      working.push(fileNode);
      if (activeFileId) {
        cursorByFileRef.current[activeFileId] = cursor;
        navHistoryRef.current.push({ fileId: activeFileId, offset: cursor });
      }
      setNodes(working);
      setSavedBaselines((prev) => ({ ...prev, [fileNode.id]: content }));
      setTabs((prev) =>
        prev.some((t) => t.fileId === fileNode.id)
          ? prev
          : [...prev, { fileId: fileNode.id, title: fileName, path: normalizedRel, isDirty: false }]
      );
      setActiveFileId(fileNode.id);
      setAppMode('normal');
      cursorByFileRef.current[fileNode.id] = clampedOffset;
      setCursor(clampedOffset);
      setEditorFocusSignal((s) => s + 1);
      showToast(`Opened ${normalizedRel}:${line1Based}`);
    },
    [files, activeFileId, cursor, openFileById, showToast]
  );

  const {
    closeTab,
    closeOtherTabs,
    closeTabsToRight,
    closeSavedTabs,
    closeAllTabs,
    reopenClosedTab,
    reorderTabs,
    openInSplitPane,
    toggleSplitEditor,
    swapSplitPanes,
    startSplitResize,
  } = useWorkspaceTabs({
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
    openFileById,
    showToast,
  });

  const recordFileSnapshot = useCallback((fileId: string, content: string, label: string) => {
    setFileHistory((prev) => appendFileSnapshot(prev, fileId, content, label));
  }, []);

  const {
    breakpointsByFile,
    debugSession,
    setDebugSession,
    toggleBreakpoint,
    clearBreakpointsForFile,
    startPythonDebug,
    debugContinue,
    debugStepInto,
    debugStepOver,
    debugStepOut,
    debugStepBack,
    debugJumpToLine,
  } = usePythonDebugger({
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
    openFileById,
    showToast,
  });

  const copyPathToClipboard = useCallback(
    (path: string) => {
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(path);
      }
      showToast(`Copied path: ${path}`);
    },
    [showToast]
  );

  const {
    handleRenameNode,
    handleDeleteNodes,
    handleMoveNodes,
    handleReplaceInFiles,
    handleDuplicateNodes,
    handleResizeSidebar,
    handleCreateSidebarNode,
    handleOpenExcludeSettings,
  } = useNodeOperations({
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
    updateSettings,
    createNodeByPath,
    showToast,
  });

  const handleChangeFileContent = useCallback(
    (targetFileId: string, nextContent: string, nextCursor?: number, pane: 'primary' | 'split' = 'primary') => {
      const targetNode = latestNodesRef.current.find((n) => n.id === targetFileId && n.kind === 'file');
      // Data-loss safety net: if a non-empty file is ever cleared to empty, ALWAYS preserve the
      // previous contents in BOTH the per-file Vim undoStack AND Alt+J/K Code History so `u` restores it!
      const prevContent = targetNode?.content ?? '';
      if (prevContent.trim().length > 0 && nextContent === '') {
        const savedVim = vimByFileRef.current[targetFileId] ?? createInitialVimState();
        const prevSnap = { text: prevContent, cursor: Math.min(cursorRef.current, prevContent.length) };
        const lastUndo = savedVim.undoStack[savedVim.undoStack.length - 1];
        if (!lastUndo || lastUndo.text !== prevContent) {
          vimByFileRef.current[targetFileId] = {
            ...savedVim,
            undoStack: [...savedVim.undoStack.slice(-79), prevSnap],
          };
        }
        setFileHistory((prevHist) => appendFileSnapshot(prevHist, targetFileId, prevContent, 'Before clear'));
      }
      const nowIso = new Date().toISOString();
      setNodes((prev) =>
        prev.map((n) => (n.id === targetFileId ? { ...n, content: nextContent, updatedAt: nowIso } : n))
      );
      if (nextCursor !== undefined) {
        if (pane === 'split') setSplitCursor(nextCursor);
        else setCursor(nextCursor);
      }
    },
    [setFileHistory]
  );

  const handleChangeContent = useCallback(
    (nextContent: string, nextCursor?: number) => {
      if (!activeFileId) return;
      handleChangeFileContent(activeFileId, nextContent, nextCursor, 'primary');
    },
    [activeFileId, handleChangeFileContent]
  );

  const toggleCheckboxAtLine = useCallback(
    (lineIndex: number) => {
      if (!activeFile) return;
      const lines = activeFile.content.split('\n');
      const line = lines[lineIndex];
      if (line === undefined) return;
      if (/^(\s*[-*+]\s+)\[ \]/.test(line)) lines[lineIndex] = line.replace(/^(\s*[-*+]\s+)\[ \]/, '$1[x]');
      else if (/^(\s*[-*+]\s+)\[[xX]\]/.test(line)) lines[lineIndex] = line.replace(/^(\s*[-*+]\s+)\[[xX]\]/, '$1[ ]');
      else return;
      handleChangeContent(lines.join('\n'));
    },
    [activeFile, handleChangeContent]
  );

  const [testResultsById, setTestResultsById] = useState<Record<string, TestRunResult>>({});
  const executeCommandRef = useRef<(raw: string) => void>(() => {});
  const {
    terminalOpen,
    setTerminalOpen,
    terminalTab,
    setTerminalTab,
    terminalEntries,
    setTerminalEntries,
    sqlResultSets,
    setSqlResultSets,
    isRunningPython,
    terminalCwd,
    terminalProfile,
    activePythonEnv,
    setActivePythonEnv,
    appendTerminalEntry,
    handleStopPython,
    runPythonFileAsync,
    runQuickSql,
    runActiveCodeFile,
    handleTerminalCommand,
  } = useTerminalRunner({
    files,
    activeFile,
    activeDatabase,
    sqlDialect: settings.sqlDialect ?? 'postgresql',
    sqlAutoLimit: settings.sqlAutoLimit,
    workspaceRootPath,
    applyLuaConfig,
    setTestResultsById,
    executeCommandRef,
    showToast,
  });

  const handleJumpToFileLine = useCallback(
    (targetPathOrName: string, line1Based: number) => {
      const norm = targetPathOrName.replace(/^\.?\//, '').toLowerCase();
      const found =
        files.find((f) => f.path.toLowerCase() === norm) ??
        files.find((f) => f.path.toLowerCase().endsWith(`/${norm}`)) ??
        files.find((f) => f.name.toLowerCase() === norm);
      if (!found) {
        showToast(`File not found: ${targetPathOrName}`);
        return;
      }
      const linesArr = found.content.split('\n');
      const clampedLine = Math.max(0, Math.min(line1Based - 1, linesArr.length - 1));
      let offset = 0;
      for (let i = 0; i < clampedLine; i++) {
        offset += linesArr[i].length + 1;
      }
      openFileById(found.id, offset);
      showToast(`Jumped to ${found.path}:${clampedLine + 1}`);
    },
    [files, openFileById, showToast]
  );

  const runWebScan = useCallback(
    async (url: string, opts: { full: boolean; probeForms: boolean; note: string }) => {
      setAppMode('scan_report');
      setScanning(true);
      setScanError(null);
      try {
        const data = await postWebScan(url, opts);
        setActiveScan(data);
        setScans((prev) => [data, ...prev.slice(0, 49)]);
        showToast(`Scan complete: ${data.findings.length} finding(s)`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Scan failed';
        setScanError(msg);
        showToast(msg);
      } finally {
        setScanning(false);
      }
    },
    [showToast]
  );

  const exportActiveFile = useCallback(() => {
    if (!activeFile) return;
    downloadTextFile(activeFile.name, activeFile.content);
    showToast(`Exported ${activeFile.name}`);
  }, [activeFile, showToast]);

  const exportVaultJson = useCallback(() => {
    downloadWorkspaceBackup(nodes, scans, settings);
    showToast('Downloaded IDE workspace backup');
  }, [nodes, scans, settings, showToast]);

  const importFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const payloads = await readImportedFilePayloads(fileList);
      if (payloads.length === 0) return;
      const now = new Date().toISOString();

      let firstOpened: { id: string; name: string } | null = null;
      let addedCount = 0;
      let updatedCount = 0;

      setNodes((prev) => {
        const working = [...prev];
        for (const p of payloads) {
          const existingIdx = working.findIndex(
            (n) => n.parentId === null && n.kind === 'file' && n.name.toLowerCase() === p.name.toLowerCase()
          );
          if (existingIdx !== -1) {
            const existing = working[existingIdx];
            working[existingIdx] = { ...existing, content: p.content, updatedAt: now };
            if (!firstOpened) firstOpened = { id: existing.id, name: existing.name };
            updatedCount++;
          } else {
            const id = `file_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            working.push({
              id,
              name: p.name,
              kind: 'file',
              parentId: null,
              language: inferLanguageFromName(p.name),
              content: p.content,
              createdAt: now,
              updatedAt: now,
            });
            if (!firstOpened) firstOpened = { id, name: p.name };
            addedCount++;
          }
        }
        return working;
      });

      if (firstOpened) {
        const target = firstOpened as { id: string; name: string };
        setTabs((prev) =>
          prev.some((t) => t.fileId === target.id)
            ? prev
            : [...prev, { fileId: target.id, title: target.name, path: target.name, isDirty: false }]
        );
        setActiveFileId(target.id);
        setAppMode('normal');
      }
      const parts: string[] = [];
      if (addedCount > 0) parts.push(`Imported ${addedCount}`);
      if (updatedCount > 0) parts.push(`Updated ${updatedCount} existing`);
      showToast(parts.join(' · ') || 'Files imported');
    },
    [showToast]
  );

  // Colon command dispatcher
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
    setUpdateWizardOpen,
    setPythonEnvPickerOpen,
    setSidebarView,
    setSplitFileId,
    setRightPaneTab,
    setRightPaneOpen,
    setTerminalOpen,
    setSettingsInitialSection,
    setVim,
    loadDiskWorkspaceFromRoot,
    applyLuaConfig,
    syncLuaBoolOption,
    closeTab,
    createNodeByPath,
    handleRenameNode,
    handleAdjustZoom,
    handleChangeContent,
    runActiveCodeFile,
    startPythonDebug,
    openFileById,
    exportActiveFile,
    exportVaultJson,
    updateSettings,
    runWebScan,
    showToast,
  });
  executeCommandRef.current = executeCommand;

  // Sync native Tauri desktop window title with active file
  useEffect(() => {
    if (!isTauriRuntime()) return;
    void tauriSetWindowTitle(activeFile ? `${activeFile.path} — MF IDE` : 'MF IDE');
  }, [activeFile]);

  const handleOpenInitLua = useCallback(() => {
    if (initLuaFile) openFileById(initLuaFile.id);
    else executeCommand(':lua');
  }, [initLuaFile, openFileById, executeCommand]);

  const {
    gitState,
    setGitState,
    gitBusy,
    gitFeedback,
    clearGitFeedback,
    gitStatuses,
    handleStagePath,
    handleUnstagePath,
    handleStageAll,
    handleUnstageAll,
    handleCreateRepo,
    handleSetGitRemote,
    handlePushGit,
    handlePullGit,
    handleFetchGit,
    handleCommitGit,
    handleStashGit,
    handlePopStash,
    handleDropStash,
    handleRevertGitFile,
    handleApplyHunkRevert,
    handleCreateBranch,
    handleSwitchBranch,
    handleMergeBranch,
    handleResolveConflict,
    handleAbortMerge,
    handleDeleteBranch,
  } = useGitWorkflow({
    initialFiles: files,
    nodes,
    files,
    visibleFiles,
    workspaceRootPath,
    createNodeByPath,
    handleChangeFileContent,
    setDeleteTargets,
    setTerminalOpen,
    appendTerminalEntry,
    showToast,
  });

  // Sync native desktop maximize state for custom global title bar
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let alive = true;
    const syncMax = async () => {
      const m = await tauriIsMaximized();
      if (alive) setIsWindowMaximized(m);
    };
    void syncMax();
    window.addEventListener('resize', syncMax);
    return () => {
      alive = false;
      window.removeEventListener('resize', syncMax);
    };
  }, []);

  const handleToggleMaximizeWindow = useCallback(async () => {
    if (isTauriRuntime()) {
      const next = await tauriToggleMaximizeWindow();
      setIsWindowMaximized(next);
      return;
    }
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
      setIsWindowMaximized(false);
    } else {
      await document.documentElement.requestFullscreen?.().catch(() => {});
      setIsWindowMaximized(true);
    }
  }, []);

  // Git workflow handlers live in useGitWorkflow above

  // One-click Streaming Mentor helper (opens RightInspector -> Mentor AI and streams explanation)
  const triggerMentorPrompt = useCallback((promptText: string) => {
    setSplitFileId(null);
    setRightPaneTab('ai');
    setRightPaneOpen(true);
    setExternalMentorPrompt({ id: Date.now() + Math.random(), prompt: promptText });
  }, []);

  const {
    handleJumpToSymbolLocation,
    handleGoToDefinition,
    handleFindReferences,
    handleNavigateBack,
  } = useSymbolNavigation({
    activeFile,
    activeFileId,
    cursor,
    files,
    excludePatterns: settings.excludePatterns,
    navHistoryRef,
    setReferencesPeek,
    openFileById,
    showToast,
  });

  const {
    isRunningTests,
    discoveredTests,
    testsFailedCount,
    runSingleTest,
    handleRunAllTests,
    handleRunFileTests,
    handleCreateSampleTestFile,
    activeFileGutterTests,
    splitFileGutterTests,
  } = useTestRunner({
    visibleFiles,
    files,
    activeFile,
    splitFile,
    activeDatabase,
    testResultsById,
    setTestResultsById,
    createNodeByPath,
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

  const cycleSqlDialect = useCallback(() => {
    const order: SqlDialect[] = ['postgresql', 'mariadb', 'mysql', 'sqlite'];
    const idx = order.indexOf(settings.sqlDialect ?? 'postgresql');
    const next = order[(idx + 1) % order.length];
    updateSettings({ sqlDialect: next });
    showToast(`SQL Dialect: ${next.toUpperCase()}`);
  }, [settings.sqlDialect, updateSettings, showToast]);

  useIdeKeybindings({
    nodes,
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
    debugSession,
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
    setTerminalOpen,
    setRenameTarget,
    setCommandDockOpen,
    applyLuaConfig,
    updateSettings,
    handleAdjustZoom,
    closeTab,
    reopenClosedTab,
    openFileById,
    executeCommand,
    runActiveCodeFile,
    runQuickSql,
    cursor,
    toggleSplitEditor,
    recordFileSnapshot,
    startPythonDebug,
    debugContinue,
    debugStepOver,
    debugStepInto,
    debugStepOut,
    handleGoToDefinition,
    handleFindReferences,
    handleNavigateBack,
    showToast,
  });

  useEffect(() => {
    soundEngine.prime(settings.soundProfile);
  }, [settings.soundProfile]);

  const { row, col } = useMemo(
    () => (activeFile ? getRowCol(activeFile.content, cursor) : { row: 1, col: 1 }),
    [activeFile, cursor]
  );
  const wordCount = useMemo(() => (activeFile ? countWords(activeFile.content) : 0), [activeFile]);
  const charCount = activeFile ? activeFile.content.length : 0;

  return (
    <AppWorkbenchLayout
      zenMode={settings.zenMode}
      terminalOpen={terminalOpen}
      fontFamily={settings.fontFamily}
      palette={palette}
      workspaceRootPath={workspaceRootPath}
      onExitZenMode={() => updateSettings({ zenMode: false })}
      onSetDraggingFiles={setDraggingFiles}
      onImportFiles={importFiles}
      onLoadDiskRoot={loadDiskWorkspaceFromRoot}
      showToast={showToast}
      titleBarProps={{
        settings,
        palette,
        appMode,
        tabs,
        files,
        activeFileId,
        splitFile,
        savedBaselines,
        closedTabsCount: closedTabsHistory.length,
        rightPaneOpen,
        rightPaneTab,
        terminalOpen,
        studioMenuOpen,
        isWindowMaximized,
        getShortcutLabel,
        setAppMode,
        updateSettings,
        setPaletteModal,
        setDebugSession: () => setDebugSession(null),
        setRightPaneTab,
        setRightPaneOpen,
        setTerminalOpen,
        setStudioMenuOpen,
        setSettingsInitialSection,
        setDocsInitialPageId,
        setUpdateWizardOpen,
        setCreateRequest,
        openFileById,
        closeTab,
        closeOtherTabs,
        closeTabsToRight,
        closeSavedTabs,
        closeAllTabs,
        reopenClosedTab,
        reorderTabs,
        openInSplitPane,
        toggleSplitEditor,
        copyPathToClipboard,
        handleOpenInitLua,
        handleToggleMaximizeWindow,
        activePlugins,
        onInstallPlugin: handleInstallPluginById,
        onExecuteCommand: executeCommand,
        showToast,
      }}
      explorerProps={{
        open: settings.sidebarOpen && !settings.zenMode && appMode !== 'settings',
        width: settings.sidebarWidth,
        view: sidebarView,
        nodes: deferredNodes,
        files: deferredFiles,
        excludePatterns: settings.excludePatterns,
        activeFileId,
        palette,
        fontFamily: settings.fontFamily,
        fontSize: settings.sidebarFontSize ?? 12,
        onResizeWidth: handleResizeSidebar,
        onChangeView: setSidebarView,
        onSelectFile: openFileById,
        onCreateNode: handleCreateSidebarNode,
        onInlineRename: handleRenameNode,
        onRequestDeleteNodes: setDeleteTargets,
        onMoveNodes: handleMoveNodes,
        onDuplicateNodes: handleDuplicateNodes,
        onReplaceInFiles: handleReplaceInFiles,
        gitChangedCount: gitStatuses.length,
        testsFailedCount,
        onOpenInitLua: handleOpenInitLua,
        onOpenExcludeSettings: handleOpenExcludeSettings,
        onToggleExcludePath: (relPath, isCurrentlyExcluded) => {
          const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
          const current = settings.excludePatterns ?? [];
          if (isCurrentlyExcluded) {
            const next = current.filter(
              (p) =>
                p.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '').toLowerCase() !==
                norm.toLowerCase()
            );
            // If removed pattern didn't match verbatim (e.g. matched a parent glob), notify clearly
            if (next.length === current.length) {
              showToast(`"${norm}" is hidden by a broader exclusion pattern — manage in Settings → Exclusions`);
              return;
            }
            updateSettings({ excludePatterns: next });
            showToast(`Visible again in Search & AI: ${norm}`);
          } else {
            const next = current.some((p) => p.toLowerCase() === norm.toLowerCase())
              ? current
              : [...current, norm];
            updateSettings({ excludePatterns: next });
            showToast(`Hidden from Search & AI: ${norm}`);
          }
        },
        onRefreshFromDisk: () => {
          if (!workspaceRootPath) return;
          void loadDiskWorkspaceFromRoot(workspaceRootPath)
            .then((loaded) => showToast(`Refreshed ${loaded.length - 3} items from ${workspaceRootPath}`))
            .catch((err) => showToast(err instanceof Error ? err.message : 'Refresh failed'));
        },
        onOpenTerminal: () => setTerminalOpen(true),
        isWorkspaceLoading,
        onStatusToast: showToast,
      }}
      dbPanelProps={{
        connections: settings.databaseConnections ?? [],
        activeDatabaseId: settings.activeDatabaseId,
        sqlDialect: settings.sqlDialect ?? 'postgresql',
        palette,
        onSelectActiveDatabase: (conn) => updateSettings({ activeDatabaseId: conn.id, sqlDialect: conn.dialect }),
        onUpdateConnection: (id, patch) =>
          updateSettings({
            databaseConnections: (settings.databaseConnections ?? []).map((c) => (c.id === id ? { ...c, ...patch } : c)),
          }),
        onRunQuery: (sql, label) => void runQuickSql(sql, label),
        onCreateSqlEditor: (fileName, content) => {
          createNodeByPath('file', null, fileName, content);
          setAppMode('normal');
        },
        onOpenSchemaDiagram: (conn) => {
          setSchemaDiagramConn(conn);
          setAppMode('schema');
        },
        onOpenDatabaseSettings: () => {
          setSettingsInitialSection('databases');
          setAppMode('settings');
        },
        onStatusToast: showToast,
      }}
      gitPanelProps={{
        files: visibleFiles,
        gitState,
        palette,
        fontFamily: settings.fontFamily,
        isNativeDesktop: isTauriRuntime(),
        gitBusy,
        gitFeedback,
        onClearFeedback: clearGitFeedback,
        onCreateRepo: handleCreateRepo,
        onSetRemote: handleSetGitRemote,
        onPush: handlePushGit,
        onPull: handlePullGit,
        onFetch: handleFetchGit,
        onStagePath: handleStagePath,
        onUnstagePath: handleUnstagePath,
        onStageAll: handleStageAll,
        onUnstageAll: handleUnstageAll,
        onCommit: handleCommitGit,
        onStash: handleStashGit,
        onPopStash: handlePopStash,
        onDropStash: handleDropStash,
        onRevertFile: handleRevertGitFile,
        onApplyHunkRevert: handleApplyHunkRevert,
        onCreateBranch: handleCreateBranch,
        onSwitchBranch: handleSwitchBranch,
        onMergeBranch: handleMergeBranch,
        onResolveConflict: handleResolveConflict,
        onAbortMerge: handleAbortMerge,
        onDeleteBranch: handleDeleteBranch,
        onOpenFileById: openFileById,
        onToast: showToast,
      }}
      testsPanelProps={{
        tests: discoveredTests,
        resultsById: testResultsById,
        isRunningAll: isRunningTests,
        palette,
        onRunAll: handleRunAllTests,
        onRunFileTests: handleRunFileTests,
        onRunSingleTest: (id) => void runSingleTest(id),
        onJumpToTest: (fileId, line) => {
          const target = files.find((f) => f.id === fileId);
          if (target) handleJumpToFileLine(target.path, line);
        },
        onAskMentorAboutTestFailure: (test, errText) =>
          triggerMentorPrompt(
            `My test \`${test.name}\` in \`${test.filePath}\` (line ${test.line}) failed with this error:\n\n\`\`\`\n${errText}\n\`\`\`\n\nExplain the root cause and guide me step-by-step on how to fix it myself without writing the full code for me.`
          ),
        onCreateSampleTestFile: handleCreateSampleTestFile,
      }}
      studioSurfaceProps={{
        appMode,
        schemaDiagramConn: schemaDiagramConn ?? activeDatabase,
        onClearSchemaDiagram: () => setSchemaDiagramConn(null),
        runQuickSql,
        settings,
        palette,
        nodes,
        files,
        activeFileId,
        initLuaFile,
        customKeymaps,
        activity,
        scans,
        activeScan,
        scanning,
        scanError,
        appDataIndex,
        settingsInitialSection,
        docsInitialPageId,
        setNodes,
        setTabs,
        setActiveFileId,
        setScans,
        setActiveScan,
        setAppDataIndex,
        setAppMode,
        setSettingsInitialSection,
        setDocsInitialPageId,
        setUpdateWizardOpen,
        updateSettings,
        syncSettingsToLua,
        importInitLuaSource,
        createNodeByPath,
        exportVaultJson,
        importFiles,
        handleInstallPlugin,
        handleUninstallPlugin,
        handleTogglePluginEnabled,
        openFileById,
        executeCommand,
        runWebScan,
        showToast,
      }}
      tabBarNode={
        appMode === 'normal' ? (
          <EditorTabBar
            tabs={tabs}
            files={files}
            activeFileId={activeFileId}
            appMode={appMode}
            showTabs={settings.showTabs}
            savedBaselines={savedBaselines}
            closedTabsCount={closedTabsHistory.length}
            palette={palette}
            fontFamily={settings.fontFamily}
            newFileShortcut={getShortcutLabel('newFile') ?? 'Ctrl+N'}
            onSelectTab={openFileById}
            onCloseTab={closeTab}
            onCloseOtherTabs={closeOtherTabs}
            onCloseTabsToRight={closeTabsToRight}
            onCloseSavedTabs={closeSavedTabs}
            onCloseAllTabs={closeAllTabs}
            onReopenClosedTab={reopenClosedTab}
            onReorderTabs={reorderTabs}
            onSplitTab={openInSplitPane}
            splitOpen={Boolean(splitFile)}
            onToggleSplit={toggleSplitEditor}
            onCloseAppMode={() => setAppMode('normal')}
            onNewFile={() => setCreateRequest({ kind: 'file', parentId: null, parentPath: '' })}
            onCopyPath={copyPathToClipboard}
          />
        ) : null
      }
      editorPaneProps={{
        activeFile,
        splitFile,
        files,
        visibleFiles,
        workspaceRootPath,
        isWorkspaceLoading,
        settings,
        activePlugins,
        palette,
        activePane,
        setActivePane,
        splitContainerRef,
        splitRatio,
        startSplitResize,
        swapSplitPanes,
        setSplitFileId,
        cursor,
        setCursor,
        setScrollPct,
        splitCursor,
        setSplitCursor,
        vim,
        setVim,
        splitVim,
        setSplitVim,
        customKeymaps,
        luaDiagnostics,
        savedBaselines,
        breakpointsByFile,
        debugSession,
        fileHistory,
        editorFocusSignal,
        splitFocusSignal,
        referencesPeek,
        activeFileGutterTests,
        splitFileGutterTests,
        activeDatabase,
        handleChangeContent,
        handleChangeFileContent,
        openWikilink,
        openFileById,
        openInSplitPane,
        setCommandDockOpen,
        executeCommand,
        applyLuaConfig,
        runActiveCodeFile,
        runPythonFileAsync,
        runQuickSql,
        startPythonDebug,
        updateSettings,
        handleAdjustZoom,
        recordKeystroke,
        toggleBreakpoint,
        recordFileSnapshot,
        handleGoToDefinition,
        handleFindReferences,
        triggerMentorPrompt,
        setReferencesPeek,
        handleJumpToSymbolLocation,
        onOpenDiskFile: handleOpenDiskFile,
        runSingleTest,
        createNodeByPath,
        setSettingsInitialSection,
        setAppMode,
        showToast,
        recentProjects,
        onOpenFolder: () => {
          void fsPickFolder().then((picked) => {
            if (!picked) return;
            void loadDiskWorkspaceFromRoot(picked, { restoreSession: true })
              .then((loaded) => showToast(`Opened ${loaded.length} items`))
              .catch((err) => showToast(err instanceof Error ? err.message : 'Failed to open folder'));
          });
        },
        onOpenRecentProject: (rootPath: string) => {
          void loadDiskWorkspaceFromRoot(rootPath, { restoreSession: true })
            .then((loaded) => showToast(`Opened ${loaded.length} items`))
            .catch((err) => showToast(err instanceof Error ? err.message : 'Project folder not found'));
        },
        onRemoveRecentProject: (rootPath: string) => {
          setRecentProjects(removeRecentProject(rootPath));
        },
      }}
      terminalProps={{
        entries: terminalEntries,
        activeTab: terminalTab,
        onTabChange: setTerminalTab,
        sqlResultSets,
        activeDatabase,
        sqlDialect: settings.sqlDialect ?? 'postgresql',
        isRunningPython,
        onStopPython: handleStopPython,
        terminalCwd: workspaceRootPath || terminalCwd,
        terminalProfile,
        activePythonEnvName: activePythonEnv?.name ?? null,
        onExecuteCommand: (cmd) => void handleTerminalCommand(cmd),
        onRunQuickSql: (sql) => runQuickSql(sql, 'schema-preview.sql'),
        onJumpToFileLine: handleJumpToFileLine,
        onOpenWorkspacePath: async (absPath) => {
          const loaded = await loadDiskWorkspaceFromRoot(absPath);
          showToast(`Opened ${Math.max(0, loaded.length - 3)} items from ${absPath}`);
        },
        onAskMentorAboutError: (errorText) =>
          triggerMentorPrompt(
            `I hit this error in the console${activeFile ? ` while working on \`${activeFile.path}\`` : ''}:\n\n\`\`\`\n${errorText}\n\`\`\`\n\nExplain the root cause and guide me step-by-step on how to debug and fix it myself without writing the full code for me.`
          ),
        onClear: () => setTerminalEntries([]),
        onClose: () => setTerminalOpen(false),
        files,
        palette,
        fontFamily: settings.fontFamily,
        fontSize: settings.fontSize,
        onToast: showToast,
      }}
      debugPaneProps={
        debugSession
          ? (() => {
              const debugFile = files.find((f) => f.id === debugSession.fileId);
              return {
                fileName: debugFile?.name ?? 'script.py',
                trace: debugSession.trace,
                stepIndex: debugSession.stepIndex,
                breakpoints: breakpointsByFile[debugSession.fileId] ?? [],
                palette,
                fontFamily: settings.fontFamily,
                onContinue: debugContinue,
                onStepOver: debugStepOver,
                onStepInto: debugStepInto,
                onStepOut: debugStepOut,
                onStepBack: debugStepBack,
                onRestart: () => startPythonDebug(debugFile ?? activeFile),
                onStop: () => setDebugSession(null),
                onJumpToLine: debugJumpToLine,
                onToggleBreakpoint: (ln: number) => toggleBreakpoint(debugSession.fileId, ln),
                onClearBreakpoints: () => clearBreakpointsForFile(debugSession.fileId),
              };
            })()
          : null
      }
      rightInspectorProps={
        rightPaneOpen && !debugSession
          ? {
              open: true,
              activeTab: rightPaneTab,
              splitFile: null,
              onClearSplit: () => setSplitFileId(null),
              onSelectTab: setRightPaneTab,
              onClose: () => setRightPaneOpen(false),
              activeFile,
              activeCursorLine: row,
              files,
              excludePatterns: settings.excludePatterns,
              hiddenNodeCount: excludedInfo.hiddenFiles + excludedInfo.hiddenFolders,
              sqlDialect: settings.sqlDialect,
              appDataIndex,
              palette,
              fontFamily: settings.fontFamily,
              fontSize: settings.fontSize,
              customKeymaps,
              luaDiagnostics,
              aiMessages,
              onAiMessagesChange: setAiMessages,
              onOpenWikilink: openWikilink,
              onOpenFileById: openFileById,
              onJumpToOffset: (offset) => {
                setAppMode('normal');
                setCursor(offset);
                setEditorFocusSignal((s) => s + 1);
              },
              onToggleCheckbox: toggleCheckboxAtLine,
              onApplyLuaConfig: () => applyLuaConfig(),
              onOpenExcludeSettings: handleOpenExcludeSettings,
              onOpenAgentSettings: () => {
                setSettingsInitialSection('agent');
                setAppMode('settings');
              },
              externalPromptRequest: externalMentorPrompt,
              onConsumeExternalPrompt: () => setExternalMentorPrompt(null),
            }
          : null
      }
      lunaLineProps={{
        settings,
        palette,
        vimSubMode: vim.subMode,
        activeTitle: activeFile?.path ?? 'Welcome',
        activeLanguage: activeFile?.language ?? null,
        isDirty:
          activeFile !== null &&
          savedBaselines[activeFile.id] !== undefined &&
          savedBaselines[activeFile.id] !== activeFile.content,
        wordCount,
        charCount,
        row,
        col,
        scrollPct,
        statusToast,
        onOpenSettings: () => {
          setSettingsInitialSection('appearance');
          setAppMode('settings');
        },
        onOpenCommandDock: () => setCommandDockOpen(true),
        onCycleSqlDialect: cycleSqlDialect,
        activePythonEnvLabel: activePythonEnv ? `${activePythonEnv.kind}:${activePythonEnv.name}` : null,
        activePythonEnv,
        workspaceRootPath,
        onSelectPythonEnv: (env) => {
          setActivePythonEnv(env);
          if (env) {
            setAppConfig('mindforge_active_python_env_v1', env);
            showToast(`Python env: ${env.kind}:${env.name}`);
          } else {
            removeAppConfig('mindforge_active_python_env_v1');
            showToast('Reset to system default Python');
          }
        },
        onPickPythonEnv: () => setPythonEnvPickerOpen(true),
        onGoToLine: () => setPaletteModal({ open: true, mode: 'line' }),
        onResetZoom: () => {
          handleAdjustZoom('reset');
          showToast('Zoom reset to 100%');
        },
      }}
      modalsProps={{
        settings,
        palette,
        commandDockOpen,
        setCommandDockOpen,
        cmdHistory,
        paletteModal,
        setPaletteModal,
        visibleFiles,
        activeFile,
        createRequest,
        setCreateRequest,
        renameTarget,
        setRenameTarget,
        deleteTargets,
        setDeleteTargets,
        updateWizardOpen,
        setUpdateWizardOpen,
        pythonEnvPickerOpen,
        setPythonEnvPickerOpen,
        workspaceRootPath,
        activePythonEnv,
        setActivePythonEnv,
        schemaDiagramConn,
        setSchemaDiagramConn,
        draggingFiles,
        executeCommand,
        openFileById,
        createNodeByPath,
        handleRenameNode,
        handleDeleteNodes,
        updateSettings,
        runQuickSql,
        onRunTerminalCommand: (cmd: string) => {
          setTerminalOpen(true);
          setTerminalTab('console');
          void handleTerminalCommand(cmd);
        },
        setAppMode,
        showToast,
      }}
    />
  );
}
