import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractCompactOutline,
  runLightweightDiagnostics,
} from '../src/features/agent/sharedAgentTools';
import {
  requestConfirmDialog,
  resolveActiveConfirmDialog,
  subscribeConfirmDialog,
} from '../src/utils/confirmDialog';
import { toGeminiSchema } from '../src/features/agent/directAgentGemini';
import { runNonStreamingOpenAiWithTools } from '../src/server/aiToolLoop';
import {
  computeFastNavTarget,
  keyToFastNavDirection,
  type MotionFoldBlock,
  type MotionLineSpan,
} from '../src/features/editor/hooks/editorKeydownMotion';

function makeDoc(lines: string[]) {
  const spans: MotionLineSpan[] = [];
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    spans.push({
      number: i + 1,
      from: offset,
      to: offset + text.length,
      length: text.length,
    });
    offset += text.length + 1;
  }
  return {
    lineCount: spans.length,
    getLine: (num: number) => spans[Math.max(0, Math.min(spans.length - 1, num - 1))],
  };
}

test('extractCompactOutline returns concise symbols for JS/TS and Python', () => {
  const tsSample = [
    'export interface User { id: string }',
    'export function greet(name: string) {',
    '  return name;',
    '}',
  ].join('\n');
  const tsOutline = extractCompactOutline(tsSample, 'typescript');
  assert.deepEqual(tsOutline, ['L1: interface User', 'L2: function greet']);

  const pySample = [
    'class Engine:',
    '    def start(self):',
    '        pass',
  ].join('\n');
  const pyOutline = extractCompactOutline(pySample, 'python');
  assert.deepEqual(pyOutline, ['L1: class Engine', 'L2:   def start(self)']);
});

test('runLightweightDiagnostics flags unmatched braces and reports clean code', () => {
  const clean = 'function ok() { return [1, 2]; }';
  assert.deepEqual(runLightweightDiagnostics(clean, 'typescript'), []);

  const broken = 'function bad() { const x = (1 + 2; return x;';
  const diag = runLightweightDiagnostics(broken, 'typescript');
  assert.ok(diag.length > 0);
  assert.match(diag.join('\n'), /unclosed|unmatched|mismatch/i);
});

test('confirmDialog bus delivers request, resolves confirmed state, and cancels stale requests', async () => {
  const seenTitles: Array<string | null> = [];
  const unsubscribe = subscribeConfirmDialog((req) => {
    seenTitles.push(req ? req.title : null);
  });

  const first = requestConfirmDialog({ title: 'First', message: 'Are you sure?' });
  const second = requestConfirmDialog({ title: 'Second', message: 'Run SQL?', destructive: true });

  assert.equal(await first, false);
  resolveActiveConfirmDialog(true);
  assert.equal(await second, true);
  assert.deepEqual(seenTitles, [null, 'First', 'Second', null]);
  unsubscribe();
});

test('toGeminiSchema strips unsupported keys and uppercases types recursively', () => {
  const input = {
    $schema: 'http://json-schema.org/draft-07/schema#',
    type: 'object',
    additionalProperties: false,
    properties: {
      path: { type: 'string', default: 'src/index.ts', description: 'File path' },
      tags: { type: 'array', items: { type: 'string' } },
    },
    required: ['path'],
  };

  const out = toGeminiSchema(input) as Record<string, unknown>;
  assert.equal('$schema' in out, false);
  assert.equal('additionalProperties' in out, false);
  assert.equal(out.type, 'OBJECT');

  const props = out.properties as Record<string, Record<string, unknown>>;
  assert.equal(props.path.type, 'STRING');
  assert.equal('default' in props.path, false);
  assert.equal(props.tags.type, 'ARRAY');
  assert.equal((props.tags.items as Record<string, unknown>).type, 'STRING');
});

test('runNonStreamingOpenAiWithTools handles native tool_calls and returns final synthesis', async () => {
  let callIndex = 0;
  const toolInvocations: Array<{ name: string; args: Record<string, unknown> }> = [];

  const reply = await runNonStreamingOpenAiWithTools({
    endpoint: 'https://example.test/v1/chat/completions',
    apiKey: 'test-key',
    provider: 'test',
    model: 'test-model',
    systemInstruction: 'sys',
    modelMessages: [{ role: 'user', content: 'Inspect app.ts' }],
    toolExecutor: {
      openAiToolDefs: [{ type: 'function', function: { name: 'read_file' } }],
      runTool: (name, args) => {
        toolInvocations.push({ name, args });
        return { detail: 'ok', result: 'export const x = 42;' };
      },
    },
    fetchWithRetry: async () => {
      callIndex += 1;
      if (callIndex === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    { id: 'c1', function: { name: 'read_file', arguments: '{"path":"app.ts"}' } },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'app.ts exports x = 42.' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  assert.equal(callIndex, 2);
  assert.deepEqual(toolInvocations, [{ name: 'read_file', args: { path: 'app.ts' } }]);
  assert.equal(reply, 'app.ts exports x = 42.');
});

test('runNonStreamingOpenAiWithTools handles inline DSML tool calls and stops duplicate loops', async () => {
  let calls = 0;
  const ran: string[] = [];

  const inlineResult = await runNonStreamingOpenAiWithTools({
    endpoint: 'https://example.test/v1/chat/completions',
    apiKey: 'test-key',
    provider: 'test',
    model: 'test-model',
    systemInstruction: 'sys',
    modelMessages: [{ role: 'user', content: 'Check todos' }],
    toolExecutor: {
      openAiToolDefs: [],
      runTool: (name) => {
        ran.push(name);
        return { detail: 'ok', result: 'No todos found.' };
      },
    },
    fetchWithRetry: async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    'Checking now.\n<tool_call>{"name":"find_todos_and_hotspots","arguments":{}}</tool_call>',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'All clean — zero TODOs.' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  assert.equal(inlineResult, 'All clean — zero TODOs.');
  assert.deepEqual(ran, ['find_todos_and_hotspots']);

  let dupCalls = 0;
  const dupResult = await runNonStreamingOpenAiWithTools({
    endpoint: 'https://example.test/v1/chat/completions',
    apiKey: 'test-key',
    provider: 'test',
    model: 'test-model',
    systemInstruction: 'sys',
    modelMessages: [{ role: 'user', content: 'Loop test' }],
    toolExecutor: {
      openAiToolDefs: [],
      runTool: () => ({ detail: 'ok', result: 'same' }),
    },
    fetchWithRetry: async () => {
      dupCalls += 1;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: dupCalls === 1 ? 'First visible line' : '',
                tool_calls: [{ id: `d${dupCalls}`, function: { name: 'list_files', arguments: '{}' } }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  assert.equal(dupCalls, 2);
  assert.equal(dupResult, 'First visible line');
});

test('computeFastNavTarget preserves desiredCol across empty lines and skips folded blocks safely', () => {
  const doc = makeDoc([
    'const longLine = 123456;', // line 1 (len 24)
    '', // line 2 (empty)
    'function block() {', // line 3 (folded 3..5)
    '  const inner = 1;', // line 4
    '}', // line 5
    'const after = true;', // line 6 (len 19)
  ]);

  const folds: MotionFoldBlock[] = [{ startLine: 3, endLine: 5 }];
  const getFold = (lineNum: number) =>
    folds.find((f) => lineNum >= f.startLine && lineNum <= f.endLine) ?? null;

  assert.equal(keyToFastNavDirection('j'), 'down');
  assert.equal(keyToFastNavDirection('ArrowUp'), 'up');
  assert.equal(keyToFastNavDirection('x'), null);

  // Move down from col 12 on line 1 -> empty line 2 (col 0, desiredCol preserved at 12)
  const step1 = computeFastNavTarget({
    direction: 'down',
    curPos: doc.getLine(1).from + 12,
    curLine: doc.getLine(1),
    lineCount: doc.lineCount,
    desiredCol: null,
    isVisualChar: false,
    getLine: doc.getLine,
    getFoldedBlockAtLine: getFold,
  });
  assert.equal(step1.nextCursor, doc.getLine(2).from);
  assert.equal(step1.nextDesiredCol, 12);

  // Move down from line 3 (folded 3..5) -> skips directly to line 6 at col 12
  const stepDownFold = computeFastNavTarget({
    direction: 'down',
    curPos: doc.getLine(3).from + 12,
    curLine: doc.getLine(3),
    lineCount: doc.lineCount,
    desiredCol: 12,
    isVisualChar: false,
    getLine: doc.getLine,
    getFoldedBlockAtLine: getFold,
  });
  assert.equal(stepDownFold.nextCursor, doc.getLine(6).from + 12);

  // Move up from line 6 -> lands at fold startLine 3
  const stepUpFold = computeFastNavTarget({
    direction: 'up',
    curPos: doc.getLine(6).from + 12,
    curLine: doc.getLine(6),
    lineCount: doc.lineCount,
    desiredCol: 12,
    isVisualChar: false,
    getLine: doc.getLine,
    getFoldedBlockAtLine: getFold,
  });
  assert.equal(stepUpFold.nextCursor, doc.getLine(3).from + 12);

  // Malformed fold pointing backward must never stall k navigation
  const badFoldUp = computeFastNavTarget({
    direction: 'up',
    curPos: doc.getLine(6).from,
    curLine: doc.getLine(6),
    lineCount: doc.lineCount,
    desiredCol: 0,
    isVisualChar: false,
    getLine: doc.getLine,
    getFoldedBlockAtLine: () => ({ startLine: 9, endLine: 10 }),
  });
  assert.equal(badFoldUp.nextCursor, doc.getLine(5).from);

  // Malformed fold pointing backward must never stall j navigation
  const badFoldDown = computeFastNavTarget({
    direction: 'down',
    curPos: doc.getLine(1).from,
    curLine: doc.getLine(1),
    lineCount: doc.lineCount,
    desiredCol: 0,
    isVisualChar: false,
    getLine: doc.getLine,
    getFoldedBlockAtLine: () => ({ startLine: 1, endLine: 0 }),
  });
  assert.equal(badFoldDown.nextCursor, doc.getLine(2).from);
});
