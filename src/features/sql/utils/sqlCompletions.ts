/**
 * @file src/features/sql/utils/sqlCompletions.ts
 * @description Dialect-aware and schema-aware SQL autocomplete provider.
 * @structure feature: sql / utils / css
 * @calledBy src/utils/sqlEngine.ts
 */
import { CompletionItem, SqlDialect } from '../../../types';
import { getDbForConnection } from './sqlSchema';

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


