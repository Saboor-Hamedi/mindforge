import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXTRA_OPEN_AI_TOOL_DEFS,
  runExtraWorkspaceTool,
  type SharedWorkspaceFile,
} from '../src/features/agent/sharedAgentTools';
import { createDirectToolExecutor } from '../src/features/agent/directAgentTools';

const SAMPLE_FILES: SharedWorkspaceFile[] = [
  {
    path: 'src/utils/math.ts',
    language: 'typescript',
    content: [
      'export function add(a: number, b: number) {',
      '  return a + b;',
      '}',
      '// TODO: handle bigint overflow',
    ].join('\n'),
  },
  {
    path: 'src/app.ts',
    language: 'typescript',
    content: [
      "import { add } from './utils/math';",
      'export function run() {',
      '  try {',
      '    return add(1, 2);',
      '  } catch (err) {}',
      '}',
    ].join('\n'),
  },
  {
    path: 'src/app.v2.ts',
    language: 'typescript',
    content: [
      "import { add } from './utils/math';",
      'export function run() {',
      '  return add(2, 3);',
      '}',
    ].join('\n'),
  },
  {
    path: 'db/schema.sql',
    language: 'sql',
    content: [
      'CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL);',
      'SELECT * FROM users;',
    ].join('\n'),
  },
];

test('sharedAgentTools exposes all 5 extra tool definitions', () => {
  const names = EXTRA_OPEN_AI_TOOL_DEFS.map((d) => d.function.name);
  assert.deepEqual(names, [
    'get_file_imports',
    'find_todos_and_hotspots',
    'get_sql_schema_summary',
    'compare_files',
    'suggest_code_change',
  ]);
});

test('get_file_imports extracts exports and reverse dependents', () => {
  const out = runExtraWorkspaceTool(SAMPLE_FILES, 'get_file_imports', { path: 'src/utils/math.ts' });
  assert.ok(out);
  assert.match(out.result, /export function add/);
  assert.match(out.result, /src\/app\.ts/);
});

test('find_todos_and_hotspots reports TODO, empty catch, and SELECT *', () => {
  const out = runExtraWorkspaceTool(SAMPLE_FILES, 'find_todos_and_hotspots', {});
  assert.ok(out);
  assert.match(out.result, /TODO: handle bigint overflow/);
  assert.match(out.result, /empty catch block/);
  assert.match(out.result, /SELECT \*/);
});

test('get_sql_schema_summary summarizes CREATE TABLE definitions', () => {
  const out = runExtraWorkspaceTool(SAMPLE_FILES, 'get_sql_schema_summary', {});
  assert.ok(out);
  assert.match(out.result, /\[TABLE users\]/);
});

test('compare_files returns compact diff hunks', () => {
  const out = runExtraWorkspaceTool(SAMPLE_FILES, 'compare_files', {
    pathA: 'src/app.ts',
    pathB: 'src/app.v2.ts',
  });
  assert.ok(out);
  assert.match(out.result, /- A:L3:/);
  assert.match(out.result, /\+ B:L3:/);
});

test('suggest_code_change emits fenced suggest-edit JSON block and works through directToolExecutor', async () => {
  const executor = createDirectToolExecutor({ projectFiles: SAMPLE_FILES });
  const out = await executor.runTool('suggest_code_change', {
    file: 'src/app.ts',
    startLine: 3,
    endLine: 5,
    title: 'Log caught error',
    rationale: 'Avoid silently swallowing exceptions',
    before: 'catch (err) {}',
    after: 'catch (err) { console.error(err); }',
    language: 'typescript',
  });
  assert.match(out.result, /```suggest-edit/);
  assert.match(out.result, /"title": "Log caught error"/);
});
