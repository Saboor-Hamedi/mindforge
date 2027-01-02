/**
 * @file src/features/graph/graphLayouts.ts
 * @description Next-generation, untangled, entry-point-aware graph layout engine:
 *  - Automatic Main File / Entry-Point detection (`detectEntryNodeIdx`)
 *  - Sector-based Radial Tree layout (`computeRadialSectorLayout`): places the main file
 *    dead-center at (0, 0) and fans dependencies outward in non-crossing angular wedges
 *    with adaptive ring radii and a clean outer orbit for standalone/orphan files.
 *  - Sugiyama-lite Topological Layered layout (`computeLayeredSugiyamaLayout`): assigns
 *    real BFS depth layers from the entry point and runs 4-pass barycenter crossing
 *    minimization so edges flow cleanly top-to-bottom.
 */
import type {
  ActiveGraph,
  GraphLayoutMode,
  GraphNode,
  LayerBandGuide,
  RadialRingGuide,
  StructuredLayoutResult,
} from './graphTopologyTypes';

const PRIMARY_ENTRY_NAMES = new Map<string, number>([
  ['main.tsx', 140],
  ['main.ts', 140],
  ['main.jsx', 135],
  ['main.js', 135],
  ['main.rs', 140],
  ['main.py', 140],
  ['__main__.py', 135],
  ['app.tsx', 130],
  ['app.ts', 128],
  ['app.jsx', 126],
  ['app.js', 124],
  ['app.py', 128],
  ['server.ts', 118],
  ['server.js', 116],
  ['index.tsx', 105],
  ['index.ts', 98],
  ['index.jsx', 96],
  ['index.js', 94],
  ['lib.rs', 112],
  ['mod.rs', 78],
  ['cli.ts', 92],
  ['cli.py', 92],
  ['init.lua', 108],
  ['main.lua', 116],
  ['index.html', 85],
]);

const NON_ENTRY_PATH_RE = /(?:^|\/)(?:tests?|__tests__|specs?|__mocks__|mocks?|fixtures?|stories?|examples?|scripts?|bench|benchmarks?|\.github|dist|build)\//i;
const NON_ENTRY_FILE_RE = /\.(?:test|spec|stories|d|min)\.(?:[mc]?[jt]sx?|py|rs)$/i;

/** Score a node for likelihood of being the project's primary entry / main file. */
export function scoreEntryCandidate(node: GraphNode): number {
  if (node.kind !== 'file') return -1000;

  const lowerName = node.label.toLowerCase();
  const lowerPath = node.path.replace(/\\/g, '/').toLowerCase();
  const segments = lowerPath.split('/').filter(Boolean);
  const depth = Math.max(0, segments.length - 1);

  let score = PRIMARY_ENTRY_NAMES.get(lowerName) ?? 0;

  // Shallow paths (root, src/main.tsx, src-tauri/src/main.rs) strongly beat deep barrel files
  if (depth === 0) score += 34;
  else if (depth === 1 && (segments[0] === 'src' || segments[0] === 'app' || segments[0] === 'lib')) score += 30;
  else if (depth === 1) score += 16;
  else if (depth === 2 && segments[0] === 'src-tauri' && segments[1] === 'src') score += 26;
  else score -= Math.min(48, depth * 12);

  // Heavy penalty for tests, mocks, stories, scripts, and type declarations
  if (NON_ENTRY_PATH_RE.test(lowerPath)) score -= 95;
  if (NON_ENTRY_FILE_RE.test(lowerName)) score -= 95;
  if (node.language === 'markdown' || node.language === 'json' || node.language === 'css' || node.language === 'text') {
    score -= 70;
  }

  // Architectural root topology: entry points import others (high outDegree) and are rarely imported
  const rootFlow = node.outDegree * 3.8 - node.inDegree * 2.1;
  score += Math.max(-25, Math.min(55, rootFlow));

  // Small tie-breaker for total connectivity so connected files always beat isolated files
  if (node.degree > 0) score += Math.min(18, node.degree * 1.4);
  else score -= 40;

  return score;
}

/**
 * Deterministically spot the main entry file index for a graph.
 * Returns -1 if the graph has no nodes.
 */
export function detectEntryNodeIdx(g: ActiveGraph, preferredId?: string | null): number {
  const n = g.nodes.length;
  if (n === 0) return -1;

  if (preferredId) {
    const idx = g.idxMap.get(preferredId);
    if (idx !== undefined) return idx;
  }

  let bestIdx = -1;
  let bestScore = -Infinity;
  for (let i = 0; i < n; i++) {
    const s = scoreEntryCandidate(g.nodes[i]);
    if (
      s > bestScore ||
      (s === bestScore &&
        bestIdx !== -1 &&
        g.nodes[i].degree > g.nodes[bestIdx].degree) ||
      (s === bestScore &&
        bestIdx !== -1 &&
        g.nodes[i].degree === g.nodes[bestIdx].degree &&
        g.nodes[i].path.localeCompare(g.nodes[bestIdx].path) < 0)
    ) {
      bestScore = s;
      bestIdx = i;
    }
  }

  if (bestIdx !== -1) return bestIdx;
  // Fallback: highest-degree node
  let fallback = 0;
  for (let i = 1; i < n; i++) {
    if (g.nodes[i].degree > g.nodes[fallback].degree) fallback = i;
  }
  return fallback;
}

function buildUndirectedAdj(g: ActiveGraph): number[][] {
  const n = g.nodes.length;
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < g.edges.length; i++) {
    const e = g.edges[i];
    adj[e.fromIdx].push(e.toIdx);
    adj[e.toIdx].push(e.fromIdx);
  }
  return adj;
}

function buildDirectedDepAdj(g: ActiveGraph): { outAdj: number[][]; inAdj: number[][] } {
  const n = g.nodes.length;
  const outAdj: number[][] = Array.from({ length: n }, () => []);
  const inAdj: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < g.edges.length; i++) {
    const e = g.edges[i];
    if (e.kind === 'structure') continue;
    outAdj[e.fromIdx].push(e.toIdx);
    inAdj[e.toIdx].push(e.fromIdx);
  }
  return { outAdj, inAdj };
}

function getFolderSectorKey(path: string): string {
  const norm = path.replace(/\\/g, '/').toLowerCase();
  const parts = norm.split('/').filter(Boolean);
  if (parts.length <= 1) return '';
  if (parts[0] === 'src' && parts.length >= 3) {
    return `${parts[0]}/${parts[1]}/${parts[2]}`;
  }
  return parts.slice(0, Math.min(2, parts.length - 1)).join('/');
}

/**
 * True Top-Down Anatomical Brain / Neural Cortex Layout:
 *  - Entry point sits dead-center at the Corpus Callosum `(0, 0)`.
 *  - Connected files split into balanced Left & Right Hemispheres grouped by folder lobe
 *    and distributed organically via Golden-Angle Fermat phyllotaxis inside a genuine
 *    brain contour (narrower frontal lobe at top, fuller temporal/parietal lobes, rounded
 *    occipital lobes, crisp central longitudinal fissure — ZERO concentric bullseye rings).
 *  - Standalone / orphan files sit neatly below as a compact Cerebellum / Brainstem cluster.
 */
export function computeRadialSectorLayout(
  g: ActiveGraph,
  entryIdxInput?: number
): StructuredLayoutResult {
  const count = g.nodes.length;
  const tx = new Float32Array(count);
  const ty = new Float32Array(count);
  const radialRings: RadialRingGuide[] = [];
  const layerBands: LayerBandGuide[] = [];
  if (count === 0) return { tx, ty, radialRings, layerBands };

  const entryIdx = entryIdxInput !== undefined && entryIdxInput >= 0 && entryIdxInput < count
    ? entryIdxInput
    : detectEntryNodeIdx(g);

  // Entry point dead center at the Corpus Callosum bridge
  tx[entryIdx] = 0;
  ty[entryIdx] = 0;
  if (count === 1) return { tx, ty, radialRings, layerBands };

  const { outAdj } = buildDirectedDepAdj(g);
  const undirected = buildUndirectedAdj(g);

  // BFS from entryIdx to rank architectural proximity from core -> outer cortex
  const depth = new Int32Array(count).fill(-1);
  const order: number[] = [];
  depth[entryIdx] = 0;
  order.push(entryIdx);
  let head = 0;
  while (head < order.length) {
    const u = order[head++];
    const nextD = depth[u] + 1;
    const outList = outAdj[u];
    const uList = undirected[u];
    for (let i = 0; i < outList.length; i++) {
      const v = outList[i];
      if (depth[v] === -1) {
        depth[v] = nextD;
        order.push(v);
      }
    }
    for (let i = 0; i < uList.length; i++) {
      const v = uList[i];
      if (depth[v] === -1) {
        depth[v] = nextD;
        order.push(v);
      }
    }
  }

  // Partition into connected cortex neurons vs standalone cerebellum/brainstem nodes
  const connected: number[] = [];
  const orphans: number[] = [];
  for (let i = 0; i < count; i++) {
    if (i === entryIdx) continue;
    if (depth[i] !== -1 || g.nodes[i].degree > 0) connected.push(i);
    else orphans.push(i);
  }

  // Group connected nodes by folder lobe so related modules live in the same cortical region
  const sectorGroups = new Map<string, number[]>();
  for (const idx of connected) {
    const key = getFolderSectorKey(g.nodes[idx].path) || 'root';
    let list = sectorGroups.get(key);
    if (!list) {
      list = [];
      sectorGroups.set(key, list);
    }
    list.push(idx);
  }

  // Sort nodes inside each lobe by architectural proximity then degree
  for (const list of sectorGroups.values()) {
    list.sort((a, b) => {
      const da = depth[a] === -1 ? 99 : depth[a];
      const db = depth[b] === -1 ? 99 : depth[b];
      if (da !== db) return da - db;
      return g.nodes[b].degree - g.nodes[a].degree;
    });
  }

  // Balance folder lobes across Left Hemisphere (UI/components/views) and Right Hemisphere (core/utils/data)
  const leftNodes: number[] = [];
  const rightNodes: number[] = [];
  const sortedSectors = Array.from(sectorGroups.entries()).sort((a, b) => b[1].length - a[1].length);
  for (const [sectorKey, list] of sortedSectors) {
    const isLeftSemantic = /(?:component|ui|view|page|screen|layout|theme|style|css|editor|sidebar|panel)/i.test(sectorKey);
    const isRightSemantic = /(?:util|hook|store|api|worker|data|service|engine|db|sql|server|rust|tauri|lib)/i.test(sectorKey);
    if (isLeftSemantic && leftNodes.length <= rightNodes.length + 18) {
      leftNodes.push(...list);
    } else if (isRightSemantic && rightNodes.length <= leftNodes.length + 18) {
      rightNodes.push(...list);
    } else if (leftNodes.length <= rightNodes.length) {
      leftNodes.push(...list);
    } else {
      rightNodes.push(...list);
    }
  }

  // Scale brain dimensions cleanly to node count (compact enough to stay crisp & readable)
  const hemiMax = Math.max(1, leftNodes.length, rightNodes.length);
  const brainRx = Math.min(460, Math.max(240, Math.sqrt(hemiMax) * 44));
  const brainRy = Math.min(540, Math.max(290, brainRx * 1.22));
  const fissureHalfGap = 54;
  const GOLDEN_ANGLE = 2.399963229728653; // ~137.508 deg

  // Fill one hemisphere organically inside an anatomical D-shaped brain lobe contour
  const placeHemisphere = (nodes: number[], side: -1 | 1) => {
    const n = nodes.length;
    if (n === 0) return;
    const lobeCenterX = side * (fissureHalfGap + brainRx * 0.46);
    const halfSpanX = brainRx * 0.46;

    for (let k = 0; k < n; k++) {
      const idx = nodes[k];
      // Golden-angle phyllotaxis fills the lobe with organic, non-overlapping neuron spacing
      const frac = (k + 0.65) / (n + 0.35);
      const rad = Math.sqrt(frac);
      const theta = k * GOLDEN_ANGLE + (side === -1 ? 0.5 : 0);

      // Base unit disk point mapped into anatomical top-down hemisphere contour:
      // narrower frontal lobe at top (ny < 0), fuller temporal bulge in lower-middle (ny ~ 0.2)
      const ux = Math.cos(theta) * rad;
      const uy = Math.sin(theta) * rad;
      const frontalTaper = uy < 0 ? 1 + uy * 0.2 : 1 + Math.sin(uy * Math.PI * 0.65) * 0.12;
      const xRaw = lobeCenterX + ux * halfSpanX * frontalTaper;
      // Keep strict central longitudinal fissure clear around x = 0
      const minAbsX = fissureHalfGap + 14;
      const x = side * Math.max(minAbsX, Math.abs(xRaw));
      const y = uy * brainRy * 0.88;

      tx[idx] = x;
      ty[idx] = y;
    }
  };

  placeHemisphere(leftNodes, -1);
  placeHemisphere(rightNodes, 1);

  // Place standalone / orphan files neatly below the cortex as a compact Cerebellum cluster
  if (orphans.length > 0) {
    orphans.sort((a, b) => {
      const pa = g.nodes[a].parentId ?? '';
      const pb = g.nodes[b].parentId ?? '';
      return pa.localeCompare(pb);
    });
    const cerebCenterY = brainRy + Math.min(220, Math.max(135, Math.sqrt(orphans.length) * 14));
    const cerebRx = Math.min(brainRx * 0.92, Math.max(170, Math.sqrt(orphans.length) * 24));
    const cerebRy = Math.min(180, Math.max(70, Math.sqrt(orphans.length) * 11));
    for (let k = 0; k < orphans.length; k++) {
      const idx = orphans[k];
      const frac = (k + 0.5) / orphans.length;
      const rad = Math.sqrt(frac);
      const theta = k * GOLDEN_ANGLE;
      tx[idx] = Math.cos(theta) * rad * cerebRx;
      ty[idx] = cerebCenterY + Math.sin(theta) * rad * cerebRy;
    }
  }

  // Emit lobe metadata used by the Brain silhouette guide renderer
  radialRings.push({ radius: brainRx, label: 'Left Cortex', count: leftNodes.length });
  radialRings.push({ radius: brainRy, label: 'Right Cortex', count: rightNodes.length });
  if (orphans.length > 0) {
    radialRings.push({
      radius: Math.min(920, brainRy + 160),
      label: 'Cerebellum',
      count: orphans.length,
    });
  }

  return { tx, ty, radialRings, layerBands };
}

/**
 * Sugiyama-lite Topological Layered Layout:
 * Assigns real BFS depth from the main entry point, runs 4-pass barycenter crossing
 * minimization across adjacent layers, wraps wide layers cleanly, and isolates orphans
 * in a dedicated bottom band.
 */
export function computeLayeredSugiyamaLayout(
  g: ActiveGraph,
  entryIdxInput?: number
): StructuredLayoutResult {
  const count = g.nodes.length;
  const tx = new Float32Array(count);
  const ty = new Float32Array(count);
  const radialRings: RadialRingGuide[] = [];
  const layerBands: LayerBandGuide[] = [];
  if (count === 0) return { tx, ty, radialRings, layerBands };

  const entryIdx = entryIdxInput !== undefined && entryIdxInput >= 0 && entryIdxInput < count
    ? entryIdxInput
    : detectEntryNodeIdx(g);

  const { outAdj, inAdj } = buildDirectedDepAdj(g);
  const layerOf = new Int32Array(count).fill(-1);

  const folderItems: number[] = [];
  const orphanItems: number[] = [];
  const queue: number[] = [];

  if (entryIdx >= 0 && g.nodes[entryIdx].kind !== 'folder') {
    layerOf[entryIdx] = 0;
    queue.push(entryIdx);
  }

  // BFS along dependency edges from entry point
  let qHead = 0;
  while (qHead < queue.length) {
    const u = queue[qHead++];
    const nextL = Math.min(5, layerOf[u] + 1);
    const outs = outAdj[u];
    for (let i = 0; i < outs.length; i++) {
      const v = outs[i];
      if (g.nodes[v].kind === 'folder') continue;
      if (layerOf[v] === -1) {
        layerOf[v] = nextL;
        queue.push(v);
      }
    }
  }

  // Second pass: catch nodes that import INTO the main tree or belong to secondary components
  const secondarySeeds: number[] = [];
  for (let i = 0; i < count; i++) {
    const n = g.nodes[i];
    if (n.kind === 'folder') {
      folderItems.push(i);
      continue;
    }
    if (layerOf[i] !== -1) continue;
    if (n.degree === 0) {
      orphanItems.push(i);
      continue;
    }
    if (n.outDegree > 0 && n.inDegree === 0) secondarySeeds.push(i);
  }
  for (const s of secondarySeeds) {
    if (layerOf[s] === -1) {
      layerOf[s] = 1;
      queue.push(s);
    }
  }
  while (qHead < queue.length) {
    const u = queue[qHead++];
    const nextL = Math.min(5, layerOf[u] + 1);
    const outs = outAdj[u];
    for (let i = 0; i < outs.length; i++) {
      const v = outs[i];
      if (g.nodes[v].kind === 'folder' || layerOf[v] !== -1) continue;
      layerOf[v] = nextL;
      queue.push(v);
    }
  }

  // Any remaining cyclic/unreached connected nodes go into middle core layer
  for (let i = 0; i < count; i++) {
    if (g.nodes[i].kind === 'folder' || layerOf[i] !== -1 || g.nodes[i].degree === 0) continue;
    layerOf[i] = 2;
  }

  const tierColors: Array<[number, number, number]> = [
    [0.22, 0.74, 0.97], // Entry (Sky)
    [0.38, 0.66, 0.96], // Layer 1 (Blue)
    [0.51, 0.55, 0.97], // Layer 2 (Indigo)
    [0.64, 0.54, 0.96], // Layer 3 (Violet)
    [0.20, 0.82, 0.74], // Layer 4 (Teal)
    [0.20, 0.83, 0.60], // Leaves / Shared (Emerald)
  ];

  const tiers: Array<{ label: string; rgb: [number, number, number]; items: number[] }> = [];
  if (folderItems.length > 0) {
    tiers.push({ label: 'Folders', rgb: [0.65, 0.55, 0.98], items: folderItems });
  }

  const depBuckets: number[][] = Array.from({ length: 6 }, () => []);
  for (let i = 0; i < count; i++) {
    const l = layerOf[i];
    if (l >= 0 && l < 6) depBuckets[l].push(i);
  }
  const activeDepIndices: number[] = [];
  for (let l = 0; l < 6; l++) {
    if (depBuckets[l].length > 0) activeDepIndices.push(l);
  }

  const lastDep = activeDepIndices[activeDepIndices.length - 1];
  for (const l of activeDepIndices) {
    const label =
      l === 0 && depBuckets[l].length === 1
        ? `Main Entry (${g.nodes[depBuckets[l][0]].label})`
        : l === 0
          ? 'Entry Points'
          : l === lastDep && activeDepIndices.length >= 2
            ? 'Shared Utilities & Leaves'
            : `Layer ${l}`;
    tiers.push({ label, rgb: tierColors[l % tierColors.length], items: depBuckets[l] });
  }
  if (orphanItems.length > 0) {
    tiers.push({ label: 'Standalone Files', rgb: [0.54, 0.62, 0.74], items: orphanItems });
  }

  // Initial deterministic sort inside each tier by folder path then degree
  for (const tier of tiers) {
    tier.items.sort((a, b) => {
      const pa = g.nodes[a].parentId ?? '';
      const pb = g.nodes[b].parentId ?? '';
      if (pa !== pb) return pa.localeCompare(pb);
      return g.nodes[b].degree - g.nodes[a].degree;
    });
  }

  // 4-pass Barycenter Crossing Minimization across adjacent tiers
  const posInTier = new Float32Array(count);
  const syncTierPositions = () => {
    for (const tier of tiers) {
      const len = tier.items.length;
      for (let i = 0; i < len; i++) {
        posInTier[tier.items[i]] = len === 1 ? 0.5 : i / (len - 1);
      }
    }
  };
  syncTierPositions();

  const sortByBarycenter = (tierIdx: number, neighborAdj: number[][]) => {
    const items = tiers[tierIdx].items;
    if (items.length <= 2) return;
    const score = new Float32Array(items.length);
    for (let i = 0; i < items.length; i++) {
      const u = items[i];
      const nbrs = neighborAdj[u];
      let sum = 0;
      let hits = 0;
      for (let k = 0; k < nbrs.length; k++) {
        const v = nbrs[k];
        if (layerOf[v] !== -1 && layerOf[v] !== layerOf[u]) {
          sum += posInTier[v];
          hits++;
        }
      }
      score[i] = hits > 0 ? sum / hits : posInTier[u];
    }
    const paired = items.map((id, i) => ({ id, s: score[i] }));
    paired.sort((a, b) => {
      if (Math.abs(a.s - b.s) > 0.001) return a.s - b.s;
      const pa = g.nodes[a.id].parentId ?? '';
      const pb = g.nodes[b.id].parentId ?? '';
      if (pa !== pb) return pa.localeCompare(pb);
      return g.nodes[b.id].degree - g.nodes[a.id].degree;
    });
    for (let i = 0; i < items.length; i++) items[i] = paired[i].id;
    syncTierPositions();
  };

  for (let pass = 0; pass < 4; pass++) {
    for (let t = 1; t < tiers.length; t++) sortByBarycenter(t, inAdj);
    for (let t = tiers.length - 2; t >= 0; t--) sortByBarycenter(t, outAdj);
  }

  // Assign crisp wrapped swimlane coordinates
  const colGap = 132;
  const subRowGap = 92;
  const padX = 72;
  const padTop = 58;
  const padBottom = 42;
  const bandGap = 48;

  const maxTierLen = Math.max(1, ...tiers.map((t) => t.items.length));
  const maxCols = Math.max(6, Math.min(15, Math.ceil(Math.sqrt(maxTierLen * 2.5))));

  let maxRowWidth = 0;
  const layouts = tiers.map((tier) => {
    const cols = Math.min(maxCols, tier.items.length);
    const rows = Math.ceil(tier.items.length / maxCols);
    const rowWidth = Math.max(0, (cols - 1) * colGap);
    if (rowWidth > maxRowWidth) maxRowWidth = rowWidth;
    return { ...tier, rows };
  });

  const totalHeight =
    layouts.reduce((sum, t) => sum + padTop + (t.rows - 1) * subRowGap + padBottom, 0) +
    Math.max(0, layouts.length - 1) * bandGap;
  const halfBandW = Math.max(280, maxRowWidth * 0.5 + padX);

  let yCursor = -totalHeight * 0.5;
  for (const tier of layouts) {
    const bandTop = yCursor;
    const firstRowY = bandTop + padTop;
    for (let r = 0; r < tier.rows; r++) {
      const start = r * maxCols;
      const end = Math.min(tier.items.length, start + maxCols);
      const rowLen = end - start;
      const staggerX = tier.rows > 1 && r % 2 === 1 ? 26 : 0;
      const rowStartX = -((rowLen - 1) * colGap) * 0.5 + staggerX;
      const y = firstRowY + r * subRowGap;
      for (let c = 0; c < rowLen; c++) {
        const nodeIdx = tier.items[start + c];
        tx[nodeIdx] = rowStartX + c * colGap;
        ty[nodeIdx] = y;
      }
    }
    const bandBottom = firstRowY + (tier.rows - 1) * subRowGap + padBottom;
    layerBands.push({
      label: tier.label,
      yTop: bandTop,
      yBottom: bandBottom,
      xLeft: -halfBandW,
      xRight: halfBandW,
      count: tier.items.length,
      rgb: tier.rgb,
    });
    yCursor = bandBottom + bandGap;
  }

  return { tx, ty, radialRings, layerBands };
}

/** Unified dispatcher for structured layouts (Radial Sector & Layered Sugiyama). */
export function computeStructuredTargets(
  mode: GraphLayoutMode,
  g: ActiveGraph,
  preferredEntryId?: string | null
): StructuredLayoutResult {
  if (g.nodes.length === 0) {
    return {
      tx: new Float32Array(0),
      ty: new Float32Array(0),
      radialRings: [],
      layerBands: [],
    };
  }
  const entryIdx = detectEntryNodeIdx(g, preferredEntryId);
  if (mode === 'radial') return computeRadialSectorLayout(g, entryIdx);
  if (mode === 'hierarchy') return computeLayeredSugiyamaLayout(g, entryIdx);
  return {
    tx: new Float32Array(g.nodes.length),
    ty: new Float32Array(g.nodes.length),
    radialRings: [],
    layerBands: [],
  };
}
