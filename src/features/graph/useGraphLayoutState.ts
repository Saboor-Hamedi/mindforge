/**
 * @file src/features/graph/useGraphLayoutState.ts
 * @description Manages excluded-aware graph topology (offloaded to the Web Worker),
 * Barnes-Hut pre-warm placement, layout mode morphing, camera fitting, and preference persistence.
 */
import { MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileWithPath, WorkspaceNode } from '../../types';
import { buildNodePathMap } from '../../utils/workspace';
import {
  filterVisibleFiles,
  filterVisibleNodes,
  filterWorkspaceUserFiles,
  filterWorkspaceUserNodes,
  isPathExcluded,
} from '../../utils/excludeFilter';
import { isBinaryOrDataUriFile } from '../agent/mentorMemory';
import { BarnesHutEngine, computeSmartCameraFit, SpatialHashGrid } from './utils';
import {
  ActiveGraph,
  buildActiveGraph,
  buildGraphTopology,
  computeStructuredTargets,
  GraphEdgeKind,
  GraphLayoutMode,
  GraphNode,
  GraphTopology,
  summarizeProjectProfile,
} from './graphTopology';
import { GraphColorBy, GraphNodeFilter } from './graphAnalysis';
import {
  graphWorkspaceKey,
  loadGraphPrefs,
  saveGraphPrefs,
} from './graphPersistence';
import { GraphSimState } from './graphRenderLoop';
import { buildGraphTopologyAsync } from '../../workers/workspaceIndexClient';

export const GRAPH_MIN_SCALE = 0.02;
export const GRAPH_MAX_SCALE = 5.0;

interface FilteredWorkspaceInput {
  prunedNodes: WorkspaceNode[];
  visibleFiles: FileWithPath[];
  pathMap: Map<string, string>;
  excludedCount: number;
}

function filterGraphWorkspaceInput(
  nodes: WorkspaceNode[],
  files: FileWithPath[],
  excludePatterns: string[]
): FilteredWorkspaceInput {
  const pathMap = buildNodePathMap(nodes);
  const userNodes = filterWorkspaceUserNodes(nodes, pathMap);
  const filteredNodes = filterVisibleNodes(userNodes, excludePatterns, pathMap);
  const visibleNodeIdSet = new Set<string>();
  const nodeById = new Map<string, WorkspaceNode>();
  for (const n of filteredNodes) {
    visibleNodeIdSet.add(n.id);
    nodeById.set(n.id, n);
  }

  const userFiles = filterWorkspaceUserFiles(files);
  const visibleFiles = filterVisibleFiles(userFiles, excludePatterns).filter((f) => {
    if (!visibleNodeIdSet.has(f.id)) return false;
    const mappedPath = pathMap.get(f.id);
    if (mappedPath && isPathExcluded(mappedPath, excludePatterns)) return false;
    return !isBinaryOrDataUriFile(f.path, f.content);
  });

  // Keep ONLY non-excluded folders that have at least one visible, non-excluded file descendant
  const keepIds = new Set<string>();
  for (const f of visibleFiles) {
    keepIds.add(f.id);
    let pid = f.parentId ?? null;
    let guard = 0;
    while (pid && guard < 64) {
      if (keepIds.has(pid)) break;
      const parent = nodeById.get(pid);
      if (!parent) break;
      keepIds.add(pid);
      pid = parent.parentId ?? null;
      guard++;
    }
  }
  const prunedNodes = filteredNodes.filter((n) => n.kind !== 'folder' || keepIds.has(n.id));
  return {
    prunedNodes,
    visibleFiles,
    pathMap,
    excludedCount: Math.max(0, userNodes.length - filteredNodes.length),
  };
}

export interface UseGraphLayoutStateParams {
  isActive: boolean;
  nodes: WorkspaceNode[];
  files: FileWithPath[];
  excludePatterns: string[];
  workspaceRootPath?: string | null;
  highlightColor: string;
  disabledLayers: Set<GraphEdgeKind>;
  collapsedFolderIds: Set<string>;
  layoutMode: GraphLayoutMode;
  colorBy: GraphColorBy;
  sidebarOpen: boolean;
  pinnedIds: Set<string>;
  resetTick: number;
  containerRef: MutableRefObject<HTMLDivElement | null>;
  simRef: MutableRefObject<GraphSimState>;
  barnesHutRef: MutableRefObject<BarnesHutEngine | null>;
  spatialHashRef: MutableRefObject<SpatialHashGrid | null>;
  layoutModeRef: MutableRefObject<GraphLayoutMode>;
  colorByRef: MutableRefObject<GraphColorBy>;
  sidebarOpenRef: MutableRefObject<boolean>;
  pinnedIdsRef: MutableRefObject<Set<string>>;
  collapsedFolderIdsRef: MutableRefObject<Set<string>>;
  wakeLoop: () => void;
  setLayoutMode: (m: GraphLayoutMode) => void;
  setColorBy: (c: GraphColorBy) => void;
  setSidebarOpen: (open: boolean) => void;
  setPinnedIds: (next: Set<string>) => void;
  setCollapsedFolderIds: (next: Set<string>) => void;
  setSelectedId: (id: string | null) => void;
  setBlastMode: (on: boolean) => void;
  setPathStartId: (id: string | null) => void;
  setPathEndId: (id: string | null) => void;
  setNodeFilter: (f: GraphNodeFilter) => void;
}

export function useGraphLayoutState(params: UseGraphLayoutStateParams) {
  const {
    isActive,
    nodes,
    files,
    excludePatterns,
    workspaceRootPath,
    highlightColor,
    disabledLayers,
    collapsedFolderIds,
    layoutMode,
    colorBy,
    sidebarOpen,
    pinnedIds,
    resetTick,
    containerRef,
    simRef,
    barnesHutRef,
    spatialHashRef,
    layoutModeRef,
    colorByRef,
    sidebarOpenRef,
    pinnedIdsRef,
    collapsedFolderIdsRef,
    wakeLoop,
    setLayoutMode,
    setColorBy,
    setSidebarOpen,
    setPinnedIds,
    setCollapsedFolderIds,
    setSelectedId,
    setBlastMode,
    setPathStartId,
    setPathEndId,
    setNodeFilter,
  } = params;

  const initialPrefs = useMemo(() => loadGraphPrefs(workspaceRootPath), [workspaceRootPath]);
  const initialHighlightRef = useRef(highlightColor);
  const workspaceRootPathRef = useRef(workspaceRootPath);
  workspaceRootPathRef.current = workspaceRootPath;

  const needsFitRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const lastWsKeyRef = useRef<string>(graphWorkspaceKey(workspaceRootPath));
  const pendingSavedCamRef = useRef<{ camX: number; camY: number; scale: number } | null>(
    initialPrefs &&
      typeof initialPrefs.camX === 'number' &&
      typeof initialPrefs.camY === 'number' &&
      typeof initialPrefs.scale === 'number'
      ? { camX: initialPrefs.camX, camY: initialPrefs.camY, scale: initialPrefs.scale }
      : null
  );
  const pendingSavedPositionsRef = useRef<Record<string, [number, number]> | null>(
    initialPrefs?.positions ?? null
  );

  // Freeze workspace snapshot while graph tab is hidden so editor typing never re-parses topology.
  const frozenInputRef = useRef({ nodes, files, excludePatterns });
  if (isActive) {
    frozenInputRef.current = { nodes, files, excludePatterns };
  }
  const activeNodesInput = frozenInputRef.current.nodes;
  const activeFilesInput = frozenInputRef.current.files;
  const activeExcludeInput = frozenInputRef.current.excludePatterns;

  const filteredInput = useMemo(
    () => filterGraphWorkspaceInput(activeNodesInput, activeFilesInput, activeExcludeInput),
    [activeNodesInput, activeFilesInput, activeExcludeInput]
  );

  // Compute an instant initial topology synchronously on mount so first paint has zero blank frame,
  // then offload all subsequent topology + profile rebuilds to the Web Worker.
  const [topoState, setTopoState] = useState<{
    fullTopology: GraphTopology;
    projectProfile: { title: string; subtitle: string };
  }>(() => ({
    fullTopology: buildGraphTopology(
      filteredInput.prunedNodes,
      filteredInput.visibleFiles,
      filteredInput.prunedNodes,
      initialHighlightRef.current,
      filteredInput.pathMap
    ),
    projectProfile: summarizeProjectProfile(filteredInput.visibleFiles),
  }));

  const isFirstTopoRunRef = useRef(true);
  const topoReqIdRef = useRef(0);
  useEffect(() => {
    if (isFirstTopoRunRef.current) {
      isFirstTopoRunRef.current = false;
      return;
    }
    const reqId = ++topoReqIdRef.current;
    let cancelled = false;
    void buildGraphTopologyAsync(
      filteredInput.prunedNodes,
      filteredInput.visibleFiles,
      initialHighlightRef.current,
      filteredInput.pathMap
    ).then((res) => {
      if (cancelled || reqId !== topoReqIdRef.current) return;
      setTopoState({ fullTopology: res.topology, projectProfile: res.projectProfile });
    });
    return () => {
      cancelled = true;
    };
  }, [filteredInput]);

  const { fullTopology, projectProfile } = topoState;
  const graph: ActiveGraph = useMemo(
    () => buildActiveGraph(fullTopology, disabledLayers, collapsedFolderIds),
    [fullTopology, disabledLayers, collapsedFolderIds]
  );

  const graphRef = useRef(graph);
  graphRef.current = graph;
  const posByIdRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const prevGraphNodesRef = useRef<GraphNode[]>(graph.nodes);
  const prevLayoutModeRef = useRef<GraphLayoutMode>(layoutMode);

  const schedulePersistPrefs = useCallback((immediate = false) => {
    const flush = () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const sim = simRef.current;
      const positions: Record<string, [number, number]> = {};
      if (layoutModeRef.current === 'force') {
        posByIdRef.current.forEach((coord, id) => {
          positions[id] = [coord.x, coord.y];
        });
      }
      saveGraphPrefs(workspaceRootPathRef.current, {
        camX: Math.round(sim.targetCamX * 10) / 10,
        camY: Math.round(sim.targetCamY * 10) / 10,
        scale: Math.round(sim.targetScale * 1000) / 1000,
        layoutMode: layoutModeRef.current,
        colorBy: colorByRef.current,
        sidebarOpen: sidebarOpenRef.current,
        pinnedIds: Array.from(pinnedIdsRef.current),
        collapsedFolderIds: Array.from(collapsedFolderIdsRef.current),
        positions,
      });
    };
    if (immediate) {
      flush();
      return;
    }
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(flush, 320);
  }, [colorByRef, collapsedFolderIdsRef, layoutModeRef, pinnedIdsRef, sidebarOpenRef, simRef]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  // Sync saved preferences when switching workspace roots.
  useEffect(() => {
    const wsKey = graphWorkspaceKey(workspaceRootPath);
    if (lastWsKeyRef.current === wsKey) return;
    lastWsKeyRef.current = wsKey;
    const saved = loadGraphPrefs(workspaceRootPath);
    const nextLayout = saved?.layoutMode ?? 'radial';
    prevLayoutModeRef.current = nextLayout;
    setLayoutMode(nextLayout);
    setColorBy(saved?.colorBy ?? 'folder');
    setSidebarOpen(saved?.sidebarOpen ?? false);
    setPinnedIds(new Set(saved?.pinnedIds ?? []));
    setCollapsedFolderIds(new Set(saved?.collapsedFolderIds ?? []));
    setSelectedId(null);
    setBlastMode(false);
    setPathStartId(null);
    setPathEndId(null);
    setNodeFilter('all');
    pendingSavedCamRef.current =
      saved &&
      typeof saved.camX === 'number' &&
      typeof saved.camY === 'number' &&
      typeof saved.scale === 'number'
        ? { camX: saved.camX, camY: saved.camY, scale: saved.scale }
        : null;
    pendingSavedPositionsRef.current = saved?.positions ?? null;
  }, [
    workspaceRootPath,
    setLayoutMode,
    setColorBy,
    setSidebarOpen,
    setPinnedIds,
    setCollapsedFolderIds,
    setSelectedId,
    setBlastMode,
    setPathStartId,
    setPathEndId,
    setNodeFilter,
  ]);

  const fitBounds = useCallback((xs: Float32Array, ys: Float32Array, instant: boolean, extraPad = 84) => {
    const count = xs.length;
    const container = containerRef.current;
    if (count === 0 || !container) {
      needsFitRef.current = true;
      return;
    }
    const rect = container.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) {
      needsFitRef.current = true;
      return;
    }
    const fit = computeSmartCameraFit({
      xs,
      ys,
      nodes: graphRef.current.nodes,
      viewportW: rect.width,
      viewportH: rect.height,
      extraPad,
      minScale: GRAPH_MIN_SCALE,
      maxFitScale: 1.35,
      preferConnectedCore: layoutModeRef.current === 'radial',
    });
    const sim = simRef.current;
    sim.worldBounds = fit.worldBounds;
    sim.targetCamX = fit.camX;
    sim.targetCamY = fit.camY;
    sim.targetScale = fit.scale;
    if (instant) {
      sim.camX = fit.camX;
      sim.camY = fit.camY;
      sim.scale = fit.scale;
    }
    needsFitRef.current = false;
    wakeLoop();
  }, [containerRef, layoutModeRef, simRef, wakeLoop]);

  const snapshotPositions = useCallback(() => {
    const sim = simRef.current;
    const prevNodes = prevGraphNodesRef.current;
    const map = posByIdRef.current;
    const n = Math.min(prevNodes.length, sim.px.length);
    for (let i = 0; i < n; i++) {
      map.set(prevNodes[i].id, { x: sim.px[i], y: sim.py[i] });
    }
  }, [simRef]);

  // Pre-warm layout ONLY when workspace topology or resetTick changes.
  useEffect(() => {
    // Compute deterministic, zero-overlap target positions for all modes (including 'force' / Clusters)
    // so every node starts in rock-solid static equilibrium (`energy = 0`) with zero jitter.
    const activeNodes = graphRef.current.nodes;
    const actCount = activeNodes.length;
    const structured = computeStructuredTargets(layoutModeRef.current, graphRef.current);
    const savedPositions = resetTick === 0 ? pendingSavedPositionsRef.current : null;
    pendingSavedPositionsRef.current = null;

    const actPx = new Float32Array(actCount);
    const actPy = new Float32Array(actCount);
    const actTx = new Float32Array(actCount);
    const actTy = new Float32Array(actCount);
    const actRadii = new Float32Array(actCount);
    const labelPriority = new Int32Array(actCount);
    const posMap = new Map<string, { x: number; y: number }>();

    for (let i = 0; i < actCount; i++) {
      const id = activeNodes[i].id;
      const saved = savedPositions?.[id];
      const useSaved =
        layoutModeRef.current === 'force' &&
        saved &&
        Number.isFinite(saved[0]) &&
        Number.isFinite(saved[1]);
      const x = useSaved ? saved[0] : structured.tx[i];
      const y = useSaved ? saved[1] : structured.ty[i];
      actPx[i] = x;
      actPy[i] = y;
      actTx[i] = x;
      actTy[i] = y;
      actRadii[i] = activeNodes[i].radius;
      labelPriority[i] = i;
      posMap.set(id, { x, y });
    }
    posByIdRef.current = posMap;

    labelPriority.sort((a, b) => {
      const ae = activeNodes[a].isEntry ? 1 : 0;
      const be = activeNodes[b].isEntry ? 1 : 0;
      if (ae !== be) return be - ae;
      return activeNodes[b].degree - activeNodes[a].degree;
    });

    prevGraphNodesRef.current = activeNodes;
    const sim = simRef.current;
    sim.px = actPx;
    sim.py = actPy;
    sim.tx = actTx;
    sim.ty = actTy;
    sim.radialRings = structured.radialRings;
    sim.layerBands = structured.layerBands;
    sim.vx = new Float32Array(actCount);
    sim.vy = new Float32Array(actCount);
    sim.radii = actRadii;
    sim.labelPriority = labelPriority;
    sim.energy = 0;
    sim.hoveredIdx = -1;
    sim.dragIdx = -1;
    spatialHashRef.current?.rebuild(actPx, actPy, actCount);

    const savedCam = resetTick === 0 ? pendingSavedCamRef.current : null;
    pendingSavedCamRef.current = null;
    if (savedCam && actCount > 0) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < actCount; i++) {
        if (actPx[i] < minX) minX = actPx[i];
        if (actPx[i] > maxX) maxX = actPx[i];
        if (actPy[i] < minY) minY = actPy[i];
        if (actPy[i] > maxY) maxY = actPy[i];
      }
      sim.worldBounds = { minX: minX - 80, maxX: maxX + 80, minY: minY - 80, maxY: maxY + 80 };
      const clampedScale = Math.max(GRAPH_MIN_SCALE, Math.min(GRAPH_MAX_SCALE, savedCam.scale));
      sim.camX = sim.targetCamX = savedCam.camX;
      sim.camY = sim.targetCamY = savedCam.camY;
      sim.scale = sim.targetScale = clampedScale;
      needsFitRef.current = false;
      wakeLoop();
    } else {
      fitBounds(actPx, actPy, true, 84);
    }
  }, [fullTopology, resetTick, spatialHashRef, layoutModeRef, simRef, fitBounds, wakeLoop]);

  useEffect(() => {
    if (!isActive || !needsFitRef.current) return;
    const sim = simRef.current;
    if (sim.px.length > 0) fitBounds(sim.px, sim.py, true, 84);
  }, [isActive, simRef, fitBounds]);

  // Project layer toggles & folder collapses onto deterministic positions cleanly.
  useEffect(() => {
    const sim = simRef.current;
    const prevNodes = prevGraphNodesRef.current;
    const nextNodes = graph.nodes;
    if (prevNodes === nextNodes) return;

    const prevHoveredId =
      sim.hoveredIdx >= 0 && sim.hoveredIdx < prevNodes.length ? prevNodes[sim.hoveredIdx]?.id ?? null : null;

    snapshotPositions();
    const posMap = posByIdRef.current;
    const count = nextNodes.length;
    const structured = computeStructuredTargets(layoutModeRef.current, graph);
    const px = new Float32Array(count);
    const py = new Float32Array(count);
    const radii = new Float32Array(count);
    const labelPriority = new Int32Array(count);

    for (let i = 0; i < count; i++) {
      const p = posMap.get(nextNodes[i].id);
      px[i] = p ? p.x : structured.tx[i];
      py[i] = p ? p.y : structured.ty[i];
      radii[i] = nextNodes[i].radius;
      labelPriority[i] = i;
    }
    labelPriority.sort((a, b) => {
      const ae = nextNodes[a].isEntry ? 1 : 0;
      const be = nextNodes[b].isEntry ? 1 : 0;
      if (ae !== be) return be - ae;
      return nextNodes[b].degree - nextNodes[a].degree;
    });

    prevGraphNodesRef.current = nextNodes;
    sim.px = px;
    sim.py = py;
    sim.tx = structured.tx;
    sim.ty = structured.ty;
    sim.radialRings = structured.radialRings;
    sim.layerBands = structured.layerBands;
    sim.vx = new Float32Array(count);
    sim.vy = new Float32Array(count);
    sim.radii = radii;
    sim.labelPriority = labelPriority;
    sim.energy = 0.65;
    sim.dragIdx = -1;
    sim.hoveredIdx = prevHoveredId ? (graph.idxMap.get(prevHoveredId) ?? -1) : -1;
    spatialHashRef.current?.rebuild(px, py, count);
    wakeLoop();
  }, [graph, layoutModeRef, simRef, spatialHashRef, snapshotPositions, wakeLoop]);

  useEffect(() => {
    if (prevLayoutModeRef.current === layoutMode) return;
    prevLayoutModeRef.current = layoutMode;
    const sim = simRef.current;
    const structured = computeStructuredTargets(layoutMode, graphRef.current);
    sim.tx = structured.tx;
    sim.ty = structured.ty;
    sim.radialRings = structured.radialRings;
    sim.layerBands = structured.layerBands;
    sim.energy = 0.85;
    fitBounds(structured.tx, structured.ty, false, layoutMode === 'hierarchy' ? 110 : 120);
    schedulePersistPrefs();
  }, [layoutMode, simRef, fitBounds, schedulePersistPrefs]);

  const isFirstPrefMountRef = useRef(true);
  useEffect(() => {
    if (isFirstPrefMountRef.current) {
      isFirstPrefMountRef.current = false;
      return;
    }
    schedulePersistPrefs();
  }, [colorBy, sidebarOpen, pinnedIds, collapsedFolderIds, schedulePersistPrefs]);

  const clearPendingSavedLayout = useCallback(() => {
    pendingSavedCamRef.current = null;
    pendingSavedPositionsRef.current = null;
  }, []);

  return {
    fullTopology,
    projectProfile,
    graph,
    graphRef,
    excludedCount: filteredInput.excludedCount,
    fitBounds,
    snapshotPositions,
    schedulePersistPrefs,
    clearPendingSavedLayout,
  };
}
