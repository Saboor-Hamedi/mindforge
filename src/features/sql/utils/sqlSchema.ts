/**
 * @file src/features/sql/utils/sqlSchema.ts
 * @description In-memory sandbox schema store, live schema cache, database URI parsing/building,
 * connection testing, and Python DB snippet generator.
 * @structure feature: sql / utils / css
 * @calledBy sqlExecutor.ts, src/utils/sqlEngine.ts
 */
import { DatabaseConnection, SqlDialect } from '../../../types';
import {
  DatabaseTestResult,
  SQL_DIALECT_META,
  SqlExecutionResult,
  SqlForeignKey,
  SqlTableSchema,
} from './sqlTypes';

function createInitialDatabase(): Record<string, SqlTableSchema> {
  return {
    users: {
      name: 'users',
      columns: [
        { name: 'id', type: 'INTEGER', isPrimaryKey: true },
        { name: 'username', type: 'VARCHAR(64)' },
        { name: 'role', type: 'VARCHAR(32)' },
        { name: 'region', type: 'VARCHAR(32)' },
        { name: 'active', type: 'BOOLEAN' },
      ],
      foreignKeys: [],
      rows: [
        { id: 1, username: 'ada_lovelace', role: 'architect', region: 'eu-west', active: true },
        { id: 2, username: 'linus_t', role: 'maintainer', region: 'us-west', active: true },
        { id: 3, username: 'grace_h', role: 'staff_eng', region: 'us-east', active: true },
        { id: 4, username: 'guido_vr', role: 'python_core', region: 'us-west', active: true },
        { id: 5, username: 'ken_t', role: 'systems', region: 'us-east', active: false },
      ],
    },
    projects: {
      name: 'projects',
      columns: [
        { name: 'id', type: 'INTEGER', isPrimaryKey: true },
        { name: 'name', type: 'VARCHAR(80)' },
        { name: 'owner_id', type: 'INTEGER', isForeignKey: true },
        { name: 'language', type: 'VARCHAR(32)' },
        { name: 'stars', type: 'INTEGER' },
      ],
      foreignKeys: [
        { fromTable: 'projects', fromColumn: 'owner_id', toTable: 'users', toColumn: 'id' },
      ],
      rows: [
        { id: 101, name: 'mindforge-core', owner_id: 1, language: 'python', stars: 4820 },
        { id: 102, name: 'ruff-analyzer', owner_id: 4, language: 'rust', stars: 9340 },
        { id: 103, name: 'pg-query-lab', owner_id: 3, language: 'sql', stars: 2150 },
        { id: 104, name: 'sqlite-edge', owner_id: 2, language: 'c', stars: 3690 },
        { id: 105, name: 'fastapi-gateway', owner_id: 4, language: 'python', stars: 6120 },
        { id: 106, name: 'mariadb-analytics', owner_id: 1, language: 'sql', stars: 3280 },
      ],
    },
    deployments: {
      name: 'deployments',
      columns: [
        { name: 'id', type: 'INTEGER', isPrimaryKey: true },
        { name: 'project_id', type: 'INTEGER', isForeignKey: true },
        { name: 'env', type: 'VARCHAR(24)' },
        { name: 'latency_ms', type: 'REAL' },
        { name: 'status', type: 'VARCHAR(24)' },
      ],
      foreignKeys: [
        { fromTable: 'deployments', fromColumn: 'project_id', toTable: 'projects', toColumn: 'id' },
      ],
      rows: [
        { id: 1, project_id: 101, env: 'production', latency_ms: 14.2, status: 'healthy' },
        { id: 2, project_id: 102, env: 'production', latency_ms: 6.8, status: 'healthy' },
        { id: 3, project_id: 103, env: 'staging', latency_ms: 29.5, status: 'degraded' },
        { id: 4, project_id: 105, env: 'production', latency_ms: 11.4, status: 'healthy' },
        { id: 5, project_id: 106, env: 'production', latency_ms: 8.9, status: 'healthy' },
      ],
    },
  };
}

const connectionDbs = new Map<string, Record<string, SqlTableSchema>>();
const liveSchemaCache = new Map<string, SqlTableSchema[]>();


export function getDbForConnection(connId = 'default'): Record<string, SqlTableSchema> {
  const key = connId || 'default';
  let db = connectionDbs.get(key);
  if (!db) {
    db = createInitialDatabase();
    connectionDbs.set(key, db);
  }
  return db;
}

export function getSqlSchemaTables(connId = 'default'): SqlTableSchema[] {
  const live = liveSchemaCache.get(connId || 'default');
  if (live) return live;
  return Object.values(getDbForConnection(connId));
}

export function setLiveSqlSchemaTables(
  connId: string,
  tables: Array<{
    name: string;
    columns: Array<{ name: string; type: string; isPrimaryKey?: boolean; isForeignKey?: boolean }>;
    foreignKeys?: SqlForeignKey[];
  }>
): void {
  liveSchemaCache.set(
    connId || 'default',
    tables.map((t) => ({ name: t.name, columns: t.columns, foreignKeys: t.foreignKeys, rows: [] }))
  );
}

export async function testLiveDatabaseConnection(
  conn: DatabaseConnection
): Promise<
  DatabaseTestResult & {
    tables?: Array<{
      name: string;
      columns: Array<{ name: string; type: string; isPrimaryKey?: boolean; isForeignKey?: boolean }>;
      foreignKeys?: SqlForeignKey[];
    }>;
  }
> {
  const meta = SQL_DIALECT_META[conn.dialect];
  if (conn.dialect !== 'sqlite' && !conn.host.trim()) {
    return {
      ok: false,
      latencyMs: 0,
      banner: meta.versionBanner,
      tableCount: 0,
      message: 'Host is required for network database connections.',
    };
  }
  if (conn.dialect !== 'sqlite' && (conn.port < 1 || conn.port > 65535)) {
    return {
      ok: false,
      latencyMs: 0,
      banner: meta.versionBanner,
      tableCount: 0,
      message: 'Port must be between 1 and 65535.',
    };
  }
  try {
    const resp = await fetch('/api/db/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ connection: conn }),
    });
    const data = (await resp.json()) as {
      ok?: boolean;
      latencyMs?: number;
      banner?: string | null;
      tables?: Array<{
        name: string;
        columns: Array<{ name: string; type: string; isPrimaryKey?: boolean; isForeignKey?: boolean }>;
        foreignKeys?: SqlForeignKey[];
      }>;
      tableCount?: number;
      message?: string;
    };
    if (data.ok && Array.isArray(data.tables)) {
      setLiveSqlSchemaTables(conn.id, data.tables);
    }
    return {
      ok: Boolean(data.ok),
      latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : 0,
      banner: data.banner || meta.versionBanner,
      tableCount: typeof data.tableCount === 'number' ? data.tableCount : 0,
      message: data.message || (data.ok ? `Connected to ${conn.name}` : 'Connection failed.'),
      tables: data.tables,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      latencyMs: 0,
      banner: meta.versionBanner,
      tableCount: 0,
      message: `Unable to reach database bridge (/api/db/test): ${msg}`,
    };
  }
}

export async function executeLiveSqlQuery(
  conn: DatabaseConnection,
  sql: string,
  autoLimit = 250
): Promise<SqlExecutionResult> {
  try {
    const resp = await fetch('/api/db/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ connection: conn, sql, autoLimit }),
    });
    const data = (await resp.json()) as SqlExecutionResult;
    return {
      ok: Boolean(data.ok),
      dialect: data.dialect ?? conn.dialect,
      elapsedMs: typeof data.elapsedMs === 'number' ? data.elapsedMs : 0,
      output: data.output || (data.ok ? 'Query executed.' : 'Query failed.'),
      rowCount: typeof data.rowCount === 'number' ? data.rowCount : 0,
      resultSets: Array.isArray(data.resultSets) ? data.resultSets : [],
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      dialect: conn.dialect,
      elapsedMs: 0,
      output: `Database bridge error: ${msg}`,
      rowCount: 0,
      resultSets: [],
    };
  }
}

export function resetSqlSandboxDb(connId = 'default'): void {
  connectionDbs.set(connId || 'default', createInitialDatabase());
}

export function buildDatabaseUri(conn: DatabaseConnection): string {
  if (conn.dialect === 'sqlite') {
    const p = (conn.filePath || conn.database || 'workspace.db').replace(/^sqlite:\/\//i, '');
    return p === ':memory:' ? 'sqlite:///:memory:' : `sqlite:///${p.replace(/^\/+/, '')}`;
  }
  const scheme = SQL_DIALECT_META[conn.dialect].scheme;
  const auth = conn.username
    ? `${encodeURIComponent(conn.username)}${conn.password ? ':••••' : ''}@`
    : '';
  const portPart = conn.port ? `:${conn.port}` : '';
  const sslQuery = conn.sslMode && conn.sslMode !== 'prefer' ? `?sslmode=${conn.sslMode}` : '';
  return `${scheme}://${auth}${conn.host || 'localhost'}${portPart}/${conn.database || 'default'}${sslQuery}`;
}

export function parseDatabaseUri(
  rawUri: string
): Partial<DatabaseConnection> | null {
  const trimmed = rawUri.trim();
  if (!trimmed) return null;

  // sqlite:///path/to/file.db or sqlite:///:memory:
  const sqliteMatch = trimmed.match(/^sqlite(?:3)?:\/\/\/?(.*)$/i);
  if (sqliteMatch) {
    const filePath = sqliteMatch[1] || 'workspace.db';
    const baseName = filePath.split('/').pop() || 'workspace.db';
    return {
      dialect: 'sqlite',
      host: 'local',
      port: 0,
      database: baseName,
      filePath,
      username: '',
      password: '',
      sslMode: 'disable',
      uri: trimmed,
    };
  }

  const m = trimmed.match(
    /^(postgres(?:ql)?|mariadb|mysql):\/\/(?:([^:@/]+)(?::([^@/]*))?@)?([^:/?]+)(?::(\d+))?(?:\/([^?]+))?(?:\?(.*))?$/i
  );
  if (!m) return null;

  const rawScheme = m[1].toLowerCase();
  const dialect: SqlDialect = rawScheme.startsWith('postgres')
    ? 'postgresql'
    : rawScheme === 'mariadb'
      ? 'mariadb'
      : 'mysql';
  const username = m[2] ? decodeURIComponent(m[2]) : dialect === 'postgresql' ? 'postgres' : 'root';
  const password = m[3] ? decodeURIComponent(m[3]) : '';
  const host = m[4] || 'localhost';
  const port = m[5] ? Number(m[5]) : SQL_DIALECT_META[dialect].defaultPort;
  const database = m[6] || 'default';
  const query = m[7] || '';
  const sslMatch = query.match(/sslmode=(disable|prefer|require|verify-full)/i);

  return {
    dialect,
    host,
    port,
    database,
    username,
    password,
    sslMode: (sslMatch?.[1]?.toLowerCase() as DatabaseConnection['sslMode']) ?? 'prefer',
    uri: trimmed,
  };
}

export function testDatabaseConnection(conn: DatabaseConnection): DatabaseTestResult {
  const meta = SQL_DIALECT_META[conn.dialect];
  if (conn.dialect !== 'sqlite' && !conn.host.trim()) {
    return {
      ok: false,
      latencyMs: 0,
      banner: meta.versionBanner,
      tableCount: 0,
      message: 'Host is required for network database connections.',
    };
  }
  if (conn.dialect !== 'sqlite' && (conn.port < 1 || conn.port > 65535)) {
    return {
      ok: false,
      latencyMs: 0,
      banner: meta.versionBanner,
      tableCount: 0,
      message: 'Port must be between 1 and 65535.',
    };
  }
  const db = getDbForConnection(conn.id);
  const tableCount = Object.keys(db).length;
  const latencyMs = conn.dialect === 'sqlite' ? 1 : 3 + (conn.name.length % 5);
  return {
    ok: true,
    latencyMs,
    banner: meta.versionBanner,
    tableCount,
    message: `Connected to ${conn.name} (${meta.label}) · ${tableCount} tables ready · ${latencyMs}ms`,
  };
}

export function buildPythonDbSnippet(conn: DatabaseConnection): string {
  const safeDb = conn.database || 'mindforge_dev';
  if (conn.dialect === 'postgresql') {
    return `# Connected to ${conn.name} (PostgreSQL)
import os
import psycopg2

with psycopg2.connect(
    host="${conn.host || 'localhost'}",
    port=${conn.port || 5432},
    dbname="${safeDb}",
    user="${conn.username || 'postgres'}",
) as conn:
    cur = conn.cursor()
    cur.execute("SELECT username, role, region FROM users WHERE active = %s ORDER BY id", (True,))
    for row in cur.fetchall():
        print(row)
`;
  }
  if (conn.dialect === 'mariadb') {
    return `# Connected to ${conn.name} (MariaDB)
import mariadb

with mariadb.connect(
    host="${conn.host || '127.0.0.1'}",
    port=${conn.port || 3306},
    database="${safeDb}",
    user="${conn.username || 'root'}",
) as conn:
    cur = conn.cursor()
    cur.execute("SELECT name, language, stars FROM projects WHERE stars >= %s ORDER BY stars DESC", (2000,))
    for name, lang, stars in cur.fetchall():
        print(f"{name:18s} | {lang:8s} | {stars} stars")
`;
  }
  if (conn.dialect === 'mysql') {
    return `# Connected to ${conn.name} (MySQL)
import pymysql

with pymysql.connect(
    host="${conn.host || '127.0.0.1'}",
    port=${conn.port || 3306},
    database="${safeDb}",
    user="${conn.username || 'root'}",
) as conn:
    cur = conn.cursor()
    cur.execute("SELECT u.username, p.name, p.stars FROM users u INNER JOIN projects p ON u.id = p.owner_id ORDER BY p.stars DESC")
    for row in cur.fetchall():
        print(row)
`;
  }
  return `# Connected to ${conn.name} (SQLite)
import sqlite3

with sqlite3.connect("${conn.filePath || safeDb}") as conn:
    cur = conn.cursor()
    cur.execute("SELECT name, language, stars FROM projects WHERE stars > ? ORDER BY stars DESC", (2500,))
    for row in cur.fetchall():
        print(row)
`;
}

