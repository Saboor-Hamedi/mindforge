/**
 * @file src/features/commandPalette/CommandPalette.tsx
 * @description Single unified Command Palette replacing both the old `CommandDock` and
 * `QuickPaletteModal`. Seamlessly handles Files (`Ctrl+P`), Commands (`>` / `Ctrl+Shift+P`),
 * Neovim Colon commands (`:` with live CommandDocsPane & history), Symbols (`@`), and
 * Go-to-Line (`Ctrl+G` / `:123`) inside one consistent modal.
 * @calledBy src/appContainer/AppModalsLayer.tsx
 * @collaborators
 *  - src/features/commandPalette/paletteItems.ts
 *  - src/features/commandPalette/CommandDocsPane.tsx
 *  - src/utils/commands.ts (findCommandDoc)
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AtSign, Clock, CornerDownLeft, Hash, Search, Terminal, X } from 'lucide-react';
import { FileWithPath, IdeKeybinding, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { findCommandDoc } from '../../utils/commands';
import {
  buildPaletteItems,
  buildShortcutMap,
  PaletteMode,
  resolveActiveCommandDoc,
} from './paletteItems';
import { CommandDocsPane } from './CommandDocsPane';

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

  const showDocsPane = effectiveMode === 'colon' || effectiveMode === 'commands';
  const activeDoc = useMemo(
    () => (showDocsPane ? resolveActiveCommandDoc(query.trim(), items[selectedIdx] ?? items[0]) : null),
    [showDocsPane, query, items, selectedIdx]
  );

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
    // Allow seamless prefix switching when typing from empty query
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 pt-16 backdrop-blur-[3px]"
      onMouseDown={onClose}
      style={{ fontFamily: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif' }}
    >
      <div
        className={`w-[94%] ${showDocsPane ? 'max-w-3xl' : 'max-w-2xl'} overflow-hidden rounded-xl shadow-2xl`}
        style={{
          backgroundColor: palette.sidebarBg,
          border: `1px solid ${hexWithAlpha(palette.border, 0.95)}`,
          boxShadow: `0 24px 64px rgba(0,0,0,0.58), 0 0 0 1px ${hexWithAlpha(palette.accent, 0.24)}`,
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Single Clean Input Row (never double > or :) */}
        <div
          className="flex items-center gap-2.5 px-4 py-3"
          style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.7)}` }}
        >
          {effectiveMode === 'commands' ? (
            <span className="shrink-0 font-mono text-sm font-bold" style={{ color: palette.accent }}>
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
            <Search className="h-4 w-4 shrink-0" style={{ color: palette.accent }} />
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
                ? 'Type a command (theme, format, run, sql, db, keys)...'
                : effectiveMode === 'colon'
                  ? 'Neovim command (w, q, theme dracula, db, run, term, 42)...'
                  : effectiveMode === 'symbols'
                    ? `Jump to symbol in ${activeFile?.name ?? 'active file'}...`
                    : effectiveMode === 'line'
                      ? `Enter line number (1–${activeFile ? activeFile.content.split('\n').length : 1})...`
                      : 'Search files... (">" commands, ":" Neovim, "@" symbols, "#" line)'
            }
            className="flex-1 bg-transparent text-[13px] font-medium outline-none"
            style={{ color: palette.text }}
          />

          {query && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="cursor-pointer rounded p-1 opacity-60 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Mode Switcher Strip */}
        <div
          className="flex items-center justify-between px-4 py-1.5 text-[11px]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.45),
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
          }}
        >
          <div className="flex items-center gap-1">
            {MODE_TABS.map((t) => {
              const active = effectiveMode === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => switchMode(t.id)}
                  className="flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                    color: active ? palette.accent : palette.muted,
                  }}
                >
                  {t.prefix && <span className="font-mono text-[10px] opacity-80">{t.prefix}</span>}
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
          <span className="text-[10.5px] tabular-nums" style={{ color: palette.muted }}>
            {items.length} {items.length === 1 ? 'result' : 'results'}
          </span>
        </div>

        {/* Body: Results List + Live Command Docs Pane (when in Command / Neovim mode) */}
        <div className={showDocsPane ? 'grid grid-cols-1 md:grid-cols-12' : ''}>
          <div
            ref={listRef}
            className={`mf-no-scrollbar max-h-[340px] overflow-y-auto p-1.5 ${showDocsPane ? 'md:col-span-7' : ''}`}
          >
            {items.length === 0 ? (
              <div className="py-10 text-center text-xs" style={{ color: palette.muted }}>
                No matching {effectiveMode} found.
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
                      backgroundColor: active ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {effectiveMode === 'colon' ? (
                        item.fromHistory ? (
                          <Clock className="h-3.5 w-3.5 shrink-0" style={{ color: palette.muted }} />
                        ) : (
                          <Terminal className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
                        )
                      ) : (
                        <span
                          className="w-10 shrink-0 rounded px-1 py-0.5 text-center font-mono text-[9.5px] font-bold"
                          style={{
                            backgroundColor: hexWithAlpha(item.badgeColor, 0.14),
                            color: item.badgeColor,
                          }}
                        >
                          {item.badge}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div
                          className="truncate text-[12.5px] font-semibold"
                          style={{
                            color: active ? palette.accent : palette.text,
                            fontFamily: effectiveMode === 'colon' ? `"${fontFamily}", monospace` : undefined,
                          }}
                        >
                          {item.title}
                        </div>
                        <div className="truncate text-[11px]" style={{ color: palette.muted }}>
                          {item.subtitle}
                        </div>
                      </div>
                    </div>
                    {item.shortcut && (
                      <kbd
                        className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium"
                        style={{
                          backgroundColor: hexWithAlpha(palette.surface, 0.9),
                          border: `1px solid ${hexWithAlpha(palette.border, 0.85)}`,
                          color: active ? palette.accent : palette.muted,
                        }}
                      >
                        {item.shortcut}
                      </kbd>
                    )}
                  </button>
                );
              })
            )}
          </div>

          {showDocsPane && (
            <CommandDocsPane
              doc={activeDoc}
              palette={palette}
              fontFamily={fontFamily}
              onRunExample={(ex) => {
                onRunCommand(ex.startsWith(':') ? ex : `:${ex}`);
                onClose();
              }}
            />
          )}
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-between px-4 py-2 text-[10.5px]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.5),
            borderTop: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
            color: palette.muted,
          }}
        >
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span className="inline-flex items-center gap-1">
              <CornerDownLeft className="h-3 w-3" /> Select
            </span>
            <span>Tab {effectiveMode === 'colon' ? 'Autocomplete' : 'Switch Mode'}</span>
          </div>
          <span>Esc Close</span>
        </div>
      </div>
    </div>
  );
};
