/**
 * @file src/features/git/GitHistoryAndBranches.tsx
 * @description Commit History tab, Branches/Merge tab, and status color helper extracted from GitPanel.
 */
import React from 'react';
import {
  Copy,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  History,
  Search,
  Trash2,
} from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import {
  GitCommit,
  GitFileStatus,
  LocalGitState,
  getBranchCommitCount,
} from '../../utils/localGit';

export function gitStatusColor(s: GitFileStatus['status']): string {
  return s === 'A' ? '#10B981' : s === 'D' ? '#F43F5E' : '#F59E0B';
}

interface GitHistoryTabProps {
  gitState: LocalGitState;
  filteredCommits: GitCommit[];
  historySearch: string;
  onHistorySearchChange: (val: string) => void;
  expandedCommitId: string | null;
  onToggleExpandCommit: (id: string | null) => void;
  palette: ThemePalette;
  onCopyText: (text: string, label?: string) => void;
}

export const GitHistoryTab: React.FC<GitHistoryTabProps> = React.memo(
  ({
    gitState,
    filteredCommits,
    historySearch,
    onHistorySearchChange,
    expandedCommitId,
    onToggleExpandCommit,
    palette,
    onCopyText,
  }) => {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-2.5 pt-2">
        <div className="relative mb-2 shrink-0">
          <Search
            className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 opacity-50"
            style={{ color: palette.muted }}
          />
          <input
            value={historySearch}
            onChange={(e) => onHistorySearchChange(e.target.value)}
            placeholder="Filter commits, hash, branch..."
            className="w-full rounded-[5px] py-1 pr-2 pl-6.5 text-[11px] outline-none placeholder:opacity-50"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.5),
              border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
              color: palette.text,
            }}
          />
        </div>

        <div className="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto pb-3">
          {filteredCommits.length === 0 ? (
            <div className="flex flex-col items-center gap-1.5 py-8 text-[11px]" style={{ color: palette.muted }}>
              <History className="h-4 w-4 opacity-50" />
              <span>No matching commits</span>
            </div>
          ) : (
            <div className="relative space-y-1.5 pl-3">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-2 bottom-2 left-[5px] w-px"
                style={{ backgroundColor: hexWithAlpha(palette.border, 0.45) }}
              />
              {filteredCommits.map((c) => {
                const isPushed = gitState.pushedCommitIds.includes(c.id);
                const isExpanded = expandedCommitId === c.id;
                return (
                  <div key={c.id} className="relative">
                    <span
                      aria-hidden="true"
                      className="absolute top-2.5 -left-[10px] h-[7px] w-[7px] rounded-full"
                      style={{
                        backgroundColor: c.mergeFrom ? '#C084FC' : isPushed ? '#10B981' : palette.accent,
                        boxShadow: `0 0 0 2px ${palette.sidebarBg}`,
                      }}
                    />
                    <div
                      className="rounded-[5px] px-2 py-1.5 transition-colors hover:bg-[var(--mf-hover)]"
                      style={{
                        backgroundColor: isExpanded ? hexWithAlpha(palette.surface, 0.65) : 'transparent',
                        border: `1px solid ${hexWithAlpha(palette.border, isExpanded ? 0.45 : 0.25)}`,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => onToggleExpandCommit(isExpanded ? null : c.id)}
                        className="w-full cursor-pointer text-left"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-1 font-mono text-[10px]" style={{ color: palette.accent }}>
                            {c.mergeFrom ? (
                              <GitMerge className="h-3 w-3 shrink-0 text-purple-400" />
                            ) : (
                              <GitCommitHorizontal className="h-3 w-3 shrink-0" />
                            )}
                            <span>{c.shortHash}</span>
                            <span
                              className="truncate rounded px-1 text-[9.5px]"
                              style={{ backgroundColor: hexWithAlpha(palette.text, 0.06), color: palette.muted }}
                            >
                              {c.branch}
                            </span>
                          </span>
                          <span className="shrink-0 font-mono text-[9.5px] tabular-nums" style={{ color: palette.muted }}>
                            {new Date(c.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-[11.5px] font-medium" style={{ color: palette.text }}>
                          {c.message}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 font-mono text-[9.5px]" style={{ color: palette.muted }}>
                          <span>{c.changedFiles.length} file{c.changedFiles.length === 1 ? '' : 's'}</span>
                          {gitState.remoteUrl && (
                            <span style={{ color: isPushed ? '#10B981' : palette.muted }}>
                              {isPushed ? 'synced' : 'local'}
                            </span>
                          )}
                        </div>
                      </button>
                      {isExpanded && (
                        <div
                          className="mt-1.5 space-y-1 pt-1.5 font-mono text-[10px]"
                          style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.3)}` }}
                        >
                          <button
                            type="button"
                            onClick={() => onCopyText(c.shortHash, `Copied ${c.shortHash}`)}
                            className="flex cursor-pointer items-center gap-1 text-[10px] hover:underline"
                            style={{ color: palette.accent }}
                          >
                            <Copy className="h-2.5 w-2.5" />
                            <span>Copy commit hash</span>
                          </button>
                          {c.changedFiles.slice(0, 16).map((cf) => (
                            <div key={cf.path} className="flex items-center justify-between gap-2">
                              <span className="truncate" style={{ color: palette.muted }}>
                                <span style={{ color: gitStatusColor(cf.status) }}>{cf.status}</span> {cf.path}
                              </span>
                              <span className="shrink-0 tabular-nums" style={{ color: palette.muted }}>
                                +{cf.additions} -{cf.deletions}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }
);

GitHistoryTab.displayName = 'GitHistoryTab';

interface GitBranchesTabProps {
  gitState: LocalGitState;
  otherBranches: string[];
  newBranchName: string;
  onNewBranchNameChange: (val: string) => void;
  onCreateBranchSubmit: () => void;
  onSwitchBranch: (name: string) => void;
  onMergeBranch?: (sourceBranch: string) => Promise<void> | void;
  onDeleteBranch: (name: string) => void;
  gitBusy: boolean;
  palette: ThemePalette;
}

export const GitBranchesTab: React.FC<GitBranchesTabProps> = React.memo(
  ({
    gitState,
    otherBranches,
    newBranchName,
    onNewBranchNameChange,
    onCreateBranchSubmit,
    onSwitchBranch,
    onMergeBranch,
    onDeleteBranch,
    gitBusy,
    palette,
  }) => {
    return (
      <div className="mf-no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 py-2.5 text-xs">
        <div className="mb-3 flex items-center gap-1.5">
          <input
            value={newBranchName}
            onChange={(e) => onNewBranchNameChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onCreateBranchSubmit();
            }}
            placeholder={`New branch from ${gitState.branch}...`}
            className="min-w-0 flex-1 rounded-[5px] px-2.5 py-1 font-mono text-[11px] outline-none placeholder:opacity-50"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.55),
              border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
              color: palette.text,
            }}
          />
          <button
            type="button"
            disabled={!newBranchName.trim()}
            onClick={onCreateBranchSubmit}
            className="cursor-pointer rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-opacity hover:opacity-90 disabled:opacity-40"
            style={{ backgroundColor: palette.accent, color: palette.bg }}
          >
            Create
          </button>
        </div>

        <div className="space-y-1">
          {gitState.branches.map((b) => {
            const isCurrent = b === gitState.branch;
            const commitsOnBranch = getBranchCommitCount(gitState, b);
            return (
              <div
                key={b}
                className="flex items-center justify-between gap-2 rounded-[5px] px-2 py-2 transition-colors"
                style={{
                  backgroundColor: isCurrent ? hexWithAlpha(palette.accent, 0.1) : hexWithAlpha(palette.bg, 0.35),
                  border: `1px solid ${isCurrent ? hexWithAlpha(palette.accent, 0.28) : hexWithAlpha(palette.border, 0.28)}`,
                }}
              >
                <button
                  type="button"
                  onClick={() => onSwitchBranch(b)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                >
                  <GitBranch className="h-3.5 w-3.5 shrink-0" style={{ color: isCurrent ? palette.accent : palette.muted }} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-mono text-[11.5px] font-medium" style={{ color: palette.text }}>
                        {b}
                      </span>
                      {isCurrent && (
                        <span className="shrink-0 font-mono text-[9.5px]" style={{ color: palette.accent }}>
                          current
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[9.5px] tabular-nums" style={{ color: palette.muted }}>
                      {commitsOnBranch} commit{commitsOnBranch === 1 ? '' : 's'}
                    </div>
                  </div>
                </button>

                {!isCurrent && (
                  <div className="flex shrink-0 items-center gap-1">
                    {onMergeBranch && (
                      <button
                        type="button"
                        disabled={gitBusy}
                        onClick={() => void onMergeBranch(b)}
                        title={`Merge '${b}' into '${gitState.branch}'`}
                        className="flex cursor-pointer items-center gap-1 rounded-[4px] px-1.5 py-1 text-[10px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)] disabled:opacity-40"
                        style={{ color: palette.accent, border: `1px solid ${hexWithAlpha(palette.accent, 0.25)}` }}
                      >
                        <GitMerge className="h-3 w-3" />
                        <span>Merge</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteBranch(b)}
                      title={`Delete '${b}'`}
                      className="cursor-pointer rounded-[4px] p-1 opacity-65 transition-opacity hover:bg-[var(--mf-hover-strong)] hover:opacity-100"
                      style={{ color: '#FB7185' }}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {otherBranches.length === 0 && (
          <p className="mt-3 px-1 text-[11px] leading-relaxed" style={{ color: palette.muted }}>
            Create another branch above to develop features in isolation and merge them back into{' '}
            <span className="font-mono">{gitState.branch}</span>.
          </p>
        )}
      </div>
    );
  }
);

GitBranchesTab.displayName = 'GitBranchesTab';
