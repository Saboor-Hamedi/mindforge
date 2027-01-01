/**
 * @file src/components/ImageViewer.tsx
 * @description Rich, crisp image preview surface for PNG, JPG, GIF, WEBP, SVG, ICO, ICNS, BMP & AVIF files.
 * Supports disk-backed streaming via `/api/fs/raw`, inline SVG data URIs, zoom presets, scroll zoom,
 * checkerboard/dark/light preview backdrops, and live natural pixel dimensions.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  Image as ImageIcon,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { convertFileSrc } from '@tauri-apps/api/core';
import { FileWithPath, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { isTauriRuntime, joinDiskPath } from '../utils/tauriBridge';

export const IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'ico',
  'icns',
  'bmp',
  'avif',
]);

export function isImageFileName(name: string): boolean {
  const dot = name.lastIndexOf('.');
  if (dot < 0) return false;
  return IMAGE_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

type BackdropMode = 'checker' | 'dark' | 'light' | 'slate';

interface ImageViewerProps {
  file: FileWithPath;
  workspaceRootPath?: string | null;
  palette: ThemePalette;
}

export const ImageViewer: React.FC<ImageViewerProps> = ({
  file,
  workspaceRootPath,
  palette,
}) => {
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const [backdrop, setBackdrop] = useState<BackdropMode>('checker');
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attemptIdx, setAttemptIdx] = useState(0);
  const [retryNonce, setRetryNonce] = useState(0);

  const ext = useMemo(() => {
    const dot = file.name.lastIndexOf('.');
    return dot >= 0 ? file.name.slice(dot + 1).toUpperCase() : 'IMG';
  }, [file.name]);

  const candidateSrcs = useMemo(() => {
    const list: string[] = [];
    const trimmed = (file.content || '').trim();
    if (trimmed.startsWith('data:image/')) {
      list.push(trimmed);
    } else if (
      file.name.toLowerCase().endsWith('.svg') &&
      /^(?:\uFEFF)?(?:\s*(?:<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->))*\s*<svg[\s>]/i.test(trimmed)
    ) {
      list.push(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(trimmed)}`);
    }

    const cleanRel = file.path.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
    if (cleanRel) {
      // In Tauri desktop builds, native asset:// conversion loads disk images directly without Express
      if (workspaceRootPath && isTauriRuntime()) {
        try {
          list.push(convertFileSrc(joinDiskPath(workspaceRootPath, cleanRel)));
        } catch {
          // fall through to Express raw endpoint
        }
      }

      const withRoot = new URLSearchParams();
      withRoot.set('path', cleanRel);
      if (workspaceRootPath) withRoot.set('root', workspaceRootPath);
      if (retryNonce > 0) withRoot.set('v', String(retryNonce));
      list.push(`/api/fs/raw?${withRoot.toString()}`);

      if (workspaceRootPath) {
        const noRoot = new URLSearchParams();
        noRoot.set('path', cleanRel);
        if (retryNonce > 0) noRoot.set('v', String(retryNonce));
        list.push(`/api/fs/raw?${noRoot.toString()}`);
      }
    }

    return Array.from(new Set(list));
  }, [file.content, file.name, file.path, workspaceRootPath, retryNonce]);

  const srcUrl = candidateSrcs[attemptIdx] ?? '';

  useEffect(() => {
    setZoom('fit');
    setDims(null);
    setFailed(false);
    setAttemptIdx(0);
  }, [file.id, file.path, workspaceRootPath, retryNonce]);

  const stepZoom = (dir: 1 | -1) => {
    setZoom((prev) => {
      const current = prev === 'fit' ? 1 : prev;
      const next = Math.round((current + dir * 0.25) * 100) / 100;
      return Math.max(0.25, Math.min(8, next));
    });
  };

  const backdropStyle = useMemo<React.CSSProperties>(() => {
    if (backdrop === 'dark') return { backgroundColor: '#0E1117' };
    if (backdrop === 'light') return { backgroundColor: '#F3F4F6' };
    if (backdrop === 'slate') return { backgroundColor: '#1E293B' };
    return {
      backgroundColor: palette.isLight ? '#E5E7EB' : '#1A1F29',
      backgroundImage: palette.isLight
        ? 'linear-gradient(45deg, #D1D5DB 25%, transparent 25%), linear-gradient(-45deg, #D1D5DB 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #D1D5DB 75%), linear-gradient(-45deg, transparent 75%, #D1D5DB 75%)'
        : 'linear-gradient(45deg, #242A36 25%, transparent 25%), linear-gradient(-45deg, #242A36 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #242A36 75%), linear-gradient(-45deg, transparent 75%, #242A36 75%)',
      backgroundSize: '20px 20px',
      backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
    };
  }, [backdrop, palette.isLight]);

  const zoomLabel = zoom === 'fit' ? 'Fit' : `${Math.round(zoom * 100)}%`;

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden select-none"
      style={{
        backgroundColor: palette.bg,
        color: palette.text,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Clean top viewer toolbar */}
      <div
        className="flex h-10 shrink-0 items-center justify-between gap-3 px-3.5 text-[11.5px]"
        style={{
          backgroundColor: palette.sidebarBg,
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <ImageIcon className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
          <span className="truncate font-semibold">{file.name}</span>
          <span
            className="rounded-[4px] px-1.5 py-[1px] font-mono text-[10px] font-medium"
            style={{
              backgroundColor: hexWithAlpha(palette.accent, 0.14),
              color: palette.accent,
            }}
          >
            {ext}
          </span>
          {dims && (
            <span className="font-mono text-[11px] tabular-nums" style={{ color: palette.muted }}>
              {dims.w} × {dims.h} px
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {/* Backdrop toggle */}
          <div
            className="flex items-center gap-1 rounded-[5px] p-0.5"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.6),
              border: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
            }}
          >
            {(
              [
                { id: 'checker', label: 'Grid' },
                { id: 'dark', label: 'Dark' },
                { id: 'slate', label: 'Slate' },
                { id: 'light', label: 'Light' },
              ] as const
            ).map((opt) => {
              const active = backdrop === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setBackdrop(opt.id)}
                  className="cursor-pointer rounded-[3px] px-2 py-0.5 text-[10.5px] font-medium transition-colors"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.accent, 0.2) : 'transparent',
                    color: active ? palette.text : palette.muted,
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Zoom controls */}
          <div
            className="flex items-center rounded-[5px]"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.6),
              border: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
            }}
          >
            <button
              type="button"
              onClick={() => stepZoom(-1)}
              title="Zoom out"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-l-[5px] hover:bg-[var(--mf-hover-strong)]"
              style={{ color: palette.text }}
            >
              <Minus className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => (z === 'fit' ? 1 : 'fit'))}
              title="Toggle Fit / 100%"
              className="min-w-[44px] cursor-pointer px-1.5 text-center font-mono text-[10.5px] font-medium tabular-nums"
              style={{ color: palette.text }}
            >
              {zoomLabel}
            </button>
            <button
              type="button"
              onClick={() => stepZoom(1)}
              title="Zoom in"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-r-[5px] hover:bg-[var(--mf-hover-strong)]"
              style={{ color: palette.text }}
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setZoom(1)}
            title="Actual size (100%)"
            className="flex h-6 cursor-pointer items-center gap-1 rounded-[5px] px-2 text-[10.5px] font-medium hover:bg-[var(--mf-hover-strong)]"
            style={{
              color: palette.muted,
              border: `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
            }}
          >
            <Maximize2 className="h-2.5 w-2.5" />
            <span>1:1</span>
          </button>

          <button
            type="button"
            onClick={() => setZoom('fit')}
            title="Fit to viewport"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] hover:bg-[var(--mf-hover-strong)]"
            style={{
              color: palette.muted,
              border: `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
            }}
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Main Preview Canvas */}
      <div
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto p-6"
        style={backdropStyle}
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            stepZoom(e.deltaY < 0 ? 1 : -1);
          }
        }}
      >
        {failed || !srcUrl ? (
          <div
            className="flex max-w-md flex-col items-center gap-2.5 rounded-lg p-6 text-center"
            style={{
              backgroundColor: hexWithAlpha(palette.sidebarBg, 0.92),
              border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
            }}
          >
            <ImageIcon className="h-7 w-7 opacity-45" style={{ color: palette.muted }} />
            <div className="text-[13px] font-semibold">Unable to preview this image</div>
            <div className="text-[11.5px]" style={{ color: palette.muted }}>
              {ext === 'ICNS'
                ? 'macOS .icns container format may not decode in all browser engines.'
                : `Could not load "${file.path}" from the active workspace.`}
            </div>
            <button
              type="button"
              onClick={() => {
                setAttemptIdx(0);
                setFailed(false);
                setRetryNonce((n) => n + 1);
              }}
              className="mt-1 inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-medium transition-opacity hover:opacity-90"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, 0.16),
                color: palette.accent,
              }}
            >
              <RotateCcw className="h-3 w-3" />
              Retry preview
            </button>
          </div>
        ) : (
          <img
            key={srcUrl}
            src={srcUrl}
            alt={file.name}
            draggable={false}
            onLoad={(e) => {
              const img = e.currentTarget;
              setDims({ w: img.naturalWidth, h: img.naturalHeight });
              setFailed(false);
            }}
            onError={() => {
              if (attemptIdx + 1 < candidateSrcs.length) {
                setAttemptIdx((i) => i + 1);
              } else {
                setFailed(true);
              }
            }}
            className="rounded-[2px] shadow-2xl transition-transform duration-100"
            style={
              zoom === 'fit'
                ? {
                    maxWidth: '100%',
                    maxHeight: '100%',
                    objectFit: 'contain',
                  }
                : {
                    width: dims ? `${Math.round(dims.w * zoom)}px` : undefined,
                    height: dims ? `${Math.round(dims.h * zoom)}px` : undefined,
                    maxWidth: 'none',
                    maxHeight: 'none',
                    imageRendering: zoom >= 3 ? 'pixelated' : 'auto',
                  }
            }
          />
        )}
      </div>

      {/* Subtle footer path bar */}
      <div
        className="flex h-7 shrink-0 items-center justify-between px-3.5 text-[10.5px]"
        style={{
          backgroundColor: palette.sidebarBg,
          borderTop: `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
          color: palette.muted,
        }}
      >
        <span className="truncate font-mono">{file.path}</span>
        <span>Ctrl+Scroll to zoom · Click Fit / 100%</span>
      </div>
    </div>
  );
};
