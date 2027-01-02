/**
 * High-Scale Spatial Engine for MF Knowledge Graph
 *
 * - Flat typed-array Barnes-Hut Quadtree: O(N log N) force repulsion with zero per-frame object allocations.
 * - Spatial Hash Grid: O(1) constant-time hover & click picking for massive graphs.
 * - Viewport Frustum Culling helpers & Screen-Space Label Occupancy Grid for crisp non-overlapping LOD labels.
 */

export interface WorldRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const MAX_QUAD_DEPTH = 18;
const EMPTY_BODY = -1;
const INTERNAL_NODE = -2;

export class BarnesHutEngine {
  private cap = 0;
  private nodeCount = 0;
  private cx = new Float32Array(0);
  private cy = new Float32Array(0);
  private half = new Float32Array(0);
  private mass = new Float32Array(0);
  private comX = new Float32Array(0);
  private comY = new Float32Array(0);
  private body = new Int32Array(0);
  // 4 children per quadtree node: indices [node * 4 + 0..3]
  private children = new Int32Array(0);
  private stack = new Int32Array(256);

  private ensureCapacity(minCap: number): void {
    if (this.cap >= minCap) return;
    const nextCap = Math.max(256, minCap * 2);
    const resizeF = (old: Float32Array) => {
      const n = new Float32Array(nextCap);
      n.set(old);
      return n;
    };
    const resizeI = (old: Int32Array, mult = 1, fill = -1) => {
      const n = new Int32Array(nextCap * mult);
      n.fill(fill);
      n.set(old);
      return n;
    };
    this.cx = resizeF(this.cx);
    this.cy = resizeF(this.cy);
    this.half = resizeF(this.half);
    this.mass = resizeF(this.mass);
    this.comX = resizeF(this.comX);
    this.comY = resizeF(this.comY);
    this.body = resizeI(this.body, 1, EMPTY_BODY);
    this.children = resizeI(this.children, 4, -1);
    this.cap = nextCap;
  }

  private allocNode(cx: number, cy: number, half: number): number {
    const idx = this.nodeCount++;
    if (idx >= this.cap) {
      this.ensureCapacity(idx + 128);
    }
    this.cx[idx] = cx;
    this.cy[idx] = cy;
    this.half[idx] = half;
    this.mass[idx] = 0;
    this.comX[idx] = 0;
    this.comY[idx] = 0;
    this.body[idx] = EMPTY_BODY;
    const base = idx * 4;
    this.children[base] = -1;
    this.children[base + 1] = -1;
    this.children[base + 2] = -1;
    this.children[base + 3] = -1;
    return idx;
  }

  private insertBody(rootIdx: number, bodyIdx: number, bx: number, by: number, px: Float32Array, py: Float32Array): void {
    let curr = rootIdx;
    let depth = 0;

    while (depth < MAX_QUAD_DEPTH) {
      const existing = this.body[curr];
      if (existing === EMPTY_BODY) {
        this.body[curr] = bodyIdx;
        this.mass[curr] = 1;
        this.comX[curr] = bx;
        this.comY[curr] = by;
        return;
      }

      if (existing !== INTERNAL_NODE) {
        // Subdivide leaf if positions aren't identical; otherwise aggregate mass at leaf
        const ex = px[existing];
        const ey = py[existing];
        if (Math.abs(ex - bx) < 0.01 && Math.abs(ey - by) < 0.01) {
          const m = this.mass[curr] + 1;
          this.comX[curr] = (this.comX[curr] * this.mass[curr] + bx) / m;
          this.comY[curr] = (this.comY[curr] * this.mass[curr] + by) / m;
          this.mass[curr] = m;
          return;
        }
        this.body[curr] = INTERNAL_NODE;
        // Re-insert existing body into child quadrant
        const eq = (ex >= this.cx[curr] ? 1 : 0) | (ey >= this.cy[curr] ? 2 : 0);
        const childHalf = this.half[curr] * 0.5;
        const ecx = this.cx[curr] + (eq & 1 ? childHalf : -childHalf);
        const ecy = this.cy[curr] + (eq & 2 ? childHalf : -childHalf);
        const eChild = this.allocNode(ecx, ecy, childHalf);
        this.children[curr * 4 + eq] = eChild;
        this.body[eChild] = existing;
        this.mass[eChild] = 1;
        this.comX[eChild] = ex;
        this.comY[eChild] = ey;
      }

      // Route new body into child quadrant
      const q = (bx >= this.cx[curr] ? 1 : 0) | (by >= this.cy[curr] ? 2 : 0);
      const slot = curr * 4 + q;
      let next = this.children[slot];
      if (next === -1) {
        const childHalf = this.half[curr] * 0.5;
        const ncx = this.cx[curr] + (q & 1 ? childHalf : -childHalf);
        const ncy = this.cy[curr] + (q & 2 ? childHalf : -childHalf);
        next = this.allocNode(ncx, ncy, childHalf);
        this.children[slot] = next;
      }
      curr = next;
      depth++;
    }

    // Max depth fallback: aggregate mass cleanly
    const m = this.mass[curr] + 1;
    this.comX[curr] = (this.comX[curr] * this.mass[curr] + bx) / m;
    this.comY[curr] = (this.comY[curr] * this.mass[curr] + by) / m;
    this.mass[curr] = m;
  }

  /**
   * Computes O(N log N) Barnes-Hut repulsive forces and accumulates into vx/vy.
   */
  public applyRepulsion(
    px: Float32Array,
    py: Float32Array,
    vx: Float32Array,
    vy: Float32Array,
    radii: Float32Array,
    count: number,
    strength: number,
    minGapExtra: number,
    theta: number,
    forceScale: number
  ): void {
    if (count < 2) return;

    // 1. Compute bounding square
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < count; i++) {
      const x = px[i];
      const y = py[i];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }

    const span = Math.max(64, maxX - minX, maxY - minY);
    const rootHalf = span * 0.52 + 8;
    const rootCx = (minX + maxX) * 0.5;
    const rootCy = (minY + maxY) * 0.5;

    this.nodeCount = 0;
    this.ensureCapacity(Math.max(256, count * 3));
    const root = this.allocNode(rootCx, rootCy, rootHalf);

    // 2. Insert all bodies
    for (let i = 0; i < count; i++) {
      this.insertBody(root, i, px[i], py[i], px, py);
    }

    // 3. Bottom-up center-of-mass aggregation (children always have higher index than parents)
    for (let q = this.nodeCount - 1; q >= 0; q--) {
      if (this.body[q] !== INTERNAL_NODE) continue;
      const base = q * 4;
      let totalM = 0;
      let wx = 0;
      let wy = 0;
      for (let c = 0; c < 4; c++) {
        const ch = this.children[base + c];
        if (ch !== -1) {
          const cm = this.mass[ch];
          if (cm > 0) {
            totalM += cm;
            wx += this.comX[ch] * cm;
            wy += this.comY[ch] * cm;
          }
        }
      }
      if (totalM > 0) {
        this.mass[q] = totalM;
        this.comX[q] = wx / totalM;
        this.comY[q] = wy / totalM;
      }
    }

    // 4. Iterative tree walk per body
    const theta2 = theta * theta;
    if (this.stack.length < MAX_QUAD_DEPTH * 4 + 32) {
      this.stack = new Int32Array(MAX_QUAD_DEPTH * 4 + 32);
    }
    const stack = this.stack;

    for (let i = 0; i < count; i++) {
      const xi = px[i];
      const yi = py[i];
      const ri = radii[i];
      let fxSum = 0;
      let fySum = 0;

      let sp = 0;
      stack[sp++] = root;

      while (sp > 0) {
        const q = stack[--sp];
        const m = this.mass[q];
        if (m === 0) continue;

        const b = this.body[q];
        if (b === i && m <= 1) continue;

        let dx = xi - this.comX[q];
        let dy = yi - this.comY[q];
        let d2 = dx * dx + dy * dy;

        if (b !== INTERNAL_NODE) {
          if (d2 < 1) {
            // Deterministic tiny jitter prevents coincident node lock
            dx = ((i & 1) ? 0.6 : -0.6);
            dy = ((i & 2) ? -0.6 : 0.6);
            d2 = 0.72;
          }
          const d = Math.sqrt(d2);
          const otherR = b >= 0 ? radii[b] : 8;
          const minGap = ri + otherR + minGapExtra;
          const rep =
            d < minGap
              ? (minGap - d) * 0.24 + (strength * m) / d2
              : (strength * m) / d2;
          const invD = 1 / d;
          fxSum += dx * invD * rep;
          fySum += dy * invD * rep;
        } else {
          const size = this.half[q] * 2;
          if (size * size < theta2 * d2) {
            const d = Math.sqrt(d2);
            const rep = (strength * m) / (d2 + 12);
            const invD = 1 / d;
            fxSum += dx * invD * rep;
            fySum += dy * invD * rep;
          } else {
            const base = q * 4;
            const c0 = this.children[base];
            const c1 = this.children[base + 1];
            const c2 = this.children[base + 2];
            const c3 = this.children[base + 3];
            if (c0 !== -1) stack[sp++] = c0;
            if (c1 !== -1) stack[sp++] = c1;
            if (c2 !== -1) stack[sp++] = c2;
            if (c3 !== -1) stack[sp++] = c3;
          }
        }
      }

      vx[i] += fxSum * forceScale;
      vy[i] += fySum * forceScale;
    }
  }
}

/**
 * Computes a node's rendered solid-disc radius in CSS pixels for a given camera scale.
 * Uses a balanced sub-linear zoom curve so large graphs at overview zoom (e.g. 9%–25%)
 * read as crisp, airy, non-overlapping constellations instead of bloated stacked discs,
 * while remaining comfortable and tactile to click up close.
 */
export function computeNodeScreenRadius(baseRadius: number, scale: number): number {
  const safeScale = Math.max(0.03, scale);
  const raw = baseRadius * Math.pow(safeScale, 0.52) * 1.05;
  return Math.max(2.6, Math.min(28, raw));
}

/**
 * O(1) Spatial Hash Grid for instant pointer hit-testing on graphs of any size.
 */
export class SpatialHashGrid {
  private readonly cellSize: number;
  private readonly invCell: number;
  private readonly buckets = new Map<number, number[]>();
  public dirty = true;

  constructor(cellSize = 84) {
    this.cellSize = cellSize;
    this.invCell = 1 / cellSize;
  }

  private hashCell(gx: number, gy: number): number {
    return ((gx + 32768) & 0xffff) * 65536 + ((gy + 32768) & 0xffff);
  }

  public rebuild(px: Float32Array, py: Float32Array, count: number): void {
    this.buckets.clear();
    const inv = this.invCell;
    for (let i = 0; i < count; i++) {
      const gx = Math.floor(px[i] * inv);
      const gy = Math.floor(py[i] * inv);
      const key = this.hashCell(gx, gy);
      let list = this.buckets.get(key);
      if (!list) {
        list = [];
        this.buckets.set(key, list);
      }
      list.push(i);
    }
    this.dirty = false;
  }

  public pickNearest(
    wx: number,
    wy: number,
    px: Float32Array,
    py: Float32Array,
    radii: Float32Array,
    scale: number
  ): number {
    const inv = this.invCell;
    const safeScale = Math.max(0.02, scale);
    const padWorld = 10 / safeScale;
    const maxVisualWorldR = computeNodeScreenRadius(24, safeScale) / safeScale;
    const maxHitWorld = maxVisualWorldR + padWorld;
    const searchCells = Math.max(1, Math.ceil(maxHitWorld * inv));

    // When zoomed out, a flat typed-array scan beats inspecting dozens of hash buckets
    // and guarantees 100% hit accuracy for every visible node.
    const count = Math.min(px.length, py.length, radii.length);
    if (searchCells >= 3 && count <= 2500) {
      let best = -1;
      let bestScore = Infinity;
      for (let i = 0; i < count; i++) {
        const dx = px[i] - wx;
        const dy = py[i] - wy;
        const visualWorldR = computeNodeScreenRadius(radii[i], safeScale) / safeScale;
        const hitR = visualWorldR + padWorld;
        if (Math.abs(dx) > hitR || Math.abs(dy) > hitR) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 <= hitR * hitR) {
          const score = Math.sqrt(d2) - visualWorldR * 0.4;
          if (score < bestScore) {
            best = i;
            bestScore = score;
          }
        }
      }
      return best;
    }

    const clampedCells = Math.min(8, searchCells);
    const cgx = Math.floor(wx * inv);
    const cgy = Math.floor(wy * inv);

    let best = -1;
    let bestScore = Infinity;

    for (let ox = -clampedCells; ox <= clampedCells; ox++) {
      for (let oy = -clampedCells; oy <= clampedCells; oy++) {
        const list = this.buckets.get(this.hashCell(cgx + ox, cgy + oy));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const i = list[k];
          const dx = px[i] - wx;
          const dy = py[i] - wy;
          const d2 = dx * dx + dy * dy;
          const visualWorldR = computeNodeScreenRadius(radii[i], safeScale) / safeScale;
          const hitR = visualWorldR + padWorld;
          if (d2 <= hitR * hitR) {
            const score = Math.sqrt(d2) - visualWorldR * 0.4;
            if (score < bestScore) {
              best = i;
              bestScore = score;
            }
          }
        }
      }
    }
    return best;
  }
}

/**
 * Fast 2D screen-space occupancy grid so rendered graph labels never collide.
 */
export class LabelOccupancyGrid {
  private cols = 0;
  private rows = 0;
  private readonly cellW = 14;
  private readonly cellH = 14;
  private grid = new Uint8Array(0);

  public reset(width: number, height: number): void {
    this.cols = Math.max(1, Math.ceil(width / this.cellW));
    this.rows = Math.max(1, Math.ceil(height / this.cellH));
    const needed = this.cols * this.rows;
    if (this.grid.length < needed) {
      this.grid = new Uint8Array(needed);
    } else {
      this.grid.fill(0, 0, needed);
    }
  }

  public tryPlace(x0: number, y0: number, x1: number, y1: number): boolean {
    const c0 = Math.max(0, Math.floor(x0 / this.cellW));
    const c1 = Math.min(this.cols - 1, Math.floor(x1 / this.cellW));
    const r0 = Math.max(0, Math.floor(y0 / this.cellH));
    const r1 = Math.min(this.rows - 1, Math.floor(y1 / this.cellH));
    if (c0 > c1 || r0 > r1) return false;

    const cols = this.cols;
    for (let r = r0; r <= r1; r++) {
      const rowOff = r * cols;
      for (let c = c0; c <= c1; c++) {
        if (this.grid[rowOff + c] !== 0) return false;
      }
    }
    for (let r = r0; r <= r1; r++) {
      const rowOff = r * cols;
      for (let c = c0; c <= c1; c++) {
        this.grid[rowOff + c] = 1;
      }
    }
    return true;
  }
}

/**
 * Axis-aligned bounding box check for segment vs frustum culling.
 */
export function isSegmentInFrustum(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  view: WorldRect
): boolean {
  if (x0 < view.minX && x1 < view.minX) return false;
  if (x0 > view.maxX && x1 > view.maxX) return false;
  if (y0 < view.minY && y1 < view.minY) return false;
  if (y0 > view.maxY && y1 > view.maxY) return false;
  return true;
}
