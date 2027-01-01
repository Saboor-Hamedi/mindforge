/**
 * @file src/features/editor/useTabBarPointerDrag.ts
 * @description Pointer-based drag-to-reorder and drag-out-to-split hook for EditorTabBar.
 * Supports smooth reordering of both file tabs and unified view tabs (Project Graph, GitHub Profile, Schema Graph),
 * while restricting drag-out-to-split to file tabs.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { OpenTab } from '../../types';
import { getLanguageBadge, inferLanguageFromName } from '../../utils/workspace';
import { emitSplitDrag } from '../../utils/dragBus';
import { isViewTab } from '../../utils/viewTabs';

export interface SplitDragGhostState {
  fileId: string;
  label: string;
  color: string;
  x: number;
  y: number;
}

interface UseTabBarPointerDragArgs {
  tabs: OpenTab[];
  tabBarRootRef: React.RefObject<HTMLDivElement | null>;
  scrollRailRef: React.RefObject<HTMLDivElement | null>;
  tabElMapRef: React.MutableRefObject<Map<string, HTMLDivElement>>;
  onReorderTabs: (fromIndex: number, toIndex: number) => void;
}

export function useTabBarPointerDrag({
  tabs,
  tabBarRootRef,
  scrollRailRef,
  tabElMapRef,
  onReorderTabs,
}: UseTabBarPointerDragArgs) {
  const [draggingFileId, setDraggingFileId] = useState<string | null>(null);
  const [dragTranslateX, setDragTranslateX] = useState<number>(0);
  const [splitDragGhost, setSplitDragGhost] = useState<SplitDragGhostState | null>(null);

  const dragStateRef = useRef<{
    fileId: string;
    label: string;
    color: string;
    isView: boolean;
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
      if ((e.target as HTMLElement).closest('button')) return;

      dragCleanupRef.current?.();

      const tabMeta = tabsRef.current[index];
      const tabLabel = tabMeta?.title ?? 'file';
      const isView = tabMeta ? isViewTab(tabMeta) : isViewTab({ fileId });
      const tabColor = isView ? '#60a5fa' : getLanguageBadge(inferLanguageFromName(tabLabel)).color;

      dragStateRef.current = {
        fileId,
        label: tabLabel,
        color: tabColor,
        isView,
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
        if (st && wasSplit && !st.isView) {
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
        const outsideBarVertically =
          !st.isView &&
          (barRect
            ? ev.clientY > barRect.bottom + 6 || ev.clientY < barRect.top - 14
            : Math.abs(dy) > 28);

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
    [onReorderTabs, scrollRailRef, tabBarRootRef, tabElMapRef]
  );

  return {
    draggingFileId,
    dragTranslateX,
    splitDragGhost,
    justDraggedRef,
    startTabPointerDrag,
  };
}
