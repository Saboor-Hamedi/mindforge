import React from 'react';
import {
  BarChart3,
  BookOpen,
  FileCode2,
  FolderTree,
  GitFork,
  Package,
  Search,
  Settings,
  Shield,
} from 'lucide-react';
import { AppMode, SidebarView, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';

interface ActivityRailProps {
  appMode: AppMode;
  sidebarOpen: boolean;
  sidebarView: SidebarView;
  isInitLuaActive: boolean;
  activePluginCount: number;
  palette: ThemePalette;
  onSelectExplorer: () => void;
  onSelectSearch: () => void;
  onToggleGraph: () => void;
  onToggleMarketplace: () => void;
  onOpenInitLua: () => void;
  onSetAppMode: (mode: AppMode) => void;
  onOpenSettings: () => void;
}

export const ActivityRail: React.FC<ActivityRailProps> = ({
  appMode,
  sidebarOpen,
  sidebarView,
  isInitLuaActive,
  activePluginCount,
  palette,
  onSelectExplorer,
  onSelectSearch,
  onToggleGraph,
  onToggleMarketplace,
  onOpenInitLua,
  onSetAppMode,
  onOpenSettings,
}) => {
  const iconCls = 'h-4 w-4';
  const topItems = [
    {
      id: 'explorer',
      label: 'Workspace Explorer',
      shortcut: 'Ctrl+B',
      icon: <FolderTree className={iconCls} strokeWidth={1.7} />,
      active: sidebarOpen && sidebarView === 'explorer' && appMode === 'normal',
      onClick: onSelectExplorer,
    },
    {
      id: 'search',
      label: 'Search Across Workspace',
      shortcut: 'Ctrl+Shift+F',
      icon: <Search className={iconCls} strokeWidth={1.7} />,
      active: sidebarOpen && sidebarView === 'search',
      onClick: onSelectSearch,
    },
    {
      id: 'marketplace',
      label: 'Extensions Marketplace',
      sub: `${activePluginCount} active extensions`,
      shortcut: 'Ctrl+Shift+X',
      icon: <Package className={iconCls} strokeWidth={1.7} />,
      active: appMode === 'marketplace',
      onClick: onToggleMarketplace,
    },
    {
      id: 'graph',
      label: 'Knowledge Graph',
      sub: 'Code ↔ Docs wikilink map',
      icon: <GitFork className={iconCls} strokeWidth={1.7} />,
      active: appMode === 'graph',
      onClick: onToggleGraph,
    },
    {
      id: 'lua',
      label: 'Neovim Config (init.lua)',
      sub: '.mindforge/init.lua',
      icon: <FileCode2 className={iconCls} strokeWidth={1.7} />,
      active: isInitLuaActive && appMode === 'normal',
      onClick: onOpenInitLua,
    },
    {
      id: 'scan',
      label: 'WebScan Security Audit',
      sub: 'Run :scan to inspect endpoints',
      icon: <Shield className={iconCls} strokeWidth={1.7} />,
      active: appMode === 'scan_report' || appMode === 'scan_history',
      onClick: () => onSetAppMode(appMode === 'scan_report' ? 'normal' : 'scan_report'),
    },
    {
      id: 'docs',
      label: 'Documentation Hub',
      sub: 'Interactive IDE & Vim reference',
      icon: <BookOpen className={iconCls} strokeWidth={1.7} />,
      active: appMode === 'doc',
      onClick: () => onSetAppMode(appMode === 'doc' ? 'normal' : 'doc'),
    },
    {
      id: 'stats',
      label: 'Git & Profile',
      sub: 'GitHub profile, contributions & repos',
      icon: <BarChart3 className={iconCls} strokeWidth={1.7} />,
      active: appMode === 'stats',
      onClick: () => onSetAppMode(appMode === 'stats' ? 'normal' : 'stats'),
    },
  ];

  return (
    <nav
      aria-label="IDE Activity Rail"
      className="flex h-full w-10 shrink-0 flex-col items-center justify-between py-2 select-none"
      style={{
        backgroundColor: palette.sidebarBg,
        borderRight: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.35 : 0.24)}`,
      }}
    >
      <div className="flex w-full flex-col items-center gap-0.5">
        {topItems.map((item) => (
          <button
            key={item.id}
            type="button"
            data-tooltip={item.label}
            data-tooltip-sub={item.sub}
            data-shortcut={item.shortcut}
            data-tooltip-pos="right"
            onClick={item.onClick}
            className="mf-menu-row relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-[5px] hover:opacity-100"
            style={{
              backgroundColor: item.active ? hexWithAlpha(palette.text, 0.065) : 'transparent',
              color: item.active ? palette.text : hexWithAlpha(palette.muted, 0.72),
            }}
          >
            {item.active && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 bottom-1.5 -left-1 w-[2px] rounded-full"
                style={{ backgroundColor: palette.accent, opacity: 0.85 }}
              />
            )}
            {item.icon}
          </button>
        ))}
      </div>

      <button
        type="button"
        data-tooltip="Settings & Keybindings"
        data-tooltip-sub="VS Code JSON import · Themes · Shortcuts"
        data-shortcut="Ctrl+,"
        data-tooltip-pos="right"
        onClick={onOpenSettings}
        className="mf-menu-row relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-[5px] hover:opacity-100"
        style={{
          backgroundColor: appMode === 'settings' ? hexWithAlpha(palette.text, 0.065) : 'transparent',
          color: appMode === 'settings' ? palette.text : hexWithAlpha(palette.muted, 0.72),
        }}
      >
        {appMode === 'settings' && (
          <span
            aria-hidden="true"
            className="absolute top-1.5 bottom-1.5 -left-1 w-[2px] rounded-full"
            style={{ backgroundColor: palette.accent, opacity: 0.85 }}
          />
        )}
        <Settings className={iconCls} strokeWidth={1.7} />
      </button>
    </nav>
  );
};

