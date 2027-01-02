/**
 * @file src/features/recorder/recorderStore.ts
 * @description Lightweight module-scoped store holding the active recording session outside
 * React's mount tree so closing `NvimCmdlinePopup` or switching tabs never interrupts or loses
 * an active recording.
 *
 * Synchronized 3-2-1-GO Startup:
 *   - Web runtime: acquires display + mic streams and warms the Web Audio graph BEFORE the
 *     countdown so recording starts with zero dead gap the exact instant "GO" flashes.
 *   - Native runtime: completes `recorder_start` immediately after countdown while displaying
 *     a brief "Starting…" cue, then flashes "GO" the exact moment capture is confirmed live.
 */
import { getAppConfig, setAppConfig } from '../../utils/appConfigStore';
import {
  clampVolumePercent,
  listWebAudioDevices,
  playCountdownCue,
  PreparedRecorder,
  prepareIdeRecording,
  RecorderSession,
  saveRecordingBlob,
} from './recorderEngine';

export const RECORDING_SAVE_DIR_KEY = 'mindforge_recording_save_dir_v1';
const RECORDER_PREFS_KEY = 'mindforge_recorder_prefs_v1';
const GO_FLASH_MS = 780;
const MIC_METER_MS = 75;

export type RecorderSavePhase = 'idle' | 'finalizing' | 'saving' | 'saved' | 'error';

interface PersistedRecorderPrefs {
  includeMic: boolean;
  noiseRemoval: boolean;
  volumePct: number;
  selectedAudioDevice: string;
  fps: 30 | 60;
  countdownEnabled: boolean;
}

export interface RecorderSnapshot extends PersistedRecorderPrefs {
  audioDevices: string[];
  countdown: number | null;
  starting: boolean;
  showGo: boolean;
  recording: boolean;
  paused: boolean;
  elapsedSec: number;
  /** Normalized real-time microphone RMS level (0..1) when live metering is available. */
  micLevel: number;
  /** True when `micLevel` reflects a real active analyser (web runtime). */
  hasLiveMeter: boolean;
  savePhase: RecorderSavePhase;
  saveProgress: number;
  lastSavedPath: string | null;
  notice: string | null;
}

type Listener = (snap: RecorderSnapshot) => void;

const DEFAULT_PREFS: PersistedRecorderPrefs = {
  includeMic: true,
  noiseRemoval: true,
  volumePct: 100,
  selectedAudioDevice: '',
  fps: 30,
  countdownEnabled: true,
};

function loadSavedPrefs(): PersistedRecorderPrefs {
  try {
    const raw = getAppConfig<Partial<PersistedRecorderPrefs> | null>(RECORDER_PREFS_KEY, null);
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_PREFS };
    return {
      includeMic: typeof raw.includeMic === 'boolean' ? raw.includeMic : DEFAULT_PREFS.includeMic,
      noiseRemoval:
        typeof raw.noiseRemoval === 'boolean' ? raw.noiseRemoval : DEFAULT_PREFS.noiseRemoval,
      volumePct:
        typeof raw.volumePct === 'number'
          ? clampVolumePercent(raw.volumePct)
          : DEFAULT_PREFS.volumePct,
      selectedAudioDevice:
        typeof raw.selectedAudioDevice === 'string' ? raw.selectedAudioDevice : '',
      fps: raw.fps === 60 ? 60 : 30,
      countdownEnabled:
        typeof raw.countdownEnabled === 'boolean'
          ? raw.countdownEnabled
          : DEFAULT_PREFS.countdownEnabled,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function persistPrefs(s: RecorderSnapshot): void {
  try {
    const payload: PersistedRecorderPrefs = {
      includeMic: s.includeMic,
      noiseRemoval: s.noiseRemoval,
      volumePct: s.volumePct,
      selectedAudioDevice: s.selectedAudioDevice,
      fps: s.fps,
      countdownEnabled: s.countdownEnabled,
    };
    setAppConfig(RECORDER_PREFS_KEY, payload);
  } catch {
    /* ignore storage errors in tests */
  }
}

const listeners = new Set<Listener>();
let preparedWeb: PreparedRecorder | null = null;
let webSession: RecorderSession | null = null;
let nativeActive = false;
let startToken = 0;
let timerId: number | null = null;
let countdownTimerId: number | null = null;
let goTimerId: number | null = null;
let meterTimerId: number | null = null;
let resetTimerId: number | null = null;
let unlistenProgress: (() => void) | null = null;
let beforeUnloadAttached = false;
let escapeAttached = false;

function handleBeforeUnload(e: BeforeUnloadEvent): void {
  e.preventDefault();
  e.returnValue = 'A recording is in progress. Stop and save before closing.';
}

function setBeforeUnloadGuard(active: boolean): void {
  if (typeof window === 'undefined') return;
  if (active && !beforeUnloadAttached) {
    window.addEventListener('beforeunload', handleBeforeUnload);
    beforeUnloadAttached = true;
  } else if (!active && beforeUnloadAttached) {
    window.removeEventListener('beforeunload', handleBeforeUnload);
    beforeUnloadAttached = false;
  }
}

function handleEscapeKey(e: KeyboardEvent): void {
  if (e.key === 'Escape' && state.countdown !== null) {
    e.preventDefault();
    e.stopPropagation();
    cancelCountdown();
  }
}

function setEscapeGuard(active: boolean): void {
  if (typeof window === 'undefined') return;
  if (active && !escapeAttached) {
    window.addEventListener('keydown', handleEscapeKey, true);
    escapeAttached = true;
  } else if (!active && escapeAttached) {
    window.removeEventListener('keydown', handleEscapeKey, true);
    escapeAttached = false;
  }
}

let state: RecorderSnapshot = {
  ...loadSavedPrefs(),
  audioDevices: [],
  countdown: null,
  starting: false,
  showGo: false,
  recording: false,
  paused: false,
  elapsedSec: 0,
  micLevel: 0,
  hasLiveMeter: false,
  savePhase: 'idle',
  saveProgress: 0,
  lastSavedPath: null,
  notice: null,
};

function emit() {
  for (const fn of listeners) fn(state);
}

function startTimer() {
  clearTimer();
  timerId = window.setInterval(() => {
    if (state.paused) return;
    state = { ...state, elapsedSec: state.elapsedSec + 1 };
    emit();
  }, 1000);
}

function clearTimer() {
  if (timerId !== null) {
    window.clearInterval(timerId);
    timerId = null;
  }
}

function clearCountdown() {
  if (countdownTimerId !== null) {
    window.clearInterval(countdownTimerId);
    countdownTimerId = null;
  }
  setEscapeGuard(false);
}

function clearGoTimer() {
  if (goTimerId !== null) {
    window.clearTimeout(goTimerId);
    goTimerId = null;
  }
}

function flashGo() {
  clearGoTimer();
  state = { ...state, showGo: true };
  emit();
  goTimerId = window.setTimeout(() => {
    goTimerId = null;
    if (state.showGo) {
      state = { ...state, showGo: false };
      emit();
    }
  }, GO_FLASH_MS);
}

function clearMeter() {
  if (meterTimerId !== null) {
    window.clearInterval(meterTimerId);
    meterTimerId = null;
  }
  if (state.micLevel !== 0 || state.hasLiveMeter) {
    state = { ...state, micLevel: 0, hasLiveMeter: false };
  }
}

function startMeter() {
  clearMeter();
  const activeSource = webSession ?? preparedWeb;
  if (!activeSource || !activeSource.hasMic) return;
  state = { ...state, hasLiveMeter: true };
  meterTimerId = window.setInterval(() => {
    const src = webSession ?? preparedWeb;
    if (!src || !src.hasMic) {
      clearMeter();
      emit();
      return;
    }
    const nextLevel = state.paused || !state.includeMic ? 0 : src.getMicLevel();
    if (Math.abs(nextLevel - state.micLevel) > 0.015 || (nextLevel === 0 && state.micLevel !== 0)) {
      state = { ...state, micLevel: nextLevel, hasLiveMeter: true };
      emit();
    }
  }, MIC_METER_MS);
}

function clearResetTimer() {
  if (resetTimerId !== null) {
    window.clearTimeout(resetTimerId);
    resetTimerId = null;
  }
}

function scheduleProgressReset(delayMs = 5500) {
  clearResetTimer();
  resetTimerId = window.setTimeout(() => {
    state = { ...state, savePhase: 'idle', saveProgress: 0, notice: null };
    emit();
  }, delayMs);
}

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function shortError(err: unknown, fallback: string): string {
  const raw = String(err ?? '').replace(/^Error:\s*/i, '').trim();
  if (!raw) return fallback;
  return raw.length > 56 ? `${raw.slice(0, 56)}…` : raw;
}

function pickPreferredMic(devices: string[], current: string): string {
  if (current && devices.includes(current)) return current;
  const preferred = [
    'headset',
    'headphone',
    'earphone',
    'airpods',
    'buds',
    'hands-free',
    'usb',
    'bluetooth',
  ];
  for (const kw of preferred) {
    const found = devices.find((d) => d.toLowerCase().includes(kw));
    if (found) return found;
  }
  return devices[0] ?? '';
}

function releasePreparedWeb() {
  if (preparedWeb) {
    preparedWeb.cancel();
    preparedWeb = null;
  }
}

export async function refreshAudioDevices(): Promise<void> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const devices = await invoke<string[]>('recorder_list_audio_devices');
      const list = Array.isArray(devices) ? devices : [];
      state = {
        ...state,
        audioDevices: list,
        selectedAudioDevice: pickPreferredMic(list, state.selectedAudioDevice),
      };
      persistPrefs(state);
      emit();
    } catch {
      /* keep existing list */
    }
    return;
  }

  const list = await listWebAudioDevices();
  if (list.length > 0) {
    state = {
      ...state,
      audioDevices: list,
      selectedAudioDevice: pickPreferredMic(list, state.selectedAudioDevice),
    };
    persistPrefs(state);
    emit();
  }
}

export function getRecorderSnapshot(): RecorderSnapshot {
  return state;
}

export function subscribeRecorder(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function updateRecorderPrefs(patch: Partial<PersistedRecorderPrefs>): void {
  if (
    state.recording ||
    state.starting ||
    state.countdown !== null ||
    state.savePhase === 'finalizing' ||
    state.savePhase === 'saving'
  ) {
    return;
  }
  state = {
    ...state,
    ...(patch.includeMic !== undefined ? { includeMic: patch.includeMic } : {}),
    ...(patch.noiseRemoval !== undefined ? { noiseRemoval: patch.noiseRemoval } : {}),
    ...(patch.volumePct !== undefined ? { volumePct: clampVolumePercent(patch.volumePct) } : {}),
    ...(patch.selectedAudioDevice !== undefined
      ? { selectedAudioDevice: patch.selectedAudioDevice }
      : {}),
    ...(patch.fps !== undefined ? { fps: patch.fps === 60 ? 60 : 30 } : {}),
    ...(patch.countdownEnabled !== undefined
      ? { countdownEnabled: patch.countdownEnabled }
      : {}),
    notice: null,
  };
  persistPrefs(state);
  emit();
}

export function cancelCountdown(): void {
  startToken++;
  clearCountdown();
  clearGoTimer();
  clearMeter();
  releasePreparedWeb();
  if (state.countdown !== null || state.starting || state.showGo) {
    state = { ...state, countdown: null, starting: false, showGo: false, notice: null };
    emit();
  }
}

async function beginNativeCapture(token: number): Promise<'started' | 'fallback-web' | 'failed'> {
  try {
    const [{ invoke }, { listen }] = await Promise.all([
      import('@tauri-apps/api/core'),
      import('@tauri-apps/api/event'),
    ]);

    if (!unlistenProgress) {
      unlistenProgress = await listen<{
        phase: RecorderSavePhase | 'cancelled';
        percent: number;
        message: string;
        path?: string | null;
      }>('mindforge:recorder-progress', (evt) => {
        const { phase, percent, message, path } = evt.payload;
        if (phase === 'cancelled') {
          state = { ...state, savePhase: 'idle', saveProgress: 0, notice: null };
          emit();
          return;
        }
        state = {
          ...state,
          savePhase: phase,
          saveProgress: Math.max(0, Math.min(100, percent)),
          ...(path ? { lastSavedPath: path } : {}),
          notice: phase === 'saved' ? null : message || null,
        };
        emit();
        if (phase === 'saved' || phase === 'error') {
          scheduleProgressReset(phase === 'saved' ? 6000 : 5000);
        }
      });
    }

    state = { ...state, starting: true, notice: 'Starting…' };
    emit();

    await invoke('recorder_start', {
      args: {
        includeMic: state.includeMic,
        noiseRemoval: state.noiseRemoval,
        volumePercent: state.volumePct,
        fps: state.fps,
        audioDevice: state.selectedAudioDevice || null,
      },
    });

    if (token !== startToken) {
      void invoke('recorder_stop_and_save', { saveDir: null }).catch(() => {});
      return 'failed';
    }

    nativeActive = true;
    setBeforeUnloadGuard(true);
    state = {
      ...state,
      starting: false,
      recording: true,
      paused: false,
      elapsedSec: 0,
      hasLiveMeter: false,
      micLevel: 0,
      notice: null,
    };
    if (!state.includeMic) playCountdownCue('go');
    emit();
    flashGo();
    startTimer();
    return 'started';
  } catch (err) {
    const msg = String(err ?? '');
    if (msg.includes('FFMPEG_NOT_FOUND')) {
      return 'fallback-web';
    }
    state = {
      ...state,
      starting: false,
      recording: false,
      paused: false,
      elapsedSec: 0,
      savePhase: 'error',
      saveProgress: 100,
      notice: shortError(err, 'Capture failed'),
    };
    emit();
    scheduleProgressReset(5000);
    return 'failed';
  }
}

async function prepareWebCapture(token: number): Promise<boolean> {
  releasePreparedWeb();
  state = { ...state, starting: true, notice: 'Select screen…' };
  emit();

  try {
    const prepared = await prepareIdeRecording({
      includeMic: state.includeMic,
      noiseRemoval: state.noiseRemoval,
      volumePercent: state.volumePct,
      fps: state.fps,
      audioDevice: state.selectedAudioDevice || undefined,
      onUnexpectedStop: (blob, ext, reason) => {
        clearTimer();
        clearGoTimer();
        clearMeter();
        webSession = null;
        state = {
          ...state,
          recording: false,
          starting: false,
          showGo: false,
          paused: false,
          elapsedSec: 0,
          notice: reason,
        };
        emit();
        if (blob.size > 0) void saveWebBlobWithProgress(blob, ext);
      },
    });

    if (token !== startToken) {
      prepared.cancel();
      return false;
    }

    preparedWeb = prepared;
    state = { ...state, starting: false, notice: null };
    void refreshAudioDevices();
    startMeter();
    emit();
    return true;
  } catch (err) {
    if (token !== startToken) return false;
    state = {
      ...state,
      starting: false,
      recording: false,
      paused: false,
      elapsedSec: 0,
      notice: shortError(err, 'Capture cancelled'),
    };
    emit();
    return false;
  }
}

function commitPreparedWebStart() {
  const prepared = preparedWeb;
  preparedWeb = null;
  if (!prepared) return;

  try {
    webSession = prepared.start();
    if (!state.includeMic) playCountdownCue('go');
    state = {
      ...state,
      starting: false,
      countdown: null,
      recording: true,
      paused: false,
      elapsedSec: 0,
      notice: null,
    };
    startMeter();
    emit();
    flashGo();
    startTimer();
  } catch (err) {
    prepared.cancel();
    clearMeter();
    state = {
      ...state,
      starting: false,
      countdown: null,
      recording: false,
      paused: false,
      elapsedSec: 0,
      notice: shortError(err, 'Capture failed'),
    };
    emit();
  }
}

function runCountdown(onComplete: () => void) {
  clearCountdown();
  setEscapeGuard(true);
  state = {
    ...state,
    savePhase: 'idle',
    saveProgress: 0,
    paused: false,
    showGo: false,
    notice: null,
    countdown: 3,
  };
  playCountdownCue('tick');
  emit();

  countdownTimerId = window.setInterval(() => {
    const next = (state.countdown ?? 1) - 1;
    if (next <= 0) {
      clearCountdown();
      state = { ...state, countdown: null };
      emit();
      onComplete();
      return;
    }
    state = { ...state, countdown: next };
    playCountdownCue('tick');
    emit();
  }, 1000);
}

export async function startGlobalRecording(): Promise<void> {
  if (
    state.recording ||
    state.starting ||
    state.countdown !== null ||
    state.savePhase === 'finalizing' ||
    state.savePhase === 'saving'
  ) {
    return;
  }
  const token = ++startToken;
  clearResetTimer();
  clearCountdown();
  clearGoTimer();
  clearMeter();

  if (isTauriRuntime()) {
    const launchNative = async () => {
      if (token !== startToken) return;
      const result = await beginNativeCapture(token);
      if (result === 'fallback-web' && token === startToken) {
        const ready = await prepareWebCapture(token);
        if (ready && token === startToken) commitPreparedWebStart();
      }
    };

    if (!state.countdownEnabled) {
      state = { ...state, savePhase: 'idle', saveProgress: 0, paused: false, notice: null };
      emit();
      await launchNative();
      return;
    }

    runCountdown(() => {
      void launchNative();
    });
    return;
  }

  // Web runtime: acquire screen + mic & warm AudioContext BEFORE countdown so "GO" is instant!
  const ready = await prepareWebCapture(token);
  if (!ready || token !== startToken) return;

  if (!state.countdownEnabled) {
    commitPreparedWebStart();
    return;
  }

  runCountdown(() => {
    if (token !== startToken) {
      releasePreparedWeb();
      clearMeter();
      return;
    }
    commitPreparedWebStart();
  });
}

export async function toggleMicGlobal(): Promise<void> {
  if (state.savePhase === 'finalizing' || state.savePhase === 'saving') return;
  const next = !state.includeMic;
  state = { ...state, includeMic: next, micLevel: next ? state.micLevel : 0, notice: null };
  persistPrefs(state);
  emit();

  if (preparedWeb) {
    preparedWeb.setMicEnabled(next);
  }

  if (!state.recording) return;

  if (nativeActive && isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('recorder_set_mic_enabled', { enabled: next });
    } catch (err) {
      state = { ...state, notice: shortError(err, 'Mic toggle failed') };
      emit();
    }
    return;
  }

  if (webSession) {
    webSession.setMicEnabled(next);
  }
}

export async function togglePauseGlobalRecording(): Promise<void> {
  if (!state.recording) return;
  const nextPaused = !state.paused;

  if (nativeActive && isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke(nextPaused ? 'recorder_pause' : 'recorder_resume');
      state = { ...state, paused: nextPaused };
      emit();
    } catch (err) {
      state = { ...state, notice: shortError(err, nextPaused ? 'Pause failed' : 'Resume failed') };
      emit();
    }
    return;
  }

  if (webSession) {
    if (nextPaused) webSession.pause();
    else webSession.resume();
    state = { ...state, paused: nextPaused, micLevel: nextPaused ? 0 : state.micLevel };
    emit();
  }
}

async function saveWebBlobWithProgress(blob: Blob, extension: 'mp4' | 'webm'): Promise<void> {
  state = { ...state, savePhase: 'saving', saveProgress: 50, notice: null };
  emit();
  const saved = await saveRecordingBlob(blob, extension);
  if (saved) {
    state = { ...state, savePhase: 'saved', saveProgress: 100, notice: null };
    emit();
    scheduleProgressReset(5000);
  } else {
    state = { ...state, savePhase: 'idle', saveProgress: 0, notice: null };
    emit();
  }
}

export async function stopGlobalRecording(): Promise<void> {
  startToken++;
  clearTimer();
  clearCountdown();
  clearGoTimer();
  clearMeter();
  releasePreparedWeb();

  if (nativeActive && isTauriRuntime()) {
    nativeActive = false;
    setBeforeUnloadGuard(false);
    state = {
      ...state,
      recording: false,
      starting: false,
      showGo: false,
      paused: false,
      countdown: null,
      elapsedSec: 0,
      savePhase: 'finalizing',
      saveProgress: 12,
      notice: 'Finalizing…',
    };
    emit();
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const customDir = getAppConfig<string>(RECORDING_SAVE_DIR_KEY, '');
      const savedPath = await invoke<string | null>('recorder_stop_and_save', {
        saveDir: customDir && customDir.trim() ? customDir.trim() : null,
      });
      if (savedPath) {
        state = { ...state, lastSavedPath: savedPath };
        emit();
      }
    } catch (err) {
      state = {
        ...state,
        savePhase: 'error',
        saveProgress: 100,
        notice: shortError(err, 'Save failed'),
      };
      emit();
      scheduleProgressReset(5000);
    }
    return;
  }

  const active = webSession;
  webSession = null;
  state = {
    ...state,
    recording: false,
    starting: false,
    showGo: false,
    paused: false,
    countdown: null,
    elapsedSec: 0,
  };
  emit();
  if (!active) return;
  state = { ...state, savePhase: 'finalizing', saveProgress: 20, notice: 'Finalizing…' };
  emit();
  const blob = await active.stop();
  if (blob.size > 0) {
    await saveWebBlobWithProgress(blob, active.extension);
  } else {
    state = { ...state, savePhase: 'idle', saveProgress: 0, notice: null };
    emit();
  }
}

export async function openLastSavedFolder(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const customDir = getAppConfig<string>(RECORDING_SAVE_DIR_KEY, '');
    const target = state.lastSavedPath || customDir || '';
    await invoke('recorder_open_folder', { path: target });
  } catch {
    /* ignore */
  }
}

/** Test-only helper to reset in-memory preferences cleanly. */
export function _resetRecorderStoreForTest(): void {
  startToken++;
  clearTimer();
  clearCountdown();
  clearGoTimer();
  clearMeter();
  clearResetTimer();
  releasePreparedWeb();
  setBeforeUnloadGuard(false);
  webSession = null;
  nativeActive = false;
  state = {
    ...DEFAULT_PREFS,
    audioDevices: [],
    countdown: null,
    starting: false,
    showGo: false,
    recording: false,
    paused: false,
    elapsedSec: 0,
    micLevel: 0,
    hasLiveMeter: false,
    savePhase: 'idle',
    saveProgress: 0,
    lastSavedPath: null,
    notice: null,
  };
  emit();
}
