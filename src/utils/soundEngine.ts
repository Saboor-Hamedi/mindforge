import { SoundProfile } from '../types';

export const SOUND_PROFILES: Array<{ id: SoundProfile; name: string; description: string }> = [
  { id: 'off', name: 'Off', description: 'Silent typing' },
  { id: 'thocky', name: 'Thocky', description: 'Deep, muted, low-pitched satisfying thud' },
  { id: 'clacky', name: 'Clacky', description: 'Sharper, crisp bottom-out sound' },
  { id: 'creamy', name: 'Creamy', description: 'Smooth marble-like pop (popular in ASMR)' },
  { id: 'marbly', name: 'Marbly', description: 'Bright, resonant tapping glass sound' },
  { id: 'poppy', name: 'Poppy', description: 'Bright & snappy with a distinct bubbly pop' },
  { id: 'clicky', name: 'Clicky', description: 'Sharp mechanical click with click-bar action' },
];

export type KeySoundKind = 'type' | 'move' | 'delete' | 'enter';

export interface PlaySoundOptions {
  kind?: KeySoundKind;
  isRepeat?: boolean;
}

export function parseSoundProfile(raw: string): SoundProfile | null {
  const s = raw.trim().toLowerCase();
  const map: Record<string, SoundProfile> = {
    off: 'off',
    none: 'off',
    silent: 'off',
    thocky: 'thocky',
    thock: 'thocky',
    clacky: 'clacky',
    clack: 'clacky',
    creamy: 'creamy',
    cream: 'creamy',
    marbly: 'marbly',
    marble: 'marbly',
    poppy: 'poppy',
    pop: 'poppy',
    clicky: 'clicky',
    click: 'clicky',
  };
  return map[s] ?? null;
}

const PITCH_VARIANTS = [1.0, 0.965, 1.035, 0.985, 1.02];

class MechanicalSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private varIdx = 0;
  private lastPlayedAt = 0;
  private unlockBound = false;
  private activeProfile: SoundProfile = 'off';

  constructor() {
    this.bindGestureUnlock();
  }

  private bindGestureUnlock(): void {
    if (typeof window === 'undefined' || this.unlockBound) return;
    this.unlockBound = true;

    const unlock = () => {
      const ctx = this.ensureContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        void ctx.resume().then(() => {
          if (this.activeProfile !== 'off') {
            this.prebakeProfile(this.activeProfile);
          }
        });
      } else if (this.activeProfile !== 'off') {
        this.prebakeProfile(this.activeProfile);
      }
      if (ctx.state === 'running') {
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
        window.removeEventListener('mousedown', unlock, true);
      }
    };

    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('keydown', unlock, { capture: true, passive: true });
    window.addEventListener('mousedown', unlock, { capture: true, passive: true });
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx({ latencyHint: 'interactive' });
      } catch {
        this.ctx = new AudioCtx();
      }
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.92;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -16;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 6;
      this.compressor.attack.value = 0.002;
      this.compressor.release.value = 0.05;

      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  private prebakeProfile(profile: Exclude<SoundProfile, 'off'>): void {
    for (const pitch of PITCH_VARIANTS) {
      this.getBuffer(profile, pitch);
    }
  }

  public prime(profile: SoundProfile): void {
    this.activeProfile = profile;
    if (profile === 'off') return;
    if (this.ctx && this.ctx.state === 'running') {
      this.prebakeProfile(profile);
    }
  }

  private getBuffer(profile: Exclude<SoundProfile, 'off'>, pitch: number): AudioBuffer | null {
    const ctx = this.ensureContext();
    if (!ctx) return null;
    const key = `${profile}_${pitch.toFixed(3)}`;
    const cached = this.buffers.get(key);
    if (cached) return cached;

    const sr = ctx.sampleRate || 44100;
    const durSec =
      profile === 'thocky'
        ? 0.044
        : profile === 'clacky'
          ? 0.028
          : profile === 'creamy'
            ? 0.036
            : profile === 'marbly'
              ? 0.034
              : profile === 'poppy'
                ? 0.03
                : 0.024;
    const len = Math.max(1, Math.floor(durSec * sr));
    const buffer = ctx.createBuffer(1, len, sr);
    const data = buffer.getChannelData(0);

    // Deterministic subtle transient noise for authentic switch feel without harshness
    let seed = Math.floor(pitch * 10000);
    const nextNoise = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 0xffffffff) * 2 - 1;
    };

    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const attack = Math.min(t / 0.0012, 1);
      const transient = nextNoise() * Math.exp(-t * 520) * 0.14;
      let sample = 0;

      if (profile === 'thocky') {
        const f = 115 * pitch;
        const env = attack * Math.exp(-t * 92);
        sample =
          (Math.sin(2 * Math.PI * f * t) * 0.68 +
            Math.sin(2 * Math.PI * f * 0.56 * t) * 0.48 +
            Math.sin(2 * Math.PI * f * 1.85 * t) * 0.18) *
            env *
            0.46 +
          transient * 0.55;
      } else if (profile === 'clacky') {
        const f = 910 * pitch;
        const env = attack * Math.exp(-t * 148);
        sample =
          (Math.sin(2 * Math.PI * f * t) * 0.58 +
            Math.sin(2 * Math.PI * f * 1.52 * t) * 0.34 +
            Math.sin(2 * Math.PI * f * 2.25 * t) * 0.18) *
            env *
            0.38 +
          transient * 0.85;
      } else if (profile === 'creamy') {
        const f = 610 * pitch;
        const smoothAttack = Math.min(t / 0.0024, 1);
        const env = smoothAttack * Math.exp(-t * 95);
        sample =
          (Math.sin(2 * Math.PI * f * t) * 0.78 +
            Math.sin(2 * Math.PI * f * 1.92 * t) * 0.32) *
            env *
            0.42 +
          transient * 0.35;
      } else if (profile === 'marbly') {
        const f1 = 1720 * pitch;
        const f2 = 2380 * pitch;
        const env = attack * Math.exp(-t * 116);
        sample =
          (Math.sin(2 * Math.PI * f1 * t) * 0.54 +
            Math.sin(2 * Math.PI * f2 * t) * 0.44) *
            env *
            0.34 +
          transient * 0.5;
      } else if (profile === 'poppy') {
        const env = attack * Math.exp(-t * 130);
        const sweep = (960 - 670 * Math.min(t / 0.024, 1)) * pitch;
        sample = Math.sin(2 * Math.PI * sweep * t) * env * 0.44 + transient * 0.45;
      } else {
        const snap = Math.exp(-t * 360);
        const body = Math.exp(-t * 115);
        sample =
          (Math.sin(2 * Math.PI * 3380 * pitch * t) * snap * 0.68 +
            Math.sin(2 * Math.PI * 610 * pitch * t) * body * 0.38) *
            0.4 +
          transient * 0.9;
      }
      data[i] = Math.max(-1, Math.min(1, sample));
    }

    this.buffers.set(key, buffer);
    return buffer;
  }

  private dispatchBuffer(
    ctx: AudioContext,
    buf: AudioBuffer,
    kind: KeySoundKind,
    isRepeat: boolean
  ): void {
    const dest = this.masterGain ?? ctx.destination;
    const src = ctx.createBufferSource();
    src.buffer = buf;

    // Shape subtle tonal differences per key action (typing vs cursor glide vs enter/delete)
    let rate = 1.0;
    let gainScale = 1.0;
    if (kind === 'move') {
      rate = isRepeat ? 1.16 : 1.1;
      gainScale = isRepeat ? 0.44 : 0.56;
    } else if (kind === 'enter') {
      rate = 0.86;
      gainScale = 1.05;
    } else if (kind === 'delete') {
      rate = 0.92;
      gainScale = isRepeat ? 0.62 : 0.82;
    } else if (isRepeat) {
      gainScale = 0.72;
    }

    src.playbackRate.value = rate;

    if (gainScale !== 1.0) {
      const gain = ctx.createGain();
      gain.gain.value = gainScale;
      src.connect(gain);
      gain.connect(dest);
    } else {
      src.connect(dest);
    }

    // Schedule strictly at current hardware audio clock for 0ms artificial latency
    src.start(ctx.currentTime);
  }

  public play(profile: SoundProfile, options?: PlaySoundOptions): void {
    this.activeProfile = profile;
    if (profile === 'off') return;

    const kind: KeySoundKind = options?.kind ?? 'type';
    const isRepeat = Boolean(options?.isRepeat);

    // Crisp repeat cadence floor so rapid key-hold stays rhythmic and instantaneous
    const now = performance.now();
    const minGapMs = isRepeat ? (kind === 'move' ? 28 : 30) : 10;
    if (now - this.lastPlayedAt < minGapMs) return;
    this.lastPlayedAt = now;

    const ctx = this.ensureContext();
    if (!ctx) return;

    this.varIdx = (this.varIdx + 1) % PITCH_VARIANTS.length;
    const buf = this.getBuffer(profile, PITCH_VARIANTS[this.varIdx]);
    if (!buf) return;

    if (ctx.state === 'running') {
      this.dispatchBuffer(ctx, buf, kind, isRepeat);
      return;
    }

    // If AudioContext is still waking up on the very first gesture, resume immediately
    // and only play if it wakes within 90ms (never queue stale 1-2s delayed bursts!)
    const requestedAt = performance.now();
    void ctx.resume().then(() => {
      if (ctx.state === 'running' && performance.now() - requestedAt < 90) {
        this.dispatchBuffer(ctx, buf, kind, isRepeat);
      }
    });
  }
}

export const soundEngine = new MechanicalSoundEngine();
