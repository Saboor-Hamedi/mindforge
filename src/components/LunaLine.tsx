import React from 'react';
import { FileText, Sparkles, Terminal } from 'lucide-react';
import { AppSettings, ThemePalette, VimSubMode } from '../types';
import { hexWithAlpha } from '../data/themes';

interface LunaLineProps {
  settings: AppSettings;
  palette: ThemePalette;
  vimSubMode: VimSubMode;
  activeTitle: string;
  wordCount: number;
  charCount: number;
  row: number;
  col: number;
  scrollPct: number;
  rightPaneAiOpen: boolean;
  statusToast: string | null;
  onClickMode: () => void;
  onOpenCommandDock: () => void;
  onToggleAi: () => void;
  onToggleTerminal: () => void;
}

export const LunaLine: React.FC<LunaLineProps> = ({
  settings,
  palette,
  vimSubMode,
  activeTitle,
  wordCount,
  charCount,
  row,
  col,
  scrollPct,
  rightPaneAiOpen,
  statusToast,
  onClickMode,
  onOpenCommandDock,
  onToggleAi,
  onToggleTerminal,
}) => {
  const cfg = settings.lunaline;
  if (!cfg.enabled) return null;

  const modeLabel =
    settings.editorInputMode === 'hybrid'
      ? 'HYBRID'
      : vimSubMode === 'normal'
      ? 'NORMAL'
      : vimSubMode === 'insert'
      ? 'INSERT'
      : vimSubMode === 'visual_line'
      ? 'V-LINE'
      : 'VISUAL';

  const modeBg =
    cfg.colorMode === 'monochrome'
      ? palette.text
      : cfg.colorMode === 'theme_accent'
      ? palette.accent
      : modeLabel === 'INSERT'
      ? '#10B981'
      : modeLabel === 'VISUAL' || modeLabel === 'V-LINE'
      ? '#A855F7'
      : modeLabel === 'HYBRID'
      ? palette.highlight
      : '#E2E8F0';

  const modeFg = '#0A0E14';
  const readMin = Math.max(1, Math.ceil(wordCount / 220));
  const progressLabel = scrollPct <= 2 ? 'Top' : scrollPct >= 98 ? 'Bot' : `${scrollPct}%`;

  const segRadius =
    cfg.style === 'pill'
      ? '9999px'
      : cfg.style === 'floating'
      ? '8px'
      : cfg.style === 'powerline'
      ? '2px'
      : '0px';

  const segBg = cfg.style === 'minimal' ? 'transparent' : hexWithAlpha(palette.surface, 0.92);
  const segBorder = cfg.style === 'minimal' ? 'none' : `1px solid ${hexWithAlpha(palette.border, 0.7)}`;

  return (
    <footer
      className="flex h-8 shrink-0 items-center justify-between px-2.5 text-[11px] select-none"
      style={{
        backgroundColor: palette.sidebarBg,
        borderTop: `1px solid ${hexWithAlpha(palette.border, 0.75)}`,
        fontFamily: `"${settings.fontFamily}", monospace`,
      }}
    >
      {/* Left Cluster */}
      <div className="flex min-w-0 items-center gap-2">
        {cfg.showMode && (
          <button
            type="button"
            onClick={onClickMode}
            title="Click to toggle Vim / Hybrid mode"
            className="cursor-pointer px-2.5 py-0.5 text-[10px] font-bold tracking-wider transition-opacity hover:opacity-90"
            style={{
              backgroundColor: modeBg,
              color: modeFg,
              borderRadius: segRadius,
            }}
          >
            {modeLabel}
          </button>
        )}

        {cfg.showFileInfo && (
          <button
            type="button"
            onClick={onOpenCommandDock}
            title="Click or press ':' to open Command Dock"
            className="flex max-w-[240px] cursor-pointer items-center gap-1.5 truncate px-2.5 py-0.5 transition-opacity hover:opacity-90"
            style={{
              backgroundColor: segBg,
              border: segBorder,
              borderRadius: segRadius,
              color: palette.text,
            }}
          >
            <FileText className="h-3 w-3 shrink-0" style={{ color: palette.highlight }} />
            <span className="truncate">{activeTitle || 'Untitled Note'}</span>
          </button>
        )}

        {statusToast && (
          <span className="truncate text-[11px]" style={{ color: palette.accent }}>
            {statusToast}
          </span>
        )}
      </div>

      {/* Right Cluster */}
      <div className="flex items-center gap-1.5">
        {(cfg.showWordCount || cfg.showReadingTime || cfg.showCharCount) && (
          <div
            className="hidden items-center gap-1.5 px-2.5 py-0.5 md:flex"
            style={{
              backgroundColor: segBg,
              border: segBorder,
              borderRadius: segRadius,
              color: palette.muted,
            }}
          >
            {cfg.showWordCount && <span>{wordCount} words</span>}
            {cfg.showReadingTime && <span>· {readMin}m read</span>}
            {cfg.showCharCount && <span>· {charCount} chars</span>}
          </div>
        )}

        {cfg.showCursorPos && (
          <div
            className="hidden px-2.5 py-0.5 sm:block"
            style={{
              backgroundColor: segBg,
              border: segBorder,
              borderRadius: segRadius,
              color: palette.highlight,
            }}
          >
            Ln {row}, Col {col}
          </div>
        )}

        {Math.round((settings.zoomLevel ?? 1) * 100) !== 100 && (
          <div
            className="hidden px-2 py-0.5 tabular-nums sm:block"
            style={{
              backgroundColor: segBg,
              border: segBorder,
              borderRadius: segRadius,
              color: palette.accent,
            }}
            title="Editor Zoom (Ctrl+= / Ctrl+- / Ctrl+0)"
          >
            {Math.round((settings.zoomLevel ?? 1) * 100)}%
          </div>
        )}

        {cfg.showProgress && (
          <div
            className="hidden px-2 py-0.5 tabular-nums lg:block"
            style={{
              backgroundColor: segBg,
              border: segBorder,
              borderRadius: segRadius,
              color: palette.muted,
            }}
          >
            {progressLabel}
          </div>
        )}

        {cfg.showEncoding && (
          <div
            className="hidden px-2 py-0.5 xl:block"
            style={{
              backgroundColor: segBg,
              border: segBorder,
              borderRadius: segRadius,
              color: palette.muted,
            }}
          >
            UTF-8 [LF]
          </div>
        )}

        <button
          type="button"
          onClick={onToggleTerminal}
          title="Toggle Embedded Terminal (:term)"
          className="flex cursor-pointer items-center gap-1 px-2 py-0.5 transition-opacity hover:opacity-100"
          style={{
            backgroundColor: segBg,
            border: segBorder,
            borderRadius: segRadius,
            color: palette.muted,
          }}
        >
          <Terminal className="h-3 w-3" />
        </button>

        {cfg.showAiButton && (
          <button
            type="button"
            onClick={onToggleAi}
            title="Toggle AI Agent (Ctrl+Shift+I)"
            className="flex cursor-pointer items-center gap-1.5 px-2.5 py-0.5 transition-colors"
            style={{
              backgroundColor: rightPaneAiOpen ? hexWithAlpha(palette.accent, 0.22) : segBg,
              border: rightPaneAiOpen ? `1px solid ${palette.accent}` : segBorder,
              borderRadius: segRadius,
              color: rightPaneAiOpen ? palette.accent : palette.text,
            }}
          >
            <Sparkles className="h-3 w-3" />
            <span>AI Agent</span>
          </button>
        )}
      </div>
    </footer>
  );
};
