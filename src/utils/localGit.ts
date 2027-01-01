import { getAppConfig } from './appConfigStore';
import { idbGet, idbSet } from './indexedStorage';
import { FileWithPath } from '../types';

export interface GitCommit {
  id: string;
  shortHash: string;
  message: string;
  branch: string;
  mergeFrom?: string;
  timestamp: string;
  changedFiles: Array<{ path: string; status: 'M' | 'A' | 'D'; additions: number; deletions: number }>;
  snapshot: Record<string, string>; // path -> content at commit time
}

export interface GitStashEntry {
  id: string;
  message: string;
  branch: string;
  timestamp: string;
  changedPaths: string[];
  snapshot: Record<string, string>;
}

export interface LocalGitState {
  initialized: boolean;
  repoName: string;
  remoteName: string;
  remoteUrl: string;
  visibility: 'private' | 'public';
  branch: string;
  branches: string[];
  remoteBranches?: string[];
  branchHeads?: Record<string, Record<string, string>>;
  conflictPaths?: string[];
  pendingMergeSource?: string | null;
  stagedPaths: string[];
  commits: GitCommit[];
  pushedCommitIds: string[];
  lastSyncedAt: string | null;
  stashes: GitStashEntry[];
  headSnapshot: Record<string, string>; // path -> content at HEAD
}

export interface DiffLine {
  type: 'context' | 'add' | 'del';
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

export interface DiffHunk {
  id: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: DiffLine[];
}

export interface GitFileStatus {
  fileId: string | null;
  path: string;
  name: string;
  status: 'M' | 'A' | 'D';
  staged: boolean;
  additions: number;
  deletions: number;
  baseContent: string;
  workingContent: string;
}

const STORAGE_KEY = 'mf_local_git_state_v1';
const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;
let localGitMemoryCache: LocalGitState | null = null;
let localGitHydrated = false;

function hydrateLocalGitFromIdb(): void {
  if (localGitHydrated || typeof window === 'undefined') return;
  localGitHydrated = true;
  void idbGet<Partial<LocalGitState> | null>(STORAGE_KEY).then((cached) => {
    if (cached && cached.headSnapshot && Array.isArray(cached.commits)) {
      localGitMemoryCache = cached as LocalGitState;
    }
  });
}

function makeHash(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(7, '0').slice(0, 7);
}

export function buildSnapshotFromFiles(files: FileWithPath[]): Record<string, string> {
  const snap: Record<string, string> = {};
  for (const f of files) {
    snap[f.path] = f.content;
  }
  return snap;
}

export function initLocalRepo(
  files: FileWithPath[],
  opts: {
    repoName: string;
    branch?: string;
    remoteUrl?: string;
    visibility?: 'private' | 'public';
    initialCommitMessage?: string;
  }
): LocalGitState {
  const snap = buildSnapshotFromFiles(files);
  const now = new Date().toISOString();
  const branch = (opts.branch || 'main').trim().replace(/\s+/g, '-') || 'main';
  const repoName = opts.repoName.trim() || 'mindforge-workspace';
  const initialCommit: GitCommit = {
    id: `commit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    shortHash: makeHash(`init:${repoName}:${now}:${Object.keys(snap).length}`),
    message: opts.initialCommitMessage?.trim() || `Initial commit (${repoName})`,
    branch,
    timestamp: now,
    changedFiles: Object.keys(snap).map((p) => ({
      path: p,
      status: 'A',
      additions: snap[p].split('\n').length,
      deletions: 0,
    })),
    snapshot: snap,
  };

  return {
    initialized: true,
    repoName,
    remoteName: 'origin',
    remoteUrl: (opts.remoteUrl || '').trim(),
    visibility: opts.visibility ?? 'private',
    branch,
    branches: [branch],
    remoteBranches: [],
    branchHeads: { [branch]: { ...snap } },
    conflictPaths: [],
    pendingMergeSource: null,
    stagedPaths: [],
    commits: [initialCommit],
    pushedCommitIds: [],
    lastSyncedAt: null,
    stashes: [],
    headSnapshot: snap,
  };
}

export function loadLocalGitState(initialFiles: FileWithPath[]): LocalGitState {
  hydrateLocalGitFromIdb();
  const parsed =
    localGitMemoryCache ??
    getAppConfig<Partial<LocalGitState> | null>(STORAGE_KEY, null);
  if (parsed && parsed.headSnapshot && Array.isArray(parsed.commits)) {
    const branch = parsed.branch || 'main';
    return {
      initialized: parsed.initialized ?? true,
      repoName: parsed.repoName || 'mindforge-workspace',
      remoteName: parsed.remoteName || 'origin',
      remoteUrl: parsed.remoteUrl || '',
      visibility: parsed.visibility === 'public' ? 'public' : 'private',
      branch,
      branches: Array.isArray(parsed.branches) && parsed.branches.length > 0 ? parsed.branches : [branch],
      remoteBranches: Array.isArray(parsed.remoteBranches) ? parsed.remoteBranches : [],
      branchHeads:
        parsed.branchHeads && typeof parsed.branchHeads === 'object'
          ? parsed.branchHeads
          : { [branch]: { ...parsed.headSnapshot } },
      conflictPaths: Array.isArray(parsed.conflictPaths) ? parsed.conflictPaths : [],
      pendingMergeSource: parsed.pendingMergeSource ?? null,
      stagedPaths: Array.isArray(parsed.stagedPaths) ? parsed.stagedPaths : [],
      commits: parsed.commits,
      pushedCommitIds: Array.isArray(parsed.pushedCommitIds) ? parsed.pushedCommitIds : [],
      lastSyncedAt: parsed.lastSyncedAt ?? null,
      stashes: Array.isArray(parsed.stashes) ? parsed.stashes : [],
      headSnapshot: parsed.headSnapshot,
    };
  }

  return initLocalRepo(initialFiles, {
    repoName: 'mindforge-workspace',
    branch: 'main',
    initialCommitMessage: 'Initial workspace snapshot',
  });
}

export function saveLocalGitState(state: LocalGitState): void {
  // Never store multi-megabyte workspace snapshots inside `app_config.json`!
  // Store bounded local git state asynchronously in IndexedDB so config writes stay <100KB and <1ms.
  const trimmed: LocalGitState = {
    ...state,
    commits: state.commits.slice(0, 20),
    stashes: state.stashes.slice(0, 8),
  };
  localGitMemoryCache = trimmed;
  try {
    const approxBytes = JSON.stringify(trimmed).length;
    if (approxBytes <= MAX_SNAPSHOT_BYTES) {
      void idbSet(STORAGE_KEY, trimmed);
    }
  } catch {
    // Non-fatal in headless/restricted contexts
  }
}

export function setGitRemote(
  state: LocalGitState,
  remoteUrl: string,
  remoteName = 'origin'
): LocalGitState {
  const cleanUrl = remoteUrl.trim();
  const inferredName = cleanUrl
    ? cleanUrl.replace(/\.git$/i, '').split(/[/:]/).filter(Boolean).pop() || state.repoName
    : state.repoName;
  return {
    ...state,
    remoteName: remoteName.trim() || 'origin',
    remoteUrl: cleanUrl,
    repoName: inferredName,
  };
}

export function deleteLocalBranch(state: LocalGitState, branchName: string): LocalGitState {
  if (branchName === state.branch) return state;
  const nextHeads = { ...(state.branchHeads ?? {}) };
  delete nextHeads[branchName];
  return {
    ...state,
    branches: state.branches.filter((b) => b !== branchName),
    branchHeads: nextHeads,
  };
}

export function getBranchCommitCount(state: LocalGitState, branchName: string): number {
  return state.commits.filter((c) => c.branch === branchName).length;
}

export function getUnpushedCommitCount(state: LocalGitState): number {
  const pushedSet = new Set(state.pushedCommitIds);
  return state.commits.filter((c) => c.branch === state.branch && !pushedSet.has(c.id)).length;
}

export interface MergeBranchResult {
  status: 'already-up-to-date' | 'fast-forward' | 'clean' | 'conflict' | 'error';
  message: string;
  nextState: LocalGitState;
  fileUpdates: Record<string, string | null>;
  conflicts: string[];
}

export function mergeLocalBranch(
  state: LocalGitState,
  sourceBranch: string,
  currentFiles: FileWithPath[]
): MergeBranchResult {
  const targetBranch = state.branch;
  if (!sourceBranch || sourceBranch === targetBranch) {
    return {
      status: 'error',
      message: `Cannot merge '${sourceBranch}' into itself.`,
      nextState: state,
      fileUpdates: {},
      conflicts: [],
    };
  }
  if (!state.branches.includes(sourceBranch)) {
    return {
      status: 'error',
      message: `Branch '${sourceBranch}' does not exist.`,
      nextState: state,
      fileUpdates: {},
      conflicts: [],
    };
  }

  const sourceCommit = state.commits.find((c) => c.branch === sourceBranch);
  const theirs = state.branchHeads?.[sourceBranch] ?? sourceCommit?.snapshot;
  if (!theirs) {
    return {
      status: 'already-up-to-date',
      message: `Branch '${sourceBranch}' has no diverged commits yet.`,
      nextState: state,
      fileUpdates: {},
      conflicts: [],
    };
  }

  const ours = buildSnapshotFromFiles(currentFiles);
  const base = state.branchHeads?.[targetBranch] ?? state.headSnapshot;

  const allPaths = Array.from(new Set([...Object.keys(base), ...Object.keys(ours), ...Object.keys(theirs)])).sort();
  const fileUpdates: Record<string, string | null> = {};
  const conflicts: string[] = [];
  const nextHead: Record<string, string> = { ...ours };
  const changedFiles: GitCommit['changedFiles'] = [];

  for (const p of allPaths) {
    const bVal = base[p];
    const oVal = ours[p];
    const tVal = theirs[p];

    if (oVal === tVal) continue;
    if (tVal === bVal) continue; // only ours changed

    if (oVal === bVal) {
      // Only theirs changed — clean fast-forward update
      if (tVal === undefined) {
        fileUpdates[p] = null;
        delete nextHead[p];
        changedFiles.push({ path: p, status: 'D', additions: 0, deletions: (oVal ?? '').split('\n').length });
      } else {
        fileUpdates[p] = tVal;
        nextHead[p] = tVal;
        changedFiles.push({
          path: p,
          status: oVal === undefined ? 'A' : 'M',
          additions: tVal.split('\n').length,
          deletions: 0,
        });
      }
      continue;
    }

    // Both branches modified the file differently — emit standard Git conflict markers
    const oursText = oVal ?? '';
    const theirsText = tVal ?? '';
    const mergedText = [
      `<<<<<<< HEAD (${targetBranch})`,
      oursText,
      '=======',
      theirsText,
      `>>>>>>> ${sourceBranch}`,
    ].join('\n');
    fileUpdates[p] = mergedText;
    nextHead[p] = mergedText;
    conflicts.push(p);
    changedFiles.push({
      path: p,
      status: 'M',
      additions: theirsText.split('\n').length,
      deletions: 0,
    });
  }

  if (conflicts.length === 0 && changedFiles.length === 0) {
    return {
      status: 'already-up-to-date',
      message: `Already up to date with '${sourceBranch}'.`,
      nextState: state,
      fileUpdates: {},
      conflicts: [],
    };
  }

  if (conflicts.length > 0) {
    return {
      status: 'conflict',
      message: `Merge conflict in ${conflicts.length} file${conflicts.length === 1 ? '' : 's'} merging '${sourceBranch}'.`,
      nextState: {
        ...state,
        conflictPaths: conflicts,
        pendingMergeSource: sourceBranch,
      },
      fileUpdates,
      conflicts,
    };
  }

  const now = new Date().toISOString();
  const commitMsg = `Merge branch '${sourceBranch}' into ${targetBranch}`;
  const mergeCommit: GitCommit = {
    id: `commit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    shortHash: makeHash(`merge:${sourceBranch}:${targetBranch}:${now}`),
    message: commitMsg,
    branch: targetBranch,
    mergeFrom: sourceBranch,
    timestamp: now,
    changedFiles,
    snapshot: { ...nextHead },
  };

  return {
    status: 'clean',
    message: `Merged '${sourceBranch}' into '${targetBranch}' (${changedFiles.length} file${changedFiles.length === 1 ? '' : 's'}).`,
    nextState: {
      ...state,
      headSnapshot: nextHead,
      branchHeads: {
        ...(state.branchHeads ?? {}),
        [targetBranch]: { ...nextHead },
      },
      conflictPaths: [],
      pendingMergeSource: null,
      stagedPaths: [],
      commits: [mergeCommit, ...state.commits],
    },
    fileUpdates,
    conflicts: [],
  };
}

export function resolveConflictMarkers(content: string, side: 'ours' | 'theirs' | 'both'): string {
  const re = /<<<<<<<[^\n]*\n([\s\S]*?)\n=======\n([\s\S]*?)\n>>>>>>>[^\n]*/g;
  return content.replace(re, (_full, ours: string, theirs: string) => {
    if (side === 'ours') return ours;
    if (side === 'theirs') return theirs;
    return `${ours}\n${theirs}`;
  });
}

export function markCommitsPushed(state: LocalGitState): LocalGitState {
  const nextPushed = new Set(state.pushedCommitIds);
  for (const c of state.commits) {
    if (c.branch === state.branch) nextPushed.add(c.id);
  }
  return {
    ...state,
    pushedCommitIds: Array.from(nextPushed),
    lastSyncedAt: new Date().toISOString(),
  };
}

export function createLocalStash(
  state: LocalGitState,
  files: FileWithPath[],
  message?: string
): { nextState: LocalGitState; restoreSnapshot: Record<string, string> } | null {
  const statuses = computeGitStatus(files, state);
  if (statuses.length === 0) return null;

  const snap = buildSnapshotFromFiles(files);
  const entry: GitStashEntry = {
    id: `stash_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    message: message?.trim() || `WIP on ${state.branch} (${statuses.length} file${statuses.length === 1 ? '' : 's'})`,
    branch: state.branch,
    timestamp: new Date().toISOString(),
    changedPaths: statuses.map((s) => s.path),
    snapshot: snap,
  };

  return {
    nextState: {
      ...state,
      stagedPaths: [],
      stashes: [entry, ...state.stashes],
    },
    restoreSnapshot: { ...state.headSnapshot },
  };
}

export function popLocalStash(
  state: LocalGitState,
  stashId: string
): { nextState: LocalGitState; entry: GitStashEntry } | null {
  const entry = state.stashes.find((s) => s.id === stashId);
  if (!entry) return null;
  return {
    nextState: {
      ...state,
      stashes: state.stashes.filter((s) => s.id !== stashId),
    },
    entry,
  };
}

/**
 * Fast Myers-like LCS line diff producing clean context + change hunks.
 */
export function computeDiffHunks(baseText: string, workingText: string, contextLines = 3): DiffHunk[] {
  const a = baseText === '' ? [] : baseText.split('\n');
  const b = workingText === '' ? [] : workingText.split('\n');

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;

  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const aMid = a.slice(prefix, a.length - suffix);
  const bMid = b.slice(prefix, b.length - suffix);

  const ops: DiffLine[] = [];
  for (let i = 0; i < prefix; i++) {
    ops.push({ type: 'context', oldLine: i + 1, newLine: i + 1, text: a[i] });
  }

  if (aMid.length * bMid.length <= 240_000) {
    const m = aMid.length;
    const n = bMid.length;
    const dp: Int32Array[] = Array.from({ length: m + 1 }, () => new Int32Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (aMid[i] === bMid[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
        else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (aMid[i] === bMid[j]) {
        ops.push({
          type: 'context',
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
          text: aMid[i],
        });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ type: 'del', oldLine: prefix + i + 1, newLine: null, text: aMid[i] });
        i++;
      } else {
        ops.push({ type: 'add', oldLine: null, newLine: prefix + j + 1, text: bMid[j] });
        j++;
      }
    }
    while (i < m) {
      ops.push({ type: 'del', oldLine: prefix + i + 1, newLine: null, text: aMid[i] });
      i++;
    }
    while (j < n) {
      ops.push({ type: 'add', oldLine: null, newLine: prefix + j + 1, text: bMid[j] });
      j++;
    }
  } else {
    for (let i = 0; i < aMid.length; i++) {
      ops.push({ type: 'del', oldLine: prefix + i + 1, newLine: null, text: aMid[i] });
    }
    for (let j = 0; j < bMid.length; j++) {
      ops.push({ type: 'add', oldLine: null, newLine: prefix + j + 1, text: bMid[j] });
    }
  }

  for (let s = 0; s < suffix; s++) {
    const aIdx = a.length - suffix + s;
    const bIdx = b.length - suffix + s;
    ops.push({ type: 'context', oldLine: aIdx + 1, newLine: bIdx + 1, text: a[aIdx] });
  }

  const changeIndices: number[] = [];
  for (let k = 0; k < ops.length; k++) {
    if (ops[k].type !== 'context') changeIndices.push(k);
  }
  if (changeIndices.length === 0) return [];

  const hunks: DiffHunk[] = [];
  let hStart = Math.max(0, changeIndices[0] - contextLines);
  let hEnd = Math.min(ops.length - 1, changeIndices[0] + contextLines);

  for (let c = 1; c < changeIndices.length; c++) {
    const nextStart = Math.max(0, changeIndices[c] - contextLines);
    const nextEnd = Math.min(ops.length - 1, changeIndices[c] + contextLines);
    if (nextStart <= hEnd + 1) {
      hEnd = Math.max(hEnd, nextEnd);
    } else {
      hunks.push(buildHunkFromSlice(ops.slice(hStart, hEnd + 1), hunks.length));
      hStart = nextStart;
      hEnd = nextEnd;
    }
  }
  hunks.push(buildHunkFromSlice(ops.slice(hStart, hEnd + 1), hunks.length));

  return hunks;
}

function buildHunkFromSlice(slice: DiffLine[], idx: number): DiffHunk {
  const firstOld = slice.find((l) => l.oldLine !== null)?.oldLine ?? 1;
  const firstNew = slice.find((l) => l.newLine !== null)?.newLine ?? 1;
  const oldCount = slice.filter((l) => l.type !== 'add').length;
  const newCount = slice.filter((l) => l.type !== 'del').length;
  return {
    id: `hunk_${idx}_${firstOld}_${firstNew}`,
    oldStart: firstOld,
    oldCount,
    newStart: firstNew,
    newCount,
    lines: slice,
  };
}

/**
 * Reverts a single DiffHunk inside `workingText` back to its `baseText` lines.
 */
export function revertSingleHunk(workingText: string, hunk: DiffHunk): string {
  const workingLines = workingText === '' ? [] : workingText.split('\n');
  const startIdx = Math.max(0, hunk.newStart - 1);
  const replacement = hunk.lines
    .filter((l) => l.type !== 'add')
    .map((l) => l.text);
  const nextLines = [
    ...workingLines.slice(0, startIdx),
    ...replacement,
    ...workingLines.slice(startIdx + hunk.newCount),
  ];
  return nextLines.join('\n');
}

function countLinesFast(text: string): number {
  if (!text) return 0;
  let count = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) count++;
  }
  return count;
}

export function computeGitStatus(
  files: FileWithPath[],
  gitState: LocalGitState
): GitFileStatus[] {
  const stagedSet = new Set(gitState.stagedPaths);
  const fileByPath = new Map<string, FileWithPath>();
  for (const f of files) {
    fileByPath.set(f.path, f);
  }

  const allPaths = new Set<string>([
    ...Object.keys(gitState.headSnapshot),
    ...files.map((f) => f.path),
  ]);

  // Skip expensive line-by-line LCS diffing when hundreds of files changed at once
  const fastMode = allPaths.size > 120;
  const statuses: GitFileStatus[] = [];
  for (const path of allPaths) {
    const base = gitState.headSnapshot[path];
    const current = fileByPath.get(path);

    if (base === undefined && current) {
      statuses.push({
        fileId: current.id,
        path,
        name: current.name,
        status: 'A',
        staged: stagedSet.has(path),
        additions: countLinesFast(current.content),
        deletions: 0,
        baseContent: '',
        workingContent: current.content,
      });
    } else if (base !== undefined && !current) {
      statuses.push({
        fileId: null,
        path,
        name: path.split('/').pop() || path,
        status: 'D',
        staged: stagedSet.has(path),
        additions: 0,
        deletions: countLinesFast(base),
        baseContent: base,
        workingContent: '',
      });
    } else if (base !== undefined && current && base !== current.content) {
      let additions = 0;
      let deletions = 0;
      if (fastMode || base.length > 24000 || current.content.length > 24000) {
        const delta = countLinesFast(current.content) - countLinesFast(base);
        if (delta >= 0) additions = delta;
        else deletions = -delta;
      } else {
        const hunks = computeDiffHunks(base, current.content, 0);
        for (const h of hunks) {
          for (const l of h.lines) {
            if (l.type === 'add') additions++;
            else if (l.type === 'del') deletions++;
          }
        }
      }
      statuses.push({
        fileId: current.id,
        path,
        name: current.name,
        status: 'M',
        staged: stagedSet.has(path),
        additions,
        deletions,
        baseContent: base,
        workingContent: current.content,
      });
    }
  }

  statuses.sort((a, b) => a.path.localeCompare(b.path));
  return statuses;
}

export function createLocalCommit(
  gitState: LocalGitState,
  files: FileWithPath[],
  message: string,
  options?: { amend?: boolean }
): LocalGitState | null {
  const trimmed = message.trim();
  if (!trimmed) return null;

  const statuses = computeGitStatus(files, gitState);
  const toCommit =
    gitState.stagedPaths.length > 0
      ? statuses.filter((s) => s.staged)
      : statuses;

  if (toCommit.length === 0 && !options?.amend) return null;

  const nextHead: Record<string, string> = { ...gitState.headSnapshot };
  for (const item of toCommit) {
    if (item.status === 'D') {
      delete nextHead[item.path];
    } else {
      nextHead[item.path] = item.workingContent;
    }
  }

  const now = new Date().toISOString();

  if (options?.amend && gitState.commits.length > 0) {
    const [latest, ...restCommits] = gitState.commits;
    const mergedFiles = new Map(latest.changedFiles.map((cf) => [cf.path, cf]));
    for (const c of toCommit) {
      mergedFiles.set(c.path, {
        path: c.path,
        status: c.status,
        additions: c.additions,
        deletions: c.deletions,
      });
    }
    const amended: GitCommit = {
      ...latest,
      id: `commit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      shortHash: makeHash(`amend:${trimmed}:${now}:${mergedFiles.size}`),
      message: trimmed,
      timestamp: now,
      changedFiles: Array.from(mergedFiles.values()),
      snapshot: { ...nextHead },
    };
    return {
      ...gitState,
      stagedPaths: [],
      conflictPaths: [],
      pendingMergeSource: null,
      headSnapshot: nextHead,
      branchHeads: {
        ...(gitState.branchHeads ?? {}),
        [gitState.branch]: { ...nextHead },
      },
      pushedCommitIds: gitState.pushedCommitIds.filter((id) => id !== latest.id),
      commits: [amended, ...restCommits],
    };
  }

  const commit: GitCommit = {
    id: `commit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    shortHash: makeHash(`${trimmed}:${now}:${toCommit.length}`),
    message: trimmed,
    branch: gitState.branch,
    mergeFrom: gitState.pendingMergeSource ?? undefined,
    timestamp: now,
    changedFiles: toCommit.map((c) => ({
      path: c.path,
      status: c.status,
      additions: c.additions,
      deletions: c.deletions,
    })),
    snapshot: { ...nextHead },
  };

  return {
    ...gitState,
    stagedPaths: [],
    conflictPaths: [],
    pendingMergeSource: null,
    headSnapshot: nextHead,
    branchHeads: {
      ...(gitState.branchHeads ?? {}),
      [gitState.branch]: { ...nextHead },
    },
    commits: [commit, ...gitState.commits],
  };
}
