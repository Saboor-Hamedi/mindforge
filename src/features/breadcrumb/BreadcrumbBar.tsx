/**
 * @file src/features/breadcrumb/BreadcrumbBar.tsx
 * @description Sleek, interactive breadcrumb bar above the editor. Uses UnifiedDropdown
 * so every folder, file, and symbol dropdown matches the "All Open Tabs" switcher style.
 * Selecting a file or navigating with ArrowUp/ArrowDown/Enter keeps the dropdown open
 * so users can browse continuously until they press Esc or click outside.
 * @calledBy src/components/CodeEditor.tsx
 * @collaborators
 *  - src/features/breadcrumb/UnifiedDropdown.tsx
 *  - src/features/breadcrumb/breadcrumbTypes.ts
 *  - src/utils/workspace.ts (getLanguageBadge)
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  FileCode2,
  Folder,
  FolderOpen,
  Hash,
  Search,
  Table2,
} from 'lucide-react';
import { FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { getLanguageBadge } from '../../utils/workspace';
import {
  BreadcrumbDropdownState,
  BreadcrumbSymbolItem,
  FolderEntry,
  getSymbolGlyph,
  listDirectoryEntries,
  parentDirOf,
} from './breadcrumbTypes';
import { UnifiedDropdown } from './UnifiedDropdown';

export interface BreadcrumbBarProps {
  file: FileWithPath;
  files: FileWithPath[];
  activeBreadcrumbChain: BreadcrumbSymbolItem[];
  breadcrumbSymbols: BreadcrumbSymbolItem[];
  palette: ThemePalette;
  searchOpen: boolean;
  lineCount: number;
  virtualized: boolean;
  filePathMode?: 'on' | 'last' | 'off';
  showSymbols?: boolean;
  showIcons?: boolean;
  closeOnSelect?: boolean;
  trailingActions?: React.ReactNode;
  onToggleSearch: () => void;
  onJumpToLine: (line0Based: number) => void;
  onOpenFileById?: (fileId: string) => void;
  onOpenWikilink?: (target: string) => void;
  onFocusEditor: () => void;
}

export const BreadcrumbBar: React.FC<BreadcrumbBarProps> = ({
  file,
  files,
  activeBreadcrumbChain,
  breadcrumbSymbols,
  palette,
  searchOpen,
  lineCount,
  virtualized,
  filePathMode = 'on',
  showSymbols = true,
  showIcons = true,
  closeOnSelect = false,
  trailingActions,
  onToggleSearch,
  onJumpToLine,
  onOpenFileById,
  onOpenWikilink,
  onFocusEditor,
}) => {
  const [dropdown, setDropdown] = useState<BreadcrumbDropdownState>(null);
  const [filterQuery, setFilterQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const barRef = useRef<HTMLDivElement | null>(null);

  const pathSegments = useMemo(
    () => file.path.replace(/^\/+/, '').split('/').filter(Boolean),
    [file.path]
  );
  const fileBadge = getLanguageBadge(file.language);

  // UnifiedDropdown handles outside-click & Escape automatically via portal;
  // clear dropdown only when switching files manually outside the bar is not needed.

  const folderEntries = useMemo<FolderEntry[]>(() => {
    if (!dropdown || dropdown.kind !== 'folder') return [];
    const q = filterQuery.trim().toLowerCase();
    if (!q) return listDirectoryEntries(files, dropdown.dirPath);
    const local = listDirectoryEntries(files, dropdown.dirPath).filter((e) =>
      e.name.toLowerCase().includes(q)
    );
    const localPaths = new Set(local.map((e) => e.fullPath));
    const globalMatches: FolderEntry[] = files
      .filter((f) => {
        const norm = f.path.replace(/^\/+/, '');
        return !localPaths.has(norm) && (norm.toLowerCase().includes(q) || f.name.toLowerCase().includes(q));
      })
      .slice(0, 40)
      .map((f) => ({
        kind: 'file',
        name: f.path.replace(/^\/+/, ''),
        fullPath: f.path.replace(/^\/+/, ''),
        file: f,
      }));
    return [...local, ...globalMatches];
  }, [dropdown, files, filterQuery]);

  const filteredSymbols = useMemo(() => {
    if (!dropdown || dropdown.kind !== 'symbol') return [];
    const q = filterQuery.trim().toLowerCase();
    return q ? breadcrumbSymbols.filter((s) => s.name.toLowerCase().includes(q)) : breadcrumbSymbols;
  }, [dropdown, breadcrumbSymbols, filterQuery]);

  const activeCount = dropdown?.kind === 'folder' ? folderEntries.length : filteredSymbols.length;

  useEffect(() => {
    if (!dropdown) return;
    setHighlightIdx((prev) => Math.max(0, Math.min(prev, Math.max(0, activeCount - 1))));
  }, [activeCount, dropdown]);

  const closeDropdown = () => {
    setDropdown(null);
    setFilterQuery('');
    onFocusEditor();
  };

  const openEntry = (entry: FolderEntry) => {
    if (entry.kind === 'folder') {
      setDropdown({ kind: 'folder', dirPath: entry.fullPath, anchorIndex: dropdown?.anchorIndex ?? 0 });
      setFilterQuery('');
      setHighlightIdx(0);
      return;
    }
    if (!entry.file) return;
    if (onOpenFileById) onOpenFileById(entry.file.id);
    else if (onOpenWikilink) onOpenWikilink(entry.file.path);
    if (closeOnSelect) closeDropdown();
  };

  const activateSymbol = (sym: BreadcrumbSymbolItem) => {
    onJumpToLine(sym.line);
    if (closeOnSelect) closeDropdown();
  };

  const toggleFolder = (dirPath: string, anchorIndex: number) => {
    setFilterQuery('');
    setHighlightIdx(0);
    setDropdown((prev) =>
      prev && prev.kind === 'folder' && prev.dirPath === dirPath && prev.anchorIndex === anchorIndex
        ? null
        : { kind: 'folder', dirPath, anchorIndex }
    );
  };

  const toggleSymbols = (anchorIndex: number) => {
    setFilterQuery('');
    setHighlightIdx(0);
    setDropdown((prev) => (prev && prev.kind === 'symbol' ? null : { kind: 'symbol', anchorIndex }));
  };

  const focusKey = dropdown ? `${dropdown.kind}:${dropdown.kind === 'folder' ? dropdown.dirPath : 'sym'}` : '';

  return (
    <div
      ref={barRef}
      className="relative z-20 flex h-7 shrink-0 items-center justify-between gap-2 px-3 text-[11px] select-none"
      style={{
        backgroundColor: palette.bg,
        borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.22)}`,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Left: Clean Path & Symbol Pills */}
      <div className="mf-no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto whitespace-nowrap">
        {filePathMode !== 'off' &&
          (filePathMode === 'last' ? pathSegments.slice(-1) : pathSegments).map((seg, visIdx, arr) => {
            const origIdx = filePathMode === 'last' ? pathSegments.length - 1 : visIdx;
            const isLast = visIdx === arr.length - 1;
            const dirForSeg = isLast
              ? pathSegments.slice(0, -1).join('/')
              : pathSegments.slice(0, origIdx + 1).join('/');
            const isOpen =
              dropdown?.kind === 'folder' &&
              dropdown.anchorIndex === origIdx &&
              dropdown.dirPath === dirForSeg;
            return (
              <React.Fragment key={`${seg}_${origIdx}`}>
                {visIdx > 0 && (
                  <ChevronRight className="h-3 w-3 shrink-0 opacity-35" style={{ color: palette.muted }} />
                )}
                <button
                  type="button"
                  onClick={() => toggleFolder(dirForSeg, origIdx)}
                  data-tooltip={isLast ? 'Browse files' : `Browse ${dirForSeg || 'root'}`}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 transition-colors hover:bg-[var(--mf-hover)]"
                  style={{
                    backgroundColor: isOpen ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                    color: isOpen ? palette.accent : isLast ? palette.text : hexWithAlpha(palette.muted, 0.82),
                  }}
                >
                  {showIcons &&
                    (isLast ? (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: fileBadge.color }}
                      />
                    ) : (
                      <Folder
                        className="h-3 w-3 shrink-0 opacity-65"
                        style={{ color: isOpen ? palette.accent : palette.muted }}
                      />
                    ))}
                  <span className={isLast ? 'font-medium' : 'font-normal'}>{seg}</span>
                  {isLast && (
                    <ChevronDown
                      className="h-2.5 w-2.5 opacity-55 transition-transform"
                      style={{ transform: isOpen ? 'rotate(180deg)' : 'none' }}
                    />
                  )}
                </button>
              </React.Fragment>
            );
          })}

        {showSymbols &&
          activeBreadcrumbChain.map((sym, sIdx) => {
            const glyph = getSymbolGlyph(sym.kind);
            const showSep = filePathMode !== 'off' || sIdx > 0;
            return (
              <React.Fragment key={`${sym.line}_${sym.name}`}>
                {showSep && (
                  <ChevronRight className="h-3 w-3 shrink-0 opacity-35" style={{ color: palette.muted }} />
                )}
                <button
                  type="button"
                  onClick={() => toggleSymbols(pathSegments.length + sIdx)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10.5px] transition-colors hover:bg-[var(--mf-hover)]"
                  style={{
                    backgroundColor: dropdown?.kind === 'symbol' ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                    color: palette.accent,
                  }}
                >
                  {showIcons && (
                    <span
                      className="inline-flex h-3.5 w-3.5 items-center justify-center rounded text-[9px] font-bold"
                      style={{ backgroundColor: hexWithAlpha(glyph.color, 0.18), color: glyph.color }}
                    >
                      {glyph.glyph}
                    </span>
                  )}
                  <span>{sym.name}</span>
                </button>
              </React.Fragment>
            );
          })}

        {showSymbols && activeBreadcrumbChain.length === 0 && breadcrumbSymbols.length > 0 && (
          <>
            {filePathMode !== 'off' && (
              <ChevronRight className="h-3 w-3 shrink-0 opacity-35" style={{ color: palette.muted }} />
            )}
            <button
              type="button"
              onClick={() => toggleSymbols(pathSegments.length)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] transition-colors hover:bg-[var(--mf-hover)]"
              style={{
                backgroundColor: dropdown?.kind === 'symbol' ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                color: dropdown?.kind === 'symbol' ? palette.accent : palette.muted,
              }}
            >
              {showIcons && <Hash className="h-2.5 w-2.5 opacity-65" />}
              <span>{breadcrumbSymbols.length} symbols</span>
              <ChevronDown className="h-2.5 w-2.5 opacity-60" />
            </button>
          </>
        )}
      </div>

      {/* Right: Compact Actions + Minimal Find Trigger (single unified row, zero duplicate action bar) */}
      <div className="flex shrink-0 items-center gap-1.5 text-[10.5px] tabular-nums" style={{ color: palette.muted }}>
        {trailingActions}
        {virtualized && (
          <span className="px-1 font-mono text-[9.5px] opacity-65">
            {lineCount.toLocaleString()}L
          </span>
        )}
        <button
          type="button"
          onClick={onToggleSearch}
          data-tooltip="Find in file"
          data-shortcut-action="findInFile"
          data-shortcut="Ctrl+F"
          className="flex cursor-pointer items-center gap-1 rounded-md p-1 opacity-60 transition-opacity hover:opacity-100"
          style={{
            backgroundColor: searchOpen ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
            color: searchOpen ? palette.accent : palette.muted,
          }}
        >
          <Search className="h-3 w-3" />
        </button>
      </div>

      {/* Unified Switcher-Style Dropdown (Portaled) */}
      {dropdown && (
        <UnifiedDropdown
          anchorRef={barRef}
          palette={palette}
          query={filterQuery}
          onQueryChange={setFilterQuery}
          placeholder={dropdown.kind === 'folder' ? `Filter files in ${dropdown.dirPath || 'workspace'}...` : 'Filter symbols...'}
          itemCount={activeCount}
          highlightIdx={highlightIdx}
          onHighlightChange={setHighlightIdx}
          onActivateHighlighted={() => {
            if (dropdown.kind === 'folder') {
              const entry = folderEntries[highlightIdx];
              if (entry) openEntry(entry);
            } else {
              const sym = filteredSymbols[highlightIdx];
              if (sym) activateSymbol(sym);
            }
          }}
          onClose={closeDropdown}
          onArrowLeft={
            dropdown.kind === 'folder' && dropdown.dirPath
              ? () => {
                  setDropdown({ kind: 'folder', dirPath: parentDirOf(dropdown.dirPath), anchorIndex: dropdown.anchorIndex });
                  setHighlightIdx(0);
                }
              : undefined
          }
          onArrowRight={
            dropdown.kind === 'folder'
              ? () => {
                  const entry = folderEntries[highlightIdx];
                  if (entry?.kind === 'folder') openEntry(entry);
                }
              : undefined
          }
          headerLeft={
            dropdown.kind === 'folder' && dropdown.dirPath ? (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setDropdown({ kind: 'folder', dirPath: parentDirOf(dropdown.dirPath), anchorIndex: dropdown.anchorIndex });
                  setFilterQuery('');
                  setHighlightIdx(0);
                }}
                className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded hover:bg-[var(--mf-hover-strong)]"
                style={{ color: palette.muted }}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            ) : undefined
          }
          subHeader={
            dropdown.kind === 'folder' ? (
              <div
                className="flex items-center justify-between px-3 py-1 text-[10px]"
                style={{
                  backgroundColor: hexWithAlpha(palette.bg, 0.35),
                  color: palette.muted,
                  borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.22)}`,
                }}
              >
                <span className="flex min-w-0 items-center gap-1.5 truncate font-mono">
                  <FolderOpen className="h-3 w-3 shrink-0" style={{ color: palette.accent }} />
                  <span className="truncate">{dropdown.dirPath || '/ (root)'}</span>
                </span>
                <span className="shrink-0 tabular-nums">{folderEntries.length}</span>
              </div>
            ) : undefined
          }
          footerLeft={<span className="text-[10px]">↑↓ move · Enter open</span>}
          footerRight={
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={closeDropdown}
              className="cursor-pointer rounded px-1.5 py-0.5 text-[10px] hover:opacity-100"
              style={{ color: palette.muted }}
            >
              Esc close
            </button>
          }
          emptyLabel={dropdown.kind === 'folder' ? 'No matching files' : 'No matching symbols'}
          widthPx={310}
          align="left"
          focusKey={focusKey}
        >
          {(registerRef) =>
            dropdown.kind === 'folder'
              ? folderEntries.map((entry, idx) => {
                  const active = idx === highlightIdx;
                  const isCurrent = entry.kind === 'file' && entry.file?.id === file.id;
                  const badge = entry.file ? getLanguageBadge(entry.file.language) : null;
                  return (
                    <button
                      key={`${entry.kind}_${entry.fullPath}`}
                      ref={(node) => registerRef(idx, node)}
                      type="button"
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation();
                        openEntry(entry);
                      }}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-left text-xs transition-colors"
                      style={{
                        backgroundColor: active
                          ? hexWithAlpha(palette.accent, 0.14)
                          : isCurrent
                            ? hexWithAlpha(palette.accent, 0.08)
                            : 'transparent',
                        color: active || isCurrent ? palette.text : palette.muted,
                      }}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {entry.kind === 'folder' ? (
                          <Folder className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
                        ) : (
                          <FileCode2 className="h-3.5 w-3.5 shrink-0" style={{ color: badge?.color ?? palette.muted }} />
                        )}
                        <span className={`truncate ${isCurrent ? 'font-semibold' : ''}`}>{entry.name}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-[10px]" style={{ color: palette.muted }}>
                        {entry.kind === 'folder' ? (
                          <>
                            <span className="tabular-nums">{entry.childCount}</span>
                            <ChevronRight className="h-3 w-3 opacity-60" />
                          </>
                        ) : isCurrent ? (
                          <span
                            className="rounded px-1 py-0.5 text-[9px] font-semibold"
                            style={{ backgroundColor: hexWithAlpha(palette.accent, 0.18), color: palette.accent }}
                          >
                            OPEN
                          </span>
                        ) : active ? (
                          <CornerDownLeft className="h-3 w-3 opacity-70" />
                        ) : badge ? (
                          <span className="opacity-65">{badge.short}</span>
                        ) : null}
                      </span>
                    </button>
                  );
                })
              : filteredSymbols.map((sym, idx) => {
                  const active = idx === highlightIdx;
                  const isCurrent = activeBreadcrumbChain[activeBreadcrumbChain.length - 1]?.line === sym.line;
                  const glyph = getSymbolGlyph(sym.kind);
                  return (
                    <button
                      key={`sym_${sym.line}_${sym.name}`}
                      ref={(node) => registerRef(idx, node)}
                      type="button"
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation();
                        activateSymbol(sym);
                      }}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-left font-mono text-[11px] transition-colors"
                      style={{
                        backgroundColor: active
                          ? hexWithAlpha(palette.accent, 0.14)
                          : isCurrent
                            ? hexWithAlpha(palette.accent, 0.08)
                            : 'transparent',
                        color: active || isCurrent ? palette.accent : palette.text,
                        paddingLeft: `${12 + Math.min(24, sym.indent * 3)}px`,
                      }}
                    >
                      <span className="flex min-w-0 items-center gap-2 truncate">
                        {sym.kind === 'table' ? (
                          <Table2 className="h-3 w-3 shrink-0" style={{ color: glyph.color }} />
                        ) : (
                          <span
                            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[9.5px] font-bold"
                            style={{ backgroundColor: hexWithAlpha(glyph.color, 0.18), color: glyph.color }}
                          >
                            {glyph.glyph}
                          </span>
                        )}
                        <span className="truncate">{sym.name}</span>
                      </span>
                      <span className="shrink-0 text-[10px] tabular-nums" style={{ color: palette.muted }}>
                        :{sym.line + 1}
                      </span>
                    </button>
                  );
                })
          }
        </UnifiedDropdown>
      )}
    </div>
  );
};
