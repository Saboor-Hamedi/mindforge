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
