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
      {/* ── LEFT RAIL (High-contrast MF IDE rail with crisp hierarchy & search well) ── */}
      <aside
        className="relative flex h-full shrink-0 flex-col select-none"
        style={{
          width: `${sidebarWidth}px`,
          backgroundColor: 'transparent',
        }}
      >
        {/* Row 1 (h-9 = 36px): matches ExplorerSidebar Row 1 & EditorTabBar rhythm */}
        <div className="flex h-9 shrink-0 items-center justify-between gap-2 px-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              data-tooltip="Back to Editor (Esc)"
              className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-white/10"
              style={{
                color: palette.text,
                backgroundColor: hexWithAlpha(palette.surface, 0.55),
                boxShadow: `inset 0 0 0 1px ${hexWithAlpha(palette.border, 0.4)}`,
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
            <span
              className="truncate text-[12px] font-bold tracking-wider uppercase"
              style={{ color: palette.text }}
            >
              {sidebarTitle}
            </span>
          </div>
          {sidebarHeaderActions && (
            <div className="flex shrink-0 items-center gap-1">{sidebarHeaderActions}</div>
          )}
        </div>

        {/* Row 2 (h-9): Taller, borderless, clean VS Code-style search input */}
        {sidebarSubHeader && (
          <div
            className="flex h-9 shrink-0 items-center px-2.5 pb-1.5"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.36)}` }}
          >
            <div
              className="flex h-7 w-full items-center rounded-[5px] px-2 transition-colors"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, 0.72),
              }}
            >
              {sidebarSubHeader}
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{sidebarBody}</div>

        {/* Optional Pinned Footer */}
        {sidebarFooter && <div className="shrink-0">{sidebarFooter}</div>}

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

      {/* ── RIGHT MAIN CARD (Signature MF IDE elevated surface with accent crest & crisp rim) ── */}
      <section
        className="relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-[7px]"
        style={{
          backgroundColor: palette.bg,
          boxShadow: palette.isLight
            ? `0 10px 30px -10px rgba(15, 23, 42, 0.16), 0 0 0 1px ${hexWithAlpha(palette.border, 0.72)}, inset 0 1px 0 rgba(255, 255, 255, 0.85)`
            : `0 12px 34px -10px rgba(0, 0, 0, 0.62), 0 0 0 1px ${hexWithAlpha(palette.border, 0.56)}, inset 0 1px 0 rgba(255, 255, 255, 0.08)`,
        }}
      >
        {/* Signature MF IDE 2px Forge Accent Crest */}
        <div
          aria-hidden="true"
          className="h-[2px] w-full shrink-0"
          style={{
            background: `linear-gradient(90deg, ${palette.accent}, ${hexWithAlpha(palette.highlight, 0.75)} 45%, ${hexWithAlpha(palette.accent, 0.08)} 100%)`,
          }}
        />

        {/* Row 1 (h-9 = 36px): Elevated tab bar */}
        <header
          className="flex h-9 shrink-0 items-center justify-between gap-3 px-2 select-none"
          style={{
            backgroundColor: palette.sidebarBg,
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.42)}`,
          }}
        >
          <div
            className="relative flex h-7 items-center gap-2 rounded-[5px] px-3 text-[12px] font-semibold"
            style={{
              backgroundColor: palette.bg,
              color: palette.text,
              boxShadow: `0 2px 6px rgba(0, 0, 0, 0.28), inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.35)}`,
            }}
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{
                backgroundColor: palette.accent,
                boxShadow: `0 0 8px ${hexWithAlpha(palette.accent, 0.75)}`,
              }}
            />
            <span>{sidebarTitle}</span>
            <button
              type="button"
              onClick={onClose}
              aria-label={`Close ${sidebarTitle}`}
              data-tooltip="Back to Editor (Esc)"
              className="ml-0.5 flex h-4 w-4 cursor-pointer items-center justify-center rounded transition-colors hover:bg-white/15"
              style={{ color: palette.text }}
            >
              <X className="h-3 w-3" />
            </button>
            <span
              aria-hidden="true"
              className="absolute right-2 bottom-0 left-2 h-[2px] rounded-full"
              style={{ backgroundColor: palette.accent }}
            />
          </div>

          <div className="flex shrink-0 items-center gap-1.5 pr-1">
            {topBarActions}
          </div>
        </header>

        {/* Row 2 (h-8): Crisp high-contrast BreadcrumbBar */}
        <div
          className="flex h-8 shrink-0 items-center gap-1.5 px-4 text-[12px] select-none"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.32),
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.42)}`,
          }}
        >
          <span className="font-medium" style={{ color: palette.muted }}>{sidebarTitle}</span>
          <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: palette.muted }} />
          <span className="truncate font-semibold" style={{ color: palette.text }}>
            {activeBreadcrumb}
          </span>
        </div>

        {/* Scrollable Content */}
        <div ref={contentRef} className={contentClassName}>{children}</div>
      </section>
    </div>
  );
};
