/**
 * @file src/features/terminal/TerminalPaneOverlays.tsx
 * @description Floating overlays for `XtermPtyPane`:
 *  1. Smart Scroll-Lock "Jump to Bottom" pill (with live-output pulse indicator).
 *  2. Graceful Crash / Process Exit Recovery bar (Restart, Clean Profile, Fallback to Default).
 */
import React from 'react';
import { AlertCircle, ArrowDown, RotateCcw, Sparkles, Terminal as TerminalIcon, X } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { getDropdownSurfaceStyle } from '../../components/ui';

export interface TerminalExitInfo {
  code: number | null;
  error?: string;
}

interface TerminalPaneOverlaysProps {
  palette: ThemePalette;
  scrolledUp: boolean;
  hasNewOutputWhileScrolled: boolean;
  onJumpToBottom: () => void;
  exitInfo: TerminalExitInfo | null;
  onRestart: (opts?: { cleanProfile?: boolean; profileId?: string }) => void;
  onDismissExit: () => void;
}

export const TerminalPaneOverlays: React.FC<TerminalPaneOverlaysProps> = ({
  palette,
  scrolledUp,
  hasNewOutputWhileScrolled,
  onJumpToBottom,
  exitInfo,
  onRestart,
  onDismissExit,
}) => {
  const isErrorExit = Boolean(exitInfo?.error || (exitInfo && exitInfo.code !== null && exitInfo.code !== 0));

  return (
    <>
      {scrolledUp && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onJumpToBottom();
          }}
          className="absolute right-3.5 bottom-3 z-20 flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium shadow-md transition-transform hover:scale-[1.03] active:scale-[0.98]"
          style={{
            ...getDropdownSurfaceStyle(palette),
            color: palette.text,
            fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
          }}
        >
          {hasNewOutputWhileScrolled && (
            <span
              className="h-1.5 w-1.5 animate-pulse rounded-full"
              style={{ backgroundColor: palette.accent }}
            />
          )}
          <ArrowDown className="h-3 w-3" style={{ color: palette.accent }} />
          <span>Jump to Bottom</span>
        </button>
      )}

      {exitInfo && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute right-3 bottom-3 left-3 z-20 flex flex-wrap items-center justify-between gap-2 rounded-[7px] px-3 py-2 text-[11.5px]"
          style={{
            ...getDropdownSurfaceStyle(palette),
            borderColor: isErrorExit ? hexWithAlpha('#FB7185', 0.45) : undefined,
            fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
          }}
        >
          <div className="flex min-w-0 items-center gap-2">
            {isErrorExit ? (
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
            ) : (
              <TerminalIcon className="h-3.5 w-3.5 shrink-0" style={{ color: palette.muted }} />
            )}
            <span className="truncate font-medium" style={{ color: isErrorExit ? '#FB7185' : palette.text }}>
              {exitInfo.error
                ? `Shell failed to start: ${exitInfo.error}`
                : `Shell exited${exitInfo.code !== null ? ` (code ${exitInfo.code})` : ''}`}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => onRestart()}
              className="flex h-6 cursor-pointer items-center gap-1 rounded px-2 text-[11px] font-semibold transition-opacity hover:opacity-90"
              style={{ backgroundColor: palette.accent, color: palette.bg }}
            >
              <RotateCcw className="h-3 w-3" />
              <span>Restart</span>
            </button>
            <button
              type="button"
              onClick={() => onRestart({ cleanProfile: true })}
              title="Restart without loading shell rc/profile scripts"
              className="flex h-6 cursor-pointer items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, 0.7),
                border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                color: palette.text,
              }}
            >
              <Sparkles className="h-3 w-3" style={{ color: palette.accent }} />
              <span>Clean Profile</span>
            </button>
            {isErrorExit && (
              <button
                type="button"
                onClick={() => onRestart({ profileId: 'auto' })}
                title="Fallback to OS auto-detected default shell"
                className="flex h-6 cursor-pointer items-center gap-1 rounded px-2 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
                style={{
                  backgroundColor: hexWithAlpha(palette.bg, 0.7),
                  border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                  color: palette.muted,
                }}
              >
                <span>Default Shell</span>
              </button>
            )}
            <button
              type="button"
              onClick={onDismissExit}
              title="Dismiss"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover)]"
              style={{ color: palette.muted }}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}
    </>
  );
};
