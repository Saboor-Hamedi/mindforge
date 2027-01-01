/**
 * @file src/features/editor/TabBarSwitcher.tsx
 * @description Quick open-tabs dropdown switcher extracted from EditorTabBar.
 * Supports keyboard navigation, fuzzy filtering, reopen-closed, and close-all actions.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, RotateCcw, X } from 'lucide-react';
import { AppMode, FileWithPath, OpenTab, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { UnifiedDropdown } from '../breadcrumb';
import { FileTypeIcon } from '../explorer/FileTypeIcon';
import { FileIconThemeId } from '../explorer/iconThemeStore';
import { getViewTabKind, isAppModeMatchingViewTab } from '../../utils/viewTabs';
import { renderUnifiedViewTabIcon, ViewTabMeta } from './TabBarItem';

interface TabBarSwitcherProps {
  tabs: OpenTab[];
  fileMap: Map<string, FileWithPath>;
  activeFileId: string | null;
  appMode: AppMode;
  viewMeta: ViewTabMeta | null;
  savedBaselines: Record<string, string>;
  closedTabsCount: number;
  isOverflowing: boolean;
  iconTheme: FileIconThemeId;
  palette: ThemePalette;
  onSelectTab: (fileId: string) => void;
  onCloseTab: (fileId: string) => void;
  onCloseAllTabs: () => void;
  onReopenClosedTab: () => void;
  onCloseAppMode: () => void;
}

export const TabBarSwitcher: React.FC<TabBarSwitcherProps> = React.memo(
  ({
    tabs,
    fileMap,
    activeFileId,
    appMode,
    viewMeta,
    savedBaselines,
    closedTabsCount,
    isOverflowing,
    iconTheme,
    palette,
    onSelectTab,
    onCloseTab,
    onCloseAllTabs,
    onReopenClosedTab,
    onCloseAppMode,
  }) => {
    const switcherRef = useRef<HTMLDivElement | null>(null);
    const [switcherOpen, setSwitcherOpen] = useState(false);
    const [switcherQuery, setSwitcherQuery] = useState('');
    const [switcherIdx, setSwitcherIdx] = useState(0);

    const viewMetaInTabs = useMemo(
      () => tabs.some((t) => isAppModeMatchingViewTab(appMode, t)),
      [tabs, appMode]
    );
    const standaloneViewMeta = viewMeta && !viewMetaInTabs ? viewMeta : null;

    const filteredSwitcherTabs = useMemo(() => {
      const q = switcherQuery.trim().toLowerCase();
      if (!q) return tabs;
      return tabs.filter(
        (t) => t.title.toLowerCase().includes(q) || t.path.toLowerCase().includes(q)
      );
    }, [tabs, switcherQuery]);

    // Keep highlight index clamped as tabs are filtered or closed
    useEffect(() => {
      if (!switcherOpen) return;
      setSwitcherIdx((prev) =>
        Math.max(0, Math.min(prev, Math.max(0, filteredSwitcherTabs.length - 1)))
      );
    }, [switcherOpen, filteredSwitcherTabs.length]);

    if (tabs.length === 0 && !standaloneViewMeta) return null;

    const totalOpenCount = tabs.length + (standaloneViewMeta ? 1 : 0);

    return (
      <div ref={switcherRef} className="relative">
        <button
          type="button"
          onClick={() => {
            setSwitcherOpen((v) => !v);
            setSwitcherQuery('');
          }}
          data-tooltip="All open tabs"
          data-tooltip-sub={`${totalOpenCount} open · Quick jump & close`}
          className="flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium tabular-nums transition-colors"
          style={{
            backgroundColor:
              switcherOpen || isOverflowing ? hexWithAlpha(palette.bg, 0.75) : 'transparent',
            color: switcherOpen || isOverflowing ? palette.text : palette.muted,
            fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
          }}
        >
          {(isOverflowing || tabs.length >= 4) && (
            <span>{totalOpenCount}</span>
          )}
          <ChevronDown className="h-3 w-3" />
        </button>

        {switcherOpen && (
          <UnifiedDropdown
            anchorRef={switcherRef}
            palette={palette}
            query={switcherQuery}
            onQueryChange={setSwitcherQuery}
            placeholder="Filter open tabs..."
            itemCount={filteredSwitcherTabs.length}
            highlightIdx={switcherIdx}
            onHighlightChange={setSwitcherIdx}
            onActivateHighlighted={() => {
              const target = filteredSwitcherTabs[switcherIdx];
              if (target) onSelectTab(target.fileId);
            }}
            onClose={() => {
              setSwitcherOpen(false);
              setSwitcherQuery('');
            }}
            emptyLabel="No matching open tabs"
            widthPx={300}
            align="right"
            focusKey="tab-switcher"
            topSlot={
              standaloneViewMeta && !switcherQuery.trim() ? (
                <div
                  className="group flex items-center justify-between gap-2 px-3 py-1.5 text-xs transition-colors"
                  style={{ backgroundColor: hexWithAlpha(palette.accent, 0.12) }}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span style={{ color: palette.accent }}>{standaloneViewMeta.icon}</span>
                    <div className="min-w-0">
                      <div className="truncate font-medium" style={{ color: palette.text }}>
                        {standaloneViewMeta.label}
                      </div>
                      <div className="truncate text-[10px]" style={{ color: palette.muted }}>
                        {standaloneViewMeta.subtitle}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onCloseAppMode()}
                    className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded opacity-75 hover:opacity-100"
                    style={{ color: palette.text }}
                    title={`Close ${standaloneViewMeta.label}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ) : undefined
            }
            footerLeft={
              <button
                type="button"
                disabled={closedTabsCount === 0}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onReopenClosedTab()}
                className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 transition-opacity disabled:cursor-default disabled:opacity-35"
                style={{ color: palette.text }}
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reopen</span>
              </button>
            }
            footerRight={
              tabs.length > 0 ? (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onCloseAllTabs();
                    setSwitcherOpen(false);
                  }}
                  className="cursor-pointer rounded px-1.5 py-0.5 transition-opacity hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  Close all
                </button>
              ) : undefined
            }
          >
            {(registerRef) =>
              filteredSwitcherTabs.map((tab, idx) => {
                const viewKind = getViewTabKind(tab);
                const active = viewKind
                  ? appMode === viewKind
                  : appMode === 'normal' && tab.fileId === activeFileId;
                const highlighted = idx === switcherIdx;
                const tabFile = viewKind ? undefined : fileMap.get(tab.fileId);
                const isTabDirty =
                  tabFile !== undefined &&
                  savedBaselines[tab.fileId] !== undefined &&
                  savedBaselines[tab.fileId] !== tabFile.content;
                const folderPath = viewKind
                  ? tab.path
                  : tab.path.includes('/')
                    ? tab.path.slice(0, tab.path.lastIndexOf('/'))
                    : '';

                return (
                  <div
                    key={tab.fileId}
                    role="option"
                    aria-selected={active}
                    ref={(node) => registerRef(idx, node)}
                    onMouseEnter={() => setSwitcherIdx(idx)}
                    className="group flex items-center justify-between gap-1 px-2 py-0.5 text-xs transition-colors"
                    style={{
                      backgroundColor: highlighted
                        ? hexWithAlpha(palette.accent, 0.18)
                        : active
                          ? hexWithAlpha(palette.accent, 0.09)
                          : 'transparent',
                      color: highlighted || active ? palette.text : palette.muted,
                    }}
                  >
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSwitcherIdx(idx);
                        onSelectTab(tab.fileId);
                      }}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left"
                    >
                      {viewKind ? (
                        renderUnifiedViewTabIcon(viewKind, active, palette)
                      ) : (
                        <FileTypeIcon name={tab.title} theme={iconTheme} mutedColor={palette.muted} />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`truncate ${active ? 'font-semibold' : 'font-medium'}`}
                            style={{ color: palette.text }}
                          >
                            {tab.title}
                          </span>
                          {!viewKind && isTabDirty && (
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{ backgroundColor: palette.accent }}
                            />
                          )}
                        </div>
                        {folderPath && (
                          <div className="truncate text-[10px] opacity-65">{folderPath}</div>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseTab(tab.fileId);
                      }}
                      className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded opacity-55 transition-opacity hover:bg-[var(--mf-hover-strong)] hover:opacity-100"
                      style={{ color: palette.muted }}
                      title={`Close ${tab.title}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })
            }
          </UnifiedDropdown>
        )}
      </div>
    );
  }
);

TabBarSwitcher.displayName = 'TabBarSwitcher';
