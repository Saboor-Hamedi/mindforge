/**
 * @file src/features/screenloader/ScreenLoader.tsx
 * @description Single canonical pulse loader used everywhere across MindForge IDE:
 * app boot (`index.html`), ScreenLoader (Settings, Extensions, Graphs, Docs, Tabs),
 * and inline loading states (`PulseLoader`).
 * Supports Alt+Click window dragging and double-click maximize/restore in desktop mode.
 */
import React from 'react';
import { ThemePalette } from '../../types';
import { isTauriRuntime, tauriStartDragging, tauriToggleMaximizeWindow } from '../../utils/tauriBridge';
import {
  getScreenLoaderVars,
  SCREEN_LOADER_DOT_COUNT,
  SCREEN_LOADER_DOT_DELAY_MS,
} from './utils/screenloader';
import './screenloader.css';

export interface PulseLoaderProps {
  palette?: ThemePalette;
  size?: 'sm' | 'md';
  className?: string;
}

const DOT_INDICES = Array.from({ length: SCREEN_LOADER_DOT_COUNT }, (_, i) => i);

/** Canonical 3-dot calm pulse indicator for inline panels, cards, tabs, and views. */
export const PulseLoader: React.FC<PulseLoaderProps> = React.memo(
  ({ palette, size = 'md', className = '' }) => (
    <span
      className={`mf-pulse ${size === 'sm' ? 'mf-pulse--sm' : ''} ${className}`}
      style={palette ? getScreenLoaderVars(palette) : undefined}
      role="status"
      aria-live="polite"
      aria-label="Loading"
    >
      {DOT_INDICES.map((i) => (
        <span
          key={i}
          className="mf-pulse__dot"
          aria-hidden="true"
          style={i > 0 ? { animationDelay: `${i * SCREEN_LOADER_DOT_DELAY_MS}ms` } : undefined}
        />
      ))}
    </span>
  )
);

PulseLoader.displayName = 'PulseLoader';

export interface ScreenLoaderProps {
  palette: ThemePalette;
  className?: string;
}

/** Full-pane centered pulse loader used by Settings, Extensions, Graphs, Docs, and lazy tabs. */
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
      <PulseLoader palette={palette} />
    </div>
  )
);

ScreenLoader.displayName = 'ScreenLoader';
