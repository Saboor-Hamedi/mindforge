import React, { useMemo, useState } from 'react';
import {
  Check,
  Database,
  Eye,
  EyeOff,
  FilePlus2,
  Loader2,
  Play,
  Plus,
  Table2,
  Trash2,
} from 'lucide-react';
import {
  AppSettings,
  DatabaseConnection,
  DatabaseSslMode,
  SqlDialect,
  ThemePalette,
} from '../types';
import { hexWithAlpha } from '../data/themes';
import {
  getSqlSchemaTables,
  SQL_DIALECT_META,
  testLiveDatabaseConnection,
} from '../utils/sqlEngine';
import { formatSelectPreviewQuery } from '../features/sql/sqlStatement';

interface DatabaseSettingsPanelProps {
  settings: AppSettings;
  palette: ThemePalette;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onCreatePythonDbScript?: (path: string, content: string) => void;
  onStatusToast?: (msg: string) => void;
}

const MAJOR_DIALECTS: SqlDialect[] = ['postgresql', 'mariadb', 'sqlite'];
const SSL_MODES: DatabaseSslMode[] = ['disable', 'prefer', 'require', 'verify-full'];

export const DatabaseSettingsPanel: React.FC<DatabaseSettingsPanelProps> = ({
  settings,
  palette,
  onUpdateSettings,
  onCreatePythonDbScript,
  onStatusToast,
}) => {
  const connections = settings.databaseConnections ?? [];
  const [selectedId, setSelectedId] = useState<string>(
    settings.activeDatabaseId ?? connections[0]?.id ?? ''
  );
  const [showPassword, setShowPassword] = useState(false);
  const [testingConnId, setTestingConnId] = useState<string | null>(null);
  const [testBanner, setTestBanner] = useState<{ ok: boolean; msg: string } | null>(null);
  const [schemaRev, setSchemaRev] = useState(0);

  const selected = useMemo(
    () => connections.find((c) => c.id === selectedId) ?? connections[0] ?? null,
    [connections, selectedId]
  );

  const schemaTables = useMemo(
    () => (selected ? getSqlSchemaTables(selected.id) : []),
    [selected, schemaRev]
  );

  const updateConnection = (id: string, patch: Partial<DatabaseConnection>) => {
    const next = connections.map((c) => (c.id === id ? { ...c, ...patch } : c));
    onUpdateSettings({
      databaseConnections: next,
      ...(id === settings.activeDatabaseId && patch.dialect ? { sqlDialect: patch.dialect } : {}),
    });
  };

  const handleSetActive = (conn: DatabaseConnection) => {
    onUpdateSettings({ activeDatabaseId: conn.id, sqlDialect: conn.dialect });
    onStatusToast?.(`Active database: ${conn.name} (${SQL_DIALECT_META[conn.dialect].label})`);
  };

  const handleCreateConnection = (dialect: SqlDialect) => {
    const meta = SQL_DIALECT_META[dialect];
    const id = `db_${dialect}_${Date.now().toString(36)}`;
    const nextConn: DatabaseConnection = {
      id,
      name: `${meta.label} ${connections.filter((c) => c.dialect === dialect).length + 1}`,
      dialect,
      host: dialect === 'sqlite' ? 'local' : '127.0.0.1',
      port: meta.defaultPort,
      database: dialect === 'sqlite' ? 'workspace.db' : '',
      filePath: dialect === 'sqlite' ? './data/workspace.db' : undefined,
      username: dialect === 'postgresql' ? 'postgres' : dialect === 'sqlite' ? '' : 'root',
      password: '',
      sslMode: 'disable',
      poolSize: dialect === 'sqlite' ? 1 : 8,
      timeoutMs: 8000,
      readOnly: false,
      lastStatus: 'idle',
      lastLatencyMs: null,
      serverBanner: meta.versionBanner,
    };
    onUpdateSettings({
      databaseConnections: [...connections, nextConn],
      activeDatabaseId: id,
      sqlDialect: dialect,
    });
    setSelectedId(id);
    setTestBanner(null);
    onStatusToast?.(`Added ${nextConn.name}`);
  };

  const handleDeleteConnection = (id: string) => {
    if (connections.length <= 1) {
      onStatusToast?.('Keep at least one database profile.');
      return;
    }
    const next = connections.filter((c) => c.id !== id);
    const nextActive =
      settings.activeDatabaseId === id
        ? next[0]
        : next.find((c) => c.id === settings.activeDatabaseId) ?? next[0];
    onUpdateSettings({
      databaseConnections: next,
      activeDatabaseId: nextActive?.id ?? null,
      sqlDialect: nextActive?.dialect ?? settings.sqlDialect,
    });
    setSelectedId(next[0]?.id ?? '');
    setTestBanner(null);
  };

  const handleTestConnection = async (conn: DatabaseConnection) => {
    setTestingConnId(conn.id);
    setTestBanner({ ok: true, msg: `Connecting to ${conn.name}…` });
    const res = await testLiveDatabaseConnection(conn);
    setTestingConnId(null);
    updateConnection(conn.id, {
      lastTestedAt: new Date().toISOString(),
      lastStatus: res.ok ? 'connected' : 'error',
      lastLatencyMs: res.ok ? res.latencyMs : null,
      serverBanner: res.banner,
    });
    setTestBanner({ ok: res.ok, msg: res.message });
    setSchemaRev((r) => r + 1);
    onStatusToast?.(res.message);
  };

  const handleOpenQueryEditor = (conn: DatabaseConnection, tableName?: string) => {
    if (!onCreatePythonDbScript) return;
    handleSetActive(conn);
    const fileName = tableName
      ? `query_${tableName}.sql`
      : `query_${Date.now().toString(36).slice(-4)}.sql`;
    const body = tableName
      ? `-- ${conn.name} (${SQL_DIALECT_META[conn.dialect].label})\n-- Press Ctrl+Enter to run highlighted text or statement at cursor.\n\n${formatSelectPreviewQuery(tableName, conn.dialect)}\n`
      : `-- ${conn.name} (${SQL_DIALECT_META[conn.dialect].label})\n-- Write a SQL query and press Ctrl+Enter to run it.\n\n`;
    onCreatePythonDbScript(fileName, body);
  };

  const inputStyle: React.CSSProperties = {
    backgroundColor: palette.bg,
    color: palette.text,
    border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
  };

  const btnStyle: React.CSSProperties = {
    backgroundColor: hexWithAlpha(palette.surface, 0.8),
    color: palette.text,
    border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
  };

  return (
    <div className="space-y-5 pb-6">
      {/* Clean Engine Quick-Add Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] font-medium" style={{ color: palette.muted }}>
          Connect to your real PostgreSQL, MariaDB, or SQLite database:
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {MAJOR_DIALECTS.map((d) => {
            const meta = SQL_DIALECT_META[d];
            return (
              <button
                key={d}
                type="button"
                onClick={() => handleCreateConnection(d)}
                className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-opacity hover:opacity-100"
                style={btnStyle}
              >
                <Plus className="h-3 w-3" style={{ color: meta.color }} />
                <span>{meta.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Two-Column Layout */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Connections List */}
        <div
          className="overflow-hidden rounded-xl lg:col-span-4"
          style={{
            backgroundColor: palette.sidebarBg,
            border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
          }}
        >
          <div
            className="px-3.5 py-2.5 text-[11px] font-semibold"
            style={{
              color: palette.text,
              borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
            }}
          >
            Saved Connections ({connections.length})
          </div>
          <div className="divide-y" style={{ borderColor: hexWithAlpha(palette.border, 0.22) }}>
            {connections.map((conn) => {
              const meta = SQL_DIALECT_META[conn.dialect];
              const isSelected = selected?.id === conn.id;
              const isActive = settings.activeDatabaseId === conn.id;
              const dotColor =
                conn.lastStatus === 'connected'
                  ? '#34D399'
                  : conn.lastStatus === 'error'
                    ? '#FB7185'
                    : hexWithAlpha(palette.muted, 0.5);
              return (
                <button
                  key={conn.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(conn.id);
                    setTestBanner(null);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-white/5"
                  style={{
                    backgroundColor: isSelected ? hexWithAlpha(palette.accent, 0.1) : 'transparent',
                    borderLeft: `2px solid ${isSelected ? meta.color : 'transparent'}`,
                  }}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: dotColor }} />
                      <span className="truncate text-xs font-medium" style={{ color: palette.text }}>
                        {conn.name}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[10px]" style={{ color: palette.muted }}>
                      {meta.shortLabel} ·{' '}
                      {conn.dialect === 'sqlite'
                        ? conn.filePath || conn.database
                        : `${conn.host}:${conn.port}/${conn.database || '(db)'}`}
                    </div>
                  </div>
                  {isActive && (
                    <span className="shrink-0 font-mono text-[9.5px] font-semibold uppercase" style={{ color: '#34D399' }}>
                      Active
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Clean Connection Form & Live Tables */}
        {selected && (
          <div
            className="space-y-4 rounded-xl p-4 lg:col-span-8"
            style={{
              backgroundColor: palette.sidebarBg,
              border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
            }}
          >
            {/* Header + Primary Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Database className="h-4 w-4 shrink-0" style={{ color: SQL_DIALECT_META[selected.dialect].color }} />
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold" style={{ color: palette.text }}>
                    {selected.name}
                  </div>
                  <div className="truncate font-mono text-[10px]" style={{ color: palette.muted }}>
                    {selected.serverBanner || SQL_DIALECT_META[selected.dialect].label}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleOpenQueryEditor(selected)}
                  className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-semibold"
                  style={{
                    backgroundColor: palette.accent,
                    color: palette.bg,
                  }}
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  <span>New SQL Query</span>
                </button>
                <button
                  type="button"
                  disabled={testingConnId === selected.id}
                  onClick={() => void handleTestConnection(selected)}
                  className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium disabled:opacity-60"
                  style={btnStyle}
                >
                  {testingConnId === selected.id ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Play className="h-3 w-3" />
                  )}
                  <span>{testingConnId === selected.id ? 'Connecting…' : 'Connect'}</span>
                </button>
                {settings.activeDatabaseId !== selected.id && (
                  <button
                    type="button"
                    onClick={() => handleSetActive(selected)}
                    className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-medium"
                    style={btnStyle}
                  >
                    <Check className="h-3 w-3" style={{ color: '#34D399' }} />
                    <span>Set Active</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDeleteConnection(selected.id)}
                  data-tooltip="Delete connection"
                  className="cursor-pointer rounded-md p-1.5 text-rose-400"
                  style={{
                    backgroundColor: hexWithAlpha('#F43F5E', 0.1),
                    border: `1px solid ${hexWithAlpha('#F43F5E', 0.25)}`,
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {testBanner && (
              <div
                className="rounded-lg px-3 py-2 font-mono text-[11px] break-words"
                style={{
                  backgroundColor: testBanner.ok
                    ? hexWithAlpha('#10B981', 0.12)
                    : hexWithAlpha('#F43F5E', 0.12),
                  border: `1px solid ${
                    testBanner.ok ? hexWithAlpha('#10B981', 0.35) : hexWithAlpha('#F43F5E', 0.35)
                  }`,
                  color: testBanner.ok ? '#34D399' : '#FB7185',
                }}
              >
                {testBanner.msg}
              </div>
            )}

            {/* Simple Form Fields */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-[10.5px] font-medium" style={{ color: palette.muted }}>
                  Connection Name
                </span>
                <input
                  value={selected.name}
                  onChange={(e) => updateConnection(selected.id, { name: e.target.value })}
                  className="w-full rounded-lg px-3 py-1.5 text-xs outline-none"
                  style={inputStyle}
                />
              </label>

              <label className="space-y-1">
                <span className="text-[10.5px] font-medium" style={{ color: palette.muted }}>
                  Engine
                </span>
                <select
                  value={selected.dialect}
                  onChange={(e) => {
                    const nextDialect = e.target.value as SqlDialect;
                    updateConnection(selected.id, {
                      dialect: nextDialect,
                      port: SQL_DIALECT_META[nextDialect].defaultPort,
                    });
                  }}
                  className="w-full rounded-lg px-3 py-1.5 text-xs outline-none"
                  style={inputStyle}
                >
                  <option value="postgresql">PostgreSQL</option>
                  <option value="mariadb">MariaDB</option>
                  <option value="sqlite">SQLite</option>
                  <option value="mysql">MySQL</option>
                </select>
              </label>

              {selected.dialect === 'sqlite' ? (
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[10.5px] font-medium" style={{ color: palette.muted }}>
                    Database File Path (or :memory:)
                  </span>
                  <input
                    value={selected.filePath ?? selected.database}
                    onChange={(e) =>
                      updateConnection(selected.id, {
                        filePath: e.target.value,
                        database: e.target.value.split(/[\\/]/).pop() || e.target.value,
                      })
                    }
                    placeholder="./data/workspace.db"
                    className="w-full rounded-lg px-3 py-1.5 font-mono text-xs outline-none"
                    style={inputStyle}
                  />
                </label>
              ) : (
                <>
                  <label className="space-y-1">
                    <span className="text-[10.5px] font-medium" style={{ color: palette.muted }}>
                      Host
                    </span>
                    <input
                      value={selected.host}
                      onChange={(e) => updateConnection(selected.id, { host: e.target.value })}
                      placeholder="127.0.0.1"
                      className="w-full rounded-lg px-3 py-1.5 font-mono text-xs outline-none"
                      style={inputStyle}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[10.5px] font-medium" style={{ color: palette.muted }}>
                      Port
                    </span>
                    <input
                      type="number"
                      value={selected.port}
                      onChange={(e) =>
                        updateConnection(selected.id, { port: Number(e.target.value) || 0 })
                      }
                      className="w-full rounded-lg px-3 py-1.5 font-mono text-xs outline-none"
                      style={inputStyle}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[10.5px] font-medium" style={{ color: palette.muted }}>
                      Database Name
                    </span>
                    <input
                      value={selected.database}
                      onChange={(e) => updateConnection(selected.id, { database: e.target.value })}
                      placeholder="my_database"
                      className="w-full rounded-lg px-3 py-1.5 font-mono text-xs outline-none"
                      style={inputStyle}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[10.5px] font-medium" style={{ color: palette.muted }}>
                      Username
                    </span>
                    <input
                      value={selected.username}
                      onChange={(e) => updateConnection(selected.id, { username: e.target.value })}
                      placeholder={selected.dialect === 'postgresql' ? 'postgres' : 'root'}
                      className="w-full rounded-lg px-3 py-1.5 font-mono text-xs outline-none"
                      style={inputStyle}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[10.5px] font-medium" style={{ color: palette.muted }}>
                      Password
                    </span>
                    <div className="relative flex items-center">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={selected.password}
                        onChange={(e) => updateConnection(selected.id, { password: e.target.value })}
                        placeholder="••••••••"
                        className="w-full rounded-lg px-3 py-1.5 pr-9 font-mono text-xs outline-none"
                        style={inputStyle}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2 cursor-pointer opacity-70 hover:opacity-100"
                        style={{ color: palette.muted }}
                      >
                        {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </label>

                  <label className="space-y-1">
                    <span className="text-[10.5px] font-medium" style={{ color: palette.muted }}>
                      SSL Mode
                    </span>
                    <select
                      value={selected.sslMode}
                      onChange={(e) =>
                        updateConnection(selected.id, { sslMode: e.target.value as DatabaseSslMode })
                      }
                      className="w-full rounded-lg px-3 py-1.5 text-xs outline-none"
                      style={inputStyle}
                    >
                      {SSL_MODES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
            </div>

            {/* Read-Only Toggle */}
            <label className="flex cursor-pointer items-center gap-2 text-xs" style={{ color: palette.muted }}>
              <input
                type="checkbox"
                checked={selected.readOnly}
                onChange={(e) => updateConnection(selected.id, { readOnly: e.target.checked })}
              />
              <span>Read-only safety lock (blocks INSERT / UPDATE / DELETE / DROP)</span>
            </label>

            {/* Clean Live Tables List */}
            <div
              className="space-y-2 pt-3"
              style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.3)}` }}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: palette.text }}>
                  <Table2 className="h-3.5 w-3.5" style={{ color: SQL_DIALECT_META[selected.dialect].color }} />
                  <span>Live Schema Tables ({schemaTables.length})</span>
                </div>
                <span className="text-[10.5px]" style={{ color: palette.muted }}>
                  Click any table to open a query editor
                </span>
              </div>

              {schemaTables.length === 0 ? (
                <div className="rounded-lg px-3 py-3 text-xs" style={{ backgroundColor: palette.bg, color: palette.muted }}>
                  No tables loaded yet. Click <strong>Connect</strong> to inspect your live schema.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                  {schemaTables.map((tbl) => (
                    <button
                      key={tbl.name}
                      type="button"
                      onClick={() => handleOpenQueryEditor(selected, tbl.name)}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-white/5"
                      style={{
                        backgroundColor: palette.bg,
                        border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                      }}
                    >
                      <span className="truncate font-mono text-[11px]" style={{ color: palette.text }}>
                        {tbl.name}
                      </span>
                      <span className="shrink-0 font-mono text-[10px]" style={{ color: palette.muted }}>
                        {tbl.columns.length} cols
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
