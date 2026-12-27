/**
 * @file src/components/setting/SettingPanel.tsx
 * @description Right-side main container panel for Setting. Provides a crisp, high-contrast
 * header bar, live search results panel, and clean generous breathing room for active Setting tabs.
 */
import React from 'react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { SettingNavItem } from './SettingTypes';
import { SettingGroup, SettingRow, SettingSwitch, settingButtonStyle } from './SettingPrimitives';

export interface SettingQuickMatch {
  id: string;
  label: string;
  sectionLabel: string;
  keywords: string;
  toggleValue?: boolean;
  onAction: () => void;
  actionText?: string;
}

interface SettingPanelProps {
  activeNav: SettingNavItem;
  quickSearch: string;
  quickSearchMatches: SettingQuickMatch[];
  palette: ThemePalette;
  children: React.ReactNode;
}

export const SettingPanel: React.FC<SettingPanelProps> = ({
  activeNav,
  quickSearch,
  quickSearchMatches,
  palette,
  children,
}) => {
  const isSearching = Boolean(quickSearch.trim());

  return (
    <div className="mx-auto w-full max-w-[760px] pb-16">
      {isSearching ? (
        <div>
          <header
            className="mb-5 pb-4"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.42)}` }}
          >
            <h2 className="text-[19px] font-bold tracking-tight" style={{ color: palette.text }}>
              Search results
            </h2>
            <p className="mt-1 text-[12.5px]" style={{ color: hexWithAlpha(palette.text, 0.65) }}>
              {quickSearchMatches.length} matching preference
              {quickSearchMatches.length === 1 ? '' : 's'} for &ldquo;{quickSearch}&rdquo;
            </p>
          </header>

          {quickSearchMatches.length === 0 ? (
            <div
              className="rounded-[8px] px-6 py-12 text-center text-[12.5px]"
              style={{
                backgroundColor: hexWithAlpha(palette.sidebarBg, 0.55),
                border: `1px solid ${hexWithAlpha(palette.border, 0.36)}`,
                color: hexWithAlpha(palette.text, 0.65),
              }}
            >
              No preferences match &ldquo;{quickSearch}&rdquo;.
            </div>
          ) : (
            <SettingGroup label="Matching Preferences" palette={palette}>
              {quickSearchMatches.map((item, idx) => (
                <SettingRow
                  key={item.id}
                  label={item.label}
                  hint={item.sectionLabel}
                  palette={palette}
                  last={idx === quickSearchMatches.length - 1}
                >
                  {item.toggleValue !== undefined ? (
                    <SettingSwitch
                      checked={item.toggleValue}
                      palette={palette}
                      onChange={() => item.onAction()}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={item.onAction}
                      className="cursor-pointer rounded-[5px] px-3 py-1 text-[11.5px] font-semibold transition-opacity hover:opacity-90"
                      style={settingButtonStyle(palette)}
                    >
                      {item.actionText ?? 'Open'}
                    </button>
                  )}
                </SettingRow>
              ))}
            </SettingGroup>
          )}
        </div>
      ) : (
        <div>
          <header
            className="mb-5 flex items-start gap-3.5 pb-4"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.42)}` }}
          >
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px]"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, 0.16),
                border: `1px solid ${hexWithAlpha(palette.accent, 0.32)}`,
                color: palette.accent,
              }}
            >
              {activeNav.icon}
            </div>
            <div className="min-w-0">
              <h2 className="text-[19px] font-bold tracking-tight" style={{ color: palette.text }}>
                {activeNav.label}
              </h2>
              <p
                className="mt-0.5 text-[12.5px] leading-relaxed"
                style={{ color: hexWithAlpha(palette.text, 0.68) }}
              >
                {activeNav.subtitle}
              </p>
            </div>
          </header>

          {children}
        </div>
      )}
    </div>
  );
};
