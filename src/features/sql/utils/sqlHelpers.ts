/**
 * @file src/features/sql/utils/sqlHelpers.ts
 * @description SQL value parsing, parameter binding, WHERE matching, and ASCII table formatting helpers.
 * @structure feature: sql / utils / css
 * @calledBy sqlExecutor.ts
 */

export function renderAsciiTable(columns: string[], rows: Array<Record<string, unknown>>): string {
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

export function stripIdentQuotes(name: string): string {
  return name.trim().replace(/^[`"\[]|[`"\]]$/g, '');
}

export function parseValueLiteral(raw: string): string | number | boolean | null {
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

export function serializeSqlParam(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  if (typeof val === 'number') return String(val);
  return `'${String(val).replace(/'/g, "''")}'`;
}

export function bindSqlParameters(sql: string, params?: unknown[] | Record<string, unknown>): string {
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

export function splitCsvRespectingQuotes(input: string): string[] {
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

export function matchesWhere(row: Record<string, unknown>, whereClause: string): boolean {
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

