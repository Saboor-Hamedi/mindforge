/**
 * @file src/features/screenloader/utils/screenloader.ts
 * @description Shared configuration and theme-aware style helpers for the canonical ScreenLoader.
 */
import type React from 'react';
import { ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';

export const SCREEN_LOADER_DOT_COUNT = 3;
export const SCREEN_LOADER_DOT_DELAY_MS = 160;

export function getScreenLoaderVars(palette: ThemePalette): React.CSSProperties {
  return {
    '--mf-loader-bg': palette.bg,
    '--mf-loader-dot': hexWithAlpha(palette.text, palette.isLight ? 0.55 : 0.7),
    '--mf-loader-accent': hexWithAlpha(palette.accent, palette.isLight ? 0.55 : 0.65),
    '--mf-loader-ring': hexWithAlpha(palette.accent, palette.isLight ? 0.22 : 0.28),
    '--mf-loader-ring-soft': hexWithAlpha(palette.text, palette.isLight ? 0.08 : 0.1),
  } as React.CSSProperties;
}
