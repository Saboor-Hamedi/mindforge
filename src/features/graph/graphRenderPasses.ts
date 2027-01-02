/**
 * @file src/features/graph/graphRenderPasses.ts
 * @description Modular 2D Canvas and WebGL helper passes for KnowledgeGraphView:
 * background guides, cached cluster hulls, curved accent edges, collision-free labels,
 * and offscreen-cached minimap rendering.
 */
import { MutableRefObject } from 'react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { computeNodeScreenRadius, LabelOccupancyGrid } from '../../utils/graphSpatial';
import {
  ActiveGraph,
  computeControlPoint,
  evalQuadBezier,
  GraphLayoutMode,
} from './graphTopology';
import {
  AccentEdgeItem,
  CachedHull,
  DirectRelationLabel,
  GraphSimState,
} from './graphRenderTypes';

export function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function shortRelationLabel(relation: string): string {
  if (relation.startsWith('imports ')) return 'imports';
  if (relation.startsWith('uses ')) return relation.slice(0, 18);
  return relation.slice(0, 16);
}

export function uploadFloatBuffer(
  gl: WebGLRenderingContext | null,
  buf: WebGLBuffer,
  data: Float32Array,
  currentCap: number
): number {
  if (!gl) return currentCap;
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  const needed = data.byteLength;
  if (needed > currentCap) {
    const nextCap = Math.max(needed, currentCap * 2, 1024);
    gl.bufferData(gl.ARRAY_BUFFER, nextCap, gl.DYNAMIC_DRAW);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    return nextCap;
  }
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
  return currentCap;
}

export function buildCachedHulls(
  edgeCtx: CanvasRenderingContext2D,
  g: ActiveGraph,
  sim: GraphSimState,
  fontFamily: string
): CachedHull[] {
  const result: CachedHull[] = [];
  if (g.clusters.length === 0 || g.nodes.length >= 4000 || sim.px.length !== g.nodes.length) return result;
  const worldSpan = Math.max(
    180,
    Math.hypot(sim.worldBounds.maxX - sim.worldBounds.minX, sim.worldBounds.maxY - sim.worldBounds.minY)
  );
  edgeCtx.font = `600 10px "${fontFamily}", system-ui, sans-serif`;
  for (let ci = 0; ci < g.clusters.length; ci++) {
    const cluster = g.clusters[ci];
    let sumX = 0;
    let sumY = 0;
    for (let mi = 0; mi < cluster.members.length; mi++) {
      const mIdx = cluster.members[mi];
      sumX += sim.px[mIdx];
      sumY += sim.py[mIdx];
    }
    const cx = sumX / cluster.members.length;
    const cy = sumY / cluster.members.length;
    let maxR = 42;
    for (let mi = 0; mi < cluster.members.length; mi++) {
      const mIdx = cluster.members[mi];
      const dist = Math.hypot(sim.px[mIdx] - cx, sim.py[mIdx] - cy) + g.nodes[mIdx].radius + 22;
      if (dist > maxR) maxR = dist;
    }
    if (maxR > worldSpan * 0.44) continue;
    result.push({
      cx,
      cy,
      maxR,
      label: cluster.label,
      labelW: Math.min(130, edgeCtx.measureText(cluster.label).width + 12),
      rgb: cluster.rgb,
      memberSet: cluster.memberSet,
    });
  }
  return result;
}

export function drawBackgroundGuides(params: {
  edgeCtx: CanvasRenderingContext2D;
  sim: GraphSimState;
  pal: ThemePalette;
  mode: GraphLayoutMode;
  showHulls: boolean;
  cachedHulls: CachedHull[];
  focusIdx: number;
  isMovingCamera: boolean;
  fontFamily: string;
  w: number;
  h: number;
  toScreenX: (wx: number) => number;
  toScreenY: (wy: number) => number;
}): void {
  const {
    edgeCtx,
    sim,
    pal,
    mode,
    showHulls,
    cachedHulls,
    focusIdx,
    isMovingCamera,
    fontFamily,
    w,
    h,
    toScreenX,
    toScreenY,
  } = params;

  if (mode === 'radial' && sim.radialRings.length >= 2) {
    const cx = toScreenX(0);
    const cy = toScreenY(0);
    const rx = sim.radialRings[0].radius * sim.scale;
    const ry = sim.radialRings[1].radius * sim.scale;
    const gap = 36 * sim.scale;
    if (rx >= 24 && ry >= 24) {
      edgeCtx.save();
      edgeCtx.fillStyle = hexWithAlpha(pal.surface, pal.isLight ? 0.36 : 0.2);
      edgeCtx.strokeStyle = hexWithAlpha(pal.border, pal.isLight ? 0.44 : 0.34);
      edgeCtx.lineWidth = 1.25;

      // Draw unmistakable bilateral Brain hemispheres with scalloped cortical gyri folds
      for (const side of [-1, 1] as const) {
        const innerX = cx + side * gap;
        const lobeW = rx * 1.04;
        edgeCtx.beginPath();
        // Top of longitudinal fissure -> Frontal -> Parietal -> Temporal -> Occipital scalloped cortex
        edgeCtx.moveTo(innerX, cy - ry * 0.84);
        // Frontal lobe fold
        edgeCtx.bezierCurveTo(
          innerX + side * lobeW * 0.36,
          cy - ry * 1.06,
          innerX + side * lobeW * 0.78,
          cy - ry * 0.92,
          innerX + side * lobeW * 0.88,
          cy - ry * 0.56
        );
        // Superior temporal / parietal bulge fold
        edgeCtx.bezierCurveTo(
          innerX + side * lobeW * 1.08,
          cy - ry * 0.36,
          innerX + side * lobeW * 1.1,
          cy + ry * 0.04,
          innerX + side * lobeW * 0.98,
          cy + ry * 0.28
        );
        // Lower temporal -> occipital lobe fold
        edgeCtx.bezierCurveTo(
          innerX + side * lobeW * 1.04,
          cy + ry * 0.62,
          innerX + side * lobeW * 0.74,
          cy + ry * 1.02,
          innerX + side * lobeW * 0.32,
          cy + ry * 0.98
        );
        // Occipital pole back into bottom longitudinal fissure
        edgeCtx.bezierCurveTo(
          innerX + side * lobeW * 0.14,
          cy + ry * 0.96,
          innerX + side * lobeW * 0.02,
          cy + ry * 0.9,
          innerX,
          cy + ry * 0.82
        );
        // Inner medial longitudinal fissure wall
        edgeCtx.bezierCurveTo(
          innerX + side * (rx * 0.05),
          cy + ry * 0.32,
          innerX + side * (rx * 0.05),
          cy - ry * 0.32,
          innerX,
          cy - ry * 0.84
        );
        edgeCtx.closePath();
        edgeCtx.fill();
        edgeCtx.stroke();

        // Subtle interior cortical sulci curves (delicate, never distracting from nodes)
        if (ry >= 72) {
          edgeCtx.save();
          edgeCtx.strokeStyle = hexWithAlpha(pal.border, pal.isLight ? 0.22 : 0.16);
          edgeCtx.lineWidth = 1;
          edgeCtx.beginPath();
          // Central sulcus arc
          edgeCtx.moveTo(innerX + side * lobeW * 0.16, cy - ry * 0.18);
          edgeCtx.quadraticCurveTo(
            innerX + side * lobeW * 0.52,
            cy - ry * 0.06,
            innerX + side * lobeW * 0.84,
            cy - ry * 0.28
          );
          // Sylvian / lateral sulcus arc
          edgeCtx.moveTo(innerX + side * lobeW * 0.22, cy + ry * 0.36);
          edgeCtx.quadraticCurveTo(
            innerX + side * lobeW * 0.56,
            cy + ry * 0.26,
            innerX + side * lobeW * 0.86,
            cy + ry * 0.42
          );
          edgeCtx.stroke();
          edgeCtx.restore();
        }
      }

      // Subtle central Corpus Callosum bridge line between hemispheres
      edgeCtx.setLineDash([3, 5]);
      edgeCtx.strokeStyle = hexWithAlpha(pal.border, 0.3);
      edgeCtx.beginPath();
      edgeCtx.moveTo(cx, cy - ry * 0.72);
      edgeCtx.lineTo(cx, cy + ry * 0.72);
      edgeCtx.stroke();

      if (!isMovingCamera && ry >= 64) {
        edgeCtx.setLineDash([]);
        edgeCtx.font = `600 10px "${fontFamily}", system-ui, sans-serif`;
        edgeCtx.textAlign = 'center';
        edgeCtx.textBaseline = 'middle';
        edgeCtx.fillStyle = hexWithAlpha(pal.muted, 0.78);
        const leftLbl = `${sim.radialRings[0].label} · ${sim.radialRings[0].count}`;
        const rightLbl = `${sim.radialRings[1].label} · ${sim.radialRings[1].count}`;
        edgeCtx.fillText(leftLbl, cx - gap - rx * 0.48, cy - ry * 1.02 - 10);
        edgeCtx.fillText(rightLbl, cx + gap + rx * 0.48, cy - ry * 1.02 - 10);
      }
      edgeCtx.restore();
    }
  }

  if (mode === 'hierarchy' && sim.layerBands.length > 0) {
    edgeCtx.save();
    edgeCtx.font = `600 10px "${fontFamily}", system-ui, sans-serif`;
    edgeCtx.textAlign = 'left';
    edgeCtx.textBaseline = 'middle';
    // Clean monochrome blueprint bands — zero neon rainbow boxes
    const bandFill = hexWithAlpha(pal.surface, pal.isLight ? 0.45 : 0.28);
    const bandStroke = hexWithAlpha(pal.border, pal.isLight ? 0.36 : 0.26);
    const bandTitle = hexWithAlpha(pal.muted, 0.88);
    for (const band of sim.layerBands) {
      const sx0 = toScreenX(band.xLeft);
      const sx1 = toScreenX(band.xRight);
      const sy0 = toScreenY(band.yTop);
      const sy1 = toScreenY(band.yBottom);
      if (sx1 < -40 || sx0 > w + 40 || sy1 < -40 || sy0 > h + 40) continue;
      const bw = Math.max(40, sx1 - sx0);
      const bhPx = Math.max(24, sy1 - sy0);
      edgeCtx.fillStyle = bandFill;
      edgeCtx.strokeStyle = bandStroke;
      edgeCtx.lineWidth = 1;
      drawRoundedRectPath(edgeCtx, sx0, sy0, bw, bhPx, 6);
      edgeCtx.fill();
      edgeCtx.stroke();
      edgeCtx.fillStyle = bandTitle;
      edgeCtx.fillText(`${band.label} · ${band.count}`, sx0 + 12, sy0 + 15);
    }
    edgeCtx.restore();
  }

  if (showHulls && mode === 'force' && cachedHulls.length > 0) {
    edgeCtx.save();
    edgeCtx.font = `600 10px "${fontFamily}", system-ui, sans-serif`;
    edgeCtx.textAlign = 'center';
    edgeCtx.textBaseline = 'middle';
    edgeCtx.lineWidth = 1;
    for (let ci = 0; ci < cachedHulls.length; ci++) {
      const hull = cachedHulls[ci];
      const sx = toScreenX(hull.cx);
      const sy = toScreenY(hull.cy);
      const sr = hull.maxR * sim.scale;
      if (sr < 18 || sx + sr < 0 || sx - sr > w || sy + sr < 0 || sy - sr > h) continue;
      const [r, gr, b] = hull.rgb;
      const activeCluster = focusIdx === -1 || hull.memberSet.has(focusIdx);
      const dim = activeCluster ? 1 : 0.25;
      edgeCtx.fillStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, ${(0.025 * dim).toFixed(3)})`;
      edgeCtx.strokeStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, ${(0.22 * dim).toFixed(3)})`;
      edgeCtx.setLineDash([4, 5]);
      edgeCtx.beginPath();
      edgeCtx.arc(sx, sy, sr, 0, Math.PI * 2);
      edgeCtx.fill();
      edgeCtx.stroke();

      if (!isMovingCamera && sr > 36 && sim.scale >= 0.24) {
        const ly = sy - sr;
        if (ly > 8 && ly < h - 8) {
          edgeCtx.setLineDash([]);
          edgeCtx.globalAlpha = dim;
          edgeCtx.fillStyle = hexWithAlpha(pal.sidebarBg, 0.88);
          drawRoundedRectPath(edgeCtx, sx - hull.labelW * 0.5, ly - 8, hull.labelW, 16, 4);
          edgeCtx.fill();
          edgeCtx.fillStyle = `rgb(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)})`;
          edgeCtx.fillText(hull.label, sx, ly, hull.labelW - 8);
          edgeCtx.globalAlpha = 1;
        }
      }
    }
    edgeCtx.restore();
  }
}

export function drawAccentEdges(params: {
  edgeCtx: CanvasRenderingContext2D;
  accentEdges: AccentEdgeItem[];
  g: ActiveGraph;
  sim: GraphSimState;
  w: number;
  h: number;
  isMovingCamera: boolean;
  collectRelationLabels: boolean;
  toScreenX: (wx: number) => number;
  toScreenY: (wy: number) => number;
}): DirectRelationLabel[] {
  const {
    edgeCtx,
    accentEdges,
    g,
    sim,
    w,
    h,
    isMovingCamera,
    collectRelationLabels,
    toScreenX,
    toScreenY,
  } = params;
  const directRelationLabels: DirectRelationLabel[] = [];

  for (let k = 0; k < accentEdges.length; k++) {
    const ae = accentEdges[k];
    const e = g.edges[ae.idx];
    if (!e || e.fromIdx >= sim.px.length || e.toIdx >= sim.px.length) continue;
    const x0 = sim.px[e.fromIdx];
    const y0 = sim.py[e.fromIdx];
    const x1 = sim.px[e.toIdx];
    const y1 = sim.py[e.toIdx];
    const sx0 = toScreenX(x0);
    const sy0 = toScreenY(y0);
    const sx1 = toScreenX(x1);
    const sy1 = toScreenY(y1);
    if (
      (sx0 < -80 && sx1 < -80) ||
      (sx0 > w + 80 && sx1 > w + 80) ||
      (sy0 < -80 && sy1 < -80) ||
      (sy0 > h + 80 && sy1 > h + 80)
    ) {
      continue;
    }
    const [cx, cy] = computeControlPoint(x0, y0, x1, y1, e.curveOffset);
    const scx = toScreenX(cx);
    const scy = toScreenY(cy);
    const rgbStr = `${Math.round(ae.r * 255)}, ${Math.round(ae.g * 255)}, ${Math.round(ae.b * 255)}`;

    edgeCtx.strokeStyle = `rgba(${rgbStr}, ${ae.alpha})`;
    edgeCtx.lineWidth = ae.width;
    edgeCtx.beginPath();
    edgeCtx.moveTo(sx0, sy0);
    edgeCtx.quadraticCurveTo(scx, scy, sx1, sy1);
    edgeCtx.stroke();

    if (ae.arrow && !isMovingCamera) {
      const [ax, ay] = evalQuadBezier(sx0, sy0, scx, scy, sx1, sy1, 0.82);
      const [bx, by] = evalQuadBezier(sx0, sy0, scx, scy, sx1, sy1, 0.78);
      const ang = Math.atan2(ay - by, ax - bx);
      edgeCtx.fillStyle = `rgba(${rgbStr}, 0.94)`;
      edgeCtx.beginPath();
      edgeCtx.moveTo(ax, ay);
      edgeCtx.lineTo(ax - 7 * Math.cos(ang - 0.42), ay - 7 * Math.sin(ang - 0.42));
      edgeCtx.lineTo(ax - 7 * Math.cos(ang + 0.42), ay - 7 * Math.sin(ang + 0.42));
      edgeCtx.closePath();
      edgeCtx.fill();
    }

    // Suppress repetitive "imports" edge badges on hover; colored curves + arrowheads
    // communicate direction cleanly without cluttering the canvas.
    if (collectRelationLabels && ae.direct && e.kind !== 'structure' && e.kind !== 'import') {
      const label = shortRelationLabel(e.relation);
      if (label && label.toLowerCase() !== 'imports') {
        const [mx, my] = evalQuadBezier(sx0, sy0, scx, scy, sx1, sy1, 0.5);
        directRelationLabels.push({
          x: mx,
          y: my,
          text: label,
          color: `rgb(${rgbStr})`,
        });
      }
    }
  }
  return directRelationLabels;
}

export function drawLabelPass(params: {
  labelCtx: CanvasRenderingContext2D;
  labelGrid: LabelOccupancyGrid;
  g: ActiveGraph;
  sim: GraphSimState;
  pal: ThemePalette;
  w: number;
  h: number;
  dpr: number;
  fontFamily: string;
  q: string;
  focusIdx: number;
  activeFileId: string | null;
  directNeighbors: Set<number> | null;
  focusNeighbors: Set<number> | null;
  searchMatchMask: Uint8Array;
  directRelationLabels: DirectRelationLabel[];
  isMovingCamera: boolean;
  hasPathHighlight: boolean;
  pathOrder: string[];
  skipClear?: boolean;
  toScreenX: (wx: number) => number;
  toScreenY: (wy: number) => number;
}): void {
  const {
    labelCtx,
    labelGrid,
    g,
    sim,
    pal,
    w,
    h,
    dpr,
    fontFamily,
    q,
    focusIdx,
    activeFileId,
    directNeighbors,
    focusNeighbors,
    searchMatchMask,
    directRelationLabels,
    isMovingCamera,
    hasPathHighlight,
    pathOrder,
    skipClear,
    toScreenX,
    toScreenY,
  } = params;
  const count = g.nodes.length;

  labelCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!skipClear) labelCtx.clearRect(0, 0, w, h);
  labelCtx.textAlign = 'center';
  labelCtx.textBaseline = 'middle';
  const labelFontSize = Math.max(10, Math.min(12.5, 11 * Math.pow(Math.max(0.25, sim.scale), 0.25)));
  labelCtx.font = `500 ${labelFontSize.toFixed(1)}px "${fontFamily}", monospace`;

  if (directRelationLabels.length > 0) {
    labelCtx.font = `500 9.5px "${fontFamily}", system-ui, sans-serif`;
    for (const rl of directRelationLabels) {
      const tw = labelCtx.measureText(rl.text).width + 10;
      labelCtx.fillStyle = hexWithAlpha(pal.sidebarBg, 0.92);
      drawRoundedRectPath(labelCtx, rl.x - tw * 0.5, rl.y - 7.5, tw, 15, 4);
      labelCtx.fill();
      labelCtx.strokeStyle = hexWithAlpha(pal.border, 0.65);
      labelCtx.lineWidth = 0.75;
      labelCtx.stroke();
      labelCtx.fillStyle = rl.color;
      labelCtx.fillText(rl.text, rl.x, rl.y);
    }
    labelCtx.font = `500 ${labelFontSize.toFixed(1)}px "${fontFamily}", monospace`;
  }

  labelGrid.reset(w, h);
  const maxLabels = sim.scale < 0.25 ? 24 : sim.scale < 0.5 ? 56 : 130;
  let drawnLabels = 0;

  const tryDrawLabel = (i: number, forceImportant: boolean, withPill: boolean) => {
    if (drawnLabels >= maxLabels && !forceImportant) return;
    if (i < 0 || i >= sim.px.length || i >= count) return;
    const n = g.nodes[i];
    const sx = toScreenX(sim.px[i]);
    const sy = toScreenY(sim.py[i]);
    if (sx < -100 || sx > w + 100 || sy < -44 || sy > h + 44) return;

    const matchesSearch = searchMatchMask[i] === 1;
    const isFocus = i === focusIdx;
    const isDirect = directNeighbors?.has(i) ?? false;
    const isNeighbor = focusNeighbors?.has(i) ?? false;
    const isActiveFile = n.id === activeFileId;

    if (!forceImportant && !isFocus && !isNeighbor && !isActiveFile && sim.scale < 0.4 && n.degree < 3 && !q) return;

    const displayLabel =
      !isFocus && !withPill && sim.scale < 0.65 && n.label.length > 18
        ? `${n.label.slice(0, 16)}…`
        : n.label;
    const textW = withPill
      ? labelCtx.measureText(displayLabel).width
      : Math.min(165, Math.max(36, displayLabel.length * labelFontSize * 0.6));
    const padX = withPill ? 7 : 3;
    const boxW = textW + padX * 2;
    const boxH = labelFontSize + (withPill ? 7 : 4);
    const nodeScreenR = computeNodeScreenRadius(n.radius * (isFocus ? 1.24 : 1.0), sim.scale);
    const gap = nodeScreenR + 6;

    // Smart 4-quadrant outward placement: prefer placing labels away from center/edges
    // (right on right hemisphere, left on left hemisphere, above on top, below on bottom)
    // and fall back across all 4 slots so labels never pile up blindly under nodes.
    const wx = sim.px[i];
    const wy = sim.py[i];
    const slotRight: [number, number] = [sx + gap + boxW * 0.5, sy];
    const slotLeft: [number, number] = [sx - gap - boxW * 0.5, sy];
    const slotTop: [number, number] = [sx, sy - gap - boxH * 0.5];
    const slotBottom: [number, number] = [sx, sy + gap + boxH * 0.5];

    const candidates: Array<[number, number]> = isFocus
      ? [slotTop, slotRight, slotLeft, slotBottom]
      : Math.abs(wx) >= Math.abs(wy)
        ? wx >= 0
          ? [slotRight, slotTop, slotBottom, slotLeft]
          : [slotLeft, slotTop, slotBottom, slotRight]
        : wy <= 0
          ? [slotTop, slotRight, slotLeft, slotBottom]
          : [slotBottom, slotRight, slotLeft, slotTop];

    let cxLabel = candidates[0][0];
    let cyLabel = candidates[0][1];
    if (!isFocus) {
      let placed = false;
      for (let c = 0; c < candidates.length; c++) {
        const [tx, ty] = candidates[c];
        if (labelGrid.tryPlace(tx - boxW * 0.5, ty - boxH * 0.5, tx + boxW * 0.5, ty + boxH * 0.5)) {
          cxLabel = tx;
          cyLabel = ty;
          placed = true;
          break;
        }
      }
      if (!placed) return;
    }

    let alpha = 0.86;
    if (!matchesSearch) alpha = 0.14;
    else if (focusIdx !== -1 && !isFocus && !isNeighbor) alpha = 0.14;
    else if (isFocus || isDirect || isActiveFile) alpha = 1;

    labelCtx.globalAlpha = alpha;
    if (withPill) {
      labelCtx.fillStyle = hexWithAlpha(pal.sidebarBg, isFocus ? 0.96 : 0.9);
      drawRoundedRectPath(labelCtx, cxLabel - boxW * 0.5, cyLabel - boxH * 0.5, boxW, boxH, 4);
      labelCtx.fill();
      labelCtx.strokeStyle = isFocus ? hexWithAlpha(n.color, 0.85) : hexWithAlpha(pal.border, 0.65);
      labelCtx.lineWidth = isFocus ? 1.2 : 0.8;
      labelCtx.stroke();
    }
    labelCtx.font = `${isFocus ? 600 : 500} ${labelFontSize.toFixed(1)}px "${fontFamily}", monospace`;
    labelCtx.fillStyle = isFocus ? pal.text : n.kind === 'folder' ? n.color : pal.text;
    labelCtx.fillText(displayLabel, cxLabel, cyLabel);
    drawnLabels++;
  };

  if (focusIdx !== -1) tryDrawLabel(focusIdx, true, true);
  if (g.entryNodeId) {
    const entryIdx = g.idxMap.get(g.entryNodeId);
    if (entryIdx !== undefined && entryIdx !== focusIdx) {
      tryDrawLabel(entryIdx, true, true);
    }
  }
  if (activeFileId && activeFileId !== g.entryNodeId) {
    const activeIdx = g.idxMap.get(activeFileId);
    if (activeIdx !== undefined && activeIdx !== focusIdx) tryDrawLabel(activeIdx, true, focusIdx === -1);
  }
  if (!isMovingCamera && focusIdx !== -1 && directNeighbors && directNeighbors.size <= 14) {
    for (const nIdx of directNeighbors) {
      if (nIdx !== focusIdx) tryDrawLabel(nIdx, true, true);
    }
  }

  if (!isMovingCamera || count <= 60) {
    const order = sim.labelPriority;
    const orderLen = order.length === count ? count : 0;
    const capLabels = isMovingCamera ? Math.min(maxLabels, 24) : maxLabels;
    for (let k = 0; k < count && drawnLabels < capLabels; k++) {
      const idx = orderLen ? order[k] : k;
      if (idx === focusIdx) continue;
      if (focusIdx !== -1 && directNeighbors?.has(idx)) continue;
      tryDrawLabel(idx, false, false);
    }
  }

  for (let i = 0; i < count; i++) {
    if (i >= sim.px.length) break;
    const n = g.nodes[i];
    if (!n.collapsedChildCount) continue;
    const sx = toScreenX(sim.px[i]);
    const sy = toScreenY(sim.py[i]);
    if (sx < -30 || sx > w + 30 || sy < -30 || sy > h + 30) continue;
    const badge = `+${n.collapsedChildCount}`;
    labelCtx.font = `700 9px "${fontFamily}", system-ui, sans-serif`;
    const bw = Math.max(18, labelCtx.measureText(badge).width + 8);
    labelCtx.fillStyle = '#0F172A';
    drawRoundedRectPath(labelCtx, sx - bw * 0.5, sy - 7, bw, 14, 4);
    labelCtx.fill();
    labelCtx.strokeStyle = '#7DD3FC';
    labelCtx.lineWidth = 1;
    labelCtx.stroke();
    labelCtx.fillStyle = '#E0F2FE';
    labelCtx.fillText(badge, sx, sy);
  }

  if (hasPathHighlight && pathOrder.length > 0) {
    labelCtx.font = `700 9.5px "${fontFamily}", system-ui, sans-serif`;
    pathOrder.forEach((pid, stepIdx) => {
      const idx = g.idxMap.get(pid);
      if (idx === undefined || idx >= sim.px.length) return;
      const sx = toScreenX(sim.px[idx]);
      const sy = toScreenY(sim.py[idx]);
      labelCtx.fillStyle = '#0891B2';
      labelCtx.beginPath();
      labelCtx.arc(sx, sy, 8.5, 0, Math.PI * 2);
      labelCtx.fill();
      labelCtx.strokeStyle = '#E0F2FE';
      labelCtx.lineWidth = 1.2;
      labelCtx.stroke();
      labelCtx.fillStyle = '#FFFFFF';
      labelCtx.fillText(String(stepIdx + 1), sx, sy + 0.5);
    });
  }

  labelCtx.globalAlpha = 1;
}

export function createMinimapDrawer(minimapCanvasRef: MutableRefObject<HTMLCanvasElement | null>) {
  const minimapCacheCanvas = document.createElement('canvas');
  let minimapCacheSig = '';
  let lastMinimapFrameSig = '';
  let lastMinimapEl: HTMLCanvasElement | null = null;

  const invalidateStatic = () => {
    minimapCacheSig = '';
  };

  const syncIfNewlyMounted = (
    sim: GraphSimState,
    g: ActiveGraph,
    pal: ThemePalette,
    w: number,
    h: number,
    dpr: number,
    focusIdx: number
  ) => {
    if (minimapCanvasRef.current !== lastMinimapEl) {
      if (minimapCanvasRef.current) {
        lastMinimapFrameSig = '';
        draw(sim, g, pal, w, h, dpr, focusIdx, false);
      } else {
        lastMinimapEl = null;
      }
    }
  };

  const draw = (
    sim: GraphSimState,
    g: ActiveGraph,
    pal: ThemePalette,
    w: number,
    h: number,
    dpr: number,
    focusIdx: number,
    forceStaticRedraw: boolean
  ) => {
    const mm = minimapCanvasRef.current;
    const count = g.nodes.length;
    if (!mm || count === 0 || sim.px.length !== count) return;

    const mw = Math.max(140, Math.round(mm.clientWidth || 204));
    const mh = Math.max(72, Math.round(mm.clientHeight || 88));
    const targetW = Math.floor(mw * dpr);
    const targetH = Math.floor(mh * dpr);
    let sizeChanged = mm !== lastMinimapEl;
    lastMinimapEl = mm;
    if (mm.width !== targetW || mm.height !== targetH) {
      mm.width = targetW;
      mm.height = targetH;
      sizeChanged = true;
    }

    const frameSig = `${Math.round(sim.camX)}|${Math.round(sim.camY)}|${Math.round(sim.scale * 200)}|${focusIdx}|${pal.bg}|${targetW}|${targetH}`;
    if (!forceStaticRedraw && !sizeChanged && frameSig === lastMinimapFrameSig) return;
    lastMinimapFrameSig = frameSig;

    const b = sim.worldBounds;
    const spanX = Math.max(120, b.maxX - b.minX);
    const spanY = Math.max(100, b.maxY - b.minY);
    const mScale = Math.min((mw - 14) / spanX, (mh - 14) / spanY);
    const ox = (mw - spanX * mScale) * 0.5;
    const oy = (mh - spanY * mScale) * 0.5;
    const mx = (wx: number) => ox + (wx - b.minX) * mScale;
    const my = (wy: number) => oy + (wy - b.minY) * mScale;

    const staticSig = `${count}|${g.edges.length}|${pal.bg}|${Math.round(b.minX)}|${Math.round(b.maxX)}|${targetW}|${targetH}`;
    if (forceStaticRedraw || minimapCacheSig !== staticSig || minimapCacheCanvas.width !== targetW || minimapCacheCanvas.height !== targetH) {
      minimapCacheSig = staticSig;
      minimapCacheCanvas.width = targetW;
      minimapCacheCanvas.height = targetH;
      const sctx = minimapCacheCanvas.getContext('2d');
      if (sctx) {
        sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        sctx.clearRect(0, 0, mw, mh);

        const edgeStride = Math.max(1, Math.floor(g.edges.length / 600));
        sctx.strokeStyle = hexWithAlpha(pal.border, 0.36);
        sctx.lineWidth = 0.65;
        sctx.beginPath();
        for (let ei = 0; ei < g.edges.length; ei += edgeStride) {
          const e = g.edges[ei];
          if (e.fromIdx >= sim.px.length || e.toIdx >= sim.px.length) continue;
          sctx.moveTo(mx(sim.px[e.fromIdx]), my(sim.py[e.fromIdx]));
          sctx.lineTo(mx(sim.px[e.toIdx]), my(sim.py[e.toIdx]));
        }
        sctx.stroke();

        const nodeStride = Math.max(1, Math.floor(count / 900));
        const dotR = count > 220 ? 1.7 : 2.2;
        for (let i = 0; i < count; i += nodeStride) {
          sctx.fillStyle = g.nodes[i].color;
          sctx.beginPath();
          sctx.arc(mx(sim.px[i]), my(sim.py[i]), dotR, 0, Math.PI * 2);
          sctx.fill();
        }
      }
    }

    const mctx = mm.getContext('2d');
    if (!mctx) return;
    mctx.setTransform(1, 0, 0, 1, 0, 0);
    mctx.clearRect(0, 0, targetW, targetH);
    mctx.drawImage(minimapCacheCanvas, 0, 0);

    mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const accentStroke = pal.isLight ? 'rgba(2, 132, 199, 0.9)' : 'rgba(121, 192, 255, 0.85)';
    const accentFill = pal.isLight ? 'rgba(2, 132, 199, 0.12)' : 'rgba(121, 192, 255, 0.08)';
    if (focusIdx >= 0 && focusIdx < count) {
      mctx.fillStyle = pal.isLight ? '#0284C7' : '#79C0FF';
      mctx.beginPath();
      mctx.arc(mx(sim.px[focusIdx]), my(sim.py[focusIdx]), 2.8, 0, Math.PI * 2);
      mctx.fill();
    }

    const viewW = w / Math.max(0.015, sim.scale);
    const viewH = h / Math.max(0.015, sim.scale);
    mctx.strokeStyle = accentStroke;
    mctx.fillStyle = accentFill;
    mctx.lineWidth = 1;
    mctx.fillRect(mx(sim.camX - viewW * 0.5), my(sim.camY - viewH * 0.5), viewW * mScale, viewH * mScale);
    mctx.strokeRect(mx(sim.camX - viewW * 0.5), my(sim.camY - viewH * 0.5), viewW * mScale, viewH * mScale);
  };

  return { draw, syncIfNewlyMounted, invalidateStatic };
}
