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

class MechanicalSoundEngine {
  private ctx: AudioContext | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private varIdx = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private getBuffer(profile: Exclude<SoundProfile, 'off'>, pitch: number): AudioBuffer | null {
    const ctx = this.ensureContext();
    if (!ctx) return null;
    const key = `${profile}_${pitch}`;
    const cached = this.buffers.get(key);
    if (cached) return cached;

    const sr = 22050;
    const durSec =
      profile === 'thocky' ? 0.048 :
      profile === 'clacky' ? 0.030 :
      profile === 'creamy' ? 0.038 :
      profile === 'marbly' ? 0.036 :
      profile === 'poppy' ? 0.032 : 0.026;
    const len = Math.floor(durSec * sr);
    const buffer = ctx.createBuffer(1, len, sr);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let sample = 0;
      if (profile === 'thocky') {
        const f = 110 * pitch;
        const env = Math.exp(-t * 85);
        sample = (Math.sin(2 * Math.PI * f * t) * 0.7 + Math.sin(2 * Math.PI * f * 0.55 * t) * 0.5 + Math.sin(2 * Math.PI * f * 1.8 * t) * 0.2) * env * 0.45;
      } else if (profile === 'clacky') {
        const f = 880 * pitch;
        const env = Math.exp(-t * 140);
        sample = (Math.sin(2 * Math.PI * f * t) * 0.6 + Math.sin(2 * Math.PI * f * 1.5 * t) * 0.35 + Math.sin(2 * Math.PI * f * 2.2 * t) * 0.2) * env * 0.38;
      } else if (profile === 'creamy') {
        const f = 620 * pitch;
        const attack = Math.min(t / 0.003, 1);
        const env = attack * Math.exp(-t * 90);
        sample = (Math.sin(2 * Math.PI * f * t) * 0.8 + Math.sin(2 * Math.PI * f * 1.95 * t) * 0.35) * env * 0.42;
      } else if (profile === 'marbly') {
        const f1 = 1750 * pitch;
        const f2 = 2420 * pitch;
        const env = Math.exp(-t * 110);
        sample = (Math.sin(2 * Math.PI * f1 * t) * 0.55 + Math.sin(2 * Math.PI * f2 * t) * 0.45) * env * 0.35;
      } else if (profile === 'poppy') {
        const env = Math.exp(-t * 125);
        const sweep = (950 - 670 * Math.min(t / 0.025, 1)) * pitch;
        sample = Math.sin(2 * Math.PI * sweep * t) * env * 0.45;
      } else {
        const snap = Math.exp(-t * 350);
        const body = Math.exp(-t * 110);
        sample = (Math.sin(2 * Math.PI * 3400 * pitch * t) * snap * 0.7 + Math.sin(2 * Math.PI * 600 * pitch * t) * body * 0.4) * 0.42;
      }
      data[i] = Math.max(-1, Math.min(1, sample));
    }

    this.buffers.set(key, buffer);
    return buffer;
  }

  public play(profile: SoundProfile): void {
    if (profile === 'off') return;
    const pitches = [1.0, 0.96, 1.04];
    this.varIdx = (this.varIdx + 1) % pitches.length;
    const buf = this.getBuffer(profile, pitches[this.varIdx]);
    if (!buf || !this.ctx) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.ctx.destination);
    src.start();
  }
}

export const soundEngine = new MechanicalSoundEngine();
