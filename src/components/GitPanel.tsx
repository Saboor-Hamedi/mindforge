import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  FileDiff,
  GitBranch,
  GitCommitHorizontal,
  Minus,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import { FileWithPath, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import {
  computeDiffHunks,
  computeGitStatus,
  DiffHunk,
  GitFileStatus,
  LocalGitState,
  revertSingleHunk,
} from '../utils/localGit';

interface GitPanelProps {
  files: FileWithPath[];
  gitState: LocalGitState;
  palette: ThemePalette;
  fontFamily: string;
  onStagePath: (path: string) => void;
  onUnstagePath: (path: string) => void;
  onStageAll: (paths: string[]) => void;
  onUnstageAll: () => void;
  onCommit: (message: string) => void;
  onRevertFile: (status: GitFileStatus) => void;
  onApplyHunkRevert: (fileId: string, nextContent: string) => void;
  onCreateBranch: (name: string) => void;
  onSwitchBranch: (name: string) => void;
  onOpenFileById: (fileId: string) => void;
}

export const GitPanel: React.FC<GitPanelProps> = ({
  files,
  gitState,
  palette,
  fontFamily,
  onStagePath,
  onUnstagePath,
  onStageAll,
  onUnstageAll,
  onCommit,
  onRevertFile,
  onApplyHunkRevert,
  onCreateBranch,
  onSwitchBranch,
  onOpenFileById,
}) => {
  const [commitMsg, setCommitMsg] = useState('');
  const [diffPath, setDiffPath] = useState<string | null>(null);
  const [commitsOpen, setCommitsOpen] = useState(true);
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [newBranchName, setNewBranchName] = useState('');

  const statuses = useMemo(() => computeGitStatus(files, gitState), [files, gitState]);
  const staged = useMemo(() => statuses.filter((s) => s.staged), [statuses]);
  const unstaged = useMemo(() => statuses.filter((s) => !s.staged), [statuses]);

  const activeDiffFile = useMemo(
    () => (diffPath ? statuses.find((s) => s.path === diffPath) ?? null : null),
    [diffPath, statuses]
  );

  const activeHunks = useMemo<DiffHunk[]>(() => {
    if (!activeDiffFile) return [];
    return computeDiffHunks(activeDiffFile.baseContent, activeDiffFile.workingContent, 3);
  }, [activeDiffFile]);

  const handleCommitSubmit = () => {
    const trimmed = commitMsg.trim();
    if (!trimmed || statuses.length === 0) return;
    onCommit(trimmed);
    setCommitMsg('');
  };

  const statusColor = (s: GitFileStatus['status']) =>
    s === 'A' ? '#10B981' : s === 'D' ? '#F43F5E' : '#F59E0B';

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Branch Bar + Commit Composer */}
      <div
        className="shrink-0 space-y-2 p-2.5"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.5)}` }}
      >
        <div className="relative flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setBranchMenuOpen((v) => !v)}
            className="flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors hover:bg-white/5"
            style={{ color: palette.text }}
          >
            <GitBranch className="h-3.5 w-3.5" style={{ color: palette.accent }} />
            <span className="font-mono">{gitState.branch}</span>
            <ChevronDown className="h-3 w-3 opacity-60" />
          </button>

          <span className="font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
            {statuses.length} changed
          </span>

          {branchMenuOpen && (
            <div
              className="mf-tooltip-pop absolute top-full left-0 z-30 mt-1 w-56 rounded-xl p-2 shadow-2xl"
              style={{
                backgroundColor: palette.surface,
                border: `1px solid ${hexWithAlpha(palette.border, 0.75)}`,
              }}
            >
              <div className="mb-1 px-1 text-[10px] font-medium" style={{ color: palette.muted }}>
                Switch branch
              </div>
              <div className="max-h-32 space-y-0.5 overflow-y-auto">
                {gitState.branches.map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => {
                      onSwitchBranch(b);
                      setBranchMenuOpen(false);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between rounded px-2 py-1 text-left font-mono text-[11px] transition-colors hover:bg-white/5"
                    style={{
                      color: b === gitState.branch ? palette.accent : palette.text,
                      backgroundColor: b === gitState.branch ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
                    }}
                  >
                    <span className="truncate">{b}</span>
                    {b === gitState.branch && <Check className="h-3 w-3 shrink-0" />}
                  </button>
                ))}
              </div>
              <div
                className="mt-1.5 flex items-center gap-1 pt-1.5"
                style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.45)}` }}
              >
                <input
                  value={newBranchName}
                  onChange={(e) => setNewBranchName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newBranchName.trim()) {
                      onCreateBranch(newBranchName.trim());
                      setNewBranchName('');
                      setBranchMenuOpen(false);
                    }
                  }}
                  placeholder="feat/new-branch"
                  className="min-w-0 flex-1 rounded bg-transparent px-1.5 py-0.5 font-mono text-[11px] outline-none"
                  style={{
                    color: palette.text,
                    border: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newBranchName.trim()) return;
                    onCreateBranch(newBranchName.trim());
                    setNewBranchName('');
                    setBranchMenuOpen(false);
                  }}
                  className="cursor-pointer rounded px-2 py-0.5 text-[10.5px] font-semibold"
                  style={{ backgroundColor: palette.accent, color: palette.bg }}
                >
                  New
                </button>
              </div>
            </div>
          )}
        </div>

        <textarea
          rows={2}
          value={commitMsg}
          onChange={(e) => setCommitMsg(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              handleCommitSubmit();
            }
          }}
          placeholder="Commit message (Ctrl+Enter)..."
          className="w-full resize-none rounded-lg px-2.5 py-1.5 text-xs outline-none placeholder:opacity-55"
          style={{
            backgroundColor: palette.surface,
            border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
            color: palette.text,
          }}
        />

        <button
          type="button"
          disabled={!commitMsg.trim() || statuses.length === 0}
          onClick={handleCommitSubmit}
          className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          style={{ backgroundColor: palette.accent, color: palette.bg }}
        >
          <Check className="h-3.5 w-3.5" />
          <span>
            Commit {staged.length > 0 ? `(${staged.length} staged)` : statuses.length > 0 ? `All (${statuses.length})` : ''}
          </span>
        </button>
      </div>

      {/* Changes + Staged + Commit History */}
      <div className="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto px-2 py-2 text-xs">
        {/* Staged Changes */}
        {staged.length > 0 && (
          <div className="mb-3">
            <div className="mb-1 flex items-center justify-between px-1 text-[10.5px] font-semibold" style={{ color: palette.muted }}>
              <span>Staged ({staged.length})</span>
              <button
                type="button"
                onClick={onUnstageAll}
                className="cursor-pointer text-[10px] hover:underline"
                style={{ color: palette.accent }}
              >
                Unstage all
              </button>
            </div>
            <div className="space-y-0.5">
              {staged.map((item) => (
                <div
                  key={`st_${item.path}`}
                  className="group flex items-center justify-between gap-1.5 rounded px-1.5 py-1 transition-colors hover:bg-white/5"
                >
                  <button
                    type="button"
                    onClick={() => setDiffPath(item.path)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                  >
                    <span className="w-3 shrink-0 font-mono text-[10px] font-bold" style={{ color: statusColor(item.status) }}>
                      {item.status}
                    </span>
                    <span className="truncate text-[11.5px]" style={{ color: palette.text }}>
                      {item.name}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
                      +{item.additions} -{item.deletions}
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center gap-0.5 opacity-75 group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => setDiffPath(item.path)}
                      title="View diff"
                      className="cursor-pointer rounded p-0.5 hover:bg-white/10"
                      style={{ color: palette.muted }}
                    >
                      <FileDiff className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onUnstagePath(item.path)}
                      title="Unstage file"
                      className="cursor-pointer rounded p-0.5 hover:bg-white/10"
                      style={{ color: palette.muted }}
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Unstaged / Working Changes */}
        <div className="mb-3">
          <div className="mb-1 flex items-center justify-between px-1 text-[10.5px] font-semibold" style={{ color: palette.muted }}>
            <span>Changes ({unstaged.length})</span>
            {unstaged.length > 0 && (
              <button
                type="button"
                onClick={() => onStageAll(unstaged.map((u) => u.path))}
                className="cursor-pointer text-[10px] hover:underline"
                style={{ color: palette.accent }}
              >
                Stage all
              </button>
            )}
          </div>
          {unstaged.length === 0 ? (
            <div className="px-1.5 py-2 text-[11px]" style={{ color: palette.muted }}>
              {staged.length > 0 ? 'All changes staged.' : 'Working tree clean.'}
            </div>
          ) : (
            <div className="space-y-0.5">
              {unstaged.map((item) => (
                <div
                  key={`ch_${item.path}`}
                  className="group flex items-center justify-between gap-1.5 rounded px-1.5 py-1 transition-colors hover:bg-white/5"
                >
                  <button
                    type="button"
                    onClick={() => setDiffPath(item.path)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                    title={item.path}
                  >
                    <span className="w-3 shrink-0 font-mono text-[10px] font-bold" style={{ color: statusColor(item.status) }}>
                      {item.status}
                    </span>
                    <span className="truncate text-[11.5px]" style={{ color: palette.text }}>
                      {item.name}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
                      +{item.additions} -{item.deletions}
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center gap-0.5 opacity-75 group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => setDiffPath(item.path)}
                      title="Inspect diff & hunks"
                      className="cursor-pointer rounded p-0.5 hover:bg-white/10"
                      style={{ color: palette.muted }}
                    >
                      <FileDiff className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRevertFile(item)}
                      title="Discard file changes"
                      className="cursor-pointer rounded p-0.5 hover:bg-white/10"
                      style={{ color: '#FB7185' }}
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onStagePath(item.path)}
                      title="Stage file"
                      className="cursor-pointer rounded p-0.5 hover:bg-white/10"
                      style={{ color: '#10B981' }}
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Commit Timeline */}
        <div
          className="pt-2"
          style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.45)}` }}
        >
          <button
            type="button"
            onClick={() => setCommitsOpen((v) => !v)}
            className="mb-1.5 flex w-full cursor-pointer items-center justify-between px-1 text-[10.5px] font-semibold"
            style={{ color: palette.muted }}
          >
            <span className="flex items-center gap-1">
              {commitsOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              <span>Commits ({gitState.commits.length})</span>
            </span>
          </button>

          {commitsOpen && (
            <div className="space-y-1.5">
              {gitState.commits.slice(0, 15).map((c) => (
                <div
                  key={c.id}
                  className="rounded-lg px-2 py-1.5"
                  style={{
                    backgroundColor: hexWithAlpha(palette.surface, 0.55),
                    border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1 font-mono text-[10px]" style={{ color: palette.accent }}>
                      <GitCommitHorizontal className="h-3 w-3 shrink-0" />
                      {c.shortHash}
                    </span>
                    <span className="font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
                      {c.changedFiles.length}f · {new Date(c.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11.5px] font-medium" style={{ color: palette.text }}>
                    {c.message}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Hunk-Level Visual Diff Modal */}
      {activeDiffFile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-6 backdrop-blur-xs"
          onClick={() => setDiffPath(null)}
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
                      setDiffPath(null);
                    }}
                    className="cursor-pointer rounded px-2 py-1 text-[11px] font-medium transition-colors hover:bg-white/10"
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
                  onClick={() => setDiffPath(null)}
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
      )}
    </div>
  );
};
