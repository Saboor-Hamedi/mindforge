/**
 * @file src/features/commandPalette/GoToLinePalette.tsx
 * @description Standalone Ctrl+G Go-to-Line palette styled to match MF IDE's main app UI.
 * Supports `line` and `line:column` navigation with live monospace code context preview.
 * @calledBy src/features/commandPalette/CommandPalette.tsx
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Hash, X } from 'lucide-react';
import { FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

export interface GoToLinePaletteProps {
  activeFile: FileWithPath | null;
  palette: ThemePalette;
  fontFamily: string;
  onJumpToOffset: (fileId: string, offset: number) => void;
  onClose: () => void;
}

export const GoToLinePalette: React.FC<GoToLinePaletteProps> = ({
  activeFile,
  palette,
  fontFamily,
  onJumpToOffset,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const menuRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const focus = () => inputRef.current?.focus({ preventScroll: true });
    focus();
    const raf = window.requestAnimationFrame(focus);
    return () => window.cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('mousedown', onOutside, true);
    return () => window.removeEventListener('mousedown', onOutside, true);
  }, [onClose]);

  const lines = useMemo(
    () => (activeFile ? activeFile.content.split('\n') : []),
    [activeFile]
  );

  const parsed = useMemo(() => {
    const total = Math.max(1, lines.length);
    const clean = query.trim();
    const [rawLine = '', rawCol = ''] = clean.split(':');
    const lineNum = parseInt(rawLine, 10);
    const colNum = rawCol ? parseInt(rawCol, 10) : NaN;
    const targetLine = Number.isFinite(lineNum) ? Math.max(1, Math.min(total, lineNum)) : 1;
    const lineIdx = targetLine - 1;
    const lineText = lines[lineIdx] ?? '';
    const targetCol = Number.isFinite(colNum)
      ? Math.max(1, Math.min(lineText.length + 1, colNum))
      : 1;

    let offset = 0;
    for (let i = 0; i < lineIdx; i++) offset += (lines[i]?.length ?? 0) + 1;
    offset += targetCol - 1;

    return {
      total,
      targetLine,
      targetCol,
      hasCol: Number.isFinite(colNum),
      lineIdx,
      offset,
      prevLine: lineIdx > 0 ? lines[lineIdx - 1] : null,
      currLine: lineText,
      nextLine: lineIdx + 1 < lines.length ? lines[lineIdx + 1] : null,
    };
  }, [lines, query]);

  const handleJump = () => {
    if (!activeFile) return;
    onJumpToOffset(activeFile.id, parsed.offset);
    onClose();
  };

  return (
    <div
      ref={menuRef}
      role="dialog"
      aria-label="Go to Line"
      data-no-drag="true"
      data-dropdown="true"
      className="mf-tooltip-pop fixed top-2 left-1/2 z-[999] flex w-[94%] max-w-[460px] -translate-x-1/2 flex-col overflow-hidden rounded-[8px]"
      style={{
        backgroundColor: palette.sidebarBg,
        boxShadow: palette.isLight
          ? `0 12px 32px rgba(15, 23, 42, 0.2), 0 0 0 1px ${hexWithAlpha(palette.border, 0.72)}`
          : `0 16px 44px rgba(0, 0, 0, 0.65), 0 0 0 1px ${hexWithAlpha(palette.border, 0.52)}`,
        fontFamily: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif',
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Top Input Row */}
      <div
        className="flex items-center gap-2.5 px-3.5 py-2.5"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.42)}` }}
      >
        <Hash className="h-4 w-4 shrink-0" style={{ color: palette.accent }} />
        <input
          ref={inputRef}
          type="text"
          autoFocus
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            const val = e.target.value.replace(/[^0-9:]/g, '');
            setQuery(val);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            } else if (e.key === 'Enter') {
              e.preventDefault();
              handleJump();
            }
          }}
          placeholder={
            activeFile
              ? `Go to line[:col] in ${activeFile.name} (1–${parsed.total})`
              : 'Open a file to jump to a line...'
          }
          className="flex-1 bg-transparent text-[13px] outline-none placeholder:opacity-55"
          style={{ color: palette.text }}
        />
        {query && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            className="cursor-pointer rounded p-1 opacity-55 transition-opacity hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Target Line Context Preview */}
      {activeFile ? (
        <button
          type="button"
          onClick={handleJump}
          className="flex w-full cursor-pointer flex-col gap-1 px-3 py-2 text-left transition-colors"
          style={{ backgroundColor: 'transparent' }}
        >
          <div className="flex items-center justify-between px-1 text-[11px]">
            <span className="font-medium" style={{ color: palette.text }}>
              Line {parsed.targetLine}
              {parsed.hasCol ? `, Col ${parsed.targetCol}` : ''}{' '}
              <span className="font-normal opacity-60" style={{ color: palette.muted }}>
                of {parsed.total}
              </span>
            </span>
            <kbd
              className="inline-flex h-[18px] items-center gap-1 rounded-[4px] px-1.5 font-mono text-[10px] font-medium"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, palette.isLight ? 0.12 : 0.18),
                border: `1px solid ${hexWithAlpha(palette.accent, 0.35)}`,
                color: palette.accent,
              }}
            >
              <CornerDownLeft className="h-2.5 w-2.5" />
              Enter
            </kbd>
          </div>

          <div
            className="overflow-hidden rounded-[6px] py-1 text-[11.5px]"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, palette.isLight ? 0.72 : 0.55),
              border: `1px solid ${hexWithAlpha(palette.border, 0.38)}`,
              fontFamily: `"${fontFamily}", monospace`,
            }}
          >
            {parsed.prevLine !== null && (
              <div className="flex items-center gap-2.5 truncate px-2.5 py-0.5 opacity-45">
                <span className="w-8 shrink-0 text-right tabular-nums" style={{ color: palette.muted }}>
                  {parsed.targetLine - 1}
                </span>
                <span className="truncate" style={{ color: palette.text }}>
                  {parsed.prevLine || ' '}
                </span>
              </div>
            )}
            <div
              className="flex items-center gap-2.5 truncate px-2.5 py-0.5"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, palette.isLight ? 0.14 : 0.18),
              }}
            >
              <span
                className="w-8 shrink-0 text-right font-semibold tabular-nums"
                style={{ color: palette.accent }}
              >
                {parsed.targetLine}
              </span>
              <span className="truncate" style={{ color: palette.text }}>
                {parsed.currLine || '(empty line)'}
              </span>
            </div>
            {parsed.nextLine !== null && (
              <div className="flex items-center gap-2.5 truncate px-2.5 py-0.5 opacity-45">
                <span className="w-8 shrink-0 text-right tabular-nums" style={{ color: palette.muted }}>
                  {parsed.targetLine + 1}
                </span>
                <span className="truncate" style={{ color: palette.text }}>
                  {parsed.nextLine || ' '}
                </span>
              </div>
            )}
          </div>
        </button>
      ) : (
        <div className="px-4 py-4 text-center text-[12px]" style={{ color: palette.muted }}>
          No active file open
        </div>
      )}
    </div>
  );
};
