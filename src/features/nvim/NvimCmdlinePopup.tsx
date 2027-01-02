/**
 * @file src/features/nvim/NvimCmdlinePopup.tsx
 * @description Dedicated Neovim bottom command-line popup (`Shift + :` in Normal mode).
 * Anchors a sleek monospace `: ` input bar at the bottom above LunaLine with a smart
 * autocomplete & command-doc popup rising directly above it — completely separate from
 * the top CommandPalette.
 * @calledBy src/appContainer/AppModalsLayer.tsx
 * @collaborators
 *  - src/utils/commands.ts (COMMAND_CATALOG, findCommandDoc, getCommandSuggestions)
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, CornerDownLeft, Terminal, Video } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { findCommandDoc, getCommandSuggestions } from '../../utils/commands';
import { emitAppEvent } from '../../utils/appEventBus';

export interface NvimCmdlinePopupProps {
  open: boolean;
  history: string[];
  palette: ThemePalette;
  fontFamily: string;
  onExecute: (command: string) => void;
  onClose: () => void;
}

export const NvimCmdlinePopup: React.FC<NvimCmdlinePopupProps> = React.memo(({
  open,
  history,
  palette,
  fontFamily,
  onExecute,
  onClose,
}) => {
  const [input, setInput] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(-1);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const suggestions = useMemo(
    () => (open ? getCommandSuggestions(input, history).slice(0, 12) : []),
    [open, input, history]
  );

  const cleanInput = input.replace(/^:/, '').trim();

  // Visually highlight the explicitly navigated row, or row 0 when the user's typed text matches it
  const highlightedIdx = useMemo(() => {
    if (!open) return -1;
    if (selectedIdx >= 0 && selectedIdx < suggestions.length) return selectedIdx;
    if (suggestions.length === 0) return -1;
    if (!cleanInput) return 0;
    const top = suggestions[0];
    if (
      top.value.toLowerCase().startsWith(cleanInput.toLowerCase()) ||
      top.usage.toLowerCase().includes(cleanInput.toLowerCase())
    ) {
      return 0;
    }
    return -1;
  }, [open, selectedIdx, suggestions, cleanInput]);

  const activeDoc = useMemo(() => {
    if (!open) return null;
    const typed = findCommandDoc(input);
    if (typed) return typed;
    if (highlightedIdx >= 0) return suggestions[highlightedIdx] ?? null;
    return suggestions[0] ?? null;
  }, [open, input, suggestions, highlightedIdx]);

  // Inline ghost-text completion (like Neovim wildmenu / fish shell)
  const ghostSuffix = useMemo(() => {
    if (!open) return '';
    const clean = input.replace(/^:/, '');
    if (!clean || clean.includes(' ')) return '';
    const top = selectedIdx >= 0 ? suggestions[selectedIdx] : suggestions[0];
    if (!top) return '';
    const candidate = top.value;
    if (candidate.toLowerCase().startsWith(clean.toLowerCase()) && candidate.length > clean.length) {
      return candidate.slice(clean.length);
    }
    return '';
  }, [open, input, suggestions, selectedIdx]);

  useEffect(() => {
    if (!open) return;
    setInput('');
    setSelectedIdx(-1);
    const raf = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    if (!open || !listRef.current || selectedIdx < 0) return;
    const item = listRef.current.children[selectedIdx] as HTMLElement | undefined;
    item?.scrollIntoView({ block: 'nearest' });
  }, [open, selectedIdx]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, onClose]);

  if (!open) return null;

  const submit = (val: string) => {
    const clean = val.replace(/^:/, '').trim();
    if (clean) onExecute(`:${clean}`);
    onClose();
  };

  const handleEnter = () => {
    const clean = input.replace(/^:/, '').trim();
    const chosen = selectedIdx >= 0 ? suggestions[selectedIdx] : undefined;
    if (!clean) {
      if (chosen) submit(chosen.value);
      return;
    }
    // Only use a suggestion if the user explicitly navigated to it with Arrow/Tab keys
    if (chosen) {
      const needsArg = /\[|<|\(/.test(chosen.usage) && !chosen.fromHistory;
      if (needsArg && chosen.value.toLowerCase() !== clean.toLowerCase()) {
        setInput(`${chosen.value} `);
        setSelectedIdx(-1);
        inputRef.current?.focus();
      } else {
        submit(chosen.value);
      }
      return;
    }
    // Otherwise ALWAYS execute exactly what the user typed (even if unknown — never force another command!)
    submit(clean);
  };

  return (
    <div
      ref={rootRef}
      data-command-dock="true"
      data-no-drag="true"
      data-dropdown="true"
      className="fixed bottom-9 left-1/2 z-[999] flex w-[90%] max-w-md -translate-x-1/2 flex-col gap-1.5 sm:max-w-lg"
      style={{ fontFamily: `"${fontFamily}", monospace` }}
    >
      {/* Smart Floating Popup Menu Rising ABOVE the Bottom : Input */}
      {suggestions.length > 0 && (
        <div
          className="overflow-hidden rounded-xl"
          style={{
            backgroundColor: palette.surface,
            border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
            boxShadow: `0 10px 28px -8px ${hexWithAlpha('#000000', palette.isLight ? 0.18 : 0.48)}`,
          }}
        >
          <div ref={listRef} className="mf-no-scrollbar max-h-44 overflow-y-auto p-1">
            {suggestions.map((s, idx) => {
              const active = idx === highlightedIdx;
              return (
                <button
                  key={`${s.value}_${idx}`}
                  type="button"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    const needsArg = /\[|<|\(/.test(s.usage) && !s.fromHistory;
                    if (needsArg) {
                      setInput(`${s.value} `);
                      inputRef.current?.focus();
                    } else {
                      submit(s.value);
                    }
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors"
                  style={{
                    backgroundColor: active
                      ? hexWithAlpha(palette.accent, palette.isLight ? 0.2 : 0.24)
                      : 'transparent',
                    boxShadow: active ? `inset 2.5px 0 0 ${palette.accent}` : 'none',
                  }}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {s.fromHistory ? (
                      <Clock className="h-3 w-3 shrink-0 opacity-70" style={{ color: active ? palette.accent : palette.muted }} />
                    ) : (
                      <Terminal className="h-3 w-3 shrink-0" style={{ color: palette.accent }} />
                    )}
                    <span className="truncate font-semibold" style={{ color: active ? palette.accent : palette.text }}>
                      :{s.usage}
                    </span>
                  </span>
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="truncate font-sans text-[11px]"
                      style={{ color: active ? palette.text : palette.muted }}
                    >
                      {s.description}
                    </span>
                    {active && (
                      <span
                        className="shrink-0 rounded px-1 py-0.5 font-mono text-[9.5px] opacity-80"
                        style={{
                          backgroundColor: hexWithAlpha(palette.bg, 0.5),
                          color: palette.accent,
                        }}
                      >
                        ↵
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Compact 1-Line Contextual Command Hint */}
          {activeDoc && (
            <div
              className="flex items-center justify-between gap-2 px-3 py-1.5 font-sans text-[10.5px]"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, 0.45),
                borderTop: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                color: palette.muted,
              }}
            >
              <span className="truncate">{activeDoc.details}</span>
              {activeDoc.examples?.[0] && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    submit(activeDoc.examples[0]);
                  }}
                  className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 font-mono text-[10px] hover:bg-[var(--mf-hover)]"
                  style={{ color: palette.accent }}
                >
                  {activeDoc.examples[0]}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Sculpted Neovim Bottom Command Line Prompt */}
      <div
        className="flex items-center gap-2 rounded-xl px-3 py-1.5"
        style={{
          backgroundColor: palette.sidebarBg,
          border: `1px solid ${hexWithAlpha(palette.accent, 0.6)}`,
          boxShadow: `0 8px 22px -6px ${hexWithAlpha('#000000', palette.isLight ? 0.16 : 0.45)}`,
        }}
      >
        <span className="text-sm font-bold select-none" style={{ color: palette.accent }}>
          :
        </span>
        <div className="relative flex min-w-0 flex-1 items-center">
          {/* Inline ghost-text completion preview */}
          {ghostSuffix && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre text-xs"
            >
              <span className="invisible">{input}</span>
              <span style={{ color: hexWithAlpha(palette.muted, 0.45) }}>{ghostSuffix}</span>
            </div>
          )}
          <input
            ref={inputRef}
            autoFocus
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setSelectedIdx(-1);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              } else if (
                e.key === 'ArrowDown' ||
                (e.ctrlKey && (e.key.toLowerCase() === 'j' || e.key.toLowerCase() === 'n'))
              ) {
                e.preventDefault();
                if (suggestions.length) {
                  setSelectedIdx((i) => (i < 0 ? 0 : (i + 1) % suggestions.length));
                }
              } else if (
                e.key === 'ArrowUp' ||
                (e.ctrlKey && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'p'))
              ) {
                e.preventDefault();
                if (suggestions.length) {
                  setSelectedIdx((i) =>
                    i < 0 ? suggestions.length - 1 : (i - 1 + suggestions.length) % suggestions.length
                  );
                }
              } else if (e.key === 'Tab' || (e.key === 'ArrowRight' && ghostSuffix && e.currentTarget.selectionStart === input.length)) {
                e.preventDefault();
                const chosen = selectedIdx >= 0 ? suggestions[selectedIdx] : suggestions[0];
                if (chosen) {
                  const needsArg = /\[|<|\(/.test(chosen.usage) && !chosen.fromHistory;
                  setInput(needsArg ? `${chosen.value} ` : chosen.value);
                }
              } else if (e.key === 'Enter') {
                e.preventDefault();
                handleEnter();
              }
            }}
            placeholder="w · q · reload · twilight · theme · db · run · set showcmd..."
            className="relative z-10 min-w-0 flex-1 bg-transparent text-xs outline-none"
            style={{ color: palette.text }}
          />
        </div>
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            emitAppEvent('mindforge:toggle-recorder');
            onClose();
          }}
          data-tooltip="IDE Screen Recorder (:record · Ctrl+Shift+R)"
          aria-label="Toggle screen recorder"
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-70 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <Video className="h-3 w-3" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            handleEnter();
          }}
          className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 font-sans text-[10.5px] font-medium"
          style={{
            backgroundColor: hexWithAlpha(palette.accent, 0.16),
            color: palette.accent,
          }}
        >
          <CornerDownLeft className="h-3 w-3" />
          <span>Run</span>
        </button>
      </div>
    </div>
  );
});
