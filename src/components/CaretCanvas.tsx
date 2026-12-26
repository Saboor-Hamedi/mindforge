import React, { useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react';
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

interface TrailSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  color: string;
}

export interface CaretHandle {
  /** Directly moves the GPU-composited caret on the exact same frame with ZERO React re-render */
  setPosition: (x: number, y: number, spawnBurst?: boolean, animate?: boolean) => void;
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
  isBlockMode: boolean;
  palette: ThemePalette;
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
 * Pixel-exact, full-line-height GPU-composited caret:
 * - Exact 1:1 height with lineHeight (matches line highlight and visual selection with zero shrinkage).
 * - Position is owned exclusively by imperative `translate3d` DOM updates (never overwritten by React re-renders).
 * - Frame-paced subtle particle & comet trail loop that stays buttery-smooth under rapid key-hold.
 */
export const CaretCanvas = React.memo(
  React.forwardRef<CaretHandle, CaretCanvasProps>(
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
      },
      ref
    ) => {
      const caretElRef = useRef<HTMLDivElement | null>(null);
      const blinkElRef = useRef<HTMLDivElement | null>(null);
      const canvasRef = useRef<HTMLCanvasElement | null>(null);
      const particlesRef = useRef<Particle[]>([]);
      const trailsRef = useRef<TrailSegment[]>([]);
      const posRef = useRef({ x, y });
      const rafRef = useRef<number | null>(null);
      const idleTimerRef = useRef<number | null>(null);
      const lastSpawnTsRef = useRef<number>(0);

      const hasParticles = animations && PARTICLE_CARETS.has(caretKind);
      const color = resolveCaretColor(caretKind, palette.accent);
      const drawBlock = isBlockMode || caretKind === 'block';
      const drawUnderline = caretKind === 'underline';
      const caretH = Math.max(12, Math.round(lineHeight));
      const blockW = Math.max(Math.round(charWidth * 100) / 100, 7);

      const propsRef = useRef({
        lineHeight,
        visible,
        caretKind,
        blink,
        hasParticles,
        accent: palette.accent,
      });
      propsRef.current = {
        lineHeight,
        visible,
        caretKind,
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

          // Subtle motion comet trail segments
          for (let i = trailsRef.current.length - 1; i >= 0; i--) {
            const seg = trailsRef.current[i];
            seg.life -= 0.14;
            if (seg.life <= 0) {
              trailsRef.current.splice(i, 1);
              continue;
            }
            ctx.globalAlpha = Math.max(0, seg.life * 0.45);
            ctx.strokeStyle = seg.color;
            ctx.lineWidth = Math.max(1.5, s.lineHeight * 0.45 * seg.life);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(seg.x1, seg.y1);
            ctx.lineTo(seg.x2, seg.y2);
            ctx.stroke();
          }

          // Subtle micro-particles
          for (let i = particlesRef.current.length - 1; i >= 0; i--) {
            const p = particlesRef.current[i];
            p.x += p.vx;
            p.y += p.vy;
            if (s.caretKind === 'water') p.vy += 0.08;
            p.life -= 1 / p.maxLife;
            if (p.life <= 0) {
              particlesRef.current.splice(i, 1);
              continue;
            }
            ctx.globalAlpha = Math.max(0, p.life * 0.85);
            ctx.fillStyle = p.color;
            if (p.glyph) {
              ctx.font = '10px monospace';
              ctx.fillText(p.glyph, p.x, p.y);
            } else {
              ctx.beginPath();
              ctx.arc(p.x, p.y, Math.max(0.4, p.size * p.life), 0, Math.PI * 2);
              ctx.fill();
            }
          }

          ctx.globalAlpha = 1;
          if (particlesRef.current.length > 0 || trailsRef.current.length > 0) {
            rafRef.current = window.requestAnimationFrame(step);
          } else {
            rafRef.current = null;
          }
        };

        rafRef.current = window.requestAnimationFrame(step);
      };

      const spawnParticlesAt = (px: number, py: number, nx: number, ny: number) => {
        const s = propsRef.current;
        if (!s.hasParticles || !s.visible) return;

        // Subtle comet trail runs immediately on every move for fluid tracking
        if (s.caretKind === 'comet') {
          const dist = Math.hypot(nx - px, ny - py);
          if (dist > 1 && dist < 240) {
            trailsRef.current.push({
              x1: px + 1,
              y1: py + s.lineHeight * 0.5,
              x2: nx + 1,
              y2: ny + s.lineHeight * 0.5,
              life: 1,
              color: s.accent,
            });
            if (trailsRef.current.length > 14) {
              trailsRef.current.splice(0, trailsRef.current.length - 14);
            }
            kickParticleLoop();
          }
          return;
        }

        // Frame-pace particle bursts so fast key-hold stays silky and never clumps
        const now = performance.now();
        if (now - lastSpawnTsRef.current < 16) return;
        lastSpawnTsRef.current = now;

        const count = s.caretKind === 'fire' || s.caretKind === 'candle' ? 2 : 1;
        for (let i = 0; i < count; i++) {
          if (s.caretKind === 'fire' || s.caretKind === 'candle') {
            particlesRef.current.push({
              x: nx + (Math.random() - 0.5) * 4,
              y: ny + s.lineHeight * 0.68,
              vx: (Math.random() - 0.5) * 0.55,
              vy: -(0.7 + Math.random() * 0.95),
              life: 1,
              maxLife: 14 + Math.random() * 8,
              size: 1.3 + Math.random() * 1.2,
              color: i % 2 === 0 ? '#FF8A2B' : '#FFD166',
            });
          } else if (s.caretKind === 'water') {
            particlesRef.current.push({
              x: nx + (Math.random() - 0.5) * 4,
              y: ny + s.lineHeight * 0.72,
              vx: (Math.random() - 0.5) * 0.7,
              vy: -0.45 - Math.random() * 0.5,
              life: 1,
              maxLife: 16,
              size: 1.5,
              color: '#38BDF8',
            });
          } else if (s.caretKind === 'snow' || s.caretKind === 'ice') {
            particlesRef.current.push({
              x: nx + (Math.random() - 0.5) * 6,
              y: ny + Math.random() * s.lineHeight * 0.4,
              vx: (Math.random() - 0.5) * 0.45,
              vy: 0.35 + Math.random() * 0.55,
              life: 1,
              maxLife: 20,
              size: s.caretKind === 'ice' ? 1.6 : 1.4,
              color: s.caretKind === 'ice' ? '#67E8F9' : '#E2E8F0',
            });
          } else if (s.caretKind === 'matrix') {
            particlesRef.current.push({
              x: nx + (Math.random() - 0.5) * 5,
              y: ny + s.lineHeight * 0.5,
              vx: 0,
              vy: 0.75 + Math.random() * 0.75,
              life: 1,
              maxLife: 16,
              size: 10,
              color: '#22C55E',
              glyph: MATRIX_GLYPHS[Math.floor(Math.random() * MATRIX_GLYPHS.length)],
            });
          } else if (s.caretKind === 'electric') {
            particlesRef.current.push({
              x: nx,
              y: ny + s.lineHeight * 0.5,
              vx: (Math.random() - 0.5) * 2.4,
              vy: (Math.random() - 0.5) * 2.4,
              life: 1,
              maxLife: 9,
              size: 1.15,
              color: '#60A5FA',
            });
          }
        }
        if (particlesRef.current.length > 42) {
          particlesRef.current.splice(0, particlesRef.current.length - 42);
        }
        kickParticleLoop();
      };

      const applyTransformNow = (nx: number, ny: number, spawnBurst = false, animate = false) => {
        const prev = posRef.current;
        const dist = Math.hypot(nx - prev.x, ny - prev.y);
        const moved = dist > 0.25;
        posRef.current = { x: nx, y: ny };

        const el = caretElRef.current;
        const blinkEl = blinkElRef.current;
        if (el) {
          // Pure compositor-thread VS Code smooth caret (`65ms` ease-out); instant snap on scroll or huge jumps
          const useSmooth = animate && propsRef.current.visible && moved && dist < 480;
          el.style.transition = useSmooth
            ? 'transform 65ms cubic-bezier(0.2, 0, 0, 1)'
            : 'none';
          el.style.transform = `translate3d(${nx.toFixed(2)}px, ${Math.round(ny)}px, 0)`;
        }

        // Keep cursor 100% solid (opacity: 1, zero hiding/dimming) while typing or holding j/k;
        // resume idle blink on the inner element (untouched by React re-renders) 520ms after stopping.
        if (blinkEl && (moved || spawnBurst)) {
          blinkEl.classList.remove('mf-caret-blink');
          blinkEl.style.opacity = '1';
          if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
          if (propsRef.current.blink) {
            idleTimerRef.current = window.setTimeout(() => {
              if (propsRef.current.blink) {
                blinkElRef.current?.classList.add('mf-caret-blink');
              }
            }, 520);
          }
        }

        if ((moved || spawnBurst) && propsRef.current.hasParticles) {
          spawnParticlesAt(prev.x, prev.y, nx, ny);
        }
      };

      useLayoutEffect(() => {
        const el = caretElRef.current;
        if (el) {
          el.style.transition = 'none';
          el.style.transform = `translate3d(${posRef.current.x.toFixed(2)}px, ${Math.round(posRef.current.y)}px, 0)`;
        }
      }, []);

      useEffect(() => {
        const blinkEl = blinkElRef.current;
        if (!blinkEl) return;
        if (blink) blinkEl.classList.add('mf-caret-blink');
        else {
          blinkEl.classList.remove('mf-caret-blink');
          blinkEl.style.opacity = '1';
        }
      }, [blink]);

      useImperativeHandle(ref, () => ({
        setPosition: (nx: number, ny: number, spawnBurst = false, animate = false) => {
          applyTransformNow(nx, ny, spawnBurst, animate);
        },
      }));

      useEffect(() => {
        return () => {
          if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
          if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
        };
      }, []);

      return (
        <>
          <div
            ref={caretElRef}
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 z-20 will-change-transform"
            style={{
              display: visible ? 'block' : 'none',
              width: drawBlock || drawUnderline ? `${blockW}px` : '2px',
              height: `${caretH}px`,
              contain: 'layout style',
            }}
          >
            <div
              ref={blinkElRef}
              className={`h-full w-full ${caretKind === 'rainbow' ? 'mf-caret-rainbow' : ''} ${
                caretKind === 'heartbeat' ? 'mf-caret-pulse' : ''
              }`}
              style={{
                boxSizing: 'border-box',
                borderRadius: drawBlock ? '1px' : '0px',
                backgroundColor: drawUnderline
                  ? 'transparent'
                  : drawBlock
                  ? `${color}42`
                  : color,
                border: drawBlock ? `1.5px solid ${color}` : 'none',
                borderBottom: drawUnderline
                  ? `2.5px solid ${color}`
                  : drawBlock
                  ? `1.5px solid ${color}`
                  : 'none',
                boxShadow:
                  caretKind === 'neon' || caretKind === 'electric' || caretKind === 'fire'
                    ? `0 0 6px ${color}68`
                    : 'none',
              }}
            />
          </div>

          {hasParticles && (
            <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 z-20" />
          )}
        </>
      );
    }
  )
);

CaretCanvas.displayName = 'CaretCanvas';
