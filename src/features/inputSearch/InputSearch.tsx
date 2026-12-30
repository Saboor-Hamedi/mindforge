/**
 * @file src/features/inputSearch/InputSearch.tsx
 * @description Compact, aligned floating Find & Replace bar for CodeEditor.
 * Lives in its own modular folder (`src/features/inputSearch/`) with dedicated utils and CSS.
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { ChevronDown, ChevronRight, ChevronUp, Search, X } from 'lucide-react';
import type { IdeKeybinding, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { getDropdownSurfaceStyle } from '../../components/ui';
import { eventToKeyCombo } from '../../utils/vscodeImport';
import { formatMatchCounter, resolveSearchShortcuts } from './utils/searchUtils';
import './inputSearch.css';

export interface InputSearchProps {
  palette: ThemePalette;
  keybindings?: IdeKeybinding[];
  searchInput: string;
  onSearchChange: (val: string) => void;
  replaceOpen: boolean;
  onToggleReplace: () => void;
  replaceInput: string;
  onReplaceChange: (val: string) => void;
  caseSensitive: boolean;
  onToggleCase: () => void;
  wholeWord: boolean;
  onToggleWholeWord: () => void;
  regex: boolean;
  onToggleRegex: () => void;
  matchCount: number;
  activeMatchIdx: number;
  regexError: string | null;
  focusSignal: number;
  onJumpMatch: (dir: 1 | -1, keepFocus?: boolean) => void;
  onReplaceCurrent: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
}

export const InputSearch: React.FC<InputSearchProps> = ({
  palette,
  keybindings,
  searchInput,
  onSearchChange,
  replaceOpen,
  onToggleReplace,
  replaceInput,
  onReplaceChange,
  caseSensitive,
  onToggleCase,
  wholeWord,
  onToggleWholeWord,
  regex,
  onToggleRegex,
  matchCount,
  activeMatchIdx,
  regexError,
  focusSignal,
  onJumpMatch,
  onReplaceCurrent,
  onReplaceAll,
  onClose,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const shortcuts = useMemo(() => resolveSearchShortcuts(keybindings), [keybindings]);

  const focusAndSelectFind = () => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(0, el.value.length);
  };

  useEffect(() => {
    focusAndSelectFind();
    const raf = window.requestAnimationFrame(focusAndSelectFind);
    return () => window.cancelAnimationFrame(raf);
  }, [focusSignal]);

  // Capture-phase listener guarantees Escape closes the Find bar from anywhere,
  // re-pressing Ctrl+F selects the query for instant re-search, and F3 / Shift+F3 step matches.
  useEffect(() => {
    const onWindowKeyDown = (e: KeyboardEvent) => {
      const combo = eventToKeyCombo(e);
      if (e.key === 'Escape' && (!shortcuts.closeCombo || shortcuts.closeCombo === 'escape')) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (combo && shortcuts.closeCombo && combo === shortcuts.closeCombo) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (combo && shortcuts.findInFileCombo && combo === shortcuts.findInFileCombo) {
        e.preventDefault();
        e.stopPropagation();
        focusAndSelectFind();
        return;
      }
      if (combo && shortcuts.replaceCombo && combo === shortcuts.replaceCombo) {
        e.preventDefault();
        e.stopPropagation();
        if (!replaceOpen) onToggleReplace();
        window.requestAnimationFrame(() => {
          const target = searchInput ? replaceInputRef.current : inputRef.current;
          if (target) {
            target.focus();
            target.setSelectionRange(0, target.value.length);
          }
        });
        return;
      }
      if (combo && shortcuts.nextCombo && combo === shortcuts.nextCombo) {
        e.preventDefault();
        e.stopPropagation();
        onJumpMatch(1, document.activeElement === inputRef.current);
        return;
      }
      if (combo && shortcuts.prevCombo && combo === shortcuts.prevCombo) {
        e.preventDefault();
        e.stopPropagation();
        onJumpMatch(-1, document.activeElement === inputRef.current);
      }
    };
    window.addEventListener('keydown', onWindowKeyDown, true);
    return () => window.removeEventListener('keydown', onWindowKeyDown, true);
  }, [shortcuts, replaceOpen, searchInput, onToggleReplace, onClose, onJumpMatch]);

  const hasNeedle = searchInput.length > 0;
  const noMatches = hasNeedle && (Boolean(regexError) || matchCount === 0);
  const counterText = formatMatchCounter(hasNeedle, matchCount, activeMatchIdx, regexError);

  return (
    <div
      data-no-drag="true"
      data-mindforge-find-bar="true"
      className="mf-input-search mf-popover-down absolute top-9 right-3 z-30"
      style={{
        ...getDropdownSurfaceStyle(palette),
        '--mf-search-focus': noMatches ? '#D47B84' : hexWithAlpha(palette.accent, 0.72),
        '--mf-search-focus-ring': hexWithAlpha(noMatches ? '#D47B84' : palette.accent, 0.2),
        ...(regexError ? { border: `1px solid ${hexWithAlpha('#D47B84', 0.6)}` } : undefined),
      } as React.CSSProperties}
    >
      {/* Row 1, Col 1: Expand Replace Chevron */}
      <button
        type="button"
        onClick={onToggleReplace}
        data-tooltip={`Toggle replace (${shortcuts.replaceLabel})`}
        className="flex h-6 w-[18px] cursor-pointer items-center justify-center bg-transparent opacity-65 transition-opacity hover:opacity-100"
        style={{ color: replaceOpen ? palette.accent : palette.muted, backgroundColor: 'transparent' }}
      >
        {replaceOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
      </button>

      {/* Row 1, Col 2: Find Input */}
      <div
        className="mf-input-search__field"
        style={{
          backgroundColor: hexWithAlpha(palette.bg, 0.65),
          border: `1px solid ${hexWithAlpha(noMatches ? '#D47B84' : palette.border, 0.36)}`,
        }}
      >
        <Search className="h-3 w-3 shrink-0 opacity-55" style={{ color: palette.muted }} />
        <input
          ref={inputRef}
          value={searchInput}
          onChange={(e) => onSearchChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onJumpMatch(e.shiftKey ? -1 : 1, true);
            } else if ((e.key === 'Tab' || e.key === 'ArrowDown') && replaceOpen) {
              e.preventDefault();
              replaceInputRef.current?.focus();
              replaceInputRef.current?.select();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            }
          }}
          placeholder="Find"
          aria-label="Find in file"
          className="mf-input-search__input"
          style={{ color: palette.text }}
        />
        {searchInput && (
          <button
            type="button"
            onClick={() => {
              onSearchChange('');
              inputRef.current?.focus();
            }}
            title="Clear search"
            className="flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded opacity-55 hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <X className="h-2.5 w-2.5" />
          </button>
        )}
        <div className="flex shrink-0 items-center gap-0.5">
          {[
            { label: 'Aa', active: caseSensitive, tip: 'Match case', onClick: onToggleCase },
            { label: 'W', active: wholeWord, tip: 'Whole word', onClick: onToggleWholeWord },
            { label: '.*', active: regex, tip: 'Regex', onClick: onToggleRegex },
          ].map((flag) => (
            <button
              key={flag.label}
              type="button"
              onClick={flag.onClick}
              data-tooltip={flag.tip}
              className="mf-input-search__flag"
              style={{
                backgroundColor: flag.active ? hexWithAlpha(palette.accent, 0.2) : 'transparent',
                color: flag.active ? palette.accent : hexWithAlpha(palette.muted, 0.75),
              }}
            >
              {flag.label}
            </button>
          ))}
        </div>
      </div>

      {/* Row 1, Col 3: Counter + Prev/Next/Close */}
      <div className="flex shrink-0 items-center gap-0.5">
        <span
          className="mf-input-search__counter"
          style={{ color: noMatches ? '#FB7185' : palette.muted }}
          title={regexError ?? undefined}
        >
          {counterText}
        </span>
        <button
          type="button"
          disabled={matchCount === 0}
          onClick={() => onJumpMatch(-1, true)}
          data-tooltip={`Previous (${shortcuts.prevLabel} / Shift+Enter)`}
          className="flex h-6 w-5 cursor-pointer items-center justify-center rounded hover:bg-[var(--mf-hover)] disabled:opacity-30"
          style={{ color: palette.muted }}
        >
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={matchCount === 0}
          onClick={() => onJumpMatch(1, true)}
          data-tooltip={`Next (${shortcuts.nextLabel} / Enter)`}
          className="flex h-6 w-5 cursor-pointer items-center justify-center rounded hover:bg-[var(--mf-hover)] disabled:opacity-30"
          style={{ color: palette.muted }}
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onClose}
          data-tooltip={`Close (${shortcuts.closeLabel})`}
          className="flex h-6 w-5 cursor-pointer items-center justify-center rounded hover:bg-[var(--mf-hover)]"
          style={{ color: palette.muted }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Row 2: Replace */}
      {replaceOpen && (
        <>
          <div aria-hidden="true" />
          <div
            className="mf-input-search__field"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.78),
              border: `1px solid ${hexWithAlpha(palette.border, 0.52)}`,
            }}
          >
            <input
              ref={replaceInputRef}
              value={replaceInput}
              onChange={(e) => onReplaceChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onReplaceCurrent();
                } else if (e.key === 'Tab' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  inputRef.current?.focus();
                  inputRef.current?.select();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  onClose();
                }
              }}
              placeholder="Replace"
              aria-label="Replace in file"
              className="mf-input-search__input"
              style={{ color: palette.text }}
            />
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onReplaceCurrent}
              disabled={matchCount === 0}
              className="h-7 cursor-pointer rounded-md px-2 text-[10.5px] font-medium transition-opacity hover:opacity-90 disabled:opacity-35"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, 0.8),
                border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
                color: palette.text,
              }}
            >
              Replace
            </button>
            <button
              type="button"
              onClick={onReplaceAll}
              disabled={matchCount === 0}
              className="h-7 cursor-pointer rounded-md px-2 text-[10.5px] font-medium transition-opacity hover:opacity-90 disabled:opacity-35"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, 0.18),
                border: `1px solid ${hexWithAlpha(palette.accent, 0.45)}`,
                color: palette.accent,
              }}
            >
              All
            </button>
          </div>
        </>
      )}
    </div>
  );
};
