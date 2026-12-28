/**
 * @file src/features/explorer/explorerMenus.tsx
 * @description Unified context menus & header actions menu for ExplorerSidebar:
 *  - ExplorerHeaderMenu (Reveal Active File, Collapse/Expand All, Sort Order)
 *  - ExplorerBodyContextMenu (Root right-click menu)
 *  - ExplorerNodeContextMenu (File / Folder right-click menu)
 * @calledBy src/components/ExplorerSidebar.tsx
 */
import React from 'react';
import {
  AppWindow,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  FileCode2,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  FolderUp,
  Globe,
  LocateFixed,
  RefreshCw,
  Terminal,
  Trash2,
} from 'lucide-react';
import { ThemePalette, WorkspaceNode } from '../../types';
import { createNewWindowUrl } from '../../utils/storage';
import { openHtmlInBrowser, openNewIdeWindow } from '../../utils/tauriBridge';
import { isPathExcluded } from '../../utils/excludeFilter';
import { MenuContainer, MenuEntry } from '../../components/ui';
import { ContextMenuState, ExplorerSortOrder } from './explorerTypes';

export interface ExplorerMenusProps {
  palette: ThemePalette;
  nodes: WorkspaceNode[];
  nodePathMap: Map<string, string>;
  excludePatterns: string[];
  activeFileId: string | null;
  selectedIds: Set<string>;
  anyFolderExpanded: boolean;
  sortOrder: ExplorerSortOrder;
  setSortOrder: (order: ExplorerSortOrder) => void;
  moreActionsOpen: boolean;
  setMoreActionsOpen: (open: boolean) => void;
  moreActionsBtnRef: React.RefObject<HTMLButtonElement | null>;
  bodyContextMenu: { x: number; y: number } | null;
  setBodyContextMenu: (pos: { x: number; y: number } | null) => void;
  contextMenu: ContextMenuState | null;
  setContextMenu: (state: ContextMenuState | null) => void;
  workspaceRootPath?: string | null;
  onChooseProjectFolder?: () => void;
  onRefreshFromDisk?: () => void;
  onOpenTerminal?: () => void;
  onRevealActiveFile: () => void;
  onToggleAllFolders: () => void;
  onStartInlineCreate: (kind: 'file' | 'folder', parentId: string | null) => void;
  onStartInlineRename: (node: WorkspaceNode) => void;
  onDuplicateNodes: (nodeIds: string[]) => void;
  onMoveNodes: (dragIds: string[], targetParentId: string | null) => void;
  onToggleExcludePath?: (relPath: string, isCurrentlyExcluded: boolean) => void;
  onRequestDeleteNodes: (targets: WorkspaceNode[]) => void;
  onStatusToast: (msg: string) => void;
}

export const ExplorerMenus: React.FC<ExplorerMenusProps> = ({
  palette,
  nodes,
  nodePathMap,
  excludePatterns,
  activeFileId,
  selectedIds,
  anyFolderExpanded,
  sortOrder,
  setSortOrder,
  moreActionsOpen,
  setMoreActionsOpen,
  moreActionsBtnRef,
  bodyContextMenu,
  setBodyContextMenu,
  contextMenu,
  setContextMenu,
  workspaceRootPath,
  onChooseProjectFolder,
  onRefreshFromDisk,
  onOpenTerminal,
  onRevealActiveFile,
  onToggleAllFolders,
  onStartInlineCreate,
  onStartInlineRename,
  onDuplicateNodes,
  onMoveNodes,
  onToggleExcludePath,
  onRequestDeleteNodes,
  onStatusToast,
}) => {
  const headerItems: MenuEntry[] = [];
  if (activeFileId) {
    headerItems.push({
      id: 'reveal_active',
      label: 'Reveal Active File',
      icon: <LocateFixed className="h-3.5 w-3.5" />,
      onSelect: onRevealActiveFile,
    });
  }
  headerItems.push({
    id: 'toggle_all',
    label: anyFolderExpanded ? 'Collapse All Folders' : 'Expand All Folders',
    icon: anyFolderExpanded ? (
      <ChevronsDownUp className="h-3.5 w-3.5" />
    ) : (
      <ChevronsUpDown className="h-3.5 w-3.5" />
    ),
    onSelect: onToggleAllFolders,
  });
  headerItems.push({ kind: 'separator', id: 'sep_sort' });
  headerItems.push({ kind: 'label', id: 'lbl_sort', label: 'Sort Order' });
  const sortOpts: Array<{ id: ExplorerSortOrder; label: string }> = [
    { id: 'default', label: 'Default (Folders first)' },
    { id: 'mixed', label: 'Mixed (A–Z)' },
    { id: 'files-first', label: 'Files first' },
    { id: 'type', label: 'By type / extension' },
    { id: 'name-desc', label: 'Name (Z–A)' },
  ];
  for (const opt of sortOpts) {
    headerItems.push({
      id: `sort_${opt.id}`,
      label: opt.label,
      checked: sortOrder === opt.id,
      onSelect: () => setSortOrder(opt.id),
    });
  }

  const bodyItems: MenuEntry[] = [
    {
      id: 'root_new_file',
      label: 'New File…',
      icon: <FilePlus2 className="h-3.5 w-3.5" />,
      onSelect: () => onStartInlineCreate('file', null),
    },
    {
      id: 'root_new_folder',
      label: 'New Folder…',
      icon: <FolderPlus className="h-3.5 w-3.5" />,
      onSelect: () => onStartInlineCreate('folder', null),
    },
    { kind: 'separator', id: 'root_sep_1' },
  ];
  if (onChooseProjectFolder) {
    bodyItems.push({
      id: 'root_open_folder',
      label: workspaceRootPath ? 'Change Project Folder…' : 'Open Project Folder…',
      icon: <FolderOpen className="h-3.5 w-3.5" />,
      onSelect: () => onChooseProjectFolder(),
    });
  }
  if (workspaceRootPath && onRefreshFromDisk) {
    bodyItems.push({
      id: 'root_refresh',
      label: 'Refresh from Disk',
      icon: <RefreshCw className="h-3.5 w-3.5" />,
      onSelect: () => onRefreshFromDisk(),
    });
  }
  if (workspaceRootPath) {
    bodyItems.push({
      id: 'root_copy_path',
      label: 'Copy Project Path',
      icon: <Copy className="h-3.5 w-3.5" />,
      onSelect: () => {
        void navigator.clipboard?.writeText(workspaceRootPath);
        onStatusToast(`Copied path: ${workspaceRootPath}`);
      },
    });
  }
  bodyItems.push({ kind: 'separator', id: 'root_sep_2' });
  bodyItems.push({
    id: 'root_reveal',
    label: 'Reveal Active File',
    icon: <LocateFixed className="h-3.5 w-3.5" />,
    onSelect: onRevealActiveFile,
  });
  bodyItems.push({
    id: 'root_toggle_all',
    label: anyFolderExpanded ? 'Collapse All Folders' : 'Expand All Folders',
    icon: anyFolderExpanded ? (
      <ChevronsDownUp className="h-3.5 w-3.5" />
    ) : (
      <ChevronsUpDown className="h-3.5 w-3.5" />
    ),
    onSelect: onToggleAllFolders,
  });
  bodyItems.push({
    id: 'root_new_window',
    label: 'New Window',
    icon: <AppWindow className="h-3.5 w-3.5" />,
    onSelect: () => {
      const ok = openNewIdeWindow(createNewWindowUrl());
      onStatusToast(ok ? '✓ Opened new window' : 'Popup blocked — allow popups for this site');
    },
  });
  if (onOpenTerminal) {
    bodyItems.push({
      id: 'root_terminal',
      label: 'Open Terminal',
      icon: <Terminal className="h-3.5 w-3.5" />,
      onSelect: () => onOpenTerminal(),
    });
  }

  const nodeItems: MenuEntry[] = contextMenu
    ? (() => {
        const node = contextMenu.node;
        const isFolder = node.kind === 'folder';
        const targetParentId = isFolder ? node.id : node.parentId;
        const multiCount = selectedIds.has(node.id) ? selectedIds.size : 1;
        const list: MenuEntry[] = [
          {
            kind: 'label',
            id: 'node_lbl',
            label: multiCount > 1 ? `${multiCount} selected items` : node.name,
          },
        ];
        if (!isFolder && /\.html?$/i.test(node.name)) {
          list.push(
            {
              id: 'node_live_server',
              label: 'Live Server: Go Live',
              icon: <Globe className="h-3.5 w-3.5" />,
              onSelect: () => {
                window.dispatchEvent(new CustomEvent('mindforge:toggle-live-preview'));
              },
            },
            {
              id: 'node_open_browser',
              label: 'Open in Browser',
              icon: <Globe className="h-3.5 w-3.5" />,
              onSelect: () => {
                const relPath = nodePathMap.get(node.id) ?? node.name;
                void openHtmlInBrowser({
                  relPath,
                  htmlContent: node.content ?? '',
                  workspaceRoot: workspaceRootPath,
                }).then((res) => {
                  onStatusToast(
                    res.ok
                      ? `Opened ${node.name} in browser`
                      : res.error || 'Failed to open in browser'
                  );
                });
              },
            }
          );
        }
        list.push(
          {
            id: 'node_new_file',
            label: isFolder ? 'New File Inside…' : 'New File Here…',
            icon: <FilePlus2 className="h-3.5 w-3.5" />,
            onSelect: () => onStartInlineCreate('file', targetParentId),
          },
          {
            id: 'node_new_folder',
            label: isFolder ? 'New Folder Inside…' : 'New Folder Here…',
            icon: <FolderPlus className="h-3.5 w-3.5" />,
            onSelect: () => onStartInlineCreate('folder', targetParentId),
          },
          { kind: 'separator', id: 'node_sep_1' },
          {
            id: 'node_rename',
            label: 'Rename',
            shortcut: 'F2',
            icon: <Edit3 className="h-3.5 w-3.5" />,
            onSelect: () => onStartInlineRename(node),
          },
          {
            id: 'node_duplicate',
            label: 'Duplicate',
            icon: <Copy className="h-3.5 w-3.5" />,
            onSelect: () => onDuplicateNodes([node.id]),
          }
        );
        if (node.parentId !== null) {
          list.push({
            id: 'node_move_root',
            label: 'Move to Root',
            icon: <FolderUp className="h-3.5 w-3.5" />,
            onSelect: () => onMoveNodes([node.id], null),
          });
        }
        list.push({
          id: 'node_copy_path',
          label: 'Copy Path',
          icon: <FileCode2 className="h-3.5 w-3.5" />,
          onSelect: () => {
            const p = nodePathMap.get(node.id) ?? node.name;
            void navigator.clipboard?.writeText(p);
            onStatusToast(`Copied path: ${p}`);
          },
        });
        if (onToggleExcludePath) {
          const relPath = nodePathMap.get(node.id) ?? node.name;
          const currentlyHidden = isPathExcluded(relPath, excludePatterns);
          list.push({
            id: 'node_toggle_hide',
            label: currentlyHidden ? 'Show in Search & AI' : 'Hide from Search & AI',
            icon: currentlyHidden ? (
              <Eye className="h-3.5 w-3.5" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" />
            ),
            onSelect: () => onToggleExcludePath(relPath, currentlyHidden),
          });
        }
        list.push({ kind: 'separator', id: 'node_sep_2' });
        list.push({
          id: 'node_delete',
          label: multiCount > 1 ? `Delete (${multiCount})` : 'Delete',
          icon: <Trash2 className="h-3.5 w-3.5" />,
          danger: true,
          onSelect: () => {
            const targets = selectedIds.has(node.id)
              ? nodes.filter((n) => selectedIds.has(n.id))
              : [node];
            onRequestDeleteNodes(targets);
          },
        });
        return list;
      })()
    : [];

  return (
    <>
      <MenuContainer
        open={moreActionsOpen}
        anchorRef={moreActionsBtnRef}
        palette={palette}
        placement="bottom-end"
        width={208}
        onClose={() => setMoreActionsOpen(false)}
        items={headerItems}
      />

      <MenuContainer
        open={Boolean(bodyContextMenu)}
        point={bodyContextMenu}
        palette={palette}
        width={220}
        onClose={() => setBodyContextMenu(null)}
        items={bodyItems}
      />

      <MenuContainer
        open={Boolean(contextMenu)}
        point={contextMenu ? { x: contextMenu.x, y: contextMenu.y } : null}
        palette={palette}
        width={208}
        onClose={() => setContextMenu(null)}
        items={nodeItems}
      />
    </>
  );
};
