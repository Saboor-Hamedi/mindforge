/**
 * @file src/components/setting/SettingTabs.tsx
 * @description Left-rail navigation tabs for Setting, organized cleanly into groups with crisp
 * rounded-[5px] selection states and live summary labels.
 */
import React from 'react';
import { Blocks } from 'lucide-react';
import { AppSettings, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { SettingNavItem, SettingTabId } from './SettingTypes';
import { getAppVersion } from '../Version';

interface SettingTabsProps {
  navItems: SettingNavItem[];
  activeTab: SettingTabId;
  quickSearch: string;
  settings: AppSettings;
  palette: ThemePalette;
  onSelectTab: (tab: SettingTabId) => void;
  onOpenMarketplace?: () => void;
}

const GROUPS: Array<SettingNavItem['group']> = ['Preferences', 'Integrations & System'];

export const SettingTabs: React.FC<SettingTabsProps> = ({
  navItems,
  activeTab,
  quickSearch,
  settings,
  palette,
  onSelectTab,
  onOpenMarketplace,
}) => {
  const getSummary = (id: SettingTabId): string => {
    switch (id) {
      case 'appearance':
        return `Cursor: ${settings.caretKind} · Sounds: ${settings.soundProfile}`;
      case 'editor':
        return `${settings.fontFamily.split(' ')[0]} · ${settings.fontSize}px text`;
      case 'terminal':
        return `${settings.terminalCursorStyle ?? 'block'} · ${settings.terminalFontSize ?? settings.fontSize}px · ${Math.round((settings.terminalScrollback ?? 10000) / 1000)}k lines`;
      case 'recording':
        return settings.recordingSaveDir?.trim()
          ? 'Custom folder · MP4'
          : 'Videos/MindForge · MP4';
      case 'keybindings':
        return `${settings.keybindings.length} custom shortcuts`;
      case 'defaultLua':
        return 'init.lua recipes & full reference';
      case 'exclusions':
        return `${(settings.excludePatterns ?? []).length} hidden patterns`;
      case 'lsp':
        return 'Mason language servers & :checkhealth';
      case 'databases':
        return `${(settings.databaseConnections ?? []).length} saved · ${settings.sqlDialect}`;
      case 'agent':
        return 'Mentor keys & models';
      case 'sync':
        return 'Backups, Lua & import';
      case 'update':
        return `Installed v${getAppVersion()}`;
    }
  };

  return (
    <nav
      aria-label="Settings tabs"
      className="mf-no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto py-1"
    >
      {GROUPS.map((group, gIdx) => {
        const groupItems = navItems.filter((item) => item.group === group);
        return (
          <div key={group}>
            <div
              className="px-3.5 pt-2.5 pb-1.5 text-[10px] font-bold tracking-[0.06em] uppercase"
              style={{
                color: hexWithAlpha(palette.muted, 0.9),
                marginTop: gIdx > 0 ? '6px' : undefined,
                borderTop: gIdx > 0 ? `1px solid ${hexWithAlpha(palette.border, 0.28)}` : undefined,
              }}
            >
              {group}
            </div>
            <div className="space-y-0.5 px-2 pb-1">
              {groupItems.map((item) => {
                const active = !quickSearch.trim() && activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => onSelectTab(item.id)}
                    title={getSummary(item.id)}
                    className="relative flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-[5px] px-2.5 text-left transition-colors hover:bg-[var(--mf-hover)]"
                    style={{
                      backgroundColor: active
                        ? hexWithAlpha(palette.text, palette.isLight ? 0.06 : 0.07)
                        : 'transparent',
                      color: active ? palette.text : hexWithAlpha(palette.text, 0.72),
                    }}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full"
                        style={{ backgroundColor: palette.accent }}
                      />
                    )}
                    <span
                      className="flex h-4 w-4 shrink-0 items-center justify-center transition-colors"
                      style={{
                        color: active ? palette.accent : hexWithAlpha(palette.muted, 0.8),
                      }}
                    >
                      {item.icon}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      {onOpenMarketplace && (
        <div
          className="mt-auto px-2 py-2"
          style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.24)}` }}
        >
          <button
            type="button"
            onClick={onOpenMarketplace}
            className="flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-[5px] px-2.5 text-left transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: hexWithAlpha(palette.text, 0.78) }}
          >
            <span
              className="flex h-4 w-4 shrink-0 items-center justify-center"
              style={{ color: hexWithAlpha(palette.muted, 0.85) }}
            >
              <Blocks className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">
              Extensions
            </span>
          </button>
        </div>
      )}
    </nav>
  );
};
