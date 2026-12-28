/**
 * @file src/features/git/GitDiffModal.tsx
 * @description Hunk-level visual diff viewer modal extracted from GitPanel.
 */
import React from 'react';
import { FileDiff, RotateCcw, X } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { DiffHunk, GitFileStatus, revertSingleHunk } from '../../utils/localGit';

interface GitDiffModalProps {
  activeDiffFile: GitFileStatus;
  activeHunks: DiffHunk[];
  palette: ThemePalette;
  fontFamily: string;
  onClose: () => void;
  onOpenFileById: (fileId: string) => void;
  onStagePath: (path: string) => void;
  onUnstagePath: (path: string) => void;
  onApplyHunkRevert: (fileId: string, nextContent: string) => void;
}

export const GitDiffModal: React.FC<GitDiffModalProps> = React.memo(
  ({
    activeDiffFile,
    activeHunks,
    palette,
    fontFamily,
    onClose,
    onOpenFileById,
    onStagePath,
    onUnstagePath,
    onApplyHunkRevert,
  }) => {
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
            className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
            style={{
              backgroundColor: palette.sidebarBg,
              borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.65)}`,
            }}
          >
            <div className="flex min-w-0 items-center gap-2">
              <FileDiff className="h-4 w-4 shrink-0" style={{ color: palette.accent }} />
              <span className="truncate font-mono font-semibold" style={{ color: palette.text }}>
                {activeDiffFile.path}
              </span>
              <span className="font-mono text-[11px] tabular-nums text-emerald-400">
                +{activeDiffFile.additions}
              </span>
              <span className="font-mono text-[11px] tabular-nums text-rose-400">
                -{activeDiffFile.deletions}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {activeDiffFile.fileId && (
                <button
                  type="button"
                  onClick={() => {
                    if (activeDiffFile.fileId) onOpenFileById(activeDiffFile.fileId);
                    onClose();
                  }}
                  className="cursor-pointer rounded px-2 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
                  style={{ color: palette.text }}
                >
                  Open File
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (activeDiffFile.staged) onUnstagePath(activeDiffFile.path);
                  else onStagePath(activeDiffFile.path);
                }}
                className="cursor-pointer rounded px-2.5 py-1 text-[11px] font-semibold"
                style={{ backgroundColor: palette.accent, color: palette.bg }}
              >
                {activeDiffFile.staged ? 'Unstage' : 'Stage File'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="cursor-pointer rounded p-1 opacity-75 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div
            className="min-h-0 flex-1 overflow-auto p-4 text-xs"
            style={{ fontFamily: `"${fontFamily}", monospace` }}
          >
            {activeHunks.length === 0 ? (
              <div className="py-10 text-center" style={{ color: palette.muted }}>
                No line differences remaining.
              </div>
            ) : (
              <div className="space-y-4">
                {activeHunks.map((hunk) => (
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
                      {activeDiffFile.fileId && activeDiffFile.status === 'M' && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!activeDiffFile.fileId) return;
                            const reverted = revertSingleHunk(activeDiffFile.workingContent, hunk);
                            onApplyHunkRevert(activeDiffFile.fileId, reverted);
                          }}
                          className="flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-medium text-rose-300 transition-colors hover:bg-rose-500/20"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Revert Hunk</span>
                        </button>
                      )}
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
                            {line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' '}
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

GitDiffModal.displayName = 'GitDiffModal';
