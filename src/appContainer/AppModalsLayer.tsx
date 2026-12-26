/**
 * @file src/appContainer/AppModalsLayer.tsx
 * @description Centralizes all global overlays, modals, and floating layers for the IDE:
 * CommandDock, QuickPaletteModal, Create/Rename/Delete dialogs, UpdateWizardModal,
 * PythonEnvPickerModal, interactive DatabaseSchemaDiagram overlay, tooltips, and drop zone.
 * @calledBy src/appContainer/AppWorkbenchLayout.tsx
 * @collaborators
 *  - src/components/CommandDock.tsx
 *  - src/components/Modals.tsx
 *  - src/components/UpdateWizardModal.tsx
 *  - src/features/python/PythonEnvPickerModal.tsx
 *  - src/features/sql/DatabaseSchemaDiagram.tsx
 */
import React, { Suspense } from 'react';
import {
  AppMode,
  AppSettings,
  DatabaseConnection,
  FileWithPath,
  ThemePalette,
  WorkspaceNode,
} from '../types';
import { PythonEnvInfo } from '../utils/tauriBridge';
import { hexWithAlpha } from '../data/themes';
import {
  CommandPalette,
  CreateNodeModal,
  DeleteConfirmModal,
  RenameModal,
} from '../features/commandPalette';
import { GlobalTooltipLayer } from '../components/IdeTooltip';
import { PythonEnvPickerModal } from '../features/python/PythonEnvPickerModal';
import { NvimCmdlinePopup } from '../features/nvim/NvimCmdlinePopup';

export interface AppModalsLayerProps {
  settings: AppSettings;
  palette: ThemePalette;
  commandDockOpen: boolean;
  setCommandDockOpen: React.Dispatch<React.SetStateAction<boolean>>;
  cmdHistory: string[];
  paletteModal: { open: boolean; mode: 'files' | 'commands' | 'line' | 'symbols' };
  setPaletteModal: React.Dispatch<
    React.SetStateAction<{ open: boolean; mode: 'files' | 'commands' | 'line' | 'symbols' }>
  >;
  visibleFiles: FileWithPath[];
  activeFile: FileWithPath | null;
  createRequest: { kind: 'file' | 'folder'; parentId: string | null; parentPath: string } | null;
  setCreateRequest: React.Dispatch<
    React.SetStateAction<{ kind: 'file' | 'folder'; parentId: string | null; parentPath: string } | null>
  >;
  renameTarget: WorkspaceNode | null;
  setRenameTarget: React.Dispatch<React.SetStateAction<WorkspaceNode | null>>;
  deleteTargets: WorkspaceNode[];
  setDeleteTargets: React.Dispatch<React.SetStateAction<WorkspaceNode[]>>;
  updateWizardOpen: boolean;
  setUpdateWizardOpen: React.Dispatch<React.SetStateAction<boolean>>;
  pythonEnvPickerOpen: boolean;
  setPythonEnvPickerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  workspaceRootPath: string | null;
  activePythonEnv: PythonEnvInfo | null;
  setActivePythonEnv: React.Dispatch<React.SetStateAction<PythonEnvInfo | null>>;
  schemaDiagramConn: DatabaseConnection | null;
  setSchemaDiagramConn: React.Dispatch<React.SetStateAction<DatabaseConnection | null>>;
  draggingFiles: boolean;
  executeCommand: (cmd: string) => void;
  openFileById: (fileId: string) => void;
  createNodeByPath: (
    kind: 'file' | 'folder',
    parentId: string | null,
    rawName: string,
    initialContent?: string
  ) => void;
  handleRenameNode: (nodeId: string, nextName: string) => void;
  handleDeleteNodes: (targetIds: string[]) => void;
  runQuickSql: (sql: string, label?: string) => Promise<void> | void;
  onRunTerminalCommand?: (cmd: string) => void;
  setAppMode: React.Dispatch<React.SetStateAction<AppMode>>;
  showToast: (msg: string) => void;
}

export const AppModalsLayer: React.FC<AppModalsLayerProps> = ({
  settings,
  palette,
  commandDockOpen,
  setCommandDockOpen,
  cmdHistory,
  paletteModal,
  setPaletteModal,
  visibleFiles,
  activeFile,
  createRequest,
  setCreateRequest,
  renameTarget,
  setRenameTarget,
  deleteTargets,
  setDeleteTargets,
  updateWizardOpen,
  setUpdateWizardOpen,
  pythonEnvPickerOpen,
  setPythonEnvPickerOpen,
  workspaceRootPath,
  activePythonEnv,
  setActivePythonEnv,
  schemaDiagramConn,
  setSchemaDiagramConn,
  draggingFiles,
  executeCommand,
  openFileById,
  createNodeByPath,
  handleRenameNode,
  handleDeleteNodes,
  runQuickSql,
  onRunTerminalCommand,
  setAppMode,
  showToast,
}) => {
  void Suspense;
  void updateWizardOpen;
  void setUpdateWizardOpen;
  void schemaDiagramConn;
  void setSchemaDiagramConn;
  void runQuickSql;
  void setAppMode;
  return (
    <>
      {/* Dedicated Neovim Bottom Command Line Popup (Shift + :) */}
      <NvimCmdlinePopup
        open={commandDockOpen}
        history={cmdHistory}
        palette={palette}
        fontFamily={settings.fontFamily}
        onExecute={executeCommand}
        onClose={() => setCommandDockOpen(false)}
      />

      {/* Top Floating Command Palette (Ctrl+P Files, Ctrl+Shift+P Commands >, @ Symbols, # Line) */}
      <CommandPalette
        open={paletteModal.open}
        initialMode={paletteModal.mode}
        files={visibleFiles}
        activeFile={activeFile}
        history={cmdHistory}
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
        onRunTerminalCommand={onRunTerminalCommand}
        onClose={() => setPythonEnvPickerOpen(false)}
      />

      <GlobalTooltipLayer palette={palette} keybindings={settings.keybindings} />

      {draggingFiles && (
        <div
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center backdrop-blur-xs"
          style={{ backgroundColor: hexWithAlpha(palette.bg, 0.85) }}
        >
          <div
            className="rounded-xl border-2 border-dashed px-10 py-8 text-center"
            style={{ borderColor: palette.accent, color: palette.text }}
          >
            <div className="text-sm font-bold" style={{ color: palette.accent }}>
              Drop Code, SQL, or Markdown Files to Import
            </div>
            <div className="mt-1 text-xs" style={{ color: palette.muted }}>
              Supports Python, SQL (PostgreSQL / MariaDB / MySQL / SQLite), TypeScript, JavaScript,
              CSS, Lua, Markdown, and JSON
            </div>
          </div>
        </div>
      )}
    </>
  );
};
