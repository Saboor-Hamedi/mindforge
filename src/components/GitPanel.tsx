import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileDiff,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  Globe,
  History,
  Loader2,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { FileWithPath, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { DropdownContainer } from './ui';
import {
  computeDiffHunks,
  computeGitStatus,
  DiffHunk,
  getBranchCommitCount,
  getUnpushedCommitCount,
  GitFileStatus,
  LocalGitState,
  revertSingleHunk,
} from '../utils/localGit';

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

type GitTab = 'changes' | 'history' | 'branches';

const COMMIT_PREFIXES = ['feat:', 'fix:', 'refactor:', 'chore:'];

export const GitPanel: React.FC<GitPanelProps> = ({
  files,
  gitState,
  palette,
  fontFamily,
  isNativeDesktop = false,
  gitBusy = false,
  gitFeedback = null,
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
  const [commitMsg, setCommitMsg] = useState('');
  const [amendMode, setAmendMode] = useState(false);
  const [diffPath, setDiffPath] = useState<string | null>(null);
  const [stashesOpen, setStashesOpen] = useState(false);
  const [expandedCommitId, setExpandedCommitId] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState('');
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const branchBtnRef = useRef<HTMLButtonElement | null>(null);
  const [newBranchName, setNewBranchName] = useState('');
  const [branchFilter, setBranchFilter] = useState('');

  // Create Repo drawer state
  const [createRepoOpen, setCreateRepoOpen] = useState(false);
  const [repoNameDraft, setRepoNameDraft] = useState(gitState.repoName || 'mindforge-project');
  const [repoBranchDraft, setRepoBranchDraft] = useState(gitState.branch || 'main');
  const [repoRemoteDraft, setRepoRemoteDraft] = useState(gitState.remoteUrl || '');
  const [repoVisibility, setRepoVisibility] = useState<'private' | 'public'>(gitState.visibility);
  const [createGitignore, setCreateGitignore] = useState(true);
  const [createReadme, setCreateReadme] = useState(false);

  // Remote config drawer state
  const [remoteEditorOpen, setRemoteEditorOpen] = useState(false);
  const [remoteUrlInput, setRemoteUrlInput] = useState(gitState.remoteUrl);

  const statuses = useMemo(() => computeGitStatus(files, gitState), [files, gitState]);
  const staged = useMemo(() => statuses.filter((s) => s.staged), [statuses]);
  const unstaged = useMemo(() => statuses.filter((s) => !s.staged), [statuses]);
  const unpushedCount = useMemo(() => getUnpushedCommitCount(gitState), [gitState]);
  const conflictPaths = gitState.conflictPaths ?? [];
  const otherBranches = useMemo(
    () => gitState.branches.filter((b) => b !== gitState.branch),
    [gitState.branches, gitState.branch]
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

  const activeDiffFile = useMemo(
    () => (diffPath ? statuses.find((s) => s.path === diffPath) ?? null : null),
    [diffPath, statuses]
  );

  const activeHunks = useMemo<DiffHunk[]>(() => {
    if (!activeDiffFile) return [];
    return computeDiffHunks(activeDiffFile.baseContent, activeDiffFile.workingContent, 3);
  }, [activeDiffFile]);

  const remoteSlug = useMemo(() => {
    if (!gitState.remoteUrl) return null;
    const cleaned = gitState.remoteUrl
      .replace(/\.git$/i, '')
      .replace(/^https?:\/\/[^/]+\//i, '')
      .replace(/^git@[^:]+:/i, '');
    return cleaned || gitState.remoteUrl;
  }, [gitState.remoteUrl]);

  const handleCommitSubmit = (pushAfter = false) => {
    const trimmed = commitMsg.trim();
    if (!trimmed) return;
    if (!amendMode && statuses.length === 0) return;
    void onCommit(trimmed, { amend: amendMode, pushAfter });
    setCommitMsg('');
    setAmendMode(false);
  };

  const handleCreateRepoSubmit = () => {
    const cleanName = repoNameDraft.trim().replace(/\s+/g, '-') || 'mindforge-project';
    void onCreateRepo({
      repoName: cleanName,
      branch: repoBranchDraft.trim() || 'main',
      remoteUrl: repoRemoteDraft.trim(),
      visibility: repoVisibility,
      createGitignore,
      createReadme,
    });
    setCreateRepoOpen(false);
  };

  const handleCreateBranchSubmit = () => {
    const name = newBranchName.trim();
    if (!name) return;
    onCreateBranch(name);
    setNewBranchName('');
    setBranchMenuOpen(false);
  };

  const copyText = (text: string, label = 'Copied') => {
    void navigator.clipboard?.writeText(text);
    onToast?.(label);
  };

  const statusColor = (s: GitFileStatus['status']) =>
    s === 'A' ? '#10B981' : s === 'D' ? '#F43F5E' : '#F59E0B';

  const tabs: Array<{ id: GitTab; label: string; count?: number }> = [
    { id: 'changes', label: 'Changes', count: statuses.length },
    { id: 'history', label: 'History', count: gitState.commits.length },
    { id: 'branches', label: 'Branches', count: gitState.branches.length },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Header: Active branch, Repo/Remote controls & Fetch */}
      <div
        className="shrink-0 space-y-2 px-2.5 pt-2.5 pb-2"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.35)}` }}
      >
        <div className="relative flex items-center justify-between gap-1.5">
          <button
            ref={branchBtnRef}
            type="button"
            onClick={() => setBranchMenuOpen((v) => !v)}
            className="mf-menu-row flex min-w-0 cursor-pointer items-center gap-1.5 rounded-[5px] px-1.5 py-1 text-[11.5px] font-medium"
            style={{
              color: palette.text,
              backgroundColor: branchMenuOpen ? hexWithAlpha(palette.text, 0.08) : 'transparent',
            }}
            title={`Active branch: ${gitState.branch} — click to switch, create, or merge`}
          >
            <GitBranch className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
            <span className="truncate font-mono">{gitState.branch}</span>
            <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
          </button>

          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => {
                setRepoNameDraft(gitState.repoName || 'mindforge-project');
                setRepoBranchDraft(gitState.branch || 'main');
                setRepoRemoteDraft(gitState.remoteUrl || '');
                setCreateRepoOpen((v) => !v);
                setRemoteEditorOpen(false);
              }}
              data-tooltip="Init / Create Repository"
              className="flex h-6 cursor-pointer items-center gap-1 rounded-[5px] px-1.5 text-[10.5px] font-medium transition-colors hover:bg-white/[0.06]"
              style={{
                color: createRepoOpen ? palette.accent : palette.muted,
                backgroundColor: createRepoOpen ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
              }}
            >
              <FolderGit2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setRemoteUrlInput(gitState.remoteUrl);
                setRemoteEditorOpen((v) => !v);
                setCreateRepoOpen(false);
              }}
              data-tooltip={gitState.remoteUrl ? `Remote: ${gitState.remoteUrl}` : 'Connect Git Remote'}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] transition-colors hover:bg-white/[0.06]"
              style={{
                color: remoteEditorOpen || gitState.remoteUrl ? palette.accent : palette.muted,
                backgroundColor: remoteEditorOpen ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
              }}
            >
              <Globe className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={gitBusy}
              onClick={() => void onFetch()}
              data-tooltip="Fetch all remotes (--prune)"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] transition-colors hover:bg-white/[0.06] disabled:opacity-40"
              style={{ color: palette.muted }}
            >
              <RefreshCw className={`h-3 w-3 ${gitBusy ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Branch Switcher + Quick Merge Popover */}
          <DropdownContainer
            open={branchMenuOpen}
            anchorRef={branchBtnRef}
            palette={palette}
            placement="bottom-start"
            width={256}
            maxHeight={210}
            bodyClassName="p-1 space-y-0.5"
            onClose={() => setBranchMenuOpen(false)}
            header={
              <div className="space-y-1.5 px-2 py-1.5">
                <div className="flex items-center justify-between text-[10.5px] font-medium tabular-nums" style={{ color: palette.muted }}>
                  <span>Branches ({gitState.branches.length})</span>
                  <span>HEAD → {gitState.branch}</span>
                </div>
                {gitState.branches.length > 4 && (
                  <input
                    value={branchFilter}
                    onChange={(e) => setBranchFilter(e.target.value)}
                    placeholder="Filter branches..."
                    className="w-full rounded-[4px] bg-transparent px-2 py-1 font-mono text-[10.5px] outline-none placeholder:opacity-50"
                    style={{
                      color: palette.text,
                      backgroundColor: hexWithAlpha(palette.bg, 0.55),
                      border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                    }}
                  />
                )}
              </div>
            }
            footer={
              <div className="flex items-center gap-1.5 p-1.5">
                <input
                  value={newBranchName}
                  onChange={(e) => setNewBranchName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCreateBranchSubmit();
                  }}
                  placeholder="feat/new-branch"
                  className="min-w-0 flex-1 rounded-[4px] bg-transparent px-2 py-1 font-mono text-[11px] outline-none placeholder:opacity-50"
                  style={{
                    color: palette.text,
                    backgroundColor: hexWithAlpha(palette.bg, 0.55),
                    border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                  }}
                />
                <button
                  type="button"
                  onClick={handleCreateBranchSubmit}
                  className="cursor-pointer rounded-[4px] px-2.5 py-1 text-[10.5px] font-medium transition-opacity hover:opacity-90"
                  style={{ backgroundColor: palette.accent, color: palette.bg }}
                >
                  New
                </button>
              </div>
            }
          >
            {filteredBranches.map((b) => {
              const isCurrent = b === gitState.branch;
              return (
                <div
                  key={b}
                  className="mf-menu-row group flex items-center justify-between gap-1 rounded-[4px] px-2 py-1 font-mono text-[11px]"
                  style={{
                    color: isCurrent ? palette.text : hexWithAlpha(palette.text, 0.85),
                    backgroundColor: isCurrent ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSwitchBranch(b);
                      setBranchMenuOpen(false);
                    }}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                  >
                    <span className="truncate">{b}</span>
                    {isCurrent && (
                      <Check className="h-3 w-3 shrink-0" style={{ color: palette.accent }} />
                    )}
                  </button>
                  {!isCurrent && (
                    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                      {onMergeBranch && (
                        <button
                          type="button"
                          onClick={() => {
                            void onMergeBranch(b);
                            setBranchMenuOpen(false);
                          }}
                          title={`Merge '${b}' into '${gitState.branch}'`}
                          className="cursor-pointer rounded-[3px] p-0.5 hover:bg-white/10"
                          style={{ color: palette.accent }}
                        >
                          <GitMerge className="h-3 w-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteBranch(b)}
                        title={`Delete branch ${b}`}
                        className="mf-menu-row-danger cursor-pointer rounded-[3px] p-0.5"
                        style={{ color: '#D47B84' }}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </DropdownContainer>
        </div>

        {/* Remote Sync Strip */}
        <div
          className="flex items-center justify-between gap-1.5 rounded-[5px] px-2 py-1 text-[10.5px]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.48),
            border: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
          }}
        >
          <button
            type="button"
            onClick={() => {
              setRemoteUrlInput(gitState.remoteUrl);
              setRemoteEditorOpen(true);
            }}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left transition-opacity hover:opacity-100"
            style={{ color: remoteSlug ? palette.text : palette.muted }}
            title={gitState.remoteUrl || 'Connect a GitHub or Git remote'}
          >
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: remoteSlug ? '#10B981' : hexWithAlpha(palette.muted, 0.5) }}
            />
            <span className="truncate font-mono text-[10.5px]">
              {remoteSlug || `${gitState.repoName} · local`}
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={gitBusy}
              onClick={() => void onPull()}
              data-tooltip={isNativeDesktop ? `git pull ${gitState.remoteName} ${gitState.branch}` : 'Pull from remote'}
              className="flex cursor-pointer items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-medium transition-colors hover:bg-white/[0.06] disabled:opacity-40"
              style={{ color: palette.text }}
            >
              <ArrowDownToLine className="h-3 w-3" style={{ color: palette.muted }} />
              <span>Pull</span>
            </button>
            <button
              type="button"
              disabled={gitBusy}
              onClick={() => {
                if (!gitState.remoteUrl && !isNativeDesktop) {
                  setRemoteUrlInput(`https://github.com/user/${gitState.repoName}.git`);
                  setRemoteEditorOpen(true);
                  onToast?.('Set a remote URL first, then click Push');
                  return;
                }
                void onPush();
              }}
              data-tooltip={isNativeDesktop ? `git push -u ${gitState.remoteName} ${gitState.branch}` : 'Push commits to remote'}
              className="flex cursor-pointer items-center gap-1 rounded-[4px] px-2 py-0.5 text-[10.5px] font-medium transition-opacity hover:opacity-90 disabled:opacity-40"
              style={{
                backgroundColor: unpushedCount > 0 ? palette.accent : hexWithAlpha(palette.accent, 0.14),
                color: unpushedCount > 0 ? palette.bg : palette.accent,
              }}
            >
              {gitBusy ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <ArrowUpFromLine className="h-3 w-3" />
              )}
              <span>Push</span>
              {unpushedCount > 0 && <span className="font-mono tabular-nums">↑{unpushedCount}</span>}
            </button>
          </div>
        </div>

        {/* Inline Feedback Banner */}
        {gitFeedback && (
          <div
            className="flex items-start justify-between gap-2 rounded-[5px] px-2 py-1.5 text-[10.5px] leading-snug"
            style={{
              backgroundColor:
                gitFeedback.kind === 'error'
                  ? 'rgba(244, 63, 94, 0.12)'
                  : gitFeedback.kind === 'success'
                    ? 'rgba(16, 185, 129, 0.11)'
                    : hexWithAlpha(palette.accent, 0.1),
              border: `1px solid ${
                gitFeedback.kind === 'error'
                  ? 'rgba(244, 63, 94, 0.35)'
                  : gitFeedback.kind === 'success'
                    ? 'rgba(16, 185, 129, 0.3)'
                    : hexWithAlpha(palette.accent, 0.25)
              }`,
              color:
                gitFeedback.kind === 'error'
                  ? '#FDA4AF'
                  : gitFeedback.kind === 'success'
                    ? '#6EE7B7'
                    : palette.text,
            }}
          >
            <span className="min-w-0 flex-1 break-words">{gitFeedback.message}</span>
            {onClearFeedback && (
              <button
                type="button"
                onClick={onClearFeedback}
                className="shrink-0 cursor-pointer opacity-70 hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )}

        {/* Inline Create / Initialize Repository Drawer */}
        {createRepoOpen && (
          <div
            className="space-y-2 rounded-md p-2.5 text-[11px]"
            style={{
              backgroundColor: palette.surface,
              border: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
            }}
          >
            <div className="flex items-center justify-between">
              <span className="font-medium" style={{ color: palette.text }}>
                Initialize Repository
              </span>
              <button
                type="button"
                onClick={() => setCreateRepoOpen(false)}
                className="cursor-pointer opacity-60 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-1.5">
              <input
                value={repoNameDraft}
                onChange={(e) => setRepoNameDraft(e.target.value)}
                placeholder="Repository name"
                className="w-full rounded-[4px] px-2 py-1 font-mono text-[11px] outline-none"
                style={{
                  backgroundColor: palette.bg,
                  border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
                  color: palette.text,
                }}
              />
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  value={repoBranchDraft}
                  onChange={(e) => setRepoBranchDraft(e.target.value)}
                  placeholder="main"
                  className="rounded-[4px] px-2 py-1 font-mono text-[11px] outline-none"
                  style={{
                    backgroundColor: palette.bg,
                    border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
                    color: palette.text,
                  }}
                />
                <div
                  className="grid grid-cols-2 rounded-[4px] p-0.5"
                  style={{
                    backgroundColor: palette.bg,
                    border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                  }}
                >
                  {(['private', 'public'] as const).map((vis) => (
                    <button
                      key={vis}
                      type="button"
                      onClick={() => setRepoVisibility(vis)}
                      className="flex cursor-pointer items-center justify-center gap-1 rounded-[3px] px-1 py-0.5 text-[10px] font-medium capitalize transition-colors"
                      style={{
                        backgroundColor: repoVisibility === vis ? palette.surface : 'transparent',
                        color: repoVisibility === vis ? palette.text : palette.muted,
                      }}
                    >
                      {vis === 'private' ? <Lock className="h-2.5 w-2.5" /> : <Globe className="h-2.5 w-2.5" />}
                      {vis}
                    </button>
                  ))}
                </div>
              </div>
              <input
                value={repoRemoteDraft}
                onChange={(e) => setRepoRemoteDraft(e.target.value)}
                placeholder="https://github.com/you/repo.git"
                className="w-full rounded-[4px] px-2 py-1 font-mono text-[10.5px] outline-none"
                style={{
                  backgroundColor: palette.bg,
                  border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
                  color: palette.text,
                }}
              />
              <div className="flex items-center gap-3 pt-0.5 text-[10.5px]" style={{ color: palette.muted }}>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={createGitignore}
                    onChange={(e) => setCreateGitignore(e.target.checked)}
                    className="accent-current"
                  />
                  <span>.gitignore</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={createReadme}
                    onChange={(e) => setCreateReadme(e.target.checked)}
                    className="accent-current"
                  />
                  <span>README.md</span>
                </label>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCreateRepoSubmit}
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[5px] py-1.5 text-[11px] font-medium transition-opacity hover:opacity-90"
              style={{ backgroundColor: palette.accent, color: palette.bg }}
            >
              <FolderGit2 className="h-3.5 w-3.5" />
              <span>Initialize Repository</span>
            </button>
          </div>
        )}

        {/* Inline Remote URL & GitHub CLI Drawer */}
        {remoteEditorOpen && (
          <div
            className="space-y-2 rounded-md p-2.5 text-[11px]"
            style={{
              backgroundColor: palette.surface,
              border: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
            }}
          >
            <div className="flex items-center justify-between">
              <span className="font-medium" style={{ color: palette.text }}>
                Remote ({gitState.remoteName})
              </span>
              <button
                type="button"
                onClick={() => setRemoteEditorOpen(false)}
                className="cursor-pointer opacity-60 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex items-center gap-1">
              <input
                value={remoteUrlInput}
                onChange={(e) => setRemoteUrlInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    void onSetRemote(remoteUrlInput);
                    setRemoteEditorOpen(false);
                  }
                }}
                placeholder="https://github.com/user/repo.git"
                className="min-w-0 flex-1 rounded-[4px] px-2 py-1 font-mono text-[10.5px] outline-none"
                style={{
                  backgroundColor: palette.bg,
                  border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
                  color: palette.text,
                }}
              />
              <button
                type="button"
                onClick={() => {
                  void onSetRemote(remoteUrlInput);
                  setRemoteEditorOpen(false);
                }}
                className="cursor-pointer rounded-[4px] px-2.5 py-1 text-[10.5px] font-medium"
                style={{ backgroundColor: palette.accent, color: palette.bg }}
              >
                Save
              </button>
            </div>
            <div className="flex items-center justify-between gap-1 text-[10px]" style={{ color: palette.muted }}>
              <span className="truncate font-mono">
                gh repo create {gitState.repoName} --{gitState.visibility} --push
              </span>
              <button
                type="button"
                onClick={() =>
                  copyText(
                    `gh repo create ${gitState.repoName} --${gitState.visibility} --source=. --remote=origin --push`,
                    'Copied gh CLI command'
                  )
                }
                className="flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 hover:bg-white/5"
                style={{ color: palette.accent }}
              >
                <Copy className="h-2.5 w-2.5" />
                <span>Copy</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Merge Conflict Resolution Banner */}
      {conflictPaths.length > 0 && (
        <div
          className="shrink-0 space-y-1.5 px-2.5 py-2 text-[11px]"
          style={{
            backgroundColor: 'rgba(245, 158, 11, 0.1)',
            borderBottom: '1px solid rgba(245, 158, 11, 0.3)',
          }}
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
              <button
                type="button"
                onClick={() => void onAbortMerge()}
                className="cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-medium text-rose-300 hover:bg-rose-500/20"
              >
                Abort
              </button>
            )}
          </div>
          <div className="space-y-1">
            {conflictPaths.map((cp) => {
              const matchedFile = files.find((f) => f.path === cp);
              return (
                <div
                  key={cp}
                  className="flex items-center justify-between gap-1 rounded px-1.5 py-1"
                  style={{ backgroundColor: hexWithAlpha(palette.bg, 0.5) }}
                >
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
                      <button
                        type="button"
                        onClick={() => onResolveConflict(cp, 'ours')}
                        className="cursor-pointer rounded px-1.5 py-0.5 hover:bg-white/10"
                        style={{ color: palette.accent }}
                        title="Keep current branch changes"
                      >
                        Ours
                      </button>
                      <button
                        type="button"
                        onClick={() => onResolveConflict(cp, 'theirs')}
                        className="cursor-pointer rounded px-1.5 py-0.5 text-amber-300 hover:bg-white/10"
                        title="Accept incoming branch changes"
                      >
                        Theirs
                      </button>
                      <button
                        type="button"
                        onClick={() => onResolveConflict(cp, 'both')}
                        className="cursor-pointer rounded px-1.5 py-0.5 hover:bg-white/10"
                        style={{ color: palette.muted }}
                        title="Keep both changes"
                      >
                        Both
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Segmented Underline Tabs */}
      <div
        className="flex shrink-0 items-center px-2 text-[11px]"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.3)}` }}
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className="relative flex cursor-pointer items-center gap-1 px-2.5 py-2 font-medium transition-colors"
              style={{
                color: active ? palette.text : palette.muted,
              }}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && tab.count > 0 && (
                <span
                  className="font-mono text-[10px] tabular-nums"
                  style={{ color: active ? palette.accent : hexWithAlpha(palette.muted, 0.7) }}
                >
                  {tab.count}
                </span>
              )}
              {active && (
                <span
                  className="absolute right-1.5 bottom-0 left-1.5 h-[1.5px] rounded-full"
                  style={{ backgroundColor: palette.accent }}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Changes & Commit Composer */}
      {activeTab === 'changes' && (
        <div className="mf-no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 py-2.5 text-xs">
          {/* Commit Composer */}
          <div className="mb-3 space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-0.5">
                {COMMIT_PREFIXES.map((prefix) => (
                  <button
                    key={prefix}
                    type="button"
                    onClick={() =>
                      setCommitMsg((prev) =>
                        prev.startsWith(prefix)
                          ? prev
                          : `${prefix} ${prev.replace(/^(feat|fix|refactor|chore):\s*/i, '')}`
                      )
                    }
                    className="cursor-pointer rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors hover:bg-white/[0.06]"
                    style={{ color: palette.muted }}
                  >
                    {prefix}
                  </button>
                ))}
              </div>
              {statuses.length > 0 && (
                <button
                  type="button"
                  onClick={() => onStash()}
                  data-tooltip="Stash working changes"
                  className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors hover:bg-white/[0.06]"
                  style={{ color: palette.muted }}
                >
                  <Archive className="h-3 w-3" />
                  <span>Stash</span>
                </button>
              )}
            </div>

            <textarea
              rows={2}
              value={commitMsg}
              onChange={(e) => setCommitMsg(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleCommitSubmit(false);
                }
              }}
              placeholder={amendMode ? 'Amend last commit message...' : 'Commit message (Ctrl+Enter)...'}
              className="w-full resize-none rounded-[5px] px-2.5 py-1.5 text-[11.5px] outline-none placeholder:opacity-50"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, 0.55),
                border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
                color: palette.text,
              }}
            />

            <div className="flex items-center justify-between gap-1.5">
              <label
                className="flex cursor-pointer items-center gap-1.5 text-[10.5px] select-none"
                style={{ color: palette.muted }}
              >
                <input
                  type="checkbox"
                  checked={amendMode}
                  onChange={(e) => {
                    setAmendMode(e.target.checked);
                    if (e.target.checked && !commitMsg.trim() && gitState.commits[0]) {
                      setCommitMsg(gitState.commits[0].message);
                    }
                  }}
                  className="accent-current"
                />
                <span>Amend</span>
              </label>
              <span className="font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
                {staged.length > 0 ? `${staged.length} staged` : `${statuses.length} changed`}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!commitMsg.trim() || (!amendMode && statuses.length === 0) || gitBusy}
                onClick={() => handleCommitSubmit(false)}
                className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[5px] py-1.5 text-[11.5px] font-medium transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                style={{ backgroundColor: palette.accent, color: palette.bg }}
              >
                <Check className="h-3.5 w-3.5" />
                <span>
                  {amendMode
                    ? 'Amend Commit'
                    : `Commit${staged.length > 0 ? ` (${staged.length})` : statuses.length > 0 ? ` (${statuses.length})` : ''}`}
                </span>
              </button>

              {gitState.remoteUrl && (
                <button
                  type="button"
                  disabled={!commitMsg.trim() || (!amendMode && statuses.length === 0) || gitBusy}
                  onClick={() => handleCommitSubmit(true)}
                  data-tooltip="Commit & Push to remote"
                  className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2.5 py-1.5 text-[11px] font-medium transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                  style={{
                    backgroundColor: hexWithAlpha(palette.accent, 0.14),
                    color: palette.accent,
                    border: `1px solid ${hexWithAlpha(palette.accent, 0.25)}`,
                  }}
                >
                  <ArrowUpFromLine className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Staged Changes */}
          {staged.length > 0 && (
            <div className="mb-3">
              <div className="mb-1 flex items-center justify-between px-1 text-[10.5px] font-medium" style={{ color: palette.muted }}>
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
                    className="group flex items-center justify-between gap-1.5 rounded-[4px] px-1.5 py-1 transition-colors hover:bg-white/[0.045]"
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
                    <div className="flex shrink-0 items-center gap-0.5 opacity-70 group-hover:opacity-100">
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

          {/* Unstaged Changes */}
          <div className="mb-3">
            <div className="mb-1 flex items-center justify-between px-1 text-[10.5px] font-medium" style={{ color: palette.muted }}>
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
              <div className="px-1.5 py-2.5 text-[11px]" style={{ color: palette.muted }}>
                {staged.length > 0 ? 'All changes staged and ready to commit.' : 'Working tree clean.'}
              </div>
            ) : (
              <div className="space-y-0.5">
                {unstaged.map((item) => (
                  <div
                    key={`ch_${item.path}`}
                    className="group flex items-center justify-between gap-1.5 rounded-[4px] px-1.5 py-1 transition-colors hover:bg-white/[0.045]"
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
                    <div className="flex shrink-0 items-center gap-0.5 opacity-70 group-hover:opacity-100">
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

          {/* Stashes */}
          {gitState.stashes.length > 0 && (
            <div
              className="pt-2"
              style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.35)}` }}
            >
              <button
                type="button"
                onClick={() => setStashesOpen((v) => !v)}
                className="mb-1 flex w-full cursor-pointer items-center justify-between px-1 text-[10.5px] font-medium"
                style={{ color: palette.muted }}
              >
                <span className="flex items-center gap-1">
                  {stashesOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                  <span>Stashes ({gitState.stashes.length})</span>
                </span>
              </button>
              {stashesOpen && (
                <div className="space-y-1">
                  {gitState.stashes.map((st) => (
                    <div
                      key={st.id}
                      className="flex items-center justify-between gap-1.5 rounded-[5px] px-2 py-1.5"
                      style={{
                        backgroundColor: hexWithAlpha(palette.surface, 0.5),
                        border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] font-medium" style={{ color: palette.text }}>
                          {st.message}
                        </div>
                        <div className="font-mono text-[9.5px] tabular-nums" style={{ color: palette.muted }}>
                          {st.branch} · {st.changedPaths.length} file{st.changedPaths.length === 1 ? '' : 's'}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onPopStash(st.id)}
                          title="Pop stash"
                          className="cursor-pointer rounded p-1 hover:bg-white/10"
                          style={{ color: palette.accent }}
                        >
                          <ArchiveRestore className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDropStash(st.id)}
                          title="Drop stash"
                          className="cursor-pointer rounded p-1 hover:bg-white/10"
                          style={{ color: '#FB7185' }}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Commit History */}
      {activeTab === 'history' && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-2.5 pt-2">
          <div className="relative mb-2 shrink-0">
            <Search
              className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 opacity-50"
              style={{ color: palette.muted }}
            />
            <input
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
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
                        className="rounded-[5px] px-2 py-1.5 transition-colors hover:bg-white/[0.03]"
                        style={{
                          backgroundColor: isExpanded ? hexWithAlpha(palette.surface, 0.65) : 'transparent',
                          border: `1px solid ${hexWithAlpha(palette.border, isExpanded ? 0.45 : 0.25)}`,
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedCommitId(isExpanded ? null : c.id)}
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
                                style={{
                                  backgroundColor: hexWithAlpha(palette.text, 0.06),
                                  color: palette.muted,
                                }}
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
                              onClick={() => copyText(c.shortHash, `Copied ${c.shortHash}`)}
                              className="flex cursor-pointer items-center gap-1 text-[10px] hover:underline"
                              style={{ color: palette.accent }}
                            >
                              <Copy className="h-2.5 w-2.5" />
                              <span>Copy commit hash</span>
                            </button>
                            {c.changedFiles.slice(0, 16).map((cf) => (
                              <div key={cf.path} className="flex items-center justify-between gap-2">
                                <span className="truncate" style={{ color: palette.muted }}>
                                  <span style={{ color: statusColor(cf.status) }}>{cf.status}</span> {cf.path}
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
      )}

      {/* TAB 3: Branches & Merge Manager */}
      {activeTab === 'branches' && (
        <div className="mf-no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 py-2.5 text-xs">
          {/* Create Branch Form */}
          <div className="mb-3 flex items-center gap-1.5">
            <input
              value={newBranchName}
              onChange={(e) => setNewBranchName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreateBranchSubmit();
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
              onClick={handleCreateBranchSubmit}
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
                    <GitBranch
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: isCurrent ? palette.accent : palette.muted }}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-mono text-[11.5px] font-medium" style={{ color: palette.text }}>
                          {b}
                        </span>
                        {isCurrent && (
                          <span
                            className="shrink-0 font-mono text-[9.5px]"
                            style={{ color: palette.accent }}
                          >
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
                          className="flex cursor-pointer items-center gap-1 rounded-[4px] px-1.5 py-1 text-[10px] font-medium transition-colors hover:bg-white/[0.08] disabled:opacity-40"
                          style={{
                            color: palette.accent,
                            border: `1px solid ${hexWithAlpha(palette.accent, 0.25)}`,
                          }}
                        >
                          <GitMerge className="h-3 w-3" />
                          <span>Merge</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteBranch(b)}
                        title={`Delete '${b}'`}
                        className="cursor-pointer rounded-[4px] p-1 opacity-65 transition-opacity hover:bg-white/[0.08] hover:opacity-100"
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
      )}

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
