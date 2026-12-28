import React from 'react';
import { Columns2, ExternalLink, FilePlus2, X } from 'lucide-react';
import { FileWithPath, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { getLanguageBadge, resolveFileWikilink } from '../utils/workspace';
import { getTokenColor, tokenizeDocument } from '../utils/syntaxHighlighter';
import { MarkdownRenderer } from '../utils/markdown';

export interface ActivePopoverState {
  target: string;
  x: number;
  y: number;
  inComment: boolean;
  pinned?: boolean;
}

interface WikilinkPopoverProps {
  popover: ActivePopoverState | null;
  files: FileWithPath[];
  palette: ThemePalette;
  fontFamily: string;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onOpenTarget: (target: string) => void;
  onSplitTarget: (file: FileWithPath) => void;
  onClose: () => void;
}

export const WikilinkPopover: React.FC<WikilinkPopoverProps> = ({
  popover,
  files,
  palette,
  fontFamily,
  onMouseEnter,
  onMouseLeave,
  onOpenTarget,
  onSplitTarget,
  onClose,
}) => {
  if (!popover) return null;

  const resolved = resolveFileWikilink(popover.target, files);
  const badge = resolved ? getLanguageBadge(resolved.language) : null;

  // Keep borderless floating preview cleanly inside viewport
  const left = Math.max(16, Math.min(popover.x, window.innerWidth - 430));
  const top = popover.y + 300 > window.innerHeight ? Math.max(16, popover.y - 295) : popover.y + 10;

  return (
    <div
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className="mf-tooltip-pop fixed z-50 flex w-[410px] max-w-[92vw] flex-col overflow-hidden rounded-xl border-0 p-3.5"
      style={{
        left: `${left}px`,
        top: `${top}px`,
        backgroundColor: palette.surface,
        boxShadow: palette.isLight
          ? '0 20px 50px rgba(15, 23, 42, 0.18), 0 4px 14px rgba(15, 23, 42, 0.08)'
          : '0 22px 56px rgba(0, 0, 0, 0.58), 0 6px 18px rgba(0, 0, 0, 0.32)',
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Minimal Inline Title Row — No Bordered Header or Footer Chrome */}
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            onOpenTarget(popover.target);
            onClose();
          }}
          className="flex min-w-0 cursor-pointer items-center gap-2 text-left text-xs font-semibold transition-opacity hover:opacity-85"
          style={{ color: palette.text }}
        >
          {badge && (
            <span className="shrink-0 text-[10px] font-bold" style={{ color: badge.color }}>
              {badge.short}
            </span>
          )}
          <span className="truncate">{resolved ? resolved.path : popover.target}</span>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {resolved && (
            <button
              type="button"
              onClick={() => {
                onSplitTarget(resolved);
                onClose();
              }}
              data-tooltip="Open in Split View"
              className="cursor-pointer rounded-md p-1 opacity-70 transition-opacity hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <Columns2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onOpenTarget(popover.target);
              onClose();
            }}
            data-tooltip={resolved ? 'Open File' : 'Create File'}
            className="cursor-pointer rounded-md p-1 opacity-80 transition-opacity hover:opacity-100"
            style={{ color: palette.accent }}
          >
            {resolved ? <ExternalLink className="h-3.5 w-3.5" /> : <FilePlus2 className="h-3.5 w-3.5" />}
          </button>
          {popover.pinned && (
            <button
              type="button"
              onClick={onClose}
              data-tooltip="Close Preview"
              className="cursor-pointer rounded-md p-1 opacity-65 transition-opacity hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Borderless Scrollable Content */}
      <div className="mf-no-scrollbar max-h-64 overflow-y-auto text-xs">
        {!resolved ? (
          <p className="py-1 text-[11.5px] leading-relaxed" style={{ color: palette.muted }}>
            <strong style={{ color: palette.text }}>[[{popover.target}]]</strong> does not exist yet — click the title to create it.
          </p>
        ) : resolved.language === 'markdown' ? (
          <MarkdownRenderer
            content={resolved.content.slice(0, 1400)}
            palette={palette}
            files={files}
            onOpenWikilink={onOpenTarget}
            fontSize={12}
          />
        ) : (
          <pre className="mf-ligatures m-0 overflow-x-auto text-[11.5px] leading-relaxed">
            {tokenizeDocument(resolved.content.split('\n').slice(0, 22).join('\n'), resolved.language, true).map(
              (lineTokens, lineIdx) => (
                <div key={lineIdx} className="flex min-h-[1.45em]">
                  <span
                    className="w-7 shrink-0 pr-2 text-right tabular-nums select-none"
                    style={{ color: hexWithAlpha(palette.muted, 0.45) }}
                  >
                    {lineIdx + 1}
                  </span>
                  <span className="whitespace-pre">
                    {lineTokens.map((tok, ti) => (
                      <span
                        key={ti}
                        className={tok.kind === 'comment' ? 'italic' : undefined}
                        style={{
                          color: getTokenColor(tok.kind, palette),
                          textDecoration: tok.kind === 'comment-wikilink' ? 'underline' : undefined,
                        }}
                      >
                        {tok.value}
                      </span>
                    ))}
                  </span>
                </div>
              )
            )}
          </pre>
        )}
      </div>
    </div>
  );
};
