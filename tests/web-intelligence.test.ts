import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getCodeCompletions } from '../src/features/editor/utils/completionEngine';
import { getBuiltinHoverInfo } from '../src/features/editor/utils/builtinHover';

const EMPTY_PLUGINS = new Set<string>();

describe('Web Intelligence (HTML, CSS, Inline Style & Emmet)', () => {
  it('completes HTML tags including <style>, bare style, and smart </ closing tags', () => {
    const tagRes = getCodeCompletions('<sty', 4, 'html', [], EMPTY_PLUGINS, false);
    assert.ok(tagRes, 'expected <sty completion');
    assert.equal(tagRes.items[0]?.label, '<style>');
    assert.ok(tagRes.items[0]?.insertText.includes('</style>'));

    const bareRes = getCodeCompletions('style', 5, 'html', [], EMPTY_PLUGINS, false);
    assert.ok(bareRes, 'expected bare style completion');
    assert.ok(bareRes.items.some((i) => i.insertText.includes('<style>')));

    const closeBuf = '<div><section><p>Hi</p></';
    const closeRes = getCodeCompletions(closeBuf, closeBuf.length, 'html', [], EMPTY_PLUGINS, false);
    assert.ok(closeRes, 'expected smart </ closing tag completion');
    assert.equal(closeRes.items[0]?.label, '</section>');
  });

  it('completes HTML attributes and attribute values', () => {
    const attrBuf = '<div st';
    const attrRes = getCodeCompletions(attrBuf, attrBuf.length, 'html', [], EMPTY_PLUGINS, false);
    assert.ok(attrRes, 'expected style attribute completion');
    assert.equal(attrRes.items[0]?.label, 'style');
    assert.equal(attrRes.items[0]?.insertText, 'style=""');

    const valBuf = '<input type="em';
    const valRes = getCodeCompletions(valBuf, valBuf.length, 'html', [], EMPTY_PLUGINS, false);
    assert.ok(valRes, 'expected input type value completion');
    assert.equal(valRes.items[0]?.label, 'email');
  });

  it('provides full CSS property and value completions inside style="..." and <style> blocks', () => {
    const inlineProp = '<div style="back';
    const inlinePropRes = getCodeCompletions(inlineProp, inlineProp.length, 'html', [], EMPTY_PLUGINS, false);
    assert.ok(inlinePropRes, 'expected CSS property completion inside style="..."');
    assert.ok(inlinePropRes.items.some((i) => i.label === 'background-color'));

    const inlineVal = '<div style="display: f';
    const inlineValRes = getCodeCompletions(inlineVal, inlineVal.length, 'html', [], EMPTY_PLUGINS, false);
    assert.ok(inlineValRes, 'expected CSS value completion inside style="..."');
    assert.equal(inlineValRes.items[0]?.label, 'flex');

    const styleBlock = '<style>\n  .card {\n    justify-content: s';
    const styleValRes = getCodeCompletions(styleBlock, styleBlock.length, 'html', [], EMPTY_PLUGINS, false);
    assert.ok(styleValRes, 'expected CSS value completion inside <style>');
    assert.ok(styleValRes.items.some((i) => i.label === 'space-between'));
  });

  it('expands Emmet abbreviations with text, attributes, and $ numbering', () => {
    const emmetBuf = 'ul.nav>li.item{Link $}*2';
    const emmetRes = getCodeCompletions(emmetBuf, emmetBuf.length, 'html', [], EMPTY_PLUGINS, false);
    assert.ok(emmetRes, 'expected Emmet completion');
    const out = emmetRes.items[0]?.insertText ?? '';
    assert.ok(out.includes('<ul class="nav">'));
    assert.ok(out.includes('<li class="item">Link 1</li>'));
    assert.ok(out.includes('<li class="item">Link 2</li>'));
  });

  it('provides built-in hover docs for HTML tags, attributes, CSS properties, JS APIs, and Python builtins', () => {
    const html = '<section class="hero" data-id="1" style="display: flex"></section>';
    const tagHover = getBuiltinHoverInfo(html, html.indexOf('section') + 2, 'html');
    assert.ok(tagHover?.text.includes('<section>'));

    const attrHover = getBuiltinHoverInfo(html, html.indexOf('class') + 1, 'html');
    assert.ok(attrHover?.text.includes('HTML Attribute'));

    const dataHover = getBuiltinHoverInfo(html, html.indexOf('data-id') + 2, 'html');
    assert.ok(dataHover?.text.includes('Custom Data Attribute'));

    const cssHover = getBuiltinHoverInfo(html, html.indexOf('display') + 1, 'html');
    assert.ok(cssHover?.text.includes('CSS Property'));

    const jsHover = getBuiltinHoverInfo('document.querySelector("div")', 10, 'javascript');
    assert.ok(jsHover?.text.includes('querySelector'));

    const pyHover = getBuiltinHoverInfo('len(items)', 1, 'python');
    assert.ok(pyHover?.text.includes('Python Built-in'));
  });
});
