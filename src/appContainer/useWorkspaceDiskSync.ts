/**
 * @file src/appContainer/useWorkspaceDiskSync.ts
 * @description Handles loading real project folders from disk, re-hydrating the last workspace
 * on launch, saving lightweight per-workspace tab/cursor sessions, and opening dropped OS folders
 * or files inside Tauri v2 desktop builds.
 * @calledBy src/appContainer/AppContainer.tsx
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppMode, OpenTab, WorkspaceNode } from '../types';
import { SEED_WORKSPACE } from '../data/seedWorkspace';
import { buildNodePathMap, inferLanguageFromName } from '../utils/workspace';
import {
  areWorkspaceRootsEqual,
  getWorkspaceFolderName,
  normalizeRelWorkspacePath,
} from '../utils/workspacePath';
import {
  loadRecentProjects,
  loadWorkspaceSessionTabs,
  saveWorkspaceRootPath,
  saveWorkspaceSessionTabs,
} from '../utils/storage';
import { fsReadWorkspaceDir, isTauriRuntime } from '../utils/tauriBridge';

export interface UseWorkspaceDiskSyncArgs {
  nodes: WorkspaceNode[];
  tabs: OpenTab[];
  activeFileId: string | null;
  splitFileId: string | null;
  cursor: number;
  nodePathMap: Map<string, string>;
  workspaceRootPath: string | null;
  isWorkspaceLoading: boolean;
  savedBaselines: Record<string, string>;
  cursorRef: React.MutableRefObject<number>;
  cursorByFileRef: React.MutableRefObject<Record<string, number>>;
  hydratedRootRef: React.MutableRefObject<string | null>;
  setNodes: React.Dispatch<React.SetStateAction<WorkspaceNode[]>>;
  setSavedBaselines: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setTabs: React.Dispatch<React.SetStateAction<OpenTab[]>>;
  setActiveFileId: React.Dispatch<React.SetStateAction<string | null>>;
  setSplitFileId: React.Dispatch<React.SetStateAction<string | null>>;
  setCursor: React.Dispatch<React.SetStateAction<number>>;
  setSplitCursor: React.Dispatch<React.SetStateAction<number>>;
  setAppMode: (mode: AppMode) => void;
  setWorkspaceRootPath: React.Dispatch<React.SetStateAction<string | null>>;
  setRecentProjects: React.Dispatch<React.SetStateAction<string[]>>;
  setIsWorkspaceLoading: React.Dispatch<React.SetStateAction<boolean>>;
  setDraggingFiles: React.Dispatch<React.SetStateAction<boolean>>;
  onCrossProjectSwitch?: (nextRootPath: string) => void;
  showToast: (msg: string) => void;
}

export interface LoadDiskWorkspaceOptions {
  restoreSession?: boolean;
  /** When `noop`, selecting the already-open project informs the user instead of flashing a reload. */
  ifAlreadyOpen?: 'reload' | 'noop';
}

/**
 * Synchronizes the in-memory workspace tree with a real disk folder and keeps open tabs
 * and cursor positions persisted per root path without duplicating file contents.
 */
export function useWorkspaceDiskSync({
  nodes,
  tabs,
  activeFileId,
  splitFileId,
  cursor,
  nodePathMap,
  workspaceRootPath,
  isWorkspaceLoading,
  savedBaselines,
  cursorRef,
  cursorByFileRef,
  hydratedRootRef,
  setNodes,
  setSavedBaselines,
  setTabs,
  setActiveFileId,
  setSplitFileId,
  setCursor,
  setSplitCursor,
  setAppMode,
  setWorkspaceRootPath,
  setRecentProjects,
  setIsWorkspaceLoading,
  setDraggingFiles,
  onCrossProjectSwitch,
  showToast,
}: UseWorkspaceDiskSyncArgs) {
  const [loadingProjectPath, setLoadingProjectPath] = useState<string | null>(null);
  const loadSeqRef = useRef<number>(0);

  /** Reads a project directory from disk, merges `.mindforge` config nodes, and restores session tabs. */
  const loadDiskWorkspaceFromRoot = useCallback(
    async (rootPath: string, opts?: LoadDiskWorkspaceOptions): Promise<WorkspaceNode[]> => {
      const isSameRoot = areWorkspaceRootsEqual(workspaceRootPath, rootPath);

      if (isSameRoot && opts?.ifAlreadyOpen === 'noop') {
        showToast(`${getWorkspaceFolderName(rootPath)} is already open`);
        return nodes;
      }

      // Immediately flush the outgoing project's open tabs, active/split tab, and cursors
      // BEFORE flipping `isWorkspaceLoading`, so switching A -> B -> A always restores A.
      if (
        !isSameRoot &&
        workspaceRootPath &&
        !isWorkspaceLoading &&
        hydratedRootRef.current === workspaceRootPath
      ) {
        const openTabPaths: string[] = [];
        const cursors: Record<string, number> = {};
        for (const t of tabs) {
          const rel = nodePathMap.get(t.fileId);
          if (!rel) continue;
          const normRel = normalizeRelWorkspacePath(rel);
          openTabPaths.push(normRel);
          const savedOffset =
            t.fileId === activeFileId ? cursorRef.current : cursorByFileRef.current[t.fileId];
          if (typeof savedOffset === 'number' && Number.isFinite(savedOffset) && savedOffset > 0) {
            cursors[normRel] = Math.round(savedOffset);
          }
        }
        const activeTabPath = activeFileId ? nodePathMap.get(activeFileId) ?? null : null;
        const splitTabPath = splitFileId ? nodePathMap.get(splitFileId) ?? null : null;
        saveWorkspaceSessionTabs(workspaceRootPath, {
          openTabPaths,
          activeTabPath: activeTabPath ? normalizeRelWorkspacePath(activeTabPath) : null,
          splitTabPath: splitTabPath ? normalizeRelWorkspacePath(splitTabPath) : null,
          cursors,
        });
      }

      const seq = ++loadSeqRef.current;
      setLoadingProjectPath(rootPath);
      setIsWorkspaceLoading(true);
      try {
        const entries = await fsReadWorkspaceDir(rootPath);
        // Ignore superseded requests when the user rapidly switches between recent projects
        if (loadSeqRef.current !== seq) return nodes;
        const now = new Date().toISOString();

        // If reloading the same workspace (e.g. manual Explorer Refresh), preserve
        // unsaved in-memory edits so clicking Refresh never discards dirty buffers.
        const dirtyContentById = new Map<string, string>();
        if (isSameRoot) {
          for (const existing of nodes) {
            if (existing.kind !== 'file') continue;
            const baseline = savedBaselines[existing.id];
            if (baseline !== undefined && (existing.content ?? '') !== baseline) {
              dirtyContentById.set(existing.id, existing.content ?? '');
            }
          }
        }

        // Always keep internal `.mindforge` config nodes intact across folder switches
        const internalConfigNodes = nodes.filter(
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
            const preservedDirty = dirtyContentById.get(id);
            diskNodes.push({
              id,
              name: entry.name,
              kind: 'file',
              parentId,
              language: inferLanguageFromName(entry.name),
              content: preservedDirty !== undefined ? preservedDirty : entry.content ?? '',
              createdAt: now,
              updatedAt: now,
            });
          }
        }

        const merged = [...baseConfigs, ...diskNodes];
        const diskContentById = new Map<string, string>();
        for (const entry of entries) {
          if (!entry.isDir && entry.path !== '.mindforge' && !entry.path.startsWith('.mindforge/')) {
            diskContentById.set(
              `file_disk_${entry.path.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
              entry.content ?? ''
            );
          }
        }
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

        const restoredTabs: OpenTab[] = [];
        let restoredActiveId: string | null = null;
        let restoredSplitId: string | null = null;
        let restoredActiveCursor = 0;
        let restoredSplitCursor = 0;

        if (isSameRoot && tabs.length > 0) {
          for (const t of tabs) {
            const target = byId.get(t.fileId);
            if (target && target.kind === 'file') {
              restoredTabs.push({
                ...t,
                title: target.name,
                isDirty: dirtyContentById.has(target.id),
              });
            }
          }
          if (activeFileId && byId.has(activeFileId)) {
            restoredActiveId = activeFileId;
            restoredActiveCursor = cursorRef.current;
          } else if (restoredTabs.length > 0) {
            restoredActiveId = restoredTabs[0].fileId;
            restoredActiveCursor = cursorByFileRef.current[restoredActiveId] ?? 0;
          }
          if (splitFileId && byId.has(splitFileId)) {
            restoredSplitId = splitFileId;
            restoredSplitCursor = cursorByFileRef.current[splitFileId] ?? 0;
          }
        } else if (opts?.restoreSession !== false) {
          if (!isSameRoot) {
            cursorByFileRef.current = {};
          }
          const session = loadWorkspaceSessionTabs(rootPath);
          if (session) {
            const seen = new Set<string>();
            for (const relPath of session.openTabPaths) {
              const target = findFileByRelPath(relPath);
              const normRel = normalizeRelWorkspacePath(relPath);
              if (target && !seen.has(target.id)) {
                seen.add(target.id);
                restoredTabs.push({ fileId: target.id, title: target.name, path: normRel, isDirty: false });
              }
            }
            for (const [relPath, offset] of Object.entries(session.cursors)) {
              const target = findFileByRelPath(relPath);
              if (target) {
                const maxLen = (target.content ?? '').length;
                cursorByFileRef.current[target.id] = Math.max(0, Math.min(Math.round(offset), maxLen));
              }
            }
            if (session.activeTabPath) {
              const activeTarget = findFileByRelPath(session.activeTabPath);
              const normActive = normalizeRelWorkspacePath(session.activeTabPath);
              if (activeTarget) {
                restoredActiveId = activeTarget.id;
                if (!seen.has(activeTarget.id)) {
                  restoredTabs.push({
                    fileId: activeTarget.id,
                    title: activeTarget.name,
                    path: normActive,
                    isDirty: false,
                  });
                }
                restoredActiveCursor = cursorByFileRef.current[activeTarget.id] ?? 0;
              }
            }
            if (!restoredActiveId && restoredTabs.length > 0) {
              restoredActiveId = restoredTabs[0].fileId;
              restoredActiveCursor = cursorByFileRef.current[restoredActiveId] ?? 0;
            }
            if (session.splitTabPath) {
              const splitTarget = findFileByRelPath(session.splitTabPath);
              if (splitTarget) {
                restoredSplitId = splitTarget.id;
                restoredSplitCursor = cursorByFileRef.current[splitTarget.id] ?? 0;
              }
            }
          }
        } else if (!isSameRoot) {
          cursorByFileRef.current = {};
        }

        // Guard one last time before committing state
        if (loadSeqRef.current !== seq) return nodes;

        if (!isSameRoot) {
          onCrossProjectSwitch?.(rootPath);
        }

        hydratedRootRef.current = rootPath;
        setNodes(merged);
        setSavedBaselines(nextBaselines);
        setTabs(restoredTabs);
        setActiveFileId(restoredActiveId);
        setSplitFileId(restoredSplitId);
        setCursor(restoredActiveCursor);
        setSplitCursor(restoredSplitCursor);
        setWorkspaceRootPath(rootPath);
        saveWorkspaceRootPath(rootPath);
        setRecentProjects(loadRecentProjects());
        return merged;
      } finally {
        if (loadSeqRef.current === seq) {
          setIsWorkspaceLoading(false);
          setLoadingProjectPath(null);
        }
      }
    },
    [
      nodes,
      tabs,
      activeFileId,
      splitFileId,
      nodePathMap,
      workspaceRootPath,
      isWorkspaceLoading,
      savedBaselines,
      cursorRef,
      cursorByFileRef,
      hydratedRootRef,
      setNodes,
      setSavedBaselines,
      setTabs,
      setActiveFileId,
      setSplitFileId,
      setCursor,
      setSplitCursor,
      setWorkspaceRootPath,
      setRecentProjects,
      setIsWorkspaceLoading,
      onCrossProjectSwitch,
      showToast,
    ]
  );

  // Re-hydrate the last real disk workspace once on app startup
  const diskBootLoadedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!workspaceRootPath || diskBootLoadedRef.current === workspaceRootPath) return;
    diskBootLoadedRef.current = workspaceRootPath;
    const hasNonInternal = nodes.some(
      (n) => n.id !== 'dir_mindforge' && n.id !== 'file_init_lua' && n.parentId !== 'dir_mindforge'
    );
    if (!hasNonInternal) {
      void loadDiskWorkspaceFromRoot(workspaceRootPath, { restoreSession: true }).catch((err) => {
        diskBootLoadedRef.current = null;
        showToast(
          `Could not reload workspace: ${err instanceof Error ? err.message : workspaceRootPath}`
        );
      });
    } else {
      hydratedRootRef.current = workspaceRootPath;
      setIsWorkspaceLoading(false);
    }
  }, [workspaceRootPath, nodes, loadDiskWorkspaceFromRoot, hydratedRootRef, setIsWorkspaceLoading, showToast]);

  /** Persists open tab paths and cursor offsets (never file contents) for the current folder. */
  const saveSessionNow = useCallback(() => {
    if (!workspaceRootPath || isWorkspaceLoading || hydratedRootRef.current !== workspaceRootPath) return;
    const openTabPaths: string[] = [];
    const cursors: Record<string, number> = {};
    for (const t of tabs) {
      const rel = nodePathMap.get(t.fileId);
      if (!rel) continue;
      const normRel = normalizeRelWorkspacePath(rel);
      openTabPaths.push(normRel);
      const savedOffset =
        t.fileId === activeFileId ? cursorRef.current : cursorByFileRef.current[t.fileId];
      if (typeof savedOffset === 'number' && Number.isFinite(savedOffset) && savedOffset > 0) {
        cursors[normRel] = Math.round(savedOffset);
      }
    }
    const activeTabPath = activeFileId ? nodePathMap.get(activeFileId) ?? null : null;
    const splitTabPath = splitFileId ? nodePathMap.get(splitFileId) ?? null : null;
    saveWorkspaceSessionTabs(workspaceRootPath, {
      openTabPaths,
      activeTabPath: activeTabPath ? normalizeRelWorkspacePath(activeTabPath) : null,
      splitTabPath: splitTabPath ? normalizeRelWorkspacePath(splitTabPath) : null,
      cursors,
    });
  }, [workspaceRootPath, isWorkspaceLoading, tabs, activeFileId, splitFileId, nodePathMap, hydratedRootRef, cursorRef, cursorByFileRef]);

  useEffect(() => {
    if (!workspaceRootPath || isWorkspaceLoading || hydratedRootRef.current !== workspaceRootPath) return;
    const timer = window.setTimeout(saveSessionNow, 120);
    return () => window.clearTimeout(timer);
  }, [workspaceRootPath, isWorkspaceLoading, tabs, activeFileId, splitFileId, cursor, saveSessionNow, hydratedRootRef]);

  useEffect(() => {
    const onUnload = () => saveSessionNow();
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') saveSessionNow();
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, [saveSessionNow]);

  // Native OS Drag-and-Drop listener (Tauri v2): drop a folder or file onto the app window
  const loadDiskWorkspaceRef = useRef(loadDiskWorkspaceFromRoot);
  loadDiskWorkspaceRef.current = loadDiskWorkspaceFromRoot;
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | null = null;
    let cancelled = false;
    void (async () => {
      try {
        const { getCurrentWebview } = await import('@tauri-apps/api/webview');
        const { invoke } = await import('@tauri-apps/api/core');
        const stop = await getCurrentWebview().onDragDropEvent((event) => {
          const payload = event.payload;
          if (payload.type === 'enter' || payload.type === 'over') {
            setDraggingFiles(true);
            return;
          }
          if (payload.type === 'leave') {
            setDraggingFiles(false);
            return;
          }
          if (payload.type === 'drop') {
            setDraggingFiles(false);
            const droppedPaths = payload.paths ?? [];
            if (droppedPaths.length === 0) return;
            void (async () => {
              try {
                const first = await invoke<{
                  exists: boolean;
                  isDir: boolean;
                  path: string;
                  parentDir: string;
                  name: string;
                }>('inspect_fs_path', { targetPath: droppedPaths[0] });

                if (first.exists && first.isDir) {
                  showToast(`Opening ${first.name}…`);
                  await loadDiskWorkspaceRef.current(first.path);
                  showToast(`✓ Opened ${first.name}`);
                  return;
                }

                if (first.exists && first.parentDir && droppedPaths.length === 1) {
                  const loaded = await loadDiskWorkspaceRef.current(first.parentDir);
                  const targetNode = loaded.find((n) => n.kind === 'file' && n.name === first.name);
                  if (targetNode) {
                    setTabs([{ fileId: targetNode.id, title: targetNode.name, path: targetNode.name, isDirty: false }]);
                    setActiveFileId(targetNode.id);
                    setAppMode('normal');
                  }
                  showToast(`✓ Opened ${first.name}`);
                }
              } catch (err) {
                showToast(`✗ ${err instanceof Error ? err.message : 'Failed to open dropped item'}`);
              }
            })();
          }
        });
        if (cancelled) stop();
        else unlisten = stop;
      } catch {
        // Non-Tauri or webview drag-drop unavailable
      }
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [setDraggingFiles, setTabs, setActiveFileId, setAppMode, showToast]);

  // Silent live disk sync whenever the window regains focus (reflects edits made by
  // external tools like Antigravity, terminals, or git checkout without losing unsaved work).
  const lastFocusSyncRef = useRef<number>(0);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const savedBaselinesRef = useRef(savedBaselines);
  savedBaselinesRef.current = savedBaselines;
  const nodePathMapRef = useRef(nodePathMap);
  nodePathMapRef.current = nodePathMap;

  useEffect(() => {
    if (!workspaceRootPath || !isTauriRuntime()) return;

    const syncFromDiskSilently = () => {
      if (isWorkspaceLoading) return;
      const nowMs = Date.now();
      if (nowMs - lastFocusSyncRef.current < 2500) return;
      lastFocusSyncRef.current = nowMs;

      void (async () => {
        try {
          const entries = await fsReadWorkspaceDir(workspaceRootPath);
          const currentNodes = nodesRef.current;
          // Build full path map covering BOTH folders and files (nodePathMap only indexes files)
          const fullPathMap = buildNodePathMap(currentNodes);

          const existingByRel = new Map<string, WorkspaceNode>();
          const folderIdByRel = new Map<string, string>();
          for (const n of currentNodes) {
            const rawPath = fullPathMap.get(n.id);
            if (!rawPath) continue;
            const norm = rawPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
            if (n.kind === 'folder') {
              if (!folderIdByRel.has(norm)) folderIdByRel.set(norm, n.id);
            } else if (!existingByRel.has(norm)) {
              existingByRel.set(norm, n);
            }
          }

          const additions: WorkspaceNode[] = [];
          const updates = new Map<string, string>();
          const nowIso = new Date().toISOString();

          const ensureFolder = (relDir: string): string | null => {
            const cleanDir = relDir.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
            if (!cleanDir) return null;
            const hit = folderIdByRel.get(cleanDir);
            if (hit) return hit;
            const parts = cleanDir.split('/').filter(Boolean);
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
                additions.push({
                  id,
                  name: seg,
                  kind: 'folder',
                  parentId: curParent,
                  createdAt: nowIso,
                  updatedAt: nowIso,
                });
                curParent = id;
              }
            }
            return curParent;
          };

          for (const entry of entries) {
            const relPath = entry.path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
            if (!relPath) continue;
            if (entry.isDir) {
              ensureFolder(relPath);
              continue;
            }
            const existing = existingByRel.get(relPath);
            if (!existing) {
              const slash = relPath.lastIndexOf('/');
              const parentRel = slash >= 0 ? relPath.slice(0, slash) : '';
              const parentId = ensureFolder(parentRel);
              const fileId = `file_disk_${relPath.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
              const content = (entry as { content?: string }).content ?? '';
              const newFile: WorkspaceNode = {
                id: fileId,
                name: entry.name,
                kind: 'file',
                parentId,
                language: inferLanguageFromName(entry.name),
                content,
                createdAt: nowIso,
                updatedAt: nowIso,
              };
              existingByRel.set(relPath, newFile);
              additions.push(newFile);
            } else if (
              existing.kind === 'file' &&
              typeof (entry as { content?: string }).content === 'string'
            ) {
              const nextContent = (entry as { content?: string }).content!;
              const baseline = savedBaselinesRef.current[existing.id];
              const isDirty = baseline !== undefined && (existing.content ?? '') !== baseline;
              // Never overwrite a buffer with unsaved local edits when regaining window focus
              if (!isDirty && nextContent !== (existing.content ?? '')) {
                updates.set(existing.id, nextContent);
              }
            }
          }

          if (additions.length > 0 || updates.size > 0) {
            const appliedUpdates = new Map<string, string>();
            setNodes((prev) => {
              const seenIds = new Set<string>();
              const seenKeys = new Set<string>();
              const next: WorkspaceNode[] = [];
              for (const n of prev) {
                const key = `${n.parentId ?? ''}\0${n.kind}\0${n.name}`;
                if (seenIds.has(n.id) || seenKeys.has(key)) continue;
                seenIds.add(n.id);
                seenKeys.add(key);
                const diskNext = updates.get(n.id);
                const baseline = savedBaselinesRef.current[n.id];
                const isStillDirty = baseline !== undefined && (n.content ?? '') !== baseline;
                if (diskNext !== undefined && !isStillDirty) {
                  appliedUpdates.set(n.id, diskNext);
                  next.push({ ...n, content: diskNext, updatedAt: nowIso });
                } else {
                  next.push(n);
                }
              }
              for (const add of additions) {
                const key = `${add.parentId ?? ''}\0${add.kind}\0${add.name}`;
                if (seenIds.has(add.id) || seenKeys.has(key)) continue;
                seenIds.add(add.id);
                seenKeys.add(key);
                next.push(add);
              }
              return next;
            });
            if (updates.size > 0) {
              setSavedBaselines((prev) => {
                const copy = { ...prev };
                for (const [id, content] of updates.entries()) {
                  const curNode = nodesRef.current.find((n) => n.id === id);
                  const curBaseline = prev[id];
                  const isDirty =
                    curNode !== undefined &&
                    curBaseline !== undefined &&
                    (curNode.content ?? '') !== curBaseline;
                  if (!isDirty || appliedUpdates.has(id)) {
                    copy[id] = content;
                  }
                }
                return copy;
              });
            }
          }
          window.dispatchEvent(new CustomEvent('mindforge:git-refresh'));
        } catch {
          // Non-fatal background sync failure
        }
      })();
    };

    const onVis = () => {
      if (document.visibilityState === 'visible') syncFromDiskSilently();
    };
    window.addEventListener('focus', syncFromDiskSilently);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('focus', syncFromDiskSilently);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [workspaceRootPath, isWorkspaceLoading, setNodes, setSavedBaselines]);

  return { loadDiskWorkspaceFromRoot, saveSessionNow, loadingProjectPath };
}
