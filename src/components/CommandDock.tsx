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
  const inputRef = useRef<HTMLInputElement | null>(null);

  const suggestions = useMemo(() => getCommandSuggestions(input, history), [input, history]);

  useEffect(() => {
    if (open) {
      setInput('');
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [input]);

  if (!open) return null;

  const submit = (val: string) => {
    const clean = val.trim();
    if (clean) onExecute(clean.startsWith(':') ? clean : `:${clean}`);
    onClose();
  };

  return (
    <div
      className="fixed inset-x-0 bottom-10 z-50 mx-auto w-[92%] max-w-xl"
      style={{ fontFamily: `"${fontFamily}", monospace` }}
    >
      {/* Live Fuzzy Autocomplete Suggestions */}
      {suggestions.length > 0 && (
        <div
          className="mb-1.5 overflow-hidden rounded-lg shadow-2xl"
          style={{
            backgroundColor: palette.surface,
            border: `1px solid ${palette.border}`,
          }}
        >
          {suggestions.map((s, idx) => {
            const active = idx === selectedIdx;
            return (
              <button
                key={`${s.value}_${idx}`}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  submit(s.value);
                }}
                className="flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-1.5 text-left text-xs"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.accent, 0.2) : 'transparent',
                }}
              >
                <div className="flex items-center gap-2">
                  {s.fromHistory ? (
                    <Clock className="h-3 w-3 shrink-0" style={{ color: palette.muted }} />
                  ) : (
                    <Terminal className="h-3 w-3 shrink-0" style={{ color: palette.accent }} />
                  )}
                  <span className="font-semibold" style={{ color: active ? palette.accent : palette.text }}>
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

      {/* Command Prompt Bar */}
      <div
        className="flex items-center gap-2 rounded-lg px-3.5 py-2.5 shadow-2xl"
        style={{
          backgroundColor: palette.sidebarBg,
          border: `1.5px solid ${palette.accent}`,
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
          placeholder="Type a command (e.g. theme dracula, caret fire, scan example.com, doc)..."
          className="flex-1 bg-transparent text-xs outline-none"
          style={{ color: palette.text }}
        />
        <span className="hidden text-[10px] sm:inline" style={{ color: palette.muted }}>
          Tab fill · Enter run · Esc close
        </span>
      </div>
    </div>
  );
};
