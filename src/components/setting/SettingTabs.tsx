/**
 * @file src/components/setting/SettingTabs.tsx
 * @description Left-rail navigation tabs for Setting, organized cleanly into groups with crisp
 * rounded-[5px] selection states and live summary labels.
 */
import React from 'react';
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
}

const GROUPS: Array<SettingNavItem['group']> = ['Preferences', 'Integrations & System'];

export const SettingTabs: React.FC<SettingTabsProps> = ({
  navItems,
  activeTab,
  quickSearch,
  settings,
  palette,
  onSelectTab,
}) => {
  const getSummary = (id: SettingTabId): string => {
    switch (id) {
      case 'appearance':
        return `Cursor: ${settings.caretKind} · Sounds: ${settings.soundProfile}`;
      case 'editor':
        return `${settings.fontFamily.split(' ')[0]} · ${settings.fontSize}px text`;
      case 'keybindings':
        return `${settings.keybindings.length} custom shortcuts`;
      case 'exclusions':
        return `${(settings.excludePatterns ?? []).length} hidden patterns`;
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
            <div className="space-y-0.5 px-1.5 pb-1">
              {groupItems.map((item) => {
                const active = !quickSearch.trim() && activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => onSelectTab(item.id)}
                    className="relative flex w-full cursor-pointer items-center gap-2.5 rounded-[5px] px-2.5 py-2 text-left transition-colors hover:bg-[var(--mf-hover)]"
                    style={{
                      backgroundColor: active
                        ? hexWithAlpha(palette.surface, palette.isLight ? 0.72 : 0.56)
                        : 'transparent',
                      boxShadow: active
                        ? `inset 0 0 0 1px ${hexWithAlpha(palette.border, 0.32)}`
                        : 'none',
                    }}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute top-2 bottom-2 left-0 w-[2px] rounded-full opacity-75"
                        style={{ backgroundColor: palette.muted }}
                      />
                    )}
                    <div
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[5px] transition-colors"
                      style={{
                        backgroundColor: active
                          ? hexWithAlpha(palette.text, palette.isLight ? 0.08 : 0.1)
                          : hexWithAlpha(palette.surface, palette.isLight ? 0.75 : 0.45),
                        color: active ? palette.text : hexWithAlpha(palette.text, 0.62),
                      }}
                    >
                      {item.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div
                        className="truncate text-[12px] font-semibold"
                        style={{ color: active ? palette.text : hexWithAlpha(palette.text, 0.88) }}
                      >
                        {item.label}
                      </div>
                      <div
                        className="truncate text-[10.5px]"
                        style={{ color: hexWithAlpha(palette.muted, 0.88) }}
                      >
                        {getSummary(item.id)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );
};
