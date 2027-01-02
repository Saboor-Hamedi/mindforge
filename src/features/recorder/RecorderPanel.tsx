/**
 * @file src/features/recorder/RecorderPanel.tsx
 * @description Clean, legible, draggable floating screen recorder HUD subscribed to `recorderStore`.
 * - Single crisp elevated control bar (`h-11`) with clear labels, live 5-bar RMS mic meter
 *   (when real analyser metering is available), and zero cramped mystery icon soup.
 * - Opens MindForge's canonical `MenuContainer` above the bar for microphone/headset switching.
 * - Anchored Settings popover above the bar houses Clean Voice denoise, spacious Volume Boost
 *   (0–300% + quick presets), Frame Rate (30 / 60 FPS), and 3-2-1-GO Countdown toggle.
 * - Dynamic viewport clamping measures actual rendered dimensions via `getBoundingClientRect()`.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronUp,
  FolderOpen,
  GripVertical,
  Headphones,
  Mic,
  MicOff,
  Pause,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { MenuContainer, MenuEntry, PulseLoader } from '../../components/ui';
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

const VOLUME_PRESETS = [100, 150, 200] as const;

/** Real 5-bar RMS microphone level meter (renders strictly from live analyser values). */
const MicLevelBars: React.FC<{ level: number; active: boolean; color: string; trackColor: string }> = ({
  level,
  active,
  color,
  trackColor,
}) => {
  const thresholds = [0.08, 0.22, 0.38, 0.56, 0.76];
  const heights = [6, 9, 12, 14, 16];
  return (
    <span className="flex h-4 items-end gap-[2px]" aria-hidden="true">
      {thresholds.map((th, idx) => {
        const lit = active && level >= th;
        return (
          <span
            key={th}
            className="w-[3px] rounded-full transition-colors duration-75 motion-reduce:transition-none"
            style={{
              height: `${heights[idx]}px`,
              backgroundColor: lit ? color : trackColor,
            }}
          />
        );
      })}
    </span>
  );
};

export const RecorderPanel: React.FC<RecorderPanelProps> = React.memo(({ palette, onClose }) => {
  const [snap, setSnap] = useState(getRecorderSnapshot);
  const [deviceMenuOpen, setDeviceMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const deviceBtnRef = useRef<HTMLButtonElement | null>(null);
  const settingsBtnRef = useRef<HTMLButtonElement | null>(null);
  const settingsPopoverRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const posRef = useRef<{ x: number; y: number } | null>(null);
  const dragRafRef = useRef<number | null>(null);

  const applyTransform = (x: number, y: number) => {
    posRef.current = { x, y };
    const el = panelRef.current;
    if (el) {
      el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }
  };

  const clampCurrentPosition = () => {
    const pad = 12;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    const rect = panelRef.current?.getBoundingClientRect();
    const w = rect?.width && rect.width > 0 ? rect.width : 360;
    const h = rect?.height && rect.height > 0 ? rect.height : 44;
    const maxX = Math.max(pad, vw - w - pad);
    const maxY = Math.max(pad, vh - h - pad);
    if (!posRef.current) {
      applyTransform(Math.max(pad, vw - w - 20), Math.max(pad, vh - h - 42));
    } else {
      applyTransform(
        Math.max(pad, Math.min(maxX, posRef.current.x)),
        Math.max(pad, Math.min(maxY, posRef.current.y))
      );
    }
  };

  useEffect(() => {
    const unsub = subscribeRecorder(setSnap);
    void refreshAudioDevices();

    clampCurrentPosition();
    window.addEventListener('resize', clampCurrentPosition);
    return () => {
      unsub();
      window.removeEventListener('resize', clampCurrentPosition);
      if (dragRafRef.current !== null) {
        window.cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-clamp smoothly whenever bar content switches state (idle <-> recording <-> saving)
  useEffect(() => {
    clampCurrentPosition();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.recording, snap.paused, snap.starting, snap.countdown !== null, snap.savePhase, snap.notice]);

  // Close settings popover on outside click or Escape
  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !settingsPopoverRef.current?.contains(target) &&
        !settingsBtnRef.current?.contains(target)
      ) {
        setSettingsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [settingsOpen]);

  const {
    includeMic,
    noiseRemoval,
    volumePct,
    audioDevices,
    selectedAudioDevice,
    fps,
    countdownEnabled,
    countdown,
    starting,
    recording,
    paused,
    elapsedSec,
    micLevel,
    hasLiveMeter,
    savePhase,
    saveProgress,
    notice,
  } = snap;

  const isCountingDown = countdown !== null;
  const isBusySaving = savePhase === 'finalizing' || savePhase === 'saving';
  const showProgressBorder = savePhase !== 'idle';
  const progressColor =
    savePhase === 'saved'
      ? '#10B981'
      : savePhase === 'error'
        ? '#EF4444'
        : palette.accent;

  // Close settings popover automatically if recording/countdown starts
  useEffect(() => {
    if (recording || isCountingDown || starting || isBusySaving) {
      setSettingsOpen(false);
      setDeviceMenuOpen(false);
    }
  }, [recording, isCountingDown, starting, isBusySaving]);

  const handleDragStart = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = panelRef.current;
    if (!el) return;
    setDeviceMenuOpen(false);
    setSettingsOpen(false);

    const handleEl = e.currentTarget;
    const pointerId = e.pointerId;
    try {
      handleEl.setPointerCapture(pointerId);
    } catch {
      /* ignore */
    }

    const rect = el.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;
    const panelW = rect.width;
    const panelH = rect.height;
    let pendingX = rect.left;
    let pendingY = rect.top;

    const flush = () => {
      dragRafRef.current = null;
      applyTransform(pendingX, pendingY);
    };

    const onMove = (ev: PointerEvent) => {
      const pad = 12;
      const maxX = Math.max(pad, window.innerWidth - panelW - pad);
      const maxY = Math.max(pad, window.innerHeight - panelH - pad);
      pendingX = Math.max(pad, Math.min(maxX, ev.clientX - offsetX));
      pendingY = Math.max(pad, Math.min(maxY, ev.clientY - offsetY));
      if (dragRafRef.current === null) {
        dragRafRef.current = window.requestAnimationFrame(flush);
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (dragRafRef.current !== null) {
        window.cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      applyTransform(pendingX, pendingY);
      try {
        if (handleEl.hasPointerCapture(pointerId)) handleEl.releasePointerCapture(pointerId);
      } catch {
        /* ignore */
      }
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const deviceMenuItems = useMemo<MenuEntry[]>(() => {
    const entries: MenuEntry[] = [{ kind: 'label', id: 'mic-label', label: 'Microphone Input' }];
    if (audioDevices.length === 0) {
      entries.push({
        id: 'mic-none',
        label: 'System default microphone',
        disabled: true,
      });
    } else {
      for (const dev of audioDevices) {
        entries.push({
          id: `mic-${dev}`,
          label: dev,
          icon: <Headphones className="h-3.5 w-3.5" />,
          checked: dev === selectedAudioDevice,
          onSelect: () => updateRecorderPrefs({ selectedAudioDevice: dev }),
        });
      }
    }
    entries.push({ kind: 'separator', id: 'mic-sep' });
    entries.push({
      id: 'mic-refresh',
      label: 'Refresh Devices',
      icon: <RefreshCw className="h-3.5 w-3.5" />,
      onSelect: () => void refreshAudioDevices(),
    });
    return entries;
  }, [audioDevices, selectedAudioDevice]);

  const surfaceBg = palette.isLight
    ? hexWithAlpha('#FFFFFF', 0.96)
    : hexWithAlpha(palette.sidebarBg, 0.96);
  const subtleBg = hexWithAlpha(palette.text, palette.isLight ? 0.055 : 0.08);
  const hairline = hexWithAlpha(palette.border, palette.isLight ? 0.75 : 0.65);
  const meterTrack = hexWithAlpha(palette.text, palette.isLight ? 0.14 : 0.18);
  const greenText = palette.isLight ? '#047857' : '#34D399';
  const activeMicTint = includeMic ? '#10B981' : palette.muted;

  return (
    <div
      ref={panelRef}
      data-recorder-panel="true"
      data-no-drag="true"
      className="fixed top-0 left-0 z-[998] flex h-11 max-w-[calc(100vw-24px)] flex-nowrap items-center gap-1.5 rounded-xl px-2 font-sans text-[12px] backdrop-blur-md select-none will-change-transform"
      style={{
        transform: posRef.current
          ? `translate3d(${posRef.current.x}px, ${posRef.current.y}px, 0)`
          : undefined,
        backgroundColor: surfaceBg,
        border: `1px solid ${hairline}`,
        boxShadow: palette.isLight
          ? '0 14px 36px -14px rgba(15, 23, 42, 0.24)'
          : '0 18px 42px -14px rgba(0, 0, 0, 0.58)',
        color: palette.text,
      }}
    >
      {/* Anchored Settings Popover above the recorder bar */}
      {settingsOpen && (
        <div
          ref={settingsPopoverRef}
          role="dialog"
          aria-label="Recording settings"
          className="absolute right-0 bottom-[calc(100%+10px)] z-[999] flex w-[272px] flex-col gap-3.5 rounded-xl p-3.5 backdrop-blur-md"
          style={{
            backgroundColor: surfaceBg,
            border: `1px solid ${hairline}`,
            boxShadow: palette.isLight
              ? '0 18px 42px -12px rgba(15, 23, 42, 0.22)'
              : '0 22px 48px -12px rgba(0, 0, 0, 0.65)',
            color: palette.text,
          }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold tracking-tight">Recording Settings</span>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              aria-label="Close recording settings"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-[var(--mf-hover)]"
              style={{ color: palette.muted }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Voice Cleanup toggle */}
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[12px] font-medium">Clean Voice</div>
              <div className="text-[11px] leading-snug" style={{ color: palette.muted }}>
                Cuts rumble &amp; balances speech clearly
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={noiseRemoval}
              disabled={!includeMic}
              onClick={() => updateRecorderPrefs({ noiseRemoval: !noiseRemoval })}
              className="relative h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors disabled:opacity-40"
              style={{
                backgroundColor:
                  includeMic && noiseRemoval
                    ? '#10B981'
                    : hexWithAlpha(palette.text, palette.isLight ? 0.18 : 0.22),
              }}
            >
              <span
                className="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150 motion-reduce:transition-none"
                style={{
                  transform: includeMic && noiseRemoval ? 'translateX(16px)' : 'translateX(0)',
                }}
              />
            </button>
          </div>

          {/* Volume Boost slider + presets */}
          <div className="flex flex-col gap-2 border-t pt-3" style={{ borderColor: hairline }}>
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium">Mic Volume</span>
              <span
                className="font-mono text-[11px] font-semibold tabular-nums"
                style={{ color: includeMic ? palette.text : palette.muted }}
              >
                {volumePct}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={300}
              step={10}
              disabled={!includeMic}
              value={volumePct}
              onChange={(e) =>
                updateRecorderPrefs({ volumePct: clampVolumePercent(Number(e.target.value)) })
              }
              className="h-1.5 w-full cursor-pointer accent-emerald-500 disabled:opacity-40"
              aria-label="Microphone volume boost"
            />
            <div className="grid grid-cols-3 gap-1.5">
              {VOLUME_PRESETS.map((preset) => {
                const selected = volumePct === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={!includeMic}
                    onClick={() => updateRecorderPrefs({ volumePct: preset })}
                    className="h-7 cursor-pointer rounded-md font-mono text-[11px] font-medium tabular-nums transition-colors disabled:opacity-40"
                    style={{
                      backgroundColor: selected ? hexWithAlpha('#10B981', 0.16) : subtleBg,
                      color: selected ? greenText : palette.muted,
                      border: `1px solid ${selected ? hexWithAlpha('#10B981', 0.45) : 'transparent'}`,
                    }}
                  >
                    {preset}%
                  </button>
                );
              })}
            </div>
          </div>

          {/* Frame Rate selector */}
          <div
            className="flex items-center justify-between gap-3 border-t pt-3"
            style={{ borderColor: hairline }}
          >
            <span className="text-[12px] font-medium">Frame Rate</span>
            <div
              className="grid grid-cols-2 gap-1 rounded-lg p-0.5"
              style={{ backgroundColor: subtleBg }}
            >
              {([30, 60] as const).map((rate) => {
                const active = fps === rate;
                return (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => updateRecorderPrefs({ fps: rate })}
                    className="h-6 cursor-pointer rounded-md px-2.5 font-mono text-[11px] font-medium whitespace-nowrap tabular-nums transition-colors"
                    style={{
                      backgroundColor: active
                        ? palette.isLight
                          ? '#FFFFFF'
                          : hexWithAlpha(palette.text, 0.14)
                        : 'transparent',
                      color: active ? palette.text : palette.muted,
                      boxShadow: active ? '0 1px 2px rgba(0,0,0,0.12)' : 'none',
                    }}
                  >
                    {rate} FPS
                  </button>
                );
              })}
            </div>
          </div>

          {/* Countdown toggle */}
          <div
            className="flex items-center justify-between gap-3 border-t pt-3"
            style={{ borderColor: hairline }}
          >
            <div className="min-w-0">
              <div className="text-[12px] font-medium">3-2-1-GO Countdown</div>
              <div className="text-[11px] leading-snug" style={{ color: palette.muted }}>
                Cue right before voice capture starts
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={countdownEnabled}
              onClick={() => updateRecorderPrefs({ countdownEnabled: !countdownEnabled })}
              className="relative h-5 w-9 shrink-0 cursor-pointer rounded-full transition-colors"
              style={{
                backgroundColor: countdownEnabled
                  ? palette.accent
                  : hexWithAlpha(palette.text, palette.isLight ? 0.18 : 0.22),
              }}
            >
              <span
                className="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150 motion-reduce:transition-none"
                style={{
                  transform: countdownEnabled ? 'translateX(16px)' : 'translateX(0)',
                }}
              />
            </button>
          </div>
        </div>
      )}

      {/* Drag knob */}
      <button
        type="button"
        onPointerDown={handleDragStart}
        data-tooltip="Drag recorder"
        aria-label="Drag recorder panel"
        className="flex h-7 w-5 shrink-0 cursor-grab items-center justify-center rounded-md opacity-55 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100 active:cursor-grabbing"
        style={{ color: palette.muted }}
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>

      {/* --- STATE 1: RECORDING / PAUSED --- */}
      {recording ? (
        <>
          <div className="flex shrink-0 items-center gap-2 pr-1">
            <span
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${paused ? 'bg-amber-500' : 'bg-rose-500 motion-safe:animate-pulse'}`}
              aria-hidden="true"
            />
            <span className="font-mono text-[13px] font-semibold whitespace-nowrap tabular-nums">
              {formatRecorderTime(elapsedSec)}
            </span>
            {paused && (
              <span
                className="text-[10.5px] font-semibold tracking-wide whitespace-nowrap uppercase"
                style={{ color: palette.isLight ? '#B45309' : '#FBBF24' }}
              >
                Paused
              </span>
            )}
          </div>

          <span className="h-5 w-px shrink-0" style={{ backgroundColor: hairline }} aria-hidden="true" />

          {/* Live mic toggle + real level bars */}
          <button
            type="button"
            onClick={() => void toggleMicGlobal()}
            data-tooltip={includeMic ? 'Mute microphone' : 'Unmute microphone'}
            aria-label={includeMic ? 'Mute microphone' : 'Unmute microphone'}
            className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
            style={{
              backgroundColor: includeMic ? hexWithAlpha('#10B981', 0.1) : subtleBg,
              color: includeMic ? palette.text : palette.muted,
            }}
          >
            {includeMic ? (
              <Mic className="h-3.5 w-3.5 shrink-0" style={{ color: activeMicTint }} />
            ) : (
              <MicOff className="h-3.5 w-3.5 shrink-0" />
            )}
            {includeMic && hasLiveMeter ? (
              <MicLevelBars
                level={micLevel}
                active={!paused}
                color="#10B981"
                trackColor={meterTrack}
              />
            ) : (
              <span className="text-[11px] font-medium">{includeMic ? 'Mic' : 'Muted'}</span>
            )}
          </button>

          {/* Pause / Resume */}
          <button
            type="button"
            onClick={() => void togglePauseGlobalRecording()}
            data-tooltip={paused ? 'Resume recording' : 'Pause recording'}
            aria-label={paused ? 'Resume recording' : 'Pause recording'}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--mf-hover)]"
            style={{
              backgroundColor: paused ? hexWithAlpha(palette.accent, 0.14) : subtleBg,
              color: paused ? palette.accent : palette.text,
            }}
          >
            {paused ? (
              <Play className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Pause className="h-3.5 w-3.5 fill-current" />
            )}
          </button>

          {/* Stop & Save */}
          <button
            type="button"
            onClick={() => void stopGlobalRecording()}
            data-tooltip="Stop & save recording"
            aria-label="Stop and save recording"
            className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold whitespace-nowrap text-white transition-opacity hover:opacity-90"
            style={{ backgroundColor: '#E11D48' }}
          >
            <Square className="h-3 w-3 shrink-0 fill-current" />
            <span>Stop</span>
          </button>
        </>
      ) : isCountingDown ? (
        /* --- STATE 2: 3-2-1 COUNTDOWN --- */
        <>
          <div className="flex shrink-0 items-center gap-2 px-1">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: '#E11D48' }}
              aria-hidden="true"
            />
            <span className="text-[12px] font-medium whitespace-nowrap">
              Starting in{' '}
              <span className="font-mono font-semibold tabular-nums">{countdown}</span>
            </span>
          </div>
          <button
            type="button"
            onClick={cancelCountdown}
            aria-label="Cancel countdown"
            className="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[11.5px] font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
            style={{ backgroundColor: subtleBg, color: palette.text }}
          >
            <X className="h-3.5 w-3.5 shrink-0" />
            <span>Cancel</span>
          </button>
        </>
      ) : starting ? (
        /* --- STATE 3: PRIMING / PICKER --- */
        <>
          <div className="flex shrink-0 items-center gap-2 px-1">
            <PulseLoader palette={palette} size="sm" />
            <span className="text-[12px] font-medium whitespace-nowrap">
              {notice || 'Starting…'}
            </span>
          </div>
          <button
            type="button"
            onClick={cancelCountdown}
            aria-label="Cancel start"
            className="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-[11.5px] font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
            style={{ backgroundColor: subtleBg, color: palette.text }}
          >
            <span>Cancel</span>
          </button>
        </>
      ) : isBusySaving ? (
        /* --- STATE 4: FINALIZING / SAVING --- */
        <div className="flex shrink-0 items-center gap-2 px-2">
          <PulseLoader palette={palette} size="sm" />
          <span className="text-[12px] font-medium whitespace-nowrap">
            {notice || 'Saving…'}
          </span>
          <span
            className="font-mono text-[11.5px] font-semibold tabular-nums"
            style={{ color: palette.accent }}
          >
            {saveProgress}%
          </span>
        </div>
      ) : savePhase === 'saved' ? (
        /* --- STATE 5: SAVED --- */
        <>
          <div className="flex shrink-0 items-center gap-1.5 px-1.5">
            <Check className="h-4 w-4 shrink-0" style={{ color: greenText }} strokeWidth={2.5} />
            <span
              className="text-[12px] font-semibold whitespace-nowrap"
              style={{ color: greenText }}
            >
              Saved
            </span>
          </div>
          <button
            type="button"
            onClick={() => void openLastSavedFolder()}
            data-tooltip="Open saved video in folder"
            aria-label="Open saved video in folder"
            className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
            style={{ backgroundColor: hexWithAlpha('#10B981', 0.12), color: greenText }}
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0" />
            <span>Open folder</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close recorder"
              className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md opacity-70 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </>
      ) : (
        /* --- STATE 6: IDLE / READY --- */
        <>
          {/* Concise error/cancel notice if present */}
          {notice && (
            <span
              className="max-w-[140px] truncate px-1 text-[11.5px] font-medium"
              title={notice}
              style={{ color: savePhase === 'error' ? '#EF4444' : palette.muted }}
            >
              {notice}
            </span>
          )}

          {/* Mic toggle */}
          <button
            type="button"
            onClick={() => void toggleMicGlobal()}
            data-tooltip={includeMic ? 'Microphone on (click to mute)' : 'Microphone muted (click to enable)'}
            aria-label={includeMic ? 'Mute microphone' : 'Unmute microphone'}
            className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
            style={{
              backgroundColor: includeMic ? hexWithAlpha('#10B981', 0.11) : subtleBg,
              color: includeMic ? (palette.isLight ? '#047857' : '#34D399') : palette.muted,
            }}
          >
            {includeMic ? (
              <Mic className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <MicOff className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{includeMic ? 'Mic' : 'Muted'}</span>
          </button>

          {/* Mic input picker */}
          <button
            ref={deviceBtnRef}
            type="button"
            disabled={!includeMic}
            onClick={() => {
              setSettingsOpen(false);
              void refreshAudioDevices();
              setDeviceMenuOpen((v) => !v);
            }}
            data-tooltip={selectedAudioDevice ? `Input: ${selectedAudioDevice}` : 'Choose microphone'}
            aria-label="Select microphone or headset"
            className="flex h-8 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--mf-hover)] disabled:opacity-35"
            style={{
              backgroundColor: deviceMenuOpen ? subtleBg : 'transparent',
              color: deviceMenuOpen ? palette.text : palette.muted,
            }}
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>

          {/* Recording settings popover trigger */}
          <button
            ref={settingsBtnRef}
            type="button"
            onClick={() => {
              setDeviceMenuOpen(false);
              setSettingsOpen((v) => !v);
            }}
            data-tooltip="Voice, volume & FPS settings"
            aria-label="Recording settings"
            aria-expanded={settingsOpen}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--mf-hover)]"
            style={{
              backgroundColor: settingsOpen ? subtleBg : 'transparent',
              color: settingsOpen ? palette.text : palette.muted,
            }}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>

          <span className="h-5 w-px shrink-0" style={{ backgroundColor: hairline }} aria-hidden="true" />

          {/* Primary Record button */}
          <button
            type="button"
            onClick={() => void startGlobalRecording()}
            className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold whitespace-nowrap text-white transition-opacity hover:opacity-90"
            style={{ backgroundColor: '#E11D48' }}
          >
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-white" aria-hidden="true" />
            <span>Record</span>
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close recorder"
              className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md opacity-65 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </>
      )}

      {/* Canonical MindForge MenuContainer popping up ABOVE the panel */}
      <MenuContainer
        open={deviceMenuOpen}
        anchorRef={deviceBtnRef}
        placement="top-start"
        offset={10}
        width={248}
        palette={palette}
        items={deviceMenuItems}
        onClose={() => setDeviceMenuOpen(false)}
      />

      {/* Sleek 2px bottom-edge save progress bar */}
      {showProgressBorder && (
        <div
          role="progressbar"
          aria-valuenow={saveProgress}
          aria-valuemin={0}
          aria-valuemax={100}
          className="pointer-events-none absolute right-2 bottom-0 left-2 h-[2px] overflow-hidden rounded-full"
          style={{ backgroundColor: hexWithAlpha(progressColor, 0.18) }}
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
