/**
 * @file src/features/terminal/TerminalPromptBar.tsx
 * @description Tab-completion strip and command prompt input bar for the web fallback terminal.
 */
import React from 'react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

export interface TerminalPromptBarProps {
  palette: ThemePalette;
  fontFamily: string;
  completions: string[];
  input: string;
  onInputChange: (value: string) => void;
  onSelectCompletion: (completion: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  activePythonEnvName?: string;
  displayCwd: string;
  displayBranch?: string;
  profileSummary: string;
  running: boolean;
  sessionColor: string;
}

export const TerminalPromptBar: React.FC<TerminalPromptBarProps> = ({
  palette,
  fontFamily,
  completions,
  input,
  onInputChange,
  onSelectCompletion,
  onKeyDown,
  inputRef,
  activePythonEnvName,
  displayCwd,
  displayBranch,
  profileSummary,
  running,
  sessionColor,
}) => {
  return (
    <>
      {completions.length > 0 && (
        <div
          className="flex shrink-0 flex-wrap gap-x-3 gap-y-0.5 px-3.5 py-1.5 font-mono text-[11px]"
          style={{
            backgroundColor: palette.sidebarBg,
            borderTop: `1px solid ${hexWithAlpha(palette.border, 0.25)}`,
            color: palette.text,
          }}
        >
          {completions.slice(0, 12).map((c) => (
            <button
              key={c}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectCompletion(c);
              }}
              className="cursor-pointer hover:underline"
              style={{ color: c.endsWith('/') ? palette.accent : palette.text }}
            >
              {c}
            </button>
          ))}
        </div>
      )}

      <div
        className="flex shrink-0 items-center gap-2 px-3.5 py-2 text-[12px]"
        style={{
          backgroundColor: hexWithAlpha(palette.sidebarBg, 0.52),
          borderTop: `1px solid ${hexWithAlpha(palette.border, 0.22)}`,
          fontFamily: `"${fontFamily}", monospace`,
        }}
      >
        <span className="flex shrink-0 items-center gap-1.5 select-none text-[11.5px]" title={profileSummary}>
          {activePythonEnvName && <span style={{ color: palette.muted }}>({activePythonEnvName})</span>}
          <span className="max-w-[160px] truncate" style={{ color: hexWithAlpha(palette.muted, 0.9) }}>
            {displayCwd}
          </span>
          {displayBranch && (
            <span className="hidden text-[11px] sm:inline" style={{ color: hexWithAlpha(palette.accent, 0.85) }}>
              {displayBranch}
            </span>
          )}
          <span className="font-semibold" style={{ color: running ? palette.muted : sessionColor }}>
            {running ? '⋯' : '❯'}
          </span>
        </span>
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={running ? 'Running… (Ctrl+C to stop)' : 'Run a command…'}
          className="min-w-0 flex-1 bg-transparent text-[12px] outline-none placeholder:opacity-35"
          style={{ color: palette.text }}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
        />
        <span className="hidden shrink-0 font-mono text-[10px] opacity-40 md:inline" style={{ color: palette.muted }}>
          Tab · ↑↓ · ^L
        </span>
      </div>
    </>
  );
};
