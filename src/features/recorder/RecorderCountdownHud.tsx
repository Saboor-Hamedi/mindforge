/**
 * @file src/features/recorder/RecorderCountdownHud.tsx
 * @description Transparent, pointer-events-none round top-center 3-2-1 countdown HUD
 * modeled directly after `ZoomHudOverlay` — crisp, calm, and never captured in the video
 * because recording begins the moment the countdown completes.
 */
import React, { useEffect, useState } from 'react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { getRecorderSnapshot, subscribeRecorder } from './recorderStore';

export interface RecorderCountdownHudProps {
  palette: ThemePalette;
}

export const RecorderCountdownHud: React.FC<RecorderCountdownHudProps> = React.memo(
  ({ palette }) => {
    const [countdown, setCountdown] = useState<number | null>(
      () => getRecorderSnapshot().countdown
    );

    useEffect(() => {
      return subscribeRecorder((snap) => setCountdown(snap.countdown));
    }, []);

    if (countdown === null) return null;

    return (
      <div
        aria-live="assertive"
        className="pointer-events-none fixed top-14 left-1/2 z-[965] -translate-x-1/2 select-none"
      >
        <div
          className="flex h-24 w-24 items-center justify-center rounded-full backdrop-blur-md transition-transform duration-200"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, palette.isLight ? 0.34 : 0.28),
            border: `1.5px solid ${hexWithAlpha(palette.text, palette.isLight ? 0.16 : 0.18)}`,
            boxShadow: palette.isLight
              ? '0 8px 30px rgba(15, 23, 42, 0.12)'
              : '0 10px 36px rgba(0, 0, 0, 0.38)',
          }}
        >
          <span
            className="font-mono text-6xl leading-none font-light tracking-tight tabular-nums"
            style={{
              color: hexWithAlpha(palette.text, palette.isLight ? 0.72 : 0.78),
              textShadow: palette.isLight
                ? '0 2px 18px rgba(15, 23, 42, 0.08)'
                : '0 2px 24px rgba(0, 0, 0, 0.35)',
            }}
          >
            {countdown}
          </span>
        </div>
      </div>
    );
  }
);

RecorderCountdownHud.displayName = 'RecorderCountdownHud';
