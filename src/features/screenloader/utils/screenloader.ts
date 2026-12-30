/**
 * @file src/features/screenloader/utils/screenloader.ts
 * @description Shared configuration and theme-aware style helpers for the canonical ScreenLoader.
 */
import type React from 'react';
import { ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';

export const SCREEN_LOADER_ICON = '/icon.png';
export const SCREEN_LOADER_DOT_COUNT = 3;
export const SCREEN_LOADER_DOT_DELAY_MS = 200;

export function getScreenLoaderVars(palette: ThemePalette): React.CSSProperties {
  return {
    '--mf-loader-bg': palette.bg,
    '--mf-loader-dot': hexWithAlpha(palette.muted, 0.62),
    '--mf-loader-opacity': palette.isLight ? '0.16' : '0.2',
    '--mf-loader-opacity-hi': palette.isLight ? '0.22' : '0.26',
  } as React.CSSProperties;
}
