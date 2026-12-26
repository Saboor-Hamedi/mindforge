import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  Settings,
  Shield,
  X,
} from 'lucide-react';
import { AppMode, FileWithPath, OpenTab, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { getLanguageBadge, inferLanguageFromName } from '../utils/workspace';
import { UnifiedDropdown } from '../features/breadcrumb';

import {
  MINDFORGE_DRAG_MIME,
  emitSplitDrag,
  getActiveMindforgeDrag,
  setActiveMindforgeDrag,
} from '../utils/dragBus';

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
    case 'changelog':
      return { label: 'Release Notes', subtitle: 'brain/changelog.md', icon: <BookOpen className="h-3 w-3" /> };
    case 'graph':
      return { label: 'Project Graph', subtitle: 'Interactive Architecture', icon: <Network className="h-3 w-3" /> };
    case 'schema':
      return { label: 'Schema Graph', subtitle: 'Database ER Diagram', icon: <Network className="h-3 w-3" /> };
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
  const tabBarRootRef = useRef<HTMLDivElement | null>(null);
  const tabElMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const viewTabElRef = useRef<HTMLDivElement | null>(null);

  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switcherQuery, setSwitcherQuery] = useState('');
  const [switcherIdx, setSwitcherIdx] = useState(0);
  const [fileDropOver, setFileDropOver] = useState(false);
  const [dropInsertIdx, setDropInsertIdx] = useState<number | null>(null);
  const [dropGhostLabel, setDropGhostLabel] = useState<string>('');
  const switcherRef = useRef<HTMLDivElement | null>(null);

  // Smooth pointer-based drag-to-reorder AND drag-out-to-split state with guaranteed release cleanup
  const [draggingFileId, setDraggingFileId] = useState<string | null>(null);
  const [dragTranslateX, setDragTranslateX] = useState<number>(0);
  const [splitDragGhost, setSplitDragGhost] = useState<{
    fileId: string;
    label: string;
    color: string;
    x: number;
    y: number;
  } | null>(null);
  const dragStateRef = useRef<{
    fileId: string;
    label: string;
    color: string;
    index: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    active: boolean;
    mode: 'reorder' | 'split';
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

      const tabMeta = tabsRef.current[index];
      const tabLabel = tabMeta?.title ?? 'file';
      const tabColor = getLanguageBadge(inferLanguageFromName(tabLabel)).color;

      dragStateRef.current = {
        fileId,
        label: tabLabel,
        color: tabColor,
        index,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        active: false,
        mode: 'reorder',
      };

      const finishDrag = () => {
        const st = dragStateRef.current;
        const wasActive = st?.active ?? false;
        const wasSplit = st?.mode === 'split';
        dragStateRef.current = null;
        dragCleanupRef.current = null;
        setDraggingFileId(null);
        setDragTranslateX(0);
        setSplitDragGhost(null);
        if (st && wasSplit) {
          emitSplitDrag({
            phase: 'drop',
            fileIds: [st.fileId],
            label: st.label,
            clientX: st.lastX,
            clientY: st.lastY,
          });
        } else if (wasSplit) {
          emitSplitDrag({ phase: 'cancel', fileIds: [], label: '', clientX: 0, clientY: 0 });
        }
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

        st.lastX = ev.clientX;
        st.lastY = ev.clientY;
        const dx = ev.clientX - st.startX;
        const dy = ev.clientY - st.startY;

        if (!st.active) {
          // Activate on deliberate horizontal OR vertical drag (>= 8px)
          if (Math.hypot(dx, dy) < 8) return;
          st.active = true;
          setDraggingFileId(st.fileId);
        }

        // Detect when pointer leaves the tab bar vertically -> switch seamlessly to Split-Drag mode!
        const barRect = tabBarRootRef.current?.getBoundingClientRect();
        const outsideBarVertically = barRect
          ? ev.clientY > barRect.bottom + 6 || ev.clientY < barRect.top - 14
          : Math.abs(dy) > 28;

        if (outsideBarVertically) {
          st.mode = 'split';
          setDragTranslateX(0);
          setSplitDragGhost({
            fileId: st.fileId,
            label: st.label,
            color: st.color,
            x: ev.clientX,
            y: ev.clientY,
          });
          emitSplitDrag({
            phase: 'move',
            fileIds: [st.fileId],
            label: st.label,
            clientX: ev.clientX,
            clientY: ev.clientY,
          });
          return;
        }

        if (st.mode === 'split') {
          st.mode = 'reorder';
          setSplitDragGhost(null);
          emitSplitDrag({ phase: 'cancel', fileIds: [], label: '', clientX: 0, clientY: 0 });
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

  // Dismiss context menu on outside click / Escape (UnifiedDropdown manages its own dismissal)
  useEffect(() => {
    if (!ctxMenu) return;
    const onPointerDown = () => setCtxMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCtxMenu(null);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [ctxMenu]);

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

  // Keep switcher highlight index clamped cleanly as tabs are filtered/closed
  useEffect(() => {
    if (!switcherOpen) return;
    setSwitcherIdx((prev) => Math.max(0, Math.min(prev, Math.max(0, filteredSwitcherTabs.length - 1))));
  }, [switcherOpen, filteredSwitcherTabs.length]);

  const fileMap = useMemo(() => {
    const m = new Map<string, FileWithPath>();
    for (const f of files) m.set(f.id, f);
    return m;
  }, [files]);

  const isExplorerFileDrag = (dt: DataTransfer): boolean =>
    Array.from(dt.types).includes(MINDFORGE_DRAG_MIME) || Boolean(getActiveMindforgeDrag());

  const computeDropInsertIndex = (clientX: number): number => {
    for (let i = 0; i < tabs.length; i++) {
      const el = tabElMapRef.current.get(tabs[i].fileId);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (clientX < rect.left + rect.width * 0.5) return i;
    }
    return tabs.length;
  };

  const renderGhostTabPlaceholder = (key: string) => {
    const label = dropGhostLabel || 'Open tab';
    const ghostColor = getLanguageBadge(inferLanguageFromName(label)).color;
    return (
      <div
        key={key}
        aria-hidden="true"
        className="mf-tooltip-pop pointer-events-none relative flex h-7 max-w-[172px] shrink-0 items-center gap-1.5 rounded-[5px] border border-dashed px-2.5 text-[11px] font-medium"
        style={{
          borderColor: hexWithAlpha(palette.accent, 0.85),
          backgroundColor: hexWithAlpha(palette.accent, 0.14),
          color: palette.accent,
          boxShadow: `0 0 12px ${hexWithAlpha(palette.accent, 0.22)}`,
          fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
        }}
      >
        <span
          aria-hidden="true"
          className="absolute top-0.5 bottom-0.5 -left-[3px] w-[2px] rounded-full"
          style={{
            backgroundColor: palette.accent,
            boxShadow: `0 0 8px ${palette.accent}`,
          }}
        />
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: ghostColor }}
        />
        <span className="truncate">{label}</span>
      </div>
    );
  };

  if (!showTabs && !viewMeta) {
    return (
      <div
        data-tauri-drag-region
        className="flex h-full min-w-0 flex-1 items-center px-2"
        onDragOver={(e) => {
          if (!isExplorerFileDrag(e.dataTransfer)) return;
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'copy';
          if (!fileDropOver) setFileDropOver(true);
          setDropGhostLabel(getActiveMindforgeDrag()?.label ?? '');
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          setFileDropOver(false);
          setDropInsertIdx(null);
        }}
        onDrop={(e) => {
          if (!isExplorerFileDrag(e.dataTransfer)) return;
          e.preventDefault();
          e.stopPropagation();
          setFileDropOver(false);
          setDropInsertIdx(null);
          const fallbackIds = getActiveMindforgeDrag()?.fileIds ?? [];
          setActiveMindforgeDrag(null);
          try {
            const raw = e.dataTransfer.getData(MINDFORGE_DRAG_MIME);
            const ids = raw ? (JSON.parse(raw) as string[]) : fallbackIds;
            if (Array.isArray(ids)) {
              for (const id of ids) {
                if (fileMap.has(id)) onSelectTab(id);
              }
            }
          } catch {
            // ignore malformed drag payload
          }
        }}
      >
        {fileDropOver && renderGhostTabPlaceholder('empty-drop-ghost')}
      </div>
    );
  }

  return (
    <div
      ref={tabBarRootRef}
      className="relative flex h-9 shrink-0 items-center gap-0.5 px-1.5"
      style={{
        fontFamily: `"${fontFamily}", monospace`,
        backgroundColor: fileDropOver
          ? hexWithAlpha(palette.accent, 0.1)
          : hexWithAlpha(palette.sidebarBg, 0.38),
        transition: 'background-color 120ms ease',
      }}
      onDragOver={(e) => {
        if (!isExplorerFileDrag(e.dataTransfer)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
        if (!fileDropOver) setFileDropOver(true);
        const idx = computeDropInsertIndex(e.clientX);
        if (idx !== dropInsertIdx) setDropInsertIdx(idx);
        const dragInfo = getActiveMindforgeDrag();
        if (dragInfo && dragInfo.label !== dropGhostLabel) setDropGhostLabel(dragInfo.label);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setFileDropOver(false);
        setDropInsertIdx(null);
      }}
      onDrop={(e) => {
        if (!isExplorerFileDrag(e.dataTransfer)) return;
        e.preventDefault();
        e.stopPropagation();
        const targetIdx = dropInsertIdx ?? tabs.length;
        setFileDropOver(false);
        setDropInsertIdx(null);
        const fallbackIds = getActiveMindforgeDrag()?.fileIds ?? [];
        setActiveMindforgeDrag(null);
        try {
          const raw = e.dataTransfer.getData(MINDFORGE_DRAG_MIME);
          const ids = raw ? (JSON.parse(raw) as string[]) : fallbackIds;
          if (Array.isArray(ids)) {
            for (const id of ids) {
              if (!fileMap.has(id)) continue;
              const existingIdx = tabs.findIndex((t) => t.fileId === id);
              if (existingIdx !== -1 && existingIdx !== targetIdx) {
                onReorderTabs(existingIdx, Math.min(tabs.length - 1, targetIdx));
              }
              onSelectTab(id);
            }
          }
        } catch {
          // ignore malformed drag payload
        }
      }}
    >
      {/* Left Scroll Chevron (appears seamlessly when scrolled right) */}
      {canScrollLeft && (
        <button
          type="button"
          onClick={(e) => scrollByAmount(-1, e.shiftKey)}
          onDoubleClick={() => scrollByAmount(-1, true)}
          data-tooltip="Scroll tabs left"
          data-tooltip-sub="Double-click to jump to start"
          className="z-20 flex h-7 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-white/6 hover:opacity-100"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.78),
            color: palette.text,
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
                <React.Fragment key={tab.fileId}>
                {fileDropOver && dropInsertIdx === index && renderGhostTabPlaceholder(`ghost-${index}`)}
                <div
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
                  className="group relative flex h-7 max-w-[184px] shrink-0 items-center gap-1.5 rounded-[5px] px-2.5 text-[11.5px] select-none"
                  style={{
                    color: active || isBeingDragged ? palette.text : hexWithAlpha(palette.muted, 0.72),
                    backgroundColor: isBeingDragged
                      ? palette.surface
                      : active
                        ? palette.bg
                        : 'transparent',
                    cursor: isBeingDragged ? 'grabbing' : 'pointer',
                    zIndex: isBeingDragged ? 30 : 1,
                    transform: isBeingDragged ? `translate3d(${dragTranslateX}px, 0, 0)` : 'translate3d(0, 0, 0)',
                    transition: isBeingDragged
                      ? 'background-color 120ms ease, box-shadow 120ms ease'
                      : 'transform 160ms cubic-bezier(0.2, 0, 0, 1), background-color 120ms ease',
                    boxShadow: isBeingDragged
                      ? `0 6px 18px rgba(0, 0, 0, 0.35), inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.5)}`
                      : active
                        ? `0 1px 4px rgba(0, 0, 0, 0.28)`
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
                    className={`flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded transition-all hover:bg-white/10 hover:opacity-100 ${
                      active ? 'opacity-55 group-hover:opacity-90' : 'opacity-0 group-hover:opacity-65'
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
                </React.Fragment>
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

          {fileDropOver && (dropInsertIdx === null || dropInsertIdx >= tabs.length) &&
            renderGhostTabPlaceholder('ghost-end')}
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
          className="z-20 flex h-7 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-white/6 hover:opacity-100"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.78),
            color: palette.text,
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
            data-shortcut-action="splitEditor"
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
          data-shortcut-action="newFile"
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
                fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
              }}
            >
              {(isOverflowing || tabs.length >= 4) && (
                <span>{tabs.length + (viewMeta ? 1 : 0)}</span>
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
                  viewMeta && !switcherQuery.trim() ? (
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
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => onCloseAppMode()}
                        className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded opacity-75 hover:opacity-100"
                        style={{ color: palette.text }}
                        title={`Close ${viewMeta.label}`}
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
                    const active = appMode === 'normal' && tab.fileId === activeFileId;
                    const highlighted = idx === switcherIdx;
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
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: badge.color }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`truncate ${active ? 'font-semibold' : 'font-medium'}`}
                                style={{ color: palette.text }}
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
                        </button>

                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onCloseTab(tab.fileId);
                          }}
                          className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded opacity-55 transition-opacity hover:bg-white/10 hover:opacity-100"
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
        )}
      </div>

      {/* Right-Click Tab Context Menu (Portaled outside Tauri drag region) */}
      {ctxMenu &&
        createPortal(
          <div
            data-no-drag="true"
            data-dropdown="true"
            onMouseDown={(e) => e.stopPropagation()}
            className="mf-tooltip-pop fixed z-[999] w-52 overflow-hidden rounded-xl py-1.5 text-xs shadow-2xl"
            style={{
              left: ctxMenu.x,
              top: ctxMenu.y,
              backgroundColor: palette.surface,
              border: `1px solid ${hexWithAlpha(palette.border, 0.65)}`,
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
        </div>,
        document.body
      )}

      {splitDragGhost &&
        createPortal(
          <div
            aria-hidden="true"
            className="pointer-events-none fixed z-[9999] flex items-center gap-2 rounded-[5px] px-2.5 py-1.5 text-[11.5px] font-medium"
            style={{
              left: `${splitDragGhost.x + 14}px`,
              top: `${splitDragGhost.y + 12}px`,
              backgroundColor: hexWithAlpha(palette.surface, 0.96),
              color: palette.text,
              boxShadow: `0 10px 28px rgba(0, 0, 0, 0.48), 0 0 0 1px ${hexWithAlpha(palette.accent, 0.65)}`,
              backdropFilter: 'blur(6px)',
              fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
            }}
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: splitDragGhost.color }}
            />
            <span className="max-w-[180px] truncate">{splitDragGhost.label}</span>
          </div>,
          document.body
        )}
    </div>
  );
};
