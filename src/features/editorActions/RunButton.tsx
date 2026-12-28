/**
 * @file src/features/editorActions/RunButton.tsx
 * @description Polished action pill button for running Python/JS/TS/SQL files or previewing HTML in browser.
 * Includes crisp hover states, active press feedback, click confirmation flash, and both custom & native tooltips.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Check, ExternalLink, Play } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

export interface RunButtonProps {
  palette: ThemePalette;
  isSqlFile: boolean;
  isPythonFile: boolean;
  isHtmlFile?: boolean;
  onRun: () => void;
}

export const RunButton: React.FC<RunButtonProps> = ({
  palette,
  isSqlFile,
  isPythonFile,
  isHtmlFile = false,
  onRun,
}) => {
  const [hovered, setHovered] = useState(false);
  const [justTriggered, setJustTriggered] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const tooltip = isHtmlFile
    ? 'Open HTML in browser'
    : isSqlFile
      ? 'Run SQL query (selection or statement at cursor)'
      : isPythonFile
        ? 'Run Python file'
        : 'Run file';
  const shortcut = isSqlFile ? 'Ctrl+Enter' : 'F5';
  const label = justTriggered
    ? isHtmlFile
      ? 'Opened'
      : 'Running'
    : isHtmlFile
      ? 'Preview'
      : 'Run';

  const handleClick = () => {
    onRun();
    setJustTriggered(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setJustTriggered(false), 1400);
  };

  const accentColor = justTriggered ? '#34D399' : palette.accent;

  return (
    <button
      type="button"
      onClick={handleClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      data-tooltip={tooltip}
      data-shortcut-action={isSqlFile ? 'runSql' : 'runFile'}
      data-shortcut={shortcut}
      title={`${tooltip} (${shortcut})`}
      aria-label={tooltip}
      className="inline-flex h-[22px] shrink-0 cursor-pointer items-center gap-1 rounded-[5px] px-2 text-[10.5px] font-medium transition-all duration-150 active:scale-[0.96]"
      style={{
        color: accentColor,
        backgroundColor: hexWithAlpha(accentColor, hovered ? 0.2 : justTriggered ? 0.16 : 0.11),
        border: `1px solid ${hexWithAlpha(accentColor, hovered ? 0.48 : 0.24)}`,
        boxShadow: hovered ? `0 0 0 1px ${hexWithAlpha(accentColor, 0.16)}` : 'none',
      }}
    >
      {justTriggered ? (
        <Check className="h-3 w-3 shrink-0" />
      ) : isHtmlFile ? (
        <ExternalLink className="h-3 w-3 shrink-0" />
      ) : (
        <Play className="h-2.5 w-2.5 shrink-0 fill-current" />
      )}
      <span className="leading-none">{label}</span>
    </button>
  );
};
