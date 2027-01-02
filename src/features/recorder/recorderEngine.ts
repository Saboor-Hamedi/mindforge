/**
 * @file src/features/recorder/recorderEngine.ts
 * @description Production-grade, lightweight IDE screen recorder using native WebRTC
 * and Web Audio APIs. Zero idle CPU/memory overhead.
 *
 * Audio DSP Chain (when mic + denoise are enabled):
 *   Mic -> High-pass 85Hz (kills rumble/desk bumps)
 *       -> Low-pass 14kHz (cuts mic hiss)
 *       -> GainNode (0–300% smooth ramp)
 *       -> DynamicsCompressorNode (broadcast limiter, prevents 300% clipping)
 *
 * Fault Tolerance:
 *   - `videoTrack.ended` ("Stop sharing") gracefully finalizes & saves captured video.
 *   - `recorder.onerror` salvages all recorded chunks instead of losing the session.
 *   - `micTrack.ended` (unplugged mic) lets video capture continue uninterrupted.
 *   - `beforeunload` guards against accidental window close during active recording.
 */

export interface RecorderOptions {
  includeMic: boolean;
  noiseRemoval: boolean;
  /** Microphone gain percentage (0..300). 100 = unity gain. */
  volumePercent: number;
  fps?: 30 | 60;
  /** Called if the OS/browser ends capture externally or hits a fatal recorder error. */
  onUnexpectedStop?: (blob: Blob, extension: 'mp4' | 'webm', reason: string) => void;
}

export interface RecorderSession {
  stop: () => Promise<Blob>;
  pause: () => void;
  resume: () => void;
  setMicEnabled: (enabled: boolean) => void;
  getPartialBlob: () => Blob;
  mimeType: string;
  extension: 'mp4' | 'webm';
}

function pickBestMimeType(): { mimeType: string; extension: 'mp4' | 'webm' } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/mp4', extension: 'mp4' };
  }
  const candidates: Array<{ mimeType: string; extension: 'mp4' | 'webm' }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4' },
    { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', extension: 'mp4' },
    { mimeType: 'video/mp4', extension: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
  }
  return { mimeType: '', extension: 'mp4' };
}

/** Formats elapsed seconds into compact `MM:SS` (or `H:MM:SS` for long sessions). */
export function formatRecorderTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/** Clamps volume boost safely between 0% and 300%. */
export function clampVolumePercent(val: number): number {
  if (!Number.isFinite(val)) return 100;
  return Math.max(0, Math.min(300, Math.round(val)));
}

/** Start capturing the IDE window with optional studio-filtered, boosted microphone audio. */
export async function startIdeRecording(options: RecorderOptions): Promise<RecorderSession> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
    throw new Error('Screen recording is not supported in this runtime.');
  }

  const fps = options.fps ?? 60;
  const displayConstraints = {
    video: {
      frameRate: { ideal: fps, max: fps },
      displaySurface: 'browser',
    },
    audio: false,
    preferCurrentTab: true,
    selfBrowserSurface: 'include',
    surfaceSwitching: 'exclude',
  } as DisplayMediaStreamOptions;

  const displayStream = await navigator.mediaDevices.getDisplayMedia(displayConstraints);
  const videoTracks = displayStream.getVideoTracks();
  const tracks: MediaStreamTrack[] = [...videoTracks];

  let micStream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let stopped = false;
  let finalizedByStop = false;

  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    e.preventDefault();
    e.returnValue = 'A screen recording is currently active. Are you sure you want to leave?';
  };
  window.addEventListener('beforeunload', onBeforeUnload);

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    window.removeEventListener('beforeunload', onBeforeUnload);
    for (const t of displayStream.getTracks()) t.stop();
    if (micStream) {
      for (const t of micStream.getTracks()) t.stop();
    }
    if (audioCtx && audioCtx.state !== 'closed') {
      void audioCtx.close().catch(() => {});
    }
  };

  if (options.includeMic && navigator.mediaDevices.getUserMedia) {
    try {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          noiseSuppression: options.noiseRemoval,
          echoCancellation: options.noiseRemoval,
          autoGainControl: options.noiseRemoval,
        },
        video: false,
      });

      audioCtx = new AudioContext();
      const source = audioCtx.createMediaStreamSource(micStream);

      let chainTail: AudioNode = source;
      if (options.noiseRemoval) {
        // Remove low-end desk bumps / AC rumble (< 85 Hz)
        const highPass = audioCtx.createBiquadFilter();
        highPass.type = 'highpass';
        highPass.frequency.value = 85;
        highPass.Q.value = 0.707;

        // Trim harsh upper hiss (> 14 kHz)
        const lowPass = audioCtx.createBiquadFilter();
        lowPass.type = 'lowpass';
        lowPass.frequency.value = 14000;
        lowPass.Q.value = 0.707;

        chainTail.connect(highPass);
        highPass.connect(lowPass);
        chainTail = lowPass;
      }

      const gainNode = audioCtx.createGain();
      const targetGain = clampVolumePercent(options.volumePercent) / 100;
      gainNode.gain.setValueAtTime(targetGain, audioCtx.currentTime);

      // Broadcast peak limiter prevents distortion/clipping even at 300% boost
      const compressor = audioCtx.createDynamicsCompressor();
      compressor.threshold.value = -4;
      compressor.knee.value = 10;
      compressor.ratio.value = 12;
      compressor.attack.value = 0.002;
      compressor.release.value = 0.14;

      const dest = audioCtx.createMediaStreamDestination();
      chainTail.connect(gainNode);
      gainNode.connect(compressor);
      compressor.connect(dest);
      tracks.push(...dest.stream.getAudioTracks());

      // Never break video recording if user unplugs their microphone mid-session
      for (const mt of micStream.getAudioTracks()) {
        mt.addEventListener('ended', () => {
          // Silently continue video-only capture
        });
      }
    } catch {
      // Proceed cleanly with video-only if mic permission is denied or unavailable
    }
  }

  const combined = new MediaStream(tracks);
  const { mimeType, extension } = pickBestMimeType();
  const chunks: BlobPart[] = [];
  const resolvedType = mimeType || `video/${extension}`;

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(combined, {
      ...(mimeType ? { mimeType } : {}),
      videoBitsPerSecond: 8_000_000,
      audioBitsPerSecond: 192_000,
    });
  } catch (err) {
    cleanup();
    throw err;
  }

  const getPartialBlob = () => new Blob(chunks, { type: resolvedType });

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  // Recover gracefully if MediaRecorder throws mid-recording
  recorder.onerror = () => {
    if (finalizedByStop) return;
    finalizedByStop = true;
    const salvaged = getPartialBlob();
    cleanup();
    options.onUnexpectedStop?.(salvaged, extension, 'Recording interrupted — salvaged captured video.');
  };

  // Recover gracefully if user clicks browser "Stop sharing" outside the IDE
  const primaryVideo = videoTracks[0];
  if (primaryVideo) {
    primaryVideo.addEventListener('ended', () => {
      if (finalizedByStop) return;
      finalizedByStop = true;
      if (recorder.state !== 'inactive') {
        recorder.onstop = () => {
          const blob = getPartialBlob();
          cleanup();
          options.onUnexpectedStop?.(blob, extension, 'Capture ended — ready to save.');
        };
        try {
          recorder.stop();
        } catch {
          const salvaged = getPartialBlob();
          cleanup();
          options.onUnexpectedStop?.(salvaged, extension, 'Capture ended — salvaged captured video.');
        }
      } else {
        const blob = getPartialBlob();
        cleanup();
        options.onUnexpectedStop?.(blob, extension, 'Capture ended — ready to save.');
      }
    });
  }

  // 1000ms timeslice: 4x fewer main-thread callbacks than 250ms while preserving 1s crash recovery
  recorder.start(1000);

  const stop = () =>
    new Promise<Blob>((resolve) => {
      finalizedByStop = true;
      if (recorder.state === 'inactive') {
        cleanup();
        resolve(getPartialBlob());
        return;
      }
      recorder.onstop = () => {
        const blob = getPartialBlob();
        cleanup();
        resolve(blob);
      };
      try {
        recorder.stop();
      } catch {
        const salvaged = getPartialBlob();
        cleanup();
        resolve(salvaged);
      }
    });

  const pause = () => {
    try {
      if (recorder.state === 'recording') recorder.pause();
    } catch {
      /* ignore */
    }
  };

  const resume = () => {
    try {
      if (recorder.state === 'paused') recorder.resume();
    } catch {
      /* ignore */
    }
  };

  const setMicEnabled = (enabled: boolean) => {
    if (!micStream) return;
    for (const t of micStream.getAudioTracks()) {
      t.enabled = enabled;
    }
  };

  return { stop, pause, resume, setMicEnabled, getPartialBlob, mimeType: resolvedType, extension };
}

/** Save recorded blob anywhere using the native Save As picker (or download fallback). */
export async function saveRecordingBlob(blob: Blob, extension: 'mp4' | 'webm' = 'mp4'): Promise<boolean> {
  if (!blob || blob.size === 0) return false;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const suggestedName = `mindforge-recording-${stamp}.${extension}`;
  const picker = (window as unknown as {
    showSaveFilePicker?: (opts: {
      suggestedName: string;
      types: Array<{ description: string; accept: Record<string, string[]> }>;
    }) => Promise<{
      createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }>;
    }>;
  }).showSaveFilePicker;

  if (typeof picker === 'function') {
    try {
      const handle = await picker({
        suggestedName,
        types: [
          {
            description: extension === 'mp4' ? 'MP4 Video' : 'WebM Video',
            accept: extension === 'mp4' ? { 'video/mp4': ['.mp4'] } : { 'video/webm': ['.webm'] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return true;
    } catch {
      return false;
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
