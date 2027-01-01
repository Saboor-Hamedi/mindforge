/**
 * MarketplaceFilterBar.tsx
 * -----------------------------------------------------------------------------
 * Compact Browse / Installed rail tabs, category filter chips, and Open VSX
 * sort menu for the Extensions sidebar.
 */

import React, { useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { MenuContainer } from '../../components/ui';
import { OpenVsxSortBy } from './openVsxThemes';

export type MarketplaceCategoryFilter = 'all' | 'lsp' | 'themes' | 'plugins' | 'disabled';

interface MarketplaceFilterBarProps {
  activeRailTab: 'browse' | 'installed';
  categoryFilter: MarketplaceCategoryFilter;
  sortBy: OpenVsxSortBy;
  showThemesSection: boolean;
  installedCount: number;
  disabledCount: number;
  palette: ThemePalette;
  onSelectRailTab: (tab: 'browse' | 'installed') => void;
  onSelectCategory: (cat: MarketplaceCategoryFilter) => void;
  onSelectSort: (sort: OpenVsxSortBy) => void;
}

const CATEGORIES: ReadonlyArray<{ id: MarketplaceCategoryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'lsp', label: 'LSP' },
  { id: 'themes', label: 'Themes' },
  { id: 'plugins', label: 'Plugins' },
  { id: 'disabled', label: 'Disabled' },
];

export const MarketplaceFilterBar: React.FC<MarketplaceFilterBarProps> = React.memo(({
  activeRailTab,
  categoryFilter,
  sortBy,
  showThemesSection,
  installedCount,
  disabledCount,
  palette,
  onSelectRailTab,
  onSelectCategory,
  onSelectSort,
}) => {
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sortBtnRef = useRef<HTMLButtonElement | null>(null);

  return (
    <>
      <div
        className="flex shrink-0 items-center gap-4 px-3"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.24)}` }}
      >
        <button
          type="button"
          onClick={() => onSelectRailTab('browse')}
          className="relative flex cursor-pointer items-center py-2 text-[11px] font-medium whitespace-nowrap transition-colors"
          style={{ color: activeRailTab === 'browse' ? palette.text : hexWithAlpha(palette.muted, 0.8) }}
        >
          <span>Browse</span>
          {activeRailTab === 'browse' && (
            <span
              aria-hidden="true"
              className="absolute right-0 bottom-0 left-0 h-[1.5px]"
              style={{ backgroundColor: palette.accent }}
            />
          )}
        </button>
        <button
          type="button"
          onClick={() => onSelectRailTab('installed')}
          className="relative flex cursor-pointer items-center gap-1.5 py-2 text-[11px] font-medium whitespace-nowrap transition-colors"
          style={{ color: activeRailTab === 'installed' ? palette.text : hexWithAlpha(palette.muted, 0.8) }}
        >
          <span>Installed</span>
          <span className="font-mono text-[10px] tabular-nums opacity-60" style={{ color: palette.muted }}>
            {installedCount}
          </span>
          {activeRailTab === 'installed' && (
            <span
              aria-hidden="true"
              className="absolute right-0 bottom-0 left-0 h-[1.5px]"
              style={{ backgroundColor: palette.accent }}
            />
          )}
        </button>
      </div>

      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-1 px-2.5 py-1.5"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.2)}` }}
      >
        <div className="flex flex-wrap items-center gap-1">
          {CATEGORIES.map((chip) => {
            const active = categoryFilter === chip.id;
            const badgeCount = chip.id === 'disabled' ? disabledCount : 0;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => onSelectCategory(chip.id)}
                className="cursor-pointer rounded-[4px] px-1.5 py-[2px] text-[10px] font-medium transition-colors"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                  color: active ? palette.accent : hexWithAlpha(palette.muted, 0.85),
                  border: `1px solid ${active ? hexWithAlpha(palette.accent, 0.4) : 'transparent'}`,
                }}
              >
                {chip.label}
                {badgeCount > 0 ? ` (${badgeCount})` : ''}
              </button>
            );
          })}
        </div>

        {activeRailTab === 'browse' && showThemesSection && (
          <>
            <button
              ref={sortBtnRef}
              type="button"
              onClick={() => setSortMenuOpen((v) => !v)}
              aria-label="Sort marketplace extensions"
              className="mf-menu-row flex cursor-pointer items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[10.5px] font-medium outline-none"
              style={{
                color: hexWithAlpha(palette.text, 0.78),
                backgroundColor: sortMenuOpen
                  ? hexWithAlpha(palette.text, palette.isLight ? 0.06 : 0.08)
                  : 'transparent',
              }}
            >
              <span>
                {sortBy === 'downloadCount'
                  ? 'Popular'
                  : sortBy === 'averageRating'
                    ? 'Top Rated'
                    : 'Recent'}
              </span>
              <ChevronDown className="h-3 w-3 opacity-55" />
            </button>
            <MenuContainer
              open={sortMenuOpen}
              anchorRef={sortBtnRef}
              palette={palette}
              placement="bottom-end"
              width={148}
              onClose={() => setSortMenuOpen(false)}
              items={[
                {
                  id: 'sort_popular',
                  label: 'Popular',
                  checked: sortBy === 'downloadCount',
                  onSelect: () => onSelectSort('downloadCount'),
                },
                {
                  id: 'sort_rating',
                  label: 'Top Rated',
                  checked: sortBy === 'averageRating',
                  onSelect: () => onSelectSort('averageRating'),
                },
                {
                  id: 'sort_recent',
                  label: 'Recent',
                  checked: sortBy === 'timestamp',
                  onSelect: () => onSelectSort('timestamp'),
                },
              ]}
            />
          </>
        )}
      </div>
    </>
  );
});
