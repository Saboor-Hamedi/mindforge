/**
 * @file src/features/graph/utils/graphCameraMath.ts
 * @description Pure camera-framing helpers for KnowledgeGraphView.
 * Computes both full-world bounds (for the minimap) and smart connected-core bounds
 * so large repositories with hundreds of standalone/orphan files open focused directly
 * on the connected architecture at a crisp, legible zoom instead of a tiny 9% dot cloud.
 */
import type { GraphNode } from '../graphTopologyTypes';
import type { WorldRect } from '../../../utils/graphSpatial';

export interface CameraFitTarget {
  worldBounds: WorldRect;
  camX: number;
  camY: number;
  scale: number;
}

/**
 * Computes full world bounds and an optimal initial camera frame.
 * When `preferConnectedCore` is true and the graph has a substantial connected subgraph
 * alongside many isolated orphans, frames the connected core cleanly while keeping
 * `worldBounds` covering every node (so the minimap and panning still show everything).
 */
export function computeSmartCameraFit(params: {
  xs: Float32Array;
  ys: Float32Array;
  nodes?: GraphNode[];
  viewportW: number;
  viewportH: number;
  extraPad: number;
  minScale: number;
  maxFitScale?: number;
  preferConnectedCore?: boolean;
}): CameraFitTarget {
  const {
    xs,
    ys,
    nodes,
    viewportW,
    viewportH,
    extraPad,
    minScale,
    maxFitScale = 1.35,
    preferConnectedCore = false,
  } = params;

  const count = xs.length;
  if (count === 0) {
    return {
      worldBounds: { minX: -100, maxX: 100, minY: -100, maxY: 100 },
      camX: 0,
      camY: 0,
      scale: 1,
    };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  let coreMinX = Infinity;
  let coreMaxX = -Infinity;
  let coreMinY = Infinity;
  let coreMaxY = -Infinity;
  let coreCount = 0;

  for (let i = 0; i < count; i++) {
    const x = xs[i];
    const y = ys[i];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;

    if (preferConnectedCore && nodes && i < nodes.length && (nodes[i].degree > 0 || nodes[i].isEntry)) {
      if (x < coreMinX) coreMinX = x;
      if (x > coreMaxX) coreMaxX = x;
      if (y < coreMinY) coreMinY = y;
      if (y > coreMaxY) coreMaxY = y;
      coreCount++;
    }
  }

  const useCore = preferConnectedCore && coreCount >= 4 && coreCount < count * 0.85;
  const fMinX = useCore ? coreMinX : minX;
  const fMaxX = useCore ? coreMaxX : maxX;
  const fMinY = useCore ? coreMinY : minY;
  const fMaxY = useCore ? coreMaxY : maxY;

  const spanX = Math.max(220, fMaxX - fMinX + extraPad * 2);
  const spanY = Math.max(180, fMaxY - fMinY + extraPad * 2);
  const scale = Math.max(
    minScale,
    Math.min(maxFitScale, Math.min(viewportW / spanX, viewportH / spanY))
  );

  return {
    worldBounds: { minX: minX - 80, maxX: maxX + 80, minY: minY - 80, maxY: maxY + 80 },
    camX: (fMinX + fMaxX) * 0.5,
    camY: (fMinY + fMaxY) * 0.5,
    scale,
  };
}
