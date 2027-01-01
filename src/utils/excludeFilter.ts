import { FileWithPath, WorkspaceNode } from '../types';
import { buildNodePath, buildNodePathMap } from './workspace';

export interface ExcludePreset {
  pattern: string;
  label: string;
  description: string;
}

export const PRESET_EXCLUDE_PATTERNS: ExcludePreset[] = [
  { pattern: 'node_modules', label: 'node_modules', description: 'Hide JavaScript/TypeScript package dependencies' },
  { pattern: '.git', label: '.git', description: 'Hide Git repository internals & object history' },
  { pattern: '.gitignore', label: '.gitignore', description: 'Hide .gitignore file from Explorer, Search & Agent' },
  { pattern: 'dist', label: 'dist', description: 'Hide compiled production build bundles' },
  { pattern: 'build', label: 'build', description: 'Hide build output artifacts' },
  { pattern: '__pycache__', label: '__pycache__', description: 'Hide Python bytecode caches' },
  { pattern: '.venv', label: '.venv', description: 'Hide Python virtual environments' },
  { pattern: '.env*', label: '.env*', description: 'Protect environment secret files from AI Agent' },
  { pattern: '*.lock', label: '*.lock', description: 'Hide lockfiles (package-lock, yarn.lock, poetry.lock)' },
];

export const DEFAULT_EXCLUDE_PATTERNS: string[] = [
  'node_modules',
  '.git',
  '.gitignore',
  'dist',
  '__pycache__',
  '.venv',
  '.env*',
];

interface CompiledPattern {
  isSegment: boolean;
  re: RegExp;
  descendantRe?: RegExp;
}

const compiledPatternCache = new Map<string, CompiledPattern[]>();

/** Normalize user-entered exclude pattern or workspace path cleanly. */
export function normalizeExcludePattern(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(?:\.\/)+/, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
}

function globBodyToRegexSource(cleaned: string): string {
  const escaped = cleaned.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return escaped
    .replace(/\\\*\\\*\//g, '(?:.*/)?')
    .replace(/\\\*\\\*/g, '.*')
    .replace(/\\\*/g, '[^/]*')
    .replace(/\\\?/g, '[^/]');
}

function getCompiledPatterns(patterns: string[]): CompiledPattern[] {
  const key = patterns.join('\0');
  const cached = compiledPatternCache.get(key);
  if (cached) return cached;
  const compiled: CompiledPattern[] = [];
  for (const rawPattern of patterns) {
    const normalized = normalizeExcludePattern(rawPattern);
    if (!normalized) continue;
    const hasLeadingDoubleStar = normalized.startsWith('**/');
    const stripped = normalized
      .replace(/^(?:\*\*\/)+/, '')
      .replace(/(?:\/\*\*)+$/, '')
      .replace(/^\/+/, '')
      .replace(/\/+$/, '');
    if (!stripped) continue;

    const isSegment = !stripped.includes('/');
    const body = globBodyToRegexSource(stripped);
    try {
      if (isSegment) {
        compiled.push({
          isSegment: true,
          re: new RegExp(`^${body}$`, 'i'),
        });
      } else {
        const prefix = hasLeadingDoubleStar ? '(?:.*/)?' : '';
        compiled.push({
          isSegment: false,
          re: new RegExp(`^${prefix}${body}$`, 'i'),
          descendantRe: new RegExp(`^${prefix}${body}/`, 'i'),
        });
      }
    } catch {
      // Skip malformed pattern cleanly without disrupting workspace rendering
    }
  }
  if (compiledPatternCache.size > 64) compiledPatternCache.clear();
  compiledPatternCache.set(key, compiled);
  return compiled;
}

function matchesCompiled(rawPath: string, compiled: CompiledPattern[]): boolean {
  if (compiled.length === 0) return false;
  const normalized = normalizeExcludePattern(rawPath);
  if (!normalized) return false;
  const segments = normalized.split('/');

  for (let i = 0; i < compiled.length; i++) {
    const pat = compiled[i];
    if (pat.isSegment) {
      for (let s = 0; s < segments.length; s++) {
        if (pat.re.test(segments[s])) return true;
      }
    } else {
      if (pat.re.test(normalized) || (pat.descendantRe && pat.descendantRe.test(normalized))) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Matches a workspace path against VS Code-style exclude patterns
 * (e.g. `node_modules`, `.git`, `.gitignore`, `**\/node_modules`, `packages/*\/dist`, `*.lock`, `.env*`).
 */
export function isPathExcluded(rawPath: string, patterns: string[]): boolean {
  if (!patterns || patterns.length === 0) return false;
  return matchesCompiled(rawPath, getCompiledPatterns(patterns));
}

export function filterVisibleFiles(files: FileWithPath[], excludePatterns: string[]): FileWithPath[] {
  if (!excludePatterns || excludePatterns.length === 0) return files;
  const compiled = getCompiledPatterns(excludePatterns);
  if (compiled.length === 0) return files;
  return files.filter((f) => !matchesCompiled(f.path, compiled));
}

export function filterVisibleNodes(
  nodes: WorkspaceNode[],
  excludePatterns: string[],
  precomputedPathMap?: Map<string, string>
): WorkspaceNode[] {
  if (!excludePatterns || excludePatterns.length === 0) return nodes;
  const compiled = getCompiledPatterns(excludePatterns);
  if (compiled.length === 0) return nodes;
  const pathMap = precomputedPathMap ?? buildNodePathMap(nodes);
  const nodeById = new Map<string, WorkspaceNode>();
  for (let i = 0; i < nodes.length; i++) nodeById.set(nodes[i].id, nodes[i]);

  // Enforce strict ancestor-chain exclusion so no child leaks if any parent folder is excluded
  const excludedMemo = new Map<string, boolean>();
  const isNodeExcluded = (id: string, depth = 0): boolean => {
    const cached = excludedMemo.get(id);
    if (cached !== undefined) return cached;
    if (depth > 64) return false;
    const node = nodeById.get(id);
    if (!node) return false;
    const fullPath = pathMap.get(id) ?? node.name;
    if (matchesCompiled(fullPath, compiled) || matchesCompiled(node.name, compiled)) {
      excludedMemo.set(id, true);
      return true;
    }
    if (node.parentId && isNodeExcluded(node.parentId, depth + 1)) {
      excludedMemo.set(id, true);
      return true;
    }
    excludedMemo.set(id, false);
    return false;
  };

  return nodes.filter((n) => !isNodeExcluded(n.id));
}

const LEGACY_INTERNAL_DOC_IDS = new Set([
  'file_doc_arch',
  'file_doc_syntax',
  'file_doc_neovim',
]);

const INTERNAL_IDE_CONFIG_IDS = new Set([
  'dir_mindforge',
  'file_init_lua',
  'file_settings_json',
]);

/**
 * Returns true for internal IDE configuration files (.mindforge/init.lua, settings.json)
 * and bundled legacy MindForge documentation files that belong in Settings / Docs Hub,
 * not inside the user's project workspace sidebar.
 */
export function isInternalIdePath(rawPath: string): boolean {
  const norm = rawPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '').toLowerCase();
  if (!norm) return false;
  if (norm === '.mindforge' || norm.startsWith('.mindforge/')) return true;
  if (
    norm === 'docs/architecture.md' ||
    norm === 'docs/syntax engine.md' ||
    norm === 'docs/neovim guide.md'
  ) {
    return true;
  }
  return false;
}

function shouldHideLegacyDocsFolder(nodes: WorkspaceNode[]): boolean {
  let hasDirDocs = false;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.id === 'dir_docs' && n.kind === 'folder') hasDirDocs = true;
    else if (n.parentId === 'dir_docs' && !LEGACY_INTERNAL_DOC_IDS.has(n.id)) return false;
  }
  return hasDirDocs;
}

export function isInternalIdeNode(node: WorkspaceNode, allNodes: WorkspaceNode[]): boolean {
  if (INTERNAL_IDE_CONFIG_IDS.has(node.id) || LEGACY_INTERNAL_DOC_IDS.has(node.id)) return true;
  const fullPath = buildNodePath(node.id, allNodes);
  if (isInternalIdePath(fullPath)) return true;
  if (node.id === 'dir_docs' && node.kind === 'folder') {
    return shouldHideLegacyDocsFolder(allNodes);
  }
  return false;
}

export function filterWorkspaceUserNodes(
  nodes: WorkspaceNode[],
  precomputedPathMap?: Map<string, string>
): WorkspaceNode[] {
  const pathMap = precomputedPathMap ?? buildNodePathMap(nodes);
  const hideDirDocs = shouldHideLegacyDocsFolder(nodes);
  return nodes.filter((n) => {
    if (INTERNAL_IDE_CONFIG_IDS.has(n.id) || LEGACY_INTERNAL_DOC_IDS.has(n.id)) return false;
    if (hideDirDocs && n.id === 'dir_docs') return false;
    const fullPath = pathMap.get(n.id) ?? n.name;
    return !isInternalIdePath(fullPath);
  });
}

export function filterWorkspaceUserFiles(files: FileWithPath[]): FileWithPath[] {
  return files.filter(
    (f) =>
      !INTERNAL_IDE_CONFIG_IDS.has(f.id) &&
      !LEGACY_INTERNAL_DOC_IDS.has(f.id) &&
      !isInternalIdePath(f.path)
  );
}

export function countExcludedNodes(
  nodes: WorkspaceNode[],
  excludePatterns: string[],
  precomputedPathMap?: Map<string, string>
): {
  hiddenFolders: number;
  hiddenFiles: number;
  hiddenPaths: string[];
} {
  if (!excludePatterns || excludePatterns.length === 0) {
    return { hiddenFolders: 0, hiddenFiles: 0, hiddenPaths: [] };
  }
  const compiled = getCompiledPatterns(excludePatterns);
  if (compiled.length === 0) {
    return { hiddenFolders: 0, hiddenFiles: 0, hiddenPaths: [] };
  }
  const pathMap = precomputedPathMap ?? buildNodePathMap(nodes);
  const userNodes = filterWorkspaceUserNodes(nodes, pathMap);
  const visibleIds = new Set(filterVisibleNodes(userNodes, excludePatterns, pathMap).map((n) => n.id));
  let hiddenFolders = 0;
  let hiddenFiles = 0;
  const hiddenPaths: string[] = [];
  for (let i = 0; i < userNodes.length; i++) {
    const n = userNodes[i];
    if (!visibleIds.has(n.id)) {
      const p = pathMap.get(n.id) ?? n.name;
      if (n.kind === 'folder') hiddenFolders++;
      else hiddenFiles++;
      hiddenPaths.push(p);
    }
  }
  return { hiddenFolders, hiddenFiles, hiddenPaths };
}
