/**
 * @file src/appContainer/editorPane/editorPaneTypes.ts
 * @description Shared types and pure drop-zone geometry helper for `AppEditorPane`
 * and its split-layout overlays.
 */
import type React from 'react';
import type {
  AppMode,
  AppSettings,
  CustomKeymap,
  DatabaseConnection,
  FileWithPath,
  LuaDiagnostic,
  ThemePalette,
} from '../../types';
import type { VimState } from '../../utils/vimEngine';
import type { FileSnapshot } from '../../utils/fileHistory';
import type { SymbolLocation } from '../../utils/symbolNav';
import type { SettingsSection } from '../../components/SettingsStudio';

/** Compass direction where a dragged tab/file will land in the editor pane. */
export type DropZone = 'left' | 'right' | 'top' | 'bottom' | 'center';

/** Split orientation between the primary and secondary editor panes. */
export type SplitLayout = 'row' | 'row-reverse' | 'column' | 'column-reverse';

/** Test discovery item surfaced inside the editor line gutter. */
export interface GutterTestItem {
  id: string;
  name: string;
  line: number;
  status: 'idle' | 'running' | 'pass' | 'fail';
}

/**
 * Computes which drop zone a pointer coordinate falls inside, using a 24% edge band
 * so users can deliberately choose side/vertical splits while keeping the center roomy
 * for normal tab opening.
 */
export function computeDropZone(relX: number, relY: number): DropZone {
  const edge = 0.24;
  if (relX >= edge && relX <= 1 - edge && relY >= edge && relY <= 1 - edge) {
    return 'center';
  }
  const dLeft = relX;
  const dRight = 1 - relX;
  const dTop = relY;
  const dBottom = 1 - relY;
  const min = Math.min(dLeft, dRight, dTop, dBottom);
  if (min === dLeft) return 'left';
  if (min === dRight) return 'right';
  if (min === dTop) return 'top';
  return 'bottom';
}

export interface AppEditorPaneProps {
  tabBarNode?: React.ReactNode;
  activeFile: FileWithPath | null;
  splitFile: FileWithPath | null;
  files: FileWithPath[];
  visibleFiles: FileWithPath[];
  workspaceRootPath?: string | null;
  isWorkspaceLoading?: boolean;
  loadingProjectPath?: string | null;
  settings: AppSettings;
  activePlugins: Set<string>;
  palette: ThemePalette;
  activePane: 'primary' | 'split';
  setActivePane: (pane: 'primary' | 'split') => void;
  splitContainerRef: React.RefObject<HTMLDivElement | null>;
  splitRatio: number;
  startSplitResize: (e: React.MouseEvent) => void;
  swapSplitPanes: () => void;
  setSplitFileId: (id: string | null) => void;
  cursor: number;
  setCursor: (c: number) => void;
  setScrollPct: (pct: number) => void;
  splitCursor: number;
  setSplitCursor: (c: number) => void;
  vim: VimState;
  setVim: (v: VimState) => void;
  splitVim: VimState;
  setSplitVim: (v: VimState) => void;
  customKeymaps: CustomKeymap[];
  luaDiagnostics: LuaDiagnostic[];
  savedBaselines: Record<string, string>;
  breakpointsByFile: Record<string, number[]>;
  debugSession: { fileId: string; trace: { steps: Array<{ line: number }> }; stepIndex: number } | null;
  fileHistory: Record<string, FileSnapshot[]>;
  editorFocusSignal: number;
  splitFocusSignal: number;
  referencesPeek: { symbol: string; title: string; items: SymbolLocation[] } | null;
  activeFileGutterTests: GutterTestItem[];
  splitFileGutterTests: GutterTestItem[];
  activeDatabase: DatabaseConnection | null;
  handleChangeContent: (nextContent: string, nextCursor?: number) => void;
  handleChangeFileContent: (
    fileId: string,
    nextContent: string,
    nextCursor?: number,
    pane?: 'primary' | 'split'
  ) => void;
  openWikilink: (target: string) => void;
  openFileById: (fileId: string) => void;
  openInSplitPane: (fileId: string) => void;
  setCommandDockOpen: (open: boolean) => void;
  executeCommand: (cmd: string) => void;
  applyLuaConfig: (source: string) => void;
  runActiveCodeFile: () => void;
  runPythonFileAsync: (code: string, path: string) => Promise<void> | void;
  runQuickSql: (sql: string, label?: string) => Promise<void> | void;
  startPythonDebug: (file: FileWithPath) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  handleAdjustZoom: (deltaOrReset: number | 'reset') => void;
  recordKeystroke: () => void;
  toggleBreakpoint: (fileId: string, line: number) => void;
  recordFileSnapshot: (fileId: string, content: string, label: string) => void;
  handleGoToDefinition: (symbolName: string) => void;
  handleFindReferences: (symbolName: string) => void;
  triggerMentorPrompt: (prompt: string) => void;
  setReferencesPeek: (v: { symbol: string; title: string; items: SymbolLocation[] } | null) => void;
  handleJumpToSymbolLocation: (loc: SymbolLocation) => void;
  onOpenDiskFile?: (absPath: string, relPath: string, content: string, line1Based: number, col1Based: number) => void;
  runSingleTest: (id: string) => Promise<void> | void;
  createNodeByPath: (
    kind: 'file' | 'folder',
    parentId: string | null,
    rawName: string,
    initialContent?: string
  ) => void;
  setSettingsInitialSection: (s: SettingsSection) => void;
  setAppMode: (m: AppMode) => void;
  showToast: (msg: string) => void;
  recentProjects?: string[];
  onNewFile?: () => void;
  onOpenFolder?: () => void;
  onOpenRecentProject?: (rootPath: string) => void;
  onRemoveRecentProject?: (rootPath: string) => void;
}
