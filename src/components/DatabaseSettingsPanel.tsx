/**
 * @file src/components/DatabaseSettingsPanel.tsx
 * @description High-clarity, layered Database Connections manager inside Settings.
 * Designed with crisp hairline borders, subtle surface elevation, legible typography,
 * and calm neutral controls — zero bold solid accent backgrounds.
 */
import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  FilePlus2,
  Loader2,
  Lock,
  Play,
  Plus,
  Search,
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
  const [tableFilter, setTableFilter] = useState('');
  const [focusedField, setFocusedField] = useState<string | null>(null);

  const selected = useMemo(
    () => connections.find((c) => c.id === selectedId) ?? connections[0] ?? null,
    [connections, selectedId]
  );

  const schemaTables = useMemo(
    () => (selected ? getSqlSchemaTables(selected.id) : []),
    [selected, schemaRev]
  );

  const filteredTables = useMemo(() => {
    const q = tableFilter.trim().toLowerCase();
    if (!q) return schemaTables;
    return schemaTables.filter((t) => t.name.toLowerCase().includes(q));
  }, [schemaTables, tableFilter]);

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

  const dividerColor = hexWithAlpha(palette.border, palette.isLight ? 0.24 : 0.16);
  const getFieldStyle = (fieldKey: string): React.CSSProperties => {
    const isFocused = focusedField === fieldKey;
    return {
      backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.035 : 0.045),
      border: `1px solid ${
        isFocused
          ? hexWithAlpha(palette.text, 0.38)
          : hexWithAlpha(palette.border, palette.isLight ? 0.36 : 0.24)
      }`,
      color: palette.text,
    };
  };

  const neutralBtnStyle: React.CSSProperties = {
    backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.045 : 0.06),
    border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.38 : 0.26)}`,
    color: palette.text,
  };

  const primaryOutlineBtnStyle: React.CSSProperties = {
    backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.08 : 0.1),
    color: palette.text,
  };

  const labelColor = hexWithAlpha(palette.text, palette.isLight ? 0.78 : 0.8);
  const subTextColor = hexWithAlpha(palette.muted, 0.82);

  return (
    <div className="space-y-6 pb-10">
      {/* Top Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 pb-3"
        style={{ borderBottom: `1px solid ${dividerColor}` }}
      >
        <div className="flex items-baseline gap-2.5">
          <span className="text-[11px] font-semibold tracking-[0.05em] uppercase" style={{ color: hexWithAlpha(palette.muted, 0.92) }}>
            Profiles
          </span>
          <span className="font-mono text-[11px] tabular-nums" style={{ color: subTextColor }}>
            {connections.length} saved
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {MAJOR_DIALECTS.map((d) => {
            const meta = SQL_DIALECT_META[d];
            return (
              <button
                key={d}
                type="button"
                onClick={() => handleCreateConnection(d)}
                className="flex h-7 cursor-pointer items-center gap-1 rounded-[5px] px-2.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
                style={{ color: palette.muted }}
              >
                <Plus className="h-3 w-3 opacity-75" />
                <span>{meta.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Clean Two-Column Layout */}
      <div className="grid grid-cols-1 items-start gap-7 lg:grid-cols-12">
        {/* Left: Connection List */}
        <div className="space-y-0.5 lg:col-span-4">
          {connections.map((conn) => {
            const meta = SQL_DIALECT_META[conn.dialect];
            const isSelected = selected?.id === conn.id;
            const isActive = settings.activeDatabaseId === conn.id;
            const statusDot =
              conn.lastStatus === 'connected'
                ? '#10B981'
                : conn.lastStatus === 'error'
                  ? '#F43F5E'
                  : hexWithAlpha(palette.muted, 0.35);

            return (
              <button
                key={conn.id}
                type="button"
                onClick={() => {
                  setSelectedId(conn.id);
                  setTestBanner(null);
                  setTableFilter('');
                }}
                className="flex w-full cursor-pointer items-start justify-between gap-2 rounded-[6px] px-3 py-2 text-left transition-colors hover:bg-[var(--mf-hover)]"
                style={{
                  backgroundColor: isSelected
                    ? hexWithAlpha(palette.text, palette.isLight ? 0.06 : 0.07)
                    : 'transparent',
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: statusDot }}
                    />
                    <span
                      className="truncate text-[12.5px] font-medium leading-snug"
                      style={{ color: isSelected ? palette.text : hexWithAlpha(palette.text, 0.8) }}
                    >
                      {conn.name}
                    </span>
                  </div>
                  <div
                    className="mt-0.5 truncate pl-3.5 font-mono text-[10.5px]"
                    style={{ color: subTextColor }}
                  >
                    {meta.shortLabel} ·{' '}
                    {conn.dialect === 'sqlite'
                      ? conn.filePath || conn.database
                      : `${conn.host}:${conn.port}`}
                  </div>
                </div>
                {isActive && (
                  <span className="mt-0.5 shrink-0 text-[10.5px] font-medium" style={{ color: palette.muted }}>
                    Active
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Right: Clean Connection Inspector */}
        {selected && (
          <div className="space-y-6 lg:col-span-8">
            {/* Profile Header & Actions */}
            <div className="space-y-2.5 pb-4" style={{ borderBottom: `1px solid ${dividerColor}` }}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="truncate text-[14px] font-semibold" style={{ color: palette.text }}>
                      {selected.name}
                    </span>
                    {selected.lastStatus === 'connected' && selected.lastLatencyMs !== null && (
                      <span className="font-mono text-[11px] tabular-nums" style={{ color: subTextColor }}>
                        {selected.lastLatencyMs} ms
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11px]" style={{ color: subTextColor }}>
                    {selected.serverBanner || SQL_DIALECT_META[selected.dialect].label}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleOpenQueryEditor(selected)}
                    className="flex h-7 cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
                    style={primaryOutlineBtnStyle}
                  >
                    <FilePlus2 className="h-3.5 w-3.5 opacity-80" />
                    <span>New Query</span>
                  </button>
                  <button
                    type="button"
                    disabled={testingConnId === selected.id}
                    onClick={() => void handleTestConnection(selected)}
                    className="flex h-7 cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover)] disabled:opacity-55"
                    style={neutralBtnStyle}
                  >
                    {testingConnId === selected.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Play className="h-3 w-3 opacity-75" />
                    )}
                    <span>{testingConnId === selected.id ? 'Testing…' : 'Test'}</span>
                  </button>
                  {settings.activeDatabaseId !== selected.id && (
                    <button
                      type="button"
                      onClick={() => handleSetActive(selected)}
                      className="flex h-7 cursor-pointer items-center gap-1 rounded-[5px] px-2.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
                      style={neutralBtnStyle}
                    >
                      <Check className="h-3 w-3" />
                      <span>Set Active</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeleteConnection(selected.id)}
                    title="Remove profile"
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[5px] transition-colors hover:bg-rose-500/12 hover:text-rose-400"
                    style={{ color: subTextColor }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {testBanner && (
                <div
                  className="flex items-start gap-2 rounded-[6px] px-3 py-2 font-mono text-[11px] break-words"
                  style={{
                    backgroundColor: hexWithAlpha(testBanner.ok ? '#10B981' : '#F43F5E', 0.08),
                    color: testBanner.ok
                      ? palette.isLight ? '#047857' : '#6EE7B7'
                      : palette.isLight ? '#BE123C' : '#FDA4AF',
                  }}
                >
                  {testBanner.ok ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{testBanner.msg}</span>
                </div>
              )}
            </div>

            {/* Connection Details */}
            <div className="space-y-4 pb-5" style={{ borderBottom: `1px solid ${dividerColor}` }}>
              <div className="space-y-1.5">
                <span className="block text-[11.5px] font-medium" style={{ color: labelColor }}>
                  Database Engine
                </span>
                <div
                  className="grid grid-cols-2 gap-0.5 rounded-[6px] p-0.5 sm:grid-cols-4"
                  style={{
                    backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.04 : 0.045),
                  }}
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
                        className={`cursor-pointer rounded-[4px] px-2 py-1.5 text-[11.5px] transition-colors ${
                          active ? 'font-medium' : 'font-normal opacity-65 hover:opacity-100'
                        }`}
                        style={{
                          backgroundColor: active
                            ? hexWithAlpha(palette.text, palette.isLight ? 0.09 : 0.11)
                            : 'transparent',
                          color: active ? palette.text : palette.muted,
                        }}
                      >
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1 sm:col-span-2">
                  <span className="block text-[11.5px] font-medium" style={{ color: labelColor }}>
                    Profile Name
                  </span>
                  <input
                    value={selected.name}
                    onFocus={() => setFocusedField('name')}
                    onBlur={() => setFocusedField(null)}
                    onChange={(e) => updateConnection(selected.id, { name: e.target.value })}
                    className="h-8 w-full rounded-[6px] px-3 text-[12px] outline-none"
                    style={getFieldStyle('name')}
                  />
                </label>

                {selected.dialect === 'sqlite' ? (
                  <label className="space-y-1 sm:col-span-2">
                    <span className="block text-[11.5px] font-medium" style={{ color: labelColor }}>
                      Database File Path <span style={{ color: subTextColor }}>(or :memory:)</span>
                    </span>
                    <input
                      value={selected.filePath ?? selected.database}
                      onFocus={() => setFocusedField('filePath')}
                      onBlur={() => setFocusedField(null)}
                      onChange={(e) =>
                        updateConnection(selected.id, {
                          filePath: e.target.value,
                          database: e.target.value.split(/[\\/]/).pop() || e.target.value,
                        })
                      }
                      placeholder="./data/workspace.db"
                      className="h-8 w-full rounded-[6px] px-3 font-mono text-[12px] outline-none"
                      style={getFieldStyle('filePath')}
                    />
                  </label>
                ) : (
                  <>
                    <label className="space-y-1">
                      <span className="block text-[11.5px] font-medium" style={{ color: labelColor }}>
                        Host
                      </span>
                      <input
                        value={selected.host}
                        onFocus={() => setFocusedField('host')}
                        onBlur={() => setFocusedField(null)}
                        onChange={(e) => updateConnection(selected.id, { host: e.target.value })}
                        placeholder="127.0.0.1"
                        className="h-8 w-full rounded-[6px] px-3 font-mono text-[12px] outline-none"
                        style={getFieldStyle('host')}
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="block text-[11.5px] font-medium" style={{ color: labelColor }}>
                        Port
                      </span>
                      <input
                        type="number"
                        value={selected.port}
                        onFocus={() => setFocusedField('port')}
                        onBlur={() => setFocusedField(null)}
                        onChange={(e) =>
                          updateConnection(selected.id, { port: Number(e.target.value) || 0 })
                        }
                        className="h-8 w-full rounded-[6px] px-3 font-mono text-[12px] tabular-nums outline-none"
                        style={getFieldStyle('port')}
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="block text-[11.5px] font-medium" style={{ color: labelColor }}>
                        Database
                      </span>
                      <input
                        value={selected.database}
                        onFocus={() => setFocusedField('database')}
                        onBlur={() => setFocusedField(null)}
                        onChange={(e) => updateConnection(selected.id, { database: e.target.value })}
                        placeholder="my_database"
                        className="h-8 w-full rounded-[6px] px-3 font-mono text-[12px] outline-none"
                        style={getFieldStyle('database')}
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="block text-[11.5px] font-medium" style={{ color: labelColor }}>
                        Username
                      </span>
                      <input
                        value={selected.username}
                        onFocus={() => setFocusedField('username')}
                        onBlur={() => setFocusedField(null)}
                        onChange={(e) => updateConnection(selected.id, { username: e.target.value })}
                        placeholder={selected.dialect === 'postgresql' ? 'postgres' : 'root'}
                        className="h-8 w-full rounded-[6px] px-3 font-mono text-[12px] outline-none"
                        style={getFieldStyle('username')}
                      />
                    </label>

                    <label className="space-y-1 sm:col-span-2">
                      <span className="block text-[11.5px] font-medium" style={{ color: labelColor }}>
                        Password
                      </span>
                      <div className="relative flex items-center">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={selected.password}
                          onFocus={() => setFocusedField('password')}
                          onBlur={() => setFocusedField(null)}
                          onChange={(e) => updateConnection(selected.id, { password: e.target.value })}
                          placeholder="••••••••"
                          className="h-8 w-full rounded-[6px] px-3 pr-9 font-mono text-[12px] outline-none"
                          style={getFieldStyle('password')}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          title={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2 flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover)]"
                          style={{ color: subTextColor }}
                        >
                          {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </label>

                    <div className="space-y-1.5 sm:col-span-2">
                      <span className="block text-[11.5px] font-medium" style={{ color: labelColor }}>
                        SSL Mode
                      </span>
                      <div
                        className="grid grid-cols-2 gap-0.5 rounded-[6px] p-0.5 sm:grid-cols-4"
                        style={{
                          backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.04 : 0.045),
                        }}
                      >
                        {SSL_MODES.map((m) => {
                          const active = selected.sslMode === m;
                          return (
                            <button
                              key={m}
                              type="button"
                              onClick={() => updateConnection(selected.id, { sslMode: m })}
                              className={`cursor-pointer rounded-[4px] px-2 py-1 font-mono text-[11px] transition-colors ${
                                active ? 'font-medium' : 'font-normal opacity-65 hover:opacity-100'
                              }`}
                              style={{
                                backgroundColor: active
                                  ? hexWithAlpha(palette.text, palette.isLight ? 0.09 : 0.11)
                                  : 'transparent',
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

              {/* Read-Only Safety Lock Row */}
              <div className="flex items-center justify-between gap-4 pt-2">
                <div className="flex items-start gap-2.5">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-65" style={{ color: selected.readOnly ? '#10B981' : subTextColor }} />
                  <div>
                    <div className="text-[12.5px] font-medium leading-snug" style={{ color: palette.text }}>
                      Read-only safety lock
                    </div>
                    <div className="text-[11px]" style={{ color: subTextColor }}>
                      Blocks INSERT, UPDATE, DELETE, and DROP statements on this profile
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={selected.readOnly}
                  onClick={() => updateConnection(selected.id, { readOnly: !selected.readOnly })}
                  className="relative inline-flex h-[20px] w-[36px] shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150"
                  style={{
                    backgroundColor: selected.readOnly
                      ? palette.accent
                      : hexWithAlpha(palette.muted, palette.isLight ? 0.3 : 0.24),
                  }}
                >
                  <span
                    className="inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform duration-150"
                    style={{ transform: selected.readOnly ? 'translateX(19px)' : 'translateX(3px)' }}
                  />
                </button>
              </div>
            </div>

            {/* Schema Tables */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Table2 className="h-3.5 w-3.5 opacity-70" style={{ color: palette.muted }} />
                  <span
                    className="text-[11px] font-semibold tracking-[0.05em] uppercase"
                    style={{ color: hexWithAlpha(palette.muted, 0.92) }}
                  >
                    Schema Tables
                  </span>
                  <span className="font-mono text-[10.5px] tabular-nums" style={{ color: subTextColor }}>
                    {schemaTables.length}
                  </span>
                </div>
                <span className="text-[11px]" style={{ color: subTextColor }}>
                  Click a table to open a query
                </span>
              </div>

              {schemaTables.length > 6 && (
                <div
                  className="flex items-center gap-2 rounded-[6px] px-2.5 py-1.5"
                  style={{
                    backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.035 : 0.045),
                    border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.36 : 0.24)}`,
                  }}
                >
                  <Search className="h-3.5 w-3.5 shrink-0 opacity-55" style={{ color: subTextColor }} />
                  <input
                    value={tableFilter}
                    onChange={(e) => setTableFilter(e.target.value)}
                    placeholder="Filter tables…"
                    className="w-full bg-transparent text-[11.5px] outline-none"
                    style={{ color: palette.text }}
                  />
                </div>
              )}

              {schemaTables.length === 0 ? (
                <div
                  className="flex items-center justify-between gap-3 py-3 text-[12px]"
                  style={{ color: subTextColor }}
                >
                  <span>No cached schema yet. Run a connection test to discover tables.</span>
                  <button
                    type="button"
                    disabled={testingConnId === selected.id}
                    onClick={() => void handleTestConnection(selected)}
                    className="flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-[5px] px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
                    style={neutralBtnStyle}
                  >
                    <Play className="h-2.5 w-2.5" />
                    Test now
                  </button>
                </div>
              ) : filteredTables.length === 0 ? (
                <div className="py-4 text-center text-[11.5px]" style={{ color: subTextColor }}>
                  No tables match &ldquo;{tableFilter}&rdquo;.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredTables.map((tbl) => (
                    <button
                      key={tbl.name}
                      type="button"
                      onClick={() => handleOpenQueryEditor(selected, tbl.name)}
                      className="group flex cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-left transition-colors hover:bg-[var(--mf-hover)]"
                      style={{
                        backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.025 : 0.03),
                      }}
                    >
                      <span className="truncate font-mono text-[11.5px] font-medium" style={{ color: palette.text }}>
                        {tbl.name}
                      </span>
                      <span className="flex shrink-0 items-center gap-1 font-mono text-[10px]" style={{ color: subTextColor }}>
                        <span>{tbl.columns.length}</span>
                        <ArrowUpRight className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-80" />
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
