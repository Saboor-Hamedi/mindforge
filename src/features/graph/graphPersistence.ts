/**
 * @file src/features/graph/graphPersistence.ts
 * @description Bounded per-workspace persistence for Knowledge Graph camera,
 * layout mode, color mode, pins, collapsed folders, and custom node positions,
 * plus crisp composite PNG and vector SVG snapshot exporters.
 */
import { GraphColorBy } from './graphAnalysis';
import { EDGE_COLORS, GraphEdge, GraphLayoutMode, GraphNode } from './graphTopology';

const STORAGE_KEY = 'mf_graph_state_v1';
const MAX_SAVED_WORKSPACES = 16;
const MAX_SAVED_POSITIONS = 600;

export interface SavedGraphPrefs {
  camX?: number;
  camY?: number;
  scale?: number;
  layoutMode?: GraphLayoutMode;
  colorBy?: GraphColorBy;
  sidebarOpen?: boolean;
  pinnedIds?: string[];
  collapsedFolderIds?: string[];
  positions?: Record<string, [number, number]>;
  updatedAt?: number;
}

type GraphPrefsMap = Record<string, SavedGraphPrefs>;

export function graphWorkspaceKey(rootPath?: string | null): string {
  const clean = (rootPath || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return clean || '__default__';
}

function readAllPrefs(): GraphPrefsMap {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as GraphPrefsMap) : {};
  } catch {
    return {};
  }
}

export function loadGraphPrefs(rootPath?: string | null): SavedGraphPrefs | null {
  if (typeof window === 'undefined') return null;
  const all = readAllPrefs();
  return all[graphWorkspaceKey(rootPath)] ?? null;
}

export function saveGraphPrefs(rootPath: string | null | undefined, prefs: SavedGraphPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    const all = readAllPrefs();
    const key = graphWorkspaceKey(rootPath);
    const trimmedPositions: Record<string, [number, number]> = {};
    if (prefs.positions) {
      let count = 0;
      for (const [id, coord] of Object.entries(prefs.positions)) {
        if (count >= MAX_SAVED_POSITIONS) break;
        if (Array.isArray(coord) && Number.isFinite(coord[0]) && Number.isFinite(coord[1])) {
          trimmedPositions[id] = [Math.round(coord[0] * 10) / 10, Math.round(coord[1] * 10) / 10];
          count++;
        }
      }
    }
    all[key] = {
      ...prefs,
      positions: Object.keys(trimmedPositions).length > 0 ? trimmedPositions : undefined,
      updatedAt: Date.now(),
    };
    const entries = Object.entries(all).sort((a, b) => (b[1].updatedAt ?? 0) - (a[1].updatedAt ?? 0));
    const bounded = Object.fromEntries(entries.slice(0, MAX_SAVED_WORKSPACES));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(bounded));
  } catch {
    // Ignore quota errors cleanly.
  }
}

function triggerDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/** Composite the 3 graph canvases over background color and download as PNG. */
export function exportGraphPng(args: {
  edgeCanvas: HTMLCanvasElement;
  glCanvas: HTMLCanvasElement;
  labelCanvas: HTMLCanvasElement;
  bgHex: string;
  filename?: string;
}): boolean {
  const { edgeCanvas, glCanvas, labelCanvas, bgHex, filename = 'knowledge-graph.png' } = args;
  const w = edgeCanvas.width;
  const h = edgeCanvas.height;
  if (w < 2 || h < 2) return false;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  if (!ctx) return false;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(edgeCanvas, 0, 0);
  ctx.drawImage(glCanvas, 0, 0);
  ctx.drawImage(labelCanvas, 0, 0);
  triggerDownload(out.toDataURL('image/png'), filename);
  return true;
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Export current graph topology & positions as a crisp standalone vector SVG. */
export function exportGraphSvg(args: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  px: Float32Array;
  py: Float32Array;
  bgHex: string;
  textHex: string;
  filename?: string;
}): boolean {
  const { nodes, edges, px, py, bgHex, textHex, filename = 'knowledge-graph.svg' } = args;
  if (nodes.length === 0 || px.length !== nodes.length) return false;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < nodes.length; i++) {
    if (px[i] < minX) minX = px[i];
    if (px[i] > maxX) maxX = px[i];
    if (py[i] < minY) minY = py[i];
    if (py[i] > maxY) maxY = py[i];
  }
  const pad = 80;
  const vx = Math.round(minX - pad);
  const vy = Math.round(minY - pad);
  const vw = Math.max(200, Math.round(maxX - minX + pad * 2));
  const vh = Math.max(200, Math.round(maxY - minY + pad * 2));

  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw}" height="${vh}" style="background:${escapeXml(bgHex)};font-family:system-ui,-apple-system,sans-serif">`,
  ];
  for (const e of edges) {
    const [r, g, b] = EDGE_COLORS[e.kind];
    const col = `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
    const op = e.kind === 'structure' ? '0.28' : '0.45';
    lines.push(
      `<line x1="${px[e.fromIdx].toFixed(1)}" y1="${py[e.fromIdx].toFixed(1)}" x2="${px[e.toIdx].toFixed(1)}" y2="${py[e.toIdx].toFixed(1)}" stroke="${col}" stroke-opacity="${op}" stroke-width="${e.kind === 'structure' ? 1 : 1.3}"/>`
    );
  }
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const x = px[i].toFixed(1);
    const y = py[i].toFixed(1);
    const r = Math.max(5, n.radius * 0.7).toFixed(1);
    lines.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${escapeXml(n.color)}" fill-opacity="0.95"/>`);
    lines.push(
      `<text x="${x}" y="${(py[i] + n.radius * 0.7 + 12).toFixed(1)}" fill="${escapeXml(textHex)}" font-size="10.5" text-anchor="middle">${escapeXml(n.label)}</text>`
    );
  }
  lines.push('</svg>');

  const blob = new Blob([lines.join('\n')], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  triggerDownload(url, filename);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
