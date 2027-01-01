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
import React, { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AtSign, ChevronRight, Clock, Code2, Hash, Search, SlidersHorizontal, Terminal, X } from 'lucide-react';
import { FileWithPath, IdeKeybinding, ThemeKind, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { findCommandDoc } from '../../utils/commands';
import { FileTypeIcon } from '../explorer/FileTypeIcon';
import { getActiveIconTheme } from '../explorer/iconThemeStore';
import {
  buildPaletteItems,
  buildShortcutMap,
  PaletteMode,
} from './paletteItems';
import { ThemePickerPalette } from './ThemePickerPalette';
import { IconThemePickerPalette } from './IconThemePickerPalette';
import { GoToLinePalette } from './GoToLinePalette';

export interface CommandPaletteProps {
  open: boolean;
  initialMode: PaletteMode;
  files: FileWithPath[];
  activeFile?: FileWithPath | null;
  history?: string[];
  keybindings?: IdeKeybinding[];
  activeThemeKind?: ThemeKind;
  activeCustomThemeId?: string | null;
  palette: ThemePalette;
  fontFamily: string;
  onSelectFile: (id: string, jumpOffset?: number) => void;
  onCreateFileByPath: (path: string) => void;
  onRunCommand: (cmd: string) => void;
  onPreviewTheme?: (themeKind: ThemeKind, customThemeId: string | null) => void;
  onCommitTheme?: (themeKind: ThemeKind, customThemeId: string | null, label: string) => void;
  onOpenMarketplace?: () => void;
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
  activeThemeKind = 'ayu',
  activeCustomThemeId = null,
  palette,
  fontFamily,
  onSelectFile,
  onCreateFileByPath,
  onRunCommand,
  onPreviewTheme,
  onCommitTheme,
  onOpenMarketplace,
  onClose,
}) => {
  const [mode, setMode] = useState<PaletteMode>(initialMode);
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const focusInput = () => {
    const el = inputRef.current;
    if (!el) return;
    if (document.activeElement !== el) {
      el.focus({ preventScroll: true });
    }
  };

  useLayoutEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setQuery('');
    setSelectedIdx(0);
    // Focus synchronously before paint when opening so the very first keystroke lands in the palette
    focusInput();
  }, [open, initialMode]);

  useEffect(() => {
    if (!open || mode === 'themes' || mode === 'icon-themes') return;
    focusInput();
    const raf = window.requestAnimationFrame(focusInput);
    const t = window.setTimeout(focusInput, 20);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
  }, [open, initialMode, mode]);

  // Dismiss menu cleanly on outside click without blocking the editor with a dark modal overlay
  useEffect(() => {
    if (!open || mode === 'themes' || mode === 'icon-themes') return;
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('mousedown', onOutside, true);
    return () => window.removeEventListener('mousedown', onOutside, true);
  }, [open, mode, onClose]);

  const kbByCmd = useMemo(() => buildShortcutMap(keybindings), [keybindings]);

  const deferredQuery = useDeferredValue(query);

  const effectiveMode: PaletteMode = useMemo(() => {
    if (mode === 'colon' && /^\d+$/.test(deferredQuery.trim())) return 'line';
    return mode;
  }, [mode, deferredQuery]);

  const items = useMemo(
    () =>
      open
        ? buildPaletteItems({
            mode: effectiveMode,
            cleanQuery: deferredQuery.trim(),
            files,
            activeFile,
            history,
            kbByCmd,
            palette,
            onSelectFile,
            onCreateFileByPath,
            onRunCommand,
            onOpenThemePicker: () => {
              setMode('themes');
              setQuery('');
              setSelectedIdx(0);
            },
            onOpenIconThemePicker: () => {
              setMode('icon-themes');
              setQuery('');
              setSelectedIdx(0);
            },
            onOpenTasksPicker: () => {
              setMode('tasks');
              setQuery('');
              setSelectedIdx(0);
            },
            onOpenWorkspaceSymbols: () => {
              setMode('workspace-symbols');
              setQuery('');
              setSelectedIdx(0);
            },
          })
        : [],
    [open, effectiveMode, deferredQuery, files, activeFile, history, kbByCmd, palette, onSelectFile, onCreateFileByPath, onRunCommand]
  );

  useEffect(() => {
    setSelectedIdx(0);
  }, [query, effectiveMode]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const activeRow = list.querySelector<HTMLElement>(`[data-pal-idx="${selectedIdx}"]`);
    if (!activeRow) return;
    const rowTop = activeRow.offsetTop;
    const rowBottom = rowTop + activeRow.offsetHeight;
    if (rowTop < list.scrollTop) {
      list.scrollTop = rowTop;
    } else if (rowBottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = rowBottom - list.clientHeight;
    }
  }, [selectedIdx]);

  if (!open) return null;

  if (mode === 'line') {
    return (
      <GoToLinePalette
        activeFile={activeFile}
        palette={palette}
        fontFamily={fontFamily}
        onJumpToOffset={onSelectFile}
        onClose={onClose}
      />
    );
  }

  if (mode === 'icon-themes') {
    return (
      <IconThemePickerPalette
        palette={palette}
        onOpenMarketplace={onOpenMarketplace}
        onBack={() => {
          setMode('commands');
          setQuery('');
          setSelectedIdx(0);
          window.requestAnimationFrame(() => inputRef.current?.focus());
        }}
        onClose={onClose}
      />
    );
  }

  if (mode === 'themes' && onPreviewTheme && onCommitTheme) {
    return (
      <ThemePickerPalette
        activeThemeKind={activeThemeKind}
        activeCustomThemeId={activeCustomThemeId}
        palette={palette}
        onPreviewTheme={onPreviewTheme}
        onCommitTheme={onCommitTheme}
        onOpenMarketplace={onOpenMarketplace}
        onBack={() => {
          setMode('commands');
          setQuery('');
          setSelectedIdx(0);
          window.requestAnimationFrame(() => inputRef.current?.focus());
        }}
        onClose={onClose}
      />
    );
  }

  const switchMode = (next: PaletteMode) => {
    setMode(next);
    setSelectedIdx(0);
    window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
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
      if (!chosen.keepOpen) onClose();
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
        <span
          className="shrink-0 bg-transparent font-mono text-sm font-semibold select-none"
          style={{ color: palette.accent, backgroundColor: 'transparent' }}
        >
          &gt;
        </span>
      ) : effectiveMode === 'colon' ? (
        <span
          className="shrink-0 bg-transparent font-mono text-sm font-bold select-none"
          style={{ color: palette.accent, backgroundColor: 'transparent' }}
        >
          :
        </span>
      ) : effectiveMode === 'symbols' || effectiveMode === 'workspace-symbols' ? (
        <AtSign className="h-4 w-4 shrink-0" style={{ color: palette.accent }} />
      ) : effectiveMode === 'tasks' ? (
        <Terminal className="h-4 w-4 shrink-0" style={{ color: palette.accent }} />
      ) : effectiveMode === 'line' ? (
        <Hash className="h-4 w-4 shrink-0" style={{ color: palette.accent }} />
      ) : (
        <Search className="h-4 w-4 shrink-0 opacity-75" style={{ color: palette.accent }} />
      )}

      <input
        ref={inputRef}
        type="text"
        autoFocus
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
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
                : effectiveMode === 'workspace-symbols'
                  ? 'Search symbols across workspace...'
                  : effectiveMode === 'tasks'
                    ? 'Run a detected project task (npm, cargo, make, pytest, go)...'
                    : effectiveMode === 'line'
                      ? `Go to line[:column] (1–${activeFile ? activeFile.content.split('\n').length : 1})...`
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

  return createPortal(
    <div
      ref={menuRef}
      role="dialog"
      aria-label="Command Palette"
      data-no-drag="true"
      data-dropdown="true"
      className={`mf-tooltip-pop fixed left-1/2 z-[1100] flex w-[94%] max-w-[580px] -translate-x-1/2 flex-col overflow-hidden rounded-[6px] ${
        isBottomCmdline ? 'bottom-9' : 'top-[38px]'
      }`}
      style={{
        backgroundColor: palette.surface,
        border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.48 : 0.38)}`,
        boxShadow: palette.isLight
          ? '0 10px 26px -8px rgba(15, 23, 42, 0.14), 0 2px 8px -2px rgba(15, 23, 42, 0.06)'
          : '0 12px 32px -8px rgba(0, 0, 0, 0.52), 0 2px 10px -2px rgba(0, 0, 0, 0.28)',
        fontFamily: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif',
      }}
      onMouseDown={(e) => {
        e.stopPropagation();
        const tag = (e.target as HTMLElement).tagName;
        if (tag !== 'BUTTON' && tag !== 'INPUT') {
          window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
        }
      }}
    >
      {/* Top Input Row (VS Code Quick Open style — no mode-tab clutter) */}
      {!isBottomCmdline && inputRow}

      {/* Refined Compact Palette List with crisp icons & split shortcut keycaps */}
      <div ref={listRef} className="mf-no-scrollbar max-h-[340px] overflow-y-auto py-1">
        {items.length === 0 ? (
          <div className="px-4 py-6 text-center text-[12px]" style={{ color: palette.muted }}>
            No matching results
          </div>
        ) : (
          items.map((item, idx) => {
            const active = idx === selectedIdx;
            const isSettingRow = item.badge === 'SETTINGS' || item.fillValue === 'lua' || item.fillValue === 'settings' || item.fillValue === 'keys';
            const shortcutParts = item.shortcut && item.shortcut !== 'Active' && !/^L\d+$/.test(item.shortcut)
              ? item.shortcut.split('+').map((s) => s.trim()).filter(Boolean)
              : null;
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
                    if (!item.keepOpen) onClose();
                  }
                }}
                className="flex h-8 w-full cursor-pointer items-center justify-between gap-3 px-3.5 text-left transition-colors duration-100"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.accent, palette.isLight ? 0.12 : 0.15) : 'transparent',
                  boxShadow: active ? `inset 2px 0 0 ${palette.accent}` : undefined,
                }}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {effectiveMode === 'colon' ? (
                    item.fromHistory ? (
                      <Clock className="h-3.5 w-3.5 shrink-0 opacity-60" style={{ color: palette.muted }} />
                    ) : (
                      <Terminal className="h-3.5 w-3.5 shrink-0" style={{ color: active ? palette.accent : palette.muted }} />
                    )
                  ) : effectiveMode === 'files' ? (
                    <FileTypeIcon
                      name={item.title}
                      theme={getActiveIconTheme()}
                      mutedColor={palette.muted}
                    />
                  ) : effectiveMode === 'symbols' ? (
                    <Code2
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: active ? palette.accent : hexWithAlpha(item.badgeColor, 0.85) }}
                    />
                  ) : effectiveMode === 'line' ? (
                    <Hash className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
                  ) : isSettingRow ? (
                    <SlidersHorizontal
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: active ? palette.accent : palette.muted }}
                    />
                  ) : (
                    <ChevronRight
                      className="h-3.5 w-3.5 shrink-0 opacity-75"
                      style={{ color: active ? palette.accent : palette.muted }}
                    />
                  )}
                  <span
                    className="truncate text-[12px]"
                    style={{
                      color: active ? palette.text : hexWithAlpha(palette.text, 0.9),
                      fontWeight: active ? 700 : 500,
                      fontFamily: effectiveMode === 'colon' ? `"${fontFamily}", monospace` : undefined,
                    }}
                  >
                    {item.title}
                  </span>
                  {item.subtitle && (
                    <span
                      className="truncate text-[11px] opacity-75"
                      style={{
                        color: palette.muted,
                        fontFamily: effectiveMode === 'line' ? `"${fontFamily}", monospace` : undefined,
                      }}
                    >
                      {item.subtitle}
                    </span>
                  )}
                </div>

                {shortcutParts ? (
                  <span className="flex shrink-0 items-center gap-[3px]">
                    {shortcutParts.map((part, pIdx) => (
                      <kbd
                        key={`${item.id}_k_${pIdx}`}
                        className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] px-1.5 font-mono text-[10px] leading-none font-medium"
                        style={{
                          backgroundColor: active
                            ? hexWithAlpha(palette.bg, palette.isLight ? 0.72 : 0.45)
                            : hexWithAlpha(palette.text, palette.isLight ? 0.06 : 0.07),
                          border: `1px solid ${hexWithAlpha(palette.border, active ? 0.55 : 0.38)}`,
                          color: active ? palette.text : hexWithAlpha(palette.text, 0.72),
                        }}
                      >
                        {part}
                      </kbd>
                    ))}
                  </span>
                ) : item.shortcut ? (
                  <span
                    className="shrink-0 font-mono text-[10.5px] tabular-nums"
                    style={{ color: active ? palette.accent : palette.muted }}
                  >
                    {item.shortcut}
                  </span>
                ) : null}
              </button>
            );
          })
        )}
      </div>

      {/* Bottom Neovim Command Line Input (smart menu appears ABOVE it!) */}
      {isBottomCmdline && inputRow}
    </div>,
    document.body
  );
};
