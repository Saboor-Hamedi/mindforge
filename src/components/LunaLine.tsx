import React, { useRef, useState } from 'react';
import { AlertCircle, Check, ChevronDown, Copy, Radio } from 'lucide-react';
import {
  AppSettings,
  CodeLanguage,
  SqlDialect,
  ThemePalette,
  VimSubMode,
} from '../types';
import { hexWithAlpha } from '../data/themes';
import { PythonEnvInfo } from '../utils/tauriBridge';
import { NeovimQuickMenu } from '../features/statusbar/NeovimQuickMenu';
import { PythonEnvDropdown } from '../features/statusbar/PythonEnvDropdown';
import { useEditorStore } from '../stores/useEditorStore';
import { Version } from './Version';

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
  onOpenSettings?: () => void;
  onOpenCommandDock: () => void;
  onCycleSqlDialect?: () => void;
  activePythonEnvLabel?: string | null;
  activePythonEnv?: PythonEnvInfo | null;
  workspaceRootPath?: string | null;
  onSelectPythonEnv?: (env: PythonEnvInfo | null) => void;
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
    onOpenSettings,
    onOpenCommandDock,
    onCycleSqlDialect,
    activePythonEnvLabel,
    activePythonEnv = null,
    workspaceRootPath = null,
    onSelectPythonEnv,
    onPickPythonEnv,
    onGoToLine,
    onResetZoom,
  }) => {
    const liveRow = useEditorStore((s) => s.row);
    const liveCol = useEditorStore((s) => s.col);
    const effectiveRow = liveRow > 0 ? liveRow : row;
    const effectiveCol = liveCol > 0 ? liveCol : col;
    const [modeMenuOpen, setModeMenuOpen] = useState(false);
    const [envMenuOpen, setEnvMenuOpen] = useState(false);
    const [copiedToast, setCopiedToast] = useState(false);
    const modeBtnRef = useRef<HTMLButtonElement | null>(null);
    const envBtnRef = useRef<HTMLButtonElement | null>(null);

    const cfg = settings.lunaline;
    if (!cfg.enabled) return null;

    const modeLabel =
      vimSubMode === 'normal'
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
        ? '#68B09A'
        : modeLabel === 'VISUAL' || modeLabel === 'V-LINE'
        ? '#A799CE'
        : palette.accent;

    const dialectMeta = DIALECT_DISPLAY[settings.sqlDialect ?? 'postgresql'];
    const barStyle = cfg.style ?? 'minimal';
    const isPowerline = barStyle === 'powerline';
    const isRounded = barStyle === 'pill';
    const isFloating = barStyle === 'floating';

    const footerStyle: React.CSSProperties = {
      backgroundColor: isFloating
        ? hexWithAlpha(palette.bg, 0.92)
        : isPowerline
          ? hexWithAlpha(palette.surface, 0.55)
          : 'transparent',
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
          backgroundColor: hexWithAlpha(palette.surface, 0.65),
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
            <>
              <button
                ref={modeBtnRef}
                type="button"
                onClick={() => {
                  setEnvMenuOpen(false);
                  setModeMenuOpen((v) => !v);
                }}
                data-tooltip="Neovim Menu"
                data-tooltip-pos="top"
                className={`flex shrink-0 cursor-pointer items-center gap-1.5 text-[10px] font-bold tracking-[0.12em] transition-colors ${
                  isPowerline
                    ? 'h-full px-3'
                    : isRounded
                      ? 'rounded-full px-2.5 py-0.5'
                      : 'rounded-md px-1.5 py-0.5 hover:bg-[var(--mf-hover)]'
                }`}
                style={
                  isPowerline
                    ? { backgroundColor: modeColor, color: palette.bg }
                    : isRounded
                      ? {
                          backgroundColor: hexWithAlpha(modeColor, 0.16),
                          color: modeColor,
                        }
                      : {
                          backgroundColor: modeMenuOpen ? hexWithAlpha(modeColor, 0.14) : 'transparent',
                          color: modeColor,
                        }
                }
              >
                {!isPowerline && (
                  <span className="h-2.5 w-[2.5px] rounded-full" style={{ backgroundColor: modeColor }} />
                )}
                <span>{modeLabel}</span>
                <ChevronDown
                  className="h-2.5 w-2.5 opacity-70 transition-transform"
                  style={{ transform: modeMenuOpen ? 'rotate(180deg)' : 'none' }}
                />
              </button>

              <NeovimQuickMenu
                open={modeMenuOpen}
                anchorRef={modeBtnRef}
                palette={palette}
                onOpenSettings={() => onOpenSettings?.()}
                onClose={() => setModeMenuOpen(false)}
              />
            </>
          )}

          {cfg.showFileInfo && activeTitle && (
            <>
              {sep}
              <button
                type="button"
                onClick={onOpenCommandDock}
                data-tooltip="Open command dock"
                data-shortcut=":"
                data-tooltip-pos="top"
                className={`flex max-w-[260px] cursor-pointer items-center gap-1.5 truncate transition-colors hover:bg-[var(--mf-hover)] hover:opacity-100 ${
                  isPowerline ? 'h-full px-3' : chipClass
                }`}
                style={{
                  color: hexWithAlpha(palette.text, 0.78),
                  ...(isPowerline
                    ? { backgroundColor: hexWithAlpha(palette.bg, 0.55) }
                    : chipSurfaceStyle),
                }}
              >
                <span className="truncate">{activeTitle}</span>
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
              {statusToast.startsWith('✓') ? (
                <span
                  className={`flex min-w-0 items-center gap-1 truncate text-[11px] font-medium ${isPowerline ? 'px-2.5' : ''}`}
                  style={{ color: palette.text }}
                >
                  <Check className="h-3 w-3 shrink-0" strokeWidth={2.5} style={{ color: '#68B09A' }} />
                  <span className="truncate">{statusToast.replace(/^✓\s*/, '')}</span>
                </span>
              ) : statusToast.startsWith('✗') ? (
                <span
                  className={`flex min-w-0 items-center gap-1.5 text-[11px] font-medium ${isPowerline ? 'px-2.5' : ''}`}
                  style={{ color: '#D47B84' }}
                >
                  <span className="truncate">{statusToast}</span>
                  <button
                    type="button"
                    onClick={() => {
                      const clean = statusToast.replace(/^✗\s*/, '');
                      void navigator.clipboard?.writeText(clean);
                      setCopiedToast(true);
                      window.setTimeout(() => setCopiedToast(false), 1500);
                    }}
                    data-tooltip={copiedToast ? 'Copied!' : 'Copy error'}
                    data-tooltip-pos="top"
                    className="mf-menu-row-danger flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-[3px]"
                    style={{ color: copiedToast ? '#68B09A' : '#D47B84' }}
                  >
                    {copiedToast ? <Check className="h-2.5 w-2.5" /> : <Copy className="h-2.5 w-2.5" />}
                  </button>
                </span>
              ) : (
                <span
                  className={`truncate text-[11px] font-medium ${isPowerline ? 'px-2.5' : ''}`}
                  style={{ color: palette.accent }}
                >
                  {statusToast}
                </span>
              )}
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
              className={`cursor-pointer font-medium transition-colors hover:bg-[var(--mf-hover)] ${
                isPowerline ? 'h-full px-3' : chipClass
              }`}
              style={{
                color: dialectMeta.color,
                ...(isPowerline ? undefined : chipSurfaceStyle),
              }}
            >
              {dialectMeta.label}
            </button>
          ) : activeLanguage === 'python' ? (
            <>
              <button
                ref={envBtnRef}
                type="button"
                onClick={() => {
                  if (onSelectPythonEnv) {
                    setModeMenuOpen(false);
                    setEnvMenuOpen((v) => !v);
                  } else {
                    onPickPythonEnv?.();
                  }
                }}
                data-tooltip="Select Python environment"
                data-tooltip-pos="top"
                className={`flex cursor-pointer items-center gap-1 font-medium transition-colors hover:bg-[var(--mf-hover)] ${
                  isPowerline ? 'h-full px-3' : chipClass
                }`}
                style={{
                  color: '#68B09A',
                  backgroundColor: envMenuOpen ? hexWithAlpha('#68B09A', 0.12) : undefined,
                  ...(isPowerline ? undefined : chipSurfaceStyle),
                }}
              >
                <span>{activePythonEnvLabel ? `Python (${activePythonEnvLabel})` : 'Python'}</span>
                {onSelectPythonEnv && (
                  <ChevronDown
                    className="h-2.5 w-2.5 opacity-70 transition-transform"
                    style={{ transform: envMenuOpen ? 'rotate(180deg)' : 'none' }}
                  />
                )}
              </button>

              {onSelectPythonEnv && (
                <PythonEnvDropdown
                  open={envMenuOpen}
                  anchorRef={envBtnRef}
                  workspaceRootPath={workspaceRootPath}
                  activeEnv={activePythonEnv}
                  palette={palette}
                  onSelectEnv={onSelectPythonEnv}
                  onClose={() => setEnvMenuOpen(false)}
                />
              )}
            </>
          ) : (
            activeLanguage && (
              <span className={`hidden opacity-75 sm:inline ${isPowerline ? 'px-2.5' : ''}`}>
                {LANG_LABEL[activeLanguage]}
              </span>
            )
          )}

          {settings.installedPlugins.includes('ritwickdey.liveserver') &&
            !settings.disabledPlugins.includes('ritwickdey.liveserver') && (
              <>
                {sep}
                <button
                  type="button"
                  onClick={() =>
                    window.dispatchEvent(new CustomEvent('mindforge:toggle-live-preview'))
                  }
                  data-tooltip="Toggle Live Server preview"
                  data-tooltip-pos="top"
                  className={`flex cursor-pointer items-center gap-1 font-medium transition-colors hover:bg-[var(--mf-hover)] ${
                    isPowerline ? 'h-full px-3' : chipClass
                  }`}
                  style={{
                    color: '#34D399',
                    ...(isPowerline ? undefined : chipSurfaceStyle),
                  }}
                >
                  <Radio className="h-2.5 w-2.5 shrink-0" />
                  <span>Go Live</span>
                </button>
              </>
            )}

          {sep}
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('mindforge:toggle-problems'))}
            data-tooltip="Toggle Problems panel"
            data-tooltip-pos="top"
            className={`flex cursor-pointer items-center gap-1 opacity-75 transition-colors hover:bg-[var(--mf-hover)] hover:opacity-100 ${
              isPowerline ? 'h-full px-2.5' : chipClass
            }`}
            style={{ color: hexWithAlpha(palette.text, 0.78), ...(isPowerline ? undefined : chipSurfaceStyle) }}
          >
            <AlertCircle className="h-3 w-3 shrink-0 opacity-80" />
            <span className="hidden sm:inline">Problems</span>
          </button>

          {sep}
          <span
            data-tooltip="MindForge version"
            data-tooltip-pos="top"
            className={`opacity-75 ${isPowerline ? 'h-full px-3 flex items-center' : isRounded ? 'px-1' : ''}`}
            style={{ color: hexWithAlpha(palette.text, 0.72) }}
          >
            <Version />
          </span>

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
                    : `${chipClass} hover:bg-[var(--mf-hover)]`
                }`}
                style={
                  isPowerline
                    ? {
                        backgroundColor: hexWithAlpha(palette.accent, 0.18),
                        color: palette.text,
                      }
                    : { color: hexWithAlpha(palette.text, 0.8), ...chipSurfaceStyle }
                }
              >
                Ln {effectiveRow}, Col {effectiveCol}
              </button>
            </>
          )}
        </div>
      </footer>
    );
  }
);

LunaLine.displayName = 'LunaLine';
