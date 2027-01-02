/**
 * @file src/features/graph/graphLayouts.ts
 * @description Clean, deterministic, non-overlapping graph layout engine:
 *  - Automatic Entry-Point detection (`detectEntryNodeIdx`)
 *  - Concentric Orbit / Radial Architecture (`computeRadialSectorLayout`): entry file dead
 *    center at (0, 0), real BFS dependency rings ordered outward in folder-grouped angular
 *    wedges with inter-wedge barycenter sorting so cross-links stay short and clean, plus
 *    a quiet outer ring for standalone files.
 *  - Layered Dependency Flow (`computeLayeredSugiyamaLayout`): BFS topological layers from
 *    entry points with 6-pass barycenter crossing minimization, folder grouping inside tiers,
 *    clean un-staggered aligned rows, and a dedicated bottom band for standalone files.
 *  - Pre-Settled Cluster Force (`computeClusterForceLayout`): fully cooled deterministic
 *    community layout with folder cohesion, entry centrality, and overlap separation so
 *    nodes start in rock-solid static equilibrium (`energy = 0`) with zero jitter.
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

  if (depth === 0) score += 34;
  else if (depth === 1 && (segments[0] === 'src' || segments[0] === 'app' || segments[0] === 'lib')) score += 30;
  else if (depth === 1) score += 16;
  else if (depth === 2 && segments[0] === 'src-tauri' && segments[1] === 'src') score += 26;
  else score -= Math.min(48, depth * 12);

  if (NON_ENTRY_PATH_RE.test(lowerPath)) score -= 95;
  if (NON_ENTRY_FILE_RE.test(lowerName)) score -= 95;
  if (node.language === 'markdown' || node.language === 'json' || node.language === 'css' || node.language === 'text') {
    score -= 70;
  }

  const rootFlow = node.outDegree * 3.8 - node.inDegree * 2.1;
  score += Math.max(-25, Math.min(55, rootFlow));

  if (node.degree > 0) score += Math.min(18, node.degree * 1.4);
  else score -= 40;

  return score;
}

/** Deterministically spot the main entry file index for a graph. Returns -1 if empty. */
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
      (s === bestScore && bestIdx !== -1 && g.nodes[i].degree > g.nodes[bestIdx].degree) ||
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

function getModuleKey(path: string): string {
  const norm = path.replace(/\\/g, '/').toLowerCase();
  const parts = norm.split('/').filter(Boolean);
  if (parts.length <= 1) return 'root';
  if ((parts[0] === 'src' || parts[0] === 'app' || parts[0] === 'lib') && parts.length >= 3) {
    return `${parts[0]}/${parts[1]}`;
  }
  return parts.slice(0, Math.min(2, parts.length - 1)).join('/');
}

/**
 * Fast, deterministic pairwise separation pass so no two nodes overlap.
 * Caps iterations for very large graphs so initial layout stays instantaneous.
 */
function resolveNodeOverlaps(
  tx: Float32Array,
  ty: Float32Array,
  nodes: GraphNode[],
  minGap: number,
  maxPasses: number
): void {
  const n = nodes.length;
  if (n <= 1 || n > 600) return;
  for (let pass = 0; pass < maxPasses; pass++) {
    let moved = false;
    for (let i = 0; i < n; i++) {
      const ri = nodes[i].radius;
      const fixI = Boolean(nodes[i].isEntry);
      for (let j = i + 1; j < n; j++) {
        const dx = tx[j] - tx[i];
        const dy = ty[j] - ty[i];
        const needed = ri + nodes[j].radius + minGap;
        if (Math.abs(dx) >= needed || Math.abs(dy) >= needed) continue;
        const dist = Math.hypot(dx, dy);
        if (dist >= needed) continue;
        const safeDist = Math.max(0.01, dist);
        const push = (needed - dist) * 0.52;
        const nx = dist < 0.01 ? Math.cos((i + j) * 2.39996) : dx / safeDist;
        const ny = dist < 0.01 ? Math.sin((i + j) * 2.39996) : dy / safeDist;
        const fixJ = Boolean(nodes[j].isEntry);
        if (!fixI && !fixJ) {
          tx[i] -= nx * push;
          ty[i] -= ny * push;
          tx[j] += nx * push;
          ty[j] += ny * push;
        } else if (fixI && !fixJ) {
          tx[j] += nx * push * 2;
          ty[j] += ny * push * 2;
        } else if (!fixI && fixJ) {
          tx[i] -= nx * push * 2;
          ty[i] -= ny * push * 2;
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
}

/**
 * True Concentric Orbit / Radial Architecture Layout:
 *  - Entry file sits dead center at `(0, 0)`.
 *  - Real BFS depth rings radiate outward: Ring 1 = direct dependencies,
 *    Ring 2 = secondary dependencies, Ring 3+ = deeper leaves & utilities.
 *  - Inside each ring, nodes are grouped by module folder and ordered by circular
 *    barycenter angle of their inner-ring neighbors so edges flow cleanly outward
 *    without hairball crossings.
 *  - Standalone / orphan files sit quietly on the outermost ring.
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

  const entryIdx =
    entryIdxInput !== undefined && entryIdxInput >= 0 && entryIdxInput < count
      ? entryIdxInput
      : detectEntryNodeIdx(g);

  tx[entryIdx] = 0;
  ty[entryIdx] = 0;
  if (count === 1) return { tx, ty, radialRings, layerBands };

  const { outAdj } = buildDirectedDepAdj(g);
  const undirected = buildUndirectedAdj(g);

  // BFS from entry node: follow directed dependency edges first, then undirected bridges
  const MAX_CORE_RINGS = 4;
  const depth = new Int32Array(count).fill(-1);
  depth[entryIdx] = 0;
  const queue: number[] = [entryIdx];
  let head = 0;
  while (head < queue.length) {
    const u = queue[head++];
    const nextD = depth[u] + 1;
    const outs = outAdj[u];
    for (let i = 0; i < outs.length; i++) {
      const v = outs[i];
      if (depth[v] === -1) {
        depth[v] = nextD;
        queue.push(v);
      }
    }
  }
  // Reach any remaining connected nodes (e.g., files importing entry or separate components)
  head = 0;
  while (head < queue.length) {
    const u = queue[head++];
    const nextD = depth[u] + 1;
    const nbrs = undirected[u];
    for (let i = 0; i < nbrs.length; i++) {
      const v = nbrs[i];
      if (depth[v] === -1) {
        depth[v] = nextD;
        queue.push(v);
      }
    }
  }

  const rings: number[][] = Array.from({ length: MAX_CORE_RINGS }, () => []);
  const orphans: number[] = [];
  for (let i = 0; i < count; i++) {
    if (i === entryIdx) continue;
    const d = depth[i];
    if (d === -1 && g.nodes[i].degree === 0) {
      orphans.push(i);
    } else if (d === -1) {
      // Disconnected small island — place on outer connected ring
      rings[Math.min(MAX_CORE_RINGS - 1, 2)].push(i);
    } else {
      const rIdx = Math.max(0, Math.min(MAX_CORE_RINGS - 1, d - 1));
      rings[rIdx].push(i);
    }
  }

  // Collapse empty core rings while preserving order
  const activeRings: Array<{ label: string; items: number[] }> = [];
  const ringNames = ['Direct', 'Core', 'Modules', 'Leaves'];
  for (let r = 0; r < rings.length; r++) {
    if (rings[r].length > 0) {
      activeRings.push({ label: ringNames[r] ?? `Ring ${r + 1}`, items: rings[r] });
    }
  }

  const angleOf = new Float32Array(count);
  angleOf[entryIdx] = -Math.PI / 2;
  const placed = new Uint8Array(count);
  placed[entryIdx] = 1;

  // Compact adaptive ring radii — guarantees every node stays crisp and total radius < 920
  const totalNonEmpty = activeRings.length + (orphans.length > 0 ? 1 : 0);
  const maxAllowedR = 880;
  let currentR = 0;
  const radii: number[] = [];

  for (let k = 0; k < activeRings.length; k++) {
    const items = activeRings[k].items;
    const minStep = activeRings.length === 1 ? 150 : 128;
    // Circumference needed to space nodes smoothly without touching
    const minCircumR = (items.length * 46) / (Math.PI * 2);
    const maxStepR =
      totalNonEmpty > 0
        ? Math.max(currentR + 96, (maxAllowedR * (k + 1)) / totalNonEmpty)
        : currentR + minStep;
    const rawR = Math.max(currentR + (k === 0 ? 142 : minStep), minCircumR);
    currentR = Math.min(maxStepR, Math.min(760, rawR));
    radii.push(currentR);
  }

  // Order nodes around each ring by folder grouping + circular barycenter of already-placed neighbors
  for (let k = 0; k < activeRings.length; k++) {
    const items = activeRings[k].items;
    const ringR = radii[k];

    // Group by module key first to keep siblings together
    const moduleOrder = new Map<string, number>();
    const scored = items.map((idx) => {
      const nbrs = undirected[idx];
      let sumSin = 0;
      let sumCos = 0;
      let hits = 0;
      for (let m = 0; m < nbrs.length; m++) {
        const v = nbrs[m];
        if (!placed[v] || v === entryIdx) continue;
        sumSin += Math.sin(angleOf[v]);
        sumCos += Math.cos(angleOf[v]);
        hits++;
      }
      const modKey = getModuleKey(g.nodes[idx].path);
      if (!moduleOrder.has(modKey)) moduleOrder.set(modKey, moduleOrder.size);
      const ang = hits > 0 ? Math.atan2(sumSin / hits, sumCos / hits) : null;
      return { idx, ang, modKey };
    });

    scored.sort((a, b) => {
      if (a.ang !== null && b.ang !== null) {
        if (Math.abs(a.ang - b.ang) > 0.08) return a.ang - b.ang;
      } else if (a.ang !== null) {
        return -1;
      } else if (b.ang !== null) {
        return 1;
      }
      const cmp = a.modKey.localeCompare(b.modKey);
      if (cmp !== 0) return cmp;
      return g.nodes[b.idx].degree - g.nodes[a.idx].degree;
    });

    // If a ring has more nodes than comfortably fit on one circle, split into subtle staggered twin sub-rings
    const maxPerSubRing = Math.max(12, Math.floor((Math.PI * 2 * ringR) / 52));
    const useTwin = scored.length > maxPerSubRing && k > 0;
    const n = scored.length;
    for (let i = 0; i < n; i++) {
      const idx = scored[i].idx;
      const theta = (i / Math.max(1, n)) * Math.PI * 2 - Math.PI / 2;
      const subOffset = useTwin ? (i % 2 === 0 ? -24 : 24) : 0;
      const r = Math.max(90, ringR + subOffset);
      tx[idx] = Math.cos(theta) * r;
      ty[idx] = Math.sin(theta) * r;
      angleOf[idx] = theta;
      placed[idx] = 1;
    }

    radialRings.push({
      radius: ringR,
      label: activeRings[k].label,
      count: n,
    });
  }

  // Place standalone / orphan files on a calm outermost ring sorted by parent folder
  if (orphans.length > 0) {
    orphans.sort((a, b) => {
      const pa = g.nodes[a].parentId ?? '';
      const pb = g.nodes[b].parentId ?? '';
      if (pa !== pb) return pa.localeCompare(pb);
      return g.nodes[a].label.localeCompare(g.nodes[b].label);
    });
    const orphanBaseR = Math.min(890, Math.max(currentR + 128, 260));
    const n = orphans.length;
    const capSingle = Math.max(16, Math.floor((Math.PI * 2 * orphanBaseR) / 48));
    const splitOrphans = n > capSingle;
    for (let i = 0; i < n; i++) {
      const idx = orphans[i];
      const theta = (i / n) * Math.PI * 2 - Math.PI / 2;
      const r = splitOrphans ? orphanBaseR + (i % 2 === 0 ? -22 : 22) : orphanBaseR;
      tx[idx] = Math.cos(theta) * r;
      ty[idx] = Math.sin(theta) * r;
    }
    radialRings.push({
      radius: orphanBaseR,
      label: 'Standalone',
      count: n,
    });
  }

  // Guarantee a minimum of 2 subtle rings if only entry + 1 ring exist? No, real rings only.
  return { tx, ty, radialRings, layerBands };
}

/**
 * Sugiyama-lite Topological Layered Flow Layout:
 * Assigns real BFS depth from the main entry point, runs 6-pass barycenter crossing
 * minimization across adjacent tiers, keeps rows crisp & centered (no awkward stagger),
 * and isolates standalone files in a quiet bottom band.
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

  const entryIdx =
    entryIdxInput !== undefined && entryIdxInput >= 0 && entryIdxInput < count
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

  for (let i = 0; i < count; i++) {
    if (g.nodes[i].kind === 'folder' || layerOf[i] !== -1 || g.nodes[i].degree === 0) continue;
    layerOf[i] = 2;
  }

  const tierColors: Array<[number, number, number]> = [
    [0.22, 0.74, 0.97],
    [0.38, 0.66, 0.96],
    [0.51, 0.55, 0.97],
    [0.64, 0.54, 0.96],
    [0.20, 0.82, 0.74],
    [0.20, 0.83, 0.60],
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
        ? `Entry · ${g.nodes[depBuckets[l][0]].label}`
        : l === 0
          ? 'Entry Points'
          : l === lastDep && activeDepIndices.length >= 2
            ? 'Core & Leaves'
            : `Layer ${l}`;
    tiers.push({ label, rgb: tierColors[l % tierColors.length], items: depBuckets[l] });
  }
  if (orphanItems.length > 0) {
    tiers.push({ label: 'Standalone Files', rgb: [0.54, 0.62, 0.74], items: orphanItems });
  }

  for (const tier of tiers) {
    tier.items.sort((a, b) => {
      const pa = g.nodes[a].parentId ?? '';
      const pb = g.nodes[b].parentId ?? '';
      if (pa !== pb) return pa.localeCompare(pb);
      return g.nodes[b].degree - g.nodes[a].degree;
    });
  }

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

  for (let pass = 0; pass < 6; pass++) {
    for (let t = 1; t < tiers.length; t++) sortByBarycenter(t, inAdj);
    for (let t = tiers.length - 2; t >= 0; t--) sortByBarycenter(t, outAdj);
  }

  const colGap = 128;
  const subRowGap = 86;
  const padX = 72;
  const padTop = 58;
  const padBottom = 42;
  const bandGap = 44;

  const maxTierLen = Math.max(1, ...tiers.map((t) => t.items.length));
  const maxCols = Math.max(6, Math.min(14, Math.ceil(Math.sqrt(maxTierLen * 2.4))));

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
  const halfBandW = Math.max(260, maxRowWidth * 0.5 + padX);

  let yCursor = -totalHeight * 0.5;
  for (const tier of layouts) {
    const bandTop = yCursor;
    const firstRowY = bandTop + padTop;
    for (let r = 0; r < tier.rows; r++) {
      const start = r * maxCols;
      const end = Math.min(tier.items.length, start + maxCols);
      const rowLen = end - start;
      const rowStartX = -((rowLen - 1) * colGap) * 0.5;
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

/**
 * Deterministic Pre-Settled Module Cluster Layout (used for `'force'` / "Clusters" mode):
 *  - Groups connected nodes into real folder/module islands positioned around the hub
 *    according to inter-island edge affinity so related modules sit adjacent.
 *  - Places internal nodes using Golden-Angle phyllotaxis ordered by connectivity (hubs near
 *    island center) and runs a short deterministic relaxation + overlap separation pass so
 *    every node lands in crisp, rock-solid static equilibrium (`energy = 0`).
 *  - Standalone / orphan nodes rest on a clean quiet shelf below the clusters.
 */
export function computeClusterForceLayout(
  g: ActiveGraph,
  entryIdxInput?: number
): StructuredLayoutResult {
  const count = g.nodes.length;
  const tx = new Float32Array(count);
  const ty = new Float32Array(count);
  const radialRings: RadialRingGuide[] = [];
  const layerBands: LayerBandGuide[] = [];
  if (count === 0) return { tx, ty, radialRings, layerBands };

  const entryIdx =
    entryIdxInput !== undefined && entryIdxInput >= 0 && entryIdxInput < count
      ? entryIdxInput
      : detectEntryNodeIdx(g);

  if (count === 1) return { tx, ty, radialRings, layerBands };

  const connected: number[] = [];
  const orphans: number[] = [];
  for (let i = 0; i < count; i++) {
    if (i === entryIdx || g.nodes[i].degree > 0) connected.push(i);
    else orphans.push(i);
  }

  // Group connected nodes by module folder key
  const groups = new Map<string, number[]>();
  const keyOf = new Array<string>(count).fill('root');
  for (const idx of connected) {
    const key = getModuleKey(g.nodes[idx].path);
    keyOf[idx] = key;
    let list = groups.get(key);
    if (!list) {
      list = [];
      groups.set(key, list);
    }
    list.push(idx);
  }

  const groupKeys = Array.from(groups.keys()).sort((a, b) => {
    const la = groups.get(a)!.length;
    const lb = groups.get(b)!.length;
    if (lb !== la) return lb - la;
    return a.localeCompare(b);
  });

  // Sort nodes inside each island by degree (entry / hubs at the island center)
  for (const key of groupKeys) {
    const list = groups.get(key)!;
    list.sort((a, b) => {
      if (a === entryIdx) return -1;
      if (b === entryIdx) return 1;
      return g.nodes[b].degree - g.nodes[a].degree;
    });
  }

  // Order islands around the circle so strongly-coupled islands sit adjacent
  const entryKey = keyOf[entryIdx];
  const orderedKeys: string[] = [];
  if (groups.has(entryKey)) orderedKeys.push(entryKey);
  const remaining = groupKeys.filter((k) => k !== entryKey);

  const interCount = (a: string, b: string): number => {
    let total = 0;
    for (let i = 0; i < g.edges.length; i++) {
      const e = g.edges[i];
      if (e.kind === 'structure') continue;
      const ka = keyOf[e.fromIdx];
      const kb = keyOf[e.toIdx];
      if ((ka === a && kb === b) || (ka === b && kb === a)) total++;
    }
    return total;
  };

  while (remaining.length > 0) {
    const anchor = orderedKeys[orderedKeys.length - 1] ?? remaining[0];
    let bestIdx = 0;
    let bestAffinity = -1;
    for (let i = 0; i < remaining.length; i++) {
      const aff = interCount(anchor, remaining[i]);
      if (aff > bestAffinity) {
        bestAffinity = aff;
        bestIdx = i;
      }
    }
    orderedKeys.push(remaining.splice(bestIdx, 1)[0]);
  }

  const islandRadius = new Map<string, number>();
  for (const key of orderedKeys) {
    const n = groups.get(key)!.length;
    islandRadius.set(key, Math.max(58, Math.sqrt(n) * 34 + 26));
  }

  // Place entry island at center (0, 0); arrange remaining islands in a balanced non-overlapping ring
  const islandCenters = new Map<string, { x: number; y: number }>();
  if (orderedKeys.length > 0) {
    const centerKey = orderedKeys[0];
    islandCenters.set(centerKey, { x: 0, y: 0 });
    const outer = orderedKeys.slice(1);
    if (outer.length > 0) {
      const totalOuterArc = outer.reduce((s, k) => s + islandRadius.get(k)! * 2 + 64, 0);
      const centerR = islandRadius.get(centerKey)!;
      const maxOuterR = Math.max(...outer.map((k) => islandRadius.get(k)!));
      const ringR = Math.max(centerR + maxOuterR + 82, totalOuterArc / (Math.PI * 2));
      let angleCursor = -Math.PI / 2;
      for (const k of outer) {
        const span = ((islandRadius.get(k)! * 2 + 64) / Math.max(1, totalOuterArc)) * Math.PI * 2;
        const midAngle = angleCursor + span * 0.5;
        islandCenters.set(k, { x: Math.cos(midAngle) * ringR, y: Math.sin(midAngle) * ringR });
        angleCursor += span;
      }
    }
  }

  const GOLDEN_ANGLE = 2.399963229728653;
  for (const key of orderedKeys) {
    const center = islandCenters.get(key)!;
    const list = groups.get(key)!;
    const rMax = islandRadius.get(key)! - 18;
    for (let k = 0; k < list.length; k++) {
      const idx = list[k];
      if (k === 0 && list.length === 1) {
        tx[idx] = center.x;
        ty[idx] = center.y;
        continue;
      }
      if (idx === entryIdx) {
        tx[idx] = 0;
        ty[idx] = 0;
        continue;
      }
      const frac = list.length <= 2 ? 0.65 : (k + 0.35) / list.length;
      const r = Math.sqrt(frac) * rMax;
      const theta = k * GOLDEN_ANGLE;
      tx[idx] = center.x + Math.cos(theta) * r;
      ty[idx] = center.y + Math.sin(theta) * r;
    }
  }

  // Deterministic edge-spring polish within/between islands while preserving clean cluster separation
  const vx = new Float32Array(count);
  const vy = new Float32Array(count);
  const isOrphan = new Uint8Array(count);
  for (const idx of orphans) isOrphan[idx] = 1;

  if (connected.length <= 450) {
    const steps = 28;
    for (let s = 0; s < steps; s++) {
      const damp = 1 - s / steps;
      // Gentle cohesion toward module island center
      for (let i = 0; i < connected.length; i++) {
        const idx = connected[i];
        if (idx === entryIdx) continue;
        const c = islandCenters.get(keyOf[idx])!;
        vx[idx] += (c.x - tx[idx]) * 0.045;
        vy[idx] += (c.y - ty[idx]) * 0.045;
      }
      // Dependency spring pull
      for (let ei = 0; ei < g.edges.length; ei++) {
        const e = g.edges[ei];
        if (e.kind === 'structure') continue;
        const dx = tx[e.toIdx] - tx[e.fromIdx];
        const dy = ty[e.toIdx] - ty[e.fromIdx];
        const d = Math.max(1, Math.hypot(dx, dy));
        const sameMod = keyOf[e.fromIdx] === keyOf[e.toIdx];
        const ideal = sameMod ? 78 : 165;
        const k = sameMod ? 0.032 : 0.008;
        const f = (d - ideal) * k;
        const fx = (dx / d) * f;
        const fy = (dy / d) * f;
        if (e.fromIdx !== entryIdx) {
          vx[e.fromIdx] += fx;
          vy[e.fromIdx] += fy;
        }
        if (e.toIdx !== entryIdx) {
          vx[e.toIdx] -= fx;
          vy[e.toIdx] -= fy;
        }
      }
      for (let i = 0; i < connected.length; i++) {
        const idx = connected[i];
        if (idx === entryIdx || isOrphan[idx]) continue;
        vx[idx] *= 0.56;
        vy[idx] *= 0.56;
        tx[idx] += Math.max(-14, Math.min(14, vx[idx] * damp));
        ty[idx] += Math.max(-14, Math.min(14, vy[idx] * damp));
      }
    }
  }

  // Place standalone / orphan files on a neat quiet horizontal shelf beneath the clusters
  if (orphans.length > 0) {
    let maxY = 120;
    for (const idx of connected) {
      if (ty[idx] > maxY) maxY = ty[idx];
    }
    orphans.sort((a, b) => {
      const pa = g.nodes[a].parentId ?? '';
      const pb = g.nodes[b].parentId ?? '';
      if (pa !== pb) return pa.localeCompare(pb);
      return g.nodes[a].label.localeCompare(g.nodes[b].label);
    });
    const cols = Math.max(6, Math.min(16, Math.ceil(Math.sqrt(orphans.length * 3.2))));
    const gapX = 96;
    const gapY = 64;
    const shelfTop = maxY + 120;
    for (let k = 0; k < orphans.length; k++) {
      const r = Math.floor(k / cols);
      const c = k % cols;
      const rowLen = Math.min(cols, orphans.length - r * cols);
      const startX = -((rowLen - 1) * gapX) * 0.5;
      tx[orphans[k]] = startX + c * gapX;
      ty[orphans[k]] = shelfTop + r * gapY;
    }
  }

  resolveNodeOverlaps(tx, ty, g.nodes, 28, 12);

  return { tx, ty, radialRings, layerBands };
}

/** Unified dispatcher for all 3 deterministic, zero-jitter layouts. */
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
  return computeClusterForceLayout(g, entryIdx);
}
