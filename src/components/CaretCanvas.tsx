import React, { useEffect, useRef } from 'react';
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
  burstTick: number;
}

const MATRIX_GLYPHS = '01アイウエオカキクケコ∑λΔΩ';

export const CaretCanvas: React.FC<CaretCanvasProps> = ({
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
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const trailRef = useRef<Array<{ x: number; y: number; alpha: number }>>([]);
  const posRef = useRef({ x, y });

  useEffect(() => {
    const prev = posRef.current;
    if (animations && visible && (prev.x !== x || prev.y !== y || burstTick > 0)) {
      if (caretKind === 'comet') {
        trailRef.current.push({ x: prev.x, y: prev.y, alpha: 0.85 });
        if (trailRef.current.length > 14) trailRef.current.shift();
      }
      const count =
        caretKind === 'fire' || caretKind === 'candle' ? 4 :
        caretKind === 'water' || caretKind === 'snow' || caretKind === 'ice' ? 3 :
        caretKind === 'electric' || caretKind === 'matrix' ? 3 : 0;

      for (let i = 0; i < count; i++) {
        if (caretKind === 'fire' || caretKind === 'candle') {
          particlesRef.current.push({
            x: x + (Math.random() - 0.5) * 6,
            y: y + lineHeight * (caretKind === 'candle' ? 0.15 : 0.75),
            vx: (Math.random() - 0.5) * 0.7,
            vy: -(0.7 + Math.random() * 1.4),
            life: 1,
            maxLife: 24 + Math.random() * 18,
            size: 1.6 + Math.random() * 2.2,
            color: i % 2 === 0 ? '#FF8A2B' : '#FFD166',
          });
        } else if (caretKind === 'water') {
          particlesRef.current.push({
            x: x + (Math.random() - 0.5) * 6,
            y: y + lineHeight * 0.8,
            vx: (Math.random() - 0.5) * 1.1,
            vy: -0.6 - Math.random() * 0.9,
            life: 1,
            maxLife: 26,
            size: 2,
            color: '#38BDF8',
          });
        } else if (caretKind === 'snow' || caretKind === 'ice') {
          particlesRef.current.push({
            x: x + (Math.random() - 0.5) * 10,
            y: y + Math.random() * lineHeight * 0.4,
            vx: (Math.random() - 0.5) * 0.6,
            vy: 0.4 + Math.random() * 0.8,
            life: 1,
            maxLife: 34,
            size: caretKind === 'ice' ? 2.4 : 1.8,
            color: caretKind === 'ice' ? '#67E8F9' : '#E2E8F0',
          });
        } else if (caretKind === 'matrix') {
          particlesRef.current.push({
            x: x + (Math.random() - 0.5) * 8,
            y: y + lineHeight * 0.5,
            vx: 0,
            vy: 0.8 + Math.random() * 1.1,
            life: 1,
            maxLife: 28,
            size: 10,
            color: '#22C55E',
            glyph: MATRIX_GLYPHS[Math.floor(Math.random() * MATRIX_GLYPHS.length)],
          });
        } else if (caretKind === 'electric') {
          particlesRef.current.push({
            x,
            y: y + lineHeight * 0.5,
            vx: (Math.random() - 0.5) * 3.2,
            vy: (Math.random() - 0.5) * 3.2,
            life: 1,
            maxLife: 12,
            size: 1.5,
            color: '#60A5FA',
          });
        }
      }
      if (particlesRef.current.length > 90) {
        particlesRef.current.splice(0, particlesRef.current.length - 90);
      }
    }
    posRef.current = { x, y };
  }, [x, y, lineHeight, visible, caretKind, animations, burstTick]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;

    const render = (now: number) => {
      const parent = canvas.parentElement;
      if (parent) {
        const dpr = window.devicePixelRatio || 1;
        const w = parent.clientWidth;
        const h = parent.clientHeight;
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
          canvas.style.width = `${w}px`;
          canvas.style.height = `${h}px`;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
      }

      if (visible) {
        const t = now / 1000;
        const blinkVisible = !blink || Math.floor(t * 1.85) % 2 === 0;
        let color = palette.accent;
        if (caretKind === 'rainbow') {
          color = `hsl(${Math.round((t * 110) % 360)}, 92%, 64%)`;
        } else if (caretKind === 'fire' || caretKind === 'candle') {
          color = '#FF7A29';
        } else if (caretKind === 'water') {
          color = '#38BDF8';
        } else if (caretKind === 'matrix') {
          color = '#22C55E';
        } else if (caretKind === 'ice' || caretKind === 'snow') {
          color = '#67E8F9';
        } else if (caretKind === 'electric') {
          color = '#93C5FD';
        }

        // Comet trail
        if (animations && caretKind === 'comet') {
          for (let i = trailRef.current.length - 1; i >= 0; i--) {
            const tr = trailRef.current[i];
            tr.alpha -= 0.05;
            if (tr.alpha <= 0) {
              trailRef.current.splice(i, 1);
            } else {
              ctx.save();
              ctx.globalAlpha = tr.alpha * 0.45;
              ctx.fillStyle = palette.accent;
              ctx.fillRect(tr.x, tr.y + 2, 2.5, lineHeight - 4);
              ctx.restore();
            }
          }
        }

        // Ambient particles
        if (animations) {
          for (let i = particlesRef.current.length - 1; i >= 0; i--) {
            const p = particlesRef.current[i];
            p.x += p.vx;
            p.y += p.vy;
            if (caretKind === 'water') p.vy += 0.08;
            p.life -= 1 / p.maxLife;
            if (p.life <= 0) {
              particlesRef.current.splice(i, 1);
              continue;
            }
            ctx.save();
            ctx.globalAlpha = Math.max(0, p.life);
            ctx.fillStyle = p.color;
            if (p.glyph) {
              ctx.font = `10px monospace`;
              ctx.fillText(p.glyph, p.x, p.y);
            } else {
              ctx.beginPath();
              ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.restore();
          }
        }

        // Primary caret shape
        const pulse = caretKind === 'heartbeat' ? 0.55 + 0.45 * Math.sin(t * 5.2) : 1;
        const alpha = blinkVisible ? pulse : 0.14;
        const drawBlock = isBlockMode || caretKind === 'block';
        const drawUnderline = caretKind === 'underline';

        ctx.save();
        ctx.globalAlpha = alpha;

        if (caretKind === 'neon' || caretKind === 'fire' || caretKind === 'electric' || caretKind === 'heartbeat') {
          ctx.shadowBlur = 12;
          ctx.shadowColor = color;
        }

        if (caretKind === 'glitch' && animations) {
          const jitter = Math.sin(t * 42) * 1.6;
          ctx.fillStyle = '#FF2A6D';
          ctx.fillRect(x - 1.5 + jitter, y + 1, drawBlock ? charWidth : 2.5, lineHeight - 2);
          ctx.fillStyle = '#05D9E8';
          ctx.fillRect(x + 1.5 - jitter, y + 1, drawBlock ? charWidth : 2.5, lineHeight - 2);
        }

        ctx.fillStyle = color;
        if (drawUnderline) {
          ctx.fillRect(x, y + lineHeight - 3, Math.max(charWidth, 8), 2.5);
        } else if (drawBlock) {
          ctx.globalAlpha = alpha * 0.42;
          ctx.fillRect(x, y + 1, Math.max(charWidth, 8), lineHeight - 2);
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(x + 0.5, y + 1.5, Math.max(charWidth, 8) - 1, lineHeight - 3);
        } else {
          ctx.fillRect(x, y + 1, 2.4, lineHeight - 2);
        }

        if (caretKind === 'electric' && animations && Math.random() > 0.72) {
          ctx.strokeStyle = '#E0F2FE';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x + 1, y + 2);
          ctx.lineTo(x + (Math.random() - 0.5) * 10, y + lineHeight * 0.45);
          ctx.lineTo(x + (Math.random() - 0.5) * 10, y + lineHeight - 2);
          ctx.stroke();
        }

        ctx.restore();
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, [x, y, lineHeight, charWidth, visible, caretKind, animations, blink, isBlockMode, palette.accent]);

  return <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 z-20" />;
};
