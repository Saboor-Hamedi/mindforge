/**
 * @file src/features/sql/SqlRowInspectorModal.tsx
 * @description Interactive Row Inspector & Safe SQL Generator for SqlResultGrid.
 * Displays all columns of a selected row in a clean vertical form and live-generates
 * an escaped `UPDATE` or `INSERT` statement with one-click Copy or Run.
 * @calledBy src/components/SqlResultGrid.tsx
 * @collaborators
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React, { useMemo, useState } from 'react';
import { Check, Copy, Play, Table2, X } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

interface SqlRowInspectorModalProps {
  tableName: string;
  columns: string[];
  row: Record<string, unknown>;
  palette: ThemePalette;
  onRunSql: (sql: string) => void;
  onClose: () => void;
}

function sqlLiteral(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === '' || /^null$/i.test(trimmed)) return 'NULL';
  if (/^(true|false)$/i.test(trimmed)) return trimmed.toUpperCase();
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return trimmed;
  return `'${raw.replace(/'/g, "''")}'`;
}

function formatInitial(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

export const SqlRowInspectorModal: React.FC<SqlRowInspectorModalProps> = ({
  tableName,
  columns,
  row,
  palette,
  onRunSql,
  onClose,
}) => {
  const [draft, setDraft] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const c of columns) init[c] = formatInitial(row[c]);
    return init;
  });
  const [mode, setMode] = useState<'update' | 'insert'>('update');
  const [copied, setCopied] = useState(false);

  const pkCol = useMemo(
    () => columns.find((c) => c.toLowerCase() === 'id') ?? columns[0] ?? 'id',
    [columns]
  );

  const changedCols = useMemo(
    () => columns.filter((c) => draft[c] !== formatInitial(row[c])),
    [columns, draft, row]
  );

  const generatedSql = useMemo(() => {
    const safeTable = tableName || 'table_name';
    if (mode === 'insert') {
      const colList = columns.join(', ');
      const valList = columns.map((c) => sqlLiteral(draft[c] ?? '')).join(', ');
      return `INSERT INTO ${safeTable} (${colList})\nVALUES (${valList});`;
    }
    const targetCols = changedCols.length > 0 ? changedCols : columns.filter((c) => c !== pkCol);
    const sets = targetCols.map((c) => `  ${c} = ${sqlLiteral(draft[c] ?? '')}`).join(',\n');
    const pkVal = sqlLiteral(formatInitial(row[pkCol]));
    return `UPDATE ${safeTable}\nSET\n${sets}\nWHERE ${pkCol} = ${pkVal};`;
  }, [mode, tableName, columns, changedCols, draft, pkCol, row]);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(generatedSql);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="mf-tooltip-pop flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: palette.surface,
          border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
          color: palette.text,
          fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-4 py-3"
          style={{
            backgroundColor: palette.sidebarBg,
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
          }}
        >
          <div className="flex items-center gap-2 text-xs">
            <Table2 className="h-4 w-4" style={{ color: palette.accent }} />
            <span className="font-semibold">Row Inspector</span>
            <span className="font-mono opacity-65">{tableName}</span>
          </div>
          <div className="flex items-center gap-1.5">
            {(['update', 'insert'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className="cursor-pointer rounded-md px-2 py-0.5 text-[10.5px] font-semibold uppercase"
                style={{
                  backgroundColor: mode === m ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                  color: mode === m ? palette.accent : palette.muted,
                }}
              >
                {m}
              </button>
            ))}
            <button
              type="button"
              onClick={onClose}
              className="ml-1 cursor-pointer rounded p-1 opacity-65 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Editable Column Fields */}
        <div className="mf-no-scrollbar flex-1 space-y-2.5 overflow-y-auto p-4">
          {columns.map((col) => {
            const dirty = draft[col] !== formatInitial(row[col]);
            return (
              <div key={col} className="grid grid-cols-12 items-center gap-2 text-xs">
                <label className="col-span-4 truncate font-mono text-[11px]" style={{ color: dirty ? palette.accent : palette.muted }}>
                  {col}
                  {col === pkCol ? ' (PK)' : ''}
                </label>
                <input
                  value={draft[col] ?? ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, [col]: e.target.value }))}
                  className="col-span-8 rounded-md px-2.5 py-1.5 font-mono text-[11.5px] outline-none"
                  style={{
                    backgroundColor: hexWithAlpha(palette.bg, 0.75),
                    border: `1px solid ${dirty ? palette.accent : hexWithAlpha(palette.border, 0.5)}`,
                    color: palette.text,
                  }}
                />
              </div>
            );
          })}
        </div>

        {/* Live SQL Preview */}
        <div
          className="px-4 py-3"
          style={{
            backgroundColor: palette.sidebarBg,
            borderTop: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
          }}
        >
          <div className="mb-1.5 flex items-center justify-between text-[10.5px]" style={{ color: palette.muted }}>
            <span>Generated SQL Preview</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopy}
                className="flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 font-medium hover:bg-[var(--mf-hover)]"
                style={{ color: copied ? '#34D399' : palette.text }}
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? 'Copied' : 'Copy SQL'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onRunSql(generatedSql);
                  onClose();
                }}
                className="flex cursor-pointer items-center gap-1 rounded px-2.5 py-0.5 font-semibold"
                style={{ backgroundColor: palette.accent, color: palette.bg }}
              >
                <Play className="h-3 w-3 fill-current" />
                <span>Run</span>
              </button>
            </div>
          </div>
          <pre
            className="max-h-28 overflow-auto rounded-lg p-2.5 font-mono text-[11px] leading-relaxed"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.8),
              border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
              color: palette.text,
            }}
          >
            {generatedSql}
          </pre>
        </div>
      </div>
    </div>
  );
};
