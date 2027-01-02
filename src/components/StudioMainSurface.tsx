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
import type { SettingsSection } from './SettingsStudio';
import { serializeSettingsToLua } from '../utils/luaEngine';
import { syncAppDataIndex } from '../utils/appDataIndex';
import { SEED_WORKSPACE } from '../data/seedWorkspace';
import { VIEW_TAB_IDS } from '../utils/viewTabs';
import { loadTabs } from '../utils/storage';
import { popPreviousAppMode, recordAppModeTransition } from '../utils/appModeHistory';
import { hexWithAlpha } from '../data/themes';
import { emitAppEvent } from '../utils/appEventBus';
import { GlobalViewLoader } from './ui/GlobalViewLoader';

/**
 * Heavy studio surfaces are code-split via React.lazy so initial editor paint stays lean,
 * then kept mounted after first open for instant 0ms tab switching.
 */
const SettingsStudio = React.lazy(() =>
  import('./SettingsStudio').then((m) => ({ default: m.SettingsStudio }))
);
const MarketplaceView = React.lazy(() =>
  import('./MarketplaceView').then((m) => ({ default: m.MarketplaceView }))
);
const KnowledgeGraphView = React.lazy(() =>
  import('./KnowledgeGraphView').then((m) => ({ default: m.KnowledgeGraphView }))
);
const DatabaseSchemaDiagram = React.lazy(() =>
  import('../features/sql/DatabaseSchemaDiagram').then((m) => ({ default: m.DatabaseSchemaDiagram }))
);
const DocsHubView = React.lazy(() =>
  import('./DocsHubView').then((m) => ({ default: m.DocsHubView }))
);
const OfficialDocsView = React.lazy(() =>
  import('../features/officialDocs/OfficialDocsView').then((m) => ({ default: m.OfficialDocsView }))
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
  effectiveExcludePatterns?: string[];
  graphSplitOpen?: boolean;
  onToggleGraphSplit?: () => void;
  onExcludePath?: (relPath: string) => void;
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
  onOpenFileFromStats?: (fileId: string) => void;
  onOpenFileInBackground?: (fileId: string) => void;
  executeCommand: (cmd: string) => void;
  runWebScan: (url: string, opts: { full: boolean; probeForms: boolean; note: string }) => Promise<void>;
  showToast: (msg: string) => void;
  children: React.ReactNode;
}

export const StudioMainSurface: React.FC<StudioMainSurfaceProps> = ({
  appMode,
  tabBarNode,
  effectiveExcludePatterns,
  graphSplitOpen = false,
  onToggleGraphSplit,
  onExcludePath,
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
  onOpenFileFromStats,
  onOpenFileInBackground,
  executeCommand,
  runWebScan,
  showToast,
  children,
}) => {
  const isTwoPaneStudio = false;
  const prevAppModeRef = useRef<AppMode>(appMode);
  const graphSplitRef = useRef<HTMLDivElement | null>(null);
  const [graphSplitRatio, setGraphSplitRatio] = useState(0.56);
  const [hasOpenedSettings, setHasOpenedSettings] = useState(appMode === 'settings');
  const [hasOpenedMarketplace, setHasOpenedMarketplace] = useState(appMode === 'marketplace');
  const [hasOpenedGraph, setHasOpenedGraph] = useState(appMode === 'graph');
  const [hasOpenedStats, setHasOpenedStats] = useState(appMode === 'stats');

  const startGraphSplitResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = graphSplitRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(0.28, Math.min(0.75, (ev.clientX - rect.left) / Math.max(1, rect.width)));
      setGraphSplitRatio(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  useEffect(() => {
    if (prevAppModeRef.current !== appMode) {
      recordAppModeTransition(prevAppModeRef.current, appMode);
      prevAppModeRef.current = appMode;
    }
    if (appMode === 'settings') setHasOpenedSettings(true);
    if (appMode === 'marketplace') setHasOpenedMarketplace(true);
    if (appMode === 'graph') setHasOpenedGraph(true);
    if (appMode === 'stats') setHasOpenedStats(true);
  }, [appMode]);

  const showSettings = hasOpenedSettings || appMode === 'settings';
  const showMarketplace = hasOpenedMarketplace || appMode === 'marketplace';
  const showGraph = hasOpenedGraph || appMode === 'graph';
  const showStats = hasOpenedStats || appMode === 'stats';
  const isSecondaryStudio =
    appMode !== 'normal' &&
    appMode !== 'settings' &&
    appMode !== 'marketplace' &&
    appMode !== 'graph' &&
    appMode !== 'stats';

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

      {/* Code-split on startup, then kept mounted after first open for instant 0ms switching */}
      {showSettings && (
        <div className={appMode === 'settings' ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
          {!settings.zenMode && tabBarNode}
          <Suspense fallback={<GlobalViewLoader palette={palette} />}>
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
          </Suspense>
        </div>
      )}

      {showMarketplace && (
        <div className={appMode === 'marketplace' ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
          {!settings.zenMode && tabBarNode}
          <Suspense fallback={<GlobalViewLoader palette={palette} />}>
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
            onOpenSettings={() => setAppMode('settings')}
            onClose={() => setAppMode(popPreviousAppMode('marketplace'))}
          />
          </Suspense>
        </div>
      )}

      {showGraph && (
        <div className={appMode === 'graph' ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
          {!settings.zenMode && tabBarNode}
          <div ref={graphSplitRef} className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
            <div
              className="flex min-h-0 min-w-0 flex-col overflow-hidden"
              style={{ width: graphSplitOpen ? `${Math.round(graphSplitRatio * 1000) / 10}%` : '100%' }}
            >
              <Suspense fallback={<GlobalViewLoader palette={palette} />}>
              <KnowledgeGraphView
                isActive={appMode === 'graph'}
                nodes={nodes}
                files={files}
                activeFileId={activeFileId}
                workspaceRootPath={workspaceRootPath}
                gitStatusByPath={gitStatusByPath}
                excludePatterns={effectiveExcludePatterns ?? settings.excludePatterns}
                palette={palette}
                fontFamily={settings.fontFamily}
                graphSplitOpen={graphSplitOpen}
                onToggleGraphSplit={onToggleGraphSplit}
                onExcludePath={onExcludePath}
                onOpenFile={(id) => {
                  openFileById(id);
                  updateSettings({ sidebarOpen: true });
                  window.setTimeout(() => {
                    emitAppEvent('mindforge:reveal-node', { nodeId: id });
                  }, 40);
                }}
                onOpenFileInBackground={onOpenFileInBackground}
                onOpenFolder={(folderId) => {
                  setAppMode('normal');
                  updateSettings({ sidebarOpen: true });
                  window.setTimeout(() => {
                    emitAppEvent('mindforge:reveal-node', { nodeId: folderId });
                  }, 60);
                }}
                onClose={() => {
                  setTabs((prev) => prev.filter((t) => t.fileId !== VIEW_TAB_IDS.graph));
                  setAppMode(popPreviousAppMode('graph'));
                }}
              />
              </Suspense>
            </div>

            {appMode === 'graph' && graphSplitOpen && (
              <>
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize graph and code editor"
                  onMouseDown={startGraphSplitResize}
                  className="group relative w-[5px] shrink-0 cursor-col-resize select-none"
                  style={{ backgroundColor: 'transparent' }}
                >
                  <div
                    className="mx-auto h-full w-px transition-colors group-hover:w-[2px]"
                    style={{ backgroundColor: hexWithAlpha(palette.border, 0.36) }}
                  />
                </div>
                <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                  {children}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {showStats && (
        <div className={appMode === 'stats' ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
          {!settings.zenMode && tabBarNode}
          <Suspense fallback={<GlobalViewLoader palette={palette} />}>
            <StatsView
              files={files}
              activity={activity}
              palette={palette}
              fontFamily={settings.fontFamily}
              onOpenFile={onOpenFileFromStats ?? openFileById}
              onClose={() => {
                setTabs((prev) => prev.filter((t) => t.fileId !== VIEW_TAB_IDS.stats));
                setAppMode(popPreviousAppMode('stats'));
              }}
            />
          </Suspense>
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
            setTabs((prev) => prev.filter((t) => t.fileId !== VIEW_TAB_IDS.schema));
            onClearSchemaDiagram?.();
            setAppMode('normal');
          }}
        />
      ) : appMode === 'doc' ? (
        <DocsHubView
          files={files}
          palette={palette}
          initialPageId={docsInitialPageId}
          sidebarWidth={sidebarWidth}
          onResizeSidebarWidth={onResizeSidebarWidth}
          onOpenFileById={openFileById}
          onOpenInitLua={() => (initLuaFile ? openFileById(initLuaFile.id) : executeCommand(':lua'))}
          onImportInitLuaSource={importInitLuaSource}
          onExecuteCommand={(cmd) => {
            executeCommand(cmd);
            setAppMode('normal');
          }}
          onClose={() => setAppMode('normal')}
        />
      ) : appMode === 'official_docs' ? (
        <OfficialDocsView
          files={files}
          palette={palette}
          initialDocId={docsInitialPageId}
          sidebarWidth={sidebarWidth}
          onResizeSidebarWidth={onResizeSidebarWidth}
          onOpenFileById={openFileById}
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
