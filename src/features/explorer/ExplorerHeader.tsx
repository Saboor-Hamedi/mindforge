/**
 * @file src/features/explorer/ExplorerHeader.tsx
 * @description Top header module for `ExplorerSidebar`, containing the sidebar view switcher
 * (Files / Search / DB / Git / Tests) and contextual sub-header (workspace label, New File,
 * New Folder, Filter, More Actions).
 */
import React from 'react';
import {
  Database,
  FilePlus2,
  Filter,
  FlaskConical,
  Folder,
  FolderPlus,
  GitBranch,
  MoreHorizontal,
  Search,
} from 'lucide-react';
import { SidebarView, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

export interface ExplorerViewSwitcherProps {
  view: SidebarView;
  width: number;
  gitChangedCount: number;
  testsFailedCount: number;
  palette: ThemePalette;
  onChangeView?: (view: SidebarView) => void;
}

export const ExplorerViewSwitcher: React.FC<ExplorerViewSwitcherProps> = React.memo(
  ({ view, width, gitChangedCount, testsFailedCount, palette, onChangeView }) => {
    const [hoveredId, setHoveredId] = React.useState<SidebarView | null>(null);
    const items = [
      { id: 'explorer' as const, label: 'Files', icon: Folder, badge: 0, badgeTone: palette.accent },
      { id: 'search' as const, label: 'Search', icon: Search, badge: 0, badgeTone: palette.accent },
      { id: 'db' as const, label: 'DB', icon: Database, badge: 0, badgeTone: '#6BA8C9' },
      { id: 'git' as const, label: 'Git', icon: GitBranch, badge: gitChangedCount, badgeTone: palette.muted },
      { id: 'tests' as const, label: 'Tests', icon: FlaskConical, badge: testsFailedCount, badgeTone: '#C97B84' },
    ];
    const hoverBg = hexWithAlpha(palette.text, palette.isLight ? 0.08 : 0.09);
    return (
      <div className="flex h-9 shrink-0 items-center px-2">
        <div
          className="grid w-full grid-cols-5 gap-0.5 rounded-[4px] p-0.5"
          style={{ backgroundColor: hexWithAlpha(palette.bg, 0.35) }}
        >
          {items.map((item) => {
            const active = view === item.id;
            const hovered = hoveredId === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeView?.(item.id)}
                onMouseEnter={() => setHoveredId(item.id)}
                onMouseLeave={() => setHoveredId((prev) => (prev === item.id ? null : prev))}
                data-tooltip={item.label}
                aria-label={item.label}
                aria-pressed={active}
                className="relative flex h-6 cursor-pointer items-center justify-center gap-1 rounded-[3px] px-1 text-[10.5px] font-medium whitespace-nowrap transition-colors duration-150"
                style={{
                  backgroundColor: active
                    ? hexWithAlpha(palette.surface, 0.9)
                    : hovered
                      ? hoverBg
                      : 'transparent',
                  color: active
                    ? palette.text
                    : hovered
                      ? hexWithAlpha(palette.text, 0.92)
                      : hexWithAlpha(palette.muted, 0.76),
                }}
              >
                <Icon
                  className="h-[11.5px] w-[11.5px] shrink-0 transition-transform duration-150"
                  style={{
                    color: active || hovered ? palette.text : 'currentColor',
                    opacity: active ? 0.95 : hovered ? 0.9 : 0.76,
                  }}
                />
                {width >= 245 && <span className="truncate">{item.label}</span>}
                {item.badge > 0 && (
                  <span className="font-mono text-[9.5px] tabular-nums opacity-85" style={{ color: item.badgeTone }}>
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  }
);

ExplorerViewSwitcher.displayName = 'ExplorerViewSwitcher';

export interface ExplorerSubHeaderProps {
  view: SidebarView;
  focusedFolderName: string | null;
  workspaceLabel?: string | null;
  isWorkspaceLoading?: boolean;
  showFilter: boolean;
  moreActionsOpen: boolean;
  moreActionsBtnRef: React.RefObject<HTMLButtonElement | null>;
  palette: ThemePalette;
  onResetFocusedFolder: () => void;
  onNewFile: () => void;
  onNewFolder: () => void;
  onToggleFilter: () => void;
  onToggleMoreActions: () => void;
}

export const ExplorerSubHeader: React.FC<ExplorerSubHeaderProps> = React.memo(
  ({
    view,
    focusedFolderName,
    workspaceLabel,
    isWorkspaceLoading = false,
    showFilter,
    moreActionsOpen,
    moreActionsBtnRef,
    palette,
    onResetFocusedFolder,
    onNewFile,
    onNewFolder,
    onToggleFilter,
    onToggleMoreActions,
  }) => {
    if (view !== 'explorer') {
      return (
        <div
          className="flex h-7 shrink-0 items-center justify-between px-2.5 text-[10.5px] font-medium tracking-wide"
          style={{
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.22)}`,
            color: hexWithAlpha(palette.muted, 0.85),
          }}
        >
          <span className="truncate">
            {view === 'search' ? 'Search & Replace' : view === 'db' ? 'Databases' : view === 'git' ? 'Source Control' : 'Test Runner'}
          </span>
        </div>
      );
    }
    return (
      <div
        className="relative flex h-7 shrink-0 items-center justify-between gap-2 px-2.5"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.22)}` }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          {isWorkspaceLoading ? (
            <>
              <span
                className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full"
                style={{ backgroundColor: palette.accent }}
              />
              <span
                className="truncate text-[10.5px] font-medium tracking-wide"
                style={{ color: hexWithAlpha(palette.text, 0.82) }}
              >
                {workspaceLabel ? `Opening ${workspaceLabel}…` : 'Opening…'}
              </span>
            </>
          ) : focusedFolderName ? (
            <button
              type="button"
              onClick={onResetFocusedFolder}
              data-tooltip={`Target folder: /${focusedFolderName} (click to reset)`}
              className="truncate text-[10.5px] font-medium transition-opacity hover:opacity-100"
              style={{ color: palette.accent }}
            >
              /{focusedFolderName}
            </button>
          ) : (
            <span
              className="truncate text-[10.5px] font-medium tracking-wide"
              style={{ color: workspaceLabel ? hexWithAlpha(palette.text, 0.82) : hexWithAlpha(palette.muted, 0.85) }}
              title={workspaceLabel ?? undefined}
            >
              {workspaceLabel || 'Workspace'}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            data-tooltip={focusedFolderName ? `New file in /${focusedFolderName}` : 'New file'}
            onClick={onNewFile}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-65 transition-all hover:bg-[var(--mf-hover)] hover:opacity-100"
            style={{ color: palette.text }}
          >
            <FilePlus2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            data-tooltip={focusedFolderName ? `New folder in /${focusedFolderName}` : 'New folder'}
            onClick={onNewFolder}
            className="mf-menu-row flex h-[22px] w-[22px] cursor-pointer items-center justify-center rounded-[4px] opacity-65 hover:opacity-100"
            style={{ color: palette.text }}
          >
            <FolderPlus className="h-[13px] w-[13px]" />
          </button>
          <button
            type="button"
            data-tooltip="Filter tree"
            onClick={onToggleFilter}
            className={`mf-menu-row flex h-[22px] w-[22px] cursor-pointer items-center justify-center rounded-[4px] transition-colors ${showFilter ? '' : 'hover:bg-[var(--mf-hover)] hover:opacity-100 opacity-75'}`}
            style={{
              color: showFilter ? palette.accent : hexWithAlpha(palette.muted, 0.82),
              ...(showFilter ? { backgroundColor: hexWithAlpha(palette.accent, 0.12) } : {}),
            }}
          >
            <Filter className="h-[13px] w-[13px]" />
          </button>
          <button
            ref={moreActionsBtnRef}
            type="button"
            data-tooltip="More tree actions"
            onClick={onToggleMoreActions}
            className="mf-menu-row flex h-[22px] w-[22px] cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-[var(--mf-hover)] hover:opacity-100"
            style={{
              color: palette.text,
              ...(moreActionsOpen ? { backgroundColor: hexWithAlpha(palette.text, 0.08), opacity: 1 } : {}),
            }}
          >
            <MoreHorizontal className="h-[13px] w-[13px]" />
          </button>
        </div>
      </div>
    );
  }
);

ExplorerSubHeader.displayName = 'ExplorerSubHeader';

export type ExplorerHeaderProps = ExplorerViewSwitcherProps & ExplorerSubHeaderProps;

/** Combined Explorer top header: view switcher tabs (Files/Search/DB/Git/Tests) + sub-header actions. */
export const ExplorerHeader: React.FC<ExplorerHeaderProps> = React.memo(
  ({
    view,
    width,
    gitChangedCount,
    testsFailedCount,
    palette,
    onChangeView,
    focusedFolderName,
    workspaceLabel,
    isWorkspaceLoading,
    showFilter,
    moreActionsOpen,
    moreActionsBtnRef,
    onResetFocusedFolder,
    onNewFile,
    onNewFolder,
    onToggleFilter,
    onToggleMoreActions,
  }) => (
    <div className="flex shrink-0 flex-col">
      <ExplorerViewSwitcher
        view={view}
        width={width}
        gitChangedCount={gitChangedCount}
        testsFailedCount={testsFailedCount}
        palette={palette}
        onChangeView={onChangeView}
      />
      <ExplorerSubHeader
        view={view}
        focusedFolderName={focusedFolderName}
        workspaceLabel={workspaceLabel}
        isWorkspaceLoading={isWorkspaceLoading}
        showFilter={showFilter}
        moreActionsOpen={moreActionsOpen}
        moreActionsBtnRef={moreActionsBtnRef}
        palette={palette}
        onResetFocusedFolder={onResetFocusedFolder}
        onNewFile={onNewFile}
        onNewFolder={onNewFolder}
        onToggleFilter={onToggleFilter}
        onToggleMoreActions={onToggleMoreActions}
      />
    </div>
  )
);

ExplorerHeader.displayName = 'ExplorerHeader';
