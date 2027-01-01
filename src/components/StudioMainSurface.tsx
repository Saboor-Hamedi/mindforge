import React, { Suspense, useEffect, useRef, useState } from 'react';
import {
  AppDataIndexSnapshot,
  AppMode,
  AppSettings,
  CustomKeymap,
  DailyActivity,
  DatabaseConnection,
  FileWithPath,
  OpenTab,
  PluginManifest,
  ScanResult,
  ThemePalette,
  WorkspaceNode,
} from '../types';
import { SettingsStudio, type SettingsSection } from './SettingsStudio';
import { MarketplaceView } from './MarketplaceView';
import { serializeSettingsToLua } from '../utils/luaEngine';
import { syncAppDataIndex } from '../utils/appDataIndex';
import { SEED_WORKSPACE } from '../data/seedWorkspace';
import { loadTabs } from '../utils/storage';
import { popPreviousAppMode, recordAppModeTransition } from '../utils/appModeHistory';
import { hexWithAlpha } from '../data/themes';
import { GlobalViewLoader } from './ui/GlobalViewLoader';
import { KnowledgeGraphView } from './KnowledgeGraphView';
const DatabaseSchemaDiagram = React.lazy(() =>
  import('../features/sql/DatabaseSchemaDiagram').then((m) => ({ default: m.DatabaseSchemaDiagram }))
);
const DocsHubView = React.lazy(() =>
  import('./DocsHubView').then((m) => ({ default: m.DocsHubView }))
);
const ReleaseNotesView = React.lazy(() =>
  import('../features/changelog/ReleaseNotesView').then((m) => ({ default: m.ReleaseNotesView }))
);
const HelpView = React.lazy(() =>
  import('./SecondaryViews').then((m) => ({ default: m.HelpView }))
);
const StatsView = React.lazy(() =>
  import('./SecondaryViews').then((m) => ({ default: m.StatsView }))
);
const WebScanView = React.lazy(() =>
  import('./SecondaryViews').then((m) => ({ default: m.WebScanView }))
);

interface StudioMainSurfaceProps {
  appMode: AppMode;
  tabBarNode?: React.ReactNode;
  schemaDiagramConn?: DatabaseConnection | null;
  onClearSchemaDiagram?: () => void;
  runQuickSql?: (sql: string, label?: string) => Promise<void> | void;
  sidebarWidth?: number;
  onResizeSidebarWidth?: (nextWidth: number) => void;
  settings: AppSettings;
  palette: ThemePalette;
  nodes: WorkspaceNode[];
  files: FileWithPath[];
  activeFileId: string | null;
  workspaceRootPath?: string | null;
  gitStatusByPath?: Record<string, 'M' | 'A' | 'D' | 'U'>;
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
  updateSettings: (patch: Partial<AppSettings>) => void;
  syncSettingsToLua: () => void;
  importInitLuaSource: (luaSource: string) => void;
  createNodeByPath: (kind: 'file' | 'folder', parentId: string | null, rawName: string, initialContent?: string) => void;
  exportVaultJson: () => void;
  importFiles: (fl: FileList | File[]) => Promise<void>;
  handleInstallPlugin: (plugin: PluginManifest) => void;
  handleUninstallPlugin: (plugin: PluginManifest) => void;
  handleTogglePluginEnabled: (plugin: PluginManifest) => void;
  openFileById: (fileId: string) => void;
  onOpenFileInBackground?: (fileId: string) => void;
  executeCommand: (cmd: string) => void;
  runWebScan: (url: string, opts: { full: boolean; probeForms: boolean; note: string }) => Promise<void>;
  showToast: (msg: string) => void;
  children: React.ReactNode;
}

export const StudioMainSurface: React.FC<StudioMainSurfaceProps> = ({
  appMode,
  tabBarNode,
  schemaDiagramConn,
  onClearSchemaDiagram,
  runQuickSql,
  sidebarWidth = 228,
  onResizeSidebarWidth,
  settings,
  palette,
  nodes,
  files,
  activeFileId,
  workspaceRootPath,
  gitStatusByPath,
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
  updateSettings,
  syncSettingsToLua,
  importInitLuaSource,
  createNodeByPath,
  exportVaultJson,
  importFiles,
  handleInstallPlugin,
  handleUninstallPlugin,
  handleTogglePluginEnabled,
  openFileById,
  onOpenFileInBackground,
  executeCommand,
  runWebScan,
  showToast,
  children,
}) => {
  const isTwoPaneStudio = appMode === 'settings';
  const prevAppModeRef = useRef<AppMode>(appMode);
  const [hasOpenedSettings, setHasOpenedSettings] = useState(appMode === 'settings');
  const [hasOpenedMarketplace, setHasOpenedMarketplace] = useState(appMode === 'marketplace');
  const [hasOpenedGraph, setHasOpenedGraph] = useState(appMode === 'graph');

  useEffect(() => {
    if (prevAppModeRef.current !== appMode) {
      recordAppModeTransition(prevAppModeRef.current, appMode);
      prevAppModeRef.current = appMode;
    }
    if (appMode === 'settings') setHasOpenedSettings(true);
    if (appMode === 'marketplace') setHasOpenedMarketplace(true);
    if (appMode === 'graph') setHasOpenedGraph(true);
  }, [appMode]);

  const showSettings = hasOpenedSettings || appMode === 'settings';
  const showMarketplace = hasOpenedMarketplace || appMode === 'marketplace';
  const showGraph = hasOpenedGraph || appMode === 'graph';
  const isSecondaryStudio =
    appMode !== 'normal' && appMode !== 'settings' && appMode !== 'marketplace' && appMode !== 'graph';

  return (
    <main
      className={`flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${settings.zenMode || isTwoPaneStudio ? '' : 'rounded-[5px]'}`}
      style={{
        backgroundColor: isTwoPaneStudio ? 'transparent' : palette.bg,
        boxShadow:
          settings.zenMode || isTwoPaneStudio
            ? undefined
            : `0 8px 26px -8px rgba(0, 0, 0, 0.48), 0 0 0 1px ${hexWithAlpha(palette.border, 0.24)}`,
      }}
    >
      {appMode === 'normal' && children}

      {/* Eagerly imported & kept mounted after first open for instant 0ms switching */}
      {showSettings && (
        <div className={appMode === 'settings' ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
          <SettingsStudio
            isActive={appMode === 'settings'}
            settings={settings}
            palette={palette}
            sidebarWidth={sidebarWidth}
            onResizeSidebarWidth={onResizeSidebarWidth}
            initLuaSource={initLuaFile?.content ?? serializeSettingsToLua(settings, customKeymaps)}
            allNodes={nodes}
            appDataIndex={appDataIndex}
            initialSection={settingsInitialSection}
            onUpdateSettings={updateSettings}
            onSyncSettingsToLua={syncSettingsToLua}
            onOpenInitLua={() => (initLuaFile ? openFileById(initLuaFile.id) : executeCommand(':lua'))}
            onImportInitLuaSource={importInitLuaSource}
            onOpenSettingsDocs={() => {
              setDocsInitialPageId('settings-reference');
              setAppMode('doc');
            }}
            onReindexAppData={() => setAppDataIndex(syncAppDataIndex(settings))}
            onCreatePythonDbScript={(path, content) => createNodeByPath('file', null, path, content)}
            onOpenUpdateWizard={() => setAppMode('changelog')}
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
            onClose={() => setAppMode(popPreviousAppMode('settings'))}
          />
        </div>
      )}

      {showMarketplace && (
        <div className={appMode === 'marketplace' ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
          {!settings.zenMode && tabBarNode}
          <MarketplaceView
            isActive={appMode === 'marketplace'}
            installedPlugins={settings.installedPlugins}
            disabledPlugins={settings.disabledPlugins}
            activeCustomThemeId={settings.customThemeId}
            sidebarWidth={sidebarWidth}
            onResizeSidebarWidth={onResizeSidebarWidth}
            palette={palette}
            fontFamily={settings.fontFamily}
            onInstallPlugin={handleInstallPlugin}
            onUninstallPlugin={handleUninstallPlugin}
            onTogglePluginEnabled={handleTogglePluginEnabled}
            onApplyCustomTheme={(themeId) => {
              if (settings.customThemeId && settings.customThemeId !== themeId) {
                void import('../features/marketplace/openVsxThemes').then((m) =>
                  m.recordThemeHistory(settings.customThemeId)
                );
              }
              updateSettings({ customThemeId: themeId });
            }}
            onStatusToast={showToast}
            onSyncPluginsToLua={syncSettingsToLua}
            onOpenInitLua={() => (initLuaFile ? openFileById(initLuaFile.id) : executeCommand(':lua'))}
            onClose={() => setAppMode(popPreviousAppMode('marketplace'))}
          />
        </div>
      )}

      {showGraph && (
        <div className={appMode === 'graph' ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
          {!settings.zenMode && tabBarNode}
          <KnowledgeGraphView
            isActive={appMode === 'graph'}
            nodes={nodes}
            files={files}
            activeFileId={activeFileId}
            workspaceRootPath={workspaceRootPath}
            gitStatusByPath={gitStatusByPath}
            excludePatterns={settings.excludePatterns}
            palette={palette}
            fontFamily={settings.fontFamily}
            onOpenFile={(id) => {
              openFileById(id);
              updateSettings({ sidebarOpen: true });
              window.setTimeout(() => {
                window.dispatchEvent(new CustomEvent('mindforge:reveal-node', { detail: { nodeId: id } }));
              }, 40);
            }}
            onOpenFileInBackground={onOpenFileInBackground}
            onOpenFolder={(folderId) => {
              setAppMode('normal');
              updateSettings({ sidebarOpen: true });
              window.setTimeout(() => {
                window.dispatchEvent(new CustomEvent('mindforge:reveal-node', { detail: { nodeId: folderId } }));
              }, 60);
            }}
            onClose={() => setAppMode(popPreviousAppMode('graph'))}
          />
        </div>
      )}

      {isSecondaryStudio && (
        <Suspense fallback={<GlobalViewLoader palette={palette} />}>
        <>
          {/* Keep EditorTabBar visible on tab-based studio views (Schema Graph, Docs, Changelog, Stats, Help, Scan) */}
          {!settings.zenMode && tabBarNode}
          {appMode === 'schema' && schemaDiagramConn ? (
        <DatabaseSchemaDiagram
          connection={schemaDiagramConn}
          palette={palette}
          onRunQuery={(sql, label) => {
            if (runQuickSql) void runQuickSql(sql, label);
          }}
          onCreateSqlEditor={(fileName, content) => {
            createNodeByPath('file', null, fileName, content);
            onClearSchemaDiagram?.();
            setAppMode('normal');
          }}
          onClose={() => {
            onClearSchemaDiagram?.();
            setAppMode('normal');
          }}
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
          onOpenDatabaseSettings={() => {
            setSettingsInitialSection('databases');
            setAppMode('settings');
          }}
          onOpenUpdateWizard={() => setAppMode('changelog')}
          onOpenMarketplace={() => setAppMode('marketplace')}
          onOpenGraph={() => setAppMode('graph')}
          onExecuteCommand={(cmd) => {
            executeCommand(cmd);
            setAppMode('normal');
          }}
          onClose={() => setAppMode('normal')}
        />
      ) : appMode === 'changelog' ? (
        <ReleaseNotesView
          palette={palette}
          fontFamily={settings.fontFamily}
          fontSize={settings.fontSize}
          files={files}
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
        </>
        </Suspense>
      )}
    </main>
  );
};
