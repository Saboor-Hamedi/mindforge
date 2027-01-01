/**
 * @file src/features/explorer/explorerTypes.ts
 * @description Shared types, sorting helpers, and utilities for the partitioned Explorer sidebar.
 * @calledBy
 *  - src/components/ExplorerSidebar.tsx
 *  - src/features/explorer/explorerTree.tsx
 *  - src/features/explorer/explorerMenus.tsx
 *  - src/features/explorer/explorerSearch.tsx
 */
import React, { useRef, useState } from 'react';
import { FileWithPath, SidebarView, ThemePalette, WorkspaceNode } from '../../types';
import { buildNodePathMap, canMoveNodes } from '../../utils/workspace';
import { countExcludedNodes, filterWorkspaceUserNodes, isPathExcluded } from '../../utils/excludeFilter';
import { setActiveMindforgeDrag } from '../../utils/dragBus';
export { MINDFORGE_DRAG_MIME } from '../../utils/dragBus';

export type ExplorerSortOrder = 'default' | 'mixed' | 'files-first' | 'type' | 'name-desc';

export interface ContextMenuState {
  node: WorkspaceNode;
  x: number;
  y: number;
}

export interface InlineCreateState {
  kind: 'file' | 'folder';
  parentId: string | null;
}

export interface PointerDragState {
  ids: string[];
  label: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
}

export interface ExplorerSidebarProps {
  open: boolean;
  width: number;
  view: SidebarView;
  nodes: WorkspaceNode[];
  files: FileWithPath[];
  excludePatterns?: string[];
  activeFileId: string | null;
  palette: ThemePalette;
  fontFamily: string;
  fontSize?: number;
  onResizeWidth?: (nextWidth: number) => void;
  onChangeView?: (view: SidebarView) => void;
  onSelectFile: (fileId: string, jumpOffset?: number) => void;
  onCreateNode: (kind: 'file' | 'folder', parentId: string | null, name: string, initialContent?: string) => void;
  onInlineRename: (nodeId: string, newName: string) => void;
  onRequestDeleteNodes: (nodesToDelete: WorkspaceNode[]) => void;
  onMoveNodes: (dragIds: string[], targetParentId: string | null) => void;
  onDuplicateNodes: (nodeIds: string[]) => void;
  onReplaceInFiles?: (updates: Array<{ fileId: string; nextContent: string; count: number }>) => void;
  gitPanelNode?: React.ReactNode;
  gitChangedCount?: number;
  gitStatusByPath?: Record<string, 'M' | 'A' | 'D' | 'U'>;
  dbPanelNode?: React.ReactNode;
  testsPanelNode?: React.ReactNode;
  testsFailedCount?: number;
  onOpenInitLua: () => void;
  onOpenExcludeSettings?: () => void;
  onToggleExcludePath?: (relPath: string, isCurrentlyExcluded: boolean) => void;
  workspaceRootPath?: string | null;
  recentProjects?: string[];
  onOpenRecentProject?: (projectPath: string) => void;
  onSeeMoreRecent?: () => void;
  onChooseProjectFolder?: () => void;
  onRefreshFromDisk?: () => void;
  onOpenTerminal?: () => void;
  isWorkspaceLoading?: boolean;
  loadingProjectPath?: string | null;
  onStatusToast: (msg: string) => void;
}

export function countLinesFast(content: string | undefined): number {
  if (!content) return 0;
  let count = 1;
  for (let i = 0; i < content.length; i++) {
    if (content.charCodeAt(i) === 10) count++;
  }
  return count;
}

export function compareExplorerNames(aName: string, bName: string): number {
  const aDot = aName.startsWith('.');
  const bDot = bName.startsWith('.');
  if (aDot !== bDot) return aDot ? -1 : 1;
  const cmp = aName.toLowerCase().localeCompare(bName.toLowerCase(), 'en', {
    numeric: true,
    sensitivity: 'base',
  });
  if (cmp !== 0) return cmp;
  return aName < bName ? -1 : aName > bName ? 1 : 0;
}

export function sortExplorerList(list: WorkspaceNode[], sortOrder: ExplorerSortOrder): void {
  const getExt = (name: string) => {
    const idx = name.lastIndexOf('.');
    return idx > 0 ? name.slice(idx + 1).toLowerCase() : '';
  };
  list.sort((a, b) => {
    if (sortOrder === 'mixed') {
      return compareExplorerNames(a.name, b.name);
    }
    if (sortOrder === 'files-first') {
      if (a.kind !== b.kind) return a.kind === 'file' ? -1 : 1;
      return compareExplorerNames(a.name, b.name);
    }
    if (sortOrder === 'type') {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      if (a.kind === 'file' && b.kind === 'file') {
        const extCmp = getExt(a.name).localeCompare(getExt(b.name), 'en');
        if (extCmp !== 0) return extCmp;
      }
      return compareExplorerNames(a.name, b.name);
    }
    if (sortOrder === 'name-desc') {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      return compareExplorerNames(b.name, a.name);
    }
    // Default VS Code order: folders first, dotfiles first, natural case-insensitive
    if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
    return compareExplorerNames(a.name, b.name);
  });
}

export interface ExplorerTreeCache {
  nodes: WorkspaceNode[];
  excludeKey: string;
  pathMap: Map<string, string>;
  visibleNodes: WorkspaceNode[];
  excludedSummary: { hiddenFolders: number; hiddenFiles: number; hiddenPaths: string[] };
  excludedIdSet: Set<string>;
  nodesById: Map<string, WorkspaceNode>;
}

/** Builds & caches node path maps and exclusion sets only when tree structure changes. */
export function computeExplorerTreeCache(
  prev: ExplorerTreeCache | null,
  nodes: WorkspaceNode[],
  excludePatterns: string[],
  excludeKey: string
): ExplorerTreeCache {
  if (prev && prev.excludeKey === excludeKey && prev.nodes.length === nodes.length) {
    let same = true;
    for (let i = 0; i < nodes.length; i++) {
      const a = prev.nodes[i];
      const b = nodes[i];
      if (a.id !== b.id || a.parentId !== b.parentId || a.name !== b.name || a.kind !== b.kind) {
        same = false;
        break;
      }
    }
    if (same) return prev;
  }

  const pathMap = buildNodePathMap(nodes);
  const userNodes = filterWorkspaceUserNodes(nodes, pathMap);
  const HEAVY_SKIP = new Set(['node_modules', '.git', '__pycache__', '.venv']);
  const visibleNodes = userNodes.filter((n) => {
    const p = (pathMap.get(n.id) ?? n.name).replace(/\\/g, '/');
    for (const s of p.split('/')) {
      if (HEAVY_SKIP.has(s.toLowerCase()) && isPathExcluded(s, excludePatterns)) return false;
    }
    return true;
  });
  const excludedIdSet = new Set<string>();
  if (excludePatterns.length > 0) {
    for (const n of visibleNodes) {
      if (isPathExcluded(pathMap.get(n.id) ?? n.name, excludePatterns)) excludedIdSet.add(n.id);
    }
  }
  const excludedSummary = countExcludedNodes(nodes, excludePatterns, pathMap);
  const nodesById = new Map(visibleNodes.map((n) => [n.id, n]));
  return { nodes, excludeKey, pathMap, visibleNodes, excludedSummary, excludedIdSet, nodesById };
}

/**
 * Tauri-safe pointer drag-and-drop hook for moving files & folders inside Explorer.
 * Bypasses Tauri v2 Windows WebView2's HTML5 drag/drop interception while preserving
 * native OS external folder drop.
 */
export function useExplorerPointerDrag(args: {
  nodes: WorkspaceNode[];
  expanded: Record<string, boolean>;
  setExpanded: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  selectedIds: Set<string>;
  renamingId: string | null;
  onMoveNodes: (dragIds: string[], targetParentId: string | null) => void;
}) {
  const { nodes, expanded, setExpanded, selectedIds, renamingId, onMoveNodes } = args;
  const [pointerDrag, setPointerDrag] = useState<PointerDragState | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | '__root__' | null>(null);
  const pointerDragRef = useRef<PointerDragState | null>(null);
  const dropTargetRef = useRef<string | '__root__' | null>(null);
  const suppressNextClickRef = useRef(false);
  const hoverExpandTimer = useRef<number | null>(null);
  const hoverExpandTargetRef = useRef<string | null>(null);

  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  const onMoveNodesRef = useRef(onMoveNodes);
  onMoveNodesRef.current = onMoveNodes;

  const handleRowPointerDown = (e: React.PointerEvent, node: WorkspaceNode) => {
    if (e.button !== 0 || renamingId === node.id) return;
    const batch = selectedIds.has(node.id) ? Array.from(selectedIds) : [node.id];
    const label = batch.length > 1 ? `${node.name} (+${batch.length - 1})` : node.name;
    pointerDragRef.current = {
      ids: batch,
      label,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      active: false,
    };

    const cleanup = () => {
      if (hoverExpandTimer.current) {
        window.clearTimeout(hoverExpandTimer.current);
        hoverExpandTimer.current = null;
      }
      hoverExpandTargetRef.current = null;
      pointerDragRef.current = null;
      dropTargetRef.current = null;
      setPointerDrag(null);
      setDropTargetId(null);
      setActiveMindforgeDrag(null);
      document.body.style.cursor = '';
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('keydown', onEsc, true);
    };

    const onEsc = (kev: KeyboardEvent) => {
      if (kev.key === 'Escape') cleanup();
    };

    const onMove = (mv: PointerEvent) => {
      const cur = pointerDragRef.current;
      if (!cur) return;
      if (!cur.active) {
        if (Math.hypot(mv.clientX - cur.startX, mv.clientY - cur.startY) < 6) return;
        cur.active = true;
        suppressNextClickRef.current = true;
        document.body.style.cursor = 'grabbing';
        setActiveMindforgeDrag({ fileIds: cur.ids, label: cur.label });
      }
      cur.x = mv.clientX;
      cur.y = mv.clientY;
      setPointerDrag({ ...cur });

      const els = document.elementsFromPoint(mv.clientX, mv.clientY);
      let foundTarget: string | '__root__' | null = null;
      for (const el of els) {
        const hit = (el as HTMLElement).closest?.('[data-explorer-drop-id]') as HTMLElement | null;
        if (hit) {
          const rawId = hit.getAttribute('data-explorer-drop-id');
          if (rawId) {
            const parentId = rawId === '__root__' ? null : rawId;
            if (canMoveNodes(cur.ids, parentId, nodesRef.current)) {
              foundTarget = rawId as string | '__root__';
            }
            break;
          }
        }
      }

      if (foundTarget !== dropTargetRef.current) {
        dropTargetRef.current = foundTarget;
        setDropTargetId(foundTarget);
        if (hoverExpandTimer.current) {
          window.clearTimeout(hoverExpandTimer.current);
          hoverExpandTimer.current = null;
        }
        hoverExpandTargetRef.current = null;
        if (foundTarget && foundTarget !== '__root__' && !(expandedRef.current[foundTarget] ?? true)) {
          hoverExpandTargetRef.current = foundTarget;
          hoverExpandTimer.current = window.setTimeout(() => {
            const tid = hoverExpandTargetRef.current;
            if (tid) setExpanded((p) => ({ ...p, [tid]: true }));
          }, 380);
        }
      }
    };

    const onUp = () => {
      const cur = pointerDragRef.current;
      const target = dropTargetRef.current;
      if (cur?.active && target) {
        const parentId = target === '__root__' ? null : target;
        if (canMoveNodes(cur.ids, parentId, nodesRef.current)) {
          onMoveNodesRef.current(cur.ids, parentId);
          if (parentId) setExpanded((p) => ({ ...p, [parentId]: true }));
        }
      }
      cleanup();
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 40);
    };

    const onCancel = () => cleanup();

    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    window.addEventListener('keydown', onEsc, true);
  };

  return { pointerDrag, dropTargetId, suppressNextClickRef, handleRowPointerDown };
}
