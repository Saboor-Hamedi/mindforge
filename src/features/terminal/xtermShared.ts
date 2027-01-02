/**
 * @file src/features/terminal/xtermShared.ts
 * @description Shared xterm.js theme builder, font/scrollback clamps, drag-drop path extraction,
 * shell path quoting, search options builder, and reusable React hooks shared by
 * `WebXtermPane` and `XtermPtyPane`.
 */
import { useCallback, useEffect, useState, type DragEvent, type MutableRefObject } from 'react';
import type { ITheme, Terminal } from '@xterm/xterm';
import type { SearchAddon } from '@xterm/addon-search';
import type { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { MINDFORGE_DRAG_MIME } from '../../utils/dragBus';
import type { TerminalSearchOptions } from './TerminalSearchBar';

export const XTERM_FONT_FALLBACK = '"JetBrains Mono", "Fira Code", Menlo, Consolas, monospace';

export function formatXtermFontFamily(fontFamily: string): string {
  return `"${fontFamily}", ${XTERM_FONT_FALLBACK}`;
}

export function clampXtermFontSize(fontSize: number, delta = 0): number {
  return Math.max(10, Math.min(22, Math.round(fontSize + delta)));
}

export function clampXtermScrollback(scrollback: number): number {
  return Math.max(1000, Math.min(50000, scrollback));
}

export function buildXtermTheme(palette: ThemePalette): ITheme {
  const isLight = Boolean(palette.isLight);
  return {
    background: palette.bg,
    foreground: palette.text,
    cursor: palette.accent,
    cursorAccent: palette.bg,
    selectionBackground: hexWithAlpha(palette.accent, isLight ? 0.28 : 0.34),
    selectionForeground: undefined,
    black: isLight ? '#1E293B' : '#0F172A',
    red: isLight ? '#DC2626' : '#F87171',
    green: isLight ? '#16A34A' : '#4ADE80',
    yellow: isLight ? '#CA8A04' : '#FACC15',
    blue: isLight ? '#2563EB' : '#60A5FA',
    magenta: isLight ? '#9333EA' : '#C084FC',
    cyan: isLight ? '#0891B2' : '#22D3EE',
    white: isLight ? '#475569' : '#E2E8F0',
    brightBlack: '#64748B',
    brightRed: isLight ? '#EF4444' : '#FB7185',
    brightGreen: isLight ? '#22C55E' : '#86EFAC',
    brightYellow: isLight ? '#EAB308' : '#FDE047',
    brightBlue: isLight ? '#3B82F6' : '#93C5FD',
    brightMagenta: isLight ? '#A855F7' : '#D8B4FE',
    brightCyan: isLight ? '#06B6D4' : '#67E8F9',
    brightWhite: isLight ? '#0F172A' : '#F8FAFC',
  };
}

export function buildXtermSearchOptions(
  accent: string,
  opts: TerminalSearchOptions,
  incremental: boolean
) {
  return {
    caseSensitive: opts.caseSensitive,
    wholeWord: opts.wholeWord,
    regex: opts.regex,
    incremental,
    decorations: {
      matchOverviewRuler: hexWithAlpha(accent, 0.55),
      activeMatchColorOverviewRuler: accent,
      matchBackground: hexWithAlpha(accent, 0.25),
      activeMatchBackground: hexWithAlpha(accent, 0.55),
    },
  };
}

export function extractDroppedFilePath(
  e: Pick<DragEvent<HTMLDivElement>, 'dataTransfer'>,
  workspaceRootPath?: string | null
): string {
  let droppedPath = '';
  const mfRaw = e.dataTransfer.getData(MINDFORGE_DRAG_MIME);
  if (mfRaw) {
    try {
      const parsed = JSON.parse(mfRaw) as { path?: string; name?: string };
      const rel = parsed.path || parsed.name || '';
      if (rel) {
        droppedPath = workspaceRootPath
          ? `${workspaceRootPath.replace(/[\\/]+$/, '')}/${rel.replace(/^[\\/]+/, '')}`
          : rel;
      }
    } catch {
      // ignore malformed drag payload
    }
  }
  if (!droppedPath) {
    droppedPath = e.dataTransfer.getData('text/plain').trim();
  }
  return droppedPath;
}

export function quoteShellPath(rawPath: string, profileId = 'bash'): string {
  const isPs = profileId === 'pwsh' || profileId === 'powershell';
  const norm = isPs || profileId === 'cmd' ? rawPath.replace(/\//g, '\\') : rawPath;
  if (!/\s/.test(norm)) return norm;
  return isPs ? `'${norm.replace(/'/g, "''")}'` : `"${norm.replace(/"/g, '\\"')}"`;
}

export function useXtermThemeOptionsSync(
  termRef: MutableRefObject<Terminal | null>,
  xtermTheme: ITheme,
  cursorStyle: 'block' | 'bar' | 'underline',
  cursorBlink: boolean,
  scrollback: number
): void {
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.theme = xtermTheme;
    term.options.cursorStyle = cursorStyle;
    term.options.cursorBlink = cursorBlink;
    term.options.scrollback = clampXtermScrollback(scrollback);
    if (term.rows > 0) term.refresh(0, term.rows - 1);
  }, [termRef, xtermTheme, cursorStyle, cursorBlink, scrollback]);
}

export function useXtermSearch(
  termRef: MutableRefObject<Terminal | null>,
  searchAddonRef: MutableRefObject<SearchAddon | null>,
  accent: string,
  visible: boolean,
  searchOpenSignal: number
) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpts, setSearchOpts] = useState<TerminalSearchOptions>({
    caseSensitive: false,
    wholeWord: false,
    regex: false,
  });
  const [searchResults, setSearchResults] = useState<{ index: number; count: number }>({
    index: -1,
    count: 0,
  });

  useEffect(() => {
    if (searchOpenSignal > 0 && visible) {
      const sel = termRef.current?.getSelection().trim();
      if (sel && !sel.includes('\n')) setSearchQuery(sel);
      setSearchOpen(true);
    }
  }, [searchOpenSignal, visible, termRef]);

  const runSearch = useCallback(
    (direction: 'next' | 'prev', query: string, opts: TerminalSearchOptions, incremental = false) => {
      const addon = searchAddonRef.current;
      if (!addon) return;
      if (!query) {
        addon.clearDecorations();
        setSearchResults({ index: -1, count: 0 });
        return;
      }
      const searchOptions = buildXtermSearchOptions(accent, opts, incremental);
      if (direction === 'next') addon.findNext(query, searchOptions);
      else addon.findPrevious(query, searchOptions);
    },
    [accent, searchAddonRef]
  );

  useEffect(() => {
    if (!searchOpen) return;
    runSearch('next', searchQuery, searchOpts, true);
  }, [searchOpen, searchQuery, searchOpts, runSearch]);

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    searchAddonRef.current?.clearDecorations();
    termRef.current?.focus();
  }, [searchAddonRef, termRef]);

  return {
    searchOpen,
    setSearchOpen,
    searchQuery,
    setSearchQuery,
    searchOpts,
    setSearchOpts,
    searchResults,
    setSearchResults,
    runSearch,
    closeSearch,
  };
}
