/**
 * @file src/features/editor/tabBarContextMenu.tsx
 * @description Context-menu item builder for EditorTabBar tab and view actions.
 */
import React from 'react';
import { Columns2, Copy, RotateCcw } from 'lucide-react';
import { MenuEntry } from '../../components/ui';
import { getViewTabKind, VIEW_TAB_IDS } from '../../utils/viewTabs';

export interface BuildTabBarMenuArgs {
  ctxMenu: { kind: 'view' | 'file'; fileId?: string; index?: number; path?: string } | null;
  viewLabel?: string;
  tabCount: number;
  closedTabsCount: number;
  graphSplitOpen?: boolean;
  onToggleGraphSplit?: () => void;
  onCloseAppMode: () => void;
  onCloseTab: (fileId: string) => void;
  onCloseOtherTabs: (fileId: string) => void;
  onCloseTabsToRight: (fileId: string) => void;
  onCloseSavedTabs: () => void;
  onCloseAllTabs: () => void;
  onSplitTab: (fileId: string) => void;
  onCopyPath: (path: string) => void;
  onReopenClosedTab: () => void;
}

export function buildTabBarContextMenuItems(args: BuildTabBarMenuArgs): MenuEntry[] {
  const { ctxMenu, viewLabel, tabCount, closedTabsCount } = args;
  if (!ctxMenu) return [];
  if (ctxMenu.kind === 'view') {
    return [
      {
        id: 'close_view',
        label: `Close ${viewLabel ?? 'View'}`,
        shortcut: 'Esc',
        onSelect: args.onCloseAppMode,
      },
    ];
  }
  if (!ctxMenu.fileId) return [];
  const targetId = ctxMenu.fileId;
  const viewKind = getViewTabKind({ fileId: targetId });
  const list: MenuEntry[] = [
    { id: 'tab_close', label: 'Close', shortcut: 'Ctrl+W', onSelect: () => args.onCloseTab(targetId) },
    {
      id: 'tab_close_others',
      label: 'Close Others',
      disabled: tabCount <= 1,
      onSelect: () => args.onCloseOtherTabs(targetId),
    },
    {
      id: 'tab_close_right',
      label: 'Close to the Right',
      disabled: ctxMenu.index === undefined || ctxMenu.index >= tabCount - 1,
      onSelect: () => args.onCloseTabsToRight(targetId),
    },
    { id: 'tab_close_saved', label: 'Close Saved', onSelect: args.onCloseSavedTabs },
    { id: 'tab_close_all', label: 'Close All', onSelect: args.onCloseAllTabs },
  ];

  if (targetId === VIEW_TAB_IDS.graph && args.onToggleGraphSplit) {
    list.push({ kind: 'separator', id: 'tab_sep_graph' });
    list.push({
      id: 'tab_graph_split',
      label: args.graphSplitOpen ? 'Close Side-by-Side Editor' : 'Split Graph with Editor',
      icon: <Columns2 className="h-3.5 w-3.5" />,
      onSelect: args.onToggleGraphSplit,
    });
  } else if (!viewKind) {
    list.push({ kind: 'separator', id: 'tab_sep_1' });
    list.push({
      id: 'tab_split',
      label: 'Open in Split View',
      icon: <Columns2 className="h-3.5 w-3.5" />,
      onSelect: () => args.onSplitTab(targetId),
    });
    if (ctxMenu.path) {
      const filePath = ctxMenu.path;
      list.push({
        id: 'tab_copy_path',
        label: 'Copy Path',
        icon: <Copy className="h-3.5 w-3.5" />,
        onSelect: () => args.onCopyPath(filePath),
      });
    }
  }

  if (closedTabsCount > 0) {
    list.push({
      id: 'tab_reopen',
      label: 'Reopen Closed',
      icon: <RotateCcw className="h-3.5 w-3.5" />,
      shortcut: 'Ctrl+Shift+T',
      onSelect: args.onReopenClosedTab,
    });
  }
  return list;
}
