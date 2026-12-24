import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Code2,
  Database,
  ExternalLink,
  FileCode2,
  Folder,
  GitBranch,
  Link2,
  Maximize2,
  Network,
  RotateCcw,
  Search,
  Sparkles,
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

type GraphNodeKind = 'root' | 'folder' | 'file' | 'table';
type GraphEdgeKind = 'structure' | 'import' | 'wikilink' | 'sql';

interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  label: string;
  sublabel: string;
  path: string;
  color: string;
  badge: string;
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
  kind: GraphEdgeKind;
  relation: string;
}

interface Point {
  x: number;
  y: number;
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
  'select',
  'where',
  'values',
  'set',
  'from',
  'join',
  'inner',
  'left',
  'right',
  'outer',
  'full',
  'cross',
  'on',
  'as',
  'and',
  'or',
  'not',
  'null',
  'true',
  'false',
  'lateral',
  'unnest',
  'generate_series',
  'dual',
  'table',
  'view',
  'index',
  'if',
  'exists',
  'only',
]);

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

  // Handle relative paths (./foo, ../utils/lexer)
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

  // Handle Python/Lua dotted module imports (e.g. python.graph_indexer, graph_indexer)
  const slashForm = clean.replace(/\./g, '/').toLowerCase();
  const lastSeg = slashForm.split('/').pop() ?? slashForm;

  return files.find((f) => {
    if (f.id === sourceFile.id) return false;
    const lowerPath = f.path.toLowerCase();
    const lowerPathNoExt = stripExt(f.path).toLowerCase();
    const lowerName = f.name.toLowerCase();
    const lowerStem = stripExt(f.name).toLowerCase();
    return (
      lowerPath === clean.toLowerCase() ||
      lowerPathNoExt === slashForm ||
      lowerPathNoExt.endsWith(`/${slashForm}`) ||
      lowerName === clean.toLowerCase() ||
      lowerStem === lastSeg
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
  const cleanSql = content
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ');

  const defRe = /CREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMP(?:ORARY)?\s+)?(?:TABLE|VIEW)\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][A-Za-z0-9_."`]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = defRe.exec(cleanSql)) !== null) {
    const raw = m[1].replace(/["`]/g, '').split('.').pop() ?? '';
    const key = raw.toLowerCase();
    if (key.length > 1 && !SQL_STOPWORDS.has(key)) {
      found.set(key, 'defines');
    }
  }

  const refRe = /\b(?:FROM|JOIN|INTO|UPDATE)\s+([A-Za-z_][A-Za-z0-9_."`]*)/gi;
  while ((m = refRe.exec(cleanSql)) !== null) {
    const raw = m[1].replace(/["`]/g, '').split('.').pop() ?? '';
    const key = raw.toLowerCase();
    if (key.length > 1 && !SQL_STOPWORDS.has(key) && !found.has(key)) {
      found.set(key, 'queries');
    }
  }

  return Array.from(found.entries()).map(([table, relation]) => ({ table, relation }));
}

/**
 * Deterministic clustered force-relaxed layout so every project graph opens clean, legible, and overlap-free.
 */
function computeInitialLayout(nodes: GraphNode[], edges: GraphEdge[]): Record<string, Point> {
  const pos: Record<string, Point> = {};
  const vel: Record<string, Point> = {};

  const folders = nodes.filter((n) => n.kind === 'folder');
  const files = nodes.filter((n) => n.kind === 'file');
  const tables = nodes.filter((n) => n.kind === 'table');

  // 1. Place project root at origin
  for (const n of nodes) {
    vel[n.id] = { x: 0, y: 0 };
    if (n.kind === 'root') {
      pos[n.id] = { x: 0, y: 0 };
    }
  }

  // 2. Place folders radially around origin
  const folderRadius = Math.max(175, folders.length * 36);
  folders.forEach((f, idx) => {
    const angle = (idx / Math.max(1, folders.length)) * Math.PI * 2 - Math.PI / 2;
    pos[f.id] = {
      x: Math.cos(angle) * folderRadius,
      y: Math.sin(angle) * folderRadius,
    };
  });

  // 3. Place files around their parent folder (or outer ring if root-level)
  const filesByParent = new Map<string, GraphNode[]>();
  for (const file of files) {
    const key = file.parentId ?? 'root:workspace';
    const list = filesByParent.get(key) ?? [];
    list.push(file);
    filesByParent.set(key, list);
  }

  for (const [parentKey, group] of filesByParent.entries()) {
    const anchor = pos[parentKey] ?? { x: 0, y: 0 };
    const baseAngle = Math.atan2(anchor.y, anchor.x);
    const orbit = parentKey === 'root:workspace' ? folderRadius + 135 : 125 + Math.min(group.length * 10, 80);
    group.forEach((file, i) => {
      const spread = group.length === 1 ? 0 : ((i / (group.length - 1)) - 0.5) * Math.min(Math.PI * 1.15, group.length * 0.58);
      const ang = parentKey === 'root:workspace' ? (i / Math.max(1, group.length)) * Math.PI * 2 + 0.35 : baseAngle + spread;
      pos[file.id] = {
        x: anchor.x + Math.cos(ang) * orbit,
        y: anchor.y + Math.sin(ang) * orbit,
      };
    });
  }

  // 4. Place SQL tables near the average of their referencing SQL files
  tables.forEach((tbl, idx) => {
    const linked = edges.filter((e) => e.to === tbl.id || e.from === tbl.id);
    if (linked.length > 0) {
      let sx = 0;
      let sy = 0;
      let count = 0;
      for (const e of linked) {
        const other = e.from === tbl.id ? e.to : e.from;
        if (pos[other]) {
          sx += pos[other].x;
          sy += pos[other].y;
          count++;
        }
      }
      if (count > 0) {
        const cx = sx / count;
        const cy = sy / count;
        const ang = Math.atan2(cy, cx) + ((idx % 5) - 2) * 0.32;
        pos[tbl.id] = {
          x: cx + Math.cos(ang) * 125,
          y: cy + Math.sin(ang) * 125,
        };
        return;
      }
    }
    const ang = (idx / Math.max(1, tables.length)) * Math.PI * 2;
    pos[tbl.id] = { x: Math.cos(ang) * 320, y: Math.sin(ang) * 320 };
  });

  // Ensure every node has a starting coordinate
  nodes.forEach((n, idx) => {
    if (!pos[n.id]) {
      const ang = (idx / Math.max(1, nodes.length)) * Math.PI * 2;
      pos[n.id] = { x: Math.cos(ang) * 200, y: Math.sin(ang) * 200 };
    }
  });

  // 5. Force-relaxation iterations (repulsion + edge springs + weak centering)
  const iterations = Math.min(95, Math.max(45, nodes.length * 3));
  for (let step = 0; step < iterations; step++) {
    const cooling = 1 - step / iterations;

    // Pairwise Coulomb repulsion
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      const pa = pos[a.id];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const pb = pos[b.id];
        let dx = pa.x - pb.x;
        let dy = pa.y - pb.y;
        let distSq = dx * dx + dy * dy;
        if (distSq < 1) {
          dx = (i % 2 === 0 ? 1 : -1) * 0.5;
          dy = (j % 2 === 0 ? 1 : -1) * 0.5;
          distSq = 0.5;
        }
        const dist = Math.sqrt(distSq);
        const minGap = a.radius + b.radius + 78;
        const repulse = dist < minGap ? (minGap - dist) * 0.42 + 4200 / distSq : 4200 / distSq;
        const fx = (dx / dist) * repulse;
        const fy = (dy / dist) * repulse;
        if (a.kind !== 'root') {
          vel[a.id].x += fx;
          vel[a.id].y += fy;
        }
        if (b.kind !== 'root') {
          vel[b.id].x -= fx;
          vel[b.id].y -= fy;
        }
      }
    }

    // Spring attraction along edges
    for (const e of edges) {
      const pa = pos[e.from];
      const pb = pos[e.to];
      if (!pa || !pb) continue;
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
      const ideal = e.kind === 'structure' ? 132 : e.kind === 'sql' ? 128 : 195;
      const stiffness = e.kind === 'structure' ? 0.052 : e.kind === 'sql' ? 0.045 : 0.02;
      const force = (dist - ideal) * stiffness;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      if (e.from !== 'root:workspace') {
        vel[e.from].x += fx;
        vel[e.from].y += fy;
      }
      if (e.to !== 'root:workspace') {
        vel[e.to].x -= fx;
        vel[e.to].y -= fy;
      }
    }

    // Integrate + damp
    for (const n of nodes) {
      if (n.kind === 'root') continue;
      // Soft radial gravity toward origin
      vel[n.id].x -= pos[n.id].x * 0.004;
      vel[n.id].y -= pos[n.id].y * 0.004;

      const maxDisp = 18 * cooling + 1.5;
      const mag = Math.sqrt(vel[n.id].x ** 2 + vel[n.id].y ** 2);
      if (mag > maxDisp) {
        vel[n.id].x = (vel[n.id].x / mag) * maxDisp;
        vel[n.id].y = (vel[n.id].y / mag) * maxDisp;
      }
      pos[n.id].x += vel[n.id].x;
      pos[n.id].y += vel[n.id].y;
      vel[n.id].x *= 0.65;
      vel[n.id].y *= 0.65;
    }
  }

  return pos;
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
  const [showFolders, setShowFolders] = useState(true);
  const [showTables, setShowTables] = useState(true);
  const [edgeFilters, setEdgeFilters] = useState<Record<GraphEdgeKind, boolean>>({
    structure: true,
    import: true,
    wikilink: true,
    sql: true,
  });

  const [selectedId, setSelectedId] = useState<string | null>(activeFileId ?? null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [camera, setCamera] = useState({ x: 0, y: 0, scale: 0.92 });
  const [positions, setPositions] = useState<Record<string, Point>>({});
  const [layoutSeed, setLayoutSeed] = useState(0);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragStateRef = useRef<
    | { mode: 'pan'; startClientX: number; startClientY: number; startCamX: number; startCamY: number }
    | { mode: 'node'; nodeId: string; moved: boolean; startClientX: number; startClientY: number; startX: number; startY: number }
    | null
  >(null);

  // Filter workspace nodes & files using active VS Code-style exclusions
  const visibleNodes = useMemo(() => filterVisibleNodes(nodes, excludePatterns), [nodes, excludePatterns]);
  const visibleFiles = useMemo(() => filterVisibleFiles(files, excludePatterns), [files, excludePatterns]);

  // Build full project graph (Root + Folders + Files + SQL Tables + Structure/Imports/Wikilinks/SQL edges)
  const graphData = useMemo(() => {
    const nodeMap = new Map<string, GraphNode>();
    const edges: GraphEdge[] = [];
    const edgeDedupe = new Set<string>();

    const addEdge = (from: string, to: string, kind: GraphEdgeKind, relation: string) => {
      if (from === to) return;
      const key = `${from}->${to}:${kind}`;
      if (edgeDedupe.has(key)) return;
      edgeDedupe.add(key);
      edges.push({ id: key, from, to, kind, relation });
    };

    const visibleNodeIdSet = new Set(visibleNodes.map((n) => n.id));

    if (showFolders) {
      nodeMap.set('root:workspace', {
        id: 'root:workspace',
        kind: 'root',
        label: 'Workspace',
        sublabel: `${visibleFiles.length} files`,
        path: '/',
        color: palette.accent,
        badge: 'ROOT',
        radius: 26,
        degree: 0,
      });

      for (const n of visibleNodes) {
        if (n.kind !== 'folder') continue;
        const folderPath = buildNodePath(n.id, nodes);
        const childCount = visibleNodes.filter((c) => c.parentId === n.id).length;
        nodeMap.set(n.id, {
          id: n.id,
          kind: 'folder',
          label: n.name,
          sublabel: `${childCount} item${childCount === 1 ? '' : 's'}`,
          path: folderPath,
          color: palette.highlight,
          badge: 'DIR',
          radius: 17,
          parentId: n.parentId && visibleNodeIdSet.has(n.parentId) ? n.parentId : 'root:workspace',
          degree: 0,
        });
      }
    }

    // Add visible file nodes
    for (const f of visibleFiles) {
      const badge = getLanguageBadge(f.language);
      const lineCount = f.content.split('\n').length;
      nodeMap.set(f.id, {
        id: f.id,
        kind: 'file',
        label: f.name,
        sublabel: f.path,
        path: f.path,
        color: badge.color,
        badge: badge.short,
        radius: 15,
        file: f,
        language: f.language,
        parentId: showFolders
          ? f.parentId && visibleNodeIdSet.has(f.parentId)
            ? f.parentId
            : 'root:workspace'
          : null,
        lineCount,
        degree: 0,
      });
    }

    // 1. Structure edges (folder hierarchy)
    if (showFolders && edgeFilters.structure) {
      for (const node of nodeMap.values()) {
        if ((node.kind === 'folder' || node.kind === 'file') && node.parentId && nodeMap.has(node.parentId)) {
          addEdge(node.parentId, node.id, 'structure', 'contains');
        }
      }
    }

    // 2. Code imports, 3. Comment/Markdown [[wikilinks]], 4. SQL tables
    for (const f of visibleFiles) {
      if (edgeFilters.import) {
        const specs = extractImports(f);
        for (const spec of specs) {
          const target = resolveImportTarget(spec, f, visibleFiles);
          if (target && nodeMap.has(target.id)) {
            addEdge(f.id, target.id, 'import', `imports ${spec}`);
          }
        }
      }

      if (edgeFilters.wikilink) {
        const links = extractFileWikilinks(f.content, f.language, true);
        for (const link of links) {
          const target = resolveFileWikilink(link.target, visibleFiles);
          if (target && nodeMap.has(target.id)) {
            addEdge(f.id, target.id, 'wikilink', link.inComment ? 'comment [[link]]' : 'markdown [[link]]');
          }
        }
      }

      if (showTables && f.language === 'sql') {
        const tables = extractSqlTables(f.content);
        for (const { table, relation } of tables) {
          const tableId = `sql:${table}`;
          if (!nodeMap.has(tableId)) {
            nodeMap.set(tableId, {
              id: tableId,
              kind: 'table',
              label: table,
              sublabel: 'SQL Table / View',
              path: `schema.${table}`,
              color: '#2DD4BF',
              badge: 'TBL',
              radius: 16,
              degree: 0,
            });
          }
          if (edgeFilters.sql) {
            addEdge(f.id, tableId, 'sql', relation);
          }
        }
      }
    }

    // Compute node degrees & dynamic sizing
    for (const e of edges) {
      const a = nodeMap.get(e.from);
      const b = nodeMap.get(e.to);
      if (a) a.degree += 1;
      if (b) b.degree += 1;
    }

    for (const n of nodeMap.values()) {
      if (n.kind === 'file') {
        n.radius = Math.min(23, 13 + Math.min(6, n.degree * 1.15) + Math.min(4, (n.lineCount ?? 0) / 80));
      } else if (n.kind === 'folder') {
        n.radius = Math.min(22, 15 + Math.min(6, n.degree * 0.9));
      }
    }

    return {
      graphNodes: Array.from(nodeMap.values()),
      graphEdges: edges,
      nodeMap,
    };
  }, [visibleNodes, visibleFiles, nodes, showFolders, showTables, edgeFilters, palette.accent, palette.highlight]);

  // Recompute initial positions when topology changes or user clicks Reset Layout
  const topologyKey = useMemo(
    () =>
      `${layoutSeed}:${showFolders}:${showTables}:${graphData.graphNodes.map((n) => n.id).join(',')}:${graphData.graphEdges.length}`,
    [layoutSeed, showFolders, showTables, graphData.graphNodes, graphData.graphEdges.length]
  );

  useEffect(() => {
    setPositions(computeInitialLayout(graphData.graphNodes, graphData.graphEdges));
  }, [topologyKey]);

  const fitView = useCallback(() => {
    const pts = Object.values(positions);
    const svg = svgRef.current;
    if (pts.length === 0 || !svg) {
      setCamera({ x: 0, y: 0, scale: 0.92 });
      return;
    }
    const rect = svg.getBoundingClientRect();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const spanX = Math.max(240, maxX - minX + 180);
    const spanY = Math.max(200, maxY - minY + 160);
    const scale = Math.max(0.35, Math.min(1.25, Math.min(rect.width / spanX, rect.height / spanY)));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    setCamera({ x: -cx * scale, y: -cy * scale, scale });
  }, [positions]);

  // Spotlight & search matching
  const searchQuery = search.trim().toLowerCase();
  const matchedIds = useMemo(() => {
    if (!searchQuery) return null;
    const set = new Set<string>();
    for (const n of graphData.graphNodes) {
      if (
        n.label.toLowerCase().includes(searchQuery) ||
        n.path.toLowerCase().includes(searchQuery) ||
        n.badge.toLowerCase().includes(searchQuery)
      ) {
        set.add(n.id);
      }
    }
    return set;
  }, [searchQuery, graphData.graphNodes]);

  const focusNodeId = hoveredId ?? selectedId;
  const connectedToFocus = useMemo(() => {
    if (!focusNodeId) return null;
    const neighbors = new Set<string>([focusNodeId]);
    for (const e of graphData.graphEdges) {
      if (e.from === focusNodeId) neighbors.add(e.to);
      if (e.to === focusNodeId) neighbors.add(e.from);
    }
    return neighbors;
  }, [focusNodeId, graphData.graphEdges]);

  const selectedNode = selectedId ? graphData.nodeMap.get(selectedId) ?? null : null;

  const selectedOutgoing = useMemo(() => {
    if (!selectedNode) return [];
    return graphData.graphEdges
      .filter((e) => e.from === selectedNode.id)
      .map((e) => ({ edge: e, node: graphData.nodeMap.get(e.to) }))
      .filter((x): x is { edge: GraphEdge; node: GraphNode } => Boolean(x.node));
  }, [selectedNode, graphData]);

  const selectedIncoming = useMemo(() => {
    if (!selectedNode) return [];
    return graphData.graphEdges
      .filter((e) => e.to === selectedNode.id)
      .map((e) => ({ edge: e, node: graphData.nodeMap.get(e.from) }))
      .filter((x): x is { edge: GraphEdge; node: GraphNode } => Boolean(x.node));
  }, [selectedNode, graphData]);

  const selectedSymbols = useMemo(() => {
    if (!selectedNode?.file) return [];
    return extractFileSymbols(selectedNode.file.content, selectedNode.file.language).slice(0, 14);
  }, [selectedNode]);

  // Pointer handlers for smooth panning + node dragging
  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      mode: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startCamX: camera.x,
      startCamY: camera.y,
    };
  };

  const handleNodePointerDown = (e: React.PointerEvent, nodeId: string) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    svgRef.current?.setPointerCapture(e.pointerId);
    const p = positions[nodeId] ?? { x: 0, y: 0 };
    dragStateRef.current = {
      mode: 'node',
      nodeId,
      moved: false,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: p.x,
      startY: p.y,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;

    if (drag.mode === 'pan') {
      setCamera((c) => ({ ...c, x: drag.startCamX + dx, y: drag.startCamY + dy }));
    } else if (drag.mode === 'node') {
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.moved = true;
      setPositions((prev) => ({
        ...prev,
        [drag.nodeId]: {
          x: drag.startX + dx / camera.scale,
          y: drag.startY + dy / camera.scale,
        },
      }));
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    if (drag.mode === 'node' && !drag.moved) {
      setSelectedId(drag.nodeId);
    } else if (drag.mode === 'pan') {
      const dx = Math.abs(e.clientX - drag.startClientX);
      const dy = Math.abs(e.clientY - drag.startClientY);
      if (dx < 3 && dy < 3) setSelectedId(null);
    }
    dragStateRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    setCamera((c) => ({
      ...c,
      scale: Math.max(0.32, Math.min(2.4, c.scale * factor)),
    }));
  };

  const edgeStyle = (kind: GraphEdgeKind) => {
    switch (kind) {
      case 'wikilink':
        return { color: palette.accent, dash: undefined, width: 1.8 };
      case 'import':
        return { color: '#38BDF8', dash: undefined, width: 1.7 };
      case 'sql':
        return { color: '#2DD4BF', dash: '4 3', width: 1.6 };
      case 'structure':
        return { color: palette.muted, dash: '2 4', width: 1.1 };
    }
  };

  const counts = useMemo(() => {
    const filesCount = graphData.graphNodes.filter((n) => n.kind === 'file').length;
    const foldersCount = graphData.graphNodes.filter((n) => n.kind === 'folder').length;
    const tablesCount = graphData.graphNodes.filter((n) => n.kind === 'table').length;
    return {
      filesCount,
      foldersCount,
      tablesCount,
      wikilinks: graphData.graphEdges.filter((e) => e.kind === 'wikilink').length,
      imports: graphData.graphEdges.filter((e) => e.kind === 'import').length,
      sqlEdges: graphData.graphEdges.filter((e) => e.kind === 'sql').length,
    };
  }, [graphData]);

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden select-none"
      style={{
        backgroundColor: palette.bg,
        color: palette.text,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Top Graph Toolbar */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 py-2.5"
        style={{
          backgroundColor: palette.sidebarBg,
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.78)}`,
        }}
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors"
            style={{
              backgroundColor: palette.surface,
              border: `1px solid ${hexWithAlpha(palette.border, 0.85)}`,
              color: palette.text,
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Editor
          </button>

          <div className="flex items-center gap-2">
            <Network className="h-4 w-4 shrink-0" style={{ color: palette.accent }} />
            <div>
              <div className="text-[13px] font-semibold leading-tight tracking-tight" style={{ color: palette.text }}>
                Project Architecture Graph
              </div>
              <div className="flex items-center gap-1.5 text-[10.5px] tabular-nums" style={{ color: palette.muted }}>
                <span>{counts.filesCount} files</span>
                <span aria-hidden="true">·</span>
                <span>{counts.foldersCount} folders</span>
                {counts.tablesCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{counts.tablesCount} SQL tables</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>{graphData.graphEdges.length} links</span>
              </div>
            </div>
          </div>
        </div>

        {/* Search + Layer Toggles */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex w-52 items-center gap-1.5 rounded-md px-2.5 py-1"
            style={{
              backgroundColor: palette.bg,
              border: `1px solid ${hexWithAlpha(palette.border, 0.9)}`,
            }}
          >
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: palette.muted }} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Find file, folder, table..."
              className="w-full bg-transparent text-xs outline-none"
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

          {/* Edge & Layer Filters */}
          <div
            className="flex items-center gap-0.5 rounded-md p-0.5 text-[11px]"
            style={{ backgroundColor: palette.surface, border: `1px solid ${hexWithAlpha(palette.border, 0.85)}` }}
          >
            {[
              {
                key: 'folders',
                label: 'Folders',
                active: showFolders,
                color: palette.highlight,
                toggle: () => setShowFolders((v) => !v),
              },
              {
                key: 'wikilink',
                label: `Wikilinks (${counts.wikilinks})`,
                active: edgeFilters.wikilink,
                color: palette.accent,
                toggle: () => setEdgeFilters((p) => ({ ...p, wikilink: !p.wikilink })),
              },
              {
                key: 'import',
                label: `Imports (${counts.imports})`,
                active: edgeFilters.import,
                color: '#38BDF8',
                toggle: () => setEdgeFilters((p) => ({ ...p, import: !p.import })),
              },
              {
                key: 'sql',
                label: `SQL (${counts.tablesCount})`,
                active: showTables && edgeFilters.sql,
                color: '#2DD4BF',
                toggle: () => {
                  const next = !(showTables && edgeFilters.sql);
                  setShowTables(next);
                  setEdgeFilters((p) => ({ ...p, sql: next }));
                },
              },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={item.toggle}
                className="flex cursor-pointer items-center gap-1.5 rounded px-2 py-1 font-medium whitespace-nowrap transition-colors"
                style={{
                  backgroundColor: item.active ? hexWithAlpha(item.color, 0.16) : 'transparent',
                  color: item.active ? item.color : palette.muted,
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: item.active ? item.color : hexWithAlpha(palette.muted, 0.4) }}
                />
                {item.label}
              </button>
            ))}
          </div>

          {/* Zoom & Layout Controls */}
          <div
            className="flex items-center gap-0.5 rounded-md p-0.5"
            style={{ backgroundColor: palette.surface, border: `1px solid ${hexWithAlpha(palette.border, 0.85)}` }}
          >
            <button
              type="button"
              onClick={() => setCamera((c) => ({ ...c, scale: Math.min(2.4, c.scale * 1.18) }))}
              data-tooltip="Zoom In"
              className="cursor-pointer rounded p-1.5 transition-colors hover:opacity-100"
              style={{ color: palette.text }}
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCamera((c) => ({ ...c, scale: Math.max(0.32, c.scale / 1.18) }))}
              data-tooltip="Zoom Out"
              className="cursor-pointer rounded p-1.5 transition-colors hover:opacity-100"
              style={{ color: palette.text }}
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={fitView}
              data-tooltip="Fit Entire Project"
              className="cursor-pointer rounded p-1.5 transition-colors hover:opacity-100"
              style={{ color: palette.text }}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setLayoutSeed((s) => s + 1);
                setCamera({ x: 0, y: 0, scale: 0.92 });
              }}
              data-tooltip="Reset Graph Layout"
              className="cursor-pointer rounded p-1.5 transition-colors hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Interactive Graph Viewport + Contextual Node Inspector */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="relative min-w-0 flex-1 overflow-hidden">
          <svg
            ref={svgRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onWheel={handleWheel}
            className="h-full w-full cursor-grab active:cursor-grabbing"
            style={{
              backgroundImage: `radial-gradient(${hexWithAlpha(palette.border, 0.55)} 1px, transparent 1px)`,
              backgroundSize: `${Math.round(24 * camera.scale)}px ${Math.round(24 * camera.scale)}px`,
              backgroundPosition: `${camera.x}px ${camera.y}px`,
            }}
          >
            <defs>
              <marker id="mf-arrow-wikilink" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill={palette.accent} />
              </marker>
              <marker id="mf-arrow-import" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#38BDF8" />
              </marker>
              <marker id="mf-arrow-sql" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#2DD4BF" />
              </marker>
            </defs>

            {/* Centered World Group */}
            <g transform={`translate(${(svgRef.current?.clientWidth ?? 900) / 2 + camera.x}, ${(svgRef.current?.clientHeight ?? 620) / 2 + camera.y}) scale(${camera.scale})`}>
              {/* Edges Layer */}
              {graphData.graphEdges.map((edge) => {
                const a = positions[edge.from];
                const b = positions[edge.to];
                const nodeA = graphData.nodeMap.get(edge.from);
                const nodeB = graphData.nodeMap.get(edge.to);
                if (!a || !b || !nodeA || !nodeB) return null;

                const isHighlighted = focusNodeId ? edge.from === focusNodeId || edge.to === focusNodeId : false;
                const dimmedByFocus = Boolean(focusNodeId && !isHighlighted);
                const dimmedBySearch = Boolean(
                  matchedIds && !matchedIds.has(edge.from) && !matchedIds.has(edge.to)
                );

                const st = edgeStyle(edge.kind);
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
                // Trim edge endpoints to node radii so arrows sit crisply on borders
                const sx = a.x + (dx / dist) * (nodeA.radius + 2);
                const sy = a.y + (dy / dist) * (nodeA.radius + 2);
                const tx = b.x - (dx / dist) * (nodeB.radius + 6);
                const ty = b.y - (dy / dist) * (nodeB.radius + 6);

                // Slight curve for wikilinks & imports so bidirectional/overlapping edges separate clearly
                const curveOffset = edge.kind === 'wikilink' ? 18 : edge.kind === 'import' ? -16 : 0;
                const mx = (sx + tx) / 2 - (dy / dist) * curveOffset;
                const my = (sy + ty) / 2 + (dx / dist) * curveOffset;
                const pathD =
                  curveOffset !== 0 ? `M ${sx} ${sy} Q ${mx} ${my} ${tx} ${ty}` : `M ${sx} ${sy} L ${tx} ${ty}`;

                const baseOpacity = edge.kind === 'structure' ? 0.34 : 0.62;
                const opacity = dimmedByFocus || dimmedBySearch ? 0.08 : isHighlighted ? 0.96 : baseOpacity;

                const marker =
                  edge.kind === 'wikilink'
                    ? 'url(#mf-arrow-wikilink)'
                    : edge.kind === 'import'
                    ? 'url(#mf-arrow-import)'
                    : edge.kind === 'sql'
                    ? 'url(#mf-arrow-sql)'
                    : undefined;

                return (
                  <path
                    key={edge.id}
                    d={pathD}
                    fill="none"
                    stroke={st.color}
                    strokeWidth={isHighlighted ? st.width + 0.8 : st.width}
                    strokeDasharray={st.dash}
                    strokeOpacity={opacity}
                    markerEnd={marker}
                  />
                );
              })}

              {/* Nodes Layer */}
              {graphData.graphNodes.map((node) => {
                const p = positions[node.id];
                if (!p) return null;

                const isSelected = selectedId === node.id;
                const isHovered = hoveredId === node.id;
                const isActiveFile = node.id === activeFileId;
                const isSearchMatch = matchedIds ? matchedIds.has(node.id) : false;
                const dimmedByFocus = Boolean(connectedToFocus && !connectedToFocus.has(node.id));
                const dimmedBySearch = Boolean(matchedIds && !isSearchMatch);
                const opacity = dimmedByFocus || dimmedBySearch ? 0.18 : 1;

                const r = node.radius;

                return (
                  <g
                    key={node.id}
                    transform={`translate(${p.x}, ${p.y})`}
                    opacity={opacity}
                    className="cursor-pointer"
                    onPointerDown={(e) => handleNodePointerDown(e, node.id)}
                    onMouseEnter={() => setHoveredId(node.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (node.kind === 'file') onOpenFile(node.id);
                    }}
                  >
                    {/* Soft selection / active halo */}
                    {(isSelected || isHovered || isActiveFile || isSearchMatch) && (
                      <circle
                        r={r + 8}
                        fill={hexWithAlpha(isSearchMatch ? '#FACC15' : node.color, 0.16)}
                        stroke={hexWithAlpha(isSearchMatch ? '#FACC15' : node.color, 0.55)}
                        strokeWidth={1.25}
                      />
                    )}

                    {/* Shape differentiated by node kind */}
                    {node.kind === 'table' ? (
                      <rect
                        x={-r}
                        y={-r * 0.78}
                        width={r * 2}
                        height={r * 1.56}
                        rx={5}
                        fill={palette.sidebarBg}
                        stroke={node.color}
                        strokeWidth={isSelected || isHovered ? 2.4 : 1.7}
                      />
                    ) : node.kind === 'folder' ? (
                      <rect
                        x={-r}
                        y={-r * 0.82}
                        width={r * 2}
                        height={r * 1.64}
                        rx={7}
                        fill={hexWithAlpha(node.color, 0.16)}
                        stroke={node.color}
                        strokeWidth={isSelected || isHovered ? 2.3 : 1.5}
                      />
                    ) : node.kind === 'root' ? (
                      <circle
                        r={r}
                        fill={hexWithAlpha(palette.accent, 0.22)}
                        stroke={palette.accent}
                        strokeWidth={2.2}
                      />
                    ) : (
                      <circle
                        r={r}
                        fill={isActiveFile ? hexWithAlpha(node.color, 0.26) : palette.sidebarBg}
                        stroke={node.color}
                        strokeWidth={isSelected || isHovered || isActiveFile ? 2.4 : 1.75}
                      />
                    )}

                    {/* Inner Badge */}
                    <text
                      y={3.5}
                      textAnchor="middle"
                      fill={node.kind === 'root' ? palette.text : node.color}
                      fontSize={node.kind === 'root' ? 9 : 8.5}
                      fontWeight={700}
                      style={{ fontFamily: `"${fontFamily}", monospace`, pointerEvents: 'none' }}
                    >
                      {node.badge}
                    </text>

                    {/* Crisp Label below node */}
                    <text
                      y={r + 14}
                      textAnchor="middle"
                      fill={isSelected || isHovered || isActiveFile ? palette.text : hexWithAlpha(palette.text, 0.86)}
                      fontSize={node.kind === 'root' ? 12 : 11}
                      fontWeight={isSelected || isActiveFile || node.kind === 'root' ? 600 : 500}
                      style={{ fontFamily: `"${fontFamily}", monospace`, pointerEvents: 'none' }}
                    >
                      {node.label.length > 26 ? `${node.label.slice(0, 24)}…` : node.label}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>

          {/* Subtle Bottom-Left Interaction Hint & Legend */}
          <div
            className="pointer-events-none absolute bottom-3 left-4 flex flex-wrap items-center gap-4 rounded-lg px-3 py-1.5 text-[11px]"
            style={{
              backgroundColor: hexWithAlpha(palette.sidebarBg, 0.88),
              border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
              color: palette.muted,
            }}
          >
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 rounded-full" style={{ backgroundColor: palette.accent }} />
              Wikilink
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 rounded-full" style={{ backgroundColor: '#38BDF8' }} />
              Import
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-3.5 rounded-full" style={{ backgroundColor: '#2DD4BF' }} />
              SQL Table
            </span>
            <span className="opacity-70">Drag nodes · Scroll to zoom · Double-click file to open</span>
          </div>
        </div>

        {/* Right Node Inspector Drawer */}
        {selectedNode && (
          <aside
            className="flex w-80 shrink-0 flex-col overflow-hidden"
            style={{
              backgroundColor: palette.sidebarBg,
              borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
            }}
          >
            {/* Inspector Header */}
            <div
              className="flex items-start justify-between gap-2 px-4 py-3.5"
              style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.65)}` }}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {selectedNode.kind === 'folder' ? (
                    <Folder className="h-4 w-4 shrink-0" style={{ color: selectedNode.color }} />
                  ) : selectedNode.kind === 'table' ? (
                    <Database className="h-4 w-4 shrink-0" style={{ color: selectedNode.color }} />
                  ) : selectedNode.kind === 'root' ? (
                    <GitBranch className="h-4 w-4 shrink-0" style={{ color: selectedNode.color }} />
                  ) : (
                    <FileCode2 className="h-4 w-4 shrink-0" style={{ color: selectedNode.color }} />
                  )}
                  <span className="truncate text-sm font-semibold" style={{ color: palette.text }}>
                    {selectedNode.label}
                  </span>
                </div>
                <div
                  className="mt-1 truncate font-mono text-[11px]"
                  style={{ color: palette.muted, fontFamily: `"${fontFamily}", monospace` }}
                >
                  {selectedNode.path}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="cursor-pointer rounded p-1 opacity-70 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Metadata + Primary Action */}
            <div
              className="space-y-3 px-4 py-3"
              style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.65)}` }}
            >
              <div className="flex items-center gap-2 text-[11px] tabular-nums" style={{ color: palette.muted }}>
                <span className="font-semibold uppercase" style={{ color: selectedNode.color }}>
                  {selectedNode.kind === 'file' ? selectedNode.language : selectedNode.kind}
                </span>
                {selectedNode.lineCount !== undefined && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{selectedNode.lineCount} lines</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>{selectedNode.degree} connections</span>
              </div>

              {selectedNode.kind === 'file' && (
                <button
                  type="button"
                  onClick={() => onOpenFile(selectedNode.id)}
                  className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: palette.accent,
                    color: palette.bg,
                  }}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open in Editor
                </button>
              )}
            </div>

            {/* Scrollable Connections & Symbols */}
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-3.5 text-xs">
              {/* Outgoing Connections */}
              <div>
                <div className="mb-2 flex items-center justify-between text-[11px] font-semibold" style={{ color: palette.muted }}>
                  <span className="flex items-center gap-1.5">
                    <ArrowUpRight className="h-3.5 w-3.5" />
                    Outgoing ({selectedOutgoing.length})
                  </span>
                </div>
                {selectedOutgoing.length === 0 ? (
                  <div className="text-[11px] opacity-60" style={{ color: palette.muted }}>
                    No outgoing references.
                  </div>
                ) : (
                  <div className="space-y-1">
                    {selectedOutgoing.map(({ edge, node }) => (
                      <button
                        key={edge.id}
                        type="button"
                        onClick={() => setSelectedId(node.id)}
                        onDoubleClick={() => node.kind === 'file' && onOpenFile(node.id)}
                        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left transition-colors"
                        style={{
                          backgroundColor: hexWithAlpha(palette.surface, 0.72),
                          border: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
                        }}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium" style={{ color: palette.text }}>
                            {node.label}
                          </div>
                          <div className="truncate text-[10px]" style={{ color: edgeStyle(edge.kind).color }}>
                            {edge.relation}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[9.5px] font-bold" style={{ color: node.color }}>
                          {node.badge}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Incoming Connections */}
              <div>
                <div className="mb-2 flex items-center justify-between text-[11px] font-semibold" style={{ color: palette.muted }}>
                  <span className="flex items-center gap-1.5">
                    <Link2 className="h-3.5 w-3.5" />
                    Incoming ({selectedIncoming.length})
                  </span>
                </div>
                {selectedIncoming.length === 0 ? (
                  <div className="text-[11px] opacity-60" style={{ color: palette.muted }}>
                    No incoming references.
                  </div>
                ) : (
                  <div className="space-y-1">
                    {selectedIncoming.map(({ edge, node }) => (
                      <button
                        key={edge.id}
                        type="button"
                        onClick={() => setSelectedId(node.id)}
                        onDoubleClick={() => node.kind === 'file' && onOpenFile(node.id)}
                        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left transition-colors"
                        style={{
                          backgroundColor: hexWithAlpha(palette.surface, 0.72),
                          border: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
                        }}
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium" style={{ color: palette.text }}>
                            {node.label}
                          </div>
                          <div className="truncate text-[10px]" style={{ color: edgeStyle(edge.kind).color }}>
                            {edge.relation}
                          </div>
                        </div>
                        <span className="shrink-0 font-mono text-[9.5px] font-bold" style={{ color: node.color }}>
                          {node.badge}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Extracted Symbols for File Nodes */}
              {selectedSymbols.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: palette.muted }}>
                    <Code2 className="h-3.5 w-3.5" />
                    Symbols ({selectedSymbols.length})
                  </div>
                  <div className="space-y-1 font-mono text-[11px]" style={{ fontFamily: `"${fontFamily}", monospace` }}>
                    {selectedSymbols.map((sym, idx) => (
                      <div
                        key={`${sym.text}_${idx}`}
                        className="flex items-center justify-between gap-2 rounded px-2 py-1"
                        style={{ backgroundColor: hexWithAlpha(palette.bg, 0.65) }}
                      >
                        <span className="truncate" style={{ color: palette.text }}>
                          {sym.text}
                        </span>
                        <span className="shrink-0 text-[10px] tabular-nums" style={{ color: palette.muted }}>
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

        {/* Quick floating focus prompt when no node is selected */}
        {!selectedNode && (
          <div
            className="pointer-events-none absolute top-3 right-4 flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px]"
            style={{
              backgroundColor: hexWithAlpha(palette.sidebarBg, 0.88),
              border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
              color: palette.muted,
            }}
          >
            <Sparkles className="h-3 w-3" style={{ color: palette.accent }} />
            Click any node to inspect connections &amp; symbols
          </div>
        )}
      </div>
    </div>
  );
};
