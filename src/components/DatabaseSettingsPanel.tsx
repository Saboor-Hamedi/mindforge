import React, { useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Database,
  Eye,
  EyeOff,
  Link2,
  Play,
  Plus,
  RefreshCw,
  Shield,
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
  buildDatabaseUri,
  buildPythonDbSnippet,
  getSqlSchemaTables,
  parseDatabaseUri,
  resetSqlSandboxDb,
  SQL_DIALECT_META,
  testDatabaseConnection,
} from '../utils/sqlEngine';

interface DatabaseSettingsPanelProps {
  settings: AppSettings;
  palette: ThemePalette;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onCreatePythonDbScript?: (path: string, content: string) => void;
  onStatusToast?: (msg: string) => void;
}

const DIALECTS: SqlDialect[] = ['postgresql', 'mariadb', 'mysql', 'sqlite'];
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
  const [uriDraft, setUriDraft] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [testBanner, setTestBanner] = useState<{ ok: boolean; msg: string } | null>(null);
  const [schemaRev, setSchemaRev] = useState(0);
  const [copiedUri, setCopiedUri] = useState(false);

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
    const activeConn = next.find((c) => c.id === settings.activeDatabaseId);
    onUpdateSettings({
      databaseConnections: next,
      ...(activeConn && id === activeConn.id && patch.dialect ? { sqlDialect: patch.dialect } : {}),
    });
  };

  const handleSetActive = (conn: DatabaseConnection) => {
    onUpdateSettings({
      activeDatabaseId: conn.id,
      sqlDialect: conn.dialect,
    });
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
      database: dialect === 'sqlite' ? `local_${connections.length + 1}.db` : `app_${dialect}`,
      filePath: dialect === 'sqlite' ? `./data/local_${connections.length + 1}.db` : undefined,
      username: dialect === 'postgresql' ? 'postgres' : dialect === 'sqlite' ? '' : 'root',
      password: '',
      sslMode: dialect === 'sqlite' ? 'disable' : 'prefer',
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
      onStatusToast?.('Keep at least one database profile configured.');
      return;
    }
    const next = connections.filter((c) => c.id !== id);
    const nextActive =
      settings.activeDatabaseId === id ? next[0] : next.find((c) => c.id === settings.activeDatabaseId) ?? next[0];
    onUpdateSettings({
      databaseConnections: next,
      activeDatabaseId: nextActive?.id ?? null,
      sqlDialect: nextActive?.dialect ?? settings.sqlDialect,
    });
    setSelectedId(next[0]?.id ?? '');
    setTestBanner(null);
  };

  const handleTestConnection = (conn: DatabaseConnection) => {
    const res = testDatabaseConnection(conn);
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

  const handleApplyUri = () => {
    if (!selected || !uriDraft.trim()) return;
    const parsed = parseDatabaseUri(uriDraft);
    if (!parsed) {
      setTestBanner({
        ok: false,
        msg: 'Invalid URI. Expected postgresql://, mariadb://, mysql://, or sqlite:///',
      });
      return;
    }
    updateConnection(selected.id, parsed);
    setUriDraft('');
    setTestBanner({ ok: true, msg: `Parsed ${SQL_DIALECT_META[parsed.dialect ?? selected.dialect].label} connection URI.` });
  };

  const inputStyle: React.CSSProperties = {
    backgroundColor: palette.bg,
    color: palette.text,
    border: `1px solid ${hexWithAlpha(palette.border, 0.42)}`,
  };

  const subtleBtnStyle: React.CSSProperties = {
    backgroundColor: hexWithAlpha(palette.surface, 0.72),
    color: palette.text,
    border: `1px solid ${hexWithAlpha(palette.border, 0.42)}`,
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Dialect quick-engine cards */}
      <div>
        <div
          className="pb-2 text-[10px] font-semibold tracking-[0.09em] uppercase"
          style={{ color: hexWithAlpha(palette.muted, 0.75) }}
        >
          Supported Database Engines
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {DIALECTS.map((d) => {
            const meta = SQL_DIALECT_META[d];
            const isActiveDialect = settings.sqlDialect === d;
            const count = connections.filter((c) => c.dialect === d).length;
            return (
              <div
                key={d}
                className="flex flex-col justify-between rounded-lg p-3 transition-colors"
                style={{
                  backgroundColor: isActiveDialect
                    ? hexWithAlpha(meta.color, 0.09)
                    : hexWithAlpha(palette.sidebarBg, 0.75),
                  border: `1px solid ${
                    isActiveDialect ? hexWithAlpha(meta.color, 0.55) : hexWithAlpha(palette.border, 0.38)
                  }`,
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: meta.color }}
                    />
                    <span className="text-[12px] font-semibold" style={{ color: palette.text }}>
                      {meta.label}
                    </span>
                  </div>
                  <span
                    className="font-mono text-[10px] tabular-nums"
                    style={{ color: hexWithAlpha(palette.muted, 0.85) }}
                  >
                    {meta.defaultPort ? `:${meta.defaultPort}` : 'file'}
                  </span>
                </div>
                <div className="mt-1.5 font-mono text-[10px]" style={{ color: palette.muted }}>
                  {meta.pythonDriver} · {count} profile{count === 1 ? '' : 's'}
                </div>
                <div className="mt-2.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const match = connections.find((c) => c.dialect === d);
                      if (match) {
                        setSelectedId(match.id);
                        handleSetActive(match);
                      } else {
                        handleCreateConnection(d);
                      }
                    }}
                    className="flex-1 cursor-pointer rounded px-2 py-1 text-[10.5px] font-medium transition-colors"
                    style={{
                      backgroundColor: isActiveDialect ? meta.color : hexWithAlpha(palette.surface, 0.75),
                      color: isActiveDialect ? '#090D16' : palette.text,
                    }}
                  >
                    {isActiveDialect ? 'Active' : 'Use'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCreateConnection(d)}
                    title={`New ${meta.label} connection`}
                    className="cursor-pointer rounded p-1 transition-opacity hover:opacity-100"
                    style={subtleBtnStyle}
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Saved Profiles + Connection Editor */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Profile List */}
        <div
          className="flex flex-col rounded-lg lg:col-span-4"
          style={{
            backgroundColor: palette.sidebarBg,
            border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
          }}
        >
          <div
            className="flex items-center justify-between px-3 py-2"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.3)}` }}
          >
            <span className="text-[11px] font-semibold" style={{ color: palette.text }}>
              Connections ({connections.length})
            </span>
            <button
              type="button"
              onClick={() => handleCreateConnection(settings.sqlDialect)}
              className="flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-medium"
              style={subtleBtnStyle}
            >
              <Plus className="h-3 w-3" />
              Add
            </button>
          </div>
          <div className="divide-y" style={{ borderColor: hexWithAlpha(palette.border, 0.2) }}>
            {connections.map((conn) => {
              const meta = SQL_DIALECT_META[conn.dialect];
              const isSelected = selected?.id === conn.id;
              const isActive = settings.activeDatabaseId === conn.id;
              return (
                <button
                  key={conn.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(conn.id);
                    setTestBanner(null);
                  }}
                  className="flex w-full cursor-pointer items-start justify-between gap-2 px-3 py-2.5 text-left transition-colors"
                  style={{
                    backgroundColor: isSelected ? hexWithAlpha(palette.accent, 0.1) : 'transparent',
                    borderLeft: `2px solid ${isSelected ? meta.color : 'transparent'}`,
                  }}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor:
                            conn.lastStatus === 'error'
                              ? '#F43F5E'
                              : isActive
                                ? '#34D399'
                                : meta.color,
                        }}
                      />
                      <span className="truncate text-[12px] font-medium" style={{ color: palette.text }}>
                        {conn.name}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[10px]" style={{ color: palette.muted }}>
                      {meta.shortLabel} ·{' '}
                      {conn.dialect === 'sqlite'
                        ? conn.filePath || conn.database
                        : `${conn.host}:${conn.port}/${conn.database}`}
                    </div>
                  </div>
                  {isActive && (
                    <span
                      className="shrink-0 font-mono text-[9.5px] font-semibold uppercase"
                      style={{ color: '#34D399' }}
                    >
                      ACTIVE
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Connection Details */}
        {selected && (
          <div
            className="space-y-4 rounded-lg p-4 lg:col-span-8"
            style={{
              backgroundColor: palette.sidebarBg,
              border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4" style={{ color: SQL_DIALECT_META[selected.dialect].color }} />
                <div>
                  <div className="text-[13px] font-semibold" style={{ color: palette.text }}>
                    {selected.name}
                  </div>
                  <div className="font-mono text-[10px]" style={{ color: palette.muted }}>
                    {selected.serverBanner || SQL_DIALECT_META[selected.dialect].versionBanner}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {settings.activeDatabaseId !== selected.id && (
                  <button
                    type="button"
                    onClick={() => handleSetActive(selected)}
                    className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium"
                    style={{
                      backgroundColor: hexWithAlpha(palette.accent, 0.16),
                      color: palette.accent,
                      border: `1px solid ${hexWithAlpha(palette.accent, 0.45)}`,
                    }}
                  >
                    <Check className="h-3 w-3" />
                    Set Active
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleTestConnection(selected)}
                  className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium"
                  style={subtleBtnStyle}
                >
                  <Play className="h-3 w-3" />
                  Test
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteConnection(selected.id)}
                  title="Delete profile"
                  className="cursor-pointer rounded-md p-1.5 text-rose-400 transition-opacity hover:opacity-100"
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
                className="rounded-md px-3 py-2 font-mono text-[11px]"
                style={{
                  backgroundColor: testBanner.ok
                    ? hexWithAlpha('#10B981', 0.1)
                    : hexWithAlpha('#F43F5E', 0.1),
                  border: `1px solid ${
                    testBanner.ok ? hexWithAlpha('#10B981', 0.35) : hexWithAlpha('#F43F5E', 0.35)
                  }`,
                  color: testBanner.ok ? '#34D399' : '#FB7185',
                }}
              >
                {testBanner.msg}
              </div>
            )}

            {/* Quick URI Paste / Copy */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium" style={{ color: palette.muted }}>
                  Connection URI (paste postgresql://, mariadb://, mysql://, or sqlite:///)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(buildDatabaseUri(selected));
                    setCopiedUri(true);
                    window.setTimeout(() => setCopiedUri(false), 1400);
                  }}
                  className="flex cursor-pointer items-center gap-1 font-mono text-[10.5px] opacity-80 hover:opacity-100"
                  style={{ color: palette.accent }}
                >
                  {copiedUri ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedUri ? 'Copied URI' : 'Copy URI'}
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  value={uriDraft}
                  onChange={(e) => setUriDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleApplyUri();
                  }}
                  placeholder={buildDatabaseUri(selected)}
                  className="flex-1 rounded-md px-2.5 py-1.5 font-mono text-[11.5px] outline-none"
                  style={inputStyle}
                />
                <button
                  type="button"
                  onClick={handleApplyUri}
                  className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-medium"
                  style={subtleBtnStyle}
                >
                  <Link2 className="h-3 w-3" />
                  Parse
                </button>
              </div>
            </div>

            {/* Core Fields */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-[11px] font-medium" style={{ color: palette.muted }}>
                  Profile Name
                </span>
                <input
                  value={selected.name}
                  onChange={(e) => updateConnection(selected.id, { name: e.target.value })}
                  className="w-full rounded-md px-2.5 py-1.5 text-[12px] outline-none"
                  style={inputStyle}
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-medium" style={{ color: palette.muted }}>
                  Database Engine
                </span>
                <select
                  value={selected.dialect}
                  onChange={(e) => {
                    const nextDialect = e.target.value as SqlDialect;
                    const meta = SQL_DIALECT_META[nextDialect];
                    updateConnection(selected.id, {
                      dialect: nextDialect,
                      port: meta.defaultPort,
                      host: nextDialect === 'sqlite' ? 'local' : selected.host === 'local' ? '127.0.0.1' : selected.host,
                      sslMode: nextDialect === 'sqlite' ? 'disable' : selected.sslMode,
                      serverBanner: meta.versionBanner,
                    });
                  }}
                  className="w-full rounded-md px-2.5 py-1.5 text-[12px] outline-none"
                  style={inputStyle}
                >
                  {DIALECTS.map((d) => (
                    <option key={d} value={d}>
                      {SQL_DIALECT_META[d].label}
                    </option>
                  ))}
                </select>
              </label>

              {selected.dialect === 'sqlite' ? (
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[11px] font-medium" style={{ color: palette.muted }}>
                    SQLite Database File Path (or :memory:)
                  </span>
                  <input
                    value={selected.filePath ?? selected.database}
                    onChange={(e) =>
                      updateConnection(selected.id, {
                        filePath: e.target.value,
                        database: e.target.value.split('/').pop() || 'workspace.db',
                      })
                    }
                    className="w-full rounded-md px-2.5 py-1.5 font-mono text-[12px] outline-none"
                    style={inputStyle}
                  />
                </label>
              ) : (
                <>
                  <label className="space-y-1">
                    <span className="text-[11px] font-medium" style={{ color: palette.muted }}>
                      Host
                    </span>
                    <input
                      value={selected.host}
                      onChange={(e) => updateConnection(selected.id, { host: e.target.value })}
                      className="w-full rounded-md px-2.5 py-1.5 font-mono text-[12px] outline-none"
                      style={inputStyle}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] font-medium" style={{ color: palette.muted }}>
                      Port
                    </span>
                    <input
                      type="number"
                      value={selected.port}
                      onChange={(e) =>
                        updateConnection(selected.id, { port: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="w-full rounded-md px-2.5 py-1.5 font-mono text-[12px] tabular-nums outline-none"
                      style={inputStyle}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] font-medium" style={{ color: palette.muted }}>
                      Database Name
                    </span>
                    <input
                      value={selected.database}
                      onChange={(e) => updateConnection(selected.id, { database: e.target.value })}
                      className="w-full rounded-md px-2.5 py-1.5 font-mono text-[12px] outline-none"
                      style={inputStyle}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] font-medium" style={{ color: palette.muted }}>
                      SSL / TLS Mode
                    </span>
                    <select
                      value={selected.sslMode}
                      onChange={(e) =>
                        updateConnection(selected.id, { sslMode: e.target.value as DatabaseSslMode })
                      }
                      className="w-full rounded-md px-2.5 py-1.5 font-mono text-[12px] outline-none"
                      style={inputStyle}
                    >
                      {SSL_MODES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] font-medium" style={{ color: palette.muted }}>
                      Username
                    </span>
                    <input
                      value={selected.username}
                      onChange={(e) => updateConnection(selected.id, { username: e.target.value })}
                      className="w-full rounded-md px-2.5 py-1.5 font-mono text-[12px] outline-none"
                      style={inputStyle}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] font-medium" style={{ color: palette.muted }}>
                      Password
                    </span>
                    <div className="relative flex items-center">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={selected.password}
                        onChange={(e) => updateConnection(selected.id, { password: e.target.value })}
                        placeholder="Optional local password"
                        className="w-full rounded-md py-1.5 pr-8 pl-2.5 font-mono text-[12px] outline-none"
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
                </>
              )}

              <label className="space-y-1">
                <span className="text-[11px] font-medium" style={{ color: palette.muted }}>
                  Connection Pool Size
                </span>
                <input
                  type="number"
                  min={1}
                  max={64}
                  value={selected.poolSize}
                  onChange={(e) =>
                    updateConnection(selected.id, {
                      poolSize: Math.min(64, Math.max(1, Number(e.target.value) || 1)),
                    })
                  }
                  className="w-full rounded-md px-2.5 py-1.5 font-mono text-[12px] tabular-nums outline-none"
                  style={inputStyle}
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] font-medium" style={{ color: palette.muted }}>
                  Query Timeout (ms)
                </span>
                <input
                  type="number"
                  min={500}
                  max={60000}
                  step={500}
                  value={selected.timeoutMs}
                  onChange={(e) =>
                    updateConnection(selected.id, {
                      timeoutMs: Math.min(60000, Math.max(500, Number(e.target.value) || 5000)),
                    })
                  }
                  className="w-full rounded-md px-2.5 py-1.5 font-mono text-[12px] tabular-nums outline-none"
                  style={inputStyle}
                />
              </label>
            </div>

            {/* Read-only guard + Python Quick Script */}
            <div
              className="flex flex-wrap items-center justify-between gap-3 pt-3"
              style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.25)}` }}
            >
              <label className="flex cursor-pointer items-center gap-2 text-[11.5px]">
                <input
                  type="checkbox"
                  checked={selected.readOnly}
                  onChange={(e) => updateConnection(selected.id, { readOnly: e.target.checked })}
                  className="accent-current"
                  style={{ color: palette.accent }}
                />
                <Shield className="h-3.5 w-3.5" style={{ color: selected.readOnly ? '#F59E0B' : palette.muted }} />
                <span style={{ color: palette.text }}>Read-only guard (blocks INSERT/UPDATE/DELETE/DROP)</span>
              </label>

              {onCreatePythonDbScript && (
                <button
                  type="button"
                  onClick={() => {
                    const snippet = buildPythonDbSnippet(selected);
                    const fileName = `python/query_${selected.dialect}.py`;
                    onCreatePythonDbScript(fileName, snippet);
                  }}
                  className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium"
                  style={{
                    backgroundColor: hexWithAlpha(palette.accent, 0.14),
                    color: palette.accent,
                    border: `1px solid ${hexWithAlpha(palette.accent, 0.38)}`,
                  }}
                >
                  <Code2 className="h-3.5 w-3.5" />
                  <span>Open Python {SQL_DIALECT_META[selected.dialect].pythonDriver} Script</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Live Schema Explorer + Global SQL Preferences */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div
          className="rounded-lg p-4 lg:col-span-7"
          style={{
            backgroundColor: palette.sidebarBg,
            border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
          }}
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Table2 className="h-3.5 w-3.5" style={{ color: palette.accent }} />
              <span className="text-[12px] font-semibold" style={{ color: palette.text }}>
                Live Schema ({selected?.name ?? 'Default'})
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (selected) resetSqlSandboxDb(selected.id);
                setSchemaRev((r) => r + 1);
                onStatusToast?.('Reset database sandbox tables to seed data.');
              }}
              className="flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[10.5px]"
              style={subtleBtnStyle}
            >
              <RefreshCw className="h-3 w-3" />
              Reset Seed Tables
            </button>
          </div>
          <div className="space-y-2">
            {schemaTables.map((tbl) => (
              <div
                key={tbl.name}
                className="rounded-md px-3 py-2"
                style={{
                  backgroundColor: palette.bg,
                  border: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
                }}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11.5px] font-semibold" style={{ color: palette.accent }}>
                    {tbl.name}
                  </span>
                  <span className="font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
                    {tbl.rows.length} rows · {tbl.columns.length} cols
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px]" style={{ color: palette.muted }}>
                  {tbl.columns.map((c) => (
                    <span key={c.name}>
                      <span style={{ color: palette.text }}>{c.name}</span>:{c.type}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div
          className="space-y-3 rounded-lg p-4 lg:col-span-5"
          style={{
            backgroundColor: palette.sidebarBg,
            border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
          }}
        >
          <div className="text-[12px] font-semibold" style={{ color: palette.text }}>
            SQL Query & Formatter Settings
          </div>
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-[11px] font-medium" style={{ color: palette.muted }}>
                Default SELECT Row Limit
              </span>
              <select
                value={settings.sqlAutoLimit ?? 250}
                onChange={(e) => onUpdateSettings({ sqlAutoLimit: Number(e.target.value) })}
                className="w-full rounded-md px-2.5 py-1.5 font-mono text-[12px] outline-none"
                style={inputStyle}
              >
                <option value={50}>50 rows</option>
                <option value={250}>250 rows (Default)</option>
                <option value={1000}>1,000 rows</option>
                <option value={5000}>5,000 rows</option>
              </select>
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-3 pt-1">
              <div>
                <div className="text-[12px] font-medium" style={{ color: palette.text }}>
                  Uppercase SQL keywords
                </div>
                <div className="text-[10.5px]" style={{ color: palette.muted }}>
                  Normalize SELECT / FROM / WHERE when formatting
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.sqlFormatUppercase ?? true}
                onChange={(e) => onUpdateSettings({ sqlFormatUppercase: e.target.checked })}
                className="h-4 w-4 accent-current"
                style={{ color: palette.accent }}
              />
            </label>

            <div
              className="rounded-md p-2.5 font-mono text-[10.5px] leading-relaxed"
              style={{
                backgroundColor: palette.bg,
                border: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
                color: palette.muted,
              }}
            >
              <div style={{ color: palette.text }} className="mb-1 font-semibold">
                Python Environment Variables
              </div>
              <div>DB_DIALECT={settings.sqlDialect}</div>
              <div>DATABASE_URL={selected ? buildDatabaseUri(selected) : 'postgresql://localhost:5432/mindforge_dev'}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
