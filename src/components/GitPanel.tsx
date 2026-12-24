import React, { useMemo, useState } from 'react';
import {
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
  Globe,
  Loader2,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { FileWithPath, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import {
  computeDiffHunks,
  computeGitStatus,
  DiffHunk,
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

interface GitPanelProps {
  files: FileWithPath[];
  gitState: LocalGitState;
  palette: ThemePalette;
  fontFamily: string;
  isNativeDesktop?: boolean;
  gitBusy?: boolean;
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
  onDeleteBranch: (name: string) => void;
  onOpenFileById: (fileId: string) => void;
  onToast?: (msg: string) => void;
}

const COMMIT_PREFIXES = ['feat:', 'fix:', 'refactor:', 'chore:'];

export const GitPanel: React.FC<GitPanelProps> = ({
  files,
  gitState,
  palette,
  fontFamily,
  isNativeDesktop = false,
  gitBusy = false,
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
  onDeleteBranch,
  onOpenFileById,
  onToast,
}) => {
  const [commitMsg, setCommitMsg] = useState('');
  const [amendMode, setAmendMode] = useState(false);
  const [diffPath, setDiffPath] = useState<string | null>(null);
  const [commitsOpen, setCommitsOpen] = useState(true);
  const [stashesOpen, setStashesOpen] = useState(false);
  const [expandedCommitId, setExpandedCommitId] = useState<string | null>(null);
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [newBranchName, setNewBranchName] = useState('');

  // Create Repo modal/sheet state
  const [createRepoOpen, setCreateRepoOpen] = useState(false);
  const [repoNameDraft, setRepoNameDraft] = useState(gitState.repoName || 'mindforge-project');
  const [repoBranchDraft, setRepoBranchDraft] = useState(gitState.branch || 'main');
  const [repoRemoteDraft, setRepoRemoteDraft] = useState(gitState.remoteUrl || '');
  const [repoVisibility, setRepoVisibility] = useState<'private' | 'public'>(gitState.visibility);
  const [createGitignore, setCreateGitignore] = useState(true);
  const [createReadme, setCreateReadme] = useState(false);

  // Remote config popover state
  const [remoteEditorOpen, setRemoteEditorOpen] = useState(false);
  const [remoteUrlInput, setRemoteUrlInput] = useState(gitState.remoteUrl);

  const statuses = useMemo(() => computeGitStatus(files, gitState), [files, gitState]);
  const staged = useMemo(() => statuses.filter((s) => s.staged), [statuses]);
  const unstaged = useMemo(() => statuses.filter((s) => !s.staged), [statuses]);
  const unpushedCount = useMemo(() => getUnpushedCommitCount(gitState), [gitState]);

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
    const cleaned = gitState.remoteUrl.replace(/\.git$/i, '').replace(/^https?:\/\/[^/]+\//i, '').replace(/^git@[^:]+:/i, '');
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

  const copyCommand = (cmd: string) => {
    void navigator.clipboard?.writeText(cmd);
    onToast?.('Copied Git command');
  };

  const statusColor = (s: GitFileStatus['status']) =>
    s === 'A' ? '#10B981' : s === 'D' ? '#F43F5E' : '#F59E0B';

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Top Repository & Branch Control Strip */}
      <div
        className="shrink-0 space-y-2 p-2.5"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.45)}` }}
      >
        <div className="relative flex items-center justify-between gap-1.5">
          <button
            type="button"
            onClick={() => setBranchMenuOpen((v) => !v)}
            className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors hover:bg-white/5"
            style={{ color: palette.text }}
            title={`Branch: ${gitState.branch} (click to switch or create)`}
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
              data-tooltip="Create / Init Repository"
              className="flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium transition-colors hover:bg-white/5"
              style={{
                color: createRepoOpen ? palette.accent : palette.text,
                backgroundColor: createRepoOpen ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
              }}
            >
              <FolderGit2 className="h-3.5 w-3.5" />
              <span>New</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setRemoteUrlInput(gitState.remoteUrl);
                setRemoteEditorOpen((v) => !v);
                setCreateRepoOpen(false);
              }}
              data-tooltip={gitState.remoteUrl ? `Remote: ${gitState.remoteUrl}` : 'Connect Git Remote'}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-white/5"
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
              data-tooltip="Fetch from remote"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-white/5 disabled:opacity-40"
              style={{ color: palette.muted }}
            >
              <RefreshCw className={`h-3 w-3 ${gitBusy ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Branch Switcher Popover */}
          {branchMenuOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setBranchMenuOpen(false)} />
              <div
                className="mf-tooltip-pop absolute top-full left-0 z-30 mt-1 w-56 rounded-xl p-2 shadow-2xl"
                style={{
                  backgroundColor: palette.surface,
                  border: `1px solid ${hexWithAlpha(palette.border, 0.75)}`,
                }}
              >
                <div className="mb-1 px-1 text-[10px] font-medium" style={{ color: palette.muted }}>
                  Branches ({gitState.branches.length})
                </div>
                <div className="max-h-36 space-y-0.5 overflow-y-auto">
                  {gitState.branches.map((b) => (
                    <div
                      key={b}
                      className="group flex items-center justify-between rounded px-2 py-1 font-mono text-[11px] transition-colors hover:bg-white/5"
                      style={{
                        color: b === gitState.branch ? palette.accent : palette.text,
                        backgroundColor: b === gitState.branch ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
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
                        {b === gitState.branch && <Check className="h-3 w-3 shrink-0" />}
                      </button>
                      {b !== gitState.branch && (
                        <button
                          type="button"
                          onClick={() => onDeleteBranch(b)}
                          title={`Delete branch ${b}`}
                          className="cursor-pointer rounded p-0.5 opacity-0 transition-opacity group-hover:opacity-80 hover:!opacity-100"
                          style={{ color: '#FB7185' }}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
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
                    Create
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Inline Create / Initialize Repository Drawer */}
        {createRepoOpen && (
          <div
            className="space-y-2 rounded-lg p-2.5 text-[11px]"
            style={{
              backgroundColor: palette.surface,
              border: `1px solid ${hexWithAlpha(palette.border, 0.65)}`,
            }}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold" style={{ color: palette.text }}>
                Create Git Repository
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
                placeholder="Repository name (e.g. my-app)"
                className="w-full rounded-md px-2 py-1 font-mono text-[11px] outline-none"
                style={{
                  backgroundColor: palette.bg,
                  border: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
                  color: palette.text,
                }}
              />
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  value={repoBranchDraft}
                  onChange={(e) => setRepoBranchDraft(e.target.value)}
                  placeholder="main"
                  className="rounded-md px-2 py-1 font-mono text-[11px] outline-none"
                  style={{
                    backgroundColor: palette.bg,
                    border: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
                    color: palette.text,
                  }}
                />
                <div
                  className="grid grid-cols-2 rounded-md p-0.5"
                  style={{
                    backgroundColor: palette.bg,
                    border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
                  }}
                >
                  {(['private', 'public'] as const).map((vis) => (
                    <button
                      key={vis}
                      type="button"
                      onClick={() => setRepoVisibility(vis)}
                      className="flex cursor-pointer items-center justify-center gap-1 rounded px-1 py-0.5 text-[10px] font-medium capitalize transition-colors"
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
                placeholder="Remote URL (optional: https://github.com/you/repo.git)"
                className="w-full rounded-md px-2 py-1 font-mono text-[10.5px] outline-none"
                style={{
                  backgroundColor: palette.bg,
                  border: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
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
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-md py-1.5 text-[11px] font-semibold transition-opacity hover:opacity-90"
              style={{ backgroundColor: palette.accent, color: palette.bg }}
            >
              <FolderGit2 className="h-3.5 w-3.5" />
              <span>Initialize Repository</span>
            </button>
          </div>
        )}

        {/* Inline Remote URL & GitHub Publish Setup */}
        {remoteEditorOpen && (
          <div
            className="space-y-2 rounded-lg p-2.5 text-[11px]"
            style={{
              backgroundColor: palette.surface,
              border: `1px solid ${hexWithAlpha(palette.border, 0.65)}`,
            }}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold" style={{ color: palette.text }}>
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
                className="min-w-0 flex-1 rounded-md px-2 py-1 font-mono text-[10.5px] outline-none"
                style={{
                  backgroundColor: palette.bg,
                  border: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
                  color: palette.text,
                }}
              />
              <button
                type="button"
                onClick={() => {
                  void onSetRemote(remoteUrlInput);
                  setRemoteEditorOpen(false);
                }}
                className="cursor-pointer rounded-md px-2.5 py-1 text-[10.5px] font-semibold"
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
                  copyCommand(
                    `gh repo create ${gitState.repoName} --${gitState.visibility} --source=. --remote=origin --push`
                  )
                }
                className="flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 hover:bg-white/5"
                style={{ color: palette.accent }}
              >
                <Copy className="h-2.5 w-2.5" />
                <span>Copy CLI</span>
              </button>
            </div>
          </div>
        )}

        {/* Remote Status & Push / Pull Sync Actions */}
        <div
          className="flex items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-[10.5px]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.55),
            border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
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
            title={gitState.remoteUrl || 'Click to connect a remote repository'}
          >
            <Globe className="h-3 w-3 shrink-0" style={{ color: remoteSlug ? palette.accent : palette.muted }} />
            <span className="truncate font-mono text-[10.5px]">
              {remoteSlug || `${gitState.repoName} · no remote`}
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={gitBusy}
              onClick={() => void onPull()}
              data-tooltip={isNativeDesktop ? 'git pull' : 'Pull latest from remote'}
              className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors hover:bg-white/5 disabled:opacity-40"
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
              className="flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-40"
              style={{
                backgroundColor: unpushedCount > 0 ? palette.accent : hexWithAlpha(palette.accent, 0.16),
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

        {/* Conventional Prefix Quick Chips + Commit Composer */}
        <div className="flex items-center justify-between gap-1">
          <div className="flex items-center gap-1">
            {COMMIT_PREFIXES.map((prefix) => (
              <button
                key={prefix}
                type="button"
                onClick={() =>
                  setCommitMsg((prev) =>
                    prev.startsWith(prefix) ? prev : `${prefix} ${prev.replace(/^(feat|fix|refactor|chore):\s*/i, '')}`
                  )
                }
                className="cursor-pointer rounded px-1.5 py-0.5 font-mono text-[10px] transition-colors hover:bg-white/5"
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
              className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors hover:bg-white/5"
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
          placeholder={amendMode ? 'Amend last commit message (Ctrl+Enter)...' : 'Commit message (Ctrl+Enter)...'}
          className="w-full resize-none rounded-lg px-2.5 py-1.5 text-xs outline-none placeholder:opacity-55"
          style={{
            backgroundColor: palette.surface,
            border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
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
            {statuses.length} changed
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!commitMsg.trim() || (!amendMode && statuses.length === 0) || gitBusy}
            onClick={() => handleCommitSubmit(false)}
            className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            style={{ backgroundColor: palette.accent, color: palette.bg }}
          >
            <Check className="h-3.5 w-3.5" />
            <span>
              {amendMode
                ? 'Amend'
                : `Commit${staged.length > 0 ? ` (${staged.length})` : statuses.length > 0 ? ` (${statuses.length})` : ''}`}
            </span>
          </button>

          {gitState.remoteUrl && (
            <button
              type="button"
              disabled={!commitMsg.trim() || (!amendMode && statuses.length === 0) || gitBusy}
              onClick={() => handleCommitSubmit(true)}
              data-tooltip="Commit & Push to remote"
              className="flex cursor-pointer items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, 0.16),
                color: palette.accent,
              }}
            >
              <ArrowUpFromLine className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Changes + Staged + Stashes + Commit History */}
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

        {/* Stashes */}
        {gitState.stashes.length > 0 && (
          <div
            className="mb-3 pt-2"
            style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.4)}` }}
          >
            <button
              type="button"
              onClick={() => setStashesOpen((v) => !v)}
              className="mb-1 flex w-full cursor-pointer items-center justify-between px-1 text-[10.5px] font-semibold"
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
                    className="flex items-center justify-between gap-1.5 rounded-lg px-2 py-1.5"
                    style={{
                      backgroundColor: hexWithAlpha(palette.surface, 0.55),
                      border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11px] font-medium" style={{ color: palette.text }}>
                        {st.message}
                      </div>
                      <div className="font-mono text-[9.5px] tabular-nums" style={{ color: palette.muted }}>
                        {st.branch} · {st.changedPaths.length}f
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
            {gitState.lastSyncedAt && (
              <span className="font-mono text-[9.5px] font-normal" style={{ color: palette.muted }}>
                synced {new Date(gitState.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </button>

          {commitsOpen && (
            <div className="space-y-1.5">
              {gitState.commits.slice(0, 18).map((c) => {
                const isPushed = gitState.pushedCommitIds.includes(c.id);
                const isExpanded = expandedCommitId === c.id;
                return (
                  <div
                    key={c.id}
                    className="rounded-lg px-2 py-1.5 transition-colors"
                    style={{
                      backgroundColor: hexWithAlpha(palette.surface, 0.55),
                      border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedCommitId(isExpanded ? null : c.id)}
                      className="w-full cursor-pointer text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1 font-mono text-[10px]" style={{ color: palette.accent }}>
                          <GitCommitHorizontal className="h-3 w-3 shrink-0" />
                          {c.shortHash}
                          {!isPushed && gitState.remoteUrl && (
                            <span className="text-[9.5px]" style={{ color: palette.muted }}>
                              · local
                            </span>
                          )}
                        </span>
                        <span className="font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
                          {c.changedFiles.length}f · {new Date(c.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11.5px] font-medium" style={{ color: palette.text }}>
                        {c.message}
                      </div>
                    </button>
                    {isExpanded && c.changedFiles.length > 0 && (
                      <div
                        className="mt-1.5 space-y-0.5 pt-1.5 font-mono text-[10px]"
                        style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.35)}` }}
                      >
                        {c.changedFiles.slice(0, 12).map((cf) => (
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
                );
              })}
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
