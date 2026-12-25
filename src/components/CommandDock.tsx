import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Clock, CornerDownLeft, Terminal } from 'lucide-react';
import { ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { COMMAND_CATALOG, findCommandDoc, getCommandSuggestions } from '../utils/commands';

interface CommandDockProps {
  open: boolean;
  history: string[];
  palette: ThemePalette;
  fontFamily: string;
  onExecute: (command: string) => void;
  onClose: () => void;
}

export const CommandDock: React.FC<CommandDockProps> = ({
  open,
  history,
  palette,
  fontFamily,
  onExecute,
  onClose,
}) => {
  const [input, setInput] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const openedAtRef = useRef<number>(0);

  const suggestions = useMemo(() => getCommandSuggestions(input, history), [input, history]);

  // Active documentation card: prefers exact typed command doc, otherwise highlighted suggestion
  const activeDoc = useMemo(() => {
    const typedDoc = findCommandDoc(input);
    const chosen = suggestions[selectedIdx] ?? suggestions[0];
    if (typedDoc) {
      return {
        usage: typedDoc.usage,
        category: typedDoc.category,
        description: typedDoc.description,
        details: typedDoc.details,
        aliases: typedDoc.aliases,
        examples: typedDoc.examples,
      };
    }
    if (chosen) {
      return {
        usage: chosen.usage,
        category: chosen.category,
        description: chosen.description,
        details: chosen.details,
        aliases: chosen.aliases,
        examples: chosen.examples,
      };
    }
    return null;
  }, [input, suggestions, selectedIdx]);

  useEffect(() => {
    if (open) {
      openedAtRef.current = performance.now();
      setInput('');
      setSelectedIdx(0);
      const raf = window.requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [open]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [input]);

  // Keep selected suggestion scrolled smoothly into view
  useEffect(() => {
    if (!open || !listRef.current) return;
    const item = listRef.current.children[selectedIdx] as HTMLElement | undefined;
    item?.scrollIntoView({ block: 'nearest' });
  }, [open, selectedIdx]);

  // Dismissal: Escape anywhere, click outside, or focus leaving after mount settles
  useEffect(() => {
    if (!open) return;

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };

    const handleGlobalPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (target && dockRef.current?.contains(target)) return;
      onClose();
    };

    const handleGlobalFocusIn = (e: FocusEvent) => {
      // Ignore focus events during the opening tick before inputRef receives focus
      if (performance.now() - openedAtRef.current < 120) return;
      const target = e.target as Node | null;
      if (target && dockRef.current?.contains(target)) return;
      onClose();
    };

    window.addEventListener('keydown', handleGlobalKeyDown, true);
    window.addEventListener('mousedown', handleGlobalPointerDown, true);
    window.addEventListener('focusin', handleGlobalFocusIn, true);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown, true);
      window.removeEventListener('mousedown', handleGlobalPointerDown, true);
      window.removeEventListener('focusin', handleGlobalFocusIn, true);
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
    const chosen = suggestions[selectedIdx];
    if (!clean) {
      if (chosen) submit(chosen.value);
      return;
    }
    // If user typed a full/valid command or included arguments, run it directly
    const exactMatch = findCommandDoc(clean);
    if (exactMatch || clean.includes(' ')) {
      submit(clean);
      return;
    }
    // Otherwise autocomplete/run the highlighted suggestion
    if (chosen) {
      const needsArg = /\[|<|\(/.test(chosen.usage);
      if (needsArg && chosen.value !== clean) {
        setInput(`${chosen.value} `);
        inputRef.current?.focus();
      } else {
        submit(chosen.value);
      }
      return;
    }
    submit(clean);
  };

  return (
    <div
      ref={dockRef}
      className="fixed inset-x-0 bottom-10 z-50 mx-auto w-[94%] max-w-3xl"
      style={{ fontFamily: `"${fontFamily}", monospace` }}
    >
      {/* Live Command List + Always-Visible Documentation Panel */}
      <div
        className="mb-2 grid grid-cols-1 overflow-hidden rounded-xl backdrop-blur-md md:grid-cols-12"
        style={{
          backgroundColor: hexWithAlpha(palette.surface, 0.97),
          border: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
          boxShadow: palette.isLight
            ? '0 16px 40px rgba(15, 23, 42, 0.14), 0 2px 10px rgba(15, 23, 42, 0.06)'
            : '0 22px 54px rgba(0, 0, 0, 0.62), 0 4px 14px rgba(0, 0, 0, 0.36)',
        }}
      >
        {/* Left: Fuzzy Command Suggestions */}
        <div
          ref={listRef}
          className="mf-no-scrollbar max-h-64 overflow-y-auto p-1.5 md:col-span-7"
          style={{
            borderRight: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
          }}
        >
          {suggestions.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs" style={{ color: palette.muted }}>
              No matching command for <span style={{ color: palette.accent }}>:{input}</span>
            </div>
          ) : (
            suggestions.map((s, idx) => {
              const active = idx === selectedIdx;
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
                  className="flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {s.fromHistory ? (
                      <Clock className="h-3 w-3 shrink-0" style={{ color: palette.muted }} />
                    ) : (
                      <Terminal className="h-3 w-3 shrink-0" style={{ color: palette.accent }} />
                    )}
                    <span
                      className="truncate font-semibold"
                      style={{ color: active ? palette.accent : palette.text }}
                    >
                      {s.usage}
                    </span>
                  </div>
                  <span className="truncate text-[10.5px]" style={{ color: palette.muted }}>
                    {s.description}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Right: Live Documentation Card for Every Hit of ":" */}
        <div
          className="flex flex-col justify-between gap-2.5 p-3 md:col-span-5"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.55),
            fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
          }}
        >
          {activeDoc ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wider uppercase" style={{ color: palette.accent }}>
                  <BookOpen className="h-3 w-3" />
                  <span>Command Docs</span>
                </div>
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                  style={{
                    backgroundColor: hexWithAlpha(palette.accent, 0.14),
                    color: palette.accent,
                  }}
                >
                  {activeDoc.category}
                </span>
              </div>

              <div>
                <div
                  className="font-mono text-xs font-bold"
                  style={{ color: palette.text, fontFamily: `"${fontFamily}", monospace` }}
                >
                  {activeDoc.usage}
                </div>
                {activeDoc.aliases && activeDoc.aliases.length > 0 && (
                  <div className="mt-0.5 text-[10.5px]" style={{ color: palette.muted }}>
                    Aliases:{' '}
                    <span className="font-mono" style={{ color: palette.text }}>
                      {activeDoc.aliases.map((a) => `:${a}`).join(', ')}
                    </span>
                  </div>
                )}
              </div>

              <p className="text-[11.5px] leading-relaxed" style={{ color: palette.muted }}>
                {activeDoc.details}
              </p>

              {activeDoc.examples.length > 0 && (
                <div className="space-y-1 pt-0.5">
                  <div className="text-[10px] font-semibold tracking-wider uppercase" style={{ color: hexWithAlpha(palette.muted, 0.75) }}>
                    Examples (click to run)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeDoc.examples.map((ex) => (
                      <button
                        key={ex}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          submit(ex);
                        }}
                        className="cursor-pointer rounded px-2 py-0.5 font-mono text-[10.5px] transition-opacity hover:opacity-100"
                        style={{
                          backgroundColor: hexWithAlpha(palette.surface, 0.9),
                          border: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
                          color: palette.accent,
                          fontFamily: `"${fontFamily}", monospace`,
                        }}
                      >
                        {ex}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="text-[11px]" style={{ color: palette.muted }}>
              Type any command after <span className="font-mono">:</span> to view its syntax, description, and clickable examples.
            </div>
          )}

          <div
            className="flex items-center justify-between pt-2 text-[10px]"
            style={{
              borderTop: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
              color: hexWithAlpha(palette.muted, 0.8),
            }}
          >
            <span>{COMMAND_CATALOG.length} commands</span>
            <span>↑↓ browse · Tab fill · ↵ run</span>
          </div>
        </div>
      </div>

      {/* Sleek Sculpted Command Prompt Bar */}
      <div
        className="flex items-center gap-2.5 rounded-xl px-4 py-2.5 backdrop-blur-md"
        style={{
          backgroundColor: hexWithAlpha(palette.sidebarBg, 0.97),
          boxShadow: palette.isLight
            ? `0 12px 34px rgba(15, 23, 42, 0.14), inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.55)}`
            : `0 18px 46px rgba(0, 0, 0, 0.65), inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.55)}`,
        }}
      >
        <span className="text-sm font-bold" style={{ color: palette.accent }}>
          :
        </span>
        <input
          ref={inputRef}
          autoFocus
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            } else if (e.key === 'ArrowDown' || (e.ctrlKey && e.key.toLowerCase() === 'j')) {
              e.preventDefault();
              if (suggestions.length) setSelectedIdx((i) => (i + 1) % suggestions.length);
            } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key.toLowerCase() === 'k')) {
              e.preventDefault();
              if (suggestions.length) setSelectedIdx((i) => (i - 1 + suggestions.length) % suggestions.length);
            } else if (e.key === 'Tab') {
              e.preventDefault();
              const chosen = suggestions[selectedIdx];
              if (chosen) setInput(chosen.value + ' ');
            } else if (e.key === 'Enter') {
              e.preventDefault();
              handleEnter();
            }
          }}
          placeholder="Type a command (theme dracula · db · plugins · gitignore · md · run · term)..."
          className="flex-1 bg-transparent text-xs outline-none"
          style={{ color: palette.text }}
        />
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            handleEnter();
          }}
          className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-medium"
          style={{
            backgroundColor: hexWithAlpha(palette.accent, 0.18),
            color: palette.accent,
          }}
        >
          <CornerDownLeft className="h-3 w-3" />
          <span>Run</span>
        </button>
        <span className="hidden text-[10px] opacity-65 sm:inline" style={{ color: palette.muted }}>
          Esc
        </span>
      </div>
    </div>
  );
};
