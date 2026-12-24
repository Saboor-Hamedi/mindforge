import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Edit3,
  EyeOff,
  FileCode2,
  FilePlus2,
  Filter,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderUp,
  Search,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { FileWithPath, SidebarView, ThemePalette, WorkspaceNode } from '../types';
import { hexWithAlpha } from '../data/themes';
import {
  buildNodePath,
  canMoveNodes,
  getLanguageBadge,
  inferLanguageFromName,
} from '../utils/workspace';
import { countExcludedNodes, filterVisibleFiles, filterVisibleNodes } from '../utils/excludeFilter';

export const MINDFORGE_DRAG_MIME = 'application/x-mindforge-nodes';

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
  onSelectFile: (fileId: string, jumpOffset?: number) => void;
  onCreateNode: (kind: 'file' | 'folder', parentId: string | null, name: string) => void;
  onInlineRename: (nodeId: string, newName: string) => void;
  onRequestDeleteNodes: (nodesToDelete: WorkspaceNode[]) => void;
  onMoveNodes: (dragIds: string[], targetParentId: string | null) => void;
  onDuplicateNodes: (nodeIds: string[]) => void;
  onOpenInitLua: () => void;
  onOpenExcludeSettings?: () => void;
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

export const ExplorerSidebar: React.FC<ExplorerSidebarProps> = ({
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
  onSelectFile,
  onCreateNode,
  onInlineRename,
  onRequestDeleteNodes,
  onMoveNodes,
  onDuplicateNodes,
  onOpenInitLua,
  onOpenExcludeSettings,
  onStatusToast,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const n of nodes) {
      if (n.kind === 'folder') initial[n.id] = true;
    }
    return initial;
  });
  const [focusedFolderId, setFocusedFolderId] = useState<string | null>(null);
  const [treeFilter, setTreeFilter] = useState('');
  const [showFilter, setShowFilter] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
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

  const hoverExpandTimer = useRef<number | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const createInputRef = useRef<HTMLInputElement | null>(null);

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
      requestAnimationFrame(() => {
        createInputRef.current?.focus();
      });
    }
  }, [inlineCreate]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('contextmenu', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('contextmenu', close);
    };
  }, [contextMenu]);

  const visibleNodes = useMemo(
    () => filterVisibleNodes(nodes, excludePatterns),
    [nodes, excludePatterns]
  );
  const visibleFiles = useMemo(
    () => filterVisibleFiles(files, excludePatterns),
    [files, excludePatterns]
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
    for (const [, list] of map) {
      list.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
        return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      });
    }
    return map;
  }, [visibleNodes, nodesById]);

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

  // Global cross-file search hits (strictly respects excludePatterns)
  const searchHits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: Array<{ file: FileWithPath; lineNumber: number; text: string; offset: number }> = [];
    for (const file of visibleFiles) {
      const lines = file.content.split('\n');
      let offset = 0;
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].toLowerCase().includes(q)) {
          results.push({
            file,
            lineNumber: i + 1,
            text: lines[i].trim().slice(0, 96),
            offset,
          });
          if (results.length >= 80) return results;
        }
        offset += lines[i].length + 1;
      }
    }
    return results;
  }, [searchQuery, visibleFiles]);

  if (!open) return null;

  const showCheckboxes = selectMode || selectedIds.size > 0;

  const toggleFolder = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));
  };

  const setAllFolders = (state: boolean) => {
    const next: Record<string, boolean> = {};
    for (const n of nodes) {
      if (n.kind === 'folder') next[n.id] = state;
    }
    setExpanded(next);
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
    e.dataTransfer.effectAllowed = 'move';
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
  };

  const startResize = (e: React.MouseEvent) => {
    if (!onResizeWidth) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const onMove = (mv: MouseEvent) => {
      const next = Math.max(210, Math.min(440, startW + (mv.clientX - startX)));
      onResizeWidth(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const renderInlineCreateRow = (depth: number) => {
    if (!inlineCreate) return null;
    return (
      <div
        className="relative flex items-center gap-1.5 rounded-md py-1 pr-2 text-xs"
        style={{
          paddingLeft: `${depth * 14 + 10}px`,
          backgroundColor: hexWithAlpha(palette.accent, 0.1),
        }}
      >
        {Array.from({ length: depth }).map((_, d) => (
          <span
            key={d}
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 w-px"
            style={{
              left: `${d * 14 + 15}px`,
              backgroundColor: hexWithAlpha(palette.border, 0.5),
            }}
          />
        ))}
        {inlineCreate.kind === 'folder' ? (
          <FolderPlus className="h-3.5 w-3.5 shrink-0" style={{ color: palette.highlight }} />
        ) : (
          <FilePlus2 className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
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

          return (
            <div key={node.id}>
              <div
                draggable={!isRenaming}
                data-tooltip={!isRenaming ? nodePath : undefined}
                data-tooltip-sub={
                  !isRenaming
                    ? isFolder
                      ? `${childCount} ${childCount === 1 ? 'item' : 'items'} · Click to toggle · Drag to move`
                      : `${(lang ?? 'text').toUpperCase()} · ${fileLineCount} lines`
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
                className="group relative flex cursor-pointer items-center justify-between rounded-md py-[5px] pr-2 text-xs transition-colors"
                style={{
                  paddingLeft: `${depth * 14 + 8}px`,
                  backgroundColor: isDropHere
                    ? hexWithAlpha(palette.accent, 0.24)
                    : isSelected
                    ? hexWithAlpha(palette.highlight, 0.2)
                    : isActive
                    ? hexWithAlpha(palette.accent, 0.14)
                    : isFocusedFolder
                    ? hexWithAlpha(palette.surface, 0.72)
                    : 'transparent',
                  outline: isDropHere ? `1px solid ${palette.accent}` : 'none',
                  color: isSelected ? palette.text : isActive ? palette.accent : palette.text,
                }}
              >
                {/* Continuous VS Code-style tree indent rails at every depth */}
                {Array.from({ length: depth }).map((_, d) => (
                  <span
                    key={d}
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 bottom-0 w-px"
                    style={{
                      left: `${d * 14 + 15}px`,
                      backgroundColor: hexWithAlpha(palette.border, 0.45),
                    }}
                  />
                ))}

                <div className="flex min-w-0 flex-1 items-center gap-1.5">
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
                      {isSelected ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />}
                    </button>
                  )}

                  {isFolder ? (
                    <>
                      {isOpen ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
                      )}
                      {isOpen ? (
                        <FolderOpen className="h-3.5 w-3.5 shrink-0" style={{ color: palette.highlight }} />
                      ) : (
                        <Folder className="h-3.5 w-3.5 shrink-0" style={{ color: palette.highlight }} />
                      )}
                    </>
                  ) : (
                    <span
                      className="w-6 shrink-0 text-center text-[9.5px] font-bold tracking-tight"
                      style={{ color: badge?.color ?? palette.muted }}
                    >
                      {badge?.short}
                    </span>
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
                    <span className={`truncate ${isFolder ? 'font-medium' : ''}`}>{node.name}</span>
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
                            className="cursor-pointer rounded p-0.5 opacity-80 hover:opacity-100"
                            style={{ color: palette.accent }}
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
                            className="cursor-pointer rounded p-0.5 opacity-80 hover:opacity-100"
                            style={{ color: palette.highlight }}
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
                        className="cursor-pointer rounded p-0.5 opacity-75 hover:opacity-100"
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
                        className="cursor-pointer rounded p-0.5 opacity-75 hover:opacity-100"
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
                      className="relative py-1 text-[10.5px] italic opacity-45"
                      style={{
                        paddingLeft: `${(depth + 1) * 14 + 14}px`,
                        color: palette.muted,
                      }}
                    >
                      empty folder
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
        backgroundColor: palette.sidebarBg,
        borderRight: `1px solid ${hexWithAlpha(palette.border, 0.78)}`,
        fontFamily: `"${fontFamily}", monospace`,
      }}
    >
      {view === 'explorer' ? (
        <>
          {/* Explorer Header */}
          <div
            className="flex items-center justify-between px-3 py-2.5"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.65)}` }}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-xs font-semibold tracking-tight" style={{ color: palette.text }}>
                Explorer
              </span>
              {focusedFolderName && (
                <button
                  type="button"
                  onClick={() => setFocusedFolderId(null)}
                  data-tooltip={`Target folder: /${focusedFolderName}`}
                  data-tooltip-sub="Click to reset target back to workspace root"
                  className="max-w-[76px] truncate text-[10px] opacity-75 hover:opacity-100"
                  style={{ color: palette.accent }}
                >
                  /{focusedFolderName}
                </button>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                data-tooltip={focusedFolderName ? `New File in /${focusedFolderName}` : 'New File at Root'}
                onClick={() => startInlineCreate('file', focusedFolderId)}
                className="cursor-pointer rounded p-1 transition-colors hover:opacity-100"
                style={{ color: palette.accent }}
              >
                <FilePlus2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                data-tooltip={focusedFolderName ? `New Folder in /${focusedFolderName}` : 'New Folder at Root'}
                onClick={() => startInlineCreate('folder', focusedFolderId)}
                className="cursor-pointer rounded p-1 transition-colors hover:opacity-100"
                style={{ color: palette.highlight }}
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                data-tooltip="Filter Explorer Tree"
                onClick={() => {
                  setShowFilter((v) => !v);
                  if (showFilter) setTreeFilter('');
                }}
                className="cursor-pointer rounded p-1 transition-colors"
                style={{
                  backgroundColor: showFilter ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                  color: showFilter ? palette.accent : palette.muted,
                }}
              >
                <Filter className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                data-tooltip={selectMode ? 'Exit Multi-Select' : 'Multi-Select Mode'}
                data-tooltip-sub="Select multiple files or folders for bulk actions"
                onClick={() => {
                  setSelectMode((v) => !v);
                  if (selectMode) setSelectedIds(new Set());
                }}
                className="cursor-pointer rounded p-1 transition-colors"
                style={{
                  backgroundColor: selectMode ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                  color: selectMode ? palette.accent : palette.muted,
                }}
              >
                <CheckSquare className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                data-tooltip="Expand All Folders"
                onClick={() => setAllFolders(true)}
                className="cursor-pointer rounded p-1 opacity-70 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <ChevronsUpDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                data-tooltip="Collapse All Folders"
                onClick={() => setAllFolders(false)}
                className="cursor-pointer rounded p-1 opacity-70 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <ChevronsDownUp className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Optional Quick Filter Input */}
          {showFilter && (
            <div
              className="flex items-center gap-1.5 px-2.5 py-1.5"
              style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.6)}` }}
            >
              <Search className="h-3 w-3 shrink-0" style={{ color: palette.muted }} />
              <input
                autoFocus
                value={treeFilter}
                onChange={(e) => setTreeFilter(e.target.value)}
                placeholder="Filter files & folders..."
                className="w-full bg-transparent text-[11px] outline-none"
                style={{ color: palette.text }}
              />
              {treeFilter && (
                <button
                  type="button"
                  onClick={() => setTreeFilter('')}
                  className="cursor-pointer opacity-70 hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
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
            className="flex-1 overflow-y-auto px-1.5 py-2 transition-colors"
            style={{
              backgroundColor: dropTargetId === '__root__' ? hexWithAlpha(palette.accent, 0.08) : 'transparent',
              outline: dropTargetId === '__root__' ? `1px dashed ${palette.accent}` : 'none',
              outlineOffset: '-2px',
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setFocusedFolderId(null);
              }
            }}
            onDragOver={(e) => handleDragOverTarget(e, '__root__')}
            onDragLeave={(e) => {
              if (e.currentTarget === e.target) setDropTargetId(null);
            }}
            onDrop={(e) => handleDropOnTarget(e, '__root__')}
          >
            {renderTree(null, 0)}

            {activeDragCount > 0 && (
              <div
                className="mt-3 rounded-md border border-dashed px-2.5 py-2 text-center text-[10.5px]"
                style={{
                  borderColor: dropTargetId === '__root__' ? palette.accent : hexWithAlpha(palette.border, 0.9),
                  color: dropTargetId === '__root__' ? palette.accent : palette.muted,
                }}
              >
                Drop here to move {activeDragCount > 1 ? `${activeDragCount} items` : 'item'} to root
              </div>
            )}
          </div>

          {/* Explorer Footer */}
          <div
            className="flex items-center justify-between px-3 py-2 text-[11px]"
            style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.65)}` }}
          >
            <button
              type="button"
              onClick={onOpenInitLua}
              className="flex cursor-pointer items-center gap-1.5 transition-opacity hover:opacity-100"
              style={{ color: palette.highlight }}
            >
              <FileCode2 className="h-3.5 w-3.5" />
              <span>init.lua</span>
            </button>
            <div className="flex items-center gap-2 tabular-nums" style={{ color: palette.muted }}>
              {hiddenCount > 0 && onOpenExcludeSettings && (
                <button
                  type="button"
                  onClick={onOpenExcludeSettings}
                  data-tooltip={`${hiddenCount} item${hiddenCount === 1 ? '' : 's'} hidden by exclusion rules`}
                  data-tooltip-sub={`Excluded: ${excludedSummary.hiddenPaths.slice(0, 4).join(', ')}`}
                  className="flex cursor-pointer items-center gap-1 transition-opacity hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <EyeOff className="h-3 w-3" />
                  <span>{hiddenCount}</span>
                </button>
              )}
              <span>{visibleFiles.length} files</span>
            </div>
          </div>

          {/* Right-Click Context Menu */}
          {contextMenu && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="fixed z-50 w-48 overflow-hidden rounded-lg py-1 text-xs shadow-2xl"
              style={{
                left: `${contextMenu.x}px`,
                top: `${contextMenu.y}px`,
                backgroundColor: palette.sidebarBg,
                border: `1px solid ${palette.border}`,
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
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left hover:opacity-100"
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
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left hover:opacity-100"
                style={{ color: palette.text }}
              >
                <FolderPlus className="h-3.5 w-3.5" style={{ color: palette.highlight }} />
                New Folder Here
              </button>
              <div className="my-1 h-px" style={{ backgroundColor: hexWithAlpha(palette.border, 0.7) }} />
              <button
                type="button"
                onClick={() => startInlineRename(contextMenu.node)}
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left hover:opacity-100"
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
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left hover:opacity-100"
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
                  className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left hover:opacity-100"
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
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left hover:opacity-100"
                style={{ color: palette.text }}
              >
                <FileCode2 className="h-3.5 w-3.5" style={{ color: palette.muted }} />
                Copy Path
              </button>
              <div className="my-1 h-px" style={{ backgroundColor: hexWithAlpha(palette.border, 0.7) }} />
              <button
                type="button"
                onClick={() => {
                  const targets = selectedIds.has(contextMenu.node.id)
                    ? nodes.filter((n) => selectedIds.has(n.id))
                    : [contextMenu.node];
                  onRequestDeleteNodes(targets);
                  setContextMenu(null);
                }}
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete{selectedIds.has(contextMenu.node.id) && selectedIds.size > 1 ? ` (${selectedIds.size})` : ''}
              </button>
            </div>
          )}
        </>
      ) : (
        /* WORKSPACE SEARCH VIEW */
        <div className="flex min-h-0 flex-1 flex-col">
          <div
            className="p-3"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.65)}` }}
          >
            <div className="mb-2 text-xs font-semibold" style={{ color: palette.text }}>
              Search Workspace
            </div>
            <div
              className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5"
              style={{
                backgroundColor: palette.surface,
                border: `1px solid ${palette.border}`,
              }}
            >
              <Search className="h-3.5 w-3.5 shrink-0" style={{ color: palette.muted }} />
              <input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Python, SQL, TS, comments..."
                className="w-full bg-transparent text-xs outline-none"
                style={{ color: palette.text }}
              />
            </div>
            {excludePatterns.length > 0 && (
              <div className="mt-2 flex items-center justify-between text-[10.5px]" style={{ color: palette.muted }}>
                <span className="flex items-center gap-1 truncate">
                  <EyeOff className="h-3 w-3 shrink-0" />
                  <span>Excluding {excludePatterns.length} patterns</span>
                </span>
                {onOpenExcludeSettings && (
                  <button
                    type="button"
                    onClick={onOpenExcludeSettings}
                    className="shrink-0 cursor-pointer font-medium hover:underline"
                    style={{ color: palette.accent }}
                  >
                    Edit
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="flex-1 space-y-1 overflow-y-auto p-2 text-xs">
            {!searchQuery.trim() ? (
              <div className="px-2 py-6 text-center text-[11px]" style={{ color: palette.muted }}>
                Type to search across all directories, source files, and Markdown notes.
              </div>
            ) : searchHits.length === 0 ? (
              <div className="px-2 py-6 text-center text-[11px]" style={{ color: palette.muted }}>
                No matches for &ldquo;{searchQuery}&rdquo;.
              </div>
            ) : (
              searchHits.map((hit, idx) => (
                <button
                  key={`${hit.file.id}_${hit.lineNumber}_${idx}`}
                  type="button"
                  onClick={() => onSelectFile(hit.file.id, hit.offset)}
                  className="block w-full cursor-pointer rounded-md p-2 text-left transition-colors"
                  style={{
                    backgroundColor: palette.surface,
                    border: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
                  }}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="truncate font-semibold" style={{ color: palette.accent }}>
                      {hit.file.path}
                    </span>
                    <span className="ml-2 shrink-0 tabular-nums" style={{ color: palette.muted }}>
                      L{hit.lineNumber}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-[11px]" style={{ color: palette.text }}>
                    {hit.text}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Smooth Resizable Right Edge Splitter */}
      {onResizeWidth && (
        <div
          onMouseDown={startResize}
          data-tooltip="Drag to resize Explorer"
          data-tooltip-pos="right"
          className="absolute top-0 right-0 bottom-0 w-1 cursor-col-resize transition-colors hover:bg-rose-500/40"
        />
      )}
    </aside>
  );
};
