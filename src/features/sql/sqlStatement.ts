/**
 * Extracts the SQL statement containing the cursor offset.
 * Correctly ignores semicolons inside single/double/backtick quotes and SQL comments.
 */
export function extractStatementAtCursor(sql: string, cursorOffset: number): string {
  if (!sql.trim()) return '';
  const clamped = Math.max(0, Math.min(cursorOffset, sql.length));

  const statements: Array<{ start: number; end: number; text: string }> = [];
  let start = 0;
  let i = 0;
  let quote: string | null = null;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (quote) {
      if (ch === '\\' && i + 1 < sql.length) {
        i += 2;
        continue;
      }
      if (ch === quote) {
        if (next === quote) {
          i += 2;
          continue;
        }
        quote = null;
      }
      i++;
      continue;
    }

    // Line comment --
    if (ch === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      continue;
    }

    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      i++;
      continue;
    }

    if (ch === ';') {
      const text = sql.slice(start, i).trim();
      if (text) statements.push({ start, end: i + 1, text });
      start = i + 1;
    }
    i++;
  }

  const tail = sql.slice(start).trim();
  if (tail) statements.push({ start, end: sql.length, text: tail });

  if (statements.length === 0) return '';
  const match =
    statements.find((s) => clamped >= s.start && clamped <= s.end) ??
    statements.find((s) => clamped < s.start) ??
    statements[statements.length - 1];
  return match.text;
}

export function isDestructiveSql(statement: string): string | null {
  const cleaned = statement
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();
  const upper = cleaned.toUpperCase();

  if (/^DROP\s+(TABLE|DATABASE|SCHEMA|INDEX)\b/.test(upper)) {
    return 'DROP statement permanently removes database objects.';
  }
  if (/^TRUNCATE\s+TABLE?\b/.test(upper)) {
    return 'TRUNCATE removes all rows from the table immediately.';
  }
  if (/^DELETE\s+FROM\b/.test(upper) && !/\bWHERE\b/.test(upper)) {
    return 'Unfiltered DELETE without WHERE will delete every row in the table.';
  }
  if (/^UPDATE\b/.test(upper) && /\bSET\b/.test(upper) && !/\bWHERE\b/.test(upper)) {
    return 'Unfiltered UPDATE without WHERE will modify every row in the table.';
  }
  return null;
}

export function formatSelectPreviewQuery(tableName: string, dialect: 'postgresql' | 'mariadb' | 'mysql' | 'sqlite'): string {
  const q = dialect === 'mysql' || dialect === 'mariadb' ? '`' : '"';
  const safe = tableName.replaceAll(q, q + q);
  return `SELECT * FROM ${q}${safe}${q} LIMIT 50;`;
}
