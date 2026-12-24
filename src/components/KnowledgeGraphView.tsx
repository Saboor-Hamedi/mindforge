import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Maximize2,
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

type GraphNodeKind = 'folder' | 'file' | 'table';
type GraphEdgeKind = 'structure' | 'import' | 'wikilink' | 'sql';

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
}

interface GraphEdge {
  id: string;
  from: string;
  to: string;
  fromIdx: number;
  toIdx: number;
  kind: GraphEdgeKind;
  relation: string;
}

interface KnowledgeGraphViewProps {
  nodes: WorkspaceNode[];
  files: FileWithPath[];
  activeFileId: string | null;
  excludePatterns?: string[];
  palette: ThemePalette;
  fontFamily: string;
  onOpenFile: (id: string) => void;
  onClose: () => void;
}

const SQL_STOPWORDS = new Set([
  'select', 'where', 'values', 'set', 'from', 'join', 'inner', 'left', 'right',
  'outer', 'full', 'cross', 'on', 'as', 'and', 'or', 'not', 'null', 'true',
  'false', 'lateral', 'unnest', 'generate_series', 'dual', 'table', 'view',
  'index', 'if', 'exists', 'only',
]);

const EDGE_LABELS: Record<GraphEdgeKind, string> = {
  structure: 'Folders',
  import: 'Imports',
  wikilink: 'Links',
  sql: 'Schema',
};

const EDGE_COLORS: Record<GraphEdgeKind, [number, number, number]> = {
  structure: [0.55, 0.62, 0.72],
  import: [0.38, 0.65, 0.98],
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
    return { title: 'Empty Workspace', subtitle: 'Add files to explore your project architecture' };
  }
  const top = sorted
    .filter(([lang]) => lang !== 'json' && lang !== 'text')
    .slice(0, 3)
    .map(([lang]) => pretty[lang]);
  const stackLabel = top.length > 0 ? top.join(' · ') : pretty[sorted[0][0]];
  return {
    title: `${stackLabel} Project`,
    subtitle: `${files.length} file${files.length === 1 ? '' : 's'} mapped live`,
  };
}

// ── WEBGL SHADER SOURCES (Anti-aliased SDF glow nodes + smooth alpha-blended edges) ──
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

const NODE_VERT = `
  attribute vec2 a_pos;
  attribute float a_size;
  attribute vec4 a_color;
  attribute float a_glow;
  uniform vec2 u_res;
  uniform vec2 u_cam;
  uniform float u_scale;
  uniform float u_dpr;
  varying vec4 v_color;
  varying float v_glow;
  void main() {
    vec2 screen = (a_pos - u_cam) * u_scale + u_res * 0.5;
    vec2 clip = (screen / u_res) * 2.0 - 1.0;
    gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
    gl_PointSize = max(8.0, a_size * u_scale * u_dpr * 2.6);
    v_color = a_color;
    v_glow = a_glow;
  }
`;

const NODE_FRAG = `
  precision mediump float;
  varying vec4 v_color;
  varying float v_glow;
  void main() {
    vec2 p = gl_PointCoord - vec2(0.5);
    float d = length(p);
    if (d > 0.5) discard;

    // Soft outer halo (stronger on hovered/selected nodes)
    float halo = smoothstep(0.5, 0.18, d) * (0.16 + 0.34 * v_glow);
    // Crisp SDF core circle
    float core = 1.0 - smoothstep(0.24, 0.275, d);
    // Subtle bright rim on active/selected nodes
    float ring = smoothstep(0.27, 0.295, d) * (1.0 - smoothstep(0.32, 0.355, d)) * v_glow * 0.85;

    float alpha = clamp((halo + core + ring) * v_color.a, 0.0, 1.0);
    vec3 rgb = mix(v_color.rgb, vec3(1.0), ring * 0.55 + core * 0.12 * v_glow);
    gl_FragColor = vec4(rgb, alpha);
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
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [disabledLayers, setDisabledLayers] = useState<Set<GraphEdgeKind>>(new Set());
  const [rendererMode, setRendererMode] = useState<'webgl' | 'canvas'>('webgl');
  const [resetTick, setResetTick] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const visibleNodes = useMemo(() => filterVisibleNodes(nodes, excludePatterns), [nodes, excludePatterns]);
  const visibleFiles = useMemo(() => filterVisibleFiles(files, excludePatterns), [files, excludePatterns]);
  const projectProfile = useMemo(() => summarizeProjectProfile(visibleFiles), [visibleFiles]);

  // Extract ONLY real relationships present in THIS project (never forces SQL/wikilinks when absent!)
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
      });
    }

    // 3. Structure edges (folder -> children)
    for (const node of nodeList) {
      if (node.parentId && nodeIndex.has(node.parentId)) {
        addEdge(node.parentId, node.id, 'structure', 'contains');
      }
    }

    // 4. Real code imports, real wikilinks, and SQL tables (ONLY if .sql files actually exist!)
    const sqlRgb: [number, number, number] = [0.18, 0.83, 0.75];
    for (const f of visibleFiles) {
      for (const spec of extractImports(f)) {
        const target = resolveImportTarget(spec, f, visibleFiles);
        if (target && nodeIndex.has(target.id)) {
          addEdge(f.id, target.id, 'import', `imports ${spec}`);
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
          });
          addEdge(f.id, tableId, 'sql', relation);
        }
      }
    }

    // Determine which edge layers actually exist in THIS project
    const availableKinds = new Set<GraphEdgeKind>();
    for (const e of rawEdges) availableKinds.add(e.kind);

    return { nodeList, nodeIndex, rawEdges, availableKinds };
  }, [visibleNodes, visibleFiles, nodes, palette.highlight]);

  // Apply user's active layer toggles
  const graph = useMemo(() => {
    const showFolders = !disabledLayers.has('structure');
    const showSql = !disabledLayers.has('sql');

    const activeNodes = fullTopology.nodeList
      .filter((n) => {
        if (n.kind === 'folder' && !showFolders) return false;
        if (n.kind === 'table' && !showSql) return false;
        return true;
      })
      .map((n) => ({ ...n, degree: 0 }));

    const idxMap = new Map<string, number>();
    activeNodes.forEach((n, i) => idxMap.set(n.id, i));

    const activeEdges: GraphEdge[] = [];
    for (const e of fullTopology.rawEdges) {
      if (disabledLayers.has(e.kind)) continue;
      const fi = idxMap.get(e.from);
      const ti = idxMap.get(e.to);
      if (fi === undefined || ti === undefined) continue;
      activeEdges.push({
        id: `${e.from}->${e.to}:${e.kind}`,
        from: e.from,
        to: e.to,
        fromIdx: fi,
        toIdx: ti,
        kind: e.kind,
        relation: e.relation,
      });
      activeNodes[fi].degree++;
      activeNodes[ti].degree++;
    }

    for (const n of activeNodes) {
      if (n.kind === 'file') {
        n.radius = Math.min(18, 9 + Math.min(5, n.degree * 1.1) + Math.min(4, (n.lineCount ?? 0) / 90));
      } else if (n.kind === 'folder') {
        n.radius = Math.min(19, 12 + Math.min(6, n.degree * 0.85));
      }
    }

    const neighborSets = activeNodes.map(() => new Set<number>());
    for (const e of activeEdges) {
      neighborSets[e.fromIdx].add(e.toIdx);
      neighborSets[e.toIdx].add(e.fromIdx);
    }

    return {
      nodes: activeNodes,
      edges: activeEdges,
      idxMap,
      neighborSets,
    };
  }, [fullTopology, disabledLayers]);

  // ── PURE TYPED-ARRAY PHYSICS + CAMERA STATE (ZERO React re-renders during interaction!) ──
  const simRef = useRef({
    px: new Float32Array(0),
    py: new Float32Array(0),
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
  });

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

  // Keep selectedIdx synced with React selectedId
  useEffect(() => {
    simRef.current.selectedIdx = selectedId ? (graph.idxMap.get(selectedId) ?? -1) : -1;
  }, [selectedId, graph.idxMap]);

  // Initialize crisp clustered radial positions whenever topology or resetTick changes
  useEffect(() => {
    const count = graph.nodes.length;
    const px = new Float32Array(count);
    const py = new Float32Array(count);
    const vx = new Float32Array(count);
    const vy = new Float32Array(count);

    const folders = graph.nodes
      .map((n, i) => ({ n, i }))
      .filter((x) => x.n.kind === 'folder');

    const folderRadius = Math.max(135, folders.length * 28);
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
        px[i] = px[parentIdx] + Math.cos(ang) * 95;
        py[i] = py[parentIdx] + Math.sin(ang) * 95;
      } else {
        const ang = (i / Math.max(1, count)) * Math.PI * 2;
        const r = 180 + (i % 3) * 42;
        px[i] = Math.cos(ang) * r;
        py[i] = Math.sin(ang) * r;
      }
      placed.add(i);
    });

    // Fast 50-step pre-warm so graph opens already balanced & readable on frame 1
    for (let step = 0; step < 50; step++) {
      for (let i = 0; i < count; i++) {
        for (let j = i + 1; j < count; j++) {
          let dx = px[i] - px[j];
          let dy = py[i] - py[j];
          let d2 = dx * dx + dy * dy;
          if (d2 < 1) {
            dx = 0.5;
            dy = -0.5;
            d2 = 0.5;
          }
          const d = Math.sqrt(d2);
          const minGap = graph.nodes[i].radius + graph.nodes[j].radius + 68;
          const rep = d < minGap ? (minGap - d) * 0.35 + 3200 / d2 : 3200 / d2;
          const fx = (dx / d) * rep;
          const fy = (dy / d) * rep;
          vx[i] += fx;
          vy[i] += fy;
          vx[j] -= fx;
          vy[j] -= fy;
        }
      }
      for (const e of graph.edges) {
        const dx = px[e.toIdx] - px[e.fromIdx];
        const dy = py[e.toIdx] - py[e.fromIdx];
        const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
        const ideal = e.kind === 'structure' ? 112 : e.kind === 'sql' ? 118 : 168;
        const k = e.kind === 'structure' ? 0.05 : 0.022;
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

    simRef.current.px = px;
    simRef.current.py = py;
    simRef.current.vx = new Float32Array(count);
    simRef.current.vy = new Float32Array(count);
    simRef.current.energy = 0.45;
    simRef.current.hoveredIdx = -1;
    simRef.current.dragIdx = -1;

    // Auto-fit camera cleanly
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
      const spanX = Math.max(260, maxX - minX + 180);
      const spanY = Math.max(220, maxY - minY + 180);
      const fitScale = Math.max(0.45, Math.min(1.25, Math.min(rect.width / spanX, rect.height / spanY)));
      simRef.current.targetCamX = (minX + maxX) / 2;
      simRef.current.targetCamY = (minY + maxY) / 2;
      simRef.current.targetScale = fitScale;
      simRef.current.camX = simRef.current.targetCamX;
      simRef.current.camY = simRef.current.targetCamY;
      simRef.current.scale = fitScale;
    }
  }, [graph, resetTick]);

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
    const spanX = Math.max(260, maxX - minX + 180);
    const spanY = Math.max(220, maxY - minY + 180);
    sim.targetCamX = (minX + maxX) / 2;
    sim.targetCamY = (minY + maxY) / 2;
    sim.targetScale = Math.max(0.42, Math.min(1.4, Math.min(rect.width / spanX, rect.height / spanY)));
  }, []);

  // ── 120FPS WEBGL RENDER + INTERACTIVE PHYSICS LOOP ──
  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    const labelCanvas = labelCanvasRef.current;
    const container = containerRef.current;
    if (!glCanvas || !labelCanvas || !container) return;

    const gl = glCanvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false });
    const labelCtx = labelCanvas.getContext('2d');
    if (!labelCtx) return;

    let edgeProg: WebGLProgram | null = null;
    let nodeProg: WebGLProgram | null = null;
    let edgePosBuf: WebGLBuffer | null = null;
    let edgeColBuf: WebGLBuffer | null = null;
    let nodePosBuf: WebGLBuffer | null = null;
    let nodeSizeBuf: WebGLBuffer | null = null;
    let nodeColBuf: WebGLBuffer | null = null;
    let nodeGlowBuf: WebGLBuffer | null = null;

    if (gl) {
      edgeProg = createProgram(gl, EDGE_VERT, EDGE_FRAG);
      nodeProg = createProgram(gl, NODE_VERT, NODE_FRAG);
      if (edgeProg && nodeProg) {
        edgePosBuf = gl.createBuffer();
        edgeColBuf = gl.createBuffer();
        nodePosBuf = gl.createBuffer();
        nodeSizeBuf = gl.createBuffer();
        nodeColBuf = gl.createBuffer();
        nodeGlowBuf = gl.createBuffer();
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        setRendererMode('webgl');
      } else {
        setRendererMode('canvas');
      }
    } else {
      setRendererMode('canvas');
    }

    let rafId = 0;

    const renderFrame = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (glCanvas.width !== Math.floor(w * dpr) || glCanvas.height !== Math.floor(h * dpr)) {
        glCanvas.width = Math.floor(w * dpr);
        glCanvas.height = Math.floor(h * dpr);
        glCanvas.style.width = `${w}px`;
        glCanvas.style.height = `${h}px`;
      }
      if (labelCanvas.width !== Math.floor(w * dpr) || labelCanvas.height !== Math.floor(h * dpr)) {
        labelCanvas.width = Math.floor(w * dpr);
        labelCanvas.height = Math.floor(h * dpr);
        labelCanvas.style.width = `${w}px`;
        labelCanvas.style.height = `${h}px`;
      }

      const sim = simRef.current;
      const g = graphRef.current;
      const pal = paletteRef.current;
      const q = searchRef.current.trim().toLowerCase();
      const count = g.nodes.length;

      // Smooth spring camera interpolation
      sim.camX += (sim.targetCamX - sim.camX) * 0.18;
      sim.camY += (sim.targetCamY - sim.camY) * 0.18;
      sim.scale += (sim.targetScale - sim.scale) * 0.18;

      // Live soft physics while dragging or settling
      if (count > 0 && (sim.energy > 0.008 || sim.dragIdx !== -1)) {
        const px = sim.px;
        const py = sim.py;
        const vx = sim.vx;
        const vy = sim.vy;

        for (let i = 0; i < count; i++) {
          for (let j = i + 1; j < count; j++) {
            let dx = px[i] - px[j];
            let dy = py[i] - py[j];
            let d2 = dx * dx + dy * dy;
            if (d2 < 1) {
              dx = 0.5;
              dy = -0.5;
              d2 = 0.5;
            }
            const d = Math.sqrt(d2);
            const minGap = g.nodes[i].radius + g.nodes[j].radius + 64;
            const rep = d < minGap ? (minGap - d) * 0.16 + 1800 / d2 : 1800 / d2;
            const fx = (dx / d) * rep * 0.25;
            const fy = (dy / d) * rep * 0.25;
            vx[i] += fx;
            vy[i] += fy;
            vx[j] -= fx;
            vy[j] -= fy;
          }
        }

        for (const e of g.edges) {
          const dx = px[e.toIdx] - px[e.fromIdx];
          const dy = py[e.toIdx] - py[e.fromIdx];
          const d = Math.max(1, Math.sqrt(dx * dx + dy * dy));
          const ideal = e.kind === 'structure' ? 112 : e.kind === 'sql' ? 118 : 168;
          const k = e.kind === 'structure' ? 0.022 : 0.01;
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
          if (i === sim.dragIdx) {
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

      const focusIdx = sim.hoveredIdx !== -1 ? sim.hoveredIdx : sim.selectedIdx;
      const focusNeighbors = focusIdx !== -1 ? g.neighborSets[focusIdx] : null;

      // ── DRAW WEBGL PASS ──
      if (gl && edgeProg && nodeProg && edgePosBuf && edgeColBuf && nodePosBuf && nodeSizeBuf && nodeColBuf && nodeGlowBuf) {
        gl.viewport(0, 0, glCanvas.width, glCanvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        // 1. Batched Edges
        const edgeCount = g.edges.length;
        if (edgeCount > 0) {
          const edgePositions = new Float32Array(edgeCount * 4);
          const edgeColors = new Float32Array(edgeCount * 8);

          for (let i = 0; i < edgeCount; i++) {
            const e = g.edges[i];
            edgePositions[i * 4] = sim.px[e.fromIdx];
            edgePositions[i * 4 + 1] = sim.py[e.fromIdx];
            edgePositions[i * 4 + 2] = sim.px[e.toIdx];
            edgePositions[i * 4 + 3] = sim.py[e.toIdx];

            const isHighlighted = focusIdx !== -1 && (e.fromIdx === focusIdx || e.toIdx === focusIdx);
            const alpha = focusIdx === -1 ? (e.kind === 'structure' ? 0.24 : 0.44) : isHighlighted ? 0.88 : 0.07;
            const [r, gr, b] = EDGE_COLORS[e.kind];

            for (let v = 0; v < 2; v++) {
              const base = i * 8 + v * 4;
              edgeColors[base] = r;
              edgeColors[base + 1] = gr;
              edgeColors[base + 2] = b;
              edgeColors[base + 3] = alpha;
            }
          }

          gl.useProgram(edgeProg);
          gl.uniform2f(gl.getUniformLocation(edgeProg, 'u_res'), w, h);
          gl.uniform2f(gl.getUniformLocation(edgeProg, 'u_cam'), sim.camX, sim.camY);
          gl.uniform1f(gl.getUniformLocation(edgeProg, 'u_scale'), sim.scale);

          const aPos = gl.getAttribLocation(edgeProg, 'a_pos');
          gl.bindBuffer(gl.ARRAY_BUFFER, edgePosBuf);
          gl.bufferData(gl.ARRAY_BUFFER, edgePositions, gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(aPos);
          gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

          const aCol = gl.getAttribLocation(edgeProg, 'a_color');
          gl.bindBuffer(gl.ARRAY_BUFFER, edgeColBuf);
          gl.bufferData(gl.ARRAY_BUFFER, edgeColors, gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(aCol);
          gl.vertexAttribPointer(aCol, 4, gl.FLOAT, false, 0, 0);

          gl.drawArrays(gl.LINES, 0, edgeCount * 2);
        }

        // 2. Batched SDF Glow Nodes
        if (count > 0) {
          const nodePositions = new Float32Array(count * 2);
          const nodeSizes = new Float32Array(count);
          const nodeColors = new Float32Array(count * 4);
          const nodeGlows = new Float32Array(count);

          for (let i = 0; i < count; i++) {
            const n = g.nodes[i];
            nodePositions[i * 2] = sim.px[i];
            nodePositions[i * 2 + 1] = sim.py[i];

            const matchesSearch = !q || n.label.toLowerCase().includes(q) || n.path.toLowerCase().includes(q);
            const isFocus = i === focusIdx;
            const isNeighbor = focusNeighbors?.has(i) ?? false;
            const isActiveFile = n.id === activeFileIdRef.current;

            let alpha = 0.95;
            if (!matchesSearch) alpha = 0.14;
            else if (focusIdx !== -1 && !isFocus && !isNeighbor) alpha = 0.24;

            nodeSizes[i] = n.radius * (isFocus ? 1.24 : isActiveFile ? 1.12 : 1.0);
            nodeGlows[i] = isFocus ? 1.0 : isActiveFile ? 0.65 : isNeighbor ? 0.5 : 0.15;

            nodeColors[i * 4] = n.rgb[0];
            nodeColors[i * 4 + 1] = n.rgb[1];
            nodeColors[i * 4 + 2] = n.rgb[2];
            nodeColors[i * 4 + 3] = alpha;
          }

          gl.useProgram(nodeProg);
          gl.uniform2f(gl.getUniformLocation(nodeProg, 'u_res'), w, h);
          gl.uniform2f(gl.getUniformLocation(nodeProg, 'u_cam'), sim.camX, sim.camY);
          gl.uniform1f(gl.getUniformLocation(nodeProg, 'u_scale'), sim.scale);
          gl.uniform1f(gl.getUniformLocation(nodeProg, 'u_dpr'), dpr);

          const aPos = gl.getAttribLocation(nodeProg, 'a_pos');
          gl.bindBuffer(gl.ARRAY_BUFFER, nodePosBuf);
          gl.bufferData(gl.ARRAY_BUFFER, nodePositions, gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(aPos);
          gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

          const aSize = gl.getAttribLocation(nodeProg, 'a_size');
          gl.bindBuffer(gl.ARRAY_BUFFER, nodeSizeBuf);
          gl.bufferData(gl.ARRAY_BUFFER, nodeSizes, gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(aSize);
          gl.vertexAttribPointer(aSize, 1, gl.FLOAT, false, 0, 0);

          const aCol = gl.getAttribLocation(nodeProg, 'a_color');
          gl.bindBuffer(gl.ARRAY_BUFFER, nodeColBuf);
          gl.bufferData(gl.ARRAY_BUFFER, nodeColors, gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(aCol);
          gl.vertexAttribPointer(aCol, 4, gl.FLOAT, false, 0, 0);

          const aGlow = gl.getAttribLocation(nodeProg, 'a_glow');
          gl.bindBuffer(gl.ARRAY_BUFFER, nodeGlowBuf);
          gl.bufferData(gl.ARRAY_BUFFER, nodeGlows, gl.DYNAMIC_DRAW);
          gl.enableVertexAttribArray(aGlow);
          gl.vertexAttribPointer(aGlow, 1, gl.FLOAT, false, 0, 0);

          gl.drawArrays(gl.POINTS, 0, count);
        }
      }

      // ── CRISP RETINA 2D LABEL PASS (Zero DOM nodes, Zoom-LOD aware) ──
      labelCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      labelCtx.clearRect(0, 0, w, h);

      // Subtle architectural dot grid in background if Canvas fallback
      if (!gl || !edgeProg || !nodeProg) {
        for (const e of g.edges) {
          const x1 = (sim.px[e.fromIdx] - sim.camX) * sim.scale + w * 0.5;
          const y1 = (sim.py[e.fromIdx] - sim.camY) * sim.scale + h * 0.5;
          const x2 = (sim.px[e.toIdx] - sim.camX) * sim.scale + w * 0.5;
          const y2 = (sim.py[e.toIdx] - sim.camY) * sim.scale + h * 0.5;
          const isHi = focusIdx !== -1 && (e.fromIdx === focusIdx || e.toIdx === focusIdx);
          labelCtx.strokeStyle = isHi ? pal.accent : hexWithAlpha(pal.border, focusIdx === -1 ? 0.5 : 0.14);
          labelCtx.lineWidth = isHi ? 1.6 : 1;
          labelCtx.beginPath();
          labelCtx.moveTo(x1, y1);
          labelCtx.lineTo(x2, y2);
          labelCtx.stroke();
        }
        for (let i = 0; i < count; i++) {
          const n = g.nodes[i];
          const sx = (sim.px[i] - sim.camX) * sim.scale + w * 0.5;
          const sy = (sim.py[i] - sim.camY) * sim.scale + h * 0.5;
          labelCtx.fillStyle = n.color;
          labelCtx.beginPath();
          labelCtx.arc(sx, sy, Math.max(4, n.radius * sim.scale * 0.72), 0, Math.PI * 2);
          labelCtx.fill();
        }
      }

      labelCtx.textAlign = 'center';
      labelCtx.textBaseline = 'top';
      const labelFontSize = Math.max(9.5, Math.min(12.5, 11 * Math.pow(sim.scale, 0.35)));
      labelCtx.font = `500 ${labelFontSize.toFixed(1)}px "${fontFamilyRef.current}", monospace`;

      for (let i = 0; i < count; i++) {
        const n = g.nodes[i];
        const sx = (sim.px[i] - sim.camX) * sim.scale + w * 0.5;
        const sy = (sim.py[i] - sim.camY) * sim.scale + h * 0.5;
        if (sx < -80 || sx > w + 80 || sy < -40 || sy > h + 40) continue;

        const matchesSearch = !q || n.label.toLowerCase().includes(q) || n.path.toLowerCase().includes(q);
        const isFocus = i === focusIdx;
        const isNeighbor = focusNeighbors?.has(i) ?? false;
        const isActiveFile = n.id === activeFileIdRef.current;

        // Clean zoom LOD: show all labels when zoomed nicely, or focus/important nodes when zoomed far out
        if (!isFocus && !isNeighbor && !isActiveFile && sim.scale < 0.55 && n.degree < 3 && !q) continue;

        let alpha = 0.82;
        if (!matchesSearch) alpha = 0.14;
        else if (focusIdx !== -1 && !isFocus && !isNeighbor) alpha = 0.18;
        else if (isFocus || isActiveFile) alpha = 1;

        labelCtx.globalAlpha = alpha;
        labelCtx.fillStyle = isFocus ? pal.text : n.kind === 'folder' ? pal.highlight : pal.text;
        const yOff = Math.max(8, n.radius * sim.scale * 0.85) + 6;
        labelCtx.fillText(n.label, sx, sy + yOff);
      }
      labelCtx.globalAlpha = 1;

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Hit-testing helper in world coordinates
  const pickNodeAt = (clientX: number, clientY: number): number => {
    const container = containerRef.current;
    if (!container) return -1;
    const rect = container.getBoundingClientRect();
    const sim = simRef.current;
    const g = graphRef.current;
    const wx = (clientX - rect.left - rect.width * 0.5) / sim.scale + sim.camX;
    const wy = (clientY - rect.top - rect.height * 0.5) / sim.scale + sim.camY;

    let best = -1;
    let bestDist = Infinity;
    for (let i = 0; i < g.nodes.length; i++) {
      const dx = sim.px[i] - wx;
      const dy = sim.py[i] - wy;
      const hitR = Math.max(16, g.nodes[i].radius * 1.35) / Math.max(0.6, sim.scale);
      const d = Math.hypot(dx, dy);
      if (d <= hitR && d < bestDist) {
        best = i;
        bestDist = d;
      }
    }
    return best;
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
      sim.energy = 0.4;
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
        if (node) setSelectedId((prev) => (prev === node.id ? null : node.id));
      }
    }
    if (sim.isPanning) {
      const moved = Math.hypot(e.clientX - sim.panStartX, e.clientY - sim.panStartY) > 4;
      sim.isPanning = false;
      if (!moved) setSelectedId(null);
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
    const nextScale = Math.max(0.28, Math.min(3.4, sim.targetScale * factor));
    const mx = e.clientX - rect.left - rect.width * 0.5;
    const my = e.clientY - rect.top - rect.height * 0.5;
    const worldX = mx / sim.targetScale + sim.targetCamX;
    const worldY = my / sim.targetScale + sim.targetCamY;
    sim.targetScale = nextScale;
    sim.targetCamX = worldX - mx / nextScale;
    sim.targetCamY = worldY - my / nextScale;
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
    if (!selectedNode) return { outgoing: [] as Array<{ node: GraphNode; relation: string }>, incoming: [] as Array<{ node: GraphNode; relation: string }> };
    const outgoing: Array<{ node: GraphNode; relation: string }> = [];
    const incoming: Array<{ node: GraphNode; relation: string }> = [];
    for (const e of graph.edges) {
      if (e.from === selectedNode.id) {
        outgoing.push({ node: graph.nodes[e.toIdx], relation: e.relation });
      } else if (e.to === selectedNode.id) {
        incoming.push({ node: graph.nodes[e.fromIdx], relation: e.relation });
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

  const availableLayerOrder: GraphEdgeKind[] = (['structure', 'import', 'wikilink', 'sql'] as GraphEdgeKind[]).filter(
    (k) => fullTopology.availableKinds.has(k)
  );

  return (
    <div
      className="relative flex min-h-0 flex-1 overflow-hidden select-none"
      style={{
        backgroundColor: palette.bg,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Full-Bleed WebGL2 + Retina Label Canvas */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        className="relative h-full w-full flex-1 cursor-grab active:cursor-grabbing"
        style={{
          backgroundImage: `radial-gradient(${hexWithAlpha(palette.border, 0.35)} 1px, transparent 1px)`,
          backgroundSize: '28px 28px',
        }}
      >
        <canvas ref={glCanvasRef} className="pointer-events-none absolute inset-0" />
        <canvas ref={labelCanvasRef} className="pointer-events-none absolute inset-0" />
      </div>

      {/* Top-Left Floating Project Context + Filter */}
      <div className="pointer-events-none absolute top-4 left-4 z-20 flex flex-col gap-2.5">
        <div
          className="pointer-events-auto flex items-center gap-3 rounded-xl px-3 py-2 backdrop-blur-md"
          style={{
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.84),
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
            <div className="text-[12.5px] font-semibold tracking-tight" style={{ color: palette.text }}>
              {projectProfile.title}
            </div>
            <div className="text-[10.5px] tabular-nums" style={{ color: palette.muted }}>
              {projectProfile.subtitle} · {graph.edges.length} connections · {rendererMode === 'webgl' ? 'WebGL' : '2D'}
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
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Locate node..."
              className="w-36 bg-transparent text-[11.5px] outline-none"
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
      </div>

      {/* Bottom-Left Floating Dynamic Layer Switches (ONLY relationships actually found in THIS project!) */}
      {availableLayerOrder.length > 0 && (
        <div
          className="absolute bottom-4 left-4 z-20 flex items-center gap-1 rounded-xl p-1 text-[11px] backdrop-blur-md"
          style={{
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.84),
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
                  backgroundColor: active ? hexWithAlpha(palette.surface, 0.9) : 'transparent',
                  color: active ? palette.text : palette.muted,
                  opacity: active ? 1 : 0.65,
                }}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: dotColor }} />
                {EDGE_LABELS[kind]}
              </button>
            );
          })}
        </div>
      )}

      {/* Bottom-Right Floating Camera Controls */}
      <div
        className="absolute right-4 bottom-4 z-20 flex items-center gap-1 rounded-xl p-1 backdrop-blur-md"
        style={{
          backgroundColor: hexWithAlpha(palette.sidebarBg, 0.84),
          border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
        }}
      >
        <button
          type="button"
          onClick={() => {
            simRef.current.targetScale = Math.min(3.4, simRef.current.targetScale * 1.24);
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
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-white/5"
          style={{ color: palette.muted }}
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setResetTick((t) => t + 1)}
          data-tooltip="Re-simulate layout"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-white/5"
          style={{ color: palette.muted }}
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* On-Demand Floating Node Inspector (ONLY appears when user clicks a node!) */}
      {selectedNode && (
        <aside
          className="mf-tooltip-pop absolute top-4 right-4 z-25 flex max-h-[calc(100%-5.5rem)] w-72 flex-col overflow-hidden rounded-xl backdrop-blur-md"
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
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="cursor-pointer rounded p-1 opacity-60 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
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

            <div className="flex items-center gap-3 text-[11px] tabular-nums" style={{ color: palette.muted }}>
              <span>{selectedNode.degree} connections</span>
              {selectedNode.lineCount !== undefined && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{selectedNode.lineCount} lines</span>
                </>
              )}
            </div>

            {selectedConnections.outgoing.length > 0 && (
              <div>
                <div className="mb-1.5 text-[11px] font-medium" style={{ color: palette.muted }}>
                  References ({selectedConnections.outgoing.length})
                </div>
                <div className="space-y-1">
                  {selectedConnections.outgoing.slice(0, 8).map((c, idx) => (
                    <button
                      key={`${c.node.id}_${idx}`}
                      type="button"
                      onClick={() => setSelectedId(c.node.id)}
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
                  Referenced by ({selectedConnections.incoming.length})
                </div>
                <div className="space-y-1">
                  {selectedConnections.incoming.slice(0, 8).map((c, idx) => (
                    <button
                      key={`${c.node.id}_${idx}`}
                      type="button"
                      onClick={() => setSelectedId(c.node.id)}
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
