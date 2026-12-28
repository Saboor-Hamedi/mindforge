/**
 * @file src/features/agent/mentorMemory.ts
 * @description Per-project learner memory (skill level, active goal, topics practiced)
 * plus fast FNV-1a file hashing for delta-only AI Mentor payloads and cached line counts.
 */

export type LearnerLevel = 'beginner' | 'intermediate' | 'advanced';

export interface MentorLearnerMemory {
  level: LearnerLevel;
  activeGoal: string;
  topics: string[];
  updatedAt: number;
}

const STORAGE_KEY_PREFIX = 'mindforge_mentor_memory_v1:';

export const DEFAULT_LEARNER_MEMORY: MentorLearnerMemory = {
  level: 'intermediate',
  activeGoal: '',
  topics: [],
  updatedAt: 0,
};

function memoryKey(workspaceId: string): string {
  return `${STORAGE_KEY_PREFIX}${workspaceId || 'default'}`;
}

export function loadMentorMemory(workspaceId: string): MentorLearnerMemory {
  if (typeof window === 'undefined') return { ...DEFAULT_LEARNER_MEMORY };
  try {
    const raw = window.localStorage.getItem(memoryKey(workspaceId));
    if (!raw) return { ...DEFAULT_LEARNER_MEMORY };
    const parsed = JSON.parse(raw) as Partial<MentorLearnerMemory>;
    const level: LearnerLevel =
      parsed.level === 'beginner' || parsed.level === 'intermediate' || parsed.level === 'advanced'
        ? parsed.level
        : 'intermediate';
    return {
      level,
      activeGoal: typeof parsed.activeGoal === 'string' ? parsed.activeGoal.slice(0, 220) : '',
      topics: Array.isArray(parsed.topics)
        ? parsed.topics.filter((t): t is string => typeof t === 'string').slice(0, 12)
        : [],
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    };
  } catch {
    return { ...DEFAULT_LEARNER_MEMORY };
  }
}

export function saveMentorMemory(workspaceId: string, memory: MentorLearnerMemory): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      memoryKey(workspaceId),
      JSON.stringify({
        ...memory,
        activeGoal: memory.activeGoal.slice(0, 220),
        topics: memory.topics.slice(0, 12),
        updatedAt: Date.now(),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function formatLearnerMemoryForPrompt(memory: MentorLearnerMemory): string {
  const parts: string[] = [`Learner level: ${memory.level}`];
  if (memory.activeGoal.trim()) parts.push(`Current goal: ${memory.activeGoal.trim()}`);
  if (memory.topics.length > 0) parts.push(`Topics practicing: ${memory.topics.join(', ')}`);
  return parts.join('\n');
}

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
