import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createInlineToolCallFilter,
  extractInlineToolCalls,
  parseInlineToolCalls,
} from '../src/features/agent/inlineToolCalls';
import { runDirectAgent } from '../src/features/agent/directAgentClient';

const DSML_SAMPLE =
  '<｜｜DSML｜｜ calls> <｜｜DSML｜｜ invoke name="search_brain"> <｜｜DSML｜｜ parameter name="query">run debugger terminal keymap init.lua shortcut</｜｜ parameter> </｜｜ invoke> </｜｜ calls>';

function makeSseResponse(lines: string[], trailingNewline = true): Response {
  const payload = lines.join('\r\n') + (trailingNewline ? '\r\n' : '');
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('Inline tool-call markup parsing', () => {
  it('extracts DSML-style invoke markup emitted as assistant text', () => {
    const { visibleText, calls } = extractInlineToolCalls(DSML_SAMPLE);
    assert.equal(visibleText, '');
    assert.deepEqual(calls, [
      { name: 'search_brain', args: { query: 'run debugger terminal keymap init.lua shortcut' } },
    ]);
  });

  it('suppresses markup across arbitrary streaming chunk splits', () => {
    const filter = createInlineToolCallFilter();
    let visible = '';
    for (let i = 0; i < DSML_SAMPLE.length; i += 3) {
      visible += filter.push(DSML_SAMPLE.slice(i, i + 3));
    }
    visible += filter.finish();
    assert.equal(visible, '');
    assert.deepEqual(parseInlineToolCalls(filter.getRawMarkup()), [
      { name: 'search_brain', args: { query: 'run debugger terminal keymap init.lua shortcut' } },
    ]);
  });

  it('preserves normal text and HTML while hiding tool markup', () => {
    const { visibleText, calls } = extractInlineToolCalls(
      `Let me check that.\n${DSML_SAMPLE}\nDone.`
    );
    assert.match(visibleText, /Let me check that\./);
    assert.match(visibleText, /Done\./);
    assert.doesNotMatch(visibleText, /invoke|parameter|search_brain/);
    assert.equal(calls.length, 1);
  });

  it('parses XML-style function_calls with multiple invocations and typed params', () => {
    const markup = `<function_calls>
<invoke name="read_file">
<parameter name="path">src/App.tsx</parameter>
<parameter name="startLine">10</parameter>
<parameter name="endLine">20</parameter>
</invoke>
<invoke name="search_files">
<parameter name="query">mentor</parameter>
</invoke>
</function_calls>`;
    const { visibleText, calls } = extractInlineToolCalls(markup);
    assert.equal(visibleText, '');
    assert.deepEqual(calls, [
      { name: 'read_file', args: { path: 'src/App.tsx', startLine: 10, endLine: 20 } },
      { name: 'search_files', args: { query: 'mentor' } },
    ]);
  });

  it('parses JSON tool_call blocks', () => {
    const markup = '<tool_call>{"name":"search_brain","arguments":{"query":"init.lua","limit":2}}</tool_call>';
    const { visibleText, calls } = extractInlineToolCalls(markup);
    assert.equal(visibleText, '');
    assert.deepEqual(calls, [{ name: 'search_brain', args: { query: 'init.lua', limit: 2 } }]);
  });

  it('keeps ordinary HTML output untouched', () => {
    const { visibleText, calls } = extractInlineToolCalls('Wrap it in <div class="box">text</div>.');
    assert.equal(visibleText, 'Wrap it in <div class="box">text</div>.');
    assert.deepEqual(calls, []);
  });

  it('parses ASCII-pipe DSML and self-closing parameter tags', () => {
    const asciiDsml =
      'Let me inspect that. <|DSML| calls><|DSML| invoke name="read_file"><|DSML| parameter name="path" value="src/a.py" /><|DSML| parameter name="startLine" value="5" /></|DSML| invoke></|DSML| calls>';
    const { visibleText, calls } = extractInlineToolCalls(asciiDsml);
    assert.equal(visibleText, 'Let me inspect that.');
    assert.deepEqual(calls, [{ name: 'read_file', args: { path: 'src/a.py', startLine: 5 } }]);
  });

  it('recovers unclosed trailing <invoke> blocks at EOF', () => {
    const truncated =
      'Checking now.\n<|DSML| calls><|DSML| invoke name="read_file"><|DSML| parameter name="path">src/helper.py</|DSML| parameter>';
    const { visibleText, calls } = extractInlineToolCalls(truncated);
    assert.equal(visibleText, 'Checking now.');
    assert.deepEqual(calls, [{ name: 'read_file', args: { path: 'src/helper.py' } }]);
  });

  it('recovers mixed closed and unclosed trailing <invoke> blocks', () => {
    const mixed =
      '<|DSML| calls><|DSML| invoke name="read_file"><|DSML| parameter name="path">a.py</|DSML| parameter></|DSML| invoke><|DSML| invoke name="read_file"><|DSML| parameter name="path">b.py</|DSML| parameter>';
    const { visibleText, calls } = extractInlineToolCalls(mixed);
    assert.equal(visibleText, '');
    assert.deepEqual(calls, [
      { name: 'read_file', args: { path: 'a.py' } },
      { name: 'read_file', args: { path: 'b.py' } },
    ]);
  });
});

describe('runDirectAgent continuation and synthesis', () => {
  it('continues after inline DSML without trailing newline and strips raw markup from history', async () => {
    const origFetch = globalThis.fetch;
    const seenBodies: Array<Record<string, unknown>> = [];
    const seenTools: string[] = [];
    let callNum = 0;

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      seenBodies.push(JSON.parse(String(init?.body || '{}')) as Record<string, unknown>);
      callNum += 1;
      if (callNum === 1) {
        // No trailing newline at EOF — verifies SSE buffer flush + CRLF normalization.
        return makeSseResponse(
          [
            `data: ${JSON.stringify({
              choices: [
                {
                  delta: {
                    content:
                      'Let me check your files.<|DSML| calls><|DSML| invoke name="read_file"><|DSML| parameter name="path">src/helper.py</|DSML| parameter></|DSML| invoke></|DSML| calls>',
                  },
                },
              ],
            })}`,
          ],
          false
        );
      }
      return makeSseResponse([
        `data: ${JSON.stringify({
          choices: [{ delta: { content: 'Found `greet()` in [[src/helper.py]] line 1.' } }],
        })}`,
        'data: [DONE]',
      ]);
    }) as typeof fetch;

    try {
      let streamed = '';
      const result = await runDirectAgent({
        provider: 'deepseek',
        apiKey: 'test-key',
        model: 'deepseek-chat',
        baseUrl: 'https://api.example.com/v1',
        payload: {
          prompt: 'Check helper.py',
          projectFiles: [{ path: 'src/helper.py', language: 'python', content: 'def greet():\n    return "hi"\n' }],
          messages: [{ role: 'user', content: 'Check helper.py' }],
        },
        onDelta: (d) => {
          streamed += d;
        },
        onTool: (t) => seenTools.push(t),
      });

      assert.equal(callNum, 2);
      assert.equal(seenTools.length, 1);
      assert.match(result, /Let me check your files\.\n\nFound `greet\(\)`/);
      assert.equal(streamed, result);

      const step1Messages = seenBodies[1].messages as Array<{ role: string; content: string }>;
      const assistantHistory = step1Messages.find((m) => m.role === 'assistant');
      assert.ok(assistantHistory);
      assert.doesNotMatch(assistantHistory.content, /DSML|invoke|parameter/i);
      assert.equal(assistantHistory.content, 'Let me check your files.');
      const toolResultMsg = step1Messages.find(
        (m) => m.role === 'user' && m.content.includes('[read_file result]')
      );
      assert.ok(toolResultMsg);
      assert.match(toolResultMsg.content, /def greet\(\):/);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('echoes reasoning_content and forces synthesis when follow-up step returns empty text', async () => {
    const origFetch = globalThis.fetch;
    const seenBodies: Array<Record<string, unknown>> = [];
    let callNum = 0;

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      seenBodies.push(JSON.parse(String(init?.body || '{}')) as Record<string, unknown>);
      callNum += 1;
      if (callNum === 1) {
        return makeSseResponse([
          `data: ${JSON.stringify({
            choices: [
              {
                delta: {
                  reasoning_content: 'Need to read helper.py first.',
                  content: 'Inspecting helper.py.',
                  tool_calls: [
                    {
                      index: 0,
                      id: 'tc_1',
                      function: { name: 'read_file', arguments: '{"path":"src/helper.py"}' },
                    },
                  ],
                },
              },
            ],
          })}`,
          'data: [DONE]',
        ]);
      }
      if (callNum === 2) {
        // Simulates a follow-up step that ends empty after tools ran.
        return makeSseResponse(['data: [DONE]']);
      }
      return makeSseResponse([
        `data: ${JSON.stringify({
          choices: [{ delta: { content: 'Everything looks clean in [[src/helper.py]].' } }],
        })}`,
        'data: [DONE]',
      ]);
    }) as typeof fetch;

    try {
      const result = await runDirectAgent({
        provider: 'deepseek',
        apiKey: 'test-key',
        model: 'deepseek-reasoner',
        baseUrl: 'https://api.example.com/v1',
        payload: {
          prompt: 'Check helper.py',
          projectFiles: [{ path: 'src/helper.py', language: 'python', content: 'def greet():\n    return "hi"\n' }],
          messages: [{ role: 'user', content: 'Check helper.py' }],
        },
        onDelta: () => {},
      });

      assert.equal(callNum, 3);
      assert.match(result, /Inspecting helper\.py\.\n\nEverything looks clean/);

      const step1Messages = seenBodies[1].messages as Array<Record<string, unknown>>;
      const assistantMsg = step1Messages.find((m) => m.role === 'assistant');
      assert.equal(assistantMsg?.reasoning_content, 'Need to read helper.py first.');
      const toolMsg = step1Messages.find((m) => m.role === 'tool');
      assert.match(String(toolMsg?.content ?? ''), /def greet\(\):/);

      // Synthesis pass after native tool history keeps tools with tool_choice: 'none'.
      assert.equal(seenBodies[2].tool_choice, 'none');
      assert.ok(Array.isArray(seenBodies[2].tools));
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('preserves Gemini thoughtSignature and stops duplicate tool-call loops', async () => {
    const origFetch = globalThis.fetch;
    const seenBodies: Array<Record<string, unknown>> = [];
    let callNum = 0;

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      seenBodies.push(JSON.parse(String(init?.body || '{}')) as Record<string, unknown>);
      callNum += 1;
      if (callNum <= 2) {
        return makeSseResponse([
          `data: ${JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: { name: 'read_file', args: { path: 'src/helper.py' } },
                      thoughtSignature: 'sig_abc123',
                    },
                  ],
                },
              },
            ],
          })}`,
        ]);
      }
      return makeSseResponse([
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: 'Gemini synthesis complete for [[src/helper.py]].' }],
              },
            },
          ],
        })}`,
      ]);
    }) as typeof fetch;

    try {
      const result = await runDirectAgent({
        provider: 'gemini',
        apiKey: 'test-key',
        model: 'gemini-2.5-flash',
        payload: {
          prompt: 'Inspect helper.py',
          projectFiles: [{ path: 'src/helper.py', language: 'python', content: 'def greet():\n    return "hi"\n' }],
          messages: [{ role: 'user', content: 'Inspect helper.py' }],
        },
        onDelta: () => {},
      });

      assert.equal(callNum, 3);
      assert.match(result, /Gemini synthesis complete/);
      const step1Contents = seenBodies[1].contents as Array<{
        role: string;
        parts: Array<{ functionCall?: { name: string }; thoughtSignature?: string }>;
      }>;
      const modelCallPart = step1Contents.find((c) => c.role === 'model')?.parts?.[0];
      assert.equal(modelCallPart?.thoughtSignature, 'sig_abc123');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
