import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Braces,
  Command,
  Download,
  EyeOff,
  FileCode2,
  Maximize2,
  Minimize2,
  Minus,
  Network,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Square,
  Terminal as TerminalIcon,
  X,
} from 'lucide-react';
import {
  AiMessage,
  AppDataIndexSnapshot,
  AppMode,
  AppSettings,
  CaretKind,
  CustomKeymap,
  DailyActivity,
  EditorFont,
  FileWithPath,
  KeybindingActionId,
  LuaDiagnostic,
  LunaStyle,
  OpenTab,
  PluginManifest,
  RightPaneTab,
  ScanResult,
  SidebarView,
  SqlDialect,
  WorkspaceNode,
} from './types';
import { syncAppDataIndex } from './utils/appDataIndex';
import { getThemePalette, hexWithAlpha, PACK_THEME_KINDS, parseThemeKind } from './data/themes';
import { MARKETPLACE_PLUGINS, normalizePluginId } from './data/plugins';
import { SEED_WORKSPACE } from './data/seedWorkspace';
import { parseSoundProfile, soundEngine } from './utils/soundEngine';
import { countWords, getRowCol } from './utils/wikilinks';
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
} from './utils/workspace';
import { countExcludedNodes, filterVisibleFiles } from './utils/excludeFilter';
import { evaluateLuaConfig, serializeSettingsToLua } from './utils/luaEngine';
import {
  formatPythonCode,
  PythonDebugTrace,
  tracePythonSnippet,
} from './utils/pythonEngine';
import {
  cancelActivePythonRun,
  runPythonInWorker,
  searchWorkspaceInWorker,
} from './utils/workerClient';
import {
  appendFileSnapshot,
  FileSnapshot,
  loadFileHistory,
  saveFileHistory,
} from './utils/fileHistory';
import {
  executeLiveSqlQuery,
  formatSqlCode,
  resetSqlSandboxDb,
  runSqlScript,
  SQL_DIALECT_META,
  SqlResultSet,
} from './utils/sqlEngine';
import {
  eventToKeyCombo,
  formatKeyComboDisplay,
  importVsCodeSettingsJson,
  normalizeKeyCombo,
  serializeSettingsToVsCodeJson,
} from './utils/vscodeImport';
import { createInitialVimState, VimState } from './utils/vimEngine';
import {
  loadActiveFileId,
  loadActivity,
  loadAiMessages,
  loadCmdHistory,
  loadScans,
  loadSettings,
  loadTabs,
  loadWorkspace,
  saveActiveFileId,
  saveActivity,
  saveAiMessages,
  saveCmdHistory,
  saveScans,
  saveSettings,
  saveTabs,
  saveWorkspace,
  todayKey,
} from './utils/storage';
import { ExplorerSidebar, MINDFORGE_DRAG_MIME } from './components/ExplorerSidebar';
import { CodeEditor } from './components/CodeEditor';
import { RightInspector } from './components/RightInspector';
import { KnowledgeGraphView } from './components/KnowledgeGraphView';
import { MarketplaceView } from './components/MarketplaceView';
import { SettingsSection, SettingsStudio } from './components/SettingsStudio';
import { DocsHubView } from './components/DocsHubView';
import { LunaLine } from './components/LunaLine';
import { WelcomeDashboard } from './components/WelcomeDashboard';
import { HelpView, StatsView, WebScanView } from './components/SecondaryViews';
import { InteractiveTerminal, TerminalEntry } from './components/InteractiveTerminal';
import { CreateRepoPayload, GitPanel } from './components/GitPanel';
import { TestRunnerPanel } from './components/TestRunnerPanel';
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
} from './utils/localGit';
import {
  DiscoveredTest,
  discoverWorkspaceTests,
  executeDiscoveredTest,
  TestRunResult,
} from './utils/testRunner';
import {
  findSymbolDefinitions,
  findSymbolReferences,
  getIdentifierAtOffset,
  SymbolLocation,
} from './utils/symbolNav';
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
} from './utils/tauriBridge';
import { AppTitleBar } from './components/AppTitleBar';
import { StudioMainSurface } from './components/StudioMainSurface';
import { useNodeOperations } from './hooks/useNodeOperations';
import { EditorTabBar } from './components/EditorTabBar';
import { CommandDock } from './components/CommandDock';
import { GlobalTooltipLayer } from './components/IdeTooltip';
import { UpdateWizardModal } from './components/UpdateWizardModal';
import { PythonDebugPane } from './components/PythonDebugPane';
import { usePythonDebugger } from './hooks/usePythonDebugger';
import { useTestRunner } from './hooks/useTestRunner';
import { useGitWorkflow } from './hooks/useGitWorkflow';
import { useTerminalRunner } from './hooks/useTerminalRunner';
import { useCommandExecutor } from './hooks/useCommandExecutor';
import { useIdeKeybindings } from './hooks/useIdeKeybindings';
import { useConfigSync } from './hooks/useConfigSync';
import { useWorkspaceTabs } from './hooks/useWorkspaceTabs';
import { useSymbolNavigation } from './hooks/useSymbolNavigation';
import { DatabaseExplorerPanel } from './features/sql/DatabaseExplorerPanel';
import { PythonEnvPickerModal } from './features/python/PythonEnvPickerModal';
import { LearnerWelcomeCard } from './features/learn/LearnerWelcomeCard';
import {
  CreateNodeModal,
  DeleteConfirmModal,
  QuickPaletteModal,
  RenameModal,
} from './components/Modals';

export default function App() {
  const [nodes, setNodes] = useState<WorkspaceNode[]>(() => loadWorkspace());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [tabs, setTabs] = useState<OpenTab[]>(() => loadTabs(loadWorkspace()));
  const [closedTabsHistory, setClosedTabsHistory] = useState<string[]>([]);
  const [activeFileId, setActiveFileId] = useState<string | null>(() => loadActiveFileId(loadTabs(loadWorkspace())));
  const [activity, setActivity] = useState<DailyActivity[]>(() => loadActivity());
  const [scans, setScans] = useState<ScanResult[]>(() => loadScans());
  const [activeScan, setActiveScan] = useState<ScanResult | null>(() => loadScans()[0] ?? null);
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
  const [workspaceRootPath, setWorkspaceRootPath] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem('mindforge_workspace_root_v1');
    } catch {
      return null;
    }
  });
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
  const [savedBaselines, setSavedBaselines] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const n of loadWorkspace()) {
      if (n.kind === 'file') initial[n.id] = n.content ?? '';
    }
    return initial;
  });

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

  // Remember exact caret offset per file & across modals / file creation / studio views
  const cursorByFileRef = useRef<Record<string, number>>({});
  const preModalFocusRef = useRef<{ pane: 'primary' | 'split'; fileId: string | null; cursor: number } | null>(null);
  const wasModalOpenRef = useRef(false);
  const prevAppModeRef = useRef<AppMode>(appMode);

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

  // Persist IDE state (debounced for high-frequency edits so fast typing stays <1ms/frame)
  useEffect(() => {
    const id = window.setTimeout(() => saveWorkspace(nodes), 650);
    return () => window.clearTimeout(id);
  }, [nodes]);
  useEffect(() => {
    const flushOnUnload = () => saveWorkspace(latestNodesRef.current);
    window.addEventListener('beforeunload', flushOnUnload);
    return () => window.removeEventListener('beforeunload', flushOnUnload);
  }, []);
  useEffect(() => {
    saveSettings(settings);
    setAppDataIndex(syncAppDataIndex(settings));
  }, [settings]);
  useEffect(() => saveTabs(tabs), [tabs]);
  useEffect(() => saveActiveFileId(activeFileId), [activeFileId]);
  useEffect(() => {
    if (activeFileId) cursorByFileRef.current[activeFileId] = cursor;
  }, [activeFileId, cursor]);
  useEffect(() => {
    if (splitFileId) cursorByFileRef.current[splitFileId] = splitCursor;
  }, [splitFileId, splitCursor]);

  useEffect(() => {
    const id = window.setTimeout(() => saveActivity(activity), 1500);
    return () => window.clearTimeout(id);
  }, [activity]);
  useEffect(() => saveScans(scans), [scans]);
  useEffect(() => saveCmdHistory(cmdHistory), [cmdHistory]);
  useEffect(() => saveAiMessages(aiMessages), [aiMessages]);
  useEffect(() => saveFileHistory(fileHistory), [fileHistory]);

  // Flush batched keystrokes every 3s without re-rendering on individual keypresses
  useEffect(() => {
    const id = window.setInterval(() => {
      const count = pendingKeystrokesRef.current;
      if (count <= 0) return;
      pendingKeystrokesRef.current = 0;
      const key = todayKey();
      const approxWords = Math.floor(count / 5);
      setActivity((prev) => {
        const exists = prev.some((d) => d.date === key);
        if (!exists) {
          return [...prev, { date: key, activeSeconds: 0, keystrokes: count, wordsWritten: approxWords, notesCreated: 0, notesEdited: 0 }];
        }
        return prev.map((d) =>
          d.date === key
            ? { ...d, keystrokes: d.keystrokes + count, wordsWritten: d.wordsWritten + approxWords }
            : d
        );
      });
    }, 3000);
    return () => window.clearInterval(id);
  }, []);

  const files = useMemo(() => getAllFilesWithPaths(nodes), [nodes]);

  const anyModalOpen = Boolean(
    createRequest ||
      renameTarget ||
      deleteTargets.length > 0 ||
      paletteModal.open ||
      commandDockOpen ||
      updateWizardOpen
  );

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
          if (snap.pane === 'split' && splitFileId && splitFileId === snap.fileId) {
            const targetFile = files.find((f) => f.id === splitFileId);
            const clamped = Math.max(0, Math.min(snap.cursor, targetFile?.content.length ?? snap.cursor));
            setSplitCursor(clamped);
            setSplitFocusSignal((s) => s + 1);
          } else if (activeFileId && activeFileId === snap.fileId) {
            const targetFile = files.find((f) => f.id === activeFileId);
            const clamped = Math.max(0, Math.min(snap.cursor, targetFile?.content.length ?? snap.cursor));
            setCursor(clamped);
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

  // Restore focus & remembered caret whenever returning from Settings / Docs / Graph / Marketplace
  useEffect(() => {
    if (prevAppModeRef.current !== 'normal' && appMode === 'normal' && activeFileId) {
      const remembered = cursorByFileRef.current[activeFileId];
      if (typeof remembered === 'number') {
        setCursor(remembered);
      }
      const rafId = window.requestAnimationFrame(() => {
        setEditorFocusSignal((s) => s + 1);
      });
      prevAppModeRef.current = appMode;
      return () => window.cancelAnimationFrame(rafId);
    }
    prevAppModeRef.current = appMode;
  }, [appMode, activeFileId]);

  const visibleFiles = useMemo(
    () => filterVisibleFiles(files, settings.excludePatterns),
    [files, settings.excludePatterns]
  );
  const excludedInfo = useMemo(
    () => countExcludedNodes(nodes, settings.excludePatterns),
    [nodes, settings.excludePatterns]
  );
  const activeFile = useMemo(() => files.find((f) => f.id === activeFileId) ?? null, [files, activeFileId]);
  const splitFile = useMemo(() => files.find((f) => f.id === splitFileId) ?? null, [files, splitFileId]);
  const initLuaFile = useMemo(
    () => files.find((f) => f.path.toLowerCase().endsWith('init.lua')) ?? null,
    [files]
  );
  const settingsJsonFile = useMemo(
    () => files.find((f) => f.path.toLowerCase().endsWith('settings.json')) ?? null,
    [files]
  );

  // Initialize Lua keymaps & diagnostics on mount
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
    () => getThemePalette(settings.themeKind, settings.accentOverrides),
    [settings.themeKind, settings.accentOverrides]
  );

  const {
    updateSettings,
    handleAdjustZoom,
    handleInstallPlugin,
    handleUninstallPlugin,
    handleTogglePluginEnabled,
    applyLuaConfig,
    syncSettingsToLua,
    applySettingsJsonConfig,
    syncSettingsToJson,
    importInitLuaSource,
  } = useConfigSync({
    nodes,
    settings,
    customKeymaps,
    initLuaFile,
    settingsJsonFile,
    setNodes,
    setSettings,
    setCustomKeymaps,
    setLuaDiagnostics,
    setSavedBaselines,
    showToast,
  });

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
      setCursor(restoredOffset);
      setScrollPct(0);
      setVim((v) => ({ ...createInitialVimState(), register: v.register, registerLinewise: v.registerLinewise }));
      setEditorFocusSignal((s) => s + 1);
    },
    [files, activeFileId, cursor]
  );

  // Real disk folder loader & sync helper
  const loadDiskWorkspaceFromRoot = useCallback(
    async (rootPath: string): Promise<WorkspaceNode[]> => {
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
      setNodes(merged);
      setTabs([]);
      setActiveFileId(null);
      setWorkspaceRootPath(rootPath);
      try {
        window.localStorage.setItem('mindforge_workspace_root_v1', rootPath);
      } catch {
        // ignore
      }
      return merged;
    },
    [nodes]
  );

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
      const nowIso = new Date().toISOString();
      setNodes((prev) =>
        prev.map((n) => (n.id === targetFileId ? { ...n, content: nextContent, updatedAt: nowIso } : n))
      );
      if (nextCursor !== undefined) {
        if (pane === 'split') setSplitCursor(nextCursor);
        else setCursor(nextCursor);
      }
    },
    []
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
        const res = await fetch('/api/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url, ...opts }),
        });
        const data = (await res.json()) as ScanResult & { error?: string };
        if (!res.ok) throw new Error(data.error || 'WebScan failed');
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
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.name;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${activeFile.name}`);
  }, [activeFile, showToast]);

  const exportVaultJson = useCallback(() => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), nodes, scans, settings }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mindforge-ide-backup-${todayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Downloaded IDE workspace backup');
  }, [nodes, scans, settings, showToast]);

  const importFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const arr = Array.from(fileList);
      if (arr.length === 0) return;
      const now = new Date().toISOString();
      const payloads: Array<{ name: string; content: string }> = [];
      for (const f of arr) {
        const clean = sanitizeNodeName(f.name);
        if (!clean) continue;
        payloads.push({ name: clean, content: await f.text() });
      }
      if (payloads.length === 0) return;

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
    settingsJsonFile,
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
    applySettingsJsonConfig,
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
    handleDeleteBranch,
  } = useGitWorkflow({
    initialFiles: files,
    nodes,
    files,
    visibleFiles,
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

  const handleOpenSettingsJson = useCallback(() => {
    const generated = serializeSettingsToVsCodeJson(settings);
    if (settingsJsonFile) {
      setNodes((prev) =>
        prev.map((n) =>
          n.id === settingsJsonFile.id ? { ...n, content: generated, updatedAt: new Date().toISOString() } : n
        )
      );
      setSavedBaselines((prev) => ({ ...prev, [settingsJsonFile.id]: generated }));
      openFileById(settingsJsonFile.id);
    } else {
      createNodeByPath('file', null, '.mindforge/settings.json', generated);
    }
  }, [settings, settingsJsonFile, openFileById, createNodeByPath]);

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
    tabs,
    workspaceRootPath,
    debugSession,
    navHistoryRef,
    setPaletteModal,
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
    applySettingsJsonConfig,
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
    <div
      className="relative flex h-screen w-screen flex-col overflow-hidden"
      style={{
        backgroundColor: palette.sidebarBg,
        color: palette.text,
        fontFamily: `"${settings.fontFamily}", monospace`,
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(MINDFORGE_DRAG_MIME)) return;
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDraggingFiles(true);
        }
      }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDraggingFiles(false); }}
      onDrop={(e) => {
        if (e.dataTransfer.types.includes(MINDFORGE_DRAG_MIME)) return;
        e.preventDefault();
        setDraggingFiles(false);
        if (e.dataTransfer.files?.length) void importFiles(e.dataTransfer.files);
      }}
    >
      {/* Frameless Custom Global Title Bar */}
      {settings.showTitlebar && !settings.zenMode && (
        <AppTitleBar
          settings={settings}
          palette={palette}
          appMode={appMode}
          tabs={tabs}
          files={files}
          activeFileId={activeFileId}
          splitFile={splitFile}
          savedBaselines={savedBaselines}
          closedTabsCount={closedTabsHistory.length}
          rightPaneOpen={rightPaneOpen}
          rightPaneTab={rightPaneTab}
          terminalOpen={terminalOpen}
          studioMenuOpen={studioMenuOpen}
          isWindowMaximized={isWindowMaximized}
          getShortcutLabel={getShortcutLabel}
          setAppMode={setAppMode}
          updateSettings={updateSettings}
          setPaletteModal={setPaletteModal}
          setDebugSession={() => setDebugSession(null)}
          setRightPaneTab={setRightPaneTab}
          setRightPaneOpen={setRightPaneOpen}
          setTerminalOpen={setTerminalOpen}
          setStudioMenuOpen={setStudioMenuOpen}
          setSettingsInitialSection={setSettingsInitialSection}
          setDocsInitialPageId={setDocsInitialPageId}
          setUpdateWizardOpen={setUpdateWizardOpen}
          setCreateRequest={setCreateRequest}
          openFileById={openFileById}
          closeTab={closeTab}
          closeOtherTabs={closeOtherTabs}
          closeTabsToRight={closeTabsToRight}
          closeSavedTabs={closeSavedTabs}
          closeAllTabs={closeAllTabs}
          reopenClosedTab={reopenClosedTab}
          reorderTabs={reorderTabs}
          openInSplitPane={openInSplitPane}
          toggleSplitEditor={toggleSplitEditor}
          copyPathToClipboard={copyPathToClipboard}
          handleOpenSettingsJson={handleOpenSettingsJson}
          handleOpenInitLua={handleOpenInitLua}
          handleToggleMaximizeWindow={handleToggleMaximizeWindow}
          showToast={showToast}
        />
      )}

      {/* Zen Mode Exit Button */}
      {settings.zenMode && (
        <button
          type="button"
          onClick={() => updateSettings({ zenMode: false })}
          className="fixed top-3 right-4 z-40 flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11px] opacity-65 transition-opacity hover:opacity-100"
          style={{ backgroundColor: palette.surface, color: palette.text }}
        >
          <Minimize2 className="h-3 w-3" />
          Exit Zen
        </button>
      )}

      {/* Sculpted Recessed Studio Canvas: Matte Sidebar + Floating Rounded Primary Sheet + Companion Drawer */}
      <div className={`flex min-h-0 flex-1 overflow-hidden ${settings.zenMode ? '' : 'gap-2 px-2 pb-1'}`}>
        <ExplorerSidebar
          open={settings.sidebarOpen && !settings.zenMode && appMode === 'normal'}
          width={settings.sidebarWidth}
          view={sidebarView}
          nodes={nodes}
          files={files}
          excludePatterns={settings.excludePatterns}
          activeFileId={activeFileId}
          palette={palette}
          fontFamily={settings.fontFamily}
          onResizeWidth={handleResizeSidebar}
          onChangeView={setSidebarView}
          onSelectFile={openFileById}
          onCreateNode={handleCreateSidebarNode}
          onInlineRename={handleRenameNode}
          onRequestDeleteNodes={setDeleteTargets}
          onMoveNodes={handleMoveNodes}
          onDuplicateNodes={handleDuplicateNodes}
          onReplaceInFiles={handleReplaceInFiles}
          gitChangedCount={gitStatuses.length}
          dbPanelNode={
            <DatabaseExplorerPanel
              connections={settings.databaseConnections ?? []}
              activeDatabaseId={settings.activeDatabaseId}
              sqlDialect={settings.sqlDialect ?? 'postgresql'}
              palette={palette}
              onSelectActiveDatabase={(conn) => {
                updateSettings({
                  activeDatabaseId: conn.id,
                  sqlDialect: conn.dialect,
                });
              }}
              onUpdateConnection={(id, patch) => {
                updateSettings({
                  databaseConnections: (settings.databaseConnections ?? []).map((c) =>
                    c.id === id ? { ...c, ...patch } : c
                  ),
                });
              }}
              onRunQuery={(sql, label) => void runQuickSql(sql, label)}
              onCreateSqlEditor={(fileName, content) => {
                createNodeByPath('file', null, fileName, content);
                setAppMode('normal');
              }}
              onOpenDatabaseSettings={() => {
                setSettingsInitialSection('databases');
                setAppMode('settings');
              }}
              onStatusToast={showToast}
            />
          }
          gitPanelNode={
            <GitPanel
              files={visibleFiles}
              gitState={gitState}
              palette={palette}
              fontFamily={settings.fontFamily}
              isNativeDesktop={isTauriRuntime()}
              gitBusy={gitBusy}
              onCreateRepo={handleCreateRepo}
              onSetRemote={handleSetGitRemote}
              onPush={handlePushGit}
              onPull={handlePullGit}
              onFetch={handleFetchGit}
              onStagePath={handleStagePath}
              onUnstagePath={handleUnstagePath}
              onStageAll={handleStageAll}
              onUnstageAll={handleUnstageAll}
              onCommit={handleCommitGit}
              onStash={handleStashGit}
              onPopStash={handlePopStash}
              onDropStash={handleDropStash}
              onRevertFile={handleRevertGitFile}
              onApplyHunkRevert={handleApplyHunkRevert}
              onCreateBranch={handleCreateBranch}
              onSwitchBranch={handleSwitchBranch}
              onDeleteBranch={handleDeleteBranch}
              onOpenFileById={openFileById}
              onToast={showToast}
            />
          }
          testsFailedCount={testsFailedCount}
          testsPanelNode={
            <TestRunnerPanel
              tests={discoveredTests}
              resultsById={testResultsById}
              isRunningAll={isRunningTests}
              palette={palette}
              onRunAll={handleRunAllTests}
              onRunFileTests={handleRunFileTests}
              onRunSingleTest={(id) => void runSingleTest(id)}
              onJumpToTest={(fileId, line) => {
                const target = files.find((f) => f.id === fileId);
                if (target) handleJumpToFileLine(target.path, line);
              }}
              onAskMentorAboutTestFailure={(test, errText) =>
                triggerMentorPrompt(
                  `My test \`${test.name}\` in \`${test.filePath}\` (line ${test.line}) failed with this error:\n\n\`\`\`\n${errText}\n\`\`\`\n\nExplain the root cause and guide me step-by-step on how to fix it myself without writing the full code for me.`
                )
              }
              onCreateSampleTestFile={handleCreateSampleTestFile}
            />
          }
          onOpenInitLua={handleOpenInitLua}
          onOpenSettingsJson={handleOpenSettingsJson}
          onOpenExcludeSettings={handleOpenExcludeSettings}
          workspaceRootPath={workspaceRootPath}
          onChooseProjectFolder={() => {
            void fsPickFolder().then(async (picked) => {
              if (!picked) return;
              try {
                await loadDiskWorkspaceFromRoot(picked);
                showToast(`Opened folder: ${picked}`);
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Failed to open project folder');
              }
            });
          }}
          onRefreshFromDisk={() => {
            if (!workspaceRootPath) return;
            void loadDiskWorkspaceFromRoot(workspaceRootPath)
              .then((loaded) => showToast(`Refreshed ${loaded.length - 3} items from ${workspaceRootPath}`))
              .catch((err) => showToast(err instanceof Error ? err.message : 'Refresh failed'));
          }}
          onOpenTerminal={() => setTerminalOpen(true)}
          onStatusToast={showToast}
        />

        {/* Sculpted Primary Studio Surface */}
        <StudioMainSurface
          appMode={appMode}
          settings={settings}
          palette={palette}
          nodes={nodes}
          files={files}
          activeFileId={activeFileId}
          initLuaFile={initLuaFile}
          customKeymaps={customKeymaps}
          activity={activity}
          scans={scans}
          activeScan={activeScan}
          scanning={scanning}
          scanError={scanError}
          appDataIndex={appDataIndex}
          settingsInitialSection={settingsInitialSection}
          docsInitialPageId={docsInitialPageId}
          setNodes={setNodes}
          setTabs={setTabs}
          setActiveFileId={setActiveFileId}
          setScans={setScans}
          setActiveScan={setActiveScan}
          setAppDataIndex={setAppDataIndex}
          setAppMode={setAppMode}
          setSettingsInitialSection={setSettingsInitialSection}
          setDocsInitialPageId={setDocsInitialPageId}
          setUpdateWizardOpen={setUpdateWizardOpen}
          updateSettings={updateSettings}
          syncSettingsToLua={syncSettingsToLua}
          handleOpenSettingsJson={handleOpenSettingsJson}
          syncSettingsToJson={syncSettingsToJson}
          importInitLuaSource={importInitLuaSource}
          createNodeByPath={createNodeByPath}
          exportVaultJson={exportVaultJson}
          importFiles={importFiles}
          handleInstallPlugin={handleInstallPlugin}
          handleUninstallPlugin={handleUninstallPlugin}
          handleTogglePluginEnabled={handleTogglePluginEnabled}
          openFileById={openFileById}
          executeCommand={executeCommand}
          runWebScan={runWebScan}
          showToast={showToast}
        >
          {activeFile ? (
            <div ref={splitContainerRef} className="flex min-h-0 flex-1 overflow-hidden">
              {/* Primary Editor Pane */}
              <div
                className="flex min-h-0 min-w-0 flex-col overflow-hidden"
                style={{
                  width: splitFile ? `${splitRatio * 100}%` : '100%',
                  borderTop:
                    splitFile && activePane === 'primary'
                      ? `1.5px solid ${palette.accent}`
                      : splitFile
                        ? '1.5px solid transparent'
                        : undefined,
                }}
              >
                <CodeEditor
                  file={activeFile}
                  files={files}
                  settings={settings}
                  activePlugins={activePlugins}
                  palette={palette}
                  cursor={cursor}
                  vim={vim}
                  customKeymaps={customKeymaps}
                  luaDiagnostics={luaDiagnostics}
                  savedContentBaseline={savedBaselines[activeFile.id] ?? activeFile.content}
                  onChangeContent={handleChangeContent}
                  onCursorChange={(c, pct) => {
                    setCursor(c);
                    setScrollPct(pct);
                  }}
                  onVimChange={setVim}
                  onOpenWikilink={openWikilink}
                  onSplitFile={(f) => openInSplitPane(f.id)}
                  onOpenCommandDock={() => setCommandDockOpen(true)}
                  onDispatchCommand={executeCommand}
                  onApplyLuaConfig={() => applyLuaConfig(activeFile.content)}
                  onApplySettingsJson={() => applySettingsJsonConfig(activeFile.content)}
                  onRunCodeFile={runActiveCodeFile}
                  onDebugCodeFile={() => startPythonDebug(activeFile)}
                  onChangeSqlDialect={(dialect) => {
                    updateSettings({ sqlDialect: dialect });
                    showToast(`SQL Dialect: ${dialect.toUpperCase()}`);
                  }}
                  onAdjustZoom={handleAdjustZoom}
                  onStatusToast={showToast}
                  onRecordKeystroke={recordKeystroke}
                  editorFocusSignal={editorFocusSignal}
                  breakpoints={breakpointsByFile[activeFile.id] ?? []}
                  debugActiveLine={
                    debugSession && debugSession.fileId === activeFile.id
                      ? (debugSession.trace.steps[debugSession.stepIndex]?.line ?? null)
                      : null
                  }
                  onToggleBreakpoint={(ln) => toggleBreakpoint(activeFile.id, ln)}
                  snapshots={fileHistory[activeFile.id] ?? []}
                  onSaveSnapshot={(label) => {
                    recordFileSnapshot(activeFile.id, activeFile.content, label || 'Manual snapshot');
                    showToast(`Snapshot saved for ${activeFile.name}`);
                  }}
                  onRestoreSnapshot={(restoredContent, label) => {
                    recordFileSnapshot(activeFile.id, activeFile.content, 'Before restore');
                    handleChangeContent(restoredContent, 0);
                    showToast(`Restored "${label}"`);
                  }}
                  onFocusPane={() => setActivePane('primary')}
                  onGoToDefinition={handleGoToDefinition}
                  onFindReferences={handleFindReferences}
                  onAskMentorSelection={(selectedCode, startLine, endLine) =>
                    triggerMentorPrompt(
                      `Walk me through lines ${startLine}-${endLine} of \`${activeFile.path}\`, explain any edge cases or subtle bugs, and guide me on improvements without rewriting the whole block:\n\n\`\`\`${activeFile.language}\n${selectedCode}\n\`\`\``
                    )
                  }
                  referencesPeek={referencesPeek}
                  onCloseReferencesPeek={() => setReferencesPeek(null)}
                  onJumpToSymbolLocation={handleJumpToSymbolLocation}
                  gutterTests={activeFileGutterTests}
                  onRunSingleTest={(id) => void runSingleTest(id)}
                />
              </div>

              {/* True Side-by-Side Editable Split Pane */}
              {splitFile && (
                <>
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    onMouseDown={startSplitResize}
                    title="Drag to resize split panes"
                    className="group relative z-20 flex w-[7px] -mx-[3px] shrink-0 cursor-col-resize items-center justify-center"
                  >
                    <span
                      className="h-full w-px transition-colors group-hover:w-[2px]"
                      style={{ backgroundColor: hexWithAlpha(palette.border, 0.55) }}
                    />
                  </div>

                  <div
                    className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
                    style={{
                      borderTop:
                        activePane === 'split'
                          ? `1.5px solid ${palette.accent}`
                          : '1.5px solid transparent',
                    }}
                  >
                    {/* Crisp 32px Split Pane Header Bar */}
                    <div
                      className="flex h-8 shrink-0 items-center justify-between gap-2 px-2.5 text-[11px] select-none"
                      style={{
                        backgroundColor: hexWithAlpha(palette.surface, 0.55),
                        borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                        fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
                      }}
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{
                            backgroundColor:
                              activePane === 'split' ? palette.accent : hexWithAlpha(palette.muted, 0.45),
                          }}
                        />
                        <select
                          aria-label="Split pane file"
                          value={splitFile.id}
                          onChange={(e) => {
                            setSplitFileId(e.target.value);
                            setSplitCursor(0);
                            setActivePane('split');
                          }}
                          className="max-w-[220px] cursor-pointer truncate rounded bg-transparent py-0.5 text-[11.5px] font-medium outline-none"
                          style={{ color: palette.text }}
                        >
                          {visibleFiles.map((f) => (
                            <option
                              key={f.id}
                              value={f.id}
                              style={{ backgroundColor: palette.surface, color: palette.text }}
                            >
                              {f.path}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={swapSplitPanes}
                          data-tooltip="Swap left & right panes"
                          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded opacity-65 transition-opacity hover:opacity-100"
                          style={{ color: palette.muted }}
                        >
                          <ArrowLeftRight className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSplitFileId(null);
                            setActivePane('primary');
                          }}
                          data-tooltip="Close split pane"
                          data-shortcut="Ctrl+\"
                          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded opacity-65 transition-opacity hover:opacity-100"
                          style={{ color: palette.muted }}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    <CodeEditor
                      file={splitFile}
                      files={files}
                      settings={settings}
                      activePlugins={activePlugins}
                      palette={palette}
                      cursor={splitCursor}
                      vim={splitVim}
                      customKeymaps={customKeymaps}
                      luaDiagnostics={luaDiagnostics}
                      savedContentBaseline={savedBaselines[splitFile.id] ?? splitFile.content}
                      onChangeContent={(nextContent, nextCur) =>
                        handleChangeFileContent(splitFile.id, nextContent, nextCur, 'split')
                      }
                      onCursorChange={(c) => setSplitCursor(c)}
                      onVimChange={setSplitVim}
                      onOpenWikilink={openWikilink}
                      onSplitFile={(f) => setSplitFileId(f.id)}
                      onOpenCommandDock={() => setCommandDockOpen(true)}
                      onDispatchCommand={executeCommand}
                      onApplyLuaConfig={() => applyLuaConfig(splitFile.content)}
                      onApplySettingsJson={() => applySettingsJsonConfig(splitFile.content)}
                      onRunCodeFile={() => {
                        if (splitFile.language === 'python') {
                          void runPythonFileAsync(splitFile.content, splitFile.path);
                        } else if (splitFile.language === 'sql') {
                          runQuickSql(splitFile.content, splitFile.path);
                        } else {
                          runActiveCodeFile();
                        }
                      }}
                      onDebugCodeFile={() => startPythonDebug(splitFile)}
                      onChangeSqlDialect={(dialect) => {
                        updateSettings({ sqlDialect: dialect });
                        showToast(`SQL Dialect: ${dialect.toUpperCase()}`);
                      }}
                      onAdjustZoom={handleAdjustZoom}
                      onStatusToast={showToast}
                      onRecordKeystroke={recordKeystroke}
                      editorFocusSignal={splitFocusSignal}
                      breakpoints={breakpointsByFile[splitFile.id] ?? []}
                      debugActiveLine={
                        debugSession && debugSession.fileId === splitFile.id
                          ? (debugSession.trace.steps[debugSession.stepIndex]?.line ?? null)
                          : null
                      }
                      onToggleBreakpoint={(ln) => toggleBreakpoint(splitFile.id, ln)}
                      snapshots={fileHistory[splitFile.id] ?? []}
                      onSaveSnapshot={(label) => {
                        recordFileSnapshot(splitFile.id, splitFile.content, label || 'Manual snapshot');
                        showToast(`Snapshot saved for ${splitFile.name}`);
                      }}
                      onRestoreSnapshot={(restoredContent, label) => {
                        recordFileSnapshot(splitFile.id, splitFile.content, 'Before restore');
                        handleChangeFileContent(splitFile.id, restoredContent, 0, 'split');
                        showToast(`Restored "${label}"`);
                      }}
                      onFocusPane={() => setActivePane('split')}
                      onGoToDefinition={handleGoToDefinition}
                      onFindReferences={handleFindReferences}
                      onAskMentorSelection={(selectedCode, startLine, endLine) =>
                        triggerMentorPrompt(
                          `Walk me through lines ${startLine}-${endLine} of \`${splitFile.path}\`, explain any edge cases or subtle bugs, and guide me on improvements without rewriting the whole block:\n\n\`\`\`${splitFile.language}\n${selectedCode}\n\`\`\``
                        )
                      }
                      gutterTests={splitFileGutterTests}
                      onRunSingleTest={(id) => void runSingleTest(id)}
                    />
                  </div>
                </>
              )}
            </div>
          ) : (
            <LearnerWelcomeCard
              palette={palette}
              onNewPythonFile={() => createNodeByPath('file', null, 'main.py', '# Write your Python code here and press F5 to run!\n\ndef main() -> None:\n    print("Hello from MindForge!")\n\n\nif __name__ == "__main__":\n    main()\n')}
              onNewSqlQuery={() => {
                const dbName = activeDatabase?.name ?? 'Database';
                createNodeByPath('file', null, `query_${Date.now().toString(36).slice(-4)}.sql`, `-- ${dbName}\n-- Highlight a query or place cursor on a line and press Ctrl+Enter to run.\n\n`);
              }}
              onConnectDatabase={() => {
                setSettingsInitialSection('databases');
                setAppMode('settings');
              }}
              onOpenSnippet={(snippet) => {
                createNodeByPath('file', null, snippet.fileName, snippet.content);
                showToast(`Opened practice snippet: ${snippet.title}`);
              }}
            />
          )}

          {terminalOpen && !settings.zenMode && (
            <InteractiveTerminal
              entries={terminalEntries}
              activeTab={terminalTab}
              onTabChange={setTerminalTab}
              sqlResultSets={sqlResultSets}
              activeDatabase={activeDatabase}
              sqlDialect={settings.sqlDialect ?? 'postgresql'}
              isRunningPython={isRunningPython}
              onStopPython={handleStopPython}
              onExecuteCommand={(cmd) => void handleTerminalCommand(cmd)}
              onRunQuickSql={(sql) => runQuickSql(sql, 'schema-preview.sql')}
              onJumpToFileLine={handleJumpToFileLine}
              onAskMentorAboutError={(errorText) =>
                triggerMentorPrompt(
                  `I hit this error in the console${activeFile ? ` while working on \`${activeFile.path}\`` : ''}:\n\n\`\`\`\n${errorText}\n\`\`\`\n\nExplain the root cause and guide me step-by-step on how to debug and fix it myself without writing the full code for me.`
                )
              }
              onClear={() => setTerminalEntries([])}
              onClose={() => setTerminalOpen(false)}
              files={files}
              palette={palette}
              fontFamily={settings.fontFamily}
              onToast={showToast}
            />
          )}
        </StudioMainSurface>

        {!settings.zenMode && debugSession && (() => {
          const debugFile = files.find((f) => f.id === debugSession.fileId);
          return (
            <div
              className="flex h-full shrink-0 overflow-hidden rounded-xl"
              style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.42)}` }}
            >
              <PythonDebugPane
                fileName={debugFile?.name ?? 'script.py'}
                trace={debugSession.trace}
                stepIndex={debugSession.stepIndex}
                breakpoints={breakpointsByFile[debugSession.fileId] ?? []}
                palette={palette}
                fontFamily={settings.fontFamily}
                onContinue={debugContinue}
                onStepOver={debugStepOver}
                onStepInto={debugStepInto}
                onStepOut={debugStepOut}
                onStepBack={debugStepBack}
                onRestart={() => startPythonDebug(debugFile ?? activeFile)}
                onStop={() => setDebugSession(null)}
                onJumpToLine={debugJumpToLine}
                onToggleBreakpoint={(ln) => toggleBreakpoint(debugSession.fileId, ln)}
                onClearBreakpoints={() => clearBreakpointsForFile(debugSession.fileId)}
              />
            </div>
          );
        })()}

        {!settings.zenMode && rightPaneOpen && !debugSession && (
          <div
            className="flex h-full shrink-0 overflow-hidden rounded-xl"
            style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.42)}` }}
          >
            <RightInspector
              open={true}
              activeTab={rightPaneTab}
              splitFile={null}
              onClearSplit={() => setSplitFileId(null)}
              onSelectTab={setRightPaneTab}
              onClose={() => {
                setRightPaneOpen(false);
              }}
              activeFile={activeFile}
              activeCursorLine={row}
              files={files}
              excludePatterns={settings.excludePatterns}
              hiddenNodeCount={excludedInfo.hiddenFiles + excludedInfo.hiddenFolders}
              sqlDialect={settings.sqlDialect}
              appDataIndex={appDataIndex}
              palette={palette}
              fontFamily={settings.fontFamily}
              fontSize={settings.fontSize}
              customKeymaps={customKeymaps}
              luaDiagnostics={luaDiagnostics}
              aiMessages={aiMessages}
              onAiMessagesChange={setAiMessages}
              onOpenWikilink={openWikilink}
              onOpenFileById={openFileById}
              onJumpToOffset={(offset) => {
                setAppMode('normal');
                setCursor(offset);
                setEditorFocusSignal((s) => s + 1);
              }}
              onToggleCheckbox={toggleCheckboxAtLine}
              onApplyLuaConfig={() => applyLuaConfig()}
              onOpenExcludeSettings={handleOpenExcludeSettings}
              externalPromptRequest={externalMentorPrompt}
              onConsumeExternalPrompt={() => setExternalMentorPrompt(null)}
            />
          </div>
        )}
      </div>

      {!settings.zenMode && (
        <LunaLine
          settings={settings}
          palette={palette}
          vimSubMode={vim.subMode}
          activeTitle={activeFile?.path ?? 'Welcome'}
          activeLanguage={activeFile?.language ?? null}
          isDirty={
            activeFile !== null &&
            savedBaselines[activeFile.id] !== undefined &&
            savedBaselines[activeFile.id] !== activeFile.content
          }
          wordCount={wordCount}
          charCount={charCount}
          row={row}
          col={col}
          scrollPct={scrollPct}
          statusToast={statusToast}
          onClickMode={() => {
            const next = settings.editorInputMode === 'vim' ? 'hybrid' : 'vim';
            updateSettings({ editorInputMode: next });
            showToast(`Switched to ${next.toUpperCase()} mode`);
          }}
          onOpenCommandDock={() => setCommandDockOpen(true)}
          onCycleSqlDialect={cycleSqlDialect}
          activePythonEnvLabel={activePythonEnv ? `${activePythonEnv.kind}:${activePythonEnv.name}` : null}
          onPickPythonEnv={() => setPythonEnvPickerOpen(true)}
          onGoToLine={() => setPaletteModal({ open: true, mode: 'line' })}
          onResetZoom={() => {
            handleAdjustZoom('reset');
            showToast('Zoom reset to 100%');
          }}
        />
      )}

      <CommandDock
        open={commandDockOpen}
        history={cmdHistory}
        palette={palette}
        fontFamily={settings.fontFamily}
        onExecute={executeCommand}
        onClose={() => setCommandDockOpen(false)}
      />

      <QuickPaletteModal
        open={paletteModal.open}
        initialMode={paletteModal.mode}
        files={visibleFiles}
        activeFile={activeFile}
        keybindings={settings.keybindings}
        palette={palette}
        fontFamily={settings.fontFamily}
        onSelectFile={openFileById}
        onCreateFileByPath={(path) => createNodeByPath('file', null, path)}
        onRunCommand={executeCommand}
        onClose={() => setPaletteModal((p) => ({ ...p, open: false }))}
      />

      <CreateNodeModal
        request={createRequest}
        palette={palette}
        fontFamily={settings.fontFamily}
        onConfirm={(kind, parentId, name) => createNodeByPath(kind, parentId, name)}
        onClose={() => setCreateRequest(null)}
      />

      <RenameModal
        node={renameTarget}
        palette={palette}
        fontFamily={settings.fontFamily}
        onConfirm={handleRenameNode}
        onClose={() => setRenameTarget(null)}
      />

      <DeleteConfirmModal
        nodes={deleteTargets}
        palette={palette}
        fontFamily={settings.fontFamily}
        onConfirm={handleDeleteNodes}
        onClose={() => setDeleteTargets([])}
      />

      <UpdateWizardModal
        open={updateWizardOpen}
        palette={palette}
        onStatusToast={showToast}
        onClose={() => setUpdateWizardOpen(false)}
      />

      <PythonEnvPickerModal
        open={pythonEnvPickerOpen}
        workspaceRootPath={workspaceRootPath}
        activeEnv={activePythonEnv}
        palette={palette}
        onSelectEnv={(env) => {
          setActivePythonEnv(env);
          try {
            if (env) {
              window.localStorage.setItem('mindforge_active_python_env_v1', JSON.stringify(env));
              showToast(`Python env: ${env.name} (${env.kind})`);
            } else {
              window.localStorage.removeItem('mindforge_active_python_env_v1');
              showToast('Reset to system default Python');
            }
          } catch {
            // ignore
          }
        }}
        onClose={() => setPythonEnvPickerOpen(false)}
      />

      <GlobalTooltipLayer palette={palette} />

      {draggingFiles && (
        <div
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center backdrop-blur-xs"
          style={{ backgroundColor: hexWithAlpha(palette.bg, 0.85) }}
        >
          <div className="rounded-xl border-2 border-dashed px-10 py-8 text-center" style={{ borderColor: palette.accent, color: palette.text }}>
            <div className="text-sm font-bold" style={{ color: palette.accent }}>
              Drop Code, SQL, or Markdown Files to Import
            </div>
            <div className="mt-1 text-xs" style={{ color: palette.muted }}>
              Supports Python, SQL (PostgreSQL / MariaDB / MySQL / SQLite), TypeScript, JavaScript, CSS, Lua, Markdown, and JSON
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
