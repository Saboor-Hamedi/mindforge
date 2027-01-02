/**
 * @file src/features/editor/TabBarItem.tsx
 * @description Memoized individual editor tab item and studio view-tab metadata resolver.
 * Memoizing each tab prevents O(N) re-renders when typing or switching focus across
 * large workspaces with dozens of open tabs.
 */
import React from 'react';
import {
  BookOpen,
  FileText,
  Github,
  HelpCircle,
  Network,
  Package,
  Settings,
  Shield,
  X,
} from 'lucide-react';
import { AppMode, OpenTab, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { inferLanguageFromName } from '../../utils/workspace';
import { getViewTabKind, UnifiedViewTabKind } from '../../utils/viewTabs';
import { FileTypeIcon } from '../explorer/FileTypeIcon';
import { FileIconThemeId } from '../explorer/iconThemeStore';

export interface ViewTabMeta {
  label: string;
  subtitle: string;
  icon: React.ReactNode;
}

export function getViewTabMeta(mode: AppMode): ViewTabMeta | null {
  switch (mode) {
    case 'settings':
      return { label: 'Settings', subtitle: 'Preferences & Config', icon: <Settings className="h-3 w-3" /> };
    case 'marketplace':
      return { label: 'Extensions', subtitle: 'Plugin Marketplace', icon: <Package className="h-3 w-3" /> };
    case 'doc':
      return { label: 'Docs', subtitle: 'Agent Brain & Reference', icon: <BookOpen className="h-3 w-3" /> };
    case 'official_docs':
      return { label: 'Official Docs', subtitle: 'Language & Tool Guides', icon: <BookOpen className="h-3 w-3" /> };
    case 'changelog':
      return { label: 'Release Notes.md', subtitle: 'Markdown Preview · Release Notes', icon: <FileText className="h-3 w-3" /> };
    case 'graph':
      return { label: 'Project Graph', subtitle: 'Interactive Architecture', icon: <Network className="h-3 w-3" /> };
    case 'schema':
      return { label: 'Schema Graph', subtitle: 'Database ER Diagram', icon: <Network className="h-3 w-3" /> };
    case 'scan_report':
    case 'scan_history':
      return { label: 'Security Scan', subtitle: 'WebScan Audit', icon: <Shield className="h-3 w-3" /> };
    case 'stats':
      return { label: 'GitHub Profile', subtitle: 'GitHub Profile & Coding Activity', icon: <Github className="h-3 w-3" /> };
    case 'help':
      return { label: 'Help', subtitle: 'Shortcuts & Commands', icon: <HelpCircle className="h-3 w-3" /> };
    default:
      return null;
  }
}

export function renderUnifiedViewTabIcon(kind: UnifiedViewTabKind, active: boolean, palette: ThemePalette): React.ReactNode {
  const color = active ? palette.accent : palette.muted;
  if (kind === 'stats') return <Github className="h-3 w-3 shrink-0" style={{ color }} />;
  return <Network className="h-3 w-3 shrink-0" style={{ color }} />;
}

interface TabBarItemProps {
  tab: OpenTab;
  index: number;
  active: boolean;
  isDirty: boolean;
  isBeingDragged: boolean;
  anyDragging: boolean;
  dragTranslateX: number;
  iconTheme: FileIconThemeId;
  palette: ThemePalette;
  registerEl: (fileId: string, node: HTMLDivElement | null) => void;
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>, fileId: string, index: number) => void;
  onSelect: (fileId: string) => void;
  onClose: (fileId: string) => void;
  onContextMenu: (e: React.MouseEvent, fileId: string, path: string, index: number) => void;
  closePosition?: 'right' | 'left';
  tabStyle?: 'minimal' | 'elevated';
  showHover?: boolean;
  selectableTitle?: boolean;
}

export const TabBarItem: React.FC<TabBarItemProps> = React.memo(
  ({
    tab,
    index,
    active,
    isDirty,
    isBeingDragged,
    anyDragging,
    dragTranslateX,
    iconTheme,
    palette,
    registerEl,
    onPointerDown,
    onSelect,
    onClose,
    onContextMenu,
    closePosition = 'right',
    tabStyle = 'elevated',
    showHover = true,
    selectableTitle = false,
  }) => {
    const viewKind = getViewTabKind(tab);
    const tabLang = viewKind ? null : inferLanguageFromName(tab.title);
    const tooltipSub = anyDragging
      ? undefined
      : viewKind
        ? 'Drag to reorder · Middle-click or × to close'
        : isDirty
          ? 'Unsaved · Drag to reorder · Middle-click to close'
          : `${(tabLang ?? 'text').toUpperCase()} · Drag to reorder · Middle-click to close`;

    const closeBtn = (
      <button
        type="button"
        aria-label={`Close ${tab.title}`}
        onClick={(e) => {
          e.stopPropagation();
          onClose(tab.fileId);
        }}
        className={`flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded transition-all hover:bg-[var(--mf-hover-strong)] hover:opacity-100 ${
          active ? 'opacity-60 group-hover:opacity-95' : 'opacity-0 group-hover:opacity-65'
        }`}
        style={{ color: active ? palette.text : palette.muted }}
      >
        <X className="h-3 w-3" />
      </button>
    );

    const elevatedActive = tabStyle === 'elevated' && active;

    return (
      <div
        role="tab"
        aria-selected={active}
        data-tab-item="true"
        data-no-drag="true"
        ref={(node) => registerEl(tab.fileId, node)}
        onPointerDown={(e) => {
          e.stopPropagation();
          onPointerDown(e, tab.fileId, index);
        }}
        onClick={() => onSelect(tab.fileId)}
        onMouseDown={(e) => {
          e.stopPropagation();
          // Prevent browser autoscroll icon on middle-click
          if (e.button === 1) e.preventDefault();
        }}
        onAuxClick={(e) => {
          if (e.button === 1) {
            e.preventDefault();
            e.stopPropagation();
            onClose(tab.fileId);
          }
        }}
        onContextMenu={(e) => onContextMenu(e, tab.fileId, tab.path, index)}
        data-tooltip={anyDragging ? undefined : viewKind ? tab.title : tab.path}
        data-tooltip-sub={tooltipSub}
        className={`group relative flex h-7 max-w-[184px] shrink-0 items-center gap-1.5 rounded-[5px] px-2.5 text-[11.5px] ${
          selectableTitle ? 'select-text' : 'select-none'
        } ${showHover && !active && !isBeingDragged ? 'hover:bg-[var(--mf-hover)]' : ''}`}
        style={{
          color: active || isBeingDragged ? palette.text : hexWithAlpha(palette.muted, 0.72),
          backgroundColor: isBeingDragged ? palette.surface : active ? palette.bg : 'transparent',
          cursor: isBeingDragged ? 'grabbing' : 'pointer',
          zIndex: isBeingDragged ? 30 : elevatedActive ? 2 : 1,
          transform: isBeingDragged
            ? `translate3d(${dragTranslateX}px, 0, 0)`
            : elevatedActive
              ? 'translate3d(0, -1px, 0)'
              : 'translate3d(0, 0, 0)',
          transition: isBeingDragged
            ? 'background-color 120ms ease, box-shadow 120ms ease'
            : 'transform 160ms cubic-bezier(0.2, 0, 0, 1), background-color 120ms ease, box-shadow 120ms ease',
          boxShadow: isBeingDragged
            ? `0 6px 18px rgba(0, 0, 0, 0.35), inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.5)}`
            : elevatedActive
              ? `0 2px 8px rgba(0, 0, 0, 0.3), inset 0 0 0 1px ${hexWithAlpha(palette.border, 0.35)}`
              : 'none',
        }}
      >
        {closePosition === 'left' && closeBtn}

        <span className={active ? 'inline-flex shrink-0' : 'inline-flex shrink-0 opacity-75'}>
          {viewKind ? (
            renderUnifiedViewTabIcon(viewKind, active, palette)
          ) : (
            <FileTypeIcon name={tab.title} theme={iconTheme} mutedColor={palette.muted} />
          )}
        </span>
        <span className="truncate">{tab.title}</span>

        {!viewKind && isDirty && (
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: palette.accent }}
          />
        )}

        {closePosition === 'right' && closeBtn}

        {active && (
          <span
            aria-hidden="true"
            className="absolute right-2 bottom-0 left-2 h-[1.5px] rounded-full"
            style={{ backgroundColor: palette.accent }}
          />
        )}
      </div>
    );
  }
);

TabBarItem.displayName = 'TabBarItem';
