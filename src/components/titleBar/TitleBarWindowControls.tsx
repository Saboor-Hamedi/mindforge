/**
 * @file src/components/titleBar/TitleBarWindowControls.tsx
 * @description Frameless window minimize/maximize/close buttons and helper to build
 * plugin-driven menu items for `AppTitleBar`'s Studio dropdown.
 */
import React from 'react';
import { Download, Minimize2, Minus, Radio, Square, X } from 'lucide-react';
import { AppMode, AppSettings, FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { isTauriRuntime, tauriCloseWindow, tauriMinimizeWindow } from '../../utils/tauriBridge';
import { resolveDynamicTitleMenuItems } from '../../features/menus/dynamicMenuRegistry';
import type { StudioMenuItem } from '../../features/menus/StudioMenuDropdown';

interface BuildDynamicMenuArgs {
  activePlugins?: Set<string>;
  settings: AppSettings;
  files: FileWithPath[];
  activeFileId: string | null;
  openFileById: (fileId: string) => void;
  onInstallPlugin?: (pluginId: string) => void;
  onExecuteCommand?: (command: string) => void;
  showToast: (msg: string) => void;
}

/**
 * Resolves the dynamic `Plugins` section entries inside the title bar menu based
 * on the active file type and which extensions are currently installed/enabled.
 */
export function buildDynamicTitleMenuItems({
  activePlugins,
  settings,
  files,
  activeFileId,
  openFileById,
  onInstallPlugin,
  onExecuteCommand,
  showToast,
}: BuildDynamicMenuArgs): StudioMenuItem[] {
  const activeFileObj = files.find((f) => f.id === activeFileId);
  const resolvedPlugins =
    activePlugins ??
    new Set(
      settings.installedPlugins.filter((id) => !settings.disabledPlugins.includes(id))
    );

  return resolveDynamicTitleMenuItems({
    activePlugins: resolvedPlugins,
    language: activeFileObj?.language,
    fileName: activeFileObj?.name,
  }).map((dyn) => ({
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
        if (activeFileObj && /\.html?$/i.test(activeFileObj.name)) {
          window.dispatchEvent(new CustomEvent('mindforge:toggle-live-preview'));
          return;
        }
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
        return;
      }
      if (dyn.kind === 'install-plugin') {
        if (onInstallPlugin) {
          onInstallPlugin(dyn.pluginId);
        } else {
          window.dispatchEvent(
            new CustomEvent('mindforge:install-plugin', {
              detail: { pluginId: dyn.pluginId },
            })
          );
        }
        return;
      }
      if (dyn.kind === 'command' && dyn.command && onExecuteCommand) {
        onExecuteCommand(dyn.command);
      }
    },
  }));
}

interface TitleBarWindowControlsProps {
  palette: ThemePalette;
  appMode: AppMode;
  activeFileId: string | null;
  isWindowMaximized: boolean;
  setAppMode: (m: AppMode) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  closeTab: (fileId: string) => void;
  handleToggleMaximizeWindow: () => Promise<void>;
  showToast: (msg: string) => void;
}

export const TitleBarWindowControls: React.FC<TitleBarWindowControlsProps> = ({
  palette,
  appMode,
  activeFileId,
  isWindowMaximized,
  setAppMode,
  updateSettings,
  closeTab,
  handleToggleMaximizeWindow,
  showToast,
}) => (
  <>
    <span
      aria-hidden="true"
      className="mx-1 h-3.5 w-px"
      style={{ backgroundColor: hexWithAlpha(palette.border, 0.45) }}
    />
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
  </>
);
