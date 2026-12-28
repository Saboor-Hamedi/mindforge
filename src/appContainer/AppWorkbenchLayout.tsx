/**
 * @file src/appContainer/AppWorkbenchLayout.tsx
 * @description Main workbench shell for MindForge IDE.
 * Coordinates the global title bar, Zen Mode exit pill, drag-and-drop import zone,
 * the 3 partitioned workbench slots (WorkbenchSidebarSlot, WorkbenchMainSlot,
 * WorkbenchRightSlot), the LunaLine status bar, and AppModalsLayer.
 * @calledBy src/appContainer/AppContainer.tsx
 * @collaborators
 *  - src/appContainer/WorkbenchSidebarSlot.tsx
 *  - src/appContainer/WorkbenchMainSlot.tsx
 *  - src/appContainer/WorkbenchRightSlot.tsx
 *  - src/appContainer/AppModalsLayer.tsx
 */
import React from 'react';
import { Minimize2 } from 'lucide-react';
import { AppTitleBar } from '../components/AppTitleBar';
import { ExplorerSidebar, MINDFORGE_DRAG_MIME } from '../components/ExplorerSidebar';
import { StudioMainSurface } from '../components/StudioMainSurface';
import { InteractiveTerminal } from '../components/InteractiveTerminal';
import { PythonDebugPane } from '../components/PythonDebugPane';
import { RightInspector } from '../components/RightInspector';
import { LunaLine } from '../components/LunaLine';
import { GitPanel } from '../components/GitPanel';
import { TestRunnerPanel } from '../components/TestRunnerPanel';
import { DatabaseExplorerPanel } from '../features/sql/DatabaseExplorerPanel';
import { AppEditorPaneProps } from './AppEditorPane';
import { AppModalsLayer, AppModalsLayerProps } from './AppModalsLayer';
import { WorkbenchSidebarSlot } from './WorkbenchSidebarSlot';
import { WorkbenchMainSlot } from './WorkbenchMainSlot';
import { WorkbenchRightSlot } from './WorkbenchRightSlot';

export interface AppWorkbenchLayoutProps {
  titleBarProps: React.ComponentProps<typeof AppTitleBar>;
  studioSurfaceProps: Omit<React.ComponentProps<typeof StudioMainSurface>, 'children'>;
  tabBarNode?: React.ReactNode;
  editorPaneProps: AppEditorPaneProps;
  modalsProps: AppModalsLayerProps;
  explorerProps: Omit<
    React.ComponentProps<typeof ExplorerSidebar>,
    'dbPanelNode' | 'gitPanelNode' | 'testsPanelNode'
  >;
  dbPanelProps: React.ComponentProps<typeof DatabaseExplorerPanel>;
  gitPanelProps: React.ComponentProps<typeof GitPanel>;
  testsPanelProps: React.ComponentProps<typeof TestRunnerPanel>;
  terminalProps: React.ComponentProps<typeof InteractiveTerminal>;
  debugPaneProps: React.ComponentProps<typeof PythonDebugPane> | null;
  rightInspectorProps: React.ComponentProps<typeof RightInspector> | null;
  lunaLineProps: React.ComponentProps<typeof LunaLine>;
  zenMode: boolean;
  terminalOpen: boolean;
  fontFamily: string;
  palette: AppEditorPaneProps['palette'];
  workspaceRootPath: string | null;
  onExitZenMode: () => void;
  onSetDraggingFiles: (dragging: boolean) => void;
  onImportFiles: (files: FileList | File[]) => Promise<void> | void;
  onLoadDiskRoot: (picked: string) => Promise<unknown>;
  showToast: (msg: string) => void;
}

export const AppWorkbenchLayout: React.FC<AppWorkbenchLayoutProps> = ({
  titleBarProps,
  studioSurfaceProps,
  tabBarNode,
  editorPaneProps,
  modalsProps,
  explorerProps,
  dbPanelProps,
  gitPanelProps,
  testsPanelProps,
  terminalProps,
  debugPaneProps,
  rightInspectorProps,
  lunaLineProps,
  zenMode,
  terminalOpen,
  fontFamily,
  palette,
  workspaceRootPath,
  onExitZenMode,
  onSetDraggingFiles,
  onImportFiles,
  onLoadDiskRoot,
  showToast,
}) => {
  const usesDedicatedSidebar = studioSurfaceProps.appMode === 'settings';

  return (
    <div
      className="relative flex h-screen w-screen flex-col overflow-hidden"
      style={{
        backgroundColor: palette.sidebarBg,
        color: palette.text,
        fontFamily: `"${fontFamily}", monospace`,
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(MINDFORGE_DRAG_MIME)) return;
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          onSetDraggingFiles(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) onSetDraggingFiles(false);
      }}
      onDrop={(e) => {
        if (e.dataTransfer.types.includes(MINDFORGE_DRAG_MIME)) return;
        e.preventDefault();
        onSetDraggingFiles(false);
        if (e.dataTransfer.files?.length) void onImportFiles(e.dataTransfer.files);
      }}
    >
      {/* Frameless Custom Global Title Bar */}
      {titleBarProps.settings.showTitlebar && !zenMode && <AppTitleBar {...titleBarProps} />}

      {/* Zen Mode Floating Exit Pill */}
      {zenMode && (
        <button
          type="button"
          onClick={onExitZenMode}
          className="fixed top-3 right-4 z-40 flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11px] opacity-65 transition-opacity hover:opacity-100"
          style={{ backgroundColor: palette.surface, color: palette.text }}
        >
          <Minimize2 className="h-3 w-3" />
          Exit Zen
        </button>
      )}

      {/* Main Studio Row: Left Sidebar + Center Editor/Terminal + Right Companion */}
      <div className={`flex min-h-0 flex-1 overflow-hidden ${zenMode ? '' : 'gap-2 px-2 pt-1.5 pb-1.5'}`}>
        <WorkbenchSidebarSlot
          explorerProps={explorerProps}
          dbPanelProps={dbPanelProps}
          gitPanelProps={gitPanelProps}
          testsPanelProps={testsPanelProps}
          usesDedicatedSidebar={usesDedicatedSidebar}
          workspaceRootPath={workspaceRootPath}
          onLoadDiskRoot={onLoadDiskRoot}
          showToast={showToast}
        />

        <WorkbenchMainSlot
          studioSurfaceProps={studioSurfaceProps}
          tabBarNode={tabBarNode}
          editorPaneProps={editorPaneProps}
          terminalProps={terminalProps}
          sidebarWidth={explorerProps.width}
          onResizeSidebarWidth={explorerProps.onResizeWidth}
          zenMode={zenMode}
          terminalOpen={terminalOpen}
        />

        <WorkbenchRightSlot
          debugPaneProps={debugPaneProps}
          rightInspectorProps={rightInspectorProps}
          palette={palette}
          visible={!zenMode}
        />
      </div>

      {/* Bottom LunaLine Status Bar */}
      {!zenMode && <LunaLine {...lunaLineProps} />}

      {/* Global Modals, Command Palette, ER Diagram Overlay, Tooltips & Drop Zone */}
      <AppModalsLayer {...modalsProps} />
    </div>
  );
};
