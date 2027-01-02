/**
 * @file src/components/GitPanel.tsx
 * @description Source Control sidebar panel composing GitHeaderDrawers, GitCommitComposer,
 * GitHistoryTab, GitBranchesTab, and GitDiffModal.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
  FileDiff,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { FileWithPath, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { GitCommitComposer } from './GitCommitComposer';
import {
  computeDiffHunks,
  computeGitStatus,
  DiffHunk,
  getUnpushedCommitCount,
  GitFileStatus,
  LocalGitState,
} from '../utils/localGit';
import { GitHeaderDrawers } from '../features/git/GitHeaderDrawers';
import { GitBranchesTab, GitHistoryTab, gitStatusColor } from '../features/git/GitHistoryAndBranches';
import { AheadBehindCount, CommitFileStat, DiskGitCommit } from '../features/git/gitCommitGraph';
import { GitDiffModal } from '../features/git/GitDiffModal';
import { GitHubProfileCard } from '../features/github/GitHubProfileCard';

export interface CreateRepoPayload {
  repoName: string;
  branch: string;
  remoteUrl: string;
  visibility: 'private' | 'public';
  createGitignore: boolean;
  createReadme: boolean;
}

export interface GitFeedback {
  kind: 'info' | 'success' | 'error';
  message: string;
}

interface GitPanelProps {
  files: FileWithPath[];
  gitState: LocalGitState;
  palette: ThemePalette;
  fontFamily: string;
  isNativeDesktop?: boolean;
  gitBusy?: boolean;
  gitFeedback?: GitFeedback | null;
  diskCommits?: DiskGitCommit[];
  hasMoreDiskCommits?: boolean;
  diskCommitsLoading?: boolean;
  onLoadMoreDiskCommits?: () => void;
  aheadBehind?: AheadBehindCount | null;
  commitStatsCache?: Record<string, CommitFileStat[]>;
  onFetchCommitStats?: (hash: string) => Promise<CommitFileStat[]>;
  onClearFeedback?: () => void;
  onCreateRepo: (payload: CreateRepoPayload) => Promise<void> | void;
  onSetRemote: (remoteUrl: string) => Promise<void> | void;
  onPush: () => Promise<void> | void;
  onPull: () => Promise<void> | void;
  onFetch: () => Promise<void> | void;
  onStagePath: (path: string) => void;
  onUnstagePath: (path: string) => void;
  onStageAll: (paths: string[]) => void;
  onUnstageAll: () => void;
  onCommit: (message: string, opts?: { amend?: boolean; pushAfter?: boolean }) => Promise<void> | void;
  onStash: (message?: string) => void;
  onPopStash: (stashId: string) => void;
  onDropStash: (stashId: string) => void;
  onRevertFile: (status: GitFileStatus) => void;
  onApplyHunkRevert: (fileId: string, nextContent: string) => void;
  onCreateBranch: (name: string) => void;
  onSwitchBranch: (name: string) => void;
  onMergeBranch?: (sourceBranch: string) => Promise<void> | void;
  onResolveConflict?: (path: string, side: 'ours' | 'theirs' | 'both') => void;
  onAbortMerge?: () => Promise<void> | void;
  onDeleteBranch: (name: string) => void;
  onOpenFileById: (fileId: string) => void;
  onToast?: (msg: string) => void;
}

type GitTab = 'changes' | 'history' | 'branches' | 'profile';

const CHANGES_PAGE_SIZE = 60;

export const GitPanel: React.FC<GitPanelProps> = ({
  files,
  gitState,
  palette,
  fontFamily,
  isNativeDesktop = false,
  gitBusy = false,
  gitFeedback = null,
  diskCommits = [],
  hasMoreDiskCommits = false,
  diskCommitsLoading = false,
  onLoadMoreDiskCommits,
  aheadBehind = null,
  commitStatsCache = {},
  onFetchCommitStats,
  onClearFeedback,
  onCreateRepo,
  onSetRemote,
  onPush,
  onPull,
  onFetch,
  onStagePath,
  onUnstagePath,
  onStageAll,
  onUnstageAll,
  onCommit,
  onStash,
  onPopStash,
  onDropStash,
  onRevertFile,
  onApplyHunkRevert,
  onCreateBranch,
  onSwitchBranch,
  onMergeBranch,
  onResolveConflict,
  onAbortMerge,
  onDeleteBranch,
  onOpenFileById,
  onToast,
}) => {
  const [activeTab, setActiveTab] = useState<GitTab>('changes');
  const [diffPath, setDiffPath] = useState<string | null>(null);
  const [stashesOpen, setStashesOpen] = useState(false);
  const [expandedCommitId, setExpandedCommitId] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState('');
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const branchBtnRef = useRef<HTMLButtonElement | null>(null);
  const [newBranchName, setNewBranchName] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [changesFilter, setChangesFilter] = useState('');
  const [stagedVisible, setStagedVisible] = useState(CHANGES_PAGE_SIZE);
  const [unstagedVisible, setUnstagedVisible] = useState(CHANGES_PAGE_SIZE);
  const changesScrollRef = useRef<HTMLDivElement | null>(null);
  const changesSentinelRef = useRef<HTMLDivElement | null>(null);

  // Create Repo & Remote drawers
  const [createRepoOpen, setCreateRepoOpen] = useState(false);
  const [repoNameDraft, setRepoNameDraft] = useState(gitState.repoName || 'mindforge-project');
  const [repoBranchDraft, setRepoBranchDraft] = useState(gitState.branch || 'main');
  const [repoRemoteDraft, setRepoRemoteDraft] = useState(gitState.remoteUrl || '');
  const [repoVisibility, setRepoVisibility] = useState<'private' | 'public'>(gitState.visibility);
  const [createGitignore, setCreateGitignore] = useState(true);
  const [createReadme, setCreateReadme] = useState(false);
  const [remoteEditorOpen, setRemoteEditorOpen] = useState(false);
  const [remoteUrlInput, setRemoteUrlInput] = useState(gitState.remoteUrl);

  const statuses = useMemo(() => computeGitStatus(files, gitState), [files, gitState]);
  const staged = useMemo(() => statuses.filter((s) => s.staged), [statuses]);
  const unstaged = useMemo(() => statuses.filter((s) => !s.staged), [statuses]);
  const filteredStaged = useMemo(() => {
    const q = changesFilter.trim().toLowerCase();
    if (!q) return staged;
    return staged.filter((s) => s.path.toLowerCase().includes(q) || s.name.toLowerCase().includes(q));
  }, [staged, changesFilter]);
  const filteredUnstaged = useMemo(() => {
    const q = changesFilter.trim().toLowerCase();
    if (!q) return unstaged;
    return unstaged.filter((s) => s.path.toLowerCase().includes(q) || s.name.toLowerCase().includes(q));
  }, [unstaged, changesFilter]);
  const visibleStaged = useMemo(() => filteredStaged.slice(0, stagedVisible), [filteredStaged, stagedVisible]);
  const visibleUnstaged = useMemo(() => filteredUnstaged.slice(0, unstagedVisible), [filteredUnstaged, unstagedVisible]);
  const hasMoreChanges = visibleStaged.length < filteredStaged.length || visibleUnstaged.length < filteredUnstaged.length;

  // Infinite scroll for huge change sets (1,500+ files) without freezing the UI
  useEffect(() => {
    const sentinel = changesSentinelRef.current;
    const root = changesScrollRef.current;
    if (activeTab !== 'changes' || !sentinel || !hasMoreChanges) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        if (visibleUnstaged.length < filteredUnstaged.length) {
          setUnstagedVisible((n) => n + CHANGES_PAGE_SIZE);
        }
        if (visibleStaged.length < filteredStaged.length) {
          setStagedVisible((n) => n + CHANGES_PAGE_SIZE);
        }
      },
      { root, rootMargin: '160px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [activeTab, hasMoreChanges, visibleStaged.length, filteredStaged.length, visibleUnstaged.length, filteredUnstaged.length]);
  const unpushedCount = useMemo(() => getUnpushedCommitCount(gitState), [gitState]);
  const conflictPaths = gitState.conflictPaths ?? [];
  const remoteBranches = gitState.remoteBranches ?? [];
  const totalBranchCount = gitState.branches.length + remoteBranches.length;
  const otherBranches = useMemo(
    () => [...gitState.branches.filter((b) => b !== gitState.branch), ...remoteBranches],
    [gitState.branches, gitState.branch, remoteBranches]
  );

  const filteredCommits = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return gitState.commits;
    return gitState.commits.filter(
      (c) =>
        c.message.toLowerCase().includes(q) ||
        c.shortHash.toLowerCase().includes(q) ||
        c.branch.toLowerCase().includes(q) ||
        (c.mergeFrom?.toLowerCase().includes(q) ?? false)
    );
  }, [gitState.commits, historySearch]);

  const filteredBranches = useMemo(() => {
    const q = branchFilter.trim().toLowerCase();
    if (!q) return gitState.branches;
    return gitState.branches.filter((b) => b.toLowerCase().includes(q));
  }, [gitState.branches, branchFilter]);

  const filteredRemoteBranches = useMemo(() => {
    const q = branchFilter.trim().toLowerCase();
    if (!q) return remoteBranches;
    return remoteBranches.filter((b) => b.toLowerCase().includes(q));
  }, [remoteBranches, branchFilter]);

  const activeDiffFile = useMemo(
    () => (diffPath ? statuses.find((s) => s.path === diffPath) ?? null : null),
    [diffPath, statuses]
  );

  const activeHunks = useMemo<DiffHunk[]>(
    () => (activeDiffFile ? computeDiffHunks(activeDiffFile.baseContent, activeDiffFile.workingContent, 3) : []),
    [activeDiffFile]
  );

  const remoteSlug = useMemo(() => {
    if (!gitState.remoteUrl) return null;
    const cleaned = gitState.remoteUrl
      .replace(/\.git$/i, '')
      .replace(/^https?:\/\/[^/]+\//i, '')
      .replace(/^git@[^:]+:/i, '');
    return cleaned || gitState.remoteUrl;
  }, [gitState.remoteUrl]);

  const handleCreateRepoSubmit = () => {
    void onCreateRepo({
      repoName: repoNameDraft.trim().replace(/\s+/g, '-') || 'mindforge-project',
      branch: repoBranchDraft.trim() || 'main',
      remoteUrl: repoRemoteDraft.trim(),
      visibility: repoVisibility,
      createGitignore,
      createReadme,
    });
    setCreateRepoOpen(false);
  };

  const handleCreateBranchSubmit = useCallback(() => {
    const name = newBranchName.trim();
    if (!name) return;
    onCreateBranch(name);
    setNewBranchName('');
    setBranchMenuOpen(false);
  }, [newBranchName, onCreateBranch]);

  const copyText = useCallback(
    (text: string, label = 'Copied') => {
      void navigator.clipboard?.writeText(text);
      onToast?.(label);
    },
    [onToast]
  );

  const historyCount = diskCommits.length > 0 ? diskCommits.length : gitState.commits.length;
  const tabs: Array<{ id: GitTab; label: string; count?: string | number }> = [
    { id: 'changes', label: 'Changes', count: statuses.length },
    { id: 'history', label: 'History', count: historyCount > 0 ? (hasMoreDiskCommits ? `${historyCount}+` : historyCount) : 0 },
    { id: 'branches', label: 'Branches', count: totalBranchCount },
    { id: 'profile', label: 'Profile' },
  ];

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <GitHeaderDrawers
        gitState={gitState}
        palette={palette}
        isNativeDesktop={isNativeDesktop}
        gitBusy={gitBusy}
        unpushedCount={unpushedCount}
        remoteSlug={remoteSlug}
        branchMenuOpen={branchMenuOpen}
        setBranchMenuOpen={setBranchMenuOpen}
        branchBtnRef={branchBtnRef}
        branchFilter={branchFilter}
        setBranchFilter={setBranchFilter}
        filteredBranches={filteredBranches}
        filteredRemoteBranches={filteredRemoteBranches}
        newBranchName={newBranchName}
        setNewBranchName={setNewBranchName}
        onCreateBranchSubmit={handleCreateBranchSubmit}
        onSwitchBranch={onSwitchBranch}
        onMergeBranch={onMergeBranch}
        onDeleteBranch={onDeleteBranch}
        createRepoOpen={createRepoOpen}
        setCreateRepoOpen={setCreateRepoOpen}
        repoNameDraft={repoNameDraft}
        setRepoNameDraft={setRepoNameDraft}
        repoBranchDraft={repoBranchDraft}
        setRepoBranchDraft={setRepoBranchDraft}
        repoRemoteDraft={repoRemoteDraft}
        setRepoRemoteDraft={setRepoRemoteDraft}
        repoVisibility={repoVisibility}
        setRepoVisibility={setRepoVisibility}
        createGitignore={createGitignore}
        setCreateGitignore={setCreateGitignore}
        createReadme={createReadme}
        setCreateReadme={setCreateReadme}
        onCreateRepoSubmit={handleCreateRepoSubmit}
        remoteEditorOpen={remoteEditorOpen}
        setRemoteEditorOpen={setRemoteEditorOpen}
        remoteUrlInput={remoteUrlInput}
        setRemoteUrlInput={setRemoteUrlInput}
        onSetRemote={onSetRemote}
        onFetch={onFetch}
        onPull={onPull}
        onPush={onPush}
        onCopyText={copyText}
        onToast={onToast}
      />

      {/* Merge Conflict Banner */}
      {conflictPaths.length > 0 && (
        <div
          className="shrink-0 space-y-1.5 px-2.5 py-2 text-[11px]"
          style={{ backgroundColor: 'rgba(245, 158, 11, 0.1)', borderBottom: '1px solid rgba(245, 158, 11, 0.3)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-medium text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>
                {conflictPaths.length} merge conflict{conflictPaths.length === 1 ? '' : 's'}
                {gitState.pendingMergeSource ? ` (${gitState.pendingMergeSource})` : ''}
              </span>
            </span>
            {onAbortMerge && (
              <button type="button" onClick={() => void onAbortMerge()} className="cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-medium text-rose-300 hover:bg-rose-500/20">
                Abort
              </button>
            )}
          </div>
          <div className="space-y-1">
            {conflictPaths.map((cp) => {
              const matchedFile = files.find((f) => f.path === cp);
              return (
                <div key={cp} className="flex items-center justify-between gap-1 rounded px-1.5 py-1" style={{ backgroundColor: hexWithAlpha(palette.bg, 0.5) }}>
                  <button
                    type="button"
                    onClick={() => matchedFile && onOpenFileById(matchedFile.id)}
                    className="min-w-0 flex-1 cursor-pointer truncate text-left font-mono text-[10.5px] hover:underline"
                    style={{ color: palette.text }}
                  >
                    {cp.split('/').pop()}
                  </button>
                  {onResolveConflict && (
                    <div className="flex shrink-0 items-center gap-1 text-[10px]">
                      <button type="button" onClick={() => onResolveConflict(cp, 'ours')} className="cursor-pointer rounded px-1.5 py-0.5 hover:bg-[var(--mf-hover-strong)]" style={{ color: palette.accent }}>Ours</button>
                      <button type="button" onClick={() => onResolveConflict(cp, 'theirs')} className="cursor-pointer rounded px-1.5 py-0.5 text-amber-300 hover:bg-[var(--mf-hover-strong)]">Theirs</button>
                      <button type="button" onClick={() => onResolveConflict(cp, 'both')} className="cursor-pointer rounded px-1.5 py-0.5 hover:bg-[var(--mf-hover-strong)]" style={{ color: palette.muted }}>Both</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Segmented Underline Tabs */}
      <div className="flex shrink-0 items-center px-2 text-[11px]" style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.18)}` }}>
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className="relative flex cursor-pointer items-center gap-1 px-2.5 py-2 font-medium transition-colors"
              style={{ color: active ? palette.text : palette.muted }}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && tab.count !== 0 && tab.count !== '0' && (
                <span className="font-mono text-[10px] opacity-60 tabular-nums">
                  {tab.count}
                </span>
              )}
              {active && <span className="absolute right-2 bottom-0 left-2 h-[1.5px] rounded-full" style={{ backgroundColor: palette.text }} />}
            </button>
          );
        })}
        {aheadBehind && (aheadBehind.ahead > 0 || aheadBehind.behind > 0) && (
          <span
            className="ml-auto shrink-0 pr-1 font-mono text-[9.5px] tabular-nums"
            title={`${aheadBehind.ahead} ahead, ${aheadBehind.behind} behind upstream`}
            style={{ color: palette.muted }}
          >
            {aheadBehind.ahead > 0 ? `↑${aheadBehind.ahead}` : ''}
            {aheadBehind.ahead > 0 && aheadBehind.behind > 0 ? ' ' : ''}
            {aheadBehind.behind > 0 ? `↓${aheadBehind.behind}` : ''}
          </span>
        )}
      </div>

      {activeTab === 'profile' && (
        <div className="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto px-2.5 py-2.5">
          <GitHubProfileCard palette={palette} />
        </div>
      )}

      {activeTab === 'changes' && (
        <div ref={changesScrollRef} className="mf-no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 py-2.5 text-xs">
          <GitCommitComposer
            palette={palette}
            stagedCount={staged.length}
            changedCount={statuses.length}
            hasRemote={Boolean(gitState.remoteUrl)}
            lastCommitMessage={gitState.commits[0]?.message}
            gitBusy={gitBusy}
            onCommit={onCommit}
            onStash={onStash}
          />

          {statuses.length > 25 && (
            <div className="relative mb-2.5 shrink-0">
              <Search
                className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 opacity-50"
                style={{ color: palette.muted }}
              />
              <input
                value={changesFilter}
                onChange={(e) => {
                  setChangesFilter(e.target.value);
                  setStagedVisible(CHANGES_PAGE_SIZE);
                  setUnstagedVisible(CHANGES_PAGE_SIZE);
                }}
                placeholder={`Filter ${statuses.length.toLocaleString()} changed files...`}
                className="w-full rounded-[5px] py-1 pr-6 pl-6.5 text-[11px] outline-none placeholder:opacity-50"
                style={{
                  backgroundColor: hexWithAlpha(palette.bg, 0.5),
                  border: `1px solid ${hexWithAlpha(palette.border, 0.38)}`,
                  color: palette.text,
                }}
              />
              {changesFilter && (
                <button
                  type="button"
                  onClick={() => setChangesFilter('')}
                  className="absolute top-1/2 right-1.5 -translate-y-1/2 cursor-pointer opacity-60 hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          )}

          {filteredStaged.length > 0 && (
            <div className="mb-3">
              <div className="mb-1 flex items-center justify-between px-1 text-[10.5px] font-medium" style={{ color: palette.muted }}>
                <span>Staged ({filteredStaged.length.toLocaleString()})</span>
                <button type="button" onClick={onUnstageAll} className="cursor-pointer text-[10px] opacity-80 hover:opacity-100 hover:underline" style={{ color: palette.text }}>
                  Unstage all
                </button>
              </div>
              <div className="space-y-0.5">
                {visibleStaged.map((item) => (
                  <div key={`st_${item.path}`} className="group flex items-center gap-1.5 rounded-[4px] px-1.5 py-1 transition-colors hover:bg-[var(--mf-hover)]">
                    <button type="button" onClick={() => setDiffPath(item.path)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left" title={item.path}>
                      <span className="w-3 shrink-0 font-mono text-[10px] font-bold" style={{ color: gitStatusColor(item.status) }}>{item.status}</span>
                      <span className="truncate text-[11.5px]" style={{ color: palette.text }}>{item.name}</span>
                    </button>
                    <span className="grid shrink-0 grid-cols-2 gap-1 text-right font-mono text-[10px] tabular-nums" style={{ width: '72px' }}>
                      <span style={{ color: item.additions > 0 ? '#10B981' : hexWithAlpha(palette.muted, 0.55) }}>+{item.additions}</span>
                      <span style={{ color: item.deletions > 0 ? '#FB7185' : hexWithAlpha(palette.muted, 0.55) }}>-{item.deletions}</span>
                    </span>
                    <div className="flex shrink-0 items-center justify-end gap-0.5 opacity-70 group-hover:opacity-100" style={{ width: '56px' }}>
                      <button type="button" onClick={() => setDiffPath(item.path)} title="View diff" className="cursor-pointer rounded p-0.5 hover:bg-[var(--mf-hover-strong)]" style={{ color: palette.muted }}><FileDiff className="h-3 w-3" /></button>
                      <button type="button" onClick={() => onUnstagePath(item.path)} title="Unstage file" className="cursor-pointer rounded p-0.5 hover:bg-[var(--mf-hover-strong)]" style={{ color: palette.muted }}><Minus className="h-3 w-3" /></button>
                    </div>
                  </div>
                ))}
              </div>
              {visibleStaged.length < filteredStaged.length && (
                <button
                  type="button"
                  onClick={() => setStagedVisible((n) => n + CHANGES_PAGE_SIZE)}
                  className="mt-1 w-full cursor-pointer rounded-[4px] py-1 text-[10.5px] font-medium hover:bg-[var(--mf-hover)]"
                  style={{ color: palette.accent }}
                >
                  Show more staged ({(filteredStaged.length - visibleStaged.length).toLocaleString()} remaining)
                </button>
              )}
            </div>
          )}

          <div className="mb-3">
            <div className="mb-1 flex items-center justify-between px-1 text-[10.5px] font-medium" style={{ color: palette.muted }}>
              <span>Changes ({filteredUnstaged.length.toLocaleString()})</span>
              {filteredUnstaged.length > 0 && (
                <button type="button" onClick={() => onStageAll(filteredUnstaged.map((u) => u.path))} className="cursor-pointer text-[10px] opacity-80 hover:opacity-100 hover:underline" style={{ color: palette.text }}>
                  Stage all
                </button>
              )}
            </div>
            {filteredUnstaged.length === 0 ? (
              <div className="px-1.5 py-2.5 text-[11px]" style={{ color: palette.muted }}>
                {changesFilter
                  ? 'No changed files match your filter.'
                  : staged.length > 0
                    ? 'All changes staged and ready to commit.'
                    : 'Working tree clean.'}
              </div>
            ) : (
              <div className="space-y-0.5">
                {visibleUnstaged.map((item) => (
                  <div key={`ch_${item.path}`} className="group flex items-center gap-1.5 rounded-[4px] px-1.5 py-1 transition-colors hover:bg-[var(--mf-hover)]">
                    <button type="button" onClick={() => setDiffPath(item.path)} className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left" title={item.path}>
                      <span className="w-3 shrink-0 font-mono text-[10px] font-bold" style={{ color: gitStatusColor(item.status) }}>{item.status}</span>
                      <span className="truncate text-[11.5px]" style={{ color: palette.text }}>{item.name}</span>
                    </button>
                    <span className="grid shrink-0 grid-cols-2 gap-1 text-right font-mono text-[10px] tabular-nums" style={{ width: '72px' }}>
                      <span style={{ color: item.additions > 0 ? '#10B981' : hexWithAlpha(palette.muted, 0.55) }}>+{item.additions}</span>
                      <span style={{ color: item.deletions > 0 ? '#FB7185' : hexWithAlpha(palette.muted, 0.55) }}>-{item.deletions}</span>
                    </span>
                    <div className="flex shrink-0 items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100" style={{ width: '56px' }}>
                      <button type="button" onClick={() => setDiffPath(item.path)} title="Inspect diff & hunks" className="cursor-pointer rounded p-0.5 hover:bg-[var(--mf-hover-strong)]" style={{ color: palette.muted }}><FileDiff className="h-3 w-3" /></button>
                      <button type="button" onClick={() => onRevertFile(item)} title="Discard file changes" className="cursor-pointer rounded p-0.5 hover:bg-[var(--mf-hover-strong)]" style={{ color: '#FB7185' }}><RotateCcw className="h-3 w-3" /></button>
                      <button type="button" onClick={() => onStagePath(item.path)} title="Stage file" className="cursor-pointer rounded p-0.5 hover:bg-[var(--mf-hover-strong)]" style={{ color: '#10B981' }}><Plus className="h-3 w-3" /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {visibleUnstaged.length < filteredUnstaged.length && (
              <div ref={changesSentinelRef} className="mt-1.5 flex justify-center">
                <button
                  type="button"
                  onClick={() => setUnstagedVisible((n) => n + CHANGES_PAGE_SIZE)}
                  className="w-full cursor-pointer rounded-[4px] py-1.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
                  style={{
                    border: `1px solid ${hexWithAlpha(palette.border, 0.32)}`,
                    color: palette.accent,
                  }}
                >
                  Show {Math.min(CHANGES_PAGE_SIZE, filteredUnstaged.length - visibleUnstaged.length)} more ({(filteredUnstaged.length - visibleUnstaged.length).toLocaleString()} remaining)
                </button>
              </div>
            )}
          </div>

          {gitState.stashes.length > 0 && (
            <div className="pt-2" style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.35)}` }}>
              <button type="button" onClick={() => setStashesOpen((v) => !v)} className="mb-1 flex w-full cursor-pointer items-center justify-between px-1 text-[10.5px] font-medium" style={{ color: palette.muted }}>
                <span className="flex items-center gap-1">
                  {stashesOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                  <span>Stashes ({gitState.stashes.length})</span>
                </span>
              </button>
              {stashesOpen && (
                <div className="space-y-1">
                  {gitState.stashes.map((st) => (
                    <div key={st.id} className="flex items-center justify-between gap-1.5 rounded-[5px] px-2 py-1.5" style={{ backgroundColor: hexWithAlpha(palette.surface, 0.5), border: `1px solid ${hexWithAlpha(palette.border, 0.35)}` }}>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] font-medium" style={{ color: palette.text }}>{st.message}</div>
                        <div className="font-mono text-[9.5px] tabular-nums" style={{ color: palette.muted }}>{st.branch} · {st.changedPaths.length} file{st.changedPaths.length === 1 ? '' : 's'}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button type="button" onClick={() => onPopStash(st.id)} title="Pop stash" className="cursor-pointer rounded p-1 hover:bg-[var(--mf-hover-strong)]" style={{ color: palette.accent }}><ArchiveRestore className="h-3 w-3" /></button>
                        <button type="button" onClick={() => onDropStash(st.id)} title="Drop stash" className="cursor-pointer rounded p-1 hover:bg-[var(--mf-hover-strong)]" style={{ color: '#FB7185' }}><Trash2 className="h-3 w-3" /></button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <GitHistoryTab
          gitState={gitState}
          filteredCommits={filteredCommits}
          diskCommits={diskCommits}
          hasMoreDiskCommits={hasMoreDiskCommits}
          diskCommitsLoading={diskCommitsLoading}
          onLoadMoreDiskCommits={onLoadMoreDiskCommits}
          commitStatsCache={commitStatsCache}
          onFetchCommitStats={onFetchCommitStats}
          onSwitchBranch={onSwitchBranch}
          historySearch={historySearch}
          onHistorySearchChange={setHistorySearch}
          expandedCommitId={expandedCommitId}
          onToggleExpandCommit={setExpandedCommitId}
          palette={palette}
          onCopyText={copyText}
        />
      )}

      {activeTab === 'branches' && (
        <GitBranchesTab
          gitState={gitState}
          otherBranches={otherBranches}
          remoteBranches={remoteBranches}
          newBranchName={newBranchName}
          onNewBranchNameChange={setNewBranchName}
          onCreateBranchSubmit={handleCreateBranchSubmit}
          onSwitchBranch={onSwitchBranch}
          onMergeBranch={onMergeBranch}
          onDeleteBranch={onDeleteBranch}
          gitBusy={gitBusy}
          palette={palette}
          isDiskRepo={diskCommits.length > 0}
        />
      )}

      {activeDiffFile && (
        <GitDiffModal
          activeDiffFile={activeDiffFile}
          activeHunks={activeHunks}
          palette={palette}
          fontFamily={fontFamily}
          onClose={() => setDiffPath(null)}
          onOpenFileById={onOpenFileById}
          onStagePath={onStagePath}
          onUnstagePath={onUnstagePath}
          onApplyHunkRevert={onApplyHunkRevert}
        />
      )}

      {gitFeedback && (
        <div
          role="status"
          aria-live="polite"
          className="mf-tooltip-pop pointer-events-auto absolute right-2.5 bottom-2.5 left-2.5 z-20 flex items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-[10.5px] leading-snug backdrop-blur-md"
          style={{
            backgroundColor: gitFeedback.kind === 'error' ? hexWithAlpha('#1F0D14', 0.94) : gitFeedback.kind === 'success' ? hexWithAlpha('#0A1F19', 0.94) : hexWithAlpha(palette.sidebarBg, 0.95),
            border: `1px solid ${gitFeedback.kind === 'error' ? 'rgba(244, 63, 94, 0.42)' : gitFeedback.kind === 'success' ? 'rgba(16, 185, 129, 0.38)' : hexWithAlpha(palette.accent, 0.35)}`,
            color: gitFeedback.kind === 'error' ? '#FDA4AF' : gitFeedback.kind === 'success' ? '#6EE7B7' : palette.text,
            boxShadow: '0 8px 22px rgba(0, 0, 0, 0.38)',
          }}
        >
          <span className="min-w-0 flex-1 truncate">{gitFeedback.message}</span>
          {onClearFeedback && (
            <button type="button" onClick={onClearFeedback} className="shrink-0 cursor-pointer opacity-65 transition-opacity hover:opacity-100" aria-label="Dismiss message">
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
