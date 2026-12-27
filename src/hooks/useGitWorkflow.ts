import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { isTauriRuntime, tauriRunShellCommand } from '../utils/tauriBridge';

interface UseGitWorkflowOptions {
  initialFiles: FileWithPath[];
  nodes: WorkspaceNode[];
  files: FileWithPath[];
  visibleFiles: FileWithPath[];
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

  // Persist local Git state whenever commits/staging/branch change
  useEffect(() => {
    saveLocalGitState(gitState);
  }, [gitState]);

  const gitStatuses = useMemo(
    () => computeGitStatus(visibleFiles, gitState),
    [visibleFiles, gitState]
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
    async (cmd: string): Promise<{ ok: boolean; output: string }> => {
      if (!isTauriRuntime()) return { ok: true, output: '' };
      try {
        const res = await tauriRunShellCommand(cmd);
        const output = [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n');
        appendTerminalEntry(`$ ${cmd}`, 'command');
        if (output) appendTerminalEntry(output, res.ok ? 'output' : 'error');
        return { ok: res.ok, output };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        appendTerminalEntry(msg, 'error');
        return { ok: false, output: msg };
      }
    },
    [appendTerminalEntry]
  );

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
          await runNativeGit(`git init -b ${safeBranch}`);
          if (payload.remoteUrl) {
            const safeUrl = payload.remoteUrl.replace(/["`$]/g, '');
            const setRes = await runNativeGit(`git remote set-url origin "${safeUrl}"`);
            if (!setRes.ok) {
              await runNativeGit(`git remote add origin "${safeUrl}"`);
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
          const safeUrl = cleanUrl.replace(/["`$]/g, '');
          const updated = await runNativeGit(`git remote set-url origin "${safeUrl}"`);
          if (!updated.ok) {
            await runNativeGit(`git remote add origin "${safeUrl}"`);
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
      if (isTauriRuntime()) {
        const res = await runNativeGit(`git push -u ${gitState.remoteName || 'origin'} ${gitState.branch}`);
        if (!res.ok) {
          setGitFeedback({ kind: 'error', message: res.output || 'git push failed — inspect Terminal.' });
          showToast(`git push failed — check Console output`);
          setTerminalOpen(true);
          return;
        }
      }
      setGitState((prev) => markCommitsPushed(prev));
      setGitFeedback({ kind: 'success', message: `Pushed ${gitState.branch} to ${gitState.remoteName || 'origin'}` });
      showToast(`Pushed ${gitState.branch} to ${gitState.remoteName || 'origin'}`);
    } finally {
      setGitBusy(false);
    }
  }, [gitState.remoteName, gitState.branch, runNativeGit, setTerminalOpen, showToast]);

  const handlePullGit = useCallback(async () => {
    setGitBusy(true);
    setGitFeedback(null);
    try {
      if (isTauriRuntime()) {
        const res = await runNativeGit(`git pull ${gitState.remoteName || 'origin'} ${gitState.branch}`);
        if (!res.ok) {
          setGitFeedback({ kind: 'error', message: res.output || 'git pull failed — inspect Terminal.' });
          showToast(`git pull failed — check Console output`);
          setTerminalOpen(true);
          return;
        }
      }
      setGitState((prev) => ({ ...prev, lastSyncedAt: new Date().toISOString() }));
      setGitFeedback({ kind: 'success', message: `Synced ${gitState.branch} with ${gitState.remoteName || 'origin'}` });
      showToast(`Pulled latest on ${gitState.branch}`);
    } finally {
      setGitBusy(false);
    }
  }, [gitState.remoteName, gitState.branch, runNativeGit, setTerminalOpen, showToast]);

  const handleFetchGit = useCallback(async () => {
    setGitBusy(true);
    setGitFeedback(null);
    try {
      if (isTauriRuntime()) {
        const res = await runNativeGit('git fetch --all --prune');
        if (!res.ok) {
          setGitFeedback({ kind: 'error', message: res.output || 'git fetch failed.' });
          return;
        }
      }
      setGitState((prev) => ({ ...prev, lastSyncedAt: new Date().toISOString() }));
      setGitFeedback({ kind: 'info', message: 'Fetched latest remote refs.' });
      showToast('Fetched remote refs');
    } finally {
      setGitBusy(false);
    }
  }, [runNativeGit, showToast]);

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
        try {
          await runNativeGit('git add -A');
          const safeMsg = message.replace(/"/g, '\\"');
          const amendFlag = opts?.amend ? ' --amend' : '';
          await runNativeGit(`git commit${amendFlag} -m "${safeMsg}"`);
          if (opts?.pushAfter) {
            const pushRes = await runNativeGit(`git push -u ${next.remoteName || 'origin'} ${next.branch}`);
            if (pushRes.ok) {
              setGitState((prev) => markCommitsPushed(prev));
              showToast(`Committed & pushed ${next.commits[0].shortHash}`);
              return;
            }
          }
        } finally {
          setGitBusy(false);
        }
      } else if (opts?.pushAfter) {
        setGitState((prev) => markCommitsPushed(prev));
        showToast(`Committed & pushed ${next.commits[0].shortHash}: ${message}`);
        return;
      }

      showToast(
        `${opts?.amend ? 'Amended' : 'Committed'} ${next.commits[0].shortHash}: ${message}`
      );
    },
    [gitState, visibleFiles, runNativeGit, showToast]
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
        void runNativeGit(`git checkout -b ${clean}`);
      }
      setGitFeedback({ kind: 'info', message: `Created & switched to branch '${clean}'` });
      showToast(`Switched to new branch '${clean}'`);
    },
    [visibleFiles, runNativeGit, showToast]
  );

  const handleSwitchBranch = useCallback(
    (branchName: string) => {
      if ((gitState.conflictPaths?.length ?? 0) > 0) {
        setGitFeedback({ kind: 'error', message: 'Resolve or abort the active merge before switching branches.' });
        showToast('Resolve merge conflicts first');
        return;
      }
      const snap = buildSnapshotFromFiles(visibleFiles);
      setGitState((prev) => ({
        ...prev,
        branch: branchName,
        branchHeads: {
          ...(prev.branchHeads ?? {}),
          [prev.branch]: snap,
        },
      }));
      if (isTauriRuntime()) {
        void runNativeGit(`git checkout ${branchName}`);
      }
      setGitFeedback({ kind: 'info', message: `Switched to '${branchName}'` });
      showToast(`Branch: ${branchName}`);
    },
    [gitState.conflictPaths, visibleFiles, runNativeGit, showToast]
  );

  const handleMergeBranch = useCallback(
    async (sourceBranch: string) => {
      setGitBusy(true);
      setGitFeedback(null);
      try {
        if (isTauriRuntime()) {
          const nativeRes = await runNativeGit(`git merge --no-edit ${sourceBranch}`);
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
      await runNativeGit('git merge --abort');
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
      setGitState((prev) => deleteLocalBranch(prev, branchName));
      if (isTauriRuntime()) {
        void runNativeGit(`git branch -d ${branchName}`);
      }
      setGitFeedback({ kind: 'info', message: `Deleted branch '${branchName}'` });
      showToast(`Deleted branch '${branchName}'`);
    },
    [runNativeGit, showToast]
  );

  return {
    gitState,
    setGitState,
    gitBusy,
    gitFeedback,
    clearGitFeedback: useCallback(() => setGitFeedback(null), []),
    gitStatuses,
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
