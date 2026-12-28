/**
 * @file src/features/commandPalette/IconThemePickerPalette.tsx
 * @description VS Code-style interactive File Icon Theme Picker for the Command Palette.
 * Supports ArrowUp/ArrowDown live preview on the Explorer sidebar, Enter to commit, Escape to revert.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, FolderOpen, Search, X } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import {
  FILE_ICON_THEMES,
  FileIconThemeId,
  getActiveIconTheme,
  setActiveIconTheme,
} from '../explorer/iconThemeStore';
import { FileTypeIcon, FolderTypeIcon } from '../explorer/FileTypeIcon';

interface IconThemePickerPaletteProps {
  palette: ThemePalette;
  onCommitIconTheme?: (label: string) => void;
  onBack: () => void;
  onClose: () => void;
}

export const IconThemePickerPalette: React.FC<IconThemePickerPaletteProps> = ({
  palette,
  onCommitIconTheme,
  onBack,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const menuRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const initialThemeRef = useRef<FileIconThemeId>(getActiveIconTheme());
  const committedRef = useRef(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return FILE_ICON_THEMES;
    return FILE_ICON_THEMES.filter(
      (t) =>
        t.label.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
    );
  }, [query]);

  const initialIdx = useMemo(() => {
    const idx = FILE_ICON_THEMES.findIndex((t) => t.id === initialThemeRef.current);
    return idx >= 0 ? idx : 0;
  }, []);

  const [selectedIdx, setSelectedIdx] = useState(initialIdx);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    setSelectedIdx(query.trim() ? 0 : initialIdx);
  }, [query, initialIdx]);

  // Live preview on Explorer sidebar as you arrow up/down!
  useEffect(() => {
    const item = filtered[selectedIdx];
    if (!item) return;
    setActiveIconTheme(item.id);
  }, [selectedIdx, filtered]);

  const revertAndClose = () => {
    if (!committedRef.current) setActiveIconTheme(initialThemeRef.current);
    onClose();
  };

  const revertAndBack = () => {
    if (!committedRef.current) setActiveIconTheme(initialThemeRef.current);
    onBack();
  };

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        revertAndClose();
      }
    };
    window.addEventListener('mousedown', onOutside, true);
    return () => window.removeEventListener('mousedown', onOutside, true);
  }, []);

  const commitItem = (item: (typeof FILE_ICON_THEMES)[number] | undefined) => {
    if (!item) return;
    committedRef.current = true;
    setActiveIconTheme(item.id);
    onCommitIconTheme?.(item.label);
    onClose();
  };

  return (
    <div
      ref={menuRef}
      role="dialog"
      aria-label="Select File Icon Theme"
      data-no-drag="true"
      data-dropdown="true"
      className="mf-tooltip-pop fixed top-2 left-1/2 z-[999] flex w-[94%] max-w-[560px] -translate-x-1/2 flex-col overflow-hidden rounded-[7px]"
      style={{
        backgroundColor: palette.sidebarBg,
        boxShadow: palette.isLight
          ? `0 10px 30px rgba(15, 23, 42, 0.2), 0 0 0 1px ${hexWithAlpha(palette.border, 0.72)}`
          : `0 14px 40px rgba(0, 0, 0, 0.65), 0 0 0 1px ${hexWithAlpha(palette.border, 0.55)}`,
        fontFamily: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif',
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div
        className="flex items-center gap-2 px-3.5 py-2.5"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.45)}` }}
      >
        <button
          type="button"
          onClick={revertAndBack}
          title="Back to Command Palette"
          className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover-strong)]"
          style={{ color: palette.muted }}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
        </button>

        <FolderOpen className="h-4 w-4 shrink-0" style={{ color: palette.accent }} />

        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !query) {
              e.preventDefault();
              revertAndBack();
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              revertAndClose();
            } else if (e.key === 'ArrowDown' || (e.ctrlKey && e.key.toLowerCase() === 'j')) {
              e.preventDefault();
              if (filtered.length) setSelectedIdx((i) => (i + 1) % filtered.length);
            } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key.toLowerCase() === 'k')) {
              e.preventDefault();
              if (filtered.length) setSelectedIdx((i) => (i - 1 + filtered.length) % filtered.length);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              commitItem(filtered[Math.min(selectedIdx, Math.max(0, filtered.length - 1))]);
            }
          }}
          placeholder="Select File Icon Theme (Up/Down to preview, Enter to apply)..."
          className="flex-1 bg-transparent text-[13px] outline-none"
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
            className="cursor-pointer rounded p-1 opacity-55 hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="mf-no-scrollbar max-h-[300px] overflow-y-auto py-1">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 py-7 text-center text-[12px]" style={{ color: palette.muted }}>
            <Search className="h-4 w-4 opacity-50" />
            <span>No matching icon themes</span>
          </div>
        ) : (
          filtered.map((item, idx) => {
            const active = idx === selectedIdx;
            const current = item.id === initialThemeRef.current;
            return (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => commitItem(item)}
                className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left transition-colors"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                  boxShadow: active ? `inset 2px 0 0 ${palette.accent}` : undefined,
                  color: palette.text,
                }}
              >
                <span className="flex shrink-0 items-center gap-1" aria-hidden="true">
                  <FolderTypeIcon name="src" isOpen={false} theme={item.id} fallbackColor={palette.highlight} mutedColor={palette.muted} />
                  <FileTypeIcon name="App.tsx" theme={item.id} mutedColor={palette.muted} />
                  <FileTypeIcon name="main.py" theme={item.id} mutedColor={palette.muted} />
                </span>
                <span className="truncate text-[12.5px] font-medium">{item.label}</span>
                <span className="min-w-0 flex-1 truncate text-[11px]" style={{ color: hexWithAlpha(palette.muted, 0.72) }}>
                  {item.description}
                </span>
                {current && (
                  <span className="flex shrink-0 items-center gap-1 text-[10.5px] font-medium" style={{ color: palette.accent }}>
                    <Check className="h-3 w-3" />
                    Active
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>

      <div
        className="flex items-center justify-between px-3.5 py-1.5 text-[10.5px]"
        style={{
          borderTop: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
          color: hexWithAlpha(palette.muted, 0.8),
        }}
      >
        <span>↑↓ Preview live on Sidebar</span>
        <span>Enter Apply · Esc Revert</span>
      </div>
    </div>
  );
};
