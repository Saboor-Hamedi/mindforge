import { CodeDiagnostic, CompletionItem, DatabaseConnection, SqlDialect } from '../types';

export interface SqlForeignKey {
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
  constraintName?: string;
  inferred?: boolean;
}

export interface SqlTableSchema {
  name: string;
  columns: Array<{ name: string; type: string; isPrimaryKey?: boolean; isForeignKey?: boolean }>;
  rows: Array<Record<string, string | number | boolean | null>>;
  foreignKeys?: SqlForeignKey[];
}

export interface SqlResultSet {
  title: string;
  statement: string;
  columns: string[];
  rows: Array<Record<string, unknown>>;
  rowCount: number;
}

export interface SqlExecutionResult {
  ok: boolean;
  dialect: SqlDialect;
  elapsedMs: number;
  output: string;
  rowCount: number;
  resultSets: SqlResultSet[];
}

export interface ParameterizedSqlResult {
  ok: boolean;
  columns: string[];
  rows: Array<Record<string, unknown>>;
  rowTuples: unknown[][];
  rowCount: number;
  lastRowId: number | null;
  error?: string;
}

export interface DatabaseTestResult {
  ok: boolean;
  latencyMs: number;
  banner: string;
  tableCount: number;
  message: string;
}

export const SQL_DIALECT_META: Record<
  SqlDialect,
  {
    label: string;
    shortLabel: string;
    defaultPort: number;
    scheme: string;
    color: string;
    versionBanner: string;
    pythonDriver: string;
    placeholder: string;
  }
> = {
  postgresql: {
    label: 'PostgreSQL',
    shortLabel: 'PG',
    defaultPort: 5432,
    scheme: 'postgresql',
    color: '#38BDF8',
    versionBanner: 'PostgreSQL 16.4 (Embedded IDE Engine)',
    pythonDriver: 'psycopg2',
    placeholder: '%s / $1',
  },
  mariadb: {
    label: 'MariaDB',
    shortLabel: 'MariaDB',
    defaultPort: 3306,
    scheme: 'mariadb',
    color: '#C084FC',
    versionBanner: 'MariaDB 11.4.2 LTS (Embedded IDE Engine)',
    pythonDriver: 'mariadb',
    placeholder: '%s / ?',
  },
  mysql: {
    label: 'MySQL',
    shortLabel: 'MySQL',
    defaultPort: 3306,
    scheme: 'mysql',
    color: '#F59E0B',
    versionBanner: 'MySQL 8.4.0 LTS (Embedded IDE Engine)',
    pythonDriver: 'pymysql',
    placeholder: '%s',
  },
  sqlite: {
    label: 'SQLite',
    shortLabel: 'SQLite',
    defaultPort: 0,
    scheme: 'sqlite',
    color: '#34D399',
    versionBanner: 'SQLite 3.46.0 (Embedded IDE Engine)',
    pythonDriver: 'sqlite3',
    placeholder: '?',
  },
};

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

function getDbForConnection(connId = 'default'): Record<string, SqlTableSchema> {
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

export function analyzeSqlCode(source: string, dialect: SqlDialect): CodeDiagnostic[] {
  const diags: CodeDiagnostic[] = [];
  const lines = source.split('\n');

  lines.forEach((raw, idx) => {
    const lineNo = idx + 1;
    const stripped = raw.replace(/--.*$/, '').trim();
    if (!stripped) return;
    const upper = stripped.toUpperCase();

    // Dangerous DELETE/UPDATE without WHERE on single-line statement
    if (/^(DELETE\s+FROM|UPDATE)\b/.test(upper) && stripped.endsWith(';') && !/\bWHERE\b/.test(upper)) {
      diags.push({
        line: lineNo,
        severity: 'warning',
        source: 'sql',
        message: 'Unfiltered DELETE/UPDATE without a WHERE clause modifies every row in the table.',
      });
    }

    // SELECT * advisory
    if (/\bSELECT\s+\*\s+FROM\b/.test(upper)) {
      diags.push({
        line: lineNo,
        severity: 'info',
        source: 'sql',
        message: 'Consider naming explicit columns instead of SELECT * for production queries.',
      });
    }

    // Dialect-specific diagnostics
    if (dialect === 'postgresql') {
      if (/\bAUTO_INCREMENT\b/.test(upper)) {
        diags.push({
          line: lineNo,
          severity: 'error',
          source: 'sql',
          message: 'PostgreSQL uses SERIAL or GENERATED ALWAYS AS IDENTITY instead of AUTO_INCREMENT.',
        });
      }
      if (/\bENGINE\s*=\s*INNODB\b/.test(upper)) {
        diags.push({
          line: lineNo,
          severity: 'warning',
          source: 'sql',
          message: 'ENGINE=InnoDB is MySQL/MariaDB syntax and not valid in PostgreSQL.',
        });
      }
    }

    if (dialect === 'mariadb') {
      if (/\b(ILIKE|JSONB|BIGSERIAL)\b/.test(upper)) {
        const m = upper.match(/\b(ILIKE|JSONB|BIGSERIAL)\b/);
        diags.push({
          line: lineNo,
          severity: 'warning',
          source: 'sql',
          message: `${m?.[1]} is PostgreSQL syntax; MariaDB uses LIKE, JSON, and BIGINT AUTO_INCREMENT (RETURNING & SEQUENCE are supported in MariaDB 10.5+).`,
        });
      }
    }

    if (dialect === 'mysql') {
      if (/\b(ILIKE|SERIAL|JSONB|RETURNING)\b/.test(upper)) {
        const m = upper.match(/\b(ILIKE|SERIAL|JSONB|RETURNING)\b/);
        diags.push({
          line: lineNo,
          severity: 'warning',
          source: 'sql',
          message: `${m?.[1]} is PostgreSQL/MariaDB syntax; MySQL uses LIKE, AUTO_INCREMENT, and JSON.`,
        });
      }
    }

    if (dialect === 'sqlite' && /\b(AUTO_INCREMENT|SERIAL|FULL\s+OUTER\s+JOIN|ENGINE\s*=)\b/.test(upper)) {
      const m = upper.match(/\b(AUTO_INCREMENT|SERIAL|FULL\s+OUTER\s+JOIN|ENGINE\s*=)\b/);
      diags.push({
        line: lineNo,
        severity: 'warning',
        source: 'sql',
        message: `${m?.[1]} differs in SQLite — use INTEGER PRIMARY KEY AUTOINCREMENT.`,
      });
    }

    if (dialect !== 'sqlite' && /^\s*PRAGMA\b/.test(upper)) {
      diags.push({
        line: lineNo,
        severity: 'warning',
        source: 'sql',
        message: `PRAGMA is SQLite-specific (active dialect: ${SQL_DIALECT_META[dialect].label}).`,
      });
    }
  });

  return diags;
}

export function formatSqlCode(source: string, uppercaseKeywords = true): string {
  const majorClauses = [
    'SELECT',
    'FROM',
    'INNER JOIN',
    'LEFT JOIN',
    'RIGHT JOIN',
    'FULL OUTER JOIN',
    'JOIN',
    'WHERE',
    'GROUP BY',
    'HAVING',
    'ORDER BY',
    'LIMIT',
    'OFFSET',
    'RETURNING',
    'VALUES',
    'SET',
  ];

  const keywords = new Set([
    'select', 'from', 'where', 'join', 'inner', 'left', 'right', 'outer', 'full', 'on', 'as',
    'and', 'or', 'not', 'in', 'is', 'null', 'true', 'false', 'group', 'by', 'order', 'asc',
    'desc', 'limit', 'offset', 'having', 'distinct', 'union', 'all', 'with', 'insert', 'into',
    'values', 'update', 'set', 'delete', 'create', 'alter', 'drop', 'table', 'sequence', 'if',
    'exists', 'primary', 'key', 'references', 'default', 'returning', 'case', 'when', 'then',
    'else', 'end', 'count', 'sum', 'avg', 'min', 'max', 'coalesce', 'pragma', 'show', 'tables',
    'databases', 'describe', 'explain', 'analyze', 'engine', 'auto_increment', 'autoincrement',
  ]);

  return (
    source
      .split('\n')
      .map((raw) => {
        const commentIdx = raw.indexOf('--');
        const code = commentIdx >= 0 ? raw.slice(0, commentIdx) : raw;
        const comment = commentIdx >= 0 ? raw.slice(commentIdx) : '';
        let formatted = code.replace(/\b[a-zA-Z_]+\b/g, (w) => {
          if (!keywords.has(w.toLowerCase())) return w;
          return uppercaseKeywords ? w.toUpperCase() : w.toLowerCase();
        });
        const trimmed = formatted.trim();
        if (majorClauses.some((c) => trimmed.toUpperCase().startsWith(`${c} `) || trimmed.toUpperCase() === c)) {
          formatted = trimmed;
        }
        return (formatted.trimEnd() + (comment ? (formatted.trim() ? '  ' : '') + comment : '')).trimEnd();
      })
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trimEnd() + '\n'
  );
}

function renderAsciiTable(columns: string[], rows: Array<Record<string, unknown>>): string {
  if (columns.length === 0) return '(empty result set)';
  const widths = columns.map((col) => {
    const maxVal = rows.reduce((m, r) => Math.max(m, String(r[col] ?? 'NULL').length), col.length);
    return Math.min(34, maxVal);
  });
  const sep = '+' + widths.map((w) => '-'.repeat(w + 2)).join('+') + '+';
  const formatRow = (vals: string[]) =>
    '| ' + vals.map((v, i) => v.slice(0, widths[i]).padEnd(widths[i], ' ')).join(' | ') + ' |';

  const lines = [sep, formatRow(columns), sep];
  for (const r of rows) {
    lines.push(formatRow(columns.map((c) => (r[c] === null || r[c] === undefined ? 'NULL' : String(r[c])))));
  }
  lines.push(sep);
  return lines.join('\n');
}

function stripIdentQuotes(name: string): string {
  return name.trim().replace(/^[`"\[]|[`"\]]$/g, '');
}

function parseValueLiteral(raw: string): string | number | boolean | null {
  const t = raw.trim();
  if (/^null$/i.test(t)) return null;
  if (/^true$/i.test(t)) return true;
  if (/^false$/i.test(t)) return false;
  if ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"'))) {
    return t.slice(1, -1).replace(/''/g, "'");
  }
  const num = Number(t);
  return Number.isNaN(num) ? t : num;
}

function serializeSqlParam(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  if (typeof val === 'number') return String(val);
  return `'${String(val).replace(/'/g, "''")}'`;
}

function bindSqlParameters(sql: string, params?: unknown[] | Record<string, unknown>): string {
  if (!params) return sql;
  if (Array.isArray(params)) {
    let idx = 0;
    // Replace $1, $2 (PostgreSQL) or %s (psycopg2/mariadb/pymysql) or ? (sqlite3/mariadb)
    let out = sql.replace(/\$(\d+)/g, (_, n) => {
      const i = Number(n) - 1;
      return i >= 0 && i < params.length ? serializeSqlParam(params[i]) : `$${n}`;
    });
    out = out.replace(/%s|\?/g, () => {
      if (idx < params.length) {
        return serializeSqlParam(params[idx++]);
      }
      return 'NULL';
    });
    return out;
  }
  // Named parameters: :name or %(name)s
  return sql
    .replace(/%\(([A-Za-z_]\w*)\)s/g, (_, k) => serializeSqlParam(params[k]))
    .replace(/:([A-Za-z_]\w*)/g, (_, k) => (k in params ? serializeSqlParam(params[k]) : `:${k}`));
}

function splitCsvRespectingQuotes(input: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: "'" | '"' | null = null;
  let depth = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      cur += ch;
      if (ch === quote && input[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function matchesWhere(row: Record<string, unknown>, whereClause: string): boolean {
  const orGroups = whereClause.split(/\s+OR\s+/i);
  return orGroups.some((group) => {
    const andParts = group.split(/\s+AND\s+/i);
    return andParts.every((cond) => {
      const trimmed = cond.trim().replace(/^\(|\)$/g, '').trim();
      const nullCheck = trimmed.match(/^([A-Za-z_`"][A-Za-z0-9_."`]*)\s+IS\s+(NOT\s+)?NULL$/i);
      if (nullCheck) {
        const colKey = stripIdentQuotes(nullCheck[1].split('.').pop()!);
        const isNot = Boolean(nullCheck[2]);
        const val = row[colKey];
        return isNot ? val !== null && val !== undefined : val === null || val === undefined;
      }
      const m = trimmed.match(/^([A-Za-z_`"][A-Za-z0-9_."`]*)\s*(=|!=|<>|>=|<=|>|<|LIKE|ILIKE)\s*(.+)$/i);
      if (!m) return true;
      const colKey = stripIdentQuotes(m[1].split('.').pop()!);
      const op = m[2].toUpperCase();
      const target = parseValueLiteral(m[3]);
      const val = row[colKey];
      if (op === '=') return String(val).toLowerCase() === String(target).toLowerCase();
      if (op === '!=' || op === '<>') return String(val).toLowerCase() !== String(target).toLowerCase();
      if (op === '>') return Number(val) > Number(target);
      if (op === '<') return Number(val) < Number(target);
      if (op === '>=') return Number(val) >= Number(target);
      if (op === '<=') return Number(val) <= Number(target);
      if (op === 'LIKE' || op === 'ILIKE') {
        const rx = new RegExp('^' + String(target).replace(/%/g, '.*').replace(/_/g, '.') + '$', 'i');
        return rx.test(String(val ?? ''));
      }
      return true;
    });
  });
}

function executeSingleStatement(
  stmt: string,
  dialect: SqlDialect,
  db: Record<string, SqlTableSchema>,
  options?: { readOnly?: boolean; autoLimit?: number }
): {
  columns: string[];
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  lastRowId: number | null;
  textSummary: string;
} {
  const normalized = stmt.replace(/\s+/g, ' ').trim();
  const upper = normalized.toUpperCase();
  const isMutation = /^(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|TRUNCATE)\b/i.test(normalized);

  if (options?.readOnly && isMutation) {
    throw new Error(`Read-only guard active on this ${SQL_DIALECT_META[dialect].label} connection — write statement blocked.`);
  }

  // SELECT VERSION() / SELECT @@version / SELECT sqlite_version()
  if (/^SELECT\s+(?:VERSION\(\)|@@VERSION|SQLITE_VERSION\(\))(?:\s+AS\s+\w+)?$/i.test(normalized)) {
    const row = { version: SQL_DIALECT_META[dialect].versionBanner };
    return {
      columns: ['version'],
      rows: [row],
      rowCount: 1,
      lastRowId: null,
      textSummary: renderAsciiTable(['version'], [row]),
    };
  }

  // SHOW DATABASES
  if (/^SHOW\s+DATABASES$/i.test(normalized)) {
    const rows = [
      { database: 'mindforge_dev', engine: 'postgresql' },
      { database: 'analytics_db', engine: 'mariadb' },
      { database: 'app_production', engine: 'mysql' },
      { database: 'workspace.db', engine: 'sqlite' },
    ];
    return {
      columns: ['database', 'engine'],
      rows,
      rowCount: rows.length,
      lastRowId: null,
      textSummary: renderAsciiTable(['database', 'engine'], rows),
    };
  }

  // SHOW TABLES / \dt / sqlite_master
  if (/^(SHOW\s+TABLES|\\DT)$/i.test(normalized) || upper.includes('SQLITE_MASTER')) {
    const rows = Object.values(db).map((t) => ({
      table_name: t.name,
      columns: t.columns.length,
      rows: t.rows.length,
    }));
    return {
      columns: ['table_name', 'columns', 'rows'],
      rows,
      rowCount: rows.length,
      lastRowId: null,
      textSummary: renderAsciiTable(['table_name', 'columns', 'rows'], rows),
    };
  }

  // PRAGMA table_info(table) or DESCRIBE table
  const pragmaMatch = normalized.match(
    /^(?:PRAGMA\s+table_info\s*\(\s*['"`]?(\w+)['"`]?\s*\)|(?:DESC|DESCRIBE)\s+[`"]?(\w+)[`"]?)$/i
  );
  if (pragmaMatch) {
    const tName = (pragmaMatch[1] || pragmaMatch[2]).toLowerCase();
    const tbl = db[tName];
    if (!tbl) throw new Error(`Table "${tName}" does not exist.`);
    const rows = tbl.columns.map((c, i) => ({ cid: i, name: c.name, type: c.type }));
    return {
      columns: ['cid', 'name', 'type'],
      rows,
      rowCount: rows.length,
      lastRowId: null,
      textSummary: renderAsciiTable(['cid', 'name', 'type'], rows),
    };
  }

  // EXPLAIN [ANALYZE] ...
  if (/^EXPLAIN\b/i.test(normalized)) {
    const rows = [
      { step: 1, operation: `${SQL_DIALECT_META[dialect].label} Seq/Index Scan`, cost: '0.00..12.40', rows: 5 },
      { step: 2, operation: 'Projection & Sort', cost: '12.40..13.10', rows: 5 },
    ];
    return {
      columns: ['step', 'operation', 'cost', 'rows'],
      rows,
      rowCount: rows.length,
      lastRowId: null,
      textSummary: renderAsciiTable(['step', 'operation', 'cost', 'rows'], rows),
    };
  }

  // DROP TABLE
  const dropMatch = normalized.match(/^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?[`"]?([A-Za-z_]\w*)[`"]?$/i);
  if (dropMatch) {
    const tName = dropMatch[1].toLowerCase();
    delete db[tName];
    return {
      columns: [],
      rows: [],
      rowCount: 0,
      lastRowId: null,
      textSummary: `DROP TABLE ${tName}`,
    };
  }

  // CREATE TABLE (tolerates trailing ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 / WITHOUT ROWID)
  const createMatch = normalized.match(
    /^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"]?([A-Za-z_]\w*)[`"]?\s*\((.+)\)(?:\s*(?:ENGINE\s*=.*|WITHOUT\s+ROWID.*))?$/i
  );
  if (createMatch) {
    const tName = createMatch[1].toLowerCase();
    const cols = splitCsvRespectingQuotes(createMatch[2])
      .filter((c) => c && !/^(PRIMARY|FOREIGN|CONSTRAINT|UNIQUE|CHECK|KEY|INDEX)\b/i.test(c))
      .map((c) => {
        const parts = c.split(/\s+/);
        return { name: stripIdentQuotes(parts[0]), type: (parts[1] || 'TEXT').toUpperCase() };
      });
    db[tName] = { name: tName, columns: cols, rows: [] };
    return {
      columns: [],
      rows: [],
      rowCount: 0,
      lastRowId: null,
      textSummary: `CREATE TABLE ${tName} (${cols.length} columns)`,
    };
  }

  // INSERT INTO ... VALUES (...), (...) [RETURNING ...]
  const insertMatch = normalized.match(
    /^INSERT\s+INTO\s+[`"]?([A-Za-z_]\w*)[`"]?\s*(?:\(([^)]+)\))?\s*VALUES\s+(.+?)(?:\s+RETURNING\s+(.+))?$/i
  );
  if (insertMatch) {
    const tName = insertMatch[1].toLowerCase();
    const tbl = db[tName];
    if (!tbl) throw new Error(`Table "${tName}" does not exist.`);
    const colNames = insertMatch[2]
      ? splitCsvRespectingQuotes(insertMatch[2]).map(stripIdentQuotes)
      : tbl.columns.map((c) => c.name);

    // Extract one or more parenthesized tuples respecting string literals
    const valuesChunk = insertMatch[3].trim();
    const tupleStrings: string[] = [];
    let depth = 0;
    let inQuote: string | null = null;
    let tupleStart = -1;
    for (let i = 0; i < valuesChunk.length; i++) {
      const ch = valuesChunk[i];
      if (inQuote) {
        if (ch === inQuote && valuesChunk[i + 1] === inQuote) {
          i++;
        } else if (ch === inQuote && valuesChunk[i - 1] !== '\\') {
          inQuote = null;
        }
        continue;
      }
      if (ch === "'" || ch === '"') {
        inQuote = ch;
      } else if (ch === '(') {
        if (depth === 0) tupleStart = i + 1;
        depth++;
      } else if (ch === ')') {
        depth--;
        if (depth === 0 && tupleStart !== -1) {
          tupleStrings.push(valuesChunk.slice(tupleStart, i));
          tupleStart = -1;
        }
      }
    }
    if (tupleStrings.length === 0) {
      throw new Error('Malformed INSERT VALUES tuple.');
    }

    const insertedRows: Record<string, string | number | boolean | null>[] = [];
    for (const tuple of tupleStrings) {
      const vals = splitCsvRespectingQuotes(tuple).map(parseValueLiteral);
      const newRow: Record<string, string | number | boolean | null> = {};
      // Auto-populate id if missing and table has id column
      if (tbl.columns.some((c) => c.name === 'id') && !colNames.includes('id')) {
        const maxId = tbl.rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
        newRow.id = maxId + 1;
      }
      colNames.forEach((c, idx) => {
        newRow[c] = vals[idx] ?? null;
      });
      tbl.rows.push(newRow);
      insertedRows.push(newRow);
    }

    const lastInserted = insertedRows[insertedRows.length - 1];
    const lastRowId = typeof lastInserted.id === 'number' ? lastInserted.id : tbl.rows.length;
    if (insertMatch[4]) {
      const cols = Object.keys(insertedRows[0]);
      return {
        columns: cols,
        rows: insertedRows,
        rowCount: insertedRows.length,
        lastRowId,
        textSummary: `${renderAsciiTable(cols, insertedRows)}\n(INSERT ${insertedRows.length} row${insertedRows.length === 1 ? '' : 's'} · RETURNING)`,
      };
    }
    return {
      columns: [],
      rows: [],
      rowCount: insertedRows.length,
      lastRowId,
      textSummary: `INSERT 0 ${insertedRows.length} into ${tName}`,
    };
  }

  // UPDATE table SET col = val [, ...] [WHERE ...]
  const updateMatch = normalized.match(
    /^UPDATE\s+[`"]?([A-Za-z_]\w*)[`"]?\s+SET\s+(.+?)(?:\s+WHERE\s+(.+))?$/i
  );
  if (updateMatch) {
    const tName = updateMatch[1].toLowerCase();
    const tbl = db[tName];
    if (!tbl) throw new Error(`Table "${tName}" does not exist.`);
    const assignments = splitCsvRespectingQuotes(updateMatch[2]).map((a) => {
      const eq = a.indexOf('=');
      return {
        col: stripIdentQuotes(a.slice(0, eq)),
        val: parseValueLiteral(a.slice(eq + 1)),
      };
    });
    const whereClause = updateMatch[3];
    let affected = 0;
    for (const row of tbl.rows) {
      if (!whereClause || matchesWhere(row, whereClause)) {
        for (const { col, val } of assignments) row[col] = val;
        affected++;
      }
    }
    return {
      columns: [],
      rows: [],
      rowCount: affected,
      lastRowId: null,
      textSummary: `UPDATE ${affected} row${affected === 1 ? '' : 's'} in ${tName}`,
    };
  }

  // DELETE FROM table [WHERE ...]
  const deleteMatch = normalized.match(
    /^DELETE\s+FROM\s+[`"]?([A-Za-z_]\w*)[`"]?(?:\s+WHERE\s+(.+))?$/i
  );
  if (deleteMatch) {
    const tName = deleteMatch[1].toLowerCase();
    const tbl = db[tName];
    if (!tbl) throw new Error(`Table "${tName}" does not exist.`);
    const whereClause = deleteMatch[2];
    const before = tbl.rows.length;
    tbl.rows = whereClause ? tbl.rows.filter((r) => !matchesWhere(r, whereClause)) : [];
    const affected = before - tbl.rows.length;
    return {
      columns: [],
      rows: [],
      rowCount: affected,
      lastRowId: null,
      textSummary: `DELETE ${affected} row${affected === 1 ? '' : 's'} from ${tName}`,
    };
  }

  // SELECT
  const selectMatch = normalized.match(
    /^SELECT\s+(.+?)\s+FROM\s+[`"]?([A-Za-z_]\w*)[`"]?(?:\s+(?:AS\s+)?([A-Za-z_]\w*))?(?:\s+(?:INNER|LEFT|RIGHT)?\s*JOIN\s+[`"]?([A-Za-z_]\w*)[`"]?(?:\s+(?:AS\s+)?([A-Za-z_]\w*))?\s+ON\s+([A-Za-z0-9_.`"]+)\s*=\s*([A-Za-z0-9_.`"]+))?(?:\s+WHERE\s+(.+?))?(?:\s+GROUP\s+BY\s+([A-Za-z0-9_.,\s`"]+?))?(?:\s+ORDER\s+BY\s+([A-Za-z0-9_.,\s`"]+?))?(?:\s+LIMIT\s+(\d+))?$/i
  );
  if (selectMatch) {
    const [, selectList, baseTableRaw, , joinTableRaw, , onLeft, onRight, whereClause, groupByRaw, orderByRaw, limitRaw] =
      selectMatch;
    const baseTbl = db[baseTableRaw.toLowerCase()];
    if (!baseTbl) {
      throw new Error(
        `Relation "${baseTableRaw}" does not exist. Available tables: ${Object.keys(db).join(', ')}.`
      );
    }

    let workingRows: Array<Record<string, unknown>> = baseTbl.rows.map((r) => ({ ...r }));

    if (joinTableRaw && onLeft && onRight) {
      const joinTbl = db[joinTableRaw.toLowerCase()];
      if (!joinTbl) throw new Error(`Joined relation "${joinTableRaw}" does not exist.`);
      const leftCol = stripIdentQuotes(onLeft.split('.').pop()!);
      const rightCol = stripIdentQuotes(onRight.split('.').pop()!);
      const joined: Array<Record<string, unknown>> = [];
      for (const br of workingRows) {
        for (const jr of joinTbl.rows) {
          if (br[leftCol] === jr[rightCol] || br[rightCol] === jr[leftCol]) {
            joined.push({ ...jr, ...br });
          }
        }
      }
      workingRows = joined;
    }

    if (whereClause) {
      workingRows = workingRows.filter((r) => matchesWhere(r, whereClause));
    }

    // Aggregate-only SELECT without GROUP BY (e.g., SELECT COUNT(*) FROM users)
    if (!groupByRaw && /\b(COUNT|SUM|AVG|MIN|MAX)\s*\(/i.test(selectList)) {
      const projTokens = splitCsvRespectingQuotes(selectList);
      const outCols: string[] = [];
      const row: Record<string, unknown> = {};
      for (const tok of projTokens) {
        const aliasM = tok.match(/(.+?)\s+AS\s+([A-Za-z_]\w*)$/i);
        const expr = (aliasM ? aliasM[1] : tok).trim();
        const label = aliasM ? aliasM[2] : expr;
        outCols.push(label);
        if (/^COUNT\(/i.test(expr)) row[label] = workingRows.length;
        else if (/^SUM\(([^)]+)\)/i.test(expr)) {
          const c = stripIdentQuotes(expr.match(/^SUM\(([^)]+)\)/i)![1].trim().split('.').pop()!);
          row[label] = workingRows.reduce((acc, it) => acc + Number(it[c] ?? 0), 0);
        } else if (/^AVG\(([^)]+)\)/i.test(expr)) {
          const c = stripIdentQuotes(expr.match(/^AVG\(([^)]+)\)/i)![1].trim().split('.').pop()!);
          const avg = workingRows.reduce((acc, it) => acc + Number(it[c] ?? 0), 0) / Math.max(1, workingRows.length);
          row[label] = Math.round(avg * 100) / 100;
        } else if (/^MAX\(([^)]+)\)/i.test(expr)) {
          const c = stripIdentQuotes(expr.match(/^MAX\(([^)]+)\)/i)![1].trim().split('.').pop()!);
          row[label] = workingRows.reduce((m, it) => Math.max(m, Number(it[c] ?? 0)), -Infinity);
        } else if (/^MIN\(([^)]+)\)/i.test(expr)) {
          const c = stripIdentQuotes(expr.match(/^MIN\(([^)]+)\)/i)![1].trim().split('.').pop()!);
          row[label] = workingRows.reduce((m, it) => Math.min(m, Number(it[c] ?? 0)), Infinity);
        }
      }
      return {
        columns: outCols,
        rows: [row],
        rowCount: 1,
        lastRowId: null,
        textSummary: `${renderAsciiTable(outCols, [row])}\n(1 row)`,
      };
    }

    // GROUP BY + COUNT/AVG/SUM
    if (groupByRaw) {
      const groupCol = stripIdentQuotes(groupByRaw.trim().split('.').pop()!);
      const buckets = new Map<string, Array<Record<string, unknown>>>();
      for (const r of workingRows) {
        const k = String(r[groupCol] ?? 'NULL');
        const arr = buckets.get(k) ?? [];
        arr.push(r);
        buckets.set(k, arr);
      }
      const projTokens = splitCsvRespectingQuotes(selectList);
      const outCols: string[] = [];
      const aggRows: Array<Record<string, unknown>> = [];

      for (const [k, items] of buckets.entries()) {
        const row: Record<string, unknown> = {};
        for (const tok of projTokens) {
          const aliasM = tok.match(/(.+?)\s+AS\s+([A-Za-z_]\w*)$/i);
          const expr = (aliasM ? aliasM[1] : tok).trim();
          const label = aliasM ? aliasM[2] : expr;
          if (!outCols.includes(label)) outCols.push(label);

          if (/^COUNT\(/i.test(expr)) row[label] = items.length;
          else if (/^SUM\(([^)]+)\)/i.test(expr)) {
            const c = stripIdentQuotes(expr.match(/^SUM\(([^)]+)\)/i)![1].trim().split('.').pop()!);
            row[label] = items.reduce((acc, it) => acc + Number(it[c] ?? 0), 0);
          } else if (/^AVG\(([^)]+)\)/i.test(expr)) {
            const c = stripIdentQuotes(expr.match(/^AVG\(([^)]+)\)/i)![1].trim().split('.').pop()!);
            const avg = items.reduce((acc, it) => acc + Number(it[c] ?? 0), 0) / Math.max(1, items.length);
            row[label] = Math.round(avg * 100) / 100;
          } else {
            row[label] = k;
          }
        }
        aggRows.push(row);
      }

      if (orderByRaw) {
        const [ordColRaw, dir] = orderByRaw.trim().split(/\s+/);
        const ordCol = stripIdentQuotes(ordColRaw.split('.').pop()!);
        const desc = dir?.toUpperCase() === 'DESC';
        aggRows.sort((a, b) => {
          const av = a[ordCol];
          const bv = b[ordCol];
          const cmp =
            typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
          return desc ? -cmp : cmp;
        });
      }

      const effectiveLimit = limitRaw ? Number(limitRaw) : options?.autoLimit;
      const finalRows = effectiveLimit ? aggRows.slice(0, effectiveLimit) : aggRows;
      return {
        columns: outCols,
        rows: finalRows,
        rowCount: finalRows.length,
        lastRowId: null,
        textSummary: `${renderAsciiTable(outCols, finalRows)}\n(${finalRows.length} row${finalRows.length === 1 ? '' : 's'})`,
      };
    }

    if (orderByRaw) {
      const [ordColRaw, dir] = orderByRaw.trim().split(/\s+/);
      const ordCol = stripIdentQuotes(ordColRaw.split('.').pop()!);
      const desc = dir?.toUpperCase() === 'DESC';
      workingRows.sort((a, b) => {
        const av = a[ordCol];
        const bv = b[ordCol];
        const cmp =
          typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
        return desc ? -cmp : cmp;
      });
    }

    const effectiveLimit = limitRaw ? Number(limitRaw) : options?.autoLimit;
    if (effectiveLimit) {
      workingRows = workingRows.slice(0, effectiveLimit);
    }

    let outCols: string[];
    let projected: Array<Record<string, unknown>>;
    if (selectList.trim() === '*') {
      outCols = workingRows[0] ? Object.keys(workingRows[0]) : baseTbl.columns.map((c) => c.name);
      projected = workingRows;
    } else {
      const parts = splitCsvRespectingQuotes(selectList);
      outCols = parts.map((p) => {
        const am = p.match(/\s+AS\s+([A-Za-z_]\w*)$/i);
        return am ? am[1] : stripIdentQuotes(p.split('.').pop()!);
      });
      projected = workingRows.map((r) => {
        const row: Record<string, unknown> = {};
        parts.forEach((p, idx) => {
          const base = p.replace(/\s+AS\s+[A-Za-z_]\w*$/i, '').trim();
          const key = stripIdentQuotes(base.split('.').pop()!);
          row[outCols[idx]] = r[key] ?? null;
        });
        return row;
      });
    }

    return {
      columns: outCols,
      rows: projected,
      rowCount: projected.length,
      lastRowId: null,
      textSummary: `${renderAsciiTable(outCols, projected)}\n(${projected.length} row${projected.length === 1 ? '' : 's'})`,
    };
  }

  return {
    columns: [],
    rows: [],
    rowCount: 0,
    lastRowId: null,
    textSummary: `[${SQL_DIALECT_META[dialect].label}] Executed OK: ${normalized.slice(0, 72)}${normalized.length > 72 ? '...' : ''}`,
  };
}

/**
 * Executes a single parameterized SQL statement (used by Python sqlite3 / psycopg2 / mariadb / pymysql drivers).
 */
export function executeParameterizedSql(
  sql: string,
  params?: unknown[] | Record<string, unknown>,
  dialect: SqlDialect = 'postgresql',
  connId = 'default',
  options?: { readOnly?: boolean; autoLimit?: number }
): ParameterizedSqlResult {
  try {
    const db = getDbForConnection(connId);
    const bound = bindSqlParameters(sql, params)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('\n')
      .map((l) => l.replace(/--.*$/, ''))
      .join('\n')
      .trim()
      .replace(/;+$/, '');
    if (!bound) {
      return { ok: true, columns: [], rows: [], rowTuples: [], rowCount: 0, lastRowId: null };
    }
    const res = executeSingleStatement(bound, dialect, db, options);
    const rowTuples = res.rows.map((r) => res.columns.map((c) => r[c] ?? null));
    return {
      ok: true,
      columns: res.columns,
      rows: res.rows,
      rowTuples,
      rowCount: res.rowCount,
      lastRowId: res.lastRowId,
    };
  } catch (err) {
    return {
      ok: false,
      columns: [],
      rows: [],
      rowTuples: [],
      rowCount: 0,
      lastRowId: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function runSqlScript(
  source: string,
  dialect: SqlDialect,
  filePath: string,
  options?: { connId?: string; connectionName?: string; readOnly?: boolean; autoLimit?: number }
): SqlExecutionResult {
  const start = performance.now();
  const db = getDbForConnection(options?.connId ?? 'default');
  const cleanSource = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((l) => l.replace(/--.*$/, ''))
    .join('\n');

  const statements = cleanSource
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  if (statements.length === 0) {
    return {
      ok: true,
      dialect,
      elapsedMs: 1,
      rowCount: 0,
      output: `[${SQL_DIALECT_META[dialect].label}] No executable SQL statements in ${filePath}.`,
      resultSets: [],
    };
  }

  const blocks: string[] = [];
  const resultSets: SqlResultSet[] = [];
  let totalRows = 0;

  try {
    statements.forEach((stmt, idx) => {
      const res = executeSingleStatement(stmt, dialect, db, {
        readOnly: options?.readOnly,
        autoLimit: options?.autoLimit,
      });
      totalRows += res.rowCount;
      blocks.push(res.textSummary);
      if (res.columns.length > 0) {
        const firstLine = stmt.trim().split('\n')[0].replace(/\s+/g, ' ');
        const title =
          firstLine.length > 34 ? `Query ${idx + 1}: ${firstLine.slice(0, 34)}…` : `Query ${idx + 1}: ${firstLine}`;
        resultSets.push({
          title,
          statement: stmt.trim(),
          columns: res.columns,
          rows: res.rows,
          rowCount: res.rows.length,
        });
      }
    });

    const elapsedMs = Math.max(1, Math.round(performance.now() - start));
    const connBadge = options?.connectionName ? ` · ${options.connectionName}` : '';
    const header = `[${SQL_DIALECT_META[dialect].label}${connBadge}] ${statements.length} statement${statements.length === 1 ? '' : 's'} · ${elapsedMs}ms`;
    return {
      ok: true,
      dialect,
      elapsedMs,
      rowCount: totalRows,
      output: `${header}\n${blocks.join('\n\n')}`,
      resultSets,
    };
  } catch (err) {
    const elapsedMs = Math.max(1, Math.round(performance.now() - start));
    return {
      ok: false,
      dialect,
      elapsedMs,
      rowCount: 0,
      output: `SQL Error (${SQL_DIALECT_META[dialect].label}): ${err instanceof Error ? err.message : String(err)}`,
      resultSets: [],
    };
  }
}

export function getSqlCompletions(dialect: SqlDialect, connId = 'default'): CompletionItem[] {
  const core: CompletionItem[] = [
    { id: 'sql_select', label: 'SELECT', insertText: 'SELECT ', kind: 'keyword', detail: 'SQL clause' },
    { id: 'sql_from', label: 'FROM', insertText: 'FROM ', kind: 'keyword', detail: 'SQL clause' },
    { id: 'sql_where', label: 'WHERE', insertText: 'WHERE ', kind: 'keyword', detail: 'Filter predicate' },
    { id: 'sql_join', label: 'INNER JOIN', insertText: 'INNER JOIN ', kind: 'keyword', detail: 'Join tables' },
    { id: 'sql_ljoin', label: 'LEFT JOIN', insertText: 'LEFT JOIN ', kind: 'keyword', detail: 'Outer left join' },
    { id: 'sql_group', label: 'GROUP BY', insertText: 'GROUP BY ', kind: 'keyword', detail: 'Group rows' },
    { id: 'sql_order', label: 'ORDER BY', insertText: 'ORDER BY ', kind: 'keyword', detail: 'Sort result set' },
    { id: 'sql_limit', label: 'LIMIT', insertText: 'LIMIT ', kind: 'keyword', detail: 'Row limit' },
    { id: 'sql_with', label: 'WITH cte AS', insertText: 'WITH cte AS (\n    SELECT *\n    FROM users\n)\nSELECT * FROM cte;', kind: 'snippet', detail: 'Common Table Expression' },
    { id: 'sql_create', label: 'CREATE TABLE', insertText: 'CREATE TABLE IF NOT EXISTS ', kind: 'keyword', detail: 'DDL statement' },
    { id: 'sql_insert', label: 'INSERT INTO', insertText: 'INSERT INTO ', kind: 'keyword', detail: 'Insert rows' },
    { id: 'sql_update', label: 'UPDATE ... SET', insertText: 'UPDATE users SET ', kind: 'keyword', detail: 'Update rows' },
    { id: 'sql_delete', label: 'DELETE FROM', insertText: 'DELETE FROM ', kind: 'keyword', detail: 'Delete rows' },
    { id: 'sql_count', label: 'COUNT(*)', insertText: 'COUNT(*)', kind: 'function', detail: 'Aggregate count' },
    { id: 'sql_avg', label: 'AVG()', insertText: 'AVG()', cursorBack: 1, kind: 'function', detail: 'Aggregate average' },
    { id: 'sql_sum', label: 'SUM()', insertText: 'SUM()', cursorBack: 1, kind: 'function', detail: 'Aggregate sum' },
    { id: 'sql_coalesce', label: 'COALESCE()', insertText: 'COALESCE(, 0)', cursorBack: 4, kind: 'function', detail: 'First non-null value' },
  ];

  const dialectItems: CompletionItem[] =
    dialect === 'postgresql'
      ? [
          { id: 'pg_serial', label: 'SERIAL PRIMARY KEY', insertText: 'SERIAL PRIMARY KEY', kind: 'type', detail: 'PostgreSQL sequence PK' },
          { id: 'pg_jsonb', label: 'JSONB', insertText: 'JSONB', kind: 'type', detail: 'PostgreSQL binary JSON' },
          { id: 'pg_returning', label: 'RETURNING *', insertText: 'RETURNING *', kind: 'keyword', detail: 'PostgreSQL returning clause' },
          { id: 'pg_ilike', label: 'ILIKE', insertText: 'ILIKE ', kind: 'keyword', detail: 'PostgreSQL case-insensitive match' },
          { id: 'pg_explain', label: 'EXPLAIN ANALYZE', insertText: 'EXPLAIN ANALYZE ', kind: 'keyword', detail: 'PostgreSQL query plan' },
          { id: 'pg_conflict', label: 'ON CONFLICT DO NOTHING', insertText: 'ON CONFLICT DO NOTHING', kind: 'keyword', detail: 'PostgreSQL upsert guard' },
        ]
      : dialect === 'mariadb'
      ? [
          { id: 'md_ai', label: 'INT AUTO_INCREMENT PRIMARY KEY', insertText: 'INT AUTO_INCREMENT PRIMARY KEY', kind: 'type', detail: 'MariaDB auto increment PK' },
          { id: 'md_returning', label: 'RETURNING *', insertText: 'RETURNING *', kind: 'keyword', detail: 'MariaDB 10.5+ returning clause' },
          { id: 'md_seq', label: 'CREATE SEQUENCE', insertText: 'CREATE SEQUENCE seq_id START WITH 1 INCREMENT BY 1;', kind: 'snippet', detail: 'MariaDB sequence object' },
          { id: 'md_jsontable', label: 'JSON_TABLE()', insertText: 'JSON_TABLE()', cursorBack: 1, kind: 'function', detail: 'MariaDB relational JSON extraction' },
          { id: 'md_innodb', label: 'ENGINE=InnoDB', insertText: 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci', kind: 'snippet', detail: 'MariaDB InnoDB storage engine' },
          { id: 'md_show', label: 'SHOW TABLES;', insertText: 'SHOW TABLES;', kind: 'keyword', detail: 'MariaDB list tables' },
          { id: 'md_desc', label: 'DESCRIBE', insertText: 'DESCRIBE ', kind: 'keyword', detail: 'MariaDB inspect columns' },
        ]
      : dialect === 'mysql'
      ? [
          { id: 'my_ai', label: 'AUTO_INCREMENT', insertText: 'AUTO_INCREMENT', kind: 'keyword', detail: 'MySQL auto increment' },
          { id: 'my_show', label: 'SHOW TABLES;', insertText: 'SHOW TABLES;', kind: 'keyword', detail: 'MySQL list tables' },
          { id: 'my_desc', label: 'DESCRIBE', insertText: 'DESCRIBE ', kind: 'keyword', detail: 'MySQL table columns' },
          { id: 'my_innodb', label: 'ENGINE=InnoDB', insertText: 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4', kind: 'snippet', detail: 'MySQL table options' },
          { id: 'my_json', label: 'JSON_EXTRACT()', insertText: 'JSON_EXTRACT(, "$.key")', cursorBack: 10, kind: 'function', detail: 'MySQL JSON path query' },
        ]
      : [
          { id: 'sq_pragma', label: 'PRAGMA table_info()', insertText: 'PRAGMA table_info(users);', kind: 'keyword', detail: 'SQLite inspect table' },
          { id: 'sq_pk', label: 'INTEGER PRIMARY KEY AUTOINCREMENT', insertText: 'INTEGER PRIMARY KEY AUTOINCREMENT', kind: 'type', detail: 'SQLite rowid PK' },
          { id: 'sq_master', label: 'sqlite_master', insertText: 'sqlite_master', kind: 'module', detail: 'SQLite schema catalog' },
          { id: 'sq_rowid', label: 'WITHOUT ROWID', insertText: 'WITHOUT ROWID', kind: 'keyword', detail: 'SQLite clustered index table' },
        ];

  const db = getDbForConnection(connId);
  const schemaItems: CompletionItem[] = [];
  for (const tbl of Object.values(db)) {
    schemaItems.push({
      id: `tbl_${tbl.name}`,
      label: tbl.name,
      insertText: tbl.name,
      kind: 'module',
      detail: `Table (${tbl.rows.length} rows)`,
      documentation: `Columns: ${tbl.columns.map((c) => `${c.name} ${c.type}`).join(', ')}`,
    });
    for (const col of tbl.columns) {
      schemaItems.push({
        id: `col_${tbl.name}_${col.name}`,
        label: col.name,
        insertText: col.name,
        kind: 'property',
        detail: `${tbl.name}.${col.name} (${col.type})`,
      });
    }
  }

  return [...schemaItems, ...dialectItems, ...core];
}
