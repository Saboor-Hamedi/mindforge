import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { IdeKeybinding, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { DEFAULT_KEYBINDINGS, normalizeKeyCombo } from '../utils/vscodeImport';

interface TooltipState {
  text: string;
  sub?: string;
  shortcut?: string;
  pos: 'top' | 'bottom' | 'left' | 'right';
  anchorRect: DOMRect;
}

interface GlobalTooltipLayerProps {
  palette: ThemePalette;
  keybindings?: IdeKeybinding[];
}

function resolveDynamicShortcut(
  target: HTMLElement,
  liveKeybindings: IdeKeybinding[]
): string | undefined {
  const actionId = target.getAttribute('data-shortcut-action')?.trim();
  if (actionId) {
    const live = liveKeybindings.find((k) => k.id === actionId);
    if (live?.keys?.trim()) return live.keys.trim();
  }
  const rawShortcut = target.getAttribute('data-shortcut')?.trim();
  if (!rawShortcut) return undefined;
  // Auto-resolve even static data-shortcut labels if they match a customizable default action
  const normRaw = normalizeKeyCombo(rawShortcut);
  if (normRaw && liveKeybindings.length > 0) {
    const defaultMatch = DEFAULT_KEYBINDINGS.find((d) => normalizeKeyCombo(d.keys) === normRaw);
    if (defaultMatch) {
      const overridden = liveKeybindings.find((k) => k.id === defaultMatch.id);
      if (overridden?.keys?.trim()) return overridden.keys.trim();
    }
  }
  return rawShortcut;
}

export const GlobalTooltipLayer: React.FC<GlobalTooltipLayerProps> = ({
  palette,
  keybindings = [],
}) => {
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
  const keybindingsRef = useRef<IdeKeybinding[]>(keybindings);
  keybindingsRef.current = keybindings;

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
      const shortcut = resolveDynamicShortcut(target, keybindingsRef.current);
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
      className={
        coords.ready
          ? 'mf-popover-down pointer-events-none fixed z-[9999] max-w-[280px] rounded-[6px] px-2.5 py-1.5'
          : 'pointer-events-none fixed z-[9999] max-w-[280px] rounded-[6px] px-2.5 py-1.5 opacity-0'
      }
      style={{
        left: `${coords.left}px`,
        top: `${coords.top}px`,
        backgroundColor: palette.isLight ? 'rgba(24, 24, 27, 0.96)' : hexWithAlpha(palette.surface, 0.96),
        color: palette.isLight ? '#FAFAFA' : palette.text,
        border: `1px solid ${palette.isLight ? 'rgba(255,255,255,0.1)' : hexWithAlpha(palette.border, 0.4)}`,
        backdropFilter: 'blur(12px)',
        boxShadow: palette.isLight
          ? '0 10px 26px -6px rgba(0,0,0,0.28)'
          : `0 12px 28px -6px rgba(0,0,0,0.56), inset 0 1px 0 ${hexWithAlpha(palette.text, 0.05)}`,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      <div className="flex items-center gap-2 text-[11px] font-medium leading-tight">
        <span className="truncate">{tip.text}</span>
        {tip.shortcut && (
          <kbd
            className="shrink-0 font-mono text-[10px] font-normal opacity-70"
            style={{
              color: palette.isLight ? '#D4D4D8' : palette.muted,
            }}
          >
            {tip.shortcut}
          </kbd>
        )}
      </div>
      {tip.sub && (
        <div
          className="mt-0.5 text-[10px] leading-snug opacity-80"
          style={{ color: palette.isLight ? '#A1A1AA' : palette.muted }}
        >
          {tip.sub}
        </div>
      )}
    </div>
  );
};
