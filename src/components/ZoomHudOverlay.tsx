/**
 * @file src/components/ZoomHudOverlay.tsx
 * @description Transparent, pointer-events-none on-screen HUD that briefly displays
 * the current editor zoom percentage (e.g. "120%") whenever the user zooms in, out,
 * or resets zoom, then fades away smoothly.
 * @calledBy src/appContainer/AppModalsLayer.tsx
 */
import React, { useEffect, useRef, useState } from 'react';
import { ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';

interface ZoomHudOverlayProps {
  zoomLevel: number;
  palette: ThemePalette;
}

export const ZoomHudOverlay: React.FC<ZoomHudOverlayProps> = ({ zoomLevel, palette }) => {
  const prevZoomRef = useRef<number>(zoomLevel);
  const timerRef = useRef<number | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (prevZoomRef.current === zoomLevel) return;
    prevZoomRef.current = zoomLevel;
    setVisible(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setVisible(false);
    }, 950);
  }, [zoomLevel]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const pct = Math.round((zoomLevel || 1) * 100);

  return (
    <div
      aria-live="polite"
      aria-hidden={!visible}
      className="pointer-events-none fixed inset-0 z-[960] flex items-center justify-center select-none transition-opacity duration-300"
      style={{ opacity: visible ? 1 : 0 }}
    >
      <div
        className="rounded-2xl px-6 py-3 font-mono text-3xl font-semibold tracking-tight tabular-nums backdrop-blur-md"
        style={{
          backgroundColor: hexWithAlpha(palette.bg, palette.isLight ? 0.42 : 0.36),
          color: hexWithAlpha(palette.text, 0.82),
          textShadow: palette.isLight
            ? '0 2px 12px rgba(15, 23, 42, 0.14)'
            : '0 2px 16px rgba(0, 0, 0, 0.55)',
        }}
      >
        {pct}%
      </div>
    </div>
  );
};
