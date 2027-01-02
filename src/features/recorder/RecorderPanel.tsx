/**
 * @file src/features/recorder/RecorderPanel.tsx
 * @description Fixed-width, non-resizing floating recorder bar subscribed to `recorderStore`.
 * - Locked geometry: never expands, shrinks, or wraps between idle, countdown, recording,
 *   paused, or saving states.
 * - Calm hairline border (never flashes a loud red frame).
 * - Live microphone mute/unmute toggle works before AND during recording.
 * - Sleek 2px bottom-border save progress bar.
 */
import React, { useEffect, useState } from 'react';
import {
  Check,
  FolderOpen,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  ShieldCheck,
  Square,
  Video,
  X,
} from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { clampVolumePercent, formatRecorderTime } from './recorderEngine';
import {
  cancelCountdown,
  getRecorderSnapshot,
  openLastSavedFolder,
  refreshAudioDevices,
  startGlobalRecording,
  stopGlobalRecording,
  subscribeRecorder,
  toggleMicGlobal,
  togglePauseGlobalRecording,
  updateRecorderPrefs,
} from './recorderStore';

export interface RecorderPanelProps {
  palette: ThemePalette;
  onClose?: () => void;
}

export const RecorderPanel: React.FC<RecorderPanelProps> = React.memo(({ palette, onClose }) => {
  const [snap, setSnap] = useState(getRecorderSnapshot);

  useEffect(() => {
    const unsub = subscribeRecorder(setSnap);
    void refreshAudioDevices();
    return unsub;
  }, []);

  const {
    includeMic,
    noiseRemoval,
    volumePct,
    audioDevices,
    selectedAudioDevice,
    countdown,
    recording,
    paused,
    elapsedSec,
    savePhase,
    saveProgress,
    notice,
  } = snap;
  const isCountingDown = countdown !== null;
  const isBusySaving = savePhase === 'finalizing' || savePhase === 'saving';
  const showProgressBorder = savePhase !== 'idle';
  const progressColor =
    savePhase === 'saved'
      ? '#22C55E'
      : savePhase === 'error'
        ? '#EF4444'
        : palette.accent;

  return (
    <div
      data-recorder-panel="true"
      className="relative flex h-9 w-[360px] max-w-[92vw] flex-nowrap items-center justify-between gap-2 overflow-hidden rounded-lg px-2 font-sans text-[11px] select-none"
      style={{
        backgroundColor: palette.sidebarBg,
        border: `1px solid ${hexWithAlpha(palette.border, 0.48)}`,
        boxShadow: `0 6px 18px -6px ${hexWithAlpha('#000000', palette.isLight ? 0.16 : 0.44)}`,
        color: palette.text,
      }}
    >
      {/* Left fixed controls — never resize when state changes */}
      <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1">
        <button
          type="button"
          disabled={isBusySaving}
          onClick={() => void toggleMicGlobal()}
          data-tooltip={includeMic ? 'Mute microphone' : 'Unmute microphone'}
          aria-label={includeMic ? 'Mute microphone' : 'Unmute microphone'}
          className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover)] disabled:opacity-45"
          style={{
            backgroundColor: includeMic ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
            color: includeMic ? palette.accent : palette.muted,
          }}
        >
          {includeMic ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          disabled={recording || isCountingDown || isBusySaving || !includeMic}
          onClick={() => updateRecorderPrefs({ noiseRemoval: !noiseRemoval })}
          data-tooltip="Noise suppression (85Hz–14kHz)"
          aria-label="Toggle noise suppression"
          className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover)] disabled:opacity-35"
          style={{
            backgroundColor:
              includeMic && noiseRemoval ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
            color: includeMic && noiseRemoval ? palette.accent : palette.muted,
          }}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
        </button>

        <div className="flex shrink-0 items-center gap-1 px-0.5 text-[10px]">
          <input
            type="range"
            min={0}
            max={300}
            step={10}
            disabled={recording || isCountingDown || isBusySaving || !includeMic}
            value={volumePct}
            onChange={(e) =>
              updateRecorderPrefs({ volumePct: clampVolumePercent(Number(e.target.value)) })
            }
            className="h-1 w-14 cursor-pointer accent-current disabled:opacity-35"
            style={{ color: palette.accent }}
            aria-label="Microphone volume boost"
          />
          <span
            className="w-7 font-mono text-[10px] tabular-nums"
            style={{ color: includeMic ? palette.text : hexWithAlpha(palette.muted, 0.5) }}
          >
            {volumePct}%
          </span>
        </div>

        {/* Fixed status / mic selector slot so the bar width never jumps */}
        <div className="flex min-w-0 flex-1 items-center overflow-hidden">
          {notice ? (
            <span
              className="truncate text-[10px]"
              title={notice}
              style={{ color: savePhase === 'error' ? '#F87171' : palette.muted }}
            >
              {notice}
            </span>
          ) : audioDevices.length > 0 && !recording && !isCountingDown && !isBusySaving ? (
            <select
              value={selectedAudioDevice}
              disabled={!includeMic}
              onChange={(e) => updateRecorderPrefs({ selectedAudioDevice: e.target.value })}
              aria-label="Select microphone or headset"
              className="h-6 w-full min-w-0 cursor-pointer truncate rounded border-none bg-transparent px-1 text-[10px] outline-none hover:bg-[var(--mf-hover)] disabled:opacity-35"
              style={{ color: palette.muted }}
            >
              {audioDevices.map((dev) => (
                <option
                  key={dev}
                  value={dev}
                  style={{ backgroundColor: palette.sidebarBg, color: palette.text }}
                >
                  {dev}
                </option>
              ))}
            </select>
          ) : recording ? (
            <span className="flex items-center gap-1.5 font-mono text-[10.5px] tabular-nums" style={{ color: palette.muted }}>
              <span
                className={`h-1.5 w-1.5 rounded-full ${paused ? 'bg-amber-400' : 'animate-pulse bg-rose-400'}`}
              />
              <span>{formatRecorderTime(elapsedSec)}</span>
            </span>
          ) : null}
        </div>
      </div>

      {/* Right fixed action slot */}
      <div className="flex w-[86px] shrink-0 items-center justify-end gap-1">
        {isCountingDown ? (
          <button
            type="button"
            onClick={cancelCountdown}
            aria-label="Cancel countdown"
            className="flex h-6 w-full cursor-pointer items-center justify-center gap-1 rounded px-2 text-[10.5px] font-medium"
            style={{
              backgroundColor: hexWithAlpha(palette.text, 0.08),
              color: palette.text,
            }}
          >
            <span className="font-mono tabular-nums">{countdown}…</span>
            <X className="h-2.5 w-2.5" />
          </button>
        ) : recording ? (
          <>
            <button
              type="button"
              onClick={() => void togglePauseGlobalRecording()}
              data-tooltip={paused ? 'Resume' : 'Pause'}
              aria-label={paused ? 'Resume recording' : 'Pause recording'}
              className="flex h-6 w-7 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover)]"
              style={{
                backgroundColor: paused
                  ? hexWithAlpha(palette.accent, 0.16)
                  : hexWithAlpha(palette.text, 0.07),
                color: paused ? palette.accent : palette.text,
              }}
            >
              {paused ? (
                <Play className="h-3 w-3 fill-current" />
              ) : (
                <Pause className="h-3 w-3 fill-current" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void stopGlobalRecording()}
              data-tooltip="Stop & save"
              aria-label="Stop and save recording"
              className="flex h-6 flex-1 cursor-pointer items-center justify-center gap-1 rounded px-1.5 text-[10.5px] font-medium text-rose-300 transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'rgba(239, 68, 68, 0.18)' }}
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              <span>Stop</span>
            </button>
          </>
        ) : isBusySaving ? (
          <span
            className="flex h-6 w-full items-center justify-center gap-1 rounded px-2 text-[10.5px] font-medium tabular-nums"
            style={{
              backgroundColor: hexWithAlpha(palette.accent, 0.14),
              color: palette.accent,
            }}
          >
            <Loader2 className="h-2.5 w-2.5 animate-spin" />
            <span>{saveProgress}%</span>
          </span>
        ) : savePhase === 'saved' ? (
          <button
            type="button"
            onClick={() => void openLastSavedFolder()}
            data-tooltip="Open saved video in folder"
            aria-label="Open saved video in folder"
            className="flex h-6 w-full cursor-pointer items-center justify-center gap-1 rounded px-2 text-[10.5px] font-medium transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'rgba(34, 197, 94, 0.14)', color: '#22C55E' }}
          >
            <Check className="h-3 w-3" strokeWidth={2.5} />
            <FolderOpen className="h-3 w-3" />
            <span>Open</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => void startGlobalRecording()}
              className="flex h-6 flex-1 cursor-pointer items-center justify-center gap-1 rounded px-1.5 text-[10.5px] font-medium transition-opacity hover:opacity-90"
              style={{ backgroundColor: palette.accent, color: '#FFFFFF' }}
            >
              <Video className="h-3 w-3" />
              <span>Rec</span>
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close recorder"
                className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded opacity-65 hover:bg-[var(--mf-hover)] hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </>
        )}
      </div>

      {/* Bottom-border save progress bar */}
      {showProgressBorder && (
        <div
          role="progressbar"
          aria-valuenow={saveProgress}
          aria-valuemin={0}
          aria-valuemax={100}
          className="pointer-events-none absolute right-0 bottom-0 left-0 h-[2px]"
          style={{ backgroundColor: hexWithAlpha(progressColor, 0.16) }}
        >
          <div
            className="h-full transition-[width] duration-150 ease-out"
            style={{
              width: `${saveProgress}%`,
              backgroundColor: progressColor,
            }}
          />
        </div>
      )}
    </div>
  );
});

RecorderPanel.displayName = 'RecorderPanel';
