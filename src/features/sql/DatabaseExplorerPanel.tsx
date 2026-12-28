import React, { useEffect, useState } from 'react';
import {
  Columns3,
  Database,
  FilePlus2,
  Loader2,
  Network,
  Play,
  RefreshCw,
  Settings,
  Table2,
  Unplug,
} from 'lucide-react';
import { DatabaseConnection, SqlDialect, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import {
  getSqlSchemaTables,
  SQL_DIALECT_META,
  testLiveDatabaseConnection,
} from '../../utils/sqlEngine';
import { formatSelectPreviewQuery } from './sqlStatement';

interface DatabaseExplorerPanelProps {
  connections: DatabaseConnection[];
  activeDatabaseId: string | null;
  sqlDialect: SqlDialect;
  palette: ThemePalette;
  onSelectActiveDatabase: (conn: DatabaseConnection) => void;
  onUpdateConnection: (id: string, patch: Partial<DatabaseConnection>) => void;
  onRunQuery: (sql: string, label?: string) => void;
  onCreateSqlEditor?: (fileName: string, content: string) => void;
  onOpenSchemaDiagram?: (conn: DatabaseConnection) => void;
  onOpenDatabaseSettings: () => void;
  onStatusToast: (msg: string) => void;
}

export const DatabaseExplorerPanel: React.FC<DatabaseExplorerPanelProps> = ({
  connections,
  activeDatabaseId,
  palette,
  onSelectActiveDatabase,
  onUpdateConnection,
  onRunQuery,
  onCreateSqlEditor,
  onOpenSchemaDiagram,
  onOpenDatabaseSettings,
  onStatusToast,
}) => {
  const [disconnected, setDisconnected] = useState(false);
  const [expandedTables, setExpandedTables] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [schemaRev, setSchemaRev] = useState(0);

  const activeConn =
    connections.find((c) => c.id === activeDatabaseId) ?? connections[0] ?? null;

  const toggleTable = (name: string) =>
    setExpandedTables((prev) => ({ ...prev, [name]: !prev[name] }));

  const handleConnect = async (conn: DatabaseConnection) => {
    setLoading(true);
    setDisconnected(false);
    onSelectActiveDatabase(conn);
    try {
      const res = await testLiveDatabaseConnection(conn);
      onUpdateConnection(conn.id, {
        lastTestedAt: new Date().toISOString(),
        lastStatus: res.ok ? 'connected' : 'error',
        lastLatencyMs: res.ok ? res.latencyMs : null,
        serverBanner: res.banner,
      });
      setSchemaRev((r) => r + 1);
      onStatusToast(res.message);
    } finally {
      setLoading(false);
    }
  };

  // Listen for Ctrl+R refresh event without ever leaving the DB tab
  useEffect(() => {
    const onRefresh = () => {
      if (activeConn && !disconnected) {
        void handleConnect(activeConn);
      }
    };
    window.addEventListener('mindforge:db-refresh', onRefresh);
    return () => window.removeEventListener('mindforge:db-refresh', onRefresh);
  }, [activeConn, disconnected]);

  const handleNewQueryFile = (conn: DatabaseConnection, tableName?: string) => {
    if (!onCreateSqlEditor) return;
    onSelectActiveDatabase(conn);
    const meta = SQL_DIALECT_META[conn.dialect];
    const fileName = tableName
      ? `query_${tableName}.sql`
      : `query_${Date.now().toString(36).slice(-4)}.sql`;
    const body = tableName
      ? `-- ${conn.name} (${meta.label})\n-- Highlight a query or keep cursor on a line and press Ctrl+Enter to run.\n\n${formatSelectPreviewQuery(tableName, conn.dialect)}\n`
      : `-- ${conn.name} (${meta.label})\n-- Write your SQL query and press Ctrl+Enter to run.\n\n`;
    onCreateSqlEditor(fileName, body);
  };

  void schemaRev;

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden text-xs"
      style={{ fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif" }}
    >
      {/* Header */}
      <div
        className="flex shrink-0 items-center justify-between gap-1 px-2.5 py-2"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
      >
        <div
          className="flex items-center gap-1.5 text-[10.5px] font-semibold tracking-wider uppercase"
          style={{ color: palette.muted }}
        >
          <Database className="h-3.5 w-3.5" style={{ color: palette.accent }} />
          <span>{disconnected || !activeConn ? 'Databases' : SQL_DIALECT_META[activeConn.dialect].label}</span>
        </div>
        <div className="flex items-center gap-1">
          {!disconnected && activeConn && onOpenSchemaDiagram && (
            <button
              type="button"
              onClick={() => onOpenSchemaDiagram(activeConn)}
              data-tooltip="View database structure (ER diagram)"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded opacity-80 transition-opacity hover:opacity-100"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, 0.12),
                color: palette.accent,
              }}
            >
              <Network className="h-3.5 w-3.5" />
            </button>
          )}
          {!disconnected && activeConn && onCreateSqlEditor && (
            <button
              type="button"
              onClick={() => handleNewQueryFile(activeConn)}
              data-tooltip="New SQL query editor"
              className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold transition-opacity hover:opacity-100"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, 0.16),
                color: palette.accent,
              }}
            >
              <FilePlus2 className="h-3 w-3" />
              <span>Query</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenDatabaseSettings}
            data-tooltip="Manage database connections"
            className="cursor-pointer rounded p-1 opacity-75 transition-opacity hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Body: EITHER Active Database ONLY, OR Connection Switcher when disconnected */}
      <div className="mf-no-scrollbar flex-1 overflow-y-auto p-1.5">
        {disconnected || !activeConn ? (
          <div className="space-y-1.5">
            <div className="px-1.5 pt-1 text-[10.5px]" style={{ color: palette.muted }}>
              Select a database to connect:
            </div>
            {connections.map((conn) => {
              const meta = SQL_DIALECT_META[conn.dialect];
              return (
                <button
                  key={conn.id}
                  type="button"
                  onClick={() => void handleConnect(conn)}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--mf-hover)]"
                  style={{
                    backgroundColor: hexWithAlpha(palette.bg, 0.45),
                    border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                  }}
                >
                  <div className="min-w-0">
                    <div className="truncate text-[11.5px] font-medium" style={{ color: palette.text }}>
                      {conn.name}
                    </div>
                    <div className="truncate font-mono text-[9.5px]" style={{ color: palette.muted }}>
                      {meta.shortLabel} ·{' '}
                      {conn.dialect === 'sqlite' ? conn.filePath || conn.database : `${conn.host}:${conn.port}`}
                    </div>
                  </div>
                  <span
                    className="shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-semibold"
                    style={{
                      backgroundColor: hexWithAlpha(meta.color, 0.14),
                      color: meta.color,
                    }}
                  >
                    Connect
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          (() => {
            const meta = SQL_DIALECT_META[activeConn.dialect];
            const tables = getSqlSchemaTables(activeConn.id);
            const dotColor =
              activeConn.lastStatus === 'connected'
                ? '#34D399'
                : activeConn.lastStatus === 'error'
                  ? '#FB7185'
                  : hexWithAlpha(palette.muted, 0.5);

            return (
              <div className="space-y-1.5">
                {/* Active Database Header Card */}
                <div
                  className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2"
                  style={{
                    backgroundColor: hexWithAlpha(palette.bg, 0.6),
                    border: `1px solid ${hexWithAlpha(meta.color, 0.4)}`,
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: dotColor }} />
                    <div className="min-w-0">
                      <div className="truncate text-[11.5px] font-semibold" style={{ color: palette.text }}>
                        {activeConn.name}
                      </div>
                      <div className="truncate font-mono text-[9.5px]" style={{ color: palette.muted }}>
                        {activeConn.dialect === 'sqlite'
                          ? activeConn.filePath || activeConn.database
                          : `${activeConn.host}:${activeConn.port}/${activeConn.database || ''}`}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void handleConnect(activeConn)}
                      data-tooltip="Refresh schema (Ctrl+R)"
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded opacity-75 transition-opacity hover:opacity-100"
                      style={{ color: meta.color }}
                    >
                      {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDisconnected(true)}
                      data-tooltip="Disconnect & switch database"
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded opacity-70 transition-opacity hover:opacity-100"
                      style={{ color: palette.muted }}
                    >
                      <Unplug className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {/* Tables Tree */}
                <div className="space-y-0.5 px-0.5">
                  <div className="flex items-center justify-between px-1.5 py-1">
                    <span className="text-[10px] font-semibold tracking-wider uppercase" style={{ color: palette.muted }}>
                      Tables ({tables.length})
                    </span>
                    {onOpenSchemaDiagram && (
                      <button
                        type="button"
                        onClick={() => onOpenSchemaDiagram(activeConn)}
                        className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[9.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
                        style={{ color: meta.color }}
                      >
                        <Network className="h-2.5 w-2.5" />
                        <span>ER Map</span>
                      </button>
                    )}
                  </div>
                  {tables.length === 0 ? (
                    <div className="px-2 py-2 text-[10.5px] italic" style={{ color: palette.muted }}>
                      No tables loaded. Click Refresh (Ctrl+R).
                    </div>
                  ) : (
                    tables.map((tbl) => {
                      const tOpen = Boolean(expandedTables[tbl.name]);
                      return (
                        <div key={tbl.name}>
                          <div
                            onClick={() => toggleTable(tbl.name)}
                            className="group flex cursor-pointer items-center justify-between gap-1 rounded px-2 py-1 hover:bg-[var(--mf-hover)]"
                          >
                            <div className="flex min-w-0 items-center gap-1.5">
                              <Table2 className="h-3 w-3 shrink-0" style={{ color: meta.color }} />
                              <span className="truncate font-mono text-[11px]" style={{ color: palette.text }}>
                                {tbl.name}
                              </span>
                              <span className="text-[9.5px] opacity-55" style={{ color: palette.muted }}>
                                {tbl.columns.length}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-0.5">
                              {onCreateSqlEditor && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleNewQueryFile(activeConn, tbl.name);
                                  }}
                                  data-tooltip={`Open query editor for ${tbl.name}`}
                                  className="cursor-pointer rounded p-0.5 opacity-0 transition-opacity group-hover:opacity-85 hover:opacity-100"
                                  style={{ color: palette.muted }}
                                >
                                  <FilePlus2 className="h-2.5 w-2.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRunQuery(
                                    formatSelectPreviewQuery(tbl.name, activeConn.dialect),
                                    `${tbl.name}.sql`
                                  );
                                }}
                                data-tooltip={`Run SELECT * FROM ${tbl.name} LIMIT 50`}
                                className="cursor-pointer rounded p-0.5 opacity-0 transition-opacity group-hover:opacity-90 hover:opacity-100"
                                style={{ color: palette.accent }}
                              >
                                <Play className="h-2.5 w-2.5 fill-current" />
                              </button>
                            </div>
                          </div>
                          {tOpen && (
                            <div className="space-y-0.5 py-0.5 pl-5">
                              {tbl.columns.map((col) => (
                                <div
                                  key={`${tbl.name}:${col.name}`}
                                  className="flex items-center justify-between gap-2 rounded px-1.5 py-0.5 font-mono text-[10px]"
                                >
                                  <span className="flex min-w-0 items-center gap-1 truncate" style={{ color: palette.text }}>
                                    <Columns3 className="h-2.5 w-2.5 shrink-0 opacity-50" style={{ color: palette.muted }} />
                                    <span className="truncate">{col.name}</span>
                                  </span>
                                  <span className="shrink-0 opacity-60" style={{ color: palette.muted }}>
                                    {col.type}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })()
        )}
      </div>

      {/* Footer Hint */}
      <div
        className="shrink-0 px-2.5 py-1.5 text-[10px]"
        style={{
          color: hexWithAlpha(palette.muted, 0.72),
          borderTop: `1px solid ${hexWithAlpha(palette.border, 0.22)}`,
        }}
      >
        <span className="font-mono">Ctrl+R</span> refresh · <span className="font-mono">Ctrl+Enter</span> run query
      </div>
    </div>
  );
};
