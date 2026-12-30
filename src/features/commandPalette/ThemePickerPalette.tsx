/**
 * @file src/features/commandPalette/ThemePickerPalette.tsx
 * @description Dedicated VS Code-style Color Theme Picker for the Command Palette.
 * Supports fuzzy search across built-in and installed Open VSX themes, real-time
 * live preview on ArrowUp/ArrowDown navigation, Enter to commit, and Escape to revert.
 * @calledBy src/features/commandPalette/CommandPalette.tsx
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, Palette, Search, Store, X } from 'lucide-react';
import { ThemeKind, ThemePalette } from '../../types';
import { getThemePalette, hexWithAlpha } from '../../data/themes';
import {
  EXTENSIONS_CHANGED_EVENT,
  loadInstalledOpenVsxThemes,
} from '../marketplace/openVsxThemes';
import { fuzzyScore } from '../../utils/wikilinks';

export interface ThemePickerChoice {
  id: string;
  label: string;
  group: 'Built-in' | 'Dark Themes' | 'Light Themes' | 'Marketplace';
  subtitle: string;
  themeKind: ThemeKind;
  customThemeId: string | null;
  swatches: [string, string, string];
  isBrowseAction?: boolean;
}

export interface ThemePickerPaletteProps {
  activeThemeKind: ThemeKind;
  activeCustomThemeId: string | null;
  palette: ThemePalette;
  onPreviewTheme: (themeKind: ThemeKind, customThemeId: string | null) => void;
  onCommitTheme: (themeKind: ThemeKind, customThemeId: string | null, label: string) => void;
  onOpenMarketplace?: () => void;
  onBack: () => void;
  onClose: () => void;
}

export function buildThemePickerChoices(): ThemePickerChoice[] {
  const defaultPal = getThemePalette('tokyonight', { accent: null, text: null }, null);
  const builtIn: ThemePickerChoice[] = [
    {
      id: 'builtin_default_dark',
      label: 'Tokyo Night',
      group: 'Built-in',
      subtitle: 'Built-in default studio theme',
      themeKind: 'tokyonight',
      customThemeId: null,
      swatches: [defaultPal.bg, defaultPal.accent, defaultPal.highlight],
    },
  ];

  const installed = loadInstalledOpenVsxThemes();
  const darkExt: ThemePickerChoice[] = [];
  const lightExt: ThemePickerChoice[] = [];

  for (const t of installed) {
    const isLight = Boolean(t.palette.isLight);
    const choice: ThemePickerChoice = {
      id: `ext_${t.id}`,
      label: t.label,
      group: isLight ? 'Light Themes' : 'Dark Themes',
      subtitle: t.publisher ? `${t.publisher} · ${t.extensionName}` : t.extensionName,
      themeKind: 'tokyonight',
      customThemeId: t.id,
      swatches: [t.palette.bg, t.palette.accent, t.palette.highlight],
    };
    if (isLight) lightExt.push(choice);
    else darkExt.push(choice);
  }

  darkExt.sort((a, b) => a.label.localeCompare(b.label));
  lightExt.sort((a, b) => a.label.localeCompare(b.label));

  const browse: ThemePickerChoice = {
    id: '__browse_marketplace_themes__',
    label: 'Browse Additional Color Themes...',
    group: 'Marketplace',
    subtitle: 'Install themes from Open VSX Marketplace',
    themeKind: 'tokyonight',
    customThemeId: null,
    swatches: [defaultPal.bg, defaultPal.accent, defaultPal.highlight],
    isBrowseAction: true,
  };

  return [...builtIn, ...darkExt, ...lightExt, browse];
}

export const ThemePickerPalette: React.FC<ThemePickerPaletteProps> = ({
  activeThemeKind,
  activeCustomThemeId,
  palette,
  onPreviewTheme,
  onCommitTheme,
  onOpenMarketplace,
  onBack,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const menuRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  // Remember the original theme when opened so Escape / outside click reverts cleanly
  const initialThemeRef = useRef<{ themeKind: ThemeKind; customThemeId: string | null }>({
    themeKind: activeThemeKind,
    customThemeId: activeCustomThemeId,
  });
  const committedRef = useRef(false);

  const [extTick, setExtTick] = useState(0);
  useEffect(() => {
    const onChanged = () => setExtTick((n) => n + 1);
    window.addEventListener(EXTENSIONS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(EXTENSIONS_CHANGED_EVENT, onChanged);
  }, []);

  const allChoices = useMemo(() => buildThemePickerChoices(), [extTick]);

  const filteredChoices = useMemo(() => {
    const q = query.trim();
    if (!q) return allChoices;
    return allChoices
      .map((item) => ({
        item,
        score: item.isBrowseAction
          ? fuzzyScore(q, `${item.label} install marketplace openvsx`)
          : fuzzyScore(q, `${item.label} ${item.subtitle} ${item.group}`),
      }))
      .filter((x): x is { item: ThemePickerChoice; score: number } => x.score !== null)
      .sort((a, b) => {
        if (a.item.isBrowseAction !== b.item.isBrowseAction) {
          return a.item.isBrowseAction ? 1 : -1;
        }
        return b.score - a.score;
      })
      .map((x) => x.item);
  }, [allChoices, query]);

  const initialIdx = useMemo(() => {
    const idx = allChoices.findIndex(
      (c) =>
        !c.isBrowseAction &&
        c.customThemeId === initialThemeRef.current.customThemeId &&
        (c.customThemeId !== null || c.themeKind === initialThemeRef.current.themeKind)
    );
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

  // Live preview whenever the highlighted theme changes (just like VS Code!)
  useEffect(() => {
    const item = filteredChoices[selectedIdx];
    if (!item || item.isBrowseAction) return;
    onPreviewTheme(item.themeKind, item.customThemeId);
  }, [selectedIdx, filteredChoices, onPreviewTheme]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const activeRow = list.querySelector<HTMLElement>(`[data-theme-idx="${selectedIdx}"]`);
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
    if (!committedRef.current) {
      onPreviewTheme(initialThemeRef.current.themeKind, initialThemeRef.current.customThemeId);
    }
    onClose();
  };

  const revertAndBack = () => {
    if (!committedRef.current) {
      onPreviewTheme(initialThemeRef.current.themeKind, initialThemeRef.current.customThemeId);
    }
    onBack();
  };

  // Dismiss on outside click and revert uncommitted preview
  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        revertAndClose();
      }
    };
    window.addEventListener('mousedown', onOutside, true);
    return () => window.removeEventListener('mousedown', onOutside, true);
  }, []);

  const commitItem = (item: ThemePickerChoice | undefined) => {
    if (!item) return;
    if (item.isBrowseAction) {
      if (!committedRef.current) {
        onPreviewTheme(initialThemeRef.current.themeKind, initialThemeRef.current.customThemeId);
      }
      onClose();
      if (onOpenMarketplace) onOpenMarketplace();
      else window.dispatchEvent(new CustomEvent('mindforge:open-marketplace'));
      return;
    }
    committedRef.current = true;
    onCommitTheme(item.themeKind, item.customThemeId, item.label);
    onClose();
  };

  const isActiveChoice = (item: ThemePickerChoice) =>
    !item.isBrowseAction &&
    item.customThemeId === initialThemeRef.current.customThemeId &&
    (item.customThemeId !== null || item.themeKind === initialThemeRef.current.themeKind);

  return createPortal(
    <div
      ref={menuRef}
      role="dialog"
      aria-label="Select Color Theme"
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
      {/* Header Input Row */}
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

        <Palette className="h-4 w-4 shrink-0" style={{ color: palette.accent }} />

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
              if (filteredChoices.length) {
                setSelectedIdx((i) => (i + 1) % filteredChoices.length);
              }
            } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key.toLowerCase() === 'k')) {
              e.preventDefault();
              if (filteredChoices.length) {
                setSelectedIdx((i) => (i - 1 + filteredChoices.length) % filteredChoices.length);
              }
            } else if (e.key === 'Enter') {
              e.preventDefault();
              commitItem(filteredChoices[Math.min(selectedIdx, Math.max(0, filteredChoices.length - 1))]);
            }
          }}
          placeholder="Select Color Theme (Up/Down to preview, Enter to apply, Esc to cancel)..."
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

      {/* Theme List */}
      <div ref={listRef} className="mf-no-scrollbar max-h-[320px] overflow-y-auto py-1">
        {filteredChoices.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 py-7 text-center text-[12px]" style={{ color: palette.muted }}>
            <Search className="h-4 w-4 opacity-50" />
            <span>No matching color themes</span>
          </div>
        ) : (
          filteredChoices.map((item, idx) => {
            const active = idx === selectedIdx;
            const current = isActiveChoice(item);
            const prevGroup = idx > 0 ? filteredChoices[idx - 1].group : null;
            const showGroupDivider = !query.trim() && item.group !== prevGroup && idx > 0;

            return (
              <React.Fragment key={item.id}>
                {showGroupDivider && (
                  <div
                    className="mx-3 my-1 flex items-center gap-2 pt-1 text-[10px] font-semibold tracking-wider uppercase"
                    style={{
                      borderTop: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                      color: hexWithAlpha(palette.muted, 0.72),
                    }}
                  >
                    <span>{item.group}</span>
                  </div>
                )}
                <button
                  type="button"
                  data-theme-idx={idx}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => commitItem(item)}
                  className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-1.5 text-left transition-colors"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                    boxShadow: active ? `inset 2px 0 0 ${palette.accent}` : undefined,
                    color: palette.text,
                  }}
                >
                  {item.isBrowseAction ? (
                    <Store className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
                  ) : (
                    <span className="flex shrink-0 items-center gap-0.5" aria-hidden="true">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{
                          backgroundColor: item.swatches[0],
                          boxShadow: `0 0 0 1px ${hexWithAlpha(palette.border, 0.9)}`,
                        }}
                      />
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.swatches[1] }} />
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.swatches[2] }} />
                    </span>
                  )}

                  <span
                    className="truncate text-[12.5px] font-medium"
                    style={{ color: item.isBrowseAction ? palette.accent : palette.text }}
                  >
                    {item.label}
                  </span>

                  <span
                    className="min-w-0 flex-1 truncate text-[11px]"
                    style={{ color: hexWithAlpha(palette.muted, 0.72) }}
                  >
                    {item.subtitle}
                  </span>

                  {current && (
                    <span
                      className="flex shrink-0 items-center gap-1 text-[10.5px] font-medium"
                      style={{ color: palette.accent }}
                    >
                      <Check className="h-3 w-3" />
                      <span>Active</span>
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })
        )}
      </div>

      {/* Subtle Keyboard Hint Footer */}
      <div
        className="flex items-center justify-between px-3.5 py-1.5 text-[10.5px]"
        style={{
          borderTop: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
          color: hexWithAlpha(palette.muted, 0.8),
        }}
      >
        <span>↑↓ Preview live</span>
        <span>Enter Apply · Esc Revert</span>
      </div>
    </div>,
    document.body
  );
};
