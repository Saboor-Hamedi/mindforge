/**
 * @file src/components/KnowledgeGraphView.tsx
 * @description Lean, high-performance WebGL + Canvas knowledge graph orchestrator.
 * Features a full-bleed canvas with an on-demand GPU render loop, Web Worker topology
 * indexing, right-click node quick actions, and a floating right overlay sidebar
 * that NEVER pushes or resizes the canvas.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanelRightOpen, Route, X } from 'lucide-react';
import { FileWithPath, ThemePalette, WorkspaceNode } from '../types';
import { hexWithAlpha } from '../data/themes';
import { extractFileSymbols } from '../utils/workspace';
import { BarnesHutEngine, LabelOccupancyGrid, SpatialHashGrid } from '../utils/graphSpatial';
import { GraphEdgeKind, GraphLayoutMode, GraphNode } from '../features/graph/graphTopology';
import {
  buildFolderColorMap,
  computeBlastRadius,
  computeDependencyMetrics,
  detectCycleMembers,
  findShortestPath,
  GraphColorBy,
  GraphNodeFilter,
  resolveNodeColor,
} from '../features/graph/graphAnalysis';
import { exportGraphPng, exportGraphSvg, loadGraphPrefs } from '../features/graph/graphPersistence';
import { GraphRenderLoopHandle, GraphSimState, startGraphRenderLoop } from '../features/graph/graphRenderLoop';
import { createInitialGraphSimState } from '../features/graph/graphRenderTypes';
import { GraphSidebar, GraphSidebarTab } from '../features/graph/GraphSidebar';
import { GraphContextMenu, GraphContextMenuState } from '../features/graph/GraphContextMenu';
import { GRAPH_MAX_SCALE, GRAPH_MIN_SCALE, useGraphLayoutState } from '../features/graph/useGraphLayoutState';
import { useGraphPointerInteraction } from '../features/graph/useGraphPointerInteraction';
import '../features/graph/css/graph.css';

interface KnowledgeGraphViewProps {
  isActive?: boolean;
  nodes: WorkspaceNode[];
  files: FileWithPath[];
  activeFileId: string | null;
  workspaceRootPath?: string | null;
  gitStatusByPath?: Record<string, 'M' | 'A' | 'D' | 'U'>;
  excludePatterns?: string[];
  graphSplitOpen?: boolean;
  onToggleGraphSplit?: () => void;
  onExcludePath?: (relPath: string) => void;
  palette: ThemePalette;
  fontFamily: string;
  onOpenFile: (id: string) => void;
  onOpenFileInBackground?: (id: string) => void;
  onOpenFolder?: (folderId: string) => void;
  onClose: () => void;
}

export const KnowledgeGraphView: React.FC<KnowledgeGraphViewProps> = ({
  isActive = true,
  nodes,
  files,
  activeFileId,
  workspaceRootPath,
  gitStatusByPath,
  excludePatterns = [],
  graphSplitOpen = false,
  onToggleGraphSplit,
  onExcludePath,
  palette,
  fontFamily,
  onOpenFile,
  onOpenFileInBackground,
  onClose,
}) => {
  const initialPrefs = useMemo(() => loadGraphPrefs(workspaceRootPath), [workspaceRootPath]);

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => initialPrefs?.sidebarOpen ?? false);
  const [sidebarTab, setSidebarTab] = useState<GraphSidebarTab>('controls');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Start with clean file-to-file dependency links (Imports/Links/Schema) so first open is
  // crisp and readable; Folders & Calls can be toggled on at any time without burying nodes.
  const [disabledLayers, setDisabledLayers] = useState<Set<GraphEdgeKind>>(
    () => new Set<GraphEdgeKind>(['structure', 'symbol'])
  );
  const [layoutMode, setLayoutMode] = useState<GraphLayoutMode>(() => initialPrefs?.layoutMode ?? 'radial');
  const [colorBy, setColorBy] = useState<GraphColorBy>(() => initialPrefs?.colorBy ?? 'folder');
  const [nodeFilter, setNodeFilter] = useState<GraphNodeFilter>('all');
  const [flowEnabled, setFlowEnabled] = useState(false);
  const [showHulls, setShowHulls] = useState(true);
  const [hopDepth, setHopDepth] = useState<1 | 2>(1);
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(() => new Set(initialPrefs?.pinnedIds ?? []));
  const [collapsedFolderIds, setCollapsedFolderIds] = useState<Set<string>>(
    () => new Set(initialPrefs?.collapsedFolderIds ?? [])
  );
  const [blastMode, setBlastMode] = useState(false);
  const [pathStartId, setPathStartId] = useState<string | null>(null);
  const [pathEndId, setPathEndId] = useState<string | null>(null);
  const [resetTick, setResetTick] = useState(0);
  const [contextMenu, setContextMenu] = useState<GraphContextMenuState | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const edgeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const zoomLabelRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const loopHandleRef = useRef<GraphRenderLoopHandle | null>(null);

  const simRef = useRef<GraphSimState>(createInitialGraphSimState());
  const barnesHutRef = useRef<BarnesHutEngine | null>(null);
  if (!barnesHutRef.current) barnesHutRef.current = new BarnesHutEngine();
  const spatialHashRef = useRef<SpatialHashGrid | null>(null);
  if (!spatialHashRef.current) spatialHashRef.current = new SpatialHashGrid(84);
  const labelGridRef = useRef<LabelOccupancyGrid | null>(null);
  if (!labelGridRef.current) labelGridRef.current = new LabelOccupancyGrid();

  const paletteRef = useRef(palette); paletteRef.current = palette;
  const searchRef = useRef(search); searchRef.current = search;
  const activeFileIdRef = useRef(activeFileId); activeFileIdRef.current = activeFileId;
  const fontFamilyRef = useRef(fontFamily); fontFamilyRef.current = fontFamily;
  const layoutModeRef = useRef<GraphLayoutMode>(layoutMode); layoutModeRef.current = layoutMode;
  const flowEnabledRef = useRef(flowEnabled); flowEnabledRef.current = flowEnabled;
  const showHullsRef = useRef(showHulls); showHullsRef.current = showHulls;
  const hopDepthRef = useRef<1 | 2>(hopDepth); hopDepthRef.current = hopDepth;
  const pinnedIdsRef = useRef<Set<string>>(pinnedIds); pinnedIdsRef.current = pinnedIds;
  const collapsedFolderIdsRef = useRef<Set<string>>(collapsedFolderIds); collapsedFolderIdsRef.current = collapsedFolderIds;
  const sidebarOpenRef = useRef<boolean>(sidebarOpen); sidebarOpenRef.current = sidebarOpen;
  const colorByRef = useRef<GraphColorBy>(colorBy); colorByRef.current = colorBy;
  const nodeFilterRef = useRef<GraphNodeFilter>(nodeFilter); nodeFilterRef.current = nodeFilter;
  const gitStatusByPathRef = useRef(gitStatusByPath); gitStatusByPathRef.current = gitStatusByPath;
  const isActiveRef = useRef<boolean>(isActive); isActiveRef.current = isActive;

  const wakeLoop = useCallback(() => {
    loopHandleRef.current?.wake();
  }, []);

  const {
    fullTopology, projectProfile, graph, graphRef, excludedCount,
    fitBounds, snapshotPositions, schedulePersistPrefs, clearPendingSavedLayout,
  } = useGraphLayoutState({
    isActive, nodes, files, excludePatterns, workspaceRootPath,
    highlightColor: palette.highlight, disabledLayers, collapsedFolderIds,
    layoutMode, colorBy, sidebarOpen, pinnedIds, resetTick, containerRef,
    simRef, barnesHutRef, spatialHashRef, layoutModeRef, colorByRef,
    sidebarOpenRef, pinnedIdsRef, collapsedFolderIdsRef, wakeLoop,
    setLayoutMode, setColorBy, setSidebarOpen, setPinnedIds, setCollapsedFolderIds,
    setSelectedId, setBlastMode, setPathStartId, setPathEndId, setNodeFilter,
  });

  const cycleInfo = useMemo(() => detectCycleMembers(graph), [graph]);
  const depMetrics = useMemo(
    () => computeDependencyMetrics(graph, fullTopology.rawEdges),
    [graph, fullTopology.rawEdges]
  );
  const pathResult = useMemo(
    () => (pathStartId && pathEndId ? findShortestPath(graph, pathStartId, pathEndId) : null),
    [graph, pathStartId, pathEndId]
  );
  const blastResult = useMemo(
    () => (blastMode && selectedId ? computeBlastRadius(graph, selectedId) : null),
    [graph, blastMode, selectedId]
  );

  const cycleNodeIdsRef = useRef<Set<string>>(cycleInfo.nodeIds); cycleNodeIdsRef.current = cycleInfo.nodeIds;
  const cycleEdgeIdsRef = useRef<Set<string>>(cycleInfo.edgeIds); cycleEdgeIdsRef.current = cycleInfo.edgeIds;
  const hotspotIdsRef = useRef<Set<string>>(depMetrics.hotspotIds); hotspotIdsRef.current = depMetrics.hotspotIds;
  const orphanIdsRef = useRef<Set<string>>(depMetrics.orphanIds); orphanIdsRef.current = depMetrics.orphanIds;
  const pathNodeIdsRef = useRef<Set<string>>(pathResult?.nodeIds ?? new Set()); pathNodeIdsRef.current = pathResult?.nodeIds ?? new Set();
  const pathEdgeIdsRef = useRef<Set<string>>(pathResult?.edgeIds ?? new Set()); pathEdgeIdsRef.current = pathResult?.edgeIds ?? new Set();
  const pathOrderRef = useRef<string[]>(pathResult?.orderedNodeIds ?? []); pathOrderRef.current = pathResult?.orderedNodeIds ?? [];
  const blastModeRef = useRef<boolean>(blastMode); blastModeRef.current = blastMode;
  const blastNodeIdsRef = useRef<Set<string>>(blastResult?.affectedNodeIds ?? new Set()); blastNodeIdsRef.current = blastResult?.affectedNodeIds ?? new Set();
  const blastEdgeIdsRef = useRef<Set<string>>(blastResult?.affectedEdgeIds ?? new Set()); blastEdgeIdsRef.current = blastResult?.affectedEdgeIds ?? new Set();

  useEffect(() => {
    wakeLoop();
  }, [
    isActive, graph, palette, fontFamily, search, selectedId, activeFileId,
    layoutMode, colorBy, nodeFilter, flowEnabled, showHulls, hopDepth,
    pinnedIds, blastMode, pathResult, gitStatusByPath, sidebarOpen, wakeLoop,
  ]);

  useEffect(() => {
    simRef.current.selectedIdx = selectedId ? (graph.idxMap.get(selectedId) ?? -1) : -1;
    wakeLoop();
  }, [selectedId, graph.idxMap, wakeLoop]);

  useEffect(() => {
    if (selectedId && !fullTopology.nodeIndex.has(selectedId)) {
      setSelectedId(null);
      setBlastMode(false);
    }
    if (pathStartId && !fullTopology.nodeIndex.has(pathStartId)) {
      setPathStartId(null);
      setPathEndId(null);
    } else if (pathEndId && !fullTopology.nodeIndex.has(pathEndId)) {
      setPathEndId(null);
    }
  }, [fullTopology.nodeIndex, selectedId, pathStartId, pathEndId]);

  useEffect(() => {
    const container = containerRef.current;
    const edgeCanvas = edgeCanvasRef.current;
    const glCanvas = glCanvasRef.current;
    const labelCanvas = labelCanvasRef.current;
    if (!container || !edgeCanvas || !glCanvas || !labelCanvas) return;
    const handle = startGraphRenderLoop({
      container, edgeCanvas, glCanvas, labelCanvas, minimapCanvasRef, zoomLabelRef,
      simRef, barnesHutRef, spatialHashRef, labelGridRef, graphRef, paletteRef,
      searchRef, activeFileIdRef, fontFamilyRef, layoutModeRef, flowEnabledRef,
      showHullsRef, hopDepthRef, pinnedIdsRef, isActiveRef, colorByRef, nodeFilterRef,
      cycleNodeIdsRef, cycleEdgeIdsRef, hotspotIdsRef, orphanIdsRef,
      pathNodeIdsRef, pathEdgeIdsRef, pathOrderRef, blastModeRef,
      blastNodeIdsRef, blastEdgeIdsRef, gitStatusByPathRef,
    });
    loopHandleRef.current = handle;
    return () => {
      loopHandleRef.current = null;
      handle.dispose();
    };
  }, [graphRef]);

  const fitCamera = useCallback(() => {
    const sim = simRef.current;
    fitBounds(sim.px, sim.py, false, layoutModeRef.current === 'hierarchy' ? 110 : 120);
    schedulePersistPrefs();
  }, [fitBounds, schedulePersistPrefs]);

  const focusNodeById = useCallback((id: string) => {
    const idx = graphRef.current.idxMap.get(id);
    if (idx === undefined) return;
    const sim = simRef.current;
    setSelectedId(id);
    sim.targetCamX = sim.px[idx];
    sim.targetCamY = sim.py[idx];
    sim.targetScale = Math.max(sim.targetScale, 1.25);
    wakeLoop();
  }, [graphRef, wakeLoop]);

  const togglePinNode = useCallback((id: string) => {
    setPinnedIds((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }, []);
  const toggleCollapseFolder = useCallback((folderId: string) => {
    setCollapsedFolderIds((prev) => { const next = new Set(prev); if (next.has(folderId)) next.delete(folderId); else next.add(folderId); return next; });
  }, []);
  const handleExpandAllFolders = useCallback(() => setCollapsedFolderIds(new Set()), []);
  const toggleLayer = useCallback((kind: GraphEdgeKind) => {
    setDisabledLayers((prev) => { const next = new Set(prev); if (next.has(kind)) next.delete(kind); else next.add(kind); return next; });
  }, []);
  const handleToggleFlow = useCallback(() => setFlowEnabled((v) => !v), []);
  const handleToggleHulls = useCallback(() => setShowHulls((v) => !v), []);
  const handleToggleBlastMode = useCallback(() => setBlastMode((v) => !v), []);
  const handleOpenSidebar = useCallback(() => setSidebarOpen(true), []);
  const handleCloseSidebar = useCallback(() => setSidebarOpen(false), []);
  const handleCloseContextMenu = useCallback(() => setContextMenu(null), []);
  const handleClearPath = useCallback(() => { setPathStartId(null); setPathEndId(null); }, []);
  const handleStartPathFromSelected = useCallback(() => {
    if (!selectedId) return;
    setBlastMode(false);
    setPathStartId(selectedId);
    setPathEndId(null);
  }, [selectedId]);
  const handleClearSelection = useCallback(() => { setSelectedId(null); setBlastMode(false); }, []);
  const handleZoomIn = useCallback(() => {
    simRef.current.targetScale = Math.min(GRAPH_MAX_SCALE, simRef.current.targetScale * 1.26);
    wakeLoop();
    schedulePersistPrefs();
  }, [schedulePersistPrefs, wakeLoop]);
  const handleZoomOut = useCallback(() => {
    simRef.current.targetScale = Math.max(GRAPH_MIN_SCALE, simRef.current.targetScale * 0.76);
    wakeLoop();
    schedulePersistPrefs();
  }, [schedulePersistPrefs, wakeLoop]);
  const handleResetLayout = useCallback(() => {
    setPinnedIds(new Set());
    setCollapsedFolderIds(new Set());
    setPathStartId(null);
    setPathEndId(null);
    setBlastMode(false);
    clearPendingSavedLayout();
    setResetTick((t) => t + 1);
  }, [clearPendingSavedLayout]);

  const handleExportPng = useCallback(() => {
    if (!edgeCanvasRef.current || !glCanvasRef.current || !labelCanvasRef.current) return;
    exportGraphPng({ edgeCanvas: edgeCanvasRef.current, glCanvas: glCanvasRef.current, labelCanvas: labelCanvasRef.current, bgHex: paletteRef.current.bg });
  }, []);

  const handleExportSvg = useCallback(() => {
    const g = graphRef.current;
    const sim = simRef.current;
    const folderMap = colorByRef.current === 'folder' ? buildFolderColorMap(g) : new Map();
    const coloredNodes = g.nodes.map((n) => ({
      ...n,
      color: resolveNodeColor(n, colorByRef.current, gitStatusByPathRef.current, folderMap).hex,
    }));
    exportGraphSvg({ nodes: coloredNodes, edges: g.edges, px: sim.px, py: sim.py, bgHex: paletteRef.current.bg, textHex: paletteRef.current.text });
  }, [graphRef]);

  const searchMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [] as GraphNode[];
    return graph.nodes.filter((n) => n.label.toLowerCase().includes(q) || n.path.toLowerCase().includes(q));
  }, [search, graph.nodes]);

  const searchMatchesRef = useRef<GraphNode[]>(searchMatches);
  searchMatchesRef.current = searchMatches;
  const searchCycleIdxRef = useRef(0);
  useEffect(() => { searchCycleIdxRef.current = 0; }, [search]);

  const handleSearchSubmit = useCallback(() => {
    const matches = searchMatchesRef.current;
    if (matches.length === 0) return;
    const hit = matches[searchCycleIdxRef.current % matches.length];
    searchCycleIdxRef.current = (searchCycleIdxRef.current + 1) % matches.length;
    if (hit) focusNodeById(hit.id);
  }, [focusNodeById]);

  const handleFocusActiveFile = useCallback(() => {
    if (activeFileIdRef.current) focusNodeById(activeFileIdRef.current);
  }, [focusNodeById]);

  const handleMinimapPan = useCallback(
    (clientX: number, clientY: number, commit: boolean) => {
      const mm = minimapCanvasRef.current;
      if (!mm) return;
      const rect = mm.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const sim = simRef.current;
      const b = sim.worldBounds;
      const spanX = Math.max(120, b.maxX - b.minX);
      const spanY = Math.max(100, b.maxY - b.minY);
      const mScale = Math.min((rect.width - 14) / spanX, (rect.height - 14) / spanY);
      const ox = (rect.width - spanX * mScale) * 0.5;
      const oy = (rect.height - spanY * mScale) * 0.5;
      const nextX = (clientX - rect.left - ox) / mScale + b.minX;
      const nextY = (clientY - rect.top - oy) / mScale + b.minY;
      sim.targetCamX = nextX;
      sim.targetCamY = nextY;
      if (!commit) {
        sim.camX = nextX;
        sim.camY = nextY;
      }
      wakeLoop();
      if (commit) schedulePersistPrefs();
    },
    [schedulePersistPrefs, wakeLoop]
  );

  const pointer = useGraphPointerInteraction({
    isActive, selectedId, pathStartId, pathEndId, containerRef, searchInputRef,
    simRef, graphRef, spatialHashRef, wakeLoop, snapshotPositions, schedulePersistPrefs,
    fitCamera, onClose, onOpenFile, onOpenFileInBackground, toggleCollapseFolder,
    setSelectedId, setBlastMode, setPathStartId, setPathEndId, setSidebarOpen,
    setSidebarTab, setLayoutMode, setContextMenu,
  });

  const selectedNode = useMemo(
    () => (selectedId ? graph.nodes.find((n) => n.id === selectedId) ?? null : null),
    [selectedId, graph.nodes]
  );

  const selectedConnections = useMemo(() => {
    const outgoing: Array<{ node: GraphNode; relation: string; kind: GraphEdgeKind }> = [];
    const incoming: Array<{ node: GraphNode; relation: string; kind: GraphEdgeKind }> = [];
    if (!sidebarOpen || !selectedNode) return { outgoing, incoming };
    for (const e of graph.edges) {
      if (e.from === selectedNode.id) outgoing.push({ node: graph.nodes[e.toIdx], relation: e.relation, kind: e.kind });
      else if (e.to === selectedNode.id) incoming.push({ node: graph.nodes[e.fromIdx], relation: e.relation, kind: e.kind });
    }
    return { outgoing, incoming };
  }, [sidebarOpen, selectedNode, graph]);

  const selectedSymbols = useMemo(
    () => (sidebarOpen && selectedNode?.file ? extractFileSymbols(selectedNode.file.content, selectedNode.file.language).slice(0, 8) : []),
    [sidebarOpen, selectedNode]
  );

  const pathBanner = useMemo<{ text: string; active: boolean } | null>(() => {
    if (!pathStartId) return null;
    const startLabel = graph.nodes.find((n) => n.id === pathStartId)?.label ?? 'node';
    if (!pathEndId) return { text: `Path from ${startLabel} — click a target node`, active: false };
    const endLabel = graph.nodes.find((n) => n.id === pathEndId)?.label ?? 'target';
    if (!pathResult) return { text: `No path found between ${startLabel} and ${endLabel}`, active: false };
    const hops = Math.max(0, pathResult.orderedNodeIds.length - 1);
    return { text: `${startLabel} → ${endLabel} · ${hops} hop${hops === 1 ? '' : 's'}`, active: true };
  }, [pathStartId, pathEndId, pathResult, graph.nodes]);

  const availableLayerOrder = useMemo<GraphEdgeKind[]>(
    () => (['structure', 'import', 'symbol', 'wikilink', 'sql'] as GraphEdgeKind[]).filter((k) => fullTopology.availableKinds.has(k)),
    [fullTopology.availableKinds]
  );

  return (
    <div
      className="relative flex min-h-0 flex-1 overflow-hidden select-none"
      style={{ backgroundColor: palette.bg, fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif" }}
    >
      {/* Full-Bleed Canvas Container (sidebar floats over it and NEVER pushes/resizes it) */}
      <div className="relative flex min-h-0 min-w-0 flex-1">
        <div
          ref={containerRef}
          onPointerEnter={pointer.refreshPointerRect}
          onPointerDown={pointer.handlePointerDown}
          onPointerMove={pointer.handlePointerMove}
          onPointerUp={pointer.handlePointerUp}
          onPointerCancel={pointer.handlePointerCancel}
          onPointerLeave={pointer.handlePointerLeave}
          onContextMenu={pointer.handleContextMenu}
          onDoubleClick={pointer.handleDoubleClick}
          className="mf-graph-stage relative h-full w-full flex-1 cursor-grab active:cursor-grabbing"
          style={{
            backgroundImage: `radial-gradient(${hexWithAlpha(palette.border, 0.28)} 1px, transparent 1px)`,
            backgroundSize: '28px 28px',
          }}
        >
          <canvas ref={edgeCanvasRef} className="mf-graph-canvas-layer pointer-events-none" />
          <canvas ref={glCanvasRef} className="mf-graph-canvas-layer pointer-events-none" />
          <canvas ref={labelCanvasRef} className="mf-graph-canvas-layer pointer-events-none" />

          {graph.nodes.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div className="max-w-xs text-center">
                <div className="text-[13px] font-semibold" style={{ color: palette.text }}>
                  {excludedCount > 0 ? 'All workspace files are excluded' : 'No files to graph yet'}
                </div>
                <p className="mt-1 text-[11.5px] leading-relaxed" style={{ color: palette.muted }}>
                  {excludedCount > 0
                    ? `${excludedCount} hidden item${excludedCount === 1 ? '' : 's'} skipped by your Exclusions rules.`
                    : 'Create or open a workspace with source files to explore its architecture.'}
                </p>
              </div>
            </div>
          )}
        </div>

        {pathBanner && (
          <div
            className="pointer-events-auto absolute top-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-[5px] px-3 py-1.5 text-[11px] font-medium"
            style={{
              backgroundColor: hexWithAlpha(palette.sidebarBg, 0.94),
              border: `1px solid ${hexWithAlpha('#0891B2', 0.48)}`,
              color: palette.isLight ? '#0E7490' : '#67E8F9',
            }}
          >
            <Route className="h-3.5 w-3.5 shrink-0" />
            <span className="whitespace-nowrap">{pathBanner.text}</span>
            <button
              type="button"
              onClick={handleClearPath}
              aria-label="Clear path"
              className="ml-1 cursor-pointer rounded p-0.5 opacity-80 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {!sidebarOpen && (
          <button
            type="button"
            onClick={handleOpenSidebar}
            data-tooltip="Open graph sidebar"
            aria-label="Open graph sidebar"
            className="absolute top-3 right-3 z-20 flex h-8 w-8 cursor-pointer items-center justify-center rounded-[5px] transition-colors hover:bg-[var(--mf-hover)]"
            style={{
              backgroundColor: hexWithAlpha(palette.sidebarBg, 0.94),
              border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
              color: palette.text,
            }}
          >
            <PanelRightOpen className="h-4 w-4" />
          </button>
        )}

        {sidebarOpen && (
          <GraphSidebar
            projectProfile={projectProfile}
            activeTab={sidebarTab}
            onSetActiveTab={setSidebarTab}
            nodeCount={graph.nodes.length}
            edgeCount={graph.edges.length}
            excludedCount={excludedCount}
            cycleCount={cycleInfo.cycleCount}
            hotspotCount={depMetrics.hotspotIds.size}
            orphanCount={depMetrics.orphanIds.size}
            collapsedCount={collapsedFolderIds.size}
            search={search}
            searchMatchCount={searchMatches.length}
            searchInputRef={searchInputRef}
            minimapCanvasRef={minimapCanvasRef}
            zoomLabelRef={zoomLabelRef}
            layoutMode={layoutMode}
            colorBy={colorBy}
            nodeFilter={nodeFilter}
            availableLayerOrder={availableLayerOrder}
            disabledLayers={disabledLayers}
            flowEnabled={flowEnabled}
            showHulls={showHulls}
            hopDepth={hopDepth}
            hasActiveFileNode={Boolean(activeFileId && graph.idxMap.has(activeFileId))}
            graphSplitOpen={graphSplitOpen}
            onToggleGraphSplit={onToggleGraphSplit}
            selectedNode={selectedNode}
            isSelectedPinned={Boolean(selectedNode && pinnedIds.has(selectedNode.id))}
            isSelectedInCycle={Boolean(selectedNode && cycleInfo.nodeIds.has(selectedNode.id))}
            isSelectedFolderCollapsed={Boolean(selectedNode && collapsedFolderIds.has(selectedNode.id))}
            blastMode={blastMode}
            blastCount={Math.max(0, (blastResult?.affectedNodeIds.size ?? 1) - 1)}
            isPathStart={Boolean(selectedNode && pathStartId === selectedNode.id && !pathEndId)}
            outgoing={selectedConnections.outgoing}
            incoming={selectedConnections.incoming}
            symbols={selectedSymbols}
            palette={palette}
            fontFamily={fontFamily}
            onCloseSidebar={handleCloseSidebar}
            onCloseGraph={onClose}
            onSearchChange={setSearch}
            onSearchSubmit={handleSearchSubmit}
            onSetLayoutMode={setLayoutMode}
            onSetColorBy={setColorBy}
            onSetNodeFilter={setNodeFilter}
            onExpandAllFolders={handleExpandAllFolders}
            onToggleLayer={toggleLayer}
            onToggleFlow={handleToggleFlow}
            onToggleHulls={handleToggleHulls}
            onSetHopDepth={setHopDepth}
            onExportPng={handleExportPng}
            onExportSvg={handleExportSvg}
            onMinimapPan={handleMinimapPan}
            onFocusActiveFile={handleFocusActiveFile}
            onZoomIn={handleZoomIn}
            onZoomOut={handleZoomOut}
            onFitCamera={fitCamera}
            onResetLayout={handleResetLayout}
            onTogglePin={togglePinNode}
            onToggleBlastMode={handleToggleBlastMode}
            onStartPathFromSelected={handleStartPathFromSelected}
            onToggleCollapseFolder={toggleCollapseFolder}
            onClearSelection={handleClearSelection}
            onOpenFile={onOpenFile}
            onFocusNode={focusNodeById}
            onExcludePath={onExcludePath}
            onSidebarBodyChange={wakeLoop}
          />
        )}
      </div>

      <GraphContextMenu
        menu={contextMenu}
        isPinned={Boolean(contextMenu && pinnedIds.has(contextMenu.node.id))}
        isFolderCollapsed={Boolean(contextMenu && collapsedFolderIds.has(contextMenu.node.id))}
        palette={palette}
        onClose={handleCloseContextMenu}
        onOpenFile={onOpenFile}
        onOpenFileInBackground={onOpenFileInBackground}
        onTogglePin={togglePinNode}
        onToggleCollapseFolder={toggleCollapseFolder}
        onExcludePath={onExcludePath}
      />
    </div>
  );
};
