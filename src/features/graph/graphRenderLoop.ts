/**
 * @file src/features/graph/graphRenderLoop.ts
 * @description Ultra-fast, on-demand WebGL + 2D Canvas renderer for KnowledgeGraphView.
 *
 * Key performance invariants:
 * 1. Two-tier dirty pipeline: panning & zooming NEVER rebuild or re-upload GPU buffers;
 *    they only update camera uniforms (u_cam, u_scale) and draw accent 2D curves.
 * 2. Cached cluster hull geometry & offscreen-cached minimap (zero per-frame scans).
 * 3. True idle sleep: when settled and flow pulses are off, RAF stops completely until
 *    woken via `wake()` on user input or state change.
 * 4. Cycle highlights ONLY activate in the explicit `cycles` filter — never on hover.
 */
import { MutableRefObject } from 'react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import {
  BarnesHutEngine,
  LabelOccupancyGrid,
  SpatialHashGrid,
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

export interface GraphRenderLoopHandle {
  dispose: () => void;
  wake: () => void;
}

export interface GraphRenderLoopParams {
  container: HTMLDivElement;
  edgeCanvas: HTMLCanvasElement;
  glCanvas: HTMLCanvasElement;
  labelCanvas: HTMLCanvasElement;
  minimapCanvasRef: MutableRefObject<HTMLCanvasElement | null>;
  zoomLabelRef?: MutableRefObject<HTMLButtonElement | null>;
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

interface AccentEdgeItem {
  idx: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
  width: number;
  arrow: boolean;
  direct: boolean;
}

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

interface CachedHull {
  cx: number;
  cy: number;
  maxR: number;
  label: string;
  labelW: number;
  rgb: [number, number, number];
  memberSet: Set<number>;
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

/** Start the on-demand WebGL/Canvas graph renderer and return its control handle. */
export function startGraphRenderLoop(params: GraphRenderLoopParams): GraphRenderLoopHandle {
  const {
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
  } = params;

  const edgeCtx = edgeCanvas.getContext('2d');
  const gl = glCanvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false });
  const labelCtx = labelCanvas.getContext('2d');
  if (!edgeCtx || !labelCtx) return { dispose: () => {}, wake: () => {} };

  const glRes = gl ? initGraphGlResources(gl) : null;

  let nodeCap = 256;
  let nodePosScratch = new Float32Array(nodeCap * 2);
  let nodeSizeScratch = new Float32Array(nodeCap);
  let nodeColScratch = new Float32Array(nodeCap * 4);
  let nodeGlowScratch = new Float32Array(nodeCap);
  let nodePinScratch = new Float32Array(nodeCap);

  const MAX_PULSES = 80;
  const pulsePosScratch = new Float32Array(MAX_PULSES * 2);
  const pulseSizeScratch = new Float32Array(MAX_PULSES);
  const pulseColScratch = new Float32Array(MAX_PULSES * 4);
  let flowEdgeCache: FlowEdgeCache[] = [];
  let accentEdges: AccentEdgeItem[] = [];

  let edgeCap = 512;
  let edgePosScratch = new Float32Array(edgeCap * 4);
  let edgeColScratch = new Float32Array(edgeCap * 8);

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
  let uploadedEdgeCount = 0;
  let uploadedNodeCount = 0;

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

  // Cached per-graph lookup tables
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
  let cachedHulls: CachedHull[] = [];
  let hullsDirty = true;

  // Offscreen static minimap cache so pan/zoom only blits 1 image + 1 rect
  const minimapCacheCanvas = document.createElement('canvas');
  let minimapCacheSig = '';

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
    hullsDirty = true;
    minimapCacheSig = '';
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

  const rebuildCachedHulls = (g: ActiveGraph, sim: GraphSimState) => {
    hullsDirty = false;
    cachedHulls = [];
    if (g.clusters.length === 0 || g.nodes.length >= 4000 || sim.px.length !== g.nodes.length) return;
    const worldSpan = Math.max(
      180,
      Math.hypot(sim.worldBounds.maxX - sim.worldBounds.minX, sim.worldBounds.maxY - sim.worldBounds.minY)
    );
    edgeCtx.font = `600 10px "${fontFamilyRef.current}", system-ui, sans-serif`;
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
      if (maxR > worldSpan * 0.44) continue;
      cachedHulls.push({
        cx,
        cy,
        maxR,
        label: cluster.label,
        labelW: Math.min(130, edgeCtx.measureText(cluster.label).width + 12),
        rgb: cluster.rgb,
        memberSet: cluster.memberSet,
      });
    }
  };

  let cachedW = Math.max(1, container.clientWidth);
  let cachedH = Math.max(1, container.clientHeight);
  let rectDirty = true;
  const syncContainerRect = () => {
    const r = container.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      cachedW = Math.max(1, Math.floor(r.width));
      cachedH = Math.max(1, Math.floor(r.height));
    }
    rectDirty = false;
  };

  let rafId = 0;
  let disposed = false;
  let lastGeoSig = '';
  let lastCamSig = '';
  let lastMinimapFrameSig = '';
  let lastMinimapEl: HTMLCanvasElement | null = null;
  let lastZoomEl: HTMLButtonElement | null = null;
  let lastZoomPct = -1;
  let lastPulseDrawMs = 0;
  let lastFrameMs = performance.now();
  let prevCamX = simRef.current.camX;
  let prevCamY = simRef.current.camY;
  let prevScale = simRef.current.scale;
  let prevGraphRef = graphRef.current;
  let wasMovingCamera = false;
  let lastDragTick = '';
  let wasDragging = false;

  const scheduleNextFrame = () => {
    if (disposed || rafId !== 0) return;
    rafId = window.requestAnimationFrame(renderFrame);
  };

  const wake = () => {
    if (disposed) return;
    if (isActiveRef && !isActiveRef.current) return;
    lastFrameMs = performance.now();
    scheduleNextFrame();
  };

  const ro = new ResizeObserver(() => {
    rectDirty = true;
    wake();
  });
  ro.observe(container);

  const onWinResize = () => {
    rectDirty = true;
    wake();
  };
  window.addEventListener('resize', onWinResize, { passive: true });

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
      pulseSizeScratch[k] = fe.direct ? 4.2 : 2.6;
      pulseColScratch[k * 4] = fe.r;
      pulseColScratch[k * 4 + 1] = fe.g;
      pulseColScratch[k * 4 + 2] = fe.b;
      pulseColScratch[k * 4 + 3] = fe.direct ? 0.94 : 0.68;
    }
    return n;
  };

  const drawMinimap = (
    sim: GraphSimState,
    g: ActiveGraph,
    pal: ThemePalette,
    w: number,
    h: number,
    dpr: number,
    focusIdx: number,
    forceStaticRedraw: boolean
  ) => {
    const mm = minimapCanvasRef.current;
    const count = g.nodes.length;
    if (!mm || count === 0 || sim.px.length !== count) return;

    const mw = 236;
    const mh = 104;
    const targetW = Math.floor(mw * dpr);
    const targetH = Math.floor(mh * dpr);
    let sizeChanged = mm !== lastMinimapEl;
    lastMinimapEl = mm;
    if (mm.width !== targetW || mm.height !== targetH) {
      mm.width = targetW;
      mm.height = targetH;
      sizeChanged = true;
    }

    const frameSig = `${Math.round(sim.camX)}|${Math.round(sim.camY)}|${Math.round(sim.scale * 200)}|${focusIdx}|${pal.bg}|${targetW}`;
    if (!forceStaticRedraw && !sizeChanged && frameSig === lastMinimapFrameSig) return;
    lastMinimapFrameSig = frameSig;

    const b = sim.worldBounds;
    const spanX = Math.max(120, b.maxX - b.minX);
    const spanY = Math.max(100, b.maxY - b.minY);
    const mScale = Math.min((mw - 16) / spanX, (mh - 16) / spanY);
    const ox = (mw - spanX * mScale) * 0.5;
    const oy = (mh - spanY * mScale) * 0.5;
    const mx = (wx: number) => ox + (wx - b.minX) * mScale;
    const my = (wy: number) => oy + (wy - b.minY) * mScale;

    // Rebuild static offscreen minimap bitmap ONLY when topology/positions/theme change
    const staticSig = `${count}|${g.edges.length}|${pal.bg}|${Math.round(b.minX)}|${Math.round(b.maxX)}|${targetW}`;
    if (forceStaticRedraw || minimapCacheSig !== staticSig || minimapCacheCanvas.width !== targetW) {
      minimapCacheSig = staticSig;
      minimapCacheCanvas.width = targetW;
      minimapCacheCanvas.height = targetH;
      const sctx = minimapCacheCanvas.getContext('2d');
      if (sctx) {
        sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        sctx.clearRect(0, 0, mw, mh);

        const edgeStride = Math.max(1, Math.floor(g.edges.length / 600));
        sctx.strokeStyle = hexWithAlpha(pal.border, 0.34);
        sctx.lineWidth = 0.6;
        sctx.beginPath();
        for (let ei = 0; ei < g.edges.length; ei += edgeStride) {
          const e = g.edges[ei];
          if (e.fromIdx >= sim.px.length || e.toIdx >= sim.px.length) continue;
          sctx.moveTo(mx(sim.px[e.fromIdx]), my(sim.py[e.fromIdx]));
          sctx.lineTo(mx(sim.px[e.toIdx]), my(sim.py[e.toIdx]));
        }
        sctx.stroke();

        const nodeStride = Math.max(1, Math.floor(count / 900));
        for (let i = 0; i < count; i += nodeStride) {
          sctx.fillStyle = g.nodes[i].color;
          sctx.fillRect(mx(sim.px[i]) - 1.2, my(sim.py[i]) - 1.2, 2.4, 2.4);
        }
      }
    }

    const mctx = mm.getContext('2d');
    if (!mctx) return;
    mctx.setTransform(1, 0, 0, 1, 0, 0);
    mctx.clearRect(0, 0, targetW, targetH);
    mctx.drawImage(minimapCacheCanvas, 0, 0);

    mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const accentStroke = pal.isLight ? 'rgba(2, 132, 199, 0.9)' : 'rgba(121, 192, 255, 0.85)';
    const accentFill = pal.isLight ? 'rgba(2, 132, 199, 0.12)' : 'rgba(121, 192, 255, 0.08)';
    if (focusIdx >= 0 && focusIdx < count) {
      mctx.fillStyle = pal.isLight ? '#0284C7' : '#79C0FF';
      mctx.beginPath();
      mctx.arc(mx(sim.px[focusIdx]), my(sim.py[focusIdx]), 2.8, 0, Math.PI * 2);
      mctx.fill();
    }

    const viewW = w / Math.max(0.015, sim.scale);
    const viewH = h / Math.max(0.015, sim.scale);
    mctx.strokeStyle = accentStroke;
    mctx.fillStyle = accentFill;
    mctx.lineWidth = 1;
    mctx.fillRect(mx(sim.camX - viewW * 0.5), my(sim.camY - viewH * 0.5), viewW * mScale, viewH * mScale);
    mctx.strokeRect(mx(sim.camX - viewW * 0.5), my(sim.camY - viewH * 0.5), viewW * mScale, viewH * mScale);
  };

  const renderFrame = (nowMs: number) => {
    rafId = 0;
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) * 0.001));
    lastFrameMs = nowMs;

    if (isActiveRef && !isActiveRef.current) return;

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

    // Camera interpolation (zero-lag 1:1 while panning)
    let camSettling = false;
    if (sim.isPanning) {
      sim.camX = sim.targetCamX;
      sim.camY = sim.targetCamY;
    } else {
      const kCam = 1 - Math.exp(-24 * dt);
      const dCamX = sim.targetCamX - sim.camX;
      const dCamY = sim.targetCamY - sim.camY;
      if (Math.abs(dCamX) > 0.08 || Math.abs(dCamY) > 0.08) {
        sim.camX += dCamX * kCam;
        sim.camY += dCamY * kCam;
        camSettling = true;
      } else {
        sim.camX = sim.targetCamX;
        sim.camY = sim.targetCamY;
      }
    }
    const kZoom = 1 - Math.exp(-26 * dt);
    const dScale = sim.targetScale - sim.scale;
    if (Math.abs(dScale) > 0.0004) {
      sim.scale += dScale * kZoom;
      camSettling = true;
    } else {
      sim.scale = sim.targetScale;
    }

    const zoomEl = zoomLabelRef?.current ?? null;
    if (zoomEl !== lastZoomEl) {
      lastZoomEl = zoomEl;
      lastZoomPct = -1;
    }
    if (zoomEl) {
      const pct = Math.max(2, Math.round(sim.scale * 100));
      if (pct !== lastZoomPct) {
        lastZoomPct = pct;
        zoomEl.textContent = `${pct}%`;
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

    // Physics / structured layout morphing (never re-runs while idle or dragging a single node)
    let positionsChanged = false;
    if (count > 0 && sim.px.length === count) {
      const { px, py, vx, vy, radii } = sim;
      if (mode === 'force') {
        if (sim.energy > 0.012 && sim.dragIdx === -1) {
          positionsChanged = true;
          const theta = count > 2000 ? 0.94 : count > 400 ? 0.82 : 0.74;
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
            if (pinned.has(g.nodes[i].id)) {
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
          const nextEnergy = Math.min(sim.energy * 0.88, maxSpeed * 0.12);
          if (nextEnergy <= 0.012) {
            sim.energy = 0;
            vx.fill(0);
            vy.fill(0);
          } else {
            sim.energy = nextEnergy;
          }
        } else if (sim.energy !== 0 && sim.dragIdx === -1) {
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
          px[i] += dx * 0.2;
          py[i] += dy * 0.2;
          const d = Math.hypot(dx, dy);
          if (d > maxDelta) maxDelta = d;
        }
        sim.energy = maxDelta < 0.4 ? 0 : maxDelta * 0.01;
      }

      if (positionsChanged) {
        spatialHash.dirty = true;
        hullsDirty = true;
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

    const dragTick =
      sim.dragIdx !== -1 ? `${Math.round(sim.px[sim.dragIdx] ?? 0)}:${Math.round(sim.py[sim.dragIdx] ?? 0)}` : '';
    const nodeDragged = dragTick !== '' && dragTick !== lastDragTick;
    const dragJustEnded = wasDragging && sim.dragIdx === -1;
    lastDragTick = dragTick;
    wasDragging = sim.dragIdx !== -1;

    if ((nodeDragged || dragJustEnded) && count > 0 && sim.px.length === count) {
      hullsDirty = true;
      if (dragJustEnded) {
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
        sim.worldBounds = { minX: minX - 80, maxX: maxX + 80, minY: minY - 80, maxY: maxY + 80 };
      }
    }

    const isMovingCamera = sim.isPanning || isZooming || sim.dragIdx !== -1;
    const movementJustStopped = wasMovingCamera && !isMovingCamera;
    wasMovingCamera = isMovingCamera;

    const geoSig = [
      focusIdx, sim.hoveredIdx, sim.dragIdx, dragTick, q, mode,
      activeFileIdRef.current ?? '', showHullsRef.current ? 1 : 0, flowOn ? 1 : 0,
      hopDepthRef.current, pinned.size, pal.bg, colorBy, nodeFilter,
      blastOn ? blastNodes?.size ?? 0 : 0,
      hasPathHighlight ? pathOrder.join(',') : '',
      nodeFilter === 'cycles' ? (cycleNodes?.size ?? 0) : 0,
      gitCount,
    ].join('|');

    const camSig = `${w}|${h}|${dpr}|${Math.round(sim.camX * 2)}|${Math.round(sim.camY * 2)}|${Math.round(sim.scale * 1000)}|${isMovingCamera ? 1 : 0}|${fontFamilyRef.current}`;

    const geometryDirty = graphReplaced || positionsChanged || geoSig !== lastGeoSig;
    const cameraDirty = resized || camMoved || movementJustStopped || camSig !== lastCamSig;

    // Fast idle path: nothing moved — sync newly mounted minimap if needed, pulse GPU dots if flow is on, else stop RAF
    if (!geometryDirty && !cameraDirty) {
      if (minimapCanvasRef.current !== lastMinimapEl) {
        if (minimapCanvasRef.current) {
          lastMinimapFrameSig = '';
          drawMinimap(sim, g, pal, w, h, dpr, focusIdx, false);
        } else {
          lastMinimapEl = null;
        }
      }
      if (flowOn && gl && glRes && flowEdgeCache.length > 0) {
        if (nowMs - lastPulseDrawMs >= 36) {
          lastPulseDrawMs = nowMs;
          const pCount = buildPulses(sim, nowMs * 0.001);
          drawGlScene(w, h, dpr, sim, pCount);
        }
        scheduleNextFrame();
      } else if (sim.energy > 0.003 || camSettling) {
        scheduleNextFrame();
      }
      return;
    }

    lastGeoSig = geoSig;
    lastCamSig = camSig;
    lastPulseDrawMs = nowMs;

    ensureGraphMeta(g);
    ensureColorCache(g, colorBy, gitMap, gitCount);
    ensureSearchMask(g, q);

    const focusNeighbors =
      focusIdx !== -1
        ? hopDepthRef.current === 2
          ? g.getTwoHopSet(focusIdx)
          : g.neighborSets[focusIdx]
        : null;
    const directNeighbors = focusIdx !== -1 ? g.neighborSets[focusIdx] : null;

    // TIER 1: Rebuild GPU node & edge buffers ONLY when geometry/selection/filter changed (NEVER on pan/zoom!)
    if (geometryDirty) {
      if (hullsDirty && showHullsRef.current && mode === 'force') {
        rebuildCachedHulls(g, sim);
      }

      accentEdges = [];
      flowEdgeCache = [];
      let gpuEdgeCount = 0;
      const canBatchGpu = Boolean(gl && glRes);
      if (canBatchGpu) ensureEdgeScratch(g.edges.length);

      for (let i = 0; i < g.edges.length; i++) {
        const e = g.edges[i];
        const x0 = sim.px[e.fromIdx];
        const y0 = sim.py[e.fromIdx];
        const x1 = sim.px[e.toIdx];
        const y1 = sim.py[e.toIdx];

        const isDirectFocus = focusIdx !== -1 && (e.fromIdx === focusIdx || e.toIdx === focusIdx);
        const isTwoHopFocus =
          focusIdx !== -1 &&
          hopDepthRef.current === 2 &&
          !isDirectFocus &&
          (directNeighbors?.has(e.fromIdx) || directNeighbors?.has(e.toIdx)) &&
          Boolean(focusNeighbors?.has(e.fromIdx) && focusNeighbors?.has(e.toIdx));
        const isPathEdge = Boolean(hasPathHighlight && pathEdges?.has(e.id));
        const isBlastEdge = Boolean(blastOn && blastEdges?.has(e.id));
        // Strictly highlight cycle edges ONLY in the explicit Cycles filter (never on hover!)
        const isCycleEdge = nodeFilter === 'cycles' && Boolean(cycleEdges?.has(e.id));

        let alpha =
          focusIdx === -1
            ? e.kind === 'structure'
              ? 0.2
              : 0.42
            : isDirectFocus
              ? 0.92
              : isTwoHopFocus
                ? 0.4
                : 0.04;
        if (hasPathHighlight) alpha = isPathEdge ? 0.98 : 0.045;
        else if (blastOn) alpha = isBlastEdge ? 0.94 : 0.04;
        else if (nodeFilter === 'cycles') alpha = isCycleEdge ? 0.92 : 0.04;
        else if (nodeFilter === 'orphans') alpha = 0.05;
        else if (nodeFilter === 'hotspots') {
          const bothHot = hotspots?.has(e.from) || hotspots?.has(e.to);
          alpha = bothHot ? Math.max(alpha, 0.52) : 0.045;
        }

        let [r, gr, b] = EDGE_COLORS[e.kind];
        if (isPathEdge) {
          r = 0.13; gr = 0.83; b = 0.93;
        } else if (isCycleEdge) {
          r = 0.98; gr = 0.65; b = 0.15;
        } else if (isBlastEdge) {
          r = 0.98; gr = 0.68; b = 0.22;
        }

        const drawAs2dAccent =
          !canBatchGpu ||
          isDirectFocus ||
          isPathEdge ||
          isBlastEdge ||
          (isCycleEdge && accentEdges.length < 180);

        if (!drawAs2dAccent) {
          const pOff = gpuEdgeCount * 4;
          edgePosScratch[pOff] = x0;
          edgePosScratch[pOff + 1] = y0;
          edgePosScratch[pOff + 2] = x1;
          edgePosScratch[pOff + 3] = y1;
          const cOff = gpuEdgeCount * 8;
          edgeColScratch[cOff] = r;
          edgeColScratch[cOff + 1] = gr;
          edgeColScratch[cOff + 2] = b;
          edgeColScratch[cOff + 3] = alpha;
          edgeColScratch[cOff + 4] = r;
          edgeColScratch[cOff + 5] = gr;
          edgeColScratch[cOff + 6] = b;
          edgeColScratch[cOff + 7] = alpha;
          gpuEdgeCount++;
        } else {
          accentEdges.push({
            idx: i,
            r,
            g: gr,
            b,
            alpha,
            width: isPathEdge ? 2.6 : isBlastEdge || isCycleEdge ? 2.1 : isDirectFocus ? 1.9 : e.kind === 'structure' ? 1 : 1.2,
            arrow: (isDirectFocus || isPathEdge || isBlastEdge || isCycleEdge) && e.kind !== 'structure',
            direct: isDirectFocus,
          });
        }

        if (
          flowOn &&
          flowEdgeCache.length < MAX_PULSES &&
          e.kind !== 'structure' &&
          (hasPathHighlight
            ? isPathEdge
            : blastOn
              ? isBlastEdge
              : nodeFilter === 'cycles'
                ? isCycleEdge
                : focusIdx === -1 || isDirectFocus || isTwoHopFocus)
        ) {
          flowEdgeCache.push({
            fromIdx: e.fromIdx,
            toIdx: e.toIdx,
            curveOffset: e.curveOffset,
            batched: !drawAs2dAccent,
            r,
            g: gr,
            b,
            direct: isDirectFocus || isPathEdge || isBlastEdge || isCycleEdge,
            phaseOffset: (i * 0.37) % 1,
          });
        }
      }

      if (gl && glRes) {
        uploadedEdgeCount = gpuEdgeCount;
        if (gpuEdgeCount > 0) {
          glEdgePosCap = uploadFloatBuffer(glRes.edgePosBuf, edgePosScratch.subarray(0, gpuEdgeCount * 4), glEdgePosCap);
          glEdgeColCap = uploadFloatBuffer(glRes.edgeColBuf, edgeColScratch.subarray(0, gpuEdgeCount * 8), glEdgeColCap);
        }

        uploadedNodeCount = 0;
        if (count > 0 && sim.px.length === count) {
          ensureNodeScratch(count);
          const activeId = activeFileIdRef.current;
          for (let i = 0; i < count; i++) {
            const n = g.nodes[i];
            const matchesSearch = searchMatchMask[i] === 1;
            const isFocus = i === focusIdx;
            const isDirect = directNeighbors?.has(i) ?? false;
            const isTwoHop = focusNeighbors?.has(i) ?? false;
            const isActiveFile = n.id === activeId;
            const isInPath = Boolean(hasPathHighlight && pathNodes?.has(n.id));
            const isInBlast = Boolean(blastOn && blastNodes?.has(n.id));
            const isInCycle = nodeFilter === 'cycles' && Boolean(cycleNodes?.has(n.id));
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
                      ? 0.65
                      : isInCycle
                        ? 0.82
                        : isDirect
                          ? 0.56
                          : isTwoHop
                            ? 0.25
                            : 0.1;

            nodePosScratch[i * 2] = sim.px[i];
            nodePosScratch[i * 2 + 1] = sim.py[i];
            nodeSizeScratch[i] =
              n.radius * (isFocus || isInPath ? 1.32 : isInBlast || isDirect ? 1.12 : isActiveFile ? 1.14 : 1.0);
            nodeGlowScratch[i] = glow;
            nodePinScratch[i] = pinned.has(n.id) ? 1.0 : 0.0;
            nodeColScratch[i * 4] = isInPath ? 0.13 : resolvedRgb[i * 3];
            nodeColScratch[i * 4 + 1] = isInPath ? 0.83 : resolvedRgb[i * 3 + 1];
            nodeColScratch[i * 4 + 2] = isInPath ? 0.93 : resolvedRgb[i * 3 + 2];
            nodeColScratch[i * 4 + 3] = alpha;
          }
          uploadedNodeCount = count;
          glNodePosCap = uploadFloatBuffer(glRes.nodePosBuf, nodePosScratch.subarray(0, count * 2), glNodePosCap);
          glNodeSizeCap = uploadFloatBuffer(glRes.nodeSizeBuf, nodeSizeScratch.subarray(0, count), glNodeSizeCap);
          glNodeColCap = uploadFloatBuffer(glRes.nodeColBuf, nodeColScratch.subarray(0, count * 4), glNodeColCap);
          glNodeGlowCap = uploadFloatBuffer(glRes.nodeGlowBuf, nodeGlowScratch.subarray(0, count), glNodeGlowCap);
          glNodePinCap = uploadFloatBuffer(glRes.nodePinBuf, nodePinScratch.subarray(0, count), glNodePinCap);
        }
      }
    }

    // TIER 2: Fast screen-space draw pass (runs at 120fps on pan/zoom with ZERO buffer uploads!)
    edgeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    edgeCtx.clearRect(0, 0, w, h);
    const toScreenX = (wx: number) => (wx - sim.camX) * sim.scale + w * 0.5;
    const toScreenY = (wy: number) => (wy - sim.camY) * sim.scale + h * 0.5;

    if (mode === 'radial' && sim.radialRings.length > 0) {
      const cx = toScreenX(0);
      const cy = toScreenY(0);
      edgeCtx.save();
      edgeCtx.strokeStyle = hexWithAlpha(pal.border, 0.45);
      edgeCtx.setLineDash([4, 6]);
      edgeCtx.lineWidth = 1;
      for (const ring of sim.radialRings) {
        const sr = ring.radius * sim.scale;
        if (sr < 12) continue;
        edgeCtx.beginPath();
        edgeCtx.arc(cx, cy, sr, 0, Math.PI * 2);
        edgeCtx.stroke();
      }
      if (!isMovingCamera) {
        edgeCtx.setLineDash([]);
        edgeCtx.font = `600 10px "${fontFamilyRef.current}", system-ui, sans-serif`;
        edgeCtx.textAlign = 'center';
        edgeCtx.textBaseline = 'middle';
        for (const ring of sim.radialRings) {
          const sr = ring.radius * sim.scale;
          if (sr < 32) continue;
          const ly = cy - sr;
          if (ly < -20 || ly > h + 20) continue;
          const label = `${ring.label} (${ring.count})`;
          const tw = edgeCtx.measureText(label).width + 12;
          edgeCtx.fillStyle = hexWithAlpha(pal.sidebarBg, 0.88);
          drawRoundedRectPath(edgeCtx, cx - tw * 0.5, ly - 8, tw, 16, 5);
          edgeCtx.fill();
          edgeCtx.fillStyle = hexWithAlpha(pal.muted, 0.95);
          edgeCtx.fillText(label, cx, ly);
        }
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
        edgeCtx.fillStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, 0.036)`;
        edgeCtx.strokeStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, 0.2)`;
        edgeCtx.lineWidth = 1;
        drawRoundedRectPath(edgeCtx, sx0, sy0, bw, bhPx, 5);
        edgeCtx.fill();
        edgeCtx.stroke();
        edgeCtx.fillStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, 0.9)`;
        edgeCtx.fillText(`${band.label} · ${band.count}`, sx0 + 12, sy0 + 15);
      }
      edgeCtx.restore();
    }

    if (showHullsRef.current && mode === 'force') {
      if (hullsDirty) rebuildCachedHulls(g, sim);
      if (cachedHulls.length > 0) {
        edgeCtx.save();
        edgeCtx.font = `600 10px "${fontFamilyRef.current}", system-ui, sans-serif`;
        edgeCtx.textAlign = 'center';
        edgeCtx.textBaseline = 'middle';
        edgeCtx.lineWidth = 1;
        for (let ci = 0; ci < cachedHulls.length; ci++) {
          const hull = cachedHulls[ci];
          const sx = toScreenX(hull.cx);
          const sy = toScreenY(hull.cy);
          const sr = hull.maxR * sim.scale;
          if (sr < 18 || sx + sr < 0 || sx - sr > w || sy + sr < 0 || sy - sr > h) continue;
          const [r, gr, b] = hull.rgb;
          const activeCluster = focusIdx === -1 || hull.memberSet.has(focusIdx);
          const dim = activeCluster ? 1 : 0.25;
          edgeCtx.fillStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, ${(0.025 * dim).toFixed(3)})`;
          edgeCtx.strokeStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, ${(0.22 * dim).toFixed(3)})`;
          edgeCtx.setLineDash([4, 5]);
          edgeCtx.beginPath();
          edgeCtx.arc(sx, sy, sr, 0, Math.PI * 2);
          edgeCtx.fill();
          edgeCtx.stroke();

          if (!isMovingCamera && sr > 36 && sim.scale >= 0.24) {
            const ly = sy - sr;
            if (ly > 8 && ly < h - 8) {
              edgeCtx.setLineDash([]);
              edgeCtx.globalAlpha = dim;
              edgeCtx.fillStyle = hexWithAlpha(pal.sidebarBg, 0.88);
              drawRoundedRectPath(edgeCtx, sx - hull.labelW * 0.5, ly - 8, hull.labelW, 16, 4);
              edgeCtx.fill();
              edgeCtx.fillStyle = `rgb(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)})`;
              edgeCtx.fillText(hull.label, sx, ly, hull.labelW - 8);
              edgeCtx.globalAlpha = 1;
            }
          }
        }
        edgeCtx.restore();
      }
    }

    // Draw only the tiny set of curved 2D accent edges (focused, path, blast, or explicit cycle filter)
    const directRelationLabels: Array<{ x: number; y: number; text: string; color: string }> = [];
    const collectRelationLabels =
      !isMovingCamera && focusIdx !== -1 && directNeighbors !== null && directNeighbors.size <= 12 && sim.scale >= 0.42;

    for (let k = 0; k < accentEdges.length; k++) {
      const ae = accentEdges[k];
      const e = g.edges[ae.idx];
      if (!e || e.fromIdx >= sim.px.length || e.toIdx >= sim.px.length) continue;
      const x0 = sim.px[e.fromIdx];
      const y0 = sim.py[e.fromIdx];
      const x1 = sim.px[e.toIdx];
      const y1 = sim.py[e.toIdx];
      const sx0 = toScreenX(x0);
      const sy0 = toScreenY(y0);
      const sx1 = toScreenX(x1);
      const sy1 = toScreenY(y1);
      if (
        (sx0 < -80 && sx1 < -80) ||
        (sx0 > w + 80 && sx1 > w + 80) ||
        (sy0 < -80 && sy1 < -80) ||
        (sy0 > h + 80 && sy1 > h + 80)
      ) {
        continue;
      }
      const [cx, cy] = computeControlPoint(x0, y0, x1, y1, e.curveOffset);
      const scx = toScreenX(cx);
      const scy = toScreenY(cy);
      const rgbStr = `${Math.round(ae.r * 255)}, ${Math.round(ae.g * 255)}, ${Math.round(ae.b * 255)}`;

      edgeCtx.strokeStyle = `rgba(${rgbStr}, ${ae.alpha})`;
      edgeCtx.lineWidth = ae.width;
      edgeCtx.beginPath();
      edgeCtx.moveTo(sx0, sy0);
      edgeCtx.quadraticCurveTo(scx, scy, sx1, sy1);
      edgeCtx.stroke();

      if (ae.arrow && !isMovingCamera) {
        const [ax, ay] = evalQuadBezier(sx0, sy0, scx, scy, sx1, sy1, 0.82);
        const [bx, by] = evalQuadBezier(sx0, sy0, scx, scy, sx1, sy1, 0.78);
        const ang = Math.atan2(ay - by, ax - bx);
        edgeCtx.fillStyle = `rgba(${rgbStr}, 0.94)`;
        edgeCtx.beginPath();
        edgeCtx.moveTo(ax, ay);
        edgeCtx.lineTo(ax - 7 * Math.cos(ang - 0.42), ay - 7 * Math.sin(ang - 0.42));
        edgeCtx.lineTo(ax - 7 * Math.cos(ang + 0.42), ay - 7 * Math.sin(ang + 0.42));
        edgeCtx.closePath();
        edgeCtx.fill();
      }

      if (collectRelationLabels && ae.direct && e.kind !== 'structure') {
        const [mx, my] = evalQuadBezier(sx0, sy0, scx, scy, sx1, sy1, 0.5);
        directRelationLabels.push({
          x: mx,
          y: my,
          text: shortRelationLabel(e.relation),
          color: `rgb(${rgbStr})`,
        });
      }
    }

    // Draw GPU pass (nodes + batched GPU edges + optional pulses)
    if (gl && glRes) {
      const pCount = flowOn ? buildPulses(sim, nowMs * 0.001) : 0;
      drawGlScene(w, h, dpr, sim, pCount);
    } else {
      for (let i = 0; i < count; i++) {
        const sx = toScreenX(sim.px[i]);
        const sy = toScreenY(sim.py[i]);
        if (sx < -24 || sx > w + 24 || sy < -24 || sy > h + 24) continue;
        edgeCtx.fillStyle = g.nodes[i].color;
        edgeCtx.beginPath();
        edgeCtx.arc(sx, sy, Math.max(4, g.nodes[i].radius * sim.scale * 0.72), 0, Math.PI * 2);
        edgeCtx.fill();
      }
    }

    // Pass 3: Crisp collision-free labels
    labelCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    labelCtx.clearRect(0, 0, w, h);
    labelCtx.textAlign = 'center';
    labelCtx.textBaseline = 'middle';
    const labelFontSize = Math.max(10, Math.min(12.5, 11 * Math.pow(Math.max(0.25, sim.scale), 0.25)));
    labelCtx.font = `500 ${labelFontSize.toFixed(1)}px "${fontFamilyRef.current}", monospace`;

    if (directRelationLabels.length > 0) {
      labelCtx.font = `500 9.5px "${fontFamilyRef.current}", system-ui, sans-serif`;
      for (const rl of directRelationLabels) {
        const tw = labelCtx.measureText(rl.text).width + 10;
        labelCtx.fillStyle = hexWithAlpha(pal.sidebarBg, 0.92);
        drawRoundedRectPath(labelCtx, rl.x - tw * 0.5, rl.y - 7.5, tw, 15, 4);
        labelCtx.fill();
        labelCtx.strokeStyle = hexWithAlpha(pal.border, 0.65);
        labelCtx.lineWidth = 0.75;
        labelCtx.stroke();
        labelCtx.fillStyle = rl.color;
        labelCtx.fillText(rl.text, rl.x, rl.y);
      }
      labelCtx.font = `500 ${labelFontSize.toFixed(1)}px "${fontFamilyRef.current}", monospace`;
    }

    labelGrid.reset(w, h);
    const maxLabels = sim.scale < 0.25 ? 24 : sim.scale < 0.5 ? 56 : 130;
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

      const textW = withPill
        ? labelCtx.measureText(n.label).width
        : Math.min(180, Math.max(40, n.label.length * labelFontSize * 0.62));
      const padX = withPill ? 7 : 2;
      const boxW = textW + padX * 2;
      const boxH = labelFontSize + (withPill ? 7 : 4);
      const nodeScreenR = Math.max(7, n.radius * sim.scale * (isFocus ? 1.1 : 0.85));
      const cyLabel = isFocus ? sy - nodeScreenR - boxH * 0.5 - 6 : sy + nodeScreenR + boxH * 0.5 + 5;

      if (!isFocus && !labelGrid.tryPlace(sx - boxW * 0.5, cyLabel - boxH * 0.5, sx + boxW * 0.5, cyLabel + boxH * 0.5)) {
        return;
      }

      let alpha = 0.86;
      if (!matchesSearch) alpha = 0.14;
      else if (focusIdx !== -1 && !isFocus && !isNeighbor) alpha = 0.14;
      else if (isFocus || isDirect || isActiveFile) alpha = 1;

      labelCtx.globalAlpha = alpha;
      if (withPill) {
        labelCtx.fillStyle = hexWithAlpha(pal.sidebarBg, isFocus ? 0.96 : 0.9);
        drawRoundedRectPath(labelCtx, sx - boxW * 0.5, cyLabel - boxH * 0.5, boxW, boxH, 4);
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
    if (!isMovingCamera && focusIdx !== -1 && directNeighbors && directNeighbors.size <= 14) {
      for (const nIdx of directNeighbors) {
        if (nIdx !== focusIdx) tryDrawLabel(nIdx, true, true);
      }
    }

    if (!isMovingCamera || count <= 60) {
      const order = sim.labelPriority;
      const orderLen = order.length === count ? count : 0;
      const capLabels = isMovingCamera ? Math.min(maxLabels, 24) : maxLabels;
      for (let k = 0; k < count && drawnLabels < capLabels; k++) {
        const idx = orderLen ? order[k] : k;
        if (idx === focusIdx) continue;
        if (focusIdx !== -1 && directNeighbors?.has(idx)) continue;
        tryDrawLabel(idx, false, false);
      }
    }

    // Folded folder badges (+N)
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
      drawRoundedRectPath(labelCtx, sx - bw * 0.5, sy - 7, bw, 14, 4);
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

    labelCtx.globalAlpha = 1;

    // Pass 4: Fast cached minimap (only draws if sidebar minimap is mounted)
    drawMinimap(sim, g, pal, w, h, dpr, focusIdx, graphReplaced || positionsChanged || dragJustEnded);

    // Keep animating ONLY while physics/camera are actively moving or flow pulses are enabled
    if (sim.energy > 0.003 || camSettling || sim.isPanning || sim.dragIdx !== -1 || (flowOn && flowEdgeCache.length > 0)) {
      scheduleNextFrame();
    }
  };

  scheduleNextFrame();

  return {
    wake,
    dispose: () => {
      disposed = true;
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('resize', onWinResize);
    },
  };
}
