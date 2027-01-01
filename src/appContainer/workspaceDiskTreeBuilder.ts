/**
 * @file src/appContainer/workspaceDiskTreeBuilder.ts
 * @description Pure workspace tree builder for disk reads. Converts raw filesystem entries
 * returned by Tauri or `/api/fs/read-dir` into `WorkspaceNode[]`, preserves internal
 * `.mindforge` config nodes and unsaved dirty buffers on reload, and builds O(1) lookup maps.
 * @calledBy src/appContainer/useWorkspaceDiskSync.ts
 */
import type { WorkspaceNode } from '../types';
import { SEED_WORKSPACE } from '../data/seedWorkspace';
import { inferLanguageFromName } from '../utils/workspace';
import { normalizeRelWorkspacePath } from '../utils/workspacePath';

export interface RawDiskFsEntry {
  path: string;
  name: string;
  isDir: boolean;
  content: string | null;
}

export interface BuiltDiskWorkspace {
  merged: WorkspaceNode[];
  byId: Map<string, WorkspaceNode>;
  nextBaselines: Record<string, string>;
  dirtyContentById: Map<string, string>;
  findFileByRelPath: (relPath: string) => WorkspaceNode | undefined;
}

/**
 * Builds the merged WorkspaceNode list from disk entries while preserving `.mindforge/*`
 * virtual config files and any dirty unsaved in-memory edits when refreshing the same root.
 */
export function buildDiskWorkspaceNodes(args: {
  entries: RawDiskFsEntry[];
  existingNodes: WorkspaceNode[];
  savedBaselines: Record<string, string>;
  isSameRoot: boolean;
}): BuiltDiskWorkspace {
  const { entries, existingNodes, savedBaselines, isSameRoot } = args;
  const now = new Date().toISOString();

  const dirtyContentById = new Map<string, string>();
  if (isSameRoot) {
    for (const existing of existingNodes) {
      if (existing.kind !== 'file') continue;
      const baseline = savedBaselines[existing.id];
      if (baseline !== undefined && (existing.content ?? '') !== baseline) {
        dirtyContentById.set(existing.id, existing.content ?? '');
      }
    }
  }

  // Always retain internal `.mindforge` config files across folder switches.
  const internalConfigNodes = existingNodes.filter(
    (n) =>
      n.id === 'dir_mindforge' ||
      n.id === 'file_init_lua' ||
      n.id === 'file_settings_json' ||
      n.parentId === 'dir_mindforge'
  );
  const baseConfigs =
    internalConfigNodes.length > 0
      ? internalConfigNodes
      : SEED_WORKSPACE.filter(
          (n) => n.id === 'dir_mindforge' || n.id === 'file_init_lua' || n.id === 'file_settings_json'
        );

  const folderIdByRel = new Map<string, string>();
  const diskNodes: WorkspaceNode[] = [];
  const diskContentById = new Map<string, string>();

  const ensureFolderChain = (relDir: string): string | null => {
    if (!relDir) return null;
    const cached = folderIdByRel.get(relDir);
    if (cached) return cached;
    const parts = relDir.split('/').filter(Boolean);
    let curParent: string | null = null;
    let acc = '';
    for (const seg of parts) {
      acc = acc ? `${acc}/${seg}` : seg;
      const existingId = folderIdByRel.get(acc);
      if (existingId) {
        curParent = existingId;
      } else {
        const id = `dir_disk_${acc.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        folderIdByRel.set(acc, id);
        diskNodes.push({
          id,
          name: seg,
          kind: 'folder',
          parentId: curParent,
          createdAt: now,
          updatedAt: now,
        });
        curParent = id;
      }
    }
    return curParent;
  };

  for (const entry of entries) {
    if (entry.path === '.mindforge' || entry.path.startsWith('.mindforge/')) continue;
    if (entry.isDir) {
      ensureFolderChain(entry.path);
    } else {
      const lastSlash = entry.path.lastIndexOf('/');
      const parentRel = lastSlash === -1 ? '' : entry.path.slice(0, lastSlash);
      const parentId = ensureFolderChain(parentRel);
      const id = `file_disk_${entry.path.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      const diskContent = entry.content ?? '';
      diskContentById.set(id, diskContent);
      const preservedDirty = dirtyContentById.get(id);
      diskNodes.push({
        id,
        name: entry.name,
        kind: 'file',
        parentId,
        language: inferLanguageFromName(entry.name),
        content: preservedDirty !== undefined ? preservedDirty : diskContent,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  const merged = [...baseConfigs, ...diskNodes];
  const nextBaselines: Record<string, string> = {};
  const byId = new Map<string, WorkspaceNode>();
  for (const n of merged) {
    byId.set(n.id, n);
    if (n.kind === 'file') {
      nextBaselines[n.id] = dirtyContentById.has(n.id)
        ? (diskContentById.get(n.id) ?? savedBaselines[n.id] ?? '')
        : (n.content ?? '');
    }
  }

  const pathToFile = new Map<string, WorkspaceNode>();
  const lowerPathToFile = new Map<string, WorkspaceNode>();
  for (const n of merged) {
    if (n.kind !== 'file') continue;
    const segs: string[] = [n.name];
    let p = n.parentId;
    let guard = 0;
    while (p && guard++ < 64) {
      const parent = byId.get(p);
      if (!parent) break;
      segs.push(parent.name);
      p = parent.parentId;
    }
    segs.reverse();
    const normRel = normalizeRelWorkspacePath(segs.join('/'));
    pathToFile.set(normRel, n);
    lowerPathToFile.set(normRel.toLowerCase(), n);
  }

  const findFileByRelPath = (relPath: string): WorkspaceNode | undefined => {
    const norm = normalizeRelWorkspacePath(relPath);
    return pathToFile.get(norm) ?? lowerPathToFile.get(norm.toLowerCase());
  };

  return { merged, byId, nextBaselines, dirtyContentById, findFileByRelPath };
}
