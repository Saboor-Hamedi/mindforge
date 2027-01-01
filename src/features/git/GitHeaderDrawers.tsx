/**
 * @file src/features/git/GitHeaderDrawers.tsx
 * @description Branch switcher popover, remote sync strip, Initialize Repository drawer,
 * and Remote URL / gh CLI helper drawer extracted from GitPanel.
 */
import React from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  Copy,
  FolderGit2,
  GitBranch,
  GitMerge,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { DropdownContainer } from '../../components/ui';
import { LocalGitState } from '../../utils/localGit';

interface GitHeaderDrawersProps {
  gitState: LocalGitState;
  palette: ThemePalette;
  isNativeDesktop: boolean;
  gitBusy: boolean;
  unpushedCount: number;
  remoteSlug: string | null;
  branchMenuOpen: boolean;
  setBranchMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  branchBtnRef: React.RefObject<HTMLButtonElement | null>;
  branchFilter: string;
  setBranchFilter: (v: string) => void;
  filteredBranches: string[];
  filteredRemoteBranches?: string[];
  newBranchName: string;
  setNewBranchName: (v: string) => void;
  onCreateBranchSubmit: () => void;
  onSwitchBranch: (name: string) => void;
  onMergeBranch?: (sourceBranch: string) => Promise<void> | void;
  onDeleteBranch: (name: string) => void;
  createRepoOpen: boolean;
  setCreateRepoOpen: React.Dispatch<React.SetStateAction<boolean>>;
  repoNameDraft: string;
  setRepoNameDraft: (v: string) => void;
  repoBranchDraft: string;
  setRepoBranchDraft: (v: string) => void;
  repoRemoteDraft: string;
  setRepoRemoteDraft: (v: string) => void;
  repoVisibility: 'private' | 'public';
  setRepoVisibility: (v: 'private' | 'public') => void;
  createGitignore: boolean;
  setCreateGitignore: (v: boolean) => void;
  createReadme: boolean;
  setCreateReadme: (v: boolean) => void;
  onCreateRepoSubmit: () => void;
  remoteEditorOpen: boolean;
  setRemoteEditorOpen: React.Dispatch<React.SetStateAction<boolean>>;
  remoteUrlInput: string;
  setRemoteUrlInput: (v: string) => void;
  onSetRemote: (url: string) => Promise<void> | void;
  onFetch: () => Promise<void> | void;
  onPull: () => Promise<void> | void;
  onPush: () => Promise<void> | void;
  onCopyText: (text: string, label?: string) => void;
  onToast?: (msg: string) => void;
}

export const GitHeaderDrawers: React.FC<GitHeaderDrawersProps> = (props) => {
  const {
    gitState,
    palette,
    isNativeDesktop,
    gitBusy,
    unpushedCount,
    remoteSlug,
    branchMenuOpen,
    setBranchMenuOpen,
    branchBtnRef,
    branchFilter,
    setBranchFilter,
    filteredBranches,
    filteredRemoteBranches = [],
    newBranchName,
    setNewBranchName,
    onCreateBranchSubmit,
    onSwitchBranch,
    onMergeBranch,
    onDeleteBranch,
    createRepoOpen,
    setCreateRepoOpen,
    repoNameDraft,
    setRepoNameDraft,
    repoBranchDraft,
    setRepoBranchDraft,
    repoRemoteDraft,
    setRepoRemoteDraft,
    repoVisibility,
    setRepoVisibility,
    createGitignore,
    setCreateGitignore,
    createReadme,
    setCreateReadme,
    onCreateRepoSubmit,
    remoteEditorOpen,
    setRemoteEditorOpen,
    remoteUrlInput,
    setRemoteUrlInput,
    onSetRemote,
    onFetch,
    onPull,
    onPush,
    onCopyText,
    onToast,
  } = props;

  return (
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
            className="flex h-6 cursor-pointer items-center gap-1 rounded-[5px] px-1.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
            style={{
              color: createRepoOpen ? palette.text : palette.muted,
              backgroundColor: createRepoOpen
                ? hexWithAlpha(palette.text, palette.isLight ? 0.08 : 0.09)
                : 'transparent',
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
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] transition-colors hover:bg-[var(--mf-hover)]"
            style={{
              color: remoteEditorOpen ? palette.text : palette.muted,
              backgroundColor: remoteEditorOpen
                ? hexWithAlpha(palette.text, palette.isLight ? 0.08 : 0.09)
                : 'transparent',
            }}
          >
            <Globe className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={gitBusy}
            onClick={() => void onFetch()}
            data-tooltip="Fetch all remotes (--prune)"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[5px] transition-colors hover:bg-[var(--mf-hover)] disabled:opacity-40"
            style={{ color: palette.muted }}
          >
            <RefreshCw className={`h-3 w-3 ${gitBusy ? 'animate-spin' : ''}`} />
          </button>
        </div>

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
                <span>Branches ({gitState.branches.length + (gitState.remoteBranches?.length ?? 0)})</span>
                <span>HEAD → {gitState.branch}</span>
              </div>
              {gitState.branches.length + (gitState.remoteBranches?.length ?? 0) > 4 && (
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
                  if (e.key === 'Enter') onCreateBranchSubmit();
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
                onClick={onCreateBranchSubmit}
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
                  backgroundColor: isCurrent
                    ? hexWithAlpha(palette.text, palette.isLight ? 0.065 : 0.075)
                    : 'transparent',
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
                  {isCurrent && <Check className="h-3 w-3 shrink-0" style={{ color: palette.accent }} />}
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
                        className="cursor-pointer rounded-[3px] p-0.5 hover:bg-[var(--mf-hover-strong)]"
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
          {filteredRemoteBranches.length > 0 && (
            <div className="mt-1 pt-1" style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.25)}` }}>
              <div className="px-2 py-0.5 text-[9.5px] font-medium uppercase tracking-wider opacity-60" style={{ color: palette.muted }}>
                Remote ({filteredRemoteBranches.length})
              </div>
              {filteredRemoteBranches.map((b) => (
                <div
                  key={`remote_${b}`}
                  className="mf-menu-row group flex items-center justify-between gap-1 rounded-[4px] px-2 py-1 font-mono text-[11px]"
                  style={{ color: hexWithAlpha(palette.text, 0.8) }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSwitchBranch(b);
                      setBranchMenuOpen(false);
                    }}
                    title={`Checkout remote branch '${b}' as a local tracking branch`}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                  >
                    <Globe className="h-3 w-3 shrink-0 opacity-65" style={{ color: palette.muted }} />
                    <span className="truncate">{b}</span>
                  </button>
                  {onMergeBranch && (
                    <button
                      type="button"
                      onClick={() => {
                        void onMergeBranch(b);
                        setBranchMenuOpen(false);
                      }}
                      title={`Merge '${b}' into '${gitState.branch}'`}
                      className="shrink-0 cursor-pointer rounded-[3px] p-0.5 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-[var(--mf-hover-strong)]"
                      style={{ color: palette.accent }}
                    >
                      <GitMerge className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {filteredBranches.length === 0 && filteredRemoteBranches.length === 0 && (
            <div className="px-2 py-2 text-center text-[10.5px] opacity-65" style={{ color: palette.muted }}>
              No matching branches
            </div>
          )}
        </DropdownContainer>
      </div>

      {/* Remote Sync Strip */}
      <div
        className="flex items-center justify-between gap-1.5 rounded-[5px] px-2 py-1 text-[10.5px]"
        style={{
          backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.03 : 0.035),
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
          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: remoteSlug ? '#10B981' : hexWithAlpha(palette.muted, 0.45) }} />
          <span className="truncate font-mono text-[10.5px]">{remoteSlug || `${gitState.repoName} · local`}</span>
        </button>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            disabled={gitBusy}
            onClick={() => void onPull()}
            data-tooltip={isNativeDesktop ? `git pull ${gitState.remoteName} ${gitState.branch}` : 'Pull from remote'}
            className="flex cursor-pointer items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)] disabled:opacity-40"
            style={{ color: palette.muted }}
          >
            <ArrowDownToLine className="h-3 w-3" />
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
            className="flex cursor-pointer items-center gap-1 rounded-[4px] px-2 py-0.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)] disabled:opacity-40"
            style={{
              backgroundColor: unpushedCount > 0
                ? hexWithAlpha(palette.text, palette.isLight ? 0.09 : 0.11)
                : 'transparent',
              color: unpushedCount > 0 ? palette.text : palette.muted,
            }}
          >
            {gitBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <ArrowUpFromLine className="h-3 w-3" />}
            <span>Push</span>
            {unpushedCount > 0 && <span className="font-mono tabular-nums">↑{unpushedCount}</span>}
          </button>
        </div>
      </div>

      {/* Create / Init Repo Drawer */}
      {createRepoOpen && (
        <div className="space-y-2 rounded-md p-2.5 text-[11px]" style={{ backgroundColor: palette.surface, border: `1px solid ${hexWithAlpha(palette.border, 0.55)}` }}>
          <div className="flex items-center justify-between">
            <span className="font-medium" style={{ color: palette.text }}>Initialize Repository</span>
            <button type="button" onClick={() => setCreateRepoOpen(false)} className="cursor-pointer opacity-60 hover:opacity-100" style={{ color: palette.muted }}>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-1.5">
            <input value={repoNameDraft} onChange={(e) => setRepoNameDraft(e.target.value)} placeholder="Repository name" className="w-full rounded-[4px] px-2 py-1 font-mono text-[11px] outline-none" style={{ backgroundColor: palette.bg, border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`, color: palette.text }} />
            <div className="grid grid-cols-2 gap-1.5">
              <input value={repoBranchDraft} onChange={(e) => setRepoBranchDraft(e.target.value)} placeholder="main" className="rounded-[4px] px-2 py-1 font-mono text-[11px] outline-none" style={{ backgroundColor: palette.bg, border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`, color: palette.text }} />
              <div className="grid grid-cols-2 rounded-[4px] p-0.5" style={{ backgroundColor: palette.bg, border: `1px solid ${hexWithAlpha(palette.border, 0.45)}` }}>
                {(['private', 'public'] as const).map((vis) => (
                  <button
                    key={vis}
                    type="button"
                    onClick={() => setRepoVisibility(vis)}
                    className="flex cursor-pointer items-center justify-center gap-1 rounded-[3px] px-1 py-0.5 text-[10px] font-medium capitalize transition-colors"
                    style={{ backgroundColor: repoVisibility === vis ? palette.surface : 'transparent', color: repoVisibility === vis ? palette.text : palette.muted }}
                  >
                    {vis === 'private' ? <Lock className="h-2.5 w-2.5" /> : <Globe className="h-2.5 w-2.5" />}
                    {vis}
                  </button>
                ))}
              </div>
            </div>
            <input value={repoRemoteDraft} onChange={(e) => setRepoRemoteDraft(e.target.value)} placeholder="https://github.com/you/repo.git" className="w-full rounded-[4px] px-2 py-1 font-mono text-[10.5px] outline-none" style={{ backgroundColor: palette.bg, border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`, color: palette.text }} />
            <div className="flex items-center gap-3 pt-0.5 text-[10.5px]" style={{ color: palette.muted }}>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" checked={createGitignore} onChange={(e) => setCreateGitignore(e.target.checked)} className="accent-current" />
                <span>.gitignore</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" checked={createReadme} onChange={(e) => setCreateReadme(e.target.checked)} className="accent-current" />
                <span>README.md</span>
              </label>
            </div>
          </div>
          <button
            type="button"
            onClick={onCreateRepoSubmit}
            className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[5px] py-1.5 text-[11px] font-medium transition-opacity hover:opacity-90"
            style={{ backgroundColor: palette.accent, color: palette.bg }}
          >
            <FolderGit2 className="h-3.5 w-3.5" />
            <span>Initialize Repository</span>
          </button>
        </div>
      )}

      {/* Remote URL Drawer */}
      {remoteEditorOpen && (
        <div className="space-y-2 rounded-md p-2.5 text-[11px]" style={{ backgroundColor: palette.surface, border: `1px solid ${hexWithAlpha(palette.border, 0.55)}` }}>
          <div className="flex items-center justify-between">
            <span className="font-medium" style={{ color: palette.text }}>Remote ({gitState.remoteName})</span>
            <button type="button" onClick={() => setRemoteEditorOpen(false)} className="cursor-pointer opacity-60 hover:opacity-100" style={{ color: palette.muted }}>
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
              style={{ backgroundColor: palette.bg, border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`, color: palette.text }}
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
            <span className="truncate font-mono">gh repo create {gitState.repoName} --{gitState.visibility} --push</span>
            <button
              type="button"
              onClick={() => onCopyText(`gh repo create ${gitState.repoName} --${gitState.visibility} --source=. --remote=origin --push`, 'Copied gh CLI command')}
              className="flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[var(--mf-hover)]"
              style={{ color: palette.accent }}
            >
              <Copy className="h-2.5 w-2.5" />
              <span>Copy</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
