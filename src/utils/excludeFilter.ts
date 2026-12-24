import { FileWithPath, WorkspaceNode } from '../types';
import { buildNodePath } from './workspace';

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

function globToRegex(pattern: string): RegExp {
  const cleaned = pattern
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replace(/^\*\*\//, '');
  const escaped = cleaned.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const regexStr = escaped
    .replace(/\\\*\\\*/g, '.*')
    .replace(/\\\*/g, '[^/]*')
    .replace(/\\\?/g, '[^/]');
  return new RegExp(`^${regexStr}$`, 'i');
}

/**
 * Matches a workspace path against VS Code-style exclude patterns
 * (e.g. `node_modules`, `.git`, `.gitignore`, `**\/node_modules`, `*.lock`, `.env*`).
 */
export function isPathExcluded(rawPath: string, patterns: string[]): boolean {
  if (!patterns || patterns.length === 0) return false;
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
  if (!normalized) return false;
  const segments = normalized.split('/');

  for (const rawPattern of patterns) {
    const pat = rawPattern.trim();
    if (!pat) continue;
    const stripped = pat.replace(/^\*\*\//, '').replace(/\/\*\*$/, '').replace(/^\/+/, '').replace(/\/+$/, '');
    if (!stripped) continue;

    // Simple segment match (most common: node_modules, .git, .gitignore, *.lock, .env*)
    if (!stripped.includes('/')) {
      const re = globToRegex(stripped);
      if (segments.some((seg) => re.test(seg))) return true;
    } else {
      // Path-level glob match (e.g. src/generated/*)
      const re = globToRegex(stripped);
      if (re.test(normalized)) return true;
      // Also check prefix folder match
      if (normalized.toLowerCase().startsWith(`${stripped.toLowerCase()}/`)) return true;
    }
  }
  return false;
}

export function filterVisibleFiles(files: FileWithPath[], excludePatterns: string[]): FileWithPath[] {
  if (!excludePatterns || excludePatterns.length === 0) return files;
  return files.filter((f) => !isPathExcluded(f.path, excludePatterns));
}

export function filterVisibleNodes(nodes: WorkspaceNode[], excludePatterns: string[]): WorkspaceNode[] {
  if (!excludePatterns || excludePatterns.length === 0) return nodes;
  return nodes.filter((n) => {
    const fullPath = buildNodePath(n.id, nodes);
    return !isPathExcluded(fullPath, excludePatterns);
  });
}

export function countExcludedNodes(nodes: WorkspaceNode[], excludePatterns: string[]): {
  hiddenFolders: number;
  hiddenFiles: number;
  hiddenPaths: string[];
} {
  if (!excludePatterns || excludePatterns.length === 0) {
    return { hiddenFolders: 0, hiddenFiles: 0, hiddenPaths: [] };
  }
  let hiddenFolders = 0;
  let hiddenFiles = 0;
  const hiddenPaths: string[] = [];
  for (const n of nodes) {
    const p = buildNodePath(n.id, nodes);
    if (isPathExcluded(p, excludePatterns)) {
      if (n.kind === 'folder') hiddenFolders++;
      else hiddenFiles++;
      hiddenPaths.push(p);
    }
  }
  return { hiddenFolders, hiddenFiles, hiddenPaths };
}
