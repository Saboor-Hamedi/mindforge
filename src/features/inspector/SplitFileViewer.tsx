/**
 * @file src/features/inspector/SplitFileViewer.tsx
 * @description Read-only split file preview rendered inside the right companion drawer
 * when triggered from a comment `[[wikilink]]` popover.
 * @calledBy src/components/RightInspector.tsx
 */
import React, { useMemo } from 'react';
import { X } from 'lucide-react';
import { FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { MarkdownRenderer } from '../../utils/markdown';
import { getLanguageBadge } from '../../utils/workspace';
import { getTokenColor, tokenizeDocument } from '../../utils/syntaxHighlighter';

interface SplitFileViewerProps {
  splitFile: FileWithPath;
  accessibleFiles: FileWithPath[];
  palette: ThemePalette;
  fontFamily: string;
  fontSize: number;
  onOpenFileById: (id: string, jumpOffset?: number) => void;
  onOpenWikilink: (target: string) => void;
  onClearSplit: () => void;
}

export const SplitFileViewer: React.FC<SplitFileViewerProps> = React.memo(({
  splitFile,
  accessibleFiles,
  palette,
  fontFamily,
  fontSize,
  onOpenFileById,
  onOpenWikilink,
  onClearSplit,
}) => {
  const badge = getLanguageBadge(splitFile.language);

  // Memoize syntax tokenization so opening/closing overlays never re-tokenizes unchanged split code.
  const tokenizedLines = useMemo(() => {
    if (splitFile.language === 'markdown') return null;
    return tokenizeDocument(splitFile.content, splitFile.language, true);
  }, [splitFile.content, splitFile.language]);

  return (
    <aside
      className="flex h-full w-full min-w-0 flex-col"
      style={{
        backgroundColor: palette.sidebarBg,
        borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.85)}`,
        fontFamily: `"${fontFamily}", monospace`,
      }}
    >
      <div
        className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs"
        style={{
          backgroundColor: palette.surface,
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.75)}`,
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-bold" style={{ color: badge.color }}>
            {badge.short}
          </span>
          <span className="truncate font-semibold" style={{ color: palette.text }}>
            {splitFile.path}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenFileById(splitFile.id)}
            className="cursor-pointer rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-opacity hover:opacity-90"
            style={{ backgroundColor: hexWithAlpha(palette.accent, 0.16), color: palette.accent }}
          >
            Open in Editor
          </button>
          <button
            type="button"
            onClick={onClearSplit}
            data-tooltip="Close Split View"
            className="cursor-pointer rounded p-1 transition-opacity hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4">
        {splitFile.language === 'markdown' ? (
          <MarkdownRenderer
            content={splitFile.content}
            palette={palette}
            files={accessibleFiles}
            onOpenWikilink={onOpenWikilink}
            fontSize={Math.max(13, fontSize - 1)}
          />
        ) : (
          <pre className="mf-ligatures m-0 overflow-x-auto text-xs leading-relaxed">
            {(tokenizedLines ?? []).map((lineTokens, li) => (
              <div key={li} className="flex min-h-[1.55em]">
                <span
                  className="w-8 shrink-0 pr-2 text-right tabular-nums select-none"
                  style={{ color: hexWithAlpha(palette.muted, 0.5) }}
                >
                  {li + 1}
                </span>
                <span>
                  {lineTokens.map((tok, ti) =>
                    tok.kind === 'comment-wikilink' && tok.wikiTarget ? (
                      <button
                        key={ti}
                        type="button"
                        onClick={() => onOpenWikilink(tok.wikiTarget!)}
                        className="inline cursor-pointer underline"
                        style={{ color: palette.accent }}
                      >
                        {tok.value}
                      </button>
                    ) : (
                      <span
                        key={ti}
                        className={tok.kind === 'comment' ? 'italic' : undefined}
                        style={{ color: getTokenColor(tok.kind, palette) }}
                      >
                        {tok.value}
                      </span>
                    )
                  )}
                </span>
              </div>
            ))}
          </pre>
        )}
      </div>
    </aside>
  );
});
SplitFileViewer.displayName = 'SplitFileViewer';
