/**
 * @file src/features/graph/utils/index.ts
 * @description Barrel for graph spatial, math, camera-framing, and color-cache utilities.
 */
export { getCachedRgb, clearGraphColorCache } from './graphColorCache';
export { computeSmartCameraFit } from './graphCameraMath';
export type { CameraFitTarget } from './graphCameraMath';
export {
  BarnesHutEngine,
  SpatialHashGrid,
  LabelOccupancyGrid,
  computeNodeScreenRadius,
  isSegmentInFrustum,
} from '../../../utils/graphSpatial';
export type { WorldRect } from '../../../utils/graphSpatial';
