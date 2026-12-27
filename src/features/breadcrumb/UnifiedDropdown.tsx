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
import React, { useEffect, useRef } from 'react';
import { Search, X } from 'lucide-react';
import { ThemePalette } from '../../types';
import { DropdownContainer } from '../../components/ui';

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
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLElement | null>>([]);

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

  // Auto-focus search input on mount / folder drill
  useEffect(() => {
    window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  }, [focusKey]);

  // Keep highlighted row visible when moving with ArrowUp / ArrowDown
  useEffect(() => {
    const el = itemRefs.current[highlightIdx];
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [highlightIdx, itemCount]);

  // Capture-phase keyboard navigation so ArrowUp/ArrowDown/Enter ALWAYS move 1-by-1
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const st = stateRef.current;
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

  return (
    <DropdownContainer
      open
      anchorRef={anchorRef}
      palette={palette}
      placement={align === 'right' ? 'bottom-end' : 'bottom-start'}
      width={widthPx}
      maxHeight={288}
      positionKey={focusKey}
      role="listbox"
      className={className}
      bodyClassName="py-1"
      onClose={onClose}
      header={
        <div>
          <div className="flex items-center gap-2 px-2.5 py-2">
            {headerLeft}
            <Search className="h-3 w-3 shrink-0 opacity-50" style={{ color: palette.muted }} />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => {
                onQueryChange(e.target.value);
                onHighlightChange(0);
              }}
              placeholder={placeholder}
              className="w-full bg-transparent text-[11.5px] outline-none placeholder:opacity-50"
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
                className="cursor-pointer opacity-55 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          {subHeader}
        </div>
      }
      footer={
        footerLeft || footerRight ? (
          <div
            className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[10px]"
            style={{ color: palette.muted }}
          >
            <div className="flex items-center gap-1.5">{footerLeft}</div>
            <div className="flex items-center gap-1.5">{footerRight}</div>
          </div>
        ) : undefined
      }
    >
      {topSlot}
      {itemCount === 0 ? (
        <div className="px-3 py-4 text-center text-[11px] opacity-75" style={{ color: palette.muted }}>
          {emptyLabel}
        </div>
      ) : (
        children(registerItemRef)
      )}
    </DropdownContainer>
  );
};

