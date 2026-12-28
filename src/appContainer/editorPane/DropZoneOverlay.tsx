/**
 * @file src/appContainer/editorPane/DropZoneOverlay.tsx
 * @description Translucent split-target preview overlay rendered while dragging a file
 * or tab over `AppEditorPane`. Highlights whether dropping will open in a tab or create
 * a left/right/top/bottom split pane.
 */
import React from 'react';
import { Columns2, PanelBottom, PanelLeft, PanelRight, PanelTop } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import type { DropZone } from './editorPaneTypes';

interface DropZoneOverlayProps {
  zone: DropZone;
  dropLabel?: string;
  isEmptyState?: boolean;
  palette: ThemePalette;
}

export const DropZoneOverlay: React.FC<DropZoneOverlayProps> = ({
  zone,
  dropLabel,
  isEmptyState = false,
  palette,
}) => {
  const baseLabel = isEmptyState
    ? 'Drop to open file'
    : zone === 'right'
      ? 'Split Right'
      : zone === 'left'
        ? 'Split Left'
        : zone === 'top'
          ? 'Split Top'
          : zone === 'bottom'
            ? 'Split Bottom'
            : 'Open in Tab';

  const label = dropLabel ? `${baseLabel} · ${dropLabel}` : baseLabel;

  const Icon =
    zone === 'right'
      ? PanelRight
      : zone === 'left'
        ? PanelLeft
        : zone === 'top'
          ? PanelTop
          : zone === 'bottom'
            ? PanelBottom
            : Columns2;

  const bounds: React.CSSProperties =
    isEmptyState || zone === 'center'
      ? { top: '8px', bottom: '8px', left: '8px', right: '8px' }
      : zone === 'right'
        ? { top: '8px', bottom: '8px', left: '50%', right: '8px' }
        : zone === 'left'
          ? { top: '8px', bottom: '8px', left: '8px', right: '50%' }
          : zone === 'bottom'
            ? { top: '50%', bottom: '8px', left: '8px', right: '8px' }
            : { top: '8px', bottom: '50%', left: '8px', right: '8px' };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute z-40 flex items-center justify-center rounded-[5px] border border-dashed backdrop-blur-[1px]"
      style={{
        ...bounds,
        borderColor: palette.accent,
        backgroundColor: hexWithAlpha(palette.accent, 0.12),
        color: palette.accent,
        transition: 'all 120ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      <span
        className="flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-[11.5px] font-semibold shadow-sm"
        style={{
          backgroundColor: hexWithAlpha(palette.bg, 0.92),
          color: palette.accent,
          boxShadow: `0 6px 18px rgba(0, 0, 0, 0.35), 0 0 0 1px ${hexWithAlpha(palette.accent, 0.35)}`,
          fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
        }}
      >
        <Icon className="h-3.5 w-3.5" />
        {label}
      </span>
    </div>
  );
};
