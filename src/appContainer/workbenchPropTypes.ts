/**
 * @file src/appContainer/workbenchPropTypes.ts
 * @description Strongly typed argument contract for `buildAppWorkbenchProps`.
 */
import React from 'react';
import type { LoadDiskWorkspaceOptions } from './useWorkspaceDiskSync';
import type { AppWorkbenchLayoutProps } from './AppWorkbenchLayout';
import type {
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
  ThemePalette,
  WorkspaceNode,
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
  effectiveExcludePatterns: string[];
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
  graphSplitOpen: boolean;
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
  setGraphSplitOpen: React.Dispatch<React.SetStateAction<boolean>>;
  openFileAfterGraphTab: (
    fileId: string,
    opts?: { switchToEditor?: boolean; originView?: 'graph' | 'stats' | 'schema' }
  ) => void;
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
