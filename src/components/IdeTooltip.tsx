import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';

interface TooltipState {
  text: string;
  sub?: string;
  shortcut?: string;
  pos: 'top' | 'bottom' | 'left' | 'right';
  anchorRect: DOMRect;
}

interface GlobalTooltipLayerProps {
  palette: ThemePalette;
}

export const GlobalTooltipLayer: React.FC<GlobalTooltipLayerProps> = ({ palette }) => {
  const [tip, setTip] = useState<TooltipState | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number; ready: boolean }>({
    left: -9999,
    top: -9999,
    ready: false,
  });
  const tipRef = useRef<HTMLDivElement | null>(null);
  const showTimerRef = useRef<number | null>(null);
  const activeElRef = useRef<HTMLElement | null>(null);
  const lastVisibleAtRef = useRef<number>(0);

  useEffect(() => {
    const clearTimer = () => {
      if (showTimerRef.current !== null) {
        window.clearTimeout(showTimerRef.current);
        showTimerRef.current = null;
      }
    };

    const dismiss = () => {
      clearTimer();
      activeElRef.current = null;
      setTip(null);
    };

    const handleMouseOver = (e: MouseEvent) => {
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-tooltip]');
      if (!target) {
        if (activeElRef.current) dismiss();
        return;
      }
      const text = target.getAttribute('data-tooltip')?.trim();
      if (!text) {
        if (activeElRef.current) dismiss();
        return;
      }
      if (activeElRef.current === target) return;

      activeElRef.current = target;
      clearTimer();

      const sub = target.getAttribute('data-tooltip-sub')?.trim() || undefined;
      const shortcut = target.getAttribute('data-shortcut')?.trim() || undefined;
      const rawPos = target.getAttribute('data-tooltip-pos');
      const pos: TooltipState['pos'] =
        rawPos === 'top' || rawPos === 'left' || rawPos === 'right' || rawPos === 'bottom'
          ? rawPos
          : 'bottom';

      // Warm-hover: instant switch if user was already reading a tooltip < 220ms ago
      const delay = Date.now() - lastVisibleAtRef.current < 220 ? 35 : 150;
      showTimerRef.current = window.setTimeout(() => {
        if (activeElRef.current !== target || !target.isConnected) return;
        const rect = target.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;
        lastVisibleAtRef.current = Date.now();
        setCoords({ left: -9999, top: -9999, ready: false });
        setTip({ text, sub, shortcut, pos, anchorRect: rect });
      }, delay);
    };

    const handleMouseOut = (e: MouseEvent) => {
      const current = activeElRef.current;
      if (!current) return;
      const related = e.relatedTarget as HTMLElement | null;
      if (related && current.contains(related)) return;
      if (related?.closest('[data-tooltip]') === current) return;
      dismiss();
    };

    const handleWindowHide = () => dismiss();

    document.addEventListener('mouseover', handleMouseOver, true);
    document.addEventListener('mouseout', handleMouseOut, true);
    document.addEventListener('mousedown', handleWindowHide, true);
    document.addEventListener('scroll', handleWindowHide, true);
    document.addEventListener('keydown', handleWindowHide, true);
    window.addEventListener('blur', handleWindowHide);

    return () => {
      clearTimer();
      document.removeEventListener('mouseover', handleMouseOver, true);
      document.removeEventListener('mouseout', handleMouseOut, true);
      document.removeEventListener('mousedown', handleWindowHide, true);
      document.removeEventListener('scroll', handleWindowHide, true);
      document.removeEventListener('keydown', handleWindowHide, true);
      window.removeEventListener('blur', handleWindowHide);
    };
  }, []);

  useLayoutEffect(() => {
    if (!tip || !tipRef.current) return;
    const el = tipRef.current;
    const tw = el.offsetWidth;
    const th = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const r = tip.anchorRect;
    const gap = 8;

    let left = 0;
    let top = 0;

    if (tip.pos === 'right') {
      left = r.right + gap;
      top = r.top + (r.height - th) / 2;
      if (left + tw > vw - 10) left = r.left - tw - gap;
    } else if (tip.pos === 'left') {
      left = r.left - tw - gap;
      top = r.top + (r.height - th) / 2;
      if (left < 10) left = r.right + gap;
    } else if (tip.pos === 'top') {
      left = r.left + (r.width - tw) / 2;
      top = r.top - th - gap;
      if (top < 10) top = r.bottom + gap;
    } else {
      left = r.left + (r.width - tw) / 2;
      top = r.bottom + gap;
      if (top + th > vh - 10) top = r.top - th - gap;
    }

    // Clamp cleanly inside viewport bounds
    left = Math.max(8, Math.min(left, vw - tw - 8));
    top = Math.max(8, Math.min(top, vh - th - 8));

    setCoords({ left: Math.round(left), top: Math.round(top), ready: true });
  }, [tip]);

  if (!tip) return null;

  return (
    <div
      ref={tipRef}
      role="tooltip"
      className={coords.ready ? 'mf-tooltip-pop pointer-events-none fixed z-[9999] max-w-[290px] rounded-md px-2.5 py-1.5 shadow-xl' : 'pointer-events-none fixed z-[9999] max-w-[290px] rounded-md px-2.5 py-1.5 opacity-0'}
      style={{
        left: `${coords.left}px`,
        top: `${coords.top}px`,
        backgroundColor: palette.isLight ? '#18181B' : palette.sidebarBg,
        color: palette.isLight ? '#FAFAFA' : palette.text,
        border: `1px solid ${palette.isLight ? '#3F3F46' : hexWithAlpha(palette.border, 0.95)}`,
        boxShadow: palette.isLight
          ? '0 10px 26px rgba(0,0,0,0.22)'
          : `0 12px 28px rgba(0,0,0,0.52), 0 0 0 1px ${hexWithAlpha(palette.accent, 0.14)}`,
        fontFamily: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif',
      }}
    >
      <div className="flex items-center gap-2 text-[11.5px] font-medium leading-tight">
        <span className="truncate">{tip.text}</span>
        {tip.shortcut && (
          <kbd
            className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold"
            style={{
              backgroundColor: palette.isLight ? 'rgba(255,255,255,0.14)' : hexWithAlpha(palette.surface, 0.95),
              border: `1px solid ${palette.isLight ? 'rgba(255,255,255,0.22)' : hexWithAlpha(palette.border, 0.9)}`,
              color: palette.isLight ? '#E4E4E7' : palette.accent,
            }}
          >
            {tip.shortcut}
          </kbd>
        )}
      </div>
      {tip.sub && (
        <div
          className="mt-0.5 text-[10.5px] leading-snug"
          style={{ color: palette.isLight ? '#A1A1AA' : palette.muted }}
        >
          {tip.sub}
        </div>
      )}
    </div>
  );
};
