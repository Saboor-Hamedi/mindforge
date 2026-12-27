/**
 * @file src/appContainer/AppWorkbenchLayout.tsx
 * @description Pure layout shell for the entire MindForge IDE desktop workbench.
 * Renders the frameless TitleBar, ExplorerSidebar (with Database & Git panels),
 * StudioMainSurface (containing AppEditorPane & InteractiveTerminal), PythonDebugPane,
 * RightInspector, LunaLine status bar, and AppModalsLayer.
 * @calledBy src/appContainer/AppContainer.tsx
 * @collaborators
 *  - src/components/AppTitleBar.tsx
 *  - src/components/ExplorerSidebar.tsx
 *  - src/components/StudioMainSurface.tsx
 *  - src/components/InteractiveTerminal.tsx
 *  - src/components/RightInspector.tsx
 *  - src/components/LunaLine.tsx
 *  - src/appContainer/AppEditorPane.tsx
 *  - src/appContainer/AppModalsLayer.tsx
 */
import React, { useCallback, useEffect, useState } from 'react';
import { getAppConfig, setAppConfig } from '../utils/appConfigStore';
import { Minimize2 } from 'lucide-react';
import { hexWithAlpha } from '../data/themes';
import { AppTitleBar } from '../components/AppTitleBar';
import { ExplorerSidebar, MINDFORGE_DRAG_MIME } from '../components/ExplorerSidebar';
import { StudioMainSurface } from '../components/StudioMainSurface';
import { PaneErrorBoundary } from '../features/errors/GlobalErrorBell';
import { InteractiveTerminal } from '../components/InteractiveTerminal';
import { PythonDebugPane } from '../components/PythonDebugPane';
import { RightInspector } from '../components/RightInspector';
import { LunaLine } from '../components/LunaLine';
import { GitPanel } from '../components/GitPanel';
import { TestRunnerPanel } from '../components/TestRunnerPanel';
import { DatabaseExplorerPanel } from '../features/sql/DatabaseExplorerPanel';
import { fsPickFolder } from '../utils/tauriBridge';
import { AppEditorPane, AppEditorPaneProps } from './AppEditorPane';
import { AppModalsLayer, AppModalsLayerProps } from './AppModalsLayer';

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
  const [rightPaneWidth, setRightPaneWidth] = useState<number>(() => {
    const saved = Number(getAppConfig<number | string>('mindforge_right_pane_width_v1', 380));
    if (Number.isFinite(saved) && saved >= 260 && saved <= 720) return saved;
    return 380;
  });
  const [resizingRight, setResizingRight] = useState(false);
  const [hasOpenedTerminal, setHasOpenedTerminal] = useState<boolean>(terminalOpen);
  useEffect(() => {
    if (terminalOpen && !hasOpenedTerminal) {
      setHasOpenedTerminal(true);
    }
  }, [terminalOpen, hasOpenedTerminal]);
  const terminalVisible = terminalOpen && !zenMode;

  const startRightResize = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = rightPaneWidth;
    setResizingRight(true);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: PointerEvent) => {
      const delta = startX - ev.clientX;
      const next = Math.max(260, Math.min(720, Math.round(startW + delta)));
      setRightPaneWidth(next);
    };
    const onUp = (ev: PointerEvent) => {
      const delta = startX - ev.clientX;
      const finalW = Math.max(260, Math.min(720, Math.round(startW + delta)));
      setResizingRight(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      setAppConfig('mindforge_right_pane_width_v1', finalW);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }, [rightPaneWidth]);

  const hasRightCompanion = !zenMode && Boolean(debugPaneProps || rightInspectorProps);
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

      {/* Main Studio Row: Explorer Sidebar + Primary Surface + Optional Companion Drawer */}
      <div className={`flex min-h-0 flex-1 overflow-hidden ${zenMode ? '' : 'gap-2 px-2 pt-1.5 pb-1.5'}`}>
        <PaneErrorBoundary resetKey={explorerProps.view}>
          <ExplorerSidebar
            {...explorerProps}
            open={usesDedicatedSidebar ? false : explorerProps.open}
            dbPanelNode={<DatabaseExplorerPanel {...dbPanelProps} />}
            gitPanelNode={<GitPanel {...gitPanelProps} />}
            testsPanelNode={<TestRunnerPanel {...testsPanelProps} />}
            workspaceRootPath={workspaceRootPath}
            onChooseProjectFolder={() => {
              void fsPickFolder().then(async (picked) => {
                if (!picked) return;
                try {
                  await onLoadDiskRoot(picked);
                  showToast(`Opened folder: ${picked}`);
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Failed to open project folder');
                }
              });
            }}
          />
        </PaneErrorBoundary>

        <PaneErrorBoundary resetKey={`${studioSurfaceProps.appMode}:${editorPaneProps.activeFile?.id ?? ''}`}>
          <StudioMainSurface
            {...studioSurfaceProps}
            tabBarNode={!zenMode ? tabBarNode : undefined}
            sidebarWidth={explorerProps.width}
            onResizeSidebarWidth={explorerProps.onResizeWidth}
          >
            <PaneErrorBoundary resetKey={editorPaneProps.activeFile?.id ?? null}>
              <AppEditorPane
                {...editorPaneProps}
                tabBarNode={!zenMode ? tabBarNode : undefined}
              />
            </PaneErrorBoundary>
            {hasOpenedTerminal && (
              <div
                className="shrink-0 flex-col"
                style={{ display: terminalVisible ? 'flex' : 'none' }}
              >
                <PaneErrorBoundary resetKey="terminal">
                  <InteractiveTerminal {...terminalProps} panelVisible={terminalVisible} />
                </PaneErrorBoundary>
              </div>
            )}
          </StudioMainSurface>
        </PaneErrorBoundary>

        {hasRightCompanion && (
          <div className="relative flex h-full shrink-0" style={{ width: rightPaneWidth }}>
            {/* Smooth 12px Left-Edge Resize Splitter with Visible Pill Handle */}
            <div
              role="separator"
              aria-orientation="vertical"
              title="Drag to resize right sidebar (double-click to reset)"
              onPointerDown={startRightResize}
              onDoubleClick={() => {
                setRightPaneWidth(380);
                setAppConfig('mindforge_right_pane_width_v1', 380);
              }}
              className="group absolute top-0 bottom-0 -left-2 z-30 flex w-3 cursor-col-resize items-center justify-center"
            >
              <span
                className="h-12 w-1 rounded-full transition-all group-hover:h-16"
                style={{
                  backgroundColor: resizingRight
                    ? palette.accent
                    : hexWithAlpha(palette.border, 0.72),
                }}
              />
            </div>

            <div
              className="flex h-full w-full min-w-0 overflow-hidden rounded-[5px]"
              style={{
                backgroundColor: palette.bg,
                boxShadow: `0 8px 26px -8px rgba(0, 0, 0, 0.48), 0 0 0 1px ${hexWithAlpha(palette.border, 0.24)}`,
              }}
            >
              <PaneErrorBoundary resetKey={debugPaneProps ? 'debug' : rightInspectorProps?.activeTab ?? 'right'}>
                {debugPaneProps ? (
                  <PythonDebugPane {...debugPaneProps} />
                ) : (
                  rightInspectorProps && <RightInspector {...rightInspectorProps} />
                )}
              </PaneErrorBoundary>
            </div>
          </div>
        )}
      </div>

      {/* Bottom LunaLine Status Bar */}
      {!zenMode && <LunaLine {...lunaLineProps} />}

      {/* Global Modals, Command Palette, ER Diagram Overlay, Tooltips & Drop Zone */}
      <AppModalsLayer {...modalsProps} />
    </div>
  );
};
