/**
 * @file src/features/explorer/ExplorerChrome.tsx
 * @description Memoized chrome bars for ExplorerSidebar (view switcher, sub-header,
 * tree filter bar, multi-select action bar, and bottom metadata footer).
 */
import React from 'react';
import {
  Copy,
  Database,
  EyeOff,
  FileCode2,
  FilePlus2,
  Filter,
  FlaskConical,
  Folder,
  FolderPlus,
  FolderUp,
  GitBranch,
  HardDrive,
  MoreHorizontal,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { SidebarView } from '../../types';

interface ExplorerViewSwitcherProps {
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

interface ExplorerSubHeaderProps {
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

interface ExplorerSelectionBarProps {
  selectedCount: number;
  palette: ThemePalette;
  onMoveToRoot: () => void;
  onDuplicate: () => void;
  onBulkDelete: () => void;
  onClear: () => void;
}

export const ExplorerSelectionBar: React.FC<ExplorerSelectionBarProps> = React.memo(
  ({ selectedCount, palette, onMoveToRoot, onDuplicate, onBulkDelete, onClear }) => {
    if (selectedCount <= 0) return null;
    return (
      <div
        className="flex items-center justify-between gap-1 px-2.5 py-1.5 text-[11px]"
        style={{ backgroundColor: hexWithAlpha(palette.accent, 0.12), borderBottom: `1px solid ${hexWithAlpha(palette.accent, 0.35)}` }}
      >
        <span className="font-semibold tabular-nums" style={{ color: palette.accent }}>
          {selectedCount} selected
        </span>
        <div className="flex items-center gap-1">
          <button type="button" data-tooltip="Move selected items to root" onClick={onMoveToRoot} className="cursor-pointer rounded p-1 hover:opacity-100" style={{ color: palette.text }}>
            <FolderUp className="h-3.5 w-3.5" />
          </button>
          <button type="button" data-tooltip="Duplicate selected items" onClick={onDuplicate} className="cursor-pointer rounded p-1 hover:opacity-100" style={{ color: palette.text }}>
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button type="button" data-tooltip="Delete selected items" data-shortcut="Del" onClick={onBulkDelete} className="flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-semibold text-white whitespace-nowrap" style={{ backgroundColor: '#E11D48' }}>
            <Trash2 className="h-3 w-3" />
            Delete
          </button>
          <button type="button" data-tooltip="Clear selection" data-shortcut="Esc" onClick={onClear} className="cursor-pointer rounded p-0.5 opacity-75 hover:opacity-100" style={{ color: palette.muted }}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }
);

ExplorerSelectionBar.displayName = 'ExplorerSelectionBar';

interface ExplorerMetadataFooterProps {
  workspaceRootPath?: string;
  visibleFileCount: number;
  hiddenCount: number;
  hiddenPathsSample: string[];
  palette: ThemePalette;
  onChooseProjectFolder?: () => void;
  onRefreshFromDisk?: () => void;
  onOpenExcludeSettings?: () => void;
  onOpenInitLua: () => void;
}

export const ExplorerMetadataFooter: React.FC<ExplorerMetadataFooterProps> = React.memo(
  ({
    workspaceRootPath,
    visibleFileCount,
    hiddenCount,
    hiddenPathsSample,
    palette,
    onChooseProjectFolder,
    onRefreshFromDisk,
    onOpenExcludeSettings,
    onOpenInitLua,
  }) => {
    return (
      <div
        className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[10.5px] tabular-nums"
        style={{ color: hexWithAlpha(palette.muted, 0.72), borderTop: `1px solid ${hexWithAlpha(palette.border, 0.22)}` }}
      >
        <button
          type="button"
          onClick={onChooseProjectFolder}
          data-tooltip={workspaceRootPath || 'Not saved to disk yet'}
          data-tooltip-sub="Click to choose or change project folder"
          className="flex min-w-0 cursor-pointer items-center gap-1.5 truncate text-left transition-opacity hover:opacity-100"
          style={{ color: workspaceRootPath ? palette.text : palette.muted }}
        >
          <HardDrive className="h-3 w-3 shrink-0" style={{ color: workspaceRootPath ? palette.accent : palette.muted }} />
          <span className="truncate">
            {workspaceRootPath ? workspaceRootPath.split(/[\\/]/).filter(Boolean).pop() : `${visibleFileCount} files`}
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-2">
          {workspaceRootPath && onRefreshFromDisk && (
            <button type="button" onClick={onRefreshFromDisk} data-tooltip="Refresh files from disk" className="cursor-pointer opacity-65 transition-opacity hover:opacity-100" style={{ color: palette.muted }}>
              <RefreshCw className="h-3 w-3" />
            </button>
          )}
          {hiddenCount > 0 && onOpenExcludeSettings && (
            <button
              type="button"
              onClick={onOpenExcludeSettings}
              data-tooltip={`${hiddenCount} item${hiddenCount === 1 ? '' : 's'} hidden by exclusion rules`}
              data-tooltip-sub={`Excluded: ${hiddenPathsSample.slice(0, 4).join(', ')}`}
              className="flex cursor-pointer items-center gap-1 opacity-75 transition-opacity hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <EyeOff className="h-3 w-3" />
              <span>{hiddenCount}</span>
            </button>
          )}
          <button type="button" onClick={onOpenInitLua} data-tooltip="Open .mindforge/init.lua" className="cursor-pointer opacity-60 transition-opacity hover:opacity-100" style={{ color: palette.muted }}>
            <FileCode2 className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  }
);

ExplorerMetadataFooter.displayName = 'ExplorerMetadataFooter';
