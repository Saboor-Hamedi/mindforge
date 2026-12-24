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

export function isInternalIdeNode(node: WorkspaceNode, allNodes: WorkspaceNode[]): boolean {
  if (INTERNAL_IDE_CONFIG_IDS.has(node.id) || LEGACY_INTERNAL_DOC_IDS.has(node.id)) return true;
  const fullPath = buildNodePath(node.id, allNodes);
  if (isInternalIdePath(fullPath)) return true;
  // Hide legacy seeded `dir_docs` folder if it contains no user-created files
  if (node.id === 'dir_docs' && node.kind === 'folder') {
    const children = allNodes.filter((n) => n.parentId === 'dir_docs');
    if (children.every((c) => LEGACY_INTERNAL_DOC_IDS.has(c.id))) {
      return true;
    }
  }
  return false;
}

export function filterWorkspaceUserNodes(nodes: WorkspaceNode[]): WorkspaceNode[] {
  return nodes.filter((n) => !isInternalIdeNode(n, nodes));
}

export function filterWorkspaceUserFiles(files: FileWithPath[]): FileWithPath[] {
  return files.filter(
    (f) =>
      !INTERNAL_IDE_CONFIG_IDS.has(f.id) &&
      !LEGACY_INTERNAL_DOC_IDS.has(f.id) &&
      !isInternalIdePath(f.path)
  );
}

export function countExcludedNodes(nodes: WorkspaceNode[], excludePatterns: string[]): {
  hiddenFolders: number;
  hiddenFiles: number;
  hiddenPaths: string[];
} {
  if (!excludePatterns || excludePatterns.length === 0) {
    return { hiddenFolders: 0, hiddenFiles: 0, hiddenPaths: [] };
  }
  const userNodes = filterWorkspaceUserNodes(nodes);
  let hiddenFolders = 0;
  let hiddenFiles = 0;
  const hiddenPaths: string[] = [];
  for (const n of userNodes) {
    const p = buildNodePath(n.id, nodes);
    if (isPathExcluded(p, excludePatterns)) {
      if (n.kind === 'folder') hiddenFolders++;
      else hiddenFiles++;
      hiddenPaths.push(p);
    }
  }
  return { hiddenFolders, hiddenFiles, hiddenPaths };
}
