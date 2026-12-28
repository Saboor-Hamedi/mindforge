import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Download,
  FilePlus2,
  GitBranch,
  KeyRound,
  LayoutGrid,
  Link2,
  Maximize2,
  Minus,
  Play,
  Plus,
  Search,
  Table2,
  X,
} from 'lucide-react';
import { DatabaseConnection, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import {
  SQL_DIALECT_META,
  SqlForeignKey,
  SqlTableSchema,
  getSqlSchemaTables,
} from '../../utils/sqlEngine';
import { formatSelectPreviewQuery } from './sqlStatement';

interface DatabaseSchemaDiagramProps {
  connection: DatabaseConnection;
  palette: ThemePalette;
  onRunQuery: (sql: string, label?: string) => void;
  onCreateSqlEditor?: (fileName: string, content: string) => void;
  onClose: () => void;
}

interface NodePos {
  x: number;
  y: number;
}

const CARD_WIDTH = 236;
const HEADER_HEIGHT = 38;
const ROW_HEIGHT = 24;
const CARD_PAD_Y = 6;

function inferRelationships(tables: SqlTableSchema[]): SqlForeignKey[] {
  const byName = new Map<string, SqlTableSchema>();
  for (const t of tables) byName.set(t.name.toLowerCase(), t);

  const explicit: SqlForeignKey[] = [];
  const seen = new Set<string>();

  for (const t of tables) {
    if (t.foreignKeys) {
      for (const fk of t.foreignKeys) {
        const key = `${fk.fromTable}.${fk.fromColumn}->${fk.toTable}.${fk.toColumn}`.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          explicit.push(fk);
        }
      }
    }
  }

  const inferred: SqlForeignKey[] = [];
  for (const t of tables) {
    for (const col of t.columns) {
      const lower = col.name.toLowerCase();
      if (!lower.endsWith('_id') || lower === 'id') continue;
      const stem = lower.slice(0, -3);
      const candidates = [stem, `${stem}s`, `${stem}es`];
      for (const cand of candidates) {
        const target = byName.get(cand);
        if (!target || target.name === t.name) continue;
        const targetPk =
          target.columns.find((c) => c.isPrimaryKey)?.name ??
          target.columns.find((c) => c.name.toLowerCase() === 'id')?.name;
        if (!targetPk) continue;
        const key = `${t.name}.${col.name}->${target.name}.${targetPk}`.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          inferred.push({
            fromTable: t.name,
            fromColumn: col.name,
            toTable: target.name,
            toColumn: targetPk,
            inferred: true,
          });
        }
        break;
      }
    }
  }

  return [...explicit, ...inferred];
}

function buildAutoLayout(tables: SqlTableSchema[]): Record<string, NodePos> {
  const positions: Record<string, NodePos> = {};
  const cols = Math.max(2, Math.ceil(Math.sqrt(tables.length || 1)));
  const gapX = 310;
  const gapY = 250;
  tables.forEach((t, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    positions[t.name] = {
      x: 56 + col * gapX,
      y: 56 + row * gapY,
    };
  });
  return positions;
}

export const DatabaseSchemaDiagram: React.FC<DatabaseSchemaDiagramProps> = ({
  connection,
  palette,
  onRunQuery,
  onCreateSqlEditor,
  onClose,
}) => {
  const meta = SQL_DIALECT_META[connection.dialect];
  const tables = useMemo(() => getSqlSchemaTables(connection.id), [connection.id]);
  const relationships = useMemo(() => inferRelationships(tables), [tables]);

  const [positions, setPositions] = useState<Record<string, NodePos>>(() => buildAutoLayout(tables));
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<NodePos>({ x: 0, y: 0 });
  const [selectedTable, setSelectedTable] = useState<string | null>(tables[0]?.name ?? null);
  const [showInferred, setShowInferred] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedDdl, setCopiedDdl] = useState(false);

  const dragRef = useRef<{
    kind: 'pan' | 'node';
    tableName?: string;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const visibleRels = useMemo(
    () => (showInferred ? relationships : relationships.filter((r) => !r.inferred)),
    [relationships, showInferred]
  );

  const fkColSet = useMemo(() => {
    const s = new Set<string>();
    for (const r of visibleRels) {
      s.add(`${r.fromTable}.${r.fromColumn}`.toLowerCase());
    }
    return s;
  }, [visibleRels]);

  const getCardPos = (tableName: string): NodePos => positions[tableName] ?? { x: 60, y: 60 };

  const getColumnAnchorY = (table: SqlTableSchema, colName: string): number => {
    const idx = Math.max(
      0,
      table.columns.findIndex((c) => c.name.toLowerCase() === colName.toLowerCase())
    );
    return HEADER_HEIGHT + CARD_PAD_Y + idx * ROW_HEIGHT + ROW_HEIGHT / 2;
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-er-card]')) return;
    dragRef.current = {
      kind: 'pan',
      startX: e.clientX,
      startY: e.clientY,
      originX: pan.x,
      originY: pan.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleNodePointerDown = (e: React.PointerEvent<HTMLDivElement>, tableName: string) => {
    e.stopPropagation();
    setSelectedTable(tableName);
    const cur = getCardPos(tableName);
    dragRef.current = {
      kind: 'node',
      tableName,
      startX: e.clientX,
      startY: e.clientY,
      originX: cur.x,
      originY: cur.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const st = dragRef.current;
    if (!st) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (st.kind === 'pan') {
      setPan({ x: st.originX + dx, y: st.originY + dy });
    } else if (st.tableName) {
      setPositions((prev) => ({
        ...prev,
        [st.tableName!]: {
          x: Math.round(st.originX + dx / zoom),
          y: Math.round(st.originY + dy / zoom),
        },
      }));
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const factor = e.deltaY > 0 ? 0.92 : 1.08;
    setZoom((z) => Math.max(0.45, Math.min(1.85, Number((z * factor).toFixed(2)))));
  };

  const selectedObj = tables.find((t) => t.name === selectedTable) ?? null;

  const generateJoinQuery = (tbl: SqlTableSchema) => {
    const rel = visibleRels.find((r) => r.fromTable === tbl.name || r.toTable === tbl.name);
    if (!rel) return formatSelectPreviewQuery(tbl.name, connection.dialect);
    return `-- Join ${rel.fromTable} ↔ ${rel.toTable}\nSELECT *\nFROM ${rel.fromTable}\nINNER JOIN ${rel.toTable}\n  ON ${rel.fromTable}.${rel.fromColumn} = ${rel.toTable}.${rel.toColumn}\nLIMIT 50;\n`;
  };

  const focusTable = (tableName: string) => {
    const pos = getCardPos(tableName);
    setSelectedTable(tableName);
    setPan({ x: Math.round(160 - pos.x * zoom), y: Math.round(100 - pos.y * zoom) });
  };

  const handleCopyDdl = (tbl: SqlTableSchema) => {
    const colsSql = tbl.columns
      .map((c) => `  ${c.name} ${c.type}${c.isPrimaryKey ? ' PRIMARY KEY' : ''}`)
      .join(',\n');
    const ddl = `CREATE TABLE ${tbl.name} (\n${colsSql}\n);\n`;
    void navigator.clipboard?.writeText(ddl);
    setCopiedDdl(true);
    window.setTimeout(() => setCopiedDdl(false), 1500);
  };

  const handleExportSvg = () => {
    let maxX = 800;
    let maxY = 500;
    for (const t of tables) {
      const p = getCardPos(t.name);
      maxX = Math.max(maxX, p.x + CARD_WIDTH + 64);
      maxY = Math.max(maxY, p.y + HEADER_HEIGHT + t.columns.length * ROW_HEIGHT + 80);
    }
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const paths = visibleRels
      .map((rel) => {
        const fromTbl = tables.find((t) => t.name === rel.fromTable);
        const toTbl = tables.find((t) => t.name === rel.toTable);
        if (!fromTbl || !toTbl) return '';
        const p1 = getCardPos(fromTbl.name);
        const p2 = getCardPos(toTbl.name);
        const y1 = p1.y + getColumnAnchorY(fromTbl, rel.fromColumn);
        const y2 = p2.y + getColumnAnchorY(toTbl, rel.toColumn);
        const rtl = p2.x + CARD_WIDTH < p1.x;
        const x1 = rtl ? p1.x : p1.x + CARD_WIDTH;
        const x2 = rtl ? p2.x + CARD_WIDTH : p2.x;
        const dx = Math.max(54, Math.abs(x2 - x1) * 0.48);
        return `<path d="M ${x1} ${y1} C ${rtl ? x1 - dx : x1 + dx} ${y1}, ${rtl ? x2 + dx : x2 - dx} ${y2}, ${x2} ${y2}" fill="none" stroke="${meta.color}" stroke-width="1.6"${rel.inferred ? ' stroke-dasharray="5 4"' : ''}/>`;
      })
      .join('\n');
    const cards = tables
      .map((tbl) => {
        const p = getCardPos(tbl.name);
        const h = HEADER_HEIGHT + tbl.columns.length * ROW_HEIGHT + CARD_PAD_Y * 2;
        const rows = tbl.columns
          .map(
            (c, i) =>
              `<text x="${p.x + 12}" y="${p.y + HEADER_HEIGHT + CARD_PAD_Y + i * ROW_HEIGHT + 16}" fill="${palette.text}" font-size="11" font-family="monospace">${esc(c.name)}</text><text x="${p.x + CARD_WIDTH - 12}" y="${p.y + HEADER_HEIGHT + CARD_PAD_Y + i * ROW_HEIGHT + 16}" fill="${palette.muted}" font-size="10" font-family="monospace" text-anchor="end">${esc(c.type)}</text>`
          )
          .join('');
        return `<rect x="${p.x}" y="${p.y}" width="${CARD_WIDTH}" height="${h}" rx="10" fill="${palette.sidebarBg}" stroke="${palette.border}"/><rect x="${p.x}" y="${p.y}" width="${CARD_WIDTH}" height="${HEADER_HEIGHT}" rx="10" fill="${meta.color}" fill-opacity="0.16"/><text x="${p.x + 12}" y="${p.y + 23}" fill="${palette.text}" font-size="12" font-weight="600" font-family="monospace">${esc(tbl.name)}</text>${rows}`;
      })
      .join('\n');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${maxX}" height="${maxY}" viewBox="0 0 ${maxX} ${maxY}"><rect width="100%" height="100%" fill="${palette.bg}"/>${paths}${cards}</svg>`;
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${connection.name.replace(/[^a-z0-9_-]/gi, '_')}_schema.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{
        backgroundColor: palette.bg,
        color: palette.text,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Top Toolbar */}
      <div
        className="flex shrink-0 items-center justify-between gap-3 px-4 py-2.5"
        style={{
          backgroundColor: palette.sidebarBg,
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
        }}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
            style={{ backgroundColor: hexWithAlpha(meta.color, 0.16), color: meta.color }}
          >
            <Database className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-[13px] font-semibold">{connection.name}</span>
              <span
                className="rounded px-1.5 py-0.5 text-[9.5px] font-semibold"
                style={{ backgroundColor: hexWithAlpha(meta.color, 0.15), color: meta.color }}
              >
                {meta.shortLabel}
              </span>
            </div>
            <div className="text-[10.5px]" style={{ color: palette.muted }}>
              {tables.length} tables · {visibleRels.length} relationships · Drag cards or background
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-[11px]">
          <div
            className="hidden items-center gap-1.5 rounded-md px-2 py-1 sm:flex"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.6),
              border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
            }}
          >
            <Search className="h-3 w-3 opacity-55" style={{ color: palette.muted }} />
            <input
              value={searchQuery}
              onChange={(e) => {
                const v = e.target.value;
                setSearchQuery(v);
                const match = tables.find((t) => t.name.toLowerCase().includes(v.trim().toLowerCase()));
                if (v.trim() && match) setSelectedTable(match.name);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && searchQuery.trim()) {
                  const match = tables.find((t) => t.name.toLowerCase().includes(searchQuery.trim().toLowerCase()));
                  if (match) focusTable(match.name);
                }
              }}
              placeholder="Find table..."
              className="w-24 bg-transparent text-[11px] outline-none"
              style={{ color: palette.text }}
            />
          </div>

          <button
            type="button"
            onClick={handleExportSvg}
            data-tooltip="Export ER diagram as SVG"
            className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 hover:bg-[var(--mf-hover)]"
            style={{
              color: palette.text,
              border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
            }}
          >
            <Download className="h-3 w-3" />
            <span>SVG</span>
          </button>

          <button
            type="button"
            onClick={() => setShowInferred((v) => !v)}
            className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 transition-colors"
            style={{
              backgroundColor: showInferred ? hexWithAlpha(palette.accent, 0.15) : hexWithAlpha(palette.surface, 0.6),
              color: showInferred ? palette.accent : palette.muted,
              border: `1px solid ${hexWithAlpha(showInferred ? palette.accent : palette.border, 0.35)}`,
            }}
          >
            <GitBranch className="h-3 w-3" />
            <span>Inferred</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setPositions(buildAutoLayout(tables));
              setPan({ x: 0, y: 0 });
              setZoom(1);
            }}
            data-tooltip="Reset layout & zoom"
            className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 hover:bg-[var(--mf-hover)]"
            style={{
              color: palette.text,
              border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
            }}
          >
            <LayoutGrid className="h-3 w-3" />
            <span>Arrange</span>
          </button>

          <div
            className="flex items-center rounded-md"
            style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.4)}` }}
          >
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.1).toFixed(2))))}
              className="cursor-pointer px-1.5 py-1 hover:bg-[var(--mf-hover)]"
              style={{ color: palette.muted }}
            >
              <Minus className="h-3 w-3" />
            </button>
            <span className="min-w-[38px] text-center font-mono text-[10px] tabular-nums">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.85, Number((z + 0.1).toFixed(2))))}
              className="cursor-pointer px-1.5 py-1 hover:bg-[var(--mf-hover)]"
              style={{ color: palette.muted }}
            >
              <Plus className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              data-tooltip="Fit 100%"
              className="cursor-pointer px-1.5 py-1 hover:bg-[var(--mf-hover)]"
              style={{ color: palette.muted }}
            >
              <Maximize2 className="h-3 w-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="ml-1 flex h-7 w-7 cursor-pointer items-center justify-center rounded-md hover:bg-[var(--mf-hover-strong)]"
            style={{ color: palette.muted }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Interactive Canvas */}
      <div
        className="relative flex-1 cursor-grab overflow-hidden active:cursor-grabbing"
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        style={{
          backgroundImage: `radial-gradient(${hexWithAlpha(palette.border, 0.38)} 1px, transparent 1px)`,
          backgroundSize: `${22 * zoom}px ${22 * zoom}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
      >
        <div
          className="absolute inset-0 origin-top-left"
          style={{ transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})` }}
        >
          {/* SVG Relationship Connectors */}
          <svg
            width="4000"
            height="3000"
            className="pointer-events-none absolute top-0 left-0 overflow-visible"
          >
            {visibleRels.map((rel) => {
              const fromTbl = tables.find((t) => t.name === rel.fromTable);
              const toTbl = tables.find((t) => t.name === rel.toTable);
              if (!fromTbl || !toTbl) return null;

              const p1 = getCardPos(fromTbl.name);
              const p2 = getCardPos(toTbl.name);
              const y1 = p1.y + getColumnAnchorY(fromTbl, rel.fromColumn);
              const y2 = p2.y + getColumnAnchorY(toTbl, rel.toColumn);

              const rightToLeft = p2.x + CARD_WIDTH < p1.x;
              const x1 = rightToLeft ? p1.x : p1.x + CARD_WIDTH;
              const x2 = rightToLeft ? p2.x + CARD_WIDTH : p2.x;
              const dx = Math.max(54, Math.abs(x2 - x1) * 0.48);
              const c1x = rightToLeft ? x1 - dx : x1 + dx;
              const c2x = rightToLeft ? x2 + dx : x2 - dx;

              const active =
                selectedTable === rel.fromTable || selectedTable === rel.toTable;
              const stroke = active ? meta.color : hexWithAlpha(palette.muted, 0.52);

              return (
                <g key={`${rel.fromTable}.${rel.fromColumn}->${rel.toTable}.${rel.toColumn}`}>
                  <path
                    d={`M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={active ? 2.2 : 1.4}
                    strokeDasharray={rel.inferred ? '5 4' : undefined}
                  />
                  <circle cx={x1} cy={y1} r={3.5} fill={stroke} />
                  <circle cx={x2} cy={y2} r={4} fill={palette.bg} stroke={stroke} strokeWidth={1.8} />
                </g>
              );
            })}
          </svg>

          {/* Table Cards */}
          {tables.map((tbl) => {
            const pos = getCardPos(tbl.name);
            const isSelected = selectedTable === tbl.name;
            const connected = visibleRels.some(
              (r) =>
                (r.fromTable === tbl.name && r.toTable === selectedTable) ||
                (r.toTable === tbl.name && r.fromTable === selectedTable)
            );
            return (
              <div
                key={tbl.name}
                data-er-card="true"
                onPointerDown={(e) => handleNodePointerDown(e, tbl.name)}
                className="absolute overflow-hidden rounded-xl shadow-xl select-none transition-shadow"
                style={{
                  left: pos.x,
                  top: pos.y,
                  width: CARD_WIDTH,
                  backgroundColor: hexWithAlpha(palette.sidebarBg, 0.96),
                  border: `1.5px solid ${
                    isSelected
                      ? meta.color
                      : connected
                        ? hexWithAlpha(meta.color, 0.55)
                        : hexWithAlpha(palette.border, 0.65)
                  }`,
                  boxShadow: isSelected ? `0 12px 32px ${hexWithAlpha(meta.color, 0.18)}` : undefined,
                }}
              >
                {/* Card Header */}
                <div
                  className="flex cursor-move items-center justify-between gap-2 px-3"
                  style={{
                    height: HEADER_HEIGHT,
                    backgroundColor: hexWithAlpha(meta.color, isSelected ? 0.2 : 0.1),
                    borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                  }}
                >
                  <span className="flex min-w-0 items-center gap-1.5 font-mono text-[11.5px] font-semibold">
                    <Table2 className="h-3.5 w-3.5 shrink-0" style={{ color: meta.color }} />
                    <span className="truncate">{tbl.name}</span>
                  </span>
                  <span className="shrink-0 text-[9.5px] tabular-nums" style={{ color: palette.muted }}>
                    {tbl.columns.length} cols
                  </span>
                </div>

                {/* Columns */}
                <div style={{ paddingTop: CARD_PAD_Y, paddingBottom: CARD_PAD_Y }}>
                  {tbl.columns.map((col) => {
                    const isPk = col.isPrimaryKey || col.name.toLowerCase() === 'id';
                    const isFk =
                      col.isForeignKey || fkColSet.has(`${tbl.name}.${col.name}`.toLowerCase());
                    return (
                      <div
                        key={`${tbl.name}.${col.name}`}
                        className="flex items-center justify-between gap-2 px-3 font-mono text-[10.5px]"
                        style={{ height: ROW_HEIGHT }}
                      >
                        <span className="flex min-w-0 items-center gap-1.5 truncate">
                          {isPk ? (
                            <KeyRound className="h-3 w-3 shrink-0 text-amber-400" />
                          ) : isFk ? (
                            <Link2 className="h-3 w-3 shrink-0" style={{ color: meta.color }} />
                          ) : (
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full opacity-30" style={{ backgroundColor: palette.muted }} />
                          )}
                          <span className="truncate" style={{ color: palette.text }}>
                            {col.name}
                          </span>
                        </span>
                        <span className="shrink-0 text-[9.5px] opacity-65" style={{ color: palette.muted }}>
                          {col.type}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Empty State */}
        {tables.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center">
            <Table2 className="h-8 w-8 opacity-30" style={{ color: palette.muted }} />
            <div className="text-sm font-medium">No tables found</div>
            <div className="text-xs" style={{ color: palette.muted }}>
              Connect and refresh your database schema to map table relationships.
            </div>
          </div>
        )}
      </div>

      {/* Bottom Selected Table Quick Actions */}
      {selectedObj && (
        <div
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-4 py-2 text-[11px]"
          style={{
            backgroundColor: palette.sidebarBg,
            borderTop: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
          }}
        >
          <div className="flex items-center gap-2 font-mono">
            <Table2 className="h-3.5 w-3.5" style={{ color: meta.color }} />
            <span className="font-semibold">{selectedObj.name}</span>
            <span style={{ color: palette.muted }}>· {selectedObj.columns.length} columns</span>
            <span style={{ color: palette.muted }}>
              · {visibleRels.filter((r) => r.fromTable === selectedObj.name || r.toTable === selectedObj.name).length} links
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleCopyDdl(selectedObj)}
              className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 font-medium"
              style={{
                backgroundColor: hexWithAlpha(palette.surface, 0.7),
                color: copiedDdl ? '#34D399' : palette.text,
                border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
              }}
            >
              {copiedDdl ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copiedDdl ? 'DDL Copied' : 'Copy DDL'}
            </button>
            <button
              type="button"
              onClick={() => onRunQuery(formatSelectPreviewQuery(selectedObj.name, connection.dialect), `${selectedObj.name}.sql`)}
              className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 font-medium"
              style={{ backgroundColor: hexWithAlpha(palette.accent, 0.16), color: palette.accent }}
            >
              <Play className="h-3 w-3 fill-current" />
              Preview Rows
            </button>
            {onCreateSqlEditor && (
              <button
                type="button"
                onClick={() => onCreateSqlEditor(`join_${selectedObj.name}.sql`, generateJoinQuery(selectedObj))}
                className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 font-medium"
                style={{
                  backgroundColor: hexWithAlpha(palette.surface, 0.7),
                  color: palette.text,
                  border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                }}
              >
                <FilePlus2 className="h-3 w-3" />
                Open JOIN Query
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
