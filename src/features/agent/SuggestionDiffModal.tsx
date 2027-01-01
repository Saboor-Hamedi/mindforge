/**
 * @file src/features/agent/SuggestionDiffModal.tsx
 * @description Full-width, line-numbered side-by-side/unified visual diff review modal
 * for Engineering Mentor `suggest-edit` cards, matching `GitDiffModal`'s exact visual design.
 * Lets users inspect exact surrounding file context before clicking Accept & Apply or Undo.
 */
import React, { useMemo } from 'react';
import { Check, FileDiff, RotateCcw, Sparkles, X } from 'lucide-react';
import type { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { computeDiffHunks } from '../../utils/localGit';
import type { SuggestEditPayload } from './AgentSuggestionCard';

export interface SuggestionDiffModalProps {
  suggestion: SuggestEditPayload;
  filePath: string;
  currentContent: string;
  proposedContent: string;
  isApplied: boolean;
  palette: ThemePalette;
  fontFamily: string;
  onClose: () => void;
  onOpenFile: () => void;
  onApply: () => void;
  onUndo: () => void;
}

export const SuggestionDiffModal: React.FC<SuggestionDiffModalProps> = React.memo(
  ({
    suggestion,
    filePath,
    currentContent,
    proposedContent,
    isApplied,
    palette,
    fontFamily,
    onClose,
    onOpenFile,
    onApply,
    onUndo,
  }) => {
    const hunks = useMemo(
      () => computeDiffHunks(currentContent, proposedContent, 3),
      [currentContent, proposedContent]
    );

    const stats = useMemo(() => {
      let added = 0;
      let removed = 0;
      for (const h of hunks) {
        for (const ln of h.lines) {
          if (ln.type === 'add') added++;
          else if (ln.type === 'del') removed++;
        }
      }
      return { added, removed };
    }, [hunks]);

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-6 backdrop-blur-xs"
        onClick={onClose}
      >
        <div
          className="flex max-h-[82vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl shadow-2xl"
          style={{
            backgroundColor: palette.bg,
            border: `1px solid ${hexWithAlpha(palette.border, 0.85)}`,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs"
            style={{
              backgroundColor: palette.sidebarBg,
              borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.65)}`,
            }}
          >
            <div className="flex min-w-0 items-center gap-2">
              <FileDiff className="h-4 w-4 shrink-0" style={{ color: palette.accent }} />
              <span className="truncate font-semibold" style={{ color: palette.text }}>
                {suggestion.title || 'Suggested patch'}
              </span>
              <span className="opacity-40">·</span>
              <span className="truncate font-mono text-[11px]" style={{ color: palette.muted }}>
                {filePath}
              </span>
              <span className="font-mono text-[11px] tabular-nums text-emerald-400">
                +{stats.added}
              </span>
              <span className="font-mono text-[11px] tabular-nums text-rose-400">
                −{stats.removed}
              </span>
              {isApplied && (
                <span
                  className="inline-flex items-center gap-1 rounded px-1.5 py-px text-[10px] font-medium"
                  style={{
                    backgroundColor: 'rgba(16, 185, 129, 0.14)',
                    color: palette.isLight ? '#047857' : '#A7F3D0',
                  }}
                >
                  <Check className="h-2.5 w-2.5" />
                  Applied
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onOpenFile();
                  onClose();
                }}
                className="cursor-pointer rounded px-2 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
                style={{ color: palette.text }}
              >
                Open File
              </button>
              {isApplied ? (
                <button
                  type="button"
                  onClick={() => {
                    onUndo();
                    onClose();
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-90"
                  style={{ backgroundColor: hexWithAlpha(palette.border, 0.35), color: palette.text }}
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Undo Patch</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onApply();
                    onClose();
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-90"
                  style={{ backgroundColor: palette.accent, color: palette.bg }}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>Accept &amp; Apply</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="cursor-pointer rounded p-1 opacity-75 hover:opacity-100"
                style={{ color: palette.muted }}
                aria-label="Close diff preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {suggestion.rationale && (
            <div
              className="px-4 py-2 text-[12px] leading-relaxed"
              style={{
                backgroundColor: hexWithAlpha(palette.surface, 0.55),
                borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
                color: hexWithAlpha(palette.text, 0.85),
              }}
            >
              {suggestion.rationale}
            </div>
          )}

          <div
            className="min-h-0 flex-1 overflow-auto p-4 text-xs"
            style={{ fontFamily: `"${fontFamily}", monospace` }}
          >
            {hunks.length === 0 ? (
              <div className="py-10 text-center" style={{ color: palette.muted }}>
                No line differences detected between the current file and this patch.
              </div>
            ) : (
              <div className="space-y-4">
                {hunks.map((hunk) => (
                  <div
                    key={hunk.id}
                    className="overflow-hidden rounded-lg"
                    style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.6)}` }}
                  >
                    <div
                      className="flex items-center justify-between px-3 py-1.5 text-[11px]"
                      style={{
                        backgroundColor: hexWithAlpha(palette.surface, 0.85),
                        borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                        color: palette.muted,
                      }}
                    >
                      <span className="tabular-nums">
                        @@ -{hunk.oldStart},{hunk.oldCount} +{hunk.newStart},{hunk.newCount} @@
                      </span>
                    </div>
                    <div>
                      {hunk.lines.map((line, lIdx) => (
                        <div
                          key={lIdx}
                          className="flex items-start text-[11.5px] leading-relaxed whitespace-pre"
                          style={{
                            backgroundColor:
                              line.type === 'add'
                                ? 'rgba(16, 185, 129, 0.14)'
                                : line.type === 'del'
                                  ? 'rgba(244, 63, 94, 0.14)'
                                  : 'transparent',
                          }}
                        >
                          <span
                            className="w-10 shrink-0 px-2 text-right text-[10px] tabular-nums select-none"
                            style={{ color: hexWithAlpha(palette.muted, 0.65) }}
                          >
                            {line.oldLine ?? ''}
                          </span>
                          <span
                            className="w-10 shrink-0 px-2 text-right text-[10px] tabular-nums select-none"
                            style={{
                              color: hexWithAlpha(palette.muted, 0.65),
                              borderRight: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                            }}
                          >
                            {line.newLine ?? ''}
                          </span>
                          <span
                            className="w-5 shrink-0 text-center font-bold select-none"
                            style={{
                              color:
                                line.type === 'add'
                                  ? '#10B981'
                                  : line.type === 'del'
                                    ? '#FB7185'
                                    : palette.muted,
                            }}
                          >
                            {line.type === 'add' ? '+' : line.type === 'del' ? '−' : ' '}
                          </span>
                          <span className="min-w-0 flex-1 pr-3" style={{ color: palette.text }}>
                            {line.text || ' '}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }
);

SuggestionDiffModal.displayName = 'SuggestionDiffModal';
