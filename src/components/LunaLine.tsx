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

    return (
      <footer
        className="flex h-7 shrink-0 items-center justify-between gap-4 px-3.5 text-[11px] select-none"
        style={{
          backgroundColor: 'transparent',
          borderTop: `1px solid ${hexWithAlpha(palette.border, 0.22)}`,
          fontFamily: `"${settings.fontFamily}", monospace`,
          color: palette.muted,
        }}
      >
        {/* Left: Bespoke Mode Notch + Active Path + Toast */}
        <div className="flex min-w-0 items-center gap-2.5">
          {cfg.showMode && (
            <button
              type="button"
              onClick={onClickMode}
              data-tooltip="Switch Vim / Hybrid mode"
              data-tooltip-pos="top"
              className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-[0.12em] transition-colors hover:bg-white/6"
              style={{ color: modeColor }}
            >
              <span className="h-2.5 w-[2.5px] rounded-full" style={{ backgroundColor: modeColor }} />
              {modeLabel}
            </button>
          )}

          {cfg.showFileInfo && (
            <>
              <span className="opacity-30" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={onOpenCommandDock}
                data-tooltip="Open command dock"
                data-shortcut=":"
                data-tooltip-pos="top"
                className="flex max-w-[260px] cursor-pointer items-center gap-1.5 truncate rounded-md px-1.5 py-0.5 transition-colors hover:bg-white/6 hover:opacity-100"
                style={{ color: hexWithAlpha(palette.text, 0.72) }}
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
              <span className="opacity-30" aria-hidden="true">
                ·
              </span>
              <span className="truncate text-[11px] font-medium" style={{ color: palette.accent }}>
                {statusToast}
              </span>
            </>
          )}
        </div>

        {/* Right: Clean Unboxed Metadata */}
        <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
          {activeLanguage === 'markdown' && cfg.showWordCount && (
            <span className="hidden opacity-75 md:inline">{wordCount} words</span>
          )}

          {activeLanguage === 'sql' ? (
            <button
              type="button"
              onClick={onCycleSqlDialect}
              data-tooltip="Switch SQL dialect (PostgreSQL / MariaDB / SQLite)"
              data-tooltip-pos="top"
              className="cursor-pointer rounded-md px-1.5 py-0.5 font-medium transition-colors hover:bg-white/6"
              style={{ color: dialectMeta.color }}
            >
              {dialectMeta.label}
            </button>
          ) : activeLanguage === 'python' ? (
            <button
              type="button"
              onClick={onPickPythonEnv}
              data-tooltip="Select Python / Conda / .venv interpreter (:env)"
              data-tooltip-pos="top"
              className="cursor-pointer rounded-md px-1.5 py-0.5 font-medium transition-colors hover:bg-white/6"
              style={{ color: '#34D399' }}
            >
              {activePythonEnvLabel ? `Python (${activePythonEnvLabel})` : 'Python'}
            </button>
          ) : (
            activeLanguage && (
              <span className="hidden opacity-75 sm:inline">{LANG_LABEL[activeLanguage]}</span>
            )
          )}

          {zoomPct !== 100 && (
            <>
              <span className="opacity-30" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={onResetZoom}
                data-tooltip="Reset zoom to 100%"
                data-shortcut="Ctrl+0"
                data-tooltip-pos="top"
                className="cursor-pointer rounded-md px-1.5 py-0.5 font-medium transition-colors hover:bg-white/6"
                style={{ color: palette.accent }}
              >
                {zoomPct}%
              </button>
            </>
          )}

          {cfg.showCursorPos && (
            <>
              <span className="opacity-30" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={onGoToLine}
                data-tooltip="Go to line"
                data-shortcut="Ctrl+G"
                data-tooltip-pos="top"
                className="cursor-pointer rounded-md px-1.5 py-0.5 transition-colors hover:bg-white/6 hover:opacity-100"
                style={{ color: hexWithAlpha(palette.text, 0.78) }}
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
