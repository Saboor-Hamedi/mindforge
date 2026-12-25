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
import { ArrowLeft, ChevronRight, X } from 'lucide-react';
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
  palette: ThemePalette;
  onClose: () => void;
}

export const WorkbenchSplitView: React.FC<WorkbenchSplitViewProps> = ({
  sidebarWidth,
  onResizeSidebarWidth,
  sidebarTitle,
  sidebarHeaderActions,
  sidebarBody,
  sidebarFooter,
  activeBreadcrumb,
  topBarActions,
  children,
  contentClassName = 'mf-no-scrollbar min-h-0 flex-1 overflow-y-auto',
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
      {/* ── LEFT RAIL (Seamless twin of ExplorerSidebar: transparent, resizable, zero card box) ── */}
      <aside
        className="relative flex h-full shrink-0 flex-col select-none"
        style={{
          width: `${sidebarWidth}px`,
          backgroundColor: 'transparent',
        }}
      >
        {/* Top Row: matches ExplorerSidebar header rhythm */}
        <div
          className="flex h-9 shrink-0 items-center justify-between gap-2 px-2.5"
          style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onClose}
              data-tooltip="Back to Editor (Esc)"
              className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md opacity-70 transition-opacity hover:bg-white/5 hover:opacity-100"
              style={{ color: palette.text }}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <span
              className="truncate text-[11px] font-semibold tracking-wider uppercase"
              style={{ color: hexWithAlpha(palette.muted, 0.9) }}
            >
              {sidebarTitle}
            </span>
          </div>
          {sidebarHeaderActions && (
            <div className="flex shrink-0 items-center gap-0.5">{sidebarHeaderActions}</div>
          )}
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{sidebarBody}</div>

        {/* Optional Pinned Footer */}
        {sidebarFooter && (
          <div
            className="shrink-0"
            style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
          >
            {sidebarFooter}
          </div>
        )}

        {/* Exact same right-edge drag handle as ExplorerSidebar */}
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
              className="h-12 w-1 rounded-full transition-all group-hover:h-16"
              style={{
                backgroundColor: resizing
                  ? palette.accent
                  : hexWithAlpha(palette.border, 0.72),
              }}
            />
          </div>
        )}
      </aside>

      {/* ── RIGHT MAIN CARD (Exact same rounded-xl surface & border as CodeEditor) ── */}
      <section
        className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl"
        style={{
          backgroundColor: palette.bg,
          border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
        }}
      >
        {/* Unified 36px Top Header Bar matching EditorTabBar */}
        <header
          className="flex h-9 shrink-0 items-center justify-between gap-3 px-3.5 select-none"
          style={{
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.22),
          }}
        >
          <div className="flex min-w-0 items-center gap-1.5 text-[11.5px]">
            <span style={{ color: palette.muted }}>{sidebarTitle}</span>
            <ChevronRight className="h-3 w-3 shrink-0 opacity-45" style={{ color: palette.muted }} />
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
              data-tooltip="Back to Editor"
              data-shortcut="Esc"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-65 transition-opacity hover:bg-white/5 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Scrollable Content */}
        <div className={contentClassName}>{children}</div>
      </section>
    </div>
  );
};
