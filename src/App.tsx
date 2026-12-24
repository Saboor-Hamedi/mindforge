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
  isTauriRuntime,
  tauriCloseWindow,
  tauriGetSystemInfo,
  tauriIsMaximized,
  tauriMinimizeWindow,
  tauriRunShellCommand,
  tauriSetWindowTitle,
  tauriStartDragging,
  tauriToggleMaximizeWindow,
} from './utils/tauriBridge';
import { EditorTabBar } from './components/EditorTabBar';
import { CommandDock } from './components/CommandDock';
import { GlobalTooltipLayer } from './components/IdeTooltip';
import { UpdateWizardModal } from './components/UpdateWizardModal';
import { PythonDebugPane } from './components/PythonDebugPane';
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
  const [breakpointsByFile, setBreakpointsByFile] = useState<Record<string, number[]>>({});
  const [debugSession, setDebugSession] = useState<{
    fileId: string;
    trace: PythonDebugTrace;
    stepIndex: number;
  } | null>(null);

  const [terminalOpen, setTerminalOpen] = useState(false);
  const [terminalTab, setTerminalTab] = useState<'console' | 'sql'>('console');
  const [terminalEntries, setTerminalEntries] = useState<TerminalEntry[]>([]);
  const [sqlResultSets, setSqlResultSets] = useState<SqlResultSet[]>([]);
  const [isRunningPython, setIsRunningPython] = useState(false);
  const [externalMentorPrompt, setExternalMentorPrompt] = useState<{ id: number; prompt: string } | null>(null);
  const [referencesPeek, setReferencesPeek] = useState<{
    symbol: string;
    title: string;
    items: SymbolLocation[];
  } | null>(null);
  const navHistoryRef = useRef<Array<{ fileId: string; offset: number }>>([]);
  const [gitState, setGitState] = useState<LocalGitState>(() =>
    loadLocalGitState(getAllFilesWithPaths(loadWorkspace()))
  );
  const [gitBusy, setGitBusy] = useState(false);
  const [isWindowMaximized, setIsWindowMaximized] = useState(false);
  const [testResultsById, setTestResultsById] = useState<Record<string, TestRunResult>>({});
  const [isRunningTests, setIsRunningTests] = useState(false);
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
  const [updateWizardOpen, setUpdateWizardOpen] = useState(false);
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

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleAdjustZoom = useCallback((deltaOrReset: number | 'reset') => {
    setSettings((prev) => {
      const nextZoom =
        deltaOrReset === 'reset'
          ? 1
          : Math.min(2.0, Math.max(0.7, Math.round((prev.zoomLevel + deltaOrReset) * 10) / 10));
      if (nextZoom === prev.zoomLevel) return prev;
      return { ...prev, zoomLevel: nextZoom };
    });
  }, []);

  const handleInstallPlugin = useCallback(
    (plugin: PluginManifest) => {
      setSettings((prev) => {
        const installed = prev.installedPlugins.includes(plugin.id)
          ? prev.installedPlugins
          : [...prev.installedPlugins, plugin.id];
        const disabled = prev.disabledPlugins.filter((id) => id !== plugin.id);
        return { ...prev, installedPlugins: installed, disabledPlugins: disabled };
      });
      showToast(`Installed & enabled ${plugin.name}`);
    },
    [showToast]
  );

  const handleUninstallPlugin = useCallback(
    (plugin: PluginManifest) => {
      setSettings((prev) => {
        const installed = prev.installedPlugins.filter((id) => id !== plugin.id);
        const disabled = prev.disabledPlugins.filter((id) => id !== plugin.id);
        const fallbackTheme =
          plugin.id === 'folke.tokyonight-pack' && PACK_THEME_KINDS.includes(prev.themeKind)
            ? 'ayu'
            : prev.themeKind;
        return {
          ...prev,
          themeKind: fallbackTheme,
          installedPlugins: installed,
          disabledPlugins: disabled,
        };
      });
      showToast(`Uninstalled ${plugin.name}`);
    },
    [showToast]
  );

  const handleTogglePluginEnabled = useCallback(
    (plugin: PluginManifest) => {
      setSettings((prev) => {
        const isDisabled = prev.disabledPlugins.includes(plugin.id);
        const disabled = isDisabled
          ? prev.disabledPlugins.filter((id) => id !== plugin.id)
          : [...prev.disabledPlugins, plugin.id];
        showToast(`${isDisabled ? 'Enabled' : 'Disabled'} ${plugin.name}`);
        return { ...prev, disabledPlugins: disabled };
      });
    },
    [showToast]
  );

  const applyLuaConfig = useCallback(
    (sourceOverride?: string) => {
      const luaText = sourceOverride ?? initLuaFile?.content;
      if (!luaText) {
        showToast('No .mindforge/init.lua found');
        return;
      }
      const res = evaluateLuaConfig(luaText);
      setCustomKeymaps(res.keymaps);
      setLuaDiagnostics(res.diagnostics);
      const validCatalogIds = new Set(MARKETPLACE_PLUGINS.map((p) => p.id));
      const requestedPlugins = res.plugins
        .map(normalizePluginId)
        .filter((id) => validCatalogIds.has(id));
      setSettings((prev) => {
        const mergedInstalled =
          requestedPlugins.length > 0
            ? Array.from(new Set([...prev.installedPlugins, ...requestedPlugins]))
            : prev.installedPlugins;
        const mergedDisabled =
          requestedPlugins.length > 0
            ? prev.disabledPlugins.filter((id) => !requestedPlugins.includes(id))
            : prev.disabledPlugins;
        return {
          ...prev,
          ...res.settingsPatch,
          installedPlugins: mergedInstalled,
          disabledPlugins: mergedDisabled,
          accentOverrides: {
            ...prev.accentOverrides,
            ...res.accentPatch,
          },
          lunaline: {
            ...prev.lunaline,
            ...res.lunalinePatch,
          },
        };
      });
      showToast(
        res.diagnostics.length > 0
          ? `Applied init.lua (${res.appliedCount} directives, ${res.diagnostics.length} notice)`
          : `Sourced init.lua (${res.appliedCount} directives · ${res.keymaps.length} keymaps${requestedPlugins.length ? ` · ${requestedPlugins.length} plugins` : ''})`
      );
    },
    [initLuaFile, showToast]
  );

  const syncSettingsToLua = useCallback(() => {
    const generated = serializeSettingsToLua(settings, customKeymaps);
    if (initLuaFile) {
      setNodes((prev) =>
        prev.map((n) =>
          n.id === initLuaFile.id ? { ...n, content: generated, updatedAt: new Date().toISOString() } : n
        )
      );
      setSavedBaselines((prev) => ({ ...prev, [initLuaFile.id]: generated }));
      showToast('Synced IDE settings & plugins to .mindforge/init.lua');
    } else {
      const now = new Date().toISOString();
      const id = `file_${Date.now()}`;
      setNodes((prev) => [
        ...prev,
        { id, name: 'init.lua', kind: 'file', parentId: null, language: 'lua', content: generated, createdAt: now, updatedAt: now },
      ]);
      setSavedBaselines((prev) => ({ ...prev, [id]: generated }));
      showToast('Created init.lua from settings');
    }
  }, [settings, customKeymaps, initLuaFile, showToast]);

  const applySettingsJsonConfig = useCallback(
    (sourceOverride?: string) => {
      const jsonText = sourceOverride ?? settingsJsonFile?.content;
      if (!jsonText) {
        showToast('No .mindforge/settings.json found');
        return;
      }
      const res = importVsCodeSettingsJson(jsonText, settings);
      if (!res.ok) {
        showToast(res.error ?? 'Invalid settings.json syntax');
        return;
      }
      setSettings((prev) => {
        const installedSet = new Set(prev.installedPlugins);
        const disabledSet = new Set(prev.disabledPlugins);
        res.pluginAdditions.forEach((id) => {
          installedSet.add(id);
          disabledSet.delete(id);
        });
        res.pluginDisables.forEach((id) => disabledSet.add(id));
        return {
          ...prev,
          ...res.patch,
          installedPlugins: Array.from(installedSet),
          disabledPlugins: Array.from(disabledSet),
        };
      });
      const compatNote =
        res.unsupportedKeys.length > 0
          ? ` · ${res.unsupportedKeys.length} VS Code compat key${res.unsupportedKeys.length === 1 ? '' : 's'} preserved`
          : '';
      showToast(`Applied settings.json (${res.appliedKeys.length} setting${res.appliedKeys.length === 1 ? '' : 's'}${compatNote})`);
    },
    [settingsJsonFile, settings, showToast]
  );

  const syncSettingsToJson = useCallback(() => {
    const generated = serializeSettingsToVsCodeJson(settings);
    if (settingsJsonFile) {
      setNodes((prev) =>
        prev.map((n) =>
          n.id === settingsJsonFile.id ? { ...n, content: generated, updatedAt: new Date().toISOString() } : n
        )
      );
      setSavedBaselines((prev) => ({ ...prev, [settingsJsonFile.id]: generated }));
      showToast('Synced IDE settings to .mindforge/settings.json');
    } else {
      const now = new Date().toISOString();
      const mindforgeDir = nodes.find((n) => n.kind === 'folder' && n.name === '.mindforge' && n.parentId === null);
      const id = `file_settings_${Date.now()}`;
      setNodes((prev) => [
        ...prev,
        {
          id,
          name: 'settings.json',
          kind: 'file',
          parentId: mindforgeDir?.id ?? null,
          language: 'json',
          content: generated,
          createdAt: now,
          updatedAt: now,
        },
      ]);
      setSavedBaselines((prev) => ({ ...prev, [id]: generated }));
      showToast('Created .mindforge/settings.json');
    }
  }, [settings, settingsJsonFile, nodes, showToast]);

  const importInitLuaSource = useCallback(
    (luaSource: string) => {
      if (initLuaFile) {
        setNodes((prev) =>
          prev.map((n) =>
            n.id === initLuaFile.id ? { ...n, content: luaSource, updatedAt: new Date().toISOString() } : n
          )
        );
        setSavedBaselines((prev) => ({ ...prev, [initLuaFile.id]: luaSource }));
      } else {
        const now = new Date().toISOString();
        const mindforgeDir = nodes.find((n) => n.kind === 'folder' && n.name === '.mindforge' && n.parentId === null);
        const id = `file_lua_${Date.now()}`;
        setNodes((prev) => [
          ...prev,
          {
            id,
            name: 'init.lua',
            kind: 'file',
            parentId: mindforgeDir?.id ?? null,
            language: 'lua',
            content: luaSource,
            createdAt: now,
            updatedAt: now,
          },
        ]);
        setSavedBaselines((prev) => ({ ...prev, [id]: luaSource }));
      }
      applyLuaConfig(luaSource);
    },
    [initLuaFile, nodes, applyLuaConfig]
  );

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

  // Create file or directory — supports nested paths like "src/services/api.ts" with strict zero-duplicate guarantee
  const createNodeByPath = useCallback(
    (kind: 'file' | 'folder', parentId: string | null, rawName: string, initialContent?: string) => {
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
      const working = [...nodes];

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
      showToast(`Created ${fullPath}`);
      setEditorFocusSignal((s) => s + 1);
    },
    [nodes, settings.sqlDialect, activeFileId, cursor, bumpActivity, showToast]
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

  const closeTab = useCallback(
    (fileId: string) => {
      setClosedTabsHistory((prev) => [fileId, ...prev.filter((id) => id !== fileId)].slice(0, 25));
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.fileId === fileId);
        if (idx === -1) return prev;
        const next = prev.filter((t) => t.fileId !== fileId);
        if (activeFileId === fileId) {
          const fallback = next[Math.min(idx, next.length - 1)] ?? next[Math.max(0, idx - 1)];
          setActiveFileId(fallback?.fileId ?? null);
        }
        return next;
      });
    },
    [activeFileId]
  );

  const closeOtherTabs = useCallback((keepFileId: string) => {
    setTabs((prev) => {
      const removedIds = prev.filter((t) => t.fileId !== keepFileId).map((t) => t.fileId);
      if (removedIds.length > 0) {
        setClosedTabsHistory((hist) => [...removedIds.reverse(), ...hist].slice(0, 25));
      }
      return prev.filter((t) => t.fileId === keepFileId);
    });
    setActiveFileId(keepFileId);
    setAppMode('normal');
  }, []);

  const closeTabsToRight = useCallback(
    (anchorFileId: string) => {
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.fileId === anchorFileId);
        if (idx === -1 || idx >= prev.length - 1) return prev;
        const kept = prev.slice(0, idx + 1);
        const removedIds = prev.slice(idx + 1).map((t) => t.fileId);
        setClosedTabsHistory((hist) => [...removedIds.reverse(), ...hist].slice(0, 25));
        if (activeFileId && removedIds.includes(activeFileId)) {
          setActiveFileId(anchorFileId);
        }
        return kept;
      });
    },
    [activeFileId]
  );

  const closeSavedTabs = useCallback(() => {
    setTabs((prev) => {
      const next: OpenTab[] = [];
      const removedIds: string[] = [];
      for (const tab of prev) {
        const f = files.find((x) => x.id === tab.fileId);
        const isDirty =
          f !== undefined &&
          savedBaselines[tab.fileId] !== undefined &&
          savedBaselines[tab.fileId] !== f.content;
        if (isDirty) next.push(tab);
        else removedIds.push(tab.fileId);
      }
      if (removedIds.length > 0) {
        setClosedTabsHistory((hist) => [...removedIds.reverse(), ...hist].slice(0, 25));
      }
      if (activeFileId && !next.some((t) => t.fileId === activeFileId)) {
        setActiveFileId(next[0]?.fileId ?? null);
      }
      return next;
    });
  }, [files, savedBaselines, activeFileId]);

  const closeAllTabs = useCallback(() => {
    setTabs((prev) => {
      if (prev.length > 0) {
        setClosedTabsHistory((hist) => [...prev.map((t) => t.fileId).reverse(), ...hist].slice(0, 25));
      }
      return [];
    });
    setActiveFileId(null);
  }, []);

  const reopenClosedTab = useCallback(() => {
    const validTarget = closedTabsHistory.find(
      (id) => !tabs.some((t) => t.fileId === id) && files.some((f) => f.id === id)
    );
    if (!validTarget) {
      showToast('No recently closed tabs to reopen');
      return;
    }
    setClosedTabsHistory((prev) => prev.filter((id) => id !== validTarget));
    openFileById(validTarget);
  }, [closedTabsHistory, tabs, files, openFileById, showToast]);

  const reorderTabs = useCallback((fromIndex: number, toIndex: number) => {
    setTabs((prev) => {
      if (fromIndex < 0 || fromIndex >= prev.length || toIndex < 0 || toIndex >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  }, []);

  const openInSplitPane = useCallback((fileId: string) => {
    setSplitFileId(fileId);
    setSplitCursor(0);
    setActivePane('split');
    setAppMode('normal');
    setSplitFocusSignal((s) => s + 1);
  }, []);

  const toggleSplitEditor = useCallback(() => {
    if (splitFileId) {
      setSplitFileId(null);
      setActivePane('primary');
      setEditorFocusSignal((s) => s + 1);
      return;
    }
    if (!activeFileId) return;
    const otherTab = tabs.find((t) => t.fileId !== activeFileId);
    const targetId = otherTab?.fileId ?? activeFileId;
    setSplitFileId(targetId);
    setSplitCursor(0);
    setActivePane('split');
    setAppMode('normal');
    setSplitFocusSignal((s) => s + 1);
  }, [splitFileId, activeFileId, tabs]);

  const swapSplitPanes = useCallback(() => {
    if (!activeFileId || !splitFileId) return;
    const prevPrimary = activeFileId;
    const prevSplit = splitFileId;
    setActiveFileId(prevSplit);
    setSplitFileId(prevPrimary);
    setEditorFocusSignal((s) => s + 1);
  }, [activeFileId, splitFileId]);

  const startSplitResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const container = splitContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(0.24, Math.min(0.76, (ev.clientX - rect.left) / Math.max(1, rect.width)));
      setSplitRatio(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, []);

  const recordFileSnapshot = useCallback((fileId: string, content: string, label: string) => {
    setFileHistory((prev) => appendFileSnapshot(prev, fileId, content, label));
  }, []);

  const toggleBreakpoint = useCallback((fileId: string, line1Based: number) => {
    setBreakpointsByFile((prev) => {
      const cur = prev[fileId] ?? [];
      const exists = cur.includes(line1Based);
      const next = exists ? cur.filter((l) => l !== line1Based) : [...cur, line1Based].sort((a, b) => a - b);
      return { ...prev, [fileId]: next };
    });
  }, []);

  const clearBreakpointsForFile = useCallback((fileId: string) => {
    setBreakpointsByFile((prev) => ({ ...prev, [fileId]: [] }));
  }, []);

  const startPythonDebug = useCallback(
    (targetFile?: FileWithPath | null) => {
      const fileToDebug = targetFile ?? activeFile;
      if (!fileToDebug || fileToDebug.language !== 'python') {
        showToast('Open a Python (.py) file to start debugging');
        return;
      }
      const trace = tracePythonSnippet(fileToDebug.content, fileToDebug.path, files, activeDatabase);
      const bps = new Set(breakpointsByFile[fileToDebug.id] ?? []);
      let initialStep = 0;
      if (bps.size > 0 && trace.steps.length > 0) {
        const hitIdx = trace.steps.findIndex((s) => bps.has(s.line));
        if (hitIdx !== -1) initialStep = hitIdx;
      }
      setRightPaneOpen(false);
      setDebugSession({ fileId: fileToDebug.id, trace, stepIndex: initialStep });
      if (!trace.ok && trace.error) {
        showToast(`Debugger hit ${trace.error.kind} on line ${trace.error.line}`);
      } else if (trace.steps.length === 0) {
        showToast('No executable statements traced');
      } else {
        const pausedLine = trace.steps[initialStep]?.line ?? 1;
        showToast(`Debugger paused at line ${pausedLine} (${trace.steps.length} steps)`);
      }
    },
    [activeFile, files, breakpointsByFile, showToast]
  );

  const debugContinue = useCallback(() => {
    setDebugSession((prev) => {
      if (!prev || prev.trace.steps.length === 0) return prev;
      const bps = new Set(breakpointsByFile[prev.fileId] ?? []);
      for (let i = prev.stepIndex + 1; i < prev.trace.steps.length; i++) {
        if (bps.has(prev.trace.steps[i].line)) {
          return { ...prev, stepIndex: i };
        }
      }
      return { ...prev, stepIndex: prev.trace.steps.length - 1 };
    });
  }, [breakpointsByFile]);

  const debugStepInto = useCallback(() => {
    setDebugSession((prev) => {
      if (!prev || prev.trace.steps.length === 0) return prev;
      return { ...prev, stepIndex: Math.min(prev.stepIndex + 1, prev.trace.steps.length - 1) };
    });
  }, []);

  const debugStepOver = useCallback(() => {
    setDebugSession((prev) => {
      if (!prev || prev.trace.steps.length === 0) return prev;
      const curDepth = prev.trace.steps[prev.stepIndex]?.depth ?? 0;
      for (let i = prev.stepIndex + 1; i < prev.trace.steps.length; i++) {
        if (prev.trace.steps[i].depth <= curDepth) {
          return { ...prev, stepIndex: i };
        }
      }
      return { ...prev, stepIndex: prev.trace.steps.length - 1 };
    });
  }, []);

  const debugStepOut = useCallback(() => {
    setDebugSession((prev) => {
      if (!prev || prev.trace.steps.length === 0) return prev;
      const curDepth = prev.trace.steps[prev.stepIndex]?.depth ?? 0;
      if (curDepth <= 0) return { ...prev, stepIndex: prev.trace.steps.length - 1 };
      for (let i = prev.stepIndex + 1; i < prev.trace.steps.length; i++) {
        if (prev.trace.steps[i].depth < curDepth) {
          return { ...prev, stepIndex: i };
        }
      }
      return { ...prev, stepIndex: prev.trace.steps.length - 1 };
    });
  }, []);

  const debugStepBack = useCallback(() => {
    setDebugSession((prev) => {
      if (!prev) return prev;
      return { ...prev, stepIndex: Math.max(0, prev.stepIndex - 1) };
    });
  }, []);

  const debugJumpToLine = useCallback(
    (line1Based: number) => {
      const targetId = debugSession?.fileId ?? activeFileId;
      const targetFile = files.find((f) => f.id === targetId);
      if (!targetFile) return;
      const fileLines = targetFile.content.split('\n');
      const clamped = Math.max(1, Math.min(line1Based, fileLines.length));
      let offset = 0;
      for (let i = 0; i < clamped - 1; i++) offset += fileLines[i].length + 1;
      setAppMode('normal');
      if (targetFile.id === activeFileId) {
        setCursor(offset);
        setEditorFocusSignal((s) => s + 1);
      } else if (targetFile.id === splitFileId) {
        setSplitCursor(offset);
        setSplitFocusSignal((s) => s + 1);
      } else {
        openFileById(targetFile.id);
        setCursor(offset);
      }
    },
    [debugSession?.fileId, activeFileId, splitFileId, files, openFileById]
  );

  const copyPathToClipboard = useCallback(
    (path: string) => {
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(path);
      }
      showToast(`Copied path: ${path}`);
    },
    [showToast]
  );

  const handleRenameNode = useCallback(
    (id: string, rawNewName: string) => {
      const cleanName = sanitizeNodeName(rawNewName);
      if (!cleanName) {
        showToast('Invalid file or folder name');
        return;
      }
      const target = nodes.find((n) => n.id === id);
      if (!target) return;
      if (target.name === cleanName) return;
      if (hasSiblingWithName(cleanName, target.parentId, nodes, id)) {
        showToast(`"${cleanName}" already exists in this folder`);
        return;
      }
      setNodes((prev) => {
        const next = prev.map((n) =>
          n.id === id
            ? {
                ...n,
                name: cleanName,
                language: n.kind === 'file' ? inferLanguageFromName(cleanName) : undefined,
                updatedAt: new Date().toISOString(),
              }
            : n
        );
        setTabs((prevTabs) =>
          prevTabs.map((t) => {
            const path = buildNodePath(t.fileId, next);
            const node = next.find((x) => x.id === t.fileId);
            return node ? { ...t, title: node.name, path } : t;
          })
        );
        return next;
      });
      showToast(`Renamed to "${cleanName}"`);
    },
    [nodes, showToast]
  );

  const handleDeleteNodes = useCallback(
    (ids: string[]) => {
      const toRemove = new Set<string>();
      for (const id of ids) {
        for (const descId of collectDescendantIds(id, nodes)) {
          toRemove.add(descId);
        }
      }
      if (toRemove.size === 0) return;
      setNodes((prev) => prev.filter((n) => !toRemove.has(n.id)));
      setTabs((prev) => {
        const next = prev.filter((t) => !toRemove.has(t.fileId));
        if (activeFileId && toRemove.has(activeFileId)) {
          setActiveFileId(next[0]?.fileId ?? null);
        }
        return next;
      });
      if (splitFileId && toRemove.has(splitFileId)) setSplitFileId(null);
      showToast(
        ids.length > 1
          ? `Deleted ${ids.length} selected items (${toRemove.size} total nodes)`
          : 'Deleted from workspace'
      );
    },
    [nodes, activeFileId, splitFileId, showToast]
  );

  const handleMoveNodes = useCallback(
    (dragIds: string[], targetParentId: string | null) => {
      const next = moveNodesToParent(dragIds, targetParentId, nodes);
      if (next === nodes) {
        showToast('Skipped move — an item with the same name already exists there');
        return;
      }
      setNodes(next);
      setTabs((prevTabs) =>
        prevTabs.map((t) => {
          const path = buildNodePath(t.fileId, next);
          const node = next.find((x) => x.id === t.fileId);
          return node ? { ...t, title: node.name, path } : t;
        })
      );
      const targetName = targetParentId
        ? next.find((n) => n.id === targetParentId)?.name ?? 'folder'
        : 'workspace root';
      showToast(`Moved ${dragIds.length} item${dragIds.length === 1 ? '' : 's'} to ${targetName}`);
    },
    [nodes, showToast]
  );

  const handleReplaceInFiles = useCallback(
    (updates: Array<{ fileId: string; nextContent: string; count: number }>) => {
      if (updates.length === 0) return;
      const byId = new Map(updates.map((u) => [u.fileId, u.nextContent]));
      const totalHits = updates.reduce((sum, u) => sum + u.count, 0);
      const nowIso = new Date().toISOString();
      // Record pre-replace history snapshots so every bulk replace is undoable
      setFileHistory((prevHist) => {
        let nextHist = prevHist;
        for (const n of latestNodesRef.current) {
          if (byId.has(n.id) && n.kind === 'file') {
            nextHist = appendFileSnapshot(nextHist, n.id, n.content ?? '', 'Before replace');
          }
        }
        return nextHist;
      });
      setNodes((prev) =>
        prev.map((n) => (byId.has(n.id) ? { ...n, content: byId.get(n.id)!, updatedAt: nowIso } : n))
      );
      showToast(
        `Replaced ${totalHits} occurrence${totalHits === 1 ? '' : 's'} across ${updates.length} file${updates.length === 1 ? '' : 's'}`
      );
    },
    [showToast]
  );

  const handleDuplicateNodes = useCallback(
    (nodeIds: string[]) => {
      let latestCreated: WorkspaceNode | null = null;
      setNodes((prev) => {
        let working = prev;
        for (const id of nodeIds) {
          const res = duplicateNodeSubtree(id, working);
          working = res.nextNodes;
          if (res.createdRoot) latestCreated = res.createdRoot;
        }
        return working;
      });
      if (nodeIds.length === 1 && latestCreated && (latestCreated as WorkspaceNode).kind === 'file') {
        const createdFile = latestCreated as WorkspaceNode;
        setSavedBaselines((prev) => ({ ...prev, [createdFile.id]: createdFile.content ?? '' }));
      }
      showToast(`Duplicated ${nodeIds.length} item${nodeIds.length === 1 ? '' : 's'}`);
    },
    [showToast]
  );

  const handleResizeSidebar = useCallback(
    (nextWidth: number) => updateSettings({ sidebarWidth: nextWidth }),
    [updateSettings]
  );

  const handleCreateSidebarNode = useCallback(
    (kind: 'file' | 'folder', parentId: string | null, name: string) => {
      createNodeByPath(kind, parentId, name);
    },
    [createNodeByPath]
  );

  const handleOpenExcludeSettings = useCallback(() => {
    setSettingsInitialSection('exclusions');
    setAppMode('settings');
  }, []);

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

  const appendTerminalEntry = useCallback(
    (text: string, kind: TerminalEntry['kind'] = 'output') => {
      setTerminalEntries((prev) => [
        ...prev.slice(-180),
        { id: `term_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, kind, text },
      ]);
    },
    []
  );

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

  const handleStopPython = useCallback(() => {
    const stopped = cancelActivePythonRun();
    if (stopped) {
      setIsRunningPython(false);
      showToast('Python execution stopped');
    }
  }, [showToast]);

  const runPythonFileAsync = useCallback(
    async (source: string, filePath: string) => {
      setTerminalOpen(true);
      setTerminalTab('console');
      setIsRunningPython(true);
      try {
        const result = await runPythonInWorker(source, filePath, files, activeDatabase);
        appendTerminalEntry(result.output, result.ok ? 'output' : 'error');
      } finally {
        setIsRunningPython(false);
      }
    },
    [files, activeDatabase, appendTerminalEntry]
  );

  const runQuickSql = useCallback(
    (sqlText: string, label = 'interactive.sql') => {
      setTerminalOpen(true);
      const dialect = activeDatabase?.dialect ?? settings.sqlDialect ?? 'postgresql';
      const result = runSqlScript(sqlText, dialect, label, {
        connId: activeDatabase?.id ?? 'default',
        connectionName: activeDatabase?.name,
        readOnly: activeDatabase?.readOnly,
        autoLimit: settings.sqlAutoLimit,
      });
      const tag =
        dialect === 'postgresql'
          ? 'psql'
          : dialect === 'mariadb'
            ? 'mariadb'
            : dialect === 'mysql'
              ? 'mysql'
              : 'sqlite3';
      const header = result.ok
        ? `▶ ${tag} ${label} (${result.elapsedMs}ms · ${result.rowCount} row${result.rowCount === 1 ? '' : 's'})`
        : `✖ ${tag} ${label} (${result.elapsedMs}ms)`;
      appendTerminalEntry(`${header}\n${result.output}`, result.ok ? 'output' : 'error');
      if (result.resultSets.length > 0) {
        setSqlResultSets(result.resultSets);
        setTerminalTab('sql');
      } else {
        setTerminalTab('console');
      }
    },
    [activeDatabase, settings.sqlDialect, settings.sqlAutoLimit, appendTerminalEntry]
  );

  // Unified Python (off-thread Web Worker) + SQL (with Interactive Data Grid) + JS/TS + Lua runner
  const runActiveCodeFile = useCallback(() => {
    setTerminalOpen(true);
    if (!activeFile) {
      setTerminalTab('console');
      appendTerminalEntry('Open a .py, .sql, .js, or .lua file to run it.', 'info');
      return;
    }
    if (activeFile.language === 'python') {
      void runPythonFileAsync(activeFile.content, activeFile.path);
      return;
    }
    if (activeFile.language === 'sql') {
      runQuickSql(activeFile.content, activeFile.path);
      return;
    }
    if (activeFile.language === 'lua') {
      applyLuaConfig(activeFile.content);
      setTerminalTab('console');
      appendTerminalEntry(`▶ Sourced ${activeFile.path} into live IDE configuration.`, 'info');
      return;
    }
    if (activeFile.language !== 'javascript' && activeFile.language !== 'typescript') {
      setTerminalTab('console');
      appendTerminalEntry(`Open a .py, .sql, .js, .ts, or .lua file to execute it.`, 'info');
      return;
    }
    setTerminalTab('console');
    const startMs = performance.now();
    const logs: string[] = [];
    const fmtArg = (a: unknown) => (typeof a === 'object' && a !== null ? JSON.stringify(a, null, 2) : String(a));
    const mockConsole = {
      log: (...args: unknown[]) => logs.push(args.map(fmtArg).join(' ')),
      info: (...args: unknown[]) => logs.push(args.map(fmtArg).join(' ')),
      warn: (...args: unknown[]) => logs.push('[warn] ' + args.map(fmtArg).join(' ')),
      error: (...args: unknown[]) => logs.push('[error] ' + args.map(fmtArg).join(' ')),
      table: (data: unknown) => logs.push(JSON.stringify(data, null, 2)),
    };
    try {
      let runnable = activeFile.content
        .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
        .replace(/\bexport\s+(default\s+)?/g, '');
      if (activeFile.language === 'typescript') {
        runnable = runnable
          .replace(/^\s*(?:interface|type)\s+[A-Za-z_][A-Za-z0-9_]*(?:<[^>]+>)?\s*(?:=\s*[^;]+;|\{[\s\S]*?\})/gm, '')
          .replace(/(:\s*[A-Za-z_][A-Za-z0-9_<>\[\]|&\s.?]*)(?=\s*[,)=;])/g, '')
          .replace(/\s+as\s+[A-Za-z_][A-Za-z0-9_<>\[\]|&]+/g, '');
      }
      const fn = new Function('console', runnable);
      fn(mockConsole);
      const elapsed = Math.max(1, Math.round(performance.now() - startMs));
      const runnerTag = activeFile.language === 'typescript' ? 'tsx' : 'node';
      appendTerminalEntry(
        `▶ ${runnerTag} ${activeFile.path}  ·  ${elapsed}ms  ·  exit 0\n${logs.length ? logs.join('\n') : '(completed cleanly · no stdout)'}`,
        'output'
      );
    } catch (err) {
      const elapsed = Math.max(1, Math.round(performance.now() - startMs));
      const runnerTag = activeFile.language === 'typescript' ? 'tsx' : 'node';
      appendTerminalEntry(
        `✖ ${runnerTag} ${activeFile.path}  ·  ${elapsed}ms  ·  exit 1\n${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`,
        'error'
      );
    }
  }, [activeFile, runPythonFileAsync, runQuickSql, applyLuaConfig, appendTerminalEntry]);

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
  const executeCommand = useCallback(
    (rawInput: string) => {
      const clean = rawInput.replace(/^:/, '').trim();
      if (!clean) return;
      setCmdHistory((prev) => [clean, ...prev.filter((h) => h !== clean)].slice(0, 200));

      const parts = clean.split(/\s+/);
      const cmd = parts[0].toLowerCase();
      const arg = parts.slice(1).join(' ').trim();

      switch (cmd) {
        case 'w':
        case 'write':
          saveWorkspace(nodes);
          if (activeFile) {
            setSavedBaselines((prev) => ({ ...prev, [activeFile.id]: activeFile.content }));
          }
          if (activeFile?.path.toLowerCase().endsWith('init.lua')) {
            applyLuaConfig(activeFile.content);
          } else if (activeFile?.path.toLowerCase().endsWith('settings.json')) {
            applySettingsJsonConfig(activeFile.content);
          } else {
            showToast(`Saved ${activeFile?.path ?? 'workspace'}`);
          }
          break;
        case 'q':
        case 'quit':
          if (appMode !== 'normal') setAppMode('normal');
          else if (activeFileId) closeTab(activeFileId);
          break;
        case 'wq':
        case 'x':
          saveWorkspace(nodes);
          if (activeFile) {
            setSavedBaselines((prev) => ({ ...prev, [activeFile.id]: activeFile.content }));
          }
          if (activeFile?.path.toLowerCase().endsWith('init.lua')) applyLuaConfig(activeFile.content);
          else if (activeFile?.path.toLowerCase().endsWith('settings.json')) applySettingsJsonConfig(activeFile.content);
          if (activeFileId) closeTab(activeFileId);
          break;
        case 'new':
          if (arg) createNodeByPath('file', null, arg);
          else setCreateRequest({ kind: 'file', parentId: null, parentPath: '' });
          break;
        case 'mkdir':
          if (arg) createNodeByPath('folder', null, arg);
          else setCreateRequest({ kind: 'folder', parentId: null, parentPath: '' });
          break;
        case 'r':
        case 'rename':
          if (!activeFile) break;
          if (arg) handleRenameNode(activeFile.id, arg);
          else setRenameTarget(activeFile);
          break;
        case 'd':
        case 'delete':
          if (activeFile) setDeleteTargets([activeFile]);
          break;
        case 'lua':
          if (initLuaFile) openFileById(initLuaFile.id);
          else createNodeByPath('file', null, '.mindforge/init.lua', serializeSettingsToLua(settings, customKeymaps));
          break;
        case 'settings-json':
        case 'json':
          if (settingsJsonFile) openFileById(settingsJsonFile.id);
          else createNodeByPath('file', null, '.mindforge/settings.json', serializeSettingsToVsCodeJson(settings));
          break;
        case 'update':
        case 'updates':
          setUpdateWizardOpen(true);
          break;
        case 'source':
          if (activeFile?.path.toLowerCase().endsWith('settings.json')) applySettingsJsonConfig(activeFile.content);
          else applyLuaConfig();
          break;
        case 'plugins':
        case 'marketplace':
          setAppMode((m) => (m === 'marketplace' ? 'normal' : 'marketplace'));
          break;
        case 'run':
          runActiveCodeFile();
          break;
        case 'format':
          if (activeFile?.language === 'python') {
            const formatted = formatPythonCode(activeFile.content);
            handleChangeContent(formatted, Math.min(cursor, formatted.length));
            showToast('Formatted Python with Black Formatter (PEP 8)');
          } else if (activeFile?.language === 'sql') {
            const formatted = formatSqlCode(activeFile.content, settings.sqlFormatUppercase ?? true);
            handleChangeContent(formatted, Math.min(cursor, formatted.length));
            showToast(`Formatted SQL (${(settings.sqlDialect ?? 'postgresql').toUpperCase()})`);
          } else {
            showToast('Open a .py or .sql file to format');
          }
          break;
        case 'db':
        case 'database':
        case 'databases':
          setSettingsInitialSection('databases');
          setAppMode('settings');
          break;
        case 'sql': {
          const low = arg.toLowerCase();
          const map: Record<string, SqlDialect> = {
            pg: 'postgresql',
            postgres: 'postgresql',
            postgresql: 'postgresql',
            maria: 'mariadb',
            mariadb: 'mariadb',
            mysql: 'mysql',
            sqlite: 'sqlite',
            sqlite3: 'sqlite',
          };
          const next = map[low];
          if (next) {
            updateSettings({ sqlDialect: next });
            showToast(`SQL Dialect set to ${next.toUpperCase()}`);
          } else {
            const order: SqlDialect[] = ['postgresql', 'mariadb', 'mysql', 'sqlite'];
            const idx = order.indexOf(settings.sqlDialect ?? 'postgresql');
            const cycled = order[(idx + 1) % order.length];
            updateSettings({ sqlDialect: cycled });
            showToast(`SQL Dialect switched to ${cycled.toUpperCase()}`);
          }
          break;
        }
        case 'keys':
        case 'keybindings':
          setSettingsInitialSection('keybindings');
          setAppMode('settings');
          break;
        case 'vscode':
        case 'import':
          setSettingsInitialSection('vscode');
          setAppMode('settings');
          break;
        case 'exclude':
        case 'ignore':
        case 'exclusions':
          setSettingsInitialSection('exclusions');
          setAppMode('settings');
          break;
        case 'zoom': {
          const low = arg.toLowerCase();
          if (low === 'in' || low === '+') {
            handleAdjustZoom(0.1);
            showToast('Zoomed in');
          } else if (low === 'out' || low === '-') {
            handleAdjustZoom(-0.1);
            showToast('Zoomed out');
          } else if (low === 'reset' || low === '100' || low === '100%' || !low) {
            handleAdjustZoom('reset');
            showToast('Zoom reset to 100%');
          } else {
            const pct = Number(low.replace('%', ''));
            if (!Number.isNaN(pct) && pct >= 70 && pct <= 200) {
              updateSettings({ zoomLevel: Math.round((pct / 100) * 10) / 10 });
              showToast(`Zoom set to ${Math.round(pct)}%`);
            } else {
              showToast('Usage: :zoom in | out | reset | 70-200');
            }
          }
          break;
        }
        case 'graph':
          setAppMode((m) => (m === 'graph' ? 'normal' : 'graph'));
          break;
        case 'export':
          exportActiveFile();
          break;
        case 'backup':
          exportVaultJson();
          break;
        case 'theme': {
          const parsed = parseThemeKind(arg);
          if (parsed) {
            updateSettings({ themeKind: parsed, accentOverrides: { accent: null, text: null } });
            showToast(`Theme: ${parsed}`);
          } else {
            showToast('Try: ayu, tokyonight, dracula, catppuccin, nord, gruvbox, kanagawa');
          }
          break;
        }
        case 'font': {
          const low = arg.toLowerCase();
          const font: EditorFont | null = low.includes('fira') ? 'Fira Code' : low.includes('victor') ? 'Victor Mono' : low.includes('jet') ? 'JetBrains Mono' : null;
          if (font) { updateSettings({ fontFamily: font }); showToast(`Font: ${font}`); }
          else showToast('Fonts: jetbrains, fira, victor');
          break;
        }
        case 'caret': {
          const valid: CaretKind[] = ['block', 'beam', 'underline', 'candle', 'fire', 'water', 'snow', 'neon', 'rainbow', 'electric', 'comet', 'matrix', 'ice', 'glitch', 'heartbeat'];
          if (valid.includes(arg.toLowerCase() as CaretKind)) {
            updateSettings({ caretKind: arg.toLowerCase() as CaretKind });
            showToast(`Caret: ${arg.toLowerCase()}`);
          }
          break;
        }
        case 'luna': {
          const valid: LunaStyle[] = ['pill', 'powerline', 'floating', 'minimal'];
          if (valid.includes(arg.toLowerCase() as LunaStyle)) {
            updateSettings({ lunaline: { ...settings.lunaline, style: arg.toLowerCase() as LunaStyle } });
            showToast(`LunaLine: ${arg.toLowerCase()}`);
          }
          break;
        }
        case 'sound': {
          const sp = parseSoundProfile(arg);
          if (sp) { updateSettings({ soundProfile: sp }); showToast(`Sound: ${sp}`); }
          break;
        }
        case 'settings':
          setSettingsInitialSection('appearance');
          setAppMode((m) => (m === 'settings' ? 'normal' : 'settings'));
          break;
        case 'preview':
          setSplitFileId(null);
          setRightPaneTab('preview');
          setRightPaneOpen(true);
          break;
        case 'links':
        case 'backlinks':
          setSplitFileId(null);
          setRightPaneTab('links');
          setRightPaneOpen(true);
          break;
        case 'outline':
          setSplitFileId(null);
          setRightPaneTab('outline');
          setRightPaneOpen(true);
          break;
        case 'ai':
          setSplitFileId(null);
          if (rightPaneOpen && rightPaneTab === 'ai') setRightPaneOpen(false);
          else { setRightPaneTab('ai'); setRightPaneOpen(true); }
          break;
        case 'sidebar':
          updateSettings({ sidebarOpen: !settings.sidebarOpen });
          break;
        case 'term':
          setTerminalOpen((v) => !v);
          break;
        case 'doc':
          setAppMode('doc');
          break;
        case 'help':
          setAppMode('help');
          break;
        case 'stats':
          setAppMode('stats');
          break;
        case 'zen':
          updateSettings({ zenMode: !settings.zenMode });
          break;
        case 'live':
          updateSettings({ inlineMode: true });
          showToast('Live Inline Markdown enabled');
          break;
        case 'raw':
          updateSettings({ inlineMode: false });
          showToast('Raw Syntax mode enabled');
          break;
        case 'noh':
          setVim((v) => ({ ...v, searchQuery: '' }));
          showToast('Cleared search');
          break;
        case 'mode':
          if (arg === 'vim' || arg === 'hybrid') {
            updateSettings({ editorInputMode: arg });
            showToast(`Mode: ${arg}`);
          }
          break;
        case 'set':
          if (arg === 'nu' || arg === 'number') updateSettings({ showLineNumbers: true });
          else if (arg === 'nonu') updateSettings({ showLineNumbers: false });
          else if (arg === 'rnu' || arg === 'relativenumber') updateSettings({ relativeLineNumbers: !settings.relativeLineNumbers });
          else if (arg === 'showcmd') updateSettings({ showCmdHud: true });
          else if (arg === 'noshowcmd') updateSettings({ showCmdHud: false });
          break;
        case 'scans':
          setAppMode('scan_history');
          break;
        case 'scan': {
          const tokens = arg.split(/\s+/).filter(Boolean);
          const url = tokens.find((t) => !t.startsWith('--'));
          if (!url) setAppMode('scan_report');
          else void runWebScan(url, { full: tokens.includes('--full'), probeForms: tokens.includes('--probe-forms'), note: '' });
          break;
        }
        default:
          showToast(`Unknown command: :${cmd}`);
      }
    },
    [
      nodes,
      activeFile,
      activeFileId,
      appMode,
      initLuaFile,
      settingsJsonFile,
      settings,
      customKeymaps,
      rightPaneOpen,
      rightPaneTab,
      applyLuaConfig,
      applySettingsJsonConfig,
      closeTab,
      createNodeByPath,
      handleRenameNode,
      handleAdjustZoom,
      runActiveCodeFile,
      openFileById,
      exportActiveFile,
      exportVaultJson,
      updateSettings,
      runWebScan,
      showToast,
    ]
  );

  // Interactive Terminal REPL command dispatcher
  const handleTerminalCommand = useCallback(
    async (rawCmd: string) => {
      const trimmed = rawCmd.trim();
      if (!trimmed) return;
      appendTerminalEntry(`$ ${trimmed}`, 'command');

      if (trimmed.startsWith(':')) {
        executeCommand(trimmed);
        return;
      }

      const [verbRaw, ...rest] = trimmed.split(/\s+/);
      const verb = verbRaw.toLowerCase();
      const arg = trimmed.slice(verbRaw.length).trim();

      if (verb === 'clear' || verb === 'cls') {
        setTerminalEntries([]);
        return;
      }

      if (verb === 'help' || verb === '?') {
        appendTerminalEntry(
          [
            'Interactive MF Console Commands:',
            '  ls [prefix]         List workspace files (click any path:line in output to jump)',
            '  cat <file>          Print file contents with line numbers',
            '  grep <pattern>      Search workspace off-thread via Web Worker (clickable file:line)',
            '  python <file.py>    Run a Python file in the cancelable Web Worker',
            '  py <expr/stmt>      Evaluate a Python 3 snippet immediately (REPL)',
            '  sql <query>         Run SQL on active database and populate the SQL Results Grid',
            '  npm test            Run workspace tests (or native npm test inside Tauri desktop)',
            '  npm run <script>    Run dev, test, publish, lint, build, tauri:dev, tauri:build',
            '  db                  Show active database connection & tables',
            '  reset-db            Reset sandbox tables for active database connection',
            '  pwd / clear         Print workspace root or clear console',
            '  :<cmd>              Run any IDE colon command (e.g. :graph, :settings, :run)',
          ].join('\n'),
          'info'
        );
        return;
      }

      if (verb === 'pwd') {
        appendTerminalEntry('/workspace (MF Virtual Workspace)', 'info');
        return;
      }

      if (verb === 'ls') {
        const prefix = arg.toLowerCase();
        const matching = files.filter((f) => !prefix || f.path.toLowerCase().includes(prefix));
        appendTerminalEntry(
          matching.length > 0
            ? matching.map((f) => `${f.path}:1  (${f.content.split('\n').length}L)`).join('\n')
            : `No files matching "${arg}".`,
          'output'
        );
        return;
      }

      if (verb === 'cat') {
        if (!arg) {
          appendTerminalEntry('Usage: cat <file-path>', 'error');
          return;
        }
        const norm = arg.toLowerCase();
        const found =
          files.find((f) => f.path.toLowerCase() === norm) ??
          files.find((f) => f.name.toLowerCase() === norm) ??
          files.find((f) => f.path.toLowerCase().includes(norm));
        if (!found) {
          appendTerminalEntry(`cat: ${arg}: No such file in workspace`, 'error');
          return;
        }
        const preview = found.content
          .split('\n')
          .slice(0, 80)
          .map((l, idx) => `${String(idx + 1).padStart(3, ' ')} | ${l}`)
          .join('\n');
        appendTerminalEntry(`${found.path}:1\n${preview}`, 'output');
        return;
      }

      if (verb === 'grep') {
        if (!arg) {
          appendTerminalEntry('Usage: grep <pattern>', 'error');
          return;
        }
        const res = await searchWorkspaceInWorker(files, arg, { maxMatches: 80 });
        if (res.error) {
          appendTerminalEntry(`grep error: ${res.error}`, 'error');
          return;
        }
        if (res.hits.length === 0) {
          appendTerminalEntry(`No matches for "${arg}" across ${files.length} files.`, 'info');
          return;
        }
        appendTerminalEntry(
          res.hits.map((h) => `${h.filePath}:${h.line}  ${h.preview}`).join('\n'),
          'output'
        );
        return;
      }

      if (verb === 'db') {
        const dialect = activeDatabase?.dialect ?? settings.sqlDialect ?? 'postgresql';
        const meta = SQL_DIALECT_META[dialect];
        appendTerminalEntry(
          `Active DB: ${activeDatabase?.name ?? 'Default Sandbox'} (${meta.label} · driver: ${meta.pythonDriver})\nBanner: ${meta.versionBanner}`,
          'info'
        );
        return;
      }

      if (verb === 'reset-db') {
        resetSqlSandboxDb(activeDatabase?.id ?? 'default');
        setSqlResultSets([]);
        appendTerminalEntry('Sandbox database tables reset to initial seed state.', 'info');
        return;
      }

      if (verb === 'sql') {
        if (!arg) {
          appendTerminalEntry('Usage: sql SELECT * FROM users;', 'error');
          return;
        }
        runQuickSql(arg, 'console.sql');
        return;
      }

      if (verb === 'py') {
        if (!arg) {
          appendTerminalEntry('Usage: py <expression or statement>  (e.g. py sum(x*x for x in range(10)))', 'error');
          return;
        }
        const looksLikeStmt = /^(print\b|for\b|if\b|while\b|def\b|class\b|import\b|from\b|with\b|[A-Za-z_]\w*\s*=[^=])/.test(arg);
        const snippet = looksLikeStmt ? arg : `print(${arg})`;
        await runPythonFileAsync(snippet, '<repl>');
        return;
      }

      if (verb === 'python' || verb === 'python3') {
        const target = rest.join(' ').trim();
        const found = target
          ? files.find((f) => f.path.toLowerCase() === target.toLowerCase()) ??
            files.find((f) => f.name.toLowerCase() === target.toLowerCase())
          : activeFile?.language === 'python'
            ? activeFile
            : null;
        if (!found) {
          appendTerminalEntry(
            target ? `python: can't open file '${target}'` : 'Usage: python <file.py> (or open a .py file)',
            'error'
          );
          return;
        }
        await runPythonFileAsync(found.content, found.path);
        return;
      }

      if (verb === 'npm' && !isTauriRuntime()) {
        const sub = (rest[0] ?? '').toLowerCase();
        const script = sub === 'run' ? (rest[1] ?? '').toLowerCase() : sub;

        if (script === 'test' || script === 't') {
          const suite = discoverWorkspaceTests(files);
          if (suite.length === 0) {
            appendTerminalEntry(
              'No workspace tests found (`def test_*` in .py or `test(...)` in .js/.ts). Open the Test Runner sidebar to create a starter test file, or run `npm test` in your shell for the project test suite.',
              'info'
            );
            return;
          }
          appendTerminalEntry(`Running ${suite.length} discovered workspace test(s)…`, 'info');
          let passed = 0;
          let failed = 0;
          for (const testCase of suite) {
            const file = files.find((f) => f.id === testCase.fileId);
            if (!file) continue;
            setTestResultsById((prev) => ({
              ...prev,
              [testCase.id]: { testId: testCase.id, status: 'running', durationMs: 0 },
            }));
            const res = await executeDiscoveredTest(testCase, file, files, activeDatabase);
            setTestResultsById((prev) => ({ ...prev, [testCase.id]: res }));
            if (res.status === 'pass') {
              passed++;
              appendTerminalEntry(`  PASS ${testCase.filePath}:${testCase.line} ${testCase.name} (${res.durationMs}ms)`, 'output');
            } else {
              failed++;
              appendTerminalEntry(
                `  FAIL ${testCase.filePath}:${res.errorLine ?? testCase.line} ${testCase.name}\n       ${res.error ?? 'Assertion failed'}`,
                'error'
              );
            }
          }
          appendTerminalEntry(
            `Test summary: ${passed} passed, ${failed} failed (${suite.length} total).`,
            failed > 0 ? 'error' : 'info'
          );
          return;
        }

        if (script === 'dev' || script === 'start') {
          try {
            const res = await fetch('/api/health');
            const data = (await res.json()) as { ok?: boolean; app?: string };
            appendTerminalEntry(
              data.ok
                ? `Dev server active (${data.app ?? 'mindforge-web'}) on ${window.location.origin}.`
                : 'Dev server responded with non-OK status.',
              data.ok ? 'output' : 'error'
            );
          } catch {
            appendTerminalEntry('Dev server health check failed. Start locally with `npm run dev`.', 'error');
          }
          return;
        }

        if (script === 'publish' || script === 'release') {
          try {
            const res = await fetch('/api/release');
            const data = (await res.json()) as { version?: string; channel?: string; repository?: string };
            appendTerminalEntry(
              [
                `Release pipeline ready (current v${data.version ?? '0.1.14'} · ${data.channel ?? 'stable'}).`,
                'Run `npm run publish` in your local shell (or `npm run publish -- --dry-run`) to validate lint, tests, build, bump package + Tauri manifests, and tag a release.',
              ].join('\n'),
              'info'
            );
          } catch {
            appendTerminalEntry(
              'Run `npm run publish` in your local shell to run checks, bump versions, and tag a release.',
              'info'
            );
          }
          return;
        }

        appendTerminalEntry(
          `Available npm scripts: dev, test, build, lint, publish, release, tauri:dev, tauri:build. Run \`npm ${rest.join(' ')}\` in your local shell or Tauri desktop app.`,
          'info'
        );
        return;
      }

      if (verb === 'tauri' || verb === 'sysinfo') {
        if (!isTauriRuntime()) {
          appendTerminalEntry(
            'Running in browser preview. Run `npm run tauri:dev` locally (with Rust/Cargo installed) to launch the native Tauri v2 desktop app.',
            'info'
          );
          return;
        }
        const info = await tauriGetSystemInfo();
        appendTerminalEntry(
          info
            ? `Tauri v2 Native Desktop · ${info.os}/${info.arch}\nAppData: ${info.appDataDir}\nCWD: ${info.cwd}`
            : 'Tauri v2 runtime active.',
          'info'
        );
        return;
      }

      if (verb === 'sh' || isTauriRuntime()) {
        const shellCmd = verb === 'sh' ? arg : trimmed;
        if (!shellCmd) {
          appendTerminalEntry('Usage: sh <native OS command>', 'error');
          return;
        }
        if (!isTauriRuntime()) {
          appendTerminalEntry(
            'Native OS shell commands require the Tauri desktop runtime (`npm run tauri:dev`).',
            'error'
          );
          return;
        }
        try {
          const res = await tauriRunShellCommand(shellCmd);
          const out = [res.stdout.trimEnd(), res.stderr.trimEnd()].filter(Boolean).join('\n');
          appendTerminalEntry(
            out || `(exited with code ${res.exitCode})`,
            res.ok ? 'output' : 'error'
          );
        } catch (err) {
          appendTerminalEntry(err instanceof Error ? err.message : String(err), 'error');
        }
        return;
      }

      appendTerminalEntry(`Unknown command: "${verb}". Type "help" for available commands.`, 'error');
    },
    [
      appendTerminalEntry,
      executeCommand,
      files,
      activeFile,
      activeDatabase,
      settings.sqlDialect,
      runQuickSql,
      runPythonFileAsync,
    ]
  );

  // Sync native Tauri desktop window title with active file
  useEffect(() => {
    if (!isTauriRuntime()) return;
    void tauriSetWindowTitle(activeFile ? `${activeFile.path} — MF IDE` : 'MF IDE');
  }, [activeFile]);

  const handleOpenInitLua = useCallback(() => {
    if (initLuaFile) openFileById(initLuaFile.id);
    else executeCommand(':lua');
  }, [initLuaFile, openFileById, executeCommand]);

  // Persist local Git state whenever commits/staging/branch change
  useEffect(() => {
    saveLocalGitState(gitState);
  }, [gitState]);

  const gitStatuses = useMemo(
    () => computeGitStatus(visibleFiles, gitState),
    [visibleFiles, gitState]
  );

  const handleStagePath = useCallback((path: string) => {
    setGitState((prev) => ({
      ...prev,
      stagedPaths: prev.stagedPaths.includes(path) ? prev.stagedPaths : [...prev.stagedPaths, path],
    }));
  }, []);

  const handleUnstagePath = useCallback((path: string) => {
    setGitState((prev) => ({
      ...prev,
      stagedPaths: prev.stagedPaths.filter((p) => p !== path),
    }));
  }, []);

  const handleStageAll = useCallback((paths: string[]) => {
    setGitState((prev) => ({
      ...prev,
      stagedPaths: Array.from(new Set([...prev.stagedPaths, ...paths])),
    }));
  }, []);

  const handleUnstageAll = useCallback(() => {
    setGitState((prev) => ({ ...prev, stagedPaths: [] }));
  }, []);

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

  const runNativeGit = useCallback(
    async (cmd: string): Promise<{ ok: boolean; output: string }> => {
      if (!isTauriRuntime()) return { ok: true, output: '' };
      try {
        const res = await tauriRunShellCommand(cmd);
        const output = [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n');
        appendTerminalEntry(`$ ${cmd}`, 'command');
        if (output) appendTerminalEntry(output, res.ok ? 'output' : 'error');
        return { ok: res.ok, output };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        appendTerminalEntry(msg, 'error');
        return { ok: false, output: msg };
      }
    },
    [appendTerminalEntry]
  );

  const handleCreateRepo = useCallback(
    async (payload: CreateRepoPayload) => {
      setGitBusy(true);
      try {
        const existingPaths = new Set(files.map((f) => f.path.toLowerCase()));
        if (payload.createGitignore && !existingPaths.has('.gitignore')) {
          createNodeByPath(
            'file',
            null,
            '.gitignore',
            'node_modules/\ndist/\n.env\n.env.local\n__pycache__/\n*.pyc\n.DS_Store\n'
          );
        }
        if (payload.createReadme && !existingPaths.has('readme.md')) {
          createNodeByPath(
            'file',
            null,
            'README.md',
            `# ${payload.repoName}\n\nInitialized in MF IDE on branch \`${payload.branch}\`.\n`
          );
        }

        const safeBranch = payload.branch.replace(/[^A-Za-z0-9._/-]/g, '-') || 'main';
        const nextRepo = initLocalRepo(visibleFiles, {
          repoName: payload.repoName,
          branch: safeBranch,
          remoteUrl: payload.remoteUrl,
          visibility: payload.visibility,
        });
        setGitState(nextRepo);

        if (isTauriRuntime()) {
          await runNativeGit(`git init -b ${safeBranch}`);
          if (payload.remoteUrl) {
            const safeUrl = payload.remoteUrl.replace(/["`$]/g, '');
            const setRes = await runNativeGit(`git remote set-url origin "${safeUrl}"`);
            if (!setRes.ok) {
              await runNativeGit(`git remote add origin "${safeUrl}"`);
            }
          }
          showToast(`Initialized Git repo '${payload.repoName}' (${safeBranch})`);
        } else {
          showToast(`Created workspace repo '${payload.repoName}' on ${safeBranch}`);
        }
      } finally {
        setGitBusy(false);
      }
    },
    [files, visibleFiles, createNodeByPath, runNativeGit, showToast]
  );

  const handleSetGitRemote = useCallback(
    async (remoteUrl: string) => {
      const cleanUrl = remoteUrl.trim();
      setGitState((prev) => setGitRemote(prev, cleanUrl));
      if (isTauriRuntime() && cleanUrl) {
        setGitBusy(true);
        try {
          const safeUrl = cleanUrl.replace(/["`$]/g, '');
          const updated = await runNativeGit(`git remote set-url origin "${safeUrl}"`);
          if (!updated.ok) {
            await runNativeGit(`git remote add origin "${safeUrl}"`);
          }
        } finally {
          setGitBusy(false);
        }
      }
      showToast(cleanUrl ? `Connected remote origin` : 'Cleared remote URL');
    },
    [runNativeGit, showToast]
  );

  const handlePushGit = useCallback(async () => {
    setGitBusy(true);
    try {
      if (isTauriRuntime()) {
        const res = await runNativeGit(`git push -u ${gitState.remoteName || 'origin'} ${gitState.branch}`);
        if (!res.ok) {
          showToast(`git push failed — check Console output`);
          setTerminalOpen(true);
          return;
        }
      }
      setGitState((prev) => markCommitsPushed(prev));
      showToast(`Pushed ${gitState.branch} to ${gitState.remoteName || 'origin'}`);
    } finally {
      setGitBusy(false);
    }
  }, [gitState.remoteName, gitState.branch, runNativeGit, showToast]);

  const handlePullGit = useCallback(async () => {
    setGitBusy(true);
    try {
      if (isTauriRuntime()) {
        const res = await runNativeGit(`git pull ${gitState.remoteName || 'origin'} ${gitState.branch}`);
        if (!res.ok) {
          showToast(`git pull failed — check Console output`);
          setTerminalOpen(true);
          return;
        }
      }
      setGitState((prev) => ({ ...prev, lastSyncedAt: new Date().toISOString() }));
      showToast(`Pulled latest on ${gitState.branch}`);
    } finally {
      setGitBusy(false);
    }
  }, [gitState.remoteName, gitState.branch, runNativeGit, showToast]);

  const handleFetchGit = useCallback(async () => {
    setGitBusy(true);
    try {
      if (isTauriRuntime()) {
        await runNativeGit('git fetch --all --prune');
      }
      setGitState((prev) => ({ ...prev, lastSyncedAt: new Date().toISOString() }));
      showToast('Fetched remote refs');
    } finally {
      setGitBusy(false);
    }
  }, [runNativeGit, showToast]);

  const handleCommitGit = useCallback(
    async (message: string, opts?: { amend?: boolean; pushAfter?: boolean }) => {
      const next = createLocalCommit(gitState, visibleFiles, message, { amend: opts?.amend });
      if (!next) {
        showToast('Nothing to commit');
        return;
      }
      setGitState(next);

      if (isTauriRuntime()) {
        setGitBusy(true);
        try {
          await runNativeGit('git add -A');
          const safeMsg = message.replace(/"/g, '\\"');
          const amendFlag = opts?.amend ? ' --amend' : '';
          await runNativeGit(`git commit${amendFlag} -m "${safeMsg}"`);
          if (opts?.pushAfter) {
            const pushRes = await runNativeGit(`git push -u ${next.remoteName || 'origin'} ${next.branch}`);
            if (pushRes.ok) {
              setGitState((prev) => markCommitsPushed(prev));
              showToast(`Committed & pushed ${next.commits[0].shortHash}`);
              return;
            }
          }
        } finally {
          setGitBusy(false);
        }
      } else if (opts?.pushAfter) {
        setGitState((prev) => markCommitsPushed(prev));
        showToast(`Committed & pushed ${next.commits[0].shortHash}: ${message}`);
        return;
      }

      showToast(
        `${opts?.amend ? 'Amended' : 'Committed'} ${next.commits[0].shortHash}: ${message}`
      );
    },
    [gitState, visibleFiles, runNativeGit, showToast]
  );

  const handleStashGit = useCallback(
    (message?: string) => {
      const res = createLocalStash(gitState, visibleFiles, message);
      if (!res) {
        showToast('No changes to stash');
        return;
      }
      // Restore working files back to HEAD snapshot
      for (const file of visibleFiles) {
        const base = res.restoreSnapshot[file.path];
        if (base !== undefined && base !== file.content) {
          handleChangeFileContent(file.id, base, 0, 'primary');
        }
      }
      setGitState(res.nextState);
      showToast('Saved working changes to stash');
    },
    [gitState, visibleFiles, handleChangeFileContent, showToast]
  );

  const handlePopStash = useCallback(
    (stashId: string) => {
      const res = popLocalStash(gitState, stashId);
      if (!res) return;
      for (const path of res.entry.changedPaths) {
        const saved = res.entry.snapshot[path];
        if (saved === undefined) continue;
        const existing = visibleFiles.find((f) => f.path === path);
        if (existing) {
          handleChangeFileContent(existing.id, saved, 0, 'primary');
        } else {
          createNodeByPath('file', null, path, saved);
        }
      }
      setGitState(res.nextState);
      showToast(`Applied stash: ${res.entry.message}`);
    },
    [gitState, visibleFiles, handleChangeFileContent, createNodeByPath, showToast]
  );

  const handleDropStash = useCallback(
    (stashId: string) => {
      setGitState((prev) => ({
        ...prev,
        stashes: prev.stashes.filter((s) => s.id !== stashId),
      }));
      showToast('Dropped stash');
    },
    [showToast]
  );

  const handleRevertGitFile = useCallback(
    (status: GitFileStatus) => {
      if (status.fileId && status.status === 'M') {
        handleChangeFileContent(status.fileId, status.baseContent, 0, 'primary');
        showToast(`Reverted ${status.name} to HEAD`);
      } else if (status.status === 'D') {
        createNodeByPath('file', null, status.path, status.baseContent);
        showToast(`Restored ${status.name} from HEAD`);
      } else if (status.fileId && status.status === 'A') {
        const target = nodes.find((n) => n.id === status.fileId);
        if (target) setDeleteTargets([target]);
      }
    },
    [handleChangeFileContent, createNodeByPath, nodes, showToast]
  );

  const handleApplyHunkRevert = useCallback(
    (fileId: string, nextContent: string) => {
      handleChangeFileContent(fileId, nextContent, undefined, 'primary');
      showToast('Reverted diff hunk');
    },
    [handleChangeFileContent, showToast]
  );

  const handleCreateBranch = useCallback(
    (branchName: string) => {
      const clean = branchName.replace(/\s+/g, '-');
      if (!clean) return;
      setGitState((prev) => ({
        ...prev,
        branch: clean,
        branches: prev.branches.includes(clean) ? prev.branches : [...prev.branches, clean],
      }));
      if (isTauriRuntime()) {
        void runNativeGit(`git checkout -b ${clean}`);
      }
      showToast(`Switched to new branch '${clean}'`);
    },
    [runNativeGit, showToast]
  );

  const handleSwitchBranch = useCallback(
    (branchName: string) => {
      setGitState((prev) => ({ ...prev, branch: branchName }));
      if (isTauriRuntime()) {
        void runNativeGit(`git checkout ${branchName}`);
      }
      showToast(`Branch: ${branchName}`);
    },
    [runNativeGit, showToast]
  );

  const handleDeleteBranch = useCallback(
    (branchName: string) => {
      setGitState((prev) => deleteLocalBranch(prev, branchName));
      if (isTauriRuntime()) {
        void runNativeGit(`git branch -d ${branchName}`);
      }
      showToast(`Deleted branch '${branchName}'`);
    },
    [runNativeGit, showToast]
  );

  // One-click Streaming Mentor helper (opens RightInspector -> Mentor AI and streams explanation)
  const triggerMentorPrompt = useCallback((promptText: string) => {
    setSplitFileId(null);
    setRightPaneTab('ai');
    setRightPaneOpen(true);
    setExternalMentorPrompt({ id: Date.now() + Math.random(), prompt: promptText });
  }, []);

  // Go-to-Definition (F12 / Ctrl+Click), Find All References (Shift+F12), and Navigate Back (Alt+Left)
  const pushNavLocation = useCallback(() => {
    if (!activeFileId) return;
    navHistoryRef.current = [...navHistoryRef.current.slice(-39), { fileId: activeFileId, offset: cursor }];
  }, [activeFileId, cursor]);

  const handleJumpToSymbolLocation = useCallback(
    (loc: SymbolLocation) => {
      pushNavLocation();
      setReferencesPeek(null);
      openFileById(loc.fileId, loc.offset);
      showToast(`${loc.filePath}:${loc.line}`);
    },
    [pushNavLocation, openFileById, showToast]
  );

  const handleGoToDefinition = useCallback(
    (explicitSymbol?: string) => {
      const sym =
        explicitSymbol ??
        (activeFile ? getIdentifierAtOffset(activeFile.content, cursor)?.name : undefined);
      if (!sym) {
        showToast('Place cursor on a symbol to jump to definition');
        return;
      }
      const defs = findSymbolDefinitions(sym, files, activeFileId, settings.excludePatterns);
      if (defs.length === 0) {
        showToast(`No definition found for "${sym}"`);
        return;
      }
      if (defs.length === 1) {
        handleJumpToSymbolLocation(defs[0]);
      } else {
        setReferencesPeek({
          symbol: sym,
          title: `Definitions of ${sym} (${defs.length})`,
          items: defs,
        });
      }
    },
    [activeFile, cursor, files, activeFileId, settings.excludePatterns, handleJumpToSymbolLocation, showToast]
  );

  const handleFindReferences = useCallback(
    (explicitSymbol?: string) => {
      const sym =
        explicitSymbol ??
        (activeFile ? getIdentifierAtOffset(activeFile.content, cursor)?.name : undefined);
      if (!sym) {
        showToast('Place cursor on a symbol to find references');
        return;
      }
      const refs = findSymbolReferences(sym, files, settings.excludePatterns);
      if (refs.length === 0) {
        showToast(`No references found for "${sym}"`);
        return;
      }
      setReferencesPeek({
        symbol: sym,
        title: `References to ${sym} (${refs.length})`,
        items: refs,
      });
    },
    [activeFile, cursor, files, settings.excludePatterns, showToast]
  );

  const handleNavigateBack = useCallback(() => {
    const stack = navHistoryRef.current;
    if (stack.length === 0) {
      showToast('Navigation history empty');
      return false;
    }
    const prev = stack.pop()!;
    openFileById(prev.fileId, prev.offset);
    return true;
  }, [openFileById, showToast]);

  // Built-in Test Discovery & Runner (Python def test_* via Web Worker + JS/TS suites)
  const discoveredTests = useMemo(
    () => discoverWorkspaceTests(visibleFiles),
    [visibleFiles]
  );

  const testsFailedCount = useMemo(
    () =>
      discoveredTests.reduce(
        (count, t) => count + (testResultsById[t.id]?.status === 'fail' ? 1 : 0),
        0
      ),
    [discoveredTests, testResultsById]
  );

  const runSingleTest = useCallback(
    async (testId: string) => {
      const test = discoveredTests.find((t) => t.id === testId);
      if (!test) return;
      const file = files.find((f) => f.id === test.fileId);
      if (!file) return;
      setTestResultsById((prev) => ({
        ...prev,
        [testId]: { testId, status: 'running', durationMs: 0 },
      }));
      const res = await executeDiscoveredTest(test, file, files, activeDatabase);
      setTestResultsById((prev) => ({ ...prev, [testId]: res }));
      showToast(
        res.status === 'pass'
          ? `PASS ${test.name} (${res.durationMs}ms)`
          : `FAIL ${test.name}: ${(res.error || '').split('\n')[0].slice(0, 72)}`
      );
    },
    [discoveredTests, files, activeDatabase, showToast]
  );

  const runTestSubset = useCallback(
    async (subset: DiscoveredTest[]) => {
      if (subset.length === 0) return;
      setIsRunningTests(true);
      let passed = 0;
      let failed = 0;
      try {
        for (const test of subset) {
          const file = files.find((f) => f.id === test.fileId);
          if (!file) continue;
          setTestResultsById((prev) => ({
            ...prev,
            [test.id]: { testId: test.id, status: 'running', durationMs: 0 },
          }));
          const res = await executeDiscoveredTest(test, file, files, activeDatabase);
          setTestResultsById((prev) => ({ ...prev, [test.id]: res }));
          if (res.status === 'pass') passed++;
          else failed++;
        }
        showToast(`Tests finished: ${passed} passed, ${failed} failed`);
      } finally {
        setIsRunningTests(false);
      }
    },
    [files, activeDatabase, showToast]
  );

  const handleRunAllTests = useCallback(() => {
    void runTestSubset(discoveredTests);
  }, [runTestSubset, discoveredTests]);

  const handleRunFileTests = useCallback(
    (fileId: string) => {
      void runTestSubset(discoveredTests.filter((t) => t.fileId === fileId));
    },
    [runTestSubset, discoveredTests]
  );

  const handleCreateSampleTestFile = useCallback(() => {
    const sample = [
      '# Built-in pytest-compatible test suite — click any gutter play icon or Run All',
      '',
      'def add(a, b):',
      '    return a + b',
      '',
      'def test_addition_basic():',
      '    assert add(2, 3) == 5',
      '    assert add(-1, 1) == 0',
      '',
      'def test_list_comprehension():',
      '    squares = [x * x for x in range(5)]',
      '    assert squares == [0, 1, 4, 9, 16]',
      '',
      'def test_string_formatting():',
      '    name = "MF IDE"',
      '    assert f"Hello, {name}!" == "Hello, MF IDE!"',
      '',
    ].join('\n');
    createNodeByPath('file', null, 'tests/test_core.py', sample);
    setSidebarView('tests');
    showToast('Created tests/test_core.py');
  }, [createNodeByPath, showToast]);

  const activeFileGutterTests = useMemo(() => {
    if (!activeFile) return [];
    return discoveredTests
      .filter((t) => t.fileId === activeFile.id)
      .map((t) => ({
        id: t.id,
        name: t.name,
        line: t.line,
        status: testResultsById[t.id]?.status ?? ('idle' as const),
      }));
  }, [activeFile, discoveredTests, testResultsById]);

  const splitFileGutterTests = useMemo(() => {
    if (!splitFile) return [];
    return discoveredTests
      .filter((t) => t.fileId === splitFile.id)
      .map((t) => ({
        id: t.id,
        name: t.name,
        line: t.line,
        status: testResultsById[t.id]?.status ?? ('idle' as const),
      }));
  }, [splitFile, discoveredTests, testResultsById]);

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

  // Dynamic global IDE keyboard shortcuts (driven by user-customizable settings.keybindings)
  useEffect(() => {
    const comboToAction = new Map<string, KeybindingActionId>();
    for (const kb of settings.keybindings) {
      const norm = normalizeKeyCombo(kb.keys);
      if (norm && !comboToAction.has(norm)) {
        comboToAction.set(norm, kb.id);
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      // Respect keybinding recorder or modal handlers that already captured this keystroke
      if (e.defaultPrevented) return;

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // Match against customizable keybindings table
      const pressedCombo = eventToKeyCombo(e);
      const matchedAction = pressedCombo ? comboToAction.get(pressedCombo) : undefined;

      if (matchedAction) {
        e.preventDefault();
        switch (matchedAction) {
          case 'quickOpen':
            setPaletteModal({ open: true, mode: 'files' });
            return;
          case 'commandPalette':
            setPaletteModal({ open: true, mode: 'commands' });
            return;
          case 'globalSearch':
            setSidebarView('search');
            updateSettings({ sidebarOpen: true });
            return;
          case 'saveFile':
            saveWorkspace(nodes);
            if (activeFile) {
              setSavedBaselines((prev) => ({ ...prev, [activeFile.id]: activeFile.content }));
              recordFileSnapshot(activeFile.id, activeFile.content, 'Saved');
            }
            if (splitFile && splitFile.id !== activeFile?.id) {
              setSavedBaselines((prev) => ({ ...prev, [splitFile.id]: splitFile.content }));
              recordFileSnapshot(splitFile.id, splitFile.content, 'Saved');
            }
            if (activeFile?.path.toLowerCase().endsWith('init.lua')) applyLuaConfig(activeFile.content);
            else if (activeFile?.path.toLowerCase().endsWith('settings.json')) applySettingsJsonConfig(activeFile.content);
            else showToast(`Saved ${activeFile?.path ?? 'workspace'}`);
            return;
          case 'newFile':
            setCreateRequest({ kind: 'file', parentId: null, parentPath: '' });
            return;
          case 'closeTab':
            if (appMode !== 'normal') {
              setAppMode('normal');
            } else if (activeFileId) {
              closeTab(activeFileId);
            }
            return;
          case 'openSettings':
            setSettingsInitialSection('appearance');
            setAppMode((m) => (m === 'settings' ? 'normal' : 'settings'));
            return;
          case 'toggleSidebar':
            if (settings.zenMode) {
              updateSettings({ zenMode: false, sidebarOpen: true });
            } else if (appMode !== 'normal') {
              setAppMode('normal');
              updateSettings({ sidebarOpen: true });
            } else {
              updateSettings({ sidebarOpen: !settings.sidebarOpen });
            }
            return;
          case 'toggleInspector':
            setRightPaneOpen((v) => !v);
            return;
          case 'toggleTerminal':
            setTerminalOpen((v) => !v);
            return;
          case 'toggleZen':
            updateSettings({ zenMode: !settings.zenMode });
            return;
          case 'openMarketplace':
            setAppMode((m) => (m === 'marketplace' ? 'normal' : 'marketplace'));
            return;
          case 'toggleInlineMd':
            updateSettings({ inlineMode: !settings.inlineMode });
            return;
          case 'formatCode':
            executeCommand(':format');
            return;
          case 'runCode':
            runActiveCodeFile();
            return;
          case 'zoomIn':
            handleAdjustZoom(0.1);
            return;
          case 'zoomOut':
            handleAdjustZoom(-0.1);
            return;
          case 'zoomReset':
            handleAdjustZoom('reset');
            return;
          case 'openAi':
            setSplitFileId(null);
            setRightPaneTab('ai');
            setRightPaneOpen(true);
            return;
          case 'goToDefinition':
            handleGoToDefinition();
            return;
          case 'findReferences':
            handleFindReferences();
            return;
          case 'navigateBack':
            handleNavigateBack();
            return;
        }
      }

      // Standard secondary shortcuts (Go to Line, Go to Symbol, Plus/Minus Zoom fallback, Tabs 1-9)
      if (mod && !e.shiftKey && key === 'g') {
        e.preventDefault();
        setPaletteModal({ open: true, mode: 'line' });
        return;
      }
      if (mod && e.shiftKey && key === 'o') {
        e.preventDefault();
        setPaletteModal({ open: true, mode: 'symbols' });
        return;
      }
      if (mod && e.key === '+') {
        e.preventDefault();
        handleAdjustZoom(0.1);
        return;
      }
      if (mod && e.shiftKey && key === 't') {
        e.preventDefault();
        reopenClosedTab();
        return;
      }
      if (e.altKey && !mod && e.key === 'ArrowLeft' && navHistoryRef.current.length > 0) {
        e.preventDefault();
        handleNavigateBack();
        return;
      }
      if (e.altKey && !mod && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && tabs.length > 1) {
        const curIdx = tabs.findIndex((t) => t.fileId === activeFileId);
        if (curIdx !== -1) {
          e.preventDefault();
          const delta = e.key === 'ArrowRight' ? 1 : -1;
          const nextIdx = (curIdx + delta + tabs.length) % tabs.length;
          openFileById(tabs[nextIdx].fileId);
          return;
        }
      }
      if (e.key === 'F12' && !mod && !e.altKey) {
        e.preventDefault();
        if (e.shiftKey) handleFindReferences();
        else handleGoToDefinition();
        return;
      }
      if (e.key === 'Escape' && appMode !== 'normal') {
        const target = e.target as HTMLElement | null;
        if (!target || (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA')) {
          setAppMode('normal');
          return;
        }
      }
      if (mod && !e.shiftKey && key >= '1' && key <= '9') {
        const t = tabs[Number(key) - 1];
        if (t) { e.preventDefault(); openFileById(t.fileId); }
        return;
      }
      // Ctrl/Cmd + \ -> Toggle side-by-side split editor
      if (mod && !e.shiftKey && e.key === '\\') {
        e.preventDefault();
        toggleSplitEditor();
        return;
      }

      // Python Debugger Transport Shortcuts (F5 / F10 / F11 / Shift+F11)
      if (e.key === 'F5') {
        e.preventDefault();
        if (debugSession) debugContinue();
        else if (activeFile?.language === 'python') startPythonDebug(activeFile);
        return;
      }
      if (debugSession && e.key === 'F10') {
        e.preventDefault();
        debugStepOver();
        return;
      }
      if (debugSession && e.key === 'F11') {
        e.preventDefault();
        if (e.shiftKey) debugStepOut();
        else debugStepInto();
        return;
      }

      if (e.key === 'F1') { e.preventDefault(); setAppMode((m) => (m === 'help' ? 'normal' : 'help')); return; }
      if (e.key === 'F2' && activeFile) {
        const target = e.target as HTMLElement | null;
        if (!target || target.tagName !== 'INPUT') {
          e.preventDefault();
          setRenameTarget(activeFile);
        }
        return;
      }
      if (e.key === ':' && !mod && !e.altKey) {
        const target = e.target as HTMLElement | null;
        if (!target || (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA')) {
          e.preventDefault();
          setCommandDockOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    nodes,
    settings,
    appMode,
    activeFile,
    activeFileId,
    splitFile,
    tabs,
    applyLuaConfig,
    updateSettings,
    handleAdjustZoom,
    closeTab,
    reopenClosedTab,
    openFileById,
    executeCommand,
    runActiveCodeFile,
    showToast,
    toggleSplitEditor,
    recordFileSnapshot,
    debugSession,
    startPythonDebug,
    debugContinue,
    debugStepOver,
    debugStepInto,
    debugStepOut,
    handleGoToDefinition,
    handleFindReferences,
    handleNavigateBack,
  ]);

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
      {/* Frameless Custom Global Title Bar — Draggable Window Chrome + MF Toggle + Tabs + Utility + Native Window Controls */}
      {settings.showTitlebar && !settings.zenMode && (
        <header
          data-tauri-drag-region
          onMouseDown={(e) => {
            if (!isTauriRuntime()) return;
            const target = e.target as HTMLElement | null;
            if (target?.closest('button, input, textarea, a, [role="button"], [draggable="true"]')) return;
            if (e.buttons === 1) {
              if (e.detail === 2) {
                void handleToggleMaximizeWindow();
              } else {
                void tauriStartDragging();
              }
            }
          }}
          className="mf-no-scrollbar relative z-30 flex h-10 shrink-0 items-center justify-between gap-2 pl-2.5 pr-1 text-xs select-none"
          style={{
            backgroundColor: palette.sidebarBg,
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
            fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
          }}
        >
          {/* Left: Unified MF Avatar + Sidebar Toggle (Ctrl+B) */}
          <div className="flex shrink-0 items-center">
            <button
              type="button"
              onClick={() => {
                if (appMode !== 'normal') {
                  setAppMode('normal');
                  updateSettings({ sidebarOpen: true });
                } else {
                  updateSettings({ sidebarOpen: !settings.sidebarOpen });
                }
              }}
              data-tooltip={settings.sidebarOpen && appMode === 'normal' ? 'Hide sidebar' : 'Show sidebar'}
              data-shortcut={getShortcutLabel('toggleSidebar') ?? 'Ctrl+B'}
              aria-label="Toggle sidebar"
              className="group relative flex h-7 cursor-pointer items-center gap-1.5 overflow-hidden rounded-lg px-2 text-[10.5px] font-bold tracking-tight transition-all hover:opacity-100"
              style={{
                backgroundColor:
                  settings.sidebarOpen && appMode === 'normal'
                    ? hexWithAlpha(palette.bg, 0.88)
                    : hexWithAlpha(palette.bg, 0.48),
                border: `1px solid ${
                  settings.sidebarOpen && appMode === 'normal'
                    ? hexWithAlpha(palette.border, 0.58)
                    : hexWithAlpha(palette.border, 0.34)
                }`,
                color: palette.text,
              }}
            >
              {/* Subtle left sidebar-active indicator rail built directly into the MF avatar */}
              <span
                aria-hidden="true"
                className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-r-full transition-opacity"
                style={{
                  backgroundColor: palette.accent,
                  opacity: settings.sidebarOpen && appMode === 'normal' ? 0.95 : 0,
                }}
              />
              <span className="transition-transform group-hover:scale-105">
                M<span style={{ color: palette.accent }}>F</span>
              </span>
              <span
                aria-hidden="true"
                className="h-3 w-[1px]"
                style={{ backgroundColor: hexWithAlpha(palette.border, 0.55) }}
              />
              {settings.sidebarOpen && appMode === 'normal' ? (
                <PanelLeftClose
                  className="h-3.5 w-3.5 transition-colors"
                  style={{ color: palette.accent }}
                />
              ) : (
                <PanelLeftOpen
                  className="h-3.5 w-3.5 transition-colors"
                  style={{ color: palette.muted }}
                />
              )}
            </button>
          </div>

          {/* Center: Scrollable, Reorderable Open File Strip + Closable Studio View Tab */}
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

          {/* Right: Quiet, Minimal Utility Icon Strip */}
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => setPaletteModal({ open: true, mode: 'files' })}
              data-tooltip="Quick Open & Commands"
              data-shortcut={getShortcutLabel('quickOpen') ?? 'Ctrl+P'}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg opacity-70 transition-all hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <Command className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setAppMode((m) => (m === 'graph' ? 'normal' : 'graph'))}
              data-tooltip={appMode === 'graph' ? 'Back to Code' : 'Project Graph'}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-all hover:opacity-100"
              style={{
                backgroundColor: appMode === 'graph' ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                color: appMode === 'graph' ? palette.accent : hexWithAlpha(palette.muted, 0.78),
              }}
            >
              <Network className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (rightPaneOpen && rightPaneTab === 'ai') {
                  setRightPaneOpen(false);
                } else {
                  setDebugSession(null);
                  setRightPaneTab('ai');
                  setRightPaneOpen(true);
                }
              }}
              data-tooltip="AI & Inspector"
              data-shortcut={getShortcutLabel('openAi') ?? 'Ctrl+Shift+A'}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-all hover:opacity-100"
              style={{
                backgroundColor: rightPaneOpen ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                color: rightPaneOpen ? palette.accent : hexWithAlpha(palette.muted, 0.78),
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setTerminalOpen((v) => !v)}
              data-tooltip="Terminal"
              data-shortcut={getShortcutLabel('toggleTerminal') ?? 'Ctrl+J'}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-all hover:opacity-100"
              style={{
                backgroundColor: terminalOpen ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                color: terminalOpen ? palette.accent : hexWithAlpha(palette.muted, 0.78),
              }}
            >
              <TerminalIcon className="h-3.5 w-3.5" />
            </button>

            <span
              aria-hidden="true"
              className="mx-1 h-3.5 w-px"
              style={{ backgroundColor: hexWithAlpha(palette.border, 0.45) }}
            />

            <div className="relative">
              <button
                type="button"
                onClick={() => setStudioMenuOpen((v) => !v)}
                data-tooltip="Settings & Studio Menu"
                data-shortcut={getShortcutLabel('openSettings') ?? 'Ctrl+,'}
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-all hover:opacity-100"
                style={{
                  backgroundColor:
                    studioMenuOpen || appMode === 'settings' ? hexWithAlpha(palette.bg, 0.78) : 'transparent',
                  color:
                    studioMenuOpen || appMode === 'settings'
                      ? palette.text
                      : hexWithAlpha(palette.muted, 0.78),
                }}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>

              {studioMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setStudioMenuOpen(false)}
                  />
                  <div
                    className="mf-tooltip-pop absolute top-9 right-0 z-50 w-52 overflow-hidden rounded-xl py-1.5 text-xs"
                    style={{
                      backgroundColor: palette.surface,
                      border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
                      boxShadow: `0 18px 42px -10px ${hexWithAlpha('#000000', 0.6)}`,
                    }}
                  >
                    {[
                      {
                        label: 'Preferences',
                        icon: <Settings className="h-3.5 w-3.5" />,
                        onClick: () => {
                          setSettingsInitialSection('appearance');
                          setAppMode('settings');
                        },
                      },
                      {
                        label: 'Files & Agent Exclusions',
                        icon: <EyeOff className="h-3.5 w-3.5" />,
                        onClick: () => {
                          setSettingsInitialSection('exclusions');
                          setAppMode('settings');
                        },
                      },
                      {
                        label: 'Extensions',
                        icon: <Package className="h-3.5 w-3.5" />,
                        onClick: () => setAppMode('marketplace'),
                      },
                      {
                        label: 'Edit settings.json',
                        icon: <Braces className="h-3.5 w-3.5" />,
                        onClick: handleOpenSettingsJson,
                      },
                      {
                        label: 'Edit init.lua',
                        icon: <FileCode2 className="h-3.5 w-3.5" />,
                        onClick: handleOpenInitLua,
                      },
                      {
                        label: 'Documentation',
                        icon: <BookOpen className="h-3.5 w-3.5" />,
                        onClick: () => {
                          setDocsInitialPageId(undefined);
                          setAppMode('doc');
                        },
                      },
                      {
                        label: 'Updates & macOS Install',
                        icon: <Download className="h-3.5 w-3.5" />,
                        onClick: () => setUpdateWizardOpen(true),
                      },
                      {
                        label: 'Security Scan',
                        icon: <Shield className="h-3.5 w-3.5" />,
                        onClick: () => setAppMode('scan_report'),
                      },
                      {
                        label: 'Statistics',
                        icon: <BarChart3 className="h-3.5 w-3.5" />,
                        onClick: () => setAppMode('stats'),
                      },
                      {
                        label: 'Zen Focus Mode',
                        icon: <Maximize2 className="h-3.5 w-3.5" />,
                        onClick: () => updateSettings({ zenMode: true }),
                      },
                    ].map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => {
                          item.onClick();
                          setStudioMenuOpen(false);
                        }}
                        className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left transition-colors hover:bg-white/5"
                        style={{ color: palette.text }}
                      >
                        <span style={{ color: palette.muted }}>{item.icon}</span>
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            <span
              aria-hidden="true"
              className="mx-1 h-3.5 w-px"
              style={{ backgroundColor: hexWithAlpha(palette.border, 0.45) }}
            />

            {/* Global Native Frameless Window Controls (Minimize / Maximize-Restore / Close) */}
            <div className="flex shrink-0 items-center gap-0.5 pl-0.5">
              <button
                type="button"
                aria-label="Minimize window"
                data-tooltip="Minimize"
                onClick={() => {
                  if (isTauriRuntime()) {
                    void tauriMinimizeWindow();
                  } else {
                    updateSettings({ sidebarOpen: false });
                  }
                }}
                className="flex h-7 w-8 cursor-pointer items-center justify-center rounded-md opacity-70 transition-colors hover:bg-white/10 hover:opacity-100"
                style={{ color: palette.text }}
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label={isWindowMaximized ? 'Restore window' : 'Maximize window'}
                data-tooltip={isWindowMaximized ? 'Restore' : 'Maximize'}
                onClick={() => void handleToggleMaximizeWindow()}
                className="flex h-7 w-8 cursor-pointer items-center justify-center rounded-md opacity-70 transition-colors hover:bg-white/10 hover:opacity-100"
                style={{ color: palette.text }}
              >
                {isWindowMaximized ? (
                  <Minimize2 className="h-3 w-3" />
                ) : (
                  <Square className="h-3 w-3" />
                )}
              </button>
              <button
                type="button"
                aria-label="Close window"
                data-tooltip="Close"
                onClick={() => {
                  if (isTauriRuntime()) {
                    void tauriCloseWindow();
                  } else if (appMode !== 'normal') {
                    setAppMode('normal');
                  } else if (activeFileId) {
                    closeTab(activeFileId);
                  } else {
                    showToast('Running in browser preview — close tab or run native desktop app');
                  }
                }}
                className="flex h-7 w-8 cursor-pointer items-center justify-center rounded-md opacity-75 transition-colors hover:bg-rose-500/85 hover:text-white hover:opacity-100"
                style={{ color: palette.text }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </header>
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
          onOpenExcludeSettings={handleOpenExcludeSettings}
          onStatusToast={showToast}
        />

        {/* Sculpted Primary Studio Surface */}
        <main
          className={`flex min-w-0 flex-1 flex-col overflow-hidden ${settings.zenMode ? '' : 'rounded-xl'}`}
          style={{
            backgroundColor: palette.bg,
            border: settings.zenMode ? 'none' : `1px solid ${hexWithAlpha(palette.border, 0.42)}`,
          }}
        >

          {appMode === 'settings' ? (
            <SettingsStudio
              settings={settings}
              palette={palette}
              initLuaSource={initLuaFile?.content ?? serializeSettingsToLua(settings, customKeymaps)}
              allNodes={nodes}
              appDataIndex={appDataIndex}
              initialSection={settingsInitialSection}
              onUpdateSettings={updateSettings}
              onSyncSettingsToLua={syncSettingsToLua}
              onOpenInitLua={() => (initLuaFile ? openFileById(initLuaFile.id) : executeCommand(':lua'))}
              onOpenSettingsJson={handleOpenSettingsJson}
              onSyncSettingsToJson={syncSettingsToJson}
              onImportInitLuaSource={importInitLuaSource}
              onOpenSettingsDocs={() => {
                setDocsInitialPageId('settings-reference');
                setAppMode('doc');
              }}
              onReindexAppData={() => setAppDataIndex(syncAppDataIndex(settings))}
              onCreatePythonDbScript={(path, content) => createNodeByPath('file', null, path, content)}
              onOpenUpdateWizard={() => setUpdateWizardOpen(true)}
              onOpenMarketplace={() => setAppMode('marketplace')}
              onExportVault={exportVaultJson}
              onImportFiles={(fl) => void importFiles(fl)}
              onResetVault={() => {
                setNodes(SEED_WORKSPACE);
                const seededTabs = loadTabs(SEED_WORKSPACE);
                setTabs(seededTabs);
                setActiveFileId(seededTabs[0]?.fileId ?? null);
                setAppMode('normal');
                showToast('Restored starter IDE workspace');
              }}
              onStatusToast={showToast}
              onClose={() => setAppMode('normal')}
            />
          ) : appMode === 'marketplace' ? (
            <MarketplaceView
              installedPlugins={settings.installedPlugins}
              disabledPlugins={settings.disabledPlugins}
              palette={palette}
              fontFamily={settings.fontFamily}
              onInstallPlugin={handleInstallPlugin}
              onUninstallPlugin={handleUninstallPlugin}
              onTogglePluginEnabled={handleTogglePluginEnabled}
              onSyncPluginsToLua={syncSettingsToLua}
              onOpenInitLua={() => (initLuaFile ? openFileById(initLuaFile.id) : executeCommand(':lua'))}
              onClose={() => setAppMode('normal')}
            />
          ) : appMode === 'graph' ? (
            <KnowledgeGraphView
              nodes={nodes}
              files={files}
              activeFileId={activeFileId}
              excludePatterns={settings.excludePatterns}
              palette={palette}
              fontFamily={settings.fontFamily}
              onOpenFile={openFileById}
              onClose={() => setAppMode('normal')}
            />
          ) : appMode === 'stats' ? (
            <StatsView
              files={files}
              activity={activity}
              palette={palette}
              fontFamily={settings.fontFamily}
              onOpenFile={openFileById}
              onClose={() => setAppMode('normal')}
            />
          ) : appMode === 'doc' ? (
            <DocsHubView
              files={files}
              palette={palette}
              initialPageId={docsInitialPageId}
              onOpenFileById={openFileById}
              onCreatePythonExample={(path, content) => createNodeByPath('file', null, path, content)}
              onOpenInitLua={() => (initLuaFile ? openFileById(initLuaFile.id) : executeCommand(':lua'))}
              onOpenSettingsJson={handleOpenSettingsJson}
              onOpenDatabaseSettings={() => {
                setSettingsInitialSection('databases');
                setAppMode('settings');
              }}
              onOpenUpdateWizard={() => setUpdateWizardOpen(true)}
              onOpenMarketplace={() => setAppMode('marketplace')}
              onOpenGraph={() => setAppMode('graph')}
              onExecuteCommand={(cmd) => {
                executeCommand(cmd);
                setAppMode('normal');
              }}
              onClose={() => setAppMode('normal')}
            />
          ) : appMode === 'help' ? (
            <HelpView palette={palette} fontFamily={settings.fontFamily} onClose={() => setAppMode('normal')} />
          ) : appMode === 'scan_report' || appMode === 'scan_history' ? (
            <WebScanView
              mode={appMode}
              scans={scans}
              activeScan={activeScan}
              scanning={scanning}
              scanError={scanError}
              palette={palette}
              fontFamily={settings.fontFamily}
              onRunScan={(url, opts) => void runWebScan(url, opts)}
              onSelectScan={setActiveScan}
              onDeleteScan={(id) => {
                setScans((prev) => prev.filter((s) => s.id !== id));
                if (activeScan?.id === id) setActiveScan(null);
              }}
              onSwitchMode={setAppMode}
              onClose={() => setAppMode('normal')}
            />
          ) : activeFile ? (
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
            <WelcomeDashboard
              files={files}
              palette={palette}
              fontFamily={settings.fontFamily}
              onNewFile={() => setCreateRequest({ kind: 'file', parentId: null, parentPath: '' })}
              onFindFile={() => setPaletteModal({ open: true, mode: 'files' })}
              onOpenInitLua={() => (initLuaFile ? openFileById(initLuaFile.id) : executeCommand(':lua'))}
              onOpenGraph={() => setAppMode('graph')}
              onToggleTerminal={() => setTerminalOpen((v) => !v)}
              onOpenDocs={() => setAppMode('doc')}
              onOpenSettings={() => setAppMode('settings')}
              onOpenFile={openFileById}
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
        </main>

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
