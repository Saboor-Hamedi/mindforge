/**
 * @file src/features/explorer/explorerTree.tsx
 * @description Virtualized file & folder tree renderer for ExplorerSidebar.
 * Flattens visible rows in one O(N) pass and slices to the scroll viewport + overscan
 * whenever a repository exceeds 80 visible rows, keeping scrolling at 60-120fps on large
 * React/TypeScript and Rust/Cargo monorepos while preserving full pointer drag-and-drop.
 * @calledBy src/components/ExplorerSidebar.tsx
 */
import React, { useEffect, useMemo, useState } from 'react';
import { FilePlus2, FolderPlus } from 'lucide-react';
import { ThemePalette, WorkspaceNode } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { FileIconThemeId } from './iconThemeStore';
import { InlineCreateState } from './explorerTypes';
import {
  computeVirtualWindow,
  EXPLORER_VIRTUALIZE_THRESHOLD,
  flattenExplorerRows,
} from './explorerTreeVirtual';
import { ExplorerTreeRow } from './ExplorerTreeRow';

export interface ExplorerTreeProps {
  childrenByParent: Map<string | null, WorkspaceNode[]>;
  visibleByFilter: Set<string> | null;
  expanded: Record<string, boolean>;
  activeFileId: string | null;
  focusedFolderId: string | null;
  lastClickedId: string | null;
  renamingId: string | null;
  renameDraft: string;
  setRenameDraft: (val: string) => void;
  commitInlineRename: () => void;
  cancelInlineRename: () => void;
  renameInputRef: React.RefObject<HTMLInputElement | null>;
  inlineCreate: InlineCreateState | null;
  createDraft: string;
  setCreateDraft: (val: string) => void;
  commitInlineCreate: () => void;
  cancelInlineCreate: () => void;
  createInputRef: React.RefObject<HTMLInputElement | null>;
  dropTargetId: string | '__root__' | null;
  draggingIds: Set<string>;
  nodePathMap: Map<string, string>;
  excludedIdSet: Set<string>;
  gitStatusByPath?: Record<string, 'M' | 'A' | 'D' | 'U'>;
  gitDirtyFolders?: Set<string>;
  iconTheme: FileIconThemeId;
  palette: ThemePalette;
  effectiveSidebarFontSize: number;
  sidebarLineHeight: number;
  sidebarIconSize: number;
  sidebarChevronSize: number;
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>;
  rowElMapRef: React.MutableRefObject<Map<string, HTMLDivElement>>;
  onRowClick: (e: React.MouseEvent, node: WorkspaceNode) => void;
  onRowPointerDown: (e: React.PointerEvent, node: WorkspaceNode) => void;
  onRowContextMenu: (e: React.MouseEvent, node: WorkspaceNode) => void;
  onStartInlineCreate: (kind: 'file' | 'folder', parentId: string | null) => void;
  onStartInlineRename: (node: WorkspaceNode) => void;
  onRequestDeleteNode: (node: WorkspaceNode) => void;
}

export const ExplorerTree: React.FC<ExplorerTreeProps> = ({
  childrenByParent,
  visibleByFilter,
  expanded,
  activeFileId,
  focusedFolderId,
  lastClickedId,
  renamingId,
  renameDraft,
  setRenameDraft,
  commitInlineRename,
  cancelInlineRename,
  renameInputRef,
  inlineCreate,
  createDraft,
  setCreateDraft,
  commitInlineCreate,
  cancelInlineCreate,
  createInputRef,
  dropTargetId,
  draggingIds,
  nodePathMap,
  excludedIdSet,
  gitStatusByPath,
  gitDirtyFolders,
  iconTheme,
  palette,
  effectiveSidebarFontSize,
  sidebarLineHeight,
  sidebarIconSize,
  sidebarChevronSize,
  scrollContainerRef,
  rowElMapRef,
  onRowClick,
  onRowPointerDown,
  onRowContextMenu,
  onStartInlineCreate,
  onStartInlineRename,
  onRequestDeleteNode,
}) => {
  const hasActiveDrag = draggingIds.size > 0;
  // Exact row height = line-height + vertical padding (py-[2.5px] = 5px).
  const rowHeightPx = sidebarLineHeight + 5;

  const flatRows = useMemo(
    () =>
      flattenExplorerRows({
        childrenByParent,
        visibleByFilter,
        expanded,
        inlineCreate,
        dropTargetId,
        hasActiveDrag,
      }),
    [childrenByParent, visibleByFilter, expanded, inlineCreate, dropTargetId, hasActiveDrag]
  );

  const shouldVirtualize = flatRows.length > EXPLORER_VIRTUALIZE_THRESHOLD;
  const [viewport, setViewport] = useState<{ scrollTop: number; height: number }>({
    scrollTop: 0,
    height: 640,
  });

  useEffect(() => {
    if (!shouldVirtualize) return;
    const container = scrollContainerRef?.current;
    if (!container) return;

    let rafId = 0;
    const syncViewport = () => {
      rafId = 0;
      const nextTop = container.scrollTop;
      const nextHeight = container.clientHeight || 640;
      setViewport((prev) =>
        Math.abs(prev.scrollTop - nextTop) < 8 && Math.abs(prev.height - nextHeight) < 8
          ? prev
          : { scrollTop: nextTop, height: nextHeight }
      );
    };
    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(syncViewport);
    };

    syncViewport();
    container.addEventListener('scroll', onScroll, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onScroll) : null;
    ro?.observe(container);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      container.removeEventListener('scroll', onScroll);
      ro?.disconnect();
    };
  }, [shouldVirtualize, scrollContainerRef]);

  const windowRange = useMemo(
    () => computeVirtualWindow(flatRows.length, viewport.scrollTop, viewport.height, rowHeightPx),
    [flatRows.length, viewport.scrollTop, viewport.height, rowHeightPx]
  );

  const visibleSlice = windowRange.virtualized
    ? flatRows.slice(windowRange.startIndex, windowRange.endIndex)
    : flatRows;

  return (
    <div>
      {windowRange.topSpacerPx > 0 && (
        <div aria-hidden="true" style={{ height: `${windowRange.topSpacerPx}px` }} />
      )}

      {visibleSlice.map((row) => {
        if (row.kind === 'inline-create' && inlineCreate) {
          return (
            <div
              key={row.key}
              className="relative flex items-center gap-[5px] rounded-[3px] py-[2.5px] pr-2 text-[11.5px]"
              style={{
                paddingLeft: `${row.depth * 12 + 8}px`,
                backgroundColor: hexWithAlpha(palette.text, 0.05),
              }}
            >
              {Array.from({ length: row.depth }).map((_, d) => (
                <span
                  key={d}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 bottom-0 w-px"
                  style={{
                    left: `${d * 12 + 13}px`,
                    backgroundColor: hexWithAlpha(palette.border, 0.25),
                  }}
                />
              ))}
              {inlineCreate.kind === 'folder' ? (
                <FolderPlus className="h-[13px] w-[13px] shrink-0 opacity-75" style={{ color: palette.muted }} />
              ) : (
                <FilePlus2 className="h-[13px] w-[13px] shrink-0 opacity-75" style={{ color: palette.muted }} />
              )}
              <input
                ref={createInputRef}
                value={createDraft}
                onChange={(e) => setCreateDraft(e.target.value)}
                onBlur={commitInlineCreate}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitInlineCreate();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelInlineCreate();
                  }
                }}
                placeholder={inlineCreate.kind === 'folder' ? 'folder_name or a/b' : 'script.py or dir/app.py'}
                className="min-w-0 flex-1 rounded px-1.5 py-0.5 text-xs outline-none"
                style={{
                  backgroundColor: palette.bg,
                  border: `1px solid ${palette.accent}`,
                  color: palette.text,
                }}
              />
            </div>
          );
        }

        if (row.kind === 'drop-hint') {
          return (
            <div
              key={row.key}
              data-explorer-drop-id={row.folderId}
              className="mx-1.5 my-[2px] flex items-center gap-1.5 rounded-[3px] px-2 py-[3px] text-[10.5px] font-medium"
              style={{
                marginLeft: `${row.depth * 12 + 8}px`,
                backgroundColor: hexWithAlpha(palette.accent, 0.1),
                border: `1px dashed ${hexWithAlpha(palette.accent, 0.65)}`,
                color: palette.accent,
              }}
            >
              <span>Drop into {row.folderName}</span>
            </div>
          );
        }

        if (row.kind === 'empty-folder') {
          return (
            <div
              key={row.key}
              data-explorer-drop-id={row.folderId}
              className="relative py-[2px] text-[10.5px] italic opacity-35"
              style={{
                paddingLeft: `${row.depth * 12 + 20}px`,
                color: palette.muted,
              }}
            >
              empty
            </div>
          );
        }

        if (row.kind !== 'node') return null;

        const { node, depth, isOpen, childCount } = row;
        const isFolder = node.kind === 'folder';
        const nodePath = nodePathMap.get(node.id) ?? node.name;
        const normNodePath = nodePath.replace(/\\/g, '/').replace(/^\/+/, '');
        const isActive = !isFolder && node.id === activeFileId;

        return (
          <ExplorerTreeRow
            key={row.key}
            node={node}
            depth={depth}
            isOpen={isOpen}
            childCount={childCount}
            isActive={isActive}
            isFocusedFolder={isFolder && focusedFolderId === node.id}
            isKeyboardFocus={lastClickedId === node.id && !isActive}
            isRenaming={renamingId === node.id}
            renameDraft={renameDraft}
            setRenameDraft={setRenameDraft}
            commitInlineRename={commitInlineRename}
            cancelInlineRename={cancelInlineRename}
            renameInputRef={renameInputRef}
            isDropHere={isFolder && dropTargetId === node.id}
            isBeingDragged={draggingIds.has(node.id)}
            hasActiveDrag={hasActiveDrag}
            nodePath={nodePath}
            isExcludedNode={excludedIdSet.has(node.id)}
            gitBadge={!isFolder ? gitStatusByPath?.[normNodePath] ?? null : null}
            folderHasGitChanges={isFolder ? Boolean(gitDirtyFolders?.has(normNodePath)) : false}
            iconTheme={iconTheme}
            palette={palette}
            effectiveSidebarFontSize={effectiveSidebarFontSize}
            sidebarLineHeight={sidebarLineHeight}
            sidebarIconSize={sidebarIconSize}
            sidebarChevronSize={sidebarChevronSize}
            rowElMapRef={rowElMapRef}
            onRowClick={onRowClick}
            onRowPointerDown={onRowPointerDown}
            onRowContextMenu={onRowContextMenu}
            onStartInlineCreate={onStartInlineCreate}
            onStartInlineRename={onStartInlineRename}
            onRequestDeleteNode={onRequestDeleteNode}
          />
        );
      })}

      {windowRange.bottomSpacerPx > 0 && (
        <div aria-hidden="true" style={{ height: `${windowRange.bottomSpacerPx}px` }} />
      )}
    </div>
  );
};

export interface ExplorerEmptyStateProps {
  workspaceRootPath?: string | null;
  palette: ThemePalette;
  onChooseProjectFolder?: () => void;
}

export const ExplorerEmptyState: React.FC<ExplorerEmptyStateProps> = ({
  workspaceRootPath,
  palette,
  onChooseProjectFolder,
}) => (
  <div
    className="flex h-full min-h-[240px] w-full flex-col items-center justify-center gap-2 px-4 py-10 text-center"
    style={{ fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif" }}
  >
    <p
      className="text-[12.5px] font-normal tracking-[-0.005em]"
      style={{ color: palette.muted }}
    >
      {workspaceRootPath ? 'Folder is empty' : 'No folder open'}
    </p>
    {onChooseProjectFolder && (
      <button
        type="button"
        onClick={onChooseProjectFolder}
        className="cursor-pointer bg-transparent p-0 text-[12px] font-medium transition-opacity hover:underline hover:opacity-100"
        style={{ color: palette.accent, opacity: 0.9 }}
      >
        {workspaceRootPath ? 'Switch Folder' : 'Open Project'}
      </button>
    )}
  </div>
);
