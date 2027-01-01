/**
 * @file src/utils/workspacePath.ts
 * @description Pure workspace path normalization and display helpers shared across
 * session storage, project switching, Explorer headers, and Welcome recent lists.
 */

/** Normalizes a workspace root folder path into a stable cross-platform comparison/storage key. */
export function normalizeWorkspaceRootKey(rootPath: string): string {
  const unified = rootPath.replace(/\\/g, '/').trim();
  if (!unified) return '';
  // Preserve filesystem roots like "/" or "C:/" while stripping redundant trailing slashes
  if (/^\/+$/.test(unified)) return '/';
  if (/^[a-zA-Z]:\/+$/.test(unified)) return `${unified[0].toLowerCase()}:/`;
  return unified.replace(/\/+$/, '').toLowerCase();
}

/** Normalizes a workspace-relative file path to POSIX separators without leading/trailing slashes. */
export function normalizeRelWorkspacePath(relPath: string): string {
  return relPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

/** Returns true when two workspace root paths refer to the same directory. */
export function areWorkspaceRootsEqual(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  if (!a || !b) return false;
  return normalizeWorkspaceRootKey(a) === normalizeWorkspaceRootKey(b);
}

/** Extracts a concise display name (basename) from a workspace folder path. */
export function getWorkspaceFolderName(fullPath: string | null | undefined): string {
  if (!fullPath) return 'Workspace';
  const cleaned = fullPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = cleaned.split('/').filter(Boolean);
  return parts[parts.length - 1] || fullPath;
}
