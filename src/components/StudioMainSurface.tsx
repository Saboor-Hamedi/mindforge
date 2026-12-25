import React from 'react';
import {
  AppDataIndexSnapshot,
  AppMode,
  AppSettings,
  CustomKeymap,
  DailyActivity,
  FileWithPath,
  OpenTab,
  PluginManifest,
  ScanResult,
  ThemePalette,
  WorkspaceNode,
} from '../types';
import { SettingsSection, SettingsStudio } from './SettingsStudio';
import { MarketplaceView } from './MarketplaceView';
import { KnowledgeGraphView } from './KnowledgeGraphView';
import { DocsHubView } from './DocsHubView';
import { HelpView, StatsView, WebScanView } from './SecondaryViews';
import { serializeSettingsToLua } from '../utils/luaEngine';
import { syncAppDataIndex } from '../utils/appDataIndex';
import { SEED_WORKSPACE } from '../data/seedWorkspace';
import { loadTabs } from '../utils/storage';
import { hexWithAlpha } from '../data/themes';

interface StudioMainSurfaceProps {
  appMode: AppMode;
  settings: AppSettings;
  palette: ThemePalette;
  nodes: WorkspaceNode[];
  files: FileWithPath[];
  activeFileId: string | null;
  initLuaFile: FileWithPath | null;
  customKeymaps: CustomKeymap[];
  activity: DailyActivity[];
  scans: ScanResult[];
  activeScan: ScanResult | null;
  scanning: boolean;
  scanError: string | null;
  appDataIndex: AppDataIndexSnapshot;
  settingsInitialSection: SettingsSection;
  docsInitialPageId: string | undefined;
  setNodes: React.Dispatch<React.SetStateAction<WorkspaceNode[]>>;
  setTabs: React.Dispatch<React.SetStateAction<OpenTab[]>>;
  setActiveFileId: React.Dispatch<React.SetStateAction<string | null>>;
  setScans: React.Dispatch<React.SetStateAction<ScanResult[]>>;
  setActiveScan: React.Dispatch<React.SetStateAction<ScanResult | null>>;
  setAppDataIndex: React.Dispatch<React.SetStateAction<AppDataIndexSnapshot>>;
  setAppMode: React.Dispatch<React.SetStateAction<AppMode>>;
  setSettingsInitialSection: React.Dispatch<React.SetStateAction<SettingsSection>>;
  setDocsInitialPageId: React.Dispatch<React.SetStateAction<string | undefined>>;
  setUpdateWizardOpen: React.Dispatch<React.SetStateAction<boolean>>;
  updateSettings: (patch: Partial<AppSettings>) => void;
  syncSettingsToLua: () => void;
  handleOpenSettingsJson: () => void;
  syncSettingsToJson: () => void;
  importInitLuaSource: (luaSource: string) => void;
  createNodeByPath: (kind: 'file' | 'folder', parentId: string | null, rawName: string, initialContent?: string) => void;
  exportVaultJson: () => void;
  importFiles: (fl: FileList | File[]) => Promise<void>;
  handleInstallPlugin: (plugin: PluginManifest) => void;
  handleUninstallPlugin: (plugin: PluginManifest) => void;
  handleTogglePluginEnabled: (plugin: PluginManifest) => void;
  openFileById: (fileId: string) => void;
  executeCommand: (cmd: string) => void;
  runWebScan: (url: string, opts: { full: boolean; probeForms: boolean; note: string }) => Promise<void>;
  showToast: (msg: string) => void;
  children: React.ReactNode;
}

export const StudioMainSurface: React.FC<StudioMainSurfaceProps> = ({
  appMode,
  settings,
  palette,
  nodes,
  files,
  activeFileId,
  initLuaFile,
  customKeymaps,
  activity,
  scans,
  activeScan,
  scanning,
  scanError,
  appDataIndex,
  settingsInitialSection,
  docsInitialPageId,
  setNodes,
  setTabs,
  setActiveFileId,
  setScans,
  setActiveScan,
  setAppDataIndex,
  setAppMode,
  setSettingsInitialSection,
  setDocsInitialPageId,
  setUpdateWizardOpen,
  updateSettings,
  syncSettingsToLua,
  handleOpenSettingsJson,
  syncSettingsToJson,
  importInitLuaSource,
  createNodeByPath,
  exportVaultJson,
  importFiles,
  handleInstallPlugin,
  handleUninstallPlugin,
  handleTogglePluginEnabled,
  openFileById,
  executeCommand,
  runWebScan,
  showToast,
  children,
}) => {
  return (
    <main
      className={`flex min-w-0 flex-1 flex-col overflow-hidden ${settings.zenMode ? '' : 'rounded-xl'}`}
      style={{
        backgroundColor: palette.bg,
        border: settings.zenMode ? 'none' : `1px solid ${hexWithAlpha(palette.border, 0.42)}`,
      }}
    >
      {appMode === 'settings' ? (
        <SettingsStudio
          settings={settings}
          palette={palette}
          initLuaSource={initLuaFile?.content ?? serializeSettingsToLua(settings, customKeymaps)}
          allNodes={nodes}
          appDataIndex={appDataIndex}
          initialSection={settingsInitialSection}
          onUpdateSettings={updateSettings}
          onSyncSettingsToLua={syncSettingsToLua}
          onOpenInitLua={() => (initLuaFile ? openFileById(initLuaFile.id) : executeCommand(':lua'))}
          onOpenSettingsJson={handleOpenSettingsJson}
          onSyncSettingsToJson={syncSettingsToJson}
          onImportInitLuaSource={importInitLuaSource}
          onOpenSettingsDocs={() => {
            setDocsInitialPageId('settings-reference');
            setAppMode('doc');
          }}
          onReindexAppData={() => setAppDataIndex(syncAppDataIndex(settings))}
          onCreatePythonDbScript={(path, content) => createNodeByPath('file', null, path, content)}
          onOpenUpdateWizard={() => setUpdateWizardOpen(true)}
          onOpenMarketplace={() => setAppMode('marketplace')}
          onExportVault={exportVaultJson}
          onImportFiles={(fl) => void importFiles(fl)}
          onResetVault={() => {
            setNodes(SEED_WORKSPACE);
            const seededTabs = loadTabs(SEED_WORKSPACE);
            setTabs(seededTabs);
            setActiveFileId(seededTabs[0]?.fileId ?? null);
            setAppMode('normal');
            showToast('Restored starter IDE workspace');
          }}
          onStatusToast={showToast}
          onClose={() => setAppMode('normal')}
        />
      ) : appMode === 'marketplace' ? (
        <MarketplaceView
          installedPlugins={settings.installedPlugins}
          disabledPlugins={settings.disabledPlugins}
          palette={palette}
          fontFamily={settings.fontFamily}
          onInstallPlugin={handleInstallPlugin}
          onUninstallPlugin={handleUninstallPlugin}
          onTogglePluginEnabled={handleTogglePluginEnabled}
          onSyncPluginsToLua={syncSettingsToLua}
          onOpenInitLua={() => (initLuaFile ? openFileById(initLuaFile.id) : executeCommand(':lua'))}
          onClose={() => setAppMode('normal')}
        />
      ) : appMode === 'graph' ? (
        <KnowledgeGraphView
          nodes={nodes}
          files={files}
          activeFileId={activeFileId}
          excludePatterns={settings.excludePatterns}
          palette={palette}
          fontFamily={settings.fontFamily}
          onOpenFile={openFileById}
          onClose={() => setAppMode('normal')}
        />
      ) : appMode === 'stats' ? (
        <StatsView
          files={files}
          activity={activity}
          palette={palette}
          fontFamily={settings.fontFamily}
          onOpenFile={openFileById}
          onClose={() => setAppMode('normal')}
        />
      ) : appMode === 'doc' ? (
        <DocsHubView
          files={files}
          palette={palette}
          initialPageId={docsInitialPageId}
          onOpenFileById={openFileById}
          onCreatePythonExample={(path, content) => createNodeByPath('file', null, path, content)}
          onOpenInitLua={() => (initLuaFile ? openFileById(initLuaFile.id) : executeCommand(':lua'))}
          onOpenSettingsJson={handleOpenSettingsJson}
          onOpenDatabaseSettings={() => {
            setSettingsInitialSection('databases');
            setAppMode('settings');
          }}
          onOpenUpdateWizard={() => setUpdateWizardOpen(true)}
          onOpenMarketplace={() => setAppMode('marketplace')}
          onOpenGraph={() => setAppMode('graph')}
          onExecuteCommand={(cmd) => {
            executeCommand(cmd);
            setAppMode('normal');
          }}
          onClose={() => setAppMode('normal')}
        />
      ) : appMode === 'help' ? (
        <HelpView palette={palette} fontFamily={settings.fontFamily} onClose={() => setAppMode('normal')} />
      ) : appMode === 'scan_report' || appMode === 'scan_history' ? (
        <WebScanView
          mode={appMode}
          scans={scans}
          activeScan={activeScan}
          scanning={scanning}
          scanError={scanError}
          palette={palette}
          fontFamily={settings.fontFamily}
          onRunScan={(url, opts) => void runWebScan(url, opts)}
          onSelectScan={setActiveScan}
          onDeleteScan={(id) => {
            setScans((prev) => prev.filter((s) => s.id !== id));
            if (activeScan?.id === id) setActiveScan(null);
          }}
          onSwitchMode={setAppMode}
          onClose={() => setAppMode('normal')}
        />
      ) : (
        children
      )}
    </main>
  );
};
