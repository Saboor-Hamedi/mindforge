import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getAppConfig, setAppConfig } from '../utils/appConfigStore';
import {
  AppWindow,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Database,
  Edit3,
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
  LocateFixed,
  Lock,
  MoreHorizontal,
  RefreshCw,
  Replace,
  ReplaceAll,
  Search,
  Settings,
  Square,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { FileWithPath, SidebarView, ThemePalette, WorkspaceNode } from '../types';
import { createNewWindowUrl } from '../utils/storage';
import { openNewIdeWindow } from '../utils/tauriBridge';
import { hexWithAlpha } from '../data/themes';
import {
  buildNodePath,
  canMoveNodes,
  getLanguageBadge,
  inferLanguageFromName,
} from '../utils/workspace';
import {
  countExcludedNodes,
  filterVisibleFiles,
  filterVisibleNodes,
  filterWorkspaceUserFiles,
  filterWorkspaceUserNodes,
} from '../utils/excludeFilter';

import { MINDFORGE_DRAG_MIME, setActiveMindforgeDrag } from '../utils/dragBus';
import {
  FileIconThemeId,
  getActiveIconTheme,
} from '../features/explorer/iconThemeStore';
import { FileTypeIcon, FolderTypeIcon } from '../features/explorer/FileTypeIcon';
export { MINDFORGE_DRAG_MIME };

interface ExplorerSidebarProps {
  open: boolean;
  width: number;
  view: SidebarView;
  nodes: WorkspaceNode[];
  files: FileWithPath[];
  excludePatterns?: string[];
  activeFileId: string | null;
  palette: ThemePalette;
  fontFamily: string;
  onResizeWidth?: (nextWidth: number) => void;
  onChangeView?: (view: SidebarView) => void;
  onSelectFile: (fileId: string, jumpOffset?: number) => void;
  onCreateNode: (kind: 'file' | 'folder', parentId: string | null, name: string) => void;
  onInlineRename: (nodeId: string, newName: string) => void;
  onRequestDeleteNodes: (nodesToDelete: WorkspaceNode[]) => void;
  onMoveNodes: (dragIds: string[], targetParentId: string | null) => void;
  onDuplicateNodes: (nodeIds: string[]) => void;
  onReplaceInFiles?: (updates: Array<{ fileId: string; nextContent: string; count: number }>) => void;
  gitPanelNode?: React.ReactNode;
  gitChangedCount?: number;
  dbPanelNode?: React.ReactNode;
  testsPanelNode?: React.ReactNode;
  testsFailedCount?: number;
  onOpenInitLua: () => void;
  onOpenExcludeSettings?: () => void;
  workspaceRootPath?: string | null;
  onChooseProjectFolder?: () => void;
  onRefreshFromDisk?: () => void;
  onOpenTerminal?: () => void;
  onStatusToast: (msg: string) => void;
}

interface ContextMenuState {
  node: WorkspaceNode;
  x: number;
  y: number;
}

interface InlineCreateState {
  kind: 'file' | 'folder';
  parentId: string | null;
}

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
  workspaceRootPath,
  onChooseProjectFolder,
  onRefreshFromDisk,
  onOpenTerminal,
  onStatusToast,
}) => {
  const EXPANDED_STORAGE_KEY = 'mf_explorer_expanded_v1';
  const SORT_STORAGE_KEY = 'mf_explorer_sort_v1';
  type ExplorerSortOrder = 'default' | 'mixed' | 'files-first' | 'type' | 'name-desc';
  const [sortOrder, setSortOrder] = useState<ExplorerSortOrder>(() => {
    const saved = getAppConfig<string>(SORT_STORAGE_KEY, 'default');
    if (
      saved === 'default' ||
      saved === 'mixed' ||
      saved === 'files-first' ||
      saved === 'type' ||
      saved === 'name-desc'
    ) {
      return saved;
    }
    return 'default';
  });
  useEffect(() => {
    setAppConfig(SORT_STORAGE_KEY, sortOrder);
  }, [sortOrder]);
  const [iconTheme, setIconTheme] = useState<FileIconThemeId>(() => getActiveIconTheme());
  useEffect(() => {
    const onIconTheme = (ev: Event) => {
      const next = (ev as CustomEvent<FileIconThemeId>).detail;
      if (next) setIconTheme(next);
      else setIconTheme(getActiveIconTheme());
    };
    window.addEventListener('mindforge:icon-theme-changed', onIconTheme);
    return () => window.removeEventListener('mindforge:icon-theme-changed', onIconTheme);
  }, []);
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    const raw = getAppConfig<unknown>(EXPANDED_STORAGE_KEY, {});
    const saved: Record<string, boolean> =
      raw && typeof raw === 'object' ? (raw as Record<string, boolean>) : {};
    const initial: Record<string, boolean> = { ...saved };
    for (const n of nodes) {
      if (n.kind === 'folder' && initial[n.id] === undefined) initial[n.id] = true;
    }
    return initial;
  });

  // Persist every folder expand/collapse state across restarts in AppData app_config.json
  useEffect(() => {
    setAppConfig(EXPANDED_STORAGE_KEY, expanded);
  }, [expanded]);
  const [focusedFolderId, setFocusedFolderId] = useState<string | null>(null);
  const [treeFilter, setTreeFilter] = useState('');
  const [showFilter, setShowFilter] = useState(false);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const [searchInclude, setSearchInclude] = useState('');
  const [showSearchFilter, setShowSearchFilter] = useState(false);
  const [searchCase, setSearchCase] = useState(false);
  const [searchWholeWord, setSearchWholeWord] = useState(false);
  const [searchRegex, setSearchRegex] = useState(false);
  const [collapsedSearchFiles, setCollapsedSearchFiles] = useState<Record<string, boolean>>({});
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lastClickedId, setLastClickedId] = useState<string | null>(null);

  // Inline create & rename states
  const [inlineCreate, setInlineCreate] = useState<InlineCreateState | null>(null);
  const [createDraft, setCreateDraft] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Synchronous ref + state for rock-solid drag-and-drop
  const dragIdsRef = useRef<string[]>([]);
  const [activeDragCount, setActiveDragCount] = useState(0);
  const [dropTargetId, setDropTargetId] = useState<string | '__root__' | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [bodyContextMenu, setBodyContextMenu] = useState<{ x: number; y: number } | null>(null);

  const hoverExpandTimer = useRef<number | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const createInputRef = useRef<HTMLInputElement | null>(null);
  const rowElMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const [resizing, setResizing] = useState(false);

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

  // External reveal requests (e.g. clicking a file or folder node in Knowledge Graph)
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
    if (focusedFolderId && !idSet.has(focusedFolderId)) {
      setFocusedFolderId(null);
    }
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
    if (renamingId) {
      requestAnimationFrame(() => {
        const el = renameInputRef.current;
        if (!el) return;
        el.focus();
        const dot = el.value.lastIndexOf('.');
        if (dot > 0) el.setSelectionRange(0, dot);
        else el.select();
      });
    }
  }, [renamingId]);

  useEffect(() => {
    if (inlineCreate) {
      const focusInput = () => createInputRef.current?.focus();
      requestAnimationFrame(focusInput);
      const timer = window.setTimeout(focusInput, 40);
      return () => window.clearTimeout(timer);
    }
  }, [inlineCreate]);

  // Listen for global Ctrl+N (New File) and Ctrl+Shift+N (New Folder) to create inline in selected folder or root
  useEffect(() => {
    const onGlobalInlineCreate = (ev: Event) => {
      const detail = (ev as CustomEvent<{ kind?: 'file' | 'folder'; parentId?: string | null }>).detail;
      const kind = detail?.kind === 'folder' ? 'folder' : 'file';
      const targetParent = detail?.parentId !== undefined ? detail.parentId : focusedFolderId;
      if (targetParent) {
        setExpanded((p) => ({ ...p, [targetParent]: true }));
      }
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

  const userNodes = useMemo(() => filterWorkspaceUserNodes(nodes), [nodes]);
  const userFiles = useMemo(() => filterWorkspaceUserFiles(files), [files]);

  const visibleNodes = useMemo(
    () => filterVisibleNodes(userNodes, excludePatterns),
    [userNodes, excludePatterns]
  );
  const visibleFiles = useMemo(
    () => filterVisibleFiles(userFiles, excludePatterns),
    [userFiles, excludePatterns]
  );
  const excludedSummary = useMemo(
    () => countExcludedNodes(nodes, excludePatterns),
    [nodes, excludePatterns]
  );
  const hiddenCount = excludedSummary.hiddenFiles + excludedSummary.hiddenFolders;

  const nodesById = useMemo(() => new Map(visibleNodes.map((n) => [n.id, n])), [visibleNodes]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, WorkspaceNode[]>();
    for (const n of visibleNodes) {
      const validParent = n.parentId && nodesById.has(n.parentId) ? n.parentId : null;
      const list = map.get(validParent) ?? [];
      list.push(n);
      map.set(validParent, list);
    }
    const compareNames = (aName: string, bName: string) => {
      const aDot = aName.startsWith('.');
      const bDot = bName.startsWith('.');
      if (aDot !== bDot) return aDot ? -1 : 1;
      const cmp = aName.toLowerCase().localeCompare(bName.toLowerCase(), 'en', {
        numeric: true,
        sensitivity: 'base',
      });
      if (cmp !== 0) return cmp;
      return aName < bName ? -1 : aName > bName ? 1 : 0;
    };
    const getExt = (name: string) => {
      const idx = name.lastIndexOf('.');
      return idx > 0 ? name.slice(idx + 1).toLowerCase() : '';
    };
    for (const [, list] of map) {
      list.sort((a, b) => {
        if (sortOrder === 'mixed') {
          return compareNames(a.name, b.name);
        }
        if (sortOrder === 'files-first') {
          if (a.kind !== b.kind) return a.kind === 'file' ? -1 : 1;
          return compareNames(a.name, b.name);
        }
        if (sortOrder === 'type') {
          if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
          if (a.kind === 'file' && b.kind === 'file') {
            const extCmp = getExt(a.name).localeCompare(getExt(b.name), 'en');
            if (extCmp !== 0) return extCmp;
          }
          return compareNames(a.name, b.name);
        }
        if (sortOrder === 'name-desc') {
          if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
          return compareNames(b.name, a.name);
        }
        // Default VS Code order: folders first, dotfiles first, natural case-insensitive
        if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
        return compareNames(a.name, b.name);
      });
    }
    return map;
  }, [visibleNodes, nodesById, sortOrder]);

  // Filter visibility set (includes ancestors of matching items)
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

  const countDirectChildren = (folderId: string): number =>
    (childrenByParent.get(folderId) ?? []).length;

  // Flat ordered visible rows for Shift+Click range selection
  const visibleFlatNodes = useMemo(() => {
    const flat: WorkspaceNode[] = [];
    const walk = (parentId: string | null) => {
      const list = childrenByParent.get(parentId) ?? [];
      for (const n of list) {
        if (visibleByFilter && !visibleByFilter.has(n.id)) continue;
        flat.push(n);
        const isOpen = visibleByFilter ? true : (expanded[n.id] ?? true);
        if (n.kind === 'folder' && isOpen) walk(n.id);
      }
    };
    walk(null);
    return flat;
  }, [childrenByParent, expanded, visibleByFilter]);

  // Global cross-file search hits (strictly respects excludePatterns, Case + Whole Word + Regex + Include glob filter)
  const searchData = useMemo(() => {
    const raw = searchQuery.trim();
    if (!raw) {
      return {
        hits: [] as Array<{
          file: FileWithPath;
          lineNumber: number;
          text: string;
          offset: number;
          matchStart: number;
          matchEnd: number;
        }>,
        invalidRegex: false,
        compiledRegex: null as RegExp | null,
      };
    }

    const escapeRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const patternBody = searchRegex ? raw : escapeRx(raw);
    const wrapped = searchWholeWord ? `\\b(?:${patternBody})\\b` : patternBody;
    let rx: RegExp;
    try {
      rx = new RegExp(wrapped, searchCase ? 'g' : 'gi');
    } catch {
      return { hits: [], invalidRegex: true, compiledRegex: null };
    }

    // Optional file path include filter (comma-separated, e.g. "*.py, src/")
    const includeTokens = searchInclude
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    const matchesInclude = (filePath: string) => {
      if (includeTokens.length === 0) return true;
      const lp = filePath.toLowerCase();
      return includeTokens.some((tok) => {
        if (tok.startsWith('*.')) return lp.endsWith(tok.slice(1));
        return lp.includes(tok);
      });
    };

    const results: Array<{
      file: FileWithPath;
      lineNumber: number;
      text: string;
      offset: number;
      matchStart: number;
      matchEnd: number;
    }> = [];

    for (const file of visibleFiles) {
      if (!matchesInclude(file.path)) continue;
      const lines = file.content.split('\n');
      let offset = 0;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmedStart = line.length - line.trimStart().length;
        const trimmedLine = line.trim();
        rx.lastIndex = 0;
        const m = rx.exec(trimmedLine);
        if (m && m[0].length > 0) {
          const matchIdx = m.index;
          const matchLen = m[0].length;
          results.push({
            file,
            lineNumber: i + 1,
            text: trimmedLine.slice(0, 112),
            offset: offset + trimmedStart + matchIdx,
            matchStart: matchIdx,
            matchEnd: Math.min(112, matchIdx + matchLen),
          });
          if (results.length >= 250) return { hits: results, invalidRegex: false, compiledRegex: rx };
        }
        offset += line.length + 1;
      }
    }
    return { hits: results, invalidRegex: false, compiledRegex: rx };
  }, [searchQuery, searchCase, searchWholeWord, searchRegex, searchInclude, visibleFiles]);

  const searchHits = searchData.hits;
  const searchGroups = useMemo(() => {
    const map = new Map<string, { file: FileWithPath; hits: typeof searchHits }>();
    for (const h of searchHits) {
      const g = map.get(h.file.id);
      if (g) g.hits.push(h);
      else map.set(h.file.id, { file: h.file, hits: [h] });
    }
    return Array.from(map.values());
  }, [searchHits]);

  const executeWorkspaceReplace = (targetFileIds?: Set<string>) => {
    if (!onReplaceInFiles || !searchData.compiledRegex || searchGroups.length === 0) return;
    const rx = new RegExp(searchData.compiledRegex.source, searchData.compiledRegex.flags);
    const updates: Array<{ fileId: string; nextContent: string; count: number }> = [];
    for (const group of searchGroups) {
      if (targetFileIds && !targetFileIds.has(group.file.id)) continue;
      let count = 0;
      const nextContent = group.file.content.replace(rx, () => {
        count++;
        return replaceQuery;
      });
      if (count > 0 && nextContent !== group.file.content) {
        updates.push({ fileId: group.file.id, nextContent, count });
      }
    }
    if (updates.length > 0) onReplaceInFiles(updates);
  };

  const anyFolderExpanded = useMemo(
    () => visibleNodes.some((n) => n.kind === 'folder' && (expanded[n.id] ?? true)),
    [visibleNodes, expanded]
  );

  const toggleAllFolders = () => {
    const targetOpen = !anyFolderExpanded;
    setExpanded((prev) => {
      const next = { ...prev };
      for (const n of visibleNodes) {
        if (n.kind === 'folder') next[n.id] = targetOpen;
      }
      return next;
    });
  };

  const revealActiveFile = () => {
    if (!activeFileId) {
      onStatusToast('No active file open');
      return;
    }
    const targetNode = nodesById.get(activeFileId);
    if (!targetNode) {
      onStatusToast('Active file not found in Explorer');
      return;
    }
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
    // Double rAF ensures newly expanded parent folders have mounted their DOM rows before scrolling
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        rowElMapRef.current.get(activeFileId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });
  };

  if (!open) return null;

  const showCheckboxes = selectMode || selectedIds.size > 0;

  const toggleFolder = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));
  };

  const startInlineCreate = (kind: 'file' | 'folder', parentId: string | null) => {
    if (parentId) {
      setExpanded((p) => ({ ...p, [parentId]: true }));
    }
    setRenamingId(null);
    setCreateDraft('');
    setInlineCreate({ kind, parentId });
    setContextMenu(null);
  };

  const commitInlineCreate = () => {
    if (!inlineCreate) return;
    const raw = createDraft.trim().replace(/^\/+|\/+$/g, '');
    if (raw) {
      onCreateNode(inlineCreate.kind, inlineCreate.parentId, raw);
    }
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
    if (trimmed && target && trimmed !== target.name) {
      onInlineRename(renamingId, trimmed);
    }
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
    if (renamingId === node.id) return;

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
    if (targets.length === 0) return;
    onRequestDeleteNodes(targets);
  };

  const handleDragStart = (e: React.DragEvent, node: WorkspaceNode) => {
    const batch = selectedIds.has(node.id) ? Array.from(selectedIds) : [node.id];
    dragIdsRef.current = batch;
    setActiveDragCount(batch.length);
    e.dataTransfer.setData(MINDFORGE_DRAG_MIME, JSON.stringify(batch));
    e.dataTransfer.setData('text/plain', node.name);
    e.dataTransfer.effectAllowed = 'copyMove';
    setActiveMindforgeDrag({
      fileIds: batch,
      label: batch.length > 1 ? `${node.name} (+${batch.length - 1})` : node.name,
    });
  };

  const handleDragOverTarget = (e: React.DragEvent, targetId: string | '__root__') => {
    const isInternal = e.dataTransfer.types.includes(MINDFORGE_DRAG_MIME) || dragIdsRef.current.length > 0;
    if (!isInternal) return;
    const parentId = targetId === '__root__' ? null : targetId;
    if (dragIdsRef.current.length > 0 && !canMoveNodes(dragIdsRef.current, parentId, nodes)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (dropTargetId !== targetId) setDropTargetId(targetId);

    if (targetId !== '__root__' && !(expanded[targetId] ?? true)) {
      if (hoverExpandTimer.current) window.clearTimeout(hoverExpandTimer.current);
      hoverExpandTimer.current = window.setTimeout(() => {
        setExpanded((p) => ({ ...p, [targetId]: true }));
      }, 380);
    }
  };

  const handleDropOnTarget = (e: React.DragEvent, targetId: string | '__root__') => {
    const raw = e.dataTransfer.getData(MINDFORGE_DRAG_MIME);
    if (!raw && dragIdsRef.current.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (hoverExpandTimer.current) window.clearTimeout(hoverExpandTimer.current);

    let ids: string[] = dragIdsRef.current;
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) ids = parsed;
      } catch {
        // Fallback to ref
      }
    }
    const parentId = targetId === '__root__' ? null : targetId;
    if (canMoveNodes(ids, parentId, nodes)) {
      onMoveNodes(ids, parentId);
      if (parentId) setExpanded((p) => ({ ...p, [parentId]: true }));
    }
    dragIdsRef.current = [];
    setActiveDragCount(0);
    setDropTargetId(null);
  };

  const handleDragEnd = () => {
    if (hoverExpandTimer.current) window.clearTimeout(hoverExpandTimer.current);
    dragIdsRef.current = [];
    setActiveDragCount(0);
    setDropTargetId(null);
    setActiveMindforgeDrag(null);
  };

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onResizeWidth) return;
    e.preventDefault();
    setResizing(true);
    const startX = e.clientX;
    const startW = width;
    const onMove = (mv: PointerEvent) => {
      if ((mv.buttons & 1) === 0) {
        onUp();
        return;
      }
      const next = Math.max(180, Math.min(520, startW + (mv.clientX - startX)));
      onResizeWidth(next);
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

  const renderInlineCreateRow = (depth: number) => {
    if (!inlineCreate) return null;
    return (
      <div
        className="relative flex items-center gap-[5px] rounded-[3px] py-[2.5px] pr-2 text-[11.5px]"
        style={{
          paddingLeft: `${depth * 12 + 8}px`,
          backgroundColor: hexWithAlpha(palette.text, 0.05),
        }}
      >
        {Array.from({ length: depth }).map((_, d) => (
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
              setInlineCreate(null);
              setCreateDraft('');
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
  };

  const renderTree = (parentId: string | null, depth: number): React.ReactNode => {
    const list = (childrenByParent.get(parentId) ?? []).filter(
      (n) => !visibleByFilter || visibleByFilter.has(n.id)
    );
    const creatingHere = inlineCreate && inlineCreate.parentId === parentId;

    return (
      <>
        {creatingHere && renderInlineCreateRow(depth)}
        {list.map((node) => {
          const isFolder = node.kind === 'folder';
          const isOpen = visibleByFilter ? true : (expanded[node.id] ?? true);
          const isActive = !isFolder && node.id === activeFileId;
          const isFocusedFolder = isFolder && focusedFolderId === node.id;
          const isSelected = selectedIds.has(node.id);
          const isRenaming = renamingId === node.id;
          const isDropHere = isFolder && dropTargetId === node.id;
          const lang = !isFolder ? node.language ?? inferLanguageFromName(node.name) : null;
          const badge = lang ? getLanguageBadge(lang) : null;
          const childCount = isFolder ? countDirectChildren(node.id) : 0;
          const nodePath = buildNodePath(node.id, nodes);
          const fileLineCount = !isFolder && node.content ? node.content.split('\n').length : 0;

          const isKeyboardFocus = lastClickedId === node.id && !isActive && !isSelected;

          return (
            <div key={node.id}>
              <div
                ref={(el) => {
                  if (el) rowElMapRef.current.set(node.id, el);
                  else rowElMapRef.current.delete(node.id);
                }}
                draggable={!isRenaming}
                data-tooltip={!isRenaming ? nodePath : undefined}
                data-tooltip-sub={
                  !isRenaming
                    ? isFolder
                      ? `${childCount} ${childCount === 1 ? 'item' : 'items'}`
                      : `${(lang ?? 'text').toUpperCase()} · ${fileLineCount}L`
                    : undefined
                }
                data-tooltip-pos="right"
                onDragStart={(e) => handleDragStart(e, node)}
                onDragOver={(e) => {
                  if (isFolder) handleDragOverTarget(e, node.id);
                  else if (node.parentId) handleDragOverTarget(e, node.parentId);
                  else handleDragOverTarget(e, '__root__');
                }}
                onDrop={(e) => {
                  if (isFolder) handleDropOnTarget(e, node.id);
                  else if (node.parentId) handleDropOnTarget(e, node.parentId);
                  else handleDropOnTarget(e, '__root__');
                }}
                onDragEnd={handleDragEnd}
                onClick={(e) => handleRowClick(e, node)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setContextMenu({
                    node,
                    x: Math.min(e.clientX, window.innerWidth - 196),
                    y: Math.min(e.clientY, window.innerHeight - 230),
                  });
                }}
                className="group relative flex cursor-pointer items-center justify-between rounded-[3px] py-[2.5px] pr-1.5 text-[11.5px] leading-[18px] transition-colors duration-100 hover:bg-white/[0.04]"
                style={{
                  paddingLeft: `${depth * 12 + (isFolder ? 6 : 20)}px`,
                  backgroundColor: isDropHere
                    ? hexWithAlpha(palette.accent, 0.16)
                    : isSelected
                    ? hexWithAlpha(palette.accent, 0.12)
                    : isActive
                    ? hexWithAlpha(palette.text, 0.065)
                    : isKeyboardFocus
                    ? hexWithAlpha(palette.text, 0.035)
                    : isFocusedFolder
                    ? hexWithAlpha(palette.text, 0.025)
                    : 'transparent',
                  outline: isDropHere ? `1px solid ${hexWithAlpha(palette.accent, 0.55)}` : 'none',
                  color: isSelected || isActive
                    ? palette.text
                    : isFolder
                    ? hexWithAlpha(palette.text, 0.84)
                    : hexWithAlpha(palette.text, 0.74),
                }}
              >
                {/* Quiet thin active indicator */}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-[4px] bottom-[4px] left-0 w-[1.5px] rounded-full"
                    style={{ backgroundColor: hexWithAlpha(palette.accent, 0.75) }}
                  />
                )}

                {/* Whisper-thin VS Code indent guides */}
                {Array.from({ length: depth }).map((_, d) => (
                  <span
                    key={d}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 bottom-0 w-px opacity-50 transition-opacity group-hover/tree:opacity-100"
                    style={{
                      left: `${d * 12 + 12}px`,
                      backgroundColor: hexWithAlpha(palette.border, 0.28),
                    }}
                  />
                ))}

                <div className="flex min-w-0 flex-1 items-center gap-[5px]">
                  {showCheckboxes && (
                    <button
                      type="button"
                      data-tooltip={isSelected ? 'Deselect item' : 'Select for bulk action'}
                      data-tooltip-pos="right"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleNodeSelected(node.id);
                      }}
                      className="shrink-0 cursor-pointer"
                      style={{ color: isSelected ? palette.accent : palette.muted }}
                    >
                      {isSelected ? <CheckSquare className="h-3 w-3" /> : <Square className="h-3 w-3" />}
                    </button>
                  )}

                  {isFolder ? (
                    <>
                      {isOpen ? (
                        <ChevronDown className="h-[11px] w-[11px] shrink-0 opacity-40" />
                      ) : (
                        <ChevronRight className="h-[11px] w-[11px] shrink-0 opacity-40" />
                      )}
                      <FolderTypeIcon
                        name={node.name}
                        isOpen={isOpen}
                        theme={iconTheme}
                        fallbackColor={palette.highlight}
                        mutedColor={palette.muted}
                      />
                    </>
                  ) : (
                    <FileTypeIcon name={node.name} theme={iconTheme} mutedColor={palette.muted} />
                  )}

                  {isRenaming ? (
                    <input
                      ref={renameInputRef}
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onClick={(e) => e.stopPropagation()}
                      onBlur={commitInlineRename}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitInlineRename();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setRenamingId(null);
                        }
                      }}
                      className="min-w-0 flex-1 rounded px-1.5 py-0.5 text-xs outline-none"
                      style={{
                        backgroundColor: palette.bg,
                        border: `1px solid ${palette.accent}`,
                        color: palette.text,
                      }}
                    />
                  ) : (
                    <span className={`truncate ${isActive || isFolder ? 'font-medium' : ''}`}>{node.name}</span>
                  )}
                </div>

                {!isRenaming && (
                  <div className="ml-1 flex shrink-0 items-center gap-0.5">
                    {isFolder && !isOpen && childCount > 0 && (
                      <span
                        className="mr-1 text-[10px] tabular-nums opacity-55 group-hover:hidden"
                        style={{ color: palette.muted }}
                      >
                        {childCount}
                      </span>
                    )}
                    <div className="hidden items-center gap-0.5 group-hover:flex">
                      {isFolder && (
                        <>
                          <button
                            type="button"
                            data-tooltip={`New file in ${node.name}`}
                            data-tooltip-pos="top"
                            onClick={(e) => {
                              e.stopPropagation();
                              startInlineCreate('file', node.id);
                            }}
                            className="cursor-pointer rounded p-0.5 opacity-60 transition-opacity hover:bg-white/5 hover:opacity-100"
                            style={{ color: palette.muted }}
                          >
                            <FilePlus2 className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            data-tooltip={`New folder in ${node.name}`}
                            data-tooltip-pos="top"
                            onClick={(e) => {
                              e.stopPropagation();
                              startInlineCreate('folder', node.id);
                            }}
                            className="cursor-pointer rounded p-0.5 opacity-60 transition-opacity hover:bg-white/5 hover:opacity-100"
                            style={{ color: palette.muted }}
                          >
                            <FolderPlus className="h-3 w-3" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        data-tooltip="Rename"
                        data-shortcut="F2"
                        data-tooltip-pos="top"
                        onClick={(e) => {
                          e.stopPropagation();
                          startInlineRename(node);
                        }}
                        className="cursor-pointer rounded p-0.5 opacity-60 transition-opacity hover:bg-white/5 hover:opacity-100"
                        style={{ color: palette.muted }}
                      >
                        <Edit3 className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        data-tooltip="Delete"
                        data-tooltip-pos="top"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRequestDeleteNodes([node]);
                        }}
                        className="cursor-pointer rounded p-0.5 opacity-60 transition-opacity hover:bg-white/5 hover:opacity-100"
                        style={{ color: palette.muted }}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {isFolder && isOpen && (
                <div>
                  {renderTree(node.id, depth + 1)}
                  {childCount === 0 && !(inlineCreate && inlineCreate.parentId === node.id) && (
                    <div
                      className="relative py-[2px] text-[10.5px] italic opacity-35"
                      style={{
                        paddingLeft: `${(depth + 1) * 12 + 20}px`,
                        color: palette.muted,
                      }}
                    >
                      empty
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </>
    );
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
            if (!(expanded[curNode.id] ?? true)) {
              setExpanded((p) => ({ ...p, [curNode.id]: true }));
            } else {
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
      style={{
        width: `${width}px`,
        backgroundColor: 'transparent',
        fontFamily: `"${fontFamily}", monospace`,
      }}
    >
      {/* Row 1: Quiet h-9 (36px) Segmented View Switcher */}
      <div className="flex h-9 shrink-0 items-center px-2">
        <div
          className="grid w-full grid-cols-5 gap-0.5 rounded-[4px] p-0.5"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.35),
          }}
        >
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
                  <span
                    className="font-mono text-[9.5px] tabular-nums opacity-85"
                    style={{ color: item.badgeTone }}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Row 2: Exact h-7 (28px) Sub-header with matching 0.22 bottom border — 100% parallel with BreadcrumbBar */}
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
              <span
                className="truncate text-[10.5px] font-medium tracking-wide"
                style={{ color: hexWithAlpha(palette.muted, 0.85) }}
              >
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
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-65 transition-all hover:bg-white/5 hover:opacity-100"
              style={{ color: palette.text }}
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              data-tooltip="Filter tree"
              onClick={() => {
                setShowFilter((v) => !v);
                if (showFilter) setTreeFilter('');
              }}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md transition-all hover:bg-white/5"
              style={{
                color: showFilter ? palette.accent : hexWithAlpha(palette.muted, 0.78),
                backgroundColor: showFilter ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
              }}
            >
              <Filter className="h-3.5 w-3.5" />
            </button>
            <div className="relative">
              <button
                type="button"
                data-tooltip="More tree actions"
                onClick={() => setMoreActionsOpen((v) => !v)}
                className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-65 transition-all hover:bg-white/5 hover:opacity-100"
                style={{ color: palette.text }}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
              {moreActionsOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setMoreActionsOpen(false)} />
                  <div
                    className="mf-tooltip-pop absolute top-7 right-0 z-40 w-48 overflow-hidden rounded-[6px] p-1 text-[11px]"
                    style={{
                      backgroundColor: palette.surface,
                      border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                      boxShadow: '0 12px 32px -10px rgba(0, 0, 0, 0.5)',
                    }}
                  >
                    {activeFileId && (
                      <button
                        type="button"
                        onClick={() => {
                          revealActiveFile();
                          setMoreActionsOpen(false);
                        }}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-[3px] px-2 py-1.5 text-left transition-colors hover:bg-white/5"
                        style={{ color: palette.text }}
                      >
                        <LocateFixed className="h-3 w-3 opacity-65" />
                        <span>Reveal Active File</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        toggleAllFolders();
                        setMoreActionsOpen(false);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-[3px] px-2 py-1.5 text-left transition-colors hover:bg-white/5"
                      style={{ color: palette.text }}
                    >
                      {anyFolderExpanded ? (
                        <ChevronsDownUp className="h-3 w-3 opacity-65" />
                      ) : (
                        <ChevronsUpDown className="h-3 w-3 opacity-65" />
                      )}
                      <span>{anyFolderExpanded ? 'Collapse All Folders' : 'Expand All Folders'}</span>
                    </button>
                    <div
                      className="my-1"
                      style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.3)}` }}
                    />
                    <div
                      className="px-2 py-1 text-[9.5px] font-medium tracking-wider uppercase opacity-55"
                      style={{ color: palette.muted }}
                    >
                      Sort Order
                    </div>
                    {(
                      [
                        { id: 'default', label: 'Default (Folders first)' },
                        { id: 'mixed', label: 'Mixed (A–Z)' },
                        { id: 'files-first', label: 'Files first' },
                        { id: 'type', label: 'By type / extension' },
                        { id: 'name-desc', label: 'Name (Z–A)' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSortOrder(opt.id);
                          setMoreActionsOpen(false);
                        }}
                        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[3px] px-2 py-1 text-left transition-colors hover:bg-white/5"
                        style={{ color: sortOrder === opt.id ? palette.text : hexWithAlpha(palette.text, 0.78) }}
                      >
                        <span>{opt.label}</span>
                        {sortOrder === opt.id && (
                          <Check className="h-3 w-3 shrink-0 opacity-80" style={{ color: palette.accent }} />
                        )}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div
          className="flex h-7 shrink-0 items-center justify-between px-2.5 text-[10.5px] font-medium tracking-wide"
          style={{
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.22)}`,
            color: hexWithAlpha(palette.muted, 0.85),
          }}
        >
          <span className="truncate">
            {view === 'search'
              ? 'Search & Replace'
              : view === 'db'
                ? 'Databases'
                : view === 'git'
                  ? 'Source Control'
                  : 'Test Runner'}
          </span>
        </div>
      )}

      {view === 'explorer' ? (
        <>

          {/* Optional Quick Filter Input */}
          {showFilter && (
            <div className="px-2 pt-1 pb-1.5">
              <div
                className="flex items-center gap-1.5 rounded-md px-2 py-1"
                style={{
                  backgroundColor: hexWithAlpha(palette.bg, 0.6),
                  border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
                }}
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
                  <button
                    type="button"
                    onClick={() => setTreeFilter('')}
                    className="cursor-pointer opacity-60 hover:opacity-100"
                    style={{ color: palette.muted }}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Contextual Bulk Action Bar */}
          {selectedCount > 0 && (
            <div
              className="flex items-center justify-between gap-1 px-2.5 py-1.5 text-[11px]"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, 0.12),
                borderBottom: `1px solid ${hexWithAlpha(palette.accent, 0.35)}`,
              }}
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
            className="group/tree mf-no-scrollbar flex-1 overflow-y-auto px-1 py-1 transition-colors"
            style={{
              backgroundColor: dropTargetId === '__root__' ? hexWithAlpha(palette.accent, 0.06) : 'transparent',
              outline: dropTargetId === '__root__' ? `1px dashed ${hexWithAlpha(palette.accent, 0.55)}` : 'none',
              outlineOffset: '-2px',
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setFocusedFolderId(null);
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setContextMenu(null);
              setBodyContextMenu({
                x: Math.min(e.clientX, window.innerWidth - 228),
                y: Math.min(e.clientY, window.innerHeight - 280),
              });
            }}
            onDragOver={(e) => handleDragOverTarget(e, '__root__')}
            onDragLeave={(e) => {
              if (e.currentTarget === e.target) setDropTargetId(null);
            }}
            onDrop={(e) => handleDropOnTarget(e, '__root__')}
          >
            {visibleNodes.length === 0 && !inlineCreate ? (
              <div
                className="mx-1 mt-2 flex flex-col gap-2.5 rounded-xl p-3 text-xs"
                style={{
                  backgroundColor: hexWithAlpha(palette.bg, 0.45),
                  border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                  fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
                }}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: palette.text }}>
                    <HardDrive className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
                    <span className="truncate">
                      {workspaceRootPath
                        ? workspaceRootPath.split(/[\\/]/).filter(Boolean).pop() || workspaceRootPath
                        : 'No project folder'}
                    </span>
                  </div>
                  <p className="text-[10.5px] leading-relaxed" style={{ color: palette.muted }}>
                    {workspaceRootPath
                      ? `Synced to ${workspaceRootPath}. Create a file or right-click anywhere here.`
                      : 'Choose where to save your project on disk, or create your first file.'}
                  </p>
                </div>

                <div className="flex flex-col gap-1.5">
                  {onChooseProjectFolder && (
                    <button
                      type="button"
                      onClick={onChooseProjectFolder}
                      className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-opacity hover:opacity-95"
                      style={{
                        backgroundColor: palette.accent,
                        color: palette.bg,
                      }}
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      <span>{workspaceRootPath ? 'Change Project Folder' : 'Choose Project Folder'}</span>
                    </button>
                  )}

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => startInlineCreate('file', null)}
                      className="flex cursor-pointer items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors"
                      style={{
                        backgroundColor: hexWithAlpha(palette.surface, 0.8),
                        border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                        color: palette.text,
                      }}
                    >
                      <FilePlus2 className="h-3 w-3" style={{ color: palette.accent }} />
                      <span>New File</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => startInlineCreate('folder', null)}
                      className="flex cursor-pointer items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors"
                      style={{
                        backgroundColor: hexWithAlpha(palette.surface, 0.8),
                        border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                        color: palette.text,
                      }}
                    >
                      <FolderPlus className="h-3 w-3" style={{ color: palette.highlight }} />
                      <span>New Folder</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={onOpenInitLua}
                    className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors"
                    style={{
                      backgroundColor: 'transparent',
                      border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                      color: palette.muted,
                    }}
                  >
                    <FileCode2 className="h-3 w-3" style={{ color: palette.highlight }} />
                    <span>Open .mindforge/init.lua</span>
                  </button>
                </div>
              </div>
            ) : (
              renderTree(null, 0)
            )}

            {activeDragCount > 0 && (
              <div
                className="mt-3 rounded-md border border-dashed px-2.5 py-2 text-center text-[10.5px]"
                style={{
                  borderColor: dropTargetId === '__root__' ? palette.accent : hexWithAlpha(palette.border, 0.7),
                  color: dropTargetId === '__root__' ? palette.accent : palette.muted,
                }}
              >
                Drop here to move {activeDragCount > 1 ? `${activeDragCount} items` : 'item'} to root
              </div>
            )}
          </div>

          {/* Quiet Explorer Metadata Strip (with real disk folder path) */}
          <div
            className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[10.5px] tabular-nums"
            style={{
              color: hexWithAlpha(palette.muted, 0.72),
              borderTop: `1px solid ${hexWithAlpha(palette.border, 0.22)}`,
            }}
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
                {workspaceRootPath
                  ? workspaceRootPath.split(/[\\/]/).filter(Boolean).pop()
                  : `${visibleFiles.length} files`}
              </span>
            </button>
            <div className="flex shrink-0 items-center gap-2">
              {workspaceRootPath && onRefreshFromDisk && (
                <button
                  type="button"
                  onClick={onRefreshFromDisk}
                  data-tooltip="Refresh files from disk"
                  className="cursor-pointer opacity-65 transition-opacity hover:opacity-100"
                  style={{ color: palette.muted }}
                >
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
              <button
                type="button"
                onClick={onOpenInitLua}
                data-tooltip="Open .mindforge/init.lua"
                className="cursor-pointer opacity-60 transition-opacity hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <FileCode2 className="h-3 w-3" />
              </button>
            </div>
          </div>

          {/* Right-Click Sidebar Body Context Menu — Smart Viewport Clamping & Workspace Menu Polish */}
          {bodyContextMenu && (() => {
            const menuW = 224;
            const estH = 310;
            const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
            const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
            const left = Math.max(8, Math.min(bodyContextMenu.x, vw - menuW - 8));
            const top =
              bodyContextMenu.y + estH > vh - 12
                ? Math.max(8, bodyContextMenu.y - estH)
                : Math.max(8, bodyContextMenu.y);
            const itemCls =
              'flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] font-medium transition-colors hover:bg-white/10';
            return (
            <div
              onClick={(e) => e.stopPropagation()}
              className="mf-tooltip-pop fixed z-50 w-56 overflow-hidden rounded-xl p-1.5 text-xs backdrop-blur-md"
              style={{
                left: `${left}px`,
                top: `${top}px`,
                backgroundColor: palette.surface,
                boxShadow: '0 18px 42px -10px rgba(0, 0, 0, 0.65)',
                fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setBodyContextMenu(null);
                  startInlineCreate('file', null);
                }}
                className={itemCls}
                style={{ color: palette.text }}
              >
                <FilePlus2 className="h-3.5 w-3.5" style={{ color: palette.accent }} />
                <span>New File…</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setBodyContextMenu(null);
                  startInlineCreate('folder', null);
                }}
                className={itemCls}
                style={{ color: palette.text }}
              >
                <FolderPlus className="h-3.5 w-3.5" style={{ color: palette.highlight }} />
                <span>New Folder…</span>
              </button>

              <div className="my-1 h-px" style={{ backgroundColor: hexWithAlpha(palette.border, 0.35) }} />

              {onChooseProjectFolder && (
                <button
                  type="button"
                  onClick={() => {
                    setBodyContextMenu(null);
                    onChooseProjectFolder();
                  }}
                  className={itemCls}
                  style={{ color: palette.text }}
                >
                  <FolderOpen className="h-3.5 w-3.5" style={{ color: palette.accent }} />
                  <span>{workspaceRootPath ? 'Change Project Folder…' : 'Open Project Folder…'}</span>
                </button>
              )}

              {workspaceRootPath && onRefreshFromDisk && (
                <button
                  type="button"
                  onClick={() => {
                    setBodyContextMenu(null);
                    onRefreshFromDisk();
                  }}
                  className={itemCls}
                  style={{ color: palette.text }}
                >
                  <RefreshCw className="h-3.5 w-3.5" style={{ color: palette.muted }} />
                  <span>Refresh from Disk</span>
                </button>
              )}

              {workspaceRootPath && (
                <button
                  type="button"
                  onClick={() => {
                    setBodyContextMenu(null);
                    void navigator.clipboard?.writeText(workspaceRootPath);
                    onStatusToast(`Copied path: ${workspaceRootPath}`);
                  }}
                  className={itemCls}
                  style={{ color: palette.text }}
                >
                  <Copy className="h-3.5 w-3.5" style={{ color: palette.muted }} />
                  <span>Copy Project Path</span>
                </button>
              )}

              <div className="my-1 h-px" style={{ backgroundColor: hexWithAlpha(palette.border, 0.35) }} />

              <button
                type="button"
                onClick={() => {
                  setBodyContextMenu(null);
                  revealActiveFile();
                }}
                className={itemCls}
                style={{ color: palette.text }}
              >
                <LocateFixed className="h-3.5 w-3.5" style={{ color: palette.muted }} />
                <span>Reveal Active</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setBodyContextMenu(null);
                  toggleAllFolders();
                }}
                className={itemCls}
                style={{ color: palette.text }}
              >
                {anyFolderExpanded ? (
                  <ChevronsDownUp className="h-3.5 w-3.5" style={{ color: palette.muted }} />
                ) : (
                  <ChevronsUpDown className="h-3.5 w-3.5" style={{ color: palette.muted }} />
                )}
                <span>{anyFolderExpanded ? 'Collapse All' : 'Expand All'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setBodyContextMenu(null);
                  const ok = openNewIdeWindow(createNewWindowUrl());
                  onStatusToast(ok ? '✓ Opened new window' : 'Popup blocked — allow popups for this site');
                }}
                className={itemCls}
                style={{ color: palette.text }}
              >
                <AppWindow className="h-3.5 w-3.5" style={{ color: palette.accent }} />
                <span>New Window</span>
              </button>

              {onOpenTerminal && (
                <button
                  type="button"
                  onClick={() => {
                    setBodyContextMenu(null);
                    onOpenTerminal();
                  }}
                  className={itemCls}
                  style={{ color: palette.text }}
                >
                  <Terminal className="h-3.5 w-3.5" style={{ color: palette.accent }} />
                  <span>Open Terminal</span>
                </button>
              )}
            </div>
            );
          })()}

          {/* Right-Click File/Folder Context Menu — Smart Viewport Clamping & Workspace Menu Polish */}
          {contextMenu && (() => {
            const menuW = 200;
            const estH = 260;
            const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
            const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
            const left = Math.max(8, Math.min(contextMenu.x, vw - menuW - 8));
            const top =
              contextMenu.y + estH > vh - 12
                ? Math.max(8, contextMenu.y - estH)
                : Math.max(8, contextMenu.y);
            const itemCls =
              'flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] font-medium transition-colors hover:bg-white/10';
            return (
            <div
              onClick={(e) => e.stopPropagation()}
              className="mf-tooltip-pop fixed z-50 w-50 overflow-hidden rounded-xl p-1.5 text-xs backdrop-blur-md"
              style={{
                left: `${left}px`,
                top: `${top}px`,
                backgroundColor: palette.surface,
                boxShadow: '0 18px 42px -10px rgba(0, 0, 0, 0.65)',
                fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
              }}
            >
              <button
                type="button"
                onClick={() =>
                  startInlineCreate(
                    'file',
                    contextMenu.node.kind === 'folder' ? contextMenu.node.id : contextMenu.node.parentId
                  )
                }
                className={itemCls}
                style={{ color: palette.text }}
              >
                <FilePlus2 className="h-3.5 w-3.5" style={{ color: palette.accent }} />
                New File Here
              </button>
              <button
                type="button"
                onClick={() =>
                  startInlineCreate(
                    'folder',
                    contextMenu.node.kind === 'folder' ? contextMenu.node.id : contextMenu.node.parentId
                  )
                }
                className={itemCls}
                style={{ color: palette.text }}
              >
                <FolderPlus className="h-3.5 w-3.5" style={{ color: palette.highlight }} />
                New Folder Here
              </button>
              <div className="my-1 h-px" style={{ backgroundColor: hexWithAlpha(palette.border, 0.35) }} />
              <button
                type="button"
                onClick={() => startInlineRename(contextMenu.node)}
                className={itemCls}
                style={{ color: palette.text }}
              >
                <Edit3 className="h-3.5 w-3.5" style={{ color: palette.muted }} />
                Rename
              </button>
              <button
                type="button"
                onClick={() => {
                  onDuplicateNodes([contextMenu.node.id]);
                  setContextMenu(null);
                }}
                className={itemCls}
                style={{ color: palette.text }}
              >
                <Copy className="h-3.5 w-3.5" style={{ color: palette.muted }} />
                Duplicate
              </button>
              {contextMenu.node.parentId !== null && (
                <button
                  type="button"
                  onClick={() => {
                    onMoveNodes([contextMenu.node.id], null);
                    setContextMenu(null);
                  }}
                  className={itemCls}
                  style={{ color: palette.text }}
                >
                  <FolderUp className="h-3.5 w-3.5" style={{ color: palette.muted }} />
                  Move to Root
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const p = buildNodePath(contextMenu.node.id, nodes);
                  void navigator.clipboard?.writeText(p);
                  onStatusToast(`Copied path: ${p}`);
                  setContextMenu(null);
                }}
                className={itemCls}
                style={{ color: palette.text }}
              >
                <FileCode2 className="h-3.5 w-3.5" style={{ color: palette.muted }} />
                Copy Path
              </button>
              <div className="my-1 h-px" style={{ backgroundColor: hexWithAlpha(palette.border, 0.35) }} />
              <button
                type="button"
                onClick={() => {
                  const targets = selectedIds.has(contextMenu.node.id)
                    ? nodes.filter((n) => selectedIds.has(n.id))
                    : [contextMenu.node];
                  onRequestDeleteNodes(targets);
                  setContextMenu(null);
                }}
                className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[11.5px] font-medium text-rose-400 transition-colors hover:bg-rose-500/15"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete{selectedIds.has(contextMenu.node.id) && selectedIds.size > 1 ? ` (${selectedIds.size})` : ''}
              </button>
            </div>
            );
          })()}
        </>
      ) : view === 'git' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {gitPanelNode}
        </div>
      ) : view === 'db' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {dbPanelNode}
        </div>
      ) : view === 'tests' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {testsPanelNode}
        </div>
      ) : (
        /* WORKSPACE SEARCH & REPLACE VIEW */
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="space-y-1.5 p-2">
            {/* Search Input Row */}
            <div
              className="flex items-center gap-1 rounded-md px-2 py-1.5"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, 0.65),
                border: `1px solid ${searchData.invalidRegex ? '#FB7185' : hexWithAlpha(palette.border, 0.45)}`,
              }}
            >
              <button
                type="button"
                onClick={() => setShowReplace((v) => !v)}
                data-tooltip={showReplace ? 'Hide replace' : 'Toggle replace'}
                className="shrink-0 cursor-pointer rounded p-0.5 opacity-60 transition-opacity hover:opacity-100"
                style={{ color: showReplace ? palette.accent : palette.muted }}
              >
                {showReplace ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              </button>
              <input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchHits[0]) {
                    onSelectFile(searchHits[0].file.id, searchHits[0].offset);
                  }
                }}
                placeholder="Search project..."
                className="min-w-0 flex-1 bg-transparent text-xs outline-none"
                style={{ color: palette.text }}
              />
              <button
                type="button"
                onClick={() => setSearchCase((v) => !v)}
                data-tooltip="Match case"
                className="cursor-pointer rounded px-1 py-0.5 font-mono text-[10px] font-semibold transition-colors"
                style={{
                  backgroundColor: searchCase ? hexWithAlpha(palette.accent, 0.2) : 'transparent',
                  color: searchCase ? palette.accent : palette.muted,
                }}
              >
                Aa
              </button>
              <button
                type="button"
                onClick={() => setSearchWholeWord((v) => !v)}
                data-tooltip="Match whole word"
                className="cursor-pointer rounded px-1 py-0.5 font-mono text-[10px] font-semibold transition-colors"
                style={{
                  backgroundColor: searchWholeWord ? hexWithAlpha(palette.accent, 0.2) : 'transparent',
                  color: searchWholeWord ? palette.accent : palette.muted,
                }}
              >
                ab
              </button>
              <button
                type="button"
                onClick={() => setSearchRegex((v) => !v)}
                data-tooltip="Regular expression"
                className="cursor-pointer rounded px-1 py-0.5 font-mono text-[10px] font-semibold transition-colors"
                style={{
                  backgroundColor: searchRegex ? hexWithAlpha(palette.accent, 0.2) : 'transparent',
                  color: searchRegex ? palette.accent : palette.muted,
                }}
              >
                .*
              </button>
            </div>

            {/* Replace Input Row */}
            {showReplace && (
              <div
                className="flex items-center gap-1 rounded-md px-2 py-1"
                style={{
                  backgroundColor: hexWithAlpha(palette.bg, 0.52),
                  border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
                }}
              >
                <Replace className="h-3 w-3 shrink-0 opacity-60" style={{ color: palette.muted }} />
                <input
                  value={replaceQuery}
                  onChange={(e) => setReplaceQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      executeWorkspaceReplace();
                    }
                  }}
                  placeholder="Replace with..."
                  className="min-w-0 flex-1 bg-transparent text-xs outline-none"
                  style={{ color: palette.text }}
                />
                <button
                  type="button"
                  disabled={searchGroups.length === 0 || !onReplaceInFiles}
                  onClick={() => executeWorkspaceReplace()}
                  data-tooltip="Replace all in project"
                  className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-opacity disabled:cursor-default disabled:opacity-35"
                  style={{
                    backgroundColor: hexWithAlpha(palette.accent, 0.16),
                    color: palette.accent,
                  }}
                >
                  <ReplaceAll className="h-3 w-3" />
                  All
                </button>
              </div>
            )}

            {/* Optional Include Path / Extension Scope */}
            {showSearchFilter && (
              <div
                className="flex items-center gap-1.5 rounded-md px-2 py-1"
                style={{
                  backgroundColor: hexWithAlpha(palette.bg, 0.45),
                  border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                }}
              >
                <Filter className="h-3 w-3 shrink-0 opacity-55" style={{ color: palette.muted }} />
                <input
                  value={searchInclude}
                  onChange={(e) => setSearchInclude(e.target.value)}
                  placeholder="Files to include (e.g. *.py, src/)"
                  className="min-w-0 flex-1 bg-transparent text-[11px] outline-none"
                  style={{ color: palette.text }}
                />
                {searchInclude && (
                  <button
                    type="button"
                    onClick={() => setSearchInclude('')}
                    className="cursor-pointer opacity-60 hover:opacity-100"
                    style={{ color: palette.muted }}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            )}

            {/* Subtle Stats & Scope Bar */}
            <div className="flex items-center justify-between pt-0.5 text-[10.5px] tabular-nums" style={{ color: palette.muted }}>
              {searchQuery.trim() ? (
                <span style={{ color: searchData.invalidRegex ? '#FB7185' : palette.muted }}>
                  {searchData.invalidRegex
                    ? 'Invalid regex'
                    : `${searchHits.length} hit${searchHits.length === 1 ? '' : 's'} · ${searchGroups.length} file${searchGroups.length === 1 ? '' : 's'}`}
                </span>
              ) : (
                <span>{visibleFiles.length} searchable files</span>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSearchFilter((v) => !v)}
                  className="cursor-pointer transition-opacity hover:opacity-100"
                  style={{ color: showSearchFilter || searchInclude ? palette.accent : palette.muted }}
                >
                  Scope
                </button>
                {excludePatterns.length > 0 && onOpenExcludeSettings && (
                  <button
                    type="button"
                    onClick={onOpenExcludeSettings}
                    className="shrink-0 cursor-pointer opacity-75 hover:opacity-100"
                    style={{ color: palette.muted }}
                  >
                    Excludes
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="mf-no-scrollbar flex-1 space-y-2 overflow-y-auto px-2 pb-3 text-xs">
            {!searchQuery.trim() ? (
              <div className="px-2 py-8 text-center text-[11px] opacity-65" style={{ color: palette.muted }}>
                Search &amp; replace across code, SQL, and docs.
              </div>
            ) : searchGroups.length === 0 ? (
              <div className="px-2 py-8 text-center text-[11px] opacity-65" style={{ color: palette.muted }}>
                No matches for &ldquo;{searchQuery}&rdquo;.
              </div>
            ) : (
              searchGroups.map((group) => {
                const isCollapsed = Boolean(collapsedSearchFiles[group.file.id]);
                const badge = getLanguageBadge(group.file.language);
                return (
                  <div key={group.file.id} className="space-y-0.5">
                    <div className="group/file flex items-center justify-between gap-1 rounded px-1 py-0.5 text-[11px] transition-colors hover:bg-white/5">
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedSearchFiles((prev) => ({
                            ...prev,
                            [group.file.id]: !prev[group.file.id],
                          }))
                        }
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="h-3 w-3 shrink-0 opacity-50" />
                        ) : (
                          <ChevronDown className="h-3 w-3 shrink-0 opacity-50" />
                        )}
                        <FileTypeIcon name={group.file.name} theme={iconTheme} mutedColor={palette.muted} />
                        <span className="truncate font-medium" style={{ color: palette.text }}>
                          {group.file.path}
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {showReplace && onReplaceInFiles && (
                          <button
                            type="button"
                            onClick={() => executeWorkspaceReplace(new Set([group.file.id]))}
                            data-tooltip={`Replace in ${group.file.name}`}
                            className="hidden cursor-pointer rounded p-0.5 opacity-75 hover:opacity-100 group-hover/file:inline-flex"
                            style={{ color: palette.accent }}
                          >
                            <Replace className="h-3 w-3" />
                          </button>
                        )}
                        <span className="text-[10px] tabular-nums opacity-60" style={{ color: palette.muted }}>
                          {group.hits.length}
                        </span>
                      </div>
                    </div>
                    {!isCollapsed &&
                      group.hits.map((hit, idx) => (
                        <button
                          key={`${hit.file.id}_${hit.lineNumber}_${idx}`}
                          type="button"
                          onClick={() => onSelectFile(hit.file.id, hit.offset)}
                          className="flex w-full cursor-pointer items-baseline gap-2 rounded-md py-1 pr-2 pl-4 text-left transition-colors hover:bg-white/5"
                        >
                          <span className="w-5 shrink-0 text-right text-[10px] tabular-nums opacity-45" style={{ color: palette.muted }}>
                            {hit.lineNumber}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[11px]" style={{ color: hexWithAlpha(palette.text, 0.85) }}>
                            {hit.text.slice(0, hit.matchStart)}
                            <mark
                              className="rounded-xs px-0.5"
                              style={{
                                backgroundColor: hexWithAlpha(palette.accent, 0.25),
                                color: palette.text,
                              }}
                            >
                              {hit.text.slice(hit.matchStart, hit.matchEnd)}
                            </mark>
                            {hit.text.slice(hit.matchEnd)}
                          </span>
                        </button>
                      ))}
                  </div>
                );
              })
            )}
          </div>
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
            style={{
              backgroundColor: resizing ? palette.accent : hexWithAlpha(palette.border, 0.45),
              opacity: resizing ? 1 : 0,
            }}
          />
        </div>
      )}
    </aside>
  );
});

ExplorerSidebar.displayName = 'ExplorerSidebar';
