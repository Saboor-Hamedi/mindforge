/**
 * @file src/features/graph/graphRenderLoop.ts
 * @description Pure requestAnimationFrame triple-pass render loop for
 * KnowledgeGraphView: Barnes-Hut physics/layout morphing, curved or GPU-batched
 * edges, WebGL SDF nodes & directional energy pulses, collision-free retina
 * labels, and cached interactive minimap rendering.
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
} from './graphTopology';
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
}

export interface GraphRenderLoopParams {
  container: HTMLDivElement;
  edgeCanvas: HTMLCanvasElement;
  glCanvas: HTMLCanvasElement;
  labelCanvas: HTMLCanvasElement;
  minimapCanvasRef: MutableRefObject<HTMLCanvasElement | null>;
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
}

/** Start the triple-pass WebGL/Canvas graph renderer and return its disposer. */
export function startGraphRenderLoop(params: GraphRenderLoopParams): () => void {
  const {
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

  const MAX_PULSES = 140;
  const pulsePosScratch = new Float32Array(MAX_PULSES * 2);
  const pulseSizeScratch = new Float32Array(MAX_PULSES);
  const pulseColScratch = new Float32Array(MAX_PULSES * 4);

  let edgeCap = 512;
  let edgePosScratch = new Float32Array(edgeCap * 4);
  let edgeColScratch = new Float32Array(edgeCap * 8);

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

  let rafId = 0;
  let idleTimerId: number | null = null;
  let disposed = false;
  let lastSig = '';
  let lastMinimapSig = '';
  let lastPulseDrawMs = 0;
  let lastActiveMs = 0;
  let prevCamX = simRef.current.camX;
  let prevCamY = simRef.current.camY;
  let prevScale = simRef.current.scale;
  let prevGraphRef = graphRef.current;

  const renderFrame = (nowMs: number) => {
    if (isActiveRef && !isActiveRef.current) {
      idleTimerId = window.setTimeout(() => {
        idleTimerId = null;
        if (!disposed) rafId = window.requestAnimationFrame(renderFrame);
      }, 120);
      return;
    }

    const rect = container.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    let resized = false;
    for (const c of [edgeCanvas, glCanvas, labelCanvas]) {
      if (c.width !== Math.floor(w * dpr) || c.height !== Math.floor(h * dpr)) {
        c.width = Math.floor(w * dpr);
        c.height = Math.floor(h * dpr);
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

    const dCamX = sim.targetCamX - sim.camX;
    const dCamY = sim.targetCamY - sim.camY;
    const dScale = sim.targetScale - sim.scale;
    sim.camX = Math.abs(dCamX) > 0.05 ? sim.camX + dCamX * 0.18 : sim.targetCamX;
    sim.camY = Math.abs(dCamY) > 0.05 ? sim.camY + dCamY * 0.18 : sim.targetCamY;
    sim.scale = Math.abs(dScale) > 0.0005 ? sim.scale + dScale * 0.18 : sim.targetScale;

    const camMoved =
      Math.abs(sim.camX - prevCamX) > 0.01 ||
      Math.abs(sim.camY - prevCamY) > 0.01 ||
      Math.abs(sim.scale - prevScale) > 0.0002;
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
          if (Math.abs(dx) < 0.35 && Math.abs(dy) < 0.35) {
            px[i] = sim.tx[i];
            py[i] = sim.ty[i];
            continue;
          }
          px[i] += dx * 0.16;
          py[i] += dy * 0.16;
          const d = Math.hypot(dx, dy);
          if (d > maxDelta) maxDelta = d;
        }
        sim.energy = maxDelta < 0.35 ? 0 : maxDelta * 0.01;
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

    const invScale = 1 / Math.max(0.02, sim.scale);
    const padWorld = 96 * invScale;
    const viewRect: WorldRect = {
      minX: sim.camX - w * 0.5 * invScale - padWorld,
      maxX: sim.camX + w * 0.5 * invScale + padWorld,
      minY: sim.camY - h * 0.5 * invScale - padWorld,
      maxY: sim.camY + h * 0.5 * invScale + padWorld,
    };

    const focusIdx = sim.hoveredIdx !== -1 ? sim.hoveredIdx : sim.selectedIdx;
    const useGpuEdgeBatch = Boolean(gl && glRes && (g.edges.length > 260 || sim.scale < 0.48));
    const pulsesVisible = flowEnabledRef.current && !useGpuEdgeBatch;
    const frameSig = [
      w, h, dpr, Math.round(sim.camX * 2), Math.round(sim.camY * 2), Math.round(sim.scale * 1000),
      focusIdx, q, mode, activeFileIdRef.current ?? '', showHullsRef.current ? 1 : 0,
      hopDepthRef.current, pinned.size, pal.bg, pal.accent, fontFamilyRef.current,
    ].join('|');

    const visualDirty = resized || graphReplaced || positionsChanged || camMoved || frameSig !== lastSig;
    if (!visualDirty) {
      if (!pulsesVisible || nowMs - lastPulseDrawMs < 33) {
        if (nowMs - lastActiveMs > 450 && !pulsesVisible) {
          idleTimerId = window.setTimeout(() => {
            idleTimerId = null;
            if (!disposed) rafId = window.requestAnimationFrame(renderFrame);
          }, 48);
          return;
        }
        rafId = window.requestAnimationFrame(renderFrame);
        return;
      }
      lastPulseDrawMs = nowMs;
    } else {
      lastSig = frameSig;
      lastActiveMs = nowMs;
    }

    const focusNeighbors =
      focusIdx !== -1
        ? hopDepthRef.current === 2 ? g.twoHopSets[focusIdx] : g.neighborSets[focusIdx]
        : null;
    const directNeighbors = focusIdx !== -1 ? g.neighborSets[focusIdx] : null;

    // Pass 1: Guides, cluster hulls, curved Bezier edges / GPU edge batching
    edgeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    edgeCtx.clearRect(0, 0, w, h);
    const toScreenX = (wx: number) => (wx - sim.camX) * sim.scale + w * 0.5;
    const toScreenY = (wy: number) => (wy - sim.camY) * sim.scale + h * 0.5;

    if (mode === 'radial') {
      const cx = toScreenX(0);
      const cy = toScreenY(0);
      edgeCtx.save();
      edgeCtx.strokeStyle = hexWithAlpha(pal.border, 0.24);
      edgeCtx.setLineDash([3, 6]);
      edgeCtx.lineWidth = 1;
      for (const r of [115, 235, 360]) {
        edgeCtx.beginPath();
        edgeCtx.arc(cx, cy, r * sim.scale, 0, Math.PI * 2);
        edgeCtx.stroke();
      }
      edgeCtx.restore();
    }

    if (showHullsRef.current && mode === 'force' && g.clusters.length > 0 && count < 4000) {
      edgeCtx.save();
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
        let maxR = 46;
        for (let mi = 0; mi < cluster.members.length; mi++) {
          const mIdx = cluster.members[mi];
          const dist = Math.hypot(sim.px[mIdx] - cx, sim.py[mIdx] - cy) + g.nodes[mIdx].radius + 26;
          if (dist > maxR) maxR = dist;
        }
        const sx = toScreenX(cx);
        const sy = toScreenY(cy);
        const sr = maxR * sim.scale;
        if (sx + sr < 0 || sx - sr > w || sy + sr < 0 || sy - sr > h) continue;
        const [r, gr, b] = cluster.rgb;
        const dim = focusIdx !== -1 && !cluster.members.includes(focusIdx) ? 0.35 : 1;
        edgeCtx.fillStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, ${(0.042 * dim).toFixed(3)})`;
        edgeCtx.strokeStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, ${(0.16 * dim).toFixed(3)})`;
        edgeCtx.lineWidth = 1;
        edgeCtx.beginPath();
        edgeCtx.arc(sx, sy, sr, 0, Math.PI * 2);
        edgeCtx.fill();
        edgeCtx.stroke();
      }
      edgeCtx.restore();
    }

    let gpuEdgeCount = 0;
    let pulseCount = 0;
    const timeSec = nowMs * 0.001;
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

      const alpha =
        focusIdx === -1 ? (e.kind === 'structure' ? 0.2 : 0.42) : isDirectFocus ? 0.88 : isTwoHopFocus ? 0.38 : 0.055;
      const [r, gr, b] = EDGE_COLORS[e.kind];

      if (useGpuEdgeBatch && !isDirectFocus) {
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
        edgeCtx.lineWidth = isDirectFocus ? 1.8 : e.kind === 'structure' ? 1 : 1.25;
        edgeCtx.beginPath();
        edgeCtx.moveTo(sx0, sy0);
        edgeCtx.quadraticCurveTo(scx, scy, sx1, sy1);
        edgeCtx.stroke();

        if (isDirectFocus && e.kind !== 'structure') {
          const [ax, ay] = evalQuadBezier(sx0, sy0, scx, scy, sx1, sy1, 0.84);
          const [bx, by] = evalQuadBezier(sx0, sy0, scx, scy, sx1, sy1, 0.8);
          const ang = Math.atan2(ay - by, ax - bx);
          edgeCtx.fillStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, 0.92)`;
          edgeCtx.beginPath();
          edgeCtx.moveTo(ax, ay);
          edgeCtx.lineTo(ax - 6.5 * Math.cos(ang - 0.42), ay - 6.5 * Math.sin(ang - 0.42));
          edgeCtx.lineTo(ax - 6.5 * Math.cos(ang + 0.42), ay - 6.5 * Math.sin(ang + 0.42));
          edgeCtx.closePath();
          edgeCtx.fill();
        }

        if (
          flowEnabledRef.current &&
          pulseCount < MAX_PULSES &&
          e.kind !== 'structure' &&
          (focusIdx === -1 || isDirectFocus || isTwoHopFocus)
        ) {
          const phase = (timeSec * (isDirectFocus ? 0.52 : 0.28) + ((i * 0.37) % 1)) % 1;
          const [pxW, pyW] = evalQuadBezier(x0, y0, cx, cy, x1, y1, phase);
          pulsePosScratch[pulseCount * 2] = pxW;
          pulsePosScratch[pulseCount * 2 + 1] = pyW;
          pulseSizeScratch[pulseCount] = isDirectFocus ? 4.4 : 2.9;
          pulseColScratch[pulseCount * 4] = r;
          pulseColScratch[pulseCount * 4 + 1] = gr;
          pulseColScratch[pulseCount * 4 + 2] = b;
          pulseColScratch[pulseCount * 4 + 3] = isDirectFocus ? 0.95 : 0.65;
          pulseCount++;
        }
      }
    }

    // Pass 2: WebGL batched edges, pulses, and SDF nodes (with 2D fallback)
    if (gl && glRes) {
      gl.viewport(0, 0, glCanvas.width, glCanvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      if (gpuEdgeCount > 0) {
        gl.useProgram(glRes.edgeProg);
        gl.uniform2f(glRes.uEdgeRes, w, h);
        gl.uniform2f(glRes.uEdgeCam, sim.camX, sim.camY);
        gl.uniform1f(glRes.uEdgeScale, sim.scale);
        gl.bindBuffer(gl.ARRAY_BUFFER, glRes.edgePosBuf);
        gl.bufferData(gl.ARRAY_BUFFER, edgePosScratch.subarray(0, gpuEdgeCount * 4), gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(glRes.aEdgePos);
        gl.vertexAttribPointer(glRes.aEdgePos, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, glRes.edgeColBuf);
        gl.bufferData(gl.ARRAY_BUFFER, edgeColScratch.subarray(0, gpuEdgeCount * 8), gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(glRes.aEdgeCol);
        gl.vertexAttribPointer(glRes.aEdgeCol, 4, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.LINES, 0, gpuEdgeCount * 2);
      }

      if (pulseCount > 0) {
        gl.useProgram(glRes.pulseProg);
        gl.uniform2f(glRes.uPulseRes, w, h);
        gl.uniform2f(glRes.uPulseCam, sim.camX, sim.camY);
        gl.uniform1f(glRes.uPulseScale, sim.scale);
        gl.uniform1f(glRes.uPulseDpr, dpr);
        gl.bindBuffer(gl.ARRAY_BUFFER, glRes.pulsePosBuf);
        gl.bufferData(gl.ARRAY_BUFFER, pulsePosScratch.subarray(0, pulseCount * 2), gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(glRes.aPulsePos);
        gl.vertexAttribPointer(glRes.aPulsePos, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, glRes.pulseSizeBuf);
        gl.bufferData(gl.ARRAY_BUFFER, pulseSizeScratch.subarray(0, pulseCount), gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(glRes.aPulseSize);
        gl.vertexAttribPointer(glRes.aPulseSize, 1, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, glRes.pulseColBuf);
        gl.bufferData(gl.ARRAY_BUFFER, pulseColScratch.subarray(0, pulseCount * 4), gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(glRes.aPulseCol);
        gl.vertexAttribPointer(glRes.aPulseCol, 4, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.POINTS, 0, pulseCount);
      }

      if (count > 0) {
        ensureNodeScratch(count);
        let visCount = 0;
        for (let i = 0; i < count; i++) {
          const x = sim.px[i];
          const y = sim.py[i];
          if (x < viewRect.minX || x > viewRect.maxX || y < viewRect.minY || y > viewRect.maxY) continue;
          const n = g.nodes[i];
          const matchesSearch = !q || n.label.toLowerCase().includes(q) || n.path.toLowerCase().includes(q);
          const isFocus = i === focusIdx;
          const isDirect = directNeighbors?.has(i) ?? false;
          const isTwoHop = focusNeighbors?.has(i) ?? false;
          const isActiveFile = n.id === activeFileIdRef.current;

          let alpha = 0.95;
          if (!matchesSearch) alpha = 0.14;
          else if (focusIdx !== -1 && !isFocus && !isTwoHop) alpha = 0.2;
          else if (focusIdx !== -1 && !isFocus && !isDirect && isTwoHop) alpha = 0.62;

          nodePosScratch[visCount * 2] = x;
          nodePosScratch[visCount * 2 + 1] = y;
          nodeSizeScratch[visCount] = n.radius * (isFocus ? 1.28 : isActiveFile ? 1.15 : 1.0);
          nodeGlowScratch[visCount] = isFocus ? 1.0 : isActiveFile ? 0.72 : isDirect ? 0.55 : isTwoHop ? 0.3 : 0.14;
          nodePinScratch[visCount] = pinned.has(n.id) ? 1.0 : 0.0;
          nodeColScratch[visCount * 4] = n.rgb[0];
          nodeColScratch[visCount * 4 + 1] = n.rgb[1];
          nodeColScratch[visCount * 4 + 2] = n.rgb[2];
          nodeColScratch[visCount * 4 + 3] = alpha;
          visCount++;
        }

        if (visCount > 0) {
          gl.useProgram(glRes.nodeProg);
          gl.uniform2f(glRes.uNodeRes, w, h);
          gl.uniform2f(glRes.uNodeCam, sim.camX, sim.camY);
          gl.uniform1f(glRes.uNodeScale, sim.scale);
          gl.uniform1f(glRes.uNodeDpr, dpr);
          gl.bindBuffer(gl.ARRAY_BUFFER, glRes.nodePosBuf);
          gl.bufferData(gl.ARRAY_BUFFER, nodePosScratch.subarray(0, visCount * 2), gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(glRes.aNodePos);
          gl.vertexAttribPointer(glRes.aNodePos, 2, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, glRes.nodeSizeBuf);
          gl.bufferData(gl.ARRAY_BUFFER, nodeSizeScratch.subarray(0, visCount), gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(glRes.aNodeSize);
          gl.vertexAttribPointer(glRes.aNodeSize, 1, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, glRes.nodeColBuf);
          gl.bufferData(gl.ARRAY_BUFFER, nodeColScratch.subarray(0, visCount * 4), gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(glRes.aNodeCol);
          gl.vertexAttribPointer(glRes.aNodeCol, 4, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, glRes.nodeGlowBuf);
          gl.bufferData(gl.ARRAY_BUFFER, nodeGlowScratch.subarray(0, visCount), gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(glRes.aNodeGlow);
          gl.vertexAttribPointer(glRes.aNodeGlow, 1, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, glRes.nodePinBuf);
          gl.bufferData(gl.ARRAY_BUFFER, nodePinScratch.subarray(0, visCount), gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(glRes.aNodePin);
          gl.vertexAttribPointer(glRes.aNodePin, 1, gl.FLOAT, false, 0, 0);
          gl.drawArrays(gl.POINTS, 0, visCount);
        }
      }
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

    // Pass 3: Collision-free priority LOD retina 2D labels
    labelCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    labelCtx.clearRect(0, 0, w, h);
    labelCtx.textAlign = 'center';
    labelCtx.textBaseline = 'top';
    const labelFontSize = Math.max(9.5, Math.min(12.5, 11 * Math.pow(sim.scale, 0.35)));
    labelCtx.font = `500 ${labelFontSize.toFixed(1)}px "${fontFamilyRef.current}", monospace`;

    labelGrid.reset(w, h);
    const maxLabels = sim.scale < 0.35 ? 36 : sim.scale < 0.65 ? 72 : 160;
    let drawnLabels = 0;

    const tryDrawLabel = (i: number, forceImportant: boolean) => {
      if (drawnLabels >= maxLabels && !forceImportant) return;
      const n = g.nodes[i];
      const sx = toScreenX(sim.px[i]);
      const sy = toScreenY(sim.py[i]);
      if (sx < -90 || sx > w + 90 || sy < -40 || sy > h + 40) return;

      const matchesSearch = !q || n.label.toLowerCase().includes(q) || n.path.toLowerCase().includes(q);
      const isFocus = i === focusIdx;
      const isNeighbor = focusNeighbors?.has(i) ?? false;
      const isActiveFile = n.id === activeFileIdRef.current;

      if (!forceImportant && !isFocus && !isNeighbor && !isActiveFile && sim.scale < 0.45 && n.degree < 3 && !q) return;

      const yOff = Math.max(8, n.radius * sim.scale * 0.88) + 6;
      const estHalfW = Math.min(90, Math.max(24, n.label.length * labelFontSize * 0.33));
      const labelTop = sy + yOff;
      if (!labelGrid.tryPlace(sx - estHalfW, labelTop, sx + estHalfW, labelTop + labelFontSize + 4)) return;

      let alpha = 0.84;
      if (!matchesSearch) alpha = 0.14;
      else if (focusIdx !== -1 && !isFocus && !isNeighbor) alpha = 0.16;
      else if (isFocus || isActiveFile) alpha = 1;

      labelCtx.globalAlpha = alpha;
      labelCtx.fillStyle = isFocus ? pal.text : n.kind === 'folder' ? pal.highlight : pal.text;
      labelCtx.fillText(n.label, sx, labelTop);
      drawnLabels++;
    };

    if (focusIdx !== -1) tryDrawLabel(focusIdx, true);
    if (activeFileIdRef.current) {
      const activeIdx = g.idxMap.get(activeFileIdRef.current);
      if (activeIdx !== undefined && activeIdx !== focusIdx) tryDrawLabel(activeIdx, true);
    }

    const order = sim.labelPriority;
    const orderLen = order.length === count ? count : 0;
    for (let k = 0; k < count && drawnLabels < maxLabels; k++) {
      const idx = orderLen ? order[k] : k;
      if (idx === focusIdx) continue;
      tryDrawLabel(idx, false);
    }
    labelCtx.globalAlpha = 1;

    // Pass 4: Cached interactive minimap
    const mm = minimapCanvasRef.current;
    const minimapSig = `${Math.round(sim.camX)}|${Math.round(sim.camY)}|${Math.round(sim.scale * 100)}|${focusIdx}|${pal.bg}|${pal.accent}`;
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
          mctx.moveTo(mx(sim.px[e.fromIdx]), my(sim.py[e.fromIdx]));
          mctx.lineTo(mx(sim.px[e.toIdx]), my(sim.py[e.toIdx]));
        }
        mctx.stroke();

        const nodeStride = Math.max(1, Math.floor(count / 1200));
        for (let i = 0; i < count; i += nodeStride) {
          mctx.fillStyle = i === focusIdx ? pal.accent : g.nodes[i].color;
          mctx.beginPath();
          mctx.arc(mx(sim.px[i]), my(sim.py[i]), i === focusIdx ? 2.6 : 1.7, 0, Math.PI * 2);
          mctx.fill();
        }

        const viewW = w / sim.scale;
        const viewH = h / sim.scale;
        mctx.strokeStyle = hexWithAlpha(pal.accent, 0.78);
        mctx.fillStyle = hexWithAlpha(pal.accent, 0.08);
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
  };
}
