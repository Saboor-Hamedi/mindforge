/**
 * @file src/features/graph/graphRenderSimulation.ts
 * @description Zero-jitter layout morphing and directional edge/node GPU buffer packing
 * for KnowledgeGraphView.
 *
 * Stability guarantee:
 * - Hovering, clicking, selecting, zooming, or dragging one node NEVER disturbs or
 *   shakes any other node in the graph.
 * - `stepGraphPhysics` only performs a smooth finite glide toward `(tx, ty)` when
 *   explicitly switching layouts or folding/unfolding folders, then immediately locks
 *   at `sim.energy = 0`.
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
  _mode: string,
  pinned: Set<string>,
  _bh: BarnesHutEngine,
  spatialHash: SpatialHashGrid
): boolean {
  const count = g.nodes.length;
  if (count === 0 || sim.px.length !== count) return false;

  // Strictly lock equilibrium: never run live chaotic repulsion/springs during idle or hover.
  if (sim.energy <= 0.002 || sim.tx.length !== count || sim.dragIdx !== -1) {
    if (sim.dragIdx === -1 && sim.energy !== 0) {
      sim.energy = 0;
      sim.vx.fill(0);
      sim.vy.fill(0);
    }
    return false;
  }

  const { px, py, tx, ty } = sim;
  let maxDelta = 0;
  for (let i = 0; i < count; i++) {
    if (pinned.has(g.nodes[i].id)) continue;
    const dx = tx[i] - px[i];
    const dy = ty[i] - py[i];
    if (Math.abs(dx) < 0.35 && Math.abs(dy) < 0.35) {
      px[i] = tx[i];
      py[i] = ty[i];
      continue;
    }
    px[i] += dx * 0.24;
    py[i] += dy * 0.24;
    const d = Math.hypot(dx, dy);
    if (d > maxDelta) maxDelta = d;
  }

  if (maxDelta < 0.4) {
    sim.energy = 0;
    sim.vx.fill(0);
    sim.vy.fill(0);
  } else {
    sim.energy = maxDelta * 0.01;
  }

  spatialHash.dirty = true;
  recomputeWorldBounds(sim, count);
  return true;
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

  // Density-adaptive calm backdrop opacity keeps graphs airy and readable
  const edgeTotal = g.edges.length;
  const structuredCalm = layoutMode === 'hierarchy' ? 0.62 : layoutMode === 'radial' ? 0.68 : 0.78;
  const baseDepAlpha =
    (edgeTotal > 750 ? 0.08 : edgeTotal > 300 ? 0.12 : edgeTotal > 100 ? 0.18 : 0.28) * structuredCalm;
  const baseStructAlpha =
    (edgeTotal > 750 ? 0.045 : edgeTotal > 300 ? 0.08 : edgeTotal > 100 ? 0.11 : 0.16) * structuredCalm;

  // Outgoing (uses / imports) = crisp sky cyan; Incoming (used by / callers) = warm amber
  const OUT_RGB: [number, number, number] = [0.22, 0.74, 0.97];
  const IN_RGB: [number, number, number] = [0.98, 0.75, 0.14];

  for (let i = 0; i < edgeTotal; i++) {
    const e = g.edges[i];
    const isOutFocus = focusIdx !== -1 && e.fromIdx === focusIdx;
    const isInFocus = focusIdx !== -1 && e.toIdx === focusIdx;
    const isDirectFocus = isOutFocus || isInFocus;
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
            ? 0.28
            : 0.025;

    if (hasPathHighlight) alpha = isPathEdge ? 0.96 : 0.025;
    else if (blastOn) alpha = isBlastEdge ? 0.94 : 0.025;
    else if (nodeFilter === 'cycles') alpha = isCycleEdge ? 0.9 : 0.025;
    else if (nodeFilter === 'orphans') alpha = 0.03;
    else if (nodeFilter === 'hotspots') {
      const bothHot = Boolean(hotspots?.has(e.from) && hotspots?.has(e.to));
      const oneHot = Boolean(hotspots?.has(e.from) || hotspots?.has(e.to));
      if (isDirectFocus) alpha = 0.92;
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
      r = 0.98; gr = 0.58; b = 0.18;
    } else if (isDirectFocus && e.kind !== 'structure') {
      [r, gr, b] = isOutFocus ? OUT_RGB : IN_RGB;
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
        idx: i,
        r,
        g: gr,
        b,
        alpha,
        width: isPathEdge ? 2.6 : isBlastEdge || isCycleEdge ? 2.1 : isDirectFocus ? 1.85 : e.kind === 'structure' ? 0.85 : 1.05,
        arrow: (isDirectFocus || isPathEdge || isBlastEdge || isCycleEdge) && e.kind !== 'structure',
        direct: isDirectFocus,
      });
    }

    // Always animate crisp subtle light pulses along focused / path / blast / cycle edges
    // (or across the graph when the user enables Flow).
    const shouldPulse =
      e.kind !== 'structure' &&
      (hasPathHighlight
        ? isPathEdge
        : blastOn
          ? isBlastEdge
          : nodeFilter === 'cycles'
            ? isCycleEdge
            : isDirectFocus || (flowOn && (focusIdx === -1 || isTwoHopFocus)));

    if (shouldPulse && flowEdgeCache.length < maxPulses) {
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

    let filterMatch = true;
    if (nodeFilter === 'hotspots' && hasHotspots) filterMatch = Boolean(hotspots?.has(n.id));
    else if (nodeFilter === 'orphans' && hasOrphans) filterMatch = Boolean(orphans?.has(n.id));
    else if (nodeFilter === 'cycles' && hasCycles) filterMatch = isInCycle;

    let alpha = 0.96;
    if (searchMatchMask[i] !== 1 || !filterMatch) alpha = 0.16;
    else if (hasPathHighlight) alpha = isInPath ? 1 : 0.18;
    else if (blastOn) alpha = isInBlast ? 1 : 0.18;
    else if (focusIdx !== -1 && !isFocus && !isTwoHop) alpha = 0.18;
    else if (focusIdx !== -1 && !isFocus && !isDirect && isTwoHop) alpha = 0.65;

    nodePosScratch[i * 2] = sim.px[i];
    nodePosScratch[i * 2 + 1] = sim.py[i];
    // Subtle, calm scale boost so sweeping the cursor never makes the graph pop or jiggle
    nodeSizeScratch[i] =
      n.radius * (isFocus || isInPath ? 1.16 : isInBlast || isDirect ? 1.05 : isActiveFile ? 1.08 : 1.0);
    nodeGlowScratch[i] =
      isFocus || isInPath ? 0.95
        : isInBlast ? 0.8
          : n.isEntry ? 0.72
            : isActiveFile ? 0.68
              : dirtyGitMask[i] === 1 ? 0.56
                : isInCycle ? 0.76
                  : isDirect ? 0.45
                    : isTwoHop ? 0.18 : 0.08;
    nodePinScratch[i] = pinned.has(n.id) ? 1.0 : 0.0;
    nodeColScratch[i * 4] = isInPath ? 0.13 : resolvedRgb[i * 3];
    nodeColScratch[i * 4 + 1] = isInPath ? 0.83 : resolvedRgb[i * 3 + 1];
    nodeColScratch[i * 4 + 2] = isInPath ? 0.93 : resolvedRgb[i * 3 + 2];
    nodeColScratch[i * 4 + 3] = alpha;
  }
}
