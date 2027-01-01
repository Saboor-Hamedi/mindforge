/**
 * @file src/components/KnowledgeGraphView.tsx
 * @description Lean, high-performance WebGL + Canvas knowledge graph orchestrator.
 * Features a pure full-bleed canvas with an on-demand GPU render loop (zero idle
 * CPU/GPU, zero React re-renders on hover/pan/zoom) and a fully collapsible,
 * strictly memoized right sidebar.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanelRightOpen, Route, X } from 'lucide-react';
import { FileWithPath, ThemePalette, WorkspaceNode } from '../types';
import { hexWithAlpha } from '../data/themes';
import { buildNodePathMap, extractFileSymbols } from '../utils/workspace';
import {
  filterVisibleFiles,
  filterVisibleNodes,
  filterWorkspaceUserFiles,
  filterWorkspaceUserNodes,
  isPathExcluded,
} from '../utils/excludeFilter';
import { isBinaryOrDataUriFile } from '../features/agent/mentorMemory';
import { BarnesHutEngine, LabelOccupancyGrid, SpatialHashGrid } from '../utils/graphSpatial';
import {
  buildActiveGraph,
  buildGraphTopology,
  computeStructuredTargets,
  GraphEdgeKind,
  GraphLayoutMode,
  GraphNode,
  summarizeProjectProfile,
} from '../features/graph/graphTopology';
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
import {
  exportGraphPng,
  exportGraphSvg,
  graphWorkspaceKey,
  loadGraphPrefs,
  saveGraphPrefs,
} from '../features/graph/graphPersistence';
import {
  GraphRenderLoopHandle,
  GraphSimState,
  startGraphRenderLoop,
} from '../features/graph/graphRenderLoop';
import { GraphSidebar, GraphSidebarTab } from '../features/graph/GraphSidebar';

interface KnowledgeGraphViewProps {
  isActive?: boolean;
  nodes: WorkspaceNode[];
  files: FileWithPath[];
  activeFileId: string | null;
  workspaceRootPath?: string | null;
  gitStatusByPath?: Record<string, 'M' | 'A' | 'D' | 'U'>;
  excludePatterns?: string[];
  palette: ThemePalette;
  fontFamily: string;
  onOpenFile: (id: string) => void;
  onOpenFileInBackground?: (id: string) => void;
  onOpenFolder?: (folderId: string) => void;
  onClose: () => void;
}

const MIN_SCALE = 0.02;
const MAX_SCALE = 5.0;

const INITIAL_SIM_STATE: GraphSimState = {
  px: new Float32Array(0),
  py: new Float32Array(0),
  tx: new Float32Array(0),
  ty: new Float32Array(0),
  vx: new Float32Array(0),
  vy: new Float32Array(0),
  camX: 0,
  camY: 0,
  scale: 1,
  targetCamX: 0,
  targetCamY: 0,
  targetScale: 1,
  energy: 1,
  hoveredIdx: -1,
  selectedIdx: -1,
  dragIdx: -1,
  dragMoved: false,
  isPanning: false,
  panStartX: 0,
  panStartY: 0,
  panCamX: 0,
  panCamY: 0,
  worldBounds: { minX: -300, maxX: 300, minY: -220, maxY: 220 },
  radii: new Float32Array(0),
  labelPriority: new Int32Array(0),
  radialRings: [],
  layerBands: [],
};

export const KnowledgeGraphView: React.FC<KnowledgeGraphViewProps> = ({
  isActive = true,
  nodes,
  files,
  activeFileId,
  workspaceRootPath,
  gitStatusByPath,
  excludePatterns = [],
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
  const [disabledLayers, setDisabledLayers] = useState<Set<GraphEdgeKind>>(new Set());
  const [layoutMode, setLayoutMode] = useState<GraphLayoutMode>(() => initialPrefs?.layoutMode ?? 'force');
  const [colorBy, setColorBy] = useState<GraphColorBy>(() => initialPrefs?.colorBy ?? 'language');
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

  const containerRef = useRef<HTMLDivElement | null>(null);
  const edgeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const zoomLabelRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const loopHandleRef = useRef<GraphRenderLoopHandle | null>(null);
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
  const initialHighlightRef = useRef(palette.highlight);

  const { visibleFiles, fullTopology, excludedCount } = useMemo(() => {
    const pathMap = buildNodePathMap(activeNodesInput);
    const userNodes = filterWorkspaceUserNodes(activeNodesInput, pathMap);
    const filteredNodes = filterVisibleNodes(userNodes, activeExcludeInput, pathMap);
    const visibleNodeIdSet = new Set<string>();
    const nodeById = new Map<string, WorkspaceNode>();
    for (const n of filteredNodes) {
      visibleNodeIdSet.add(n.id);
      nodeById.set(n.id, n);
    }

    const userFiles = filterWorkspaceUserFiles(activeFilesInput);
    const textVisibleFiles = filterVisibleFiles(userFiles, activeExcludeInput).filter((f) => {
      if (!visibleNodeIdSet.has(f.id)) return false;
      const mappedPath = pathMap.get(f.id);
      if (mappedPath && isPathExcluded(mappedPath, activeExcludeInput)) return false;
      return !isBinaryOrDataUriFile(f.path, f.content);
    });

    // Keep ONLY non-excluded folders that have at least one visible, non-excluded file descendant
    const keepIds = new Set<string>();
    for (const f of textVisibleFiles) {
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
    const topo = buildGraphTopology(prunedNodes, textVisibleFiles, prunedNodes, initialHighlightRef.current, pathMap);
    return {
      visibleFiles: textVisibleFiles,
      fullTopology: topo,
      excludedCount: Math.max(0, userNodes.length - filteredNodes.length),
    };
  }, [activeNodesInput, activeFilesInput, activeExcludeInput]);

  const projectProfile = useMemo(() => summarizeProjectProfile(visibleFiles), [visibleFiles]);
  const graph = useMemo(
    () => buildActiveGraph(fullTopology, disabledLayers, collapsedFolderIds),
    [fullTopology, disabledLayers, collapsedFolderIds]
  );

  const cycleInfo = useMemo(() => detectCycleMembers(graph), [graph]);
  const depMetrics = useMemo(() => computeDependencyMetrics(graph), [graph]);
  const pathResult = useMemo(
    () => (pathStartId && pathEndId ? findShortestPath(graph, pathStartId, pathEndId) : null),
    [graph, pathStartId, pathEndId]
  );
  const blastResult = useMemo(
    () => (blastMode && selectedId ? computeBlastRadius(graph, selectedId) : null),
    [graph, blastMode, selectedId]
  );

  const simRef = useRef<GraphSimState>({ ...INITIAL_SIM_STATE });
  const barnesHutRef = useRef<BarnesHutEngine | null>(null);
  if (!barnesHutRef.current) barnesHutRef.current = new BarnesHutEngine();
  const spatialHashRef = useRef<SpatialHashGrid | null>(null);
  if (!spatialHashRef.current) spatialHashRef.current = new SpatialHashGrid(84);
  const labelGridRef = useRef<LabelOccupancyGrid | null>(null);
  if (!labelGridRef.current) labelGridRef.current = new LabelOccupancyGrid();

  const graphRef = useRef(graph);
  graphRef.current = graph;
  const paletteRef = useRef(palette);
  paletteRef.current = palette;
  const searchRef = useRef(search);
  searchRef.current = search;
  const activeFileIdRef = useRef(activeFileId);
  activeFileIdRef.current = activeFileId;
  const fontFamilyRef = useRef(fontFamily);
  fontFamilyRef.current = fontFamily;
  const layoutModeRef = useRef<GraphLayoutMode>(layoutMode);
  layoutModeRef.current = layoutMode;
  const flowEnabledRef = useRef(flowEnabled);
  flowEnabledRef.current = flowEnabled;
  const showHullsRef = useRef(showHulls);
  showHullsRef.current = showHulls;
  const hopDepthRef = useRef<1 | 2>(hopDepth);
  hopDepthRef.current = hopDepth;
  const pinnedIdsRef = useRef<Set<string>>(pinnedIds);
  pinnedIdsRef.current = pinnedIds;
  const collapsedFolderIdsRef = useRef<Set<string>>(collapsedFolderIds);
  collapsedFolderIdsRef.current = collapsedFolderIds;
  const sidebarOpenRef = useRef<boolean>(sidebarOpen);
  sidebarOpenRef.current = sidebarOpen;
  const colorByRef = useRef<GraphColorBy>(colorBy);
  colorByRef.current = colorBy;
  const nodeFilterRef = useRef<GraphNodeFilter>(nodeFilter);
  nodeFilterRef.current = nodeFilter;
  const cycleNodeIdsRef = useRef<Set<string>>(cycleInfo.nodeIds);
  cycleNodeIdsRef.current = cycleInfo.nodeIds;
  const cycleEdgeIdsRef = useRef<Set<string>>(cycleInfo.edgeIds);
  cycleEdgeIdsRef.current = cycleInfo.edgeIds;
  const hotspotIdsRef = useRef<Set<string>>(depMetrics.hotspotIds);
  hotspotIdsRef.current = depMetrics.hotspotIds;
  const orphanIdsRef = useRef<Set<string>>(depMetrics.orphanIds);
  orphanIdsRef.current = depMetrics.orphanIds;
  const pathNodeIdsRef = useRef<Set<string>>(pathResult?.nodeIds ?? new Set());
  pathNodeIdsRef.current = pathResult?.nodeIds ?? new Set();
  const pathEdgeIdsRef = useRef<Set<string>>(pathResult?.edgeIds ?? new Set());
  pathEdgeIdsRef.current = pathResult?.edgeIds ?? new Set();
  const pathOrderRef = useRef<string[]>(pathResult?.orderedNodeIds ?? []);
  pathOrderRef.current = pathResult?.orderedNodeIds ?? [];
  const blastModeRef = useRef<boolean>(blastMode);
  blastModeRef.current = blastMode;
  const blastNodeIdsRef = useRef<Set<string>>(blastResult?.affectedNodeIds ?? new Set());
  blastNodeIdsRef.current = blastResult?.affectedNodeIds ?? new Set();
  const blastEdgeIdsRef = useRef<Set<string>>(blastResult?.affectedEdgeIds ?? new Set());
  blastEdgeIdsRef.current = blastResult?.affectedEdgeIds ?? new Set();
  const gitStatusByPathRef = useRef(gitStatusByPath);
  gitStatusByPathRef.current = gitStatusByPath;
  const isActiveRef = useRef<boolean>(isActive);
  isActiveRef.current = isActive;
  const workspaceRootPathRef = useRef(workspaceRootPath);
  workspaceRootPathRef.current = workspaceRootPath;
  const posByIdRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const prevGraphNodesRef = useRef<GraphNode[]>(graph.nodes);
  const prevLayoutModeRef = useRef<GraphLayoutMode>(layoutMode);

  const wakeLoop = useCallback(() => {
    loopHandleRef.current?.wake();
  }, []);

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
  }, []);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  // Wake render loop whenever any visual React state changes
  useEffect(() => {
    wakeLoop();
  }, [
    isActive,
    graph,
    palette,
    fontFamily,
    search,
    selectedId,
    activeFileId,
    layoutMode,
    colorBy,
    nodeFilter,
    flowEnabled,
    showHulls,
    hopDepth,
    pinnedIds,
    blastMode,
    pathResult,
    gitStatusByPath,
    sidebarOpen,
    wakeLoop,
  ]);

  // Sync saved preferences when switching workspace roots.
  useEffect(() => {
    const wsKey = graphWorkspaceKey(workspaceRootPath);
    if (lastWsKeyRef.current === wsKey) return;
    lastWsKeyRef.current = wsKey;
    const saved = loadGraphPrefs(workspaceRootPath);
    const nextLayout = saved?.layoutMode ?? 'force';
    prevLayoutModeRef.current = nextLayout;
    setLayoutMode(nextLayout);
    setColorBy(saved?.colorBy ?? 'language');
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
  }, [workspaceRootPath]);

  const fitBounds = useCallback((xs: Float32Array, ys: Float32Array, instant: boolean, extraPad = 140) => {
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
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < count; i++) {
      if (xs[i] < minX) minX = xs[i];
      if (xs[i] > maxX) maxX = xs[i];
      if (ys[i] < minY) minY = ys[i];
      if (ys[i] > maxY) maxY = ys[i];
    }
    const sim = simRef.current;
    sim.worldBounds = { minX: minX - 80, maxX: maxX + 80, minY: minY - 80, maxY: maxY + 80 };
    const spanX = Math.max(260, maxX - minX + extraPad * 2);
    const spanY = Math.max(220, maxY - minY + extraPad * 2);
    const fitScale = Math.max(MIN_SCALE, Math.min(1.25, Math.min(rect.width / spanX, rect.height / spanY)));
    sim.targetCamX = (minX + maxX) / 2;
    sim.targetCamY = (minY + maxY) / 2;
    sim.targetScale = fitScale;
    if (instant) {
      sim.camX = sim.targetCamX;
      sim.camY = sim.targetCamY;
      sim.scale = fitScale;
    }
    needsFitRef.current = false;
    wakeLoop();
  }, [wakeLoop]);

  const snapshotPositions = useCallback(() => {
    const sim = simRef.current;
    const prevNodes = prevGraphNodesRef.current;
    const map = posByIdRef.current;
    const n = Math.min(prevNodes.length, sim.px.length);
    for (let i = 0; i < n; i++) {
      map.set(prevNodes[i].id, { x: sim.px[i], y: sim.py[i] });
    }
  }, []);

  useEffect(() => {
    simRef.current.selectedIdx = selectedId ? (graph.idxMap.get(selectedId) ?? -1) : -1;
    wakeLoop();
  }, [selectedId, graph.idxMap, wakeLoop]);

  // Clear stale selection or path endpoints whenever excluded/deleted nodes leave the graph.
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

  // Pre-warm layout ONLY when workspace topology or resetTick changes.
  useEffect(() => {
    const fullNodes = fullTopology.nodeList;
    const count = fullNodes.length;
    const px = new Float32Array(count);
    const py = new Float32Array(count);
    const vx = new Float32Array(count);
    const vy = new Float32Array(count);

    const folders = fullNodes.map((n, i) => ({ n, i })).filter((x) => x.n.kind === 'folder');
    const folderRadius = Math.max(135, Math.min(680, folders.length * 26));
    folders.forEach(({ i }, idx) => {
      const ang = (idx / Math.max(1, folders.length)) * Math.PI * 2 - Math.PI / 2;
      px[i] = Math.cos(ang) * folderRadius;
      py[i] = Math.sin(ang) * folderRadius;
    });

    const placed = new Set<number>(folders.map((f) => f.i));
    fullNodes.forEach((n, i) => {
      if (placed.has(i)) return;
      const parentIdx = n.parentId ? fullTopology.nodeIndex.get(n.parentId) : undefined;
      if (parentIdx !== undefined && placed.has(parentIdx)) {
        const ang = (i * 2.39996) % (Math.PI * 2);
        px[i] = px[parentIdx] + Math.cos(ang) * 84;
        py[i] = py[parentIdx] + Math.sin(ang) * 84;
      } else {
        const ang = (i / Math.max(1, count)) * Math.PI * 2;
        const r = 175 + (i % 3) * 40;
        px[i] = Math.cos(ang) * r;
        py[i] = Math.sin(ang) * r;
      }
      placed.add(i);
    });

    const fullRadii = new Float32Array(count);
    for (let i = 0; i < count; i++) fullRadii[i] = fullNodes[i].radius;

    const bh = barnesHutRef.current!;
    const preWarmSteps = count > 1000 ? 8 : count > 300 ? 12 : count > 100 ? 18 : 26;
    const preTheta = count > 600 ? 0.92 : 0.78;
    const rawEdges = fullTopology.rawEdges;
    for (let step = 0; step < preWarmSteps; step++) {
      bh.applyRepulsion(px, py, vx, vy, fullRadii, count, 2800, 62, preTheta, 1.0);
      for (let ei = 0; ei < rawEdges.length; ei++) {
        const e = rawEdges[ei];
        const fi = fullTopology.nodeIndex.get(e.from);
        const ti = fullTopology.nodeIndex.get(e.to);
        if (fi === undefined || ti === undefined) continue;
        const dx = px[ti] - px[fi];
        const dy = py[ti] - py[fi];
        const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
        const ideal = e.kind === 'structure' ? 104 : e.kind === 'sql' ? 120 : 164;
        const k = e.kind === 'structure' ? 0.055 : 0.022;
        const f = (d - ideal) * k;
        const fx = (dx / d) * f;
        const fy = (dy / d) * f;
        vx[fi] += fx;
        vy[fi] += fy;
        vx[ti] -= fx;
        vy[ti] -= fy;
      }
      for (let i = 0; i < count; i++) {
        vx[i] = (vx[i] - px[i] * 0.0055) * 0.66;
        vy[i] = (vy[i] - py[i] * 0.0055) * 0.66;
        px[i] += Math.max(-16, Math.min(16, vx[i]));
        py[i] += Math.max(-16, Math.min(16, vy[i]));
      }
    }

    const posMap = new Map<string, { x: number; y: number }>();
    const savedPositions = resetTick === 0 ? pendingSavedPositionsRef.current : null;
    for (let i = 0; i < count; i++) {
      const id = fullNodes[i].id;
      const saved = savedPositions?.[id];
      if (saved && Number.isFinite(saved[0]) && Number.isFinite(saved[1])) {
        posMap.set(id, { x: saved[0], y: saved[1] });
      } else {
        posMap.set(id, { x: px[i], y: py[i] });
      }
    }
    pendingSavedPositionsRef.current = null;
    posByIdRef.current = posMap;

    const activeNodes = graphRef.current.nodes;
    const actCount = activeNodes.length;
    const actPx = new Float32Array(actCount);
    const actPy = new Float32Array(actCount);
    const actRadii = new Float32Array(actCount);
    const labelPriority = new Int32Array(actCount);
    for (let i = 0; i < actCount; i++) {
      const p = posMap.get(activeNodes[i].id);
      actPx[i] = p ? p.x : 0;
      actPy[i] = p ? p.y : 0;
      actRadii[i] = activeNodes[i].radius;
      labelPriority[i] = i;
    }
    labelPriority.sort((a, b) => activeNodes[b].degree - activeNodes[a].degree);

    const structured = computeStructuredTargets(layoutModeRef.current, graphRef.current);
    if (layoutModeRef.current !== 'force') {
      actPx.set(structured.tx);
      actPy.set(structured.ty);
      for (let i = 0; i < actCount; i++) posMap.set(activeNodes[i].id, { x: actPx[i], y: actPy[i] });
    }

    prevGraphNodesRef.current = activeNodes;
    const sim = simRef.current;
    sim.px = actPx;
    sim.py = actPy;
    sim.tx = structured.tx;
    sim.ty = structured.ty;
    sim.radialRings = structured.radialRings;
    sim.layerBands = structured.layerBands;
    sim.vx = new Float32Array(actCount);
    sim.vy = new Float32Array(actCount);
    sim.radii = actRadii;
    sim.labelPriority = labelPriority;
    sim.energy = layoutModeRef.current === 'force' && !savedPositions ? 0.1 : 0;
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
      const clampedScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, savedCam.scale));
      sim.camX = sim.targetCamX = savedCam.camX;
      sim.camY = sim.targetCamY = savedCam.camY;
      sim.scale = sim.targetScale = clampedScale;
      needsFitRef.current = false;
      wakeLoop();
    } else {
      fitBounds(actPx, actPy, true, 120);
    }
  }, [fullTopology, resetTick, fitBounds, wakeLoop]);

  useEffect(() => {
    if (!isActive || !needsFitRef.current) return;
    const sim = simRef.current;
    if (sim.px.length > 0) fitBounds(sim.px, sim.py, true, 120);
  }, [isActive, fitBounds]);

  // Project layer toggles & folder collapses onto existing coordinates cleanly.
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
    const px = new Float32Array(count);
    const py = new Float32Array(count);
    const tx = new Float32Array(count);
    const ty = new Float32Array(count);
    const radii = new Float32Array(count);
    const labelPriority = new Int32Array(count);

    for (let i = 0; i < count; i++) {
      const p = posMap.get(nextNodes[i].id);
      px[i] = p ? p.x : 0;
      py[i] = p ? p.y : 0;
      tx[i] = px[i];
      ty[i] = py[i];
      radii[i] = nextNodes[i].radius;
      labelPriority[i] = i;
    }
    labelPriority.sort((a, b) => nextNodes[b].degree - nextNodes[a].degree);

    prevGraphNodesRef.current = nextNodes;
    sim.px = px;
    sim.py = py;
    sim.tx = tx;
    sim.ty = ty;
    sim.vx = new Float32Array(count);
    sim.vy = new Float32Array(count);
    sim.radii = radii;
    sim.labelPriority = labelPriority;
    sim.energy = 0;
    sim.dragIdx = -1;
    sim.hoveredIdx = prevHoveredId ? (graph.idxMap.get(prevHoveredId) ?? -1) : -1;
    spatialHashRef.current?.rebuild(px, py, count);
    wakeLoop();
  }, [graph, snapshotPositions, wakeLoop]);

  useEffect(() => {
    if (prevLayoutModeRef.current === layoutMode) return;
    prevLayoutModeRef.current = layoutMode;
    const sim = simRef.current;
    if (layoutMode === 'force') {
      sim.radialRings = [];
      sim.layerBands = [];
      sim.energy = 0.45;
      wakeLoop();
      schedulePersistPrefs();
      return;
    }
    const structured = computeStructuredTargets(layoutMode, graphRef.current);
    sim.tx = structured.tx;
    sim.ty = structured.ty;
    sim.radialRings = structured.radialRings;
    sim.layerBands = structured.layerBands;
    sim.energy = 0.85;
    fitBounds(structured.tx, structured.ty, false, layoutMode === 'hierarchy' ? 110 : 120);
    schedulePersistPrefs();
  }, [layoutMode, fitBounds, schedulePersistPrefs, wakeLoop]);

  const isFirstPrefMountRef = useRef(true);
  useEffect(() => {
    if (isFirstPrefMountRef.current) {
      isFirstPrefMountRef.current = false;
      return;
    }
    schedulePersistPrefs();
  }, [colorBy, sidebarOpen, pinnedIds, collapsedFolderIds, schedulePersistPrefs]);

  // Stable callbacks for memoized sidebar sections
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
  }, [wakeLoop]);

  const togglePinNode = useCallback((id: string) => {
    setPinnedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleCollapseFolder = useCallback((folderId: string) => {
    setCollapsedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  }, []);

  const handleExpandAllFolders = useCallback(() => setCollapsedFolderIds(new Set()), []);

  const toggleLayer = useCallback((kind: GraphEdgeKind) => {
    setDisabledLayers((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  }, []);

  const handleToggleFlow = useCallback(() => setFlowEnabled((v) => !v), []);
  const handleToggleHulls = useCallback(() => setShowHulls((v) => !v), []);
  const handleToggleBlastMode = useCallback(() => setBlastMode((v) => !v), []);
  const handleOpenSidebar = useCallback(() => setSidebarOpen(true), []);
  const handleCloseSidebar = useCallback(() => setSidebarOpen(false), []);
  const handleClearPath = useCallback(() => {
    setPathStartId(null);
    setPathEndId(null);
  }, []);
  const handleStartPathFromSelected = useCallback(() => {
    if (!selectedId) return;
    setBlastMode(false);
    setPathStartId(selectedId);
    setPathEndId(null);
  }, [selectedId]);
  const handleClearSelection = useCallback(() => {
    setSelectedId(null);
    setBlastMode(false);
  }, []);
  const handleZoomIn = useCallback(() => {
    simRef.current.targetScale = Math.min(MAX_SCALE, simRef.current.targetScale * 1.26);
    wakeLoop();
    schedulePersistPrefs();
  }, [schedulePersistPrefs, wakeLoop]);
  const handleZoomOut = useCallback(() => {
    simRef.current.targetScale = Math.max(MIN_SCALE, simRef.current.targetScale * 0.76);
    wakeLoop();
    schedulePersistPrefs();
  }, [schedulePersistPrefs, wakeLoop]);
  const handleResetLayout = useCallback(() => {
    setPinnedIds(new Set());
    setCollapsedFolderIds(new Set());
    setPathStartId(null);
    setPathEndId(null);
    setBlastMode(false);
    pendingSavedCamRef.current = null;
    pendingSavedPositionsRef.current = null;
    setResetTick((t) => t + 1);
  }, []);

  const handleExportPng = useCallback(() => {
    const edgeCanvas = edgeCanvasRef.current;
    const glCanvas = glCanvasRef.current;
    const labelCanvas = labelCanvasRef.current;
    if (!edgeCanvas || !glCanvas || !labelCanvas) return;
    exportGraphPng({ edgeCanvas, glCanvas, labelCanvas, bgHex: paletteRef.current.bg });
  }, []);

  const handleExportSvg = useCallback(() => {
    const g = graphRef.current;
    const sim = simRef.current;
    const folderMap = colorByRef.current === 'folder' ? buildFolderColorMap(g) : new Map();
    const coloredNodes = g.nodes.map((n) => ({
      ...n,
      color: resolveNodeColor(n, colorByRef.current, gitStatusByPathRef.current, folderMap).hex,
    }));
    exportGraphSvg({
      nodes: coloredNodes,
      edges: g.edges,
      px: sim.px,
      py: sim.py,
      bgHex: paletteRef.current.bg,
      textHex: paletteRef.current.text,
    });
  }, []);

  const searchMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [] as GraphNode[];
    return graph.nodes.filter(
      (n) => n.label.toLowerCase().includes(q) || n.path.toLowerCase().includes(q)
    );
  }, [search, graph.nodes]);

  const searchMatchesRef = useRef<GraphNode[]>(searchMatches);
  searchMatchesRef.current = searchMatches;
  const searchCycleIdxRef = useRef(0);
  useEffect(() => {
    searchCycleIdxRef.current = 0;
  }, [search]);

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

  const handleMinimapClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const mm = minimapCanvasRef.current;
    if (!mm) return;
    const rect = mm.getBoundingClientRect();
    const sim = simRef.current;
    const b = sim.worldBounds;
    const spanX = Math.max(120, b.maxX - b.minX);
    const spanY = Math.max(100, b.maxY - b.minY);
    const mScale = Math.min((rect.width - 16) / spanX, (rect.height - 16) / spanY);
    const ox = (rect.width - spanX * mScale) * 0.5;
    const oy = (rect.height - spanY * mScale) * 0.5;
    sim.targetCamX = (e.clientX - rect.left - ox) / mScale + b.minX;
    sim.targetCamY = (e.clientY - rect.top - oy) / mScale + b.minY;
    wakeLoop();
    schedulePersistPrefs();
  }, [schedulePersistPrefs, wakeLoop]);

  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';
      if (e.key === 'Escape') {
        if (inInput) {
          target?.blur();
          return;
        }
        if (pathStartId || pathEndId) {
          setPathStartId(null);
          setPathEndId(null);
          return;
        }
        if (selectedId) {
          setSelectedId(null);
          setBlastMode(false);
          return;
        }
        onClose();
        return;
      }
      if (inInput) return;
      if (e.key === '/') {
        e.preventDefault();
        setSidebarOpen(true);
        setSidebarTab('controls');
        window.requestAnimationFrame(() => searchInputRef.current?.focus());
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        fitCamera();
      } else if (e.key === '1') setLayoutMode('force');
      else if (e.key === '2') setLayoutMode('radial');
      else if (e.key === '3') setLayoutMode('hierarchy');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, selectedId, pathStartId, pathEndId, onClose, fitCamera]);

  useEffect(() => {
    const container = containerRef.current;
    const edgeCanvas = edgeCanvasRef.current;
    const glCanvas = glCanvasRef.current;
    const labelCanvas = labelCanvasRef.current;
    if (!container || !edgeCanvas || !glCanvas || !labelCanvas) return;
    const handle = startGraphRenderLoop({
      container,
      edgeCanvas,
      glCanvas,
      labelCanvas,
      minimapCanvasRef,
      zoomLabelRef,
      simRef,
      barnesHutRef,
      spatialHashRef,
      labelGridRef,
      graphRef,
      paletteRef,
      searchRef,
      activeFileIdRef,
      fontFamilyRef,
      layoutModeRef,
      flowEnabledRef,
      showHullsRef,
      hopDepthRef,
      pinnedIdsRef,
      isActiveRef,
      colorByRef,
      nodeFilterRef,
      cycleNodeIdsRef,
      cycleEdgeIdsRef,
      hotspotIdsRef,
      orphanIdsRef,
      pathNodeIdsRef,
      pathEdgeIdsRef,
      pathOrderRef,
      blastModeRef,
      blastNodeIdsRef,
      blastEdgeIdsRef,
      gitStatusByPathRef,
    });
    loopHandleRef.current = handle;
    return () => {
      loopHandleRef.current = null;
      handle.dispose();
    };
  }, []);

  // Zero-reflow pointer interaction (no React setState on hover or pan!)
  const cachedPointerRectRef = useRef<DOMRect | null>(null);
  const lastCursorRef = useRef<string>('');
  const setCursorFast = (el: HTMLDivElement, next: string) => {
    if (lastCursorRef.current === next) return;
    lastCursorRef.current = next;
    el.style.cursor = next;
  };

  // Invalidate cached pointer rect when sidebar toggles width
  useEffect(() => {
    cachedPointerRectRef.current = null;
    wakeLoop();
  }, [sidebarOpen, wakeLoop]);

  const getPointerRect = (): DOMRect | null => {
    const container = containerRef.current;
    if (!container) return null;
    if (!cachedPointerRectRef.current) {
      cachedPointerRectRef.current = container.getBoundingClientRect();
    }
    return cachedPointerRectRef.current;
  };

  const pickNodeAt = (clientX: number, clientY: number, rect?: DOMRect | null): number => {
    const r = rect ?? getPointerRect();
    if (!r) return -1;
    const sim = simRef.current;
    const count = graphRef.current.nodes.length;
    if (count === 0 || sim.px.length !== count) return -1;
    const wx = (clientX - r.left - r.width * 0.5) / sim.scale + sim.camX;
    const wy = (clientY - r.top - r.height * 0.5) / sim.scale + sim.camY;
    const hash = spatialHashRef.current!;
    if (hash.dirty) hash.rebuild(sim.px, sim.py, count);
    return hash.pickNearest(wx, wy, sim.px, sim.py, sim.radii, sim.scale);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const container = containerRef.current;
    const rect = container ? container.getBoundingClientRect() : null;
    cachedPointerRectRef.current = rect;
    const sim = simRef.current;
    const hit = pickNodeAt(e.clientX, e.clientY, rect);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (hit !== -1) {
      sim.dragIdx = hit;
      sim.dragMoved = false;
      sim.panStartX = e.clientX;
      sim.panStartY = e.clientY;
    } else {
      sim.isPanning = true;
      sim.panStartX = e.clientX;
      sim.panStartY = e.clientY;
      sim.panCamX = sim.camX;
      sim.panCamY = sim.camY;
      sim.targetCamX = sim.camX;
      sim.targetCamY = sim.camY;
      sim.hoveredIdx = -1;
    }
    wakeLoop();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const sim = simRef.current;
    const container = containerRef.current;
    if (!container) return;
    if (sim.isPanning) {
      const nextX = sim.panCamX - (e.clientX - sim.panStartX) / sim.scale;
      const nextY = sim.panCamY - (e.clientY - sim.panStartY) / sim.scale;
      sim.camX = nextX;
      sim.camY = nextY;
      sim.targetCamX = nextX;
      sim.targetCamY = nextY;
      wakeLoop();
      return;
    }
    const rect = getPointerRect();
    if (sim.dragIdx !== -1 && rect) {
      const wx = (e.clientX - rect.left - rect.width * 0.5) / sim.scale + sim.camX;
      const wy = (e.clientY - rect.top - rect.height * 0.5) / sim.scale + sim.camY;
      sim.px[sim.dragIdx] = wx;
      sim.py[sim.dragIdx] = wy;
      if (sim.tx.length === sim.px.length) {
        sim.tx[sim.dragIdx] = wx;
        sim.ty[sim.dragIdx] = wy;
      }
      if (spatialHashRef.current) spatialHashRef.current.dirty = true;
      if (Math.hypot(e.clientX - sim.panStartX, e.clientY - sim.panStartY) > 5) sim.dragMoved = true;
      wakeLoop();
      return;
    }
    const hit = pickNodeAt(e.clientX, e.clientY, rect);
    if (sim.hoveredIdx !== hit) {
      sim.hoveredIdx = hit;
      setCursorFast(container, hit !== -1 ? 'pointer' : 'grab');
      wakeLoop();
    }
  };

  const handlePointerLeave = () => {
    const sim = simRef.current;
    if (sim.dragIdx === -1 && !sim.isPanning && sim.hoveredIdx !== -1) {
      sim.hoveredIdx = -1;
      wakeLoop();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const sim = simRef.current;
    if (sim.dragIdx !== -1) {
      const idx = sim.dragIdx;
      const moved = sim.dragMoved;
      sim.dragIdx = -1;
      snapshotPositions();
      wakeLoop();
      if (moved) {
        schedulePersistPrefs();
      } else {
        const node = graphRef.current.nodes[idx];
        if (node) {
          if (e.shiftKey || (pathStartId && !pathEndId && node.id !== pathStartId)) {
            setBlastMode(false);
            if (pathStartId && !pathEndId && node.id !== pathStartId) {
              setPathEndId(node.id);
            } else if (selectedId && selectedId !== node.id) {
              setPathStartId(selectedId);
              setPathEndId(node.id);
            } else {
              setPathStartId(node.id);
              setPathEndId(null);
            }
            setSelectedId(node.id);
          } else if (node.kind === 'file' && node.file) {
            // Open file immediately after Project Graph tab and stay in the graph!
            if (onOpenFileInBackground) {
              onOpenFileInBackground(node.file.id);
            } else {
              onOpenFile(node.file.id);
            }
            setSelectedId(node.id);
          } else {
            setSelectedId((prev) => (prev === node.id ? null : node.id));
          }
        }
      }
    }
    if (sim.isPanning) {
      const moved = Math.hypot(e.clientX - sim.panStartX, e.clientY - sim.panStartY) > 6;
      sim.isPanning = false;
      wakeLoop();
      if (moved) {
        schedulePersistPrefs();
      } else {
        setSelectedId(null);
        setBlastMode(false);
      }
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    const hit = pickNodeAt(e.clientX, e.clientY);
    if (hit !== -1) {
      e.preventDefault();
      const node = graphRef.current.nodes[hit];
      if (node) togglePinNode(node.id);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const hit = pickNodeAt(e.clientX, e.clientY);
    if (hit !== -1) {
      const node = graphRef.current.nodes[hit];
      if (!node) return;
      if (node.kind === 'folder') {
        toggleCollapseFolder(node.id);
      } else if (node.file) {
        onOpenFile(node.file.id);
      }
    }
  };

  const handlePointerCancel = () => {
    const sim = simRef.current;
    if (sim.isPanning || sim.dragIdx !== -1) {
      sim.isPanning = false;
      sim.dragIdx = -1;
      wakeLoop();
    }
  };

  // Attach native non-passive wheel listener so preventDefault never triggers passive listener warnings.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = cachedPointerRectRef.current ?? container.getBoundingClientRect();
      cachedPointerRectRef.current = rect;
      const sim = simRef.current;
      const zoomFactor = Math.exp(-Math.max(-240, Math.min(240, e.deltaY)) * 0.0016);
      const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, sim.targetScale * zoomFactor));
      const mx = e.clientX - rect.left - rect.width * 0.5;
      const my = e.clientY - rect.top - rect.height * 0.5;
      const worldX = mx / sim.targetScale + sim.targetCamX;
      const worldY = my / sim.targetScale + sim.targetCamY;
      sim.targetScale = nextScale;
      sim.targetCamX = worldX - mx / nextScale;
      sim.targetCamY = worldY - my / nextScale;
      wakeLoop();
      schedulePersistPrefs();
    };
    container.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => container.removeEventListener('wheel', onNativeWheel);
  }, [schedulePersistPrefs, wakeLoop]);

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
    () =>
      sidebarOpen && selectedNode?.file
        ? extractFileSymbols(selectedNode.file.content, selectedNode.file.language).slice(0, 8)
        : [],
    [sidebarOpen, selectedNode]
  );

  const pathBanner = useMemo<{ text: string; active: boolean } | null>(() => {
    if (!pathStartId) return null;
    const startLabel = graph.nodes.find((n) => n.id === pathStartId)?.label ?? 'node';
    if (!pathEndId) {
      return { text: `Path from ${startLabel} — click a target node`, active: false };
    }
    const endLabel = graph.nodes.find((n) => n.id === pathEndId)?.label ?? 'target';
    if (!pathResult) {
      return { text: `No path found between ${startLabel} and ${endLabel}`, active: false };
    }
    const hops = Math.max(0, pathResult.orderedNodeIds.length - 1);
    return { text: `${startLabel} → ${endLabel} · ${hops} hop${hops === 1 ? '' : 's'}`, active: true };
  }, [pathStartId, pathEndId, pathResult, graph.nodes]);

  const availableLayerOrder = useMemo<GraphEdgeKind[]>(
    () =>
      (['structure', 'import', 'symbol', 'wikilink', 'sql'] as GraphEdgeKind[]).filter((k) =>
        fullTopology.availableKinds.has(k)
      ),
    [fullTopology.availableKinds]
  );

  return (
    <div
      className="relative flex min-h-0 flex-1 overflow-hidden select-none"
      style={{
        backgroundColor: palette.bg,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Pure Uncluttered Graph Canvas */}
      <div className="relative flex min-h-0 min-w-0 flex-1">
        <div
          ref={containerRef}
          onPointerEnter={() => {
            cachedPointerRectRef.current = containerRef.current?.getBoundingClientRect() ?? null;
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onPointerLeave={handlePointerLeave}
          onContextMenu={handleContextMenu}
          onDoubleClick={handleDoubleClick}
          className="relative h-full w-full flex-1 cursor-grab active:cursor-grabbing"
          style={{
            backgroundImage: `radial-gradient(${hexWithAlpha(palette.border, 0.28)} 1px, transparent 1px)`,
            backgroundSize: '28px 28px',
          }}
        >
          <canvas ref={edgeCanvasRef} className="pointer-events-none absolute inset-0" />
          <canvas ref={glCanvasRef} className="pointer-events-none absolute inset-0" />
          <canvas ref={labelCanvasRef} className="pointer-events-none absolute inset-0" />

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

        {/* Active Shortest-Path Banner (shown only while path finder is armed) */}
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

        {/* Single Floating Toggle Button when Sidebar is Fully Closed */}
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
      </div>

      {/* Collapsible Right Sidebar (completely unmounted when closed) */}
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
          onMinimapClick={handleMinimapClick}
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
          onSidebarBodyChange={wakeLoop}
        />
      )}
    </div>
  );
};
