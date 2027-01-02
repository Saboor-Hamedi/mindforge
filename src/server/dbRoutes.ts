/**
 * @file src/server/dbRoutes.ts
 * @description Express router for real database connection tests and SQL query execution
 * across PostgreSQL, MariaDB/MySQL, and SQLite (`/api/db/test`, `/api/db/query`).
 * @calledBy server.ts
 */
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface DbConnPayload {
  id?: string;
  name?: string;
  dialect: 'postgresql' | 'mariadb' | 'mysql' | 'sqlite';
  host?: string;
  port?: number;
  database?: string;
  username?: string;
  password?: string;
  sslMode?: 'disable' | 'prefer' | 'require' | 'verify-full';
  filePath?: string;
  timeoutMs?: number;
  readOnly?: boolean;
}

/** Builds driver SSL options, enforcing certificate verification for both `require` and `verify-full`. */
export function buildSslConfig(
  sslMode: DbConnPayload['sslMode'],
  dialect: 'mysql' | 'mariadb'
): { rejectUnauthorized: boolean } | undefined;
export function buildSslConfig(
  sslMode?: DbConnPayload['sslMode'],
  dialect?: DbConnPayload['dialect']
): false | { rejectUnauthorized: boolean } | undefined;
export function buildSslConfig(
  sslMode?: DbConnPayload['sslMode'],
  dialect?: DbConnPayload['dialect']
): false | { rejectUnauthorized: boolean } | undefined {
  if (sslMode === 'disable') return dialect === 'postgresql' ? false : undefined;
  if (sslMode === 'require' || sslMode === 'verify-full') {
    return { rejectUnauthorized: true };
  }
  return undefined;
}

export function formatAsciiTable(columns: string[], rows: Array<Record<string, unknown>>): string {
  if (columns.length === 0) return '(0 rows)';
  const widths = columns.map((col) =>
    Math.min(
      40,
      Math.max(col.length, ...rows.slice(0, 50).map((r) => String(r[col] ?? 'NULL').length))
    )
  );
  const sep = '+' + widths.map((w) => '-'.repeat(w + 2)).join('+') + '+';
  const fmtRow = (vals: string[]) =>
    '|' +
    vals
      .map((v, i) => {
        const s = v.length > widths[i] ? v.slice(0, widths[i] - 1) + '…' : v;
        return ` ${s.padEnd(widths[i])} `;
      })
      .join('|') +
    '|';
  const lines = [sep, fmtRow(columns), sep];
  for (const r of rows.slice(0, 50)) {
    lines.push(fmtRow(columns.map((c) => (r[c] === null || r[c] === undefined ? 'NULL' : String(r[c])))));
  }
  lines.push(sep);
  if (rows.length > 50) lines.push(`... (${rows.length - 50} more rows shown in SQL Results grid)`);
  return lines.join('\n');
}

export function createDbRouter(baseDir: string): express.Router {
  const router = express.Router();

  router.post('/api/db/test', async (req, res) => {
    const conn = (req.body?.connection ?? req.body) as DbConnPayload | undefined;
    if (!conn || !conn.dialect) {
      res.status(400).json({ ok: false, message: 'Database connection configuration is required.' });
      return;
    }

    const started = Date.now();
    const timeoutMs = Math.max(1500, Math.min(30000, Number(conn.timeoutMs) || 8000));

    try {
      if (conn.dialect === 'postgresql') {
        const { Client } = await import('pg');
        const ssl = buildSslConfig(conn.sslMode, conn.dialect);
        const client = new Client({
          host: conn.host || '127.0.0.1',
          port: Number(conn.port) || 5432,
          database: conn.database || 'postgres',
          user: conn.username || 'postgres',
          password: conn.password || undefined,
          ssl,
          connectionTimeoutMillis: timeoutMs,
        });
        await client.connect();
        try {
          const verRes = await client.query<{ version: string }>('SELECT version()');
          const tblRes = await client.query<{ table_name: string }>(
            `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name LIMIT 200`
          );
          const pkRes = await client
            .query<{ table_name: string; column_name: string }>(
              `SELECT kcu.table_name, kcu.column_name
               FROM information_schema.table_constraints tc
               JOIN information_schema.key_column_usage kcu
                 ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
               WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = 'public'`
            )
            .catch(() => ({ rows: [] as Array<{ table_name: string; column_name: string }> }));
          const fkRes = await client
            .query<{
              from_table: string;
              from_column: string;
              to_table: string;
              to_column: string;
              constraint_name: string;
            }>(
              `SELECT kcu.table_name AS from_table,
                      kcu.column_name AS from_column,
                      ccu.table_name AS to_table,
                      ccu.column_name AS to_column,
                      tc.constraint_name
               FROM information_schema.table_constraints tc
               JOIN information_schema.key_column_usage kcu
                 ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
               JOIN information_schema.constraint_column_usage ccu
                 ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
               WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'`
            )
            .catch(() => ({
              rows: [] as Array<{
                from_table: string;
                from_column: string;
                to_table: string;
                to_column: string;
                constraint_name: string;
              }>,
            }));
          const pkSet = new Set(pkRes.rows.map((r) => `${r.table_name}.${r.column_name}`.toLowerCase()));
          const fkMap = new Map<
            string,
            Array<{ fromTable: string; fromColumn: string; toTable: string; toColumn: string; constraintName?: string }>
          >();
          const fkColSet = new Set<string>();
          for (const fk of fkRes.rows) {
            fkColSet.add(`${fk.from_table}.${fk.from_column}`.toLowerCase());
            const list = fkMap.get(fk.from_table) ?? [];
            list.push({
              fromTable: fk.from_table,
              fromColumn: fk.from_column,
              toTable: fk.to_table,
              toColumn: fk.to_column,
              constraintName: fk.constraint_name,
            });
            fkMap.set(fk.from_table, list);
          }
          const tables: Array<{
            name: string;
            columns: Array<{ name: string; type: string; isPrimaryKey?: boolean; isForeignKey?: boolean }>;
            foreignKeys: Array<{
              fromTable: string;
              fromColumn: string;
              toTable: string;
              toColumn: string;
              constraintName?: string;
            }>;
          }> = [];
          for (const row of tblRes.rows.slice(0, 40)) {
            const colRes = await client.query<{ column_name: string; data_type: string }>(
              `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
              [row.table_name]
            );
            tables.push({
              name: row.table_name,
              columns: colRes.rows.map((c) => ({
                name: c.column_name,
                type: c.data_type.toUpperCase(),
                isPrimaryKey: pkSet.has(`${row.table_name}.${c.column_name}`.toLowerCase()),
                isForeignKey: fkColSet.has(`${row.table_name}.${c.column_name}`.toLowerCase()),
              })),
              foreignKeys: fkMap.get(row.table_name) ?? [],
            });
          }
          const latencyMs = Date.now() - started;
          const banner = (verRes.rows[0]?.version ?? 'PostgreSQL').split(',')[0];
          res.json({
            ok: true,
            latencyMs,
            banner,
            tables,
            tableCount: tblRes.rows.length,
            message: `Connected to ${banner} (${conn.host}:${conn.port}/${conn.database}) · ${tblRes.rows.length} tables · ${latencyMs}ms`,
          });
        } finally {
          await client.end().catch(() => {});
        }
        return;
      }

      if (conn.dialect === 'mysql' || conn.dialect === 'mariadb') {
        const mysql = await import('mysql2/promise');
        const connection = await mysql.createConnection({
          host: conn.host || '127.0.0.1',
          port: Number(conn.port) || 3306,
          database: conn.database || undefined,
          user: conn.username || 'root',
          password: conn.password || undefined,
          connectTimeout: timeoutMs,
          ssl: buildSslConfig(conn.sslMode, conn.dialect),
        });
        try {
          const [verRows] = await connection.query('SELECT VERSION() AS version');
          const verArr = Array.isArray(verRows) ? (verRows as Array<{ version?: string }>) : [];
          const rawVer = verArr[0]?.version ?? (conn.dialect === 'mariadb' ? 'MariaDB' : 'MySQL');
          const banner = rawVer.toLowerCase().includes('mariadb') ? `MariaDB ${rawVer}` : `MySQL ${rawVer}`;
          const [tblRows] = await connection.query('SHOW TABLES');
          const tblArr = Array.isArray(tblRows) ? (tblRows as Array<Record<string, string>>) : [];
          const tableNames = tblArr.map((r) => Object.values(r)[0]).filter(Boolean);
          const fkMap = new Map<
            string,
            Array<{ fromTable: string; fromColumn: string; toTable: string; toColumn: string; constraintName?: string }>
          >();
          const fkColSet = new Set<string>();
          if (conn.database) {
            try {
              const [fkRows] = await connection.query(
                `SELECT TABLE_NAME AS from_table, COLUMN_NAME AS from_column, REFERENCED_TABLE_NAME AS to_table, REFERENCED_COLUMN_NAME AS to_column, CONSTRAINT_NAME AS constraint_name
                 FROM information_schema.KEY_COLUMN_USAGE
                 WHERE TABLE_SCHEMA = ? AND REFERENCED_TABLE_NAME IS NOT NULL`,
                [conn.database]
              );
              const fkArr = Array.isArray(fkRows)
                ? (fkRows as Array<{
                    from_table: string;
                    from_column: string;
                    to_table: string;
                    to_column: string;
                    constraint_name: string;
                  }>)
                : [];
              for (const fk of fkArr) {
                fkColSet.add(`${fk.from_table}.${fk.from_column}`.toLowerCase());
                const list = fkMap.get(fk.from_table) ?? [];
                list.push({
                  fromTable: fk.from_table,
                  fromColumn: fk.from_column,
                  toTable: fk.to_table,
                  toColumn: fk.to_column,
                  constraintName: fk.constraint_name,
                });
                fkMap.set(fk.from_table, list);
              }
            } catch {
              // ignore if information_schema restricted
            }
          }
          const tables: Array<{
            name: string;
            columns: Array<{ name: string; type: string; isPrimaryKey?: boolean; isForeignKey?: boolean }>;
            foreignKeys: Array<{
              fromTable: string;
              fromColumn: string;
              toTable: string;
              toColumn: string;
              constraintName?: string;
            }>;
          }> = [];
          for (const tName of tableNames.slice(0, 40)) {
            const [colRows] = await connection.query(`DESCRIBE \`${tName.replace(/`/g, '``')}\``);
            const colArr = Array.isArray(colRows)
              ? (colRows as Array<{ Field: string; Type: string; Key?: string }>)
              : [];
            tables.push({
              name: tName,
              columns: colArr.map((c) => ({
                name: c.Field,
                type: String(c.Type).toUpperCase(),
                isPrimaryKey: c.Key === 'PRI',
                isForeignKey: fkColSet.has(`${tName}.${c.Field}`.toLowerCase()),
              })),
              foreignKeys: fkMap.get(tName) ?? [],
            });
          }
          const latencyMs = Date.now() - started;
          res.json({
            ok: true,
            latencyMs,
            banner,
            tables,
            tableCount: tableNames.length,
            message: `Connected to ${banner} (${conn.host}:${conn.port}/${conn.database}) · ${tableNames.length} tables · ${latencyMs}ms`,
          });
        } finally {
          await connection.end().catch(() => {});
        }
        return;
      }

      if (conn.dialect === 'sqlite') {
        const { DatabaseSync } = await import('node:sqlite');
        const rawPath = (conn.filePath || conn.database || ':memory:').trim();
        const resolvedPath =
          rawPath === ':memory:'
            ? ':memory:'
            : path.isAbsolute(rawPath)
              ? rawPath
              : path.resolve(baseDir, rawPath);
        if (resolvedPath !== ':memory:') {
          await fs.mkdir(path.dirname(resolvedPath), { recursive: true });
        }
        const db = new DatabaseSync(resolvedPath);
        try {
          const verRow = db.prepare('SELECT sqlite_version() AS version').get() as { version?: string } | undefined;
          const tblRows = db
            .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
            .all() as Array<{ name: string }>;
          const tables = tblRows.slice(0, 40).map((t) => {
            const safeName = t.name.replace(/"/g, '""');
            const cols = db.prepare(`PRAGMA table_info("${safeName}")`).all() as Array<{
              name: string;
              type: string;
              pk?: number;
            }>;
            const fks = db.prepare(`PRAGMA foreign_key_list("${safeName}")`).all() as Array<{
              table: string;
              from: string;
              to: string;
            }>;
            const fkColSet = new Set(fks.map((fk) => fk.from.toLowerCase()));
            return {
              name: t.name,
              columns: cols.map((c) => ({
                name: c.name,
                type: (c.type || 'ANY').toUpperCase(),
                isPrimaryKey: Number(c.pk) > 0,
                isForeignKey: fkColSet.has(c.name.toLowerCase()),
              })),
              foreignKeys: fks.map((fk) => ({
                fromTable: t.name,
                fromColumn: fk.from,
                toTable: fk.table,
                toColumn: fk.to,
              })),
            };
          });
          const latencyMs = Date.now() - started;
          const banner = `SQLite ${verRow?.version ?? '3'}`;
          res.json({
            ok: true,
            latencyMs,
            banner,
            tables,
            tableCount: tblRows.length,
            message: `Connected to ${banner} (${resolvedPath}) · ${tblRows.length} tables · ${latencyMs}ms`,
          });
        } finally {
          db.close();
        }
        return;
      }

      res.status(400).json({ ok: false, message: `Unsupported dialect: ${conn.dialect}` });
    } catch (err) {
      const latencyMs = Date.now() - started;
      const message = err instanceof Error ? err.message : String(err);
      res.json({
        ok: false,
        latencyMs,
        banner: null,
        tables: [],
        tableCount: 0,
        message: `Connection failed (${conn.dialect}): ${message}`,
      });
    }
  });

  router.post('/api/db/query', async (req, res) => {
    const conn = req.body?.connection as DbConnPayload | undefined;
    const rawSql = typeof req.body?.sql === 'string' ? req.body.sql.trim() : '';
    const autoLimit = typeof req.body?.autoLimit === 'number' ? req.body.autoLimit : 250;

    if (!conn || !conn.dialect || !rawSql) {
      res.status(400).json({
        ok: false,
        output: 'Database connection and SQL query are required.',
        resultSets: [],
        rowCount: 0,
        elapsedMs: 0,
        dialect: conn?.dialect ?? 'postgresql',
      });
      return;
    }

    if (conn.readOnly && /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|REPLACE|GRANT|REVOKE)\b/i.test(rawSql)) {
      res.json({
        ok: false,
        dialect: conn.dialect,
        elapsedMs: 0,
        output: 'Blocked: this connection is marked Read-Only.',
        rowCount: 0,
        resultSets: [],
      });
      return;
    }

    const started = Date.now();
    const timeoutMs = Math.max(1500, Math.min(30000, Number(conn.timeoutMs) || 8000));
    const statements = rawSql
      .split(/;\s*(?=\n|$)/)
      .map((s: string) => s.trim())
      .filter(Boolean);

    try {
      const resultSets: Array<{
        title: string;
        statement: string;
        columns: string[];
        rows: Array<Record<string, unknown>>;
        rowCount: number;
      }> = [];
      const outputChunks: string[] = [];

      if (conn.dialect === 'postgresql') {
        const { Client } = await import('pg');
        const ssl = buildSslConfig(conn.sslMode, conn.dialect);
        const client = new Client({
          host: conn.host || '127.0.0.1',
          port: Number(conn.port) || 5432,
          database: conn.database || 'postgres',
          user: conn.username || 'postgres',
          password: conn.password || undefined,
          ssl,
          connectionTimeoutMillis: timeoutMs,
        });
        await client.connect();
        try {
          for (let i = 0; i < statements.length; i++) {
            const stmt = statements[i];
            const r = await client.query(stmt);
            const rows = (r.rows ?? []).slice(0, autoLimit) as Array<Record<string, unknown>>;
            const columns = r.fields?.map((f: { name: string }) => f.name) ?? (rows[0] ? Object.keys(rows[0]) : []);
            if (columns.length > 0) {
              resultSets.push({
                title: `Query ${i + 1}`,
                statement: stmt,
                columns,
                rows,
                rowCount: r.rowCount ?? rows.length,
              });
              outputChunks.push(formatAsciiTable(columns, rows));
            } else {
              outputChunks.push(`${r.command || 'OK'} (${r.rowCount ?? 0} rows affected)`);
            }
          }
        } finally {
          await client.end().catch(() => {});
        }
      } else if (conn.dialect === 'mysql' || conn.dialect === 'mariadb') {
        const mysql = await import('mysql2/promise');
        const connection = await mysql.createConnection({
          host: conn.host || '127.0.0.1',
          port: Number(conn.port) || 3306,
          database: conn.database || undefined,
          user: conn.username || 'root',
          password: conn.password || undefined,
          connectTimeout: timeoutMs,
          ssl: buildSslConfig(conn.sslMode, conn.dialect),
        });
        try {
          for (let i = 0; i < statements.length; i++) {
            const stmt = statements[i];
            const [rawRows, fields] = await connection.query(stmt);
            if (Array.isArray(rawRows)) {
              const rows = (rawRows as Array<Record<string, unknown>>).slice(0, autoLimit);
              const columns = Array.isArray(fields)
                ? fields.map((f: { name?: string }) => f.name ?? '')
                : rows[0]
                  ? Object.keys(rows[0])
                  : [];
              resultSets.push({
                title: `Query ${i + 1}`,
                statement: stmt,
                columns,
                rows,
                rowCount: rawRows.length,
              });
              outputChunks.push(formatAsciiTable(columns, rows));
            } else {
              const info = rawRows as { affectedRows?: number };
              outputChunks.push(`OK (${info.affectedRows ?? 0} rows affected)`);
            }
          }
        } finally {
          await connection.end().catch(() => {});
        }
      } else if (conn.dialect === 'sqlite') {
        const { DatabaseSync } = await import('node:sqlite');
        const rawPath = (conn.filePath || conn.database || ':memory:').trim();
        const resolvedPath =
          rawPath === ':memory:'
            ? ':memory:'
            : path.isAbsolute(rawPath)
              ? rawPath
              : path.resolve(baseDir, rawPath);
        if (resolvedPath !== ':memory:') {
          await fs.mkdir(path.dirname(resolvedPath), { recursive: true });
        }
        const db = new DatabaseSync(resolvedPath);
        try {
          for (let i = 0; i < statements.length; i++) {
            const stmt = statements[i];
            const prepared = db.prepare(stmt);
            const isRead = /^\s*(SELECT|PRAGMA|WITH|EXPLAIN)\b/i.test(stmt);
            if (isRead) {
              const allRows = prepared.all() as Array<Record<string, unknown>>;
              const rows = allRows.slice(0, autoLimit);
              const columns = rows[0] ? Object.keys(rows[0]) : [];
              resultSets.push({
                title: `Query ${i + 1}`,
                statement: stmt,
                columns,
                rows,
                rowCount: allRows.length,
              });
              outputChunks.push(formatAsciiTable(columns, rows));
            } else {
              const info = prepared.run();
              outputChunks.push(`OK (${info.changes ?? 0} rows affected)`);
            }
          }
        } finally {
          db.close();
        }
      }

      const totalRows = resultSets.reduce((sum, s) => sum + s.rows.length, 0);
      res.json({
        ok: true,
        dialect: conn.dialect,
        elapsedMs: Date.now() - started,
        output: outputChunks.join('\n\n') || 'Query completed.',
        rowCount: totalRows,
        resultSets,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.json({
        ok: false,
        dialect: conn.dialect,
        elapsedMs: Date.now() - started,
        output: `SQL Error (${conn.dialect}): ${message}`,
        rowCount: 0,
        resultSets: [],
      });
    }
  });

  return router;
}
