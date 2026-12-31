/**
 * @file src/features/terminal/TerminalSearchBar.tsx
 * @description VS Code-style floating in-terminal Find bar (Ctrl+F) backed by
 * `@xterm/addon-search`, supporting case sensitivity, whole word, regex, and match counts.
 */
import React, { useEffect, useRef } from 'react';
import { ArrowDown, ArrowUp, CaseSensitive, Regex, WholeWord, X } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { getDropdownSurfaceStyle } from '../../components/ui';

export interface TerminalSearchOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
}

interface TerminalSearchBarProps {
  open: boolean;
  query: string;
  options: TerminalSearchOptions;
  resultIndex: number;
  resultCount: number;
  palette: ThemePalette;
  onQueryChange: (q: string) => void;
  onToggleOption: (key: keyof TerminalSearchOptions) => void;
  onFindNext: () => void;
  onFindPrev: () => void;
  onClose: () => void;
}

export const TerminalSearchBar: React.FC<TerminalSearchBarProps> = ({
  open,
  query,
  options,
  resultIndex,
  resultCount,
  palette,
  onQueryChange,
  onToggleOption,
  onFindNext,
  onFindPrev,
  onClose,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 10);
    return () => window.clearTimeout(id);
  }, [open]);

  if (!open) return null;

  const hasQuery = query.length > 0;
  const countLabel = !hasQuery
    ? ''
    : resultCount > 0
      ? `${resultIndex + 1} of ${resultCount}`
      : 'No results';

  const optBtnStyle = (active: boolean) => ({
    backgroundColor: active ? hexWithAlpha(palette.accent, 0.2) : 'transparent',
    color: active ? palette.accent : palette.muted,
  });

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      className="absolute top-2 right-3 z-20 flex items-center gap-1 rounded-[6px] px-2 py-1 text-[11.5px]"
      style={{
        ...getDropdownSurfaceStyle(palette),
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (e.shiftKey) onFindPrev();
            else onFindNext();
          }
        }}
        placeholder="Find in terminal…"
        aria-label="Find in terminal"
        className="h-6 w-40 bg-transparent px-1 text-[11.5px] outline-none sm:w-48"
        style={{ color: palette.text }}
      />

      {countLabel && (
        <span
          className="px-1 font-mono text-[10px] tabular-nums select-none"
          style={{ color: resultCount === 0 ? '#FB7185' : palette.muted }}
        >
          {countLabel}
        </span>
      )}

      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={() => onToggleOption('caseSensitive')}
          title="Match Case"
          className="flex h-5 w-5 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover)]"
          style={optBtnStyle(options.caseSensitive)}
        >
          <CaseSensitive className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onToggleOption('wholeWord')}
          title="Match Whole Word"
          className="flex h-5 w-5 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover)]"
          style={optBtnStyle(options.wholeWord)}
        >
          <WholeWord className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onToggleOption('regex')}
          title="Use Regular Expression"
          className="flex h-5 w-5 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover)]"
          style={optBtnStyle(options.regex)}
        >
          <Regex className="h-3.5 w-3.5" />
        </button>
      </div>

      <span className="mx-0.5 h-3.5 w-px" style={{ backgroundColor: hexWithAlpha(palette.border, 0.35) }} />

      <button
        type="button"
        onClick={onFindPrev}
        disabled={!hasQuery}
        title="Previous Match (Shift+Enter)"
        className="flex h-5 w-5 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover)] disabled:opacity-35"
        style={{ color: palette.muted }}
      >
        <ArrowUp className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={onFindNext}
        disabled={!hasQuery}
        title="Next Match (Enter)"
        className="flex h-5 w-5 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover)] disabled:opacity-35"
        style={{ color: palette.muted }}
      >
        <ArrowDown className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={onClose}
        title="Close (Esc)"
        className="flex h-5 w-5 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover)]"
        style={{ color: palette.muted }}
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
};
