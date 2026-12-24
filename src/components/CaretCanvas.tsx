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
  smoothGlide?: boolean;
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
  smoothGlide = false,
  isBlockMode,
  palette,
  burstTick,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const trailRef = useRef<Array<{ x: number; y: number; alpha: number }>>([]);
  const prevTargetRef = useRef({ x, y });
  const renderPosRef = useRef({ x, y });
  const lastActivityRef = useRef<number>(performance.now());

  // Latest props ref so the single 60fps rAF loop never restarts on cursor movement
  const stateRef = useRef({
    x,
    y,
    lineHeight,
    charWidth,
    visible,
    caretKind,
    animations,
    blink,
    smoothGlide,
    isBlockMode,
    accent: palette.accent,
  });

  stateRef.current = {
    x,
    y,
    lineHeight,
    charWidth,
    visible,
    caretKind,
    animations,
    blink,
    smoothGlide,
    isBlockMode,
    accent: palette.accent,
  };

  // Spawn particles and reset blink phase whenever caret moves or user types
  useEffect(() => {
    const prev = prevTargetRef.current;
    const moved = Math.abs(prev.x - x) > 0.5 || Math.abs(prev.y - y) > 0.5;
    if (moved || burstTick > 0) {
      lastActivityRef.current = performance.now();
    }

    // If jump is huge (e.g. switching files or big scroll), snap immediately instead of flying across screen
    if (Math.hypot(x - renderPosRef.current.x, y - renderPosRef.current.y) > 420 || !smoothGlide) {
      renderPosRef.current = { x, y };
    }

    if (animations && visible && (moved || burstTick > 0)) {
      if (caretKind === 'comet' && moved) {
        trailRef.current.push({ x: prev.x, y: prev.y, alpha: 0.85 });
        if (trailRef.current.length > 14) trailRef.current.shift();
      }
      const count =
        caretKind === 'fire' || caretKind === 'candle'
          ? 4
          : caretKind === 'water' || caretKind === 'snow' || caretKind === 'ice'
          ? 3
          : caretKind === 'electric' || caretKind === 'matrix'
          ? 3
          : 0;

      for (let i = 0; i < count; i++) {
        if (caretKind === 'fire' || caretKind === 'candle') {
          particlesRef.current.push({
            x: x + (Math.random() - 0.5) * 5,
            y: y + lineHeight * (caretKind === 'candle' ? 0.2 : 0.72),
            vx: (Math.random() - 0.5) * 0.65,
            vy: -(0.65 + Math.random() * 1.25),
            life: 1,
            maxLife: 22 + Math.random() * 16,
            size: 1.5 + Math.random() * 2,
            color: i % 2 === 0 ? '#FF8A2B' : '#FFD166',
          });
        } else if (caretKind === 'water') {
          particlesRef.current.push({
            x: x + (Math.random() - 0.5) * 6,
            y: y + lineHeight * 0.78,
            vx: (Math.random() - 0.5) * 1.0,
            vy: -0.55 - Math.random() * 0.85,
            life: 1,
            maxLife: 24,
            size: 1.9,
            color: '#38BDF8',
          });
        } else if (caretKind === 'snow' || caretKind === 'ice') {
          particlesRef.current.push({
            x: x + (Math.random() - 0.5) * 9,
            y: y + Math.random() * lineHeight * 0.45,
            vx: (Math.random() - 0.5) * 0.55,
            vy: 0.35 + Math.random() * 0.75,
            life: 1,
            maxLife: 32,
            size: caretKind === 'ice' ? 2.2 : 1.7,
            color: caretKind === 'ice' ? '#67E8F9' : '#E2E8F0',
          });
        } else if (caretKind === 'matrix') {
          particlesRef.current.push({
            x: x + (Math.random() - 0.5) * 7,
            y: y + lineHeight * 0.5,
            vx: 0,
            vy: 0.75 + Math.random() * 1.0,
            life: 1,
            maxLife: 26,
            size: 10,
            color: '#22C55E',
            glyph: MATRIX_GLYPHS[Math.floor(Math.random() * MATRIX_GLYPHS.length)],
          });
        } else if (caretKind === 'electric') {
          particlesRef.current.push({
            x,
            y: y + lineHeight * 0.5,
            vx: (Math.random() - 0.5) * 3.0,
            vy: (Math.random() - 0.5) * 3.0,
            life: 1,
            maxLife: 11,
            size: 1.4,
            color: '#60A5FA',
          });
        }
      }
      if (particlesRef.current.length > 90) {
        particlesRef.current.splice(0, particlesRef.current.length - 90);
      }
    }
    prevTargetRef.current = { x, y };
  }, [x, y, lineHeight, visible, caretKind, animations, smoothGlide, burstTick]);

  // Persistent single rAF loop (zero teardown overhead while typing!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;

    const render = (now: number) => {
      const s = stateRef.current;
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

      if (s.visible) {
        // Smooth glide interpolation (snaps cleanly within 0.35px)
        if (s.smoothGlide) {
          const dx = s.x - renderPosRef.current.x;
          const dy = s.y - renderPosRef.current.y;
          if (Math.abs(dx) < 0.35) renderPosRef.current.x = s.x;
          else renderPosRef.current.x += dx * 0.42;
          if (Math.abs(dy) < 0.35) renderPosRef.current.y = s.y;
          else renderPosRef.current.y += dy * 0.42;
        } else {
          renderPosRef.current.x = s.x;
          renderPosRef.current.y = s.y;
        }

        const cx = renderPosRef.current.x;
        const cy = renderPosRef.current.y;
        const t = now / 1000;
        const idleMs = now - lastActivityRef.current;
        // Stay solid while actively typing/moving (first 480ms), then blink smoothly
        const blinkVisible = !s.blink || idleMs < 480 || Math.floor((idleMs - 480) / 530) % 2 === 0;

        let color = s.accent;
        if (s.caretKind === 'rainbow') color = `hsl(${Math.round((t * 110) % 360)}, 92%, 64%)`;
        else if (s.caretKind === 'fire' || s.caretKind === 'candle') color = '#FF7A29';
        else if (s.caretKind === 'water') color = '#38BDF8';
        else if (s.caretKind === 'matrix') color = '#22C55E';
        else if (s.caretKind === 'ice' || s.caretKind === 'snow') color = '#67E8F9';
        else if (s.caretKind === 'electric') color = '#93C5FD';

        // Comet trail
        if (s.animations && s.caretKind === 'comet') {
          for (let i = trailRef.current.length - 1; i >= 0; i--) {
            const tr = trailRef.current[i];
            tr.alpha -= 0.055;
            if (tr.alpha <= 0) {
              trailRef.current.splice(i, 1);
            } else {
              ctx.save();
              ctx.globalAlpha = tr.alpha * 0.42;
              ctx.fillStyle = s.accent;
              ctx.fillRect(tr.x, tr.y + 2, 2.5, Math.max(8, s.lineHeight - 4));
              ctx.restore();
            }
          }
        }

        // Ambient particles
        if (s.animations && particlesRef.current.length > 0) {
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
            ctx.save();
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
            ctx.restore();
          }
        }

        // Primary caret shape — aligned strictly to [cy + 1, cy + lineHeight - 1]
        const pulse = s.caretKind === 'heartbeat' ? 0.58 + 0.42 * Math.sin(t * 5.2) : 1;
        const alpha = blinkVisible ? pulse : 0.12;
        const drawBlock = s.isBlockMode || s.caretKind === 'block';
        const drawUnderline = s.caretKind === 'underline';
        const caretTop = Math.round(cy) + 2;
        const caretH = Math.max(10, Math.round(s.lineHeight) - 4);
        const blockW = Math.max(s.charWidth, 7);

        ctx.save();
        ctx.globalAlpha = alpha;

        if (
          s.caretKind === 'neon' ||
          s.caretKind === 'fire' ||
          s.caretKind === 'electric' ||
          s.caretKind === 'heartbeat'
        ) {
          ctx.shadowBlur = 10;
          ctx.shadowColor = color;
        }

        if (s.caretKind === 'glitch' && s.animations) {
          const jitter = Math.sin(t * 42) * 1.4;
          ctx.fillStyle = '#FF2A6D';
          ctx.fillRect(cx - 1.4 + jitter, caretTop, drawBlock ? blockW : 2.2, caretH);
          ctx.fillStyle = '#05D9E8';
          ctx.fillRect(cx + 1.4 - jitter, caretTop, drawBlock ? blockW : 2.2, caretH);
        }

        ctx.fillStyle = color;
        if (drawUnderline) {
          ctx.fillRect(cx, caretTop + caretH - 2.5, blockW, 2.5);
        } else if (drawBlock) {
          ctx.globalAlpha = alpha * 0.36;
          ctx.fillRect(cx, caretTop, blockW, caretH);
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(cx + 0.5, caretTop + 0.5, blockW - 1, caretH - 1);
        } else {
          ctx.fillRect(Math.round(cx), caretTop, 2.2, caretH);
        }

        if (s.caretKind === 'electric' && s.animations && Math.random() > 0.74) {
          ctx.strokeStyle = '#E0F2FE';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx + 1, caretTop + 1);
          ctx.lineTo(cx + (Math.random() - 0.5) * 9, caretTop + caretH * 0.45);
          ctx.lineTo(cx + (Math.random() - 0.5) * 9, caretTop + caretH - 1);
          ctx.stroke();
        }

        ctx.restore();
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 z-20" />;
};
