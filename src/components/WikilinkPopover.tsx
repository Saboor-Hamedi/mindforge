import React from 'react';
import { Columns2, ExternalLink, FilePlus2, Link2, X } from 'lucide-react';
import { FileWithPath, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { findWorkspaceBacklinks, getLanguageBadge, resolveFileWikilink } from '../utils/workspace';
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
  const backlinks = resolved ? findWorkspaceBacklinks(resolved, files, true) : [];
  const badge = resolved ? getLanguageBadge(resolved.language) : null;
  const lineCount = resolved ? resolved.content.split('\n').length : 0;

  // Keep popover cleanly inside viewport
  const left = Math.max(16, Math.min(popover.x, window.innerWidth - 460));
  const top = popover.y + 320 > window.innerHeight ? Math.max(16, popover.y - 315) : popover.y + 10;

  return (
    <div
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className="fixed z-50 flex w-[430px] max-w-[92vw] flex-col overflow-hidden rounded-xl shadow-2xl"
      style={{
        left: `${left}px`,
        top: `${top}px`,
        backgroundColor: palette.sidebarBg,
        border: `1px solid ${hexWithAlpha(palette.accent, 0.55)}`,
        fontFamily: `"${fontFamily}", monospace`,
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between gap-2 px-3.5 py-2.5"
        style={{
          backgroundColor: palette.surface,
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
        }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: palette.text }}>
            <Link2 className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
            <span className="truncate">{resolved ? resolved.path : popover.target}</span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] tabular-nums" style={{ color: palette.muted }}>
            <span>{popover.inComment ? 'Comment Wikilink' : 'Wikilink'}</span>
            {resolved && badge ? (
              <>
                <span aria-hidden="true">·</span>
                <span style={{ color: badge.color }}>{badge.short}</span>
                <span aria-hidden="true">·</span>
                <span>{lineCount} lines</span>
                <span aria-hidden="true">·</span>
                <span>{backlinks.length} backlinks</span>
              </>
            ) : (
              <>
                <span aria-hidden="true">·</span>
                <span>Unresolved file</span>
              </>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer rounded p-1 opacity-70 hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Preview Body */}
      <div className="max-h-60 overflow-y-auto px-3.5 py-3 text-xs">
        {!resolved ? (
          <div className="space-y-2 py-2" style={{ color: palette.muted }}>
            <p className="leading-relaxed">
              No file matches <strong style={{ color: palette.text }}>[[{popover.target}]]</strong> yet. Click below to
              create it immediately in your workspace.
            </p>
          </div>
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
                    style={{ color: hexWithAlpha(palette.muted, 0.5) }}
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

      {/* Footer Actions */}
      <div
        className="flex items-center justify-between gap-2 px-3.5 py-2 text-[11px]"
        style={{
          backgroundColor: palette.surface,
          borderTop: `1px solid ${hexWithAlpha(palette.border, 0.75)}`,
        }}
      >
        <span style={{ color: palette.muted }}>
          {resolved ? 'Ctrl+Click or press gd to jump' : 'Will create file automatically'}
        </span>
        <div className="flex items-center gap-2">
          {resolved && (
            <button
              type="button"
              onClick={() => {
                onSplitTarget(resolved);
                onClose();
              }}
              className="flex cursor-pointer items-center gap-1 rounded px-2 py-1 whitespace-nowrap transition-opacity hover:opacity-90"
              style={{
                backgroundColor: palette.bg,
                border: `1px solid ${palette.border}`,
                color: palette.text,
              }}
            >
              <Columns2 className="h-3 w-3" />
              Split
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onOpenTarget(popover.target);
              onClose();
            }}
            className="flex cursor-pointer items-center gap-1 rounded px-2.5 py-1 font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
            style={{ backgroundColor: palette.accent, color: palette.bg }}
          >
            {resolved ? <ExternalLink className="h-3 w-3" /> : <FilePlus2 className="h-3 w-3" />}
            {resolved ? 'Open File' : 'Create File'}
          </button>
        </div>
      </div>
    </div>
  );
};
