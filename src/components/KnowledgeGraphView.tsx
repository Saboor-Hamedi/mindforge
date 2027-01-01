/**
 * @file src/components/KnowledgeGraphView.tsx
 * @description Interactive WebGL + Canvas architecture graph orchestrator.
 * Delegates topology extraction & layout math to graphTopology.ts, GPU shader
 * compilation to graphShaders.ts, the triple-pass RAF renderer to
 * graphRenderLoop.ts, and floating HUD/inspector panes to GraphOverlays.tsx
 * and GraphInspectorPanel.tsx.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileWithPath, ThemePalette, WorkspaceNode } from '../types';
import { hexWithAlpha } from '../data/themes';
import { extractFileSymbols } from '../utils/workspace';
import { filterVisibleFiles, filterVisibleNodes } from '../utils/excludeFilter';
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
import { GraphSimState, startGraphRenderLoop } from '../features/graph/graphRenderLoop';
import { GraphOverlays } from '../features/graph/GraphOverlays';
import { GraphInspectorPanel } from '../features/graph/GraphInspectorPanel';

interface KnowledgeGraphViewProps {
  isActive?: boolean;
  nodes: WorkspaceNode[];
  files: FileWithPath[];
  activeFileId: string | null;
  excludePatterns?: string[];
  palette: ThemePalette;
  fontFamily: string;
  onOpenFile: (id: string) => void;
  onOpenFolder?: (folderId: string) => void;
  onClose: () => void;
}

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
};

export const KnowledgeGraphView: React.FC<KnowledgeGraphViewProps> = ({
  isActive = true,
  nodes,
  files,
  activeFileId,
  excludePatterns = [],
  palette,
  fontFamily,
  onOpenFile,
  onOpenFolder,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [disabledLayers, setDisabledLayers] = useState<Set<GraphEdgeKind>>(new Set());
  const [layoutMode, setLayoutMode] = useState<GraphLayoutMode>('force');
  const [flowEnabled, setFlowEnabled] = useState(true);
  const [showHulls, setShowHulls] = useState(true);
  const [hopDepth, setHopDepth] = useState<1 | 2>(1);
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(new Set());
  const [resetTick, setResetTick] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const edgeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const visibleNodes = useMemo(() => filterVisibleNodes(nodes, excludePatterns), [nodes, excludePatterns]);
  const visibleFiles = useMemo(() => filterVisibleFiles(files, excludePatterns), [files, excludePatterns]);
  const projectProfile = useMemo(() => summarizeProjectProfile(visibleFiles), [visibleFiles]);

  const fullTopology = useMemo(
    () => buildGraphTopology(visibleNodes, visibleFiles, nodes, palette.highlight),
    [visibleNodes, visibleFiles, nodes, palette.highlight]
  );

  const graph = useMemo(
    () => buildActiveGraph(fullTopology, disabledLayers),
    [fullTopology, disabledLayers]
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
  const isActiveRef = useRef<boolean>(isActive);
  isActiveRef.current = isActive;
  const posByIdRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const fullTopologyRef = useRef(fullTopology);
  fullTopologyRef.current = fullTopology;
  const prevGraphNodesRef = useRef<GraphNode[]>(graph.nodes);

  // Save current positions by node ID so layer filtering preserves exact node coordinates.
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
  }, [selectedId, graph.idxMap]);

  // Initialize node positions and pre-warm Barnes-Hut layout ONLY when workspace topology or resetTick changes.
  // Toggling Links / Imports / Layers NEVER restarts physics or moves nodes!
  useEffect(() => {
    const fullNodes = fullTopology.nodeList;
    const count = fullNodes.length;
    const px = new Float32Array(count);
    const py = new Float32Array(count);
    const vx = new Float32Array(count);
    const vy = new Float32Array(count);

    const folders = fullNodes.map((n, i) => ({ n, i })).filter((x) => x.n.kind === 'folder');
    const folderRadius = Math.max(145, folders.length * 30);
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
        px[i] = px[parentIdx] + Math.cos(ang) * 92;
        py[i] = py[parentIdx] + Math.sin(ang) * 92;
      } else {
        const ang = (i / Math.max(1, count)) * Math.PI * 2;
        const r = 190 + (i % 3) * 44;
        px[i] = Math.cos(ang) * r;
        py[i] = Math.sin(ang) * r;
      }
      placed.add(i);
    });

    const fullRadii = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      fullRadii[i] = fullNodes[i].radius;
    }

    const bh = barnesHutRef.current!;
    const preWarmSteps = count > 2500 ? 18 : count > 600 ? 32 : 60;
    const preTheta = count > 1000 ? 0.9 : 0.72;
    const rawEdges = fullTopology.rawEdges;
    for (let step = 0; step < preWarmSteps; step++) {
      bh.applyRepulsion(px, py, vx, vy, fullRadii, count, 3000, 68, preTheta, 1.0);
      for (let ei = 0; ei < rawEdges.length; ei++) {
        const e = rawEdges[ei];
        const fi = fullTopology.nodeIndex.get(e.from);
        const ti = fullTopology.nodeIndex.get(e.to);
        if (fi === undefined || ti === undefined) continue;
        const dx = px[ti] - px[fi];
        const dy = py[ti] - py[fi];
        const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
        const ideal = e.kind === 'structure' ? 108 : e.kind === 'sql' ? 124 : 172;
        const k = e.kind === 'structure' ? 0.052 : 0.02;
        const f = (d - ideal) * k;
        const fx = (dx / d) * f;
        const fy = (dy / d) * f;
        vx[fi] += fx;
        vy[fi] += fy;
        vx[ti] -= fx;
        vy[ti] -= fy;
      }
      for (let i = 0; i < count; i++) {
        vx[i] = (vx[i] - px[i] * 0.005) * 0.66;
        vy[i] = (vy[i] - py[i] * 0.005) * 0.66;
        px[i] += Math.max(-16, Math.min(16, vx[i]));
        py[i] += Math.max(-16, Math.min(16, vy[i]));
      }
    }

    const posMap = new Map<string, { x: number; y: number }>();
    for (let i = 0; i < count; i++) {
      posMap.set(fullNodes[i].id, { x: px[i], y: py[i] });
    }
    posByIdRef.current = posMap;

    // Project full coordinates onto the currently active subset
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
      for (let i = 0; i < actCount; i++) {
        posMap.set(activeNodes[i].id, { x: actPx[i], y: actPy[i] });
      }
    }

    prevGraphNodesRef.current = activeNodes;
    simRef.current.px = actPx;
    simRef.current.py = actPy;
    simRef.current.tx = structured.tx;
    simRef.current.ty = structured.ty;
    simRef.current.vx = new Float32Array(actCount);
    simRef.current.vy = new Float32Array(actCount);
    simRef.current.radii = actRadii;
    simRef.current.labelPriority = labelPriority;
    simRef.current.energy = layoutModeRef.current === 'force' ? 0.14 : 0;
    simRef.current.hoveredIdx = -1;
    simRef.current.dragIdx = -1;
    spatialHashRef.current?.rebuild(actPx, actPy, actCount);

    if (actCount > 0 && containerRef.current) {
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
      simRef.current.worldBounds = { minX: minX - 80, maxX: maxX + 80, minY: minY - 80, maxY: maxY + 80 };
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        const spanX = Math.max(280, maxX - minX + 200);
        const spanY = Math.max(240, maxY - minY + 200);
        const fitScale = Math.max(0.06, Math.min(1.25, Math.min(rect.width / spanX, rect.height / spanY)));
        simRef.current.targetCamX = (minX + maxX) / 2;
        simRef.current.targetCamY = (minY + maxY) / 2;
        simRef.current.targetScale = fitScale;
        simRef.current.camX = simRef.current.targetCamX;
        simRef.current.camY = simRef.current.targetCamY;
        simRef.current.scale = fitScale;
      }
    }
  }, [fullTopology, resetTick]);

  // Project layer toggles (Imports / Links / Symbols / Structure / SQL) onto existing coordinates
  // with ZERO refresh, ZERO physics restart, and ZERO camera jump!
  useEffect(() => {
    const sim = simRef.current;
    const prevNodes = prevGraphNodesRef.current;
    const nextNodes = graph.nodes;
    if (prevNodes === nextNodes) return;

    // Remember hovered node ID across filtered re-indexing
    const hoveredId =
      sim.hoveredIdx >= 0 && sim.hoveredIdx < prevNodes.length
        ? prevNodes[sim.hoveredIdx]?.id ?? null
        : null;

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
    sim.hoveredIdx = hoveredId ? (graph.idxMap.get(hoveredId) ?? -1) : -1;
    spatialHashRef.current?.rebuild(px, py, count);
  }, [graph, snapshotPositions]);

  // Smooth layout morphing ONLY when switching between Force / Radial / Layers (never on layer toggle!)
  const prevLayoutModeRef = useRef<GraphLayoutMode>(layoutMode);
  useEffect(() => {
    if (prevLayoutModeRef.current === layoutMode) return;
    prevLayoutModeRef.current = layoutMode;
    const sim = simRef.current;
    if (layoutMode === 'force') {
      sim.energy = 0.52;
      return;
    }
    const { tx, ty } = computeStructuredTargets(layoutMode, graphRef.current);
    sim.tx = tx;
    sim.ty = ty;
    sim.energy = 0.85;
    if (tx.length > 0 && containerRef.current) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < tx.length; i++) {
        if (tx[i] < minX) minX = tx[i];
        if (tx[i] > maxX) maxX = tx[i];
        if (ty[i] < minY) minY = ty[i];
        if (ty[i] > maxY) maxY = ty[i];
      }
      const rect = containerRef.current.getBoundingClientRect();
      const spanX = Math.max(280, maxX - minX + 220);
      const spanY = Math.max(240, maxY - minY + 220);
      sim.targetCamX = (minX + maxX) / 2;
      sim.targetCamY = (minY + maxY) / 2;
      sim.targetScale = Math.max(0.06, Math.min(1.2, Math.min(rect.width / spanX, rect.height / spanY)));
    }
  }, [layoutMode]);

  const fitCamera = useCallback(() => {
    const sim = simRef.current;
    const count = sim.px.length;
    const container = containerRef.current;
    if (count === 0 || !container) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < count; i++) {
      if (sim.px[i] < minX) minX = sim.px[i];
      if (sim.px[i] > maxX) maxX = sim.px[i];
      if (sim.py[i] < minY) minY = sim.py[i];
      if (sim.py[i] > maxY) maxY = sim.py[i];
    }
    const rect = container.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const spanX = Math.max(260, maxX - minX + 200);
    const spanY = Math.max(220, maxY - minY + 200);
    sim.targetCamX = (minX + maxX) / 2;
    sim.targetCamY = (minY + maxY) / 2;
    sim.targetScale = Math.max(0.06, Math.min(1.35, Math.min(rect.width / spanX, rect.height / spanY)));
  }, []);

  const focusNodeById = useCallback((id: string) => {
    const idx = graphRef.current.idxMap.get(id);
    if (idx === undefined) return;
    const sim = simRef.current;
    setSelectedId(id);
    sim.targetCamX = sim.px[idx];
    sim.targetCamY = sim.py[idx];
    sim.targetScale = Math.max(sim.targetScale, 1.25);
  }, []);

  const togglePinNode = useCallback((id: string) => {
    setPinnedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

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
  const handleCloseInspector = useCallback(() => setSelectedId(null), []);
  const handleZoomIn = useCallback(() => {
    simRef.current.targetScale = Math.min(4.5, simRef.current.targetScale * 1.24);
  }, []);
  const handleZoomOut = useCallback(() => {
    simRef.current.targetScale = Math.max(0.06, simRef.current.targetScale * 0.78);
  }, []);
  const handleResetLayout = useCallback(() => {
    setPinnedIds(new Set());
    setResetTick((t) => t + 1);
  }, []);
  const handleSearchSubmit = useCallback(() => {
    const q = searchRef.current.trim().toLowerCase();
    if (!q) return;
    const hit = graphRef.current.nodes.find(
      (n) => n.label.toLowerCase().includes(q) || n.path.toLowerCase().includes(q)
    );
    if (hit) focusNodeById(hit.id);
  }, [focusNodeById]);
  const handleFocusActiveFile = useCallback(() => {
    if (activeFileIdRef.current) focusNodeById(activeFileIdRef.current);
  }, [focusNodeById]);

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
        if (selectedId) {
          setSelectedId(null);
          return;
        }
        onClose();
        return;
      }
      if (inInput) return;
      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        fitCamera();
      } else if (e.key === '1') setLayoutMode('force');
      else if (e.key === '2') setLayoutMode('radial');
      else if (e.key === '3') setLayoutMode('hierarchy');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, selectedId, onClose, fitCamera]);

  useEffect(() => {
    const container = containerRef.current;
    const edgeCanvas = edgeCanvasRef.current;
    const glCanvas = glCanvasRef.current;
    const labelCanvas = labelCanvasRef.current;
    if (!container || !edgeCanvas || !glCanvas || !labelCanvas) return;
    return startGraphRenderLoop({
      container,
      edgeCanvas,
      glCanvas,
      labelCanvas,
      minimapCanvasRef,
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
    });
  }, []);

  const pickNodeAt = (clientX: number, clientY: number): number => {
    const container = containerRef.current;
    if (!container) return -1;
    const rect = container.getBoundingClientRect();
    const sim = simRef.current;
    const count = graphRef.current.nodes.length;
    if (count === 0) return -1;
    const wx = (clientX - rect.left - rect.width * 0.5) / sim.scale + sim.camX;
    const wy = (clientY - rect.top - rect.height * 0.5) / sim.scale + sim.camY;
    const hash = spatialHashRef.current!;
    if (hash.dirty) hash.rebuild(sim.px, sim.py, count);
    return hash.pickNearest(wx, wy, sim.px, sim.py, sim.radii, sim.scale);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const sim = simRef.current;
    const hit = pickNodeAt(e.clientX, e.clientY);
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
      sim.panCamX = sim.targetCamX;
      sim.panCamY = sim.targetCamY;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const sim = simRef.current;
    const container = containerRef.current;
    if (!container) return;
    if (sim.dragIdx !== -1) {
      const rect = container.getBoundingClientRect();
      const wx = (e.clientX - rect.left - rect.width * 0.5) / sim.scale + sim.camX;
      const wy = (e.clientY - rect.top - rect.height * 0.5) / sim.scale + sim.camY;
      sim.px[sim.dragIdx] = wx;
      sim.py[sim.dragIdx] = wy;
      if (sim.tx.length === sim.px.length) {
        sim.tx[sim.dragIdx] = wx;
        sim.ty[sim.dragIdx] = wy;
      }
      if (spatialHashRef.current) spatialHashRef.current.dirty = true;
      sim.energy = 0.14;
      if (Math.hypot(e.clientX - sim.panStartX, e.clientY - sim.panStartY) > 6) sim.dragMoved = true;
      return;
    }
    if (sim.isPanning) {
      sim.targetCamX = sim.panCamX - (e.clientX - sim.panStartX) / sim.scale;
      sim.targetCamY = sim.panCamY - (e.clientY - sim.panStartY) / sim.scale;
      return;
    }
    const hit = pickNodeAt(e.clientX, e.clientY);
    sim.hoveredIdx = hit;
    container.style.cursor = hit !== -1 ? 'pointer' : 'grab';
  };

  const handlePointerLeave = () => {
    const sim = simRef.current;
    if (sim.dragIdx === -1 && !sim.isPanning) {
      sim.hoveredIdx = -1;
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const sim = simRef.current;
    if (sim.dragIdx !== -1) {
      const idx = sim.dragIdx;
      const moved = sim.dragMoved;
      sim.dragIdx = -1;
      snapshotPositions();
      if (!moved) {
        const node = graphRef.current.nodes[idx];
        if (node) {
          if (node.kind === 'file' && node.file) {
            onOpenFile(node.file.id);
            window.dispatchEvent(new CustomEvent('mindforge:reveal-node', { detail: { nodeId: node.file.id } }));
          } else if (node.kind === 'folder' && onOpenFolder) {
            onOpenFolder(node.id);
          } else {
            setSelectedId((prev) => (prev === node.id ? null : node.id));
          }
        }
      }
    }
    if (sim.isPanning) {
      const moved = Math.hypot(e.clientX - sim.panStartX, e.clientY - sim.panStartY) > 6;
      sim.isPanning = false;
      if (!moved) setSelectedId(null);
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
      if (node?.file) onOpenFile(node.file.id);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const sim = simRef.current;
    const nextScale = Math.max(0.06, Math.min(4.5, sim.targetScale * (e.deltaY < 0 ? 1.15 : 0.86)));
    const mx = e.clientX - rect.left - rect.width * 0.5;
    const my = e.clientY - rect.top - rect.height * 0.5;
    const worldX = mx / sim.targetScale + sim.targetCamX;
    const worldY = my / sim.targetScale + sim.targetCamY;
    sim.targetScale = nextScale;
    sim.targetCamX = worldX - mx / nextScale;
    sim.targetCamY = worldY - my / nextScale;
  };

  const handleMinimapClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    const mm = minimapCanvasRef.current;
    if (!mm) return;
    const rect = mm.getBoundingClientRect();
    const sim = simRef.current;
    const b = sim.worldBounds;
    const spanX = Math.max(120, b.maxX - b.minX);
    const spanY = Math.max(100, b.maxY - b.minY);
    const mScale = Math.min((rect.width - 14) / spanX, (rect.height - 14) / spanY);
    const ox = (rect.width - spanX * mScale) * 0.5;
    const oy = (rect.height - spanY * mScale) * 0.5;
    sim.targetCamX = (e.clientX - rect.left - ox) / mScale + b.minX;
    sim.targetCamY = (e.clientY - rect.top - oy) / mScale + b.minY;
  }, []);

  const selectedNode = useMemo(
    () => (selectedId ? graph.nodes.find((n) => n.id === selectedId) ?? null : null),
    [selectedId, graph.nodes]
  );

  const selectedConnections = useMemo(() => {
    const outgoing: Array<{ node: GraphNode; relation: string; kind: GraphEdgeKind }> = [];
    const incoming: Array<{ node: GraphNode; relation: string; kind: GraphEdgeKind }> = [];
    if (!selectedNode) return { outgoing, incoming };
    for (const e of graph.edges) {
      if (e.from === selectedNode.id) outgoing.push({ node: graph.nodes[e.toIdx], relation: e.relation, kind: e.kind });
      else if (e.to === selectedNode.id) incoming.push({ node: graph.nodes[e.fromIdx], relation: e.relation, kind: e.kind });
    }
    return { outgoing, incoming };
  }, [selectedNode, graph]);

  const selectedSymbols = useMemo(
    () => (selectedNode?.file ? extractFileSymbols(selectedNode.file.content, selectedNode.file.language).slice(0, 8) : []),
    [selectedNode]
  );

  const availableLayerOrder = useMemo<GraphEdgeKind[]>(
    () => (['structure', 'import', 'symbol', 'wikilink', 'sql'] as GraphEdgeKind[]).filter((k) => fullTopology.availableKinds.has(k)),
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
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onContextMenu={handleContextMenu}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        className="relative h-full w-full flex-1 cursor-grab active:cursor-grabbing"
        style={{
          backgroundImage: `radial-gradient(${hexWithAlpha(palette.border, 0.32)} 1px, transparent 1px)`,
          backgroundSize: '28px 28px',
        }}
      >
        <canvas ref={edgeCanvasRef} className="pointer-events-none absolute inset-0" />
        <canvas ref={glCanvasRef} className="pointer-events-none absolute inset-0" />
        <canvas ref={labelCanvasRef} className="pointer-events-none absolute inset-0" />
      </div>

      <GraphOverlays
        projectProfile={projectProfile}
        nodeCount={graph.nodes.length}
        edgeCount={graph.edges.length}
        search={search}
        searchInputRef={searchInputRef}
        minimapCanvasRef={minimapCanvasRef}
        layoutMode={layoutMode}
        availableLayerOrder={availableLayerOrder}
        disabledLayers={disabledLayers}
        flowEnabled={flowEnabled}
        showHulls={showHulls}
        activeFileId={activeFileId}
        hasActiveFileNode={Boolean(activeFileId && graph.idxMap.has(activeFileId))}
        palette={palette}
        onClose={onClose}
        onSearchChange={setSearch}
        onSearchSubmit={handleSearchSubmit}
        onSetLayoutMode={setLayoutMode}
        onToggleLayer={toggleLayer}
        onToggleFlow={handleToggleFlow}
        onToggleHulls={handleToggleHulls}
        onMinimapClick={handleMinimapClick}
        onFocusActiveFile={handleFocusActiveFile}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onFitCamera={fitCamera}
        onResetLayout={handleResetLayout}
      />

      {selectedNode && (
        <GraphInspectorPanel
          selectedNode={selectedNode}
          isSelectedPinned={pinnedIds.has(selectedNode.id)}
          hopDepth={hopDepth}
          outgoing={selectedConnections.outgoing}
          incoming={selectedConnections.incoming}
          symbols={selectedSymbols}
          palette={palette}
          fontFamily={fontFamily}
          onTogglePin={togglePinNode}
          onClose={handleCloseInspector}
          onOpenFile={onOpenFile}
          onSetHopDepth={setHopDepth}
          onFocusNode={focusNodeById}
        />
      )}
    </div>
  );
};
