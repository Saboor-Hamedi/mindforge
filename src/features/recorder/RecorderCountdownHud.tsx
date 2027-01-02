/**
 * @file src/features/recorder/RecorderCountdownHud.tsx
 * @description Crisp, studio-grade top-center countdown & "GO" cue overlay.
 * - Shows a clear 3 → 2 → 1 circular progress ring with mic status and Esc hint.
 * - Shows a brief "Starting…" cue while native capture finishes priming.
 * - Flashes an unmistakable emerald "GO" badge the exact moment recording is live so
 *   you know immediately when to start speaking (never clipped or missing your first word).
 */
import React, { useEffect, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { getRecorderSnapshot, RecorderSnapshot, subscribeRecorder } from './recorderStore';

export interface RecorderCountdownHudProps {
  palette: ThemePalette;
}

const RING_SIZE = 104;
const RING_STROKE = 5;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export const RecorderCountdownHud: React.FC<RecorderCountdownHudProps> = React.memo(
  ({ palette }) => {
    const [hud, setHud] = useState<{
      countdown: number | null;
      starting: boolean;
      showGo: boolean;
      recording: boolean;
      includeMic: boolean;
      notice: string | null;
    }>(() => {
      const s = getRecorderSnapshot();
      return {
        countdown: s.countdown,
        starting: s.starting,
        showGo: s.showGo,
        recording: s.recording,
        includeMic: s.includeMic,
        notice: s.notice,
      };
    });

    useEffect(() => {
      const sync = (s: RecorderSnapshot) => {
        setHud((prev) => {
          if (
            prev.countdown === s.countdown &&
            prev.starting === s.starting &&
            prev.showGo === s.showGo &&
            prev.recording === s.recording &&
            prev.includeMic === s.includeMic &&
            prev.notice === s.notice
          ) {
            return prev;
          }
          return {
            countdown: s.countdown,
            starting: s.starting,
            showGo: s.showGo,
            recording: s.recording,
            includeMic: s.includeMic,
            notice: s.notice,
          };
        });
      };
      return subscribeRecorder(sync);
    }, []);

    const isVisible = hud.countdown !== null || hud.showGo || (hud.starting && !hud.recording);
    if (!isVisible) return null;

    const isGo = hud.showGo;
    const isPreparing = !isGo && hud.countdown === null && hud.starting;
    const accentColor = isGo ? '#10B981' : isPreparing ? palette.accent : '#E11D48';
    const goTextColor = palette.isLight ? '#047857' : '#34D399';

    // Ring fills proportionally across the 3-2-1 countdown (full on GO).
    const progressFraction = isGo
      ? 1
      : isPreparing
        ? 0.2
        : Math.max(0, Math.min(1, (hud.countdown ?? 0) / 3));
    const dashOffset = RING_CIRCUMFERENCE * (1 - progressFraction);

    const cardBg = palette.isLight
      ? hexWithAlpha('#FFFFFF', 0.94)
      : hexWithAlpha(palette.sidebarBg, 0.94);

    const subText = isGo
      ? 'Recording now'
      : isPreparing
        ? hud.notice || 'Preparing…'
        : 'Get ready';

    return (
      <div
        aria-live="assertive"
        className="pointer-events-none fixed top-14 left-1/2 z-[965] -translate-x-1/2 select-none"
      >
        <div
          className="flex flex-col items-center gap-3 rounded-2xl px-7 py-5 backdrop-blur-md transition-opacity duration-150 motion-reduce:transition-none"
          style={{
            backgroundColor: cardBg,
            border: `1px solid ${hexWithAlpha(isGo ? '#10B981' : palette.border, isGo ? 0.55 : 0.72)}`,
            boxShadow: palette.isLight
              ? '0 20px 44px -16px rgba(15, 23, 42, 0.24)'
              : '0 24px 52px -16px rgba(0, 0, 0, 0.62)',
            color: palette.text,
          }}
        >
          {/* Circular ring + crisp numeral / GO cue */}
          <div className="relative flex items-center justify-center" style={{ width: RING_SIZE, height: RING_SIZE }}>
            <svg
              width={RING_SIZE}
              height={RING_SIZE}
              viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
              className="-rotate-90"
              aria-hidden="true"
            >
              <circle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RING_RADIUS}
                fill="none"
                stroke={hexWithAlpha(palette.text, palette.isLight ? 0.1 : 0.12)}
                strokeWidth={RING_STROKE}
              />
              <circle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RING_RADIUS}
                fill="none"
                stroke={accentColor}
                strokeWidth={RING_STROKE}
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={dashOffset}
                className="transition-[stroke-dashoffset,stroke] duration-300 ease-out motion-reduce:transition-none"
              />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center">
              {isGo ? (
                <span
                  className="font-sans text-[34px] leading-none font-bold tracking-tight"
                  style={{ color: goTextColor }}
                >
                  GO
                </span>
              ) : isPreparing ? (
                <span
                  className="h-3.5 w-3.5 rounded-full motion-safe:animate-ping"
                  style={{ backgroundColor: accentColor }}
                />
              ) : (
                <span
                  className="font-mono text-[52px] leading-none font-semibold tracking-tight tabular-nums"
                  style={{ color: palette.text }}
                >
                  {hud.countdown}
                </span>
              )}
            </div>
          </div>

          {/* Crisp status caption */}
          <div className="flex flex-col items-center gap-1">
            <span
              className="text-[14px] leading-tight font-semibold tracking-tight"
              style={{ color: isGo ? goTextColor : palette.text }}
            >
              {subText}
            </span>
            <div
              className="flex items-center gap-1.5 text-[11px] leading-none font-medium"
              style={{ color: palette.muted }}
            >
              {hud.includeMic ? (
                <>
                  <Mic className="h-3 w-3 shrink-0" style={{ color: goTextColor }} />
                  <span>Mic on</span>
                </>
              ) : (
                <>
                  <MicOff className="h-3 w-3 shrink-0" />
                  <span>Mic muted</span>
                </>
              )}
              {hud.countdown !== null && (
                <>
                  <span aria-hidden="true" style={{ opacity: 0.45 }}>
                    ·
                  </span>
                  <span>Esc to cancel</span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }
);

RecorderCountdownHud.displayName = 'RecorderCountdownHud';
