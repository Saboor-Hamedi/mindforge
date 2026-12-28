/**
 * @file src/components/ExplorerSidebar.tsx
 * @description Main Explorer sidebar component for MindForge IDE.
 * Orchestrates view switching (Files / Search / DB / Git / Tests), keyboard navigation,
 * Tauri-safe pointer drag-and-drop file/folder moving, and composes the 4 partitioned
 * `explorer*` sub-modules:
 *  - src/features/explorer/explorerTypes.ts
 *  - src/features/explorer/explorerTree.tsx
 *  - src/features/explorer/explorerMenus.tsx
 *  - src/features/explorer/explorerSearch.tsx
 * @calledBy src/appContainer/WorkbenchSidebarSlot.tsx
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getAppConfig, setAppConfig } from '../utils/appConfigStore';
import {
  Copy,
  Database,
  EyeOff,
  FileCode2,
  FilePlus2,
  Filter,
  FlaskConical,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderUp,
  GitBranch,
  HardDrive,
  MoreHorizontal,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { WorkspaceNode } from '../types';
import { hexWithAlpha } from '../data/themes';
import { filterVisibleFiles, filterWorkspaceUserFiles } from '../utils/excludeFilter';
import { MINDFORGE_DRAG_MIME } from '../utils/dragBus';
import { FileIconThemeId, getActiveIconTheme } from '../features/explorer/iconThemeStore';
import {
  computeExplorerTreeCache,
  ContextMenuState,
  ExplorerSidebarProps,
  ExplorerSortOrder,
  ExplorerTreeCache,
  InlineCreateState,
  sortExplorerList,
  useExplorerPointerDrag,
} from '../features/explorer/explorerTypes';
import { ExplorerEmptyState, ExplorerTree } from '../features/explorer/explorerTree';
import { ExplorerMenus } from '../features/explorer/explorerMenus';
import { ExplorerSearchPane } from '../features/explorer/explorerSearch';

export { MINDFORGE_DRAG_MIME };

const EXPANDED_STORAGE_KEY = 'mf_explorer_expanded_v1';
const SORT_STORAGE_KEY = 'mf_explorer_sort_v1';

export const ExplorerSidebar: React.FC<ExplorerSidebarProps> = React.memo(({
  open,
  width,
  view,
  nodes,
  files,
  excludePatterns = [],
  activeFileId,
  palette,
  fontFamily,
  fontSize = 12,
  onResizeWidth,
  onChangeView,
  onSelectFile,
  onCreateNode,
  onInlineRename,
  onRequestDeleteNodes,
  onMoveNodes,
  onDuplicateNodes,
  onReplaceInFiles,
  gitPanelNode,
  gitChangedCount = 0,
  dbPanelNode,
  testsPanelNode,
  testsFailedCount = 0,
  onOpenInitLua,
  onOpenExcludeSettings,
  onToggleExcludePath,
  workspaceRootPath,
  onChooseProjectFolder,
  onRefreshFromDisk,
  onOpenTerminal,
  isWorkspaceLoading = false,
  onStatusToast,
}) => {
  const [sortOrder, setSortOrder] = useState<ExplorerSortOrder>(() => {
    const saved = getAppConfig<string>(SORT_STORAGE_KEY, 'default');
    return saved === 'mixed' || saved === 'files-first' || saved === 'type' || saved === 'name-desc'
      ? saved
      : 'default';
  });
  useEffect(() => {
    setAppConfig(SORT_STORAGE_KEY, sortOrder);
  }, [sortOrder]);

  const [iconTheme, setIconTheme] = useState<FileIconThemeId>(() => getActiveIconTheme());
  useEffect(() => {
    const onIconTheme = (ev: Event) => {
      setIconTheme((ev as CustomEvent<FileIconThemeId>).detail || getActiveIconTheme());
    };
    window.addEventListener('mindforge:icon-theme-changed', onIconTheme);
    return () => window.removeEventListener('mindforge:icon-theme-changed', onIconTheme);
  }, []);

  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    const raw = getAppConfig<unknown>(EXPANDED_STORAGE_KEY, {});
    const initial: Record<string, boolean> =
      raw && typeof raw === 'object' ? { ...(raw as Record<string, boolean>) } : {};
    for (const n of nodes) {
      if (n.kind === 'folder' && initial[n.id] === undefined) initial[n.id] = true;
    }
    return initial;
  });
  useEffect(() => {
    setAppConfig(EXPANDED_STORAGE_KEY, expanded);
  }, [expanded]);

  const [focusedFolderId, setFocusedFolderId] = useState<string | null>(null);
  const [treeFilter, setTreeFilter] = useState('');
  const [showFilter, setShowFilter] = useState(false);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lastClickedId, setLastClickedId] = useState<string | null>(null);
  const [inlineCreate, setInlineCreate] = useState<InlineCreateState | null>(null);
  const [createDraft, setCreateDraft] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [bodyContextMenu, setBodyContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [resizing, setResizing] = useState(false);

  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const createInputRef = useRef<HTMLInputElement | null>(null);
  const moreActionsBtnRef = useRef<HTMLButtonElement | null>(null);
  const rowElMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const treeCacheRef = useRef<ExplorerTreeCache | null>(null);

  const { pointerDrag, dropTargetId, suppressNextClickRef, handleRowPointerDown } =
    useExplorerPointerDrag({
      nodes,
      expanded,
      setExpanded,
      selectedIds,
      renamingId,
      onMoveNodes,
    });

  // Ensure newly created folders default to expanded
  useEffect(() => {
    setExpanded((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const n of nodes) {
        if (n.kind === 'folder' && next[n.id] === undefined) {
          next[n.id] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [nodes]);

  // External reveal requests (e.g. clicking a node in Knowledge Graph)
  useEffect(() => {
    const onRevealNode = (ev: Event) => {
      const nodeId = (ev as CustomEvent<{ nodeId?: string }>).detail?.nodeId;
      if (!nodeId) return;
      const target = nodes.find((n) => n.id === nodeId);
      if (!target) return;
      const toExpand: string[] = [];
      if (target.kind === 'folder') {
        toExpand.push(target.id);
        setFocusedFolderId(target.id);
      }
      let curParent = target.parentId;
      while (curParent) {
        toExpand.push(curParent);
        curParent = nodes.find((n) => n.id === curParent)?.parentId ?? null;
      }
      if (toExpand.length > 0) {
        setExpanded((prev) => {
          const next = { ...prev };
          for (const id of toExpand) next[id] = true;
          return next;
        });
      }
      setSelectedIds(new Set([target.id]));
      window.setTimeout(() => {
        rowElMapRef.current.get(target.id)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 60);
    };
    window.addEventListener('mindforge:reveal-node', onRevealNode);
    return () => window.removeEventListener('mindforge:reveal-node', onRevealNode);
  }, [nodes]);

  // Prune deleted nodes from selection & focused folder
  useEffect(() => {
    const idSet = new Set(nodes.map((n) => n.id));
    if (focusedFolderId && !idSet.has(focusedFolderId)) setFocusedFolderId(null);
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (idSet.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [nodes, focusedFolderId]);

  useEffect(() => {
    if (!renamingId) return;
    requestAnimationFrame(() => {
      const el = renameInputRef.current;
      if (!el) return;
      el.focus();
      const dot = el.value.lastIndexOf('.');
      if (dot > 0) el.setSelectionRange(0, dot);
      else el.select();
    });
  }, [renamingId]);

  useEffect(() => {
    if (!inlineCreate) return;
    const focusInput = () => createInputRef.current?.focus();
    requestAnimationFrame(focusInput);
    const timer = window.setTimeout(focusInput, 40);
    return () => window.clearTimeout(timer);
  }, [inlineCreate]);

  useEffect(() => {
    const onGlobalInlineCreate = (ev: Event) => {
      const detail = (ev as CustomEvent<{ kind?: 'file' | 'folder'; parentId?: string | null }>).detail;
      const kind = detail?.kind === 'folder' ? 'folder' : 'file';
      const targetParent = detail?.parentId !== undefined ? detail.parentId : focusedFolderId;
      if (targetParent) setExpanded((p) => ({ ...p, [targetParent]: true }));
      setRenamingId(null);
      setCreateDraft('');
      setContextMenu(null);
      setBodyContextMenu(null);
      setInlineCreate({ kind, parentId: targetParent });
    };
    window.addEventListener('mindforge:explorer-inline-create', onGlobalInlineCreate);
    return () => window.removeEventListener('mindforge:explorer-inline-create', onGlobalInlineCreate);
  }, [focusedFolderId]);

  useEffect(() => {
    if (!contextMenu && !bodyContextMenu) return;
    const close = () => {
      setContextMenu(null);
      setBodyContextMenu(null);
    };
    window.addEventListener('click', close);
    window.addEventListener('contextmenu', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('contextmenu', close);
    };
  }, [contextMenu, bodyContextMenu]);

  const excludeKey = excludePatterns.join('\0');
  const treeCache = useMemo(() => {
    const next = computeExplorerTreeCache(treeCacheRef.current, nodes, excludePatterns, excludeKey);
    treeCacheRef.current = next;
    return next;
  }, [nodes, excludePatterns, excludeKey]);

  const { pathMap: nodePathMap, visibleNodes, excludedSummary, excludedIdSet, nodesById } = treeCache;
  const effectiveSidebarFontSize = Math.max(10, Math.min(20, Math.round(fontSize)));
  const sidebarLineHeight = Math.round(effectiveSidebarFontSize * 1.55);
  const sidebarIconSize = Math.max(13, Math.min(20, Math.round(effectiveSidebarFontSize * 1.2)));
  const sidebarChevronSize = Math.max(10, Math.min(15, Math.round(effectiveSidebarFontSize * 0.85)));

  const userFiles = useMemo(() => filterWorkspaceUserFiles(files), [files]);
  const visibleFiles = useMemo(
    () => filterVisibleFiles(userFiles, excludePatterns),
    [userFiles, excludePatterns]
  );
  const hiddenCount = excludedSummary.hiddenFiles + excludedSummary.hiddenFolders;

  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, WorkspaceNode[]>();
    for (const n of visibleNodes) {
      const validParent = n.parentId && nodesById.has(n.parentId) ? n.parentId : null;
      const list = map.get(validParent) ?? [];
      list.push(n);
      map.set(validParent, list);
    }
    for (const [, list] of map) sortExplorerList(list, sortOrder);
    return map;
  }, [visibleNodes, nodesById, sortOrder]);

  const visibleByFilter = useMemo(() => {
    const q = treeFilter.trim().toLowerCase();
    if (!q) return null;
    const keep = new Set<string>();
    for (const n of visibleNodes) {
      if (n.name.toLowerCase().includes(q)) {
        keep.add(n.id);
        let cur = n.parentId;
        while (cur) {
          keep.add(cur);
          cur = nodesById.get(cur)?.parentId ?? null;
        }
      }
    }
    return keep;
  }, [treeFilter, visibleNodes, nodesById]);

  const visibleFlatNodes = useMemo(() => {
    const flat: WorkspaceNode[] = [];
    const walk = (parentId: string | null) => {
      for (const n of childrenByParent.get(parentId) ?? []) {
        if (visibleByFilter && !visibleByFilter.has(n.id)) continue;
        flat.push(n);
        if (n.kind === 'folder' && (visibleByFilter ? true : (expanded[n.id] ?? true))) walk(n.id);
      }
    };
    walk(null);
    return flat;
  }, [childrenByParent, expanded, visibleByFilter]);

  const anyFolderExpanded = useMemo(
    () => visibleNodes.some((n) => n.kind === 'folder' && (expanded[n.id] ?? true)),
    [visibleNodes, expanded]
  );

  const draggingIdSet = useMemo(
    () => (pointerDrag?.active ? new Set(pointerDrag.ids) : new Set<string>()),
    [pointerDrag]
  );

  if (!open) return null;

  const toggleAllFolders = () => {
    const targetOpen = !anyFolderExpanded;
    setExpanded((prev) => {
      const next = { ...prev };
      for (const n of visibleNodes) if (n.kind === 'folder') next[n.id] = targetOpen;
      return next;
    });
  };

  const revealActiveFile = () => {
    if (!activeFileId) return onStatusToast('No active file open');
    const targetNode = nodesById.get(activeFileId);
    if (!targetNode) return onStatusToast('Active file not found in Explorer');
    const ancestors: string[] = [];
    let cur = targetNode.parentId ?? null;
    while (cur) {
      ancestors.push(cur);
      cur = nodesById.get(cur)?.parentId ?? null;
    }
    if (ancestors.length > 0) {
      setExpanded((prev) => {
        const next = { ...prev };
        for (const id of ancestors) next[id] = true;
        return next;
      });
    }
    setShowFilter(false);
    setTreeFilter('');
    setLastClickedId(activeFileId);
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() =>
        rowElMapRef.current.get(activeFileId)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      )
    );
  };

  const toggleFolder = (id: string) => setExpanded((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));

  const startInlineCreate = (kind: 'file' | 'folder', parentId: string | null) => {
    if (parentId) setExpanded((p) => ({ ...p, [parentId]: true }));
    setRenamingId(null);
    setCreateDraft('');
    setInlineCreate({ kind, parentId });
    setContextMenu(null);
  };

  const commitInlineCreate = () => {
    if (!inlineCreate) return;
    const raw = createDraft.trim().replace(/^\/+|\/+$/g, '');
    if (raw) onCreateNode(inlineCreate.kind, inlineCreate.parentId, raw);
    setInlineCreate(null);
    setCreateDraft('');
  };

  const startInlineRename = (node: WorkspaceNode) => {
    setInlineCreate(null);
    setRenamingId(node.id);
    setRenameDraft(node.name);
    setContextMenu(null);
  };

  const commitInlineRename = () => {
    if (!renamingId) return;
    const trimmed = renameDraft.trim().replace(/[/\\]/g, '');
    const target = nodesById.get(renamingId);
    if (trimmed && target && trimmed !== target.name) onInlineRename(renamingId, trimmed);
    setRenamingId(null);
  };

  const toggleNodeSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setLastClickedId(id);
  };

  const handleRowClick = (e: React.MouseEvent, node: WorkspaceNode) => {
    if (suppressNextClickRef.current || renamingId === node.id) return;
    if (e.shiftKey && lastClickedId) {
      e.preventDefault();
      const idxA = visibleFlatNodes.findIndex((n) => n.id === lastClickedId);
      const idxB = visibleFlatNodes.findIndex((n) => n.id === node.id);
      if (idxA !== -1 && idxB !== -1) {
        const [lo, hi] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
        const rangeIds = visibleFlatNodes.slice(lo, hi + 1).map((n) => n.id);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          rangeIds.forEach((id) => next.add(id));
          return next;
        });
        return;
      }
    }
    if (e.ctrlKey || e.metaKey || selectMode) {
      e.preventDefault();
      toggleNodeSelected(node.id);
      return;
    }
    setLastClickedId(node.id);
    if (selectedIds.size > 0) setSelectedIds(new Set());
    if (node.kind === 'folder') {
      setFocusedFolderId(node.id);
      toggleFolder(node.id);
    } else {
      setFocusedFolderId(node.parentId);
      onSelectFile(node.id);
    }
  };

  const handleBulkDelete = () => {
    const targets = nodes.filter((n) => selectedIds.has(n.id));
    if (targets.length > 0) onRequestDeleteNodes(targets);
  };

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onResizeWidth) return;
    e.preventDefault();
    setResizing(true);
    const startX = e.clientX;
    const startW = width;
    const onMove = (mv: PointerEvent) => {
      if ((mv.buttons & 1) === 0) return onUp();
      onResizeWidth(Math.max(180, Math.min(520, startW + (mv.clientX - startX))));
    };
    const onUp = () => {
      setResizing(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('blur', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', onUp);
  };

  const selectedCount = selectedIds.size;
  const focusedFolderName = focusedFolderId ? nodesById.get(focusedFolderId)?.name : null;

  return (
    <aside
      tabIndex={0}
      onKeyDown={(e) => {
        if (renamingId || inlineCreate) return;
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

        if (view === 'explorer' && visibleFlatNodes.length > 0) {
          const curIdx = visibleFlatNodes.findIndex((n) => n.id === (lastClickedId ?? activeFileId));
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            const nextNode = visibleFlatNodes[Math.min(visibleFlatNodes.length - 1, curIdx + 1)];
            if (nextNode) {
              setLastClickedId(nextNode.id);
              rowElMapRef.current.get(nextNode.id)?.scrollIntoView({ block: 'nearest' });
            }
            return;
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            const prevNode = visibleFlatNodes[Math.max(0, curIdx === -1 ? 0 : curIdx - 1)];
            if (prevNode) {
              setLastClickedId(prevNode.id);
              rowElMapRef.current.get(prevNode.id)?.scrollIntoView({ block: 'nearest' });
            }
            return;
          }
          const curNode = curIdx !== -1 ? visibleFlatNodes[curIdx] : null;
          if (e.key === 'ArrowRight' && curNode?.kind === 'folder') {
            e.preventDefault();
            if (!(expanded[curNode.id] ?? true)) setExpanded((p) => ({ ...p, [curNode.id]: true }));
            else {
              const firstChild = (childrenByParent.get(curNode.id) ?? [])[0];
              if (firstChild) setLastClickedId(firstChild.id);
            }
            return;
          }
          if (e.key === 'ArrowLeft' && curNode) {
            e.preventDefault();
            if (curNode.kind === 'folder' && (expanded[curNode.id] ?? true)) {
              setExpanded((p) => ({ ...p, [curNode.id]: false }));
            } else if (curNode.parentId) {
              setLastClickedId(curNode.parentId);
              rowElMapRef.current.get(curNode.parentId)?.scrollIntoView({ block: 'nearest' });
            }
            return;
          }
          if (e.key === 'Enter' && curNode) {
            e.preventDefault();
            if (curNode.kind === 'folder') {
              setFocusedFolderId(curNode.id);
              toggleFolder(curNode.id);
            } else {
              setFocusedFolderId(curNode.parentId);
              onSelectFile(curNode.id);
            }
            return;
          }
        }

        if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.size > 0) {
          e.preventDefault();
          handleBulkDelete();
        } else if (e.key === 'Escape' && selectedIds.size > 0) {
          setSelectedIds(new Set());
          setSelectMode(false);
        } else if (e.key === 'F2' && lastClickedId) {
          const n = nodesById.get(lastClickedId);
          if (n) {
            e.preventDefault();
            e.stopPropagation();
            startInlineRename(n);
          }
        }
      }}
      className="relative flex h-full shrink-0 flex-col outline-none select-none"
      style={{ width: `${width}px`, backgroundColor: 'transparent', fontFamily: `"${fontFamily}", monospace` }}
    >
      {/* Segmented View Switcher */}
      <div className="flex h-9 shrink-0 items-center px-2">
        <div className="grid w-full grid-cols-5 gap-0.5 rounded-[4px] p-0.5" style={{ backgroundColor: hexWithAlpha(palette.bg, 0.35) }}>
          {(
            [
              { id: 'explorer' as const, label: 'Files', icon: Folder, badge: 0, badgeTone: palette.accent },
              { id: 'search' as const, label: 'Search', icon: Search, badge: 0, badgeTone: palette.accent },
              { id: 'db' as const, label: 'DB', icon: Database, badge: 0, badgeTone: '#6BA8C9' },
              { id: 'git' as const, label: 'Git', icon: GitBranch, badge: gitChangedCount, badgeTone: palette.muted },
              { id: 'tests' as const, label: 'Tests', icon: FlaskConical, badge: testsFailedCount, badgeTone: '#C97B84' },
            ]
          ).map((item) => {
            const active = view === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeView?.(item.id)}
                data-tooltip={item.label}
                className="relative flex h-6 cursor-pointer items-center justify-center gap-1 rounded-[3px] px-1 text-[10.5px] font-medium whitespace-nowrap transition-colors hover:bg-white/[0.04]"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.surface, 0.85) : 'transparent',
                  color: active ? palette.text : hexWithAlpha(palette.muted, 0.72),
                }}
              >
                <Icon className="h-[11.5px] w-[11.5px] shrink-0" style={{ color: active ? palette.text : 'currentColor', opacity: active ? 0.9 : 0.75 }} />
                {width >= 245 && <span className="truncate">{item.label}</span>}
                {item.badge > 0 && (
                  <span className="font-mono text-[9.5px] tabular-nums opacity-85" style={{ color: item.badgeTone }}>
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sub-header */}
      {view === 'explorer' ? (
        <div
          className="relative flex h-7 shrink-0 items-center justify-between gap-2 px-2.5"
          style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.22)}` }}
        >
          <div className="flex min-w-0 items-center gap-1.5">
            {focusedFolderName ? (
              <button
                type="button"
                onClick={() => setFocusedFolderId(null)}
                data-tooltip={`Target folder: /${focusedFolderName} (click to reset)`}
                className="truncate text-[10.5px] font-medium transition-opacity hover:opacity-100"
                style={{ color: palette.accent }}
              >
                /{focusedFolderName}
              </button>
            ) : (
              <span className="truncate text-[10.5px] font-medium tracking-wide" style={{ color: hexWithAlpha(palette.muted, 0.85) }}>
                Workspace
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              data-tooltip={focusedFolderName ? `New file in /${focusedFolderName}` : 'New file'}
              onClick={() => startInlineCreate('file', focusedFolderId)}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-65 transition-all hover:bg-white/5 hover:opacity-100"
              style={{ color: palette.text }}
            >
              <FilePlus2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-tooltip={focusedFolderName ? `New folder in /${focusedFolderName}` : 'New folder'}
              onClick={() => startInlineCreate('folder', focusedFolderId)}
              className="mf-menu-row flex h-[22px] w-[22px] cursor-pointer items-center justify-center rounded-[4px] opacity-65 hover:opacity-100"
              style={{ color: palette.text }}
            >
              <FolderPlus className="h-[13px] w-[13px]" />
            </button>
            <button
              type="button"
              data-tooltip="Filter tree"
              onClick={() => {
                setShowFilter((v) => !v);
                if (showFilter) setTreeFilter('');
              }}
              className="mf-menu-row flex h-[22px] w-[22px] cursor-pointer items-center justify-center rounded-[4px]"
              style={{
                color: showFilter ? palette.accent : hexWithAlpha(palette.muted, 0.78),
                backgroundColor: showFilter ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
              }}
            >
              <Filter className="h-[13px] w-[13px]" />
            </button>
            <button
              ref={moreActionsBtnRef}
              type="button"
              data-tooltip="More tree actions"
              onClick={() => setMoreActionsOpen((v) => !v)}
              className="mf-menu-row flex h-[22px] w-[22px] cursor-pointer items-center justify-center rounded-[4px] opacity-65 hover:opacity-100"
              style={{
                color: palette.text,
                backgroundColor: moreActionsOpen ? hexWithAlpha(palette.text, 0.08) : 'transparent',
              }}
            >
              <MoreHorizontal className="h-[13px] w-[13px]" />
            </button>
          </div>
        </div>
      ) : (
        <div
          className="flex h-7 shrink-0 items-center justify-between px-2.5 text-[10.5px] font-medium tracking-wide"
          style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.22)}`, color: hexWithAlpha(palette.muted, 0.85) }}
        >
          <span className="truncate">
            {view === 'search' ? 'Search & Replace' : view === 'db' ? 'Databases' : view === 'git' ? 'Source Control' : 'Test Runner'}
          </span>
        </div>
      )}

      {view === 'explorer' ? (
        <>
          {showFilter && (
            <div className="px-2 pt-1 pb-1.5">
              <div
                className="flex items-center gap-1.5 rounded-md px-2 py-1"
                style={{ backgroundColor: hexWithAlpha(palette.bg, 0.6), border: `1px solid ${hexWithAlpha(palette.border, 0.4)}` }}
              >
                <Search className="h-3 w-3 shrink-0 opacity-60" style={{ color: palette.muted }} />
                <input
                  autoFocus
                  value={treeFilter}
                  onChange={(e) => setTreeFilter(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setTreeFilter('');
                      setShowFilter(false);
                    }
                  }}
                  placeholder="Filter files..."
                  className="w-full bg-transparent text-[11px] outline-none"
                  style={{ color: palette.text }}
                />
                {treeFilter && (
                  <button type="button" onClick={() => setTreeFilter('')} className="cursor-pointer opacity-60 hover:opacity-100" style={{ color: palette.muted }}>
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          {selectedCount > 0 && (
            <div
              className="flex items-center justify-between gap-1 px-2.5 py-1.5 text-[11px]"
              style={{ backgroundColor: hexWithAlpha(palette.accent, 0.12), borderBottom: `1px solid ${hexWithAlpha(palette.accent, 0.35)}` }}
            >
              <span className="font-semibold tabular-nums" style={{ color: palette.accent }}>
                {selectedCount} selected
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-tooltip="Move selected items to root"
                  onClick={() => {
                    onMoveNodes(Array.from(selectedIds), null);
                    setSelectedIds(new Set());
                  }}
                  className="cursor-pointer rounded p-1 hover:opacity-100"
                  style={{ color: palette.text }}
                >
                  <FolderUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  data-tooltip="Duplicate selected items"
                  onClick={() => {
                    onDuplicateNodes(Array.from(selectedIds));
                    setSelectedIds(new Set());
                  }}
                  className="cursor-pointer rounded p-1 hover:opacity-100"
                  style={{ color: palette.text }}
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  data-tooltip="Delete selected items"
                  data-shortcut="Del"
                  onClick={handleBulkDelete}
                  className="flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-semibold text-white whitespace-nowrap"
                  style={{ backgroundColor: '#E11D48' }}
                >
                  <Trash2 className="h-3 w-3" />
                  Delete
                </button>
                <button
                  type="button"
                  data-tooltip="Clear selection"
                  data-shortcut="Esc"
                  onClick={() => {
                    setSelectedIds(new Set());
                    setSelectMode(false);
                  }}
                  className="cursor-pointer rounded p-0.5 opacity-75 hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Nested Tree + Root Drop Zone */}
          <div
            data-explorer-drop-id="__root__"
            className="group/tree mf-no-scrollbar flex-1 overflow-y-auto px-1 py-1 transition-colors"
            style={{
              backgroundColor: dropTargetId === '__root__' ? hexWithAlpha(palette.accent, 0.06) : 'transparent',
              outline: dropTargetId === '__root__' ? `1px dashed ${hexWithAlpha(palette.accent, 0.55)}` : 'none',
              outlineOffset: '-2px',
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setFocusedFolderId(null);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setContextMenu(null);
              setBodyContextMenu({ x: e.clientX, y: e.clientY });
            }}
          >
            {visibleNodes.length === 0 && !inlineCreate ? (
              <ExplorerEmptyState
                workspaceRootPath={workspaceRootPath}
                palette={palette}
                onChooseProjectFolder={onChooseProjectFolder}
                onStartInlineCreate={startInlineCreate}
                onOpenInitLua={onOpenInitLua}
              />
            ) : isWorkspaceLoading && nodes.length <= 3 ? (
              <div className="space-y-1.5 px-2 py-2" aria-busy="true" aria-label="Loading workspace">
                {[72, 58, 84, 64, 78, 52, 68].map((w, idx) => (
                  <div key={idx} className="flex items-center gap-2 py-0.5">
                    <div className="h-3.5 w-3.5 shrink-0 animate-pulse rounded-[3px]" style={{ backgroundColor: hexWithAlpha(palette.border, 0.35) }} />
                    <div className="h-2.5 animate-pulse rounded-[3px]" style={{ width: `${w}%`, backgroundColor: hexWithAlpha(palette.border, 0.28) }} />
                  </div>
                ))}
              </div>
            ) : (
              <ExplorerTree
                childrenByParent={childrenByParent}
                visibleByFilter={visibleByFilter}
                expanded={expanded}
                activeFileId={activeFileId}
                focusedFolderId={focusedFolderId}
                selectedIds={selectedIds}
                showCheckboxes={selectMode || selectedIds.size > 0}
                lastClickedId={lastClickedId}
                renamingId={renamingId}
                renameDraft={renameDraft}
                setRenameDraft={setRenameDraft}
                commitInlineRename={commitInlineRename}
                cancelInlineRename={() => setRenamingId(null)}
                renameInputRef={renameInputRef}
                inlineCreate={inlineCreate}
                createDraft={createDraft}
                setCreateDraft={setCreateDraft}
                commitInlineCreate={commitInlineCreate}
                cancelInlineCreate={() => {
                  setInlineCreate(null);
                  setCreateDraft('');
                }}
                createInputRef={createInputRef}
                dropTargetId={dropTargetId}
                draggingIds={draggingIdSet}
                nodePathMap={nodePathMap}
                excludedIdSet={excludedIdSet}
                iconTheme={iconTheme}
                palette={palette}
                effectiveSidebarFontSize={effectiveSidebarFontSize}
                sidebarLineHeight={sidebarLineHeight}
                sidebarIconSize={sidebarIconSize}
                sidebarChevronSize={sidebarChevronSize}
                rowElMapRef={rowElMapRef}
                onRowClick={handleRowClick}
                onRowPointerDown={handleRowPointerDown}
                onRowContextMenu={(e, node) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setBodyContextMenu(null);
                  setContextMenu({ node, x: e.clientX, y: e.clientY });
                }}
                onToggleSelected={toggleNodeSelected}
                onStartInlineCreate={startInlineCreate}
                onStartInlineRename={startInlineRename}
                onRequestDeleteNode={(node) => onRequestDeleteNodes([node])}
              />
            )}

            {pointerDrag?.active && (
              <div
                data-explorer-drop-id="__root__"
                className="mt-3 rounded-md border border-dashed px-2.5 py-2 text-center text-[10.5px]"
                style={{
                  borderColor: dropTargetId === '__root__' ? palette.accent : hexWithAlpha(palette.border, 0.7),
                  color: dropTargetId === '__root__' ? palette.accent : palette.muted,
                }}
              >
                Drop here to move {pointerDrag.ids.length > 1 ? `${pointerDrag.ids.length} items` : 'item'} to root
              </div>
            )}
          </div>

          {/* Quiet Explorer Metadata Strip */}
          <div
            className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[10.5px] tabular-nums"
            style={{ color: hexWithAlpha(palette.muted, 0.72), borderTop: `1px solid ${hexWithAlpha(palette.border, 0.22)}` }}
          >
            <button
              type="button"
              onClick={onChooseProjectFolder}
              data-tooltip={workspaceRootPath || 'Not saved to disk yet'}
              data-tooltip-sub="Click to choose or change project folder"
              className="flex min-w-0 cursor-pointer items-center gap-1.5 truncate text-left transition-opacity hover:opacity-100"
              style={{ color: workspaceRootPath ? palette.text : palette.muted }}
            >
              <HardDrive className="h-3 w-3 shrink-0" style={{ color: workspaceRootPath ? palette.accent : palette.muted }} />
              <span className="truncate">
                {workspaceRootPath ? workspaceRootPath.split(/[\\/]/).filter(Boolean).pop() : `${visibleFiles.length} files`}
              </span>
            </button>
            <div className="flex shrink-0 items-center gap-2">
              {workspaceRootPath && onRefreshFromDisk && (
                <button type="button" onClick={onRefreshFromDisk} data-tooltip="Refresh files from disk" className="cursor-pointer opacity-65 transition-opacity hover:opacity-100" style={{ color: palette.muted }}>
                  <RefreshCw className="h-3 w-3" />
                </button>
              )}
              {hiddenCount > 0 && onOpenExcludeSettings && (
                <button
                  type="button"
                  onClick={onOpenExcludeSettings}
                  data-tooltip={`${hiddenCount} item${hiddenCount === 1 ? '' : 's'} hidden by exclusion rules`}
                  data-tooltip-sub={`Excluded: ${excludedSummary.hiddenPaths.slice(0, 4).join(', ')}`}
                  className="flex cursor-pointer items-center gap-1 opacity-75 transition-opacity hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <EyeOff className="h-3 w-3" />
                  <span>{hiddenCount}</span>
                </button>
              )}
              <button type="button" onClick={onOpenInitLua} data-tooltip="Open .mindforge/init.lua" className="cursor-pointer opacity-60 transition-opacity hover:opacity-100" style={{ color: palette.muted }}>
                <FileCode2 className="h-3 w-3" />
              </button>
            </div>
          </div>

          <ExplorerMenus
            palette={palette}
            nodes={nodes}
            nodePathMap={nodePathMap}
            excludePatterns={excludePatterns}
            activeFileId={activeFileId}
            selectedIds={selectedIds}
            anyFolderExpanded={anyFolderExpanded}
            sortOrder={sortOrder}
            setSortOrder={setSortOrder}
            moreActionsOpen={moreActionsOpen}
            setMoreActionsOpen={setMoreActionsOpen}
            moreActionsBtnRef={moreActionsBtnRef}
            bodyContextMenu={bodyContextMenu}
            setBodyContextMenu={setBodyContextMenu}
            contextMenu={contextMenu}
            setContextMenu={setContextMenu}
            workspaceRootPath={workspaceRootPath}
            onChooseProjectFolder={onChooseProjectFolder}
            onRefreshFromDisk={onRefreshFromDisk}
            onOpenTerminal={onOpenTerminal}
            onRevealActiveFile={revealActiveFile}
            onToggleAllFolders={toggleAllFolders}
            onStartInlineCreate={startInlineCreate}
            onStartInlineRename={startInlineRename}
            onDuplicateNodes={onDuplicateNodes}
            onMoveNodes={onMoveNodes}
            onToggleExcludePath={onToggleExcludePath}
            onRequestDeleteNodes={onRequestDeleteNodes}
            onStatusToast={onStatusToast}
          />
        </>
      ) : view === 'git' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{gitPanelNode}</div>
      ) : view === 'db' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{dbPanelNode}</div>
      ) : view === 'tests' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{testsPanelNode}</div>
      ) : (
        <ExplorerSearchPane
          visibleFiles={visibleFiles}
          excludePatterns={excludePatterns}
          iconTheme={iconTheme}
          palette={palette}
          onSelectFile={onSelectFile}
          onReplaceInFiles={onReplaceInFiles}
          onOpenExcludeSettings={onOpenExcludeSettings}
        />
      )}

      {/* Floating Ghost Pill during Pointer Drag */}
      {pointerDrag?.active && (
        <div
          className="pointer-events-none fixed z-[1000] flex items-center gap-1.5 rounded-[6px] px-2.5 py-1 text-[11px] font-medium shadow-lg"
          style={{
            left: `${pointerDrag.x + 12}px`,
            top: `${pointerDrag.y + 10}px`,
            backgroundColor: palette.sidebarBg,
            color: palette.text,
            border: `1px solid ${hexWithAlpha(palette.accent, 0.55)}`,
          }}
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
          <span className="max-w-[180px] truncate">{pointerDrag.label}</span>
        </div>
      )}

      {/* Quiet hairline right-edge splitter */}
      {onResizeWidth && (
        <div
          onPointerDown={startResize}
          onDoubleClick={() => onResizeWidth(228)}
          data-tooltip="Drag to resize sidebar (double-click to reset)"
          data-tooltip-pos="right"
          className="group absolute top-0 -right-1 bottom-0 z-20 flex w-2 cursor-col-resize items-center justify-center select-none"
        >
          <span
            className="h-full w-px transition-colors duration-150 group-hover:opacity-100"
            style={{ backgroundColor: resizing ? palette.accent : hexWithAlpha(palette.border, 0.45), opacity: resizing ? 1 : 0 }}
          />
        </div>
      )}
    </aside>
  );
});

ExplorerSidebar.displayName = 'ExplorerSidebar';
