import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Database,
  Download,
  Search,
  Table2,
} from 'lucide-react';
import { DatabaseConnection, SqlDialect, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { getSqlSchemaTables, SQL_DIALECT_META, SqlResultSet } from '../utils/sqlEngine';

interface SqlResultGridProps {
  resultSets: SqlResultSet[];
  activeDatabase: DatabaseConnection | null;
  sqlDialect: SqlDialect;
  palette: ThemePalette;
  onRunQuickQuery: (sql: string) => void;
  onToast: (msg: string) => void;
}

function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatCellValue(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

export const SqlResultGrid: React.FC<SqlResultGridProps> = ({
  resultSets,
  activeDatabase,
  sqlDialect,
  palette,
  onRunQuickQuery,
  onToast,
}) => {
  const [activeSetIdx, setActiveSetIdx] = useState(0);
  const [filterText, setFilterText] = useState('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [showSchema, setShowSchema] = useState(true);
  const [copiedKind, setCopiedKind] = useState<'csv' | 'json' | null>(null);

  const clampedIdx = Math.min(activeSetIdx, Math.max(0, resultSets.length - 1));
  const currentSet = resultSets[clampedIdx] ?? null;

  const tables = useMemo(
    () => getSqlSchemaTables(activeDatabase?.id || 'default'),
    [activeDatabase?.id, resultSets]
  );

  const filteredAndSortedRows = useMemo(() => {
    if (!currentSet) return [];
    const q = filterText.trim().toLowerCase();
    let rows = currentSet.rows;
    if (q) {
      rows = rows.filter((row) =>
        currentSet.columns.some((col) => formatCellValue(row[col]).toLowerCase().includes(q))
      );
    }
    if (sortCol) {
      const col = sortCol;
      rows = [...rows].sort((a, b) => {
        const av = a[col];
        const bv = b[col];
        if (av === bv) return 0;
        if (av === null || av === undefined) return 1;
        if (bv === null || bv === undefined) return -1;
        if (typeof av === 'number' && typeof bv === 'number') {
          return sortDir === 'asc' ? av - bv : bv - av;
        }
        const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true });
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }
    return rows;
  }, [currentSet, filterText, sortCol, sortDir]);

  const handleSort = (col: string) => {
    if (sortCol !== col) {
      setSortCol(col);
      setSortDir('asc');
    } else if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortCol(null);
    }
  };

  const buildCsv = () => {
    if (!currentSet) return '';
    const header = currentSet.columns.map(escapeCsvCell).join(',');
    const body = filteredAndSortedRows
      .map((row) => currentSet.columns.map((c) => escapeCsvCell(row[c])).join(','))
      .join('\n');
    return `${header}\n${body}`;
  };

  const handleCopyCsv = () => {
    if (!currentSet) return;
    void navigator.clipboard?.writeText(buildCsv());
    setCopiedKind('csv');
    onToast(`Copied ${filteredAndSortedRows.length} rows as CSV`);
    window.setTimeout(() => setCopiedKind(null), 1500);
  };

  const handleCopyJson = () => {
    if (!currentSet) return;
    void navigator.clipboard?.writeText(JSON.stringify(filteredAndSortedRows, null, 2));
    setCopiedKind('json');
    onToast(`Copied ${filteredAndSortedRows.length} rows as JSON`);
    window.setTimeout(() => setCopiedKind(null), 1500);
  };

  const handleDownloadCsv = () => {
    if (!currentSet) return;
    const blob = new Blob([buildCsv()], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `query-result-${clampedIdx + 1}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Downloaded CSV export');
  };

  const dialectMeta = SQL_DIALECT_META[activeDatabase?.dialect ?? sqlDialect];

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Live Schema Explorer Sidebar */}
      {showSchema && (
        <div
          className="flex w-52 shrink-0 flex-col overflow-hidden"
          style={{
            borderRight: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.45),
          }}
        >
          <div
            className="flex items-center justify-between px-3 py-1.5 text-[10.5px] font-semibold"
            style={{
              borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
              color: palette.muted,
            }}
          >
            <span className="flex items-center gap-1.5">
              <Database className="h-3 w-3" style={{ color: dialectMeta.color }} />
              <span>{activeDatabase?.name ?? dialectMeta.label}</span>
            </span>
            <span className="font-mono text-[10px] tabular-nums">{tables.length} tbl</span>
          </div>
          <div className="mf-no-scrollbar flex-1 overflow-y-auto p-1.5">
            {tables.map((tbl) => (
              <div key={tbl.name} className="mb-1.5">
                <button
                  type="button"
                  onClick={() => onRunQuickQuery(`SELECT * FROM ${tbl.name} LIMIT 50;`)}
                  title={`Click to query ${tbl.name}`}
                  className="flex w-full cursor-pointer items-center justify-between rounded px-2 py-1 text-left font-mono text-[11px] font-medium transition-colors hover:bg-white/5"
                  style={{ color: palette.text }}
                >
                  <span className="flex min-w-0 items-center gap-1.5 truncate">
                    <Table2 className="h-3 w-3 shrink-0" style={{ color: palette.accent }} />
                    <span className="truncate">{tbl.name}</span>
                  </span>
                  <span className="shrink-0 text-[10px] tabular-nums" style={{ color: palette.muted }}>
                    {tbl.rows.length}
                  </span>
                </button>
                <div className="mt-0.5 space-y-0.5 pl-5">
                  {tbl.columns.map((col) => (
                    <div
                      key={`${tbl.name}_${col.name}`}
                      className="flex items-center justify-between gap-2 pr-2 font-mono text-[10px]"
                      style={{ color: palette.muted }}
                    >
                      <span className="truncate">{col.name}</span>
                      <span className="shrink-0 opacity-65">{col.type}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Results Grid Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Grid Controls Toolbar */}
        <div
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[11px]"
          style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.45)}` }}
        >
          <div className="mf-no-scrollbar flex min-w-0 items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={() => setShowSchema((v) => !v)}
              className="cursor-pointer rounded px-1.5 py-0.5 font-medium transition-colors"
              style={{
                backgroundColor: showSchema ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                color: showSchema ? palette.accent : palette.muted,
              }}
            >
              Schema
            </button>

            {resultSets.length > 1 &&
              resultSets.map((rs, idx) => (
                <button
                  key={`${rs.title}_${idx}`}
                  type="button"
                  onClick={() => {
                    setActiveSetIdx(idx);
                    setSortCol(null);
                  }}
                  className="max-w-[180px] cursor-pointer truncate rounded px-2 py-0.5 font-mono text-[10.5px] transition-colors"
                  style={{
                    backgroundColor: idx === clampedIdx ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                    color: idx === clampedIdx ? palette.accent : palette.muted,
                  }}
                >
                  {rs.title}
                </button>
              ))}
          </div>

          {currentSet && (
            <div className="flex shrink-0 items-center gap-2">
              <div
                className="flex items-center gap-1.5 rounded px-2 py-0.5"
                style={{
                  backgroundColor: hexWithAlpha(palette.surface, 0.8),
                  border: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
                }}
              >
                <Search className="h-3 w-3 opacity-60" style={{ color: palette.muted }} />
                <input
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Filter rows..."
                  className="w-28 bg-transparent text-[11px] outline-none"
                  style={{ color: palette.text }}
                />
              </div>

              <span className="font-mono text-[10.5px] tabular-nums" style={{ color: palette.muted }}>
                {filteredAndSortedRows.length}/{currentSet.rows.length} rows
              </span>

              <button
                type="button"
                onClick={handleCopyCsv}
                className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] transition-colors hover:bg-white/5"
                style={{ color: copiedKind === 'csv' ? '#10B981' : palette.muted }}
              >
                {copiedKind === 'csv' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>CSV</span>
              </button>

              <button
                type="button"
                onClick={handleCopyJson}
                className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] transition-colors hover:bg-white/5"
                style={{ color: copiedKind === 'json' ? '#10B981' : palette.muted }}
              >
                {copiedKind === 'json' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>JSON</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadCsv}
                title="Download CSV"
                className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] transition-colors hover:bg-white/5"
                style={{ color: palette.muted }}
              >
                <Download className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>

        {/* Data Table Viewport */}
        {!currentSet ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-xs" style={{ color: palette.muted }}>
            <Table2 className="h-5 w-5 opacity-45" />
            <div>
              Run a <span className="font-mono">.sql</span> file, click any table on the left, or run{' '}
              <span className="font-mono" style={{ color: palette.accent }}>
                sql SELECT * FROM users;
              </span>{' '}
              in the Console.
            </div>
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            <table className="w-full border-collapse text-left font-mono text-[11.5px] tabular-nums">
              <thead className="sticky top-0 z-10" style={{ backgroundColor: palette.surface }}>
                <tr>
                  <th
                    className="w-10 px-2.5 py-1.5 text-right text-[10px] font-medium select-none"
                    style={{
                      color: palette.muted,
                      borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
                      borderRight: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                    }}
                  >
                    #
                  </th>
                  {currentSet.columns.map((col) => {
                    const isSorted = sortCol === col;
                    return (
                      <th
                        key={col}
                        onClick={() => handleSort(col)}
                        className="cursor-pointer px-3 py-1.5 font-semibold whitespace-nowrap select-none transition-colors hover:bg-white/5"
                        style={{
                          color: isSorted ? palette.accent : palette.text,
                          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
                          borderRight: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                        }}
                      >
                        <span className="inline-flex items-center gap-1">
                          <span>{col}</span>
                          {isSorted &&
                            (sortDir === 'asc' ? (
                              <ArrowUp className="h-3 w-3" />
                            ) : (
                              <ArrowDown className="h-3 w-3" />
                            ))}
                        </span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {filteredAndSortedRows.map((row, rIdx) => (
                  <tr
                    key={rIdx}
                    className="transition-colors hover:bg-white/[0.03]"
                    style={{
                      borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
                    }}
                  >
                    <td
                      className="px-2.5 py-1 text-right text-[10px] select-none"
                      style={{
                        color: palette.muted,
                        borderRight: `1px solid ${hexWithAlpha(palette.border, 0.25)}`,
                      }}
                    >
                      {rIdx + 1}
                    </td>
                    {currentSet.columns.map((col) => {
                      const raw = row[col];
                      const isNull = raw === null || raw === undefined;
                      const isNum = typeof raw === 'number';
                      const isBool = typeof raw === 'boolean';
                      return (
                        <td
                          key={col}
                          className={`max-w-[320px] truncate px-3 py-1 ${isNum ? 'text-right' : ''}`}
                          title={formatCellValue(raw)}
                          style={{
                            color: isNull
                              ? hexWithAlpha(palette.muted, 0.55)
                              : isBool
                                ? palette.accent
                                : isNum
                                  ? palette.highlight
                                  : palette.text,
                            fontStyle: isNull ? 'italic' : 'normal',
                            borderRight: `1px solid ${hexWithAlpha(palette.border, 0.2)}`,
                          }}
                        >
                          {formatCellValue(raw)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
