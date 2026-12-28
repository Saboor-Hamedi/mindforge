import { useCallback } from 'react';
import { AppMode, OpenTab, WorkspaceNode } from '../types';
import { SettingsSection } from '../components/SettingsStudio';
import {
  buildNodePath,
  collectDescendantIds,
  duplicateNodeSubtree,
  hasSiblingWithName,
  inferLanguageFromName,
  moveNodesToParent,
  sanitizeNodeName,
} from '../utils/workspace';
import { appendFileSnapshot, FileSnapshot } from '../utils/fileHistory';
import { fsDeletePath, fsRenamePath, joinDiskPath } from '../utils/tauriBridge';

interface UseNodeOperationsOptions {
  nodes: WorkspaceNode[];
  workspaceRootPath: string | null;
  activeFileId: string | null;
  splitFileId: string | null;
  latestNodesRef: React.MutableRefObject<WorkspaceNode[]>;
  setNodes: React.Dispatch<React.SetStateAction<WorkspaceNode[]>>;
  setTabs: React.Dispatch<React.SetStateAction<OpenTab[]>>;
  setActiveFileId: React.Dispatch<React.SetStateAction<string | null>>;
  setSplitFileId: React.Dispatch<React.SetStateAction<string | null>>;
  setFileHistory: React.Dispatch<React.SetStateAction<Record<string, FileSnapshot[]>>>;
  setSavedBaselines: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setSettingsInitialSection: React.Dispatch<React.SetStateAction<SettingsSection>>;
  setAppMode: React.Dispatch<React.SetStateAction<AppMode>>;
  updateSettings: (patch: { sidebarWidth: number }) => void;
  createNodeByPath: (kind: 'file' | 'folder', parentId: string | null, rawName: string, initialContent?: string) => void;
  showToast: (msg: string) => void;
}

export function useNodeOperations({
  nodes,
  workspaceRootPath,
  activeFileId,
  splitFileId,
  latestNodesRef,
  setNodes,
  setTabs,
  setActiveFileId,
  setSplitFileId,
  setFileHistory,
  setSavedBaselines,
  setSettingsInitialSection,
  setAppMode,
  updateSettings,
  createNodeByPath,
  showToast,
}: UseNodeOperationsOptions) {
  const handleRenameNode = useCallback(
    (id: string, rawNewName: string) => {
      const cleanName = sanitizeNodeName(rawNewName);
      if (!cleanName) {
        showToast('Invalid file or folder name');
        return;
      }
      const target = nodes.find((n) => n.id === id);
      if (!target) return;
      if (target.name === cleanName) return;
      const oldRelPath = buildNodePath(id, nodes);
      if (hasSiblingWithName(cleanName, target.parentId, nodes, id)) {
        showToast(`"${cleanName}" already exists in this folder`);
        return;
      }
      setNodes((prev) => {
        const next = prev.map((n) =>
          n.id === id
            ? {
                ...n,
                name: cleanName,
                language: n.kind === 'file' ? inferLanguageFromName(cleanName) : undefined,
                updatedAt: new Date().toISOString(),
              }
            : n
        );
        if (workspaceRootPath && !oldRelPath.startsWith('.mindforge/')) {
          const newRelPath = buildNodePath(id, next);
          void fsRenamePath(joinDiskPath(workspaceRootPath, oldRelPath), joinDiskPath(workspaceRootPath, newRelPath));
        }
        setTabs((prevTabs) =>
          prevTabs.map((t) => {
            const path = buildNodePath(t.fileId, next);
            const node = next.find((x) => x.id === t.fileId);
            return node ? { ...t, title: node.name, path } : t;
          })
        );
        return next;
      });
      showToast(`Renamed to "${cleanName}"`);
    },
    [nodes, workspaceRootPath, setNodes, setTabs, showToast]
  );

  const handleDeleteNodes = useCallback(
    (ids: string[]) => {
      const toRemove = new Set<string>();
      for (const id of ids) {
        if (workspaceRootPath) {
          const relPath = buildNodePath(id, nodes);
          if (relPath && !relPath.startsWith('.mindforge/')) {
            void fsDeletePath(joinDiskPath(workspaceRootPath, relPath));
          }
        }
        for (const descId of collectDescendantIds(id, nodes)) {
          toRemove.add(descId);
        }
      }
      if (toRemove.size === 0) return;
      setNodes((prev) => prev.filter((n) => !toRemove.has(n.id)));
      setTabs((prev) => {
        const next = prev.filter((t) => !toRemove.has(t.fileId));
        if (activeFileId && toRemove.has(activeFileId)) {
          setActiveFileId(next[0]?.fileId ?? null);
        }
        return next;
      });
      if (splitFileId && toRemove.has(splitFileId)) setSplitFileId(null);
      showToast(
        ids.length > 1
          ? `Deleted ${ids.length} selected items (${toRemove.size} total nodes)`
          : 'Deleted from workspace'
      );
    },
    [nodes, workspaceRootPath, activeFileId, splitFileId, setNodes, setTabs, setActiveFileId, setSplitFileId, showToast]
  );

  const handleMoveNodes = useCallback(
    (dragIds: string[], targetParentId: string | null) => {
      const next = moveNodesToParent(dragIds, targetParentId, nodes);
      if (next === nodes) {
        showToast('Skipped move — an item with the same name already exists there');
        return;
      }
      if (workspaceRootPath) {
        for (const id of dragIds) {
          const oldRel = buildNodePath(id, nodes);
          const newRel = buildNodePath(id, next);
          if (oldRel && newRel && oldRel !== newRel && !oldRel.startsWith('.mindforge/')) {
            void fsRenamePath(
              joinDiskPath(workspaceRootPath, oldRel),
              joinDiskPath(workspaceRootPath, newRel)
            ).catch(() => {});
          }
        }
      }
      setNodes(next);
      setTabs((prevTabs) =>
        prevTabs.map((t) => {
          const path = buildNodePath(t.fileId, next);
          const node = next.find((x) => x.id === t.fileId);
          return node ? { ...t, title: node.name, path } : t;
        })
      );
      const targetName = targetParentId
        ? next.find((n) => n.id === targetParentId)?.name ?? 'folder'
        : 'workspace root';
      showToast(`Moved ${dragIds.length} item${dragIds.length === 1 ? '' : 's'} to ${targetName}`);
    },
    [nodes, workspaceRootPath, setNodes, setTabs, showToast]
  );

  const handleReplaceInFiles = useCallback(
    (updates: Array<{ fileId: string; nextContent: string; count: number }>) => {
      if (updates.length === 0) return;
      const byId = new Map(updates.map((u) => [u.fileId, u.nextContent]));
      const totalHits = updates.reduce((sum, u) => sum + u.count, 0);
      const nowIso = new Date().toISOString();
      setFileHistory((prevHist) => {
        let nextHist = prevHist;
        for (const n of latestNodesRef.current) {
          if (byId.has(n.id) && n.kind === 'file') {
            nextHist = appendFileSnapshot(nextHist, n.id, n.content ?? '', 'Before replace');
          }
        }
        return nextHist;
      });
      setNodes((prev) =>
        prev.map((n) => (byId.has(n.id) ? { ...n, content: byId.get(n.id)!, updatedAt: nowIso } : n))
      );
      showToast(
        `Replaced ${totalHits} occurrence${totalHits === 1 ? '' : 's'} across ${updates.length} file${updates.length === 1 ? '' : 's'}`
      );
    },
    [latestNodesRef, setFileHistory, setNodes, showToast]
  );

  const handleDuplicateNodes = useCallback(
    (nodeIds: string[]) => {
      let latestCreated: WorkspaceNode | null = null;
      setNodes((prev) => {
        let working = prev;
        for (const id of nodeIds) {
          const res = duplicateNodeSubtree(id, working);
          working = res.nextNodes;
          if (res.createdRoot) latestCreated = res.createdRoot;
        }
        return working;
      });
      if (nodeIds.length === 1 && latestCreated && (latestCreated as WorkspaceNode).kind === 'file') {
        const createdFile = latestCreated as WorkspaceNode;
        setSavedBaselines((prev) => ({ ...prev, [createdFile.id]: createdFile.content ?? '' }));
      }
      showToast(`Duplicated ${nodeIds.length} item${nodeIds.length === 1 ? '' : 's'}`);
    },
    [setNodes, setSavedBaselines, showToast]
  );

  const handleResizeSidebar = useCallback(
    (nextWidth: number) => updateSettings({ sidebarWidth: nextWidth }),
    [updateSettings]
  );

  const handleCreateSidebarNode = useCallback(
    (kind: 'file' | 'folder', parentId: string | null, name: string) => {
      createNodeByPath(kind, parentId, name);
    },
    [createNodeByPath]
  );

  const handleOpenExcludeSettings = useCallback(() => {
    setSettingsInitialSection('exclusions');
    setAppMode('settings');
  }, [setSettingsInitialSection, setAppMode]);

  return {
    handleRenameNode,
    handleDeleteNodes,
    handleMoveNodes,
    handleReplaceInFiles,
    handleDuplicateNodes,
    handleResizeSidebar,
    handleCreateSidebarNode,
    handleOpenExcludeSettings,
  };
}
