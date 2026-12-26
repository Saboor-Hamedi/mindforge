/**
 * @file src/features/sql/utils/sqlDiagnostics.ts
 * @description Dialect-aware SQL syntax/safety analyzer and keyword formatter.
 * @structure feature: sql / utils / css
 * @calledBy src/utils/sqlEngine.ts, src/components/CodeEditor.tsx
 */
import { CodeDiagnostic, SqlDialect } from '../../../types';
import { SQL_DIALECT_META } from './sqlTypes';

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

