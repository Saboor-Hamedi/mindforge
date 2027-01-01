/**
 * @file src/components/EditorTabBar.tsx
 * @description Scrollable editor tab bar with pointer drag-to-reorder, drag-out-to-split,
 * Explorer drop insertion, memoized TabBarItem rows, and TabBarSwitcher dropdown.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Github,
  Network,
  Plus,
  X,
} from 'lucide-react';
import { AppMode, FileWithPath, OpenTab, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { getLanguageBadge, inferLanguageFromName } from '../utils/workspace';
import { FileIconThemeId, getActiveIconTheme } from '../features/explorer/iconThemeStore';
import { MenuContainer, MenuEntry } from './ui';
import {
  MINDFORGE_DRAG_MIME,
  emitSplitDrag,
  getActiveMindforgeDrag,
  setActiveMindforgeDrag,
} from '../utils/dragBus';
import { TabBarItem, getViewTabMeta } from '../features/editor/TabBarItem';
import { TabBarSwitcher } from '../features/editor/TabBarSwitcher';
import { buildTabBarContextMenuItems } from '../features/editor/tabBarContextMenu';

interface EditorTabBarProps {
  tabs: OpenTab[];
  files: FileWithPath[];
  activeFileId: string | null;
  appMode: AppMode;
  profileTabOpen?: boolean;
  onSelectProfileTab?: () => void;
  onCloseProfileTab?: () => void;
  graphTabOpen?: boolean;
  graphTabIndex?: number;
  onSelectGraphTab?: () => void;
  onCloseGraphTab?: () => void;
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

export const EditorTabBar: React.FC<EditorTabBarProps> = React.memo(({
  tabs,
  files,
  activeFileId,
  appMode,
  profileTabOpen = false,
  onSelectProfileTab,
  onCloseProfileTab,
  graphTabOpen = false,
  graphTabIndex,
  onSelectGraphTab,
  onCloseGraphTab,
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
  const [fileDropOver, setFileDropOver] = useState(false);
  const [dropInsertIdx, setDropInsertIdx] = useState<number | null>(null);
  const [dropGhostLabel, setDropGhostLabel] = useState<string>('');
  const [iconTheme, setIconTheme] = useState<FileIconThemeId>(() => getActiveIconTheme());

  useEffect(() => {
    const onIconTheme = (ev: Event) => {
      const detail = (ev as CustomEvent<FileIconThemeId>).detail;
      setIconTheme(detail || getActiveIconTheme());
    };
    window.addEventListener('mindforge:icon-theme-changed', onIconTheme);
    return () => window.removeEventListener('mindforge:icon-theme-changed', onIconTheme);
  }, []);

  // Pointer-based drag-to-reorder AND drag-out-to-split state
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

  const registerTabEl = useCallback((fileId: string, node: HTMLDivElement | null) => {
    if (node) tabElMapRef.current.set(fileId, node);
    else tabElMapRef.current.delete(fileId);
  }, []);

  const startTabPointerDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, fileId: string, index: number) => {
      if (e.button !== 0) return;
      if ((e.target as HTMLElement).closest('button')) return;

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
        if (!st || (ev.buttons & 1) === 0) {
          finishDrag();
          return;
        }
        st.lastX = ev.clientX;
        st.lastY = ev.clientY;
        const dx = ev.clientX - st.startX;
        const dy = ev.clientY - st.startY;

        if (!st.active) {
          if (Math.hypot(dx, dy) < 8) return;
          st.active = true;
          setDraggingFileId(st.fileId);
        }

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

        const rail = scrollRailRef.current;
        if (rail) {
          const railRect = rail.getBoundingClientRect();
          if (ev.clientX > railRect.right - 28) rail.scrollLeft += 10;
          else if (ev.clientX < railRect.left + 28) rail.scrollLeft -= 10;
        }

        const currentTabs = tabsRef.current;
        const curIdx = st.index;
        if (dx > 0 && curIdx < currentTabs.length - 1) {
          const nextEl = tabElMapRef.current.get(currentTabs[curIdx + 1].fileId);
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
          const prevEl = tabElMapRef.current.get(currentTabs[curIdx - 1].fileId);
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

  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    kind: 'file' | 'view';
    fileId?: string;
    path?: string;
    index?: number;
  } | null>(null);

  const handleSelectTabSafe = useCallback(
    (fileId: string) => {
      if (justDraggedRef.current) return;
      onSelectTab(fileId);
    },
    [onSelectTab]
  );

  const handleTabContextMenu = useCallback(
    (e: React.MouseEvent, fileId: string, path: string, index: number) => {
      e.preventDefault();
      e.stopPropagation();
      setCtxMenu({
        x: Math.min(e.clientX, window.innerWidth - 210),
        y: Math.min(e.clientY + 4, window.innerHeight - 250),
        kind: 'file',
        fileId,
        path,
        index,
      });
    },
    []
  );

  const viewMeta = useMemo(() => getViewTabMeta(appMode), [appMode]);
  const isOverflowing = canScrollLeft || canScrollRight;

  const updateScrollFlags = useCallback(() => {
    const el = scrollRailRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(maxScroll - el.scrollLeft > 2);
  }, []);

  useEffect(() => {
    const el = scrollRailRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth + 1) return;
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
          style={{ backgroundColor: palette.accent, boxShadow: `0 0 8px ${palette.accent}` }}
        />
        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: ghostColor }} />
        <span className="truncate">{label}</span>
      </div>
    );
  };

  if (!showTabs && !viewMeta && !profileTabOpen && !graphTabOpen) {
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
              for (const id of ids) if (fileMap.has(id)) onSelectTab(id);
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

  const ctxMenuItems: MenuEntry[] = buildTabBarContextMenuItems({
    ctxMenu,
    viewLabel: viewMeta?.label,
    tabCount: tabs.length,
    closedTabsCount,
    onCloseAppMode,
    onCloseTab,
    onCloseOtherTabs,
    onCloseTabsToRight,
    onCloseSavedTabs,
    onCloseAllTabs,
    onSplitTab,
    onCopyPath,
    onReopenClosedTab,
  });

  return (
    <div
      ref={tabBarRootRef}
      className="relative flex h-9 shrink-0 items-center gap-0.5 px-1.5"
      style={{
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
        backgroundColor: fileDropOver ? hexWithAlpha(palette.accent, 0.1) : hexWithAlpha(palette.sidebarBg, 0.38),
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
      {canScrollLeft && (
        <button
          type="button"
          onClick={(e) => scrollByAmount(-1, e.shiftKey)}
          onDoubleClick={() => scrollByAmount(-1, true)}
          data-tooltip="Scroll tabs left"
          data-tooltip-sub="Double-click to jump to start"
          className="z-20 flex h-7 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-[var(--mf-hover)] hover:opacity-100"
          style={{ backgroundColor: hexWithAlpha(palette.bg, 0.78), color: palette.text }}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
      )}

      <div className="relative flex h-full min-w-0 flex-1 items-center overflow-hidden">
        {canScrollLeft && (
          <div aria-hidden="true" className="pointer-events-none absolute top-0 bottom-0 left-0 z-10 w-5" style={{ background: `linear-gradient(to right, ${palette.sidebarBg}, transparent)` }} />
        )}

        <div ref={scrollRailRef} onScroll={updateScrollFlags} className="mf-no-scrollbar flex h-full min-w-0 flex-1 items-center gap-1 overflow-x-auto px-1">
          {(() => {
            const clampedGraphIdx = Math.max(0, Math.min(graphTabIndex ?? tabs.length, tabs.length));
            const graphTabEl = graphTabOpen ? (
              <div
                key="__mindforge_graph_tab__"
                ref={appMode === 'graph' ? viewTabElRef : undefined}
                role="tab"
                aria-selected={appMode === 'graph'}
                data-tab-item="true"
                data-no-drag="true"
                onClick={() => onSelectGraphTab?.()}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  if (e.button === 1) e.preventDefault();
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    e.stopPropagation();
                    onCloseGraphTab?.();
                  }
                }}
                data-tooltip="Project Graph"
                data-tooltip-sub="Click to return to graph · Middle-click or × to close"
                className="group relative flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
                style={{
                  color: appMode === 'graph' ? palette.text : palette.muted,
                  backgroundColor: appMode === 'graph' ? hexWithAlpha(palette.bg, 0.82) : 'transparent',
                  fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
                }}
              >
                <Network
                  className="h-3 w-3 shrink-0"
                  style={{ color: appMode === 'graph' ? palette.accent : palette.muted }}
                />
                <span className="whitespace-nowrap">Project Graph</span>
                <button
                  type="button"
                  aria-label="Close Project Graph"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseGraphTab?.();
                  }}
                  className={`flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded transition-opacity hover:opacity-100 ${
                    appMode === 'graph' ? 'opacity-70' : 'opacity-0 group-hover:opacity-70'
                  }`}
                  style={{ color: appMode === 'graph' ? palette.text : palette.muted }}
                >
                  <X className="h-3 w-3" />
                </button>
                {appMode === 'graph' && (
                  <span
                    aria-hidden="true"
                    className="absolute right-2 bottom-0 left-2 h-[1.5px] rounded-full"
                    style={{ backgroundColor: palette.accent }}
                  />
                )}
              </div>
            ) : null;

            if (!showTabs) return graphTabEl;

            const items: React.ReactNode[] = [];
            tabs.forEach((tab, index) => {
              if (graphTabEl && index === clampedGraphIdx) items.push(graphTabEl);
              const tabFile = fileMap.get(tab.fileId);
              const isDirty =
                tabFile !== undefined &&
                savedBaselines[tab.fileId] !== undefined &&
                savedBaselines[tab.fileId] !== tabFile.content;
              const isBeingDragged = draggingFileId === tab.fileId;
              items.push(
                <React.Fragment key={tab.fileId}>
                  {fileDropOver && dropInsertIdx === index && renderGhostTabPlaceholder(`ghost-${index}`)}
                  <TabBarItem
                    tab={tab}
                    index={index}
                    active={appMode === 'normal' && tab.fileId === activeFileId}
                    isDirty={isDirty}
                    isBeingDragged={isBeingDragged}
                    anyDragging={Boolean(draggingFileId)}
                    dragTranslateX={isBeingDragged ? dragTranslateX : 0}
                    iconTheme={iconTheme}
                    palette={palette}
                    registerEl={registerTabEl}
                    onPointerDown={startTabPointerDrag}
                    onSelect={handleSelectTabSafe}
                    onClose={onCloseTab}
                    onContextMenu={handleTabContextMenu}
                  />
                </React.Fragment>
              );
            });
            if (graphTabEl && clampedGraphIdx >= tabs.length) items.push(graphTabEl);
            return items;
          })()}

          {profileTabOpen && (
            <div
              role="tab"
              aria-selected={appMode === 'stats'}
              data-tab-item="true"
              data-no-drag="true"
              onClick={() => onSelectProfileTab?.()}
              onMouseDown={(e) => {
                e.stopPropagation();
                if (e.button === 1) e.preventDefault();
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  e.stopPropagation();
                  onCloseProfileTab?.();
                }
              }}
              data-tooltip="GitHub Profile & Coding Activity"
              data-tooltip-sub="Click to switch · Middle-click or × to close"
              className="group relative flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
              style={{
                color: appMode === 'stats' ? palette.text : palette.muted,
                backgroundColor: appMode === 'stats' ? hexWithAlpha(palette.bg, 0.82) : 'transparent',
                fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
              }}
            >
              <Github
                className="h-3 w-3 shrink-0"
                style={{ color: appMode === 'stats' ? palette.accent : palette.muted }}
              />
              <span className="whitespace-nowrap">GitHub Profile</span>
              <button
                type="button"
                aria-label="Close GitHub Profile"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseProfileTab?.();
                }}
                className={`flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded transition-opacity hover:opacity-100 ${
                  appMode === 'stats' ? 'opacity-70' : 'opacity-0 group-hover:opacity-70'
                }`}
                style={{ color: appMode === 'stats' ? palette.text : palette.muted }}
              >
                <X className="h-3 w-3" />
              </button>
              {appMode === 'stats' && (
                <span
                  aria-hidden="true"
                  className="absolute right-2 bottom-0 left-2 h-[1.5px] rounded-full"
                  style={{ backgroundColor: palette.accent }}
                />
              )}
            </div>
          )}

          {viewMeta && !(appMode === 'stats' && profileTabOpen) && !(appMode === 'graph' && graphTabOpen) && (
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
                setCtxMenu({ x: Math.min(e.clientX, window.innerWidth - 190), y: Math.min(e.clientY + 4, window.innerHeight - 120), kind: 'view' });
              }}
              data-tooltip={viewMeta.subtitle}
              data-tooltip-sub="Click × or press Esc / Ctrl+W to close"
              className="relative flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-[11.5px] font-medium transition-colors"
              style={{ color: palette.text, backgroundColor: hexWithAlpha(palette.bg, 0.82), fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif" }}
            >
              <span className="shrink-0" style={{ color: palette.accent }}>{viewMeta.icon}</span>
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
              <span aria-hidden="true" className="absolute right-2 bottom-0 left-2 h-[1.5px] rounded-full" style={{ backgroundColor: palette.accent }} />
            </div>
          )}

          {fileDropOver && (dropInsertIdx === null || dropInsertIdx >= tabs.length) && renderGhostTabPlaceholder('ghost-end')}
          <div data-tauri-drag-region className="h-full min-w-[28px] flex-1" />
        </div>

        {canScrollRight && (
          <div aria-hidden="true" className="pointer-events-none absolute top-0 right-0 bottom-0 z-10 w-5" style={{ background: `linear-gradient(to left, ${palette.sidebarBg}, transparent)` }} />
        )}
      </div>

      {canScrollRight && (
        <button
          type="button"
          onClick={(e) => scrollByAmount(1, e.shiftKey)}
          onDoubleClick={() => scrollByAmount(1, true)}
          data-tooltip="Scroll tabs right"
          data-tooltip-sub="Double-click to jump to end"
          className="z-20 flex h-7 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-[var(--mf-hover)] hover:opacity-100"
          style={{ backgroundColor: hexWithAlpha(palette.bg, 0.78), color: palette.text }}
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      )}

      <div className="flex shrink-0 items-center gap-0.5 pl-0.5">
        {onToggleSplit && activeFileId && appMode === 'normal' && (
          <button
            type="button"
            onClick={onToggleSplit}
            data-tooltip={splitOpen ? 'Close split editor' : 'Split editor right'}
            data-shortcut-action="splitEditor"
            data-shortcut="Ctrl+\"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors"
            style={{ backgroundColor: splitOpen ? hexWithAlpha(palette.accent, 0.16) : 'transparent', color: splitOpen ? palette.accent : palette.muted, opacity: splitOpen ? 1 : 0.65 }}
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
        <TabBarSwitcher
          tabs={tabs}
          fileMap={fileMap}
          activeFileId={activeFileId}
          appMode={appMode}
          viewMeta={viewMeta}
          savedBaselines={savedBaselines}
          closedTabsCount={closedTabsCount}
          isOverflowing={isOverflowing}
          iconTheme={iconTheme}
          palette={palette}
          onSelectTab={onSelectTab}
          onCloseTab={onCloseTab}
          onCloseAllTabs={onCloseAllTabs}
          onReopenClosedTab={onReopenClosedTab}
          onCloseAppMode={onCloseAppMode}
        />
      </div>

      <MenuContainer open={Boolean(ctxMenu)} point={ctxMenu ? { x: ctxMenu.x, y: ctxMenu.y } : null} palette={palette} width={216} onClose={() => setCtxMenu(null)} items={ctxMenuItems} />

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
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: splitDragGhost.color }} />
            <span className="max-w-[180px] truncate">{splitDragGhost.label}</span>
          </div>,
          document.body
        )}
    </div>
  );
});
EditorTabBar.displayName = 'EditorTabBar';
