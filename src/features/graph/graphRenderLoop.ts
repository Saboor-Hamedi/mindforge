/**
 * @file src/features/graph/graphRenderLoop.ts
 * @description Lightweight requestAnimationFrame triple-pass renderer for
 * KnowledgeGraphView: Barnes-Hut physics/layout morphing, two-tier static vs.
 * pulse dirty caching, dynamic Radial ring & Layers swimlane guides, distinct
 * low-alpha Cluster hulls, WebGL SDF nodes, pill-backed hover labels, edge
 * relation micro-labels, zero-rerender hover card positioning, and minimap.
 */
import { MutableRefObject } from 'react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import {
  BarnesHutEngine,
  isSegmentInFrustum,
  LabelOccupancyGrid,
  SpatialHashGrid,
  WorldRect,
} from '../../utils/graphSpatial';
import {
  ActiveGraph,
  computeControlPoint,
  EDGE_COLORS,
  evalQuadBezier,
  GraphLayoutMode,
  LayerBandGuide,
  RadialRingGuide,
} from './graphTopology';
import {
  buildFolderColorMap,
  GraphColorBy,
  GraphNodeFilter,
  normalizeGitKey,
  resolveNodeColor,
} from './graphAnalysis';
import { initGraphGlResources } from './graphShaders';

export interface GraphSimState {
  px: Float32Array;
  py: Float32Array;
  tx: Float32Array;
  ty: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  camX: number;
  camY: number;
  scale: number;
  targetCamX: number;
  targetCamY: number;
  targetScale: number;
  energy: number;
  hoveredIdx: number;
  selectedIdx: number;
  dragIdx: number;
  dragMoved: boolean;
  isPanning: boolean;
  panStartX: number;
  panStartY: number;
  panCamX: number;
  panCamY: number;
  worldBounds: { minX: number; maxX: number; minY: number; maxY: number };
  radii: Float32Array;
  labelPriority: Int32Array;
  radialRings: RadialRingGuide[];
  layerBands: LayerBandGuide[];
}

export interface GraphRenderLoopParams {
  container: HTMLDivElement;
  edgeCanvas: HTMLCanvasElement;
  glCanvas: HTMLCanvasElement;
  labelCanvas: HTMLCanvasElement;
  minimapCanvasRef: MutableRefObject<HTMLCanvasElement | null>;
  zoomLabelRef?: MutableRefObject<HTMLButtonElement | null>;
  hoverCardRef?: MutableRefObject<HTMLDivElement | null>;
  simRef: MutableRefObject<GraphSimState>;
  barnesHutRef: MutableRefObject<BarnesHutEngine | null>;
  spatialHashRef: MutableRefObject<SpatialHashGrid | null>;
  labelGridRef: MutableRefObject<LabelOccupancyGrid | null>;
  graphRef: MutableRefObject<ActiveGraph>;
  paletteRef: MutableRefObject<ThemePalette>;
  searchRef: MutableRefObject<string>;
  activeFileIdRef: MutableRefObject<string | null>;
  fontFamilyRef: MutableRefObject<string>;
  layoutModeRef: MutableRefObject<GraphLayoutMode>;
  flowEnabledRef: MutableRefObject<boolean>;
  showHullsRef: MutableRefObject<boolean>;
  hopDepthRef: MutableRefObject<1 | 2>;
  pinnedIdsRef: MutableRefObject<Set<string>>;
  isActiveRef?: MutableRefObject<boolean>;
  colorByRef?: MutableRefObject<GraphColorBy>;
  nodeFilterRef?: MutableRefObject<GraphNodeFilter>;
  cycleNodeIdsRef?: MutableRefObject<Set<string>>;
  cycleEdgeIdsRef?: MutableRefObject<Set<string>>;
  hotspotIdsRef?: MutableRefObject<Set<string>>;
  orphanIdsRef?: MutableRefObject<Set<string>>;
  pathNodeIdsRef?: MutableRefObject<Set<string>>;
  pathEdgeIdsRef?: MutableRefObject<Set<string>>;
  pathOrderRef?: MutableRefObject<string[]>;
  blastModeRef?: MutableRefObject<boolean>;
  blastNodeIdsRef?: MutableRefObject<Set<string>>;
  blastEdgeIdsRef?: MutableRefObject<Set<string>>;
  gitStatusByPathRef?: MutableRefObject<Record<string, 'M' | 'A' | 'D' | 'U'> | undefined>;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function shortRelationLabel(relation: string): string {
  if (relation.startsWith('imports ')) return 'imports';
  if (relation.startsWith('uses ')) return relation.slice(0, 18);
  return relation.slice(0, 16);
}

/** Start the triple-pass WebGL/Canvas graph renderer and return its disposer. */
export function startGraphRenderLoop(params: GraphRenderLoopParams): () => void {
  const {
    container,
    edgeCanvas,
    glCanvas,
    labelCanvas,
    minimapCanvasRef,
    zoomLabelRef,
    hoverCardRef,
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
  } = params;

  const edgeCtx = edgeCanvas.getContext('2d');
  const gl = glCanvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false });
  const labelCtx = labelCanvas.getContext('2d');
  if (!edgeCtx || !labelCtx) return () => {};

  const glRes = gl ? initGraphGlResources(gl) : null;

  let nodeCap = 256;
  let nodePosScratch = new Float32Array(nodeCap * 2);
  let nodeSizeScratch = new Float32Array(nodeCap);
  let nodeColScratch = new Float32Array(nodeCap * 4);
  let nodeGlowScratch = new Float32Array(nodeCap);
  let nodePinScratch = new Float32Array(nodeCap);

  const MAX_PULSES = 96;
  const pulsePosScratch = new Float32Array(MAX_PULSES * 2);
  const pulseSizeScratch = new Float32Array(MAX_PULSES);
  const pulseColScratch = new Float32Array(MAX_PULSES * 4);
  // Pre-cached active flow edge metadata so pulse-only frames skip scanning all edges.
  interface FlowEdgeCache {
    fromIdx: number;
    toIdx: number;
    curveOffset: number;
    batched: boolean;
    r: number;
    g: number;
    b: number;
    direct: boolean;
    phaseOffset: number;
  }
  let flowEdgeCache: FlowEdgeCache[] = [];

  let edgeCap = 512;
  let edgePosScratch = new Float32Array(edgeCap * 4);
  let edgeColScratch = new Float32Array(edgeCap * 8);

  // Track allocated GPU buffer byte capacities so we reuse buffers with bufferSubData instead of reallocating.
  let glEdgePosCap = 0;
  let glEdgeColCap = 0;
  let glNodePosCap = 0;
  let glNodeSizeCap = 0;
  let glNodeColCap = 0;
  let glNodeGlowCap = 0;
  let glNodePinCap = 0;
  let glPulsePosCap = 0;
  let glPulseSizeCap = 0;
  let glPulseColCap = 0;

  const uploadFloatBuffer = (buf: WebGLBuffer, data: Float32Array, currentCap: number): number => {
    if (!gl) return currentCap;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const needed = data.byteLength;
    if (needed > currentCap) {
      const nextCap = Math.max(needed, currentCap * 2, 1024);
      gl.bufferData(gl.ARRAY_BUFFER, nextCap, gl.DYNAMIC_DRAW);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
      return nextCap;
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    return currentCap;
  };

  // Cached per-graph / per-colorBy / per-search typed tables to avoid per-frame regex/Map/toLowerCase work.
  let metaGraphRef: ActiveGraph | null = null;
  let lowerLabels: string[] = [];
  let lowerPaths: string[] = [];
  let gitKeys: string[] = [];
  let colorCacheSig = '';
  let prevGitMapRef: Record<string, 'M' | 'A' | 'D' | 'U'> | undefined = undefined;
  let resolvedRgb = new Float32Array(0);
  let dirtyGitMask = new Uint8Array(0);
  let searchCacheKey = '';
  let searchMatchMask = new Uint8Array(0);

  const ensureGraphMeta = (g: ActiveGraph) => {
    if (metaGraphRef === g) return;
    metaGraphRef = g;
    const n = g.nodes.length;
    lowerLabels = new Array(n);
    lowerPaths = new Array(n);
    gitKeys = new Array(n);
    for (let i = 0; i < n; i++) {
      lowerLabels[i] = g.nodes[i].label.toLowerCase();
      lowerPaths[i] = g.nodes[i].path.toLowerCase();
      gitKeys[i] = normalizeGitKey(g.nodes[i].path);
    }
    if (resolvedRgb.length < n * 3) resolvedRgb = new Float32Array(n * 3);
    if (dirtyGitMask.length < n) dirtyGitMask = new Uint8Array(n);
    if (searchMatchMask.length < n) searchMatchMask = new Uint8Array(n);
    colorCacheSig = '';
    searchCacheKey = '';
  };

  const ensureColorCache = (
    g: ActiveGraph,
    colorBy: GraphColorBy,
    gitMap: Record<string, 'M' | 'A' | 'D' | 'U'> | undefined,
    gitCount: number
  ) => {
    const sig = `${colorBy}|${gitCount}`;
    if (colorCacheSig === sig && prevGitMapRef === gitMap) return;
    colorCacheSig = sig;
    prevGitMapRef = gitMap;
    const folderColorMap = colorBy === 'folder' ? buildFolderColorMap(g) : new Map();
    const n = g.nodes.length;
    for (let i = 0; i < n; i++) {
      const col = resolveNodeColor(g.nodes[i], colorBy, gitMap, folderColorMap);
      resolvedRgb[i * 3] = col.rgb[0];
      resolvedRgb[i * 3 + 1] = col.rgb[1];
      resolvedRgb[i * 3 + 2] = col.rgb[2];
      dirtyGitMask[i] = gitMap && gitMap[gitKeys[i]] ? 1 : 0;
    }
  };

  const ensureSearchMask = (g: ActiveGraph, q: string) => {
    if (searchCacheKey === q) return;
    searchCacheKey = q;
    const n = g.nodes.length;
    if (!q) {
      searchMatchMask.fill(1, 0, n);
      return;
    }
    for (let i = 0; i < n; i++) {
      searchMatchMask[i] = lowerLabels[i].includes(q) || lowerPaths[i].includes(q) ? 1 : 0;
    }
  };

  const ensureNodeScratch = (n: number) => {
    if (n <= nodeCap) return;
    nodeCap = Math.max(n, nodeCap * 2);
    nodePosScratch = new Float32Array(nodeCap * 2);
    nodeSizeScratch = new Float32Array(nodeCap);
    nodeColScratch = new Float32Array(nodeCap * 4);
    nodeGlowScratch = new Float32Array(nodeCap);
    nodePinScratch = new Float32Array(nodeCap);
  };

  const ensureEdgeScratch = (e: number) => {
    if (e <= edgeCap) return;
    edgeCap = Math.max(e, edgeCap * 2);
    edgePosScratch = new Float32Array(edgeCap * 4);
    edgeColScratch = new Float32Array(edgeCap * 8);
  };

  // Track container size & position via ResizeObserver to avoid forced layout reads inside renderFrame.
  let cachedW = Math.max(1, container.clientWidth);
  let cachedH = Math.max(1, container.clientHeight);
  let cachedRectLeft = 0;
  let cachedRectTop = 0;
  let rectDirty = true;
  const syncContainerRect = () => {
    const r = container.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      cachedW = Math.max(1, Math.floor(r.width));
      cachedH = Math.max(1, Math.floor(r.height));
      cachedRectLeft = r.left;
      cachedRectTop = r.top;
    }
    rectDirty = false;
  };
  const ro = new ResizeObserver(() => {
    rectDirty = true;
  });
  ro.observe(container);
  const onWinResizeOrScroll = () => {
    rectDirty = true;
  };
  window.addEventListener('resize', onWinResizeOrScroll, { passive: true });
  window.addEventListener('scroll', onWinResizeOrScroll, { passive: true, capture: true });

  // Cache hover card height per hovered node index so moving/panning never triggers forced reflow.
  let lastCardHoveredIdx = -1;
  let cachedCardH = 176;

  // Remember how many vertices are currently uploaded to GPU buffers so pulse-only frames skip re-upload.
  let uploadedEdgeCount = 0;
  let uploadedNodeCount = 0;

  let rafId = 0;
  let idleTimerId: number | null = null;
  let disposed = false;
  let lastSig = '';
  let lastMinimapSig = '';
  let lastZoomPct = -1;
  let lastPulseDrawMs = 0;
  let lastActiveMs = 0;
  let lastFrameMs = performance.now();
  let prevCamX = simRef.current.camX;
  let prevCamY = simRef.current.camY;
  let prevScale = simRef.current.scale;
  let prevGraphRef = graphRef.current;

  const setActiveAttribs = (maxEnabled: number) => {
    if (!gl) return;
    for (let a = 0; a < 5; a++) {
      if (a < maxEnabled) gl.enableVertexAttribArray(a);
      else gl.disableVertexAttribArray(a);
    }
  };

  const drawGlScene = (w: number, h: number, dpr: number, sim: GraphSimState, pulseCount: number) => {
    if (!gl || !glRes) return;
    gl.viewport(0, 0, glCanvas.width, glCanvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    if (uploadedEdgeCount > 0) {
      gl.useProgram(glRes.edgeProg);
      gl.uniform2f(glRes.uEdgeRes, w, h);
      gl.uniform2f(glRes.uEdgeCam, sim.camX, sim.camY);
      gl.uniform1f(glRes.uEdgeScale, sim.scale);
      setActiveAttribs(0);
      gl.bindBuffer(gl.ARRAY_BUFFER, glRes.edgePosBuf);
      gl.enableVertexAttribArray(glRes.aEdgePos);
      gl.vertexAttribPointer(glRes.aEdgePos, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, glRes.edgeColBuf);
      gl.enableVertexAttribArray(glRes.aEdgeCol);
      gl.vertexAttribPointer(glRes.aEdgeCol, 4, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.LINES, 0, uploadedEdgeCount * 2);
    }

    if (pulseCount > 0) {
      gl.useProgram(glRes.pulseProg);
      gl.uniform2f(glRes.uPulseRes, w, h);
      gl.uniform2f(glRes.uPulseCam, sim.camX, sim.camY);
      gl.uniform1f(glRes.uPulseScale, sim.scale);
      gl.uniform1f(glRes.uPulseDpr, dpr);
      setActiveAttribs(0);
      glPulsePosCap = uploadFloatBuffer(glRes.pulsePosBuf, pulsePosScratch.subarray(0, pulseCount * 2), glPulsePosCap);
      gl.enableVertexAttribArray(glRes.aPulsePos);
      gl.vertexAttribPointer(glRes.aPulsePos, 2, gl.FLOAT, false, 0, 0);
      glPulseSizeCap = uploadFloatBuffer(glRes.pulseSizeBuf, pulseSizeScratch.subarray(0, pulseCount), glPulseSizeCap);
      gl.enableVertexAttribArray(glRes.aPulseSize);
      gl.vertexAttribPointer(glRes.aPulseSize, 1, gl.FLOAT, false, 0, 0);
      glPulseColCap = uploadFloatBuffer(glRes.pulseColBuf, pulseColScratch.subarray(0, pulseCount * 4), glPulseColCap);
      gl.enableVertexAttribArray(glRes.aPulseCol);
      gl.vertexAttribPointer(glRes.aPulseCol, 4, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.POINTS, 0, pulseCount);
    }

    if (uploadedNodeCount > 0) {
      gl.useProgram(glRes.nodeProg);
      gl.uniform2f(glRes.uNodeRes, w, h);
      gl.uniform2f(glRes.uNodeCam, sim.camX, sim.camY);
      gl.uniform1f(glRes.uNodeScale, sim.scale);
      gl.uniform1f(glRes.uNodeDpr, dpr);
      setActiveAttribs(0);
      gl.bindBuffer(gl.ARRAY_BUFFER, glRes.nodePosBuf);
      gl.enableVertexAttribArray(glRes.aNodePos);
      gl.vertexAttribPointer(glRes.aNodePos, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, glRes.nodeSizeBuf);
      gl.enableVertexAttribArray(glRes.aNodeSize);
      gl.vertexAttribPointer(glRes.aNodeSize, 1, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, glRes.nodeColBuf);
      gl.enableVertexAttribArray(glRes.aNodeCol);
      gl.vertexAttribPointer(glRes.aNodeCol, 4, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, glRes.nodeGlowBuf);
      gl.enableVertexAttribArray(glRes.aNodeGlow);
      gl.vertexAttribPointer(glRes.aNodeGlow, 1, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, glRes.nodePinBuf);
      gl.enableVertexAttribArray(glRes.aNodePin);
      gl.vertexAttribPointer(glRes.aNodePin, 1, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.POINTS, 0, uploadedNodeCount);
    }
  };

  const buildPulses = (sim: GraphSimState, timeSec: number): number => {
    const n = flowEdgeCache.length;
    if (n === 0 || sim.px.length === 0) return 0;
    for (let k = 0; k < n; k++) {
      const fe = flowEdgeCache[k];
      const x0 = sim.px[fe.fromIdx];
      const y0 = sim.py[fe.fromIdx];
      const x1 = sim.px[fe.toIdx];
      const y1 = sim.py[fe.toIdx];
      const phase = (timeSec * (fe.direct ? 0.52 : 0.28) + fe.phaseOffset) % 1;
      let pxW: number;
      let pyW: number;
      if (fe.batched) {
        pxW = x0 + (x1 - x0) * phase;
        pyW = y0 + (y1 - y0) * phase;
      } else {
        const [cx, cy] = computeControlPoint(x0, y0, x1, y1, fe.curveOffset);
        [pxW, pyW] = evalQuadBezier(x0, y0, cx, cy, x1, y1, phase);
      }
      pulsePosScratch[k * 2] = pxW;
      pulsePosScratch[k * 2 + 1] = pyW;
      pulseSizeScratch[k] = fe.direct ? 4.4 : 2.8;
      pulseColScratch[k * 4] = fe.r;
      pulseColScratch[k * 4 + 1] = fe.g;
      pulseColScratch[k * 4 + 2] = fe.b;
      pulseColScratch[k * 4 + 3] = fe.direct ? 0.96 : 0.72;
    }
    return n;
  };

  const syncHoverCard = (sim: GraphSimState, w: number, h: number) => {
    const card = hoverCardRef?.current;
    if (!card) return;
    if (sim.hoveredIdx < 0 || sim.hoveredIdx >= sim.px.length || sim.dragIdx !== -1 || sim.isPanning) {
      card.style.opacity = '0';
      lastCardHoveredIdx = -1;
      return;
    }
    if (lastCardHoveredIdx !== sim.hoveredIdx) {
      lastCardHoveredIdx = sim.hoveredIdx;
      cachedCardH = card.offsetHeight || 176;
    }
    const sx = cachedRectLeft + (sim.px[sim.hoveredIdx] - sim.camX) * sim.scale + w * 0.5;
    const sy = cachedRectTop + (sim.py[sim.hoveredIdx] - sim.camY) * sim.scale + h * 0.5;
    const cardW = 288;
    const cardH = cachedCardH;
    let tx = sx + 18;
    let ty = sy - 18;
    if (tx + cardW > window.innerWidth - 12) tx = sx - cardW - 18;
    if (tx < 12) tx = 12;
    if (ty + cardH > window.innerHeight - 12) ty = window.innerHeight - cardH - 12;
    if (ty < 12) ty = 12;
    card.style.transform = `translate3d(${Math.round(tx)}px, ${Math.round(ty)}px, 0)`;
    card.style.opacity = '1';
  };

  const renderFrame = (nowMs: number) => {
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) * 0.001));
    lastFrameMs = nowMs;

    if (isActiveRef && !isActiveRef.current) {
      if (hoverCardRef?.current) hoverCardRef.current.style.opacity = '0';
      idleTimerId = window.setTimeout(() => {
        idleTimerId = null;
        if (!disposed) rafId = window.requestAnimationFrame(renderFrame);
      }, 250);
      return;
    }

    if (rectDirty) syncContainerRect();
    const w = cachedW;
    const h = cachedH;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    let resized = false;
    const targetCW = Math.floor(w * dpr);
    const targetCH = Math.floor(h * dpr);
    for (const c of [edgeCanvas, glCanvas, labelCanvas]) {
      if (c.width !== targetCW || c.height !== targetCH) {
        c.width = targetCW;
        c.height = targetCH;
        c.style.width = `${w}px`;
        c.style.height = `${h}px`;
        resized = true;
      }
    }

    const sim = simRef.current;
    const g = graphRef.current;
    const pal = paletteRef.current;
    const q = searchRef.current.trim().toLowerCase();
    const mode = layoutModeRef.current;
    const pinned = pinnedIdsRef.current;
    const count = g.nodes.length;
    const bh = barnesHutRef.current!;
    const spatialHash = spatialHashRef.current!;
    const labelGrid = labelGridRef.current!;

    if (sim.isPanning) {
      // Zero-lag 1:1 mouse tracking while dragging the canvas.
      sim.camX = sim.targetCamX;
      sim.camY = sim.targetCamY;
    } else {
      const kCam = 1 - Math.exp(-22 * dt);
      const dCamX = sim.targetCamX - sim.camX;
      const dCamY = sim.targetCamY - sim.camY;
      sim.camX = Math.abs(dCamX) > 0.08 ? sim.camX + dCamX * kCam : sim.targetCamX;
      sim.camY = Math.abs(dCamY) > 0.08 ? sim.camY + dCamY * kCam : sim.targetCamY;
    }
    const kZoom = 1 - Math.exp(-24 * dt);
    const dScale = sim.targetScale - sim.scale;
    sim.scale = Math.abs(dScale) > 0.0004 ? sim.scale + dScale * kZoom : sim.targetScale;

    if (zoomLabelRef?.current) {
      const pct = Math.max(2, Math.round(sim.scale * 100));
      if (pct !== lastZoomPct) {
        lastZoomPct = pct;
        zoomLabelRef.current.textContent = `${pct}%`;
      }
    }

    const isZooming = Math.abs(sim.scale - prevScale) > 0.00025;
    const camMoved =
      Math.abs(sim.camX - prevCamX) > 0.01 ||
      Math.abs(sim.camY - prevCamY) > 0.01 ||
      isZooming;
    prevCamX = sim.camX;
    prevCamY = sim.camY;
    prevScale = sim.scale;

    const graphReplaced = g !== prevGraphRef;
    prevGraphRef = g;

    // Scalable O(N log N) Barnes-Hut physics or target layout morphing
    let positionsChanged = false;
    if (count > 0 && sim.px.length === count) {
      const { px, py, vx, vy, radii } = sim;
      if (mode === 'force') {
        if (sim.energy > 0.012) {
          positionsChanged = true;
          const theta = count > 2000 ? 0.92 : count > 400 ? 0.8 : 0.72;
          bh.applyRepulsion(px, py, vx, vy, radii, count, 1800, 64, theta, 0.22 * Math.min(1, sim.energy + 0.2));

          for (let ei = 0; ei < g.edges.length; ei++) {
            const e = g.edges[ei];
            const dx = px[e.toIdx] - px[e.fromIdx];
            const dy = py[e.toIdx] - py[e.fromIdx];
            const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
            const ideal = e.kind === 'structure' ? 108 : e.kind === 'sql' ? 124 : 172;
            const k = e.kind === 'structure' ? 0.022 : 0.009;
            const f = (d - ideal) * k * Math.min(1, sim.energy + 0.2);
            const fx = (dx / d) * f;
            const fy = (dy / d) * f;
            vx[e.fromIdx] += fx;
            vy[e.fromIdx] += fy;
            vx[e.toIdx] -= fx;
            vy[e.toIdx] -= fy;
          }
          let maxSpeed = 0;
          for (let i = 0; i < count; i++) {
            if (i === sim.dragIdx || pinned.has(g.nodes[i].id)) {
              vx[i] = 0;
              vy[i] = 0;
              continue;
            }
            vx[i] = (vx[i] - px[i] * 0.0018) * 0.66;
            vy[i] = (vy[i] - py[i] * 0.0018) * 0.66;
            if (Math.abs(vx[i]) < 0.05) vx[i] = 0;
            if (Math.abs(vy[i]) < 0.05) vy[i] = 0;
            const sp = Math.hypot(vx[i], vy[i]);
            if (sp > maxSpeed) maxSpeed = sp;
            if (sp > 0) {
              px[i] += Math.max(-8, Math.min(8, vx[i]));
              py[i] += Math.max(-8, Math.min(8, vy[i]));
            }
          }
          const nextEnergy = sim.dragIdx !== -1 ? 0.14 : Math.min(sim.energy * 0.9, maxSpeed * 0.12);
          if (nextEnergy <= 0.012 && sim.dragIdx === -1) {
            sim.energy = 0;
            vx.fill(0);
            vy.fill(0);
          } else {
            sim.energy = nextEnergy;
          }
        } else if (sim.energy !== 0) {
          sim.energy = 0;
          vx.fill(0);
          vy.fill(0);
        }
      } else if (sim.tx.length === count && sim.energy > 0.003) {
        positionsChanged = true;
        let maxDelta = 0;
        for (let i = 0; i < count; i++) {
          if (i === sim.dragIdx || pinned.has(g.nodes[i].id)) continue;
          const dx = sim.tx[i] - px[i];
          const dy = sim.ty[i] - py[i];
          if (Math.abs(dx) < 0.4 && Math.abs(dy) < 0.4) {
            px[i] = sim.tx[i];
            py[i] = sim.ty[i];
            continue;
          }
          px[i] += dx * 0.18;
          py[i] += dy * 0.18;
          const d = Math.hypot(dx, dy);
          if (d > maxDelta) maxDelta = d;
        }
        sim.energy = maxDelta < 0.4 ? 0 : maxDelta * 0.01;
      }

      if (positionsChanged) {
        spatialHash.dirty = true;
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (let i = 0; i < count; i++) {
          if (px[i] < minX) minX = px[i];
          if (px[i] > maxX) maxX = px[i];
          if (py[i] < minY) minY = py[i];
          if (py[i] > maxY) maxY = py[i];
        }
        sim.worldBounds = { minX: minX - 80, maxX: maxX + 80, minY: minY - 80, maxY: maxY + 80 };
      }
    }

    const focusIdx = sim.hoveredIdx !== -1 ? sim.hoveredIdx : sim.selectedIdx;
    const flowOn = flowEnabledRef.current;
    const colorBy: GraphColorBy = colorByRef?.current ?? 'language';
    const nodeFilter: GraphNodeFilter = nodeFilterRef?.current ?? 'all';
    const cycleNodes = cycleNodeIdsRef?.current;
    const cycleEdges = cycleEdgeIdsRef?.current;
    const hotspots = hotspotIdsRef?.current;
    const orphans = orphanIdsRef?.current;
    const pathNodes = pathNodeIdsRef?.current;
    const pathEdges = pathEdgeIdsRef?.current;
    const pathOrder = pathOrderRef?.current ?? [];
    const blastOn = Boolean(blastModeRef?.current && blastNodeIdsRef?.current && blastNodeIdsRef.current.size > 0);
    const blastNodes = blastOn ? blastNodeIdsRef?.current : null;
    const blastEdges = blastOn ? blastEdgeIdsRef?.current : null;
    const gitMap = gitStatusByPathRef?.current;
    const hasPathHighlight = Boolean(pathNodes && pathNodes.size > 0);

    const gitCount = gitMap ? Object.keys(gitMap).length : 0;
    const dragTick = sim.dragIdx !== -1 ? `${Math.round(sim.px[sim.dragIdx] ?? 0)}:${Math.round(sim.py[sim.dragIdx] ?? 0)}` : '';
    const frameSig = [
      w, h, dpr, Math.round(sim.camX * 2), Math.round(sim.camY * 2), Math.round(sim.scale * 1000),
      focusIdx, sim.hoveredIdx, sim.dragIdx, dragTick, sim.isPanning ? 1 : 0, q, mode,
      activeFileIdRef.current ?? '', showHullsRef.current ? 1 : 0, flowOn ? 1 : 0,
      hopDepthRef.current, pinned.size, pal.bg, fontFamilyRef.current,
      colorBy, nodeFilter, blastOn ? blastNodes?.size ?? 0 : 0, hasPathHighlight ? pathOrder.join(',') : '',
      cycleNodes?.size ?? 0, gitCount,
    ].join('|');

    const staticDirty = resized || graphReplaced || positionsChanged || camMoved || frameSig !== lastSig;

    // Fast path: when camera/layout are settled, ONLY animate GPU pulses without touching 2D canvases or node/edge buffers!
    if (!staticDirty) {
      if (sim.hoveredIdx !== -1 && hoverCardRef?.current && hoverCardRef.current.style.opacity !== '1') {
        syncHoverCard(sim, w, h);
      }
      if (flowOn && gl && glRes && flowEdgeCache.length > 0 && nowMs - lastPulseDrawMs >= 36) {
        lastPulseDrawMs = nowMs;
        const pCount = buildPulses(sim, nowMs * 0.001);
        drawGlScene(w, h, dpr, sim, pCount);
      } else if (!flowOn && nowMs - lastActiveMs > 320) {
        idleTimerId = window.setTimeout(() => {
          idleTimerId = null;
          if (!disposed) rafId = window.requestAnimationFrame(renderFrame);
        }, 64);
        return;
      }
      if (!disposed) rafId = window.requestAnimationFrame(renderFrame);
      return;
    }

    lastSig = frameSig;
    lastActiveMs = nowMs;
    lastPulseDrawMs = nowMs;

    ensureGraphMeta(g);
    ensureColorCache(g, colorBy, gitMap, gitCount);
    ensureSearchMask(g, q);

    const invScale = 1 / Math.max(0.015, sim.scale);
    const padWorld = 96 * invScale;
    const viewRect: WorldRect = {
      minX: sim.camX - w * 0.5 * invScale - padWorld,
      maxX: sim.camX + w * 0.5 * invScale + padWorld,
      minY: sim.camY - h * 0.5 * invScale - padWorld,
      maxY: sim.camY + h * 0.5 * invScale + padWorld,
    };

    const focusNeighbors =
      focusIdx !== -1
        ? hopDepthRef.current === 2 ? g.getTwoHopSet(focusIdx) : g.neighborSets[focusIdx]
        : null;
    const directNeighbors = focusIdx !== -1 ? g.neighborSets[focusIdx] : null;
    // Aggressively batch non-focused edges on GPU during pan/zoom or medium+ graphs for silky 60fps interaction.
    const useGpuEdgeBatch = Boolean(
      gl && glRes && (g.edges.length > 48 || sim.scale < 0.75 || sim.isPanning || isZooming)
    );

    // Pass 1: Layout guides, distinct non-muddy cluster hulls, and curved Bezier edges
    edgeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    edgeCtx.clearRect(0, 0, w, h);
    const toScreenX = (wx: number) => (wx - sim.camX) * sim.scale + w * 0.5;
    const toScreenY = (wy: number) => (wy - sim.camY) * sim.scale + h * 0.5;

    if (mode === 'radial' && sim.radialRings.length > 0) {
      const cx = toScreenX(0);
      const cy = toScreenY(0);
      edgeCtx.save();
      edgeCtx.strokeStyle = hexWithAlpha(pal.border, 0.48);
      edgeCtx.setLineDash([4, 6]);
      edgeCtx.lineWidth = 1;
      for (const ring of sim.radialRings) {
        const sr = ring.radius * sim.scale;
        if (sr < 12) continue;
        edgeCtx.beginPath();
        edgeCtx.arc(cx, cy, sr, 0, Math.PI * 2);
        edgeCtx.stroke();
      }
      edgeCtx.setLineDash([]);
      edgeCtx.font = `600 10px "${fontFamilyRef.current}", system-ui, sans-serif`;
      edgeCtx.textAlign = 'center';
      edgeCtx.textBaseline = 'middle';
      for (const ring of sim.radialRings) {
        const sr = ring.radius * sim.scale;
        if (sr < 32) continue;
        const label = `${ring.label} (${ring.count})`;
        const tw = edgeCtx.measureText(label).width + 12;
        const lx = cx;
        const ly = cy - sr;
        if (ly < -20 || ly > h + 20) continue;
        edgeCtx.fillStyle = hexWithAlpha(pal.sidebarBg, 0.88);
        drawRoundedRectPath(edgeCtx, lx - tw * 0.5, ly - 8, tw, 16, 6);
        edgeCtx.fill();
        edgeCtx.fillStyle = hexWithAlpha(pal.muted, 0.95);
        edgeCtx.fillText(label, lx, ly);
      }
      edgeCtx.restore();
    }

    if (mode === 'hierarchy' && sim.layerBands.length > 0) {
      edgeCtx.save();
      edgeCtx.font = `600 10.5px "${fontFamilyRef.current}", system-ui, sans-serif`;
      edgeCtx.textAlign = 'left';
      edgeCtx.textBaseline = 'middle';
      for (const band of sim.layerBands) {
        const sx0 = toScreenX(band.xLeft);
        const sx1 = toScreenX(band.xRight);
        const sy0 = toScreenY(band.yTop);
        const sy1 = toScreenY(band.yBottom);
        if (sx1 < -40 || sx0 > w + 40 || sy1 < -40 || sy0 > h + 40) continue;
        const [r, gr, b] = band.rgb;
        const bw = Math.max(40, sx1 - sx0);
        const bhPx = Math.max(24, sy1 - sy0);
        edgeCtx.fillStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, 0.038)`;
        edgeCtx.strokeStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, 0.2)`;
        edgeCtx.lineWidth = 1;
        drawRoundedRectPath(edgeCtx, sx0, sy0, bw, bhPx, 12);
        edgeCtx.fill();
        edgeCtx.stroke();

        const title = `${band.label} · ${band.count}`;
        edgeCtx.fillStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, 0.9)`;
        edgeCtx.fillText(title, sx0 + 14, sy0 + 15);
      }
      edgeCtx.restore();
    }

    if (showHullsRef.current && mode === 'force' && g.clusters.length > 0 && count < 4000) {
      const worldSpan = Math.max(
        180,
        Math.hypot(sim.worldBounds.maxX - sim.worldBounds.minX, sim.worldBounds.maxY - sim.worldBounds.minY)
      );
      edgeCtx.save();
      edgeCtx.font = `600 10px "${fontFamilyRef.current}", system-ui, sans-serif`;
      edgeCtx.textAlign = 'center';
      edgeCtx.textBaseline = 'middle';
      for (let ci = 0; ci < g.clusters.length; ci++) {
        const cluster = g.clusters[ci];
        let sumX = 0;
        let sumY = 0;
        for (let mi = 0; mi < cluster.members.length; mi++) {
          const mIdx = cluster.members[mi];
          sumX += sim.px[mIdx];
          sumY += sim.py[mIdx];
        }
        const cx = sumX / cluster.members.length;
        const cy = sumY / cluster.members.length;
        let maxR = 42;
        for (let mi = 0; mi < cluster.members.length; mi++) {
          const mIdx = cluster.members[mi];
          const dist = Math.hypot(sim.px[mIdx] - cx, sim.py[mIdx] - cy) + g.nodes[mIdx].radius + 22;
          if (dist > maxR) maxR = dist;
        }
        // Skip giant outer hulls so overlapping ancestor folders never wash out the canvas.
        if (maxR > worldSpan * 0.44) continue;
        const sx = toScreenX(cx);
        const sy = toScreenY(cy);
        const sr = maxR * sim.scale;
        if (sr < 18 || sx + sr < 0 || sx - sr > w || sy + sr < 0 || sy - sr > h) continue;
        const [r, gr, b] = cluster.rgb;
        const activeCluster = focusIdx === -1 || cluster.memberSet.has(focusIdx);
        const dim = activeCluster ? 1 : 0.25;
        edgeCtx.fillStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, ${(0.028 * dim).toFixed(3)})`;
        edgeCtx.strokeStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, ${(0.24 * dim).toFixed(3)})`;
        edgeCtx.lineWidth = 1;
        edgeCtx.setLineDash([4, 5]);
        edgeCtx.beginPath();
        edgeCtx.arc(sx, sy, sr, 0, Math.PI * 2);
        edgeCtx.fill();
        edgeCtx.stroke();
        edgeCtx.setLineDash([]);

        if (sr > 36 && sim.scale >= 0.22) {
          const lbl = cluster.label;
          const tw = Math.min(130, edgeCtx.measureText(lbl).width + 12);
          const ly = sy - sr;
          if (ly > 8 && ly < h - 8) {
            edgeCtx.globalAlpha = dim;
            edgeCtx.fillStyle = hexWithAlpha(pal.sidebarBg, 0.86);
            drawRoundedRectPath(edgeCtx, sx - tw * 0.5, ly - 8, tw, 16, 6);
            edgeCtx.fill();
            edgeCtx.fillStyle = `rgb(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)})`;
            edgeCtx.fillText(lbl, sx, ly, tw - 8);
            edgeCtx.globalAlpha = 1;
          }
        }
      }
      edgeCtx.restore();
    }

    let gpuEdgeCount = 0;
    flowEdgeCache = [];
    const directRelationLabels: Array<{ x: number; y: number; text: string; color: string }> = [];
    const collectRelationLabels = focusIdx !== -1 && directNeighbors !== null && directNeighbors.size <= 14 && sim.scale >= 0.34;
    if (useGpuEdgeBatch) ensureEdgeScratch(g.edges.length);

    for (let i = 0; i < g.edges.length; i++) {
      const e = g.edges[i];
      const x0 = sim.px[e.fromIdx];
      const y0 = sim.py[e.fromIdx];
      const x1 = sim.px[e.toIdx];
      const y1 = sim.py[e.toIdx];
      if (!isSegmentInFrustum(x0, y0, x1, y1, viewRect)) continue;

      const isDirectFocus = focusIdx !== -1 && (e.fromIdx === focusIdx || e.toIdx === focusIdx);
      const isTwoHopFocus =
        focusIdx !== -1 &&
        hopDepthRef.current === 2 &&
        !isDirectFocus &&
        (directNeighbors?.has(e.fromIdx) || directNeighbors?.has(e.toIdx)) &&
        Boolean(focusNeighbors?.has(e.fromIdx) && focusNeighbors?.has(e.toIdx));
      const isPathEdge = Boolean(hasPathHighlight && pathEdges?.has(e.id));
      const isBlastEdge = Boolean(blastOn && blastEdges?.has(e.id));
      const isCycleEdge = Boolean((nodeFilter === 'cycles' || (focusIdx !== -1 && cycleNodes?.has(g.nodes[focusIdx].id))) && cycleEdges?.has(e.id));

      let alpha =
        focusIdx === -1 ? (e.kind === 'structure' ? 0.22 : 0.44) : isDirectFocus ? 0.92 : isTwoHopFocus ? 0.42 : 0.045;
      if (hasPathHighlight) alpha = isPathEdge ? 0.98 : 0.05;
      else if (blastOn) alpha = isBlastEdge ? 0.94 : 0.04;
      else if (nodeFilter === 'cycles') alpha = isCycleEdge ? 0.95 : 0.045;
      else if (nodeFilter === 'orphans') alpha = 0.06;
      else if (nodeFilter === 'hotspots') {
        const bothHot = hotspots?.has(e.from) || hotspots?.has(e.to);
        alpha = bothHot ? Math.max(alpha, 0.55) : 0.05;
      }

      let [r, gr, b] = EDGE_COLORS[e.kind];
      if (isPathEdge) { r = 0.13; gr = 0.83; b = 0.93; }
      else if (isCycleEdge) { r = 0.98; gr = 0.65; b = 0.15; }
      else if (isBlastEdge) { r = 0.98; gr = 0.68; b = 0.22; }

      const batchedThisEdge = useGpuEdgeBatch && !isDirectFocus && !isPathEdge && !isBlastEdge && !isCycleEdge;
      if (batchedThisEdge) {
        const pOff = gpuEdgeCount * 4;
        edgePosScratch[pOff] = x0;
        edgePosScratch[pOff + 1] = y0;
        edgePosScratch[pOff + 2] = x1;
        edgePosScratch[pOff + 3] = y1;
        const cOff = gpuEdgeCount * 8;
        edgeColScratch[cOff] = r; edgeColScratch[cOff + 1] = gr; edgeColScratch[cOff + 2] = b; edgeColScratch[cOff + 3] = alpha;
        edgeColScratch[cOff + 4] = r; edgeColScratch[cOff + 5] = gr; edgeColScratch[cOff + 6] = b; edgeColScratch[cOff + 7] = alpha;
        gpuEdgeCount++;
      } else {
        const [cx, cy] = computeControlPoint(x0, y0, x1, y1, e.curveOffset);
        const sx0 = toScreenX(x0);
        const sy0 = toScreenY(y0);
        const scx = toScreenX(cx);
        const scy = toScreenY(cy);
        const sx1 = toScreenX(x1);
        const sy1 = toScreenY(y1);

        edgeCtx.strokeStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, ${alpha})`;
        edgeCtx.lineWidth = isPathEdge ? 2.8 : isBlastEdge || isCycleEdge ? 2.3 : isDirectFocus ? 2.0 : e.kind === 'structure' ? 1 : 1.25;
        edgeCtx.beginPath();
        edgeCtx.moveTo(sx0, sy0);
        edgeCtx.quadraticCurveTo(scx, scy, sx1, sy1);
        edgeCtx.stroke();

        if ((isDirectFocus || isPathEdge || isBlastEdge || isCycleEdge) && e.kind !== 'structure') {
          const [ax, ay] = evalQuadBezier(sx0, sy0, scx, scy, sx1, sy1, 0.82);
          const [bx, by] = evalQuadBezier(sx0, sy0, scx, scy, sx1, sy1, 0.78);
          const ang = Math.atan2(ay - by, ax - bx);
          edgeCtx.fillStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, 0.96)`;
          edgeCtx.beginPath();
          edgeCtx.moveTo(ax, ay);
          edgeCtx.lineTo(ax - 7.5 * Math.cos(ang - 0.42), ay - 7.5 * Math.sin(ang - 0.42));
          edgeCtx.lineTo(ax - 7.5 * Math.cos(ang + 0.42), ay - 7.5 * Math.sin(ang + 0.42));
          edgeCtx.closePath();
          edgeCtx.fill();
        }

        if (collectRelationLabels && isDirectFocus && e.kind !== 'structure') {
          const [mx, my] = evalQuadBezier(sx0, sy0, scx, scy, sx1, sy1, 0.5);
          directRelationLabels.push({
            x: mx,
            y: my,
            text: shortRelationLabel(e.relation),
            color: `rgb(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)})`,
          });
        }
      }

      if (
        flowOn &&
        flowEdgeCache.length < MAX_PULSES &&
        e.kind !== 'structure' &&
        (hasPathHighlight ? isPathEdge : blastOn ? isBlastEdge : nodeFilter === 'cycles' ? isCycleEdge : focusIdx === -1 || isDirectFocus || isTwoHopFocus)
      ) {
        flowEdgeCache.push({
          fromIdx: e.fromIdx,
          toIdx: e.toIdx,
          curveOffset: e.curveOffset,
          batched: batchedThisEdge,
          r,
          g: gr,
          b,
          direct: isDirectFocus || isPathEdge || isBlastEdge || isCycleEdge,
          phaseOffset: (i * 0.37) % 1,
        });
      }
    }

    // Pass 2: Stream static GPU buffers via bufferSubData (zero reallocation), then draw
    if (gl && glRes) {
      uploadedEdgeCount = gpuEdgeCount;
      if (gpuEdgeCount > 0) {
        glEdgePosCap = uploadFloatBuffer(glRes.edgePosBuf, edgePosScratch.subarray(0, gpuEdgeCount * 4), glEdgePosCap);
        glEdgeColCap = uploadFloatBuffer(glRes.edgeColBuf, edgeColScratch.subarray(0, gpuEdgeCount * 8), glEdgeColCap);
      }

      uploadedNodeCount = 0;
      if (count > 0 && sim.px.length === count) {
        ensureNodeScratch(count);
        let visCount = 0;
        const activeId = activeFileIdRef.current;
        for (let i = 0; i < count; i++) {
          const x = sim.px[i];
          const y = sim.py[i];
          if (x < viewRect.minX || x > viewRect.maxX || y < viewRect.minY || y > viewRect.maxY) continue;
          const n = g.nodes[i];
          const matchesSearch = searchMatchMask[i] === 1;
          const isFocus = i === focusIdx;
          const isDirect = directNeighbors?.has(i) ?? false;
          const isTwoHop = focusNeighbors?.has(i) ?? false;
          const isActiveFile = n.id === activeId;
          const isInPath = Boolean(hasPathHighlight && pathNodes?.has(n.id));
          const isInBlast = Boolean(blastOn && blastNodes?.has(n.id));
          const isInCycle = Boolean(cycleNodes?.has(n.id));
          const isDirtyGit = dirtyGitMask[i] === 1;

          let filterMatch = true;
          if (nodeFilter === 'hotspots') filterMatch = Boolean(hotspots?.has(n.id));
          else if (nodeFilter === 'orphans') filterMatch = Boolean(orphans?.has(n.id));
          else if (nodeFilter === 'cycles') filterMatch = isInCycle;

          let alpha = 0.96;
          if (!matchesSearch || !filterMatch) alpha = 0.14;
          else if (hasPathHighlight) alpha = isInPath ? 1 : 0.14;
          else if (blastOn) alpha = isInBlast ? 1 : 0.12;
          else if (focusIdx !== -1 && !isFocus && !isTwoHop) alpha = 0.18;
          else if (focusIdx !== -1 && !isFocus && !isDirect && isTwoHop) alpha = 0.65;

          const glow =
            isFocus || isInPath
              ? 1.0
              : isInBlast
                ? 0.85
                : isActiveFile
                  ? 0.72
                  : isDirtyGit
                    ? 0.68
                    : nodeFilter === 'cycles' && isInCycle
                      ? 0.82
                      : isDirect
                        ? 0.58
                        : isTwoHop
                          ? 0.28
                          : 0.12;

          nodePosScratch[visCount * 2] = x;
          nodePosScratch[visCount * 2 + 1] = y;
          nodeSizeScratch[visCount] = n.radius * (isFocus || isInPath ? 1.35 : isInBlast || isDirect ? 1.14 : isActiveFile ? 1.16 : 1.0);
          nodeGlowScratch[visCount] = glow;
          nodePinScratch[visCount] = pinned.has(n.id) ? 1.0 : 0.0;
          nodeColScratch[visCount * 4] = isInPath ? 0.13 : resolvedRgb[i * 3];
          nodeColScratch[visCount * 4 + 1] = isInPath ? 0.83 : resolvedRgb[i * 3 + 1];
          nodeColScratch[visCount * 4 + 2] = isInPath ? 0.93 : resolvedRgb[i * 3 + 2];
          nodeColScratch[visCount * 4 + 3] = alpha;
          visCount++;
        }
        uploadedNodeCount = visCount;
        if (visCount > 0) {
          glNodePosCap = uploadFloatBuffer(glRes.nodePosBuf, nodePosScratch.subarray(0, visCount * 2), glNodePosCap);
          glNodeSizeCap = uploadFloatBuffer(glRes.nodeSizeBuf, nodeSizeScratch.subarray(0, visCount), glNodeSizeCap);
          glNodeColCap = uploadFloatBuffer(glRes.nodeColBuf, nodeColScratch.subarray(0, visCount * 4), glNodeColCap);
          glNodeGlowCap = uploadFloatBuffer(glRes.nodeGlowBuf, nodeGlowScratch.subarray(0, visCount), glNodeGlowCap);
          glNodePinCap = uploadFloatBuffer(glRes.nodePinBuf, nodePinScratch.subarray(0, visCount), glNodePinCap);
        }
      }

      const pCount = flowOn ? buildPulses(sim, nowMs * 0.001) : 0;
      drawGlScene(w, h, dpr, sim, pCount);
    } else {
      for (let i = 0; i < count; i++) {
        const x = sim.px[i];
        const y = sim.py[i];
        if (x < viewRect.minX || x > viewRect.maxX || y < viewRect.minY || y > viewRect.maxY) continue;
        const n = g.nodes[i];
        edgeCtx.fillStyle = n.color;
        edgeCtx.beginPath();
        edgeCtx.arc(toScreenX(x), toScreenY(y), Math.max(4, n.radius * sim.scale * 0.72), 0, Math.PI * 2);
        edgeCtx.fill();
      }
    }

    // Pass 3: Collision-free retina labels + pill-backed hover/focus labels + relation micro-pills
    labelCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    labelCtx.clearRect(0, 0, w, h);
    labelCtx.textAlign = 'center';
    labelCtx.textBaseline = 'middle';
    const labelFontSize = Math.max(10, Math.min(12.5, 11 * Math.pow(Math.max(0.25, sim.scale), 0.25)));
    labelCtx.font = `500 ${labelFontSize.toFixed(1)}px "${fontFamilyRef.current}", monospace`;

    // Direct edge relation micro-labels while hovering/selecting a node
    if (directRelationLabels.length > 0) {
      labelCtx.font = `500 9.5px "${fontFamilyRef.current}", system-ui, sans-serif`;
      for (const rl of directRelationLabels) {
        const tw = labelCtx.measureText(rl.text).width + 10;
        labelCtx.fillStyle = hexWithAlpha(pal.sidebarBg, 0.9);
        drawRoundedRectPath(labelCtx, rl.x - tw * 0.5, rl.y - 7.5, tw, 15, 5);
        labelCtx.fill();
        labelCtx.strokeStyle = hexWithAlpha(pal.border, 0.7);
        labelCtx.lineWidth = 0.75;
        labelCtx.stroke();
        labelCtx.fillStyle = rl.color;
        labelCtx.fillText(rl.text, rl.x, rl.y);
      }
      labelCtx.font = `500 ${labelFontSize.toFixed(1)}px "${fontFamilyRef.current}", monospace`;
    }

    labelGrid.reset(w, h);
    const maxLabels = sim.scale < 0.25 ? 28 : sim.scale < 0.5 ? 60 : 150;
    let drawnLabels = 0;

    const tryDrawLabel = (i: number, forceImportant: boolean, withPill: boolean) => {
      if (drawnLabels >= maxLabels && !forceImportant) return;
      if (i < 0 || i >= sim.px.length || i >= count) return;
      const n = g.nodes[i];
      const sx = toScreenX(sim.px[i]);
      const sy = toScreenY(sim.py[i]);
      if (sx < -100 || sx > w + 100 || sy < -44 || sy > h + 44) return;

      const matchesSearch = searchMatchMask[i] === 1;
      const isFocus = i === focusIdx;
      const isDirect = directNeighbors?.has(i) ?? false;
      const isNeighbor = focusNeighbors?.has(i) ?? false;
      const isActiveFile = n.id === activeFileIdRef.current;

      if (!forceImportant && !isFocus && !isNeighbor && !isActiveFile && sim.scale < 0.4 && n.degree < 3 && !q) return;

      const textW = withPill ? labelCtx.measureText(n.label).width : Math.min(180, Math.max(40, n.label.length * labelFontSize * 0.62));
      const padX = withPill ? 7 : 2;
      const boxW = textW + padX * 2;
      const boxH = labelFontSize + (withPill ? 7 : 4);
      const nodeScreenR = Math.max(7, n.radius * sim.scale * (isFocus ? 1.1 : 0.85));
      // Draw the focused/hovered label cleanly ABOVE its node so it stands out immediately.
      const cyLabel = isFocus ? sy - nodeScreenR - boxH * 0.5 - 6 : sy + nodeScreenR + boxH * 0.5 + 5;

      if (!isFocus && !labelGrid.tryPlace(sx - boxW * 0.5, cyLabel - boxH * 0.5, sx + boxW * 0.5, cyLabel + boxH * 0.5)) {
        return;
      }

      let alpha = 0.88;
      if (!matchesSearch) alpha = 0.14;
      else if (focusIdx !== -1 && !isFocus && !isNeighbor) alpha = 0.14;
      else if (isFocus || isDirect || isActiveFile) alpha = 1;

      labelCtx.globalAlpha = alpha;
      if (withPill) {
        labelCtx.fillStyle = hexWithAlpha(pal.sidebarBg, isFocus ? 0.96 : 0.9);
        drawRoundedRectPath(labelCtx, sx - boxW * 0.5, cyLabel - boxH * 0.5, boxW, boxH, 6);
        labelCtx.fill();
        labelCtx.strokeStyle = isFocus ? hexWithAlpha(n.color, 0.85) : hexWithAlpha(pal.border, 0.65);
        labelCtx.lineWidth = isFocus ? 1.2 : 0.8;
        labelCtx.stroke();
      }
      labelCtx.font = `${isFocus ? 600 : 500} ${labelFontSize.toFixed(1)}px "${fontFamilyRef.current}", monospace`;
      labelCtx.fillStyle = isFocus ? pal.text : n.kind === 'folder' ? n.color : pal.text;
      labelCtx.fillText(n.label, sx, cyLabel);
      drawnLabels++;
    };

    if (focusIdx !== -1) tryDrawLabel(focusIdx, true, true);
    if (activeFileIdRef.current) {
      const activeIdx = g.idxMap.get(activeFileIdRef.current);
      if (activeIdx !== undefined && activeIdx !== focusIdx) tryDrawLabel(activeIdx, true, focusIdx === -1);
    }
    if (focusIdx !== -1 && directNeighbors && directNeighbors.size <= 16) {
      for (const nIdx of directNeighbors) {
        if (nIdx !== focusIdx) tryDrawLabel(nIdx, true, true);
      }
    }

    const isMovingCamera = sim.isPanning || isZooming || sim.dragIdx !== -1;
    if (!isMovingCamera || count <= 80) {
      const order = sim.labelPriority;
      const orderLen = order.length === count ? count : 0;
      const capLabels = isMovingCamera ? Math.min(maxLabels, 28) : maxLabels;
      for (let k = 0; k < count && drawnLabels < capLabels; k++) {
        const idx = orderLen ? order[k] : k;
        if (idx === focusIdx) continue;
        if (focusIdx !== -1 && directNeighbors?.has(idx)) continue;
        tryDrawLabel(idx, false, false);
      }
    }
    // Draw folded folder count badges (+N) and shortest-path step numbers (1, 2, 3...)
    for (let i = 0; i < count; i++) {
      if (i >= sim.px.length) break;
      const n = g.nodes[i];
      if (!n.collapsedChildCount) continue;
      const sx = toScreenX(sim.px[i]);
      const sy = toScreenY(sim.py[i]);
      if (sx < -30 || sx > w + 30 || sy < -30 || sy > h + 30) continue;
      const badge = `+${n.collapsedChildCount}`;
      labelCtx.font = `700 9px "${fontFamilyRef.current}", system-ui, sans-serif`;
      const bw = Math.max(18, labelCtx.measureText(badge).width + 8);
      labelCtx.fillStyle = '#0F172A';
      drawRoundedRectPath(labelCtx, sx - bw * 0.5, sy - 7, bw, 14, 7);
      labelCtx.fill();
      labelCtx.strokeStyle = '#7DD3FC';
      labelCtx.lineWidth = 1;
      labelCtx.stroke();
      labelCtx.fillStyle = '#E0F2FE';
      labelCtx.fillText(badge, sx, sy);
    }

    if (hasPathHighlight && pathOrder.length > 0) {
      labelCtx.font = `700 9.5px "${fontFamilyRef.current}", system-ui, sans-serif`;
      pathOrder.forEach((pid, stepIdx) => {
        const idx = g.idxMap.get(pid);
        if (idx === undefined || idx >= sim.px.length) return;
        const sx = toScreenX(sim.px[idx]);
        const sy = toScreenY(sim.py[idx]);
        labelCtx.fillStyle = '#0891B2';
        labelCtx.beginPath();
        labelCtx.arc(sx, sy, 8.5, 0, Math.PI * 2);
        labelCtx.fill();
        labelCtx.strokeStyle = '#E0F2FE';
        labelCtx.lineWidth = 1.2;
        labelCtx.stroke();
        labelCtx.fillStyle = '#FFFFFF';
        labelCtx.fillText(String(stepIdx + 1), sx, sy + 0.5);
      });
    }

    labelCtx.font = `500 ${labelFontSize.toFixed(1)}px "${fontFamilyRef.current}", monospace`;
    labelCtx.globalAlpha = 1;

    syncHoverCard(sim, w, h);

    // Pass 4: Cached interactive minimap
    const mm = minimapCanvasRef.current;
    const minimapSig = `${Math.round(sim.camX)}|${Math.round(sim.camY)}|${Math.round(sim.scale * 200)}|${focusIdx}|${pal.bg}`;
    if (mm && count > 0 && (resized || graphReplaced || positionsChanged || minimapSig !== lastMinimapSig)) {
      lastMinimapSig = minimapSig;
      const mw = 136;
      const mh = 88;
      if (mm.width !== Math.floor(mw * dpr) || mm.height !== Math.floor(mh * dpr)) {
        mm.width = Math.floor(mw * dpr);
        mm.height = Math.floor(mh * dpr);
      }
      const mctx = mm.getContext('2d');
      if (mctx) {
        mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        mctx.clearRect(0, 0, mw, mh);
        const b = sim.worldBounds;
        const spanX = Math.max(120, b.maxX - b.minX);
        const spanY = Math.max(100, b.maxY - b.minY);
        const mScale = Math.min((mw - 14) / spanX, (mh - 14) / spanY);
        const ox = (mw - spanX * mScale) * 0.5;
        const oy = (mh - spanY * mScale) * 0.5;
        const mx = (wx: number) => ox + (wx - b.minX) * mScale;
        const my = (wy: number) => oy + (wy - b.minY) * mScale;

        const edgeStride = Math.max(1, Math.floor(g.edges.length / 800));
        mctx.strokeStyle = hexWithAlpha(pal.border, 0.35);
        mctx.lineWidth = 0.6;
        mctx.beginPath();
        for (let ei = 0; ei < g.edges.length; ei += edgeStride) {
          const e = g.edges[ei];
          if (e.fromIdx >= sim.px.length || e.toIdx >= sim.px.length) continue;
          mctx.moveTo(mx(sim.px[e.fromIdx]), my(sim.py[e.fromIdx]));
          mctx.lineTo(mx(sim.px[e.toIdx]), my(sim.py[e.toIdx]));
        }
        mctx.stroke();

        const nodeStride = Math.max(1, Math.floor(count / 1200));
        for (let i = 0; i < count; i += nodeStride) {
          if (i >= sim.px.length) break;
          mctx.fillStyle = i === focusIdx ? '#79C0FF' : g.nodes[i].color;
          mctx.beginPath();
          mctx.arc(mx(sim.px[i]), my(sim.py[i]), i === focusIdx ? 2.6 : 1.7, 0, Math.PI * 2);
          mctx.fill();
        }

        const viewW = w / Math.max(0.015, sim.scale);
        const viewH = h / Math.max(0.015, sim.scale);
        mctx.strokeStyle = 'rgba(121, 192, 255, 0.85)';
        mctx.fillStyle = 'rgba(121, 192, 255, 0.08)';
        mctx.lineWidth = 1;
        mctx.fillRect(mx(sim.camX - viewW * 0.5), my(sim.camY - viewH * 0.5), viewW * mScale, viewH * mScale);
        mctx.strokeRect(mx(sim.camX - viewW * 0.5), my(sim.camY - viewH * 0.5), viewW * mScale, viewH * mScale);
      }
    }

    if (!disposed) rafId = window.requestAnimationFrame(renderFrame);
  };

  rafId = window.requestAnimationFrame(renderFrame);
  return () => {
    disposed = true;
    window.cancelAnimationFrame(rafId);
    if (idleTimerId !== null) window.clearTimeout(idleTimerId);
    ro.disconnect();
    window.removeEventListener('resize', onWinResizeOrScroll);
    window.removeEventListener('scroll', onWinResizeOrScroll, true);
  };
}
