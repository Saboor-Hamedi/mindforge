/**
 * @file src/features/graph/graphRenderSimulation.ts
 * @description Force-layout physics stepping, structured layout morphing, and Tier-1 GPU
 * node/edge/pulse buffer packing for the KnowledgeGraphView renderer.
 */
import { BarnesHutEngine, SpatialHashGrid } from '../../utils/graphSpatial';
import { ActiveGraph, EDGE_COLORS } from './graphTopology';
import { GraphNodeFilter } from './graphAnalysis';
import { AccentEdgeItem, FlowEdgeCache, GraphSimState } from './graphRenderTypes';

export function recomputeWorldBounds(sim: GraphSimState, count: number): void {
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

export function stepGraphPhysics(
  sim: GraphSimState,
  g: ActiveGraph,
  mode: string,
  pinned: Set<string>,
  bh: BarnesHutEngine,
  spatialHash: SpatialHashGrid
): boolean {
  const count = g.nodes.length;
  if (count === 0 || sim.px.length !== count) return false;
  const { px, py, vx, vy, radii } = sim;
  let changed = false;

  if (mode === 'force') {
    if (sim.energy > 0.012 && sim.dragIdx === -1) {
      changed = true;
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
        const node = g.nodes[i];
        if (pinned.has(node.id)) {
          vx[i] = 0;
          vy[i] = 0;
          continue;
        }
        if (node.isEntry) {
          // Keep primary entry file anchored smoothly at center (0, 0)
          vx[i] = (vx[i] - px[i] * 0.14) * 0.48;
          vy[i] = (vy[i] - py[i] * 0.14) * 0.48;
        } else {
          // Push any non-entry node gently out of the center halo so nothing stacks on the main file
          const distCenter = Math.hypot(px[i], py[i]);
          if (distCenter < 140) {
            const safeDist = Math.max(1, distCenter);
            const push = (140 - distCenter) * 0.08;
            vx[i] += (px[i] / safeDist) * push;
            vy[i] += (py[i] / safeDist) * push;
          }
          const grav = node.degree === 0 ? 0.0004 : 0.002;
          vx[i] = (vx[i] - px[i] * grav) * 0.66;
          vy[i] = (vy[i] - py[i] * grav) * 0.66;
        }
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
    changed = true;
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

  if (changed) {
    spatialHash.dirty = true;
    recomputeWorldBounds(sim, count);
  }
  return changed;
}

export function packEdgeAndFlowBuffers(params: {
  g: ActiveGraph;
  sim: GraphSimState;
  layoutMode: string;
  canBatchGpu: boolean;
  edgePosScratch: Float32Array;
  edgeColScratch: Float32Array;
  focusIdx: number;
  hopDepth: 1 | 2;
  directNeighbors: Set<number> | null;
  focusNeighbors: Set<number> | null;
  hasPathHighlight: boolean;
  pathEdges: Set<string> | undefined;
  blastOn: boolean;
  blastEdges: Set<string> | null | undefined;
  nodeFilter: GraphNodeFilter;
  cycleEdges: Set<string> | undefined;
  hotspots: Set<string> | undefined;
  flowOn: boolean;
  maxPulses: number;
}): { gpuEdgeCount: number; accentEdges: AccentEdgeItem[]; flowEdgeCache: FlowEdgeCache[] } {
  const {
    g, sim, layoutMode, canBatchGpu, edgePosScratch, edgeColScratch, focusIdx, hopDepth,
    directNeighbors, focusNeighbors, hasPathHighlight, pathEdges, blastOn, blastEdges,
    nodeFilter, cycleEdges, hotspots, flowOn, maxPulses,
  } = params;

  const accentEdges: AccentEdgeItem[] = [];
  const flowEdgeCache: FlowEdgeCache[] = [];
  let gpuEdgeCount = 0;

  // Density-adaptive idle opacity keeps lines a clean backdrop even when all layers are enabled
  const edgeTotal = g.edges.length;
  const structuredCalm = layoutMode === 'hierarchy' ? 0.56 : layoutMode === 'radial' ? 0.66 : 0.92;
  const baseDepAlpha =
    (edgeTotal > 750 ? 0.085 : edgeTotal > 300 ? 0.13 : edgeTotal > 100 ? 0.2 : 0.32) * structuredCalm;
  const baseStructAlpha =
    (edgeTotal > 750 ? 0.055 : edgeTotal > 300 ? 0.09 : edgeTotal > 100 ? 0.13 : 0.18) * structuredCalm;

  for (let i = 0; i < edgeTotal; i++) {
    const e = g.edges[i];
    const isDirectFocus = focusIdx !== -1 && (e.fromIdx === focusIdx || e.toIdx === focusIdx);
    const isTwoHopFocus =
      focusIdx !== -1 &&
      hopDepth === 2 &&
      !isDirectFocus &&
      (directNeighbors?.has(e.fromIdx) || directNeighbors?.has(e.toIdx)) &&
      Boolean(focusNeighbors?.has(e.fromIdx) && focusNeighbors?.has(e.toIdx));
    const isPathEdge = Boolean(hasPathHighlight && pathEdges?.has(e.id));
    const isBlastEdge = Boolean(blastOn && blastEdges?.has(e.id));
    const isCycleEdge = nodeFilter === 'cycles' && Boolean(cycleEdges?.has(e.id));

    let alpha =
      focusIdx === -1
        ? e.kind === 'structure'
          ? baseStructAlpha
          : baseDepAlpha
        : isDirectFocus
          ? 0.92
          : isTwoHopFocus
            ? 0.34
            : 0.03;

    if (hasPathHighlight) alpha = isPathEdge ? 0.96 : 0.03;
    else if (blastOn) alpha = isBlastEdge ? 0.94 : 0.03;
    else if (nodeFilter === 'cycles') alpha = isCycleEdge ? 0.9 : 0.025;
    else if (nodeFilter === 'orphans') alpha = 0.035;
    else if (nodeFilter === 'hotspots') {
      const bothHot = Boolean(hotspots?.has(e.from) && hotspots?.has(e.to));
      const oneHot = Boolean(hotspots?.has(e.from) || hotspots?.has(e.to));
      if (isDirectFocus) alpha = 0.9;
      else if (bothHot) alpha = 0.42;
      else if (oneHot && edgeTotal <= 140) alpha = 0.14;
      else alpha = 0.025;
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
      !canBatchGpu || isDirectFocus || isPathEdge || isBlastEdge || (isCycleEdge && accentEdges.length < 180);

    if (!drawAs2dAccent) {
      const pOff = gpuEdgeCount * 4;
      edgePosScratch[pOff] = sim.px[e.fromIdx];
      edgePosScratch[pOff + 1] = sim.py[e.fromIdx];
      edgePosScratch[pOff + 2] = sim.px[e.toIdx];
      edgePosScratch[pOff + 3] = sim.py[e.toIdx];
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
        idx: i, r, g: gr, b, alpha,
        width: isPathEdge ? 2.6 : isBlastEdge || isCycleEdge ? 2.1 : isDirectFocus ? 1.95 : e.kind === 'structure' ? 0.9 : 1.15,
        arrow: (isDirectFocus || isPathEdge || isBlastEdge || isCycleEdge) && e.kind !== 'structure',
        direct: isDirectFocus,
      });
    }

    if (
      flowOn &&
      flowEdgeCache.length < maxPulses &&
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
        r, g: gr, b,
        direct: isDirectFocus || isPathEdge || isBlastEdge || isCycleEdge,
        phaseOffset: (i * 0.37) % 1,
      });
    }
  }

  return { gpuEdgeCount, accentEdges, flowEdgeCache };
}

export function packNodeBuffers(params: {
  g: ActiveGraph;
  sim: GraphSimState;
  activeId: string | null;
  focusIdx: number;
  directNeighbors: Set<number> | null;
  focusNeighbors: Set<number> | null;
  hasPathHighlight: boolean;
  pathNodes: Set<string> | undefined;
  blastOn: boolean;
  blastNodes: Set<string> | null | undefined;
  nodeFilter: GraphNodeFilter;
  cycleNodes: Set<string> | undefined;
  hotspots: Set<string> | undefined;
  orphans: Set<string> | undefined;
  pinned: Set<string>;
  searchMatchMask: Uint8Array;
  dirtyGitMask: Uint8Array;
  resolvedRgb: Float32Array;
  nodePosScratch: Float32Array;
  nodeSizeScratch: Float32Array;
  nodeColScratch: Float32Array;
  nodeGlowScratch: Float32Array;
  nodePinScratch: Float32Array;
}): void {
  const {
    g, sim, activeId, focusIdx, directNeighbors, focusNeighbors,
    hasPathHighlight, pathNodes, blastOn, blastNodes, nodeFilter,
    cycleNodes, hotspots, orphans, pinned, searchMatchMask, dirtyGitMask,
    resolvedRgb, nodePosScratch, nodeSizeScratch, nodeColScratch,
    nodeGlowScratch, nodePinScratch,
  } = params;

  const hasHotspots = Boolean(hotspots && hotspots.size > 0);
  const hasOrphans = Boolean(orphans && orphans.size > 0);
  const hasCycles = Boolean(cycleNodes && cycleNodes.size > 0);

  const count = g.nodes.length;
  for (let i = 0; i < count; i++) {
    const n = g.nodes[i];
    const isFocus = i === focusIdx;
    const isDirect = directNeighbors?.has(i) ?? false;
    const isTwoHop = focusNeighbors?.has(i) ?? false;
    const isActiveFile = n.id === activeId;
    const isInPath = Boolean(hasPathHighlight && pathNodes?.has(n.id));
    const isInBlast = Boolean(blastOn && blastNodes?.has(n.id));
    const isInCycle = nodeFilter === 'cycles' && Boolean(cycleNodes?.has(n.id));

    // If a focus filter has zero matches (e.g. no cycles exist), keep nodes clearly visible
    // instead of turning the entire canvas into colorless faded dots.
    let filterMatch = true;
    if (nodeFilter === 'hotspots' && hasHotspots) filterMatch = Boolean(hotspots?.has(n.id));
    else if (nodeFilter === 'orphans' && hasOrphans) filterMatch = Boolean(orphans?.has(n.id));
    else if (nodeFilter === 'cycles' && hasCycles) filterMatch = isInCycle;

    let alpha = 0.98;
    if (searchMatchMask[i] !== 1 || !filterMatch) alpha = 0.28;
    else if (hasPathHighlight) alpha = isInPath ? 1 : 0.26;
    else if (blastOn) alpha = isInBlast ? 1 : 0.24;
    else if (focusIdx !== -1 && !isFocus && !isTwoHop) alpha = 0.3;
    else if (focusIdx !== -1 && !isFocus && !isDirect && isTwoHop) alpha = 0.72;

    nodePosScratch[i * 2] = sim.px[i];
    nodePosScratch[i * 2 + 1] = sim.py[i];
    nodeSizeScratch[i] =
      n.radius * (isFocus || isInPath ? 1.32 : isInBlast || isDirect ? 1.14 : isActiveFile ? 1.15 : 1.0);
    nodeGlowScratch[i] =
      isFocus || isInPath ? 1.0
        : isInBlast ? 0.85
          : n.isEntry ? 0.82
            : isActiveFile ? 0.76
              : dirtyGitMask[i] === 1 ? 0.62
                : isInCycle ? 0.82
                  : isDirect ? 0.58
                    : isTwoHop ? 0.26 : 0.1;
    nodePinScratch[i] = pinned.has(n.id) ? 1.0 : 0.0;
    nodeColScratch[i * 4] = isInPath ? 0.13 : resolvedRgb[i * 3];
    nodeColScratch[i * 4 + 1] = isInPath ? 0.83 : resolvedRgb[i * 3 + 1];
    nodeColScratch[i * 4 + 2] = isInPath ? 0.93 : resolvedRgb[i * 3 + 2];
    nodeColScratch[i * 4 + 3] = alpha;
  }
}
