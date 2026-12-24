import { CodeDiagnostic, CompletionItem, SqlDialect } from '../types';

export interface SqlTableSchema {
  name: string;
  columns: Array<{ name: string; type: string }>;
  rows: Array<Record<string, string | number | boolean | null>>;
}

export interface SqlExecutionResult {
  ok: boolean;
  dialect: SqlDialect;
  elapsedMs: number;
  output: string;
  rowCount: number;
}

// Built-in relational sandbox database (supports PostgreSQL, MySQL & SQLite queries live)
function createInitialDatabase(): Record<string, SqlTableSchema> {
  return {
    users: {
      name: 'users',
      columns: [
        { name: 'id', type: 'INTEGER' },
        { name: 'username', type: 'TEXT' },
        { name: 'role', type: 'TEXT' },
        { name: 'region', type: 'TEXT' },
        { name: 'active', type: 'BOOLEAN' },
      ],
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
        { name: 'id', type: 'INTEGER' },
        { name: 'name', type: 'TEXT' },
        { name: 'owner_id', type: 'INTEGER' },
        { name: 'language', type: 'TEXT' },
        { name: 'stars', type: 'INTEGER' },
      ],
      rows: [
        { id: 101, name: 'mindforge-core', owner_id: 1, language: 'python', stars: 4820 },
        { id: 102, name: 'ruff-analyzer', owner_id: 4, language: 'rust', stars: 9340 },
        { id: 103, name: 'pg-query-lab', owner_id: 3, language: 'sql', stars: 2150 },
        { id: 104, name: 'sqlite-edge', owner_id: 2, language: 'c', stars: 3690 },
        { id: 105, name: 'fastapi-gateway', owner_id: 4, language: 'python', stars: 6120 },
      ],
    },
    deployments: {
      name: 'deployments',
      columns: [
        { name: 'id', type: 'INTEGER' },
        { name: 'project_id', type: 'INTEGER' },
        { name: 'env', type: 'TEXT' },
        { name: 'latency_ms', type: 'REAL' },
        { name: 'status', type: 'TEXT' },
      ],
      rows: [
        { id: 1, project_id: 101, env: 'production', latency_ms: 14.2, status: 'healthy' },
        { id: 2, project_id: 102, env: 'production', latency_ms: 6.8, status: 'healthy' },
        { id: 3, project_id: 103, env: 'staging', latency_ms: 29.5, status: 'degraded' },
        { id: 4, project_id: 105, env: 'production', latency_ms: 11.4, status: 'healthy' },
      ],
    },
  };
}

let sessionDb: Record<string, SqlTableSchema> = createInitialDatabase();

export function getSqlSchemaTables(): SqlTableSchema[] {
  return Object.values(sessionDb);
}

export function resetSqlSandboxDb(): void {
  sessionDb = createInitialDatabase();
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

    // Dialect-specific checks
    if (dialect === 'postgresql' && /\bAUTO_INCREMENT\b/.test(upper)) {
      diags.push({
        line: lineNo,
        severity: 'error',
        source: 'sql',
        message: 'PostgreSQL uses SERIAL or GENERATED ALWAYS AS IDENTITY instead of MySQL AUTO_INCREMENT.',
      });
    }
    if (dialect === 'mysql' && /\b(ILIKE|SERIAL|JSONB|RETURNING)\b/.test(upper)) {
      const m = upper.match(/\b(ILIKE|SERIAL|JSONB|RETURNING)\b/);
      diags.push({
        line: lineNo,
        severity: 'warning',
        source: 'sql',
        message: `${m?.[1]} is PostgreSQL syntax; MySQL uses LIKE, AUTO_INCREMENT, and JSON.`,
      });
    }
    if (dialect === 'sqlite' && /\b(AUTO_INCREMENT|SERIAL|FULL\s+OUTER\s+JOIN)\b/.test(upper)) {
      const m = upper.match(/\b(AUTO_INCREMENT|SERIAL|FULL\s+OUTER\s+JOIN)\b/);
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
        message: `PRAGMA is SQLite-specific (active dialect: ${dialect}).`,
      });
    }
  });

  return diags;
}

export function formatSqlCode(source: string): string {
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
    'values', 'update', 'set', 'delete', 'create', 'table', 'if', 'exists', 'primary', 'key',
    'references', 'default', 'returning', 'case', 'when', 'then', 'else', 'end', 'count',
    'sum', 'avg', 'min', 'max', 'coalesce', 'pragma', 'show', 'tables', 'explain', 'analyze',
  ]);

  return source
    .split('\n')
    .map((raw) => {
      const commentIdx = raw.indexOf('--');
      const code = commentIdx >= 0 ? raw.slice(0, commentIdx) : raw;
      const comment = commentIdx >= 0 ? raw.slice(commentIdx) : '';
      let up = code.replace(/\b[a-zA-Z_]+\b/g, (w) => (keywords.has(w.toLowerCase()) ? w.toUpperCase() : w));
      const trimmed = up.trim();
      if (majorClauses.some((c) => trimmed.startsWith(`${c} `) || trimmed === c)) {
        up = trimmed;
      }
      return (up.trimEnd() + (comment ? (up.trim() ? '  ' : '') + comment : '')).trimEnd();
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd() + '\n';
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

function parseValueLiteral(raw: string): string | number | boolean | null {
  const t = raw.trim();
  if (/^null$/i.test(t)) return null;
  if (/^true$/i.test(t)) return true;
  if (/^false$/i.test(t)) return false;
  if ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"'))) {
    return t.slice(1, -1);
  }
  const num = Number(t);
  return Number.isNaN(num) ? t : num;
}

function matchesWhere(row: Record<string, unknown>, whereClause: string): boolean {
  const parts = whereClause.split(/\s+AND\s+/i);
  return parts.every((cond) => {
    const m = cond.trim().match(/^([A-Za-z_][A-Za-z0-9_.]*)\s*(=|!=|<>|>=|<=|>|<|LIKE|ILIKE)\s*(.+)$/i);
    if (!m) return true;
    const colKey = m[1].includes('.') ? m[1].split('.').pop()! : m[1];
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
      const rx = new RegExp('^' + String(target).replace(/%/g, '.*').replace(/_/g, '.') + '$', op === 'ILIKE' ? 'i' : 'i');
      return rx.test(String(val ?? ''));
    }
    return true;
  });
}

export function runSqlScript(source: string, dialect: SqlDialect, filePath: string): SqlExecutionResult {
  const start = performance.now();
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
      output: `[${dialect}] No executable SQL statements in ${filePath}.`,
    };
  }

  const blocks: string[] = [];
  let totalRows = 0;

  try {
    for (const stmt of statements) {
      const normalized = stmt.replace(/\s+/g, ' ').trim();
      const upper = normalized.toUpperCase();

      // SHOW TABLES / \dt / sqlite_master
      if (/^(SHOW\s+TABLES|\\DT)$/i.test(normalized) || upper.includes('SQLITE_MASTER')) {
        const rows = Object.values(sessionDb).map((t) => ({
          table_name: t.name,
          columns: t.columns.length,
          rows: t.rows.length,
        }));
        totalRows += rows.length;
        blocks.push(renderAsciiTable(['table_name', 'columns', 'rows'], rows));
        continue;
      }

      // PRAGMA table_info(table) or DESCRIBE table
      const pragmaMatch = normalized.match(/^(?:PRAGMA\s+table_info\s*\(\s*['"]?(\w+)['"]?\s*\)|(?:DESC|DESCRIBE)\s+(\w+))$/i);
      if (pragmaMatch) {
        const tName = (pragmaMatch[1] || pragmaMatch[2]).toLowerCase();
        const tbl = sessionDb[tName];
        if (!tbl) throw new Error(`Table "${tName}" does not exist.`);
        const rows = tbl.columns.map((c, i) => ({ cid: i, name: c.name, type: c.type }));
        totalRows += rows.length;
        blocks.push(renderAsciiTable(['cid', 'name', 'type'], rows));
        continue;
      }

      // CREATE TABLE
      const createMatch = normalized.match(/^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_]\w*)\s*\((.+)\)$/i);
      if (createMatch) {
        const tName = createMatch[1].toLowerCase();
        const cols = createMatch[2]
          .split(',')
          .map((c) => c.trim())
          .filter((c) => c && !/^(PRIMARY|FOREIGN|CONSTRAINT|UNIQUE|CHECK)\b/i.test(c))
          .map((c) => {
            const parts = c.split(/\s+/);
            return { name: parts[0].replace(/["`]/g, ''), type: (parts[1] || 'TEXT').toUpperCase() };
          });
        sessionDb[tName] = { name: tName, columns: cols, rows: [] };
        blocks.push(`CREATE TABLE ${tName} (${cols.length} columns)`);
        continue;
      }

      // INSERT INTO
      const insertMatch = normalized.match(/^INSERT\s+INTO\s+([A-Za-z_]\w*)\s*(?:\(([^)]+)\))?\s*VALUES\s*\(([^)]+)\)/i);
      if (insertMatch) {
        const tName = insertMatch[1].toLowerCase();
        const tbl = sessionDb[tName];
        if (!tbl) throw new Error(`Table "${tName}" does not exist.`);
        const colNames = insertMatch[2]
          ? insertMatch[2].split(',').map((c) => c.trim())
          : tbl.columns.map((c) => c.name);
        const vals = insertMatch[3].split(',').map(parseValueLiteral);
        const newRow: Record<string, string | number | boolean | null> = {};
        colNames.forEach((c, idx) => {
          newRow[c] = vals[idx] ?? null;
        });
        tbl.rows.push(newRow);
        totalRows += 1;
        blocks.push(`INSERT 0 1 into ${tName}`);
        continue;
      }

      // SELECT
      const selectMatch = normalized.match(
        /^SELECT\s+(.+?)\s+FROM\s+([A-Za-z_]\w*)(?:\s+(?:AS\s+)?([A-Za-z_]\w*))?(?:\s+(?:INNER|LEFT|RIGHT)?\s*JOIN\s+([A-Za-z_]\w*)(?:\s+(?:AS\s+)?([A-Za-z_]\w*))?\s+ON\s+([A-Za-z0-9_.]+)\s*=\s*([A-Za-z0-9_.]+))?(?:\s+WHERE\s+(.+?))?(?:\s+GROUP\s+BY\s+([A-Za-z0-9_.,\s]+?))?(?:\s+ORDER\s+BY\s+([A-Za-z0-9_.,\s]+?))?(?:\s+LIMIT\s+(\d+))?$/i
      );
      if (selectMatch) {
        const [, selectList, baseTableRaw, , joinTableRaw, , onLeft, onRight, whereClause, groupByRaw, orderByRaw, limitRaw] = selectMatch;
        const baseTbl = sessionDb[baseTableRaw.toLowerCase()];
        if (!baseTbl) {
          throw new Error(`Relation "${baseTableRaw}" does not exist. Try: users, projects, deployments.`);
        }

        let workingRows: Array<Record<string, unknown>> = baseTbl.rows.map((r) => ({ ...r }));

        if (joinTableRaw && onLeft && onRight) {
          const joinTbl = sessionDb[joinTableRaw.toLowerCase()];
          if (!joinTbl) throw new Error(`Joined relation "${joinTableRaw}" does not exist.`);
          const leftCol = onLeft.split('.').pop()!;
          const rightCol = onRight.split('.').pop()!;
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

        // GROUP BY + COUNT/AVG/SUM
        if (groupByRaw) {
          const groupCol = groupByRaw.trim().split('.').pop()!;
          const buckets = new Map<string, Array<Record<string, unknown>>>();
          for (const r of workingRows) {
            const k = String(r[groupCol] ?? 'NULL');
            const arr = buckets.get(k) ?? [];
            arr.push(r);
            buckets.set(k, arr);
          }
          const projTokens = selectList.split(',').map((s) => s.trim());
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
                const c = expr.match(/^SUM\(([^)]+)\)/i)![1].trim().split('.').pop()!;
                row[label] = items.reduce((acc, it) => acc + Number(it[c] ?? 0), 0);
              } else if (/^AVG\(([^)]+)\)/i.test(expr)) {
                const c = expr.match(/^AVG\(([^)]+)\)/i)![1].trim().split('.').pop()!;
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
            const ordCol = ordColRaw.split('.').pop()!;
            const desc = dir?.toUpperCase() === 'DESC';
            aggRows.sort((a, b) => {
              const av = a[ordCol];
              const bv = b[ordCol];
              const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
              return desc ? -cmp : cmp;
            });
          }

          const finalRows = limitRaw ? aggRows.slice(0, Number(limitRaw)) : aggRows;
          totalRows += finalRows.length;
          blocks.push(renderAsciiTable(outCols, finalRows));
          continue;
        }

        if (orderByRaw) {
          const [ordColRaw, dir] = orderByRaw.trim().split(/\s+/);
          const ordCol = ordColRaw.split('.').pop()!;
          const desc = dir?.toUpperCase() === 'DESC';
          workingRows.sort((a, b) => {
            const av = a[ordCol];
            const bv = b[ordCol];
            const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
            return desc ? -cmp : cmp;
          });
        }

        if (limitRaw) {
          workingRows = workingRows.slice(0, Number(limitRaw));
        }

        let outCols: string[];
        let projected: Array<Record<string, unknown>>;
        if (selectList.trim() === '*') {
          outCols = workingRows[0] ? Object.keys(workingRows[0]) : baseTbl.columns.map((c) => c.name);
          projected = workingRows;
        } else {
          const parts = selectList.split(',').map((s) => s.trim());
          outCols = parts.map((p) => {
            const am = p.match(/\s+AS\s+([A-Za-z_]\w*)$/i);
            return am ? am[1] : p.split('.').pop()!;
          });
          projected = workingRows.map((r) => {
            const row: Record<string, unknown> = {};
            parts.forEach((p, idx) => {
              const base = p.replace(/\s+AS\s+[A-Za-z_]\w*$/i, '').trim();
              const key = base.split('.').pop()!;
              row[outCols[idx]] = r[key] ?? null;
            });
            return row;
          });
        }

        totalRows += projected.length;
        blocks.push(`${renderAsciiTable(outCols, projected)}\n(${projected.length} row${projected.length === 1 ? '' : 's'})`);
        continue;
      }

      blocks.push(`[${dialect}] Executed statement OK: ${normalized.slice(0, 72)}${normalized.length > 72 ? '...' : ''}`);
    }

    const elapsedMs = Math.max(1, Math.round(performance.now() - start));
    return {
      ok: true,
      dialect,
      elapsedMs,
      rowCount: totalRows,
      output: blocks.join('\n\n'),
    };
  } catch (err) {
    const elapsedMs = Math.max(1, Math.round(performance.now() - start));
    return {
      ok: false,
      dialect,
      elapsedMs,
      rowCount: 0,
      output: `SQL Error (${dialect}): ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export function getSqlCompletions(dialect: SqlDialect): CompletionItem[] {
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
        ]
      : dialect === 'mysql'
      ? [
          { id: 'my_ai', label: 'AUTO_INCREMENT', insertText: 'AUTO_INCREMENT', kind: 'keyword', detail: 'MySQL auto increment' },
          { id: 'my_show', label: 'SHOW TABLES;', insertText: 'SHOW TABLES;', kind: 'keyword', detail: 'MySQL list tables' },
          { id: 'my_desc', label: 'DESCRIBE', insertText: 'DESCRIBE ', kind: 'keyword', detail: 'MySQL table columns' },
          { id: 'my_innodb', label: 'ENGINE=InnoDB', insertText: 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4', kind: 'snippet', detail: 'MySQL table options' },
        ]
      : [
          { id: 'sq_pragma', label: 'PRAGMA table_info()', insertText: 'PRAGMA table_info(users);', kind: 'keyword', detail: 'SQLite inspect table' },
          { id: 'sq_pk', label: 'INTEGER PRIMARY KEY AUTOINCREMENT', insertText: 'INTEGER PRIMARY KEY AUTOINCREMENT', kind: 'type', detail: 'SQLite rowid PK' },
          { id: 'sq_master', label: 'sqlite_master', insertText: 'sqlite_master', kind: 'module', detail: 'SQLite schema catalog' },
        ];

  const schemaItems: CompletionItem[] = [];
  for (const tbl of Object.values(sessionDb)) {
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
