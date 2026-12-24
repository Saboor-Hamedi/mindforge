import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Terminal } from 'lucide-react';
import { ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { getCommandSuggestions } from '../utils/commands';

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

  const suggestions = useMemo(() => getCommandSuggestions(input, history), [input, history]);

  useEffect(() => {
    if (open) {
      setInput('');
      setSelectedIdx(0);
      const id = window.setTimeout(() => inputRef.current?.focus(), 0);
      return () => window.clearTimeout(id);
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

  // Guaranteed dismissal: Escape anywhere, click anywhere outside, or focus moving to another component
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
    const clean = val.trim();
    if (clean) onExecute(clean.startsWith(':') ? clean : `:${clean}`);
    onClose();
  };

  return (
    <div
      ref={dockRef}
      className="fixed inset-x-0 bottom-10 z-50 mx-auto w-[92%] max-w-xl"
      style={{ fontFamily: `"${fontFamily}", monospace` }}
    >
      {/* Borderless Floating Fuzzy Autocomplete Dropdown */}
      {suggestions.length > 0 && (
        <div
          ref={listRef}
          className="mf-no-scrollbar mb-2 max-h-60 overflow-y-auto rounded-xl p-1.5 backdrop-blur-md"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.96),
            boxShadow: palette.isLight
              ? '0 16px 40px rgba(15, 23, 42, 0.14), 0 2px 10px rgba(15, 23, 42, 0.06)'
              : '0 22px 54px rgba(0, 0, 0, 0.58), 0 4px 14px rgba(0, 0, 0, 0.34)',
          }}
        >
          {suggestions.map((s, idx) => {
            const active = idx === selectedIdx;
            return (
              <button
                key={`${s.value}_${idx}`}
                type="button"
                onMouseEnter={() => setSelectedIdx(idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  submit(s.value);
                }}
                className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-1.5 text-left text-xs transition-colors"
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
                  <span className="truncate font-semibold" style={{ color: active ? palette.accent : palette.text }}>
                    {s.usage}
                  </span>
                </div>
                <span className="truncate text-[11px]" style={{ color: palette.muted }}>
                  {s.description}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Sleek Sculpted Command Prompt Bar */}
      <div
        className="flex items-center gap-2.5 rounded-xl px-4 py-2.5 backdrop-blur-md"
        style={{
          backgroundColor: hexWithAlpha(palette.sidebarBg, 0.96),
          boxShadow: palette.isLight
            ? `0 12px 34px rgba(15, 23, 42, 0.14), inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.45)}`
            : `0 18px 46px rgba(0, 0, 0, 0.62), inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.45)}`,
        }}
      >
        <span className="text-sm font-bold" style={{ color: palette.accent }}>
          :
        </span>
        <input
          ref={inputRef}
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
              const chosen = suggestions[selectedIdx];
              if (!input.trim() && chosen) {
                submit(chosen.value);
              } else {
                submit(input);
              }
            }
          }}
          placeholder="theme dracula · run · caret neon · graph · plugins · term..."
          className="flex-1 bg-transparent text-xs outline-none"
          style={{ color: palette.text }}
        />
        <span className="hidden text-[10px] opacity-65 sm:inline" style={{ color: palette.muted }}>
          Esc
        </span>
      </div>
    </div>
  );
};
