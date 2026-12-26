/**
 * @file src/features/sql/sqlHistory.ts
 * @description Persists executed SQL query history per connection in AppData (`app_config.json`),
 * supports starring favorite queries, and generates dialect-appropriate EXPLAIN statements.
 * @calledBy src/components/SqlResultGrid.tsx
 * @collaborators
 *  - src/types.ts (SqlDialect)
 */
import { SqlDialect } from '../../types';
import { getAppConfig, setAppConfig } from '../../utils/appConfigStore';

export interface SqlHistoryItem {
  id: string;
  sql: string;
  rowCount: number;
  timestamp: string;
  starred?: boolean;
}

const STORAGE_PREFIX = 'mindforge_sql_history_v1_';

export function loadSqlHistory(connId = 'default'): SqlHistoryItem[] {
  const parsed = getAppConfig<unknown>(`${STORAGE_PREFIX}${connId}`, []);
  return Array.isArray(parsed) ? (parsed as SqlHistoryItem[]).slice(0, 40) : [];
}

export function saveSqlHistory(connId: string, items: SqlHistoryItem[]): void {
  setAppConfig(`${STORAGE_PREFIX}${connId || 'default'}`, items.slice(0, 40));
}

export function recordSqlHistoryEntry(
  connId: string,
  sql: string,
  rowCount: number
): SqlHistoryItem[] {
  const clean = sql.trim();
  if (!clean) return loadSqlHistory(connId);
  const existing = loadSqlHistory(connId);
  const prevMatch = existing.find((it) => it.sql.trim() === clean);
  const filtered = existing.filter((it) => it.sql.trim() !== clean);
  const next: SqlHistoryItem[] = [
    {
      id: `sqlh_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      sql: clean,
      rowCount,
      timestamp: new Date().toLocaleTimeString(),
      starred: prevMatch?.starred ?? false,
    },
    ...filtered,
  ].slice(0, 40);
  saveSqlHistory(connId, next);
  return next;
}

export function buildExplainQuery(sql: string, dialect: SqlDialect): string {
  const clean = sql.trim().replace(/^EXPLAIN\s+(?:ANALYZE\s+|QUERY\s+PLAN\s+)?/i, '');
  if (dialect === 'sqlite') return `EXPLAIN QUERY PLAN ${clean}`;
  if (dialect === 'postgresql') return `EXPLAIN ANALYZE ${clean}`;
  return `EXPLAIN ${clean}`;
}
