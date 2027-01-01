/**
 * @file src/appContainer/buildAppWorkbenchProps.tsx
 * @description Assembles the strongly typed prop bags consumed by `AppWorkbenchLayout`
 * (title bar, Explorer, Databases, Git, Tests, Studio surface, primary/split editor pane,
 * terminal, Python debugger, right inspector, LunaLine status bar, and global modals).
 * Extracting this assembly keeps `AppContainer.tsx` a concise, readable orchestrator.
 * @calledBy src/appContainer/AppContainer.tsx
 */
import React from 'react';
import { removeAppConfig, setAppConfig } from '../utils/appConfigStore';
import { removeRecentProject } from '../utils/storage';
import { removeTerminalOpenForWorkspace } from '../features/terminal/terminalHelpers';
import { areWorkspaceRootsEqual, getWorkspaceFolderName } from '../utils/workspacePath';
import { fsPickFolder, isTauriRuntime } from '../utils/tauriBridge';
import type { LoadDiskWorkspaceOptions } from './useWorkspaceDiskSync';
import { EditorTabBar } from '../components/EditorTabBar';
import type { AppWorkbenchLayoutProps } from './AppWorkbenchLayout';
import type {
  AiMessage, AppDataIndexSnapshot, AppMode, AppSettings, CustomKeymap,
  DailyActivity, DatabaseConnection, FileWithPath, KeybindingActionId,
  LuaDiagnostic, OpenTab, PluginManifest, RightPaneTab, ScanResult,
  SidebarView, ThemePalette, WorkspaceNode,
} from '../types';
import type { VimState } from '../utils/vimEngine';
import type { FileSnapshot } from '../utils/fileHistory';
import type { SymbolLocation } from '../utils/symbolNav';
import type { SettingsSection } from '../components/SettingsStudio';
import type { usePythonDebugger } from '../hooks/usePythonDebugger';
import type { useGitWorkflow } from '../hooks/useGitWorkflow';
import type { useTestRunner } from '../hooks/useTestRunner';
import type { useTerminalRunner } from '../hooks/useTerminalRunner';
import type { useWorkspaceTabs } from '../hooks/useWorkspaceTabs';
import type { useNodeOperations } from '../hooks/useNodeOperations';
import type { useSymbolNavigation } from '../hooks/useSymbolNavigation';
import type { useConfigSync } from '../hooks/useConfigSync';
import type { useWorkspaceNodeActions } from './useWorkspaceNodeActions';
import type { useEditorBufferActions } from './useEditorBufferActions';
import type { TestRunResult } from '../utils/testRunner';

export interface BuildAppWorkbenchPropsArgs {
  // Core state & derived data
  nodes: WorkspaceNode[];
  deferredNodes: WorkspaceNode[];
  files: FileWithPath[];
  deferredFiles: FileWithPath[];
  visibleFiles: FileWithPath[];
  activeFile: FileWithPath | null;
  activeFileId: string | null;
  splitFile: FileWithPath | null;
  initLuaFile: FileWithPath | null;
  tabs: OpenTab[];
  closedTabsHistory: string[];
  settings: AppSettings;
  palette: ThemePalette;
  activePlugins: Set<string>;
  activeDatabase: DatabaseConnection | null;
  excludedInfo: { hiddenFiles: number; hiddenFolders: number };
  savedBaselines: Record<string, string>;
  appMode: AppMode;
  profileTabOpen: boolean;
  graphTabOpen: boolean;
  graphTabIndex: number;
  sidebarView: SidebarView;
  rightPaneOpen: boolean;
  rightPaneTab: RightPaneTab;
  studioMenuOpen: boolean;
  isWindowMaximized: boolean;
  commandDockOpen: boolean;
  paletteModal: { open: boolean; mode: 'files' | 'commands' | 'symbols' | 'line' };
  settingsInitialSection: SettingsSection;
  docsInitialPageId: string | undefined;
  workspaceRootPath: string | null;
  isWorkspaceLoading: boolean;
  loadingProjectPath: string | null;
  recentProjects: string[];
  pythonEnvPickerOpen: boolean;
  createRequest: { kind: 'file' | 'folder'; parentId: string | null; parentPath: string } | null;
  renameTarget: WorkspaceNode | null;
  deleteTargets: WorkspaceNode[];
  draggingFiles: boolean;
  schemaDiagramConn: DatabaseConnection | null;
  activePane: 'primary' | 'split';
  splitContainerRef: React.RefObject<HTMLDivElement | null>;
  splitRatio: number;
  cursor: number;
  splitCursor: number;
  scrollPct: number;
  vim: VimState;
  splitVim: VimState;
  customKeymaps: CustomKeymap[];
  luaDiagnostics: LuaDiagnostic[];
  fileHistory: Record<string, FileSnapshot[]>;
  editorFocusSignal: number;
  splitFocusSignal: number;
  referencesPeek: { symbol: string; title: string; items: SymbolLocation[] } | null;
  externalMentorPrompt: { id: number; prompt: string } | null;
  cmdHistory: string[];
  aiMessages: AiMessage[];
  activity: DailyActivity[];
  scans: ScanResult[];
  activeScan: ScanResult | null;
  scanning: boolean;
  scanError: string | null;
  appDataIndex: AppDataIndexSnapshot;
  statusToast: string | null;
  testResultsById: Record<string, TestRunResult>;
  row: number;
  col: number;
  wordCount: number;
  charCount: number;

  // State setters
  setNodes: React.Dispatch<React.SetStateAction<WorkspaceNode[]>>;
  setTabs: React.Dispatch<React.SetStateAction<OpenTab[]>>;
  setActiveFileId: React.Dispatch<React.SetStateAction<string | null>>;
  setSplitFileId: React.Dispatch<React.SetStateAction<string | null>>;
  setAppMode: React.Dispatch<React.SetStateAction<AppMode>>;
  setProfileTabOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setGraphTabOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setGraphTabIndex: React.Dispatch<React.SetStateAction<number>>;
  openFileAfterGraphTab: (fileId: string, opts?: { switchToEditor?: boolean }) => void;
  setSidebarView: (view: SidebarView) => void;
  setRightPaneOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setRightPaneTab: React.Dispatch<React.SetStateAction<RightPaneTab>>;
  setStudioMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setCommandDockOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setPaletteModal: React.Dispatch<React.SetStateAction<{ open: boolean; mode: 'files' | 'commands' | 'symbols' | 'line' }>>;
  setSettingsInitialSection: React.Dispatch<React.SetStateAction<SettingsSection>>;
  setDocsInitialPageId: React.Dispatch<React.SetStateAction<string | undefined>>;
  setRecentProjects: React.Dispatch<React.SetStateAction<string[]>>;
  setPythonEnvPickerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setCreateRequest: React.Dispatch<React.SetStateAction<{ kind: 'file' | 'folder'; parentId: string | null; parentPath: string } | null>>;
  setRenameTarget: React.Dispatch<React.SetStateAction<WorkspaceNode | null>>;
  setDeleteTargets: React.Dispatch<React.SetStateAction<WorkspaceNode[]>>;
  setDraggingFiles: React.Dispatch<React.SetStateAction<boolean>>;
  setSchemaDiagramConn: React.Dispatch<React.SetStateAction<DatabaseConnection | null>>;
  setActivePane: React.Dispatch<React.SetStateAction<'primary' | 'split'>>;
  setCursor: React.Dispatch<React.SetStateAction<number>>;
  setSplitCursor: React.Dispatch<React.SetStateAction<number>>;
  setScrollPct: React.Dispatch<React.SetStateAction<number>>;
  setVim: React.Dispatch<React.SetStateAction<VimState>>;
  setSplitVim: React.Dispatch<React.SetStateAction<VimState>>;
  setEditorFocusSignal: React.Dispatch<React.SetStateAction<number>>;
  setSplitFocusSignal: React.Dispatch<React.SetStateAction<number>>;
  setReferencesPeek: React.Dispatch<React.SetStateAction<{ symbol: string; title: string; items: SymbolLocation[] } | null>>;
  setExternalMentorPrompt: React.Dispatch<React.SetStateAction<{ id: number; prompt: string } | null>>;
  setAiMessages: React.Dispatch<React.SetStateAction<AiMessage[]>>;
  setScans: React.Dispatch<React.SetStateAction<ScanResult[]>>;
  setActiveScan: React.Dispatch<React.SetStateAction<ScanResult | null>>;
  setAppDataIndex: React.Dispatch<React.SetStateAction<AppDataIndexSnapshot>>;

  // Hook outputs & callbacks
  configSync: ReturnType<typeof useConfigSync>;
  nodeActions: ReturnType<typeof useWorkspaceNodeActions>;
  bufferActions: ReturnType<typeof useEditorBufferActions>;
  tabsHook: ReturnType<typeof useWorkspaceTabs>;
  nodeOps: ReturnType<typeof useNodeOperations>;
  debuggerHook: ReturnType<typeof usePythonDebugger>;
  gitHook: ReturnType<typeof useGitWorkflow>;
  testsHook: ReturnType<typeof useTestRunner>;
  terminalHook: ReturnType<typeof useTerminalRunner>;
  symbolNav: ReturnType<typeof useSymbolNavigation>;
  loadDiskWorkspaceFromRoot: (rootPath: string, opts?: LoadDiskWorkspaceOptions) => Promise<WorkspaceNode[]>;
  executeCommand: (raw: string) => void;
  handleOpenInitLua: () => void;
  handleToggleMaximizeWindow: () => Promise<void>;
  getShortcutLabel: (actionId: KeybindingActionId) => string | undefined;
  recordKeystroke: () => void;
  showToast: (msg: string) => void;
  /** Pre-memoized RightInspector props built in AppContainer to preserve React.memo identity. */
  rightInspectorProps?: AppWorkbenchLayoutProps['rightInspectorProps'];
}

/**
 * Pure factory producing all slot props for `<AppWorkbenchLayout />`.
 */
export function buildAppWorkbenchProps(a: BuildAppWorkbenchPropsArgs): AppWorkbenchLayoutProps {
  const {
    configSync,
    nodeActions,
    bufferActions,
    tabsHook,
    nodeOps,
    debuggerHook,
    gitHook,
    testsHook,
    terminalHook,
    symbolNav,
  } = a;

  const gitStatusByPath = Object.fromEntries(
    gitHook.gitStatuses.map((s) => [s.path.replace(/\\/g, '/').replace(/^\/+/, ''), s.status])
  ) as Record<string, 'M' | 'A' | 'D' | 'U'>;

  const debugPaneProps = debuggerHook.debugSession
    ? (() => {
        const sess = debuggerHook.debugSession!;
        const debugFile = a.files.find((f) => f.id === sess.fileId);
        return {
          fileName: debugFile?.name ?? 'script.py',
          trace: sess.trace,
          stepIndex: sess.stepIndex,
          breakpoints: debuggerHook.breakpointsByFile[sess.fileId] ?? [],
          palette: a.palette,
          fontFamily: a.settings.fontFamily,
          onContinue: debuggerHook.debugContinue,
          onStepOver: debuggerHook.debugStepOver,
          onStepInto: debuggerHook.debugStepInto,
          onStepOut: debuggerHook.debugStepOut,
          onStepBack: debuggerHook.debugStepBack,
          onRestart: () => debuggerHook.startPythonDebug(debugFile ?? a.activeFile),
          onStop: () => debuggerHook.setDebugSession(null),
          onJumpToLine: debuggerHook.debugJumpToLine,
          onToggleBreakpoint: (ln: number) => debuggerHook.toggleBreakpoint(sess.fileId, ln),
          onClearBreakpoints: () => debuggerHook.clearBreakpointsForFile(sess.fileId),
        };
      })()
    : null;

  const rightInspectorProps =
    a.rightInspectorProps !== undefined
      ? a.rightInspectorProps
      : a.rightPaneOpen && !debuggerHook.debugSession
        ? {
            open: true,
            activeTab: a.rightPaneTab,
            splitFile: null,
            onClearSplit: () => a.setSplitFileId(null),
            onSelectTab: a.setRightPaneTab,
            onClose: () => a.setRightPaneOpen(false),
            activeFile: a.activeFile,
            activeCursorLine: a.rightPaneTab === 'ai' ? 1 : a.row,
            files: a.deferredFiles,
            excludePatterns: a.settings.excludePatterns,
            hiddenNodeCount: a.excludedInfo.hiddenFiles + a.excludedInfo.hiddenFolders,
            sqlDialect: a.settings.sqlDialect,
            appDataIndex: a.appDataIndex,
            palette: a.palette,
            fontFamily: a.settings.fontFamily,
            fontSize: a.settings.fontSize,
            customKeymaps: a.customKeymaps,
            luaDiagnostics: a.luaDiagnostics,
            aiMessages: a.aiMessages,
            onAiMessagesChange: a.setAiMessages,
            onOpenWikilink: nodeActions.openWikilink,
            onOpenFileById: nodeActions.openFileById,
            onApplyFileContent: bufferActions.handleChangeFileContent,
            onJumpToOffset: (offset: number) => {
              a.setAppMode('normal');
              a.setCursor(offset);
              a.setEditorFocusSignal((s) => s + 1);
            },
            onToggleCheckbox: bufferActions.toggleCheckboxAtLine,
            onApplyLuaConfig: () => configSync.applyLuaConfig(),
            onOpenExcludeSettings: nodeOps.handleOpenExcludeSettings,
            onOpenAgentSettings: () => {
              a.setSettingsInitialSection('agent');
              a.setAppMode('settings');
            },
            externalPromptRequest: a.externalMentorPrompt,
            onConsumeExternalPrompt: () => a.setExternalMentorPrompt(null),
          }
        : null;

  return {
    zenMode: a.settings.zenMode,
    terminalOpen: terminalHook.terminalOpen,
    fontFamily: a.settings.fontFamily,
    palette: a.palette,
    workspaceRootPath: a.workspaceRootPath,
    onExitZenMode: () => configSync.updateSettings({ zenMode: false }),
    onSetDraggingFiles: a.setDraggingFiles,
    onImportFiles: bufferActions.importFiles,
    onLoadDiskRoot: a.loadDiskWorkspaceFromRoot,
    showToast: a.showToast,

    titleBarProps: {
      settings: a.settings,
      palette: a.palette,
      appMode: a.appMode,
      files: a.files,
      activeFileId: a.activeFileId,
      rightPaneOpen: a.rightPaneOpen,
      rightPaneTab: a.rightPaneTab,
      terminalOpen: terminalHook.terminalOpen,
      studioMenuOpen: a.studioMenuOpen,
      isWindowMaximized: a.isWindowMaximized,
      getShortcutLabel: a.getShortcutLabel,
      setAppMode: a.setAppMode,
      updateSettings: configSync.updateSettings,
      setPaletteModal: a.setPaletteModal,
      setDebugSession: () => debuggerHook.setDebugSession(null),
      setRightPaneTab: a.setRightPaneTab,
      setRightPaneOpen: a.setRightPaneOpen,
      setTerminalOpen: terminalHook.setTerminalOpen,
      setStudioMenuOpen: a.setStudioMenuOpen,
      setSettingsInitialSection: a.setSettingsInitialSection,
      setDocsInitialPageId: a.setDocsInitialPageId,
      openFileById: nodeActions.openFileById,
      handleOpenInitLua: a.handleOpenInitLua,
      handleToggleMaximizeWindow: a.handleToggleMaximizeWindow,
      activePlugins: a.activePlugins,
      onInstallPlugin: nodeActions.handleInstallPluginById,
      onExecuteCommand: a.executeCommand,
      showToast: a.showToast,
    },

    explorerProps: {
      open: a.settings.sidebarOpen,
      width: a.settings.sidebarWidth,
      view: a.sidebarView,
      nodes: a.deferredNodes,
      files: a.deferredFiles,
      excludePatterns: a.settings.excludePatterns,
      activeFileId: a.activeFileId,
      palette: a.palette,
      fontFamily: a.settings.fontFamily,
      fontSize: a.settings.sidebarFontSize ?? 12,
      onResizeWidth: nodeOps.handleResizeSidebar,
      onChangeView: a.setSidebarView,
      onSelectFile: nodeActions.openFileById,
      onCreateNode: nodeOps.handleCreateSidebarNode,
      onInlineRename: nodeOps.handleRenameNode,
      onRequestDeleteNodes: a.setDeleteTargets,
      onMoveNodes: nodeOps.handleMoveNodes,
      onDuplicateNodes: nodeOps.handleDuplicateNodes,
      onReplaceInFiles: nodeOps.handleReplaceInFiles,
      gitChangedCount: gitHook.gitStatuses.length,
      gitStatusByPath,
      testsFailedCount: testsHook.testsFailedCount,
      onOpenInitLua: a.handleOpenInitLua,
      onOpenExcludeSettings: nodeOps.handleOpenExcludeSettings,
      onToggleExcludePath: bufferActions.handleToggleExcludePath,
      recentProjects: a.recentProjects,
      onOpenRecentProject: (projectPath: string) => {
        if (areWorkspaceRootsEqual(a.workspaceRootPath, projectPath)) {
          a.showToast(`${getWorkspaceFolderName(projectPath)} is already open`);
          return;
        }
        void a
          .loadDiskWorkspaceFromRoot(projectPath, { restoreSession: true, ifAlreadyOpen: 'noop' })
          .catch((err) => a.showToast(err instanceof Error ? err.message : 'Failed to open project'));
      },
      onSeeMoreRecent: () => {
        a.setActiveFileId(null);
        a.setAppMode('normal');
      },
      onRefreshFromDisk: () => {
        if (!a.workspaceRootPath) return;
        void a.loadDiskWorkspaceFromRoot(a.workspaceRootPath)
          .then((loaded) => a.showToast(`Refreshed ${Math.max(0, loaded.length - 3)} items from ${getWorkspaceFolderName(a.workspaceRootPath)}`))
          .catch((err) => a.showToast(err instanceof Error ? err.message : 'Refresh failed'));
      },
      onOpenTerminal: () => terminalHook.setTerminalOpen(true),
      isWorkspaceLoading: a.isWorkspaceLoading,
      loadingProjectPath: a.loadingProjectPath,
      onStatusToast: a.showToast,
    },

    dbPanelProps: {
      connections: a.settings.databaseConnections ?? [],
      activeDatabaseId: a.settings.activeDatabaseId,
      sqlDialect: a.settings.sqlDialect ?? 'postgresql',
      palette: a.palette,
      onSelectActiveDatabase: (conn) =>
        configSync.updateSettings({ activeDatabaseId: conn.id, sqlDialect: conn.dialect }),
      onUpdateConnection: (id, patch) =>
        configSync.updateSettings({
          databaseConnections: (a.settings.databaseConnections ?? []).map((c) =>
            c.id === id ? { ...c, ...patch } : c
          ),
        }),
      onRunQuery: (sql, label) => void terminalHook.runQuickSql(sql, label),
      onCreateSqlEditor: (fileName, content) => {
        nodeActions.createNodeByPath('file', null, fileName, content);
        a.setAppMode('normal');
      },
      onOpenSchemaDiagram: (conn) => {
        a.setSchemaDiagramConn(conn);
        a.setAppMode('schema');
      },
      onOpenDatabaseSettings: () => {
        a.setSettingsInitialSection('databases');
        a.setAppMode('settings');
      },
      onStatusToast: a.showToast,
    },

    gitPanelProps: {
      files: a.visibleFiles,
      gitState: gitHook.gitState,
      palette: a.palette,
      fontFamily: a.settings.fontFamily,
      isNativeDesktop: isTauriRuntime(),
      gitBusy: gitHook.gitBusy,
      gitFeedback: gitHook.gitFeedback,
      diskCommits: gitHook.diskCommits,
      hasMoreDiskCommits: gitHook.hasMoreDiskCommits,
      diskCommitsLoading: gitHook.diskCommitsLoading,
      onLoadMoreDiskCommits: gitHook.loadMoreDiskCommits,
      aheadBehind: gitHook.aheadBehind,
      commitStatsCache: gitHook.commitStatsCache,
      onFetchCommitStats: gitHook.fetchCommitStats,
      onClearFeedback: gitHook.clearGitFeedback,
      onCreateRepo: gitHook.handleCreateRepo,
      onSetRemote: gitHook.handleSetGitRemote,
      onPush: gitHook.handlePushGit,
      onPull: gitHook.handlePullGit,
      onFetch: gitHook.handleFetchGit,
      onStagePath: gitHook.handleStagePath,
      onUnstagePath: gitHook.handleUnstagePath,
      onStageAll: gitHook.handleStageAll,
      onUnstageAll: gitHook.handleUnstageAll,
      onCommit: gitHook.handleCommitGit,
      onStash: gitHook.handleStashGit,
      onPopStash: gitHook.handlePopStash,
      onDropStash: gitHook.handleDropStash,
      onRevertFile: gitHook.handleRevertGitFile,
      onApplyHunkRevert: gitHook.handleApplyHunkRevert,
      onCreateBranch: gitHook.handleCreateBranch,
      onSwitchBranch: gitHook.handleSwitchBranch,
      onMergeBranch: gitHook.handleMergeBranch,
      onResolveConflict: gitHook.handleResolveConflict,
      onAbortMerge: gitHook.handleAbortMerge,
      onDeleteBranch: gitHook.handleDeleteBranch,
      onOpenFileById: nodeActions.openFileById,
      onToast: a.showToast,
    },

    testsPanelProps: {
      tests: testsHook.discoveredTests,
      resultsById: a.testResultsById,
      isRunningAll: testsHook.isRunningTests,
      palette: a.palette,
      onRunAll: testsHook.handleRunAllTests,
      onRunFileTests: testsHook.handleRunFileTests,
      onRunSingleTest: (id) => void testsHook.runSingleTest(id),
      onJumpToTest: (fileId, line) => {
        const target = a.files.find((f) => f.id === fileId);
        if (target) bufferActions.handleJumpToFileLine(target.path, line);
      },
      onAskMentorAboutTestFailure: (test, errText) =>
        bufferActions.triggerMentorPrompt(
          `My test \`${test.name}\` in \`${test.filePath}\` (line ${test.line}) failed with this error:\n\n\`\`\`\n${errText}\n\`\`\`\n\nExplain the root cause and guide me step-by-step on how to fix it myself without writing the full code for me.`
        ),
      onCreateSampleTestFile: testsHook.handleCreateSampleTestFile,
    },

    studioSurfaceProps: {
      appMode: a.appMode,
      schemaDiagramConn: a.schemaDiagramConn ?? a.activeDatabase,
      onClearSchemaDiagram: () => a.setSchemaDiagramConn(null),
      runQuickSql: terminalHook.runQuickSql,
      settings: a.settings,
      palette: a.palette,
      nodes: a.nodes,
      files: a.files,
      activeFileId: a.activeFileId,
      workspaceRootPath: a.workspaceRootPath,
      gitStatusByPath,
      initLuaFile: a.initLuaFile,
      customKeymaps: a.customKeymaps,
      activity: a.activity,
      scans: a.scans,
      activeScan: a.activeScan,
      scanning: a.scanning,
      scanError: a.scanError,
      appDataIndex: a.appDataIndex,
      settingsInitialSection: a.settingsInitialSection,
      docsInitialPageId: a.docsInitialPageId,
      setNodes: a.setNodes,
      setTabs: a.setTabs,
      setActiveFileId: a.setActiveFileId,
      setScans: a.setScans,
      setActiveScan: a.setActiveScan,
      setAppDataIndex: a.setAppDataIndex,
      setAppMode: a.setAppMode,
      setSettingsInitialSection: a.setSettingsInitialSection,
      setDocsInitialPageId: a.setDocsInitialPageId,
      updateSettings: configSync.updateSettings,
      syncSettingsToLua: configSync.syncSettingsToLua,
      importInitLuaSource: configSync.importInitLuaSource,
      createNodeByPath: nodeActions.createNodeByPath,
      exportVaultJson: bufferActions.exportVaultJson,
      importFiles: bufferActions.importFiles,
      handleInstallPlugin: configSync.handleInstallPlugin as (p: PluginManifest) => void,
      handleUninstallPlugin: configSync.handleUninstallPlugin,
      handleTogglePluginEnabled: configSync.handleTogglePluginEnabled,
      openFileById: (fileId: string) => a.openFileAfterGraphTab(fileId, { switchToEditor: true }),
      onOpenFileInBackground: (fileId: string) => a.openFileAfterGraphTab(fileId, { switchToEditor: false }),
      executeCommand: a.executeCommand,
      runWebScan: bufferActions.runWebScan,
      showToast: a.showToast,
    },

    tabBarNode: (
      <EditorTabBar
        tabs={a.tabs} files={a.files} activeFileId={a.activeFileId} appMode={a.appMode}
        profileTabOpen={a.profileTabOpen}
        onSelectProfileTab={() => a.setAppMode('stats')}
        onCloseProfileTab={() => {
          a.setProfileTabOpen(false);
          if (a.appMode === 'stats') a.setAppMode('normal');
        }}
        graphTabOpen={a.graphTabOpen}
        graphTabIndex={a.graphTabIndex}
        onSelectGraphTab={() => a.setAppMode('graph')}
        onCloseGraphTab={() => {
          a.setGraphTabOpen(false);
          if (a.appMode === 'graph') a.setAppMode('normal');
        }}
        showTabs={a.settings.showTabs} savedBaselines={a.savedBaselines}
        closedTabsCount={a.closedTabsHistory.length} palette={a.palette}
        fontFamily={a.settings.fontFamily} newFileShortcut={a.getShortcutLabel('newFile') ?? 'Ctrl+N'}
        onSelectTab={nodeActions.openFileById}
        onCloseTab={(fileId: string) => {
          const closedIdx = a.tabs.findIndex((t) => t.fileId === fileId);
          if (a.graphTabOpen && closedIdx !== -1 && closedIdx < a.graphTabIndex) {
            a.setGraphTabIndex((prev) => Math.max(0, prev - 1));
          }
          tabsHook.closeTab(fileId);
        }}
        onCloseOtherTabs={tabsHook.closeOtherTabs} onCloseTabsToRight={tabsHook.closeTabsToRight}
        onCloseSavedTabs={tabsHook.closeSavedTabs} onCloseAllTabs={tabsHook.closeAllTabs}
        onReopenClosedTab={tabsHook.reopenClosedTab} onReorderTabs={tabsHook.reorderTabs}
        onSplitTab={tabsHook.openInSplitPane} splitOpen={Boolean(a.splitFile)}
        onToggleSplit={tabsHook.toggleSplitEditor} onCloseAppMode={() => a.setAppMode('normal')}
        onNewFile={() => a.setCreateRequest({ kind: 'file', parentId: null, parentPath: '' })}
        onCopyPath={nodeActions.copyPathToClipboard}
      />
    ),

    editorPaneProps: {
      activeFile: a.activeFile,
      splitFile: a.splitFile,
      files: a.files,
      visibleFiles: a.visibleFiles,
      workspaceRootPath: a.workspaceRootPath,
      isWorkspaceLoading: a.isWorkspaceLoading,
      loadingProjectPath: a.loadingProjectPath,
      settings: a.settings,
      activePlugins: a.activePlugins,
      palette: a.palette,
      activePane: a.activePane,
      setActivePane: a.setActivePane,
      splitContainerRef: a.splitContainerRef,
      splitRatio: a.splitRatio,
      startSplitResize: tabsHook.startSplitResize,
      swapSplitPanes: tabsHook.swapSplitPanes,
      setSplitFileId: a.setSplitFileId,
      cursor: a.cursor,
      setCursor: a.setCursor,
      setScrollPct: a.setScrollPct,
      splitCursor: a.splitCursor,
      setSplitCursor: a.setSplitCursor,
      vim: a.vim,
      setVim: a.setVim,
      splitVim: a.splitVim,
      setSplitVim: a.setSplitVim,
      customKeymaps: a.customKeymaps,
      luaDiagnostics: a.luaDiagnostics,
      savedBaselines: a.savedBaselines,
      breakpointsByFile: debuggerHook.breakpointsByFile,
      debugSession: debuggerHook.debugSession,
      fileHistory: a.fileHistory,
      editorFocusSignal: a.editorFocusSignal,
      splitFocusSignal: a.splitFocusSignal,
      referencesPeek: a.referencesPeek,
      activeFileGutterTests: testsHook.activeFileGutterTests,
      splitFileGutterTests: testsHook.splitFileGutterTests,
      activeDatabase: a.activeDatabase,
      handleChangeContent: bufferActions.handleChangeContent,
      handleChangeFileContent: bufferActions.handleChangeFileContent,
      openWikilink: nodeActions.openWikilink,
      openFileById: nodeActions.openFileById,
      openInSplitPane: tabsHook.openInSplitPane,
      setCommandDockOpen: a.setCommandDockOpen,
      executeCommand: a.executeCommand,
      applyLuaConfig: configSync.applyLuaConfig,
      runActiveCodeFile: terminalHook.runActiveCodeFile,
      runPythonFileAsync: terminalHook.runPythonFileAsync,
      runQuickSql: terminalHook.runQuickSql,
      startPythonDebug: debuggerHook.startPythonDebug,
      updateSettings: configSync.updateSettings,
      handleAdjustZoom: configSync.handleAdjustZoom,
      recordKeystroke: a.recordKeystroke,
      toggleBreakpoint: debuggerHook.toggleBreakpoint,
      recordFileSnapshot: nodeActions.recordFileSnapshot,
      handleGoToDefinition: symbolNav.handleGoToDefinition,
      handleFindReferences: symbolNav.handleFindReferences,
      triggerMentorPrompt: bufferActions.triggerMentorPrompt,
      setReferencesPeek: a.setReferencesPeek,
      handleJumpToSymbolLocation: symbolNav.handleJumpToSymbolLocation,
      onOpenDiskFile: nodeActions.handleOpenDiskFile,
      runSingleTest: testsHook.runSingleTest,
      createNodeByPath: nodeActions.createNodeByPath,
      setSettingsInitialSection: a.setSettingsInitialSection,
      setAppMode: a.setAppMode,
      showToast: a.showToast,
      recentProjects: a.recentProjects,
      onNewFile: () => a.setCreateRequest({ kind: 'file', parentId: null, parentPath: '' }),
      onOpenFolder: () => {
        void fsPickFolder().then((picked) => {
          if (!picked) return;
          if (areWorkspaceRootsEqual(a.workspaceRootPath, picked)) {
            a.showToast(`${getWorkspaceFolderName(picked)} is already open`);
            return;
          }
          void a.loadDiskWorkspaceFromRoot(picked, { restoreSession: true, ifAlreadyOpen: 'noop' })
            .catch((err) => a.showToast(err instanceof Error ? err.message : 'Failed to open folder'));
        });
      },
      onOpenRecentProject: (rootPath: string) => {
        if (areWorkspaceRootsEqual(a.workspaceRootPath, rootPath)) {
          a.showToast(`${getWorkspaceFolderName(rootPath)} is already open`);
          return;
        }
        void a.loadDiskWorkspaceFromRoot(rootPath, { restoreSession: true, ifAlreadyOpen: 'noop' })
          .catch((err) => a.showToast(err instanceof Error ? err.message : 'Project folder not found'));
      },
      onRemoveRecentProject: (rootPath: string) => {
        removeTerminalOpenForWorkspace(rootPath);
        a.setRecentProjects(removeRecentProject(rootPath));
      },
    },

    terminalProps: {
      entries: terminalHook.terminalEntries,
      isRunningPython: terminalHook.isRunningPython,
      onStopPython: terminalHook.handleStopPython,
      terminalCwd: a.workspaceRootPath || terminalHook.terminalCwd,
      terminalProfile: terminalHook.terminalProfile,
      activePythonEnvName: terminalHook.activePythonEnv?.name ?? null,
      onExecuteCommand: (cmd) => void terminalHook.handleTerminalCommand(cmd),
      onJumpToFileLine: bufferActions.handleJumpToFileLine,
      onOpenWorkspacePath: async (absPath) => {
        if (areWorkspaceRootsEqual(a.workspaceRootPath, absPath)) {
          a.showToast(`${getWorkspaceFolderName(absPath)} is already open`);
          return;
        }
        await a.loadDiskWorkspaceFromRoot(absPath, { restoreSession: true, ifAlreadyOpen: 'noop' });
      },
      onAskMentorAboutError: (errorText) =>
        bufferActions.triggerMentorPrompt(
          `I hit this error in the console${a.activeFile ? ` while working on \`${a.activeFile.path}\`` : ''}:\n\n\`\`\`\n${errorText}\n\`\`\`\n\nExplain the root cause and guide me step-by-step on how to debug and fix it myself without writing the full code for me.`
        ),
      onClear: () => terminalHook.setTerminalEntries([]),
      onClose: () => terminalHook.setTerminalOpen(false),
      onOpenTerminalSettings: () => {
        a.setSettingsInitialSection('terminal');
        a.setAppMode('settings');
        window.dispatchEvent(
          new CustomEvent('mindforge:open-settings-tab', { detail: { section: 'terminal' } })
        );
      },
      files: a.files,
      palette: a.palette,
      fontFamily: a.settings.fontFamily,
      fontSize: a.settings.terminalFontSize ?? a.settings.fontSize,
      cursorStyle: a.settings.terminalCursorStyle ?? 'block',
      cursorBlink: a.settings.terminalCursorBlink ?? true,
      scrollback: a.settings.terminalScrollback ?? 10000,
      confirmKillAll: a.settings.terminalConfirmKillAll ?? true,
      onConfirmKillAllChange: (next) => configSync.updateSettings({ terminalConfirmKillAll: next }),
      onToast: a.showToast,
    },

    debugPaneProps,
    rightInspectorProps,

    lunaLineProps: {
      settings: a.settings,
      palette: a.palette,
      vimSubMode: a.vim.subMode,
      activeTitle: a.activeFile?.path ?? '',
      activeLanguage: a.activeFile?.language ?? null,
      isDirty:
        a.activeFile !== null &&
        a.savedBaselines[a.activeFile.id] !== undefined &&
        a.savedBaselines[a.activeFile.id] !== a.activeFile.content,
      wordCount: a.wordCount,
      charCount: a.charCount,
      row: a.row,
      col: a.col,
      scrollPct: a.scrollPct,
      statusToast: a.statusToast,
      onOpenSettings: () => {
        a.setSettingsInitialSection('appearance');
        a.setAppMode('settings');
      },
      onOpenCommandDock: () => a.setCommandDockOpen(true),
      onCycleSqlDialect: bufferActions.cycleSqlDialect,
      activePythonEnvLabel: terminalHook.activePythonEnv
        ? `${terminalHook.activePythonEnv.kind}:${terminalHook.activePythonEnv.name}`
        : null,
      activePythonEnv: terminalHook.activePythonEnv,
      workspaceRootPath: a.workspaceRootPath,
      onSelectPythonEnv: (env) => {
        terminalHook.setActivePythonEnv(env);
        if (env) {
          setAppConfig('mindforge_active_python_env_v1', env);
          a.showToast(`Python env: ${env.kind}:${env.name}`);
        } else {
          removeAppConfig('mindforge_active_python_env_v1');
          a.showToast('Reset to system default Python');
        }
      },
      onPickPythonEnv: () => a.setPythonEnvPickerOpen(true),
      onGoToLine: () => a.setPaletteModal({ open: true, mode: 'line' }),
      onResetZoom: () => {
        configSync.handleAdjustZoom('reset');
        a.showToast('Zoom reset to 100%');
      },
    },

    modalsProps: {
      settings: a.settings,
      palette: a.palette,
      commandDockOpen: a.commandDockOpen,
      setCommandDockOpen: a.setCommandDockOpen,
      cmdHistory: a.cmdHistory,
      paletteModal: a.paletteModal,
      setPaletteModal: a.setPaletteModal,
      visibleFiles: a.visibleFiles,
      activeFile: a.activeFile,
      createRequest: a.createRequest,
      setCreateRequest: a.setCreateRequest,
      renameTarget: a.renameTarget,
      setRenameTarget: a.setRenameTarget,
      deleteTargets: a.deleteTargets,
      setDeleteTargets: a.setDeleteTargets,
      pythonEnvPickerOpen: a.pythonEnvPickerOpen,
      setPythonEnvPickerOpen: a.setPythonEnvPickerOpen,
      workspaceRootPath: a.workspaceRootPath,
      activePythonEnv: terminalHook.activePythonEnv,
      setActivePythonEnv: terminalHook.setActivePythonEnv,
      schemaDiagramConn: a.schemaDiagramConn,
      setSchemaDiagramConn: a.setSchemaDiagramConn,
      draggingFiles: a.draggingFiles,
      executeCommand: a.executeCommand,
      openFileById: nodeActions.openFileById,
      createNodeByPath: nodeActions.createNodeByPath,
      handleRenameNode: nodeOps.handleRenameNode,
      handleDeleteNodes: nodeOps.handleDeleteNodes,
      updateSettings: configSync.updateSettings,
      runQuickSql: terminalHook.runQuickSql,
      onRunTerminalCommand: (cmd: string) => {
        terminalHook.setTerminalOpen(true);
        void terminalHook.handleTerminalCommand(cmd);
      },
      setAppMode: a.setAppMode,
      showToast: a.showToast,
    },
  };
}
