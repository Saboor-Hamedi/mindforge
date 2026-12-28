/**
 * @file src/features/inspector/InspectorLinksAndOutline.tsx
 * @description Memoized Links (incoming backlinks + outgoing wikilinks) and Outline
 * (symbols & structure) tabs for RightInspector.
 * @calledBy src/components/RightInspector.tsx
 */
import React from 'react';
import { FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import {
  extractFileSymbols,
  extractFileWikilinks,
  findWorkspaceBacklinks,
  resolveFileWikilink,
} from '../../utils/workspace';

type BacklinkHit = ReturnType<typeof findWorkspaceBacklinks>[number];
type ExtractedWikilink = ReturnType<typeof extractFileWikilinks>[number];
type FileSymbol = ReturnType<typeof extractFileSymbols>[number];

interface InspectorLinksTabProps {
  backlinks: BacklinkHit[];
  outgoing: ExtractedWikilink[];
  accessibleFiles: FileWithPath[];
  palette: ThemePalette;
  onOpenFileById: (id: string, jumpOffset?: number) => void;
  onOpenWikilink: (target: string) => void;
}

export const InspectorLinksTab: React.FC<InspectorLinksTabProps> = React.memo(({
  backlinks,
  outgoing,
  accessibleFiles,
  palette,
  onOpenFileById,
  onOpenWikilink,
}) => (
  <div className="flex-1 space-y-5 overflow-y-auto p-4 text-xs">
    <div>
      <div className="mb-2 text-[11.5px] font-semibold" style={{ color: palette.muted }}>
        Incoming Backlinks ({backlinks.length})
      </div>
      {backlinks.length === 0 ? (
        <div
          className="rounded-lg p-3.5 text-[11.5px]"
          style={{ backgroundColor: hexWithAlpha(palette.surface, 0.6), color: palette.muted }}
        >
          No other files link here yet.
        </div>
      ) : (
        <div className="space-y-2">
          {backlinks.map((bl, idx) => (
            <button
              key={`${bl.fileId}_${idx}`}
              type="button"
              onClick={() => onOpenFileById(bl.fileId, bl.charOffset)}
              className="block w-full cursor-pointer rounded-lg p-2.5 text-left transition-colors hover:opacity-95"
              style={{
                backgroundColor: hexWithAlpha(palette.surface, 0.72),
                border: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
              }}
            >
              <div className="flex items-center justify-between gap-2 font-medium">
                <span className="truncate font-mono text-[11.5px]" style={{ color: palette.accent }}>
                  {bl.filePath}
                </span>
                <span className="shrink-0 font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
                  {bl.inComment ? 'Comment' : 'Markdown'} · L{bl.lineNumber}
                </span>
              </div>
              <div className="mt-1 line-clamp-2 font-mono text-[11px]" style={{ color: palette.text }}>
                {bl.snippet}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>

    <div>
      <div className="mb-2 text-[11.5px] font-semibold" style={{ color: palette.muted }}>
        Outgoing Links ({outgoing.length})
      </div>
      {outgoing.length === 0 ? (
        <div
          className="rounded-lg p-3.5 text-[11.5px]"
          style={{ backgroundColor: hexWithAlpha(palette.surface, 0.6), color: palette.muted }}
        >
          Type <code className="font-mono">[[</code> inside Markdown or any code comment to connect files.
        </div>
      ) : (
        <div className="space-y-1.5">
          {outgoing.map((link) => {
            const resolved = resolveFileWikilink(link.target, accessibleFiles);
            return (
              <button
                key={link.target}
                type="button"
                onClick={() => onOpenWikilink(link.target)}
                className="flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-left transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: hexWithAlpha(palette.surface, 0.72),
                  border: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
                }}
              >
                <span
                  className="truncate font-mono text-[11.5px] font-medium"
                  style={{ color: resolved ? palette.accent : palette.muted }}
                >
                  [[{link.alias || link.target}]]
                </span>
                <span className="ml-2 shrink-0 font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
                  {link.inComment ? 'Comment' : 'Doc'} · L{link.lineIndex + 1}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  </div>
));
InspectorLinksTab.displayName = 'InspectorLinksTab';

interface InspectorOutlineTabProps {
  outline: FileSymbol[];
  palette: ThemePalette;
  onJumpToOffset: (charOffset: number) => void;
}

export const InspectorOutlineTab: React.FC<InspectorOutlineTabProps> = React.memo(({
  outline,
  palette,
  onJumpToOffset,
}) => (
  <div className="flex-1 overflow-y-auto p-4 text-xs">
    <div className="mb-3 text-[11.5px] font-semibold" style={{ color: palette.muted }}>
      Symbols &amp; Structure ({outline.length})
    </div>
    {outline.length === 0 ? (
      <div
        className="rounded-lg p-3.5 text-[11.5px]"
        style={{ backgroundColor: hexWithAlpha(palette.surface, 0.6), color: palette.muted }}
      >
        No functions, classes, queries, or headings found in this file.
      </div>
    ) : (
      <div className="space-y-1">
        {outline.map((sym, idx) => (
          <button
            key={`${sym.lineIndex}_${idx}`}
            type="button"
            onClick={() => onJumpToOffset(sym.charOffset)}
            className="flex w-full cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-left transition-colors hover:opacity-95"
            style={{
              paddingLeft: `${(sym.level - 1) * 14 + 10}px`,
              backgroundColor: hexWithAlpha(palette.surface, 0.45),
            }}
          >
            <div className="flex min-w-0 items-center gap-2 font-mono text-[11.5px]">
              <span className="text-[10px] font-semibold" style={{ color: palette.highlight }}>
                {sym.kind.slice(0, 3)}
              </span>
              <span className="truncate" style={{ color: sym.level === 1 ? palette.accent : palette.text }}>
                {sym.text}
              </span>
            </div>
            <span className="ml-2 shrink-0 font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
              L{sym.lineIndex + 1}
            </span>
          </button>
        ))}
      </div>
    )}
  </div>
));
InspectorOutlineTab.displayName = 'InspectorOutlineTab';
