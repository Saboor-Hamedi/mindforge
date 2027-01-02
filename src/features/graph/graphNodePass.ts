/**
 * @file src/features/graph/graphNodePass.ts
 * @description Crisp, hardware-independent 2D Canvas vector node renderer drawn on the top
 * overlay canvas strictly ABOVE all edges (both WebGL straight lines and 2D Bezier curves).
 *
 * Every node is rendered with:
 *  1. A solid theme-background halo ring (`palette.bg`) so connecting lines terminate cleanly
 *     at the circle perimeter and NEVER bleed across or obscure the node.
 *  2. A vibrant, saturated round filled disc with subtle directional sheen and crisp rim.
 *  3. Two-pass z-ordering: dimmed nodes draw first, then bright/focused/selected nodes draw on top.
 */
import type { ThemePalette } from '../../types';
import { computeNodeScreenRadius } from '../../utils/graphSpatial';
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

/**
 * Draw all visible graph nodes as unmistakable, vibrant 2D vector circles strictly on top of edges.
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
    toScreenX,
    toScreenY,
  } = params;

  const count = g.nodes.length;
  if (count === 0 || sim.px.length !== count) return;

  const rimColor = pal.isLight ? 'rgba(15, 23, 42, 0.28)' : 'rgba(255, 255, 255, 0.42)';
  const highlightRim = pal.isLight ? 'rgba(15, 23, 42, 0.72)' : 'rgba(255, 255, 255, 0.92)';
  const bgHaloColor = pal.bg;
  const isLight = pal.isLight;

  // Pass 0: dimmed nodes first; Pass 1: bright / highlighted / focused nodes strictly on top.
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < count; i++) {
      const a = nodeColScratch[i * 4 + 3];
      const isHighlighted = a >= 0.6 || i === focusIdx || g.nodes[i].id === activeFileId;
      if ((pass === 0 && isHighlighted) || (pass === 1 && !isHighlighted)) continue;

      const sx = toScreenX(sim.px[i]);
      const sy = toScreenY(sim.py[i]);
      const baseSize = nodeSizeScratch[i] || g.nodes[i].radius;
      const rad = computeNodeScreenRadius(baseSize, sim.scale);
      if (sx < -rad - 14 || sx > w + rad + 14 || sy < -rad - 14 || sy > h + rad + 14) continue;

      const r = Math.round(nodeColScratch[i * 4] * 255);
      const gr = Math.round(nodeColScratch[i * 4 + 1] * 255);
      const b = Math.round(nodeColScratch[i * 4 + 2] * 255);
      const glow = nodeGlowScratch[i];
      const isPinned = nodePinScratch[i] > 0.5;
      const isFolder = g.nodes[i].kind === 'folder';
      const isEntry = Boolean(g.nodes[i].isEntry);
      const isFocus = i === focusIdx;
      const isDetailLod = rad >= 6.5 || isFocus || isEntry;

      // 1. Opaque canvas-background knockout ring separates the node cleanly from connecting edges
      if (isDetailLod) {
        ctx.globalAlpha = pass === 1 ? 0.94 : 0.65;
        ctx.fillStyle = bgHaloColor;
        ctx.beginPath();
        ctx.arc(sx, sy, rad + (isFocus ? 2.8 : 1.5), 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Soft outer focus aura for hovered, selected, active, entry, or path nodes
      if (glow > 0.55 && pass === 1) {
        ctx.globalAlpha = Math.min(0.38, glow * (isDetailLod ? 0.3 : 0.24));
        ctx.fillStyle = `rgb(${r}, ${gr}, ${b})`;
        ctx.beginPath();
        ctx.arc(sx, sy, rad + (isDetailLod ? 5.8 : 3.5), 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Solid, crisp round circle fill (clean glowing dot at overview zoom, tactile disc up close)
      ctx.globalAlpha = a;
      ctx.fillStyle = `rgb(${r}, ${gr}, ${b})`;
      ctx.beginPath();
      ctx.arc(sx, sy, rad, 0, Math.PI * 2);
      ctx.fill();

      // 4. Subtle inner highlight crescent (only on zoomed-in bright nodes)
      if (pass === 1 && rad >= 9) {
        ctx.globalAlpha = isLight ? 0.22 : 0.2;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(sx - rad * 0.24, sy - rad * 0.24, rad * 0.34, 0, Math.PI * 2);
        ctx.fill();
      }

      // 5. Crisp perimeter stroke (omitted on tiny overview dots for clean nebula look)
      if (isDetailLod) {
        ctx.globalAlpha = Math.min(1, a + 0.1);
        ctx.strokeStyle = isFocus || glow > 0.75 ? highlightRim : rimColor;
        ctx.lineWidth = isFocus ? 1.9 : glow > 0.65 ? 1.4 : 0.9;
        ctx.beginPath();
        ctx.arc(sx, sy, rad, 0, Math.PI * 2);
        ctx.stroke();

        if (isFolder && rad >= 9) {
          ctx.strokeStyle = bgHaloColor;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.arc(sx, sy, Math.max(4, rad - 3.2), 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // 6. Entry beacon, focus, or pinned outer halo ring & center pin dot
      if (isEntry && !isFocus) {
        ctx.globalAlpha = 0.78;
        ctx.strokeStyle = `rgb(${r}, ${gr}, ${b})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(sx, sy, rad + 5.6, 0, Math.PI * 2);
        ctx.stroke();

        ctx.save();
        ctx.globalAlpha = 0.36;
        ctx.setLineDash([3, 4]);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.arc(sx, sy, rad + 10.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (isFocus || isPinned) {
        ctx.globalAlpha = 0.92;
        ctx.strokeStyle = isFocus ? `rgb(${r}, ${gr}, ${b})` : highlightRim;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(sx, sy, rad + 4.2, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (isPinned) {
        ctx.globalAlpha = 0.96;
        ctx.fillStyle = isLight ? '#0F172A' : '#FFFFFF';
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(2.4, rad * 0.24), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.globalAlpha = 1;
}
