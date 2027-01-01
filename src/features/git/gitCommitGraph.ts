/**
 * @file src/features/git/gitCommitGraph.ts
 * @description Lightweight, zero-dependency Git commit log parser & SVG lane graph layout.
 * Engineered to stay O(N) and silky-fast even on repositories with thousands of commits.
 */

export interface DiskGitCommit {
  hash: string;
  shortHash: string;
  parents: string[];
  refs: string[];
  author: string;
  timestamp: string;
  message: string;
}

export interface CommitFileStat {
  path: string;
  additions: number;
  deletions: number;
  binary: boolean;
}

export interface AheadBehindCount {
  ahead: number;
  behind: number;
}

export interface PorcelainStatusEntry {
  path: string;
  indexStatus: string;
  workTreeStatus: string;
  staged: boolean;
  status: 'A' | 'M' | 'D' | 'R' | 'U';
}

export function parseGitNumstat(stdout: string): CommitFileStat[] {
  if (!stdout.trim()) return [];
  const out: CommitFileStat[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (!line) continue;
    const parts = line.split('\t');
    if (parts.length < 3) continue;
    const [addRaw, delRaw, ...pathParts] = parts;
    const binary = addRaw === '-' || delRaw === '-';
    out.push({
      path: pathParts.join('\t').trim(),
      additions: binary ? 0 : Math.max(0, Number(addRaw) || 0),
      deletions: binary ? 0 : Math.max(0, Number(delRaw) || 0),
      binary,
    });
  }
  return out;
}

export function parseAheadBehind(stdout: string): AheadBehindCount | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(/\s+/);
  if (parts.length !== 2) return null;
  const ahead = Number(parts[0]);
  const behind = Number(parts[1]);
  if (Number.isNaN(ahead) || Number.isNaN(behind)) return null;
  return { ahead, behind };
}

export interface ParsedGitBranches {
  localBranches: string[];
  remoteBranches: string[];
}

/** Extract the local branch name from a remote tracking ref (e.g. `origin/feature/x` -> `feature/x`). */
export function getLocalNameFromRemoteBranch(remoteRef: string): string {
  const clean = remoteRef.trim().replace(/^refs\/remotes\//, '').replace(/^remotes\//, '');
  const slash = clean.indexOf('/');
  return slash !== -1 ? clean.slice(slash + 1) : clean;
}

/**
 * Parse either `git for-each-ref --format=%(refname) refs/heads refs/remotes`
 * or `git branch -a` output into deduplicated local and remote branch lists.
 * Filters out symbolic `HEAD` pointers and hides remote branches whose local
 * counterpart already exists on the default remote so users see clean entries.
 */
export function parseGitBranchesOutput(
  stdout: string,
  currentBranch?: string | null,
  defaultRemote = 'origin'
): ParsedGitBranches {
  const localSet = new Set<string>();
  const rawRemoteSet = new Set<string>();

  for (const rawLine of stdout.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.includes('->')) continue;
    // Strip active marker (`* `) or worktree marker (`+ `) from `git branch -a` output
    line = line.replace(/^[*+]\s+/, '').trim();
    if (!line || line.startsWith('(')) continue;

    if (line.startsWith('refs/heads/')) {
      const name = line.slice('refs/heads/'.length).trim();
      if (name && name !== 'HEAD') localSet.add(name);
    } else if (line.startsWith('refs/remotes/')) {
      const ref = line.slice('refs/remotes/'.length).trim();
      if (!ref || ref.endsWith('/HEAD') || ref === defaultRemote) continue;
      rawRemoteSet.add(ref);
    } else if (line.startsWith('remotes/')) {
      const ref = line.slice('remotes/'.length).trim();
      if (!ref || ref.endsWith('/HEAD') || ref === defaultRemote) continue;
      rawRemoteSet.add(ref);
    } else if (line !== 'HEAD') {
      localSet.add(line);
    }
  }

  if (currentBranch && currentBranch !== 'HEAD') {
    localSet.add(currentBranch);
  }

  const localBranches = Array.from(localSet);
  const remotePrefix = `${defaultRemote}/`;
  const remoteBranches = Array.from(rawRemoteSet).filter((ref) => {
    if (ref.endsWith('/HEAD')) return false;
    if (ref.startsWith(remotePrefix)) {
      const shortName = ref.slice(remotePrefix.length);
      if (localSet.has(shortName)) return false;
    }
    return true;
  });

  localBranches.sort((a, b) => {
    if (currentBranch && a === currentBranch) return -1;
    if (currentBranch && b === currentBranch) return 1;
    return a.localeCompare(b);
  });
  remoteBranches.sort((a, b) => a.localeCompare(b));

  return { localBranches, remoteBranches };
}

export function parseGitStatusPorcelain(stdout: string): PorcelainStatusEntry[] {
  if (!stdout) return [];
  const tokens = stdout.split('\0').filter(Boolean);
  const out: PorcelainStatusEntry[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const rec = tokens[i];
    if (rec.length < 4) continue;
    const x = rec[0];
    const y = rec[1];
    let filePath = rec.slice(3);
    if (x === 'R' || x === 'C') {
      // Skip original path token for rename/copy in -z format
      if (i + 1 < tokens.length) i++;
    }
    const isConflict =
      (x === 'U' || y === 'U') || (x === 'A' && y === 'A') || (x === 'D' && y === 'D');
    const status: PorcelainStatusEntry['status'] = isConflict
      ? 'U'
      : x === '?' || x === 'A' || y === 'A'
        ? 'A'
        : x === 'D' || y === 'D'
          ? 'D'
          : x === 'R'
            ? 'R'
            : 'M';
    out.push({
      path: filePath,
      indexStatus: x,
      workTreeStatus: y,
      staged: x !== ' ' && x !== '?',
      status,
    });
  }
  return out;
}

export interface GraphCommitInput {
  id: string;
  parents: string[];
  isMerge?: boolean;
}

export interface GraphEdge {
  fromLane: number;
  toLane: number;
  color: string;
}

export interface GraphRowLayout {
  lane: number;
  color: string;
  lanesCount: number;
  /** Vertical pass-through lanes that continue straight behind this commit dot. */
  passThrough: Array<{ lane: number; color: string }>;
  /** Edges connecting from top of row into this commit dot (incoming from child commits). */
  incoming: GraphEdge[];
  /** Edges connecting from this commit dot down to parent lanes at bottom of row. */
  outgoing: GraphEdge[];
}

export const GRAPH_LANE_COLORS = [
  '#7AA2F7', // blue
  '#9ECE6A', // green
  '#BB9AF7', // purple
  '#FF9E64', // orange
  '#7DCFFF', // cyan
  '#F7768E', // rose
  '#E0AF68', // amber
  '#73DACA', // teal
];

export const GIT_LOG_FORMAT = '%H%x1f%h%x1f%P%x1f%D%x1f%an%x1f%aI%x1f%s';

export function parseDiskGitLog(stdout: string): DiskGitCommit[] {
  if (!stdout.trim()) return [];
  const lines = stdout.split(/\r?\n/);
  const commits: DiskGitCommit[] = [];
  for (const line of lines) {
    if (!line) continue;
    const parts = line.split('\x1f');
    if (parts.length < 7) continue;
    const [hash, shortHash, parentsRaw, refsRaw, author, timestamp, ...msgParts] = parts;
    const trimmedHash = hash.trim();
    if (!trimmedHash) continue;
    const parents = parentsRaw.trim() ? parentsRaw.trim().split(/\s+/).filter(Boolean) : [];
    const refs = refsRaw.trim()
      ? refsRaw
          .split(',')
          .map((r) => r.trim())
          .filter((r) => Boolean(r) && !r.includes('HEAD -> HEAD'))
      : [];
    commits.push({
      hash: trimmedHash,
      shortHash: shortHash.trim() || trimmedHash.slice(0, 7),
      parents,
      refs,
      author: author.trim(),
      timestamp: timestamp.trim(),
      message: msgParts.join(' ').trim() || '(no message)',
    });
  }
  return commits;
}

export function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo`;
  return `${Math.floor(months / 12)}y`;
}

/**
 * Computes compact Git commit graph lanes capped to `maxLanes` so dense histories
 * never push the commit message out of a narrow sidebar.
 */
export function computeCommitGraph(
  commits: GraphCommitInput[],
  maxLanes = 6
): GraphRowLayout[] {
  const active: Array<{ hash: string; colorIdx: number }> = [];
  let nextColor = 0;

  const allocColor = () => {
    const c = nextColor % GRAPH_LANE_COLORS.length;
    nextColor++;
    return c;
  };

  const results: GraphRowLayout[] = [];

  for (const commit of commits) {
    // Find existing lanes expecting this commit
    const matchedIndices: number[] = [];
    for (let i = 0; i < active.length; i++) {
      if (active[i].hash === commit.id) matchedIndices.push(i);
    }

    let lane: number;
    let colorIdx: number;
    const incoming: GraphEdge[] = [];

    if (matchedIndices.length === 0) {
      // Branch head / orphan tip
      lane = Math.min(active.length, maxLanes - 1);
      colorIdx = allocColor();
      if (active.length < maxLanes) {
        active.push({ hash: commit.id, colorIdx });
      }
    } else {
      lane = matchedIndices[0];
      colorIdx = active[lane].colorIdx;
      for (const idx of matchedIndices) {
        if (idx !== lane) {
          incoming.push({
            fromLane: idx,
            toLane: lane,
            color: GRAPH_LANE_COLORS[active[idx].colorIdx],
          });
        }
      }
      // Remove duplicate lanes pointing to this same commit (high-to-low)
      for (let k = matchedIndices.length - 1; k >= 1; k--) {
        active.splice(matchedIndices[k], 1);
      }
    }

    const color = GRAPH_LANE_COLORS[colorIdx];
    const passThrough: Array<{ lane: number; color: string }> = [];
    for (let i = 0; i < active.length; i++) {
      if (i !== lane) {
        passThrough.push({ lane: i, color: GRAPH_LANE_COLORS[active[i].colorIdx] });
      }
    }

    const outgoing: GraphEdge[] = [];
    const parents = commit.parents;

    if (parents.length === 0) {
      // Root commit — terminate lane
      active.splice(lane, 1);
    } else {
      // First parent continues down the same lane
      const firstParent = parents[0];
      const existingFirst = active.findIndex((a, idx) => idx !== lane && a.hash === firstParent);
      if (existingFirst !== -1) {
        outgoing.push({ fromLane: lane, toLane: existingFirst, color });
        active.splice(lane, 1);
      } else {
        active[lane] = { hash: firstParent, colorIdx };
        outgoing.push({ fromLane: lane, toLane: lane, color });
      }

      // Additional parents (merges) spawn or join lanes
      for (let p = 1; p < parents.length; p++) {
        const parentHash = parents[p];
        const existing = active.findIndex((a) => a.hash === parentHash);
        if (existing !== -1) {
          outgoing.push({
            fromLane: lane,
            toLane: existing,
            color: GRAPH_LANE_COLORS[active[existing].colorIdx],
          });
        } else if (active.length < maxLanes) {
          const newColor = allocColor();
          const targetLane = active.length;
          active.push({ hash: parentHash, colorIdx: newColor });
          outgoing.push({
            fromLane: lane,
            toLane: targetLane,
            color: GRAPH_LANE_COLORS[newColor],
          });
        }
      }
    }

    results.push({
      lane: Math.min(lane, maxLanes - 1),
      color,
      lanesCount: Math.max(
        1,
        Math.min(
          maxLanes,
          Math.max(
            lane + 1,
            active.length,
            ...incoming.map((e) => Math.max(e.fromLane, e.toLane) + 1),
            ...outgoing.map((e) => Math.max(e.fromLane, e.toLane) + 1)
          )
        )
      ),
      passThrough,
      incoming,
      outgoing,
    });
  }

  return results;
}
