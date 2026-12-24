import React, { useEffect, useImperativeHandle, useRef } from 'react';
import { CaretKind, ThemePalette } from '../types';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  glyph?: string;
}

export interface CaretHandle {
  /** Directly moves the GPU-composited caret on the exact same frame with ZERO React re-render */
  setPosition: (x: number, y: number, spawnBurst?: boolean) => void;
}

interface CaretCanvasProps {
  x: number;
  y: number;
  lineHeight: number;
  charWidth: number;
  visible: boolean;
  caretKind: CaretKind;
  animations: boolean;
  blink: boolean;
  smoothGlide?: boolean;
  isBlockMode: boolean;
  palette: ThemePalette;
  burstTick: number;
}

const MATRIX_GLYPHS = '01アイウエオカキクケコ∑λΔΩ';
const PARTICLE_CARETS = new Set<CaretKind>([
  'fire',
  'candle',
  'water',
  'snow',
  'ice',
  'electric',
  'matrix',
  'comet',
]);

function resolveCaretColor(kind: CaretKind, accent: string): string {
  if (kind === 'fire' || kind === 'candle') return '#FF7A29';
  if (kind === 'water') return '#38BDF8';
  if (kind === 'matrix') return '#22C55E';
  if (kind === 'ice' || kind === 'snow') return '#67E8F9';
  if (kind === 'electric') return '#93C5FD';
  return accent;
}

/**
 * Ultra-low-latency GPU-composited caret:
 * - Primary caret is a hardware-accelerated `translate3d` DOM element that snaps in < 0.2ms
 *   with ZERO React re-render and ZERO lerp drag.
 * - Optional particle canvas runs an on-demand rAF loop that automatically sleeps at 0% CPU
 *   whenever no particles are alive.
 */
export const CaretCanvas = React.forwardRef<CaretHandle, CaretCanvasProps>(
  (
    {
      x,
      y,
      lineHeight,
      charWidth,
      visible,
      caretKind,
      animations,
      blink,
      isBlockMode,
      palette,
      burstTick,
    },
    ref
  ) => {
    const caretElRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const particlesRef = useRef<Particle[]>([]);
    const trailRef = useRef<Array<{ x: number; y: number; alpha: number }>>([]);
    const posRef = useRef({ x, y });
    const rafRef = useRef<number | null>(null);
    const idleTimerRef = useRef<number | null>(null);

    const hasParticles = animations && PARTICLE_CARETS.has(caretKind);
    const color = resolveCaretColor(caretKind, palette.accent);
    const drawBlock = isBlockMode || caretKind === 'block';
    const drawUnderline = caretKind === 'underline';
    const caretH = Math.max(10, Math.round(lineHeight) - 4);
    const blockW = Math.max(Math.ceil(charWidth), 7);

    const propsRef = useRef({
      lineHeight,
      visible,
      caretKind,
      animations,
      blink,
      hasParticles,
      accent: palette.accent,
    });
    propsRef.current = {
      lineHeight,
      visible,
      caretKind,
      animations,
      blink,
      hasParticles,
      accent: palette.accent,
    };

    const kickParticleLoop = () => {
      if (rafRef.current !== null) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const step = () => {
        const parent = canvas.parentElement;
        if (parent) {
          const dpr = window.devicePixelRatio || 1;
          const w = parent.clientWidth;
          const h = parent.clientHeight;
          const targetW = Math.max(1, Math.floor(w * dpr));
          const targetH = Math.max(1, Math.floor(h * dpr));
          if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
            canvas.style.width = `${w}px`;
            canvas.style.height = `${h}px`;
          }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);
        }

        const s = propsRef.current;

        // Comet afterimage trail
        for (let i = trailRef.current.length - 1; i >= 0; i--) {
          const tr = trailRef.current[i];
          tr.alpha -= 0.09;
          if (tr.alpha <= 0) {
            trailRef.current.splice(i, 1);
          } else {
            ctx.globalAlpha = tr.alpha * 0.4;
            ctx.fillStyle = s.accent;
            ctx.fillRect(tr.x, tr.y + 2, 2.2, Math.max(8, s.lineHeight - 4));
          }
        }

        // Particles
        for (let i = particlesRef.current.length - 1; i >= 0; i--) {
          const p = particlesRef.current[i];
          p.x += p.vx;
          p.y += p.vy;
          if (s.caretKind === 'water') p.vy += 0.09;
          p.life -= 1 / p.maxLife;
          if (p.life <= 0) {
            particlesRef.current.splice(i, 1);
            continue;
          }
          ctx.globalAlpha = Math.max(0, p.life);
          ctx.fillStyle = p.color;
          if (p.glyph) {
            ctx.font = '10px monospace';
            ctx.fillText(p.glyph, p.x, p.y);
          } else {
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        ctx.globalAlpha = 1;

        if (particlesRef.current.length > 0 || trailRef.current.length > 0) {
          rafRef.current = window.requestAnimationFrame(step);
        } else {
          rafRef.current = null;
        }
      };

      rafRef.current = window.requestAnimationFrame(step);
    };

    const spawnParticlesAt = (nx: number, ny: number, prevX: number, prevY: number) => {
      const s = propsRef.current;
      if (!s.hasParticles || !s.visible) return;

      if (s.caretKind === 'comet') {
        trailRef.current.push({ x: prevX, y: prevY, alpha: 0.78 });
        if (trailRef.current.length > 10) trailRef.current.shift();
        kickParticleLoop();
        return;
      }

      const count = s.caretKind === 'fire' || s.caretKind === 'candle' ? 3 : 2;
      for (let i = 0; i < count; i++) {
        if (s.caretKind === 'fire' || s.caretKind === 'candle') {
          particlesRef.current.push({
            x: nx + (Math.random() - 0.5) * 4,
            y: ny + s.lineHeight * 0.68,
            vx: (Math.random() - 0.5) * 0.6,
            vy: -(0.75 + Math.random() * 1.15),
            life: 1,
            maxLife: 18 + Math.random() * 12,
            size: 1.4 + Math.random() * 1.6,
            color: i % 2 === 0 ? '#FF8A2B' : '#FFD166',
          });
        } else if (s.caretKind === 'water') {
          particlesRef.current.push({
            x: nx + (Math.random() - 0.5) * 5,
            y: ny + s.lineHeight * 0.75,
            vx: (Math.random() - 0.5) * 0.9,
            vy: -0.5 - Math.random() * 0.75,
            life: 1,
            maxLife: 20,
            size: 1.7,
            color: '#38BDF8',
          });
        } else if (s.caretKind === 'snow' || s.caretKind === 'ice') {
          particlesRef.current.push({
            x: nx + (Math.random() - 0.5) * 8,
            y: ny + Math.random() * s.lineHeight * 0.4,
            vx: (Math.random() - 0.5) * 0.5,
            vy: 0.35 + Math.random() * 0.65,
            life: 1,
            maxLife: 26,
            size: s.caretKind === 'ice' ? 2 : 1.6,
            color: s.caretKind === 'ice' ? '#67E8F9' : '#E2E8F0',
          });
        } else if (s.caretKind === 'matrix') {
          particlesRef.current.push({
            x: nx + (Math.random() - 0.5) * 6,
            y: ny + s.lineHeight * 0.5,
            vx: 0,
            vy: 0.8 + Math.random() * 0.9,
            life: 1,
            maxLife: 20,
            size: 10,
            color: '#22C55E',
            glyph: MATRIX_GLYPHS[Math.floor(Math.random() * MATRIX_GLYPHS.length)],
          });
        } else if (s.caretKind === 'electric') {
          particlesRef.current.push({
            x: nx,
            y: ny + s.lineHeight * 0.5,
            vx: (Math.random() - 0.5) * 2.8,
            vy: (Math.random() - 0.5) * 2.8,
            life: 1,
            maxLife: 10,
            size: 1.3,
            color: '#60A5FA',
          });
        }
      }
      if (particlesRef.current.length > 60) {
        particlesRef.current.splice(0, particlesRef.current.length - 60);
      }
      kickParticleLoop();
    };

    const applyTransformNow = (nx: number, ny: number, spawnBurst = false) => {
      const prev = posRef.current;
      const moved = Math.abs(prev.x - nx) > 0.25 || Math.abs(prev.y - ny) > 0.25;
      posRef.current = { x: nx, y: ny };

      const el = caretElRef.current;
      if (el) {
        el.style.transform = `translate3d(${Math.round(nx)}px, ${Math.round(ny) + 2}px, 0)`;
        if (moved || spawnBurst) {
          // Keep caret solid during rapid movement/typing, resume blink cleanly after 420ms idle
          el.classList.remove('mf-caret-blink');
          if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
          if (propsRef.current.blink) {
            idleTimerRef.current = window.setTimeout(() => {
              caretElRef.current?.classList.add('mf-caret-blink');
            }, 420);
          }
        }
      }

      if ((moved || spawnBurst) && propsRef.current.hasParticles) {
        spawnParticlesAt(nx, ny, prev.x, prev.y);
      }
    };

    useImperativeHandle(ref, () => ({
      setPosition: (nx: number, ny: number, spawnBurst = false) => {
        applyTransformNow(nx, ny, spawnBurst);
      },
    }));

    useEffect(() => {
      applyTransformNow(x, y, burstTick > 0);
    }, [x, y, burstTick]);

    useEffect(() => {
      return () => {
        if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
        if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
      };
    }, []);

    return (
      <>
        {/* Instant 0-frame GPU-composited caret */}
        <div
          ref={caretElRef}
          aria-hidden="true"
          className={`pointer-events-none absolute top-0 left-0 z-20 will-change-transform ${
            blink ? 'mf-caret-blink' : ''
          } ${caretKind === 'rainbow' ? 'mf-caret-rainbow' : ''} ${
            caretKind === 'heartbeat' ? 'mf-caret-pulse' : ''
          }`}
          style={{
            display: visible ? 'block' : 'none',
            transform: `translate3d(${Math.round(x)}px, ${Math.round(y) + 2}px, 0)`,
            width: drawBlock || drawUnderline ? `${blockW}px` : '2px',
            height: `${caretH}px`,
            borderRadius: drawBlock ? '2px' : '1px',
            backgroundColor: drawUnderline
              ? 'transparent'
              : drawBlock
              ? `${color}48`
              : color,
            border: drawBlock ? `1.5px solid ${color}` : 'none',
            borderBottom: drawUnderline ? `2.5px solid ${color}` : drawBlock ? `1.5px solid ${color}` : 'none',
            boxShadow:
              caretKind === 'neon' || caretKind === 'electric' || caretKind === 'fire'
                ? `0 0 8px ${color}88`
                : 'none',
          }}
        />

        {/* On-demand particle canvas (only rendered & active for particle caret styles) */}
        {hasParticles && (
          <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 z-20" />
        )}
      </>
    );
  }
);

CaretCanvas.displayName = 'CaretCanvas';
