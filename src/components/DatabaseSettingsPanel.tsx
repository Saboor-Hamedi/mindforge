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
const ALL_DIALECTS: SqlDialect[] = ['postgresql', 'mariadb', 'mysql', 'sqlite'];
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

  const fieldStyle: React.CSSProperties = {
    backgroundColor: hexWithAlpha(palette.surface, 0.58),
    color: palette.text,
  };

  const pillBtnStyle: React.CSSProperties = {
    backgroundColor: hexWithAlpha(palette.surface, 0.62),
    color: palette.text,
  };

  return (
    <div className="space-y-4 pt-3 pb-6">
      {/* Borderless Quick-Add Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px]" style={{ color: palette.muted }}>
          Profiles ({connections.length})
        </span>
        <div className="flex flex-wrap items-center gap-1">
          {MAJOR_DIALECTS.map((d) => {
            const meta = SQL_DIALECT_META[d];
            return (
              <button
                key={d}
                type="button"
                onClick={() => handleCreateConnection(d)}
                className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-white/6"
                style={pillBtnStyle}
              >
                <Plus className="h-3 w-3" style={{ color: meta.color }} />
                <span>{meta.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Seamless Two-Column Explorer-Style Layout (Zero Card Borders) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Flat Sidebar-Style Connection Tree */}
        <div className="space-y-0.5 lg:col-span-4">
          {connections.map((conn) => {
            const meta = SQL_DIALECT_META[conn.dialect];
            const isSelected = selected?.id === conn.id;
            const isActive = settings.activeDatabaseId === conn.id;
            const dotColor =
              conn.lastStatus === 'connected'
                ? '#34D399'
                : conn.lastStatus === 'error'
                  ? '#FB7185'
                  : hexWithAlpha(palette.muted, 0.45);
            return (
              <button
                key={conn.id}
                type="button"
                onClick={() => {
                  setSelectedId(conn.id);
                  setTestBanner(null);
                }}
                className="relative flex w-full cursor-pointer items-center justify-between gap-2 rounded-[5px] px-3 py-2 text-left transition-colors hover:bg-white/[0.04]"
                style={{
                  backgroundColor: isSelected ? hexWithAlpha(palette.surface, 0.72) : 'transparent',
                }}
              >
                {isSelected && (
                  <span
                    className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-r-full"
                    style={{ backgroundColor: meta.color }}
                  />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: dotColor }} />
                    <span
                      className="truncate text-[12px] font-medium"
                      style={{ color: isSelected ? palette.text : hexWithAlpha(palette.text, 0.8) }}
                    >
                      {conn.name}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate pl-3 font-mono text-[10px]" style={{ color: palette.muted }}>
                    {meta.shortLabel} ·{' '}
                    {conn.dialect === 'sqlite'
                      ? conn.filePath || conn.database
                      : `${conn.host}:${conn.port}`}
                  </div>
                </div>
                {isActive && (
                  <span
                    className="shrink-0 rounded-[4px] px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase"
                    style={{
                      backgroundColor: hexWithAlpha('#10B981', 0.14),
                      color: '#34D399',
                    }}
                  >
                    Active
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Right: Clean Borderless Connection Inspector */}
        {selected && (
          <div className="space-y-4 lg:col-span-8">
            {/* Profile Title + Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Database className="h-4 w-4 shrink-0" style={{ color: SQL_DIALECT_META[selected.dialect].color }} />
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold" style={{ color: palette.text }}>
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
                  className="flex h-7 cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 text-[11px] font-semibold transition-opacity hover:opacity-90"
                  style={{ backgroundColor: palette.accent, color: palette.bg }}
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  <span>New Query</span>
                </button>
                <button
                  type="button"
                  disabled={testingConnId === selected.id}
                  onClick={() => void handleTestConnection(selected)}
                  className="flex h-7 cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 text-[11px] font-medium transition-colors hover:bg-white/8 disabled:opacity-60"
                  style={pillBtnStyle}
                >
                  {testingConnId === selected.id ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Play className="h-3 w-3" />
                  )}
                  <span>{testingConnId === selected.id ? 'Testing…' : 'Test'}</span>
                </button>
                {settings.activeDatabaseId !== selected.id && (
                  <button
                    type="button"
                    onClick={() => handleSetActive(selected)}
                    className="flex h-7 cursor-pointer items-center gap-1 rounded-[5px] px-2.5 text-[11px] font-medium transition-colors hover:bg-white/8"
                    style={pillBtnStyle}
                  >
                    <Check className="h-3 w-3" style={{ color: '#34D399' }} />
                    <span>Use</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDeleteConnection(selected.id)}
                  data-tooltip="Remove profile"
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[5px] text-rose-400 opacity-75 transition-opacity hover:opacity-100"
                  style={{ backgroundColor: hexWithAlpha('#F43F5E', 0.12) }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {testBanner && (
              <div
                className="rounded-[5px] px-3 py-2 font-mono text-[11px] break-words"
                style={{
                  backgroundColor: testBanner.ok
                    ? hexWithAlpha('#10B981', 0.12)
                    : hexWithAlpha('#F43F5E', 0.12),
                  color: testBanner.ok ? '#34D399' : '#FB7185',
                }}
              >
                {testBanner.msg}
              </div>
            )}

            {/* Dialect Segmented Picker (No Native OS <select>) */}
            <div className="space-y-1">
              <span className="text-[10.5px] font-medium" style={{ color: palette.muted }}>
                Engine
              </span>
              <div
                className="flex flex-wrap gap-1 rounded-[5px] p-1"
                style={{ backgroundColor: hexWithAlpha(palette.surface, 0.48) }}
              >
                {ALL_DIALECTS.map((d) => {
                  const active = selected.dialect === d;
                  const meta = SQL_DIALECT_META[d];
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() =>
                        updateConnection(selected.id, {
                          dialect: d,
                          port: meta.defaultPort,
                        })
                      }
                      className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[4px] px-2.5 py-1 text-[11px] font-medium transition-colors"
                      style={{
                        backgroundColor: active ? palette.bg : 'transparent',
                        color: active ? palette.text : palette.muted,
                      }}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: meta.color, opacity: active ? 1 : 0.55 }}
                      />
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Borderless Soft-Fill Form Fields */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <label className="space-y-1 sm:col-span-2">
                <span className="text-[10.5px] font-medium" style={{ color: palette.muted }}>
                  Profile Name
                </span>
                <input
                  value={selected.name}
                  onChange={(e) => updateConnection(selected.id, { name: e.target.value })}
                  className="w-full rounded-[5px] px-2.5 py-1.5 text-xs outline-none"
                  style={fieldStyle}
                />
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
                    className="w-full rounded-[5px] px-2.5 py-1.5 font-mono text-xs outline-none"
                    style={fieldStyle}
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
                      className="w-full rounded-[5px] px-2.5 py-1.5 font-mono text-xs outline-none"
                      style={fieldStyle}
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
                      className="w-full rounded-[5px] px-2.5 py-1.5 font-mono text-xs outline-none"
                      style={fieldStyle}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[10.5px] font-medium" style={{ color: palette.muted }}>
                      Database
                    </span>
                    <input
                      value={selected.database}
                      onChange={(e) => updateConnection(selected.id, { database: e.target.value })}
                      placeholder="my_database"
                      className="w-full rounded-[5px] px-2.5 py-1.5 font-mono text-xs outline-none"
                      style={fieldStyle}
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
                      className="w-full rounded-[5px] px-2.5 py-1.5 font-mono text-xs outline-none"
                      style={fieldStyle}
                    />
                  </label>

                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-[10.5px] font-medium" style={{ color: palette.muted }}>
                      Password
                    </span>
                    <div className="relative flex items-center">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={selected.password}
                        onChange={(e) => updateConnection(selected.id, { password: e.target.value })}
                        placeholder="••••••••"
                        className="w-full rounded-[5px] px-2.5 py-1.5 pr-9 font-mono text-xs outline-none"
                        style={fieldStyle}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2.5 cursor-pointer opacity-70 hover:opacity-100"
                        style={{ color: palette.muted }}
                      >
                        {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </label>

                  <div className="space-y-1 sm:col-span-2">
                    <span className="text-[10.5px] font-medium" style={{ color: palette.muted }}>
                      SSL Mode
                    </span>
                    <div
                      className="flex flex-wrap gap-1 rounded-[5px] p-1"
                      style={{ backgroundColor: hexWithAlpha(palette.surface, 0.48) }}
                    >
                      {SSL_MODES.map((m) => {
                        const active = selected.sslMode === m;
                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() => updateConnection(selected.id, { sslMode: m })}
                            className="flex-1 cursor-pointer rounded-[4px] px-2 py-1 font-mono text-[10.5px] font-medium transition-colors"
                            style={{
                              backgroundColor: active ? palette.bg : 'transparent',
                              color: active ? palette.text : palette.muted,
                            }}
                          >
                            {m}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Borderless Read-Only Safety Switch */}
            <div
              className="flex items-center justify-between gap-4 rounded-[5px] px-3 py-2"
              style={{ backgroundColor: hexWithAlpha(palette.surface, 0.36) }}
            >
              <div>
                <div className="text-[12px] font-medium" style={{ color: palette.text }}>
                  Read-only safety lock
                </div>
                <div className="text-[10.5px]" style={{ color: palette.muted }}>
                  Blocks INSERT, UPDATE, DELETE, and DROP queries
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={selected.readOnly}
                onClick={() => updateConnection(selected.id, { readOnly: !selected.readOnly })}
                className="relative inline-flex h-[18px] w-[32px] shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150"
                style={{
                  backgroundColor: selected.readOnly
                    ? palette.accent
                    : hexWithAlpha(palette.surface, 0.95),
                }}
              >
                <span
                  className="inline-block h-3 w-3 rounded-full bg-white transition-transform duration-150"
                  style={{ transform: selected.readOnly ? 'translateX(16px)' : 'translateX(3px)' }}
                />
              </button>
            </div>

            {/* Borderless Live Schema Tables */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: palette.text }}>
                  <Table2 className="h-3.5 w-3.5" style={{ color: SQL_DIALECT_META[selected.dialect].color }} />
                  <span>Schema Tables ({schemaTables.length})</span>
                </div>
                <span className="text-[10.5px]" style={{ color: palette.muted }}>
                  Click table to query
                </span>
              </div>

              {schemaTables.length === 0 ? (
                <div
                  className="rounded-[5px] px-3 py-2.5 text-[11.5px]"
                  style={{
                    backgroundColor: hexWithAlpha(palette.surface, 0.36),
                    color: palette.muted,
                  }}
                >
                  Click <strong>Test</strong> to inspect tables on this database.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                  {schemaTables.map((tbl) => (
                    <button
                      key={tbl.name}
                      type="button"
                      onClick={() => handleOpenQueryEditor(selected, tbl.name)}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-[5px] px-2.5 py-1.5 text-left transition-colors hover:bg-white/6"
                      style={{ backgroundColor: hexWithAlpha(palette.surface, 0.48) }}
                    >
                      <span className="truncate font-mono text-[11px]" style={{ color: palette.text }}>
                        {tbl.name}
                      </span>
                      <span className="shrink-0 font-mono text-[10px]" style={{ color: palette.muted }}>
                        {tbl.columns.length}c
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
