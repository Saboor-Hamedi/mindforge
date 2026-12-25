import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  HelpCircle,
  Network,
  Package,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Shield,
  X,
} from 'lucide-react';
import { AppMode, FileWithPath, OpenTab, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { getLanguageBadge, inferLanguageFromName } from '../utils/workspace';

interface EditorTabBarProps {
  tabs: OpenTab[];
  files: FileWithPath[];
  activeFileId: string | null;
  appMode: AppMode;
  showTabs: boolean;
  savedBaselines: Record<string, string>;
  closedTabsCount: number;
  palette: ThemePalette;
  fontFamily: string;
  newFileShortcut?: string;
  onSelectTab: (fileId: string) => void;
  onCloseTab: (fileId: string) => void;
  onCloseOtherTabs: (fileId: string) => void;
  onCloseTabsToRight: (fileId: string) => void;
  onCloseSavedTabs: () => void;
  onCloseAllTabs: () => void;
  onReopenClosedTab: () => void;
  onReorderTabs: (fromIndex: number, toIndex: number) => void;
  onSplitTab: (fileId: string) => void;
  splitOpen?: boolean;
  onToggleSplit?: () => void;
  onCloseAppMode: () => void;
  onNewFile: () => void;
  onCopyPath: (path: string) => void;
}

interface ViewTabMeta {
  label: string;
  subtitle: string;
  icon: React.ReactNode;
}

function getViewTabMeta(mode: AppMode): ViewTabMeta | null {
  switch (mode) {
    case 'settings':
      return { label: 'Settings', subtitle: 'Preferences & Config', icon: <Settings className="h-3 w-3" /> };
    case 'marketplace':
      return { label: 'Extensions', subtitle: 'Plugin Marketplace', icon: <Package className="h-3 w-3" /> };
    case 'doc':
      return { label: 'Docs', subtitle: 'Reference & Guides', icon: <BookOpen className="h-3 w-3" /> };
    case 'graph':
      return { label: 'Project Graph', subtitle: 'Interactive Architecture', icon: <Network className="h-3 w-3" /> };
    case 'scan_report':
    case 'scan_history':
      return { label: 'Security Scan', subtitle: 'WebScan Audit', icon: <Shield className="h-3 w-3" /> };
    case 'stats':
      return { label: 'Statistics', subtitle: 'Workspace Metrics', icon: <BarChart3 className="h-3 w-3" /> };
    case 'help':
      return { label: 'Help', subtitle: 'Shortcuts & Commands', icon: <HelpCircle className="h-3 w-3" /> };
    default:
      return null;
  }
}

export const EditorTabBar: React.FC<EditorTabBarProps> = ({
  tabs,
  files,
  activeFileId,
  appMode,
  showTabs,
  savedBaselines,
  closedTabsCount,
  palette,
  fontFamily,
  newFileShortcut,
  onSelectTab,
  onCloseTab,
  onCloseOtherTabs,
  onCloseTabsToRight,
  onCloseSavedTabs,
  onCloseAllTabs,
  onReopenClosedTab,
  onReorderTabs,
  onSplitTab,
  splitOpen,
  onToggleSplit,
  onCloseAppMode,
  onNewFile,
  onCopyPath,
}) => {
  const scrollRailRef = useRef<HTMLDivElement | null>(null);
  const tabElMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const viewTabElRef = useRef<HTMLDivElement | null>(null);

  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switcherQuery, setSwitcherQuery] = useState('');
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const switcherInputRef = useRef<HTMLInputElement | null>(null);

  // Smooth pointer-based drag-to-reorder state with guaranteed release cleanup
  const [draggingFileId, setDraggingFileId] = useState<string | null>(null);
  const [dragTranslateX, setDragTranslateX] = useState<number>(0);
  const dragStateRef = useRef<{
    fileId: string;
    index: number;
    startX: number;
    startY: number;
    active: boolean;
  } | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const justDraggedRef = useRef(false);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  const startTabPointerDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, fileId: string, index: number) => {
      if (e.button !== 0) return;
      // Do not initiate drag when clicking buttons inside the tab (e.g. close ×)
      if ((e.target as HTMLElement).closest('button')) return;

      // Always clean up any previous lingering drag session before starting a new one
      dragCleanupRef.current?.();

      dragStateRef.current = {
        fileId,
        index,
        startX: e.clientX,
        startY: e.clientY,
        active: false,
      };

      const finishDrag = () => {
        const wasActive = dragStateRef.current?.active ?? false;
        dragStateRef.current = null;
        dragCleanupRef.current = null;
        setDraggingFileId(null);
        setDragTranslateX(0);
        if (wasActive) {
          justDraggedRef.current = true;
          window.setTimeout(() => {
            justDraggedRef.current = false;
          }, 120);
        }
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', finishDrag);
        window.removeEventListener('pointercancel', finishDrag);
        window.removeEventListener('mouseup', finishDrag);
        window.removeEventListener('blur', finishDrag);
      };

      const onPointerMove = (ev: PointerEvent) => {
        const st = dragStateRef.current;
        if (!st) {
          finishDrag();
          return;
        }
        // If left mouse button is no longer pressed, stop dragging immediately (prevents sticking)
        if ((ev.buttons & 1) === 0) {
          finishDrag();
          return;
        }

        const dx = ev.clientX - st.startX;
        const dy = ev.clientY - st.startY;

        if (!st.active) {
          // Require deliberate horizontal drag (>= 8px and mostly horizontal) so normal clicks never drag
          if (Math.abs(dx) < 8 || Math.abs(dy) > Math.abs(dx) + 4) return;
          st.active = true;
          setDraggingFileId(st.fileId);
        }

        setDragTranslateX(dx);

        // Auto-scroll rail when dragging near left/right edges
        const rail = scrollRailRef.current;
        if (rail) {
          const railRect = rail.getBoundingClientRect();
          if (ev.clientX > railRect.right - 28) rail.scrollLeft += 10;
          else if (ev.clientX < railRect.left + 28) rail.scrollLeft -= 10;
        }

        // Live-swap with neighbor tab when pointer crosses its horizontal midpoint
        const currentTabs = tabsRef.current;
        const curIdx = st.index;

        if (dx > 0 && curIdx < currentTabs.length - 1) {
          const nextTab = currentTabs[curIdx + 1];
          const nextEl = tabElMapRef.current.get(nextTab.fileId);
          if (nextEl) {
            const rect = nextEl.getBoundingClientRect();
            if (ev.clientX > rect.left + rect.width * 0.5) {
              onReorderTabs(curIdx, curIdx + 1);
              st.index = curIdx + 1;
              st.startX += rect.width + 4;
              setDragTranslateX(ev.clientX - st.startX);
            }
          }
        } else if (dx < 0 && curIdx > 0) {
          const prevTab = currentTabs[curIdx - 1];
          const prevEl = tabElMapRef.current.get(prevTab.fileId);
          if (prevEl) {
            const rect = prevEl.getBoundingClientRect();
            if (ev.clientX < rect.right - rect.width * 0.5) {
              onReorderTabs(curIdx, curIdx - 1);
              st.index = curIdx - 1;
              st.startX -= rect.width + 4;
              setDragTranslateX(ev.clientX - st.startX);
            }
          }
        }
      };

      dragCleanupRef.current = finishDrag;
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', finishDrag);
      window.addEventListener('pointercancel', finishDrag);
      window.addEventListener('mouseup', finishDrag);
      window.addEventListener('blur', finishDrag);
    },
    [onReorderTabs]
  );

  // Context menu state
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    kind: 'file' | 'view';
    fileId?: string;
    path?: string;
    index?: number;
  } | null>(null);

  const viewMeta = useMemo(() => getViewTabMeta(appMode), [appMode]);
  const isOverflowing = canScrollLeft || canScrollRight;

  // Measure horizontal scroll boundaries cleanly
  const updateScrollFlags = useCallback(() => {
    const el = scrollRailRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(maxScroll - el.scrollLeft > 2);
  }, []);

  // Native non-passive wheel listener: vertical wheel smoothly scrolls tab strip horizontally
  useEffect(() => {
    const el = scrollRailRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      const hasOverflow = el.scrollWidth > el.clientWidth + 1;
      if (!hasOverflow) return;
      const dominantDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (dominantDelta === 0) return;
      e.preventDefault();
      el.scrollLeft += dominantDelta * 1.15;
      updateScrollFlags();
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    const ro = new ResizeObserver(updateScrollFlags);
    ro.observe(el);
    updateScrollFlags();

    return () => {
      el.removeEventListener('wheel', handleWheel);
      ro.disconnect();
    };
  }, [updateScrollFlags, tabs.length, appMode, showTabs]);

  // Auto-scroll active file tab or active studio view tab cleanly into full view (never clips the × button)
  useLayoutEffect(() => {
    const rail = scrollRailRef.current;
    if (!rail) return;

    const targetEl =
      appMode !== 'normal'
        ? viewTabElRef.current
        : activeFileId
          ? tabElMapRef.current.get(activeFileId) ?? null
          : null;

    if (targetEl) {
      const railRect = rail.getBoundingClientRect();
      const tabRect = targetEl.getBoundingClientRect();
      const pad = 16;
      if (tabRect.right > railRect.right - pad) {
        rail.scrollBy({ left: tabRect.right - railRect.right + pad, behavior: 'smooth' });
      } else if (tabRect.left < railRect.left + pad) {
        rail.scrollBy({ left: tabRect.left - railRect.left - pad, behavior: 'smooth' });
      }
    }

    const timer = window.setTimeout(updateScrollFlags, 220);
    updateScrollFlags();
    return () => window.clearTimeout(timer);
  }, [activeFileId, appMode, tabs.length, updateScrollFlags]);

  // Dismiss context menu and switcher on outside click / Escape
  useEffect(() => {
    if (!ctxMenu && !switcherOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (ctxMenu) setCtxMenu(null);
      if (switcherOpen && switcherRef.current && !switcherRef.current.contains(target)) {
        setSwitcherOpen(false);
        setSwitcherQuery('');
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCtxMenu(null);
        setSwitcherOpen(false);
        setSwitcherQuery('');
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [ctxMenu, switcherOpen]);

  useEffect(() => {
    if (switcherOpen) {
      window.requestAnimationFrame(() => switcherInputRef.current?.focus());
    }
  }, [switcherOpen]);

  const scrollByAmount = (dir: -1 | 1, jumpToEnd = false) => {
    const rail = scrollRailRef.current;
    if (!rail) return;
    if (jumpToEnd) {
      rail.scrollTo({ left: dir === 1 ? rail.scrollWidth : 0, behavior: 'smooth' });
    } else {
      const step = Math.max(200, Math.round(rail.clientWidth * 0.65));
      rail.scrollBy({ left: dir * step, behavior: 'smooth' });
    }
  };

  const filteredSwitcherTabs = useMemo(() => {
    const q = switcherQuery.trim().toLowerCase();
    if (!q) return tabs;
    return tabs.filter(
      (t) => t.title.toLowerCase().includes(q) || t.path.toLowerCase().includes(q)
    );
  }, [tabs, switcherQuery]);

  const fileMap = useMemo(() => {
    const m = new Map<string, FileWithPath>();
    for (const f of files) m.set(f.id, f);
    return m;
  }, [files]);

  if (!showTabs && !viewMeta) {
    return <div data-tauri-drag-region className="h-full min-w-0 flex-1" />;
  }

  return (
    <div
      className="relative flex h-full min-w-0 flex-1 items-center gap-0.5"
      style={{ fontFamily: `"${fontFamily}", monospace` }}
    >
      {/* Left Scroll Chevron (appears seamlessly when scrolled right) */}
      {canScrollLeft && (
        <button
          type="button"
          onClick={(e) => scrollByAmount(-1, e.shiftKey)}
          onDoubleClick={() => scrollByAmount(-1, true)}
          data-tooltip="Scroll tabs left"
          data-tooltip-sub="Double-click to jump to start"
          className="z-20 flex h-7 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors hover:opacity-100"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.78),
            color: palette.text,
            border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
          }}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
      )}

      {/* Horizontal Scrollable Tab Rail with Subtle Edge Masks */}
      <div className="relative flex h-full min-w-0 flex-1 items-center overflow-hidden">
        {canScrollLeft && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 left-0 z-10 w-5"
            style={{
              background: `linear-gradient(to right, ${palette.sidebarBg}, transparent)`,
            }}
          />
        )}

        <div
          ref={scrollRailRef}
          onScroll={updateScrollFlags}
          className="mf-no-scrollbar flex h-full min-w-0 flex-1 items-center gap-1 overflow-x-auto px-1"
        >
          {showTabs &&
            tabs.map((tab, index) => {
              const active = appMode === 'normal' && tab.fileId === activeFileId;
              const tabLang = inferLanguageFromName(tab.title);
              const badge = getLanguageBadge(tabLang);
              const tabFile = fileMap.get(tab.fileId);
              const isTabDirty =
                tabFile !== undefined &&
                savedBaselines[tab.fileId] !== undefined &&
                savedBaselines[tab.fileId] !== tabFile.content;

              const isBeingDragged = draggingFileId === tab.fileId;

              return (
                <div
                  key={tab.fileId}
                  role="tab"
                  aria-selected={active}
                  data-tab-item="true"
                  data-no-drag="true"
                  ref={(node) => {
                    if (node) tabElMapRef.current.set(tab.fileId, node);
                    else tabElMapRef.current.delete(tab.fileId);
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    startTabPointerDrag(e, tab.fileId, index);
                  }}
                  onClick={() => {
                    if (justDraggedRef.current) return;
                    onSelectTab(tab.fileId);
                  }}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    // Prevent browser autoscroll icon on middle-click
                    if (e.button === 1) e.preventDefault();
                  }}
                  onAuxClick={(e) => {
                    if (e.button === 1) {
                      e.preventDefault();
                      e.stopPropagation();
                      onCloseTab(tab.fileId);
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setCtxMenu({
                      x: Math.min(e.clientX, window.innerWidth - 210),
                      y: Math.min(e.clientY + 4, window.innerHeight - 250),
                      kind: 'file',
                      fileId: tab.fileId,
                      path: tab.path,
                      index,
                    });
                  }}
                  data-tooltip={draggingFileId ? undefined : tab.path}
                  data-tooltip-sub={
                    draggingFileId
                      ? undefined
                      : isTabDirty
                        ? 'Unsaved · Drag to reorder · Middle-click to close'
                        : `${tabLang.toUpperCase()} · Drag to reorder · Middle-click to close`
                  }
                  className="group relative flex h-7 max-w-[184px] shrink-0 items-center gap-1.5 rounded-md px-2 text-[11.5px] select-none"
                  style={{
                    color: active || isBeingDragged ? palette.text : hexWithAlpha(palette.muted, 0.72),
                    backgroundColor: isBeingDragged
                      ? palette.surface
                      : active
                        ? hexWithAlpha(palette.bg, 0.78)
                        : 'transparent',
                    cursor: isBeingDragged ? 'grabbing' : 'pointer',
                    zIndex: isBeingDragged ? 30 : 1,
                    transform: isBeingDragged ? `translate3d(${dragTranslateX}px, 0, 0)` : 'translate3d(0, 0, 0)',
                    transition: isBeingDragged
                      ? 'background-color 120ms ease, box-shadow 120ms ease'
                      : 'transform 160ms cubic-bezier(0.2, 0, 0, 1), background-color 120ms ease',
                    boxShadow: isBeingDragged
                      ? `0 6px 18px rgba(0, 0, 0, 0.35), inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.6)}`
                      : active
                        ? `inset 0 0 0 1px ${hexWithAlpha(palette.border, 0.28)}`
                        : 'none',
                  }}
                >

                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: badge.color, opacity: active ? 1 : 0.48 }}
                  />
                  <span className="truncate">{tab.title}</span>

                  {isTabDirty && (
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: palette.accent }}
                    />
                  )}

                  <button
                    type="button"
                    aria-label={`Close ${tab.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(tab.fileId);
                    }}
                    className={`flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded transition-all hover:opacity-100 ${
                      active ? 'opacity-70' : 'opacity-0 group-hover:opacity-65'
                    }`}
                    style={{
                      color: active ? palette.text : palette.muted,
                    }}
                  >
                    <X className="h-3 w-3" />
                  </button>

                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute right-2 bottom-0 left-2 h-[1.5px] rounded-full"
                      style={{ backgroundColor: palette.accent }}
                    />
                  )}
                </div>
              );
            })}

          {/* Closable Active Studio View Tab (Settings / Extensions / Docs / Graph / Scan / Stats / Help) */}
          {viewMeta && (
            <div
              ref={viewTabElRef}
              role="tab"
              aria-selected="true"
              data-tab-item="true"
              data-no-drag="true"
              onMouseDown={(e) => {
                e.stopPropagation();
                if (e.button === 1) e.preventDefault();
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  e.stopPropagation();
                  onCloseAppMode();
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setCtxMenu({
                  x: Math.min(e.clientX, window.innerWidth - 190),
                  y: Math.min(e.clientY + 4, window.innerHeight - 120),
                  kind: 'view',
                });
              }}
              data-tooltip={viewMeta.subtitle}
              data-tooltip-sub="Click × or press Esc / Ctrl+W to close"
              className="relative flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[11.5px] font-medium transition-colors"
              style={{
                color: palette.text,
                backgroundColor: hexWithAlpha(palette.bg, 0.82),
                boxShadow: `inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.3)}`,
                fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
              }}
            >
              <span className="shrink-0" style={{ color: palette.accent }}>
                {viewMeta.icon}
              </span>
              <span className="whitespace-nowrap">{viewMeta.label}</span>
              <button
                type="button"
                aria-label={`Close ${viewMeta.label}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseAppMode();
                }}
                className="flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded opacity-70 transition-opacity hover:opacity-100"
                style={{ color: palette.text }}
              >
                <X className="h-3 w-3" />
              </button>
              <span
                aria-hidden="true"
                className="absolute right-2 bottom-0 left-2 h-[1.5px] rounded-full"
                style={{ backgroundColor: palette.accent }}
              />
            </div>
          )}
          <div data-tauri-drag-region className="h-full min-w-[28px] flex-1" />
        </div>

        {canScrollRight && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 right-0 bottom-0 z-10 w-5"
            style={{
              background: `linear-gradient(to left, ${palette.sidebarBg}, transparent)`,
            }}
          />
        )}
      </div>

      {/* Right Scroll Chevron (appears seamlessly when tabs extend to the right) */}
      {canScrollRight && (
        <button
          type="button"
          onClick={(e) => scrollByAmount(1, e.shiftKey)}
          onDoubleClick={() => scrollByAmount(1, true)}
          data-tooltip="Scroll tabs right"
          data-tooltip-sub="Double-click to jump to end"
          className="z-20 flex h-7 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors hover:opacity-100"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.78),
            color: palette.text,
            border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
          }}
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      )}

      {/* Always-Reachable Pinned Tail Controls: Split Editor + New File + Open Tabs Switcher */}
      <div className="flex shrink-0 items-center gap-0.5 pl-0.5">
        {onToggleSplit && activeFileId && appMode === 'normal' && (
          <button
            type="button"
            onClick={onToggleSplit}
            data-tooltip={splitOpen ? 'Close split editor' : 'Split editor right'}
            data-shortcut="Ctrl+\"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors"
            style={{
              backgroundColor: splitOpen ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
              color: splitOpen ? palette.accent : palette.muted,
              opacity: splitOpen ? 1 : 0.65,
            }}
          >
            <Columns2 className="h-3.5 w-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={onNewFile}
          data-tooltip="New file"
          data-shortcut={newFileShortcut ?? 'Ctrl+N'}
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md opacity-60 transition-opacity hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        {(tabs.length > 0 || viewMeta) && (
          <div ref={switcherRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setSwitcherOpen((v) => !v);
                setSwitcherQuery('');
              }}
              data-tooltip="All open tabs"
              data-tooltip-sub={`${tabs.length + (viewMeta ? 1 : 0)} open · Quick jump & close`}
              className="flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium tabular-nums transition-colors"
              style={{
                backgroundColor:
                  switcherOpen || isOverflowing
                    ? hexWithAlpha(palette.bg, 0.75)
                    : 'transparent',
                color: switcherOpen || isOverflowing ? palette.text : palette.muted,
                border:
                  switcherOpen || isOverflowing
                    ? `1px solid ${hexWithAlpha(palette.border, 0.35)}`
                    : '1px solid transparent',
                fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
              }}
            >
              {(isOverflowing || tabs.length >= 4) && (
                <span>{tabs.length + (viewMeta ? 1 : 0)}</span>
              )}
              <ChevronDown className="h-3 w-3" />
            </button>

            {switcherOpen && (
              <div
                className="absolute top-9 right-0 z-50 w-72 overflow-hidden rounded-xl shadow-2xl"
                style={{
                  backgroundColor: palette.surface,
                  border: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
                  fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
                }}
              >
                <div
                  className="flex items-center gap-2 px-3 py-2"
                  style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.35)}` }}
                >
                  <Search className="h-3.5 w-3.5 shrink-0 opacity-55" style={{ color: palette.muted }} />
                  <input
                    ref={switcherInputRef}
                    value={switcherQuery}
                    onChange={(e) => setSwitcherQuery(e.target.value)}
                    placeholder="Filter open tabs..."
                    className="w-full bg-transparent text-xs outline-none"
                    style={{ color: palette.text }}
                  />
                  {switcherQuery && (
                    <button
                      type="button"
                      onClick={() => setSwitcherQuery('')}
                      className="cursor-pointer opacity-60 hover:opacity-100"
                      style={{ color: palette.muted }}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <div className="mf-no-scrollbar max-h-64 overflow-y-auto py-1">
                  {viewMeta && !switcherQuery.trim() && (
                    <div
                      className="group flex items-center justify-between gap-2 px-3 py-1.5 text-xs transition-colors"
                      style={{ backgroundColor: hexWithAlpha(palette.accent, 0.12) }}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span style={{ color: palette.accent }}>{viewMeta.icon}</span>
                        <div className="min-w-0">
                          <div className="truncate font-medium" style={{ color: palette.text }}>
                            {viewMeta.label}
                          </div>
                          <div className="truncate text-[10px]" style={{ color: palette.muted }}>
                            {viewMeta.subtitle}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onCloseAppMode();
                          setSwitcherOpen(false);
                        }}
                        className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded opacity-75 hover:opacity-100"
                        style={{ color: palette.text }}
                        title={`Close ${viewMeta.label}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  )}

                  {filteredSwitcherTabs.length === 0 ? (
                    <div className="px-3 py-4 text-center text-[11px]" style={{ color: palette.muted }}>
                      No matching open tabs
                    </div>
                  ) : (
                    filteredSwitcherTabs.map((tab) => {
                      const active = appMode === 'normal' && tab.fileId === activeFileId;
                      const tabLang = inferLanguageFromName(tab.title);
                      const badge = getLanguageBadge(tabLang);
                      const tabFile = fileMap.get(tab.fileId);
                      const isTabDirty =
                        tabFile !== undefined &&
                        savedBaselines[tab.fileId] !== undefined &&
                        savedBaselines[tab.fileId] !== tabFile.content;
                      const folderPath = tab.path.includes('/')
                        ? tab.path.slice(0, tab.path.lastIndexOf('/'))
                        : '';

                      return (
                        <div
                          key={tab.fileId}
                          onClick={() => {
                            onSelectTab(tab.fileId);
                            setSwitcherOpen(false);
                            setSwitcherQuery('');
                          }}
                          className="group flex cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-xs transition-colors"
                          style={{
                            backgroundColor: active ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
                            color: active ? palette.text : palette.muted,
                          }}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{ backgroundColor: badge.color }}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className="truncate font-medium"
                                  style={{ color: active ? palette.text : palette.text }}
                                >
                                  {tab.title}
                                </span>
                                {isTabDirty && (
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
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onCloseTab(tab.fileId);
                            }}
                            className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded opacity-55 transition-opacity hover:opacity-100"
                            style={{ color: palette.muted }}
                            title={`Close ${tab.title}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                <div
                  className="flex items-center justify-between px-2.5 py-1.5 text-[11px]"
                  style={{
                    borderTop: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                    backgroundColor: hexWithAlpha(palette.bg, 0.45),
                  }}
                >
                  <button
                    type="button"
                    disabled={closedTabsCount === 0}
                    onClick={() => {
                      onReopenClosedTab();
                      setSwitcherOpen(false);
                    }}
                    className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 transition-opacity disabled:cursor-default disabled:opacity-35"
                    style={{ color: palette.text }}
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reopen</span>
                  </button>
                  {tabs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onCloseAllTabs();
                        setSwitcherOpen(false);
                      }}
                      className="cursor-pointer rounded px-1.5 py-0.5 transition-opacity hover:opacity-100"
                      style={{ color: palette.muted }}
                    >
                      Close all
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right-Click Tab Context Menu */}
      {ctxMenu && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="fixed z-50 w-48 overflow-hidden rounded-xl py-1 text-xs shadow-2xl"
          style={{
            left: ctxMenu.x,
            top: ctxMenu.y,
            backgroundColor: palette.surface,
            border: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
            fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
            color: palette.text,
          }}
        >
          {ctxMenu.kind === 'view' ? (
            <button
              type="button"
              onClick={() => {
                onCloseAppMode();
                setCtxMenu(null);
              }}
              className="flex w-full cursor-pointer items-center justify-between px-3 py-1.5 text-left transition-colors hover:opacity-85"
            >
              <span>Close {viewMeta?.label ?? 'View'}</span>
              <span className="text-[10px] opacity-50">Esc</span>
            </button>
          ) : (
            ctxMenu.fileId && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onCloseTab(ctxMenu.fileId!);
                    setCtxMenu(null);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between px-3 py-1.5 text-left transition-colors hover:opacity-80"
                >
                  <span>Close</span>
                  <span className="text-[10px] opacity-45">Ctrl+W</span>
                </button>
                <button
                  type="button"
                  disabled={tabs.length <= 1}
                  onClick={() => {
                    onCloseOtherTabs(ctxMenu.fileId!);
                    setCtxMenu(null);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between px-3 py-1.5 text-left transition-colors hover:opacity-80 disabled:cursor-default disabled:opacity-35"
                >
                  <span>Close Others</span>
                </button>
                <button
                  type="button"
                  disabled={ctxMenu.index === undefined || ctxMenu.index >= tabs.length - 1}
                  onClick={() => {
                    onCloseTabsToRight(ctxMenu.fileId!);
                    setCtxMenu(null);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between px-3 py-1.5 text-left transition-colors hover:opacity-80 disabled:cursor-default disabled:opacity-35"
                >
                  <span>Close to the Right</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCloseSavedTabs();
                    setCtxMenu(null);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between px-3 py-1.5 text-left transition-colors hover:opacity-80"
                >
                  <span>Close Saved</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCloseAllTabs();
                    setCtxMenu(null);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between px-3 py-1.5 text-left transition-colors hover:opacity-80"
                >
                  <span>Close All</span>
                </button>

                <div
                  className="my-1"
                  style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.35)}` }}
                />

                <button
                  type="button"
                  onClick={() => {
                    onSplitTab(ctxMenu.fileId!);
                    setCtxMenu(null);
                  }}
                  className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left transition-colors hover:opacity-80"
                >
                  <Columns2 className="h-3.5 w-3.5 opacity-70" />
                  <span>Open in Split View</span>
                </button>
                {ctxMenu.path && (
                  <button
                    type="button"
                    onClick={() => {
                      onCopyPath(ctxMenu.path!);
                      setCtxMenu(null);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left transition-colors hover:opacity-80"
                  >
                    <Copy className="h-3.5 w-3.5 opacity-70" />
                    <span>Copy Path</span>
                  </button>
                )}
                {closedTabsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onReopenClosedTab();
                      setCtxMenu(null);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between px-3 py-1.5 text-left transition-colors hover:opacity-80"
                  >
                    <span className="flex items-center gap-2">
                      <RotateCcw className="h-3.5 w-3.5 opacity-70" />
                      Reopen Closed
                    </span>
                    <span className="text-[10px] opacity-45">Ctrl+Shift+T</span>
                  </button>
                )}
              </>
            )
          )}
        </div>
      )}
    </div>
  );
};
