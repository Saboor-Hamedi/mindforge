/**
 * useTerminalResizeHandlers.ts
 * -----------------------------------------------------------------------------
 * Pointer-drag resize handlers for the three interactive splitters inside the
 * Terminal panel:
 * 1. Bottom drawer height (`startHeightResize`)
 * 2. Sessions sidebar width (`startSessionsResize`)
 * 3. Side-by-side split pane ratio (`startSplitResize`)
 *
 * Isolating pointer-event lifecycle here prevents accidental listener leaks and
 * keeps `InteractiveTerminal.tsx` focused on session orchestration.
 */

import React, { useCallback, useState } from 'react';

interface UseTerminalResizeParams {
  panelHeight: number;
  isMaximized: boolean;
  sessionsWidth: number;
  splitContainerRef: React.RefObject<HTMLDivElement | null>;
  setPanelHeight: React.Dispatch<React.SetStateAction<number>>;
  setIsMaximized: React.Dispatch<React.SetStateAction<boolean>>;
  setSessionsWidth: React.Dispatch<React.SetStateAction<number>>;
  setSplitRatio: React.Dispatch<React.SetStateAction<number>>;
}

export function useTerminalResizeHandlers({
  panelHeight,
  isMaximized,
  sessionsWidth,
  splitContainerRef,
  setPanelHeight,
  setIsMaximized,
  setSessionsWidth,
  setSplitRatio,
}: UseTerminalResizeParams) {
  const [isResizingHeight, setIsResizingHeight] = useState(false);
  const [isResizingSessions, setIsResizingSessions] = useState(false);
  const [isResizingSplit, setIsResizingSplit] = useState(false);

  const startHeightResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startY = e.clientY;
      const startHeight = isMaximized ? Math.round(window.innerHeight * 0.62) : panelHeight;
      setIsMaximized(false);
      setIsResizingHeight(true);

      const onMove = (ev: PointerEvent) => {
        const maxH = Math.max(260, Math.round(window.innerHeight * 0.78));
        setPanelHeight(Math.max(140, Math.min(maxH, startHeight + (startY - ev.clientY))));
      };
      const onUp = () => {
        setIsResizingHeight(false);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [isMaximized, panelHeight, setIsMaximized, setPanelHeight]
  );

  const startSessionsResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = sessionsWidth;
      setIsResizingSessions(true);

      const onMove = (ev: PointerEvent) => {
        setSessionsWidth(Math.max(118, Math.min(340, startW + (ev.clientX - startX))));
      };
      const onUp = () => {
        setIsResizingSessions(false);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [sessionsWidth, setSessionsWidth]
  );

  const startSplitResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;

      setIsResizingSplit(true);
      const onMove = (ev: PointerEvent) => {
        const nextRatio = (ev.clientX - rect.left) / rect.width;
        setSplitRatio(Math.max(0.2, Math.min(0.8, nextRatio)));
      };
      const onUp = () => {
        setIsResizingSplit(false);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [splitContainerRef, setSplitRatio]
  );

  return {
    isResizingHeight,
    isResizingSessions,
    isResizingSplit,
    startHeightResize,
    startSessionsResize,
    startSplitResize,
  };
}
