import React, { useRef } from 'react';
import {
  BarChart3,
  BookOpen,
  Braces,
  Command,
  Download,
  EyeOff,
  FileCode2,
  Maximize2,
  Minimize2,
  Minus,
  Network,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Square,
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
import { EditorTabBar } from './EditorTabBar';
import { GlobalErrorBell } from '../features/errors/GlobalErrorBell';
import { StudioMenuDropdown } from '../features/menus/StudioMenuDropdown';
import {
  isTauriRuntime,
  tauriCloseWindow,
  tauriMinimizeWindow,
  tauriStartDragging,
} from '../utils/tauriBridge';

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
  handleOpenSettingsJson: () => void;
  handleOpenDefaultSettings?: () => void;
  handleOpenInitLua: () => void;
  handleToggleMaximizeWindow: () => Promise<void>;
  showToast: (msg: string) => void;
}

export const AppTitleBar: React.FC<AppTitleBarProps> = ({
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
  handleOpenSettingsJson,
  handleOpenDefaultSettings,
  handleOpenInitLua,
  handleToggleMaximizeWindow,
  showToast,
}) => {
  const studioMenuBtnRef = useRef<HTMLButtonElement | null>(null);
  return (
    <header
      data-tauri-drag-region
      onMouseDown={(e) => {
        if (!isTauriRuntime()) return;
        const target = e.target as HTMLElement | null;
        if (
          target?.closest(
            'button, input, textarea, a, [role="button"], [role="tab"], [role="listbox"], [role="option"], [data-tab-item], [data-dropdown], [data-no-drag], [draggable="true"]'
          )
        ) {
          return;
        }
        if (e.buttons === 1) {
          if (e.detail === 2) {
            void handleToggleMaximizeWindow();
          } else {
            void tauriStartDragging();
          }
        }
      }}
      className="mf-no-scrollbar relative z-30 flex h-10 shrink-0 items-center justify-between gap-2 pl-2.5 pr-1 text-xs select-none"
      style={{
        backgroundColor: palette.sidebarBg,
        borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Left: Unified MF Avatar + Sidebar Toggle (Ctrl+B) */}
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
          data-shortcut={getShortcutLabel('toggleSidebar') ?? 'Ctrl+B'}
          aria-label="Toggle sidebar"
          className="group relative flex h-7 cursor-pointer items-center gap-1.5 overflow-hidden rounded-lg px-2 text-[10.5px] font-bold tracking-tight transition-all hover:opacity-100"
          style={{
            backgroundColor:
              settings.sidebarOpen && appMode === 'normal'
                ? hexWithAlpha(palette.bg, 0.88)
                : hexWithAlpha(palette.bg, 0.48),
            border: `1px solid ${
              settings.sidebarOpen && appMode === 'normal'
                ? hexWithAlpha(palette.border, 0.58)
                : hexWithAlpha(palette.border, 0.34)
            }`,
            color: palette.text,
          }}
        >
          <span
            aria-hidden="true"
            className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-r-full transition-opacity"
            style={{
              backgroundColor: palette.accent,
              opacity: settings.sidebarOpen && appMode === 'normal' ? 0.95 : 0,
            }}
          />
          <span className="transition-transform group-hover:scale-105">
            M<span style={{ color: palette.accent }}>F</span>
          </span>
          <span
            aria-hidden="true"
            className="h-3 w-[1px]"
            style={{ backgroundColor: hexWithAlpha(palette.border, 0.55) }}
          />
          {settings.sidebarOpen && appMode === 'normal' ? (
            <PanelLeftClose className="h-3.5 w-3.5 transition-colors" style={{ color: palette.accent }} />
          ) : (
            <PanelLeftOpen className="h-3.5 w-3.5 transition-colors" style={{ color: palette.muted }} />
          )}
        </button>
      </div>

      {/* Center: Scrollable, Reorderable Open File Strip + Closable Studio View Tab */}
      <EditorTabBar
        tabs={tabs}
        files={files}
        activeFileId={activeFileId}
        appMode={appMode}
        showTabs={settings.showTabs}
        savedBaselines={savedBaselines}
        closedTabsCount={closedTabsCount}
        palette={palette}
        fontFamily={settings.fontFamily}
        newFileShortcut={getShortcutLabel('newFile') ?? 'Ctrl+N'}
        onSelectTab={openFileById}
        onCloseTab={closeTab}
        onCloseOtherTabs={closeOtherTabs}
        onCloseTabsToRight={closeTabsToRight}
        onCloseSavedTabs={closeSavedTabs}
        onCloseAllTabs={closeAllTabs}
        onReopenClosedTab={reopenClosedTab}
        onReorderTabs={reorderTabs}
        onSplitTab={openInSplitPane}
        splitOpen={Boolean(splitFile)}
        onToggleSplit={toggleSplitEditor}
        onCloseAppMode={() => setAppMode('normal')}
        onNewFile={() => setCreateRequest({ kind: 'file', parentId: null, parentPath: '' })}
        onCopyPath={copyPathToClipboard}
      />

      {/* Right: Quiet, Minimal Utility Icon Strip */}
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={() => setPaletteModal({ open: true, mode: 'files' })}
          data-tooltip="Quick Open & Commands"
          data-shortcut={getShortcutLabel('quickOpen') ?? 'Ctrl+P'}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg opacity-70 transition-all hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <Command className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setAppMode((m) => (m === 'graph' ? 'normal' : 'graph'))}
          data-tooltip={appMode === 'graph' ? 'Back to Code' : 'Project Graph'}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-all hover:opacity-100"
          style={{
            backgroundColor: appMode === 'graph' ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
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
          data-shortcut={getShortcutLabel('openAi') ?? 'Ctrl+Shift+A'}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-all hover:opacity-100"
          style={{
            backgroundColor: rightPaneOpen ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
            color: rightPaneOpen ? palette.accent : hexWithAlpha(palette.muted, 0.78),
          }}
        >
          <Sparkles className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => setTerminalOpen((v) => !v)}
          data-tooltip="Terminal"
          data-shortcut={getShortcutLabel('toggleTerminal') ?? 'Ctrl+J'}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-all hover:opacity-100"
          style={{
            backgroundColor: terminalOpen ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
            color: terminalOpen ? palette.accent : hexWithAlpha(palette.muted, 0.78),
          }}
        >
          <TerminalIcon className="h-3.5 w-3.5" />
        </button>

            <span
              aria-hidden="true"
              className="mx-1 h-3.5 w-px"
              style={{ backgroundColor: hexWithAlpha(palette.border, 0.45) }}
            />

        <GlobalErrorBell palette={palette} />

        <div className="relative">
          <button
            ref={studioMenuBtnRef}
            type="button"
            onClick={() => setStudioMenuOpen((v) => !v)}
            data-tooltip="Settings & Studio Menu"
            data-shortcut={getShortcutLabel('openSettings') ?? 'Ctrl+,'}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-all hover:opacity-100"
            style={{
              backgroundColor:
                studioMenuOpen || appMode === 'settings' ? hexWithAlpha(palette.bg, 0.78) : 'transparent',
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
                shortcut: getShortcutLabel('openAi') ?? 'Ctrl+Shift+A',
                icon: <Sparkles className="h-3.5 w-3.5" />,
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
                id: 'settings-json',
                section: 'Configuration',
                label: 'Edit settings.json',
                shortcut: ':settings',
                icon: <Braces className="h-3.5 w-3.5" />,
                onClick: handleOpenSettingsJson,
              },
              ...(handleOpenDefaultSettings
                ? [
                    {
                      id: 'default-settings-json',
                      section: 'Configuration' as const,
                      label: 'Default Settings (Read-Only)',
                      shortcut: ':defaults',
                      icon: <Braces className="h-3.5 w-3.5" />,
                      onClick: handleOpenDefaultSettings,
                    },
                  ]
                : []),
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
                icon: <Sparkles className="h-3.5 w-3.5" />,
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
                id: 'updates',
                section: 'Tools',
                label: 'Updates & Install',
                shortcut: ':update',
                icon: <Download className="h-3.5 w-3.5" />,
                onClick: () => setUpdateWizardOpen(true),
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
