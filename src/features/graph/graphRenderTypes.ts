/**
 * @file src/features/graph/graphRenderTypes.ts
 * @description Shared simulation state, render loop contracts, and internal render-pass types
 * for the WebGL + Canvas knowledge graph renderer.
 */
import { MutableRefObject } from 'react';
import { ThemePalette } from '../../types';
import {
  BarnesHutEngine,
  LabelOccupancyGrid,
  SpatialHashGrid,
} from '../../utils/graphSpatial';
import {
  ActiveGraph,
  GraphLayoutMode,
  LayerBandGuide,
  RadialRingGuide,
} from './graphTopology';
import { GraphColorBy, GraphNodeFilter } from './graphAnalysis';

export interface GraphSimState {
  px: Float32Array;
  py: Float32Array;
  tx: Float32Array;
  ty: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  camX: number;
  camY: number;
  scale: number;
  targetCamX: number;
  targetCamY: number;
  targetScale: number;
  energy: number;
  hoveredIdx: number;
  selectedIdx: number;
  dragIdx: number;
  dragMoved: boolean;
  isPanning: boolean;
  panStartX: number;
  panStartY: number;
  panCamX: number;
  panCamY: number;
  worldBounds: { minX: number; maxX: number; minY: number; maxY: number };
  radii: Float32Array;
  labelPriority: Int32Array;
  radialRings: RadialRingGuide[];
  layerBands: LayerBandGuide[];
}

export interface GraphRenderLoopHandle {
  dispose: () => void;
  wake: () => void;
}

export interface GraphRenderLoopParams {
  container: HTMLDivElement;
  edgeCanvas: HTMLCanvasElement;
  glCanvas: HTMLCanvasElement;
  labelCanvas: HTMLCanvasElement;
  minimapCanvasRef: MutableRefObject<HTMLCanvasElement | null>;
  zoomLabelRef?: MutableRefObject<HTMLButtonElement | null>;
  simRef: MutableRefObject<GraphSimState>;
  barnesHutRef: MutableRefObject<BarnesHutEngine | null>;
  spatialHashRef: MutableRefObject<SpatialHashGrid | null>;
  labelGridRef: MutableRefObject<LabelOccupancyGrid | null>;
  graphRef: MutableRefObject<ActiveGraph>;
  paletteRef: MutableRefObject<ThemePalette>;
  searchRef: MutableRefObject<string>;
  activeFileIdRef: MutableRefObject<string | null>;
  fontFamilyRef: MutableRefObject<string>;
  layoutModeRef: MutableRefObject<GraphLayoutMode>;
  flowEnabledRef: MutableRefObject<boolean>;
  showHullsRef: MutableRefObject<boolean>;
  hopDepthRef: MutableRefObject<1 | 2>;
  pinnedIdsRef: MutableRefObject<Set<string>>;
  isActiveRef?: MutableRefObject<boolean>;
  colorByRef?: MutableRefObject<GraphColorBy>;
  nodeFilterRef?: MutableRefObject<GraphNodeFilter>;
  cycleNodeIdsRef?: MutableRefObject<Set<string>>;
  cycleEdgeIdsRef?: MutableRefObject<Set<string>>;
  hotspotIdsRef?: MutableRefObject<Set<string>>;
  orphanIdsRef?: MutableRefObject<Set<string>>;
  pathNodeIdsRef?: MutableRefObject<Set<string>>;
  pathEdgeIdsRef?: MutableRefObject<Set<string>>;
  pathOrderRef?: MutableRefObject<string[]>;
  blastModeRef?: MutableRefObject<boolean>;
  blastNodeIdsRef?: MutableRefObject<Set<string>>;
  blastEdgeIdsRef?: MutableRefObject<Set<string>>;
  gitStatusByPathRef?: MutableRefObject<Record<string, 'M' | 'A' | 'D' | 'U'> | undefined>;
}

export interface AccentEdgeItem {
  idx: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
  width: number;
  arrow: boolean;
  direct: boolean;
}

export interface FlowEdgeCache {
  fromIdx: number;
  toIdx: number;
  curveOffset: number;
  batched: boolean;
  r: number;
  g: number;
  b: number;
  direct: boolean;
  phaseOffset: number;
}

export interface CachedHull {
  cx: number;
  cy: number;
  maxR: number;
  label: string;
  labelW: number;
  rgb: [number, number, number];
  memberSet: Set<number>;
}

export interface DirectRelationLabel {
  x: number;
  y: number;
  text: string;
  color: string;
}

export function createInitialGraphSimState(): GraphSimState {
  return {
    px: new Float32Array(0),
    py: new Float32Array(0),
    tx: new Float32Array(0),
    ty: new Float32Array(0),
    vx: new Float32Array(0),
    vy: new Float32Array(0),
    camX: 0,
    camY: 0,
    scale: 1,
    targetCamX: 0,
    targetCamY: 0,
    targetScale: 1,
    energy: 1,
    hoveredIdx: -1,
    selectedIdx: -1,
    dragIdx: -1,
    dragMoved: false,
    isPanning: false,
    panStartX: 0,
    panStartY: 0,
    panCamX: 0,
    panCamY: 0,
    worldBounds: { minX: -300, maxX: 300, minY: -220, maxY: 220 },
    radii: new Float32Array(0),
    labelPriority: new Int32Array(0),
    radialRings: [],
    layerBands: [],
  };
}
