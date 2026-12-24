import { FileWithPath } from '../types';

export interface GitCommit {
  id: string;
  shortHash: string;
  message: string;
  branch: string;
  timestamp: string;
  changedFiles: Array<{ path: string; status: 'M' | 'A' | 'D'; additions: number; deletions: number }>;
  snapshot: Record<string, string>; // path -> content at commit time
}

export interface LocalGitState {
  branch: string;
  branches: string[];
  stagedPaths: string[];
  commits: GitCommit[];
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

export function loadLocalGitState(initialFiles: FileWithPath[]): LocalGitState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalGitState;
      if (parsed && parsed.headSnapshot && Array.isArray(parsed.commits)) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }

  const snap = buildSnapshotFromFiles(initialFiles);
  const now = new Date().toISOString();
  const initialCommit: GitCommit = {
    id: `commit_${Date.now()}`,
    shortHash: makeHash(`init:${now}:${Object.keys(snap).length}`),
    message: 'Initial workspace snapshot',
    branch: 'main',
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
    branch: 'main',
    branches: ['main'],
    stagedPaths: [],
    commits: [initialCommit],
    headSnapshot: snap,
  };
}

export function saveLocalGitState(state: LocalGitState): void {
  try {
    // Keep last 25 commits to stay comfortably within localStorage quota
    const trimmed: LocalGitState = {
      ...state,
      commits: state.commits.slice(0, 25),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore quota errors
  }
}

/**
 * Fast Myers-like LCS line diff producing clean context + change hunks.
 */
export function computeDiffHunks(baseText: string, workingText: string, contextLines = 3): DiffHunk[] {
  const a = baseText === '' ? [] : baseText.split('\n');
  const b = workingText === '' ? [] : workingText.split('\n');

  // Guard very large files with linear prefix/suffix trim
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

  // DP LCS for reasonable mid-slices (fallback to simple replace if huge)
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

  // Group change runs into hunks with surrounding context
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

  const statuses: GitFileStatus[] = [];
  for (const path of allPaths) {
    const base = gitState.headSnapshot[path];
    const current = fileByPath.get(path);

    if (base === undefined && current) {
      const additions = current.content ? current.content.split('\n').length : 0;
      statuses.push({
        fileId: current.id,
        path,
        name: current.name,
        status: 'A',
        staged: stagedSet.has(path),
        additions,
        deletions: 0,
        baseContent: '',
        workingContent: current.content,
      });
    } else if (base !== undefined && !current) {
      const deletions = base ? base.split('\n').length : 0;
      statuses.push({
        fileId: null,
        path,
        name: path.split('/').pop() || path,
        status: 'D',
        staged: stagedSet.has(path),
        additions: 0,
        deletions,
        baseContent: base,
        workingContent: '',
      });
    } else if (base !== undefined && current && base !== current.content) {
      const hunks = computeDiffHunks(base, current.content, 0);
      let additions = 0;
      let deletions = 0;
      for (const h of hunks) {
        for (const l of h.lines) {
          if (l.type === 'add') additions++;
          else if (l.type === 'del') deletions++;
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
  message: string
): LocalGitState | null {
  const trimmed = message.trim();
  if (!trimmed) return null;

  const statuses = computeGitStatus(files, gitState);
  const toCommit =
    gitState.stagedPaths.length > 0
      ? statuses.filter((s) => s.staged)
      : statuses;

  if (toCommit.length === 0) return null;

  const nextHead: Record<string, string> = { ...gitState.headSnapshot };
  for (const item of toCommit) {
    if (item.status === 'D') {
      delete nextHead[item.path];
    } else {
      nextHead[item.path] = item.workingContent;
    }
  }

  const now = new Date().toISOString();
  const commit: GitCommit = {
    id: `commit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    shortHash: makeHash(`${trimmed}:${now}:${toCommit.length}`),
    message: trimmed,
    branch: gitState.branch,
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
    headSnapshot: nextHead,
    commits: [commit, ...gitState.commits],
  };
}
