/**
 * @file src/features/statusbar/ModeSwitcherDropdown.tsx
 * @description Borderless upward popover anchored to the LunaLine status bar mode
 * indicator. Lets users seamlessly switch between Hybrid (settings.json) and Neovim
 * (init.lua) editing modes and jump straight into Settings.
 * @structure feature: statusbar / utils / css
 * @calledBy src/components/LunaLine.tsx
 * @collaborators
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Blocks, Settings, SlidersHorizontal, TerminalSquare } from 'lucide-react';
import { EditorInputMode, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

interface ModeSwitcherDropdownProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  currentMode: EditorInputMode;
  palette: ThemePalette;
  onSelectMode: (mode: EditorInputMode) => void;
  onOpenSettings: () => void;
  onClose: () => void;
}

const MODE_OPTIONS: Array<{
  id: EditorInputMode;
  title: string;
  desc: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'hybrid',
    title: 'Hybrid',
    desc: 'Standard editing + settings.json',
    icon: <SlidersHorizontal className="h-3.5 w-3.5" />,
  },
  {
    id: 'vim',
    title: 'Neovim',
    desc: 'Modal motions + init.lua',
    icon: <TerminalSquare className="h-3.5 w-3.5" />,
  },
];

export const ModeSwitcherDropdown: React.FC<ModeSwitcherDropdownProps> = ({
  open,
  anchorRef,
  currentMode,
  palette,
  onSelectMode,
  onOpenSettings,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ bottom: number; left: number }>({ bottom: 34, left: 10 });
  const widthPx = 236;

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - widthPx - 8));
      const bottom = Math.max(8, window.innerHeight - rect.top + 6);
      setCoords({ bottom, left });
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [open, anchorRef]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, anchorRef, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      data-no-drag="true"
      data-dropdown="true"
      className="mf-tooltip-pop fixed z-[999] overflow-hidden rounded-xl p-1.5 text-xs"
      style={{
        bottom: coords.bottom,
        left: coords.left,
        width: widthPx,
        backgroundColor: palette.surface,
        boxShadow: `0 18px 42px -10px rgba(0, 0, 0, 0.65)`,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      <div
        className="px-2.5 pt-1 pb-1.5 text-[9.5px] font-semibold tracking-wider uppercase"
        style={{ color: hexWithAlpha(palette.muted, 0.72) }}
      >
        Editor Mode
      </div>

      <div className="space-y-0.5">
        {MODE_OPTIONS.map((opt) => {
          const active = currentMode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="menuitem"
              onClick={() => {
                onSelectMode(opt.id);
                onClose();
              }}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-white/8"
              style={{
                backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                color: palette.text,
              }}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span style={{ color: active ? palette.accent : palette.muted }}>{opt.icon}</span>
                <span className="min-w-0">
                  <span className="block text-[11.5px] font-semibold leading-tight">{opt.title}</span>
                  <span
                    className="block truncate text-[10px] leading-tight"
                    style={{ color: palette.muted }}
                  >
                    {opt.desc}
                  </span>
                </span>
              </span>
              {active && <Check className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />}
            </button>
          );
        })}
      </div>

      <div className="mt-1.5 space-y-0.5 pt-1.5" style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.25)}` }}>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onOpenSettings();
            onClose();
          }}
          className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] font-medium transition-colors hover:bg-white/8"
          style={{
            color: hexWithAlpha(palette.text, 0.9),
          }}
        >
          <Settings className="h-3.5 w-3.5" style={{ color: palette.muted }} />
          <span>Settings</span>
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            window.dispatchEvent(new CustomEvent('mindforge:open-marketplace'));
            onClose();
          }}
          className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] font-medium transition-colors hover:bg-white/8"
          style={{
            color: hexWithAlpha(palette.text, 0.9),
          }}
        >
          <Blocks className="h-3.5 w-3.5" style={{ color: palette.muted }} />
          <span>Extensions</span>
        </button>
      </div>
    </div>,
    document.body
  );
};
