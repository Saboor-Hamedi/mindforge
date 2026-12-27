import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  Compass,
  Crosshair,
  GitBranch,
  Layers,
  Maximize2,
  Orbit,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CodeLanguage, FileWithPath, ThemePalette, WorkspaceNode } from '../types';
import { hexWithAlpha } from '../data/themes';
import {
  buildNodePath,
  extractFileSymbols,
  extractFileWikilinks,
  getLanguageBadge,
  resolveFileWikilink,
} from '../utils/workspace';
import { filterVisibleFiles, filterVisibleNodes } from '../utils/excludeFilter';
import {
  BarnesHutEngine,
  isSegmentInFrustum,
  LabelOccupancyGrid,
  SpatialHashGrid,
  WorldRect,
} from '../utils/graphSpatial';

type GraphNodeKind = 'folder' | 'file' | 'table';
type GraphEdgeKind = 'structure' | 'import' | 'symbol' | 'wikilink' | 'sql';
type GraphLayoutMode = 'force' | 'radial' | 'hierarchy';

interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  path: string;
  color: string;
  rgb: [number, number, number];
  radius: number;
  file?: FileWithPath;
  language?: CodeLanguage;
  parentId?: string | null;
  lineCount?: number;
  degree: number;
  inDegree: number;
  outDegree: number;
}

interface GraphEdge {
  id: string;
  from: string;
  to: string;
  fromIdx: number;
  toIdx: number;
  kind: GraphEdgeKind;
  relation: string;
  curveOffset: number;
}

interface KnowledgeGraphViewProps {
  nodes: WorkspaceNode[];
  files: FileWithPath[];
  activeFileId: string | null;
  excludePatterns?: string[];
  palette: ThemePalette;
  fontFamily: string;
  onOpenFile: (id: string) => void;
  onOpenFolder?: (folderId: string) => void;
  onClose: () => void;
}

const SQL_STOPWORDS = new Set([
  'select', 'where', 'values', 'set', 'from', 'join', 'inner', 'left', 'right',
  'outer', 'full', 'cross', 'on', 'as', 'and', 'or', 'not', 'null', 'true',
  'false', 'lateral', 'unnest', 'generate_series', 'dual', 'table', 'view',
  'index', 'if', 'exists', 'only',
]);

const SYMBOL_STOPWORDS = new Set([
  'main', 'init', 'index', 'run', 'get', 'set', 'data', 'item', 'items', 'list',
  'dict', 'value', 'result', 'config', 'settings', 'test', 'utils', 'helper',
]);

const EDGE_LABELS: Record<GraphEdgeKind, string> = {
  structure: 'Folders',
  import: 'Imports',
  symbol: 'Calls',
  wikilink: 'Links',
  sql: 'Schema',
};

const EDGE_COLORS: Record<GraphEdgeKind, [number, number, number]> = {
  structure: [0.55, 0.62, 0.72],
  import: [0.38, 0.65, 0.98],
  symbol: [0.68, 0.54, 0.98],
  wikilink: [0.96, 0.25, 0.37],
  sql: [0.18, 0.83, 0.75],
};

function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [0.95, 0.25, 0.37];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function stripExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

function resolveImportTarget(
  specifier: string,
  sourceFile: FileWithPath,
  files: FileWithPath[]
): FileWithPath | undefined {
  const clean = specifier.trim().replace(/['"`]/g, '');
  if (!clean) return undefined;

  if (clean.startsWith('.')) {
    const baseParts = sourceFile.path.split('/').slice(0, -1);
    const relParts = clean.split('/');
    for (const part of relParts) {
      if (part === '.' || part === '') continue;
      if (part === '..') baseParts.pop();
      else baseParts.push(part);
    }
    const resolvedPath = baseParts.join('/').toLowerCase();
    const match = files.find(
      (f) =>
        f.id !== sourceFile.id &&
        (f.path.toLowerCase() === resolvedPath ||
          stripExt(f.path).toLowerCase() === resolvedPath ||
          stripExt(f.path).toLowerCase() === `${resolvedPath}/index`)
    );
    if (match) return match;
  }

  const slashForm = clean.replace(/\./g, '/').toLowerCase();
  const lastSeg = slashForm.split('/').pop() ?? slashForm;
  return files.find((f) => {
    if (f.id === sourceFile.id) return false;
    const lp = f.path.toLowerCase();
    const lpNoExt = stripExt(f.path).toLowerCase();
    return (
      lp === clean.toLowerCase() ||
      lpNoExt === slashForm ||
      lpNoExt.endsWith(`/${slashForm}`) ||
      f.name.toLowerCase() === clean.toLowerCase() ||
      stripExt(f.name).toLowerCase() === lastSeg
    );
  });
}

function extractImports(file: FileWithPath): string[] {
  const specs = new Set<string>();
  const content = file.content;
  if (file.language === 'typescript' || file.language === 'javascript') {
    const esRe = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
    const reqRe = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
    let m: RegExpExecArray | null;
    while ((m = esRe.exec(content)) !== null) specs.add(m[1]);
    while ((m = reqRe.exec(content)) !== null) specs.add(m[1]);
  } else if (file.language === 'python') {
    const fromRe = /^\s*from\s+([A-Za-z0-9_.]+)\s+import\b/gm;
    const impRe = /^\s*import\s+([A-Za-z0-9_.,\s]+)/gm;
    let m: RegExpExecArray | null;
    while ((m = fromRe.exec(content)) !== null) specs.add(m[1]);
    while ((m = impRe.exec(content)) !== null) {
      m[1]
        .split(',')
        .map((s) => s.trim().split(/\s+/)[0])
        .filter(Boolean)
        .forEach((s) => specs.add(s));
    }
  } else if (file.language === 'lua') {
    const luaRe = /require\s*\(?\s*['"]([^'"]+)['"]\s*\)?/g;
    let m: RegExpExecArray | null;
    while ((m = luaRe.exec(content)) !== null) specs.add(m[1]);
  } else if (file.language === 'css') {
    const cssRe = /@import\s+(?:url\()?['"]([^'"]+)['"]\)?/g;
    let m: RegExpExecArray | null;
    while ((m = cssRe.exec(content)) !== null) specs.add(m[1]);
  }
  return Array.from(specs);
}

function extractExportedSymbolNames(file: FileWithPath): string[] {
  const names = new Set<string>();
  const content = file.content;
  let m: RegExpExecArray | null;
  if (file.language === 'python') {
    const rx = /^(?:class|def|async\s+def)\s+([A-Za-z_][A-Za-z0-9_]{3,})/gm;
    while ((m = rx.exec(content)) !== null) {
      if (!m[1].startsWith('_') && !SYMBOL_STOPWORDS.has(m[1].toLowerCase())) names.add(m[1]);
    }
  } else if (file.language === 'typescript' || file.language === 'javascript') {
    const rx = /\bexport\s+(?:async\s+)?(?:function|class|const|interface|type)\s+([A-Za-z_][A-Za-z0-9_]{3,})/g;
    while ((m = rx.exec(content)) !== null) {
      if (!SYMBOL_STOPWORDS.has(m[1].toLowerCase())) names.add(m[1]);
    }
  }
  return Array.from(names);
}

function extractSqlTables(content: string): Array<{ table: string; relation: 'defines' | 'queries' }> {
  const found = new Map<string, 'defines' | 'queries'>();
  const cleanSql = content.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ');
  const defRe =
    /CREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMP(?:ORARY)?\s+)?(?:TABLE|VIEW)\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][A-Za-z0-9_."`]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = defRe.exec(cleanSql)) !== null) {
    const raw = m[1].replace(/["`]/g, '').split('.').pop() ?? '';
    const key = raw.toLowerCase();
    if (key.length > 1 && !SQL_STOPWORDS.has(key)) found.set(key, 'defines');
  }
  const refRe = /\b(?:FROM|JOIN|INTO|UPDATE)\s+([A-Za-z_][A-Za-z0-9_."`]*)/gi;
  while ((m = refRe.exec(cleanSql)) !== null) {
    const raw = m[1].replace(/["`]/g, '').split('.').pop() ?? '';
    const key = raw.toLowerCase();
    if (key.length > 1 && !SQL_STOPWORDS.has(key) && !found.has(key)) found.set(key, 'queries');
  }
  return Array.from(found.entries()).map(([table, relation]) => ({ table, relation }));
}

function summarizeProjectProfile(files: FileWithPath[]): { title: string; subtitle: string } {
  const counts = new Map<CodeLanguage, number>();
  for (const f of files) {
    counts.set(f.language, (counts.get(f.language) ?? 0) + 1);
  }
  const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  const pretty: Record<CodeLanguage, string> = {
    python: 'Python',
    typescript: 'TypeScript',
    javascript: 'JavaScript',
    sql: 'SQL',
    lua: 'Lua',
    css: 'CSS',
    markdown: 'Docs',
    json: 'JSON',
    html: 'HTML',
    rust: 'Rust',
    bash: 'Shell',
    text: 'Text',
  };

  if (sorted.length === 0) {
    return { title: 'Empty Workspace', subtitle: 'Add files to explore your architecture' };
  }
  const top = sorted
    .filter(([lang]) => lang !== 'json' && lang !== 'text')
    .slice(0, 3)
    .map(([lang]) => pretty[lang]);
  const stackLabel = top.length > 0 ? top.join(' · ') : pretty[sorted[0][0]];
  return {
    title: `${stackLabel} Architecture`,
    subtitle: `${files.length} file${files.length === 1 ? '' : 's'}`,
  };
}

// Evaluate quadratic Bezier point at t in [0, 1]
function evalQuadBezier(
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  t: number
): [number, number] {
  const mt = 1 - t;
  return [mt * mt * x0 + 2 * mt * t * cx + t * t * x1, mt * mt * y0 + 2 * mt * t * cy + t * t * y1];
}

function computeControlPoint(x0: number, y0: number, x1: number, y1: number, curveOffset: number): [number, number] {
  const mx = (x0 + x1) * 0.5;
  const my = (y0 + y1) * 0.5;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.max(1, Math.hypot(dx, dy));
  const bend = Math.min(48, len * 0.14) * curveOffset;
  return [mx - (dy / len) * bend, my + (dx / len) * bend];
}

// ── WEBGL SHADER SOURCES (Anti-aliased SDF nodes + directional energy pulses) ──
const NODE_VERT = `
  attribute vec2 a_pos;
  attribute float a_size;
  attribute vec4 a_color;
  attribute float a_glow;
  attribute float a_pinned;
  uniform vec2 u_res;
  uniform vec2 u_cam;
  uniform float u_scale;
  uniform float u_dpr;
  varying vec4 v_color;
  varying float v_glow;
  varying float v_pinned;
  void main() {
    vec2 screen = (a_pos - u_cam) * u_scale + u_res * 0.5;
    vec2 clip = (screen / u_res) * 2.0 - 1.0;
    gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
    gl_PointSize = max(7.0, a_size * u_scale * u_dpr * 2.75);
    v_color = a_color;
    v_glow = a_glow;
    v_pinned = a_pinned;
  }
`;

const NODE_FRAG = `
  precision mediump float;
  varying vec4 v_color;
  varying float v_glow;
  varying float v_pinned;
  void main() {
    vec2 p = gl_PointCoord - vec2(0.5);
    float d = length(p);
    if (d > 0.5) discard;

    // Soft outer atmospheric bloom
    float halo = smoothstep(0.5, 0.16, d) * (0.14 + 0.38 * v_glow);
    // Crisp SDF solid core
    float core = 1.0 - smoothstep(0.22, 0.255, d);
    // Subtle orbital selection/pinned ring
    float ringBoost = max(v_glow, v_pinned * 0.9);
    float ring = smoothstep(0.29, 0.315, d) * (1.0 - smoothstep(0.34, 0.365, d)) * ringBoost * 0.9;
    // Inner specular pin dot
    float innerDot = (1.0 - smoothstep(0.06, 0.09, d)) * v_pinned * 0.85;

    float alpha = clamp((halo + core + ring) * v_color.a, 0.0, 1.0);
    vec3 rgb = mix(v_color.rgb, vec3(1.0), ring * 0.5 + core * 0.14 * v_glow + innerDot * 0.8);
    gl_FragColor = vec4(rgb, alpha);
  }
`;

const PULSE_VERT = `
  attribute vec2 a_pos;
  attribute float a_size;
  attribute vec4 a_color;
  uniform vec2 u_res;
  uniform vec2 u_cam;
  uniform float u_scale;
  uniform float u_dpr;
  varying vec4 v_color;
  void main() {
    vec2 screen = (a_pos - u_cam) * u_scale + u_res * 0.5;
    vec2 clip = (screen / u_res) * 2.0 - 1.0;
    gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
    gl_PointSize = max(4.0, a_size * u_scale * u_dpr * 2.2);
    v_color = a_color;
  }
`;

const PULSE_FRAG = `
  precision mediump float;
  varying vec4 v_color;
  void main() {
    vec2 p = gl_PointCoord - vec2(0.5);
    float d = length(p);
    if (d > 0.5) discard;
    float glow = smoothstep(0.5, 0.0, d);
    float core = 1.0 - smoothstep(0.14, 0.28, d);
    vec3 rgb = mix(v_color.rgb, vec3(1.0), core * 0.72);
    gl_FragColor = vec4(rgb, clamp((glow * 0.55 + core * 0.75) * v_color.a, 0.0, 1.0));
  }
`;

// High-throughput GPU batched gl.LINES shader for massive-scale edge rendering
const EDGE_VERT = `
  attribute vec2 a_pos;
  attribute vec4 a_color;
  uniform vec2 u_res;
  uniform vec2 u_cam;
  uniform float u_scale;
  varying vec4 v_color;
  void main() {
    vec2 screen = (a_pos - u_cam) * u_scale + u_res * 0.5;
    vec2 clip = (screen / u_res) * 2.0 - 1.0;
    gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
    v_color = a_color;
  }
`;

const EDGE_FRAG = `
  precision mediump float;
  varying vec4 v_color;
  void main() {
    gl_FragColor = v_color;
  }
`;

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function createProgram(gl: WebGLRenderingContext, vertSrc: string, fragSrc: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

export const KnowledgeGraphView: React.FC<KnowledgeGraphViewProps> = ({
  nodes,
  files,
  activeFileId,
  excludePatterns = [],
  palette,
  fontFamily,
  onOpenFile,
  onOpenFolder,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [disabledLayers, setDisabledLayers] = useState<Set<GraphEdgeKind>>(new Set());
  const [layoutMode, setLayoutMode] = useState<GraphLayoutMode>('force');
  const [flowEnabled, setFlowEnabled] = useState(true);
  const [showHulls, setShowHulls] = useState(true);
  const [hopDepth, setHopDepth] = useState<1 | 2>(1);
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(new Set());
  const [resetTick, setResetTick] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const edgeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const visibleNodes = useMemo(() => filterVisibleNodes(nodes, excludePatterns), [nodes, excludePatterns]);
  const visibleFiles = useMemo(() => filterVisibleFiles(files, excludePatterns), [files, excludePatterns]);
  const projectProfile = useMemo(() => summarizeProjectProfile(visibleFiles), [visibleFiles]);

  // Extract ONLY real relationships present in THIS project
  const fullTopology = useMemo(() => {
    const nodeList: GraphNode[] = [];
    const nodeIndex = new Map<string, number>();
    const rawEdges: Array<{ from: string; to: string; kind: GraphEdgeKind; relation: string }> = [];
    const edgeDedupe = new Set<string>();

    const addNode = (node: GraphNode) => {
      if (nodeIndex.has(node.id)) return;
      nodeIndex.set(node.id, nodeList.length);
      nodeList.push(node);
    };

    const addEdge = (from: string, to: string, kind: GraphEdgeKind, relation: string) => {
      if (from === to) return;
      const key = `${from}->${to}:${kind}`;
      if (edgeDedupe.has(key)) return;
      edgeDedupe.add(key);
      rawEdges.push({ from, to, kind, relation });
    };

    const visibleNodeIdSet = new Set(visibleNodes.map((n) => n.id));
    const folderColor = hexToRgb01(palette.highlight);

    // 1. Folders
    for (const n of visibleNodes) {
      if (n.kind !== 'folder') continue;
      addNode({
        id: n.id,
        kind: 'folder',
        label: n.name,
        path: buildNodePath(n.id, nodes),
        color: palette.highlight,
        rgb: folderColor,
        radius: 13,
        parentId: n.parentId && visibleNodeIdSet.has(n.parentId) ? n.parentId : null,
        degree: 0,
        inDegree: 0,
        outDegree: 0,
      });
    }

    // 2. Files
    for (const f of visibleFiles) {
      const badge = getLanguageBadge(f.language);
      addNode({
        id: f.id,
        kind: 'file',
        label: f.name,
        path: f.path,
        color: badge.color,
        rgb: hexToRgb01(badge.color),
        radius: 11,
        file: f,
        language: f.language,
        parentId: f.parentId && visibleNodeIdSet.has(f.parentId) ? f.parentId : null,
        lineCount: f.content.split('\n').length,
        degree: 0,
        inDegree: 0,
        outDegree: 0,
      });
    }

    // 3. Structure edges (folder -> children)
    for (const node of nodeList) {
      if (node.parentId && nodeIndex.has(node.parentId)) {
        addEdge(node.parentId, node.id, 'structure', 'contains');
      }
    }

    // Build global exported symbol map for cross-file call detection
    const symbolOwner = new Map<string, FileWithPath>();
    for (const f of visibleFiles) {
      for (const sym of extractExportedSymbolNames(f)) {
        if (!symbolOwner.has(sym)) symbolOwner.set(sym, f);
      }
    }

    // 4. Real code imports, cross-file symbol references, wikilinks, and SQL tables
    const sqlRgb: [number, number, number] = [0.18, 0.83, 0.75];
    for (const f of visibleFiles) {
      const importedIds = new Set<string>();
      for (const spec of extractImports(f)) {
        const target = resolveImportTarget(spec, f, visibleFiles);
        if (target && nodeIndex.has(target.id)) {
          importedIds.add(target.id);
          addEdge(f.id, target.id, 'import', `imports ${spec}`);
        }
      }

      // Cross-file symbol calls (only for symbols not already linked by import)
      if (f.language === 'python' || f.language === 'typescript' || f.language === 'javascript') {
        const usedTargets = new Map<string, string>();
        for (const [sym, owner] of symbolOwner) {
          if (owner.id === f.id || importedIds.has(owner.id)) continue;
          if (f.content.includes(sym)) {
            const rx = new RegExp(`\\b${sym}\\b`);
            if (rx.test(f.content) && !usedTargets.has(owner.id)) {
              usedTargets.set(owner.id, sym);
            }
          }
        }
        for (const [targetId, sym] of usedTargets) {
          if (nodeIndex.has(targetId)) {
            addEdge(f.id, targetId, 'symbol', `uses ${sym}`);
          }
        }
      }

      for (const link of extractFileWikilinks(f.content, f.language, true)) {
        const target = resolveFileWikilink(link.target, visibleFiles);
        if (target && nodeIndex.has(target.id)) {
          addEdge(f.id, target.id, 'wikilink', link.inComment ? 'comment link' : 'doc link');
        }
      }

      if (f.language === 'sql') {
        for (const { table, relation } of extractSqlTables(f.content)) {
          const tableId = `sql:${table}`;
          addNode({
            id: tableId,
            kind: 'table',
            label: table,
            path: `schema.${table}`,
            color: '#2DD4BF',
            rgb: sqlRgb,
            radius: 10,
            degree: 0,
            inDegree: 0,
            outDegree: 0,
          });
          addEdge(f.id, tableId, 'sql', relation);
        }
      }
    }

    const availableKinds = new Set<GraphEdgeKind>();
    for (const e of rawEdges) availableKinds.add(e.kind);

    return { nodeList, nodeIndex, rawEdges, availableKinds };
  }, [visibleNodes, visibleFiles, nodes, palette.highlight]);

  // Apply user's active layer toggles & compute neighbor graphs + curve offsets
  const graph = useMemo(() => {
    const showFolders = !disabledLayers.has('structure');
    const showSql = !disabledLayers.has('sql');

    const activeNodes = fullTopology.nodeList
      .filter((n) => {
        if (n.kind === 'folder' && !showFolders) return false;
        if (n.kind === 'table' && !showSql) return false;
        return true;
      })
      .map((n) => ({ ...n, degree: 0, inDegree: 0, outDegree: 0 }));

    const idxMap = new Map<string, number>();
    activeNodes.forEach((n, i) => idxMap.set(n.id, i));

    const pairCounts = new Map<string, number>();
    const activeEdges: GraphEdge[] = [];
    for (const e of fullTopology.rawEdges) {
      if (disabledLayers.has(e.kind)) continue;
      const fi = idxMap.get(e.from);
      const ti = idxMap.get(e.to);
      if (fi === undefined || ti === undefined) continue;
      const pairKey = fi < ti ? `${fi}:${ti}` : `${ti}:${fi}`;
      const seen = pairCounts.get(pairKey) ?? 0;
      pairCounts.set(pairKey, seen + 1);
      // Slight graceful curve for semantic edges, alternating offset if multiple edges connect same pair
      const curveOffset =
        e.kind === 'structure'
          ? 0.22
          : seen === 0
            ? fi < ti
              ? 0.72
              : -0.72
            : (seen % 2 === 1 ? -1 : 1) * (1.1 + seen * 0.35);

      activeEdges.push({
        id: `${e.from}->${e.to}:${e.kind}`,
        from: e.from,
        to: e.to,
        fromIdx: fi,
        toIdx: ti,
        kind: e.kind,
        relation: e.relation,
        curveOffset,
      });
      activeNodes[fi].degree++;
      activeNodes[fi].outDegree++;
      activeNodes[ti].degree++;
      activeNodes[ti].inDegree++;
    }

    for (const n of activeNodes) {
      if (n.kind === 'file') {
        n.radius = Math.min(18, 8.8 + Math.min(5.2, n.degree * 1.15) + Math.min(4, (n.lineCount ?? 0) / 100));
      } else if (n.kind === 'folder') {
        n.radius = Math.min(19, 11.8 + Math.min(6, n.degree * 0.85));
      }
    }

    const neighborSets = activeNodes.map(() => new Set<number>());
    const twoHopSets = activeNodes.map(() => new Set<number>());
    for (const e of activeEdges) {
      neighborSets[e.fromIdx].add(e.toIdx);
      neighborSets[e.toIdx].add(e.fromIdx);
    }
    for (let i = 0; i < activeNodes.length; i++) {
      for (const n1 of neighborSets[i]) {
        twoHopSets[i].add(n1);
        for (const n2 of neighborSets[n1]) {
          if (n2 !== i) twoHopSets[i].add(n2);
        }
      }
    }

    // Folder cluster membership for translucent group hulls
    const clusters: Array<{ folderIdx: number; label: string; rgb: [number, number, number]; members: number[] }> = [];
    activeNodes.forEach((n, i) => {
      if (n.kind !== 'folder') return;
      const members = [i];
      activeNodes.forEach((child, ci) => {
        if (child.parentId === n.id) members.push(ci);
      });
      if (members.length >= 2) {
        clusters.push({ folderIdx: i, label: n.label, rgb: n.rgb, members });
      }
    });

    return {
      nodes: activeNodes,
      edges: activeEdges,
      idxMap,
      neighborSets,
      twoHopSets,
      clusters,
    };
  }, [fullTopology, disabledLayers]);

  // ── PURE TYPED-ARRAY PHYSICS + TARGET LAYOUT MORPHING + CAMERA STATE ──
  const simRef = useRef({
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
  });

  const barnesHutRef = useRef<BarnesHutEngine | null>(null);
  if (!barnesHutRef.current) barnesHutRef.current = new BarnesHutEngine();
  const spatialHashRef = useRef<SpatialHashGrid | null>(null);
  if (!spatialHashRef.current) spatialHashRef.current = new SpatialHashGrid(84);
  const labelGridRef = useRef<LabelOccupancyGrid | null>(null);
  if (!labelGridRef.current) labelGridRef.current = new LabelOccupancyGrid();

  const graphRef = useRef(graph);
  graphRef.current = graph;
  const paletteRef = useRef(palette);
  paletteRef.current = palette;
  const searchRef = useRef(search);
  searchRef.current = search;
  const activeFileIdRef = useRef(activeFileId);
  activeFileIdRef.current = activeFileId;
  const fontFamilyRef = useRef(fontFamily);
  fontFamilyRef.current = fontFamily;
  const layoutModeRef = useRef<GraphLayoutMode>(layoutMode);
  layoutModeRef.current = layoutMode;
  const flowEnabledRef = useRef(flowEnabled);
  flowEnabledRef.current = flowEnabled;
  const showHullsRef = useRef(showHulls);
  showHullsRef.current = showHulls;
  const hopDepthRef = useRef<1 | 2>(hopDepth);
  hopDepthRef.current = hopDepth;
  const pinnedIdsRef = useRef<Set<string>>(pinnedIds);
  pinnedIdsRef.current = pinnedIds;

  useEffect(() => {
    simRef.current.selectedIdx = selectedId ? (graph.idxMap.get(selectedId) ?? -1) : -1;
  }, [selectedId, graph.idxMap]);

  // Compute deterministic target coordinates for Radial & Hierarchy modes
  const computeStructuredTargets = useCallback(
    (mode: GraphLayoutMode, g: typeof graph) => {
      const count = g.nodes.length;
      const tx = new Float32Array(count);
      const ty = new Float32Array(count);
      if (count === 0) return { tx, ty };

      if (mode === 'radial') {
        // Partition into 3 concentric architectural orbits:
        // Ring 0: High-centrality hubs / folders; Ring 1: connected files; Ring 2: leaf files & schema tables
        const ring0: number[] = [];
        const ring1: number[] = [];
        const ring2: number[] = [];
        g.nodes.forEach((n, i) => {
          if (n.kind === 'folder' || n.degree >= 4) ring0.push(i);
          else if (n.kind === 'file' && n.degree >= 2) ring1.push(i);
          else ring2.push(i);
        });
        if (ring0.length === 0 && ring1.length > 0) ring0.push(ring1.shift()!);

        const placeRing = (indices: number[], radius: number, phaseOffset: number) => {
          indices.forEach((nodeIdx, k) => {
            const ang = (k / Math.max(1, indices.length)) * Math.PI * 2 - Math.PI / 2 + phaseOffset;
            tx[nodeIdx] = Math.cos(ang) * radius;
            ty[nodeIdx] = Math.sin(ang) * radius;
          });
        };
        placeRing(ring0, ring0.length === 1 ? 0 : Math.max(95, ring0.length * 24), 0);
        placeRing(ring1, Math.max(225, ring1.length * 22), 0.25);
        placeRing(ring2, Math.max(350, ring2.length * 20), 0.52);
        return { tx, ty };
      }

      if (mode === 'hierarchy') {
        // 4-tier top-down architectural diagram:
        // Tier 0: Folders -> Tier 1: Entrypoints/high out-degree -> Tier 2: Shared modules -> Tier 3: Leaf docs & SQL tables
        const tiers: number[][] = [[], [], [], []];
        g.nodes.forEach((n, i) => {
          if (n.kind === 'folder') tiers[0].push(i);
          else if (n.kind === 'table') tiers[3].push(i);
          else if (n.outDegree > n.inDegree) tiers[1].push(i);
          else if (n.inDegree > 0) tiers[2].push(i);
          else tiers[3].push(i);
        });
        const nonEmpty = tiers.filter((t) => t.length > 0);
        const rowGap = 148;
        const startY = -((nonEmpty.length - 1) * rowGap) / 2;
        nonEmpty.forEach((row, rIdx) => {
          const colGap = Math.max(118, Math.min(175, 920 / Math.max(1, row.length)));
          const startX = -((row.length - 1) * colGap) / 2;
          row.forEach((nodeIdx, cIdx) => {
            tx[nodeIdx] = startX + cIdx * colGap;
            ty[nodeIdx] = startY + rIdx * rowGap;
          });
        });
        return { tx, ty };
      }

      return { tx, ty };
    },
    []
  );

  // Initialize positions whenever topology or resetTick changes
  useEffect(() => {
    const count = graph.nodes.length;
    const px = new Float32Array(count);
    const py = new Float32Array(count);
    const vx = new Float32Array(count);
    const vy = new Float32Array(count);

    const folders = graph.nodes
      .map((n, i) => ({ n, i }))
      .filter((x) => x.n.kind === 'folder');

    const folderRadius = Math.max(145, folders.length * 30);
    folders.forEach(({ i }, idx) => {
      const ang = (idx / Math.max(1, folders.length)) * Math.PI * 2 - Math.PI / 2;
      px[i] = Math.cos(ang) * folderRadius;
      py[i] = Math.sin(ang) * folderRadius;
    });

    const placed = new Set<number>(folders.map((f) => f.i));
    graph.nodes.forEach((n, i) => {
      if (placed.has(i)) return;
      const parentIdx = n.parentId ? graph.idxMap.get(n.parentId) : undefined;
      if (parentIdx !== undefined && placed.has(parentIdx)) {
        const ang = (i * 2.39996) % (Math.PI * 2);
        px[i] = px[parentIdx] + Math.cos(ang) * 92;
        py[i] = py[parentIdx] + Math.sin(ang) * 92;
      } else {
        const ang = (i / Math.max(1, count)) * Math.PI * 2;
        const r = 190 + (i % 3) * 44;
        px[i] = Math.cos(ang) * r;
        py[i] = Math.sin(ang) * r;
      }
      placed.add(i);
    });

    const radii = new Float32Array(count);
    const labelPriority = new Int32Array(count);
    for (let i = 0; i < count; i++) {
      radii[i] = graph.nodes[i].radius;
      labelPriority[i] = i;
    }
    labelPriority.sort((a, b) => graph.nodes[b].degree - graph.nodes[a].degree);

    // Scalable O(N log N) Barnes-Hut pre-warm so small and massive graphs open crisp on frame 1
    const bh = barnesHutRef.current!;
    const preWarmSteps = count > 2500 ? 16 : count > 600 ? 28 : 50;
    const preTheta = count > 1000 ? 0.9 : 0.72;
    for (let step = 0; step < preWarmSteps; step++) {
      bh.applyRepulsion(px, py, vx, vy, radii, count, 3200, 70, preTheta, 1.0);
      for (let ei = 0; ei < graph.edges.length; ei++) {
        const e = graph.edges[ei];
        const dx = px[e.toIdx] - px[e.fromIdx];
        const dy = py[e.toIdx] - py[e.fromIdx];
        const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
        const ideal = e.kind === 'structure' ? 108 : e.kind === 'sql' ? 124 : 172;
        const k = e.kind === 'structure' ? 0.052 : 0.022;
        const f = (d - ideal) * k;
        const fx = (dx / d) * f;
        const fy = (dy / d) * f;
        vx[e.fromIdx] += fx;
        vy[e.fromIdx] += fy;
        vx[e.toIdx] -= fx;
        vy[e.toIdx] -= fy;
      }
      for (let i = 0; i < count; i++) {
        vx[i] = (vx[i] - px[i] * 0.005) * 0.7;
        vy[i] = (vy[i] - py[i] * 0.005) * 0.7;
        px[i] += Math.max(-18, Math.min(18, vx[i]));
        py[i] += Math.max(-18, Math.min(18, vy[i]));
      }
    }

    const structured = computeStructuredTargets(layoutModeRef.current, graph);
    if (layoutModeRef.current !== 'force') {
      px.set(structured.tx);
      py.set(structured.ty);
    }

    simRef.current.px = px;
    simRef.current.py = py;
    simRef.current.tx = structured.tx;
    simRef.current.ty = structured.ty;
    simRef.current.vx = new Float32Array(count);
    simRef.current.vy = new Float32Array(count);
    simRef.current.radii = radii;
    simRef.current.labelPriority = labelPriority;
    simRef.current.energy = 0.48;
    simRef.current.hoveredIdx = -1;
    simRef.current.dragIdx = -1;
    spatialHashRef.current?.rebuild(px, py, count);

    if (count > 0 && containerRef.current) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < count; i++) {
        if (px[i] < minX) minX = px[i];
        if (px[i] > maxX) maxX = px[i];
        if (py[i] < minY) minY = py[i];
        if (py[i] > maxY) maxY = py[i];
      }
      const rect = containerRef.current.getBoundingClientRect();
      const spanX = Math.max(280, maxX - minX + 200);
      const spanY = Math.max(240, maxY - minY + 200);
      const fitScale = Math.max(0.45, Math.min(1.25, Math.min(rect.width / spanX, rect.height / spanY)));
      simRef.current.targetCamX = (minX + maxX) / 2;
      simRef.current.targetCamY = (minY + maxY) / 2;
      simRef.current.targetScale = fitScale;
      simRef.current.camX = simRef.current.targetCamX;
      simRef.current.camY = simRef.current.targetCamY;
      simRef.current.scale = fitScale;
    }
  }, [graph, resetTick, computeStructuredTargets]);

  // Morph smoothly whenever layoutMode changes (no janky snap!)
  useEffect(() => {
    const sim = simRef.current;
    if (layoutMode === 'force') {
      sim.energy = 0.65;
    } else {
      const { tx, ty } = computeStructuredTargets(layoutMode, graph);
      sim.tx = tx;
      sim.ty = ty;
      sim.energy = 0.85;
      // Fit camera to target coordinates smoothly
      if (tx.length > 0 && containerRef.current) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (let i = 0; i < tx.length; i++) {
          if (tx[i] < minX) minX = tx[i];
          if (tx[i] > maxX) maxX = tx[i];
          if (ty[i] < minY) minY = ty[i];
          if (ty[i] > maxY) maxY = ty[i];
        }
        const rect = containerRef.current.getBoundingClientRect();
        const spanX = Math.max(280, maxX - minX + 220);
        const spanY = Math.max(240, maxY - minY + 220);
        sim.targetCamX = (minX + maxX) / 2;
        sim.targetCamY = (minY + maxY) / 2;
        sim.targetScale = Math.max(0.42, Math.min(1.2, Math.min(rect.width / spanX, rect.height / spanY)));
      }
    }
  }, [layoutMode, graph, computeStructuredTargets]);

  const fitCamera = useCallback(() => {
    const sim = simRef.current;
    const count = sim.px.length;
    const container = containerRef.current;
    if (count === 0 || !container) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < count; i++) {
      if (sim.px[i] < minX) minX = sim.px[i];
      if (sim.px[i] > maxX) maxX = sim.px[i];
      if (sim.py[i] < minY) minY = sim.py[i];
      if (sim.py[i] > maxY) maxY = sim.py[i];
    }
    const rect = container.getBoundingClientRect();
    const spanX = Math.max(260, maxX - minX + 200);
    const spanY = Math.max(220, maxY - minY + 200);
    sim.targetCamX = (minX + maxX) / 2;
    sim.targetCamY = (minY + maxY) / 2;
    sim.targetScale = Math.max(0.42, Math.min(1.35, Math.min(rect.width / spanX, rect.height / spanY)));
  }, []);

  const focusNodeById = useCallback((id: string) => {
    const idx = graphRef.current.idxMap.get(id);
    if (idx === undefined) return;
    const sim = simRef.current;
    setSelectedId(id);
    sim.targetCamX = sim.px[idx];
    sim.targetCamY = sim.py[idx];
    sim.targetScale = Math.max(sim.targetScale, 1.25);
  }, []);

  const togglePinNode = useCallback((id: string) => {
    setPinnedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Keyboard shortcuts inside Graph View
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';
      if (e.key === 'Escape') {
        if (inInput) {
          target?.blur();
          return;
        }
        if (selectedId) {
          setSelectedId(null);
          return;
        }
        onClose();
        return;
      }
      if (inInput) return;
      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        fitCamera();
      } else if (e.key === '1') {
        setLayoutMode('force');
      } else if (e.key === '2') {
        setLayoutMode('radial');
      } else if (e.key === '3') {
        setLayoutMode('hierarchy');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId, onClose, fitCamera]);

  // ── 120FPS TRIPLE-PASS RENDER LOOP (Curved Edges + Cluster Hulls → WebGL SDF Nodes & Energy Pulses → Retina Labels + Minimap) ──
  useEffect(() => {
    const edgeCanvas = edgeCanvasRef.current;
    const glCanvas = glCanvasRef.current;
    const labelCanvas = labelCanvasRef.current;
    const container = containerRef.current;
    if (!edgeCanvas || !glCanvas || !labelCanvas || !container) return;

    const edgeCtx = edgeCanvas.getContext('2d');
    const gl = glCanvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false });
    const labelCtx = labelCanvas.getContext('2d');
    if (!edgeCtx || !labelCtx) return;

    let nodeProg: WebGLProgram | null = null;
    let pulseProg: WebGLProgram | null = null;
    let edgeProg: WebGLProgram | null = null;
    let nodePosBuf: WebGLBuffer | null = null;
    let nodeSizeBuf: WebGLBuffer | null = null;
    let nodeColBuf: WebGLBuffer | null = null;
    let nodeGlowBuf: WebGLBuffer | null = null;
    let nodePinBuf: WebGLBuffer | null = null;
    let pulsePosBuf: WebGLBuffer | null = null;
    let pulseSizeBuf: WebGLBuffer | null = null;
    let pulseColBuf: WebGLBuffer | null = null;
    let edgePosBuf: WebGLBuffer | null = null;
    let edgeColBuf: WebGLBuffer | null = null;

    // Cached WebGL shader locations (zero per-frame lookup overhead)
    let uNodeRes: WebGLUniformLocation | null = null;
    let uNodeCam: WebGLUniformLocation | null = null;
    let uNodeScale: WebGLUniformLocation | null = null;
    let uNodeDpr: WebGLUniformLocation | null = null;
    let aNodePos = -1;
    let aNodeSize = -1;
    let aNodeCol = -1;
    let aNodeGlow = -1;
    let aNodePin = -1;

    let uPulseRes: WebGLUniformLocation | null = null;
    let uPulseCam: WebGLUniformLocation | null = null;
    let uPulseScale: WebGLUniformLocation | null = null;
    let uPulseDpr: WebGLUniformLocation | null = null;
    let aPulsePos = -1;
    let aPulseSize = -1;
    let aPulseCol = -1;

    let uEdgeRes: WebGLUniformLocation | null = null;
    let uEdgeCam: WebGLUniformLocation | null = null;
    let uEdgeScale: WebGLUniformLocation | null = null;
    let aEdgePos = -1;
    let aEdgeCol = -1;

    if (gl) {
      nodeProg = createProgram(gl, NODE_VERT, NODE_FRAG);
      pulseProg = createProgram(gl, PULSE_VERT, PULSE_FRAG);
      edgeProg = createProgram(gl, EDGE_VERT, EDGE_FRAG);
      if (nodeProg && pulseProg && edgeProg) {
        nodePosBuf = gl.createBuffer();
        nodeSizeBuf = gl.createBuffer();
        nodeColBuf = gl.createBuffer();
        nodeGlowBuf = gl.createBuffer();
        nodePinBuf = gl.createBuffer();
        pulsePosBuf = gl.createBuffer();
        pulseSizeBuf = gl.createBuffer();
        pulseColBuf = gl.createBuffer();
        edgePosBuf = gl.createBuffer();
        edgeColBuf = gl.createBuffer();

        uNodeRes = gl.getUniformLocation(nodeProg, 'u_res');
        uNodeCam = gl.getUniformLocation(nodeProg, 'u_cam');
        uNodeScale = gl.getUniformLocation(nodeProg, 'u_scale');
        uNodeDpr = gl.getUniformLocation(nodeProg, 'u_dpr');
        aNodePos = gl.getAttribLocation(nodeProg, 'a_pos');
        aNodeSize = gl.getAttribLocation(nodeProg, 'a_size');
        aNodeCol = gl.getAttribLocation(nodeProg, 'a_color');
        aNodeGlow = gl.getAttribLocation(nodeProg, 'a_glow');
        aNodePin = gl.getAttribLocation(nodeProg, 'a_pinned');

        uPulseRes = gl.getUniformLocation(pulseProg, 'u_res');
        uPulseCam = gl.getUniformLocation(pulseProg, 'u_cam');
        uPulseScale = gl.getUniformLocation(pulseProg, 'u_scale');
        uPulseDpr = gl.getUniformLocation(pulseProg, 'u_dpr');
        aPulsePos = gl.getAttribLocation(pulseProg, 'a_pos');
        aPulseSize = gl.getAttribLocation(pulseProg, 'a_size');
        aPulseCol = gl.getAttribLocation(pulseProg, 'a_color');

        uEdgeRes = gl.getUniformLocation(edgeProg, 'u_res');
        uEdgeCam = gl.getUniformLocation(edgeProg, 'u_cam');
        uEdgeScale = gl.getUniformLocation(edgeProg, 'u_scale');
        aEdgePos = gl.getAttribLocation(edgeProg, 'a_pos');
        aEdgeCol = gl.getAttribLocation(edgeProg, 'a_color');

        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      }
    }

    // Reusable zero-GC typed scratch buffers (grow only when graph expands)
    let nodeCap = 256;
    let nodePosScratch = new Float32Array(nodeCap * 2);
    let nodeSizeScratch = new Float32Array(nodeCap);
    let nodeColScratch = new Float32Array(nodeCap * 4);
    let nodeGlowScratch = new Float32Array(nodeCap);
    let nodePinScratch = new Float32Array(nodeCap);

    const MAX_PULSES = 140;
    const pulsePosScratch = new Float32Array(MAX_PULSES * 2);
    const pulseSizeScratch = new Float32Array(MAX_PULSES);
    const pulseColScratch = new Float32Array(MAX_PULSES * 4);

    let edgeCap = 512;
    let edgePosScratch = new Float32Array(edgeCap * 4); // 2 vertices * 2 floats per edge
    let edgeColScratch = new Float32Array(edgeCap * 8); // 2 vertices * 4 floats per edge

    const ensureNodeScratch = (n: number) => {
      if (n <= nodeCap) return;
      nodeCap = Math.max(n, nodeCap * 2);
      nodePosScratch = new Float32Array(nodeCap * 2);
      nodeSizeScratch = new Float32Array(nodeCap);
      nodeColScratch = new Float32Array(nodeCap * 4);
      nodeGlowScratch = new Float32Array(nodeCap);
      nodePinScratch = new Float32Array(nodeCap);
    };

    const ensureEdgeScratch = (e: number) => {
      if (e <= edgeCap) return;
      edgeCap = Math.max(e, edgeCap * 2);
      edgePosScratch = new Float32Array(edgeCap * 4);
      edgeColScratch = new Float32Array(edgeCap * 8);
    };

    let rafId = 0;
    let idleTimerId: number | null = null;
    let disposed = false;
    let lastSig = '';
    let lastMinimapSig = '';
    let lastPulseDrawMs = 0;
    let lastActiveMs = 0;
    let prevCamX = simRef.current.camX;
    let prevCamY = simRef.current.camY;
    let prevScale = simRef.current.scale;
    let prevGraphRef = graphRef.current;

    const renderFrame = (nowMs: number) => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      let resized = false;
      for (const c of [edgeCanvas, glCanvas, labelCanvas]) {
        if (c.width !== Math.floor(w * dpr) || c.height !== Math.floor(h * dpr)) {
          c.width = Math.floor(w * dpr);
          c.height = Math.floor(h * dpr);
          c.style.width = `${w}px`;
          c.style.height = `${h}px`;
          resized = true;
        }
      }

      const sim = simRef.current;
      const g = graphRef.current;
      const pal = paletteRef.current;
      const q = searchRef.current.trim().toLowerCase();
      const mode = layoutModeRef.current;
      const pinned = pinnedIdsRef.current;
      const count = g.nodes.length;
      const bh = barnesHutRef.current!;
      const spatialHash = spatialHashRef.current!;
      const labelGrid = labelGridRef.current!;

      // Smooth spring camera interpolation with crisp snap-to-target when nearly settled
      const dCamX = sim.targetCamX - sim.camX;
      const dCamY = sim.targetCamY - sim.camY;
      const dScale = sim.targetScale - sim.scale;
      if (Math.abs(dCamX) > 0.05) sim.camX += dCamX * 0.18;
      else sim.camX = sim.targetCamX;
      if (Math.abs(dCamY) > 0.05) sim.camY += dCamY * 0.18;
      else sim.camY = sim.targetCamY;
      if (Math.abs(dScale) > 0.0005) sim.scale += dScale * 0.18;
      else sim.scale = sim.targetScale;

      const camMoved =
        Math.abs(sim.camX - prevCamX) > 0.01 ||
        Math.abs(sim.camY - prevCamY) > 0.01 ||
        Math.abs(sim.scale - prevScale) > 0.0002;
      prevCamX = sim.camX;
      prevCamY = sim.camY;
      prevScale = sim.scale;

      const graphReplaced = g !== prevGraphRef;
      prevGraphRef = g;

      // ── SCALABLE O(N log N) BARNES-HUT PHYSICS / LAYOUT MORPHING ──
      let positionsChanged = false;
      if (count > 0) {
        const px = sim.px;
        const py = sim.py;
        const vx = sim.vx;
        const vy = sim.vy;
        const radii = sim.radii;

        if (mode === 'force') {
          if (sim.energy > 0.008 || sim.dragIdx !== -1) {
            positionsChanged = true;
            const theta = count > 2000 ? 0.92 : count > 400 ? 0.8 : 0.72;
            bh.applyRepulsion(px, py, vx, vy, radii, count, 1900, 68, theta, 0.25);

            for (let ei = 0; ei < g.edges.length; ei++) {
              const e = g.edges[ei];
              const dx = px[e.toIdx] - px[e.fromIdx];
              const dy = py[e.toIdx] - py[e.fromIdx];
              const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
              const ideal = e.kind === 'structure' ? 108 : e.kind === 'sql' ? 124 : 172;
              const k = e.kind === 'structure' ? 0.024 : 0.01;
              const f = (d - ideal) * k;
              const fx = (dx / d) * f;
              const fy = (dy / d) * f;
              vx[e.fromIdx] += fx;
              vy[e.fromIdx] += fy;
              vx[e.toIdx] -= fx;
              vy[e.toIdx] -= fy;
            }
            let maxSpeed = 0;
            for (let i = 0; i < count; i++) {
              if (i === sim.dragIdx || pinned.has(g.nodes[i].id)) {
                vx[i] = 0;
                vy[i] = 0;
                continue;
              }
              vx[i] = (vx[i] - px[i] * 0.002) * 0.78;
              vy[i] = (vy[i] - py[i] * 0.002) * 0.78;
              const sp = Math.hypot(vx[i], vy[i]);
              if (sp > maxSpeed) maxSpeed = sp;
              px[i] += Math.max(-12, Math.min(12, vx[i]));
              py[i] += Math.max(-12, Math.min(12, vy[i]));
            }
            sim.energy = sim.dragIdx !== -1 ? 0.35 : Math.min(sim.energy * 0.94, maxSpeed * 0.12);
          }
        } else if (sim.tx.length === count && sim.energy > 0.003) {
          positionsChanged = true;
          let maxDelta = 0;
          for (let i = 0; i < count; i++) {
            if (i === sim.dragIdx || pinned.has(g.nodes[i].id)) continue;
            const dx = sim.tx[i] - px[i];
            const dy = sim.ty[i] - py[i];
            px[i] += dx * 0.14;
            py[i] += dy * 0.14;
            const d = Math.hypot(dx, dy);
            if (d > maxDelta) maxDelta = d;
          }
          sim.energy = maxDelta * 0.01;
        }

        if (positionsChanged) {
          spatialHash.dirty = true;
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
          sim.worldBounds = {
            minX: minX - 80,
            maxX: maxX + 80,
            minY: minY - 80,
            maxY: maxY + 80,
          };
        }
      }

      // Compute viewport frustum in world coordinates (with generous margin for glow & curves)
      const invScale = 1 / Math.max(0.02, sim.scale);
      const padWorld = 96 * invScale;
      const viewRect: WorldRect = {
        minX: sim.camX - w * 0.5 * invScale - padWorld,
        maxX: sim.camX + w * 0.5 * invScale + padWorld,
        minY: sim.camY - h * 0.5 * invScale - padWorld,
        maxY: sim.camY + h * 0.5 * invScale + padWorld,
      };

      const focusIdx = sim.hoveredIdx !== -1 ? sim.hoveredIdx : sim.selectedIdx;
      const useGpuEdgeBatchEarly = Boolean(gl && edgeProg && (g.edges.length > 260 || sim.scale < 0.48));
      const pulsesVisible = flowEnabledRef.current && !useGpuEdgeBatchEarly;
      const frameSig = [
        w,
        h,
        dpr,
        Math.round(sim.camX * 2),
        Math.round(sim.camY * 2),
        Math.round(sim.scale * 1000),
        focusIdx,
        q,
        mode,
        activeFileIdRef.current ?? '',
        showHullsRef.current ? 1 : 0,
        hopDepthRef.current,
        pinned.size,
        pal.bg,
        pal.accent,
        fontFamilyRef.current,
      ].join('|');

      const visualDirty = resized || graphReplaced || positionsChanged || camMoved || frameSig !== lastSig;
      if (!visualDirty) {
        // When completely static and pulses aren't visible, skip ALL canvas/WebGL work
        if (!pulsesVisible || nowMs - lastPulseDrawMs < 33) {
          if (nowMs - lastActiveMs > 450 && !pulsesVisible) {
            idleTimerId = window.setTimeout(() => {
              idleTimerId = null;
              if (!disposed) rafId = window.requestAnimationFrame(renderFrame);
            }, 48);
            return;
          }
          rafId = window.requestAnimationFrame(renderFrame);
          return;
        }
        lastPulseDrawMs = nowMs;
      } else {
        lastSig = frameSig;
        lastActiveMs = nowMs;
      }

      const focusNeighbors =
        focusIdx !== -1
          ? hopDepthRef.current === 2
            ? g.twoHopSets[focusIdx]
            : g.neighborSets[focusIdx]
          : null;
      const directNeighbors = focusIdx !== -1 ? g.neighborSets[focusIdx] : null;

      // ── PASS 1: ARCHITECTURAL GUIDES + CLUSTER HULLS + ADAPTIVE BEZIER / GPU EDGES ──
      edgeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      edgeCtx.clearRect(0, 0, w, h);

      const toScreenX = (wx: number) => (wx - sim.camX) * sim.scale + w * 0.5;
      const toScreenY = (wy: number) => (wy - sim.camY) * sim.scale + h * 0.5;

      // Subtle concentric orbit guide rings in Radial mode
      if (mode === 'radial') {
        const cx = toScreenX(0);
        const cy = toScreenY(0);
        edgeCtx.save();
        edgeCtx.strokeStyle = hexWithAlpha(pal.border, 0.24);
        edgeCtx.setLineDash([3, 6]);
        edgeCtx.lineWidth = 1;
        for (const r of [115, 235, 360]) {
          edgeCtx.beginPath();
          edgeCtx.arc(cx, cy, r * sim.scale, 0, Math.PI * 2);
          edgeCtx.stroke();
        }
        edgeCtx.restore();
      }

      // Soft translucent folder cluster halos in Force mode (culled by frustum & skipped at extreme scale)
      if (showHullsRef.current && mode === 'force' && g.clusters.length > 0 && count < 4000) {
        edgeCtx.save();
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
          let maxR = 46;
          for (let mi = 0; mi < cluster.members.length; mi++) {
            const mIdx = cluster.members[mi];
            const dist = Math.hypot(sim.px[mIdx] - cx, sim.py[mIdx] - cy) + g.nodes[mIdx].radius + 26;
            if (dist > maxR) maxR = dist;
          }
          const sx = toScreenX(cx);
          const sy = toScreenY(cy);
          const sr = maxR * sim.scale;
          if (sx + sr < 0 || sx - sr > w || sy + sr < 0 || sy - sr > h) continue;

          const [r, gr, b] = cluster.rgb;
          const dim = focusIdx !== -1 && !cluster.members.includes(focusIdx) ? 0.35 : 1;
          edgeCtx.fillStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, ${(0.042 * dim).toFixed(3)})`;
          edgeCtx.strokeStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, ${(0.16 * dim).toFixed(3)})`;
          edgeCtx.lineWidth = 1;
          edgeCtx.beginPath();
          edgeCtx.arc(sx, sy, sr, 0, Math.PI * 2);
          edgeCtx.fill();
          edgeCtx.stroke();
        }
        edgeCtx.restore();
      }

      // Adaptive edge rendering:
      // - Use GPU WebGL gl.LINES batch for background edges when edge count > 260 or zoomed far out (scale < 0.48)
      // - Always use crisp curved Bezier + directional arrowheads for focused edges and close-up moderate graphs
      const useGpuEdgeBatch = Boolean(gl && edgeProg && (g.edges.length > 260 || sim.scale < 0.48));
      let gpuEdgeCount = 0;
      let pulseCount = 0;
      const timeSec = nowMs * 0.001;

      if (useGpuEdgeBatch) {
        ensureEdgeScratch(g.edges.length);
      }

      for (let i = 0; i < g.edges.length; i++) {
        const e = g.edges[i];
        const x0 = sim.px[e.fromIdx];
        const y0 = sim.py[e.fromIdx];
        const x1 = sim.px[e.toIdx];
        const y1 = sim.py[e.toIdx];

        // Frustum cull offscreen edges
        if (!isSegmentInFrustum(x0, y0, x1, y1, viewRect)) continue;

        const isDirectFocus = focusIdx !== -1 && (e.fromIdx === focusIdx || e.toIdx === focusIdx);
        const isTwoHopFocus =
          focusIdx !== -1 &&
          hopDepthRef.current === 2 &&
          !isDirectFocus &&
          (directNeighbors?.has(e.fromIdx) || directNeighbors?.has(e.toIdx)) &&
          (focusNeighbors?.has(e.fromIdx) && focusNeighbors?.has(e.toIdx));

        const alpha =
          focusIdx === -1
            ? e.kind === 'structure'
              ? 0.2
              : 0.42
            : isDirectFocus
              ? 0.88
              : isTwoHopFocus
                ? 0.38
                : 0.055;

        const [r, gr, b] = EDGE_COLORS[e.kind];

        if (useGpuEdgeBatch && !isDirectFocus) {
          // Batch into WebGL gl.LINES vertex buffers
          const pOff = gpuEdgeCount * 4;
          edgePosScratch[pOff] = x0;
          edgePosScratch[pOff + 1] = y0;
          edgePosScratch[pOff + 2] = x1;
          edgePosScratch[pOff + 3] = y1;
          const cOff = gpuEdgeCount * 8;
          edgeColScratch[cOff] = r;
          edgeColScratch[cOff + 1] = gr;
          edgeColScratch[cOff + 2] = b;
          edgeColScratch[cOff + 3] = alpha;
          edgeColScratch[cOff + 4] = r;
          edgeColScratch[cOff + 5] = gr;
          edgeColScratch[cOff + 6] = b;
          edgeColScratch[cOff + 7] = alpha;
          gpuEdgeCount++;
        } else {
          const [cx, cy] = computeControlPoint(x0, y0, x1, y1, e.curveOffset);
          const sx0 = toScreenX(x0);
          const sy0 = toScreenY(y0);
          const scx = toScreenX(cx);
          const scy = toScreenY(cy);
          const sx1 = toScreenX(x1);
          const sy1 = toScreenY(y1);

          edgeCtx.strokeStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, ${alpha})`;
          edgeCtx.lineWidth = isDirectFocus ? 1.8 : e.kind === 'structure' ? 1 : 1.25;
          edgeCtx.beginPath();
          edgeCtx.moveTo(sx0, sy0);
          edgeCtx.quadraticCurveTo(scx, scy, sx1, sy1);
          edgeCtx.stroke();

          // Crisp directional arrowhead on non-structure focused edges
          if (isDirectFocus && e.kind !== 'structure') {
            const tArrow = 0.84;
            const [ax, ay] = evalQuadBezier(sx0, sy0, scx, scy, sx1, sy1, tArrow);
            const [bx, by] = evalQuadBezier(sx0, sy0, scx, scy, sx1, sy1, tArrow - 0.04);
            const ang = Math.atan2(ay - by, ax - bx);
            const headLen = 6.5;
            edgeCtx.fillStyle = `rgba(${Math.round(r * 255)}, ${Math.round(gr * 255)}, ${Math.round(b * 255)}, 0.92)`;
            edgeCtx.beginPath();
            edgeCtx.moveTo(ax, ay);
            edgeCtx.lineTo(ax - headLen * Math.cos(ang - 0.42), ay - headLen * Math.sin(ang - 0.42));
            edgeCtx.lineTo(ax - headLen * Math.cos(ang + 0.42), ay - headLen * Math.sin(ang + 0.42));
            edgeCtx.closePath();
            edgeCtx.fill();
          }

          // Queue capped animated GPU directional flow pulses along semantic edges
          if (
            flowEnabledRef.current &&
            pulseCount < MAX_PULSES &&
            e.kind !== 'structure' &&
            (focusIdx === -1 || isDirectFocus || isTwoHopFocus)
          ) {
            const speed = isDirectFocus ? 0.52 : 0.28;
            const phase = (timeSec * speed + ((i * 0.37) % 1)) % 1;
            const [pxW, pyW] = evalQuadBezier(x0, y0, cx, cy, x1, y1, phase);
            pulsePosScratch[pulseCount * 2] = pxW;
            pulsePosScratch[pulseCount * 2 + 1] = pyW;
            pulseSizeScratch[pulseCount] = isDirectFocus ? 4.4 : 2.9;
            pulseColScratch[pulseCount * 4] = r;
            pulseColScratch[pulseCount * 4 + 1] = gr;
            pulseColScratch[pulseCount * 4 + 2] = b;
            pulseColScratch[pulseCount * 4 + 3] = isDirectFocus ? 0.95 : 0.65;
            pulseCount++;
          }
        }
      }

      // ── PASS 2: WEBGL BATCHED EDGES + SDF GLOW NODES + ENERGY PULSES (FRUSTUM CULLED) ──
      if (
        gl &&
        nodeProg &&
        pulseProg &&
        edgeProg &&
        nodePosBuf &&
        nodeSizeBuf &&
        nodeColBuf &&
        nodeGlowBuf &&
        nodePinBuf &&
        pulsePosBuf &&
        pulseSizeBuf &&
        pulseColBuf &&
        edgePosBuf &&
        edgeColBuf
      ) {
        gl.viewport(0, 0, glCanvas.width, glCanvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        // 2a. GPU Batched Edges (when large-scale or macro zoom)
        if (gpuEdgeCount > 0) {
          gl.useProgram(edgeProg);
          gl.uniform2f(uEdgeRes, w, h);
          gl.uniform2f(uEdgeCam, sim.camX, sim.camY);
          gl.uniform1f(uEdgeScale, sim.scale);

          gl.bindBuffer(gl.ARRAY_BUFFER, edgePosBuf);
          gl.bufferData(gl.ARRAY_BUFFER, edgePosScratch.subarray(0, gpuEdgeCount * 4), gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(aEdgePos);
          gl.vertexAttribPointer(aEdgePos, 2, gl.FLOAT, false, 0, 0);

          gl.bindBuffer(gl.ARRAY_BUFFER, edgeColBuf);
          gl.bufferData(gl.ARRAY_BUFFER, edgeColScratch.subarray(0, gpuEdgeCount * 8), gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(aEdgeCol);
          gl.vertexAttribPointer(aEdgeCol, 4, gl.FLOAT, false, 0, 0);

          gl.drawArrays(gl.LINES, 0, gpuEdgeCount * 2);
        }

        // 2b. Flowing directional energy pulses
        if (pulseCount > 0) {
          gl.useProgram(pulseProg);
          gl.uniform2f(uPulseRes, w, h);
          gl.uniform2f(uPulseCam, sim.camX, sim.camY);
          gl.uniform1f(uPulseScale, sim.scale);
          gl.uniform1f(uPulseDpr, dpr);

          gl.bindBuffer(gl.ARRAY_BUFFER, pulsePosBuf);
          gl.bufferData(gl.ARRAY_BUFFER, pulsePosScratch.subarray(0, pulseCount * 2), gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(aPulsePos);
          gl.vertexAttribPointer(aPulsePos, 2, gl.FLOAT, false, 0, 0);

          gl.bindBuffer(gl.ARRAY_BUFFER, pulseSizeBuf);
          gl.bufferData(gl.ARRAY_BUFFER, pulseSizeScratch.subarray(0, pulseCount), gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(aPulseSize);
          gl.vertexAttribPointer(aPulseSize, 1, gl.FLOAT, false, 0, 0);

          gl.bindBuffer(gl.ARRAY_BUFFER, pulseColBuf);
          gl.bufferData(gl.ARRAY_BUFFER, pulseColScratch.subarray(0, pulseCount * 4), gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(aPulseCol);
          gl.vertexAttribPointer(aPulseCol, 4, gl.FLOAT, false, 0, 0);

          gl.drawArrays(gl.POINTS, 0, pulseCount);
        }

        // 2c. Frustum-Culled SDF Glow Nodes
        if (count > 0) {
          ensureNodeScratch(count);
          let visCount = 0;

          for (let i = 0; i < count; i++) {
            const x = sim.px[i];
            const y = sim.py[i];
            if (x < viewRect.minX || x > viewRect.maxX || y < viewRect.minY || y > viewRect.maxY) {
              continue;
            }
            const n = g.nodes[i];
            const matchesSearch = !q || n.label.toLowerCase().includes(q) || n.path.toLowerCase().includes(q);
            const isFocus = i === focusIdx;
            const isDirect = directNeighbors?.has(i) ?? false;
            const isTwoHop = focusNeighbors?.has(i) ?? false;
            const isActiveFile = n.id === activeFileIdRef.current;
            const isPinned = pinned.has(n.id);

            let alpha = 0.95;
            if (!matchesSearch) alpha = 0.14;
            else if (focusIdx !== -1 && !isFocus && !isTwoHop) alpha = 0.2;
            else if (focusIdx !== -1 && !isFocus && !isDirect && isTwoHop) alpha = 0.62;

            nodePosScratch[visCount * 2] = x;
            nodePosScratch[visCount * 2 + 1] = y;
            nodeSizeScratch[visCount] = n.radius * (isFocus ? 1.28 : isActiveFile ? 1.15 : 1.0);
            nodeGlowScratch[visCount] = isFocus ? 1.0 : isActiveFile ? 0.72 : isDirect ? 0.55 : isTwoHop ? 0.3 : 0.14;
            nodePinScratch[visCount] = isPinned ? 1.0 : 0.0;

            nodeColScratch[visCount * 4] = n.rgb[0];
            nodeColScratch[visCount * 4 + 1] = n.rgb[1];
            nodeColScratch[visCount * 4 + 2] = n.rgb[2];
            nodeColScratch[visCount * 4 + 3] = alpha;
            visCount++;
          }

          if (visCount > 0) {
            gl.useProgram(nodeProg);
            gl.uniform2f(uNodeRes, w, h);
            gl.uniform2f(uNodeCam, sim.camX, sim.camY);
            gl.uniform1f(uNodeScale, sim.scale);
            gl.uniform1f(uNodeDpr, dpr);

            gl.bindBuffer(gl.ARRAY_BUFFER, nodePosBuf);
            gl.bufferData(gl.ARRAY_BUFFER, nodePosScratch.subarray(0, visCount * 2), gl.DYNAMIC_DRAW);
            gl.enableVertexAttribArray(aNodePos);
            gl.vertexAttribPointer(aNodePos, 2, gl.FLOAT, false, 0, 0);

            gl.bindBuffer(gl.ARRAY_BUFFER, nodeSizeBuf);
            gl.bufferData(gl.ARRAY_BUFFER, nodeSizeScratch.subarray(0, visCount), gl.DYNAMIC_DRAW);
            gl.enableVertexAttribArray(aNodeSize);
            gl.vertexAttribPointer(aNodeSize, 1, gl.FLOAT, false, 0, 0);

            gl.bindBuffer(gl.ARRAY_BUFFER, nodeColBuf);
            gl.bufferData(gl.ARRAY_BUFFER, nodeColScratch.subarray(0, visCount * 4), gl.DYNAMIC_DRAW);
            gl.enableVertexAttribArray(aNodeCol);
            gl.vertexAttribPointer(aNodeCol, 4, gl.FLOAT, false, 0, 0);

            gl.bindBuffer(gl.ARRAY_BUFFER, nodeGlowBuf);
            gl.bufferData(gl.ARRAY_BUFFER, nodeGlowScratch.subarray(0, visCount), gl.DYNAMIC_DRAW);
            gl.enableVertexAttribArray(aNodeGlow);
            gl.vertexAttribPointer(aNodeGlow, 1, gl.FLOAT, false, 0, 0);

            gl.bindBuffer(gl.ARRAY_BUFFER, nodePinBuf);
            gl.bufferData(gl.ARRAY_BUFFER, nodePinScratch.subarray(0, visCount), gl.DYNAMIC_DRAW);
            gl.enableVertexAttribArray(aNodePin);
            gl.vertexAttribPointer(aNodePin, 1, gl.FLOAT, false, 0, 0);

            gl.drawArrays(gl.POINTS, 0, visCount);
          }
        }
      } else {
        // 2D fallback nodes if WebGL unavailable (frustum culled)
        for (let i = 0; i < count; i++) {
          const x = sim.px[i];
          const y = sim.py[i];
          if (x < viewRect.minX || x > viewRect.maxX || y < viewRect.minY || y > viewRect.maxY) continue;
          const n = g.nodes[i];
          edgeCtx.fillStyle = n.color;
          edgeCtx.beginPath();
          edgeCtx.arc(toScreenX(x), toScreenY(y), Math.max(4, n.radius * sim.scale * 0.72), 0, Math.PI * 2);
          edgeCtx.fill();
        }
      }

      // ── PASS 3: COLLISION-FREE PRIORITY LOD RETINA 2D LABELS ──
      labelCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      labelCtx.clearRect(0, 0, w, h);
      labelCtx.textAlign = 'center';
      labelCtx.textBaseline = 'top';
      const labelFontSize = Math.max(9.5, Math.min(12.5, 11 * Math.pow(sim.scale, 0.35)));
      labelCtx.font = `500 ${labelFontSize.toFixed(1)}px "${fontFamilyRef.current}", monospace`;

      labelGrid.reset(w, h);
      const maxLabels = sim.scale < 0.35 ? 36 : sim.scale < 0.65 ? 72 : 160;
      let drawnLabels = 0;

      const tryDrawLabel = (i: number, forceImportant: boolean) => {
        if (drawnLabels >= maxLabels && !forceImportant) return;
        const n = g.nodes[i];
        const sx = toScreenX(sim.px[i]);
        const sy = toScreenY(sim.py[i]);
        if (sx < -90 || sx > w + 90 || sy < -40 || sy > h + 40) return;

        const matchesSearch = !q || n.label.toLowerCase().includes(q) || n.path.toLowerCase().includes(q);
        const isFocus = i === focusIdx;
        const isNeighbor = focusNeighbors?.has(i) ?? false;
        const isActiveFile = n.id === activeFileIdRef.current;

        if (!forceImportant && !isFocus && !isNeighbor && !isActiveFile && sim.scale < 0.45 && n.degree < 3 && !q) {
          return;
        }

        const yOff = Math.max(8, n.radius * sim.scale * 0.88) + 6;
        const estHalfW = Math.min(90, Math.max(24, n.label.length * labelFontSize * 0.33));
        const labelTop = sy + yOff;
        if (!labelGrid.tryPlace(sx - estHalfW, labelTop, sx + estHalfW, labelTop + labelFontSize + 4)) {
          return;
        }

        let alpha = 0.84;
        if (!matchesSearch) alpha = 0.14;
        else if (focusIdx !== -1 && !isFocus && !isNeighbor) alpha = 0.16;
        else if (isFocus || isActiveFile) alpha = 1;

        labelCtx.globalAlpha = alpha;
        labelCtx.fillStyle = isFocus ? pal.text : n.kind === 'folder' ? pal.highlight : pal.text;
        labelCtx.fillText(n.label, sx, labelTop);
        drawnLabels++;
      };

      // Priority pass: focused node & active file first so they always win collision slots
      if (focusIdx !== -1) tryDrawLabel(focusIdx, true);
      if (activeFileIdRef.current) {
        const activeIdx = g.idxMap.get(activeFileIdRef.current);
        if (activeIdx !== undefined && activeIdx !== focusIdx) tryDrawLabel(activeIdx, true);
      }

      // Degree-ordered pass for remaining visible nodes
      const order = sim.labelPriority;
      const orderLen = order.length === count ? count : 0;
      for (let k = 0; k < count && drawnLabels < maxLabels; k++) {
        const idx = orderLen ? order[k] : k;
        if (idx === focusIdx) continue;
        tryDrawLabel(idx, false);
      }
      labelCtx.globalAlpha = 1;

      // ── PASS 4: INTERACTIVE MINIMAP (Cached unless positions, camera, or focus changed) ──
      const mm = minimapCanvasRef.current;
      const minimapSig = `${Math.round(sim.camX)}|${Math.round(sim.camY)}|${Math.round(sim.scale * 100)}|${focusIdx}|${pal.bg}|${pal.accent}`;
      if (mm && count > 0 && (resized || graphReplaced || positionsChanged || minimapSig !== lastMinimapSig)) {
        lastMinimapSig = minimapSig;
        const mw = 136;
        const mh = 88;
        if (mm.width !== Math.floor(mw * dpr) || mm.height !== Math.floor(mh * dpr)) {
          mm.width = Math.floor(mw * dpr);
          mm.height = Math.floor(mh * dpr);
        }
        const mctx = mm.getContext('2d');
        if (mctx) {
          mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          mctx.clearRect(0, 0, mw, mh);

          const b = sim.worldBounds;
          const spanX = Math.max(120, b.maxX - b.minX);
          const spanY = Math.max(100, b.maxY - b.minY);
          const mScale = Math.min((mw - 14) / spanX, (mh - 14) / spanY);
          const ox = (mw - spanX * mScale) * 0.5;
          const oy = (mh - spanY * mScale) * 0.5;

          const mx = (wx: number) => ox + (wx - b.minX) * mScale;
          const my = (wy: number) => oy + (wy - b.minY) * mScale;

          // Stride-sampled edges on minimap (capped at ~800 strokes)
          const edgeStride = Math.max(1, Math.floor(g.edges.length / 800));
          mctx.strokeStyle = hexWithAlpha(pal.border, 0.35);
          mctx.lineWidth = 0.6;
          mctx.beginPath();
          for (let ei = 0; ei < g.edges.length; ei += edgeStride) {
            const e = g.edges[ei];
            mctx.moveTo(mx(sim.px[e.fromIdx]), my(sim.py[e.fromIdx]));
            mctx.lineTo(mx(sim.px[e.toIdx]), my(sim.py[e.toIdx]));
          }
          mctx.stroke();

          // Stride-sampled nodes on minimap (capped at ~1200 dots)
          const nodeStride = Math.max(1, Math.floor(count / 1200));
          for (let i = 0; i < count; i += nodeStride) {
            const n = g.nodes[i];
            mctx.fillStyle = i === focusIdx ? pal.accent : n.color;
            mctx.beginPath();
            mctx.arc(mx(sim.px[i]), my(sim.py[i]), i === focusIdx ? 2.6 : 1.7, 0, Math.PI * 2);
            mctx.fill();
          }

          // Live camera viewport frame
          const viewW = w / sim.scale;
          const viewH = h / sim.scale;
          const vx0 = mx(sim.camX - viewW * 0.5);
          const vy0 = my(sim.camY - viewH * 0.5);
          const vw = viewW * mScale;
          const vh = viewH * mScale;
          mctx.strokeStyle = hexWithAlpha(pal.accent, 0.78);
          mctx.fillStyle = hexWithAlpha(pal.accent, 0.08);
          mctx.lineWidth = 1;
          mctx.fillRect(vx0, vy0, vw, vh);
          mctx.strokeRect(vx0, vy0, vw, vh);
        }
      }

      if (!disposed) rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      if (idleTimerId !== null) window.clearTimeout(idleTimerId);
    };
  }, []);

  // O(1) Spatial Hash Hit-Testing in World Space
  const pickNodeAt = (clientX: number, clientY: number): number => {
    const container = containerRef.current;
    if (!container) return -1;
    const rect = container.getBoundingClientRect();
    const sim = simRef.current;
    const count = graphRef.current.nodes.length;
    if (count === 0) return -1;

    const wx = (clientX - rect.left - rect.width * 0.5) / sim.scale + sim.camX;
    const wy = (clientY - rect.top - rect.height * 0.5) / sim.scale + sim.camY;

    const hash = spatialHashRef.current!;
    if (hash.dirty) {
      hash.rebuild(sim.px, sim.py, count);
    }
    return hash.pickNearest(wx, wy, sim.px, sim.py, sim.radii, sim.scale);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const sim = simRef.current;
    const hit = pickNodeAt(e.clientX, e.clientY);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (hit !== -1) {
      sim.dragIdx = hit;
      sim.dragMoved = false;
      sim.panStartX = e.clientX;
      sim.panStartY = e.clientY;
    } else {
      sim.isPanning = true;
      sim.panStartX = e.clientX;
      sim.panStartY = e.clientY;
      sim.panCamX = sim.targetCamX;
      sim.panCamY = sim.targetCamY;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const sim = simRef.current;
    const container = containerRef.current;
    if (!container) return;

    if (sim.dragIdx !== -1) {
      const rect = container.getBoundingClientRect();
      const wx = (e.clientX - rect.left - rect.width * 0.5) / sim.scale + sim.camX;
      const wy = (e.clientY - rect.top - rect.height * 0.5) / sim.scale + sim.camY;
      sim.px[sim.dragIdx] = wx;
      sim.py[sim.dragIdx] = wy;
      if (sim.tx.length === sim.px.length) {
        sim.tx[sim.dragIdx] = wx;
        sim.ty[sim.dragIdx] = wy;
      }
      if (spatialHashRef.current) spatialHashRef.current.dirty = true;
      sim.energy = 0.42;
      if (Math.hypot(e.clientX - sim.panStartX, e.clientY - sim.panStartY) > 4) {
        sim.dragMoved = true;
      }
      return;
    }

    if (sim.isPanning) {
      const dx = (e.clientX - sim.panStartX) / sim.scale;
      const dy = (e.clientY - sim.panStartY) / sim.scale;
      sim.targetCamX = sim.panCamX - dx;
      sim.targetCamY = sim.panCamY - dy;
      return;
    }

    const hit = pickNodeAt(e.clientX, e.clientY);
    sim.hoveredIdx = hit;
    container.style.cursor = hit !== -1 ? 'pointer' : 'grab';
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const sim = simRef.current;
    if (sim.dragIdx !== -1) {
      const idx = sim.dragIdx;
      const moved = sim.dragMoved;
      sim.dragIdx = -1;
      if (!moved) {
        const node = graphRef.current.nodes[idx];
        if (node) {
          if (node.kind === 'file' && node.file) {
            onOpenFile(node.file.id);
            window.dispatchEvent(new CustomEvent('mindforge:reveal-node', { detail: { nodeId: node.file.id } }));
          } else if (node.kind === 'folder') {
            if (onOpenFolder) {
              onOpenFolder(node.id);
            } else {
              setSelectedId((prev) => (prev === node.id ? null : node.id));
            }
          } else {
            setSelectedId((prev) => (prev === node.id ? null : node.id));
          }
        }
      }
    }
    if (sim.isPanning) {
      const moved = Math.hypot(e.clientX - sim.panStartX, e.clientY - sim.panStartY) > 4;
      sim.isPanning = false;
      if (!moved) setSelectedId(null);
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    const hit = pickNodeAt(e.clientX, e.clientY);
    if (hit !== -1) {
      e.preventDefault();
      const node = graphRef.current.nodes[hit];
      if (node) togglePinNode(node.id);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const hit = pickNodeAt(e.clientX, e.clientY);
    if (hit !== -1) {
      const node = graphRef.current.nodes[hit];
      if (node?.file) onOpenFile(node.file.id);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const sim = simRef.current;

    const factor = e.deltaY < 0 ? 1.14 : 0.88;
    const nextScale = Math.max(0.05, Math.min(5.0, sim.targetScale * factor));
    const mx = e.clientX - rect.left - rect.width * 0.5;
    const my = e.clientY - rect.top - rect.height * 0.5;
    const worldX = mx / sim.targetScale + sim.targetCamX;
    const worldY = my / sim.targetScale + sim.targetCamY;
    sim.targetScale = nextScale;
    sim.targetCamX = worldX - mx / nextScale;
    sim.targetCamY = worldY - my / nextScale;
  };

  const handleMinimapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const mm = minimapCanvasRef.current;
    if (!mm) return;
    const rect = mm.getBoundingClientRect();
    const sim = simRef.current;
    const b = sim.worldBounds;
    const spanX = Math.max(120, b.maxX - b.minX);
    const spanY = Math.max(100, b.maxY - b.minY);
    const mScale = Math.min((rect.width - 14) / spanX, (rect.height - 14) / spanY);
    const ox = (rect.width - spanX * mScale) * 0.5;
    const oy = (rect.height - spanY * mScale) * 0.5;
    const wx = (e.clientX - rect.left - ox) / mScale + b.minX;
    const wy = (e.clientY - rect.top - oy) / mScale + b.minY;
    sim.targetCamX = wx;
    sim.targetCamY = wy;
  };

  const toggleLayer = (kind: GraphEdgeKind) => {
    setDisabledLayers((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  };

  const selectedNode = useMemo(
    () => (selectedId ? graph.nodes.find((n) => n.id === selectedId) ?? null : null),
    [selectedId, graph.nodes]
  );

  const selectedConnections = useMemo(() => {
    if (!selectedNode) {
      return {
        outgoing: [] as Array<{ node: GraphNode; relation: string; kind: GraphEdgeKind }>,
        incoming: [] as Array<{ node: GraphNode; relation: string; kind: GraphEdgeKind }>,
      };
    }
    const outgoing: Array<{ node: GraphNode; relation: string; kind: GraphEdgeKind }> = [];
    const incoming: Array<{ node: GraphNode; relation: string; kind: GraphEdgeKind }> = [];
    for (const e of graph.edges) {
      if (e.from === selectedNode.id) {
        outgoing.push({ node: graph.nodes[e.toIdx], relation: e.relation, kind: e.kind });
      } else if (e.to === selectedNode.id) {
        incoming.push({ node: graph.nodes[e.fromIdx], relation: e.relation, kind: e.kind });
      }
    }
    return { outgoing, incoming };
  }, [selectedNode, graph]);

  const selectedSymbols = useMemo(
    () =>
      selectedNode?.file
        ? extractFileSymbols(selectedNode.file.content, selectedNode.file.language).slice(0, 8)
        : [],
    [selectedNode]
  );

  const availableLayerOrder: GraphEdgeKind[] = (['structure', 'import', 'symbol', 'wikilink', 'sql'] as GraphEdgeKind[]).filter(
    (k) => fullTopology.availableKinds.has(k)
  );

  const isSelectedPinned = selectedNode ? pinnedIds.has(selectedNode.id) : false;

  return (
    <div
      className="relative flex min-h-0 flex-1 overflow-hidden select-none"
      style={{
        backgroundColor: palette.bg,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Full-Bleed Layered WebGL + Curved Bezier + Retina Label Canvas */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onContextMenu={handleContextMenu}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        className="relative h-full w-full flex-1 cursor-grab active:cursor-grabbing"
        style={{
          backgroundImage: `radial-gradient(${hexWithAlpha(palette.border, 0.32)} 1px, transparent 1px)`,
          backgroundSize: '28px 28px',
        }}
      >
        <canvas ref={edgeCanvasRef} className="pointer-events-none absolute inset-0" />
        <canvas ref={glCanvasRef} className="pointer-events-none absolute inset-0" />
        <canvas ref={labelCanvasRef} className="pointer-events-none absolute inset-0" />
      </div>

      {/* Top-Left Floating Architecture Bar */}
      <div className="pointer-events-none absolute top-4 left-4 z-20 flex flex-wrap items-center gap-2.5">
        <div
          className="pointer-events-auto flex items-center gap-3 rounded-xl px-3 py-2 backdrop-blur-md"
          style={{
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.86),
            border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
          }}
        >
          <button
            type="button"
            onClick={onClose}
            data-tooltip="Back to editor"
            data-shortcut="Esc"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-white/5"
            style={{ color: palette.muted }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>

          <div className="min-w-0 pr-1">
            <div className="text-[12.5px] font-semibold tracking-tight whitespace-nowrap" style={{ color: palette.text }}>
              {projectProfile.title}
            </div>
            <div className="text-[10.5px] tabular-nums whitespace-nowrap" style={{ color: palette.muted }}>
              {projectProfile.subtitle} · {graph.edges.length} links
            </div>
          </div>

          <div
            className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.65),
              border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
            }}
          >
            <Search className="h-3 w-3 shrink-0" style={{ color: palette.muted }} />
            <input
              ref={searchInputRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && search.trim()) {
                  const q = search.trim().toLowerCase();
                  const hit = graph.nodes.find(
                    (n) => n.label.toLowerCase().includes(q) || n.path.toLowerCase().includes(q)
                  );
                  if (hit) focusNodeById(hit.id);
                }
              }}
              placeholder="Locate node..."
              className="w-32 bg-transparent text-[11.5px] outline-none"
              style={{ color: palette.text }}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="cursor-pointer opacity-70 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {/* 3 Live Morphing Layout Modes */}
        <div
          className="pointer-events-auto flex items-center gap-0.5 rounded-xl p-1 text-[11px] backdrop-blur-md"
          style={{
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.86),
            border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
          }}
        >
          {(
            [
              { id: 'force', label: 'Force', icon: Compass, key: '1' },
              { id: 'radial', label: 'Radial', icon: Orbit, key: '2' },
              { id: 'hierarchy', label: 'Layers', icon: GitBranch, key: '3' },
            ] as const
          ).map((m) => {
            const Icon = m.icon;
            const active = layoutMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setLayoutMode(m.id)}
                data-tooltip={`${m.label} layout`}
                data-shortcut={m.key}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium whitespace-nowrap transition-colors"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                  color: active ? palette.accent : palette.muted,
                }}
              >
                <Icon className="h-3 w-3" />
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom-Left Floating Dynamic Layer & Visual Controls */}
      <div className="pointer-events-none absolute bottom-4 left-4 z-20 flex flex-wrap items-center gap-2">
        {availableLayerOrder.length > 0 && (
          <div
            className="pointer-events-auto flex items-center gap-1 rounded-xl p-1 text-[11px] backdrop-blur-md"
            style={{
              backgroundColor: hexWithAlpha(palette.sidebarBg, 0.86),
              border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
            }}
          >
            {availableLayerOrder.map((kind) => {
              const active = !disabledLayers.has(kind);
              const [r, g, b] = EDGE_COLORS[kind];
              const dotColor = `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => toggleLayer(kind)}
                  className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium whitespace-nowrap transition-colors"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.surface, 0.92) : 'transparent',
                    color: active ? palette.text : palette.muted,
                    opacity: active ? 1 : 0.62,
                  }}
                >
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: dotColor }} />
                  {EDGE_LABELS[kind]}
                </button>
              );
            })}
          </div>
        )}

        <div
          className="pointer-events-auto flex items-center gap-1 rounded-xl p-1 text-[11px] backdrop-blur-md"
          style={{
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.86),
            border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
          }}
        >
          <button
            type="button"
            onClick={() => setFlowEnabled((v) => !v)}
            data-tooltip="Toggle directional data-flow pulses"
            className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 font-medium whitespace-nowrap transition-colors"
            style={{
              backgroundColor: flowEnabled ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
              color: flowEnabled ? palette.accent : palette.muted,
            }}
          >
            <Activity className="h-3 w-3" />
            Flow
          </button>
          {layoutMode === 'force' && (
            <button
              type="button"
              onClick={() => setShowHulls((v) => !v)}
              data-tooltip="Toggle folder cluster halos"
              className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 font-medium whitespace-nowrap transition-colors"
              style={{
                backgroundColor: showHulls ? hexWithAlpha(palette.highlight, 0.14) : 'transparent',
                color: showHulls ? palette.highlight : palette.muted,
              }}
            >
              <Layers className="h-3 w-3" />
              Clusters
            </button>
          )}
        </div>
      </div>

      {/* Bottom-Right Minimap + Camera Controls */}
      <div className="pointer-events-none absolute right-4 bottom-4 z-20 flex flex-col items-end gap-2">
        {graph.nodes.length > 0 && (
          <div
            className="pointer-events-auto overflow-hidden rounded-xl backdrop-blur-md"
            style={{
              backgroundColor: hexWithAlpha(palette.sidebarBg, 0.82),
              border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
            }}
          >
            <canvas
              ref={minimapCanvasRef}
              onClick={handleMinimapClick}
              data-tooltip="Click minimap to pan camera"
              className="block cursor-crosshair"
              style={{ width: '136px', height: '88px' }}
            />
          </div>
        )}

        <div
          className="pointer-events-auto flex items-center gap-1 rounded-xl p-1 backdrop-blur-md"
          style={{
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.86),
            border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
          }}
        >
          {activeFileId && graph.idxMap.has(activeFileId) && (
            <button
              type="button"
              onClick={() => focusNodeById(activeFileId)}
              data-tooltip="Focus active editor file"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-white/5"
              style={{ color: palette.accent }}
            >
              <Crosshair className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              simRef.current.targetScale = Math.min(3.5, simRef.current.targetScale * 1.24);
            }}
            data-tooltip="Zoom in"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-white/5"
            style={{ color: palette.muted }}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              simRef.current.targetScale = Math.max(0.28, simRef.current.targetScale * 0.8);
            }}
            data-tooltip="Zoom out"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-white/5"
            style={{ color: palette.muted }}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={fitCamera}
            data-tooltip="Fit graph"
            data-shortcut="F"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-white/5"
            style={{ color: palette.muted }}
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setPinnedIds(new Set());
              setResetTick((t) => t + 1);
            }}
            data-tooltip="Reset layout & pins"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-white/5"
            style={{ color: palette.muted }}
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* On-Demand Floating Node Inspector (Impact Radius + Pin + References + Symbols) */}
      {selectedNode && (
        <aside
          className="mf-tooltip-pop absolute top-4 right-4 z-25 flex max-h-[calc(100%-9.5rem)] w-72 flex-col overflow-hidden rounded-xl backdrop-blur-md"
          style={{
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.92),
            border: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
            boxShadow: `0 20px 44px -12px ${hexWithAlpha('#000000', 0.55)}`,
          }}
        >
          <div
            className="flex items-start justify-between gap-2 px-4 py-3"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.35)}` }}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: selectedNode.color }} />
                <span className="truncate text-[13px] font-semibold" style={{ color: palette.text }}>
                  {selectedNode.label}
                </span>
              </div>
              <div
                className="mt-0.5 truncate text-[10.5px]"
                style={{ color: palette.muted, fontFamily: `"${fontFamily}", monospace` }}
              >
                {selectedNode.path}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={() => togglePinNode(selectedNode.id)}
                data-tooltip={isSelectedPinned ? 'Unpin node' : 'Pin node position (Right-click)'}
                className="cursor-pointer rounded p-1 transition-colors hover:bg-white/5"
                style={{ color: isSelectedPinned ? palette.accent : palette.muted }}
              >
                {isSelectedPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="cursor-pointer rounded p-1 opacity-60 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="mf-no-scrollbar flex-1 space-y-4 overflow-y-auto px-4 py-3 text-xs">
            {selectedNode.file && (
              <button
                type="button"
                onClick={() => onOpenFile(selectedNode.file!.id)}
                className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg py-2 text-[11.5px] font-semibold transition-opacity hover:opacity-90"
                style={{ backgroundColor: palette.accent, color: palette.bg }}
              >
                Open in Editor
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            )}

            {/* Clean unboxed metrics + Impact Radius depth selector */}
            <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums" style={{ color: palette.muted }}>
              <span>
                {selectedNode.degree} links
                {selectedNode.lineCount !== undefined ? ` · ${selectedNode.lineCount} lines` : ''}
              </span>
              <div
                className="flex items-center rounded-md p-0.5 text-[10px]"
                style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7) }}
              >
                {([1, 2] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setHopDepth(d)}
                    className="cursor-pointer rounded px-1.5 py-0.5 font-medium transition-colors"
                    style={{
                      backgroundColor: hopDepth === d ? hexWithAlpha(palette.accent, 0.2) : 'transparent',
                      color: hopDepth === d ? palette.accent : palette.muted,
                    }}
                  >
                    {d}-hop
                  </button>
                ))}
              </div>
            </div>

            {selectedConnections.outgoing.length > 0 && (
              <div>
                <div className="mb-1.5 text-[11px] font-medium" style={{ color: palette.muted }}>
                  Outgoing ({selectedConnections.outgoing.length})
                </div>
                <div className="space-y-1">
                  {selectedConnections.outgoing.slice(0, 8).map((c, idx) => (
                    <button
                      key={`${c.node.id}_${idx}`}
                      type="button"
                      onClick={() => focusNodeById(c.node.id)}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-white/5"
                    >
                      <span className="truncate text-[11.5px]" style={{ color: palette.text }}>
                        {c.node.label}
                      </span>
                      <span className="shrink-0 text-[10px]" style={{ color: palette.muted }}>
                        {c.relation}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {selectedConnections.incoming.length > 0 && (
              <div>
                <div className="mb-1.5 text-[11px] font-medium" style={{ color: palette.muted }}>
                  Incoming ({selectedConnections.incoming.length})
                </div>
                <div className="space-y-1">
                  {selectedConnections.incoming.slice(0, 8).map((c, idx) => (
                    <button
                      key={`${c.node.id}_${idx}`}
                      type="button"
                      onClick={() => focusNodeById(c.node.id)}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-white/5"
                    >
                      <span className="truncate text-[11.5px]" style={{ color: palette.text }}>
                        {c.node.label}
                      </span>
                      <span className="shrink-0 text-[10px]" style={{ color: palette.muted }}>
                        {c.relation}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {selectedSymbols.length > 0 && (
              <div>
                <div className="mb-1.5 text-[11px] font-medium" style={{ color: palette.muted }}>
                  Symbols
                </div>
                <div className="space-y-1" style={{ fontFamily: `"${fontFamily}", monospace` }}>
                  {selectedSymbols.map((sym, idx) => (
                    <div key={idx} className="flex items-center justify-between text-[11px]">
                      <span className="truncate" style={{ color: palette.text }}>
                        {sym.text}
                      </span>
                      <span className="shrink-0 tabular-nums" style={{ color: palette.muted }}>
                        L{sym.lineIndex + 1}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
};
