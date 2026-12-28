/**
 * @file src/appContainer/editorPane/useEditorPaneDragDrop.ts
 * @description Manages pointer-based tab-to-split drags (reliable inside Tauri v2),
 * Explorer HTML5 file drops into 5 split zones, and split divider resizing for `AppEditorPane`.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { FileWithPath } from '../../types';
import {
  getActiveMindforgeDrag,
  MINDFORGE_DRAG_MIME,
  setActiveMindforgeDrag,
  SPLIT_DRAG_EVENT,
  SplitDragEventDetail,
} from '../../utils/dragBus';
import { computeDropZone, DropZone, SplitLayout } from './editorPaneTypes';

interface UseEditorPaneDragDropArgs {
  paneRootRef: React.MutableRefObject<HTMLDivElement | null>;
  splitContainerRef: React.RefObject<HTMLDivElement | null>;
  files: FileWithPath[];
  activeFile: FileWithPath | null;
  splitFile: FileWithPath | null;
  isVerticalSplit: boolean;
  isReversedSplit: boolean;
  setSplitLayout: React.Dispatch<React.SetStateAction<SplitLayout>>;
  setLocalRatio: React.Dispatch<React.SetStateAction<number>>;
  setResizingSplit: React.Dispatch<React.SetStateAction<boolean>>;
  setFocusedExtraId: (id: string | null) => void;
  setActivePane: (pane: 'primary' | 'split') => void;
  openFileById: (fileId: string) => void;
  openInSplitPane: (fileId: string) => void;
  addExtraSplitInstance: (fileId: string) => void;
  showToast: (msg: string) => void;
}

export function useEditorPaneDragDrop({
  paneRootRef,
  splitContainerRef,
  files,
  activeFile,
  splitFile,
  isVerticalSplit,
  isReversedSplit,
  setSplitLayout,
  setLocalRatio,
  setResizingSplit,
  setFocusedExtraId,
  setActivePane,
  openFileById,
  openInSplitPane,
  addExtraSplitInstance,
  showToast,
}: UseEditorPaneDragDropArgs) {
  const [dropZone, setDropZone] = useState<DropZone | null>(null);
  const [dropLabel, setDropLabel] = useState('');

  // Clear stale drag preview if the drag ends or drops outside the editor pane
  useEffect(() => {
    if (!dropZone) return;
    const clear = () => {
      setDropZone(null);
      setDropLabel('');
    };
    window.addEventListener('dragend', clear);
    window.addEventListener('drop', clear);
    return () => {
      window.removeEventListener('dragend', clear);
      window.removeEventListener('drop', clear);
    };
  }, [dropZone]);

  /** Pointer-driven divider resizing supporting both horizontal and vertical splits. */
  const handleSplitPointerResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const container = splitContainerRef.current;
      if (!container) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = container.getBoundingClientRect();
      setResizingSplit(true);
      document.body.style.cursor = isVerticalSplit ? 'row-resize' : 'col-resize';
      document.body.style.userSelect = 'none';

      const onMove = (ev: PointerEvent) => {
        let ratio = isVerticalSplit
          ? (ev.clientY - rect.top) / Math.max(1, rect.height)
          : (ev.clientX - rect.left) / Math.max(1, rect.width);
        if (isReversedSplit) ratio = 1 - ratio;
        setLocalRatio(Math.max(0.2, Math.min(0.8, ratio)));
      };

      const onUp = () => {
        setResizingSplit(false);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [splitContainerRef, isVerticalSplit, isReversedSplit, setLocalRatio, setResizingSplit]
  );

  /** Applies dropped file IDs into a tab or the requested compass split direction. */
  const applyDroppedFiles = useCallback(
    (ids: string[], zone: DropZone) => {
      const validIds = ids.filter((id) => files.some((f) => f.id === id));
      if (validIds.length === 0) {
        showToast('Drag a file (not a folder) to open or split');
        return;
      }
      if (!activeFile || zone === 'center') {
        for (const id of validIds) openFileById(id);
        setActivePane('primary');
        return;
      }
      const nextLayout: SplitLayout =
        zone === 'right'
          ? 'row'
          : zone === 'left'
            ? 'row-reverse'
            : zone === 'bottom'
              ? 'column'
              : 'column-reverse';
      setSplitLayout(nextLayout);
      if (splitFile) {
        addExtraSplitInstance(validIds[0]);
      } else {
        setLocalRatio(0.5);
        setFocusedExtraId(null);
        openInSplitPane(validIds[0]);
      }
      if (validIds.length > 1) {
        for (const id of validIds.slice(1)) openFileById(id);
      }
    },
    [
      files,
      activeFile,
      splitFile,
      openFileById,
      setActivePane,
      setSplitLayout,
      setLocalRatio,
      setFocusedExtraId,
      openInSplitPane,
      addExtraSplitInstance,
      showToast,
    ]
  );

  // Pointer-based tab-to-split drag channel from EditorTabBar
  useEffect(() => {
    const onSplitDrag = (ev: Event) => {
      const detail = (ev as CustomEvent<SplitDragEventDetail>).detail;
      if (!detail) return;
      if (detail.phase === 'cancel') {
        setDropZone(null);
        setDropLabel('');
        return;
      }
      const hostEl = paneRootRef.current ?? splitContainerRef.current;
      if (!hostEl) {
        setDropZone(null);
        return;
      }
      const rect = hostEl.getBoundingClientRect();
      const inside =
        detail.clientX >= rect.left &&
        detail.clientX <= rect.right &&
        detail.clientY >= rect.top &&
        detail.clientY <= rect.bottom;
      if (!inside) {
        setDropZone(null);
        return;
      }
      const relX = Math.max(0, Math.min(1, (detail.clientX - rect.left) / Math.max(1, rect.width)));
      const relY = Math.max(0, Math.min(1, (detail.clientY - rect.top) / Math.max(1, rect.height)));
      const zone = computeDropZone(relX, relY);

      if (detail.phase === 'move') {
        setDropZone(zone);
        setDropLabel(detail.label);
      } else if (detail.phase === 'drop') {
        setDropZone(null);
        setDropLabel('');
        applyDroppedFiles(detail.fileIds, zone);
      }
    };
    window.addEventListener(SPLIT_DRAG_EVENT, onSplitDrag);
    return () => window.removeEventListener(SPLIT_DRAG_EVENT, onSplitDrag);
  }, [applyDroppedFiles, paneRootRef, splitContainerRef]);

  const isMindforgeDrag = (dt: DataTransfer): boolean =>
    Array.from(dt.types).includes(MINDFORGE_DRAG_MIME) || Boolean(getActiveMindforgeDrag());

  const handlePaneDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isMindforgeDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    const nextZone = computeDropZone(relX, relY);
    if (nextZone !== dropZone) setDropZone(nextZone);
    const active = getActiveMindforgeDrag();
    if (active && active.label !== dropLabel) setDropLabel(active.label);
  };

  const handlePaneDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDropZone(null);
    setDropLabel('');
  };

  const handlePaneDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isMindforgeDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    const zone = dropZone ?? 'center';
    const fallbackIds = getActiveMindforgeDrag()?.fileIds ?? [];
    setDropZone(null);
    setDropLabel('');
    setActiveMindforgeDrag(null);
    try {
      const raw = e.dataTransfer.getData(MINDFORGE_DRAG_MIME);
      const ids = raw ? (JSON.parse(raw) as string[]) : fallbackIds;
      if (!Array.isArray(ids)) return;
      applyDroppedFiles(ids, zone);
    } catch {
      // ignore malformed drop payload
    }
  };

  return {
    dropZone,
    dropLabel,
    handleSplitPointerResize,
    handlePaneDragOver,
    handlePaneDragLeave,
    handlePaneDrop,
  };
}
