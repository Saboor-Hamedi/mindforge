/**
 * @file src/features/sql/sqlHistory.ts
 * @description Persists executed SQL query history per connection in localStorage,
 * supports starring favorite queries, and generates dialect-appropriate EXPLAIN statements.
 * @calledBy src/components/SqlResultGrid.tsx
 * @collaborators
 *  - src/types.ts (SqlDialect)
 */
import { SqlDialect } from '../../types';

export interface SqlHistoryItem {
  id: string;
  sql: string;
  rowCount: number;
  timestamp: string;
  starred?: boolean;
}

const STORAGE_PREFIX = 'mindforge_sql_history_v1_';

export function loadSqlHistory(connId = 'default'): SqlHistoryItem[] {
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${connId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SqlHistoryItem[]).slice(0, 40) : [];
  } catch {
    return [];
  }
}

export function saveSqlHistory(connId: string, items: SqlHistoryItem[]): void {
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${connId || 'default'}`, JSON.stringify(items.slice(0, 40)));
  } catch {
    // ignore quota errors
  }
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
