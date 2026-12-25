import React from 'react';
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
  activePythonEnvLabel?: string | null;
  onPickPythonEnv?: () => void;
  onGoToLine?: () => void;
  onResetZoom?: () => void;
}

const DIALECT_DISPLAY: Record<SqlDialect, { label: string; color: string }> = {
  postgresql: { label: 'PostgreSQL', color: '#38BDF8' },
  mariadb: { label: 'MariaDB', color: '#C084FC' },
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

/**
 * Featherweight, borderless typographic footer strip — zero pill boxes, zero VS Code status-bar weight.
 */
export const LunaLine: React.FC<LunaLineProps> = React.memo(
  ({
    settings,
    palette,
    vimSubMode,
    activeTitle,
    activeLanguage,
    isDirty,
    wordCount,
    row,
    col,
    statusToast,
    onClickMode,
    onOpenCommandDock,
    onCycleSqlDialect,
    activePythonEnvLabel,
    onPickPythonEnv,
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

    const modeColor =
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
        : palette.accent;

    const zoomPct = Math.round((settings.zoomLevel ?? 1) * 100);
    const dialectMeta = DIALECT_DISPLAY[settings.sqlDialect ?? 'postgresql'];
    const barStyle = cfg.style ?? 'minimal';
    const isPowerline = barStyle === 'powerline';
    const isRounded = barStyle === 'pill';
    const isFloating = barStyle === 'floating';

    const footerStyle: React.CSSProperties = {
      backgroundColor: isFloating
        ? hexWithAlpha(palette.bg, 0.92)
        : isPowerline
          ? hexWithAlpha(palette.surface, 0.65)
          : 'transparent',
      border: isFloating ? `1px solid ${hexWithAlpha(palette.border, 0.45)}` : undefined,
      borderTop: isFloating
        ? `1px solid ${hexWithAlpha(palette.border, 0.45)}`
        : `1px solid ${hexWithAlpha(palette.border, isPowerline ? 0.45 : 0.22)}`,
      fontFamily: `"${settings.fontFamily}", monospace`,
      color: palette.muted,
    };

    const chipClass = isRounded
      ? 'rounded-full px-2 py-0.5'
      : isPowerline
        ? 'rounded-none px-2 py-0.5'
        : 'rounded-md px-1.5 py-0.5';

    const chipSurfaceStyle: React.CSSProperties | undefined = isRounded
      ? {
          backgroundColor: hexWithAlpha(palette.surface, 0.78),
          border: `1px solid ${hexWithAlpha(palette.border, 0.42)}`,
        }
      : undefined;

    const sep = isFloating ? (
      <span className="h-3 w-px opacity-30" style={{ backgroundColor: palette.border }} aria-hidden="true" />
    ) : isRounded || isPowerline ? null : (
      <span className="opacity-30" aria-hidden="true">
        ·
      </span>
    );

    return (
      <footer
        className={`flex h-7 shrink-0 items-center justify-between gap-3 text-[11px] select-none ${
          isPowerline ? 'px-0' : isFloating ? 'mx-2 mb-1.5 rounded-xl px-3' : 'px-3.5'
        }`}
        style={footerStyle}
      >
        {/* Left: Mode Indicator + Active Path + Toast */}
        <div className={`flex h-full min-w-0 items-center ${isPowerline ? 'gap-0' : isRounded ? 'gap-2' : 'gap-2.5'}`}>
          {cfg.showMode && (
            <button
              type="button"
              onClick={onClickMode}
              data-tooltip="Switch Vim / Hybrid mode"
              data-tooltip-pos="top"
              className={`flex shrink-0 cursor-pointer items-center gap-1.5 text-[10px] font-bold tracking-[0.12em] transition-colors ${
                isPowerline
                  ? 'h-full px-3'
                  : isRounded
                    ? 'rounded-full px-2.5 py-0.5'
                    : 'rounded-md px-1.5 py-0.5 hover:bg-white/6'
              }`}
              style={
                isPowerline
                  ? { backgroundColor: modeColor, color: palette.bg }
                  : isRounded
                    ? {
                        backgroundColor: hexWithAlpha(modeColor, 0.16),
                        border: `1px solid ${hexWithAlpha(modeColor, 0.45)}`,
                        color: modeColor,
                      }
                    : { color: modeColor }
              }
            >
              {!isPowerline && (
                <span className="h-2.5 w-[2.5px] rounded-full" style={{ backgroundColor: modeColor }} />
              )}
              {modeLabel}
            </button>
          )}

          {cfg.showFileInfo && (
            <>
              {sep}
              <button
                type="button"
                onClick={onOpenCommandDock}
                data-tooltip="Open command dock"
                data-shortcut=":"
                data-tooltip-pos="top"
                className={`flex max-w-[260px] cursor-pointer items-center gap-1.5 truncate transition-colors hover:bg-white/6 hover:opacity-100 ${
                  isPowerline ? 'h-full px-3' : chipClass
                }`}
                style={{
                  color: hexWithAlpha(palette.text, 0.78),
                  ...(isPowerline
                    ? {
                        backgroundColor: hexWithAlpha(palette.bg, 0.55),
                        borderRight: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                      }
                    : chipSurfaceStyle),
                }}
              >
                <span className="truncate">{activeTitle || 'Workspace'}</span>
                {isDirty && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: palette.accent }}
                  />
                )}
              </button>
            </>
          )}

          {statusToast && (
            <>
              {sep}
              <span
                className={`truncate text-[11px] font-medium ${isPowerline ? 'px-2.5' : ''}`}
                style={{ color: palette.accent }}
              >
                {statusToast}
              </span>
            </>
          )}
        </div>

        {/* Right: Metadata Segments */}
        <div
          className={`flex h-full shrink-0 items-center tabular-nums ${
            isPowerline ? 'gap-0' : isRounded ? 'gap-2' : 'gap-2.5'
          }`}
        >
          {activeLanguage === 'markdown' && cfg.showWordCount && (
            <span className={`hidden opacity-75 md:inline ${isPowerline ? 'px-2.5' : ''}`}>
              {wordCount} words
            </span>
          )}

          {activeLanguage === 'sql' ? (
            <button
              type="button"
              onClick={onCycleSqlDialect}
              data-tooltip="Switch SQL dialect (PostgreSQL / MariaDB / SQLite)"
              data-tooltip-pos="top"
              className={`cursor-pointer font-medium transition-colors hover:bg-white/6 ${
                isPowerline ? 'h-full px-3' : chipClass
              }`}
              style={{
                color: dialectMeta.color,
                ...(isPowerline
                  ? { borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.35)}` }
                  : chipSurfaceStyle),
              }}
            >
              {dialectMeta.label}
            </button>
          ) : activeLanguage === 'python' ? (
            <button
              type="button"
              onClick={onPickPythonEnv}
              data-tooltip="Select Python / Conda / .venv interpreter (:env)"
              data-tooltip-pos="top"
              className={`cursor-pointer font-medium transition-colors hover:bg-white/6 ${
                isPowerline ? 'h-full px-3' : chipClass
              }`}
              style={{
                color: '#34D399',
                ...(isPowerline
                  ? { borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.35)}` }
                  : chipSurfaceStyle),
              }}
            >
              {activePythonEnvLabel ? `Python (${activePythonEnvLabel})` : 'Python'}
            </button>
          ) : (
            activeLanguage && (
              <span className={`hidden opacity-75 sm:inline ${isPowerline ? 'px-2.5' : ''}`}>
                {LANG_LABEL[activeLanguage]}
              </span>
            )
          )}

          {zoomPct !== 100 && (
            <>
              {sep}
              <button
                type="button"
                onClick={onResetZoom}
                data-tooltip="Reset zoom to 100%"
                data-shortcut="Ctrl+0"
                data-tooltip-pos="top"
                className={`cursor-pointer font-medium transition-colors hover:bg-white/6 ${
                  isPowerline ? 'h-full px-2.5' : chipClass
                }`}
                style={{ color: palette.accent, ...chipSurfaceStyle }}
              >
                {zoomPct}%
              </button>
            </>
          )}

          {cfg.showCursorPos && (
            <>
              {sep}
              <button
                type="button"
                onClick={onGoToLine}
                data-tooltip="Go to line"
                data-shortcut="Ctrl+G"
                data-tooltip-pos="top"
                className={`cursor-pointer transition-colors hover:opacity-100 ${
                  isPowerline
                    ? 'h-full px-3 font-semibold'
                    : `${chipClass} hover:bg-white/6`
                }`}
                style={
                  isPowerline
                    ? {
                        backgroundColor: hexWithAlpha(palette.accent, 0.18),
                        color: palette.text,
                        borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
                      }
                    : { color: hexWithAlpha(palette.text, 0.8), ...chipSurfaceStyle }
                }
              >
                Ln {row}, Col {col}
              </button>
            </>
          )}
        </div>
      </footer>
    );
  }
);

LunaLine.displayName = 'LunaLine';
