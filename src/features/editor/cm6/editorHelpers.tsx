/**
 * @file src/features/editor/cm6/editorHelpers.tsx
 * @description Shared breadcrumb symbol extractor, offset/LSP position converter, and Canvas minimap for CodeEditor.
 */
import React, { useEffect, useRef, useState } from 'react';
import { CodeDiagnostic, FileWithPath, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import { BreadcrumbSymbolItem } from '../../breadcrumb';

export type BreadcrumbSymbol = BreadcrumbSymbolItem;

export function offsetToLspPosition(content: string, offset: number): { line: number; character: number } {
  const clamped = Math.max(0, Math.min(offset, content.length));
  let line = 0;
  let lastNl = -1;
  for (let i = 0; i < clamped; i++) {
    if (content.charCodeAt(i) === 10) {
      line++;
      lastNl = i;
    }
  }
  return { line, character: clamped - lastNl - 1 };
}

export function extractBreadcrumbSymbols(
  lines: string[],
  language: FileWithPath['language']
): BreadcrumbSymbol[] {
  const out: BreadcrumbSymbol[] = [];
  const cap = Math.min(lines.length, 4000);
  for (let i = 0; i < cap; i++) {
    const raw = lines[i];
    const trimmed = raw.trimStart();
    if (!trimmed) continue;
    const indent = raw.length - trimmed.length;

    if (language === 'python') {
      const cls = trimmed.match(/^class\s+([A-Za-z_]\w*)/);
      if (cls) {
        out.push({ name: cls[1], kind: 'class', line: i, indent });
        continue;
      }
      const fn = trimmed.match(/^(?:async\s+)?def\s+([A-Za-z_]\w*)/);
      if (fn) out.push({ name: fn[1], kind: 'fn', line: i, indent });
    } else if (language === 'typescript' || language === 'javascript') {
      const cls = trimmed.match(/^(?:export\s+)?(?:abstract\s+)?class\s+([A-Za-z_$]\w*)/);
      if (cls) {
        out.push({ name: cls[1], kind: 'class', line: i, indent });
        continue;
      }
      const typ = trimmed.match(/^(?:export\s+)?(?:interface|type|enum)\s+([A-Za-z_$]\w*)/);
      if (typ) {
        out.push({ name: typ[1], kind: 'type', line: i, indent });
        continue;
      }
      const fn = trimmed.match(
        /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$]\w*)|^(?:export\s+)?const\s+([A-Za-z_$]\w*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$]\w*)\s*=>/
      );
      if (fn) out.push({ name: fn[1] || fn[2], kind: 'fn', line: i, indent });
    } else if (language === 'sql') {
      const tbl = trimmed.match(
        /^CREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMP\s+|TEMPORARY\s+)?(?:TABLE|VIEW|FUNCTION|PROCEDURE|SEQUENCE)\s+(?:IF\s+NOT\s+EXISTS\s+)?["`]?([A-Za-z_][\w.]*)/i
      );
      if (tbl) out.push({ name: tbl[1], kind: 'table', line: i, indent });
    } else if (language === 'rust') {
      const st = trimmed.match(/^(?:pub\s+)?(?:struct|enum|trait|impl)\s+([A-Za-z_]\w*)/);
      if (st) {
        out.push({ name: st[1], kind: 'type', line: i, indent });
        continue;
      }
      const fn = trimmed.match(/^(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/);
      if (fn) out.push({ name: fn[1], kind: 'fn', line: i, indent });
    } else if (language === 'lua') {
      const fn = trimmed.match(/^(?:local\s+)?function\s+([A-Za-z_][\w.:]*)/);
      if (fn) out.push({ name: fn[1], kind: 'fn', line: i, indent });
    } else if (language === 'markdown') {
      const hd = trimmed.match(/^(#{1,3})\s+(.+)/);
      if (hd) out.push({ name: hd[2].trim(), kind: 'heading', line: i, indent: (hd[1].length - 1) * 2 });
    }
  }
  return out;
}

interface CodeMinimapProps {
  lines: string[];
  activeLineIdx: number;
  diagnosticsByLine: Map<number, CodeDiagnostic>;
  palette: ThemePalette;
  onJumpToLine: (lineIdx: number) => void;
}

export const MemoizedMinimap = React.memo<CodeMinimapProps>(
  ({ lines, activeLineIdx, diagnosticsByLine, palette, onJumpToLine }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const wrapRef = useRef<HTMLDivElement | null>(null);
    const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const [size, setSize] = useState<{ w: number; h: number }>({ w: 52, h: 240 });

    useEffect(() => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const measure = () => {
        const w = Math.max(48, Math.floor(wrap.clientWidth - 12));
        const h = Math.max(120, Math.floor(wrap.clientHeight - 16));
        setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      };
      measure();
      const ro = new ResizeObserver(measure);
      ro.observe(wrap);
      return () => ro.disconnect();
    }, []);

    // Rebuild the cached base layer only when document lines, diagnostics, theme, or size change
    useEffect(() => {
      const { w, h } = size;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      let off = baseCanvasRef.current;
      if (!off) {
        off = document.createElement('canvas');
        baseCanvasRef.current = off;
      }
      off.width = w * dpr;
      off.height = h * dpr;
      const octx = off.getContext('2d');
      if (!octx) return;
      octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      octx.clearRect(0, 0, w, h);

      const total = lines.length;
      if (total === 0) return;

      const rowPitch = 4;
      const maxSlots = Math.max(1, Math.floor(h / rowPitch));
      const useDownsample = total > maxSlots;
      const mutedFill = hexWithAlpha(palette.muted, 0.34);

      for (let slot = 0; slot < Math.min(total, maxSlots); slot++) {
        const lineIdx = useDownsample ? Math.floor((slot / maxSlots) * total) : slot;
        const raw = lines[lineIdx] ?? '';
        let indent = 0;
        while (indent < raw.length && (raw.charCodeAt(indent) === 32 || raw.charCodeAt(indent) === 9)) {
          indent += raw.charCodeAt(indent) === 9 ? 2 : 1;
        }
        const trimmedLen = raw.length - indent;
        const y = slot * rowPitch;

        if (diagnosticsByLine.has(lineIdx)) {
          octx.fillStyle = '#F43F5E';
          octx.fillRect(0, y, w, 2);
          continue;
        }

        if (trimmedLen <= 0) continue;
        const x = Math.min(w * 0.4, indent * 1.1);
        const bw = Math.min(w - x, Math.max(4, trimmedLen * 0.85));
        octx.fillStyle = mutedFill;
        octx.fillRect(x, y, bw, 2);
      }
    }, [lines, diagnosticsByLine, palette.muted, size]);

    // O(1) active-line composite on caret movement (zero full-file iteration or layout read)
    useEffect(() => {
      const rafId = window.requestAnimationFrame(() => {
        const canvas = canvasRef.current;
        const off = baseCanvasRef.current;
        if (!canvas || !off) return;
        const { w, h } = size;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
          canvas.width = w * dpr;
          canvas.height = h * dpr;
          canvas.style.width = `${w}px`;
          canvas.style.height = `${h}px`;
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(off, 0, 0);

        const total = lines.length;
        if (total === 0) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const rowPitch = 4;
        const maxSlots = Math.max(1, Math.floor(h / rowPitch));
        const slot =
          total > maxSlots
            ? Math.min(maxSlots - 1, Math.floor((activeLineIdx / Math.max(1, total)) * maxSlots))
            : Math.min(total - 1, Math.max(0, activeLineIdx));
        const y = slot * rowPitch;
        ctx.fillStyle = hexWithAlpha(palette.accent, 0.24);
        ctx.fillRect(0, y - 0.5, w, 3.5);
        ctx.fillStyle = palette.accent;
        ctx.fillRect(0, y + 0.5, Math.min(w, 10), 2);
      });
      return () => window.cancelAnimationFrame(rafId);
    }, [lines, diagnosticsByLine, activeLineIdx, palette.accent, palette.muted, size]);

    return (
      <div
        ref={wrapRef}
        className="hidden w-16 shrink-0 cursor-pointer overflow-hidden px-1.5 py-2 select-none lg:block"
        style={{
          backgroundColor: 'transparent',
          borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.24)}`,
        }}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
          onJumpToLine(Math.floor(ratio * lines.length));
        }}
        data-tooltip="Click minimap to jump to line"
        data-tooltip-pos="left"
      >
        <canvas ref={canvasRef} className="block" />
      </div>
    );
  }
);

MemoizedMinimap.displayName = 'MemoizedMinimap';
