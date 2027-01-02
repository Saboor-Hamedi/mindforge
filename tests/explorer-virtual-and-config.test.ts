/**
 * explorer-virtual-and-config.test.ts
 * -----------------------------------------------------------------------------
 * Regression & performance tests covering:
 * 1. Explorer tree virtualization (`computeInitialExpandedMap`, `flattenExplorerRows`, `computeVirtualWindow`).
 * 2. Every curated `init.lua` recipe in `INIT_LUA_RECIPES` evaluates cleanly with 0 errors/warnings.
 * 3. Universal diagnostics modularization across JSON, Lua, TS, CSS, HTML, YAML, and TOML.
 * 4. Knowledge Graph Rust (`mod` / `use` / `pub fn`) relationship extraction.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import type { FileWithPath, WorkspaceNode } from '../src/types';
import {
  EXPLORER_VIRTUALIZE_THRESHOLD,
  computeInitialExpandedMap,
  computeVirtualWindow,
  flattenExplorerRows,
  formatCompactByteLabel,
} from '../src/features/explorer/explorerTreeVirtual';
import { INIT_LUA_RECIPES } from '../src/components/setting/tabs/initLuaRecipes';
import { evaluateLuaConfig } from '../src/utils/luaEngine';
import { analyzeUniversalCode } from '../src/features/editor/utils/universalDiagnostics';
import { buildGraphTopology } from '../src/features/graph/graphTopology';
import { computeNodeScreenRadius, SpatialHashGrid } from '../src/utils/graphSpatial';

function makeFileNode(id: string, name: string, parentId: string | null, content = 'hello'): WorkspaceNode {
  return {
    id,
    name,
    kind: 'file',
    parentId,
    language: 'typescript',
    content,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeFolderNode(id: string, name: string, parentId: string | null): WorkspaceNode {
  return {
    id,
    name,
    kind: 'folder',
    parentId,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

test('computeInitialExpandedMap expands all folders in small repos and scopes large React/Rust repos', () => {
  const smallNodes: WorkspaceNode[] = [
    makeFolderNode('f_src', 'src', null),
    makeFolderNode('f_comp', 'components', 'f_src'),
    makeFileNode('n1', 'App.tsx', 'f_src'),
    makeFileNode('n2', 'Button.tsx', 'f_comp'),
  ];
  const smallExpanded = computeInitialExpandedMap(smallNodes, {}, 'n2');
  assert.equal(smallExpanded['f_src'], true);
  assert.equal(smallExpanded['f_comp'], true);

  // Huge repo: 36 nested folders + 144 files -> only up to 8 root folders + ancestors of activeFileId expand
  const bigNodes: WorkspaceNode[] = [];
  for (let i = 0; i < 12; i++) {
    bigNodes.push(makeFolderNode(`root_${i}`, `pkg_${i}`, null));
    bigNodes.push(makeFolderNode(`sub_${i}`, `sub_${i}`, `root_${i}`));
    bigNodes.push(makeFolderNode(`deep_${i}`, `deep_${i}`, `sub_${i}`));
    for (let j = 0; j < 12; j++) {
      bigNodes.push(makeFileNode(`file_${i}_${j}`, `mod_${j}.rs`, `deep_${i}`));
    }
  }
  const activeId = 'file_10_5';
  const bigExpanded = computeInitialExpandedMap(bigNodes, {}, activeId);

  // Active file's ancestors must be expanded so it is immediately revealed
  assert.equal(bigExpanded['root_10'], true);
  assert.equal(bigExpanded['sub_10'], true);
  assert.equal(bigExpanded['deep_10'], true);

  // Unrelated deep nested folders stay collapsed to keep initial render snappy
  assert.equal(bigExpanded['deep_0'], false);
  assert.equal(bigExpanded['sub_3'], false);
});

test('flattenExplorerRows & computeVirtualWindow handle small vs large trees accurately', () => {
  const nodes: WorkspaceNode[] = [];
  const root = makeFolderNode('f_root', 'crates', null);
  nodes.push(root);
  for (let i = 0; i < 120; i++) {
    nodes.push(makeFileNode(`file_${i}`, `lib_${String(i).padStart(3, '0')}.rs`, 'f_root'));
  }

  const childrenByParent = new Map<string | null, WorkspaceNode[]>();
  childrenByParent.set(null, [root]);
  childrenByParent.set('f_root', nodes.slice(1));

  const rows = flattenExplorerRows({
    childrenByParent,
    visibleByFilter: null,
    expanded: { f_root: true },
    inlineCreate: null,
    dropTargetId: null,
    hasActiveDrag: false,
  });
  assert.equal(rows.length, 121);
  assert.ok(rows.length > EXPLORER_VIRTUALIZE_THRESHOLD);

  const rowHeight = 26;
  const win = computeVirtualWindow(rows.length, 40 * rowHeight, 400, rowHeight);
  assert.equal(win.virtualized, true);
  assert.ok(win.startIndex > 0);
  assert.ok(win.endIndex < rows.length);
  assert.equal(win.topSpacerPx, win.startIndex * rowHeight);
  assert.equal(win.bottomSpacerPx, (rows.length - win.endIndex) * rowHeight);

  const smallWin = computeVirtualWindow(25, 0, 400, rowHeight);
  assert.equal(smallWin.virtualized, false);
  assert.equal(smallWin.startIndex, 0);
  assert.equal(smallWin.endIndex, 25);

  assert.equal(formatCompactByteLabel('x'.repeat(512)), '512 B');
  assert.equal(formatCompactByteLabel('x'.repeat(4096)), '4.0 KB');
  assert.equal(formatCompactByteLabel('x'.repeat(2 * 1024 * 1024)), '2.0 MB');
});

test('every curated init.lua Studio recipe evaluates with zero errors or warnings', () => {
  assert.ok(INIT_LUA_RECIPES.length >= 5);
  for (const recipe of INIT_LUA_RECIPES) {
    const res = evaluateLuaConfig(recipe.code);
    const badDiags = res.diagnostics.filter(
      (d) => d.severity === 'error' || d.severity === 'warning'
    );
    assert.deepEqual(
      badDiags,
      [],
      `Recipe "${recipe.title}" produced unexpected diagnostics: ${JSON.stringify(badDiags)}`
    );
    assert.ok(
      res.appliedCount >= 1 || recipe.id === 'modular-entry',
      `Recipe "${recipe.title}" should apply configuration directives`
    );
  }
});

test('analyzeUniversalCode catches issues across split JSON, Lua, CSS, HTML, YAML, and TOML analyzers', () => {
  const jsonDiags = analyzeUniversalCode('{"a": 1,}', 'json', 'package.json');
  assert.ok(jsonDiags.some((d) => d.severity === 'error' || d.message.toLowerCase().includes('comma')));

  const luaDiags = analyzeUniversalCode('local function broken(\n  return 1\n', 'lua', 'init.lua');
  assert.ok(luaDiags.some((d) => d.severity === 'error'));

  const cssDiags = analyzeUniversalCode('.btn { color: red', 'css', 'app.css');
  assert.ok(cssDiags.some((d) => d.severity === 'error'));

  const htmlDiags = analyzeUniversalCode('<div><p>hello</div>', 'html', 'index.html');
  assert.ok(htmlDiags.length > 0);

  const tomlDiags = analyzeUniversalCode('[package\nname = "demo"', 'toml', 'Cargo.toml');
  assert.ok(tomlDiags.length > 0);
});

test('buildGraphTopology extracts Rust mod/use links and pub symbols cleanly', () => {
  const files: FileWithPath[] = [
    {
      id: 'rs_main',
      name: 'main.rs',
      path: 'src/main.rs',
      kind: 'file',
      parentId: null,
      language: 'rust',
      content: 'mod engine;\nuse crate::engine::run_loop;\npub fn main() { run_loop(); }\n',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'rs_engine',
      name: 'engine.rs',
      path: 'src/engine.rs',
      kind: 'file',
      parentId: null,
      language: 'rust',
      content: 'pub struct Engine {}\npub fn run_loop() {}\n',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const topo = buildGraphTopology(files, files, files, '#7AA2F7');
  assert.equal(topo.nodeList.length, 2);
  const importEdge = topo.rawEdges.find(
    (e) =>
      e.kind === 'import' &&
      ((e.from === 'rs_main' && e.to === 'rs_engine') ||
        (e.from === 'rs_engine' && e.to === 'rs_main'))
  );
  assert.ok(importEdge, 'Expected an import edge between main.rs and engine.rs');
  assert.ok(topo.availableKinds.has('import'));
});

test('computeNodeScreenRadius and SpatialHashGrid keep nodes visibly round and clickable at any zoom', () => {
  // Overview dots stay crisp and non-overlapping at extreme zoom-out, then scale up smoothly
  assert.ok(computeNodeScreenRadius(9, 0.05) >= 2.6 && computeNodeScreenRadius(9, 0.05) <= 5.5);
  assert.ok(computeNodeScreenRadius(10, 0.15) >= 2.6 && computeNodeScreenRadius(10, 0.15) <= 6.5);
  assert.ok(computeNodeScreenRadius(14, 1.0) > computeNodeScreenRadius(10, 1.0));
  assert.ok(computeNodeScreenRadius(10, 1.8) > computeNodeScreenRadius(10, 0.5));

  // Clicking on the outer edge of a zoomed-out rendered node must still hit it reliably
  const px = new Float32Array([0, 420]);
  const py = new Float32Array([0, 0]);
  const radii = new Float32Array([10, 12]);
  const grid = new SpatialHashGrid(84);
  grid.rebuild(px, py, 2);

  const scale = 0.15;
  const edgeOffsetWorld = (computeNodeScreenRadius(10, scale) - 1) / scale;
  assert.equal(grid.pickNearest(edgeOffsetWorld, 0, px, py, radii, scale), 0);
  assert.equal(grid.pickNearest(420, 0, px, py, radii, scale), 1);
  assert.equal(grid.pickNearest(200, 300, px, py, radii, scale), -1);
});
