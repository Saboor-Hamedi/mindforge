/**
 * @file src/components/ExplorerSidebar.tsx
 * @description Main Explorer sidebar component for MindForge IDE.
 * Orchestrates view switching (Files / Search / DB / Git / Tests), keyboard navigation,
 * Tauri-safe pointer drag-and-drop, and composes memoized explorer sub-modules.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FolderOpen, Search, X } from 'lucide-react';
import { getAppConfig, setAppConfig } from '../utils/appConfigStore';
import { WorkspaceNode } from '../types';
import { hexWithAlpha } from '../data/themes';
import { filterVisibleFiles, filterWorkspaceUserFiles } from '../utils/excludeFilter';
import { MINDFORGE_DRAG_MIME } from '../utils/dragBus';
import { getWorkspaceFolderName } from '../utils/workspacePath';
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
import { buildGitignoredIdSet } from '../features/explorer/explorerPolish';
import {
  ExplorerMetadataFooter,
  ExplorerSelectionBar,
  ExplorerSubHeader,
  ExplorerViewSwitcher,
} from '../features/explorer/ExplorerChrome';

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
  gitStatusByPath,
  dbPanelNode,
  testsPanelNode,
  testsFailedCount = 0,
  onOpenInitLua,
  onOpenExcludeSettings,
  onToggleExcludePath,
  workspaceRootPath,
  recentProjects,
  onOpenRecentProject,
  onSeeMoreRecent,
  onChooseProjectFolder,
  onRefreshFromDisk,
  onOpenTerminal,
  isWorkspaceLoading = false,
  loadingProjectPath = null,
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
    useExplorerPointerDrag({ nodes, expanded, setExpanded, selectedIds, renamingId, onMoveNodes });

  // Reset transient Explorer state whenever the active workspace root changes
  const prevRootRef = useRef<string | null | undefined>(workspaceRootPath);
  useEffect(() => {
    if (prevRootRef.current === workspaceRootPath) return;
    prevRootRef.current = workspaceRootPath;
    setFocusedFolderId(null);
    setTreeFilter('');
    setShowFilter(false);
    setSelectMode(false);
    setSelectedIds(new Set());
    setLastClickedId(null);
    setInlineCreate(null);
    setCreateDraft('');
    setRenamingId(null);
    setRenameDraft('');
    setContextMenu(null);
    setBodyContextMenu(null);
    setMoreActionsOpen(false);
  }, [workspaceRootPath]);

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
    const close = (e: Event) => {
      const target = e.target;
      if (target instanceof Element && (target.closest('[data-mf-dropdown="true"]') || target.closest('[data-mf-submenu="true"]'))) {
        return;
      }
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
  const effectiveDimmedIdSet = useMemo(() => {
    const gitignored = buildGitignoredIdSet(nodes, files, nodePathMap);
    if (gitignored.size === 0) return excludedIdSet;
    const merged = new Set(excludedIdSet);
    for (const id of gitignored) merged.add(id);
    return merged;
  }, [nodes, files, nodePathMap, excludedIdSet]);
  const gitDirtyFolders = useMemo(() => {
    const folders = new Set<string>();
    if (!gitStatusByPath) return folders;
    for (const rawPath of Object.keys(gitStatusByPath)) {
      const clean = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
      let slash = clean.lastIndexOf('/');
      while (slash > 0) {
        const dir = clean.slice(0, slash);
        folders.add(dir);
        slash = dir.lastIndexOf('/');
      }
    }
    return folders;
  }, [gitStatusByPath]);
  const effectiveSidebarFontSize = Math.max(10, Math.min(20, Math.round(fontSize)));
  const sidebarLineHeight = Math.round(effectiveSidebarFontSize * 1.55);
  const sidebarIconSize = Math.max(13, Math.min(20, Math.round(effectiveSidebarFontSize * 1.2)));
  const sidebarChevronSize = Math.max(10, Math.min(15, Math.round(effectiveSidebarFontSize * 0.85)));

  const userFiles = useMemo(() => filterWorkspaceUserFiles(files), [files]);
  const visibleFiles = useMemo(() => filterVisibleFiles(userFiles, excludePatterns), [userFiles, excludePatterns]);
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
  const draggingIdSet = useMemo(() => (pointerDrag?.active ? new Set(pointerDrag.ids) : new Set<string>()), [pointerDrag]);

  const startInlineCreate = useCallback((kind: 'file' | 'folder', parentId: string | null) => {
    if (parentId) setExpanded((p) => ({ ...p, [parentId]: true }));
    setRenamingId(null);
    setCreateDraft('');
    setInlineCreate({ kind, parentId });
    setContextMenu(null);
  }, []);

  const toggleAllFolders = useCallback(() => {
    const targetOpen = !anyFolderExpanded;
    setExpanded((prev) => {
      const next = { ...prev };
      for (const n of visibleNodes) if (n.kind === 'folder') next[n.id] = targetOpen;
      return next;
    });
  }, [anyFolderExpanded, visibleNodes]);

  const handleBulkDelete = useCallback(() => {
    const targets = nodes.filter((n) => selectedIds.has(n.id));
    if (targets.length > 0) onRequestDeleteNodes(targets);
  }, [nodes, selectedIds, onRequestDeleteNodes]);

  const handleExplorerPaste = useCallback(
    (e: React.ClipboardEvent<HTMLElement>) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (view !== 'explorer') return;

      const items = Array.from(e.clipboardData?.items ?? []);
      const files = Array.from(e.clipboardData?.files ?? []);
      const imageItems = items.filter((it) => it.kind === 'file' && it.type.startsWith('image/'));
      if (imageItems.length === 0 && files.length === 0) return;

      e.preventDefault();
      e.stopPropagation();

      const targetParentId = focusedFolderId ?? null;
      const existingNames = new Set(
        nodes
          .filter((n) => n.parentId === targetParentId)
          .map((n) => n.name.toLowerCase())
      );

      const allocateUniqueName = (desired: string): string => {
        const clean = desired.trim().replace(/[\\/]/g, '_') || 'pasted-file';
        if (!existingNames.has(clean.toLowerCase())) {
          existingNames.add(clean.toLowerCase());
          return clean;
        }
        const dot = clean.lastIndexOf('.');
        const base = dot > 0 ? clean.slice(0, dot) : clean;
        const ext = dot > 0 ? clean.slice(dot) : '';
        let n = 1;
        while (existingNames.has(`${base}-${n}${ext}`.toLowerCase())) {
          n++;
        }
        const next = `${base}-${n}${ext}`;
        existingNames.add(next.toLowerCase());
        return next;
      };

      const readFileAsDataUrl = (blob: Blob): Promise<string> =>
        new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => reject(reader.error ?? new Error('Failed to read image'));
          reader.readAsDataURL(blob);
        });

      const toProcess: File[] =
        files.length > 0
          ? files
          : imageItems
              .map((it) => it.getAsFile())
              .filter((f): f is File => f !== null);

      if (toProcess.length === 0) return;

      void (async () => {
        let count = 0;
        let lastName = '';
        for (const file of toProcess) {
          const isRasterImgExt = /\.(png|jpe?g|gif|webp|bmp|ico|icns|avif)$/i.test(file.name || '');
          const isImg =
            (file.type.startsWith('image/') && !file.type.includes('svg')) || isRasterImgExt;
          const extFromType = file.type.split('/')[1]?.replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '') || 'png';
          const rawName =
            file.name && file.name !== 'image.png'
              ? file.name
              : isImg
                ? `pasted-image.${extFromType}`
                : 'pasted-file.txt';
          const uniqueName = allocateUniqueName(rawName);
          try {
            const content = isImg ? await readFileAsDataUrl(file) : await file.text();
            onCreateNode('file', targetParentId, uniqueName, content);
            count++;
            lastName = uniqueName;
          } catch {
            // Skip unreadable item
          }
        }
        if (count > 0) {
          if (targetParentId) {
            setExpanded((prev) => ({ ...prev, [targetParentId]: true }));
          }
          onStatusToast?.(count === 1 ? `Pasted ${lastName}` : `Pasted ${count} files`);
        }
      })();
    },
    [view, focusedFolderId, nodes, onCreateNode, onStatusToast]
  );

  if (!open) return null;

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

  const focusedFolderName = focusedFolderId ? nodesById.get(focusedFolderId)?.name ?? null : null;

  return (
    <aside
      tabIndex={0}
      onPaste={handleExplorerPaste}
      onKeyDown={(e) => {
        if (renamingId || inlineCreate) return;
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
        if (view === 'explorer' && visibleFlatNodes.length > 0) {
          const curIdx = visibleFlatNodes.findIndex((n) => n.id === (lastClickedId ?? activeFileId));
          const curNode = curIdx !== -1 ? visibleFlatNodes[curIdx] : null;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const nextIdx = e.key === 'ArrowDown' ? Math.min(visibleFlatNodes.length - 1, curIdx + 1) : Math.max(0, curIdx === -1 ? 0 : curIdx - 1);
            const nextNode = visibleFlatNodes[nextIdx];
            if (nextNode) {
              setLastClickedId(nextNode.id);
              rowElMapRef.current.get(nextNode.id)?.scrollIntoView({ block: 'nearest' });
            }
            return;
          }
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
            if (curNode.kind === 'folder' && (expanded[curNode.id] ?? true)) setExpanded((p) => ({ ...p, [curNode.id]: false }));
            else if (curNode.parentId) {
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
      style={{
        width: `${width}px`,
        backgroundColor: 'transparent',
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      <ExplorerViewSwitcher
        view={view}
        width={width}
        gitChangedCount={gitChangedCount}
        testsFailedCount={testsFailedCount}
        palette={palette}
        onChangeView={onChangeView}
      />

      <ExplorerSubHeader
        view={view}
        focusedFolderName={focusedFolderName}
        workspaceLabel={
          isWorkspaceLoading
            ? loadingProjectPath
              ? getWorkspaceFolderName(loadingProjectPath)
              : workspaceRootPath
                ? getWorkspaceFolderName(workspaceRootPath)
                : null
            : workspaceRootPath
              ? getWorkspaceFolderName(workspaceRootPath)
              : null
        }
        isWorkspaceLoading={isWorkspaceLoading}
        showFilter={showFilter}
        moreActionsOpen={moreActionsOpen}
        moreActionsBtnRef={moreActionsBtnRef}
        palette={palette}
        onResetFocusedFolder={() => setFocusedFolderId(null)}
        onNewFile={() => startInlineCreate('file', focusedFolderId)}
        onNewFolder={() => startInlineCreate('folder', focusedFolderId)}
        onToggleFilter={() => {
          setShowFilter((v) => !v);
          if (showFilter) setTreeFilter('');
        }}
        onToggleMoreActions={() => setMoreActionsOpen((v) => !v)}
      />

      {view === 'explorer' ? (
        <>
          {showFilter && (
            <div className="px-2 pt-1 pb-1.5">
              <div className="flex items-center gap-1.5 rounded-md px-2 py-1" style={{ backgroundColor: hexWithAlpha(palette.bg, 0.6), border: `1px solid ${hexWithAlpha(palette.border, 0.4)}` }}>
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

          <ExplorerSelectionBar
            selectedCount={selectedIds.size}
            palette={palette}
            onMoveToRoot={() => {
              onMoveNodes(Array.from(selectedIds), null);
              setSelectedIds(new Set());
            }}
            onDuplicate={() => {
              onDuplicateNodes(Array.from(selectedIds));
              setSelectedIds(new Set());
            }}
            onBulkDelete={handleBulkDelete}
            onClear={() => {
              setSelectedIds(new Set());
              setSelectMode(false);
            }}
          />

          <div
            data-explorer-drop-id="__root__"
            className="group/tree mf-no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-1 pt-1 pb-2 transition-colors"
            style={{
              backgroundColor:
                dropTargetId === '__root__' ? hexWithAlpha(palette.accent, 0.06) : 'transparent',
              outline:
                dropTargetId === '__root__' ? `1px dashed ${hexWithAlpha(palette.accent, 0.55)}` : 'none',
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
            {isWorkspaceLoading ? (
              <div className="space-y-0.5 px-2.5 py-2" aria-busy="true" aria-label="Loading workspace">
                {[
                  { d: 0, w: 42, isDir: true },
                  { d: 1, w: 64, isDir: false },
                  { d: 1, w: 52, isDir: false },
                  { d: 1, w: 38, isDir: true },
                  { d: 2, w: 68, isDir: false },
                  { d: 2, w: 48, isDir: false },
                  { d: 0, w: 36, isDir: true },
                  { d: 1, w: 58, isDir: false },
                  { d: 1, w: 44, isDir: false },
                  { d: 0, w: 50, isDir: false },
                  { d: 0, w: 34, isDir: false },
                ].map((row, idx) => (
                  <div
                    key={idx}
                    className="flex h-[22px] items-center gap-1.5"
                    style={{ paddingLeft: `${row.d * 12}px` }}
                  >
                    <span
                      className="mf-skeleton h-[11px] w-[11px] shrink-0 rounded-[2px]"
                      style={{
                        animationDelay: `${idx * 70}ms`,
                        opacity: row.isDir ? 0.75 : 0.45,
                      }}
                    />
                    <span
                      className="mf-skeleton h-[8px] rounded-full"
                      style={{
                        width: `${row.w}%`,
                        animationDelay: `${idx * 70}ms`,
                        opacity: row.isDir ? 0.85 : 0.55,
                      }}
                    />
                  </div>
                ))}
              </div>
            ) : visibleNodes.length === 0 && !inlineCreate ? (
              <ExplorerEmptyState
                workspaceRootPath={workspaceRootPath}
                palette={palette}
                onChooseProjectFolder={onChooseProjectFolder}
              />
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
                excludedIdSet={effectiveDimmedIdSet}
                gitStatusByPath={gitStatusByPath}
                gitDirtyFolders={gitDirtyFolders}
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
                style={{ borderColor: dropTargetId === '__root__' ? palette.accent : hexWithAlpha(palette.border, 0.7), color: dropTargetId === '__root__' ? palette.accent : palette.muted }}
              >
                Drop here to move {pointerDrag.ids.length > 1 ? `${pointerDrag.ids.length} items` : 'item'} to root
              </div>
            )}

            {/* Invisible empty root drop/context area at bottom of tree */}
            <div
              data-explorer-drop-id="__root__"
              onClick={() => setFocusedFolderId(null)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setContextMenu(null);
                setBodyContextMenu({ x: e.clientX, y: e.clientY });
              }}
              className="mt-auto min-h-[32px] shrink-0"
              aria-hidden="true"
            />
          </div>

          <ExplorerMetadataFooter
            workspaceRootPath={workspaceRootPath ?? undefined}
            visibleFileCount={visibleFiles.length}
            hiddenCount={hiddenCount}
            hiddenPathsSample={excludedSummary.hiddenPaths}
            palette={palette}
            onChooseProjectFolder={onChooseProjectFolder}
            onRefreshFromDisk={onRefreshFromDisk}
            onOpenExcludeSettings={onOpenExcludeSettings}
            onOpenInitLua={onOpenInitLua}
          />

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
            recentProjects={recentProjects}
            onOpenRecentProject={onOpenRecentProject}
            onSeeMoreRecent={onSeeMoreRecent}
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

      {pointerDrag?.active && (
        <div
          className="pointer-events-none fixed z-[1000] flex items-center gap-1.5 rounded-[6px] px-2.5 py-1 text-[11px] font-medium shadow-lg"
          style={{ left: `${pointerDrag.x + 12}px`, top: `${pointerDrag.y + 10}px`, backgroundColor: palette.sidebarBg, color: palette.text, border: `1px solid ${hexWithAlpha(palette.accent, 0.55)}` }}
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
          <span className="max-w-[180px] truncate">{pointerDrag.label}</span>
        </div>
      )}

      {onResizeWidth && (
        <div
          role="separator"
          aria-orientation="vertical"
          onPointerDown={startResize}
          onDoubleClick={() => onResizeWidth(228)}
          data-tooltip="Drag to resize sidebar (double-click to reset)"
          data-tooltip-pos="right"
          className="group absolute top-0 -right-1.5 bottom-0 z-20 flex w-3 cursor-col-resize items-center justify-center select-none"
        >
          <span
            className="pointer-events-none absolute top-0 bottom-0 w-px transition-opacity duration-150 group-hover:opacity-100"
            style={{
              backgroundColor: resizing ? palette.accent : hexWithAlpha(palette.border, 0.55),
              opacity: resizing ? 1 : 0,
            }}
          />
          <span
            className="relative h-9 w-[3px] rounded-full transition-all duration-150 group-hover:h-14"
            style={{
              backgroundColor: resizing
                ? palette.accent
                : hexWithAlpha(palette.muted, palette.isLight ? 0.55 : 0.45),
            }}
          />
        </div>
      )}
    </aside>
  );
});

ExplorerSidebar.displayName = 'ExplorerSidebar';
