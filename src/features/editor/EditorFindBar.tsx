/**
 * @file src/features/editor/EditorFindBar.tsx
 * @description Compact, aligned floating Find & Replace bar for CodeEditor.
 * Uses a shared CSS grid column so the Find and Replace inputs always share the
 * exact same width and vertical alignment with tight spacing.
 * @calledBy src/components/CodeEditor.tsx
 * @collaborators
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { ChevronDown, ChevronRight, ChevronUp, Search, X } from 'lucide-react';
import { IdeKeybinding, KeybindingActionId, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { eventToKeyCombo, formatKeyComboDisplay, normalizeKeyCombo } from '../../utils/vscodeImport';

interface EditorFindBarProps {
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
  onJumpMatch: (dir: 1 | -1) => void;
  onReplaceCurrent: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
}

export const EditorFindBar: React.FC<EditorFindBarProps> = ({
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

  const shortcuts = useMemo(() => {
    const findCombo = (id: KeybindingActionId, fallback: string) => {
      const kb = keybindings?.find((k) => k.id === id);
      return normalizeKeyCombo(kb?.keys ?? fallback);
    };
    const findInFileCombo = findCombo('findInFile', 'ctrl+f');
    const closeCombo = findCombo('closeFindBar', 'escape');
    const nextCombo = findCombo('findNext', 'f3');
    const prevCombo = findCombo('findPrev', 'shift+f3');
    const replaceCombo = findCombo('replaceInFile', 'ctrl+h');
    return {
      findInFileCombo,
      closeCombo,
      nextCombo,
      prevCombo,
      replaceCombo,
      closeLabel: formatKeyComboDisplay(closeCombo || 'escape'),
      nextLabel: formatKeyComboDisplay(nextCombo || 'f3'),
      prevLabel: formatKeyComboDisplay(prevCombo || 'shift+f3'),
      replaceLabel: formatKeyComboDisplay(replaceCombo || 'ctrl+h'),
    };
  }, [keybindings]);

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
  // and re-pressing Ctrl+F (or custom findInFile key) selects the entire query for instant re-search.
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
        onJumpMatch(1);
        return;
      }
      if (combo && shortcuts.prevCombo && combo === shortcuts.prevCombo) {
        e.preventDefault();
        e.stopPropagation();
        onJumpMatch(-1);
      }
    };
    window.addEventListener('keydown', onWindowKeyDown, true);
    return () => window.removeEventListener('keydown', onWindowKeyDown, true);
  }, [shortcuts, replaceOpen, searchInput, onToggleReplace, onClose, onJumpMatch]);

  const hasNeedle = searchInput.length > 0;
  const noMatches = hasNeedle && (Boolean(regexError) || matchCount === 0);

  return (
    <div
      data-no-drag="true"
      data-mindforge-find-bar="true"
      className="mf-tooltip-pop absolute top-9 right-3 z-30 grid w-[368px] max-w-[calc(100%-1.5rem)] grid-cols-[18px_1fr_auto] items-center gap-x-1.5 gap-y-1 rounded-xl p-1.5 shadow-2xl backdrop-blur-xl"
      style={{
        backgroundColor: hexWithAlpha(palette.surface, 0.96),
        border: `1px solid ${hexWithAlpha(regexError ? '#F43F5E' : palette.border, 0.7)}`,
        boxShadow: `0 12px 32px -8px ${hexWithAlpha('#000000', 0.55)}`,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Row 1, Col 1: Expand Replace Chevron */}
      <button
        type="button"
        onClick={onToggleReplace}
        data-tooltip={`Toggle replace (${shortcuts.replaceLabel})`}
        className="flex h-6 w-[18px] cursor-pointer items-center justify-center rounded hover:bg-white/5"
        style={{ color: palette.muted }}
      >
        {replaceOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
      </button>

      {/* Row 1, Col 2: Find Input (Exact same 1fr column as Replace Input) */}
      <div
        className="flex h-7 min-w-0 items-center gap-1 rounded-md px-2"
        style={{
          backgroundColor: hexWithAlpha(palette.bg, 0.78),
          border: `1px solid ${hexWithAlpha(noMatches ? '#F43F5E' : palette.border, 0.52)}`,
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
              onJumpMatch(e.shiftKey ? -1 : 1);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            }
          }}
          placeholder="Find"
          className="min-w-0 flex-1 bg-transparent text-[11.5px] leading-none outline-none"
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
              className="cursor-pointer rounded px-1 py-0.5 font-mono text-[9.5px] font-semibold leading-none transition-colors"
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
          className="min-w-[30px] pr-0.5 text-right font-mono text-[10px] tabular-nums"
          style={{ color: noMatches ? '#FB7185' : palette.muted }}
          title={regexError ?? undefined}
        >
          {!hasNeedle ? '' : regexError ? 'err' : matchCount > 0 ? `${activeMatchIdx + 1}/${matchCount}` : '0/0'}
        </span>
        <button
          type="button"
          disabled={matchCount === 0}
          onClick={() => onJumpMatch(-1)}
          data-tooltip={`Previous (${shortcuts.prevLabel} / Shift+Enter)`}
          className="flex h-6 w-5 cursor-pointer items-center justify-center rounded hover:bg-white/5 disabled:opacity-30"
          style={{ color: palette.muted }}
        >
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={matchCount === 0}
          onClick={() => onJumpMatch(1)}
          data-tooltip={`Next (${shortcuts.nextLabel} / Enter)`}
          className="flex h-6 w-5 cursor-pointer items-center justify-center rounded hover:bg-white/5 disabled:opacity-30"
          style={{ color: palette.muted }}
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onClose}
          data-tooltip={`Close (${shortcuts.closeLabel})`}
          className="flex h-6 w-5 cursor-pointer items-center justify-center rounded hover:bg-white/5"
          style={{ color: palette.muted }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Row 2: Replace (Exact same 3-column grid so input matches Find width 1:1) */}
      {replaceOpen && (
        <>
          <div aria-hidden="true" />
          <div
            className="flex h-7 min-w-0 items-center rounded-md px-2"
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
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  onClose();
                }
              }}
              placeholder="Replace"
              className="min-w-0 flex-1 bg-transparent text-[11.5px] leading-none outline-none"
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
              className="h-7 cursor-pointer rounded-md px-2 text-[10.5px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-35"
              style={{ backgroundColor: palette.accent, color: palette.bg }}
            >
              All
            </button>
          </div>
        </>
      )}
    </div>
  );
};
