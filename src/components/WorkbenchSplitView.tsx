/**
 * @file src/components/WorkbenchSplitView.tsx
 * @description Shared seamless two-pane workbench shell used by Settings and Extensions
 * so they match the ExplorerSidebar + CodeEditor geometry pixel-for-pixel:
 *  - Left rail: transparent on palette.sidebarBg, exact same user-resizable `sidebarWidth`,
 *    and the exact same right-edge drag handle (double-click resets to 228px).
 *  - Right card: rounded-xl surface on palette.bg with matching border alpha and a unified
 *    36px (`h-9`) top header bar matching EditorTabBar.
 * @calledBy
 *  - src/components/SettingsStudio.tsx
 *  - src/components/MarketplaceView.tsx
 * @collaborators
 *  - src/components/ExplorerSidebar.tsx (visual twin)
 *  - src/components/StudioMainSurface.tsx
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React, { useCallback, useState } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';

export interface WorkbenchSplitViewProps {
  /** Shared sidebar width synced with ExplorerSidebar. */
  sidebarWidth: number;
  /** Shared sidebar resize callback synced with ExplorerSidebar. */
  onResizeSidebarWidth?: (nextWidth: number) => void;
  /** Left rail title (e.g. "Settings" or "Extensions"). */
  sidebarTitle: string;
  /** Optional right-side icon buttons inside the left rail header. */
  sidebarHeaderActions?: React.ReactNode;
  /** Optional Row 2 (28px / h-7) sub-header in the left rail aligned 1:1 with the right pane's breadcrumb bar. */
  sidebarSubHeader?: React.ReactNode;
  /** Content rendered inside the left rail below its header. */
  sidebarBody: React.ReactNode;
  /** Optional footer pinned to the bottom of the left rail. */
  sidebarFooter?: React.ReactNode;
  /** Breadcrumb tail shown in the right card's unified 36px top bar. */
  activeBreadcrumb: string;
  /** Optional actions rendered on the right side of the top bar before Close. */
  topBarActions?: React.ReactNode;
  /** Main scrollable content inside the right card. */
  children: React.ReactNode;
  /** Optional className override for the right scrollable body container. */
  contentClassName?: string;
  /** Optional ref to the right scrollable body container (e.g. for j/k keyboard scrolling). */
  contentRef?: React.RefObject<HTMLDivElement | null>;
  palette: ThemePalette;
  onClose: () => void;
}

export const WorkbenchSplitView: React.FC<WorkbenchSplitViewProps> = ({
  sidebarWidth,
  onResizeSidebarWidth,
  sidebarTitle,
  sidebarHeaderActions,
  sidebarSubHeader,
  sidebarBody,
  sidebarFooter,
  activeBreadcrumb,
  topBarActions,
  children,
  contentClassName = 'mf-no-scrollbar min-h-0 flex-1 overflow-y-auto',
  contentRef,
  palette,
  onClose,
}) => {
  const [resizing, setResizing] = useState(false);

  const startResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!onResizeSidebarWidth) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startW = sidebarWidth;
      setResizing(true);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onMove = (ev: PointerEvent) => {
        const next = Math.max(196, Math.min(460, Math.round(startW + (ev.clientX - startX))));
        onResizeSidebarWidth(next);
      };
      const onUp = () => {
        setResizing(false);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [sidebarWidth, onResizeSidebarWidth]
  );

  return (
    <div
      className="flex min-h-0 flex-1 gap-2 overflow-hidden"
      style={{
        color: palette.text,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* ── LEFT RAIL (Quiet, subtle VS Code-grade sidebar) ── */}
      <aside
        className="relative flex h-full shrink-0 flex-col select-none"
        style={{
          width: `${sidebarWidth}px`,
          backgroundColor: 'transparent',
        }}
      >
        {/* Row 1 (h-9 = 36px): Calm section title without redundant back button */}
        <div className="flex h-9 shrink-0 items-center justify-between gap-2 px-3">
          <span
            className="truncate text-[11px] font-semibold tracking-[0.04em] uppercase"
            style={{ color: hexWithAlpha(palette.muted, 0.9) }}
          >
            {sidebarTitle}
          </span>
          {sidebarHeaderActions && (
            <div className="flex shrink-0 items-center gap-0.5">{sidebarHeaderActions}</div>
          )}
        </div>

        {/* Row 2: Unified flat search input well aligned pixel-for-pixel across Settings & Extensions */}
        {sidebarSubHeader && (
          <div className="flex shrink-0 items-center px-2.5 pb-2">
            <div
              className="flex h-[28px] w-full items-center rounded-[5px] px-2 transition-colors focus-within:ring-1"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, palette.isLight ? 0.78 : 0.45),
                border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.55 : 0.36)}`,
                '--tw-ring-color': hexWithAlpha(palette.accent, 0.45),
              } as React.CSSProperties}
            >
              {sidebarSubHeader}
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{sidebarBody}</div>

        {/* Optional Pinned Footer */}
        {sidebarFooter && <div className="shrink-0">{sidebarFooter}</div>}

        {/* Unified right-edge splitter with visible resize knob */}
        {onResizeSidebarWidth && (
          <div
            role="separator"
            aria-orientation="vertical"
            onPointerDown={startResize}
            onDoubleClick={() => onResizeSidebarWidth(228)}
            data-tooltip="Drag to resize sidebar (double-click to reset)"
            data-tooltip-pos="right"
            className="group absolute top-0 -right-1.5 bottom-0 z-20 flex w-3 cursor-col-resize items-center justify-center select-none"
          >
            <span
              className="pointer-events-none absolute top-0 bottom-0 w-px transition-opacity duration-150 group-hover:opacity-100"
              style={{
                backgroundColor: resizing ? palette.accent : hexWithAlpha(palette.border, 0.55),
                opacity: resizing ? 1 : 0,
              }}
            />
            <span
              className="relative h-9 w-[3px] rounded-full transition-all duration-150 group-hover:h-14"
              style={{
                backgroundColor: resizing
                  ? palette.accent
                  : hexWithAlpha(palette.muted, palette.isLight ? 0.55 : 0.45),
              }}
            />
          </div>
        )}
      </aside>

      {/* ── RIGHT MAIN PANE (Single flat unified header + clean canvas) ── */}
      <section
        className="relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-[6px]"
        style={{
          backgroundColor: palette.bg,
          border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.42 : 0.24)}`,
        }}
      >
        {/* Single unified h-9 header: Breadcrumb on left, actions + Close on right */}
        <header
          className="flex h-9 shrink-0 items-center justify-between gap-3 px-4 select-none"
          style={{
            borderBottom: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.32 : 0.2)}`,
          }}
        >
          <div className="flex min-w-0 items-center gap-1.5 text-[12px]">
            <span className="shrink-0" style={{ color: hexWithAlpha(palette.muted, 0.78) }}>
              {sidebarTitle}
            </span>
            <ChevronRight className="h-3 w-3 shrink-0 opacity-40" style={{ color: palette.muted }} />
            <span className="truncate font-medium" style={{ color: palette.text }}>
              {activeBreadcrumb}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {topBarActions}
            <button
              type="button"
              onClick={onClose}
              aria-label={`Close ${sidebarTitle}`}
              data-tooltip="Close (Esc)"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] opacity-60 transition-all hover:bg-[var(--mf-hover-strong)] hover:opacity-100"
              style={{ color: palette.text }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Scrollable Content */}
        <div ref={contentRef} className={contentClassName}>{children}</div>
      </section>
    </div>
  );
};
