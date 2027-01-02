/**
 * @file tests/graph-and-diagnostics.test.ts
 * @description Regression tests for zero-false-positive live diagnostics (regexes, nested
 * templates, JSX text/attributes, TOML arrays, multiline CSS, HTML scripts) and Knowledge
 * Graph readability (node screen size, hotspot capping, layer-off color preservation,
 * symbol edge de-cluttering, and Radial/Layers structured layouts).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeCssCode,
  analyzeHtmlCode,
  analyzeJsTsCode,
  analyzeTomlCode,
  analyzeUniversalCode,
  analyzeYamlCode,
} from '../src/features/editor/utils/universalDiagnostics';
import {
  buildActiveGraph,
  buildGraphTopology,
  computeStructuredTargets,
  GraphEdgeKind,
} from '../src/features/graph/graphTopology';
import {
  buildFolderColorMap,
  computeDependencyMetrics,
  resolveNodeColor,
} from '../src/features/graph/graphAnalysis';
import { computeNodeScreenRadius } from '../src/utils/graphSpatial';
import type { FileWithPath, WorkspaceNode } from '../src/types';

test('TSX diagnostics ignore regexes with quotes/brackets, nested templates, and JSX prose while catching real errors', () => {
  const validTsx = `
import React from 'react';
const STR_RE = /"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'/g;
const BRACKET_RE = /[()\\[\\]{}'"]/g;
const nested = \`outer \${true ? \`inner \${1 + 2}\` : "fallback"}\`;
const map = { funtion: 'function', improt: 'import' };
const fixture = 'const x; console.lg(1);';

export const Demo = () => (
  <div>
    <button data-shortcut="Ctrl+\\">Don't push — it's ready</button>
    <span>Ctrl+Shift+[ / ] · za / zc / zo</span>
    <p>Type <code>[[</code> inside Markdown.</p>
  </div>
);
`;
  const cleanDiags = analyzeUniversalCode(validTsx, 'src/Demo.tsx', 'typescript');
  assert.equal(cleanDiags.length, 0, `Expected 0 diagnostics, got: ${JSON.stringify(cleanDiags)}`);

  const brokenTs = `
export function broken(a: number {
  const uninit;
  console.lg(a);
  return "unterminated
}
`;
  const brokenDiags = analyzeJsTsCode(brokenTs, true, 'src/broken.ts');
  assert.ok(brokenDiags.some((d) => d.message.includes('Unterminated string')), 'Should catch unterminated string');
  assert.ok(brokenDiags.some((d) => d.message.includes('console.log')), 'Should catch console.lg typo');
  assert.ok(brokenDiags.some((d) => d.message.includes('initialized')), 'Should catch uninitialized const');
});

test('TOML, CSS, HTML, and YAML validators support real multiline configs with zero false positives', () => {
  const cargoToml = `
[package]
name = "mindforge"
version = "1.0.0"

[dependencies]
tauri = { version = "2", features = [
  "protocol-asset",
  "devtools",
] }
desc = """
Multi-line description
without equals sign
"""
`;
  assert.equal(analyzeTomlCode(cargoToml).length, 0);
  assert.ok(analyzeTomlCode('[package]\nbad line without equals').length >= 1);

  const multilineCss = `
.card {
  box-shadow:
    0 4px 12px rgba(0, 0, 0, 0.2),
    0 1px 2px rgba(0, 0, 0, 0.1);
  color: #fff;
}
`;
  assert.equal(analyzeCssCode(multilineCss).length, 0);

  const htmlWithScript = `
<!DOCTYPE html>
<html>
  <body>
    <div id="root"></div>
    <script>
      if (a < b && c > d) { console.log("ok"); }
    </script>
  </body>
</html>
`;
  assert.equal(analyzeHtmlCode(htmlWithScript).length, 0);

  const workflowYaml = `
name: Release
on: push
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Run build
        run: |
          echo "http://example.com"
          foo:bar:baz
`;
  assert.equal(analyzeYamlCode(workflowYaml).length, 0);
});

test('Knowledge Graph keeps nodes prominently sized, vividly colored, and preserves hotspots when edge layers are toggled off', () => {
  // Overview dots stay crisp and non-overlapping at extreme zoom-out (5%) and scale smoothly up close
  assert.ok(computeNodeScreenRadius(11, 0.05) >= 2.6 && computeNodeScreenRadius(11, 0.05) <= 5.5);
  assert.ok(computeNodeScreenRadius(11, 1.5) > computeNodeScreenRadius(11, 0.25));

  const now = '2026-01-01T00:00:00.000Z';
  const nodes: WorkspaceNode[] = [
    { id: 'f_src', name: 'src', kind: 'folder', parentId: null, createdAt: now, updatedAt: now },
    { id: 'f_ui', name: 'ui', kind: 'folder', parentId: 'f_src', createdAt: now, updatedAt: now },
    { id: 'app', name: 'App.tsx', kind: 'file', parentId: 'f_src', language: 'typescript', content: "import { Button } from './ui/Button';\nimport { store } from './store';\nexport const App = () => Button(store);", createdAt: now, updatedAt: now },
    { id: 'btn', name: 'Button.tsx', kind: 'file', parentId: 'f_ui', language: 'typescript', content: "import { theme } from './theme';\nexport function Button(s: unknown) { return theme + s; }", createdAt: now, updatedAt: now },
    { id: 'card', name: 'Card.tsx', kind: 'file', parentId: 'f_ui', language: 'typescript', content: "import { theme } from './theme';\nexport const Card = () => theme;", createdAt: now, updatedAt: now },
    { id: 'store', name: 'store.ts', kind: 'file', parentId: 'f_src', language: 'typescript', content: "import { theme } from './ui/theme';\nexport const store = { theme };", createdAt: now, updatedAt: now },
    { id: 'theme', name: 'theme.ts', kind: 'file', parentId: 'f_ui', language: 'typescript', content: 'export const theme = "#38BDF8";', createdAt: now, updatedAt: now },
  ];
  const files: FileWithPath[] = [
    { ...nodes[2], kind: 'file', language: 'typescript', path: 'src/App.tsx', content: nodes[2].content! },
    { ...nodes[3], kind: 'file', language: 'typescript', path: 'src/ui/Button.tsx', content: nodes[3].content! },
    { ...nodes[4], kind: 'file', language: 'typescript', path: 'src/ui/Card.tsx', content: nodes[4].content! },
    { ...nodes[5], kind: 'file', language: 'typescript', path: 'src/store.ts', content: nodes[5].content! },
    { ...nodes[6], kind: 'file', language: 'typescript', path: 'src/ui/theme.ts', content: nodes[6].content! },
  ];

  const topo = buildGraphTopology(nodes, files, nodes, '#58A6FF');
  const appNode = topo.nodeList.find((n) => n.id === 'app')!;
  const storeNode = topo.nodeList.find((n) => n.id === 'store')!;
  assert.notEqual(appNode.color, storeNode.color, 'TSX components should be visually distinct from TS logic files');

  // Even when ALL edge layers are hidden, dependency metrics fall back to fullTopology so Hotspots remain intact
  const allDisabled = new Set<GraphEdgeKind>(['structure', 'import', 'symbol', 'wikilink', 'sql']);
  const noEdgeGraph = buildActiveGraph(topo, allDisabled);
  assert.equal(noEdgeGraph.edges.length, 0);
  const metrics = computeDependencyMetrics(noEdgeGraph, topo.rawEdges);
  assert.ok(metrics.hotspotIds.size >= 1, 'Hotspots should still be preserved when edge layers are toggled off');

  // Folder coloring produces distinct saturated colors
  const activeImportsOnly = buildActiveGraph(topo, new Set<GraphEdgeKind>(['structure', 'symbol']));
  const folderMap = buildFolderColorMap(activeImportsOnly);
  const cApp = resolveNodeColor(activeImportsOnly.nodes.find((n) => n.id === 'app')!, 'folder', undefined, folderMap);
  const cBtn = resolveNodeColor(activeImportsOnly.nodes.find((n) => n.id === 'btn')!, 'folder', undefined, folderMap);
  assert.notEqual(cApp.hex, cBtn.hex, 'Files in different folders should receive distinct folder colors');

  // Structured Radial and Layers layouts produce finite coordinates and clear guides
  const radial = computeStructuredTargets('radial', activeImportsOnly);
  assert.ok(radial.radialRings.length >= 1);
  for (let i = 0; i < radial.tx.length; i++) {
    assert.ok(Number.isFinite(radial.tx[i]) && Number.isFinite(radial.ty[i]));
  }

  const layers = computeStructuredTargets('hierarchy', activeImportsOnly);
  assert.ok(layers.layerBands.length >= 2);
  for (let i = 0; i < layers.tx.length; i++) {
    assert.ok(Number.isFinite(layers.tx[i]) && Number.isFinite(layers.ty[i]));
  }
});
