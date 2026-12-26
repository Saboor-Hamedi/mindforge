/**
 * @file src/features/statusbar/NeovimQuickMenu.tsx
 * @description Borderless upward popover anchored to the LunaLine status bar Neovim
 * mode indicator. Gives quick access to Settings and Extensions.
 * @structure feature: statusbar / utils / css
 * @calledBy src/components/LunaLine.tsx
 * @collaborators
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Blocks, Settings, TerminalSquare } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

interface NeovimQuickMenuProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  palette: ThemePalette;
  onOpenSettings: () => void;
  onClose: () => void;
}

export const NeovimQuickMenu: React.FC<NeovimQuickMenuProps> = ({
  open,
  anchorRef,
  palette,
  onOpenSettings,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ bottom: number; left: number }>({ bottom: 34, left: 10 });
  const widthPx = 224;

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
        className="flex items-center gap-2 px-2.5 pt-1 pb-1.5 text-[10px] font-semibold tracking-wider uppercase"
        style={{ color: palette.accent }}
      >
        <TerminalSquare className="h-3 w-3" />
        <span>Neovim Engine</span>
      </div>

      <div className="space-y-0.5 pt-1" style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.25)}` }}>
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
