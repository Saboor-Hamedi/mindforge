/**
 * @file src/appContainer/WorkbenchMainSlot.tsx
 * @description Center workbench slot for MF IDE.
 * Wraps StudioMainSurface, AppEditorPane, and the persistent InteractiveTerminal drawer.
 * Once opened, InteractiveTerminal stays mounted and hides via CSS so Ctrl+J toggles
 * are instant and never kill running PTY shells or dev servers.
 * @calledBy src/appContainer/AppWorkbenchLayout.tsx
 */
import React, { useEffect, useState } from 'react';
import { StudioMainSurface } from '../components/StudioMainSurface';
import { InteractiveTerminal } from '../components/InteractiveTerminal';
import { PaneErrorBoundary } from '../features/errors/GlobalErrorBell';
import { AppEditorPane, AppEditorPaneProps } from './AppEditorPane';

export interface WorkbenchMainSlotProps {
  studioSurfaceProps: Omit<React.ComponentProps<typeof StudioMainSurface>, 'children'>;
  tabBarNode?: React.ReactNode;
  editorPaneProps: AppEditorPaneProps;
  terminalProps: React.ComponentProps<typeof InteractiveTerminal>;
  sidebarWidth: number;
  onResizeSidebarWidth?: (width: number) => void;
  zenMode: boolean;
  terminalOpen: boolean;
}

export const WorkbenchMainSlot: React.FC<WorkbenchMainSlotProps> = ({
  studioSurfaceProps,
  tabBarNode,
  editorPaneProps,
  terminalProps,
  sidebarWidth,
  onResizeSidebarWidth,
  zenMode,
  terminalOpen,
}) => {
  // Lazily mount the terminal on first open, then keep it alive across Ctrl+J toggles
  const [hasOpenedTerminal, setHasOpenedTerminal] = useState<boolean>(terminalOpen);
  useEffect(() => {
    if (terminalOpen && !hasOpenedTerminal) {
      setHasOpenedTerminal(true);
    }
  }, [terminalOpen, hasOpenedTerminal]);

  const terminalVisible = terminalOpen && !zenMode;

  return (
    <PaneErrorBoundary resetKey={`${studioSurfaceProps.appMode}:${editorPaneProps.activeFile?.id ?? ''}`}>
      <StudioMainSurface
        {...studioSurfaceProps}
        tabBarNode={!zenMode ? tabBarNode : undefined}
        sidebarWidth={sidebarWidth}
        onResizeSidebarWidth={onResizeSidebarWidth}
      >
        {/* Primary / Split Code Editor Pane */}
        <PaneErrorBoundary resetKey={editorPaneProps.activeFile?.id ?? null}>
          <AppEditorPane
            {...editorPaneProps}
            tabBarNode={!zenMode ? tabBarNode : undefined}
          />
        </PaneErrorBoundary>

        {/* Persistent Native PTY Terminal Drawer */}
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
  );
};
