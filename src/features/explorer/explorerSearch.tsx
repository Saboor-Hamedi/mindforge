/**
 * @file src/features/explorer/explorerSearch.tsx
 * @description Workspace-wide Search & Replace pane for ExplorerSidebar.
 * Supports Match Case (Aa), Whole Word (ab), Regex (.*), Include path scope filtering,
 * grouped collapsible file matches, and single-file or Replace All operations.
 * @calledBy src/components/ExplorerSidebar.tsx
 */
import React, { useDeferredValue, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Filter, Replace, ReplaceAll, X } from 'lucide-react';
import { FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { FileIconThemeId } from './iconThemeStore';
import { FileTypeIcon } from './FileTypeIcon';

export interface ExplorerSearchPaneProps {
  visibleFiles: FileWithPath[];
  excludePatterns: string[];
  iconTheme: FileIconThemeId;
  palette: ThemePalette;
  onSelectFile: (fileId: string, jumpOffset?: number) => void;
  onReplaceInFiles?: (updates: Array<{ fileId: string; nextContent: string; count: number }>) => void;
  onOpenExcludeSettings?: () => void;
}

interface SearchHit {
  file: FileWithPath;
  lineNumber: number;
  text: string;
  offset: number;
  matchStart: number;
  matchEnd: number;
}

export const ExplorerSearchPane: React.FC<ExplorerSearchPaneProps> = ({
  visibleFiles,
  excludePatterns,
  iconTheme,
  palette,
  onSelectFile,
  onReplaceInFiles,
  onOpenExcludeSettings,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [searchInclude, setSearchInclude] = useState('');
  const [showSearchFilter, setShowSearchFilter] = useState(false);
  const [searchCase, setSearchCase] = useState(false);
  const [searchWholeWord, setSearchWholeWord] = useState(false);
  const [searchRegex, setSearchRegex] = useState(false);
  const [collapsedSearchFiles, setCollapsedSearchFiles] = useState<Record<string, boolean>>({});

  const deferredQuery = useDeferredValue(searchQuery);
  const deferredInclude = useDeferredValue(searchInclude);

  const searchData = useMemo(() => {
    const raw = deferredQuery.trim();
    if (!raw) {
      return { hits: [] as SearchHit[], invalidRegex: false, compiledRegex: null as RegExp | null };
    }

    const escapeRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const patternBody = searchRegex ? raw : escapeRx(raw);
    const wrapped = searchWholeWord ? `\\b(?:${patternBody})\\b` : patternBody;
    let rx: RegExp;
    try {
      rx = new RegExp(wrapped, searchCase ? 'g' : 'gi');
    } catch {
      return { hits: [] as SearchHit[], invalidRegex: true, compiledRegex: null };
    }

    const includeTokens = deferredInclude
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    const matchesInclude = (filePath: string) => {
      if (includeTokens.length === 0) return true;
      const lp = filePath.toLowerCase();
      return includeTokens.some((tok) => (tok.startsWith('*.') ? lp.endsWith(tok.slice(1)) : lp.includes(tok)));
    };

    const results: SearchHit[] = [];
    for (const file of visibleFiles) {
      if (!matchesInclude(file.path)) continue;
      const lines = file.content.split('\n');
      let offset = 0;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmedStart = line.length - line.trimStart().length;
        const trimmedLine = line.trim();
        rx.lastIndex = 0;
        const m = rx.exec(trimmedLine);
        if (m && m[0].length > 0) {
          const matchIdx = m.index;
          const matchLen = m[0].length;
          results.push({
            file,
            lineNumber: i + 1,
            text: trimmedLine.slice(0, 112),
            offset: offset + trimmedStart + matchIdx,
            matchStart: matchIdx,
            matchEnd: Math.min(112, matchIdx + matchLen),
          });
          if (results.length >= 250) {
            return { hits: results, invalidRegex: false, compiledRegex: rx };
          }
        }
        offset += line.length + 1;
      }
    }
    return { hits: results, invalidRegex: false, compiledRegex: rx };
  }, [deferredQuery, searchCase, searchWholeWord, searchRegex, deferredInclude, visibleFiles]);

  const searchHits = searchData.hits;
  const searchGroups = useMemo(() => {
    const map = new Map<string, { file: FileWithPath; hits: SearchHit[] }>();
    for (const h of searchHits) {
      const g = map.get(h.file.id);
      if (g) g.hits.push(h);
      else map.set(h.file.id, { file: h.file, hits: [h] });
    }
    return Array.from(map.values());
  }, [searchHits]);

  const executeWorkspaceReplace = (targetFileIds?: Set<string>) => {
    if (!onReplaceInFiles || !searchData.compiledRegex || searchGroups.length === 0) return;
    const rx = new RegExp(searchData.compiledRegex.source, searchData.compiledRegex.flags);
    const updates: Array<{ fileId: string; nextContent: string; count: number }> = [];
    for (const group of searchGroups) {
      if (targetFileIds && !targetFileIds.has(group.file.id)) continue;
      let count = 0;
      const nextContent = group.file.content.replace(rx, () => {
        count++;
        return replaceQuery;
      });
      if (count > 0 && nextContent !== group.file.content) {
        updates.push({ fileId: group.file.id, nextContent, count });
      }
    }
    if (updates.length > 0) onReplaceInFiles(updates);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-1.5 p-2">
        {/* Search Input Row */}
        <div
          className="flex items-center gap-1 rounded-md px-2 py-1.5"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.65),
            border: `1px solid ${searchData.invalidRegex ? '#FB7185' : hexWithAlpha(palette.border, 0.45)}`,
          }}
        >
          <button
            type="button"
            onClick={() => setShowReplace((v) => !v)}
            data-tooltip={showReplace ? 'Hide replace' : 'Toggle replace'}
            className="shrink-0 cursor-pointer bg-transparent p-0.5 opacity-60 transition-opacity hover:opacity-100"
            style={{ color: showReplace ? palette.accent : palette.muted, backgroundColor: 'transparent' }}
          >
            {showReplace ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          </button>
          <input
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && searchHits[0]) {
                onSelectFile(searchHits[0].file.id, searchHits[0].offset);
              }
            }}
            placeholder="Search project..."
            className="min-w-0 flex-1 bg-transparent text-xs outline-none"
            style={{ color: palette.text }}
          />
          <button
            type="button"
            onClick={() => setSearchCase((v) => !v)}
            data-tooltip="Match case"
            className="cursor-pointer rounded px-1 py-0.5 font-mono text-[10px] font-semibold transition-colors"
            style={{
              backgroundColor: searchCase ? hexWithAlpha(palette.accent, 0.2) : 'transparent',
              color: searchCase ? palette.accent : palette.muted,
            }}
          >
            Aa
          </button>
          <button
            type="button"
            onClick={() => setSearchWholeWord((v) => !v)}
            data-tooltip="Match whole word"
            className="cursor-pointer rounded px-1 py-0.5 font-mono text-[10px] font-semibold transition-colors"
            style={{
              backgroundColor: searchWholeWord ? hexWithAlpha(palette.accent, 0.2) : 'transparent',
              color: searchWholeWord ? palette.accent : palette.muted,
            }}
          >
            ab
          </button>
          <button
            type="button"
            onClick={() => setSearchRegex((v) => !v)}
            data-tooltip="Regular expression"
            className="cursor-pointer rounded px-1 py-0.5 font-mono text-[10px] font-semibold transition-colors"
            style={{
              backgroundColor: searchRegex ? hexWithAlpha(palette.accent, 0.2) : 'transparent',
              color: searchRegex ? palette.accent : palette.muted,
            }}
          >
            .*
          </button>
        </div>

        {/* Replace Input Row */}
        {showReplace && (
          <div
            className="flex items-center gap-1 rounded-md px-2 py-1"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.52),
              border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
            }}
          >
            <Replace className="h-3 w-3 shrink-0 opacity-60" style={{ color: palette.muted }} />
            <input
              value={replaceQuery}
              onChange={(e) => setReplaceQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  executeWorkspaceReplace();
                }
              }}
              placeholder="Replace with..."
              className="min-w-0 flex-1 bg-transparent text-xs outline-none"
              style={{ color: palette.text }}
            />
            <button
              type="button"
              disabled={searchGroups.length === 0 || !onReplaceInFiles}
              onClick={() => executeWorkspaceReplace()}
              data-tooltip="Replace all in project"
              className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-opacity disabled:cursor-default disabled:opacity-35"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, 0.16),
                color: palette.accent,
              }}
            >
              <ReplaceAll className="h-3 w-3" />
              All
            </button>
          </div>
        )}

        {/* Optional Include Path / Extension Scope */}
        {showSearchFilter && (
          <div
            className="flex items-center gap-1.5 rounded-md px-2 py-1"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.45),
              border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
            }}
          >
            <Filter className="h-3 w-3 shrink-0 opacity-55" style={{ color: palette.muted }} />
            <input
              value={searchInclude}
              onChange={(e) => setSearchInclude(e.target.value)}
              placeholder="Files to include (e.g. *.py, src/)"
              className="min-w-0 flex-1 bg-transparent text-[11px] outline-none"
              style={{ color: palette.text }}
            />
            {searchInclude && (
              <button
                type="button"
                onClick={() => setSearchInclude('')}
                className="cursor-pointer opacity-60 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )}

        {/* Stats & Scope Bar */}
        <div className="flex items-center justify-between pt-0.5 text-[10.5px] tabular-nums" style={{ color: palette.muted }}>
          {searchQuery.trim() ? (
            <span style={{ color: searchData.invalidRegex ? '#FB7185' : palette.muted }}>
              {searchData.invalidRegex
                ? 'Invalid regex'
                : `${searchHits.length} hit${searchHits.length === 1 ? '' : 's'} · ${searchGroups.length} file${searchGroups.length === 1 ? '' : 's'}`}
            </span>
          ) : (
            <span>{visibleFiles.length} searchable files</span>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSearchFilter((v) => !v)}
              className="cursor-pointer transition-opacity hover:opacity-100"
              style={{ color: showSearchFilter || searchInclude ? palette.accent : palette.muted }}
            >
              Scope
            </button>
            {excludePatterns.length > 0 && onOpenExcludeSettings && (
              <button
                type="button"
                onClick={onOpenExcludeSettings}
                className="shrink-0 cursor-pointer opacity-75 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                Excludes
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Results List */}
      <div className="mf-no-scrollbar flex-1 space-y-2 overflow-y-auto px-2 pb-3 text-xs">
        {!searchQuery.trim() ? (
          <div className="px-2 py-8 text-center text-[11px] opacity-65" style={{ color: palette.muted }}>
            Search &amp; replace across code, SQL, and docs.
          </div>
        ) : searchGroups.length === 0 ? (
          <div className="px-2 py-8 text-center text-[11px] opacity-65" style={{ color: palette.muted }}>
            No matches for &ldquo;{searchQuery}&rdquo;.
          </div>
        ) : (
          searchGroups.map((group) => {
            const isCollapsed = Boolean(collapsedSearchFiles[group.file.id]);
            return (
              <div key={group.file.id} className="space-y-0.5">
                <div className="group/file flex items-center justify-between gap-2 rounded-[5px] px-1.5 py-1 transition-colors hover:bg-[var(--mf-hover)]">
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedSearchFiles((prev) => ({
                        ...prev,
                        [group.file.id]: !prev[group.file.id],
                      }))
                    }
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 bg-transparent text-left"
                    style={{ backgroundColor: 'transparent' }}
                  >
                    {isCollapsed ? (
                      <ChevronRight className="h-3 w-3 shrink-0 opacity-50" />
                    ) : (
                      <ChevronDown className="h-3 w-3 shrink-0 opacity-50" />
                    )}
                    <FileTypeIcon name={group.file.name} theme={iconTheme} mutedColor={palette.muted} />
                    <span className="truncate text-[12px] font-bold tracking-tight" style={{ color: palette.text }}>
                      {group.file.name}
                    </span>
                    {group.file.path !== group.file.name && (
                      <span
                        className="truncate text-[10.5px] font-normal opacity-55"
                        style={{ color: palette.muted }}
                      >
                        {group.file.path.slice(0, Math.max(0, group.file.path.length - group.file.name.length - 1))}
                      </span>
                    )}
                  </button>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {showReplace && onReplaceInFiles && (
                      <button
                        type="button"
                        onClick={() => executeWorkspaceReplace(new Set([group.file.id]))}
                        data-tooltip={`Replace in ${group.file.name}`}
                        className="hidden cursor-pointer rounded p-0.5 opacity-75 hover:opacity-100 group-hover/file:inline-flex"
                        style={{ color: palette.accent }}
                      >
                        <Replace className="h-3 w-3" />
                      </button>
                    )}
                    <span className="text-[10.5px] tabular-nums opacity-60" style={{ color: palette.muted }}>
                      {group.hits.length}
                    </span>
                  </div>
                </div>
                {!isCollapsed &&
                  group.hits.map((hit, idx) => (
                    <button
                      key={`${hit.file.id}_${hit.lineNumber}_${idx}`}
                      type="button"
                      onClick={() => onSelectFile(hit.file.id, hit.offset)}
                      className="flex w-full cursor-pointer items-baseline justify-between gap-2.5 rounded-[4px] py-1 pr-2 pl-5 text-left transition-colors hover:bg-[var(--mf-hover)]"
                    >
                      <span
                        className="min-w-0 flex-1 truncate font-mono text-[11px] leading-[1.45]"
                        style={{ color: hexWithAlpha(palette.text, 0.78) }}
                      >
                        {hit.text.slice(0, hit.matchStart)}
                        <mark
                          className="rounded-[2px] px-0.5 font-medium"
                          style={{
                            backgroundColor: hexWithAlpha(palette.accent, 0.16),
                            color: palette.text,
                          }}
                        >
                          {hit.text.slice(hit.matchStart, hit.matchEnd)}
                        </mark>
                        {hit.text.slice(hit.matchEnd)}
                      </span>
                      <span
                        className="shrink-0 font-mono text-[10px] tabular-nums opacity-45"
                        style={{ color: palette.muted }}
                      >
                        L{hit.lineNumber}
                      </span>
                    </button>
                  ))}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
