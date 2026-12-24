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
  const topItems = [
    {
      id: 'explorer',
      title: 'Workspace Explorer (Ctrl+B)',
      icon: <FolderTree className="h-[18px] w-[18px]" />,
      active: sidebarOpen && sidebarView === 'explorer' && appMode === 'normal',
      onClick: onSelectExplorer,
    },
    {
      id: 'search',
      title: 'Search Across Files (Ctrl+Shift+F)',
      icon: <Search className="h-[18px] w-[18px]" />,
      active: sidebarOpen && sidebarView === 'search',
      onClick: onSelectSearch,
    },
    {
      id: 'marketplace',
      title: `Plugin Marketplace — ${activePluginCount} active (:plugins)`,
      icon: <Package className="h-[18px] w-[18px]" />,
      active: appMode === 'marketplace',
      onClick: onToggleMarketplace,
    },
    {
      id: 'graph',
      title: 'Code ↔ Docs Knowledge Graph (:graph)',
      icon: <GitFork className="h-[18px] w-[18px]" />,
      active: appMode === 'graph',
      onClick: onToggleGraph,
    },
    {
      id: 'lua',
      title: 'Neovim Config (.mindforge/init.lua)',
      icon: <FileCode2 className="h-[18px] w-[18px]" />,
      active: isInitLuaActive && appMode === 'normal',
      onClick: onOpenInitLua,
    },
    {
      id: 'scan',
      title: 'WebScan Security Audit (:scan)',
      icon: <Shield className="h-[18px] w-[18px]" />,
      active: appMode === 'scan_report' || appMode === 'scan_history',
      onClick: () => onSetAppMode(appMode === 'scan_report' ? 'normal' : 'scan_report'),
    },
    {
      id: 'docs',
      title: 'Built-in Guides (:doc)',
      icon: <BookOpen className="h-[18px] w-[18px]" />,
      active: appMode === 'doc',
      onClick: () => onSetAppMode(appMode === 'doc' ? 'normal' : 'doc'),
    },
    {
      id: 'stats',
      title: 'Workspace Statistics (:stats)',
      icon: <BarChart3 className="h-[18px] w-[18px]" />,
      active: appMode === 'stats',
      onClick: () => onSetAppMode(appMode === 'stats' ? 'normal' : 'stats'),
    },
  ];

  return (
    <nav
      aria-label="IDE Activity Rail"
      className="flex h-full w-12 shrink-0 flex-col items-center justify-between py-2.5 select-none"
      style={{
        backgroundColor: palette.sidebarBg,
        borderRight: `1px solid ${hexWithAlpha(palette.border, 0.75)}`,
      }}
    >
      <div className="flex flex-col items-center gap-1.5">
        {topItems.map((item) => (
          <button
            key={item.id}
            type="button"
            title={item.title}
            onClick={item.onClick}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg transition-colors"
            style={{
              backgroundColor: item.active ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
              color: item.active ? palette.accent : palette.muted,
            }}
          >
            {item.icon}
          </button>
        ))}
      </div>

      <button
        type="button"
        title="Settings & Lua Sync (Ctrl+,)"
        onClick={onOpenSettings}
        className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg transition-colors hover:opacity-100"
        style={{ color: palette.muted }}
      >
        <Settings className="h-[18px] w-[18px]" />
      </button>
    </nav>
  );
};
