import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildActiveGraph,
  buildGraphTopology,
  computeStructuredTargets,
  detectEntryNodeIdx,
  EDGE_COLORS,
  hexToRgb01,
} from '../src/features/graph/graphTopology';
import {
  buildFolderColorMap as buildFolderColors,
  computeBlastRadius,
  computeDependencyMetrics,
  detectCycleMembers,
  extractCodePeek,
  findShortestPath,
  resolveNodeColor,
} from '../src/features/graph/graphAnalysis';
import { SpatialHashGrid } from '../src/utils/graphSpatial';
import {
  countExcludedNodes,
  filterVisibleFiles,
  filterVisibleNodes,
  filterWorkspaceUserFiles,
  filterWorkspaceUserNodes,
  isPathExcluded,
} from '../src/utils/excludeFilter';
import { buildNodePathMap } from '../src/utils/workspace';
import {
  extractGitignorePatterns,
  parseGitignoreContent,
  resolveEffectiveExcludePatterns,
} from '../src/utils/gitignoreParser';
import {
  clearAllFileOriginViews,
  clearFileOriginView,
  consumeFileOriginView,
  getViewTabKind,
  isAppModeMatchingViewTab,
  isViewTab,
  makeViewTab,
  recordFileOriginView,
  resolveNextTabAfterClose,
} from '../src/utils/viewTabs';
import {
  buildGraphTopologyAsync,
  scanWorkspaceDiagnosticsAsync,
} from '../src/workers/workspaceIndexClient';
import { FileWithPath, WorkspaceNode } from '../src/types';

function makeSyntheticWorkspace(fileCount: number): { nodes: WorkspaceNode[]; files: FileWithPath[] } {
  const now = new Date().toISOString();
  const folderIds = ['dir_core', 'dir_ui', 'dir_utils', 'dir_data'];
  const nodes: WorkspaceNode[] = folderIds.map((id, idx) => ({
    id,
    name: ['core', 'ui', 'utils', 'data'][idx],
    kind: 'folder',
    parentId: null,
    createdAt: now,
    updatedAt: now,
  }));
  const files: FileWithPath[] = [];
  for (let i = 0; i < fileCount; i++) {
    const parentId = folderIds[i % folderIds.length];
    const folderName = ['core', 'ui', 'utils', 'data'][i % folderIds.length];
    const name = `mod_${i}.ts`;
    const id = `file_${i}`;
    const content =
      i > 0 && i % 2 === 0
        ? `import { fn_${i - 1} } from './mod_${i - 1}';\nexport const fn_${i} = () => fn_${i - 1};\n`
        : `export const fn_${i} = ${i};\n`;
    nodes.push({
      id,
      name,
      kind: 'file',
      language: 'typescript',
      parentId,
      content,
      createdAt: now,
      updatedAt: now,
    });
    files.push({
      id,
      name,
      kind: 'file',
      language: 'typescript',
      parentId,
      content,
      path: `${folderName}/${name}`,
      createdAt: now,
      updatedAt: now,
    });
  }
  return { nodes, files };
}

test('hexToRgb01 parses #RGB, #RRGGBB, #RRGGBBAA, rgb() and never falls back to red', () => {
  const rgb6 = hexToRgb01('#38BDF8');
  assert.ok(Math.abs(rgb6[0] - 0x38 / 255) < 0.01);
  assert.ok(Math.abs(rgb6[2] - 0xf8 / 255) < 0.01);

  const rgb8 = hexToRgb01('#7AA2F7FF');
  assert.ok(Math.abs(rgb8[0] - 0x7a / 255) < 0.01);
  assert.ok(Math.abs(rgb8[1] - 0xa2 / 255) < 0.01);
  assert.ok(Math.abs(rgb8[2] - 0xf7 / 255) < 0.01);

  const rgbFn = hexToRgb01('rgb(64, 128, 255)');
  assert.ok(Math.abs(rgbFn[0] - 64 / 255) < 0.01);

  const fallback = hexToRgb01('invalid-color');
  assert.ok(fallback[2] > fallback[0], 'fallback should be cool slate-blue, never red');

  const wiki = EDGE_COLORS.wikilink;
  assert.ok(!(wiki[0] > 0.85 && wiki[1] < 0.4), 'wikilink edge should not be aggressive red');
});

test('red accent highlight (#F43F5E) does not turn folders or cluster hulls red', () => {
  const { nodes, files } = makeSyntheticWorkspace(12);
  const topo = buildGraphTopology(nodes, files, nodes, '#F43F5E');
  const active = buildActiveGraph(topo, new Set());
  const folders = active.nodes.filter((n) => n.kind === 'folder');
  assert.ok(folders.length === 4);
  for (const f of folders) {
    assert.ok(!(f.rgb[0] > 0.72 && f.rgb[0] - f.rgb[1] > 0.32), 'folder should not be dominant red');
  }
  const uniqueClusterColors = new Set(active.clusters.map((c) => c.rgb.map((v) => v.toFixed(2)).join(',')));
  assert.ok(uniqueClusterColors.size >= 3, 'clusters should receive distinct hues');
});

test('radial and hierarchy layouts stay compact and emit accurate guide metadata for large repos', () => {
  const { nodes, files } = makeSyntheticWorkspace(140);
  const topo = buildGraphTopology(nodes, files, nodes, '#7AA2F7');
  const active = buildActiveGraph(topo, new Set());

  const radial = computeStructuredTargets('radial', active);
  assert.ok(radial.radialRings.length >= 2, 'radial layout should emit concentric ring guides');
  const maxRadialR = Math.max(...radial.radialRings.map((r) => r.radius));
  assert.ok(maxRadialR < 950, `radial radius should stay compact, got ${maxRadialR}`);

  const layers = computeStructuredTargets('hierarchy', active);
  assert.ok(layers.layerBands.length >= 2, 'hierarchy layout should emit swimlane bands');
  let minX = Infinity;
  let maxX = -Infinity;
  for (let i = 0; i < layers.tx.length; i++) {
    if (layers.tx[i] < minX) minX = layers.tx[i];
    if (layers.tx[i] > maxX) maxX = layers.tx[i];
  }
  assert.ok(maxX - minX < 2000, `wrapped hierarchy width should stay readable, got ${maxX - minX}`);
});

test('SpatialHashGrid.pickNearest accurately picks nodes at extreme zoom-out (0.03)', () => {
  const px = new Float32Array([0, 420]);
  const py = new Float32Array([0, 0]);
  const radii = new Float32Array([11, 11]);
  const grid = new SpatialHashGrid(84);
  grid.rebuild(px, py, 2);

  // At scale 0.03, 10px away in screen space is ~333 world units
  const hit = grid.pickNearest(120, 0, px, py, radii, 0.03);
  assert.equal(hit, 0);
});

function makeDependencyTestGraph() {
  const now = new Date().toISOString();
  const nodes: WorkspaceNode[] = [
    { id: 'd_src', name: 'src', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },
    { id: 'd_lib', name: 'lib', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },
    { id: 'f_a', name: 'a.ts', kind: 'file', language: 'typescript', parentId: 'd_src', content: "import { b } from './b';\nexport const a = 1;\n", createdAt: now, updatedAt: now },
    { id: 'f_b', name: 'b.ts', kind: 'file', language: 'typescript', parentId: 'd_src', content: "import { a } from './a';\nimport { c } from '../lib/c';\nexport const b = 2;\n", createdAt: now, updatedAt: now },
    { id: 'f_c', name: 'c.ts', kind: 'file', language: 'typescript', parentId: 'd_lib', content: 'export function c() { return 3; }\n', createdAt: now, updatedAt: now },
    { id: 'f_d', name: 'd.ts', kind: 'file', language: 'typescript', parentId: 'd_lib', content: "import { c } from './c';\nexport const d = () => c();\n", createdAt: now, updatedAt: now },
    { id: 'f_orphan', name: 'orphan.ts', kind: 'file', language: 'typescript', parentId: null, content: 'const standalone = true;\n', createdAt: now, updatedAt: now },
  ];
  const files: FileWithPath[] = [
    { ...nodes[2], path: 'src/a.ts', content: nodes[2].content! } as FileWithPath,
    { ...nodes[3], path: 'src/b.ts', content: nodes[3].content! } as FileWithPath,
    { ...nodes[4], path: 'lib/c.ts', content: nodes[4].content! } as FileWithPath,
    { ...nodes[5], path: 'lib/d.ts', content: nodes[5].content! } as FileWithPath,
    { ...nodes[6], path: 'orphan.ts', content: nodes[6].content! } as FileWithPath,
  ];
  const topo = buildGraphTopology(nodes, files, nodes, '#7AA2F7');
  return { topo, active: buildActiveGraph(topo, new Set()), files };
}

test('detectCycleMembers finds A<->B cycle and excludes acyclic nodes', () => {
  const { active } = makeDependencyTestGraph();
  const cycles = detectCycleMembers(active);
  assert.equal(cycles.cycleCount, 1);
  assert.ok(cycles.nodeIds.has('f_a'));
  assert.ok(cycles.nodeIds.has('f_b'));
  assert.ok(!cycles.nodeIds.has('f_c'));
  assert.ok(!cycles.nodeIds.has('f_orphan'));
});

test('findShortestPath finds directed dependency path and undirected fallback', () => {
  const { active } = makeDependencyTestGraph();
  const directed = findShortestPath(active, 'f_a', 'f_c');
  assert.ok(directed !== null);
  assert.equal(directed.directed, true);
  assert.deepEqual(directed.orderedNodeIds, ['f_a', 'f_b', 'f_c']);

  const undirected = findShortestPath(active, 'f_c', 'f_d');
  assert.ok(undirected !== null);
  assert.equal(undirected.directed, false);
  assert.deepEqual(undirected.orderedNodeIds, ['f_c', 'f_d']);
});

test('computeBlastRadius returns reverse transitive dependents', () => {
  const { active } = makeDependencyTestGraph();
  const blast = computeBlastRadius(active, 'f_c');
  assert.ok(blast.affectedNodeIds.has('f_c'));
  assert.ok(blast.affectedNodeIds.has('f_b'));
  assert.ok(blast.affectedNodeIds.has('f_a'));
  assert.ok(blast.affectedNodeIds.has('f_d'));
  assert.ok(!blast.affectedNodeIds.has('f_orphan'));
  assert.ok(blast.directDependentIds.has('f_b'));
  assert.ok(blast.directDependentIds.has('f_d'));
});

test('computeDependencyMetrics flags orphans and hotspots accurately', () => {
  const { active } = makeDependencyTestGraph();
  const metrics = computeDependencyMetrics(active);
  assert.ok(metrics.orphanIds.has('f_orphan'));
  assert.ok(!metrics.orphanIds.has('f_b'));
  assert.ok(metrics.hotspotIds.has('f_b'));
});

test('buildActiveGraph folds descendants and reroutes edges when folders are collapsed', () => {
  const { topo } = makeDependencyTestGraph();
  const collapsed = buildActiveGraph(topo, new Set(), new Set(['d_src']));
  const srcFolder = collapsed.nodes.find((n) => n.id === 'd_src');
  assert.ok(srcFolder);
  assert.equal(srcFolder.collapsedChildCount, 2);
  assert.ok(!collapsed.idxMap.has('f_a'));
  assert.ok(!collapsed.idxMap.has('f_b'));
  assert.ok(collapsed.edges.some((e) => e.from === 'd_src' && e.to === 'f_c' && e.kind === 'import'));
});

test('resolveNodeColor supports size, git, and folder modes; extractCodePeek returns exports', () => {
  const { active, files } = makeDependencyTestGraph();
  const folderMap = buildFolderColors(active);
  const nodeB = active.nodes.find((n) => n.id === 'f_b')!;
  assert.equal(resolveNodeColor(nodeB, 'git', { 'src/b.ts': 'M' }, folderMap).hex, '#FBBF24');
  assert.equal(resolveNodeColor(nodeB, 'size', undefined, folderMap).hex, '#34D399');
  assert.ok(resolveNodeColor(nodeB, 'folder', undefined, folderMap).hex.startsWith('#'));

  const peek = extractCodePeek(files.find((f) => f.id === 'f_c'));
  assert.deepEqual(peek, ['export function c() { return 3; }']);

  const binaryPeek = extractCodePeek({ ...files[0], content: 'data:image/png;base64,iVBORw0KGgo=' });
  assert.deepEqual(binaryPeek, ['[Binary / image asset]']);
});

test('excludeFilter handles ./, backslashes, **/ globs, and descendants inside wildcard folders', () => {
  const patterns = ['./dist', 'packages/*/generated', 'src\\secrets.ts', '**/__fixtures__/**', '*.lock'];
  assert.equal(isPathExcluded('dist/bundle.js', patterns), true);
  assert.equal(isPathExcluded('./dist/nested/app.js', patterns), true);
  assert.equal(isPathExcluded('packages/web/generated', patterns), true);
  assert.equal(isPathExcluded('packages/web/generated/schema.ts', patterns), true);
  assert.equal(isPathExcluded('packages/web/src/app.ts', patterns), false);
  assert.equal(isPathExcluded('src/secrets.ts', patterns), true);
  assert.equal(isPathExcluded('src/secrets.ts.bak', patterns), false);
  assert.equal(isPathExcluded('apps/api/tests/__fixtures__/seed.sql', patterns), true);
  assert.equal(isPathExcluded('yarn.lock', patterns), true);
});

test('excluded folders, wildcard descendants, and emptied folders never appear or form hulls in graph', () => {
  const now = new Date().toISOString();
  const nodes: WorkspaceNode[] = [
    { id: 'd_src', name: 'src', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },
    { id: 'd_pkg', name: 'packages', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },
    { id: 'd_web', name: 'web', kind: 'folder', parentId: 'd_pkg', createdAt: now, updatedAt: now },
    { id: 'd_gen', name: 'generated', kind: 'folder', parentId: 'd_web', createdAt: now, updatedAt: now },
    { id: 'd_secret_only', name: 'secrets', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },
    {
      id: 'f_app',
      name: 'app.ts',
      kind: 'file',
      language: 'typescript',
      parentId: 'd_src',
      content: "import { gen } from '../packages/web/generated/api';\nexport const run = () => gen();\n",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'f_gen',
      name: 'api.ts',
      kind: 'file',
      language: 'typescript',
      parentId: 'd_gen',
      content: 'export const gen = () => 1;\n',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'f_env',
      name: '.env.local',
      kind: 'file',
      language: 'text',
      parentId: 'd_secret_only',
      content: 'API_KEY=secret\n',
      createdAt: now,
      updatedAt: now,
    },
  ];
  const files: FileWithPath[] = [
    { ...nodes[5], path: 'src/app.ts', content: nodes[5].content! } as FileWithPath,
    { ...nodes[6], path: 'packages/web/generated/api.ts', content: nodes[6].content! } as FileWithPath,
    { ...nodes[7], path: 'secrets/.env.local', content: nodes[7].content! } as FileWithPath,
  ];

  const patterns = ['packages/*/generated', '.env*'];
  const pathMap = buildNodePathMap(nodes);
  const userNodes = filterWorkspaceUserNodes(nodes, pathMap);
  const visibleNodes = filterVisibleNodes(userNodes, patterns, pathMap);
  const visibleIds = new Set(visibleNodes.map((n) => n.id));
  const visibleFiles = filterVisibleFiles(filterWorkspaceUserFiles(files), patterns).filter((f) =>
    visibleIds.has(f.id)
  );

  // Prune folders without any visible file descendants (matching KnowledgeGraphView)
  const keepIds = new Set<string>();
  const nodeById = new Map(visibleNodes.map((n) => [n.id, n]));
  for (const f of visibleFiles) {
    keepIds.add(f.id);
    let pid = f.parentId ?? null;
    while (pid) {
      if (keepIds.has(pid)) break;
      const parent = nodeById.get(pid);
      if (!parent) break;
      keepIds.add(pid);
      pid = parent.parentId ?? null;
    }
  }
  const prunedNodes = visibleNodes.filter((n) => n.kind !== 'folder' || keepIds.has(n.id));
  const topo = buildGraphTopology(prunedNodes, visibleFiles, prunedNodes, '#7AA2F7', pathMap);
  const active = buildActiveGraph(topo, new Set());

  assert.ok(active.idxMap.has('f_app'));
  assert.ok(active.idxMap.has('d_src'));
  assert.ok(!active.idxMap.has('d_gen'), 'excluded wildcard folder must not appear');
  assert.ok(!active.idxMap.has('f_gen'), 'file inside excluded wildcard folder must not appear');
  assert.ok(!active.idxMap.has('f_env'), 'excluded file must not appear');
  assert.ok(!active.idxMap.has('d_secret_only'), 'folder with only excluded files must not linger or draw a hull');
  assert.ok(!active.idxMap.has('d_web'), 'parent folder emptied by exclusion must not linger');
  assert.ok(!active.clusters.some((c) => c.label === 'generated' || c.label === 'secrets'));

  const counts = countExcludedNodes(nodes, patterns, pathMap);
  assert.equal(counts.hiddenFolders, 1);
  assert.equal(counts.hiddenFiles, 2);
});

test('gitignoreParser imports root & nested .gitignore rules cleanly and respects toggle', () => {
  const parsed = parseGitignoreContent('# Comment\n\n/build/\n*.log\n!keep.log\ndist/\n', '');
  assert.deepEqual(parsed, ['build', '*.log', 'dist']);

  const nested = parseGitignoreContent('cache/\n*.tmp\n', 'packages/web');
  assert.deepEqual(nested, ['packages/web/**/cache', 'packages/web/**/*.tmp']);

  const now = new Date().toISOString();
  const files: FileWithPath[] = [
    {
      id: 'gi_root',
      name: '.gitignore',
      kind: 'file',
      language: 'text',
      parentId: null,
      path: '.gitignore',
      content: 'coverage/\n.env.local\n',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'gi_pkg',
      name: '.gitignore',
      kind: 'file',
      language: 'text',
      parentId: null,
      path: 'apps/web/.gitignore',
      content: 'generated/\n',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const extracted = extractGitignorePatterns(files);
  assert.deepEqual(extracted, ['coverage', '.env.local', 'apps/web/**/generated']);

  const mergedOn = resolveEffectiveExcludePatterns(['node_modules', 'coverage'], files, true);
  assert.deepEqual(mergedOn.effective, ['node_modules', 'coverage', '.env.local', 'apps/web/**/generated']);
  assert.deepEqual(mergedOn.gitignorePatterns, ['coverage', '.env.local', 'apps/web/**/generated']);

  const mergedOff = resolveEffectiveExcludePatterns(['node_modules'], files, false);
  assert.deepEqual(mergedOff.effective, ['node_modules']);
  assert.deepEqual(mergedOff.gitignorePatterns, []);
});

test('viewTabs helpers identify unified special view tabs and map appMode cleanly', () => {
  const graphTab = makeViewTab('graph');
  const statsTab = makeViewTab('stats');
  const schemaTab = makeViewTab('schema');
  const fileTab = { fileId: 'file_1', isDirty: false };

  assert.equal(isViewTab(graphTab), true);
  assert.equal(getViewTabKind(graphTab), 'graph');
  assert.equal(getViewTabKind(statsTab), 'stats');
  assert.equal(getViewTabKind(schemaTab), 'schema');
  assert.equal(isViewTab(fileTab), false);
  assert.equal(getViewTabKind(fileTab), null);

  assert.equal(isAppModeMatchingViewTab('graph', graphTab), true);
  assert.equal(isAppModeMatchingViewTab('normal', graphTab), false);
  assert.equal(isAppModeMatchingViewTab('stats', statsTab), true);
  assert.equal(isAppModeMatchingViewTab('schema', schemaTab), true);
});

test('resolveNextTabAfterClose returns to open graph/view tab when closing the file tab', () => {
  const graphTab = makeViewTab('graph');
  const fileA = { fileId: 'file_a', title: 'a.ts', path: 'a.ts', isDirty: false };
  const fileB = { fileId: 'file_b', title: 'b.ts', path: 'b.ts', isDirty: false };

  // [Project Graph, fileA] -> close fileA -> activates Project Graph with no dangling fileId
  const afterOnlyFile = resolveNextTabAfterClose([graphTab, fileA], fileA.fileId);
  assert.deepEqual(afterOnlyFile.nextTabs, [graphTab]);
  assert.equal(afterOnlyFile.adjacentViewKind, 'graph');
  assert.equal(afterOnlyFile.fallbackFileTab, null);

  // [fileA, Project Graph] -> close fileA -> activates Project Graph
  const afterLeftFile = resolveNextTabAfterClose([fileA, graphTab], fileA.fileId);
  assert.deepEqual(afterLeftFile.nextTabs, [graphTab]);
  assert.equal(afterLeftFile.adjacentViewKind, 'graph');
  assert.equal(afterLeftFile.fallbackFileTab, null);

  // [fileA, Project Graph, fileB] -> close fileB -> activates adjacent Project Graph while keeping fileA fallback
  const afterNodeFile = resolveNextTabAfterClose([fileA, graphTab, fileB], fileB.fileId);
  assert.deepEqual(afterNodeFile.nextTabs, [fileA, graphTab]);
  assert.equal(afterNodeFile.adjacentViewKind, 'graph');
  assert.equal(afterNodeFile.fallbackFileTab?.fileId, fileA.fileId);

  // [Project Graph, fileA, fileB] -> close fileA -> activates right neighbor fileB
  const afterMiddleFile = resolveNextTabAfterClose([graphTab, fileA, fileB], fileA.fileId);
  assert.deepEqual(afterMiddleFile.nextTabs, [graphTab, fileB]);
  assert.equal(afterMiddleFile.adjacentViewKind, null);
  assert.equal(afterMiddleFile.adjacentTab?.fileId, fileB.fileId);

  // [Project Graph, fileA] -> close Project Graph -> activates fileA
  const afterGraph = resolveNextTabAfterClose([graphTab, fileA], graphTab.fileId);
  assert.deepEqual(afterGraph.nextTabs, [fileA]);
  assert.equal(afterGraph.adjacentViewKind, null);
  assert.equal(afterGraph.adjacentTab?.fileId, fileA.fileId);
  assert.equal(afterGraph.returnViewKind, null);

  // [Project Graph, fileA, fileB] when fileA was opened from Project Graph -> returns to Project Graph!
  const afterGraphOrigin = resolveNextTabAfterClose([graphTab, fileA, fileB], fileA.fileId, 'graph');
  assert.deepEqual(afterGraphOrigin.nextTabs, [graphTab, fileB]);
  assert.equal(afterGraphOrigin.returnViewKind, 'graph');
  assert.equal(afterGraphOrigin.fallbackFileTab?.fileId, fileB.fileId);

  // [GitHub Profile, fileA, fileB] when fileA was opened from GitHub Profile -> returns to GitHub Profile!
  const statsTab = makeViewTab('stats');
  const afterStatsOrigin = resolveNextTabAfterClose([statsTab, fileA, fileB], fileA.fileId, 'stats');
  assert.deepEqual(afterStatsOrigin.nextTabs, [statsTab, fileB]);
  assert.equal(afterStatsOrigin.returnViewKind, 'stats');

  // If the origin view tab was closed first, do NOT reopen it when closing the file tab
  const afterOriginClosed = resolveNextTabAfterClose([fileA, fileB], fileA.fileId, 'graph');
  assert.equal(afterOriginClosed.returnViewKind, null);
  assert.equal(afterOriginClosed.fallbackFileTab?.fileId, fileB.fileId);

  // Origin-view map helpers record, consume once, and clear cleanly
  clearAllFileOriginViews();
  recordFileOriginView('file_a', 'stats');
  assert.equal(consumeFileOriginView('file_a'), 'stats');
  assert.equal(consumeFileOriginView('file_a'), null);
  recordFileOriginView('file_b', 'graph');
  clearFileOriginView('file_b');
  assert.equal(consumeFileOriginView('file_b'), null);
});

test('workspaceIndexClient async topology and diagnostics match sync fallback in Node', async () => {
  const { nodes, files } = makeSyntheticWorkspace(10);
  const pathMap = buildNodePathMap(nodes);
  const syncTopo = buildGraphTopology(nodes, files, nodes, '#7AA2F7', pathMap);
  const asyncRes = await buildGraphTopologyAsync(nodes, files, '#7AA2F7', pathMap);
  assert.equal(asyncRes.topology.nodeList.length, syncTopo.nodeList.length);
  assert.equal(asyncRes.topology.rawEdges.length, syncTopo.rawEdges.length);
  assert.ok(asyncRes.projectProfile.title.length > 0);

  const diag = await scanWorkspaceDiagnosticsAsync(files, { enableRuff: false });
  assert.equal(typeof diag.errorCount, 'number');
  assert.equal(typeof diag.warningCount, 'number');
  assert.ok(Array.isArray(diag.problems));
  assert.ok(Array.isArray(diag.fileGroups));
});

test('detectEntryNodeIdx spots main entry file and centers it at (0, 0) in radial layout with orphans isolated', () => {
  const now = new Date().toISOString();
  const nodes: WorkspaceNode[] = [
    { id: 'd_src', name: 'src', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },
    { id: 'd_tests', name: 'tests', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },
    { id: 'f_main', name: 'main.tsx', kind: 'file', language: 'typescript', parentId: 'd_src', content: "import { App } from './App';\nexport const boot = () => App();\n", createdAt: now, updatedAt: now },
    { id: 'f_app', name: 'App.tsx', kind: 'file', language: 'typescript', parentId: 'd_src', content: "import { utils } from './utils';\nexport const App = () => utils();\n", createdAt: now, updatedAt: now },
    { id: 'f_utils', name: 'utils.ts', kind: 'file', language: 'typescript', parentId: 'd_src', content: 'export const utils = () => 1;\n', createdAt: now, updatedAt: now },
    { id: 'f_test', name: 'main.test.ts', kind: 'file', language: 'typescript', parentId: 'd_tests', content: "import { boot } from '../src/main';\nboot();\n", createdAt: now, updatedAt: now },
    { id: 'f_orphan', name: 'notes.ts', kind: 'file', language: 'typescript', parentId: 'd_src', content: 'export const x = 42;\n', createdAt: now, updatedAt: now },
  ];
  const files: FileWithPath[] = [
    { ...nodes[2], path: 'src/main.tsx', content: nodes[2].content! } as FileWithPath,
    { ...nodes[3], path: 'src/App.tsx', content: nodes[3].content! } as FileWithPath,
    { ...nodes[4], path: 'src/utils.ts', content: nodes[4].content! } as FileWithPath,
    { ...nodes[5], path: 'tests/main.test.ts', content: nodes[5].content! } as FileWithPath,
    { ...nodes[6], path: 'src/notes.ts', content: nodes[6].content! } as FileWithPath,
  ];

  const topo = buildGraphTopology(nodes, files, nodes, '#7AA2F7');
  const active = buildActiveGraph(topo, new Set(['structure', 'symbol']));

  const entryIdx = detectEntryNodeIdx(active);
  assert.equal(active.nodes[entryIdx].id, 'f_main', 'src/main.tsx must be detected as primary entry');
  assert.equal(active.entryNodeId, 'f_main');
  assert.equal(active.nodes[entryIdx].isEntry, true);

  const radial = computeStructuredTargets('radial', active);
  assert.equal(radial.tx[entryIdx], 0, 'Main file X must be 0');
  assert.equal(radial.ty[entryIdx], 0, 'Main file Y must be 0');

  const appIdx = active.idxMap.get('f_app')!;
  const utilsIdx = active.idxMap.get('f_utils')!;
  const orphanIdx = active.idxMap.get('f_orphan')!;
  const rApp = Math.hypot(radial.tx[appIdx], radial.ty[appIdx]);
  const rUtils = Math.hypot(radial.tx[utilsIdx], radial.ty[utilsIdx]);
  const rOrphan = Math.hypot(radial.tx[orphanIdx], radial.ty[orphanIdx]);
  assert.ok(rApp > 0 && rUtils > rApp, 'Direct import (App) must be on an inner ring than deeper dep (utils)');
  assert.ok(rOrphan > rUtils, 'Standalone orphan file must be placed on an outer ring');

  const layers = computeStructuredTargets('hierarchy', active);
  assert.ok(layers.layerBands[0].label.includes('main.tsx'), 'Top layer band should highlight main.tsx');
  assert.ok(layers.ty[entryIdx] < layers.ty[appIdx], 'Main file should sit above its imports');
  assert.ok(layers.ty[appIdx] < layers.ty[utilsIdx], 'App should sit above utils');
  assert.ok(layers.layerBands.some((b) => b.label === 'Standalone Files'), 'Orphans should get their own bottom band');
});

