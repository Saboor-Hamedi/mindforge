import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Bot,
  Braces,
  Check,
  Command,
  Download,
  EyeOff,
  FileCode2,
  KeyRound,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  Network,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  RotateCw,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Square,
  Tag,
  Terminal as TerminalIcon,
  X,
} from 'lucide-react';
import {
  AppMode,
  AppSettings,
  FileWithPath,
  KeybindingActionId,
  OpenTab,
  RightPaneTab,
  ThemePalette,
} from '../types';
import { hexWithAlpha } from '../data/themes';
import { SettingsSection } from './SettingsStudio';
import { GlobalErrorBell } from '../features/errors/GlobalErrorBell';
import { StudioMenuDropdown } from '../features/menus/StudioMenuDropdown';
import { resolveDynamicTitleMenuItems } from '../features/menus/dynamicMenuRegistry';
import {
  isTauriRuntime,
  tauriCloseWindow,
  tauriMinimizeWindow,
  tauriStartDragging,
} from '../utils/tauriBridge';
import {
  detectHostPlatform,
  downloadUpdateAsset,
  fetchLiveReleaseInfo,
  launchDownloadedUpdate,
  LiveReleaseInfo,
} from '../features/updater/releaseClient';

interface AppTitleBarProps {
  settings: AppSettings;
  palette: ThemePalette;
  appMode: AppMode;
  tabs: OpenTab[];
  files: FileWithPath[];
  activeFileId: string | null;
  splitFile: FileWithPath | null;
  savedBaselines: Record<string, string>;
  closedTabsCount: number;
  rightPaneOpen: boolean;
  rightPaneTab: RightPaneTab;
  terminalOpen: boolean;
  studioMenuOpen: boolean;
  isWindowMaximized: boolean;
  getShortcutLabel: (id: KeybindingActionId) => string | undefined;
  setAppMode: React.Dispatch<React.SetStateAction<AppMode>>;
  updateSettings: (patch: Partial<AppSettings>) => void;
  setPaletteModal: React.Dispatch<
    React.SetStateAction<{ open: boolean; mode: 'files' | 'commands' | 'symbols' | 'line' }>
  >;
  setDebugSession: React.Dispatch<React.SetStateAction<null>>;
  setRightPaneTab: React.Dispatch<React.SetStateAction<RightPaneTab>>;
  setRightPaneOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setTerminalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setStudioMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setSettingsInitialSection: React.Dispatch<React.SetStateAction<SettingsSection>>;
  setDocsInitialPageId: React.Dispatch<React.SetStateAction<string | undefined>>;
  setUpdateWizardOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setCreateRequest: React.Dispatch<
    React.SetStateAction<{ kind: 'file' | 'folder'; parentId: string | null; parentPath: string } | null>
  >;
  openFileById: (fileId: string) => void;
  closeTab: (fileId: string) => void;
  closeOtherTabs: (keepFileId: string) => void;
  closeTabsToRight: (anchorFileId: string) => void;
  closeSavedTabs: () => void;
  closeAllTabs: () => void;
  reopenClosedTab: () => void;
  reorderTabs: (fromIndex: number, toIndex: number) => void;
  openInSplitPane: (fileId: string) => void;
  toggleSplitEditor: () => void;
  copyPathToClipboard: (path: string) => void;
  handleOpenInitLua: () => void;
  handleToggleMaximizeWindow: () => Promise<void>;
  activePlugins?: Set<string>;
  onInstallPlugin?: (pluginId: string) => void;
  onExecuteCommand?: (command: string) => void;
  showToast: (msg: string) => void;
}

const AppTitleBarInner: React.FC<AppTitleBarProps> = ({
  activePlugins,
  onInstallPlugin,
  onExecuteCommand,
  settings,
  palette,
  appMode,
  tabs,
  files,
  activeFileId,
  splitFile,
  savedBaselines,
  closedTabsCount,
  rightPaneOpen,
  rightPaneTab,
  terminalOpen,
  studioMenuOpen,
  isWindowMaximized,
  getShortcutLabel,
  setAppMode,
  updateSettings,
  setPaletteModal,
  setDebugSession,
  setRightPaneTab,
  setRightPaneOpen,
  setTerminalOpen,
  setStudioMenuOpen,
  setSettingsInitialSection,
  setDocsInitialPageId,
  setUpdateWizardOpen,
  setCreateRequest,
  openFileById,
  closeTab,
  closeOtherTabs,
  closeTabsToRight,
  closeSavedTabs,
  closeAllTabs,
  reopenClosedTab,
  reorderTabs,
  openInSplitPane,
  toggleSplitEditor,
  copyPathToClipboard,
  handleOpenInitLua,
  handleToggleMaximizeWindow,
  showToast,
}) => {
  const studioMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<LiveReleaseInfo | null>(null);
  const [updateStage, setUpdateStage] = useState<'idle' | 'downloading' | 'ready'>('idle');
  const [downloadPct, setDownloadPct] = useState<number | null>(null);
  const [downloadedInstallerPath, setDownloadedInstallerPath] = useState<string | null>(null);

  void setUpdateWizardOpen;

  // Silently check for a newer release in the background; show header update pill ONLY when an update exists
  useEffect(() => {
    let alive = true;
    void fetchLiveReleaseInfo().then((info) => {
      if (!alive) return;
      if (info.hasUpdate) setAvailableUpdate(info);
    });
    return () => {
      alive = false;
    };
  }, []);

  const handleHeaderUpdateClick = async () => {
    if (!availableUpdate || updateStage === 'downloading') return;

    if (updateStage === 'ready' && downloadedInstallerPath) {
      showToast(`Launching MF IDE v${availableUpdate.version} installer…`);
      const res = await launchDownloadedUpdate(downloadedInstallerPath);
      if (!res.ok) {
        showToast(res.error ?? 'Could not launch update installer');
      }
      return;
    }

    const platform = detectHostPlatform();
    const asset =
      availableUpdate.assets.find((a) => a.platform === platform) ??
      availableUpdate.assets[0] ??
      null;
    if (!asset) {
      window.open(availableUpdate.releaseUrl, '_blank', 'noopener,noreferrer');
      showToast(`Opened GitHub Releases for v${availableUpdate.version}`);
      return;
    }

    setUpdateStage('downloading');
    setDownloadPct(0);
    showToast(`Downloading MF IDE v${availableUpdate.version}…`);
    const res = await downloadUpdateAsset(asset.url, asset.name, asset.sizeBytes, (pct) => {
      setDownloadPct(pct);
    });
    if (res.ok && res.path) {
      setDownloadedInstallerPath(res.path);
      setDownloadPct(100);
      setUpdateStage('ready');
      showToast(`✓ MF IDE v${availableUpdate.version} ready — click Restart`);
    } else {
      setUpdateStage('idle');
      setDownloadPct(null);
      showToast(`✗ ${res.error ?? `Download failed for v${availableUpdate.version}`}`);
    }
  };

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={(e) => {
        const target = e.target as HTMLElement | null;
        if (
          target?.closest(
            'button, input, textarea, a, [role="button"], [role="tab"], [role="listbox"], [role="option"], [data-tab-item], [data-dropdown], [data-no-drag], [draggable="true"]'
          )
        ) {
          return;
        }
        e.preventDefault();
        void handleToggleMaximizeWindow();
      }}
      onMouseDown={(e) => {
        if (!isTauriRuntime() || e.button !== 0 || e.detail !== 1) return;
        const target = e.target as HTMLElement | null;
        if (
          target?.closest(
            'button, input, textarea, a, [role="button"], [role="tab"], [role="listbox"], [role="option"], [data-tab-item], [data-dropdown], [data-no-drag], [draggable="true"]'
          )
        ) {
          return;
        }
        const startX = e.clientX;
        const startY = e.clientY;
        let started = false;
        const onMove = (mv: MouseEvent) => {
          if (started || (mv.buttons & 1) === 0) {
            cleanup();
            return;
          }
          if (Math.hypot(mv.clientX - startX, mv.clientY - startY) >= 4) {
            started = true;
            cleanup();
            void tauriStartDragging();
          }
        };
        const cleanup = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', cleanup);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', cleanup);
      }}
      className="mf-no-scrollbar relative z-30 grid h-9 shrink-0 grid-cols-[1fr_minmax(180px,420px)_1fr] items-center gap-2 pl-2.5 pr-1 text-xs select-none"
      style={{
        backgroundColor: palette.sidebarBg,
        borderBottom: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.35 : 0.22)}`,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Left: Borderless MF Avatar + Sidebar Toggle */}
      <div className="flex shrink-0 items-center">
        <button
          type="button"
          onClick={() => {
            if (appMode !== 'normal') {
              setAppMode('normal');
              updateSettings({ sidebarOpen: true });
            } else {
              updateSettings({ sidebarOpen: !settings.sidebarOpen });
            }
          }}
          data-tooltip={settings.sidebarOpen && appMode === 'normal' ? 'Hide sidebar' : 'Show sidebar'}
          data-shortcut-action="toggleSidebar"
          data-shortcut={getShortcutLabel('toggleSidebar') ?? 'Ctrl+B'}
          aria-label="Toggle sidebar"
          className="mf-menu-row group relative flex h-[26px] cursor-pointer items-center gap-1.5 overflow-hidden rounded-[5px] px-2 text-[10.5px] font-semibold tracking-tight"
          style={{
            backgroundColor: 'transparent',
            color: palette.text,
          }}
        >
          <span>
            M<span style={{ color: palette.accent }}>F</span>
          </span>
          {settings.sidebarOpen && appMode === 'normal' ? (
            <PanelLeftClose className="h-[13.5px] w-[13.5px] transition-colors" style={{ color: palette.accent }} />
          ) : (
            <PanelLeftOpen className="h-[13.5px] w-[13.5px] transition-colors" style={{ color: palette.muted }} />
          )}
        </button>
      </div>

      {/* Center: True Dead-Center Command Palette Trigger Pill */}
      <div
        data-tauri-drag-region
        className="flex h-full w-full min-w-0 items-center justify-center px-1"
      >
        <button
          type="button"
          onClick={() => setPaletteModal({ open: true, mode: 'commands' })}
          data-tooltip="Search files & commands"
          data-shortcut-action="commandPalette"
          data-shortcut={getShortcutLabel('commandPalette') ?? 'Ctrl+Shift+P'}
          className="group flex h-[24px] w-full max-w-[400px] cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 text-[11.5px] transition-all"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, palette.isLight ? 0.72 : 0.46),
            border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.48 : 0.34)}`,
            color: hexWithAlpha(palette.text, 0.8),
            boxShadow: palette.isLight
              ? 'inset 0 1px 2px rgba(15,23,42,0.04)'
              : 'inset 0 1px 0 rgba(255,255,255,0.03)',
          }}
        >
          <span className="flex min-w-0 flex-1 items-center justify-center gap-1.5">
            <Search
              className="h-3 w-3 shrink-0 opacity-60 transition-opacity group-hover:opacity-95"
              style={{ color: palette.accent }}
            />
            <span className="truncate font-normal opacity-85 group-hover:opacity-100">
              {activeFileId ? files.find((f) => f.id === activeFileId)?.name ?? 'Search MindForge' : 'Search MindForge'}
            </span>
          </span>
          <kbd
            className="hidden shrink-0 rounded-[4px] px-1.5 py-[1px] font-mono text-[9.5px] font-medium opacity-60 transition-opacity group-hover:opacity-95 sm:inline-block"
            style={{
              backgroundColor: hexWithAlpha(palette.surface, 0.8),
              color: palette.muted,
              border: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
            }}
          >
            {getShortcutLabel('quickOpen') ?? 'Ctrl+P'}
          </kbd>
        </button>
      </div>

      {/* Right: Quiet, Minimal Utility Icon Strip */}
      <div className="flex shrink-0 items-center justify-end gap-0.5">
        {availableUpdate && (
          <button
            type="button"
            disabled={updateStage === 'downloading'}
            onClick={() => void handleHeaderUpdateClick()}
            data-tooltip={
              updateStage === 'ready'
                ? `Restart to install MF IDE v${availableUpdate.version}`
                : updateStage === 'downloading'
                  ? `Downloading MF IDE v${availableUpdate.version}…`
                  : `Update to MF IDE v${availableUpdate.version}`
            }
            className="relative mr-1 flex h-[22px] cursor-pointer items-center gap-1.5 overflow-hidden rounded-[4px] px-2 text-[10.5px] font-medium transition-opacity hover:opacity-90 disabled:cursor-wait"
            style={{
              backgroundColor:
                updateStage === 'ready'
                  ? '#10B981'
                  : updateStage === 'downloading'
                    ? hexWithAlpha(palette.accent, 0.25)
                    : palette.accent,
              color: updateStage === 'downloading' ? palette.text : palette.bg,
            }}
          >
            {updateStage === 'downloading' && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-150 ease-out"
                style={{
                  width: `${Math.max(6, downloadPct ?? 0)}%`,
                  backgroundColor: hexWithAlpha(palette.accent, 0.55),
                }}
              />
            )}
            <span className="relative z-10 flex items-center gap-1.5">
              {updateStage === 'downloading' ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : updateStage === 'ready' ? (
                <RotateCw className="h-3 w-3" />
              ) : (
                <Download className="h-3 w-3" />
              )}
              <span className="tabular-nums">
                {updateStage === 'downloading'
                  ? `${Math.round(downloadPct ?? 0)}%`
                  : updateStage === 'ready'
                    ? 'Restart'
                    : 'Update'}
              </span>
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setPaletteModal({ open: true, mode: 'files' })}
          data-tooltip="Quick Open & Commands"
          data-shortcut-action="quickOpen"
          data-shortcut={getShortcutLabel('quickOpen') ?? 'Ctrl+P'}
          className="mf-menu-row flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] opacity-70 hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <Command className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setAppMode((m) => (m === 'graph' ? 'normal' : 'graph'))}
          data-tooltip={appMode === 'graph' ? 'Back to Code' : 'Project Graph'}
          className="mf-menu-row flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] hover:opacity-100"
          style={{
            backgroundColor: appMode === 'graph' ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
            color: appMode === 'graph' ? palette.accent : hexWithAlpha(palette.muted, 0.78),
          }}
        >
          <Network className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => {
            if (rightPaneOpen && rightPaneTab === 'ai') {
              setRightPaneOpen(false);
            } else {
              setDebugSession(null);
              setRightPaneTab('ai');
              setRightPaneOpen(true);
            }
          }}
          data-tooltip="AI & Inspector"
          data-shortcut-action="openAi"
          data-shortcut={getShortcutLabel('openAi') ?? 'Ctrl+Shift+B'}
          className="mf-menu-row flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] hover:opacity-100"
          style={{
            backgroundColor: rightPaneOpen ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
            color: rightPaneOpen ? palette.accent : hexWithAlpha(palette.muted, 0.78),
          }}
        >
          <Bot className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setTerminalOpen((v) => !v)}
          data-tooltip="Terminal"
          data-shortcut-action="toggleTerminal"
          data-shortcut={getShortcutLabel('toggleTerminal') ?? 'Ctrl+J'}
          className="mf-menu-row flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] hover:opacity-100"
          style={{
            backgroundColor: terminalOpen ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
            color: terminalOpen ? palette.accent : hexWithAlpha(palette.muted, 0.78),
          }}
        >
          <TerminalIcon className="h-3.5 w-3.5" />
        </button>

        <span
          aria-hidden="true"
          className="mx-1 h-3.5 w-px"
          style={{ backgroundColor: hexWithAlpha(palette.border, 0.32) }}
        />

        <GlobalErrorBell palette={palette} />

        <div className="relative">
          <button
            ref={studioMenuBtnRef}
            type="button"
            onClick={() => setStudioMenuOpen((v) => !v)}
            data-tooltip="Settings & Studio Menu"
            data-shortcut-action="openSettings"
            data-shortcut={getShortcutLabel('openSettings') ?? 'Ctrl+,'}
            className="mf-menu-row flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] hover:opacity-100"
            style={{
              backgroundColor:
                studioMenuOpen || appMode === 'settings' ? hexWithAlpha(palette.bg, 0.72) : 'transparent',
              color:
                studioMenuOpen || appMode === 'settings'
                  ? palette.text
                  : hexWithAlpha(palette.muted, 0.78),
            }}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>

          <StudioMenuDropdown
            open={studioMenuOpen}
            anchorRef={studioMenuBtnRef}
            palette={palette}
            onClose={() => setStudioMenuOpen(false)}
            items={[
              {
                id: 'prefs',
                section: 'Workspace',
                label: 'Preferences',
                shortcut: getShortcutLabel('openSettings') ?? 'Ctrl+,',
                icon: <Settings className="h-3.5 w-3.5" />,
                onClick: () => {
                  setSettingsInitialSection('appearance');
                  setAppMode('settings');
                },
              },
              {
                id: 'agent-keys',
                section: 'Workspace',
                label: 'AI Agent & Keys',
                shortcut: getShortcutLabel('openAi') ?? 'Ctrl+Shift+B',
                icon: <KeyRound className="h-3.5 w-3.5" />,
                onClick: () => {
                  setSettingsInitialSection('agent');
                  setAppMode('settings');
                },
              },
              {
                id: 'exclusions',
                section: 'Workspace',
                label: 'Files & Exclusions',
                shortcut: ':excludes',
                icon: <EyeOff className="h-3.5 w-3.5" />,
                onClick: () => {
                  setSettingsInitialSection('exclusions');
                  setAppMode('settings');
                },
              },
              {
                id: 'extensions',
                section: 'Workspace',
                label: 'Extensions',
                shortcut: getShortcutLabel('openMarketplace') ?? 'Ctrl+Shift+X',
                icon: <Package className="h-3.5 w-3.5" />,
                onClick: () => setAppMode('marketplace'),
              },
              {
                id: 'zen',
                section: 'Workspace',
                label: 'Zen Focus Mode',
                shortcut: getShortcutLabel('toggleZen') ?? 'Ctrl+K Z',
                icon: <Maximize2 className="h-3.5 w-3.5" />,
                onClick: () => updateSettings({ zenMode: true }),
              },
              {
                id: 'init-lua',
                section: 'Configuration',
                label: 'Edit init.lua',
                shortcut: ':lua',
                icon: <FileCode2 className="h-3.5 w-3.5" />,
                onClick: handleOpenInitLua,
              },
              {
                id: 'changelog',
                section: 'Tools',
                label: 'Release Notes',
                shortcut: ':changelog',
                icon: <Tag className="h-3.5 w-3.5" />,
                onClick: () => setAppMode('changelog'),
              },
              {
                id: 'docs',
                section: 'Tools',
                label: 'Documentation',
                shortcut: ':doc',
                icon: <BookOpen className="h-3.5 w-3.5" />,
                onClick: () => {
                  setDocsInitialPageId(undefined);
                  setAppMode('doc');
                },
              },
              {
                id: 'scan',
                section: 'Tools',
                label: 'Security Scan',
                shortcut: ':scan',
                icon: <Shield className="h-3.5 w-3.5" />,
                onClick: () => setAppMode('scan_report'),
              },
              {
                id: 'stats',
                section: 'Tools',
                label: 'Statistics',
                shortcut: ':stats',
                icon: <BarChart3 className="h-3.5 w-3.5" />,
                onClick: () => setAppMode('stats'),
              },
              ...(() => {
                const activeFileObj = files.find((f) => f.id === activeFileId);
                return resolveDynamicTitleMenuItems({
                  activePlugins:
                    activePlugins ??
                    new Set(
                      settings.installedPlugins.filter(
                        (id) => !settings.disabledPlugins.includes(id)
                      )
                    ),
                  language: activeFileObj?.language,
                  fileName: activeFileObj?.name,
                });
              })().map((dyn) => ({
                id: dyn.id,
                section: 'Plugins' as const,
                label: dyn.label,
                shortcut: dyn.shortLabel,
                icon:
                  dyn.kind === 'run-live' ? (
                    <Radio className="h-3.5 w-3.5" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  ),
                onClick: () => {
                  if (dyn.kind === 'run-live') {
                    const active = files.find((f) => f.id === activeFileId);
                    if (active && /\.html?$/i.test(active.name)) {
                      window.dispatchEvent(new CustomEvent('mindforge:toggle-live-preview'));
                    } else {
                      const htmlFile = files.find((f) => /\.html?$/i.test(f.name));
                      if (htmlFile) {
                        openFileById(htmlFile.id);
                        window.setTimeout(
                          () => window.dispatchEvent(new CustomEvent('mindforge:toggle-live-preview')),
                          60
                        );
                      } else {
                        showToast('Open or create an HTML file to start Live Server');
                      }
                    }
                  } else if (dyn.kind === 'install-plugin') {
                    if (onInstallPlugin) {
                      onInstallPlugin(dyn.pluginId);
                    } else {
                      window.dispatchEvent(
                        new CustomEvent('mindforge:install-plugin', {
                          detail: { pluginId: dyn.pluginId },
                        })
                      );
                    }
                  } else if (dyn.kind === 'command' && dyn.command) {
                    if (onExecuteCommand) onExecuteCommand(dyn.command);
                  }
                },
              })),
            ]}
          />
        </div>

        <span
          aria-hidden="true"
          className="mx-1 h-3.5 w-px"
          style={{ backgroundColor: hexWithAlpha(palette.border, 0.45) }}
        />

        {/* Global Native Frameless Window Controls */}
        <div className="flex shrink-0 items-center gap-0.5 pl-0.5">
          <button
            type="button"
            aria-label="Minimize window"
            data-tooltip="Minimize"
            onClick={(e) => {
              e.currentTarget.blur();
              if (isTauriRuntime()) {
                void tauriMinimizeWindow();
              } else {
                updateSettings({ sidebarOpen: false });
              }
            }}
            className="flex h-7 w-8 cursor-pointer items-center justify-center rounded-md opacity-70 transition-colors hover:bg-white/10 hover:opacity-100"
            style={{ color: palette.text }}
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label={isWindowMaximized ? 'Restore window' : 'Maximize window'}
            data-tooltip={isWindowMaximized ? 'Restore' : 'Maximize'}
            onClick={(e) => {
              e.currentTarget.blur();
              void handleToggleMaximizeWindow();
            }}
            className="flex h-7 w-8 cursor-pointer items-center justify-center rounded-md opacity-70 transition-colors hover:bg-white/10 hover:opacity-100"
            style={{ color: palette.text }}
          >
            {isWindowMaximized ? <Minimize2 className="h-3 w-3" /> : <Square className="h-3 w-3" />}
          </button>
          <button
            type="button"
            aria-label="Close window"
            data-tooltip="Close"
            onClick={() => {
              if (isTauriRuntime()) {
                void tauriCloseWindow();
              } else if (appMode !== 'normal') {
                setAppMode('normal');
              } else if (activeFileId) {
                closeTab(activeFileId);
              } else {
                showToast('Running in browser preview — close tab or run native desktop app');
              }
            }}
            className="flex h-7 w-8 cursor-pointer items-center justify-center rounded-md opacity-75 transition-colors hover:bg-rose-500/85 hover:text-white hover:opacity-100"
            style={{ color: palette.text }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};

export const AppTitleBar = React.memo(AppTitleBarInner);
