/**
 * @file src/features/screenloader/ScreenLoader.tsx
 * @description Canonical, text-free, glow-free watermark pulse loader used across the entire IDE.
 * Supports Alt+Click window dragging and double-click maximize/restore in desktop mode.
 */
import React from 'react';
import { ThemePalette } from '../../types';
import { isTauriRuntime, tauriStartDragging, tauriToggleMaximizeWindow } from '../../utils/tauriBridge';
import {
  getScreenLoaderVars,
  SCREEN_LOADER_DOT_COUNT,
  SCREEN_LOADER_DOT_DELAY_MS,
  SCREEN_LOADER_ICON,
} from './utils/screenloader';
import './screenloader.css';

export interface ScreenLoaderProps {
  palette: ThemePalette;
  className?: string;
}

export const ScreenLoader: React.FC<ScreenLoaderProps> = React.memo(
  ({ palette, className = '' }) => (
    <div
      className={`mf-screenloader ${className}`}
      style={getScreenLoaderVars(palette)}
      role="status"
      aria-live="polite"
      aria-label="Loading"
      onMouseDown={(e) => {
        if (e.altKey && e.button === 0 && isTauriRuntime()) {
          e.preventDefault();
          e.stopPropagation();
          void tauriStartDragging();
        }
      }}
      onDoubleClick={(e) => {
        e.preventDefault();
        if (isTauriRuntime()) {
          void tauriToggleMaximizeWindow();
        } else if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {});
        } else {
          void document.documentElement.requestFullscreen?.().catch(() => {});
        }
      }}
    >
      <img
        src={SCREEN_LOADER_ICON}
        alt=""
        draggable={false}
        className="mf-screenloader__mark"
      />
      <div className="mf-screenloader__dots" aria-hidden="true">
        {Array.from({ length: SCREEN_LOADER_DOT_COUNT }).map((_, i) => (
          <span
            key={i}
            className="mf-screenloader__dot"
            style={{ animationDelay: `${i * SCREEN_LOADER_DOT_DELAY_MS}ms` }}
          />
        ))}
      </div>
    </div>
  )
);

ScreenLoader.displayName = 'ScreenLoader';
