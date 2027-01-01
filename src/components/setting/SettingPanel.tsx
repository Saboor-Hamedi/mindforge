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

const FRIENDLY_SUGGESTIONS = ['Font', 'Theme', 'Terminal', 'Cursor', 'Shortcuts', 'AI Agent'];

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
            className="mb-4 flex items-center justify-between gap-3 pb-3"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.3)}` }}
          >
            <h2 className="text-[12px] font-bold tracking-tight" style={{ color: palette.text }}>
              Search results for &ldquo;{quickSearch.trim()}&rdquo;
            </h2>
            <span className="shrink-0 text-[11px] tabular-nums" style={{ color: palette.muted }}>
              {quickSearchMatches.length} setting{quickSearchMatches.length === 1 ? '' : 's'}
            </span>
          </header>

          {quickSearchMatches.length === 0 ? (
            <div
              className="rounded-[6px] px-6 py-10 text-center text-[13px]"
              style={{
                backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.025 : 0.03),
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
                      className="cursor-pointer rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
                      style={{
                        backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.05 : 0.06),
                        color: palette.text,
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
                      className="cursor-pointer rounded-[5px] px-3 py-1 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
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
            className="mb-4 flex items-center justify-between gap-4 pb-3"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.24)}` }}
          >
            <h2 className="text-[17px] font-semibold tracking-tight" style={{ color: palette.text }}>
              {activeNav.label}
            </h2>
            {onResetSection && (
              <button
                type="button"
                onClick={onResetSection}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
                style={{
                  color: palette.muted,
                }}
              >
                <RotateCcw className="h-3 w-3 opacity-75" />
                <span>{resetLabel ?? 'Reset defaults'}</span>
              </button>
            )}
          </header>

          {children}
        </div>
      )}
    </div>
  );
};
