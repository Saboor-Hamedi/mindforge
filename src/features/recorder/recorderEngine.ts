/**
 * @file src/features/recorder/recorderEngine.ts
 * @description Production-grade, lightweight IDE screen recorder using native WebRTC
 * and Web Audio APIs. Zero idle CPU/memory overhead.
 *
 * Startup Architecture (zero dead gap on "GO"):
 *   - `prepareIdeRecording()` acquires display + mic streams, warms and resumes the
 *     `AudioContext`, and wires the DSP chain + live RMS meter BEFORE the 3-2-1 countdown.
 *   - Calling `prepared.start()` invokes `MediaRecorder.start(500)` instantaneously so the
 *     very first syllable spoken on "GO" is captured cleanly.
 *
 * Audio DSP Chain (when mic is enabled):
 *   Mic (echoCancellation OFF so speech is never gated/muffled)
 *       -> [when noiseRemoval ON]: High-pass 80Hz -> Low-pass 14kHz -> subtle 3kHz clarity EQ
 *       -> Smooth speech compressor (ratio 3:1, threshold -18dB)
 *       -> GainNode (0–300% smooth ramp)
 *       -> Safety peak limiter (-1.5dB) preventing clipping even at 300% boost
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
  /** Optional preferred microphone label or deviceId. */
  audioDevice?: string;
  /** Called if the OS/browser ends capture externally or hits a fatal recorder error. */
  onUnexpectedStop?: (blob: Blob, extension: 'mp4' | 'webm', reason: string) => void;
}

export interface RecorderSession {
  stop: () => Promise<Blob>;
  pause: () => void;
  resume: () => void;
  setMicEnabled: (enabled: boolean) => void;
  setVolumePercent: (volumePercent: number) => void;
  getMicLevel: () => number;
  getPartialBlob: () => Blob;
  hasMic: boolean;
  mimeType: string;
  extension: 'mp4' | 'webm';
}

export interface PreparedRecorder {
  start: () => RecorderSession;
  cancel: () => void;
  setMicEnabled: (enabled: boolean) => void;
  setVolumePercent: (volumePercent: number) => void;
  getMicLevel: () => number;
  hasMic: boolean;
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

/** Lists web microphone labels when exposed by the browser (never prompts for permission). */
export async function listWebAudioDevices(): Promise<string[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    const seen = new Set<string>();
    const out: string[] = [];
    for (const d of all) {
      if (d.kind !== 'audioinput') continue;
      const label = d.label.trim();
      if (label && !seen.has(label)) {
        seen.add(label);
        out.push(label);
      }
    }
    return out;
  } catch {
    return [];
  }
}

async function resolvePreferredDeviceId(audioDevice?: string): Promise<string | undefined> {
  const desired = audioDevice?.trim();
  if (!desired || typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return undefined;
  }
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    const inputs = all.filter((d) => d.kind === 'audioinput');
    const exactId = inputs.find((d) => d.deviceId === desired);
    if (exactId) return exactId.deviceId;
    const lower = desired.toLowerCase();
    const exactLabel = inputs.find((d) => d.label.trim().toLowerCase() === lower);
    if (exactLabel) return exactLabel.deviceId;
    const partialLabel = inputs.find((d) => d.label.trim().toLowerCase().includes(lower));
    return partialLabel?.deviceId;
  } catch {
    return undefined;
  }
}

/**
 * Plays a subtle, crisp pre-recording cue (short soft sine blip).
 * Call only for countdown ticks (or `go` when mic is muted) so it never bleeds into the recording.
 */
let cueCtx: AudioContext | null = null;
export function playCountdownCue(kind: 'tick' | 'go' = 'tick'): void {
  if (typeof window === 'undefined') return;
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    if (!cueCtx || cueCtx.state === 'closed') {
      cueCtx = new Ctor();
    }
    if (cueCtx.state === 'suspended') {
      void cueCtx.resume().catch(() => {});
    }
    const now = cueCtx.currentTime;
    const osc = cueCtx.createOscillator();
    const gain = cueCtx.createGain();
    osc.type = 'sine';
    const freq = kind === 'go' ? 880 : 520;
    const dur = kind === 'go' ? 0.11 : 0.065;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(kind === 'go' ? 0.055 : 0.038, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(cueCtx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.01);
  } catch {
    /* ignore audio cue errors in restricted contexts */
  }
}

/**
 * Acquires screen + microphone capture and warms the Web Audio DSP graph BEFORE the countdown.
 * That eliminates the multi-second delay between clicking Start / seeing "GO" and actually
 * recording the user's voice.
 */
export async function prepareIdeRecording(options: RecorderOptions): Promise<PreparedRecorder> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
    throw new Error('Screen recording is not supported in this runtime.');
  }

  const fps = options.fps ?? 30;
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
  let gainNode: GainNode | null = null;
  let analyser: AnalyserNode | null = null;
  let analyserBuf: Float32Array<ArrayBuffer> | null = null;
  let micEnabled = options.includeMic;
  let hasMic = false;
  let cleaned = false;
  let started = false;
  let finalizedByStop = false;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    for (const t of displayStream.getTracks()) t.stop();
    if (micStream) {
      for (const t of micStream.getTracks()) t.stop();
    }
    if (audioCtx && audioCtx.state !== 'closed') {
      void audioCtx.close().catch(() => {});
    }
    analyser = null;
    analyserBuf = null;
    gainNode = null;
  };

  if (options.includeMic && navigator.mediaDevices.getUserMedia) {
    try {
      const deviceId = await resolvePreferredDeviceId(options.audioDevice);
      const audioConstraints: MediaTrackConstraints = {
        ...(deviceId ? { deviceId: { ideal: deviceId } } : {}),
        // Echo cancellation aggressively gates/muffles solo narration mics — keep it off.
        echoCancellation: false,
        noiseSuppression: options.noiseRemoval,
        autoGainControl: options.noiseRemoval,
        sampleRate: { ideal: 48000 },
        channelCount: { ideal: 1 },
      };
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: false,
      });

      audioCtx = new AudioContext({ sampleRate: 48000 });
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume().catch(() => {});
      }

      const source = audioCtx.createMediaStreamSource(micStream);
      let chainTail: AudioNode = source;

      if (options.noiseRemoval) {
        // Remove low-end desk bumps / AC rumble (< 80 Hz)
        const highPass = audioCtx.createBiquadFilter();
        highPass.type = 'highpass';
        highPass.frequency.value = 80;
        highPass.Q.value = 0.707;

        // Trim harsh upper hiss (> 14 kHz)
        const lowPass = audioCtx.createBiquadFilter();
        lowPass.type = 'lowpass';
        lowPass.frequency.value = 14000;
        lowPass.Q.value = 0.707;

        // Subtle vocal presence boost for crisp intelligibility
        const presence = audioCtx.createBiquadFilter();
        presence.type = 'peaking';
        presence.frequency.value = 3000;
        presence.Q.value = 1.3;
        presence.gain.value = 2.0;

        // Smooth broadcast speech compressor (gentle ratio preserves natural voice)
        const compressor = audioCtx.createDynamicsCompressor();
        compressor.threshold.value = -18;
        compressor.knee.value = 16;
        compressor.ratio.value = 3;
        compressor.attack.value = 0.008;
        compressor.release.value = 0.14;

        chainTail.connect(highPass);
        highPass.connect(lowPass);
        lowPass.connect(presence);
        presence.connect(compressor);
        chainTail = compressor;
      }

      gainNode = audioCtx.createGain();
      const targetGain = clampVolumePercent(options.volumePercent) / 100;
      gainNode.gain.setValueAtTime(targetGain, audioCtx.currentTime);

      // Transparent safety brickwall limiter prevents clipping even at 300% boost
      const limiter = audioCtx.createDynamicsCompressor();
      limiter.threshold.value = -1.5;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.05;

      // Lightweight RMS meter node for real-time mic level feedback
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.3;
      analyserBuf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));

      const dest = audioCtx.createMediaStreamDestination();
      chainTail.connect(gainNode);
      gainNode.connect(limiter);
      limiter.connect(analyser);
      limiter.connect(dest);
      tracks.push(...dest.stream.getAudioTracks());
      hasMic = micStream.getAudioTracks().length > 0;

      // Never break video recording if user unplugs their microphone mid-session
      for (const mt of micStream.getAudioTracks()) {
        mt.addEventListener('ended', () => {
          hasMic = false;
        });
      }
    } catch {
      // Proceed cleanly with video-only if mic permission is denied or unavailable
    }
  }

  const { mimeType, extension } = pickBestMimeType();
  const resolvedType = mimeType || `video/${extension}`;

  const setMicEnabled = (enabled: boolean) => {
    micEnabled = enabled;
    if (!micStream) return;
    for (const t of micStream.getAudioTracks()) {
      t.enabled = enabled;
    }
  };

  const setVolumePercent = (volumePercent: number) => {
    if (!gainNode || !audioCtx || audioCtx.state === 'closed') return;
    const targetGain = clampVolumePercent(volumePercent) / 100;
    gainNode.gain.setTargetAtTime(targetGain, audioCtx.currentTime, 0.015);
  };

  const getMicLevel = (): number => {
    if (!micEnabled || !hasMic || !analyser || !analyserBuf) return 0;
    analyser.getFloatTimeDomainData(analyserBuf);
    let sumSq = 0;
    for (let i = 0; i < analyserBuf.length; i++) {
      const sample = analyserBuf[i];
      sumSq += sample * sample;
    }
    const rms = Math.sqrt(sumSq / analyserBuf.length);
    // Boost visual response slightly so conversational speech sits nicely around 35-80%.
    return Math.max(0, Math.min(1, rms * 3.6));
  };

  const cancel = () => {
    if (started) return;
    cleanup();
  };

  const start = (): RecorderSession => {
    started = true;
    const combined = new MediaStream(tracks);
    const chunks: BlobPart[] = [];

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = 'A screen recording is currently active. Are you sure you want to leave?';
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    const teardown = () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      cleanup();
    };

    if (audioCtx && audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(combined, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: 8_000_000,
        audioBitsPerSecond: 192_000,
      });
    } catch (err) {
      teardown();
      throw err;
    }

    const getPartialBlob = () => new Blob(chunks, { type: resolvedType });

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onerror = () => {
      if (finalizedByStop) return;
      finalizedByStop = true;
      const salvaged = getPartialBlob();
      teardown();
      options.onUnexpectedStop?.(
        salvaged,
        extension,
        'Recording interrupted — salvaged captured video.'
      );
    };

    const primaryVideo = videoTracks[0];
    if (primaryVideo) {
      primaryVideo.addEventListener('ended', () => {
        if (finalizedByStop) return;
        finalizedByStop = true;
        if (recorder.state !== 'inactive') {
          recorder.onstop = () => {
            const blob = getPartialBlob();
            teardown();
            options.onUnexpectedStop?.(blob, extension, 'Capture ended — ready to save.');
          };
          try {
            recorder.stop();
          } catch {
            const salvaged = getPartialBlob();
            teardown();
            options.onUnexpectedStop?.(salvaged, extension, 'Capture ended — salvaged captured video.');
          }
        } else {
          const blob = getPartialBlob();
          teardown();
          options.onUnexpectedStop?.(blob, extension, 'Capture ended — ready to save.');
        }
      });
    }

    // 500ms timeslice flushes the opening syllable immediately while staying ultra-lightweight
    recorder.start(500);

    const stop = () =>
      new Promise<Blob>((resolve) => {
        finalizedByStop = true;
        if (recorder.state === 'inactive') {
          teardown();
          resolve(getPartialBlob());
          return;
        }
        recorder.onstop = () => {
          const blob = getPartialBlob();
          teardown();
          resolve(blob);
        };
        try {
          recorder.stop();
        } catch {
          const salvaged = getPartialBlob();
          teardown();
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

    return {
      stop,
      pause,
      resume,
      setMicEnabled,
      setVolumePercent,
      getMicLevel,
      getPartialBlob,
      hasMic,
      mimeType: resolvedType,
      extension,
    };
  };

  return {
    start,
    cancel,
    setMicEnabled,
    setVolumePercent,
    getMicLevel,
    hasMic,
    mimeType: resolvedType,
    extension,
  };
}

/** Start capturing the IDE window immediately with optional studio-filtered, boosted mic audio. */
export async function startIdeRecording(options: RecorderOptions): Promise<RecorderSession> {
  const prepared = await prepareIdeRecording(options);
  return prepared.start();
}

/** Save recorded blob anywhere using the native Save As picker (or download fallback). */
export async function saveRecordingBlob(
  blob: Blob,
  extension: 'mp4' | 'webm' = 'mp4'
): Promise<boolean> {
  if (!blob || blob.size === 0) return false;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const suggestedName = `mindforge-recording-${stamp}.${extension}`;
  const picker = (
    window as unknown as {
      showSaveFilePicker?: (opts: {
        suggestedName: string;
        types: Array<{ description: string; accept: Record<string, string[]> }>;
      }) => Promise<{
        createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }>;
      }>;
    }
  ).showSaveFilePicker;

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
