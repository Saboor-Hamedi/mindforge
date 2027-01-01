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

const BINARY_OR_MEDIA_RE =
  /\.(png|jpe?g|gif|webp|bmp|ico|icns|avif|tiff?|woff2?|ttf|otf|eot|pdf|zip|gz|tar|7z|rar|exe|dll|so|dylib|rlib|wasm|sqlite3?|db|map|mp3|mp4|wav|ogg|webm|mov|avi|mkv|bin|dat)$/i;

/** Default budget keeping JSON payloads comfortably below typical 4–10 MB server caps. */
export const DEFAULT_MAX_DELTA_TOTAL_CHARS = 1_600_000;
export const DEFAULT_MAX_PRIORITY_FILE_CHARS = 220_000;
export const DEFAULT_MAX_BACKGROUND_FILE_CHARS = 90_000;

export function isBinaryOrDataUriFile(filePath: string, content: string): boolean {
  if (BINARY_OR_MEDIA_RE.test(filePath)) return true;
  if (!content) return false;
  const head = content.slice(0, 64).trimStart().toLowerCase();
  return head.startsWith('data:image/') || head.startsWith('data:application/octet-stream') || head.startsWith('data:audio/') || head.startsWith('data:video/');
}

/**
 * Builds a compact delta payload for the Mentor agent:
 * - Never embeds binary/image files or base64 data URIs (metadata only).
 * - Always prioritizes active, pinned, and modified files within a total byte budget.
 * - Sends metadata only (`path`, `language`, `hash`, `lines`) for unchanged or over-budget files
 *   so the payload stays lean while the mentor can still fetch any file on demand.
 */
export function buildDeltaProjectFiles(opts: {
  files: Array<{ path: string; language: string; content: string }>;
  activeFilePath: string | null;
  pinnedPaths: string[];
  lastSentHashes: Map<string, string>;
  forceFull?: boolean;
  maxTotalChars?: number;
}): { payloadFiles: DeltaProjectFile[]; sentFullCount: number; skippedCount: number } {
  const priority = new Set<string>(opts.pinnedPaths);
  if (opts.activeFilePath) priority.add(opts.activeFilePath);
  const maxTotalChars = opts.maxTotalChars ?? DEFAULT_MAX_DELTA_TOTAL_CHARS;
  let usedChars = 0;

  const payloadFiles: DeltaProjectFile[] = [];
  let sentFullCount = 0;
  let skippedCount = 0;

  // Order priority files first so the active/pinned files always get budget before background files.
  const ordered = [...opts.files].sort((a, b) => {
    const aPri = priority.has(a.path) ? 0 : 1;
    const bPri = priority.has(b.path) ? 0 : 1;
    if (aPri !== bPri) return aPri - bPri;
    return a.content.length - b.content.length;
  });

  const byPath = new Map<string, DeltaProjectFile>();

  for (const f of ordered) {
    const isBinary = isBinaryOrDataUriFile(f.path, f.content);
    const hash = isBinary ? `bin:${f.content.length}` : hashFileContent(f.content);
    const lines = isBinary ? 1 : countLinesFast(f.content);
    if (isBinary) {
      byPath.set(f.path, { path: f.path, language: f.language, hash, lines });
      opts.lastSentHashes.set(f.path, hash);
      skippedCount++;
      continue;
    }

    const prevHash = opts.lastSentHashes.get(f.path);
    const isPri = priority.has(f.path);
    const wantsFull = opts.forceFull || isPri || prevHash !== hash || f.content.length <= 2500;
    const perFileCap = isPri ? DEFAULT_MAX_PRIORITY_FILE_CHARS : DEFAULT_MAX_BACKGROUND_FILE_CHARS;
    const fitsBudget = usedChars + Math.min(f.content.length, perFileCap) <= maxTotalChars;

    if (wantsFull && (fitsBudget || isPri)) {
      const clipped =
        f.content.length > perFileCap
          ? `${f.content.slice(0, perFileCap)}\n…(truncated for payload budget)`
          : f.content;
      byPath.set(f.path, {
        path: f.path,
        language: f.language,
        hash,
        lines,
        content: clipped,
      });
      usedChars += clipped.length;
      opts.lastSentHashes.set(f.path, hash);
      sentFullCount++;
    } else {
      byPath.set(f.path, { path: f.path, language: f.language, hash, lines });
      skippedCount++;
    }
  }

  for (const f of opts.files) {
    const item = byPath.get(f.path);
    if (item) payloadFiles.push(item);
  }

  // Prune hashes for deleted files
  const livePaths = new Set(opts.files.map((f) => f.path));
  for (const key of opts.lastSentHashes.keys()) {
    if (!livePaths.has(key)) opts.lastSentHashes.delete(key);
  }

  return { payloadFiles, sentFullCount, skippedCount };
}
