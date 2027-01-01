/**
 * ExplorerViewportExtras.tsx
 * -----------------------------------------------------------------------------
 * Focused UI chrome sub-components extracted from `ExplorerSidebar.tsx`:
 * - `ExplorerFilterBar`: quick inline file-tree filter input
 * - `ExplorerLoadingSkeleton`: workspace tree shimmer rows
 * - `ExplorerDragGhost`: floating pointer drag preview badge
 * - `ExplorerResizeHandle`: vertical splitter drag handle for sidebar width
 */

import React from 'react';
import { FolderOpen, Search, X } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

const SKELETON_ROWS = [
  { d: 0, w: 42, isDir: true },
  { d: 1, w: 64, isDir: false },
  { d: 1, w: 52, isDir: false },
  { d: 1, w: 38, isDir: true },
  { d: 2, w: 68, isDir: false },
  { d: 2, w: 48, isDir: false },
  { d: 0, w: 36, isDir: true },
  { d: 1, w: 58, isDir: false },
  { d: 1, w: 44, isDir: false },
  { d: 0, w: 50, isDir: false },
  { d: 0, w: 34, isDir: false },
];

export const ExplorerFilterBar: React.FC<{
  value: string;
  palette: ThemePalette;
  onChange: (val: string) => void;
  onClose: () => void;
}> = React.memo(({ value, palette, onChange, onClose }) => (
  <div className="px-2 pt-1 pb-1.5">
    <div
      className="flex items-center gap-1.5 rounded-md px-2 py-1"
      style={{
        backgroundColor: hexWithAlpha(palette.bg, 0.6),
        border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
      }}
    >
      <Search className="h-3 w-3 shrink-0 opacity-60" style={{ color: palette.muted }} />
      <input
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            onChange('');
            onClose();
          }
        }}
        placeholder="Filter files..."
        className="w-full bg-transparent text-[11px] outline-none"
        style={{ color: palette.text }}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="cursor-pointer opacity-60 hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  </div>
));

export const ExplorerLoadingSkeleton: React.FC = React.memo(() => (
  <div className="space-y-0.5 px-2.5 py-2" aria-busy="true" aria-label="Loading workspace">
    {SKELETON_ROWS.map((row, idx) => (
      <div
        key={idx}
        className="flex h-[22px] items-center gap-1.5"
        style={{ paddingLeft: `${row.d * 12}px` }}
      >
        <span
          className="mf-skeleton h-[11px] w-[11px] shrink-0 rounded-[2px]"
          style={{ animationDelay: `${idx * 70}ms`, opacity: row.isDir ? 0.75 : 0.45 }}
        />
        <span
          className="mf-skeleton h-[8px] rounded-full"
          style={{
            width: `${row.w}%`,
            animationDelay: `${idx * 70}ms`,
            opacity: row.isDir ? 0.85 : 0.55,
          }}
        />
      </div>
    ))}
  </div>
));

export const ExplorerDragGhost: React.FC<{
  x: number;
  y: number;
  label: string;
  palette: ThemePalette;
}> = React.memo(({ x, y, label, palette }) => (
  <div
    className="pointer-events-none fixed z-[1000] flex items-center gap-1.5 rounded-[6px] px-2.5 py-1 text-[11px] font-medium shadow-lg"
    style={{
      left: `${x + 12}px`,
      top: `${y + 10}px`,
      backgroundColor: palette.sidebarBg,
      color: palette.text,
      border: `1px solid ${hexWithAlpha(palette.accent, 0.55)}`,
    }}
  >
    <FolderOpen className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
    <span className="max-w-[180px] truncate">{label}</span>
  </div>
));

export const ExplorerResizeHandle: React.FC<{
  resizing: boolean;
  palette: ThemePalette;
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onResetWidth: () => void;
}> = React.memo(({ resizing, palette, onPointerDown, onResetWidth }) => (
  <div
    role="separator"
    aria-orientation="vertical"
    onPointerDown={onPointerDown}
    onDoubleClick={onResetWidth}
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
));
