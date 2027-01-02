/**
 * @file src/features/screenloader/ScreenLoader.tsx
 * @description Classic, understated, glow-free global hairline spinner used across MindForge IDE.
 * Supports Alt+Click window dragging and double-click maximize/restore in desktop mode.
 */
import React from 'react';
import { ThemePalette } from '../../types';
import { isTauriRuntime, tauriStartDragging, tauriToggleMaximizeWindow } from '../../utils/tauriBridge';
import { getScreenLoaderVars } from './utils/screenloader';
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
      <span className="mf-screenloader__spinner" aria-hidden="true" />
    </div>
  )
);

ScreenLoader.displayName = 'ScreenLoader';
