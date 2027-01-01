/**
 * @file src/features/agent/mentorMemory.ts
 * @description Fast FNV-1a file hashing and delta-only project payload builder
 * plus O(n) line counting for the AI Agent.
 */

/**
 * Fast, collision-resistant FNV-1a 32-bit content hash for delta payload diffing.
 * Zero allocations and runs in microseconds per file.
 */
export function hashFileContent(content: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < content.length; i++) {
    h ^= content.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(36)}:${content.length}`;
}

/**
 * Counts newline characters in O(n) without allocating a split array.
 */
export function countLinesFast(content: string): number {
  if (!content) return 1;
  let count = 1;
  for (let i = 0; i < content.length; i++) {
    if (content.charCodeAt(i) === 10) count++;
  }
  return count;
}

export interface DeltaProjectFile {
  path: string;
  language: string;
  hash: string;
  lines: number;
  content?: string;
}

/**
 * Builds a compact delta payload for the Mentor agent:
 * - Always sends full content for active, pinned, or newly modified files.
 * - Sends metadata only (`path`, `language`, `hash`, `lines`) for unchanged background files
 *   so the payload stays tiny while the mentor can still fetch any file on demand.
 */
export function buildDeltaProjectFiles(opts: {
  files: Array<{ path: string; language: string; content: string }>;
  activeFilePath: string | null;
  pinnedPaths: string[];
  lastSentHashes: Map<string, string>;
  forceFull?: boolean;
}): { payloadFiles: DeltaProjectFile[]; sentFullCount: number; skippedCount: number } {
  const priority = new Set<string>(opts.pinnedPaths);
  if (opts.activeFilePath) priority.add(opts.activeFilePath);

  const payloadFiles: DeltaProjectFile[] = [];
  let sentFullCount = 0;
  let skippedCount = 0;

  for (const f of opts.files) {
    const hash = hashFileContent(f.content);
    const prevHash = opts.lastSentHashes.get(f.path);
    const needsFull =
      opts.forceFull || priority.has(f.path) || prevHash !== hash || f.content.length <= 2500;

    if (needsFull) {
      payloadFiles.push({
        path: f.path,
        language: f.language,
        hash,
        lines: countLinesFast(f.content),
        content: f.content,
      });
      opts.lastSentHashes.set(f.path, hash);
      sentFullCount++;
    } else {
      payloadFiles.push({
        path: f.path,
        language: f.language,
        hash,
        lines: countLinesFast(f.content),
      });
      skippedCount++;
    }
  }

  // Prune hashes for deleted files
  const livePaths = new Set(opts.files.map((f) => f.path));
  for (const key of opts.lastSentHashes.keys()) {
    if (!livePaths.has(key)) opts.lastSentHashes.delete(key);
  }

  return { payloadFiles, sentFullCount, skippedCount };
}
