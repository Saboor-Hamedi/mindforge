/**
 * @file src/features/editor/EditorBreadcrumbBar.tsx
 * @description Interactive file path and symbol breadcrumb strip shown above the editor.
 * Clicking any folder, file, or symbol opens a filterable dropdown with full keyboard
 * navigation (ArrowUp/Down, ArrowLeft/Right, Enter, Esc) without prematurely closing.
 * @calledBy src/components/CodeEditor.tsx
 * @collaborators
 *  - src/utils/workspace.ts (getLanguageBadge)
 *  - src/data/themes.ts (hexWithAlpha)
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
  X,
} from 'lucide-react';
import { FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { getLanguageBadge } from '../../utils/workspace';

export interface BreadcrumbSymbolItem {
  name: string;
  kind: 'class' | 'fn' | 'type' | 'table' | 'heading';
  line: number; // 0-based
  indent: number;
}

interface EditorBreadcrumbBarProps {
  file: FileWithPath;
  files: FileWithPath[];
  activeBreadcrumbChain: BreadcrumbSymbolItem[];
  breadcrumbSymbols: BreadcrumbSymbolItem[];
  palette: ThemePalette;
  searchOpen: boolean;
  lineCount: number;
  virtualized: boolean;
  onToggleSearch: () => void;
  onJumpToLine: (line0Based: number) => void;
  onOpenFileById?: (fileId: string) => void;
  onOpenWikilink?: (target: string) => void;
  onFocusEditor: () => void;
}

type DropdownState =
  | { kind: 'folder'; dirPath: string; anchorIndex: number }
  | { kind: 'symbol'; anchorIndex: number }
  | null;

interface FolderEntry {
  kind: 'folder' | 'file';
  name: string;
  fullPath: string;
  file?: FileWithPath;
  childCount?: number;
}

function getSymbolGlyph(kind: BreadcrumbSymbolItem['kind']): { glyph: string; color: string } {
  switch (kind) {
    case 'class':
      return { glyph: 'C', color: '#F59E0B' };
    case 'fn':
      return { glyph: 'ƒ', color: '#60A5FA' };
    case 'table':
      return { glyph: 'T', color: '#34D399' };
    case 'heading':
      return { glyph: '#', color: '#C084FC' };
    case 'type':
    default:
      return { glyph: 'τ', color: '#2DD4BF' };
  }
}

function parentDirOf(p: string): string {
  const clean = p.replace(/^\/+|\/+$/g, '');
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(0, idx) : '';
}

function listDirectoryEntries(files: FileWithPath[], dirPath: string): FolderEntry[] {
  const prefix = dirPath ? `${dirPath}/` : '';
  const folderCounts = new Map<string, number>();
  const directFiles: FolderEntry[] = [];

  for (const f of files) {
    const norm = f.path.replace(/^\/+/, '');
    if (prefix && !norm.startsWith(prefix)) continue;
    const rest = prefix ? norm.slice(prefix.length) : norm;
    if (!rest) continue;
    const slashIdx = rest.indexOf('/');
    if (slashIdx >= 0) {
      const folderName = rest.slice(0, slashIdx);
      folderCounts.set(folderName, (folderCounts.get(folderName) ?? 0) + 1);
    } else {
      directFiles.push({
        kind: 'file',
        name: rest,
        fullPath: norm,
        file: f,
      });
    }
  }

  const folders: FolderEntry[] = Array.from(folderCounts.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, childCount]) => ({
      kind: 'folder',
      name,
      fullPath: prefix ? `${prefix}${name}` : name,
      childCount,
    }));

  directFiles.sort((a, b) => a.name.localeCompare(b.name));
  return [...folders, ...directFiles];
}

export const EditorBreadcrumbBar: React.FC<EditorBreadcrumbBarProps> = ({
  file,
  files,
  activeBreadcrumbChain,
  breadcrumbSymbols,
  palette,
  searchOpen,
  lineCount,
  virtualized,
  onToggleSearch,
  onJumpToLine,
  onOpenFileById,
  onOpenWikilink,
  onFocusEditor,
}) => {
  const [dropdown, setDropdown] = useState<DropdownState>(null);
  const [filterQuery, setFilterQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);

  const barRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const filterInputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const pathSegments = useMemo(() => file.path.replace(/^\/+/, '').split('/').filter(Boolean), [file.path]);
  const fileBadge = getLanguageBadge(file.language);

  // Close dropdown on file change
  useEffect(() => {
    setDropdown(null);
    setFilterQuery('');
    setHighlightIdx(0);
  }, [file.id]);

  // Outside click closes dropdown
  useEffect(() => {
    if (!dropdown) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        barRef.current &&
        !barRef.current.contains(target)
      ) {
        setDropdown(null);
        setFilterQuery('');
      }
    };
    window.addEventListener('mousedown', onDown, true);
    return () => window.removeEventListener('mousedown', onDown, true);
  }, [dropdown]);

  // Focus filter input when dropdown opens
  useEffect(() => {
    if (dropdown) {
      window.requestAnimationFrame(() => filterInputRef.current?.focus({ preventScroll: true }));
    }
  }, [dropdown?.kind, dropdown?.kind === 'folder' ? dropdown.dirPath : '']);

  // Compute visible folder entries (when searching, show matching files across whole workspace!)
  const folderEntries = useMemo<FolderEntry[]>(() => {
    if (!dropdown || dropdown.kind !== 'folder') return [];
    const q = filterQuery.trim().toLowerCase();
    if (!q) {
      return listDirectoryEntries(files, dropdown.dirPath);
    }
    const local = listDirectoryEntries(files, dropdown.dirPath).filter((e) =>
      e.name.toLowerCase().includes(q)
    );
    const localPaths = new Set(local.map((e) => e.fullPath));
    const globalMatches: FolderEntry[] = files
      .filter((f) => {
        const norm = f.path.replace(/^\/+/, '');
        if (localPaths.has(norm)) return false;
        return norm.toLowerCase().includes(q) || f.name.toLowerCase().includes(q);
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
    if (!q) return breadcrumbSymbols;
    return breadcrumbSymbols.filter((s) => s.name.toLowerCase().includes(q));
  }, [dropdown, breadcrumbSymbols, filterQuery]);

  const activeListLen = dropdown?.kind === 'folder' ? folderEntries.length : filteredSymbols.length;

  // Keep highlight index valid and scroll active row into view
  useEffect(() => {
    if (!dropdown) return;
    if (dropdown.kind === 'folder') {
      const activePos = folderEntries.findIndex((e) => e.kind === 'file' && e.file?.id === file.id);
      setHighlightIdx(activePos >= 0 ? activePos : 0);
    } else {
      const lastActiveLine = activeBreadcrumbChain[activeBreadcrumbChain.length - 1]?.line;
      const activePos = filteredSymbols.findIndex((s) => s.line === lastActiveLine);
      setHighlightIdx(activePos >= 0 ? activePos : 0);
    }
  }, [dropdown?.kind, dropdown?.kind === 'folder' ? dropdown.dirPath : '', filterQuery]);

  useEffect(() => {
    if (!dropdown) return;
    const el = itemRefs.current[highlightIdx];
    if (el) el.scrollIntoView({ block: 'nearest' });
  }, [highlightIdx, dropdown]);

  const navigateToFile = (targetFile: FileWithPath) => {
    if (onOpenFileById) {
      onOpenFileById(targetFile.id);
    } else if (onOpenWikilink) {
      onOpenWikilink(targetFile.path);
    }
    setDropdown(null);
    setFilterQuery('');
  };

  const handleActivateEntry = (entry: FolderEntry) => {
    if (entry.kind === 'folder') {
      setDropdown({ kind: 'folder', dirPath: entry.fullPath, anchorIndex: 0 });
      setFilterQuery('');
      setHighlightIdx(0);
      return;
    }
    if (entry.file) {
      navigateToFile(entry.file);
    }
  };

  const handleActivateSymbol = (sym: BreadcrumbSymbolItem) => {
    onJumpToLine(sym.line);
    setDropdown(null);
    setFilterQuery('');
    onFocusEditor();
  };

  const handleMenuKeyDown = (e: React.KeyboardEvent) => {
    if (!dropdown) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setDropdown(null);
      setFilterQuery('');
      onFocusEditor();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      if (activeListLen === 0) return;
      setHighlightIdx((i) => (i + 1) % activeListLen);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      if (activeListLen === 0) return;
      setHighlightIdx((i) => (i - 1 + activeListLen) % activeListLen);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (dropdown.kind === 'folder') {
        const entry = folderEntries[highlightIdx];
        if (entry) handleActivateEntry(entry);
      } else {
        const sym = filteredSymbols[highlightIdx];
        if (sym) handleActivateSymbol(sym);
      }
      return;
    }
    if (dropdown.kind === 'folder' && e.key === 'ArrowRight' && !filterQuery) {
      const entry = folderEntries[highlightIdx];
      if (entry?.kind === 'folder') {
        e.preventDefault();
        e.stopPropagation();
        handleActivateEntry(entry);
      }
      return;
    }
    if (dropdown.kind === 'folder' && e.key === 'ArrowLeft' && !filterQuery && dropdown.dirPath) {
      e.preventDefault();
      e.stopPropagation();
      setDropdown({ kind: 'folder', dirPath: parentDirOf(dropdown.dirPath), anchorIndex: 0 });
      setHighlightIdx(0);
    }
  };

  const toggleFolderDropdown = (dirPath: string, anchorIndex: number) => {
    setFilterQuery('');
    setDropdown((prev) =>
      prev && prev.kind === 'folder' && prev.dirPath === dirPath && prev.anchorIndex === anchorIndex
        ? null
        : { kind: 'folder', dirPath, anchorIndex }
    );
  };

  const toggleSymbolDropdown = (anchorIndex: number) => {
    setFilterQuery('');
    setDropdown((prev) => (prev && prev.kind === 'symbol' ? null : { kind: 'symbol', anchorIndex }));
  };

  return (
    <div
      ref={barRef}
      className="relative z-20 flex h-8 shrink-0 items-center justify-between gap-2 px-3 text-[11px] select-none"
      style={{
        backgroundColor: palette.bg,
        borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Left: Sleek Interactive Breadcrumb Trail */}
      <div className="mf-no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto whitespace-nowrap">
        {pathSegments.map((seg, idx) => {
          const isLast = idx === pathSegments.length - 1;
          const dirForSeg = isLast
            ? pathSegments.slice(0, -1).join('/')
            : pathSegments.slice(0, idx + 1).join('/');
          const isOpen =
            dropdown?.kind === 'folder' &&
            dropdown.anchorIndex === idx &&
            dropdown.dirPath === dirForSeg;

          return (
            <React.Fragment key={`${seg}_${idx}`}>
              {idx > 0 && (
                <ChevronRight
                  className="h-3 w-3 shrink-0 opacity-35"
                  style={{ color: palette.muted }}
                />
              )}
              <button
                type="button"
                onClick={() => toggleFolderDropdown(dirForSeg, idx)}
                data-tooltip={isLast ? 'Browse sibling & workspace files' : `Browse ${dirForSeg || 'root'}`}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 transition-colors"
                style={{
                  backgroundColor: isOpen
                    ? hexWithAlpha(palette.accent, 0.16)
                    : isLast
                      ? hexWithAlpha(palette.surface, 0.55)
                      : 'transparent',
                  color: isOpen ? palette.accent : isLast ? palette.text : hexWithAlpha(palette.muted, 0.85),
                  border: isOpen
                    ? `1px solid ${hexWithAlpha(palette.accent, 0.35)}`
                    : isLast
                      ? `1px solid ${hexWithAlpha(palette.border, 0.32)}`
                      : '1px solid transparent',
                }}
              >
                {isLast ? (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: fileBadge.color }}
                  />
                ) : (
                  <Folder
                    className="h-3 w-3 shrink-0 opacity-65"
                    style={{ color: isOpen ? palette.accent : palette.muted }}
                  />
                )}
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

        {/* Active Symbol Chain */}
        {activeBreadcrumbChain.map((sym, sIdx) => {
          const glyph = getSymbolGlyph(sym.kind);
          const isOpen = dropdown?.kind === 'symbol';
          return (
            <React.Fragment key={`${sym.line}_${sym.name}`}>
              <ChevronRight className="h-3 w-3 shrink-0 opacity-35" style={{ color: palette.muted }} />
              <button
                type="button"
                onClick={() => toggleSymbolDropdown(pathSegments.length + sIdx)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10.5px] transition-colors hover:bg-white/5"
                style={{
                  backgroundColor: isOpen ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                  color: palette.accent,
                }}
              >
                <span
                  className="inline-flex h-3.5 w-3.5 items-center justify-center rounded text-[9px] font-bold"
                  style={{
                    backgroundColor: hexWithAlpha(glyph.color, 0.18),
                    color: glyph.color,
                  }}
                >
                  {glyph.glyph}
                </span>
                <span>{sym.name}</span>
              </button>
            </React.Fragment>
          );
        })}

        {activeBreadcrumbChain.length === 0 && breadcrumbSymbols.length > 0 && (
          <>
            <ChevronRight className="h-3 w-3 shrink-0 opacity-35" style={{ color: palette.muted }} />
            <button
              type="button"
              onClick={() => toggleSymbolDropdown(pathSegments.length)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] transition-colors hover:bg-white/5"
              style={{
                backgroundColor:
                  dropdown?.kind === 'symbol' ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                color: dropdown?.kind === 'symbol' ? palette.accent : palette.muted,
              }}
            >
              <Hash className="h-2.5 w-2.5 opacity-65" />
              <span>{breadcrumbSymbols.length} symbols</span>
              <ChevronDown className="h-2.5 w-2.5 opacity-60" />
            </button>
          </>
        )}
      </div>

      {/* Right: Clean Metadata & Search Button */}
      <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
        {virtualized && (
          <span
            className="rounded px-1.5 py-0.5 text-[9.5px]"
            style={{ backgroundColor: hexWithAlpha(palette.surface, 0.5) }}
            title="Virtualized viewport active for high-FPS scrolling"
          >
            {lineCount.toLocaleString()}L
          </span>
        )}
        <span
          className="hidden rounded px-1.5 py-0.5 text-[9.5px] font-medium sm:inline"
          style={{
            backgroundColor: hexWithAlpha(fileBadge.color, 0.12),
            color: fileBadge.color,
          }}
        >
          {fileBadge.short}
        </span>
        <button
          type="button"
          onClick={onToggleSearch}
          data-tooltip="Find in file"
          data-shortcut="Ctrl+F"
          className="flex cursor-pointer items-center gap-1 rounded-md p-1 opacity-70 transition-opacity hover:opacity-100"
          style={{
            backgroundColor: searchOpen ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
            color: searchOpen ? palette.accent : palette.muted,
          }}
        >
          <Search className="h-3 w-3" />
        </button>
      </div>

      {/* Floating Keyboard-Navigable Dropdown */}
      {dropdown && (
        <div
          ref={menuRef}
          onKeyDown={handleMenuKeyDown}
          onMouseDown={(e) => e.stopPropagation()}
          className="mf-tooltip-pop absolute top-full left-3 z-50 mt-1 flex w-80 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl shadow-2xl backdrop-blur-xl"
          style={{
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.98),
            border: `1px solid ${hexWithAlpha(palette.border, 0.65)}`,
          }}
        >
          {/* Header + Filter Input */}
          <div
            className="flex items-center gap-2 px-3 py-2"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.35)}` }}
          >
            {dropdown.kind === 'folder' && dropdown.dirPath && (
              <button
                type="button"
                onClick={() => {
                  setDropdown({
                    kind: 'folder',
                    dirPath: parentDirOf(dropdown.dirPath),
                    anchorIndex: dropdown.anchorIndex,
                  });
                  setFilterQuery('');
                  setHighlightIdx(0);
                }}
                data-tooltip="Go to parent folder (Left arrow)"
                className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded hover:bg-white/10"
                style={{ color: palette.muted }}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            )}
            <Search className="h-3.5 w-3.5 shrink-0 opacity-55" style={{ color: palette.muted }} />
            <input
              ref={filterInputRef}
              value={filterQuery}
              onChange={(e) => {
                setFilterQuery(e.target.value);
                setHighlightIdx(0);
              }}
              placeholder={
                dropdown.kind === 'folder'
                  ? `Search in ${dropdown.dirPath || 'workspace'}…`
                  : 'Filter symbols…'
              }
              className="w-full bg-transparent text-[11.5px] outline-none"
              style={{ color: palette.text }}
            />
            {filterQuery && (
              <button
                type="button"
                onClick={() => {
                  setFilterQuery('');
                  setHighlightIdx(0);
                  filterInputRef.current?.focus();
                }}
                className="cursor-pointer opacity-60 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Current folder context pill */}
          {dropdown.kind === 'folder' && (
            <div
              className="flex items-center justify-between px-3 py-1 text-[10px]"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, 0.38),
                color: palette.muted,
                borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.22)}`,
              }}
            >
              <span className="flex min-w-0 items-center gap-1.5 truncate font-mono">
                <FolderOpen className="h-3 w-3 shrink-0" style={{ color: palette.accent }} />
                <span className="truncate">{dropdown.dirPath || '/ (root)'}</span>
              </span>
              <span className="shrink-0 tabular-nums">{folderEntries.length} items</span>
            </div>
          )}

          {/* Items List */}
          <div className="mf-no-scrollbar max-h-72 overflow-y-auto py-1">
            {dropdown.kind === 'folder' ? (
              folderEntries.length === 0 ? (
                <div className="px-3 py-6 text-center text-[11px]" style={{ color: palette.muted }}>
                  No matching files or folders
                </div>
              ) : (
                folderEntries.map((entry, idx) => {
                  const isHighlighted = idx === highlightIdx;
                  const isCurrent = entry.kind === 'file' && entry.file?.id === file.id;
                  const badge = entry.file ? getLanguageBadge(entry.file.language) : null;

                  return (
                    <button
                      key={`${entry.kind}_${entry.fullPath}`}
                      ref={(node) => {
                        itemRefs.current[idx] = node;
                      }}
                      type="button"
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleActivateEntry(entry);
                      }}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-left text-[11.5px] transition-colors"
                      style={{
                        backgroundColor: isHighlighted
                          ? hexWithAlpha(palette.accent, 0.16)
                          : isCurrent
                            ? hexWithAlpha(palette.surface, 0.5)
                            : 'transparent',
                        color: isHighlighted || isCurrent ? palette.text : hexWithAlpha(palette.text, 0.84),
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
                      <span className="flex shrink-0 items-center gap-1.5 text-[10px]" style={{ color: palette.muted }}>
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
                        ) : isHighlighted ? (
                          <CornerDownLeft className="h-3 w-3 opacity-70" />
                        ) : badge ? (
                          <span className="opacity-65">{badge.short}</span>
                        ) : null}
                      </span>
                    </button>
                  );
                })
              )
            ) : filteredSymbols.length === 0 ? (
              <div className="px-3 py-6 text-center text-[11px]" style={{ color: palette.muted }}>
                No matching symbols
              </div>
            ) : (
              filteredSymbols.map((sym, idx) => {
                const isHighlighted = idx === highlightIdx;
                const isCurrent = activeBreadcrumbChain[activeBreadcrumbChain.length - 1]?.line === sym.line;
                const glyph = getSymbolGlyph(sym.kind);
                return (
                  <button
                    key={`drop_${sym.line}_${sym.name}`}
                    ref={(node) => {
                      itemRefs.current[idx] = node;
                    }}
                    type="button"
                    onMouseEnter={() => setHighlightIdx(idx)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleActivateSymbol(sym);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-left font-mono text-[11px] transition-colors"
                    style={{
                      color: isHighlighted || isCurrent ? palette.accent : palette.text,
                      backgroundColor: isHighlighted
                        ? hexWithAlpha(palette.accent, 0.16)
                        : isCurrent
                          ? hexWithAlpha(palette.accent, 0.08)
                          : 'transparent',
                      paddingLeft: `${12 + Math.min(24, sym.indent * 3)}px`,
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-2 truncate">
                      {sym.kind === 'table' ? (
                        <Table2 className="h-3 w-3 shrink-0" style={{ color: glyph.color }} />
                      ) : (
                        <span
                          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[9.5px] font-bold"
                          style={{
                            backgroundColor: hexWithAlpha(glyph.color, 0.18),
                            color: glyph.color,
                          }}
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
            )}
          </div>

          {/* Keyboard Navigation Hint Footer */}
          <div
            className="flex items-center justify-between px-3 py-1.5 text-[9.5px]"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.48),
              borderTop: `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
              color: hexWithAlpha(palette.muted, 0.8),
            }}
          >
            <span>↑↓ navigate · Enter open</span>
            {dropdown.kind === 'folder' ? <span>←→ folder · Esc close</span> : <span>Esc close</span>}
          </div>
        </div>
      )}
    </div>
  );
};
