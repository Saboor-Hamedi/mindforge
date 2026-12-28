import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createInlineToolCallFilter,
  extractInlineToolCalls,
  parseInlineToolCalls,
} from '../src/features/agent/inlineToolCalls';

const DSML_SAMPLE =
  '<｜｜DSML｜｜ calls> <｜｜DSML｜｜ invoke name="search_brain"> <｜｜DSML｜｜ parameter name="query">run debugger terminal keymap init.lua shortcut</｜｜ parameter> </｜｜ invoke> </｜｜ calls>';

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
});
