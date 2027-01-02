/**
 * @file src/features/screenloader/utils/screenloader.ts
 * @description Shared configuration and theme-aware style helpers for the canonical MindForge
 * PulseLoader & ScreenLoader (synced 1:1 with the boot pulse in `index.html`).
 */
import type React from 'react';
import { ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';

export const SCREEN_LOADER_DOT_COUNT = 3;
export const SCREEN_LOADER_DOT_DELAY_MS = 200;

export function getScreenLoaderVars(palette: ThemePalette): React.CSSProperties {
  return {
    '--mf-loader-bg': palette.bg,
    '--mf-loader-dot': palette.text,
    '--mf-loader-accent': hexWithAlpha(palette.accent, palette.isLight ? 0.65 : 0.78),
  } as React.CSSProperties;
}
