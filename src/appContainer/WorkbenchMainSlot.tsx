/**
 * @file src/appContainer/WorkbenchMainSlot.tsx
 * @description Center workbench slot for MF IDE.
 * Places StudioMainSurface (editor, settings, extensions/marketplace, docs, graph)
 * above a persistent InteractiveTerminal drawer so opening Settings, Extensions,
 * or switching tabs NEVER hides, unmounts, or kills running terminal sessions.
 * @calledBy src/appContainer/AppWorkbenchLayout.tsx
 */
import React, { Suspense, useEffect, useRef, useState } from 'react';
import { StudioMainSurface } from '../components/StudioMainSurface';
import type { InteractiveTerminal as InteractiveTerminalComponent } from '../components/InteractiveTerminal';
import { PaneErrorBoundary } from '../features/errors/GlobalErrorBell';
import { hexWithAlpha } from '../data/themes';
import { isTauriRuntime } from '../utils/tauriBridge';
import { AppEditorPane, AppEditorPaneProps } from './AppEditorPane';

const InteractiveTerminal = React.lazy(() =>
  import('../components/InteractiveTerminal').then((m) => ({ default: m.InteractiveTerminal }))
);
const ProblemsPanel = React.lazy(() =>
  import('../features/diagnostics/ProblemsPanel').then((m) => ({ default: m.ProblemsPanel }))
);

export interface WorkbenchMainSlotProps {
  studioSurfaceProps: Omit<React.ComponentProps<typeof StudioMainSurface>, 'children'>;
  tabBarNode?: React.ReactNode;
  editorPaneProps: AppEditorPaneProps;
  terminalProps: React.ComponentProps<typeof InteractiveTerminalComponent>;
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
  // Lazily mount the terminal on first open, OR pre-warm silently ~1.2s after boot in Tauri desktop mode
  // so the very first Ctrl+J opens instantaneously with the shell prompt already ready.
  const [hasOpenedTerminal, setHasOpenedTerminal] = useState<boolean>(terminalOpen);
  const [problemsOpen, setProblemsOpen] = useState<boolean>(false);
  const killedExplicitlyRef = useRef(false);

  useEffect(() => {
    const onToggleProblems = (ev: Event) => {
      const explicit = (ev as CustomEvent<{ open?: boolean }>).detail?.open;
      setProblemsOpen((prev) => (typeof explicit === 'boolean' ? explicit : !prev));
    };
    window.addEventListener('mindforge:toggle-problems', onToggleProblems);
    return () => window.removeEventListener('mindforge:toggle-problems', onToggleProblems);
  }, []);

  useEffect(() => {
    if (terminalOpen && !hasOpenedTerminal) {
      killedExplicitlyRef.current = false;
      setHasOpenedTerminal(true);
    }
  }, [terminalOpen, hasOpenedTerminal]);

  useEffect(() => {
    if (hasOpenedTerminal || !isTauriRuntime()) return;
    const timer = window.setTimeout(() => {
      if (!killedExplicitlyRef.current) {
        setHasOpenedTerminal(true);
      }
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [hasOpenedTerminal]);

  const isWorkspaceLoading = Boolean(editorPaneProps.isWorkspaceLoading);
  const terminalVisible = terminalOpen && !isWorkspaceLoading;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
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
                tabBarNode={!zenMode && studioSurfaceProps.appMode === 'normal' ? tabBarNode : undefined}
              />
            </PaneErrorBoundary>
          </StudioMainSurface>
        </PaneErrorBoundary>
      </div>

      {/* Workspace-wide Problems Panel (lazy-loaded only when opened) */}
      {problemsOpen && (
        <Suspense fallback={null}>
          <ProblemsPanel
            open={problemsOpen}
            files={editorPaneProps.visibleFiles}
            palette={editorPaneProps.palette}
            enableRuff={true}
            sqlDialect={editorPaneProps.settings.sqlDialect}
            onJumpToProblem={(fileId, offset) => {
              editorPaneProps.openFileById(fileId);
              window.requestAnimationFrame(() => {
                editorPaneProps.setCursor(offset);
              });
            }}
            onClose={() => setProblemsOpen(false)}
          />
        </Suspense>
      )}

      {/* Persistent Native PTY Terminal Drawer — lazy-loaded on first open, kept alive across all tabs */}
      {hasOpenedTerminal && (
        <div
          data-terminal-drawer={terminalVisible ? 'true' : undefined}
          className={`shrink-0 flex-col overflow-hidden ${zenMode ? '' : 'mt-1.5 rounded-[5px]'}`}
          style={{
            display: terminalVisible ? 'flex' : 'none',
            boxShadow: zenMode
              ? undefined
              : `0 8px 26px -8px rgba(0, 0, 0, 0.48), 0 0 0 1px ${hexWithAlpha(editorPaneProps.palette.border, 0.24)}`,
          }}
        >
          <PaneErrorBoundary resetKey="terminal">
            <Suspense fallback={null}>
              <InteractiveTerminal
                {...terminalProps}
                panelVisible={terminalVisible}
                onKillAllTerminals={() => {
                  killedExplicitlyRef.current = true;
                  setHasOpenedTerminal(false);
                  terminalProps.onClose();
                }}
              />
            </Suspense>
          </PaneErrorBoundary>
        </div>
      )}
    </div>
  );
};
