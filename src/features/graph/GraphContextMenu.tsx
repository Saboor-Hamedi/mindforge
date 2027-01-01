/**
 * @file src/features/graph/GraphContextMenu.tsx
 * @description Compact right-click node context menu inside KnowledgeGraphView.
 * Provides quick open, pin/unpin, fold/expand folder, and Hide from Graph & Search actions.
 */
import React, { useMemo } from 'react';
import { ArrowUpRight, EyeOff, FolderClosed, FolderOpen, Pin, PinOff, Plus } from 'lucide-react';
import { ThemePalette } from '../../types';
import { MenuContainer, MenuEntry } from '../../components/ui';
import { GraphNode } from './graphTopology';

export interface GraphContextMenuState {
  x: number;
  y: number;
  node: GraphNode;
}

interface GraphContextMenuProps {
  menu: GraphContextMenuState | null;
  isPinned: boolean;
  isFolderCollapsed: boolean;
  palette: ThemePalette;
  onClose: () => void;
  onOpenFile: (fileId: string) => void;
  onOpenFileInBackground?: (fileId: string) => void;
  onTogglePin: (nodeId: string) => void;
  onToggleCollapseFolder: (folderId: string) => void;
  onExcludePath?: (relPath: string) => void;
}

export const GraphContextMenu: React.FC<GraphContextMenuProps> = React.memo(({
  menu,
  isPinned,
  isFolderCollapsed,
  palette,
  onClose,
  onOpenFile,
  onOpenFileInBackground,
  onTogglePin,
  onToggleCollapseFolder,
  onExcludePath,
}) => {
  const items = useMemo<MenuEntry[]>(() => {
    if (!menu) return [];
    const { node } = menu;
    const list: MenuEntry[] = [];

    if (node.kind === 'file' && node.file) {
      const fileId = node.file.id;
      if (onOpenFileInBackground) {
        list.push({
          id: 'graph_open_after',
          label: 'Open Tab After Graph',
          icon: <Plus className="h-3.5 w-3.5" />,
          onSelect: () => onOpenFileInBackground(fileId),
        });
      }
      list.push({
        id: 'graph_switch_editor',
        label: 'Switch to Editor Tab',
        icon: <ArrowUpRight className="h-3.5 w-3.5" />,
        onSelect: () => onOpenFile(fileId),
      });
      list.push({ kind: 'separator', id: 'graph_sep_1' });
    } else if (node.kind === 'folder') {
      list.push({
        id: 'graph_toggle_folder',
        label: isFolderCollapsed ? 'Expand Folder' : 'Collapse Folder',
        icon: isFolderCollapsed ? <FolderOpen className="h-3.5 w-3.5" /> : <FolderClosed className="h-3.5 w-3.5" />,
        onSelect: () => onToggleCollapseFolder(node.id),
      });
      list.push({ kind: 'separator', id: 'graph_sep_1' });
    }

    list.push({
      id: 'graph_toggle_pin',
      label: isPinned ? 'Unpin Position' : 'Pin Position',
      icon: isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />,
      onSelect: () => onTogglePin(node.id),
    });

    if (onExcludePath && node.path) {
      list.push({ kind: 'separator', id: 'graph_sep_exclude' });
      list.push({
        id: 'graph_exclude_node',
        label: 'Hide from Graph & Search',
        icon: <EyeOff className="h-3.5 w-3.5" />,
        onSelect: () => onExcludePath(node.path),
      });
    }

    return list;
  }, [
    menu,
    isPinned,
    isFolderCollapsed,
    onOpenFile,
    onOpenFileInBackground,
    onTogglePin,
    onToggleCollapseFolder,
    onExcludePath,
  ]);

  return (
    <MenuContainer
      open={Boolean(menu)}
      point={menu ? { x: menu.x, y: menu.y } : null}
      palette={palette}
      width={220}
      onClose={onClose}
      items={items}
    />
  );
});
GraphContextMenu.displayName = 'GraphContextMenu';
