/**
 * @file src/features/sql/utils/sqlExecutor.ts
 * @description Parameterized SQL statement executor and script runner.
 * @structure feature: sql / utils / css
 * @calledBy src/utils/sqlEngine.ts
 */
import { DatabaseConnection, SqlDialect } from '../../../types';
import {
  ParameterizedSqlResult,
  SQL_DIALECT_META,
  SqlExecutionResult,
  SqlResultSet,
  SqlTableSchema,
} from './sqlTypes';
import { getDbForConnection } from './sqlSchema';
import {
  bindSqlParameters,
  matchesWhere,
  parseValueLiteral,
  renderAsciiTable,
  splitCsvRespectingQuotes,
  stripIdentQuotes,
} from './sqlHelpers';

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

