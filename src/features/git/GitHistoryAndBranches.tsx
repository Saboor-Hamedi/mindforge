/**
 * @file src/features/git/GitHistoryAndBranches.tsx
 * @description High-performance Commit Graph History tab (supports 1,000+ commits via
 * windowed pagination & O(N) zero-dependency SVG lanes), Branches/Merge tab, and status color helper.
 */
import React, { useMemo, useState } from 'react';
import {
  Copy,
  GitBranch,
  GitMerge,
  Globe,
  History,
  Loader2,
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
import {
  CommitFileStat,
  computeCommitGraph,
  DiskGitCommit,
  formatRelativeTime,
  GraphRowLayout,
} from './gitCommitGraph';

export function gitStatusColor(s: GitFileStatus['status']): string {
  return s === 'A' ? '#10B981' : s === 'D' ? '#F43F5E' : '#F59E0B';
}

const LANE_WIDTH = 11;
const ROW_HEIGHT = 44;
const DOT_Y = 22;
const INITIAL_VISIBLE = 80;
const PAGE_STEP = 80;

const CommitGraphSvg: React.FC<{
  layout: GraphRowLayout;
  isMerge: boolean;
  bgColor: string;
}> = React.memo(({ layout, isMerge, bgColor }) => {
  const cols = Math.max(1, layout.lanesCount);
  const width = cols * LANE_WIDTH + 6;
  const cx = (lane: number) => lane * LANE_WIDTH + 7;
  const dotX = cx(layout.lane);

  return (
    <svg
      width={width}
      height={ROW_HEIGHT}
      viewBox={`0 0 ${width} ${ROW_HEIGHT}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      {/* Vertical pass-through tracks */}
      {layout.passThrough.map((pt) => (
        <line
          key={`pt_${pt.lane}`}
          x1={cx(pt.lane)}
          y1={0}
          x2={cx(pt.lane)}
          y2={ROW_HEIGHT}
          stroke={pt.color}
          strokeWidth={1.5}
          strokeOpacity={0.78}
        />
      ))}

      {/* Incoming edges (from child commits above into this dot) */}
      {layout.incoming.map((edge, idx) => {
        const x1 = cx(edge.fromLane);
        if (edge.fromLane === edge.toLane) {
          return (
            <line
              key={`in_${idx}`}
              x1={x1}
              y1={0}
              x2={dotX}
              y2={DOT_Y}
              stroke={edge.color}
              strokeWidth={1.5}
            />
          );
        }
        return (
          <path
            key={`in_${idx}`}
            d={`M ${x1} 0 C ${x1} ${DOT_Y * 0.55}, ${dotX} ${DOT_Y * 0.45}, ${dotX} ${DOT_Y}`}
            fill="none"
            stroke={edge.color}
            strokeWidth={1.5}
          />
        );
      })}

      {/* Outgoing edges (from this dot down to parent lanes below) */}
      {layout.outgoing.map((edge, idx) => {
        const x2 = cx(edge.toLane);
        if (edge.fromLane === edge.toLane) {
          return (
            <line
              key={`out_${idx}`}
              x1={dotX}
              y1={DOT_Y}
              x2={x2}
              y2={ROW_HEIGHT}
              stroke={edge.color}
              strokeWidth={1.5}
            />
          );
        }
        return (
          <path
            key={`out_${idx}`}
            d={`M ${dotX} ${DOT_Y} C ${dotX} ${DOT_Y + (ROW_HEIGHT - DOT_Y) * 0.55}, ${x2} ${DOT_Y + (ROW_HEIGHT - DOT_Y) * 0.45}, ${x2} ${ROW_HEIGHT}`}
            fill="none"
            stroke={edge.color}
            strokeWidth={1.5}
          />
        );
      })}

      {/* Commit node dot */}
      {isMerge ? (
        <circle
          cx={dotX}
          cy={DOT_Y}
          r={4}
          fill={bgColor}
          stroke={layout.color}
          strokeWidth={2}
        />
      ) : (
        <circle
          cx={dotX}
          cy={DOT_Y}
          r={3.5}
          fill={layout.color}
          stroke={bgColor}
          strokeWidth={1.5}
        />
      )}
    </svg>
  );
});
CommitGraphSvg.displayName = 'CommitGraphSvg';

interface GitHistoryTabProps {
  gitState: LocalGitState;
  filteredCommits: GitCommit[];
  diskCommits?: DiskGitCommit[];
  hasMoreDiskCommits?: boolean;
  diskCommitsLoading?: boolean;
  onLoadMoreDiskCommits?: () => void;
  commitStatsCache?: Record<string, CommitFileStat[]>;
  onFetchCommitStats?: (hash: string) => Promise<CommitFileStat[]>;
  onSwitchBranch?: (name: string) => void;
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
    diskCommits = [],
    hasMoreDiskCommits = false,
    diskCommitsLoading = false,
    onLoadMoreDiskCommits,
    commitStatsCache = {},
    onFetchCommitStats,
    onSwitchBranch,
    historySearch,
    onHistorySearchChange,
    expandedCommitId,
    onToggleExpandCommit,
    palette,
    onCopyText,
  }) => {
    const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE);
    const [scopeMode, setScopeMode] = useState<'all' | 'current'>('all');
    const [loadingStatsHash, setLoadingStatsHash] = useState<string | null>(null);
    const usingDiskLog = diskCommits.length > 0;

    const filteredDiskCommits = useMemo(() => {
      if (!usingDiskLog) return [];
      const q = historySearch.trim().toLowerCase();
      return diskCommits.filter((c) => {
        if (scopeMode === 'current') {
          const isHead = c.refs.some(
            (r) => r === `HEAD -> ${gitState.branch}` || r === gitState.branch
          );
          if (q === '' && c.refs.length > 0 && !isHead && c.refs.every((r) => !r.startsWith('origin/'))) {
            return false;
          }
        }
        if (!q) return true;
        return (
          c.message.toLowerCase().includes(q) ||
          c.shortHash.toLowerCase().includes(q) ||
          c.author.toLowerCase().includes(q) ||
          c.refs.some((r) => r.toLowerCase().includes(q))
        );
      });
    }, [usingDiskLog, diskCommits, historySearch, scopeMode, gitState.branch]);

    const visibleDisk = useMemo(
      () => filteredDiskCommits.slice(0, visibleCount),
      [filteredDiskCommits, visibleCount]
    );

    const diskGraph = useMemo(
      () =>
        computeCommitGraph(
          visibleDisk.map((c) => ({
            id: c.hash,
            parents: c.parents,
            isMerge: c.parents.length > 1,
          }))
        ),
      [visibleDisk]
    );

    const visibleLocal = useMemo(
      () => (usingDiskLog ? [] : filteredCommits.slice(0, visibleCount)),
      [usingDiskLog, filteredCommits, visibleCount]
    );

    const localGraph = useMemo(
      () =>
        computeCommitGraph(
          visibleLocal.map((c, idx) => ({
            id: c.id,
            parents: idx < visibleLocal.length - 1 ? [visibleLocal[idx + 1].id] : [],
            isMerge: Boolean(c.mergeFrom),
          }))
        ),
      [visibleLocal]
    );

    const totalShown = usingDiskLog ? visibleDisk.length : visibleLocal.length;
    const totalAvailable = usingDiskLog ? filteredDiskCommits.length : filteredCommits.length;
    const canShowMoreLocal = totalShown < totalAvailable;
    const canLoadMoreDisk = usingDiskLog && !canShowMoreLocal && hasMoreDiskCommits && Boolean(onLoadMoreDiskCommits);

    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-2 pt-2">
        <div className="mb-2 flex shrink-0 items-center gap-1.5 px-0.5">
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 opacity-50"
              style={{ color: palette.muted }}
            />
            <input
              value={historySearch}
              onChange={(e) => {
                setVisibleCount(INITIAL_VISIBLE);
                onHistorySearchChange(e.target.value);
              }}
              placeholder="Filter commits, hash, branch..."
              className="w-full rounded-[5px] py-1 pr-2 pl-6.5 text-[11px] outline-none placeholder:opacity-50"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, 0.5),
                border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
                color: palette.text,
              }}
            />
          </div>
          {usingDiskLog && (
            <div
              className="inline-flex shrink-0 items-center rounded-[5px] p-0.5 text-[10px]"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, 0.55),
                border: `1px solid ${hexWithAlpha(palette.border, 0.36)}`,
              }}
            >
              {(['all', 'current'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setScopeMode(m)}
                  title={m === 'all' ? 'Show all branches' : `Focus on ${gitState.branch}`}
                  className="cursor-pointer rounded-[3px] px-1.5 py-0.5 font-medium transition-colors"
                  style={{
                    color: scopeMode === m ? palette.accent : palette.muted,
                  }}
                >
                  {m === 'all' ? 'All' : 'HEAD'}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto pb-3">
          {usingDiskLog ? (
            visibleDisk.length === 0 ? (
              <div className="flex flex-col items-center gap-1.5 py-8 text-[11px]" style={{ color: palette.muted }}>
                <History className="h-4 w-4 opacity-50" />
                <span>No matching commits</span>
              </div>
            ) : (
              <div>
                {visibleDisk.map((c, idx) => {
                  const layout = diskGraph[idx];
                  const isExpanded = expandedCommitId === c.hash;
                  const isMerge = c.parents.length > 1;
                  const stats = commitStatsCache[c.hash];
                  const isLoadingStats = loadingStatsHash === c.hash;
                  return (
                    <div key={c.hash}>
                      <button
                        type="button"
                        onClick={() => {
                          const next = isExpanded ? null : c.hash;
                          onToggleExpandCommit(next);
                          if (next && !commitStatsCache[c.hash] && onFetchCommitStats) {
                            setLoadingStatsHash(c.hash);
                            void onFetchCommitStats(c.hash).finally(() =>
                              setLoadingStatsHash((cur) => (cur === c.hash ? null : cur))
                            );
                          }
                        }}
                        className="flex min-h-[44px] w-full cursor-pointer items-center gap-1.5 rounded-[4px] pr-1.5 pl-0.5 text-left transition-colors hover:bg-[var(--mf-hover)]"
                        style={{
                          backgroundColor: isExpanded ? hexWithAlpha(palette.surface, 0.55) : 'transparent',
                        }}
                      >
                        <CommitGraphSvg layout={layout} isMerge={isMerge} bgColor={palette.sidebarBg} />
                        <div className="min-w-0 flex-1 py-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[11.5px] font-medium leading-tight" style={{ color: palette.text }}>
                              {c.message}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1 font-mono text-[9.5px] leading-tight" style={{ color: palette.muted }}>
                            <span style={{ color: palette.accent }}>{c.shortHash}</span>
                            {c.refs.slice(0, 2).map((ref) => {
                              const isHead = ref.startsWith('HEAD ->');
                              const label = isHead ? ref.replace('HEAD -> ', '') : ref;
                              const isSwitchableBranch =
                                !isHead &&
                                (gitState.branches.includes(label) ||
                                  (gitState.remoteBranches?.includes(label) ?? false));
                              return (
                                <span
                                  key={ref}
                                  title={isSwitchableBranch ? `Click to checkout ${label}` : label}
                                  onClick={(e) => {
                                    if (isSwitchableBranch && onSwitchBranch) {
                                      e.stopPropagation();
                                      onSwitchBranch(label);
                                    }
                                  }}
                                  className={`max-w-[110px] truncate rounded-[3px] px-1 py-px text-[9px] font-semibold ${
                                    isSwitchableBranch ? 'hover:underline' : ''
                                  }`}
                                  style={{
                                    backgroundColor: isHead
                                      ? hexWithAlpha(layout.color, 0.18)
                                      : hexWithAlpha(palette.text, 0.06),
                                    color: isHead ? layout.color : palette.muted,
                                  }}
                                >
                                  {label}
                                </span>
                              );
                            })}
                            {c.author && <span className="truncate opacity-80">{c.author}</span>}
                            <span className="ml-auto shrink-0 tabular-nums opacity-75">
                              {formatRelativeTime(c.timestamp)}
                            </span>
                          </div>
                        </div>
                      </button>
                      {isExpanded && (
                        <div
                          className="mx-1 mb-1 space-y-1.5 rounded-[4px] px-2.5 py-2 font-mono text-[10px]"
                          style={{
                            backgroundColor: hexWithAlpha(palette.bg, 0.45),
                            border: `1px solid ${hexWithAlpha(palette.border, 0.25)}`,
                            color: palette.muted,
                          }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate opacity-80">{c.hash.slice(0, 16)}</span>
                            <button
                              type="button"
                              onClick={() => onCopyText(c.shortHash, `Copied ${c.shortHash}`)}
                              className="flex shrink-0 cursor-pointer items-center gap-1 hover:underline"
                              style={{ color: palette.accent }}
                            >
                              <Copy className="h-2.5 w-2.5" />
                              <span>Copy hash</span>
                            </button>
                          </div>
                          {isLoadingStats ? (
                            <div className="flex items-center gap-1.5 py-1 opacity-70">
                              <Loader2 className="h-2.5 w-2.5 animate-spin" />
                              <span>Loading changed files…</span>
                            </div>
                          ) : stats && stats.length > 0 ? (
                            <div className="space-y-0.5 border-t pt-1.5" style={{ borderColor: hexWithAlpha(palette.border, 0.22) }}>
                              {stats.slice(0, 15).map((st) => (
                                <div key={st.path} className="flex items-center justify-between gap-2">
                                  <span className="truncate" style={{ color: palette.text }} title={st.path}>
                                    {st.path}
                                  </span>
                                  <span className="shrink-0 tabular-nums">
                                    {st.binary ? (
                                      <span className="opacity-60">bin</span>
                                    ) : (
                                      <>
                                        <span className="text-emerald-400">+{st.additions}</span>{' '}
                                        <span className="text-rose-400">-{st.deletions}</span>
                                      </>
                                    )}
                                  </span>
                                </div>
                              ))}
                              {stats.length > 15 && (
                                <div className="pt-0.5 opacity-60">+{stats.length - 15} more files</div>
                              )}
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : filteredCommits.length === 0 ? (
            <div className="flex flex-col items-center gap-1.5 py-8 text-[11px]" style={{ color: palette.muted }}>
              <History className="h-4 w-4 opacity-50" />
              <span>No matching commits</span>
            </div>
          ) : (
            <div>
              {visibleLocal.map((c, idx) => {
                const layout = localGraph[idx];
                const isPushed = gitState.pushedCommitIds.includes(c.id);
                const isExpanded = expandedCommitId === c.id;
                return (
                  <div key={c.id}>
                    <button
                      type="button"
                      onClick={() => onToggleExpandCommit(isExpanded ? null : c.id)}
                      className="flex min-h-[44px] w-full cursor-pointer items-center gap-1.5 rounded-[4px] pr-1.5 pl-0.5 text-left transition-colors hover:bg-[var(--mf-hover)]"
                      style={{
                        backgroundColor: isExpanded ? hexWithAlpha(palette.surface, 0.55) : 'transparent',
                      }}
                    >
                      <CommitGraphSvg layout={layout} isMerge={Boolean(c.mergeFrom)} bgColor={palette.sidebarBg} />
                      <div className="min-w-0 flex-1 py-1">
                        <div className="flex items-center gap-1.5">
                          {c.mergeFrom && <GitMerge className="h-3 w-3 shrink-0 text-purple-400" />}
                          <span className="truncate text-[11.5px] font-medium leading-tight" style={{ color: palette.text }}>
                            {c.message}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[9.5px]" style={{ color: palette.muted }}>
                          <span style={{ color: isPushed ? '#10B981' : palette.accent }}>{c.shortHash}</span>
                          <span
                            className="truncate rounded px-1 text-[9px]"
                            style={{ backgroundColor: hexWithAlpha(palette.text, 0.06), color: palette.muted }}
                          >
                            {c.branch}
                          </span>
                          <span className="tabular-nums">
                            {c.changedFiles.length}f
                          </span>
                          <span className="ml-auto shrink-0 tabular-nums opacity-75">
                            {formatRelativeTime(c.timestamp)}
                          </span>
                        </div>
                      </div>
                    </button>
                    {isExpanded && (
                      <div
                        className="mx-1 mb-1 space-y-1 rounded-[4px] px-2.5 py-1.5 font-mono text-[10px]"
                        style={{
                          backgroundColor: hexWithAlpha(palette.bg, 0.45),
                          border: `1px solid ${hexWithAlpha(palette.border, 0.25)}`,
                        }}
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
                );
              })}
            </div>
          )}

          {(canShowMoreLocal || canLoadMoreDisk) && (
            <div className="mt-2 flex justify-center px-1">
              <button
                type="button"
                disabled={diskCommitsLoading}
                onClick={() => {
                  if (canShowMoreLocal) setVisibleCount((n) => n + PAGE_STEP);
                  else onLoadMoreDiskCommits?.();
                }}
                className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[5px] py-1.5 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover)] disabled:opacity-50"
                style={{
                  border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                  color: palette.accent,
                }}
              >
                {diskCommitsLoading && <Loader2 className="h-3 w-3 animate-spin" />}
                <span>
                  {canShowMoreLocal
                    ? `Show more (${totalAvailable - totalShown} remaining)`
                    : 'Load older commits…'}
                </span>
              </button>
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
  remoteBranches?: string[];
  newBranchName: string;
  onNewBranchNameChange: (val: string) => void;
  onCreateBranchSubmit: () => void;
  onSwitchBranch: (name: string) => void;
  onMergeBranch?: (sourceBranch: string) => Promise<void> | void;
  onDeleteBranch: (name: string) => void;
  gitBusy: boolean;
  palette: ThemePalette;
  isDiskRepo?: boolean;
}

export const GitBranchesTab: React.FC<GitBranchesTabProps> = React.memo(
  ({
    gitState,
    otherBranches,
    remoteBranches = [],
    newBranchName,
    onNewBranchNameChange,
    onCreateBranchSubmit,
    onSwitchBranch,
    onMergeBranch,
    onDeleteBranch,
    gitBusy,
    palette,
    isDiskRepo = false,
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
            const commitsOnBranch = isDiskRepo ? null : getBranchCommitCount(gitState, b);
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
                    {commitsOnBranch !== null && (
                      <div className="font-mono text-[9.5px] tabular-nums" style={{ color: palette.muted }}>
                        {commitsOnBranch} commit{commitsOnBranch === 1 ? '' : 's'}
                      </div>
                    )}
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

        {remoteBranches.length > 0 && (
          <div className="mt-3 space-y-1">
            <div className="px-0.5 pb-0.5 text-[10px] font-medium uppercase tracking-wider opacity-65" style={{ color: palette.muted }}>
              Remote ({remoteBranches.length})
            </div>
            {remoteBranches.map((b) => (
              <div
                key={`remote_${b}`}
                className="flex items-center justify-between gap-2 rounded-[5px] px-2 py-2 transition-colors"
                style={{
                  backgroundColor: hexWithAlpha(palette.bg, 0.25),
                  border: `1px solid ${hexWithAlpha(palette.border, 0.24)}`,
                }}
              >
                <button
                  type="button"
                  disabled={gitBusy}
                  onClick={() => onSwitchBranch(b)}
                  title={`Checkout '${b}' as a local tracking branch`}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left disabled:opacity-50"
                >
                  <Globe className="h-3.5 w-3.5 shrink-0 opacity-70" style={{ color: palette.muted }} />
                  <div className="min-w-0">
                    <div className="truncate font-mono text-[11.5px] font-medium" style={{ color: palette.text }}>
                      {b}
                    </div>
                    <div className="font-mono text-[9.5px]" style={{ color: palette.muted }}>
                      remote · click to track
                    </div>
                  </div>
                </button>

                {onMergeBranch && (
                  <button
                    type="button"
                    disabled={gitBusy}
                    onClick={() => void onMergeBranch(b)}
                    title={`Merge '${b}' into '${gitState.branch}'`}
                    className="flex shrink-0 cursor-pointer items-center gap-1 rounded-[4px] px-1.5 py-1 text-[10px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)] disabled:opacity-40"
                    style={{ color: palette.accent, border: `1px solid ${hexWithAlpha(palette.accent, 0.25)}` }}
                  >
                    <GitMerge className="h-3 w-3" />
                    <span>Merge</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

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
