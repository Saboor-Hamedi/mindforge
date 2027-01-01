/**
 * @file src/components/ExplorerSidebar.tsx
 * @description Main Explorer sidebar component for MindForge IDE.
 * Coordinates view switching (Files / Search / DB / Git / Tests), keyboard navigation,
 * smart large-repo folder expansion, virtualized tree scrolling, and Tauri-safe drag-and-drop.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import {
  computeInitialExpandedMap,
  handleExplorerTreeKeyDown,
} from '../features/explorer/explorerTreeVirtual';
import {
  ExplorerDragGhost,
  ExplorerFilterBar,
  ExplorerLoadingSkeleton,
  ExplorerResizeHandle,
} from '../features/explorer/ExplorerViewportExtras';
import { useExplorerClipboardPaste } from '../features/explorer/useExplorerClipboardPaste';
import { useExplorerSidebarEffects } from '../features/explorer/useExplorerSidebarEffects';
import { ExplorerMenus } from '../features/explorer/explorerMenus';
import { ExplorerSearchPane } from '../features/explorer/explorerSearch';
import { buildGitignoredIdSet } from '../features/explorer/explorerPolish';
import {
  ExplorerMetadataFooter,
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

  // Smart large-repo folder expansion: compact on large React/Rust repos, fully open on small workspaces.
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    const raw = getAppConfig<unknown>(EXPANDED_STORAGE_KEY, {});
    const saved = raw && typeof raw === 'object' ? (raw as Record<string, boolean>) : {};
    return computeInitialExpandedMap(nodes, saved, activeFileId);
  });

  // Debounce localStorage persistence so rapid folder toggles never block the UI thread.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppConfig(EXPANDED_STORAGE_KEY, expanded);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [expanded]);

  const [focusedFolderId, setFocusedFolderId] = useState<string | null>(null);
  const [treeFilter, setTreeFilter] = useState('');
  const [showFilter, setShowFilter] = useState(false);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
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
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const rowElMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const treeCacheRef = useRef<ExplorerTreeCache | null>(null);

  const { pointerDrag, dropTargetId, suppressNextClickRef, handleRowPointerDown } =
    useExplorerPointerDrag({ nodes, expanded, setExpanded, renamingId, onMoveNodes });

  // Reset transient Explorer state whenever the active workspace root changes.
  const prevRootRef = useRef<string | null | undefined>(workspaceRootPath);
  useEffect(() => {
    if (prevRootRef.current === workspaceRootPath) return;
    prevRootRef.current = workspaceRootPath;
    setFocusedFolderId(null);
    setTreeFilter('');
    setShowFilter(false);
    setLastClickedId(null);
    setInlineCreate(null);
    setCreateDraft('');
    setRenamingId(null);
    setRenameDraft('');
    setContextMenu(null);
    setBodyContextMenu(null);
    setMoreActionsOpen(false);
  }, [workspaceRootPath]);

  // Apply smart expansion defaults whenever new folders enter the workspace tree.
  useEffect(() => {
    setExpanded((prev) => {
      let hasUnseenFolder = false;
      for (const n of nodes) {
        if (n.kind === 'folder' && prev[n.id] === undefined) {
          hasUnseenFolder = true;
          break;
        }
      }
      return hasUnseenFolder ? computeInitialExpandedMap(nodes, prev, activeFileId) : prev;
    });
  }, [nodes, activeFileId]);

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
  const rowHeightPx = sidebarLineHeight + 5;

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

  /** Scrolls either the mounted DOM row or the virtualized container offset to reveal `nodeId`. */
  const scrollToNode = useCallback(
    (nodeId: string, block: 'center' | 'nearest' = 'center') => {
      const el = rowElMapRef.current.get(nodeId);
      if (el) {
        el.scrollIntoView({ block, behavior: block === 'center' ? 'smooth' : 'auto' });
        return;
      }
      const container = scrollContainerRef.current;
      if (!container) return;
      const idx = visibleFlatNodes.findIndex((n) => n.id === nodeId);
      if (idx < 0) return;
      const targetTop = idx * rowHeightPx;
      container.scrollTop =
        block === 'center'
          ? Math.max(0, targetTop - Math.floor(container.clientHeight / 2))
          : targetTop;
    },
    [visibleFlatNodes, rowHeightPx]
  );

  const { revealActiveFile, startResize } = useExplorerSidebarEffects({
    width,
    activeFileId,
    focusedFolderId,
    renamingId,
    inlineCreate,
    contextMenu,
    bodyContextMenu,
    nodesById,
    renameInputRef,
    createInputRef,
    onResizeWidth,
    onStatusToast,
    scrollToNode,
    setExpanded,
    setFocusedFolderId,
    setLastClickedId,
    setRenamingId,
    setInlineCreate,
    setCreateDraft,
    setContextMenu,
    setBodyContextMenu,
    setShowFilter,
    setTreeFilter,
    setResizing,
  });

  const anyFolderExpanded = useMemo(
    () => visibleNodes.some((n) => n.kind === 'folder' && (expanded[n.id] ?? true)),
    [visibleNodes, expanded]
  );
  const draggingIdSet = useMemo(
    () => (pointerDrag?.active ? new Set(pointerDrag.ids) : new Set<string>()),
    [pointerDrag]
  );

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

  const handleExplorerPaste = useExplorerClipboardPaste({
    view,
    focusedFolderId,
    nodes,
    onCreateNode,
    setExpanded,
    onStatusToast,
  });

  if (!open) return null;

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

  const handleRowClick = (_e: React.MouseEvent, node: WorkspaceNode) => {
    if (suppressNextClickRef.current || renamingId === node.id) return;
    setLastClickedId(node.id);
    if (node.kind === 'folder') {
      setFocusedFolderId(node.id);
      toggleFolder(node.id);
    } else {
      setFocusedFolderId(node.parentId);
      onSelectFile(node.id);
    }
  };

  const focusedFolderName = focusedFolderId ? nodesById.get(focusedFolderId)?.name ?? null : null;

  return (
    <aside
      tabIndex={0}
      onPaste={handleExplorerPaste}
      onKeyDown={(e) =>
        handleExplorerTreeKeyDown({
          e,
          view,
          renamingId,
          hasInlineCreate: Boolean(inlineCreate),
          visibleFlatNodes,
          lastClickedId,
          activeFileId,
          expanded,
          childrenByParent,
          nodesById,
          setLastClickedId,
          setExpanded,
          setFocusedFolderId,
          toggleFolder,
          onSelectFile,
          scrollToNode,
          startInlineRename,
        })
      }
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
            <ExplorerFilterBar
              value={treeFilter}
              palette={palette}
              onChange={setTreeFilter}
              onClose={() => setShowFilter(false)}
            />
          )}

          <div
            ref={scrollContainerRef}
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
              <ExplorerLoadingSkeleton />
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
                scrollContainerRef={scrollContainerRef}
                rowElMapRef={rowElMapRef}
                onRowClick={handleRowClick}
                onRowPointerDown={handleRowPointerDown}
                onRowContextMenu={(e, node) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setBodyContextMenu(null);
                  setContextMenu({ node, x: e.clientX, y: e.clientY });
                }}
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
        <ExplorerDragGhost
          x={pointerDrag.x}
          y={pointerDrag.y}
          label={pointerDrag.label}
          palette={palette}
        />
      )}

      {onResizeWidth && (
        <ExplorerResizeHandle
          resizing={resizing}
          palette={palette}
          onPointerDown={startResize}
          onResetWidth={() => onResizeWidth(228)}
        />
      )}
    </aside>
  );
});

ExplorerSidebar.displayName = 'ExplorerSidebar';
