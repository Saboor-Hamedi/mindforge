/**
 * @file src/features/menus/StudioMenuDropdown.tsx
 * @description Portaled, keyboard-navigable Studio & Settings dropdown menu anchored to
 * the title bar utility button. Renders in `document.body` outside Tauri's drag region
 * with grouped sections, subtle hover pills, and ArrowUp/ArrowDown/Enter/Esc support.
 * @calledBy src/components/AppTitleBar.tsx
 * @collaborators
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

export interface StudioMenuItem {
  id: string;
  section: 'Workspace' | 'Configuration' | 'Tools';
  label: string;
  shortcut?: string;
  icon: React.ReactNode;
  onClick: () => void;
}

interface StudioMenuDropdownProps {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  items: StudioMenuItem[];
  palette: ThemePalette;
  onClose: () => void;
}

export const StudioMenuDropdown: React.FC<StudioMenuDropdownProps> = ({
  open,
  anchorRef,
  items,
  palette,
  onClose,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 44, left: 0 });
  const [activeIdx, setActiveIdx] = useState(-1);
  const widthPx = 264;

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const left = Math.max(10, Math.min(rect.right - widthPx, window.innerWidth - widthPx - 10));
      setCoords({ top: Math.min(rect.bottom + 6, window.innerHeight - 160), left });
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [open, anchorRef]);

  useEffect(() => {
    if (!open) return;
    setActiveIdx(-1);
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
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIdx((i) => (i < 0 ? 0 : (i + 1) % items.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIdx((i) => (i <= 0 ? items.length - 1 : i - 1));
      } else if (e.key === 'Enter' && activeIdx >= 0) {
        e.preventDefault();
        e.stopPropagation();
        const chosen = items[activeIdx];
        if (chosen) {
          chosen.onClick();
          onClose();
        }
      }
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, items, activeIdx, onClose, anchorRef]);

  if (!open) return null;

  const sections: Array<StudioMenuItem['section']> = ['Workspace', 'Configuration', 'Tools'];

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      data-no-drag="true"
      data-dropdown="true"
      onMouseDown={(e) => e.stopPropagation()}
      onMouseLeave={() => setActiveIdx(-1)}
      className="mf-tooltip-pop fixed z-[999] overflow-hidden rounded-xl py-1.5 text-xs shadow-2xl"
      style={{
        top: coords.top,
        left: coords.left,
        width: widthPx,
        backgroundColor: palette.surface,
        border: `1px solid ${hexWithAlpha(palette.border, 0.65)}`,
        boxShadow: `0 20px 48px -12px ${hexWithAlpha('#000000', 0.65)}`,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {sections.map((sec, sIdx) => {
        const secItems = items.filter((it) => it.section === sec);
        if (secItems.length === 0) return null;
        return (
          <div
            key={sec}
            className={sIdx > 0 ? 'mt-1 pt-1' : ''}
            style={
              sIdx > 0
                ? { borderTop: `1px solid ${hexWithAlpha(palette.border, 0.32)}` }
                : undefined
            }
          >
            <div
              className="px-3 py-1 text-[9.5px] font-semibold tracking-wider uppercase"
              style={{ color: hexWithAlpha(palette.muted, 0.72) }}
            >
              {sec}
            </div>
            {secItems.map((item) => {
              const globalIdx = items.indexOf(item);
              const active = globalIdx === activeIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  onMouseEnter={() => setActiveIdx(globalIdx)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    item.onClick();
                    onClose();
                  }}
                  className="mx-1 flex w-[calc(100%-8px)] cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-white/10"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.accent, 0.18) : undefined,
                    color: active ? palette.text : hexWithAlpha(palette.text, 0.9),
                  }}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span style={{ color: active ? palette.accent : palette.muted }}>{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.shortcut && (
                    <kbd
                      className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px]"
                      style={{
                        backgroundColor: hexWithAlpha(palette.bg, 0.65),
                        border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
                        color: active ? palette.text : hexWithAlpha(palette.muted, 0.85),
                      }}
                    >
                      {item.shortcut}
                    </kbd>
                  )}
                </button>
              );
            })}
          </div>
        );
      })}
    </div>,
    document.body
  );
};
