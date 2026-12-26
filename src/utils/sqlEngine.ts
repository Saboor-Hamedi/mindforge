/**
 * @file src/utils/sqlEngine.ts
 * @description Thin backwards-compatible barrel re-exporting the modular SQL engine
 * from `src/features/sql/utils/sql*.ts` (every module strictly under 700 lines).
 * @structure feature: sql / utils / css
 */
export {
  SQL_DIALECT_META,
} from '../features/sql/utils/sqlTypes';
export type {
  DatabaseTestResult,
  ParameterizedSqlResult,
  SqlExecutionResult,
  SqlForeignKey,
  SqlResultSet,
  SqlTableSchema,
} from '../features/sql/utils/sqlTypes';
export {
  buildDatabaseUri,
  buildPythonDbSnippet,
  executeLiveSqlQuery,
  getSqlSchemaTables,
  parseDatabaseUri,
  resetSqlSandboxDb,
  setLiveSqlSchemaTables,
  testDatabaseConnection,
  testLiveDatabaseConnection,
} from '../features/sql/utils/sqlSchema';
export {
  analyzeSqlCode,
  formatSqlCode,
} from '../features/sql/utils/sqlDiagnostics';
export {
  executeParameterizedSql,
  runSqlScript,
} from '../features/sql/utils/sqlExecutor';
export { getSqlCompletions } from '../features/sql/utils/sqlCompletions';
