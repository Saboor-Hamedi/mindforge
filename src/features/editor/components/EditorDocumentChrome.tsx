/**
 * EditorDocumentChrome.tsx
 * -----------------------------------------------------------------------------
 * Top chrome & sticky scope headers for CodeEditor:
 * - `EditorTopBar`: BreadcrumbBar + EditorActionBar (diagnostic badge + format/run/debug/history) + InputSearch
 * - `EditorMetadataAndStickyHeader`: Subtle file provenance stamp + VS Code-style Sticky Scroll scopes
 */

import React from 'react';
import { AlertCircle, AlertTriangle, Info } from 'lucide-react';
import { AppSettings, FileWithPath, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import { BreadcrumbBar } from '../../breadcrumb';
import { EditorActionBar } from '../../editorActions';
import { InputSearch } from '../../inputSearch';
import { BreadcrumbSymbol } from '../cm6/editorHelpers';
import { StickyScope } from '../cm6/stickyScrollExtension';

interface EditorTopBarProps {
  file: FileWithPath;
  files: FileWithPath[];
  settings: AppSettings;
  palette: ThemePalette;
  activeBreadcrumbChain: BreadcrumbSymbol[];
  breadcrumbSymbols: BreadcrumbSymbol[];
  lineCount: number;
  searchOpen: boolean;
  searchInput: string;
  replaceOpen: boolean;
  replaceInput: string;
  searchCaseSensitive: boolean;
  searchWholeWord: boolean;
  searchRegex: boolean;
  searchFocusSignal: number;
  matchStats: { count: number; active: number; error: string | null };
  canFormat: boolean;
  canShowHistory: boolean;
  historyOpen: boolean;
  canDebug: boolean;
  isDebugging: boolean;
  canRun: boolean;
  isSqlFile: boolean;
  isPythonFile: boolean;
  isHtmlFile: boolean;
  dynamicActions: Parameters<typeof EditorActionBar>[0]['dynamicActions'];
  onDynamicAction: Parameters<typeof EditorActionBar>[0]['onDynamicAction'];
  errorCount: number;
  warnCount: number;
  infoCount: number;
  firstDiagnostic?: { line: number; message: string };
  onToggleSearch: () => void;
  onJumpToLine: (line0Based: number) => void;
  onOpenFileById?: (fileId: string) => void;
  onOpenWikilink: (target: string) => void;
  onFocusEditor: () => void;
  onFormatDocument: () => void;
  onToggleHistory: () => void;
  onDebug?: () => void;
  onRun?: () => void;
  onSearchChange: (v: string) => void;
  onToggleReplace: () => void;
  onReplaceChange: (v: string) => void;
  onToggleCase: () => void;
  onToggleWholeWord: () => void;
  onToggleRegex: () => void;
  onJumpMatch: (dir: 1 | -1) => void;
  onReplaceCurrent: () => void;
  onReplaceAll: () => void;
  onCloseSearch: () => void;
}

export const EditorTopBar: React.FC<EditorTopBarProps> = React.memo((p) => {
  const showBreadcrumbs = p.settings.showBreadcrumbs !== false;
  return (
    <>
      {showBreadcrumbs && (
        <BreadcrumbBar
          file={p.file}
          files={p.files}
          activeBreadcrumbChain={p.activeBreadcrumbChain}
          breadcrumbSymbols={p.breadcrumbSymbols}
          palette={p.palette}
          searchOpen={p.searchOpen}
          lineCount={p.lineCount}
          virtualized={true}
          filePathMode={p.settings.breadcrumbsFilePath ?? 'on'}
          showSymbols={p.settings.breadcrumbsShowSymbols !== false}
          showIcons={p.settings.breadcrumbsShowIcons !== false}
          closeOnSelect={Boolean(p.settings.breadcrumbsCloseOnSelect)}
          onToggleSearch={p.onToggleSearch}
          onJumpToLine={p.onJumpToLine}
          onOpenFileById={p.onOpenFileById}
          onOpenWikilink={p.onOpenWikilink}
          onFocusEditor={p.onFocusEditor}
          trailingActions={
            <EditorActionBar
              palette={p.palette}
              canFormat={p.canFormat}
              onFormat={p.onFormatDocument}
              canShowHistory={p.canShowHistory}
              historyOpen={p.historyOpen}
              onToggleHistory={p.onToggleHistory}
              canDebug={p.canDebug}
              isDebugging={p.isDebugging}
              onDebug={p.onDebug}
              canRun={p.canRun}
              isSqlFile={p.isSqlFile}
              isPythonFile={p.isPythonFile}
              isHtmlFile={p.isHtmlFile}
              onRun={p.onRun}
              dynamicActions={p.dynamicActions}
              onDynamicAction={p.onDynamicAction}
              leading={
                (p.errorCount > 0 || p.warnCount > 0 || p.infoCount > 0) ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (p.firstDiagnostic) p.onJumpToLine(p.firstDiagnostic.line - 1);
                    }}
                    data-tooltip={p.firstDiagnostic?.message || 'Jump to first diagnostic'}
                    className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-1.5 py-0.5 whitespace-nowrap hover:bg-[var(--mf-hover)]"
                  >
                    {p.errorCount > 0 && (
                      <span className="flex items-center gap-0.5 text-rose-400 tabular-nums">
                        <AlertCircle className="h-3 w-3" />
                        {p.errorCount}
                      </span>
                    )}
                    {p.warnCount > 0 && (
                      <span className="flex items-center gap-0.5 text-amber-400 tabular-nums">
                        <AlertTriangle className="h-3 w-3" />
                        {p.warnCount}
                      </span>
                    )}
                    {p.infoCount > 0 && (
                      <span className="flex items-center gap-0.5 text-sky-400 tabular-nums">
                        <Info className="h-3 w-3" />
                        {p.infoCount}
                      </span>
                    )}
                  </button>
                ) : null
              }
            />
          }
        />
      )}

      {p.searchOpen && (
        <InputSearch
          palette={p.palette}
          keybindings={p.settings.keybindings}
          searchInput={p.searchInput}
          onSearchChange={p.onSearchChange}
          replaceOpen={p.replaceOpen}
          onToggleReplace={p.onToggleReplace}
          replaceInput={p.replaceInput}
          onReplaceChange={p.onReplaceChange}
          caseSensitive={p.searchCaseSensitive}
          onToggleCase={p.onToggleCase}
          wholeWord={p.searchWholeWord}
          onToggleWholeWord={p.onToggleWholeWord}
          regex={p.searchRegex}
          onToggleRegex={p.onToggleRegex}
          matchCount={p.matchStats.count}
          activeMatchIdx={p.matchStats.active > 0 ? p.matchStats.active - 1 : 0}
          regexError={p.matchStats.error}
          focusSignal={p.searchFocusSignal}
          onJumpMatch={p.onJumpMatch}
          onReplaceCurrent={p.onReplaceCurrent}
          onReplaceAll={p.onReplaceAll}
          onClose={p.onCloseSearch}
        />
      )}
    </>
  );
});

interface EditorMetadataAndStickyHeaderProps {
  file: FileWithPath;
  palette: ThemePalette;
  ghAuthor: string | null;
  createdLabel: string | null;
  pushedRemote: string | null;
  stickyScopes: StickyScope[];
  onStatusToast: (msg: string) => void;
  onJumpToLine: (line0Based: number) => void;
}

export const EditorMetadataAndStickyHeader: React.FC<EditorMetadataAndStickyHeaderProps> = React.memo(({
  file,
  palette,
  ghAuthor,
  createdLabel,
  pushedRemote,
  stickyScopes,
  onStatusToast,
  onJumpToLine,
}) => {
  return (
    <>
      {createdLabel && (
        <button
          type="button"
          onClick={() =>
            onStatusToast(
              `${file.path} · Created ${new Date(file.createdAt).toLocaleString()} by ${ghAuthor ? `@${ghAuthor}` : 'Local'}${pushedRemote ? ` · ${pushedRemote}` : ''}`
            )
          }
          className="flex shrink-0 cursor-pointer items-center gap-1.5 bg-transparent px-4 pt-1 pb-0 text-left font-mono text-[10px] leading-[14px] transition-opacity select-none hover:opacity-75"
          style={{
            color: hexWithAlpha(palette.muted, palette.isLight ? 0.55 : 0.42),
            backgroundColor: 'transparent',
          }}
          title="File creation metadata (preserved across edits)"
        >
          <span>{ghAuthor ? `@${ghAuthor}` : 'Local'}</span>
          <span aria-hidden="true">·</span>
          <span>created {createdLabel}</span>
          {pushedRemote && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate">{pushedRemote}</span>
            </>
          )}
        </button>
      )}
      {stickyScopes.length > 0 && (
        <div
          data-sticky-scroll="true"
          className="z-10 shrink-0 select-none"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, palette.isLight ? 0.94 : 0.92),
            backdropFilter: 'blur(8px)',
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.2)}`,
          }}
        >
          {stickyScopes.map((scope) => (
            <button
              key={scope.line}
              type="button"
              onClick={() => onJumpToLine(scope.line - 1)}
              className="flex w-full cursor-pointer items-center gap-2 bg-transparent px-4 py-[1.5px] text-left font-mono text-[11px] leading-[16px] transition-colors hover:bg-[var(--mf-hover)]"
              style={{ color: hexWithAlpha(palette.text, 0.72) }}
              title={`Jump to line ${scope.line}`}
            >
              <span
                className="w-6 shrink-0 text-right text-[10px] tabular-nums opacity-45"
                style={{ color: palette.muted }}
              >
                {scope.line}
              </span>
              <span className="truncate">{scope.text}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
});
