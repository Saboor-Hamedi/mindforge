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
      '/** Core math helpers for calculations. */',
      '/** Adds two numbers safely. */',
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
    path: 'src/entry.ts',
    language: 'typescript',
    content: [
      "import { run } from './app';",
      'export function main() {',
      '  return run();',
      '}',
    ].join('\n'),
  },
  {
    path: 'src/complex.ts',
    language: 'typescript',
    content: [
      'export function processAll(a: any, b: any, c: any, d: any, e: any) {',
      '  if (a) {',
      '    if (b) {',
      '      if (c) {',
      '        if (d) {',
      '          return e;',
      '        }',
      '      }',
      '    }',
      '  }',
      '  try { return a; } catch (err) {}',
      '}',
    ].join('\n'),
  },
  {
    path: 'tests/math.test.ts',
    language: 'typescript',
    content: [
      "import { add } from '../src/utils/math';",
      'test("add", () => add(1, 2));',
    ].join('\n'),
  },
  {
    path: 'package.json',
    language: 'json',
    content: '{"name": "demo"}',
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

test('sharedAgentTools exposes all 11 extra tool definitions', () => {
  const names = EXTRA_OPEN_AI_TOOL_DEFS.map((d) => d.function.name);
  assert.deepEqual(names, [
    'get_file_imports',
    'find_todos_and_hotspots',
    'get_sql_schema_summary',
    'compare_files',
    'suggest_code_change',
    'get_project_architecture',
    'explain_file_role',
    'get_symbol_definition',
    'trace_execution_flow',
    'analyze_code_complexity',
    'get_test_coverage_map',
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

test('get_project_architecture summarizes folders, configs, and most-imported hubs', () => {
  const out = runExtraWorkspaceTool(SAMPLE_FILES, 'get_project_architecture', {});
  assert.ok(out);
  assert.match(out.result, /ARCHITECTURE:/);
  assert.match(out.result, /package\.json/);
  assert.match(out.result, /src\/utils\/math\.ts/);
});

test('explain_file_role classifies role, header doc, imports, dependents, and diagnostics', () => {
  const out = runExtraWorkspaceTool(SAMPLE_FILES, 'explain_file_role', { path: 'src/utils/math.ts' });
  assert.ok(out);
  assert.match(out.result, /Role: utility/);
  assert.match(out.result, /Core math helpers/);
  assert.match(out.result, /src\/app\.ts/);
  assert.match(out.result, /TODO: handle bigint overflow/);
});

test('get_symbol_definition returns preceding doc comment and body snippet', () => {
  const out = runExtraWorkspaceTool(SAMPLE_FILES, 'get_symbol_definition', { symbol: 'add' });
  assert.ok(out);
  assert.match(out.result, /DEFINITION: src\/utils\/math\.ts:3/);
  assert.match(out.result, /Adds two numbers safely/);
  assert.match(out.result, /return a \+ b/);
});

test('trace_execution_flow maps multi-hop downstream and upstream dependencies', () => {
  const out = runExtraWorkspaceTool(SAMPLE_FILES, 'trace_execution_flow', {
    path: 'src/app.ts',
    depth: 2,
    direction: 'both',
  });
  assert.ok(out);
  assert.match(out.result, /Downstream[\s\S]*src\/utils\/math\.ts/);
  assert.match(out.result, /Upstream[\s\S]*src\/entry\.ts/);
});

test('analyze_code_complexity flags deep nesting, high param count, any density, and empty catch', () => {
  const out = runExtraWorkspaceTool(SAMPLE_FILES, 'analyze_code_complexity', { pathFilter: 'complex.ts' });
  assert.ok(out);
  assert.match(out.result, /depth 4/);
  assert.match(out.result, /5 params/);
  assert.match(out.result, /explicit `any`/);
  assert.match(out.result, /empty catch/);
});

test('get_test_coverage_map links covered source files and prioritizes untested hubs', () => {
  const out = runExtraWorkspaceTool(SAMPLE_FILES, 'get_test_coverage_map', {});
  assert.ok(out);
  assert.match(out.result, /src\/utils\/math\.ts ← tests\/math\.test\.ts/);
  assert.match(out.result, /src\/app\.ts/);
});
