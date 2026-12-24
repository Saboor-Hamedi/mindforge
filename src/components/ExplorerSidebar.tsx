import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Edit3,
  FileCode2,
  FilePlus2,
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

export const MINDFORGE_DRAG_MIME = 'application/x-mindforge-nodes';

interface ExplorerSidebarProps {
  open: boolean;
  width: number;
  view: SidebarView;
  nodes: WorkspaceNode[];
  files: FileWithPath[];
  activeFileId: string | null;
  palette: ThemePalette;
  fontFamily: string;
  onSelectFile: (fileId: string, jumpOffset?: number) => void;
  onRequestCreate: (kind: 'file' | 'folder', parentId: string | null) => void;
  onInlineRename: (nodeId: string, newName: string) => void;
  onRequestDeleteNodes: (nodesToDelete: WorkspaceNode[]) => void;
  onMoveNodes: (dragIds: string[], targetParentId: string | null) => void;
  onDuplicateNodes: (nodeIds: string[]) => void;
  onOpenInitLua: () => void;
  onStatusToast: (msg: string) => void;
}

interface ContextMenuState {
  node: WorkspaceNode;
  x: number;
  y: number;
}

export const ExplorerSidebar: React.FC<ExplorerSidebarProps> = ({
  open,
  width,
  view,
  nodes,
  files,
  activeFileId,
  palette,
  fontFamily,
  onSelectFile,
  onRequestCreate,
  onInlineRename,
  onRequestDeleteNodes,
  onMoveNodes,
  onDuplicateNodes,
  onOpenInitLua,
  onStatusToast,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const n of nodes) {
      if (n.kind === 'folder') initial[n.id] = true;
    }
    return initial;
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [lastClickedId, setLastClickedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [dragIds, setDragIds] = useState<string[]>([]);
  const [dropTargetId, setDropTargetId] = useState<string | '__root__' | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const hoverExpandTimer = useRef<number | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  // Prune deleted nodes from selection
  useEffect(() => {
    const idSet = new Set(nodes.map((n) => n.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (idSet.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [nodes]);

  useEffect(() => {
    if (renamingId) {
      setTimeout(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      }, 0);
    }
  }, [renamingId]);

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

  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, WorkspaceNode[]>();
    for (const n of nodes) {
      const list = map.get(n.parentId) ?? [];
      list.push(n);
      map.set(n.parentId, list);
    }
    for (const [, list] of map) {
      list.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
    }
    return map;
  }, [nodes]);

  // Flat ordered visible rows for Shift+Click range selection
  const visibleFlatNodes = useMemo(() => {
    const flat: WorkspaceNode[] = [];
    const walk = (parentId: string | null) => {
      const list = childrenByParent.get(parentId) ?? [];
      for (const n of list) {
        flat.push(n);
        if (n.kind === 'folder' && (expanded[n.id] ?? true)) {
          walk(n.id);
        }
      }
    };
    walk(null);
    return flat;
  }, [childrenByParent, expanded]);

  // Global cross-file search hits
  const searchHits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: Array<{ file: FileWithPath; lineNumber: number; text: string; offset: number }> = [];
    for (const file of files) {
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
  }, [searchQuery, files]);

  if (!open) return null;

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

  const startInlineRename = (node: WorkspaceNode) => {
    setRenamingId(node.id);
    setRenameDraft(node.name);
    setContextMenu(null);
  };

  const commitInlineRename = () => {
    if (!renamingId) return;
    const trimmed = renameDraft.trim();
    const target = nodes.find((n) => n.id === renamingId);
    if (trimmed && target && trimmed !== target.name) {
      onInlineRename(renamingId, trimmed);
    }
    setRenamingId(null);
  };

  const toggleNodeSelected = (id: string, forceAdd = false) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (forceAdd) next.add(id);
      else if (next.has(id)) next.delete(id);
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
    if (node.kind === 'folder') toggleFolder(node.id);
    else onSelectFile(node.id);
  };

  const handleBulkDelete = () => {
    const targets = nodes.filter((n) => selectedIds.has(n.id));
    if (targets.length === 0) return;
    onRequestDeleteNodes(targets);
  };

  const handleDragStart = (e: React.DragEvent, node: WorkspaceNode) => {
    const batch = selectedIds.has(node.id) ? Array.from(selectedIds) : [node.id];
    setDragIds(batch);
    e.dataTransfer.setData(MINDFORGE_DRAG_MIME, JSON.stringify(batch));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOverTarget = (e: React.DragEvent, targetId: string | '__root__') => {
    if (!e.dataTransfer.types.includes(MINDFORGE_DRAG_MIME) && dragIds.length === 0) return;
    const parentId = targetId === '__root__' ? null : targetId;
    if (!canMoveNodes(dragIds, parentId, nodes)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    setDropTargetId(targetId);

    // Auto-expand collapsed folder after brief hover
    if (targetId !== '__root__' && !(expanded[targetId] ?? true)) {
      if (hoverExpandTimer.current) window.clearTimeout(hoverExpandTimer.current);
      hoverExpandTimer.current = window.setTimeout(() => {
        setExpanded((p) => ({ ...p, [targetId]: true }));
      }, 420);
    }
  };

  const handleDropOnTarget = (e: React.DragEvent, targetId: string | '__root__') => {
    const raw = e.dataTransfer.getData(MINDFORGE_DRAG_MIME);
    if (!raw && dragIds.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (hoverExpandTimer.current) window.clearTimeout(hoverExpandTimer.current);

    let ids: string[] = dragIds;
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) ids = parsed;
      } catch {
        // Fallback to dragIds state
      }
    }
    const parentId = targetId === '__root__' ? null : targetId;
    if (canMoveNodes(ids, parentId, nodes)) {
      onMoveNodes(ids, parentId);
      if (parentId) setExpanded((p) => ({ ...p, [parentId]: true }));
    }
    setDragIds([]);
    setDropTargetId(null);
  };

  const handleDragEnd = () => {
    if (hoverExpandTimer.current) window.clearTimeout(hoverExpandTimer.current);
    setDragIds([]);
    setDropTargetId(null);
  };

  const selectedCount = selectedIds.size;

  const renderTree = (parentId: string | null, depth: number): React.ReactNode => {
    const list = childrenByParent.get(parentId) ?? [];
    return list.map((node) => {
      const isFolder = node.kind === 'folder';
      const isOpen = expanded[node.id] ?? true;
      const isActive = !isFolder && node.id === activeFileId;
      const isSelected = selectedIds.has(node.id);
      const isRenaming = renamingId === node.id;
      const isDropHere = isFolder && dropTargetId === node.id;
      const lang = !isFolder ? node.language ?? inferLanguageFromName(node.name) : null;
      const badge = lang ? getLanguageBadge(lang) : null;

      return (
        <div key={node.id}>
          <div
            draggable={!isRenaming}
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
            onDoubleClick={(e) => {
              e.stopPropagation();
              startInlineRename(node);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setContextMenu({
                node,
                x: Math.min(e.clientX, window.innerWidth - 190),
                y: Math.min(e.clientY, window.innerHeight - 220),
              });
            }}
            className="group relative flex cursor-pointer items-center justify-between rounded-md py-1 pr-2 text-xs transition-colors"
            style={{
              paddingLeft: `${depth * 14 + 6}px`,
              backgroundColor: isDropHere
                ? hexWithAlpha(palette.accent, 0.24)
                : isSelected
                ? hexWithAlpha(palette.highlight, 0.2)
                : isActive
                ? hexWithAlpha(palette.accent, 0.14)
                : 'transparent',
              outline: isDropHere ? `1px solid ${palette.accent}` : 'none',
              color: isSelected ? palette.text : isActive ? palette.accent : palette.text,
            }}
          >
            {/* Subtle tree depth guide */}
            {depth > 0 && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-0 bottom-0 w-px"
                style={{
                  left: `${depth * 14 - 2}px`,
                  backgroundColor: hexWithAlpha(palette.border, 0.45),
                }}
              />
            )}

            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              {/* Selection checkbox (visible in selectMode, when selected, or subtly on hover) */}
              <button
                type="button"
                title={isSelected ? 'Deselect' : 'Select for bulk action'}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleNodeSelected(node.id);
                }}
                className={`shrink-0 cursor-pointer transition-opacity ${
                  selectMode || isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-65'
                }`}
                style={{ color: isSelected ? palette.accent : palette.muted }}
              >
                {isSelected ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />}
              </button>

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
                  className="w-7 shrink-0 text-[9.5px] font-bold tracking-tight"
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
                <span className="truncate">{node.name}</span>
              )}
            </div>

            {!isRenaming && (
              <div className="ml-1 flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                {isFolder && (
                  <>
                    <button
                      type="button"
                      title={`New file in ${node.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpanded((p) => ({ ...p, [node.id]: true }));
                        onRequestCreate('file', node.id);
                      }}
                      className="cursor-pointer rounded p-0.5 hover:opacity-100"
                      style={{ color: palette.muted }}
                    >
                      <FilePlus2 className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title={`New folder in ${node.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpanded((p) => ({ ...p, [node.id]: true }));
                        onRequestCreate('folder', node.id);
                      }}
                      className="cursor-pointer rounded p-0.5 hover:opacity-100"
                      style={{ color: palette.muted }}
                    >
                      <FolderPlus className="h-3 w-3" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  title="Rename (Double-click / F2)"
                  onClick={(e) => {
                    e.stopPropagation();
                    startInlineRename(node);
                  }}
                  className="cursor-pointer rounded p-0.5 hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <Edit3 className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  title="Delete"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRequestDeleteNodes([node]);
                  }}
                  className="cursor-pointer rounded p-0.5 hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>

          {isFolder && isOpen && renderTree(node.id, depth + 1)}
        </div>
      );
    });
  };

  return (
    <aside
      tabIndex={0}
      onKeyDown={(e) => {
        if (renamingId) return;
        if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.size > 0) {
          e.preventDefault();
          handleBulkDelete();
        } else if (e.key === 'Escape' && selectedIds.size > 0) {
          setSelectedIds(new Set());
          setSelectMode(false);
        } else if (e.key === 'F2' && lastClickedId) {
          const n = nodes.find((x) => x.id === lastClickedId);
          if (n) {
            e.preventDefault();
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
            <span className="truncate text-xs font-semibold tracking-tight" style={{ color: palette.text }}>
              Explorer
            </span>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                title="New File at Root (Ctrl+N)"
                onClick={() => onRequestCreate('file', null)}
                className="cursor-pointer rounded p-1 transition-colors hover:opacity-100"
                style={{ color: palette.accent }}
              >
                <FilePlus2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="New Folder at Root"
                onClick={() => onRequestCreate('folder', null)}
                className="cursor-pointer rounded p-1 transition-colors hover:opacity-100"
                style={{ color: palette.highlight }}
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title={selectMode ? 'Exit Multi-Select Mode' : 'Multi-Select for Bulk Actions'}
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
                title="Expand All Folders"
                onClick={() => setAllFolders(true)}
                className="cursor-pointer rounded p-1 opacity-75 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <ChevronsUpDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="Collapse All Folders"
                onClick={() => setAllFolders(false)}
                className="cursor-pointer rounded p-1 opacity-75 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <ChevronsDownUp className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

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
                  title="Move selected items to workspace root"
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
                  title="Duplicate selected items"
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
                  title="Bulk delete selected items (Delete)"
                  onClick={handleBulkDelete}
                  className="flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-semibold text-white"
                  style={{ backgroundColor: '#E11D48' }}
                >
                  <Trash2 className="h-3 w-3" />
                  Delete
                </button>
                <button
                  type="button"
                  title="Clear selection"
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
            onDragOver={(e) => handleDragOverTarget(e, '__root__')}
            onDragLeave={(e) => {
              if (e.currentTarget === e.target) setDropTargetId(null);
            }}
            onDrop={(e) => handleDropOnTarget(e, '__root__')}
          >
            {renderTree(null, 0)}
            {dragIds.length > 0 && (
              <div
                className="mt-3 rounded-md border border-dashed px-2.5 py-2 text-center text-[10.5px]"
                style={{
                  borderColor: dropTargetId === '__root__' ? palette.accent : hexWithAlpha(palette.border, 0.9),
                  color: dropTargetId === '__root__' ? palette.accent : palette.muted,
                }}
              >
                Drop here to move {dragIds.length > 1 ? `${dragIds.length} items` : 'item'} to root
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
            <span className="tabular-nums" style={{ color: palette.muted }}>
              {files.length} files
            </span>
          </div>

          {/* Right-Click Context Menu */}
          {contextMenu && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="fixed z-50 w-44 overflow-hidden rounded-lg py-1 text-xs shadow-2xl"
              style={{
                left: `${contextMenu.x}px`,
                top: `${contextMenu.y}px`,
                backgroundColor: palette.sidebarBg,
                border: `1px solid ${palette.border}`,
              }}
            >
              {contextMenu.node.kind === 'folder' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setExpanded((p) => ({ ...p, [contextMenu.node.id]: true }));
                      onRequestCreate('file', contextMenu.node.id);
                      setContextMenu(null);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left hover:opacity-100"
                    style={{ color: palette.text }}
                  >
                    <FilePlus2 className="h-3.5 w-3.5" style={{ color: palette.accent }} />
                    New File Here
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExpanded((p) => ({ ...p, [contextMenu.node.id]: true }));
                      onRequestCreate('folder', contextMenu.node.id);
                      setContextMenu(null);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left hover:opacity-100"
                    style={{ color: palette.text }}
                  >
                    <FolderPlus className="h-3.5 w-3.5" style={{ color: palette.highlight }} />
                    New Folder Here
                  </button>
                </>
              )}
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
                placeholder="Search Python, TS, comments, [[links]]..."
                className="w-full bg-transparent text-xs outline-none"
                style={{ color: palette.text }}
              />
            </div>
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
    </aside>
  );
};
