import React from 'react';
import { Database, FileText } from 'lucide-react';
import { AppSettings, CodeLanguage, SqlDialect, ThemePalette, VimSubMode } from '../types';
import { hexWithAlpha } from '../data/themes';

interface LunaLineProps {
  settings: AppSettings;
  palette: ThemePalette;
  vimSubMode: VimSubMode;
  activeTitle: string;
  activeLanguage?: CodeLanguage | null;
  isDirty?: boolean;
  wordCount: number;
  charCount: number;
  row: number;
  col: number;
  scrollPct: number;
  statusToast: string | null;
  onClickMode: () => void;
  onOpenCommandDock: () => void;
  onCycleSqlDialect?: () => void;
  onGoToLine?: () => void;
  onResetZoom?: () => void;
}

const DIALECT_DISPLAY: Record<SqlDialect, { label: string; color: string }> = {
  postgresql: { label: 'PostgreSQL', color: '#38BDF8' },
  mysql: { label: 'MySQL', color: '#F59E0B' },
  sqlite: { label: 'SQLite', color: '#34D399' },
};

const LANG_LABEL: Record<CodeLanguage, string> = {
  python: 'Python',
  sql: 'SQL',
  typescript: 'TypeScript',
  javascript: 'JavaScript',
  css: 'CSS',
  lua: 'Lua',
  markdown: 'Markdown',
  json: 'JSON',
  html: 'HTML',
  rust: 'Rust',
  bash: 'Bash',
  text: 'Plain Text',
};

export const LunaLine: React.FC<LunaLineProps> = ({
  settings,
  palette,
  vimSubMode,
  activeTitle,
  activeLanguage,
  isDirty,
  wordCount,
  charCount,
  row,
  col,
  scrollPct,
  statusToast,
  onClickMode,
  onOpenCommandDock,
  onCycleSqlDialect,
  onGoToLine,
  onResetZoom,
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
  const zoomPct = Math.round((settings.zoomLevel ?? 1) * 100);
  const dialectMeta = DIALECT_DISPLAY[settings.sqlDialect ?? 'postgresql'];

  const segRadius =
    cfg.style === 'pill'
      ? '9999px'
      : cfg.style === 'floating'
      ? '6px'
      : cfg.style === 'powerline'
      ? '2px'
      : '0px';

  const segBg = cfg.style === 'minimal' ? 'transparent' : hexWithAlpha(palette.surface, 0.85);
  const segBorder = cfg.style === 'minimal' ? 'none' : `1px solid ${hexWithAlpha(palette.border, 0.6)}`;

  return (
    <footer
      className="flex h-7 shrink-0 items-center justify-between gap-3 px-2.5 text-[11px] select-none"
      style={{
        backgroundColor: palette.sidebarBg,
        borderTop: `1px solid ${hexWithAlpha(palette.border, 0.72)}`,
        fontFamily: `"${settings.fontFamily}", monospace`,
      }}
    >
      {/* Left Cluster: Mode, File Path, Status Toast */}
      <div className="flex min-w-0 items-center gap-2">
        {cfg.showMode && (
          <button
            type="button"
            onClick={onClickMode}
            data-tooltip="Switch Editor Input Mode"
            data-tooltip-sub="Toggle between Vim modal & Hybrid editing"
            data-tooltip-pos="top"
            className="cursor-pointer px-2 py-0.5 text-[10px] font-bold tracking-wider transition-opacity hover:opacity-90"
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
            data-tooltip={activeTitle || 'Workspace'}
            data-tooltip-sub="Click or press ':' to open Command Dock"
            data-tooltip-pos="top"
            className="flex max-w-[260px] cursor-pointer items-center gap-1.5 truncate px-2 py-0.5 transition-opacity hover:opacity-90"
            style={{
              backgroundColor: segBg,
              border: segBorder,
              borderRadius: segRadius,
              color: palette.text,
            }}
          >
            <FileText className="h-3 w-3 shrink-0" style={{ color: palette.highlight }} />
            <span className="truncate">{activeTitle || 'Welcome'}</span>
            {isDirty && (
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: palette.accent }}
              />
            )}
          </button>
        )}

        {statusToast && (
          <span className="truncate text-[11px] font-medium" style={{ color: palette.accent }}>
            {statusToast}
          </span>
        )}
      </div>

      {/* Right Cluster: Crisp, Non-Repeating Telemetry */}
      <div className="flex shrink-0 items-center gap-1.5">
        {activeLanguage === 'markdown' && (cfg.showWordCount || cfg.showReadingTime || cfg.showCharCount) && (
          <div
            className="hidden items-center gap-1.5 px-2 py-0.5 md:flex"
            style={{
              backgroundColor: segBg,
              border: segBorder,
              borderRadius: segRadius,
              color: palette.muted,
            }}
          >
            {cfg.showWordCount && <span>{wordCount}w</span>}
            {cfg.showReadingTime && <span>· {readMin}m</span>}
            {cfg.showCharCount && <span>· {charCount}c</span>}
          </div>
        )}

        {activeLanguage === 'sql' ? (
          <button
            type="button"
            onClick={onCycleSqlDialect}
            data-tooltip={`SQL Dialect: ${dialectMeta.label}`}
            data-tooltip-sub="Click to switch PostgreSQL / MySQL / SQLite"
            data-tooltip-pos="top"
            className="flex cursor-pointer items-center gap-1.5 px-2 py-0.5 font-semibold transition-opacity hover:opacity-90"
            style={{
              backgroundColor: hexWithAlpha(dialectMeta.color, 0.14),
              border: `1px solid ${hexWithAlpha(dialectMeta.color, 0.35)}`,
              borderRadius: segRadius,
              color: dialectMeta.color,
            }}
          >
            <Database className="h-3 w-3" />
            <span>{dialectMeta.label}</span>
          </button>
        ) : (
          activeLanguage && (
            <span
              className="hidden px-2 py-0.5 sm:inline-block"
              style={{
                backgroundColor: segBg,
                border: segBorder,
                borderRadius: segRadius,
                color: palette.muted,
              }}
            >
              {LANG_LABEL[activeLanguage]}
            </span>
          )
        )}

        {cfg.showCursorPos && (
          <button
            type="button"
            onClick={onGoToLine}
            data-tooltip="Go to Line"
            data-shortcut="Ctrl+G"
            data-tooltip-pos="top"
            className="hidden cursor-pointer px-2 py-0.5 tabular-nums transition-opacity hover:opacity-90 sm:block"
            style={{
              backgroundColor: segBg,
              border: segBorder,
              borderRadius: segRadius,
              color: palette.highlight,
            }}
          >
            Ln {row}, Col {col}
          </button>
        )}

        <span
          className="hidden px-2 py-0.5 lg:inline-block"
          style={{
            backgroundColor: segBg,
            border: segBorder,
            borderRadius: segRadius,
            color: palette.muted,
          }}
        >
          Spaces: {settings.tabSize}
        </span>

        {zoomPct !== 100 && (
          <button
            type="button"
            onClick={onResetZoom}
            data-tooltip="Reset Editor Zoom to 100%"
            data-shortcut="Ctrl+0"
            data-tooltip-pos="top"
            className="hidden cursor-pointer px-2 py-0.5 tabular-nums sm:block"
            style={{
              backgroundColor: hexWithAlpha(palette.accent, 0.14),
              border: `1px solid ${hexWithAlpha(palette.accent, 0.35)}`,
              borderRadius: segRadius,
              color: palette.accent,
            }}
          >
            {zoomPct}%
          </button>
        )}

        {cfg.showProgress && (
          <span
            className="hidden px-2 py-0.5 tabular-nums xl:inline-block"
            style={{
              backgroundColor: segBg,
              border: segBorder,
              borderRadius: segRadius,
              color: palette.muted,
            }}
          >
            {progressLabel}
          </span>
        )}

        {cfg.showEncoding && (
          <span
            className="hidden px-2 py-0.5 xl:inline-block"
            style={{
              backgroundColor: segBg,
              border: segBorder,
              borderRadius: segRadius,
              color: palette.muted,
            }}
          >
            UTF-8
          </span>
        )}
      </div>
    </footer>
  );
};
