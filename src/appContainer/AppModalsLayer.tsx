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
import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { removeAppConfig, setAppConfig } from '../utils/appConfigStore';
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
  CreateNodeModal,
  DeleteConfirmModal,
  RenameModal,
} from '../features/commandPalette';
import { GlobalTooltipLayer } from '../components/IdeTooltip';
import { NvimCmdlinePopup } from '../features/nvim/NvimCmdlinePopup';
import { RecorderCountdownHud, RecorderPanel } from '../features/recorder';
import { ZoomHudOverlay } from '../components/ZoomHudOverlay';

const CommandPalette = React.lazy(() =>
  import('../features/commandPalette/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const PythonEnvPickerModal = React.lazy(() =>
  import('../features/python/PythonEnvPickerModal').then((m) => ({ default: m.PythonEnvPickerModal }))
);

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
  updateSettings: (patch: Partial<AppSettings>) => void;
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
  updateSettings,
  runQuickSql,
  onRunTerminalCommand,
  setAppMode,
  showToast,
}) => {
  void schemaDiagramConn;
  void setSchemaDiagramConn;
  void runQuickSql;
  const handleCloseCmdline = useCallback(() => setCommandDockOpen(false), [setCommandDockOpen]);
  const [recorderOpen, setRecorderOpen] = useState(false);

  useEffect(() => {
    const onToggleRecorder = () => setRecorderOpen((v) => !v);
    window.addEventListener('mindforge:toggle-recorder', onToggleRecorder);
    return () => window.removeEventListener('mindforge:toggle-recorder', onToggleRecorder);
  }, []);

  return (
    <>
      {/* Transparent Floating Zoom Percentage HUD */}
      <ZoomHudOverlay zoomLevel={settings.zoomLevel} palette={palette} />

      {/* Transparent Round Top-Center 3-2-1 Recorder Countdown HUD */}
      <RecorderCountdownHud palette={palette} />

      {/* Subtle Floating IDE Screen Recorder Bar (persists outside : cmdline popup) */}
      {recorderOpen && (
        <div className="fixed right-4 bottom-9 z-[998] max-w-[92vw]" data-no-drag="true">
          <RecorderPanel palette={palette} onClose={() => setRecorderOpen(false)} />
        </div>
      )}

      {/* Dedicated Neovim Bottom Command Line Popup (Shift + :) */}
      <NvimCmdlinePopup
        open={commandDockOpen}
        history={cmdHistory}
        palette={palette}
        fontFamily={settings.fontFamily}
        onExecute={executeCommand}
        onClose={handleCloseCmdline}
      />

      {/* Top Floating Command Palette (lazy-loaded on first open) */}
      {paletteModal.open && (
        <Suspense fallback={null}>
          <CommandPalette
            open={paletteModal.open}
            initialMode={paletteModal.mode}
            files={visibleFiles}
            activeFile={activeFile}
            history={cmdHistory}
            keybindings={settings.keybindings}
            activeThemeKind={settings.themeKind}
            activeCustomThemeId={settings.customThemeId ?? null}
            palette={palette}
            fontFamily={settings.fontFamily}
            onSelectFile={openFileById}
            onCreateFileByPath={(path) => createNodeByPath('file', null, path)}
            onRunCommand={executeCommand}
            onPreviewTheme={(themeKind, customThemeId) =>
              updateSettings({ themeKind, customThemeId })
            }
            onCommitTheme={(themeKind, customThemeId, label) => {
              if (settings.customThemeId && settings.customThemeId !== customThemeId) {
                void import('../features/marketplace/openVsxThemes').then((m) =>
                  m.recordThemeHistory(settings.customThemeId)
                );
              }
              updateSettings({ themeKind, customThemeId });
              showToast(`Color Theme: ${label}`);
            }}
            onOpenMarketplace={() => setAppMode('marketplace')}
            onClose={() => setPaletteModal((p) => ({ ...p, open: false }))}
          />
        </Suspense>
      )}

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

      {pythonEnvPickerOpen && (
        <Suspense fallback={null}>
          <PythonEnvPickerModal
            open={pythonEnvPickerOpen}
            workspaceRootPath={workspaceRootPath}
            activeEnv={activePythonEnv}
            palette={palette}
            onSelectEnv={(env) => {
              setActivePythonEnv(env);
              if (env) {
                setAppConfig('mindforge_active_python_env_v1', env);
                showToast(`Python env: ${env.name} (${env.kind})`);
              } else {
                removeAppConfig('mindforge_active_python_env_v1');
                showToast('Reset to system default Python');
              }
            }}
            onRunTerminalCommand={onRunTerminalCommand}
            onClose={() => setPythonEnvPickerOpen(false)}
          />
        </Suspense>
      )}

      <GlobalTooltipLayer palette={palette} keybindings={settings.keybindings} />

      {draggingFiles && (
        <div
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center backdrop-blur-sm transition-opacity"
          style={{ backgroundColor: hexWithAlpha(palette.bg, 0.78) }}
        >
          <div
            className="flex flex-col items-center gap-2.5 rounded-2xl border-2 border-dashed px-12 py-9 text-center shadow-2xl"
            style={{
              borderColor: palette.accent,
              backgroundColor: hexWithAlpha(palette.surface, 0.92),
              color: palette.text,
            }}
          >
            <div
              className="flex h-12 w-12 items-center justify-center rounded-xl"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, 0.14),
                color: palette.accent,
              }}
            >
              <FolderOpen className="h-6 w-6" />
            </div>
            <div className="text-sm font-semibold tracking-tight" style={{ color: palette.text }}>
              Drop Project Folder or Files to Open
            </div>
            <div className="max-w-xs text-[11px] leading-relaxed" style={{ color: palette.muted }}>
              Drop a folder to open the workspace at its disk path, or drop files to import them.
            </div>
          </div>
        </div>
      )}
    </>
  );
};
