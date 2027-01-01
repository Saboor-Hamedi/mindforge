/**
 * @file src/components/ui/DropdownContainer.tsx
 * @description Canonical MindForge dropdown container (`DropdownContainer` / `dropdownContainer`).
 * Single source of truth for every portaled popover, picker, switcher, and menu shell across
 * the IDE — provides smart viewport clamping, auto-flipping placement, live resize/scroll
 * tracking, outside-click & Escape dismissal, Tauri drag-region safety, and a crisp hairline
 * elevated glass surface that adapts harmoniously to both dark and light themes.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { isTopOverlay, popOverlay, pushOverlay } from '../../utils/overlayStack';

export type DropdownPlacement =
  | 'bottom-start'
  | 'bottom-end'
  | 'top-start'
  | 'top-end';

export function getDropdownSurfaceStyle(palette: ThemePalette): React.CSSProperties {
  return {
    backgroundColor: palette.isLight
      ? 'rgba(255, 255, 255, 0.96)'
      : hexWithAlpha(palette.surface, 0.96),
    backdropFilter: 'blur(24px) saturate(160%)',
    WebkitBackdropFilter: 'blur(24px) saturate(160%)',
    color: palette.text,
    border: `1px solid ${
      palette.isLight ? 'rgba(15, 23, 42, 0.11)' : 'rgba(255, 255, 255, 0.11)'
    }`,
    boxShadow: palette.isLight
      ? '0 20px 44px -12px rgba(15, 23, 42, 0.2), 0 6px 16px -6px rgba(15, 23, 42, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.95)'
      : '0 24px 52px -12px rgba(0, 0, 0, 0.72), 0 6px 18px -6px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
    fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
  };
}

export interface DropdownContainerProps {
  open: boolean;
  palette: ThemePalette;
  /** Anchor element to position relative to (used when `point` is not supplied). */
  anchorRef?: React.RefObject<HTMLElement | null>;
  /** Exact viewport coordinates (for right-click context menus). */
  point?: { x: number; y: number } | null;
  placement?: DropdownPlacement;
  width?: number;
  maxHeight?: number;
  offset?: number;
  role?: React.AriaRole;
  className?: string;
  bodyClassName?: string;
  style?: React.CSSProperties;
  /** Re-run positioning when this key changes (e.g. drilling into a breadcrumb folder). */
  positionKey?: string | number;
  /** Optional header strip above scrollable body. */
  header?: React.ReactNode;
  /** Optional footer strip below scrollable body. */
  footer?: React.ReactNode;
  /** Whether to handle Escape key dismissal internally (default true). */
  closeOnEscape?: boolean;
  /** Whether to close on outside mousedown (default true). */
  closeOnOutsideClick?: boolean;
  /** Whether to call stopPropagation on mousedown inside (default true). */
  stopMouseDown?: boolean;
  onClose: () => void;
  onMouseLeave?: () => void;
  /** External ref access for callers that inspect DOM geometry or focus. */
  containerRef?: React.RefObject<HTMLDivElement | null>;
  children: React.ReactNode;
}

export const DropdownContainer: React.FC<DropdownContainerProps> = ({
  open,
  palette,
  anchorRef,
  point,
  placement = 'bottom-start',
  width = 236,
  maxHeight,
  offset = 6,
  role = 'dialog',
  className = '',
  bodyClassName = '',
  style,
  positionKey,
  header,
  footer,
  closeOnEscape = true,
  closeOnOutsideClick = true,
  stopMouseDown = true,
  onClose,
  onMouseLeave,
  containerRef,
  children,
}) => {
  const internalRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [layout, setLayout] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    flippedUp: boolean;
    ready: boolean;
  }>({
    left: 12,
    top: 44,
    flippedUp: placement.startsWith('top'),
    ready: false,
  });

  const setRef = (el: HTMLDivElement | null) => {
    internalRef.current = el;
    if (containerRef) {
      containerRef.current = el;
    }
  };

  useLayoutEffect(() => {
    if (!open) {
      setLayout((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }

    const compute = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const pad = 8;
      const el = internalRef.current;
      const measuredW = el ? Math.min(el.offsetWidth || width, vw - pad * 2) : Math.min(width, vw - pad * 2);
      const measuredH = el ? el.offsetHeight : 0;

      // Mode 1: Right-click viewport point — anchor top-left directly at cursor tip
      if (point) {
        const left =
          point.x + measuredW > vw - pad
            ? Math.max(pad, point.x - measuredW)
            : Math.max(pad, point.x);
        const overflowsBottom = measuredH > 0 && point.y + measuredH > vh - pad;
        const flipUp = overflowsBottom && point.y - measuredH >= pad;
        const top = flipUp
          ? Math.max(pad, point.y - measuredH)
          : overflowsBottom
            ? Math.max(pad, vh - measuredH - pad)
            : Math.max(pad, point.y);

        setLayout({
          left: Math.round(left),
          top: Math.round(top),
          flippedUp: flipUp,
          ready: true,
        });
        return;
      }

      // Mode 2: Anchored element
      const anchor = anchorRef?.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();

      const alignEnd = placement.endsWith('end');
      const preferTop = placement.startsWith('top');

      const rawLeft = alignEnd ? rect.right - measuredW : rect.left;
      const left = Math.max(pad, Math.min(rawLeft, vw - measuredW - pad));

      const spaceBelow = vh - rect.bottom - offset - pad;
      const spaceAbove = rect.top - offset - pad;

      const useTop =
        preferTop
          ? !(measuredH > 0 && spaceAbove < measuredH && spaceBelow > spaceAbove)
          : measuredH > 0 && spaceBelow < measuredH && spaceAbove > spaceBelow;

      if (useTop) {
        setLayout({
          left: Math.round(left),
          bottom: Math.max(pad, Math.round(vh - rect.top + offset)),
          flippedUp: true,
          ready: true,
        });
      } else {
        setLayout({
          left: Math.round(left),
          top: Math.max(pad, Math.min(Math.round(rect.bottom + offset), vh - Math.max(measuredH, 60) - pad)),
          flippedUp: false,
          ready: true,
        });
      }
    };

    compute();
    const raf = window.requestAnimationFrame(compute);
    window.addEventListener('resize', compute);
    window.addEventListener('scroll', compute, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', compute);
      window.removeEventListener('scroll', compute, true);
    };
  }, [open, anchorRef, point?.x, point?.y, placement, width, offset, positionKey]);

  useEffect(() => {
    if (!open || (!closeOnOutsideClick && !closeOnEscape)) return;

    const overlayId = pushOverlay('dropdown');

    const onPointerDown = (e: MouseEvent) => {
      if (!closeOnOutsideClick) return;
      const target = e.target as Node | null;
      if (!target) return;
      if (internalRef.current?.contains(target)) return;
      if (anchorRef?.current?.contains(target)) return;
      if (target instanceof Element && target.closest('[data-mf-submenu="true"]')) return;
      onCloseRef.current();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!closeOnEscape || e.key !== 'Escape') return;
      if (!isTopOverlay(overlayId)) return;
      e.preventDefault();
      e.stopPropagation();
      onCloseRef.current();
    };

    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      popOverlay(overlayId);
      window.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, anchorRef, closeOnOutsideClick, closeOnEscape]);

  if (!open) return null;

  const actualWidth = Math.min(width, typeof window !== 'undefined' ? window.innerWidth - 16 : width);
  const animClass = layout.flippedUp ? 'mf-popover-up' : 'mf-popover-down';

  return createPortal(
    <div
      ref={setRef}
      role={role}
      data-no-drag="true"
      data-dropdown="true"
      data-mf-dropdown="true"
      onMouseDown={(e) => {
        if (stopMouseDown) e.stopPropagation();
      }}
      onClick={(e) => e.stopPropagation()}
      onMouseLeave={onMouseLeave}
      onContextMenu={(e) => e.preventDefault()}
      className={`fixed z-[999] flex max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-[10px] text-xs ${
        layout.ready ? animClass : 'opacity-0'
      } ${className}`}
      style={{
        left: `${layout.left}px`,
        top: layout.top !== undefined ? `${layout.top}px` : undefined,
        bottom: layout.bottom !== undefined ? `${layout.bottom}px` : undefined,
        width: `${actualWidth}px`,
        ...getDropdownSurfaceStyle(palette),
        ...style,
      }}
    >
      {header && (
        <div
          className="shrink-0"
          style={{
            borderBottom: `1px solid ${
              palette.isLight ? 'rgba(15, 23, 42, 0.07)' : hexWithAlpha(palette.border, 0.2)
            }`,
          }}
        >
          {header}
        </div>
      )}

      <div
        className={`mf-no-scrollbar min-h-0 flex-1 overflow-y-auto ${bodyClassName}`}
        style={maxHeight ? { maxHeight: `${maxHeight}px` } : undefined}
      >
        {children}
      </div>

      {footer && (
        <div
          className="shrink-0"
          style={{
            borderTop: `1px solid ${
              palette.isLight ? 'rgba(15, 23, 42, 0.07)' : hexWithAlpha(palette.border, 0.2)
            }`,
            backgroundColor: hexWithAlpha(palette.bg, palette.isLight ? 0.36 : 0.22),
          }}
        >
          {footer}
        </div>
      )}
    </div>,
    document.body
  );
};

/** Alias matching the MindForge UI primitive naming convention. */
export const dropdownContainer = DropdownContainer;
