/**
 * @file src/features/graph/graphNodePass.ts
 * @description Zero-allocation, high-FPS 2D Canvas vector node renderer with meaningful
 * architectural silhouettes drawn strictly ABOVE all edges:
 *  - Entry point (`isEntry`): crisp Diamond beacon
 *  - Folders (`kind === 'folder'`): crisp Rounded Square
 *  - Hubs / Hotspots (`degree >= 5`): crisp Hexagon
 *  - Regular files: clean Circle (with fast-path overview dots at low zoom)
 */
import type { ThemePalette } from '../../types';
import { computeNodeScreenRadius, getCachedRgb } from './utils';
import type { ActiveGraph } from './graphTopology';
import type { GraphSimState } from './graphRenderTypes';

export interface DrawNodePassParams {
  ctx: CanvasRenderingContext2D;
  g: ActiveGraph;
  sim: GraphSimState;
  pal: ThemePalette;
  w: number;
  h: number;
  focusIdx: number;
  activeFileId: string | null;
  nodeSizeScratch: Float32Array;
  nodeColScratch: Float32Array;
  nodeGlowScratch: Float32Array;
  nodePinScratch: Float32Array;
  toScreenX: (wx: number) => number;
  toScreenY: (wy: number) => number;
}

const TAU = Math.PI * 2;
const HEX_ANGLES = [0, 1, 2, 3, 4, 5].map((k) => (k * Math.PI) / 3 - Math.PI / 6);
const HEX_COS = HEX_ANGLES.map(Math.cos);
const HEX_SIN = HEX_ANGLES.map(Math.sin);

type NodeShape = 'diamond' | 'roundedRect' | 'hexagon' | 'circle';

function traceNodeShape(
  ctx: CanvasRenderingContext2D,
  shape: NodeShape,
  sx: number,
  sy: number,
  r: number
): void {
  ctx.beginPath();
  if (shape === 'diamond') {
    const d = r * 1.18;
    ctx.moveTo(sx, sy - d);
    ctx.lineTo(sx + d, sy);
    ctx.lineTo(sx, sy + d);
    ctx.lineTo(sx - d, sy);
    ctx.closePath();
    return;
  }
  if (shape === 'hexagon') {
    const hr = r * 1.08;
    ctx.moveTo(sx + HEX_COS[0] * hr, sy + HEX_SIN[0] * hr);
    for (let k = 1; k < 6; k++) {
      ctx.lineTo(sx + HEX_COS[k] * hr, sy + HEX_SIN[k] * hr);
    }
    ctx.closePath();
    return;
  }
  if (shape === 'roundedRect') {
    const side = r * 1.76;
    const x = sx - side * 0.5;
    const y = sy - side * 0.5;
    const cr = Math.min(4.5, side * 0.28);
    ctx.moveTo(x + cr, y);
    ctx.arcTo(x + side, y, x + side, y + side, cr);
    ctx.arcTo(x + side, y + side, x, y + side, cr);
    ctx.arcTo(x, y + side, x, y, cr);
    ctx.arcTo(x, y, x + side, y, cr);
    ctx.closePath();
    return;
  }
  ctx.arc(sx, sy, r, 0, TAU);
}

/**
 * Draw all visible graph nodes as crisp semantic shapes strictly on top of edges.
 */
export function drawNodePass(params: DrawNodePassParams): void {
  const {
    ctx,
    g,
    sim,
    pal,
    w,
    h,
    focusIdx,
    activeFileId,
    nodeSizeScratch,
    nodeColScratch,
    nodeGlowScratch,
    nodePinScratch,
  } = params;

  const count = g.nodes.length;
  const px = sim.px;
  const py = sim.py;
  if (count === 0 || px.length !== count) return;

  const camX = sim.camX;
  const camY = sim.camY;
  const scale = sim.scale;
  const halfW = w * 0.5;
  const halfH = h * 0.5;
  const nodes = g.nodes;

  const rimColor = pal.isLight ? 'rgba(15, 23, 42, 0.26)' : 'rgba(255, 255, 255, 0.36)';
  const highlightRim = pal.isLight ? 'rgba(15, 23, 42, 0.76)' : 'rgba(255, 255, 255, 0.92)';
  const bgHaloColor = pal.bg;
  const isLight = pal.isLight;

  // Pass 0: dimmed nodes first; Pass 1: bright / highlighted / focused nodes strictly on top.
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < count; i++) {
      const ci = i * 4;
      const a = nodeColScratch[ci + 3];
      const node = nodes[i];
      const isFocus = i === focusIdx;
      const isHighlighted = a >= 0.6 || isFocus || node.id === activeFileId;
      if ((pass === 0 && isHighlighted) || (pass === 1 && !isHighlighted)) continue;

      const sx = (px[i] - camX) * scale + halfW;
      const sy = (py[i] - camY) * scale + halfH;
      const baseSize = nodeSizeScratch[i] || node.radius;
      const rad = computeNodeScreenRadius(baseSize, scale);
      if (sx < -rad - 16 || sx > w + rad + 16 || sy < -rad - 16 || sy > h + rad + 16) continue;

      const colorCss = getCachedRgb(nodeColScratch[ci], nodeColScratch[ci + 1], nodeColScratch[ci + 2]);
      const glow = nodeGlowScratch[i];
      const isPinned = nodePinScratch[i] > 0.5;
      const isEntry = Boolean(node.isEntry);
      const isDetailLod = rad >= 5.5 || isFocus || isEntry;

      // Fast path for tiny overview dots
      if (!isDetailLod && glow <= 0.55 && !isPinned) {
        ctx.globalAlpha = a;
        ctx.fillStyle = colorCss;
        ctx.beginPath();
        ctx.arc(sx, sy, rad, 0, TAU);
        ctx.fill();
        continue;
      }

      const shape: NodeShape = isEntry
        ? 'diamond'
        : node.kind === 'folder'
          ? 'roundedRect'
          : node.degree >= 5
            ? 'hexagon'
            : 'circle';

      // 1. Opaque canvas-background knockout separates the shape cleanly from edges
      if (isDetailLod) {
        ctx.globalAlpha = pass === 1 ? 0.94 : 0.62;
        ctx.fillStyle = bgHaloColor;
        traceNodeShape(ctx, shape, sx, sy, rad + (isFocus ? 2.8 : 1.6));
        ctx.fill();
      }

      // 2. Subtle outer focus aura
      if (glow > 0.55 && pass === 1) {
        ctx.globalAlpha = Math.min(0.32, glow * (isDetailLod ? 0.24 : 0.2));
        ctx.fillStyle = colorCss;
        traceNodeShape(ctx, shape, sx, sy, rad + (isDetailLod ? 5.2 : 3.0));
        ctx.fill();
      }

      // 3. Solid crisp semantic shape fill
      ctx.globalAlpha = a;
      ctx.fillStyle = colorCss;
      traceNodeShape(ctx, shape, sx, sy, rad);
      ctx.fill();

      // 4. Crisp perimeter stroke
      if (isDetailLod) {
        ctx.globalAlpha = Math.min(1, a + 0.1);
        ctx.strokeStyle = isFocus || glow > 0.75 ? highlightRim : rimColor;
        ctx.lineWidth = isFocus ? 1.8 : glow > 0.65 ? 1.3 : 0.9;
        traceNodeShape(ctx, shape, sx, sy, rad);
        ctx.stroke();
      }

      // 5. Entry beacon, focus, or pinned outer ring
      if (isEntry && !isFocus) {
        ctx.globalAlpha = 0.72;
        ctx.strokeStyle = colorCss;
        ctx.lineWidth = 1.4;
        traceNodeShape(ctx, 'diamond', sx, sy, rad + 5.2);
        ctx.stroke();
      }
      if (isFocus || isPinned) {
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = isFocus ? colorCss : highlightRim;
        ctx.lineWidth = 1.5;
        traceNodeShape(ctx, shape, sx, sy, rad + 4.0);
        ctx.stroke();
      }

      if (isPinned) {
        ctx.globalAlpha = 0.96;
        ctx.fillStyle = isLight ? '#0F172A' : '#FFFFFF';
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(2.2, rad * 0.22), 0, TAU);
        ctx.fill();
      }
    }
  }

  ctx.globalAlpha = 1;
}
