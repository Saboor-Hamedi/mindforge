/**
 * @file src/features/breadcrumb/UnifiedDropdown.tsx
 * @description Single reusable dropdown shell modeled on the "All Open Tabs" switcher.
 * Renders via a React portal into `document.body` so it is never hijacked by Tauri's
 * `data-tauri-drag-region` titlebar or clipped by `overflow-hidden` ancestors.
 * Handles ArrowUp/ArrowDown/Enter/Escape via a capture-phase window listener so
 * 1-by-1 keyboard navigation works reliably even after clicking rows.
 * @calledBy
 *  - src/features/breadcrumb/BreadcrumbBar.tsx
 *  - src/components/EditorTabBar.tsx (All Open Tabs switcher)
 * @collaborators
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

export interface UnifiedDropdownProps {
  anchorRef: React.RefObject<HTMLElement | null>;
  palette: ThemePalette;
  query: string;
  onQueryChange: (next: string) => void;
  placeholder: string;
  itemCount: number;
  highlightIdx: number;
  onHighlightChange: (idx: number) => void;
  onActivateHighlighted: () => void;
  onClose: () => void;
  onArrowLeft?: () => void;
  onArrowRight?: () => void;
  headerLeft?: React.ReactNode;
  subHeader?: React.ReactNode;
  topSlot?: React.ReactNode;
  footerLeft?: React.ReactNode;
  footerRight?: React.ReactNode;
  emptyLabel?: string;
  className?: string;
  widthPx?: number;
  align?: 'left' | 'right';
  focusKey?: string;
  children: (registerItemRef: (idx: number, el: HTMLElement | null) => void) => React.ReactNode;
}

export const UnifiedDropdown: React.FC<UnifiedDropdownProps> = ({
  anchorRef,
  palette,
  query,
  onQueryChange,
  placeholder,
  itemCount,
  highlightIdx,
  onHighlightChange,
  onActivateHighlighted,
  onClose,
  onArrowLeft,
  onArrowRight,
  headerLeft,
  subHeader,
  topSlot,
  footerLeft,
  footerRight,
  emptyLabel = 'No matching items',
  className = '',
  widthPx = 296,
  align = 'left',
  focusKey,
  children,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 44, left: 16 });

  // Latest callbacks/state in refs so the capture keydown listener never misses a keypress
  const stateRef = useRef({
    itemCount,
    highlightIdx,
    query,
    onHighlightChange,
    onActivateHighlighted,
    onClose,
    onArrowLeft,
    onArrowRight,
  });
  stateRef.current = {
    itemCount,
    highlightIdx,
    query,
    onHighlightChange,
    onActivateHighlighted,
    onClose,
    onArrowLeft,
    onArrowRight,
  };

  // Position portal cleanly under the anchor button/bar and keep inside viewport
  const updatePosition = () => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const pad = 10;
    const rawLeft = align === 'right' ? rect.right - widthPx : rect.left;
    const clampedLeft = Math.max(pad, Math.min(rawLeft, window.innerWidth - widthPx - pad));
    const top = Math.min(rect.bottom + 6, window.innerHeight - 120);
    setCoords({ top, left: clampedLeft });
  };

  useLayoutEffect(() => {
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [align, widthPx, focusKey]);

  // Auto-focus search input on mount / folder drill
  useEffect(() => {
    window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  }, [focusKey]);

  // Keep highlighted row visible when moving with ArrowUp / ArrowDown
  useEffect(() => {
    const el = itemRefs.current[highlightIdx];
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [highlightIdx, itemCount]);

  // Close when clicking outside BOTH the anchor and the portaled dropdown
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      stateRef.current.onClose();
    };
    window.addEventListener('mousedown', onPointerDown, true);
    return () => window.removeEventListener('mousedown', onPointerDown, true);
  }, [anchorRef]);

  // Capture-phase keyboard navigation so ArrowUp/ArrowDown/Enter ALWAYS move 1-by-1
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const st = stateRef.current;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        st.onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        if (st.itemCount <= 0) return;
        st.onHighlightChange((st.highlightIdx + 1) % st.itemCount);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        if (st.itemCount <= 0) return;
        st.onHighlightChange((st.highlightIdx - 1 + st.itemCount) % st.itemCount);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (st.itemCount > 0) st.onActivateHighlighted();
        return;
      }
      if (e.key === 'ArrowRight' && st.onArrowRight && !st.query) {
        e.preventDefault();
        e.stopPropagation();
        st.onArrowRight();
        return;
      }
      if (e.key === 'ArrowLeft' && st.onArrowLeft && !st.query) {
        e.preventDefault();
        e.stopPropagation();
        st.onArrowLeft();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const registerItemRef = (idx: number, el: HTMLElement | null) => {
    itemRefs.current[idx] = el;
  };

  const node = (
    <div
      ref={menuRef}
      role="listbox"
      data-no-drag="true"
      data-dropdown="true"
      onMouseDown={(e) => e.stopPropagation()}
      className={`mf-tooltip-pop fixed z-[999] flex max-w-[calc(100vw-20px)] flex-col overflow-hidden rounded-xl shadow-2xl ${className}`}
      style={{
        top: coords.top,
        left: coords.left,
        width: widthPx,
        backgroundColor: palette.surface,
        boxShadow: palette.isLight
          ? `0 18px 42px -12px rgba(15, 23, 42, 0.2), 0 0 0 1px ${hexWithAlpha(palette.border, 0.35)}`
          : `0 20px 48px -12px ${hexWithAlpha('#000000', 0.65)}, 0 0 0 1px ${hexWithAlpha(palette.border, 0.2)}`,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Search Filter Bar */}
      <div
        className="flex items-center gap-2 px-3 py-2"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.18)}` }}
      >
        {headerLeft}
        <Search className="h-3.5 w-3.5 shrink-0 opacity-55" style={{ color: palette.muted }} />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            onQueryChange(e.target.value);
            onHighlightChange(0);
          }}
          placeholder={placeholder}
          className="w-full bg-transparent text-xs outline-none"
          style={{ color: palette.text }}
        />
        {query && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onQueryChange('');
              onHighlightChange(0);
              inputRef.current?.focus({ preventScroll: true });
            }}
            className="cursor-pointer opacity-60 hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>

      {subHeader}

      {/* Scrollable Items List */}
      <div className="mf-no-scrollbar max-h-72 overflow-y-auto py-1">
        {topSlot}
        {itemCount === 0 ? (
          <div className="px-3 py-4 text-center text-[11px]" style={{ color: palette.muted }}>
            {emptyLabel}
          </div>
        ) : (
          children(registerItemRef)
        )}
      </div>

      {/* Footer Strip */}
      <div
        className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[10.5px]"
        style={{
          borderTop: `1px solid ${hexWithAlpha(palette.border, 0.18)}`,
          backgroundColor: hexWithAlpha(palette.bg, 0.38),
          color: palette.muted,
        }}
      >
        <div className="flex items-center gap-1.5">{footerLeft}</div>
        <div className="flex items-center gap-1.5">{footerRight}</div>
      </div>
    </div>
  );

  return createPortal(node, document.body);
};
