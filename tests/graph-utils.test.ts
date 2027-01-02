/**
 * @file tests/graph-utils.test.ts
 * @description Unit tests for `src/features/graph/utils` (zero-GC color cache & smart camera framing).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearGraphColorCache,
  computeSmartCameraFit,
  getCachedRgb,
} from '../src/features/graph/utils';
import type { GraphNode } from '../src/features/graph/graphTopologyTypes';

test('getCachedRgb caches and formats normalized 0..1 RGB values deterministically', () => {
  clearGraphColorCache();
  assert.equal(getCachedRgb(1, 0, 0), 'rgb(255,0,0)');
  assert.equal(getCachedRgb(0.5, 0.5, 0.5), 'rgb(128,128,128)');
  assert.equal(getCachedRgb(-0.2, 1.5, 0), 'rgb(0,255,0)');
  // Cache hit returns identical string
  assert.equal(getCachedRgb(1, 0, 0), 'rgb(255,0,0)');
});

test('computeSmartCameraFit frames the connected architectural core instead of zooming out for orphans', () => {
  const nodes: GraphNode[] = [];
  const xs = new Float32Array(25);
  const ys = new Float32Array(25);

  // 5 connected core nodes inside [-200, 200]
  for (let i = 0; i < 5; i++) {
    xs[i] = (i - 2) * 80;
    ys[i] = (i - 2) * 60;
    nodes.push({
      id: `core_${i}`,
      label: `core_${i}.ts`,
      path: `src/core_${i}.ts`,
      kind: 'file',
      language: 'typescript',
      color: '#7AA2F7',
      rgb: [0.48, 0.64, 0.97],
      degree: 3,
      inDegree: 1,
      outDegree: 2,
      radius: 10,
      isEntry: i === 0,
    });
  }

  // 20 far-away standalone orphan nodes at radius ~2500
  for (let i = 5; i < 25; i++) {
    const ang = ((i - 5) / 20) * Math.PI * 2;
    xs[i] = Math.cos(ang) * 2500;
    ys[i] = Math.sin(ang) * 2500;
    nodes.push({
      id: `orphan_${i}`,
      label: `orphan_${i}.ts`,
      path: `tests/orphan_${i}.ts`,
      kind: 'file',
      language: 'typescript',
      color: '#64748B',
      rgb: [0.39, 0.45, 0.55],
      degree: 0,
      inDegree: 0,
      outDegree: 0,
      radius: 8,
    });
  }

  const coreFit = computeSmartCameraFit({
    xs,
    ys,
    nodes,
    viewportW: 1200,
    viewportH: 800,
    extraPad: 84,
    minScale: 0.02,
    preferConnectedCore: true,
  });

  const fullFit = computeSmartCameraFit({
    xs,
    ys,
    nodes,
    viewportW: 1200,
    viewportH: 800,
    extraPad: 84,
    minScale: 0.02,
    preferConnectedCore: false,
  });

  // Smart core fit zooms in dramatically closer than full orphan-bound fit
  assert.ok(coreFit.scale > fullFit.scale * 3, `expected coreFit.scale (${coreFit.scale}) >> fullFit.scale (${fullFit.scale})`);
  // World bounds still cover every single node (for minimap)
  assert.ok(coreFit.worldBounds.maxX > 2400);
  assert.ok(coreFit.worldBounds.minX < -2400);
});

test('stepGraphPhysics never shakes or moves nodes at rest when hovering or selecting', async () => {
  const { buildActiveGraph, buildGraphTopology } = await import('../src/features/graph/graphTopology');
  const { createInitialGraphSimState } = await import('../src/features/graph/graphRenderTypes');
  const { stepGraphPhysics } = await import('../src/features/graph/graphRenderSimulation');
  const { BarnesHutEngine, SpatialHashGrid } = await import('../src/utils/graphSpatial');
  type WorkspaceNode = import('../src/types').WorkspaceNode;
  type FileWithPath = import('../src/types').FileWithPath;

  const now = '2026-01-01T00:00:00.000Z';
  const nodes: WorkspaceNode[] = [
    { id: 'd_src', name: 'src', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },
    { id: 'a', name: 'a.ts', kind: 'file', language: 'typescript', parentId: 'd_src', content: "import { b } from './b';\nexport const a = b;", createdAt: now, updatedAt: now },
    { id: 'b', name: 'b.ts', kind: 'file', language: 'typescript', parentId: 'd_src', content: 'export const b = 1;', createdAt: now, updatedAt: now },
  ];
  const files: FileWithPath[] = [
    { ...nodes[1], kind: 'file', language: 'typescript', path: 'src/a.ts', content: nodes[1].content! },
    { ...nodes[2], kind: 'file', language: 'typescript', path: 'src/b.ts', content: nodes[2].content! },
  ];
  const active = buildActiveGraph(buildGraphTopology(nodes, files, nodes, '#7AA2F7'), new Set(['structure']));
  const sim = createInitialGraphSimState();
  sim.px = new Float32Array([0, 120]);
  sim.py = new Float32Array([0, 40]);
  sim.tx = new Float32Array([0, 120]);
  sim.ty = new Float32Array([0, 40]);
  sim.vx = new Float32Array(2);
  sim.vy = new Float32Array(2);
  sim.energy = 0;
  sim.hoveredIdx = 0;
  sim.selectedIdx = 1;

  const moved = stepGraphPhysics(sim, active, 'force', new Set(), new BarnesHutEngine(), new SpatialHashGrid(84));
  assert.equal(moved, false);
  assert.equal(sim.px[0], 0);
  assert.equal(sim.py[0], 0);
  assert.equal(sim.px[1], 120);
  assert.equal(sim.py[1], 40);
});

test('packEdgeAndFlowBuffers distinguishes outgoing (sky) vs incoming (amber) edges and pulses on focus', async () => {
  const { buildActiveGraph, buildGraphTopology } = await import('../src/features/graph/graphTopology');
  const { createInitialGraphSimState } = await import('../src/features/graph/graphRenderTypes');
  const { packEdgeAndFlowBuffers } = await import('../src/features/graph/graphRenderSimulation');
  type WorkspaceNode = import('../src/types').WorkspaceNode;
  type FileWithPath = import('../src/types').FileWithPath;

  const now = '2026-01-01T00:00:00.000Z';
  const nodes: WorkspaceNode[] = [
    { id: 'd_src', name: 'src', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },
    { id: 'caller', name: 'caller.ts', kind: 'file', language: 'typescript', parentId: 'd_src', content: "import { mid } from './mid';\nexport const x = mid;", createdAt: now, updatedAt: now },
    { id: 'mid', name: 'mid.ts', kind: 'file', language: 'typescript', parentId: 'd_src', content: "import { leaf } from './leaf';\nexport const mid = leaf;", createdAt: now, updatedAt: now },
    { id: 'leaf', name: 'leaf.ts', kind: 'file', language: 'typescript', parentId: 'd_src', content: 'export const leaf = 1;', createdAt: now, updatedAt: now },
  ];
  const files: FileWithPath[] = [
    { ...nodes[1], kind: 'file', language: 'typescript', path: 'src/caller.ts', content: nodes[1].content! },
    { ...nodes[2], kind: 'file', language: 'typescript', path: 'src/mid.ts', content: nodes[2].content! },
    { ...nodes[3], kind: 'file', language: 'typescript', path: 'src/leaf.ts', content: nodes[3].content! },
  ];
  const active = buildActiveGraph(buildGraphTopology(nodes, files, nodes, '#7AA2F7'), new Set(['structure']));
  const midIdx = active.idxMap.get('mid')!;
  const sim = createInitialGraphSimState();
  sim.px = new Float32Array(active.nodes.length);
  sim.py = new Float32Array(active.nodes.length);

  const packed = packEdgeAndFlowBuffers({
    g: active,
    sim,
    layoutMode: 'radial',
    canBatchGpu: false,
    edgePosScratch: new Float32Array(32),
    edgeColScratch: new Float32Array(64),
    focusIdx: midIdx,
    hopDepth: 1,
    directNeighbors: active.neighborSets[midIdx],
    focusNeighbors: active.neighborSets[midIdx],
    hasPathHighlight: false,
    pathEdges: undefined,
    blastOn: false,
    blastEdges: undefined,
    nodeFilter: 'all',
    cycleEdges: undefined,
    hotspots: undefined,
    flowOn: false,
    maxPulses: 80,
  });

  const outEdge = packed.accentEdges.find((ae) => active.edges[ae.idx].from === 'mid');
  const inEdge = packed.accentEdges.find((ae) => active.edges[ae.idx].to === 'mid');
  assert.ok(outEdge && inEdge);
  assert.ok(outEdge.b > outEdge.r, 'outgoing edge should be cool sky/cyan');
  assert.ok(inEdge.r > inEdge.b, 'incoming edge should be warm amber');
  assert.equal(packed.flowEdgeCache.length, 2, 'focused node edges should pulse even with global flow off');
});

test('computeClusterForceLayout is deterministic and resolves @/ aliases and ESM .js imports cleanly', async () => {
  const { buildActiveGraph, buildGraphTopology, computeClusterForceLayout } = await import('../src/features/graph/graphTopology');
  type WorkspaceNode = import('../src/types').WorkspaceNode;
  type FileWithPath = import('../src/types').FileWithPath;

  const now = '2026-01-01T00:00:00.000Z';
  const nodes: WorkspaceNode[] = [
    { id: 'd_src', name: 'src', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },
    { id: 'd_utils', name: 'utils', kind: 'folder', parentId: 'd_src', createdAt: now, updatedAt: now },
    { id: 'f_app', name: 'App.tsx', kind: 'file', language: 'typescript', parentId: 'd_src', content: "import { helper } from '@/utils/helper.js';\nexport const App = () => helper();", createdAt: now, updatedAt: now },
    { id: 'f_helper', name: 'helper.ts', kind: 'file', language: 'typescript', parentId: 'd_utils', content: 'export const helper = () => 1;', createdAt: now, updatedAt: now },
    { id: 'f_orphan', name: 'readme.md', kind: 'file', language: 'markdown', parentId: null, content: '# Hi', createdAt: now, updatedAt: now },
  ];
  const files: FileWithPath[] = [
    { ...nodes[2], kind: 'file', language: 'typescript', path: 'src/App.tsx', content: nodes[2].content! },
    { ...nodes[3], kind: 'file', language: 'typescript', path: 'src/utils/helper.ts', content: nodes[3].content! },
    { ...nodes[4], kind: 'file', language: 'markdown', path: 'readme.md', content: nodes[4].content! },
  ];
  const active = buildActiveGraph(buildGraphTopology(nodes, files, nodes, '#7AA2F7'), new Set(['structure']));
  assert.ok(active.edges.some((e) => e.from === 'f_app' && e.to === 'f_helper' && e.kind === 'import'), '@/ + .js import should resolve to src/utils/helper.ts');

  const run1 = computeClusterForceLayout(active);
  const run2 = computeClusterForceLayout(active);
  assert.deepEqual(Array.from(run1.tx), Array.from(run2.tx), 'cluster layout must be deterministic');
  assert.deepEqual(Array.from(run1.ty), Array.from(run2.ty), 'cluster layout must be deterministic');

  const appIdx = active.idxMap.get('f_app')!;
  const orphanIdx = active.idxMap.get('f_orphan')!;
  assert.ok(run1.ty[orphanIdx] > run1.ty[appIdx], 'orphan file should sit neatly on the bottom shelf');
});
