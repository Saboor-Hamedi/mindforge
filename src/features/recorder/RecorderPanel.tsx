/**
 * @file src/features/recorder/RecorderPanel.tsx
 * @description Compact, fixed-width, draggable floating recorder bar subscribed to `recorderStore`.
 * - Compact `w-[314px] h-8` single-row pill with a left drag knob (`GripVertical`) so you can
 *   position it anywhere on screen without resizing or jumping.
 * - Uses MindForge's canonical `MenuContainer` (`placement="top-start"`) for microphone/headset
 *   selection so the dropdown always opens cleanly ABOVE the panel.
 * - Live microphone mute/unmute works before AND during recording.
 * - Sleek 2px bottom-border save progress bar.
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
  ShieldCheck,
  Square,
  Video,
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

const PANEL_WIDTH = 314;
const PANEL_HEIGHT = 32;

export const RecorderPanel: React.FC<RecorderPanelProps> = React.memo(({ palette, onClose }) => {
  const [snap, setSnap] = useState(getRecorderSnapshot);
  const [deviceMenuOpen, setDeviceMenuOpen] = useState(false);
  const deviceBtnRef = useRef<HTMLButtonElement | null>(null);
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

  useEffect(() => {
    const unsub = subscribeRecorder(setSnap);
    void refreshAudioDevices();

    const clampToViewport = () => {
      const pad = 8;
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
      const maxX = Math.max(pad, vw - PANEL_WIDTH - pad);
      const maxY = Math.max(pad, vh - PANEL_HEIGHT - pad);
      if (!posRef.current) {
        applyTransform(Math.max(pad, vw - PANEL_WIDTH - 16), Math.max(pad, vh - PANEL_HEIGHT - 36));
      } else {
        applyTransform(
          Math.max(pad, Math.min(maxX, posRef.current.x)),
          Math.max(pad, Math.min(maxY, posRef.current.y))
        );
      }
    };

    clampToViewport();
    window.addEventListener('resize', clampToViewport);
    return () => {
      unsub();
      window.removeEventListener('resize', clampToViewport);
      if (dragRafRef.current !== null) {
        window.cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
    };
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

  const handleDragStart = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const el = panelRef.current;
    if (!el) return;
    setDeviceMenuOpen(false);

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
    let pendingX = rect.left;
    let pendingY = rect.top;

    const flush = () => {
      dragRafRef.current = null;
      applyTransform(pendingX, pendingY);
    };

    const onMove = (ev: PointerEvent) => {
      const pad = 8;
      const maxX = Math.max(pad, window.innerWidth - PANEL_WIDTH - pad);
      const maxY = Math.max(pad, window.innerHeight - PANEL_HEIGHT - pad);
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
    const entries: MenuEntry[] = [{ kind: 'label', id: 'mic-label', label: 'Audio Input' }];
    if (audioDevices.length === 0) {
      entries.push({
        id: 'mic-none',
        label: 'No microphone detected',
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

  return (
    <div
      ref={panelRef}
      data-recorder-panel="true"
      data-no-drag="true"
      className="fixed top-0 left-0 z-[998] flex h-8 w-[314px] max-w-[92vw] flex-nowrap items-center justify-between gap-1.5 overflow-hidden rounded-lg px-1.5 font-sans text-[11px] select-none will-change-transform"
      style={{
        transform: posRef.current
          ? `translate3d(${posRef.current.x}px, ${posRef.current.y}px, 0)`
          : undefined,
        backgroundColor: palette.sidebarBg,
        border: `1px solid ${hexWithAlpha(palette.border, 0.48)}`,
        boxShadow: `0 6px 18px -6px ${hexWithAlpha('#000000', palette.isLight ? 0.16 : 0.44)}`,
        color: palette.text,
      }}
    >
      {/* Drag knob + fixed controls */}
      <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-0.5">
        <button
          type="button"
          onPointerDown={handleDragStart}
          data-tooltip="Drag panel"
          aria-label="Drag recorder panel"
          className="flex h-6 w-4 shrink-0 cursor-grab items-center justify-center rounded opacity-55 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100 active:cursor-grabbing"
          style={{ color: palette.muted }}
        >
          <GripVertical className="h-3 w-3" />
        </button>

        <button
          type="button"
          disabled={isBusySaving}
          onClick={() => void toggleMicGlobal()}
          data-tooltip={includeMic ? 'Stop microphone' : 'Start microphone'}
          aria-label={includeMic ? 'Mute microphone' : 'Unmute microphone'}
          className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover)] disabled:opacity-45"
          style={{
            backgroundColor: includeMic ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
            color: includeMic ? palette.accent : palette.muted,
          }}
        >
          {includeMic ? <Mic className="h-3 w-3" /> : <MicOff className="h-3 w-3" />}
        </button>

        <button
          ref={deviceBtnRef}
          type="button"
          disabled={recording || isCountingDown || isBusySaving || !includeMic}
          onClick={() => {
            void refreshAudioDevices();
            setDeviceMenuOpen((v) => !v);
          }}
          data-tooltip={selectedAudioDevice ? `Input: ${selectedAudioDevice}` : 'Select microphone'}
          aria-label="Select microphone or headset"
          className="flex h-6 w-5 shrink-0 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover)] disabled:opacity-35"
          style={{
            backgroundColor: deviceMenuOpen ? hexWithAlpha(palette.text, 0.08) : 'transparent',
            color: deviceMenuOpen ? palette.accent : palette.muted,
          }}
        >
          <ChevronUp className="h-3 w-3" />
        </button>

        <button
          type="button"
          disabled={recording || isCountingDown || isBusySaving || !includeMic}
          onClick={() => updateRecorderPrefs({ noiseRemoval: !noiseRemoval })}
          data-tooltip="Studio denoise & voice leveling"
          aria-label="Toggle noise suppression"
          className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover)] disabled:opacity-35"
          style={{
            backgroundColor:
              includeMic && noiseRemoval ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
            color: includeMic && noiseRemoval ? palette.accent : palette.muted,
          }}
        >
          <ShieldCheck className="h-3 w-3" />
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
            className="h-1 w-12 cursor-pointer accent-current disabled:opacity-35"
            style={{ color: palette.accent }}
            aria-label="Microphone volume boost"
          />
          <span
            className="w-7 font-mono text-[9.5px] tabular-nums"
            style={{ color: includeMic ? palette.text : hexWithAlpha(palette.muted, 0.5) }}
          >
            {volumePct}%
          </span>
        </div>

        {/* Fixed status / timer slot */}
        <div className="flex min-w-0 flex-1 items-center overflow-hidden pl-0.5">
          {notice ? (
            <span
              className="truncate text-[9.5px]"
              title={notice}
              style={{ color: savePhase === 'error' ? '#F87171' : palette.muted }}
            >
              {notice}
            </span>
          ) : recording ? (
            <span
              className="flex items-center gap-1 font-mono text-[10px] tabular-nums"
              style={{ color: palette.muted }}
            >
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${paused ? 'bg-amber-400' : 'animate-pulse bg-rose-400'}`}
              />
              <span>{formatRecorderTime(elapsedSec)}</span>
            </span>
          ) : null}
        </div>
      </div>

      {/* Right fixed action slot */}
      <div className="flex w-[78px] shrink-0 items-center justify-end gap-1">
        {isCountingDown ? (
          <button
            type="button"
            onClick={cancelCountdown}
            aria-label="Cancel countdown"
            className="flex h-6 w-full cursor-pointer items-center justify-center gap-1 rounded px-1.5 text-[10px] font-medium"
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
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover)]"
              style={{
                backgroundColor: paused
                  ? hexWithAlpha(palette.accent, 0.16)
                  : hexWithAlpha(palette.text, 0.07),
                color: paused ? palette.accent : palette.text,
              }}
            >
              {paused ? (
                <Play className="h-2.5 w-2.5 fill-current" />
              ) : (
                <Pause className="h-2.5 w-2.5 fill-current" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void stopGlobalRecording()}
              data-tooltip="Stop & save"
              aria-label="Stop and save recording"
              className="flex h-6 flex-1 cursor-pointer items-center justify-center gap-1 rounded px-1.5 text-[10px] font-medium text-rose-300 transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'rgba(239, 68, 68, 0.18)' }}
            >
              <Square className="h-2 w-2 fill-current" />
              <span>Stop</span>
            </button>
          </>
        ) : isBusySaving ? (
          <span
            className="flex h-6 w-full items-center justify-center gap-1.5 rounded px-1.5 text-[10px] font-medium tabular-nums"
            style={{
              backgroundColor: hexWithAlpha(palette.accent, 0.14),
              color: palette.accent,
            }}
          >
            <PulseLoader palette={palette} size="sm" />
            <span>{saveProgress}%</span>
          </span>
        ) : savePhase === 'saved' ? (
          <button
            type="button"
            onClick={() => void openLastSavedFolder()}
            data-tooltip="Open saved video in folder"
            aria-label="Open saved video in folder"
            className="flex h-6 w-full cursor-pointer items-center justify-center gap-1 rounded px-1.5 text-[10px] font-medium transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'rgba(34, 197, 94, 0.14)', color: '#22C55E' }}
          >
            <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
            <FolderOpen className="h-2.5 w-2.5" />
            <span>Open</span>
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => void startGlobalRecording()}
              className="flex h-6 flex-1 cursor-pointer items-center justify-center gap-1 rounded px-1.5 text-[10px] font-medium transition-opacity hover:opacity-90"
              style={{ backgroundColor: palette.accent, color: '#FFFFFF' }}
            >
              <Video className="h-2.5 w-2.5" />
              <span>Rec</span>
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close recorder"
                className="flex h-6 w-5 shrink-0 cursor-pointer items-center justify-center rounded opacity-65 hover:bg-[var(--mf-hover)] hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </>
        )}
      </div>

      {/* Smart MindForge MenuContainer popping up ABOVE the panel */}
      <MenuContainer
        open={deviceMenuOpen}
        anchorRef={deviceBtnRef}
        placement="top-start"
        offset={8}
        width={236}
        palette={palette}
        items={deviceMenuItems}
        onClose={() => setDeviceMenuOpen(false)}
      />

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
