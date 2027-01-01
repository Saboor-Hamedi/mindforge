import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { FileWithPath, WorkspaceNode } from '../types';
import { CreateRepoPayload } from '../components/GitPanel';
import {
  buildSnapshotFromFiles,
  computeGitStatus,
  createLocalCommit,
  createLocalStash,
  deleteLocalBranch,
  GitFileStatus,
  initLocalRepo,
  loadLocalGitState,
  LocalGitState,
  markCommitsPushed,
  mergeLocalBranch,
  popLocalStash,
  resolveConflictMarkers,
  saveLocalGitState,
  setGitRemote,
} from '../utils/localGit';
import { isTauriRuntime, tauriRunGitCommand } from '../utils/tauriBridge';
import {
  AheadBehindCount,
  CommitFileStat,
  DiskGitCommit,
  getLocalNameFromRemoteBranch,
  GIT_LOG_FORMAT,
  parseAheadBehind,
  parseDiskGitLog,
  parseGitBranchesOutput,
  parseGitNumstat,
} from '../features/git/gitCommitGraph';

const DISK_LOG_PAGE_SIZE = 150;

interface UseGitWorkflowOptions {
  initialFiles: FileWithPath[];
  nodes: WorkspaceNode[];
  files: FileWithPath[];
  visibleFiles: FileWithPath[];
  workspaceRootPath?: string | null;
  createNodeByPath: (kind: 'file' | 'folder', parentId: string | null, rawName: string, initialContent?: string) => void;
  handleChangeFileContent: (fileId: string, nextContent: string, nextCursor?: number, source?: 'primary' | 'split') => void;
  setDeleteTargets: (targets: WorkspaceNode[]) => void;
  setTerminalOpen: (open: boolean) => void;
  appendTerminalEntry: (text: string, kind?: 'output' | 'command' | 'error' | 'info') => void;
  showToast: (msg: string) => void;
}

export function useGitWorkflow({
  initialFiles,
  nodes,
  files,
  visibleFiles,
  workspaceRootPath,
  createNodeByPath,
  handleChangeFileContent,
  setDeleteTargets,
  setTerminalOpen,
  appendTerminalEntry,
  showToast,
}: UseGitWorkflowOptions) {
  const [gitState, setGitState] = useState<LocalGitState>(() => loadLocalGitState(initialFiles));
  const [gitBusy, setGitBusy] = useState(false);
  const [gitFeedback, setGitFeedback] = useState<{ kind: 'info' | 'success' | 'error'; message: string } | null>(null);
  const [diskCommits, setDiskCommits] = useState<DiskGitCommit[]>([]);
  const [diskCommitsLimit, setDiskCommitsLimit] = useState<number>(DISK_LOG_PAGE_SIZE);
  const [hasMoreDiskCommits, setHasMoreDiskCommits] = useState<boolean>(false);
  const [diskCommitsLoading, setDiskCommitsLoading] = useState<boolean>(false);
  const [aheadBehind, setAheadBehind] = useState<AheadBehindCount | null>(null);
  const [commitStatsCache, setCommitStatsCache] = useState<Record<string, CommitFileStat[]>>({});
  const gitRefreshSeqRef = useRef<number>(0);

  // Auto-dismiss inline Git status message after 5 seconds without disturbing layout
  useEffect(() => {
    if (!gitFeedback) return;
    const timer = window.setTimeout(() => setGitFeedback(null), 5000);
    return () => window.clearTimeout(timer);
  }, [gitFeedback]);

  // Persist local Git state whenever commits/staging/branch change
  useEffect(() => {
    saveLocalGitState(gitState);
  }, [gitState]);

  const deferredVisibleFiles = useDeferredValue(visibleFiles);
  const gitStatuses = useMemo(
    () => computeGitStatus(deferredVisibleFiles, gitState),
    [deferredVisibleFiles, gitState]
  );

  const handleStagePath = useCallback((path: string) => {
    setGitState((prev) => ({
      ...prev,
      stagedPaths: prev.stagedPaths.includes(path) ? prev.stagedPaths : [...prev.stagedPaths, path],
    }));
  }, []);

  const handleUnstagePath = useCallback((path: string) => {
    setGitState((prev) => ({
      ...prev,
      stagedPaths: prev.stagedPaths.filter((p) => p !== path),
    }));
  }, []);

  const handleStageAll = useCallback((paths: string[]) => {
    setGitState((prev) => ({
      ...prev,
      stagedPaths: Array.from(new Set([...prev.stagedPaths, ...paths])),
    }));
  }, []);

  const handleUnstageAll = useCallback(() => {
    setGitState((prev) => ({ ...prev, stagedPaths: [] }));
  }, []);

  const runNativeGit = useCallback(
    async (args: string[], quiet = false): Promise<{ ok: boolean; output: string; stdout: string }> => {
      if (!isTauriRuntime()) return { ok: true, output: '', stdout: '' };
      try {
        const res = await tauriRunGitCommand(args, workspaceRootPath ?? undefined);
        const stdout = res.stdout.trim();
        const stderr = res.stderr.trim();
        const output = [stdout, stderr].filter(Boolean).join('\n');
        if (!quiet) {
          appendTerminalEntry(`$ git ${args.join(' ')}`, 'command');
          if (output) appendTerminalEntry(output, res.ok ? 'output' : 'error');
        }
        return { ok: res.ok, output, stdout };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!quiet) appendTerminalEntry(msg, 'error');
        return { ok: false, output: msg, stdout: '' };
      }
    },
    [appendTerminalEntry, workspaceRootPath]
  );

  const refreshDiskGitInfo = useCallback(
    async (limitOverride?: number) => {
      if (!isTauriRuntime() || !workspaceRootPath) return;
      const seq = ++gitRefreshSeqRef.current;
      const limit = limitOverride ?? diskCommitsLimit;
      setDiskCommitsLoading(true);
      try {
        const [branchRes, refsRes, remoteRes, logRes, abRes, conflictRes] = await Promise.all([
          runNativeGit(['rev-parse', '--abbrev-ref', 'HEAD'], true),
          runNativeGit(['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes'], true),
          runNativeGit(['remote', 'get-url', 'origin'], true),
          runNativeGit(
            ['log', '--all', '--date-order', `--max-count=${limit + 1}`, `--pretty=format:${GIT_LOG_FORMAT}`],
            true
          ),
          runNativeGit(['rev-list', '--left-right', '--count', 'HEAD...@{u}'], true),
          runNativeGit(['diff', '--name-only', '--diff-filter=U'], true),
        ]);

        // Discard results if the user switched to another project while git commands were running.
        if (gitRefreshSeqRef.current !== seq) return;

        setAheadBehind(abRes.ok ? parseAheadBehind(abRes.stdout) : null);

        const diskConflicts =
          conflictRes.ok && conflictRes.stdout
            ? conflictRes.stdout.split(/\r?\n/).map((p) => p.trim()).filter(Boolean)
            : null;

        const diskBranch =
          branchRes.ok && branchRes.stdout && branchRes.stdout !== 'HEAD' ? branchRes.stdout : null;
        const parsedRefs =
          refsRes.ok && refsRes.stdout
            ? parseGitBranchesOutput(refsRes.stdout, diskBranch)
            : null;
        const diskRemote = remoteRes.ok && remoteRes.stdout ? remoteRes.stdout : null;

        if (diskBranch || parsedRefs || diskRemote !== null) {
          setGitState((prev) => {
            const nextBranch = diskBranch ?? prev.branch;
            // Authoritative local + remote branch lists from disk — eliminates phantom 'main' and includes origin/* branches.
            const nextBranches =
              parsedRefs && parsedRefs.localBranches.length > 0
                ? parsedRefs.localBranches.includes(nextBranch)
                  ? parsedRefs.localBranches
                  : [nextBranch, ...parsedRefs.localBranches]
                : prev.branches.includes(nextBranch)
                  ? prev.branches
                  : [nextBranch, ...prev.branches];
            const nextRemoteBranches = parsedRefs ? parsedRefs.remoteBranches : (prev.remoteBranches ?? []);
            return {
              ...prev,
              branch: nextBranch,
              branches: nextBranches,
              remoteBranches: nextRemoteBranches,
              remoteUrl: diskRemote ?? prev.remoteUrl,
              conflictPaths: diskConflicts !== null ? diskConflicts : prev.conflictPaths,
            };
          });
        }

        if (logRes.ok) {
          const parsed = parseDiskGitLog(logRes.stdout);
          setHasMoreDiskCommits(parsed.length > limit);
          setDiskCommits(parsed.slice(0, limit));
        }
      } finally {
        if (gitRefreshSeqRef.current === seq) {
          setDiskCommitsLoading(false);
        }
      }
    },
    [workspaceRootPath, diskCommitsLimit, runNativeGit]
  );

  // Sync real disk branches, origin remote & compact commit log when opening/switching a workspace
  useEffect(() => {
    // Invalidate any in-flight git commands and clear outgoing project's git UI immediately
    gitRefreshSeqRef.current += 1;
    setDiskCommits([]);
    setHasMoreDiskCommits(false);
    setAheadBehind(null);
    setCommitStatsCache({});
    setGitFeedback(null);
    setDiskCommitsLimit(DISK_LOG_PAGE_SIZE);
    setGitState((prev) => (prev.remoteBranches?.length ? { ...prev, remoteBranches: [] } : prev));
    if (!isTauriRuntime() || !workspaceRootPath) {
      setDiskCommitsLoading(false);
      return;
    }
    void refreshDiskGitInfo(DISK_LOG_PAGE_SIZE);
  }, [workspaceRootPath]);

  // Listen to explicit refresh events (Ctrl+Alt+E / Git toolbar refresh)
  useEffect(() => {
    const onRefresh = () => {
      void refreshDiskGitInfo();
    };
    window.addEventListener('mindforge:git-refresh', onRefresh);
    return () => window.removeEventListener('mindforge:git-refresh', onRefresh);
  }, [refreshDiskGitInfo]);

  const loadMoreDiskCommits = useCallback(() => {
    const nextLimit = diskCommitsLimit + DISK_LOG_PAGE_SIZE;
    setDiskCommitsLimit(nextLimit);
    void refreshDiskGitInfo(nextLimit);
  }, [diskCommitsLimit, refreshDiskGitInfo]);

  const fetchCommitStats = useCallback(
    async (commitHash: string): Promise<CommitFileStat[]> => {
      if (commitStatsCache[commitHash]) return commitStatsCache[commitHash];
      if (!isTauriRuntime() || !workspaceRootPath) return [];
      const res = await runNativeGit(['show', '--numstat', '--format=', commitHash], true);
      if (!res.ok) return [];
      const stats = parseGitNumstat(res.stdout);
      setCommitStatsCache((prev) => ({ ...prev, [commitHash]: stats }));
      return stats;
    },
    [commitStatsCache, workspaceRootPath, runNativeGit]
  );

  const handleCreateBranchAtCommit = useCallback(
    async (commitHash: string, branchName: string) => {
      const clean = branchName.trim().replace(/\s+/g, '-');
      if (!clean) return;
      if (isTauriRuntime() && workspaceRootPath) {
        const res = await runNativeGit(['checkout', '-b', clean, commitHash]);
        if (!res.ok) {
          showToast(`Failed to create branch ${clean}`);
          return;
        }
        await refreshDiskGitInfo();
        showToast(`Created & switched to ${clean}`);
      }
    },
    [workspaceRootPath, runNativeGit, refreshDiskGitInfo, showToast]
  );

  const resolveActiveDiskBranch = useCallback(async (fallback: string): Promise<string> => {
    const res = await runNativeGit(['rev-parse', '--abbrev-ref', 'HEAD'], true);
    if (res.ok && res.stdout && res.stdout !== 'HEAD') {
      const real = res.stdout;
      setGitState((prev) =>
        prev.branch === real
          ? prev
          : {
              ...prev,
              branch: real,
              branches: prev.branches.includes(real) ? prev.branches : [real, ...prev.branches],
            }
      );
      return real;
    }
    return fallback;
  }, [runNativeGit]);

  const handleCreateRepo = useCallback(
    async (payload: CreateRepoPayload) => {
      setGitBusy(true);
      try {
        const existingPaths = new Set(files.map((f) => f.path.toLowerCase()));
        if (payload.createGitignore && !existingPaths.has('.gitignore')) {
          createNodeByPath(
            'file',
            null,
            '.gitignore',
            'node_modules/\ndist/\n.env\n.env.local\n__pycache__/\n*.pyc\n.DS_Store\n'
          );
        }
        if (payload.createReadme && !existingPaths.has('readme.md')) {
          createNodeByPath(
            'file',
            null,
            'README.md',
            `# ${payload.repoName}\n\nInitialized in MF IDE on branch \`${payload.branch}\`.\n`
          );
        }

        const safeBranch = payload.branch.replace(/[^A-Za-z0-9._/-]/g, '-') || 'main';
        const nextRepo = initLocalRepo(visibleFiles, {
          repoName: payload.repoName,
          branch: safeBranch,
          remoteUrl: payload.remoteUrl,
          visibility: payload.visibility,
        });
        setGitState(nextRepo);

        if (isTauriRuntime()) {
          await runNativeGit(['init', '-b', safeBranch]);
          if (payload.remoteUrl) {
            const safeUrl = payload.remoteUrl.trim();
            const setRes = await runNativeGit(['remote', 'set-url', 'origin', safeUrl]);
            if (!setRes.ok) {
              await runNativeGit(['remote', 'add', 'origin', safeUrl]);
            }
          }
          showToast(`Initialized Git repo '${payload.repoName}' (${safeBranch})`);
        } else {
          showToast(`Created workspace repo '${payload.repoName}' on ${safeBranch}`);
        }
      } finally {
        setGitBusy(false);
      }
    },
    [files, visibleFiles, createNodeByPath, runNativeGit, showToast]
  );

  const handleSetGitRemote = useCallback(
    async (remoteUrl: string) => {
      const cleanUrl = remoteUrl.trim();
      setGitState((prev) => setGitRemote(prev, cleanUrl));
      if (isTauriRuntime() && cleanUrl) {
        setGitBusy(true);
        try {
          const updated = await runNativeGit(['remote', 'set-url', 'origin', cleanUrl]);
          if (!updated.ok) {
            await runNativeGit(['remote', 'add', 'origin', cleanUrl]);
          }
        } finally {
          setGitBusy(false);
        }
      }
      showToast(cleanUrl ? `Connected remote origin` : 'Cleared remote URL');
    },
    [runNativeGit, showToast]
  );

  const handlePushGit = useCallback(async () => {
    setGitBusy(true);
    setGitFeedback(null);
    try {
      const remote = gitState.remoteName || 'origin';
      let pushedBranch = gitState.branch;
      if (isTauriRuntime()) {
        pushedBranch = await resolveActiveDiskBranch(gitState.branch);
        const res = await runNativeGit(['push', '-u', remote, 'HEAD']);
        if (!res.ok) {
          setGitFeedback({ kind: 'error', message: res.output || 'git push failed — inspect Terminal.' });
          showToast('git push failed — check Console output');
          setTerminalOpen(true);
          return;
        }
      }
      setGitState((prev) => markCommitsPushed(prev));
      setGitFeedback({ kind: 'success', message: `Pushed ${pushedBranch} to ${remote}` });
      showToast(`Pushed ${pushedBranch} to ${remote}`);
    } finally {
      setGitBusy(false);
    }
  }, [gitState.remoteName, gitState.branch, resolveActiveDiskBranch, runNativeGit, setTerminalOpen, showToast]);

  const handlePullGit = useCallback(async () => {
    setGitBusy(true);
    setGitFeedback(null);
    try {
      const remote = gitState.remoteName || 'origin';
      let pulledBranch = gitState.branch;
      if (isTauriRuntime()) {
        pulledBranch = await resolveActiveDiskBranch(gitState.branch);
        const res = await runNativeGit(['pull', remote, pulledBranch]);
        if (!res.ok) {
          setGitFeedback({ kind: 'error', message: res.output || 'git pull failed — inspect Terminal.' });
          showToast('git pull failed — check Console output');
          setTerminalOpen(true);
          return;
        }
      }
      setGitState((prev) => ({ ...prev, lastSyncedAt: new Date().toISOString() }));
      if (isTauriRuntime()) {
        await refreshDiskGitInfo();
      }
      setGitFeedback({ kind: 'success', message: `Synced ${pulledBranch} with ${remote}` });
      showToast(`Pulled latest on ${pulledBranch}`);
    } finally {
      setGitBusy(false);
    }
  }, [gitState.remoteName, gitState.branch, resolveActiveDiskBranch, refreshDiskGitInfo, runNativeGit, setTerminalOpen, showToast]);

  const handleFetchGit = useCallback(async () => {
    setGitBusy(true);
    setGitFeedback(null);
    try {
      if (isTauriRuntime()) {
        const res = await runNativeGit(['fetch', '--all', '--prune']);
        if (!res.ok) {
          setGitFeedback({ kind: 'error', message: res.output || 'git fetch failed.' });
          return;
        }
        await refreshDiskGitInfo();
      }
      setGitState((prev) => ({ ...prev, lastSyncedAt: new Date().toISOString() }));
      setGitFeedback({ kind: 'info', message: 'Fetched latest remote refs.' });
      showToast('Fetched remote refs');
    } finally {
      setGitBusy(false);
    }
  }, [refreshDiskGitInfo, runNativeGit, showToast]);

  const handleCommitGit = useCallback(
    async (message: string, opts?: { amend?: boolean; pushAfter?: boolean }) => {
      const next = createLocalCommit(gitState, visibleFiles, message, { amend: opts?.amend });
      if (!next) {
        showToast('Nothing to commit');
        return;
      }
      setGitState(next);

      if (isTauriRuntime()) {
        setGitBusy(true);
        setGitFeedback(null);
        try {
          const addArgs =
            gitState.stagedPaths.length > 0 ? ['add', '--', ...gitState.stagedPaths] : ['add', '-A'];
          const addRes = await runNativeGit(addArgs);
          if (!addRes.ok) {
            setGitFeedback({ kind: 'error', message: addRes.output || 'git add failed.' });
            showToast('git add failed');
            return;
          }
          const commitArgs = opts?.amend ? ['commit', '--amend', '-m', message] : ['commit', '-m', message];
          const commitRes = await runNativeGit(commitArgs);
          if (!commitRes.ok) {
            setGitFeedback({ kind: 'error', message: commitRes.output || 'git commit failed.' });
            showToast('git commit failed');
            return;
          }
          if (opts?.pushAfter) {
            const remote = next.remoteName || 'origin';
            const liveBranch = await resolveActiveDiskBranch(next.branch);
            const pushRes = await runNativeGit(['push', '-u', remote, 'HEAD']);
            if (pushRes.ok) {
              setGitState((prev) => markCommitsPushed(prev));
              setGitFeedback({ kind: 'success', message: `Committed & pushed ${liveBranch} to ${remote}` });
              showToast(`Committed & pushed ${next.commits[0].shortHash}`);
              return;
            }
            setGitFeedback({ kind: 'error', message: pushRes.output || 'git push failed.' });
            showToast('Committed locally, but git push failed');
            setTerminalOpen(true);
            return;
          }
        } finally {
          setGitBusy(false);
        }
      } else if (opts?.pushAfter) {
        setGitState((prev) => markCommitsPushed(prev));
        showToast(`Committed & pushed ${next.commits[0].shortHash}: ${message}`);
        return;
      }

      const commitSummary = `${opts?.amend ? 'Amended' : 'Committed'} ${next.commits[0].shortHash}: ${message}`;
      setGitFeedback({ kind: 'success', message: commitSummary });
      showToast(commitSummary);
    },
    [gitState, visibleFiles, resolveActiveDiskBranch, runNativeGit, setTerminalOpen, showToast]
  );

  const handleStashGit = useCallback(
    (message?: string) => {
      const res = createLocalStash(gitState, visibleFiles, message);
      if (!res) {
        showToast('No changes to stash');
        return;
      }
      for (const file of visibleFiles) {
        const base = res.restoreSnapshot[file.path];
        if (base !== undefined && base !== file.content) {
          handleChangeFileContent(file.id, base, 0, 'primary');
        }
      }
      setGitState(res.nextState);
      showToast('Saved working changes to stash');
    },
    [gitState, visibleFiles, handleChangeFileContent, showToast]
  );

  const handlePopStash = useCallback(
    (stashId: string) => {
      const res = popLocalStash(gitState, stashId);
      if (!res) return;
      for (const path of res.entry.changedPaths) {
        const saved = res.entry.snapshot[path];
        if (saved === undefined) continue;
        const existing = visibleFiles.find((f) => f.path === path);
        if (existing) {
          handleChangeFileContent(existing.id, saved, 0, 'primary');
        } else {
          createNodeByPath('file', null, path, saved);
        }
      }
      setGitState(res.nextState);
      showToast(`Applied stash: ${res.entry.message}`);
    },
    [gitState, visibleFiles, handleChangeFileContent, createNodeByPath, showToast]
  );

  const handleDropStash = useCallback(
    (stashId: string) => {
      setGitState((prev) => ({
        ...prev,
        stashes: prev.stashes.filter((s) => s.id !== stashId),
      }));
      showToast('Dropped stash');
    },
    [showToast]
  );

  const handleRevertGitFile = useCallback(
    (status: GitFileStatus) => {
      if (status.fileId && status.status === 'M') {
        handleChangeFileContent(status.fileId, status.baseContent, 0, 'primary');
        showToast(`Reverted ${status.name} to HEAD`);
      } else if (status.status === 'D') {
        createNodeByPath('file', null, status.path, status.baseContent);
        showToast(`Restored ${status.name} from HEAD`);
      } else if (status.fileId && status.status === 'A') {
        const target = nodes.find((n) => n.id === status.fileId);
        if (target) setDeleteTargets([target]);
      }
    },
    [handleChangeFileContent, createNodeByPath, nodes, setDeleteTargets, showToast]
  );

  const handleApplyHunkRevert = useCallback(
    (fileId: string, nextContent: string) => {
      handleChangeFileContent(fileId, nextContent, undefined, 'primary');
      showToast('Reverted diff hunk');
    },
    [handleChangeFileContent, showToast]
  );

  const handleCreateBranch = useCallback(
    (branchName: string) => {
      const clean = branchName.trim().replace(/\s+/g, '-').replace(/[^A-Za-z0-9._/-]/g, '');
      if (!clean) return;
      const snap = buildSnapshotFromFiles(visibleFiles);
      setGitState((prev) => ({
        ...prev,
        branch: clean,
        branches: prev.branches.includes(clean) ? prev.branches : [...prev.branches, clean],
        branchHeads: {
          ...(prev.branchHeads ?? {}),
          [prev.branch]: snap,
          [clean]: prev.branchHeads?.[clean] ?? snap,
        },
      }));
      if (isTauriRuntime()) {
        void runNativeGit(['checkout', '-b', clean]).then((res) => {
          if (!res.ok) {
            setGitFeedback({ kind: 'error', message: res.output || `Failed to create '${clean}'.` });
            showToast(`Failed to create '${clean}'`);
          }
          void refreshDiskGitInfo();
        });
      }
      setGitFeedback({ kind: 'info', message: `Created & switched to branch '${clean}'` });
      showToast(`Switched to new branch '${clean}'`);
    },
    [visibleFiles, runNativeGit, refreshDiskGitInfo, showToast]
  );

  const handleSwitchBranch = useCallback(
    (branchName: string) => {
      if ((gitState.conflictPaths?.length ?? 0) > 0) {
        setGitFeedback({ kind: 'error', message: 'Resolve or abort the active merge before switching branches.' });
        showToast('Resolve merge conflicts first');
        return;
      }
      const isRemote = (gitState.remoteBranches ?? []).includes(branchName);
      const localTarget = isRemote ? getLocalNameFromRemoteBranch(branchName) : branchName;

      if (isTauriRuntime()) {
        setGitBusy(true);
        const args = isRemote && !gitState.branches.includes(localTarget)
          ? ['checkout', '--track', branchName]
          : ['checkout', localTarget];
        void runNativeGit(args)
          .then(async (res) => {
            if (!res.ok) {
              setGitFeedback({ kind: 'error', message: res.output || `Failed to checkout '${branchName}'.` });
              showToast(`Checkout failed: ${branchName}`);
              return;
            }
            const snap = buildSnapshotFromFiles(visibleFiles);
            setGitState((prev) => ({
              ...prev,
              branch: localTarget,
              branches: prev.branches.includes(localTarget) ? prev.branches : [localTarget, ...prev.branches],
              remoteBranches: isRemote
                ? (prev.remoteBranches ?? []).filter((r) => r !== branchName)
                : prev.remoteBranches,
              branchHeads: {
                ...(prev.branchHeads ?? {}),
                [prev.branch]: snap,
              },
            }));
            await refreshDiskGitInfo();
            setGitFeedback({
              kind: 'success',
              message: isRemote ? `Tracking '${branchName}' on '${localTarget}'` : `Switched to '${localTarget}'`,
            });
            showToast(`Branch: ${localTarget}`);
          })
          .finally(() => setGitBusy(false));
        return;
      }

      const snap = buildSnapshotFromFiles(visibleFiles);
      setGitState((prev) => ({
        ...prev,
        branch: localTarget,
        branches: prev.branches.includes(localTarget) ? prev.branches : [localTarget, ...prev.branches],
        branchHeads: {
          ...(prev.branchHeads ?? {}),
          [prev.branch]: snap,
        },
      }));
      setGitFeedback({ kind: 'info', message: `Switched to '${localTarget}'` });
      showToast(`Branch: ${localTarget}`);
    },
    [gitState.conflictPaths, gitState.remoteBranches, gitState.branches, visibleFiles, runNativeGit, refreshDiskGitInfo, showToast]
  );

  const handleMergeBranch = useCallback(
    async (sourceBranch: string) => {
      setGitBusy(true);
      setGitFeedback(null);
      try {
        if (isTauriRuntime()) {
          const nativeRes = await runNativeGit(['merge', '--no-edit', sourceBranch]);
          if (!nativeRes.ok) {
            setGitFeedback({
              kind: 'error',
              message: nativeRes.output || `Merge of '${sourceBranch}' reported conflicts.`,
            });
            showToast(`git merge conflict — resolve below or in Terminal`);
            return;
          }
        }
        const res = mergeLocalBranch(gitState, sourceBranch, visibleFiles);
        for (const [p, content] of Object.entries(res.fileUpdates)) {
          if (content === null) {
            const target = nodes.find((n) => n.kind === 'file' && n.name === p.split('/').pop());
            if (target) setDeleteTargets([target]);
          } else {
            const existing = visibleFiles.find((f) => f.path === p);
            if (existing) {
              handleChangeFileContent(existing.id, content, 0, 'primary');
            } else {
              createNodeByPath('file', null, p, content);
            }
          }
        }
        setGitState(res.nextState);
        setGitFeedback({
          kind: res.status === 'conflict' || res.status === 'error' ? 'error' : res.status === 'already-up-to-date' ? 'info' : 'success',
          message: res.message,
        });
        showToast(res.message);
      } finally {
        setGitBusy(false);
      }
    },
    [gitState, visibleFiles, nodes, createNodeByPath, handleChangeFileContent, setDeleteTargets, runNativeGit, showToast]
  );

  const handleResolveConflict = useCallback(
    (path: string, side: 'ours' | 'theirs' | 'both') => {
      const file = visibleFiles.find((f) => f.path === path);
      if (file) {
        const resolved = resolveConflictMarkers(file.content, side);
        handleChangeFileContent(file.id, resolved, 0, 'primary');
      }
      setGitState((prev) => {
        const remaining = (prev.conflictPaths ?? []).filter((p) => p !== path);
        return {
          ...prev,
          conflictPaths: remaining,
          pendingMergeSource: remaining.length > 0 ? prev.pendingMergeSource : null,
        };
      });
      setGitFeedback({
        kind: 'success',
        message: `Resolved '${path.split('/').pop()}' using ${side === 'ours' ? 'current branch' : side === 'theirs' ? 'incoming branch' : 'both changes'}.`,
      });
      showToast(`Resolved conflict in ${path.split('/').pop()}`);
    },
    [visibleFiles, handleChangeFileContent, showToast]
  );

  const handleAbortMerge = useCallback(async () => {
    if (isTauriRuntime()) {
      await runNativeGit(['merge', '--abort']);
    }
    for (const p of gitState.conflictPaths ?? []) {
      const baseContent = gitState.headSnapshot[p];
      const file = visibleFiles.find((f) => f.path === p);
      if (file && baseContent !== undefined) {
        handleChangeFileContent(file.id, baseContent, 0, 'primary');
      }
    }
    setGitState((prev) => ({ ...prev, conflictPaths: [], pendingMergeSource: null }));
    setGitFeedback({ kind: 'info', message: 'Merge aborted — restored pre-merge state.' });
    showToast('Aborted merge');
  }, [gitState.conflictPaths, gitState.headSnapshot, visibleFiles, handleChangeFileContent, runNativeGit, showToast]);

  const handleDeleteBranch = useCallback(
    (branchName: string) => {
      if ((gitState.remoteBranches ?? []).includes(branchName)) {
        showToast('Remote tracking branches cannot be deleted locally');
        return;
      }
      setGitState((prev) => deleteLocalBranch(prev, branchName));
      if (isTauriRuntime()) {
        void runNativeGit(['branch', '-d', branchName]).then(() => void refreshDiskGitInfo());
      }
      setGitFeedback({ kind: 'info', message: `Deleted branch '${branchName}'` });
      showToast(`Deleted branch '${branchName}'`);
    },
    [gitState.remoteBranches, runNativeGit, refreshDiskGitInfo, showToast]
  );

  return {
    gitState,
    setGitState,
    gitBusy,
    gitFeedback,
    clearGitFeedback: useCallback(() => setGitFeedback(null), []),
    gitStatuses,
    diskCommits,
    hasMoreDiskCommits,
    diskCommitsLoading,
    loadMoreDiskCommits,
    refreshDiskGitInfo,
    aheadBehind,
    commitStatsCache,
    fetchCommitStats,
    handleCreateBranchAtCommit,
    handleStagePath,
    handleUnstagePath,
    handleStageAll,
    handleUnstageAll,
    handleCreateRepo,
    handleSetGitRemote,
    handlePushGit,
    handlePullGit,
    handleFetchGit,
    handleCommitGit,
    handleStashGit,
    handlePopStash,
    handleDropStash,
    handleRevertGitFile,
    handleApplyHunkRevert,
    handleCreateBranch,
    handleSwitchBranch,
    handleMergeBranch,
    handleResolveConflict,
    handleAbortMerge,
    handleDeleteBranch,
  };
}
