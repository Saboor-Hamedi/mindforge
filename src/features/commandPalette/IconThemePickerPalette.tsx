/**
 * @file src/features/commandPalette/IconThemePickerPalette.tsx
 * @description VS Code-style interactive File Icon Theme Picker for the Command Palette.
 * Displays both built-in icon themes AND installed Open VSX file icon theme extensions,
 * with live ArrowUp/ArrowDown preview on the Explorer sidebar, Enter to commit, Escape to revert.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, FolderOpen, Search, Store, X } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import {
  FileIconThemeEntry,
  FileIconThemeId,
  getActiveIconTheme,
  getAllIconThemes,
  setActiveIconTheme,
} from '../explorer/iconThemeStore';
import { EXTENSIONS_CHANGED_EVENT } from '../marketplace/openVsxThemes';
import { FileTypeIcon, FolderTypeIcon } from '../explorer/FileTypeIcon';

interface IconThemePickerPaletteProps {
  palette: ThemePalette;
  onCommitIconTheme?: (label: string) => void;
  onOpenMarketplace?: () => void;
  onBack: () => void;
  onClose: () => void;
}

interface IconPickerChoice {
  id: string;
  label: string;
  description: string;
  group: 'Built-in' | 'Installed Extensions' | 'Marketplace';
  iconThemeId: FileIconThemeId;
  isBrowseAction?: boolean;
}

export const IconThemePickerPalette: React.FC<IconThemePickerPaletteProps> = ({
  palette,
  onCommitIconTheme,
  onOpenMarketplace,
  onBack,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [extTick, setExtTick] = useState(0);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const initialThemeRef = useRef<FileIconThemeId>(getActiveIconTheme());
  const committedRef = useRef(false);

  useEffect(() => {
    const onChanged = () => setExtTick((n) => n + 1);
    window.addEventListener(EXTENSIONS_CHANGED_EVENT, onChanged);
    window.addEventListener('mindforge:icon-theme-changed', onChanged);
    return () => {
      window.removeEventListener(EXTENSIONS_CHANGED_EVENT, onChanged);
      window.removeEventListener('mindforge:icon-theme-changed', onChanged);
    };
  }, []);

  const allChoices = useMemo<IconPickerChoice[]>(() => {
    const entries: FileIconThemeEntry[] = getAllIconThemes();
    const mapped: IconPickerChoice[] = entries.map((t) => ({
      id: t.id,
      label: t.label,
      description: t.description,
      group: t.group,
      iconThemeId: t.id,
    }));
    mapped.push({
      id: '__browse_icon_themes__',
      label: 'Browse Additional File Icon Themes...',
      description: 'Install icon packs from Open VSX Marketplace',
      group: 'Marketplace',
      iconThemeId: 'material',
      isBrowseAction: true,
    });
    return mapped;
  }, [extTick]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allChoices;
    return allChoices.filter(
      (t) =>
        t.label.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.group.toLowerCase().includes(q)
    );
  }, [allChoices, query]);

  const initialIdx = useMemo(() => {
    const idx = allChoices.findIndex((t) => !t.isBrowseAction && t.id === initialThemeRef.current);
    return idx >= 0 ? idx : 0;
  }, [allChoices]);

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
    if (!item || item.isBrowseAction) return;
    setActiveIconTheme(item.iconThemeId, { recordHistory: false });
  }, [selectedIdx, filtered]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const activeRow = list.querySelector<HTMLElement>(`[data-icon-idx="${selectedIdx}"]`);
    if (!activeRow) return;
    const rowTop = activeRow.offsetTop;
    const rowBottom = rowTop + activeRow.offsetHeight;
    if (rowTop < list.scrollTop) {
      list.scrollTop = rowTop;
    } else if (rowBottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = rowBottom - list.clientHeight;
    }
  }, [selectedIdx]);

  const revertAndClose = () => {
    if (!committedRef.current) setActiveIconTheme(initialThemeRef.current, { recordHistory: false });
    onClose();
  };

  const revertAndBack = () => {
    if (!committedRef.current) setActiveIconTheme(initialThemeRef.current, { recordHistory: false });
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

  const commitItem = (item: IconPickerChoice | undefined) => {
    if (!item) return;
    if (item.isBrowseAction) {
      if (!committedRef.current) setActiveIconTheme(initialThemeRef.current, { recordHistory: false });
      onClose();
      if (onOpenMarketplace) onOpenMarketplace();
      else window.dispatchEvent(new CustomEvent('mindforge:open-marketplace'));
      return;
    }
    committedRef.current = true;
    // Restore initial first so history records the real previous theme
    if (initialThemeRef.current !== item.iconThemeId) {
      setActiveIconTheme(initialThemeRef.current, { recordHistory: false });
      setActiveIconTheme(item.iconThemeId, { recordHistory: true });
    } else {
      setActiveIconTheme(item.iconThemeId, { recordHistory: false });
    }
    onCommitIconTheme?.(item.label);
    onClose();
  };

  return createPortal(
    <div
      ref={menuRef}
      role="dialog"
      aria-label="Select File Icon Theme"
      data-no-drag="true"
      data-dropdown="true"
      className="mf-tooltip-pop fixed top-2 left-1/2 z-[1100] flex w-[94%] max-w-[580px] -translate-x-1/2 flex-col overflow-hidden rounded-[6px]"
      style={{
        backgroundColor: hexWithAlpha(palette.surface, palette.isLight ? 0.975 : 0.96),
        backdropFilter: 'blur(12px) saturate(118%)',
        WebkitBackdropFilter: 'blur(12px) saturate(118%)',
        border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.42 : 0.34)}`,
        boxShadow: palette.isLight
          ? '0 10px 28px -8px rgba(15, 23, 42, 0.16), 0 2px 8px -2px rgba(15, 23, 42, 0.08)'
          : '0 14px 36px -8px rgba(0, 0, 0, 0.58), 0 2px 10px -2px rgba(0, 0, 0, 0.32)',
        fontFamily: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif',
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div
        className="flex items-center gap-2 px-3 py-2"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.32)}` }}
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
          className="flex-1 bg-transparent text-[12.5px] outline-none"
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

      <div ref={listRef} className="mf-no-scrollbar max-h-[340px] overflow-y-auto py-1">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 py-7 text-center text-[12px]" style={{ color: palette.muted }}>
            <Search className="h-4 w-4 opacity-50" />
            <span>No matching icon themes</span>
          </div>
        ) : (
          filtered.map((item, idx) => {
            const active = idx === selectedIdx;
            const current = !item.isBrowseAction && item.id === initialThemeRef.current;
            const prevGroup = idx > 0 ? filtered[idx - 1].group : null;
            const showGroupHeader = !query.trim() && item.group !== prevGroup && idx > 0;

            return (
              <React.Fragment key={item.id}>
                {showGroupHeader && (
                  <div
                    className="mx-3 my-1 flex items-center gap-2 pt-1 text-[10px] font-semibold tracking-wider uppercase"
                    style={{
                      borderTop: `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
                      color: hexWithAlpha(palette.muted, 0.72),
                    }}
                  >
                    <span>{item.group}</span>
                  </div>
                )}
                <button
                  type="button"
                  data-icon-idx={idx}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => commitItem(item)}
                  className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left transition-colors"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                    boxShadow: active ? `inset 2px 0 0 ${palette.accent}` : undefined,
                    color: palette.text,
                  }}
                >
                  {item.isBrowseAction ? (
                    <Store className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
                  ) : (
                    <span className="flex shrink-0 items-center gap-1" aria-hidden="true">
                      <FolderTypeIcon
                        name="src"
                        isOpen={false}
                        theme={item.iconThemeId}
                        fallbackColor={palette.highlight}
                        mutedColor={palette.muted}
                        size={14}
                      />
                      <FileTypeIcon name="App.tsx" theme={item.iconThemeId} mutedColor={palette.muted} size={14} />
                      <FileTypeIcon name="main.py" theme={item.iconThemeId} mutedColor={palette.muted} size={14} />
                    </span>
                  )}
                  <span
                    className="truncate text-[12px] font-medium"
                    style={{ color: item.isBrowseAction ? palette.accent : palette.text }}
                  >
                    {item.label}
                  </span>
                  <span
                    className="min-w-0 flex-1 truncate text-[10.5px]"
                    style={{ color: hexWithAlpha(palette.muted, 0.72) }}
                  >
                    {item.description}
                  </span>
                  {current && (
                    <span className="flex shrink-0 items-center gap-1 text-[10.5px] font-medium" style={{ color: palette.accent }}>
                      <Check className="h-3 w-3" />
                      Active
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })
        )}
      </div>

      <div
        className="flex items-center justify-between px-3 py-1.5 text-[10px]"
        style={{
          borderTop: `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
          color: hexWithAlpha(palette.muted, 0.78),
        }}
      >
        <span>↑↓ Preview live on Sidebar</span>
        <span>Enter Apply · Esc Revert</span>
      </div>
    </div>,
    document.body
  );
};
