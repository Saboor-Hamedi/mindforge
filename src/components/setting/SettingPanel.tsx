/**
 * @file src/components/setting/SettingPanel.tsx
 * @description Right-side main container panel for Setting. Provides a crisp, high-contrast
 * header bar, live search results panel, and clean generous breathing room for active Setting tabs.
 */
import React from 'react';
import { RotateCcw } from 'lucide-react';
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
  onQuickSuggestion?: (term: string) => void;
  onResetSection?: () => void;
  resetLabel?: string;
  children: React.ReactNode;
}

const FRIENDLY_SUGGESTIONS = ['Font', 'Theme', 'Cursor', 'Shortcuts', 'AI Agent', 'Line Numbers'];

export const SettingPanel: React.FC<SettingPanelProps> = ({
  activeNav,
  quickSearch,
  quickSearchMatches,
  palette,
  onQuickSuggestion,
  onResetSection,
  resetLabel,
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
              {quickSearchMatches.length} matching setting
              {quickSearchMatches.length === 1 ? '' : 's'} for &ldquo;{quickSearch}&rdquo;
            </p>
          </header>

          {quickSearchMatches.length === 0 ? (
            <div
              className="rounded-[5px] px-6 py-10 text-center text-[13px]"
              style={{
                backgroundColor: hexWithAlpha(palette.sidebarBg, 0.55),
                border: `1px solid ${hexWithAlpha(palette.border, 0.36)}`,
                color: hexWithAlpha(palette.text, 0.72),
              }}
            >
              <p>We couldn&apos;t find a setting matching &ldquo;{quickSearch}&rdquo;.</p>
              {onQuickSuggestion && (
                <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
                  <span className="mr-1 text-[11px]" style={{ color: palette.muted }}>
                    Try:
                  </span>
                  {FRIENDLY_SUGGESTIONS.map((term) => (
                    <button
                      key={term}
                      type="button"
                      onClick={() => onQuickSuggestion(term)}
                      className="cursor-pointer rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-colors hover:opacity-100"
                      style={{
                        backgroundColor: hexWithAlpha(palette.accent, 0.12),
                        color: palette.accent,
                      }}
                    >
                      {term}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <SettingGroup label="Matching Settings" palette={palette}>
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
            className="mb-5 flex items-start justify-between gap-4 pb-4"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.42)}` }}
          >
            <div className="flex min-w-0 items-start gap-3.5">
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[5px]"
                style={{
                  backgroundColor: hexWithAlpha(palette.accent, 0.14),
                  border: `1px solid ${hexWithAlpha(palette.accent, 0.3)}`,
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
                  style={{ color: hexWithAlpha(palette.text, 0.72) }}
                >
                  {activeNav.subtitle}
                </p>
              </div>
            </div>
            <div className="hidden shrink-0 items-center gap-2 sm:flex">
              {onResetSection && (
                <button
                  type="button"
                  onClick={onResetSection}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
                  style={{
                    backgroundColor: hexWithAlpha(palette.surface, 0.45),
                    border: `1px solid ${hexWithAlpha(palette.border, 0.36)}`,
                    color: hexWithAlpha(palette.text, 0.82),
                  }}
                >
                  <RotateCcw className="h-3 w-3 opacity-75" />
                  <span>{resetLabel ?? 'Reset defaults'}</span>
                </button>
              )}
              <span
                className="inline-flex items-center gap-1.5 rounded-[5px] px-2 py-1 text-[10.5px]"
                style={{
                  color: hexWithAlpha(palette.muted, 0.9),
                }}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Auto-saved
              </span>
              <span
                className="inline-flex items-center gap-1 rounded-[5px] px-2 py-1 text-[10.5px] font-medium"
                style={{
                  backgroundColor: hexWithAlpha(palette.surface, 0.42),
                  border: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
                  color: hexWithAlpha(palette.muted, 0.85),
                }}
              >
                Esc to close
              </span>
            </div>
          </header>

          {children}
        </div>
      )}
    </div>
  );
};
