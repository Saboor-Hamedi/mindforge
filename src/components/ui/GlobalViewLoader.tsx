/**
 * @file src/components/ui/GlobalViewLoader.tsx
 * @description Thin wrapper delegating to the canonical `ScreenLoader` feature module.
 */
import React from 'react';
import { ThemePalette } from '../../types';
import { ScreenLoader } from '../../features/screenloader';

interface GlobalViewLoaderProps {
  palette: ThemePalette;
}

export const GlobalViewLoader: React.FC<GlobalViewLoaderProps> = React.memo(
  ({ palette }) => <ScreenLoader palette={palette} />
);

GlobalViewLoader.displayName = 'GlobalViewLoader';
