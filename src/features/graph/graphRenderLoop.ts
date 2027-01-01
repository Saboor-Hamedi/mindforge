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
import { ActiveGraph, computeControlPoint, evalQuadBezier } from './graphTopology';
import { computeNodeScreenRadius } from '../../utils/graphSpatial';
import {
  buildFolderColorMap,
  GraphColorBy,
  GraphNodeFilter,
  normalizeGitKey,
  resolveNodeColor,
} from './graphAnalysis';
import { initGraphGlResources } from './graphShaders';
import {
  AccentEdgeItem,
  CachedHull,
  FlowEdgeCache,
  GraphRenderLoopHandle,
  GraphRenderLoopParams,
  GraphSimState,
} from './graphRenderTypes';
import {
  buildCachedHulls,
  createMinimapDrawer,
  drawAccentEdges,
  drawBackgroundGuides,
  drawLabelPass,
  uploadFloatBuffer,
} from './graphRenderPasses';
import {
  packEdgeAndFlowBuffers,
  packNodeBuffers,
  recomputeWorldBounds,
  stepGraphPhysics,
} from './graphRenderSimulation';

export type { GraphRenderLoopHandle, GraphRenderLoopParams, GraphSimState };

/** Start the on-demand WebGL/Canvas graph renderer and return its control handle. */
export function startGraphRenderLoop(params: GraphRenderLoopParams): GraphRenderLoopHandle {
  const {
    container, edgeCanvas, glCanvas, labelCanvas, minimapCanvasRef, zoomLabelRef,
    simRef, barnesHutRef, spatialHashRef, labelGridRef, graphRef, paletteRef,
    searchRef, activeFileIdRef, fontFamilyRef, layoutModeRef, flowEnabledRef,
    showHullsRef, hopDepthRef, pinnedIdsRef, isActiveRef, colorByRef, nodeFilterRef,
    cycleNodeIdsRef, cycleEdgeIdsRef, hotspotIdsRef, orphanIdsRef,
    pathNodeIdsRef, pathEdgeIdsRef, pathOrderRef, blastModeRef,
    blastNodeIdsRef, blastEdgeIdsRef, gitStatusByPathRef,
  } = params;

  const edgeCtx = edgeCanvas.getContext('2d');
  const gl = glCanvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false });
  const labelCtx = labelCanvas.getContext('2d');
  if (!edgeCtx || !labelCtx) return { dispose: () => {}, wake: () => {} };

  const glRes = gl ? initGraphGlResources(gl) : null;
  const canDrawGlNodes = Boolean(gl && !gl.isContextLost() && glRes && glRes.maxPointSize >= 96);
  const minimap = createMinimapDrawer(minimapCanvasRef);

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
    minimap.invalidateStatic();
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
      glPulsePosCap = uploadFloatBuffer(gl, glRes.pulsePosBuf, pulsePosScratch.subarray(0, pulseCount * 2), glPulsePosCap);
      gl.enableVertexAttribArray(glRes.aPulsePos);
      gl.vertexAttribPointer(glRes.aPulsePos, 2, gl.FLOAT, false, 0, 0);
      glPulseSizeCap = uploadFloatBuffer(gl, glRes.pulseSizeBuf, pulseSizeScratch.subarray(0, pulseCount), glPulseSizeCap);
      gl.enableVertexAttribArray(glRes.aPulseSize);
      gl.vertexAttribPointer(glRes.aPulseSize, 1, gl.FLOAT, false, 0, 0);
      glPulseColCap = uploadFloatBuffer(gl, glRes.pulseColBuf, pulseColScratch.subarray(0, pulseCount * 4), glPulseColCap);
      gl.enableVertexAttribArray(glRes.aPulseCol);
      gl.vertexAttribPointer(glRes.aPulseCol, 4, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.POINTS, 0, pulseCount);
    }

    if (canDrawGlNodes && uploadedNodeCount > 0) {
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
      Math.abs(sim.camX - prevCamX) > 0.01 || Math.abs(sim.camY - prevCamY) > 0.01 || isZooming;
    prevCamX = sim.camX;
    prevCamY = sim.camY;
    prevScale = sim.scale;

    const graphReplaced = g !== prevGraphRef;
    prevGraphRef = g;

    const positionsChanged = stepGraphPhysics(sim, g, mode, pinned, barnesHutRef.current!, spatialHashRef.current!);
    if (positionsChanged) hullsDirty = true;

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
      if (dragJustEnded) recomputeWorldBounds(sim, count);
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

    if (!geometryDirty && !cameraDirty) {
      minimap.syncIfNewlyMounted(sim, g, pal, w, h, dpr, focusIdx);
      if (flowOn && gl && glRes && flowEdgeCache.length > 0) {
        if (nowMs - lastPulseDrawMs >= 36) {
          lastPulseDrawMs = nowMs;
          drawGlScene(w, h, dpr, sim, buildPulses(sim, nowMs * 0.001));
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
        ? hopDepthRef.current === 2 ? g.getTwoHopSet(focusIdx) : g.neighborSets[focusIdx]
        : null;
    const directNeighbors = focusIdx !== -1 ? g.neighborSets[focusIdx] : null;

    if (geometryDirty) {
      if (hullsDirty && showHullsRef.current && mode === 'force') {
        hullsDirty = false;
        cachedHulls = buildCachedHulls(edgeCtx, g, sim, fontFamilyRef.current);
      }

      const canBatchGpu = canDrawGlNodes;
      if (canBatchGpu) ensureEdgeScratch(g.edges.length);

      const packed = packEdgeAndFlowBuffers({
        g, sim, canBatchGpu, edgePosScratch, edgeColScratch, focusIdx,
        hopDepth: hopDepthRef.current, directNeighbors, focusNeighbors,
        hasPathHighlight, pathEdges, blastOn, blastEdges, nodeFilter,
        cycleEdges, hotspots, flowOn, maxPulses: MAX_PULSES,
      });
      accentEdges = packed.accentEdges;
      flowEdgeCache = packed.flowEdgeCache;

      if (count > 0 && sim.px.length === count) {
        ensureNodeScratch(count);
        packNodeBuffers({
          g, sim, activeId: activeFileIdRef.current, focusIdx, directNeighbors, focusNeighbors,
          hasPathHighlight, pathNodes, blastOn, blastNodes, nodeFilter, cycleNodes, hotspots,
          orphans, pinned, searchMatchMask, dirtyGitMask, resolvedRgb, nodePosScratch,
          nodeSizeScratch, nodeColScratch, nodeGlowScratch, nodePinScratch,
        });
      }

      if (gl && glRes) {
        uploadedEdgeCount = packed.gpuEdgeCount;
        if (packed.gpuEdgeCount > 0) {
          glEdgePosCap = uploadFloatBuffer(gl, glRes.edgePosBuf, edgePosScratch.subarray(0, packed.gpuEdgeCount * 4), glEdgePosCap);
          glEdgeColCap = uploadFloatBuffer(gl, glRes.edgeColBuf, edgeColScratch.subarray(0, packed.gpuEdgeCount * 8), glEdgeColCap);
        }
        uploadedNodeCount = 0;
        if (canDrawGlNodes && count > 0 && sim.px.length === count) {
          uploadedNodeCount = count;
          glNodePosCap = uploadFloatBuffer(gl, glRes.nodePosBuf, nodePosScratch.subarray(0, count * 2), glNodePosCap);
          glNodeSizeCap = uploadFloatBuffer(gl, glRes.nodeSizeBuf, nodeSizeScratch.subarray(0, count), glNodeSizeCap);
          glNodeColCap = uploadFloatBuffer(gl, glRes.nodeColBuf, nodeColScratch.subarray(0, count * 4), glNodeColCap);
          glNodeGlowCap = uploadFloatBuffer(gl, glRes.nodeGlowBuf, nodeGlowScratch.subarray(0, count), glNodeGlowCap);
          glNodePinCap = uploadFloatBuffer(gl, glRes.nodePinBuf, nodePinScratch.subarray(0, count), glNodePinCap);
        }
      }
    }

    edgeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    edgeCtx.clearRect(0, 0, w, h);
    const toScreenX = (wx: number) => (wx - sim.camX) * sim.scale + w * 0.5;
    const toScreenY = (wy: number) => (wy - sim.camY) * sim.scale + h * 0.5;

    if (showHullsRef.current && mode === 'force' && hullsDirty) {
      hullsDirty = false;
      cachedHulls = buildCachedHulls(edgeCtx, g, sim, fontFamilyRef.current);
    }

    drawBackgroundGuides({
      edgeCtx, sim, pal, mode, showHulls: showHullsRef.current, cachedHulls,
      focusIdx, isMovingCamera, fontFamily: fontFamilyRef.current, w, h, toScreenX, toScreenY,
    });

    const directRelationLabels = drawAccentEdges({
      edgeCtx, accentEdges, g, sim, w, h, isMovingCamera,
      collectRelationLabels:
        !isMovingCamera && focusIdx !== -1 && directNeighbors !== null && directNeighbors.size <= 12 && sim.scale >= 0.42,
      toScreenX, toScreenY,
    });

    if (canDrawGlNodes && gl && glRes) {
      drawGlScene(w, h, dpr, sim, flowOn ? buildPulses(sim, nowMs * 0.001) : 0);
    }

    // Crisp full-fidelity 2D round circles when WebGL is unavailable or caps point sprites.
    if (!canDrawGlNodes && count > 0 && sim.px.length === count) {
      for (let i = 0; i < count; i++) {
        const sx = toScreenX(sim.px[i]);
        const sy = toScreenY(sim.py[i]);
        const rad = computeNodeScreenRadius(nodeSizeScratch[i] || g.nodes[i].radius, sim.scale);
        if (sx < -rad - 12 || sx > w + rad + 12 || sy < -rad - 12 || sy > h + rad + 12) continue;
        const r = Math.round(nodeColScratch[i * 4] * 255);
        const gr = Math.round(nodeColScratch[i * 4 + 1] * 255);
        const b = Math.round(nodeColScratch[i * 4 + 2] * 255);
        const a = nodeColScratch[i * 4 + 3];
        const glow = nodeGlowScratch[i];
        const isPinned = nodePinScratch[i] > 0.5;
        edgeCtx.globalAlpha = a;
        edgeCtx.fillStyle = `rgb(${r}, ${gr}, ${b})`;
        edgeCtx.beginPath();
        edgeCtx.arc(sx, sy, rad, 0, Math.PI * 2);
        edgeCtx.fill();
        edgeCtx.strokeStyle = `rgba(255, 255, 255, ${(0.34 + glow * 0.4).toFixed(2)})`;
        edgeCtx.lineWidth = glow > 0.6 ? 1.8 : 1.15;
        edgeCtx.stroke();
        if (glow > 0.45 || isPinned) {
          edgeCtx.strokeStyle = `rgba(255, 255, 255, ${(Math.max(glow, isPinned ? 0.85 : 0) * 0.72).toFixed(2)})`;
          edgeCtx.lineWidth = 1.4;
          edgeCtx.beginPath();
          edgeCtx.arc(sx, sy, rad + 3.5, 0, Math.PI * 2);
          edgeCtx.stroke();
        }
        if (isPinned) {
          edgeCtx.fillStyle = '#FFFFFF';
          edgeCtx.beginPath();
          edgeCtx.arc(sx, sy, Math.max(2, rad * 0.25), 0, Math.PI * 2);
          edgeCtx.fill();
        }
      }
      edgeCtx.globalAlpha = 1;
    }

    drawLabelPass({
      labelCtx, labelGrid: labelGridRef.current!, g, sim, pal, w, h, dpr,
      fontFamily: fontFamilyRef.current, q, focusIdx, activeFileId: activeFileIdRef.current,
      directNeighbors, focusNeighbors, searchMatchMask, directRelationLabels,
      isMovingCamera, hasPathHighlight, pathOrder, toScreenX, toScreenY,
    });

    minimap.draw(sim, g, pal, w, h, dpr, focusIdx, graphReplaced || positionsChanged || dragJustEnded);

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
