/**
 * @file src/features/commandPalette/CommandPalette.tsx
 * @description Single unified, centered Command Palette replacing both the old `CommandDock`
 * and `QuickPaletteModal`. Uses the exact same airy, uncluttered layout across Files (`Ctrl+P`),
 * Commands (`>` / `Ctrl+Shift+P`), Neovim (`:`), Symbols (`@`), and Go-to-Line (`#`).
 * @calledBy src/appContainer/AppModalsLayer.tsx
 * @collaborators
 *  - src/features/commandPalette/paletteItems.ts
 *  - src/utils/commands.ts (findCommandDoc)
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AtSign, Clock, CornerDownLeft, FileCode2, Hash, Search, Terminal, X } from 'lucide-react';
import { FileWithPath, IdeKeybinding, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { findCommandDoc } from '../../utils/commands';
import {
  buildPaletteItems,
  buildShortcutMap,
  PaletteMode,
  resolveActiveCommandDoc,
} from './paletteItems';

export interface CommandPaletteProps {
  open: boolean;
  initialMode: PaletteMode;
  files: FileWithPath[];
  activeFile?: FileWithPath | null;
  history?: string[];
  keybindings?: IdeKeybinding[];
  palette: ThemePalette;
  fontFamily: string;
  onSelectFile: (id: string, jumpOffset?: number) => void;
  onCreateFileByPath: (path: string) => void;
  onRunCommand: (cmd: string) => void;
  onClose: () => void;
}

const MODE_TABS: Array<{ id: PaletteMode; label: string; prefix: string }> = [
  { id: 'files', label: 'Files', prefix: '' },
  { id: 'commands', label: 'Commands', prefix: '>' },
  { id: 'colon', label: 'Neovim', prefix: ':' },
  { id: 'symbols', label: 'Symbols', prefix: '@' },
  { id: 'line', label: 'Line', prefix: '#' },
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  initialMode,
  files,
  activeFile = null,
  history = [],
  keybindings = [],
  palette,
  fontFamily,
  onSelectFile,
  onCreateFileByPath,
  onRunCommand,
  onClose,
}) => {
  const [mode, setMode] = useState<PaletteMode>(initialMode);
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setQuery('');
    setSelectedIdx(0);
    const raf = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [open, initialMode]);

  // Dismiss menu cleanly on outside click without blocking the editor with a dark modal overlay
  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('mousedown', onOutside, true);
    return () => window.removeEventListener('mousedown', onOutside, true);
  }, [open, onClose]);

  const kbByCmd = useMemo(() => buildShortcutMap(keybindings), [keybindings]);

  const effectiveMode: PaletteMode = useMemo(() => {
    if (mode === 'colon' && /^\d+$/.test(query.trim())) return 'line';
    return mode;
  }, [mode, query]);

  const items = useMemo(
    () =>
      buildPaletteItems({
        mode: effectiveMode,
        cleanQuery: query.trim(),
        files,
        activeFile,
        history,
        kbByCmd,
        palette,
        onSelectFile,
        onCreateFileByPath,
        onRunCommand,
      }),
    [effectiveMode, query, files, activeFile, history, kbByCmd, palette, onSelectFile, onCreateFileByPath, onRunCommand]
  );

  const activeDoc = useMemo(() => {
    if (effectiveMode !== 'colon' && effectiveMode !== 'commands') return null;
    return resolveActiveCommandDoc(query.trim(), items[selectedIdx] ?? items[0]);
  }, [effectiveMode, query, items, selectedIdx]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query, effectiveMode]);

  useEffect(() => {
    const activeRow = listRef.current?.querySelector<HTMLElement>(`[data-pal-idx="${selectedIdx}"]`);
    activeRow?.scrollIntoView({ block: 'nearest' });
  }, [selectedIdx]);

  if (!open) return null;

  const switchMode = (next: PaletteMode) => {
    setMode(next);
    setSelectedIdx(0);
    inputRef.current?.focus();
  };

  const handleInputChange = (val: string) => {
    if (!query && val === '>') {
      setMode('commands');
      setQuery('');
      return;
    }
    if (!query && val === ':') {
      setMode('colon');
      setQuery('');
      return;
    }
    if (!query && val === '@') {
      setMode('symbols');
      setQuery('');
      return;
    }
    if (!query && val === '#') {
      setMode('line');
      setQuery('');
      return;
    }
    setQuery(val);
  };

  const handleEnter = () => {
    const clean = query.trim();
    const chosen = items[Math.min(selectedIdx, Math.max(0, items.length - 1))];

    if (effectiveMode === 'colon') {
      if (!clean) {
        if (chosen) {
          chosen.action();
          onClose();
        }
        return;
      }
      if (findCommandDoc(clean) || clean.includes(' ')) {
        onRunCommand(`:${clean.replace(/^:/, '')}`);
        onClose();
        return;
      }
      if (chosen?.needsArg && chosen.fillValue && chosen.fillValue !== clean) {
        setQuery(`${chosen.fillValue} `);
        inputRef.current?.focus();
        return;
      }
      if (chosen) {
        chosen.action();
        onClose();
        return;
      }
      onRunCommand(`:${clean.replace(/^:/, '')}`);
      onClose();
      return;
    }

    if (chosen) {
      chosen.action();
      onClose();
    }
  };

  const isBottomCmdline = effectiveMode === 'colon';

  const inputRow = (
    <div
      className="flex items-center gap-2.5 px-4 py-2.5"
      style={{
        borderBottom: isBottomCmdline ? undefined : `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
        borderTop: isBottomCmdline ? `1px solid ${hexWithAlpha(palette.accent, 0.45)}` : undefined,
        backgroundColor: isBottomCmdline ? hexWithAlpha(palette.sidebarBg, 0.96) : 'transparent',
      }}
    >
      {effectiveMode === 'commands' ? (
        <span className="shrink-0 font-mono text-sm font-semibold" style={{ color: palette.accent }}>
          &gt;
        </span>
      ) : effectiveMode === 'colon' ? (
        <span className="shrink-0 font-mono text-sm font-bold" style={{ color: palette.accent }}>
          :
        </span>
      ) : effectiveMode === 'symbols' ? (
        <AtSign className="h-4 w-4 shrink-0" style={{ color: palette.accent }} />
      ) : effectiveMode === 'line' ? (
        <Hash className="h-4 w-4 shrink-0" style={{ color: palette.accent }} />
      ) : (
        <Search className="h-4 w-4 shrink-0 opacity-75" style={{ color: palette.accent }} />
      )}

      <input
        ref={inputRef}
        value={query}
        onChange={(e) => handleInputChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Backspace' && !query && mode !== 'files') {
            e.preventDefault();
            setMode('files');
            return;
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          } else if (e.key === 'ArrowDown' || (e.ctrlKey && e.key.toLowerCase() === 'j')) {
            e.preventDefault();
            if (items.length) setSelectedIdx((i) => (i + 1) % items.length);
          } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key.toLowerCase() === 'k')) {
            e.preventDefault();
            if (items.length) setSelectedIdx((i) => (i - 1 + items.length) % items.length);
          } else if (e.key === 'Tab') {
            e.preventDefault();
            const chosen = items[selectedIdx];
            if (effectiveMode === 'colon' && chosen?.fillValue) {
              setQuery(`${chosen.fillValue} `);
            } else {
              const order: PaletteMode[] = ['files', 'commands', 'colon', 'symbols', 'line'];
              switchMode(order[(order.indexOf(mode) + 1) % order.length]);
            }
          } else if (e.key === 'Enter') {
            e.preventDefault();
            handleEnter();
          }
        }}
        placeholder={
          effectiveMode === 'commands'
            ? 'Search commands & settings...'
            : effectiveMode === 'colon'
              ? 'Neovim command (w, q, theme, db, run, term)...'
              : effectiveMode === 'symbols'
                ? `Jump to symbol in ${activeFile?.name ?? 'active file'}...`
                : effectiveMode === 'line'
                  ? `Go to line (1–${activeFile ? activeFile.content.split('\n').length : 1})...`
                  : 'Search files...'
        }
        className="flex-1 bg-transparent text-[13px] outline-none"
        style={{
          color: palette.text,
          fontFamily: isBottomCmdline ? `"${fontFamily}", monospace` : undefined,
        }}
      />

      {query && (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setQuery('');
            inputRef.current?.focus();
          }}
          className="cursor-pointer rounded p-1 opacity-55 hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );

  return (
    <div
      ref={menuRef}
      role="dialog"
      aria-label="Command Palette"
      data-no-drag="true"
      data-dropdown="true"
      className={`mf-tooltip-pop fixed left-1/2 z-[999] flex w-[92%] max-w-xl -translate-x-1/2 flex-col overflow-hidden rounded-xl shadow-2xl ${
        isBottomCmdline ? 'bottom-9' : 'top-11'
      }`}
      style={{
        backgroundColor: palette.surface,
        border: `1px solid ${hexWithAlpha(palette.border, 0.72)}`,
        boxShadow: `0 18px 48px -8px ${hexWithAlpha('#000000', 0.58)}`,
        fontFamily: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif',
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Top Input Row (for Files / Commands / Symbols / Line) */}
      {!isBottomCmdline && inputRow}

        {/* Minimal Mode Switcher Strip */}
        <div
          className="flex items-center justify-between px-3.5 py-1.5 text-[11px]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.35),
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
          }}
        >
          <div className="flex items-center gap-0.5">
            {MODE_TABS.map((t) => {
              const active = effectiveMode === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => switchMode(t.id)}
                  className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 font-medium transition-colors"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                    color: active ? palette.accent : palette.muted,
                  }}
                >
                  {t.prefix && <span className="font-mono text-[10px] opacity-70">{t.prefix}</span>}
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
          <span className="text-[10px] tabular-nums opacity-70" style={{ color: palette.muted }}>
            {items.length}
          </span>
        </div>

        {/* Unified Airy List (Identical Layout Across Files, Commands, Neovim, Symbols, Line) */}
        <div ref={listRef} className="mf-no-scrollbar max-h-[340px] overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs" style={{ color: palette.muted }}>
              No matching {effectiveMode}
            </div>
          ) : (
            items.map((item, idx) => {
              const active = idx === selectedIdx;
              return (
                <button
                  key={item.id}
                  data-pal-idx={idx}
                  type="button"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    if (effectiveMode === 'colon' && item.needsArg && item.fillValue) {
                      setQuery(`${item.fillValue} `);
                      inputRef.current?.focus();
                    } else {
                      item.action();
                      onClose();
                    }
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {effectiveMode === 'colon' ? (
                      item.fromHistory ? (
                        <Clock className="h-3.5 w-3.5 shrink-0 opacity-60" style={{ color: palette.muted }} />
                      ) : (
                        <Terminal className="h-3.5 w-3.5 shrink-0 opacity-80" style={{ color: palette.accent }} />
                      )
                    ) : effectiveMode === 'files' ? (
                      <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color: item.badgeColor }} />
                    ) : (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: item.badgeColor }}
                      />
                    )}
                    <div className="min-w-0">
                      <div
                        className="truncate text-[12.5px] font-medium"
                        style={{
                          color: active ? palette.text : hexWithAlpha(palette.text, 0.9),
                          fontFamily: effectiveMode === 'colon' ? `"${fontFamily}", monospace` : undefined,
                        }}
                      >
                        {item.title}
                      </div>
                      <div className="truncate text-[11px] opacity-70" style={{ color: palette.muted }}>
                        {item.subtitle}
                      </div>
                    </div>
                  </div>
                  {item.shortcut && (
                    <span
                      className="shrink-0 font-mono text-[10px] opacity-65"
                      style={{ color: active ? palette.accent : palette.muted }}
                    >
                      {item.shortcut}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Subtle Single-Line Contextual Doc Strip in Command / Neovim Mode */}
        {activeDoc && (
          <div
            className="flex items-center justify-between gap-3 px-4 py-2 text-[11px]"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.42),
              borderTop: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
              color: palette.muted,
            }}
          >
            <span className="truncate">{activeDoc.details}</span>
            {activeDoc.examples[0] && (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  const ex = activeDoc.examples[0];
                  onRunCommand(ex.startsWith(':') ? ex : `:${ex}`);
                  onClose();
                }}
                className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 font-mono text-[10px] hover:bg-white/5"
                style={{ color: palette.accent }}
              >
                {activeDoc.examples[0]}
              </button>
            )}
          </div>
        )}

        {/* Bottom Neovim Command Line Input (smart menu appears ABOVE it!) */}
        {isBottomCmdline ? (
          inputRow
        ) : (
          <div
            className="flex items-center justify-between px-4 py-2 text-[10.5px]"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.5),
              borderTop: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
              color: hexWithAlpha(palette.muted, 0.8),
            }}
          >
            <div className="flex items-center gap-3">
              <span>↑↓ Navigate</span>
              <span className="inline-flex items-center gap-1">
                <CornerDownLeft className="h-3 w-3" /> Select
              </span>
              <span>Tab Mode</span>
            </div>
            <span>Esc Close</span>
          </div>
        )}
      </div>
  );
};
