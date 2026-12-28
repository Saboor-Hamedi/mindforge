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
  Database,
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

  // High-contrast layered neutral palette (zero bold solid accent backgrounds)
  const cardStyle: React.CSSProperties = {
    backgroundColor: palette.isLight
      ? '#FFFFFF'
      : hexWithAlpha(palette.sidebarBg, 0.88),
    border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.7 : 0.56)}`,
    boxShadow: palette.isLight
      ? '0 1px 3px rgba(15, 23, 42, 0.06)'
      : '0 4px 16px rgba(0, 0, 0, 0.24)',
  };

  const sectionHeaderBorder: React.CSSProperties = {
    borderBottom: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.48 : 0.36)}`,
    backgroundColor: palette.isLight
      ? hexWithAlpha(palette.surface, 0.45)
      : hexWithAlpha(palette.bg, 0.4),
  };

  const getFieldStyle = (fieldKey: string): React.CSSProperties => {
    const isFocused = focusedField === fieldKey;
    return {
      backgroundColor: palette.isLight ? '#F8FAFC' : palette.bg,
      border: `1px solid ${
        isFocused
          ? hexWithAlpha(palette.text, 0.48)
          : hexWithAlpha(palette.border, palette.isLight ? 0.8 : 0.62)
      }`,
      color: palette.text,
      boxShadow: isFocused
        ? `0 0 0 2px ${hexWithAlpha(palette.text, 0.08)}`
        : palette.isLight
          ? 'inset 0 1px 1px rgba(15, 23, 42, 0.03)'
          : 'inset 0 1px 2px rgba(0, 0, 0, 0.25)',
    };
  };

  const neutralBtnStyle: React.CSSProperties = {
    backgroundColor: palette.isLight ? '#F8FAFC' : hexWithAlpha(palette.surface, 0.62),
    border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.78 : 0.6)}`,
    color: palette.text,
  };

  const primaryOutlineBtnStyle: React.CSSProperties = {
    backgroundColor: palette.isLight ? '#FFFFFF' : hexWithAlpha(palette.surface, 0.88),
    border: `1px solid ${hexWithAlpha(palette.text, palette.isLight ? 0.28 : 0.3)}`,
    color: palette.text,
    boxShadow: palette.isLight
      ? '0 1px 2px rgba(15, 23, 42, 0.06)'
      : '0 1px 3px rgba(0, 0, 0, 0.28)',
  };

  const labelColor = hexWithAlpha(palette.text, palette.isLight ? 0.74 : 0.78);
  const subTextColor = hexWithAlpha(palette.text, palette.isLight ? 0.56 : 0.62);

  return (
    <div className="space-y-4 pb-8 pt-1">
      {/* Top Quick-Add Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] px-4 py-2.5"
        style={cardStyle}
      >
        <div className="flex items-center gap-2.5">
          <span
            className="flex h-6 w-6 items-center justify-center rounded-[5px]"
            style={{
              backgroundColor: palette.isLight ? '#F1F5F9' : hexWithAlpha(palette.bg, 0.9),
              border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.7 : 0.55)}`,
              color: palette.text,
            }}
          >
            <Database className="h-3.5 w-3.5 opacity-80" />
          </span>
          <div>
            <div className="text-[12.5px] font-semibold leading-tight" style={{ color: palette.text }}>
              Database Profiles
            </div>
            <div className="text-[11px] leading-tight" style={{ color: subTextColor }}>
              {connections.length} saved connection{connections.length === 1 ? '' : 's'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {MAJOR_DIALECTS.map((d) => {
            const meta = SQL_DIALECT_META[d];
            return (
              <button
                key={d}
                type="button"
                onClick={() => handleCreateConnection(d)}
                className="flex h-7 cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
                style={neutralBtnStyle}
              >
                <Plus className="h-3 w-3 opacity-75" style={{ color: meta.color }} />
                <span>{meta.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Layered Two-Column Workspace */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        {/* Left: Framed Connection List */}
        <div className="overflow-hidden rounded-[8px] lg:col-span-4" style={cardStyle}>
          <div
            className="flex items-center justify-between px-3.5 py-2"
            style={sectionHeaderBorder}
          >
            <span
              className="text-[10.5px] font-bold tracking-[0.06em] uppercase"
              style={{ color: labelColor }}
            >
              Connections
            </span>
            <span className="font-mono text-[10.5px] tabular-nums" style={{ color: subTextColor }}>
              {connections.length}
            </span>
          </div>

          <div
            className="divide-y p-1.5"
            style={{ borderColor: hexWithAlpha(palette.border, 0.2) }}
          >
            {connections.map((conn) => {
              const meta = SQL_DIALECT_META[conn.dialect];
              const isSelected = selected?.id === conn.id;
              const isActive = settings.activeDatabaseId === conn.id;
              const statusDot =
                conn.lastStatus === 'connected'
                  ? '#10B981'
                  : conn.lastStatus === 'error'
                    ? '#F43F5E'
                    : hexWithAlpha(palette.text, 0.28);

              return (
                <button
                  key={conn.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(conn.id);
                    setTestBanner(null);
                    setTableFilter('');
                  }}
                  className="relative mb-1 flex w-full cursor-pointer items-start justify-between gap-2 rounded-[6px] px-3 py-2.5 text-left transition-colors last:mb-0 hover:bg-[var(--mf-hover)]"
                  style={{
                    backgroundColor: isSelected
                      ? palette.isLight
                        ? '#F1F5F9'
                        : hexWithAlpha(palette.surface, 0.72)
                      : 'transparent',
                    border: `1px solid ${
                      isSelected
                        ? hexWithAlpha(palette.border, palette.isLight ? 0.9 : 0.72)
                        : 'transparent'
                    }`,
                  }}
                >
                  {isSelected && (
                    <span
                      aria-hidden="true"
                      className="absolute top-2 bottom-2 left-0 w-[2.5px] rounded-r-full"
                      style={{ backgroundColor: meta.color }}
                    />
                  )}
                  <div className="min-w-0 flex-1 pl-0.5">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: statusDot }}
                      />
                      <span
                        className="truncate text-[12.5px] font-semibold leading-snug"
                        style={{ color: isSelected ? palette.text : hexWithAlpha(palette.text, 0.88) }}
                      >
                        {conn.name}
                      </span>
                    </div>
                    <div
                      className="mt-1 flex items-center gap-1.5 pl-4 font-mono text-[10.5px]"
                      style={{ color: subTextColor }}
                    >
                      <span className="font-semibold" style={{ color: hexWithAlpha(meta.color, 0.9) }}>
                        {meta.shortLabel}
                      </span>
                      <span aria-hidden="true" className="opacity-50">·</span>
                      <span className="truncate">
                        {conn.dialect === 'sqlite'
                          ? conn.filePath || conn.database
                          : `${conn.host}:${conn.port}`}
                      </span>
                    </div>
                  </div>
                  {isActive && (
                    <span
                      className="mt-0.5 shrink-0 rounded-[4px] px-1.5 py-[2px] font-mono text-[9px] font-semibold tracking-wide uppercase"
                      style={{
                        border: `1px solid ${hexWithAlpha('#10B981', 0.45)}`,
                        color: palette.isLight ? '#047857' : '#34D399',
                        backgroundColor: hexWithAlpha('#10B981', 0.08),
                      }}
                    >
                      Active
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Structured Inspector Cards */}
        {selected && (
          <div className="space-y-3.5 lg:col-span-8">
            {/* 1. Profile Header & Actions Card */}
            <div className="overflow-hidden rounded-[8px]" style={cardStyle}>
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[7px]"
                    style={{
                      backgroundColor: palette.isLight ? '#F8FAFC' : palette.bg,
                      border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.8 : 0.6)}`,
                      color: SQL_DIALECT_META[selected.dialect].color,
                    }}
                  >
                    <Database className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-[13.5px] font-semibold" style={{ color: palette.text }}>
                        {selected.name}
                      </span>
                      {selected.lastStatus === 'connected' && selected.lastLatencyMs !== null && (
                        <span
                          className="rounded-[4px] px-1.5 py-0.5 font-mono text-[10px] tabular-nums"
                          style={{
                            border: `1px solid ${hexWithAlpha('#10B981', 0.35)}`,
                            color: palette.isLight ? '#047857' : '#34D399',
                            backgroundColor: hexWithAlpha('#10B981', 0.07),
                          }}
                        >
                          {selected.lastLatencyMs} ms
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[11px]" style={{ color: subTextColor }}>
                      {selected.serverBanner || SQL_DIALECT_META[selected.dialect].label}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleOpenQueryEditor(selected)}
                    className="flex h-7 cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 text-[11px] font-semibold transition-colors hover:bg-[var(--mf-hover-strong)]"
                    style={primaryOutlineBtnStyle}
                  >
                    <FilePlus2 className="h-3.5 w-3.5" style={{ color: SQL_DIALECT_META[selected.dialect].color }} />
                    <span>New Query</span>
                  </button>
                  <button
                    type="button"
                    disabled={testingConnId === selected.id}
                    onClick={() => void handleTestConnection(selected)}
                    className="flex h-7 cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover)] disabled:opacity-55"
                    style={neutralBtnStyle}
                  >
                    {testingConnId === selected.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Play className="h-3 w-3 opacity-80" />
                    )}
                    <span>{testingConnId === selected.id ? 'Testing…' : 'Test'}</span>
                  </button>
                  {settings.activeDatabaseId !== selected.id && (
                    <button
                      type="button"
                      onClick={() => handleSetActive(selected)}
                      className="flex h-7 cursor-pointer items-center gap-1 rounded-[5px] px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
                      style={neutralBtnStyle}
                    >
                      <Check className="h-3 w-3" style={{ color: '#10B981' }} />
                      <span>Set Active</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeleteConnection(selected.id)}
                    title="Remove profile"
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[5px] transition-colors hover:bg-rose-500/12 hover:text-rose-400"
                    style={{
                      color: subTextColor,
                      border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.65 : 0.45)}`,
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {testBanner && (
                <div
                  className="flex items-start gap-2 px-4 py-2.5 font-mono text-[11px] break-words"
                  style={{
                    borderTop: `1px solid ${hexWithAlpha(testBanner.ok ? '#10B981' : '#F43F5E', 0.28)}`,
                    backgroundColor: hexWithAlpha(testBanner.ok ? '#10B981' : '#F43F5E', 0.06),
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

            {/* 2. Connection Details Card */}
            <div className="overflow-hidden rounded-[8px]" style={cardStyle}>
              <div
                className="flex items-center justify-between px-4 py-2"
                style={sectionHeaderBorder}
              >
                <span
                  className="text-[10.5px] font-bold tracking-[0.06em] uppercase"
                  style={{ color: labelColor }}
                >
                  Connection Settings
                </span>
                <span className="font-mono text-[10.5px]" style={{ color: subTextColor }}>
                  {SQL_DIALECT_META[selected.dialect].label}
                </span>
              </div>

              <div className="space-y-4 p-4">
                {/* Engine Segmented Control */}
                <div className="space-y-1.5">
                  <span className="block text-[11.5px] font-medium" style={{ color: labelColor }}>
                    Database Engine
                  </span>
                  <div
                    className="grid grid-cols-2 gap-1 rounded-[6px] p-1 sm:grid-cols-4"
                    style={{
                      backgroundColor: palette.isLight ? '#F1F5F9' : palette.bg,
                      border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.72 : 0.56)}`,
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
                          className="flex cursor-pointer items-center justify-center gap-1.5 rounded-[4px] px-2 py-1.5 text-[11.5px] font-medium transition-all"
                          style={{
                            backgroundColor: active
                              ? palette.isLight
                                ? '#FFFFFF'
                                : hexWithAlpha(palette.surface, 0.92)
                              : 'transparent',
                            color: active ? palette.text : subTextColor,
                            border: `1px solid ${
                              active
                                ? hexWithAlpha(palette.border, palette.isLight ? 0.85 : 0.75)
                                : 'transparent'
                            }`,
                            boxShadow: active
                              ? palette.isLight
                                ? '0 1px 2px rgba(15, 23, 42, 0.06)'
                                : '0 1px 3px rgba(0, 0, 0, 0.3)'
                              : 'none',
                          }}
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: meta.color, opacity: active ? 1 : 0.5 }}
                          />
                          <span>{meta.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Form Fields */}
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
                      className="h-8 w-full rounded-[6px] px-3 text-[12px] outline-none transition-all"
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
                        className="h-8 w-full rounded-[6px] px-3 font-mono text-[12px] outline-none transition-all"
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
                          className="h-8 w-full rounded-[6px] px-3 font-mono text-[12px] outline-none transition-all"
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
                          className="h-8 w-full rounded-[6px] px-3 font-mono text-[12px] tabular-nums outline-none transition-all"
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
                          className="h-8 w-full rounded-[6px] px-3 font-mono text-[12px] outline-none transition-all"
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
                          className="h-8 w-full rounded-[6px] px-3 font-mono text-[12px] outline-none transition-all"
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
                            className="h-8 w-full rounded-[6px] px-3 pr-9 font-mono text-[12px] outline-none transition-all"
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
                          className="grid grid-cols-2 gap-1 rounded-[6px] p-1 sm:grid-cols-4"
                          style={{
                            backgroundColor: palette.isLight ? '#F1F5F9' : palette.bg,
                            border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.72 : 0.56)}`,
                          }}
                        >
                          {SSL_MODES.map((m) => {
                            const active = selected.sslMode === m;
                            return (
                              <button
                                key={m}
                                type="button"
                                onClick={() => updateConnection(selected.id, { sslMode: m })}
                                className="cursor-pointer rounded-[4px] px-2 py-1 font-mono text-[11px] font-medium transition-all"
                                style={{
                                  backgroundColor: active
                                    ? palette.isLight
                                      ? '#FFFFFF'
                                      : hexWithAlpha(palette.surface, 0.92)
                                    : 'transparent',
                                  color: active ? palette.text : subTextColor,
                                  border: `1px solid ${
                                    active
                                      ? hexWithAlpha(palette.border, palette.isLight ? 0.85 : 0.75)
                                      : 'transparent'
                                  }`,
                                  boxShadow: active
                                    ? palette.isLight
                                      ? '0 1px 2px rgba(15, 23, 42, 0.06)'
                                      : '0 1px 3px rgba(0, 0, 0, 0.3)'
                                    : 'none',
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
              </div>

              {/* Read-Only Safety Lock Row */}
              <div
                className="flex items-center justify-between gap-4 px-4 py-3"
                style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.45 : 0.34)}` }}
              >
                <div className="flex items-start gap-2.5">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: selected.readOnly ? '#10B981' : subTextColor }} />
                  <div>
                    <div className="text-[12.5px] font-semibold leading-snug" style={{ color: palette.text }}>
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
                  className="relative inline-flex h-[22px] w-[40px] shrink-0 cursor-pointer items-center rounded-full transition-all duration-150"
                  style={{
                    backgroundColor: selected.readOnly
                      ? hexWithAlpha('#10B981', 0.28)
                      : palette.isLight
                        ? '#E2E8F0'
                        : palette.bg,
                    border: `1.5px solid ${
                      selected.readOnly
                        ? hexWithAlpha('#10B981', 0.72)
                        : hexWithAlpha(palette.border, palette.isLight ? 0.95 : 0.78)
                    }`,
                  }}
                >
                  <span
                    className="inline-block h-3.5 w-3.5 rounded-full shadow-sm transition-transform duration-150"
                    style={{
                      backgroundColor: selected.readOnly
                        ? palette.isLight ? '#059669' : '#6EE7B7'
                        : palette.isLight ? '#FFFFFF' : hexWithAlpha(palette.text, 0.72),
                      transform: selected.readOnly ? 'translateX(20px)' : 'translateX(2px)',
                    }}
                  />
                </button>
              </div>
            </div>

            {/* 3. Schema Tables Card */}
            <div className="overflow-hidden rounded-[8px]" style={cardStyle}>
              <div
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2"
                style={sectionHeaderBorder}
              >
                <div className="flex items-center gap-2">
                  <Table2 className="h-3.5 w-3.5" style={{ color: SQL_DIALECT_META[selected.dialect].color }} />
                  <span
                    className="text-[10.5px] font-bold tracking-[0.06em] uppercase"
                    style={{ color: labelColor }}
                  >
                    Schema Tables
                  </span>
                  <span className="font-mono text-[10.5px] tabular-nums" style={{ color: subTextColor }}>
                    ({schemaTables.length})
                  </span>
                </div>
                <span className="text-[10.5px]" style={{ color: subTextColor }}>
                  Click any table to open a query
                </span>
              </div>

              <div className="p-4">
                {schemaTables.length > 6 && (
                  <div
                    className="mb-3 flex items-center gap-2 rounded-[6px] px-2.5 py-1.5"
                    style={{
                      backgroundColor: palette.isLight ? '#F8FAFC' : palette.bg,
                      border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.78 : 0.6)}`,
                    }}
                  >
                    <Search className="h-3.5 w-3.5 shrink-0 opacity-60" style={{ color: subTextColor }} />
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
                    className="flex items-center justify-between gap-3 rounded-[6px] px-3.5 py-3 text-[12px]"
                    style={{
                      backgroundColor: palette.isLight ? '#F8FAFC' : palette.bg,
                      border: `1px dashed ${hexWithAlpha(palette.border, palette.isLight ? 0.85 : 0.62)}`,
                      color: subTextColor,
                    }}
                  >
                    <span>No cached schema yet. Run a connection test to discover tables.</span>
                    <button
                      type="button"
                      disabled={testingConnId === selected.id}
                      onClick={() => void handleTestConnection(selected)}
                      className="flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-[4px] px-2 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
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
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredTables.map((tbl) => (
                      <button
                        key={tbl.name}
                        type="button"
                        onClick={() => handleOpenQueryEditor(selected, tbl.name)}
                        className="group flex cursor-pointer items-center justify-between gap-2 rounded-[6px] px-3 py-2 text-left transition-colors hover:bg-[var(--mf-hover)]"
                        style={{
                          backgroundColor: palette.isLight ? '#F8FAFC' : palette.bg,
                          border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.72 : 0.56)}`,
                        }}
                      >
                        <span className="truncate font-mono text-[11.5px] font-medium" style={{ color: palette.text }}>
                          {tbl.name}
                        </span>
                        <span className="flex shrink-0 items-center gap-1 font-mono text-[10px]" style={{ color: subTextColor }}>
                          <span>{tbl.columns.length} cols</span>
                          <ArrowUpRight className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-80" />
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
