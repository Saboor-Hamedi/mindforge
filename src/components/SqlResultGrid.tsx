import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Copy,
  Database,
  Download,
  Gauge,
  Search,
  Star,
  Table2,
  X,
} from 'lucide-react';
import { DatabaseConnection, SqlDialect, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { getSqlSchemaTables, SQL_DIALECT_META, SqlResultSet } from '../utils/sqlEngine';
import {
  buildExplainQuery,
  loadSqlHistory,
  recordSqlHistoryEntry,
  saveSqlHistory,
  SqlHistoryItem,
} from '../features/sql/sqlHistory';
import { SqlRowInspectorModal } from '../features/sql/SqlRowInspectorModal';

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
  const [leftTab, setLeftTab] = useState<'schema' | 'history'>('schema');
  const [history, setHistory] = useState<SqlHistoryItem[]>(() => loadSqlHistory(activeDatabase?.id || 'default'));
  const [selectedCell, setSelectedCell] = useState<{ col: string; value: string } | null>(null);
  const [inspectingRow, setInspectingRow] = useState<Record<string, unknown> | null>(null);
  const [copiedKind, setCopiedKind] = useState<'csv' | 'json' | 'md' | null>(null);

  const connKey = activeDatabase?.id || 'default';
  const clampedIdx = Math.min(activeSetIdx, Math.max(0, resultSets.length - 1));
  const currentSet = resultSets[clampedIdx] ?? null;

  useEffect(() => {
    setHistory(loadSqlHistory(connKey));
  }, [connKey]);

  useEffect(() => {
    if (!currentSet?.statement) return;
    setHistory(recordSqlHistoryEntry(connKey, currentSet.statement, currentSet.rowCount));
  }, [connKey, currentSet?.statement, currentSet?.rowCount]);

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

  const handleCopyMarkdown = () => {
    if (!currentSet) return;
    const cols = currentSet.columns;
    const head = `| ${cols.join(' | ')} |`;
    const sep = `| ${cols.map(() => '---').join(' | ')} |`;
    const rows = filteredAndSortedRows
      .slice(0, 100)
      .map((r) => `| ${cols.map((c) => formatCellValue(r[c]).replace(/\|/g, '\\|')).join(' | ')} |`);
    void navigator.clipboard?.writeText([head, sep, ...rows].join('\n'));
    setCopiedKind('md');
    onToast(`Copied ${Math.min(100, filteredAndSortedRows.length)} rows as Markdown`);
    window.setTimeout(() => setCopiedKind(null), 1500);
  };

  const handleDownloadJson = () => {
    if (!currentSet) return;
    const blob = new Blob([JSON.stringify(filteredAndSortedRows, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `query-result-${clampedIdx + 1}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Downloaded JSON export');
  };

  const toggleStarHistory = (id: string) => {
    const next = history.map((it) => (it.id === id ? { ...it, starred: !it.starred } : it));
    setHistory(next);
    saveSqlHistory(connKey, next);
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
            className="flex items-center justify-between px-2 py-1.5 text-[10.5px] font-semibold"
            style={{
              borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
              color: palette.muted,
            }}
          >
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setLeftTab('schema')}
                className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px]"
                style={{
                  backgroundColor: leftTab === 'schema' ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                  color: leftTab === 'schema' ? palette.accent : palette.muted,
                }}
              >
                <Database className="h-3 w-3" style={{ color: dialectMeta.color }} />
                <span>Schema</span>
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('history')}
                className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px]"
                style={{
                  backgroundColor: leftTab === 'history' ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                  color: leftTab === 'history' ? palette.accent : palette.muted,
                }}
              >
                <Clock className="h-3 w-3" />
                <span>History</span>
              </button>
            </div>
            <span className="font-mono text-[10px] tabular-nums">
              {leftTab === 'schema' ? `${tables.length} tbl` : history.length}
            </span>
          </div>
          <div className="mf-no-scrollbar flex-1 overflow-y-auto p-1.5">
            {leftTab === 'history' ? (
              history.length === 0 ? (
                <div className="px-2 py-4 text-center text-[10.5px]" style={{ color: palette.muted }}>
                  Executed queries will appear here.
                </div>
              ) : (
                [...history]
                  .sort((a, b) => Number(Boolean(b.starred)) - Number(Boolean(a.starred)))
                  .map((item) => (
                    <div
                      key={item.id}
                      className="group mb-1 rounded-md p-1.5 transition-colors hover:bg-[var(--mf-hover)]"
                      style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.25)}` }}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <button
                          type="button"
                          onClick={() => onRunQuickQuery(item.sql)}
                          className="line-clamp-2 flex-1 cursor-pointer text-left font-mono text-[10px] leading-snug"
                          style={{ color: palette.text }}
                          title={item.sql}
                        >
                          {item.sql}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleStarHistory(item.id)}
                          className="shrink-0 cursor-pointer p-0.5 opacity-60 hover:opacity-100"
                          style={{ color: item.starred ? '#FACC15' : palette.muted }}
                        >
                          <Star className={`h-3 w-3 ${item.starred ? 'fill-current' : ''}`} />
                        </button>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between font-mono text-[9px] opacity-60" style={{ color: palette.muted }}>
                        <span>{item.rowCount} rows</span>
                        <span>{item.timestamp}</span>
                      </div>
                    </div>
                  ))
              )
            ) : tables.map((tbl) => (
              <div key={tbl.name} className="mb-1.5">
                <button
                  type="button"
                  onClick={() => onRunQuickQuery(`SELECT * FROM ${tbl.name} LIMIT 50;`)}
                  title={`Click to query ${tbl.name}`}
                  className="flex w-full cursor-pointer items-center justify-between rounded px-2 py-1 text-left font-mono text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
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
                className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] transition-colors hover:bg-[var(--mf-hover)]"
                style={{ color: copiedKind === 'csv' ? '#10B981' : palette.muted }}
              >
                {copiedKind === 'csv' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>CSV</span>
              </button>

              <button
                type="button"
                onClick={handleCopyJson}
                className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] transition-colors hover:bg-[var(--mf-hover)]"
                style={{ color: copiedKind === 'json' ? '#10B981' : palette.muted }}
              >
                {copiedKind === 'json' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>JSON</span>
              </button>

              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] transition-colors hover:bg-[var(--mf-hover)]"
                style={{ color: copiedKind === 'md' ? '#10B981' : palette.muted }}
              >
                {copiedKind === 'md' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>MD</span>
              </button>

              {currentSet.statement && (
                <button
                  type="button"
                  onClick={() =>
                    onRunQuickQuery(
                      buildExplainQuery(currentSet.statement, activeDatabase?.dialect ?? sqlDialect)
                    )
                  }
                  title="Run EXPLAIN query plan"
                  className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] transition-colors hover:bg-[var(--mf-hover)]"
                  style={{ color: palette.accent }}
                >
                  <Gauge className="h-3 w-3" />
                  <span>Explain</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleDownloadCsv}
                title="Download CSV"
                className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] transition-colors hover:bg-[var(--mf-hover)]"
                style={{ color: palette.muted }}
              >
                <Download className="h-3 w-3" />
              </button>

              <button
                type="button"
                onClick={handleDownloadJson}
                title="Download JSON"
                className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] transition-colors hover:bg-[var(--mf-hover)]"
                style={{ color: palette.muted }}
              >
                <span className="font-mono text-[9.5px]">.json</span>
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
                        className="cursor-pointer px-3 py-1.5 font-semibold whitespace-nowrap select-none transition-colors hover:bg-[var(--mf-hover)]"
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
                    className="transition-colors hover:bg-[var(--mf-hover)]"
                    style={{
                      borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
                    }}
                  >
                    <td
                      onClick={() => setInspectingRow(row)}
                      title="Click to inspect & generate UPDATE/INSERT SQL for this row"
                      className="cursor-pointer px-2.5 py-1 text-right text-[10px] select-none hover:underline"
                      style={{
                        color: palette.accent,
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
                          onClick={() => setSelectedCell({ col, value: formatCellValue(raw) })}
                          className={`max-w-[320px] cursor-pointer truncate px-3 py-1 hover:bg-[var(--mf-hover)] ${isNum ? 'text-right' : ''}`}
                          title="Click to inspect full cell value"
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

        {/* Click-to-Inspect Cell Detail Strip */}
        {selectedCell && (
          <div
            className="flex shrink-0 items-center justify-between gap-3 px-3 py-1.5 text-[11px]"
            style={{
              backgroundColor: palette.sidebarBg,
              borderTop: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
            }}
          >
            <div className="flex min-w-0 items-center gap-2 font-mono">
              <span className="shrink-0 font-semibold" style={{ color: palette.accent }}>
                {selectedCell.col}:
              </span>
              <span className="truncate" style={{ color: palette.text }}>
                {selectedCell.value}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(selectedCell.value);
                  onToast(`Copied ${selectedCell.col} value`);
                }}
                className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] hover:bg-[var(--mf-hover)]"
                style={{ color: palette.muted }}
              >
                <Copy className="h-3 w-3" />
                <span>Copy</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedCell(null)}
                className="cursor-pointer rounded p-0.5 opacity-60 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}
        {inspectingRow && currentSet && (
          <SqlRowInspectorModal
            tableName={
              currentSet.statement.match(/\bFROM\s+[`"]?([A-Za-z_][\w.]*)[`"]?/i)?.[1] ??
              currentSet.title.replace(/\.sql$/i, '')
            }
            columns={currentSet.columns}
            row={inspectingRow}
            palette={palette}
            onRunSql={(sql) => {
              onRunQuickQuery(sql);
              onToast('Executed row statement');
            }}
            onClose={() => setInspectingRow(null)}
          />
        )}
      </div>
    </div>
  );
};
