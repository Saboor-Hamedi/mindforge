/**
 * @file src/appContainer/WorkbenchSidebarSlot.tsx
 * @description Left workbench sidebar slot for MF IDE.
 * Mounts ExplorerSidebar inside an isolated PaneErrorBoundary and wires the
 * Database, Git, and Test Runner sub-panels plus native project folder picking.
 * @calledBy src/appContainer/AppWorkbenchLayout.tsx
 */
import React from 'react';
import { ExplorerSidebar } from '../components/ExplorerSidebar';
import { GitPanel } from '../components/GitPanel';
import { TestRunnerPanel } from '../components/TestRunnerPanel';
import { DatabaseExplorerPanel } from '../features/sql/DatabaseExplorerPanel';
import { PaneErrorBoundary } from '../features/errors/GlobalErrorBell';
import { fsPickFolder } from '../utils/tauriBridge';

export interface WorkbenchSidebarSlotProps {
  explorerProps: Omit<
    React.ComponentProps<typeof ExplorerSidebar>,
    'dbPanelNode' | 'gitPanelNode' | 'testsPanelNode'
  >;
  dbPanelProps: React.ComponentProps<typeof DatabaseExplorerPanel>;
  gitPanelProps: React.ComponentProps<typeof GitPanel>;
  testsPanelProps: React.ComponentProps<typeof TestRunnerPanel>;
  /** True when full-surface Settings mode supplies its own dedicated sidebar */
  usesDedicatedSidebar: boolean;
  workspaceRootPath: string | null;
  onLoadDiskRoot: (picked: string) => Promise<unknown>;
  showToast: (msg: string) => void;
}

export const WorkbenchSidebarSlot: React.FC<WorkbenchSidebarSlotProps> = ({
  explorerProps,
  dbPanelProps,
  gitPanelProps,
  testsPanelProps,
  usesDedicatedSidebar,
  workspaceRootPath,
  onLoadDiskRoot,
  showToast,
}) => (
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
);
