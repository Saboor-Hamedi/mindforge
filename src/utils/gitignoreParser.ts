/**
 * @file src/utils/gitignoreParser.ts
 * @description Parses workspace `.gitignore` files into normalized exclusion patterns
 * so Search, Explorer, Knowledge Graph, and AI automatically skip ignored build/cache files.
 */
import { normalizeExcludePattern } from './excludeFilter';

export interface GitignoreFileLike {
  path: string;
  content: string;
  name?: string;
}

/** Parse raw `.gitignore` file text into normalized exclusion patterns, optionally scoped to a directory. */
export function parseGitignoreContent(content: string, baseDir = ''): string[] {
  if (!content) return [];
  const cleanDir = normalizeExcludePattern(baseDir);
  const out: string[] = [];
  const seen = new Set<string>();

  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('#')) continue;
    // Skip negation rules (excludeFilter is additive; negations shouldn't become excludes)
    if (raw.startsWith('!')) continue;

    const anchored = raw.startsWith('/');
    const cleaned = normalizeExcludePattern(raw);
    if (!cleaned || cleaned === '.' || cleaned === '..') continue;

    let pattern = cleaned;
    if (cleanDir) {
      // Nested `.gitignore` rules apply relative to the directory containing it
      pattern = anchored || cleaned.includes('/') ? `${cleanDir}/${cleaned}` : `${cleanDir}/**/${cleaned}`;
    } else if (!anchored && !cleaned.includes('/')) {
      // Single-segment root pattern matches at any depth via excludeFilter's segment matching
      pattern = cleaned;
    }

    const key = pattern.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(pattern);
    }
  }
  return out;
}

/** Extract and deduplicate ignore patterns from all `.gitignore` files in the workspace. */
export function extractGitignorePatterns(files: ReadonlyArray<GitignoreFileLike>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const normPath = normalizeExcludePattern(f.path);
    const slashIdx = normPath.lastIndexOf('/');
    const baseName = (f.name ?? (slashIdx === -1 ? normPath : normPath.slice(slashIdx + 1))).toLowerCase();
    if (baseName !== '.gitignore') continue;
    const baseDir = slashIdx === -1 ? '' : normPath.slice(0, slashIdx);
    const parsed = parseGitignoreContent(f.content, baseDir);
    for (let j = 0; j < parsed.length; j++) {
      const key = parsed[j].toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(parsed[j]);
      }
    }
  }
  return out;
}

/** Merge manual exclusion patterns with optional `.gitignore` patterns without duplicates. */
export function resolveEffectiveExcludePatterns(
  manualPatterns: ReadonlyArray<string>,
  files: ReadonlyArray<GitignoreFileLike>,
  respectGitignore = true
): { effective: string[]; gitignorePatterns: string[] } {
  const gitignorePatterns = respectGitignore ? extractGitignorePatterns(files) : [];
  if (gitignorePatterns.length === 0) {
    return { effective: Array.from(manualPatterns), gitignorePatterns: [] };
  }

  const effective: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < manualPatterns.length; i++) {
    const pat = manualPatterns[i];
    const key = normalizeExcludePattern(pat).toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    effective.push(pat);
  }
  for (let i = 0; i < gitignorePatterns.length; i++) {
    const pat = gitignorePatterns[i];
    const key = normalizeExcludePattern(pat).toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    effective.push(pat);
  }
  return { effective, gitignorePatterns };
}
