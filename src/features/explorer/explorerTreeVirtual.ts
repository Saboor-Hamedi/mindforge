/**
 * @file src/features/explorer/explorerTreeVirtual.ts
 * @description Pure flattening, viewport windowing, and smart large-repo folder expansion
 * helpers for ExplorerTree.
 *
 * Why this exists:
 * Massive React/Next.js and Rust/Cargo monorepos routinely contain 2,000+ files and 250+ folders.
 * Rendering recursive DOM nodes for every visible file (and auto-expanding every folder) causes
 * severe layout thrashing. Flattening visible rows in one O(N) pass and windowing to the visible
 * viewport + overscan keeps DOM node count around ~45 rows regardless of repository size.
 */
import type { WorkspaceNode } from '../../types';
import type { InlineCreateState } from './explorerTypes';

/** Enable windowed virtualization once the flattened visible tree exceeds this row count. */
export const EXPLORER_VIRTUALIZE_THRESHOLD = 80;
/** Thresholds above which a newly opened workspace switches to compact root-only auto-expansion. */
export const LARGE_REPO_FOLDER_THRESHOLD = 18;
export const LARGE_REPO_NODE_THRESHOLD = 120;
const LARGE_REPO_MAX_AUTO_OPEN_ROOTS = 8;

export type FlatExplorerRow =
  | {
      kind: 'node';
      key: string;
      depth: number;
      node: WorkspaceNode;
      isOpen: boolean;
      childCount: number;
    }
  | {
      kind: 'inline-create';
      key: string;
      depth: number;
      parentId: string | null;
    }
  | {
      kind: 'drop-hint';
      key: string;
      depth: number;
      folderId: string;
      folderName: string;
    }
  | {
      kind: 'empty-folder';
      key: string;
      depth: number;
      folderId: string;
    };

export interface VirtualWindowRange {
  virtualized: boolean;
  startIndex: number;
  endIndex: number;
  topSpacerPx: number;
  bottomSpacerPx: number;
}

/**
 * Computes initial folder expansion state for a workspace.
 * - Small workspaces (<= 18 folders and <= 120 nodes): expand every folder by default.
 * - Large React / Rust repos: expand only top-level folders (up to 8) plus ancestors of the
 *   currently active file, keeping deep subtrees collapsed until clicked.
 */
export function computeInitialExpandedMap(
  nodes: WorkspaceNode[],
  saved: Record<string, boolean>,
  activeFileId?: string | null
): Record<string, boolean> {
  const next: Record<string, boolean> = { ...saved };
  let folderCount = 0;
  const byId = new Map<string, WorkspaceNode>();
  for (const n of nodes) {
    byId.set(n.id, n);
    if (n.kind === 'folder') folderCount += 1;
  }

  const isLargeRepo =
    folderCount > LARGE_REPO_FOLDER_THRESHOLD || nodes.length > LARGE_REPO_NODE_THRESHOLD;

  let autoOpenedRoots = 0;
  for (const n of nodes) {
    if (n.kind !== 'folder' || next[n.id] !== undefined) continue;
    if (!isLargeRepo) {
      next[n.id] = true;
    } else if (n.parentId === null && autoOpenedRoots < LARGE_REPO_MAX_AUTO_OPEN_ROOTS) {
      next[n.id] = true;
      autoOpenedRoots += 1;
    } else {
      next[n.id] = false;
    }
  }

  // Always expand ancestors of the active file so it is immediately reachable.
  if (activeFileId) {
    let cur = byId.get(activeFileId)?.parentId ?? null;
    let guard = 0;
    while (cur && guard++ < 64) {
      next[cur] = true;
      cur = byId.get(cur)?.parentId ?? null;
    }
  }

  return next;
}

/**
 * Flattens the visible Explorer hierarchy into a linear array of rows for O(1) window slicing
 * and instant keyboard/reveal offset lookup.
 */
export function flattenExplorerRows(args: {
  childrenByParent: Map<string | null, WorkspaceNode[]>;
  visibleByFilter: Set<string> | null;
  expanded: Record<string, boolean>;
  inlineCreate: InlineCreateState | null;
  dropTargetId: string | '__root__' | null;
  hasActiveDrag: boolean;
}): FlatExplorerRow[] {
  const {
    childrenByParent,
    visibleByFilter,
    expanded,
    inlineCreate,
    dropTargetId,
    hasActiveDrag,
  } = args;

  const rows: FlatExplorerRow[] = [];

  const visit = (parentId: string | null, depth: number) => {
    if (inlineCreate && inlineCreate.parentId === parentId) {
      rows.push({
        kind: 'inline-create',
        key: `create:${parentId ?? '__root__'}`,
        depth,
        parentId,
      });
    }

    const rawChildren = childrenByParent.get(parentId) ?? [];
    for (const node of rawChildren) {
      if (visibleByFilter && !visibleByFilter.has(node.id)) continue;

      const isFolder = node.kind === 'folder';
      const isOpen = isFolder ? (visibleByFilter ? true : (expanded[node.id] ?? true)) : false;
      const childCount = isFolder ? (childrenByParent.get(node.id)?.length ?? 0) : 0;

      rows.push({
        kind: 'node',
        key: node.id,
        depth,
        node,
        isOpen,
        childCount,
      });

      if (!isFolder) continue;

      const isDropHere = hasActiveDrag && dropTargetId === node.id;
      if (isOpen) {
        if (isDropHere) {
          rows.push({
            kind: 'drop-hint',
            key: `drop:${node.id}`,
            depth: depth + 1,
            folderId: node.id,
            folderName: node.name,
          });
        }
        visit(node.id, depth + 1);
        const creatingInside = inlineCreate && inlineCreate.parentId === node.id;
        if (childCount === 0 && !isDropHere && !creatingInside) {
          rows.push({
            kind: 'empty-folder',
            key: `empty:${node.id}`,
            depth: depth + 1,
            folderId: node.id,
          });
        }
      } else if (isDropHere) {
        rows.push({
          kind: 'drop-hint',
          key: `drop:${node.id}`,
          depth: depth + 1,
          folderId: node.id,
          folderName: node.name,
        });
      }
    }
  };

  visit(null, 0);
  return rows;
}

/**
 * Calculates the visible slice [startIndex, endIndex) and top/bottom spacer heights
 * for fixed-height Explorer rows.
 */
export function computeVirtualWindow(
  totalRows: number,
  scrollTop: number,
  viewportHeight: number,
  rowHeight: number,
  overscan = 14
): VirtualWindowRange {
  if (totalRows <= EXPLORER_VIRTUALIZE_THRESHOLD || rowHeight <= 0) {
    return {
      virtualized: false,
      startIndex: 0,
      endIndex: totalRows,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
    };
  }

  const safeViewport = Math.max(240, viewportHeight);
  const rawStart = Math.floor(Math.max(0, scrollTop) / rowHeight);
  const visibleCount = Math.ceil(safeViewport / rowHeight);
  const startIndex = Math.max(0, rawStart - overscan);
  const endIndex = Math.min(totalRows, rawStart + visibleCount + overscan);

  return {
    virtualized: true,
    startIndex,
    endIndex,
    topSpacerPx: startIndex * rowHeight,
    bottomSpacerPx: Math.max(0, (totalRows - endIndex) * rowHeight),
  };
}

/** Fast O(1) human-readable size label for file tooltips (avoids scanning newlines on every render). */
export function formatCompactByteLabel(content?: string): string {
  const bytes = content ? content.length : 0;
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Handles ArrowUp/Down/Left/Right, Enter, and F2 navigation inside the virtualized Explorer tree. */
export function handleExplorerTreeKeyDown(args: {
  e: { key: string; target: EventTarget | null; preventDefault: () => void; stopPropagation: () => void };
  view: string;
  renamingId: string | null;
  hasInlineCreate: boolean;
  visibleFlatNodes: WorkspaceNode[];
  lastClickedId: string | null;
  activeFileId: string | null;
  expanded: Record<string, boolean>;
  childrenByParent: Map<string | null, WorkspaceNode[]>;
  nodesById: Map<string, WorkspaceNode>;
  setLastClickedId: (id: string) => void;
  setExpanded: (updater: (prev: Record<string, boolean>) => Record<string, boolean>) => void;
  setFocusedFolderId: (id: string | null) => void;
  toggleFolder: (id: string) => void;
  onSelectFile: (id: string) => void;
  scrollToNode: (id: string, block?: 'center' | 'nearest') => void;
  startInlineRename: (node: WorkspaceNode) => void;
}): void {
  const { e } = args;
  if (args.renamingId || args.hasInlineCreate) return;
  const target = e.target as HTMLElement | null;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

  if (args.view === 'explorer' && args.visibleFlatNodes.length > 0) {
    const curIdx = args.visibleFlatNodes.findIndex(
      (n) => n.id === (args.lastClickedId ?? args.activeFileId)
    );
    const curNode = curIdx !== -1 ? args.visibleFlatNodes[curIdx] : null;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const nextIdx =
        e.key === 'ArrowDown'
          ? Math.min(args.visibleFlatNodes.length - 1, curIdx + 1)
          : Math.max(0, curIdx === -1 ? 0 : curIdx - 1);
      const nextNode = args.visibleFlatNodes[nextIdx];
      if (nextNode) {
        args.setLastClickedId(nextNode.id);
        args.scrollToNode(nextNode.id, 'nearest');
      }
      return;
    }
    if (e.key === 'ArrowRight' && curNode?.kind === 'folder') {
      e.preventDefault();
      if (!(args.expanded[curNode.id] ?? true)) {
        args.setExpanded((p) => ({ ...p, [curNode.id]: true }));
      } else {
        const firstChild = (args.childrenByParent.get(curNode.id) ?? [])[0];
        if (firstChild) args.setLastClickedId(firstChild.id);
      }
      return;
    }
    if (e.key === 'ArrowLeft' && curNode) {
      e.preventDefault();
      if (curNode.kind === 'folder' && (args.expanded[curNode.id] ?? true)) {
        args.setExpanded((p) => ({ ...p, [curNode.id]: false }));
      } else if (curNode.parentId) {
        args.setLastClickedId(curNode.parentId);
        args.scrollToNode(curNode.parentId, 'nearest');
      }
      return;
    }
    if (e.key === 'Enter' && curNode) {
      e.preventDefault();
      if (curNode.kind === 'folder') {
        args.setFocusedFolderId(curNode.id);
        args.toggleFolder(curNode.id);
      } else {
        args.setFocusedFolderId(curNode.parentId);
        args.onSelectFile(curNode.id);
      }
      return;
    }
  }
  if (e.key === 'F2' && args.lastClickedId) {
    const n = args.nodesById.get(args.lastClickedId);
    if (n) {
      e.preventDefault();
      e.stopPropagation();
      args.startInlineRename(n);
    }
  }
}

