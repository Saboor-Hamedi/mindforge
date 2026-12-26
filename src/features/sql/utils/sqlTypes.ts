/**
 * @file src/features/sql/utils/sqlTypes.ts
 * @description Shared SQL types, result shapes, and dialect metadata (PostgreSQL, MariaDB, MySQL, SQLite).
 * @structure feature: sql / utils / css
 * @calledBy sqlSchema.ts, sqlDiagnostics.ts, sqlExecutor.ts, src/utils/sqlEngine.ts
 */
import { SqlDialect } from '../../../types';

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

