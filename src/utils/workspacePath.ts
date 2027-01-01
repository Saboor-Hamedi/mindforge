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

/**
 * Resolves the active project's human-readable name from the opened workspace folder path,
 * falling back to `package.json` / `Cargo.toml` manifests in memory, or `"MindForge"`.
 */
export function resolveProjectName(
  workspaceRootPath: string | null | undefined,
  files: ReadonlyArray<{ path: string; name: string; content: string }> = []
): string {
  if (workspaceRootPath && workspaceRootPath.trim()) {
    const folder = getWorkspaceFolderName(workspaceRootPath);
    if (folder && folder !== 'Workspace') return folder;
  }

  const pkgFile = files.find((f) => {
    const norm = f.path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    return norm === 'package.json';
  });
  if (pkgFile?.content) {
    try {
      const parsed = JSON.parse(pkgFile.content) as { name?: unknown };
      if (typeof parsed.name === 'string' && parsed.name.trim()) {
        return parsed.name.trim();
      }
    } catch {
      // Ignore partial/invalid JSON while the user is editing package.json
      const m = pkgFile.content.match(/"name"\s*:\s*"([^"\n]+)"/);
      if (m?.[1]?.trim()) return m[1].trim();
    }
  }

  const cargoFile = files.find((f) => {
    const norm = f.path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
    return norm === 'cargo.toml';
  });
  if (cargoFile?.content) {
    const m = cargoFile.content.match(/^\s*name\s*=\s*"([^"\n]+)"/m);
    if (m?.[1]?.trim()) return m[1].trim();
  }

  return 'MindForge';
}

/**
 * Computes the label shown inside the global title bar's centered search/command input:
 * shows the active file name while a file tab is active, and falls back to the current
 * project name whenever all tabs are closed (or no file is active).
 */
export function resolveTitleBarCenterLabel(args: {
  activeFileId: string | null;
  files: ReadonlyArray<{ id: string; name: string; path: string; content: string }>;
  workspaceRootPath: string | null | undefined;
}): { label: string; isProjectName: boolean; projectName: string } {
  const projectName = resolveProjectName(args.workspaceRootPath, args.files);
  if (args.activeFileId) {
    const active = args.files.find((f) => f.id === args.activeFileId);
    if (active?.name) {
      return { label: active.name, isProjectName: false, projectName };
    }
  }
  return { label: projectName, isProjectName: true, projectName };
}

