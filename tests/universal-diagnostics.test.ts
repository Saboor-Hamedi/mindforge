/**
 * @file tests/universal-diagnostics.test.ts
 * @description Tests live VS Code-style diagnostics for JSON / package.json, JSONC,
 * Lua / init.lua, JS/TS, CSS, HTML, YAML, and TOML.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeCssCode,
  analyzeHtmlCode,
  analyzeJsonCode,
  analyzeJsTsCode,
  analyzeLuaCode,
  analyzeTomlCode,
  analyzeYamlCode,
} from '../src/features/editor/utils/universalDiagnostics.ts';

describe('JSON & package.json diagnostics', () => {
  it('catches missing comma, trailing comma, unquoted key, missing colon, and duplicate keys', () => {
    const broken = [
      '{',
      '  "name": "demo"',
      '  "version": "1.0.0",',
      '  scripts: { "dev": "vite", },',
      '  "name": "dup"',
      '}',
    ].join('\n');
    const diags = analyzeJsonCode(broken, 'package.json');
    assert.ok(diags.some((d) => d.code === 'JSON-COMMA' && d.line === 2));
    assert.ok(diags.some((d) => d.code === 'JSON-KEY-QUOTE' && d.line === 4));
    assert.ok(diags.some((d) => d.code === 'JSON-TRAILING-COMMA' && d.line === 4));
    assert.ok(diags.some((d) => d.code === 'JSON-DUP-KEY' && d.line === 5));
  });

  it('flags package.json typos and non-string script entries', () => {
    const typoPkg = JSON.stringify({ name: 'app', script: { dev: 'vite' }, dependecies: {} }, null, 2);
    const diags = analyzeJsonCode(typoPkg, 'package.json');
    assert.ok(diags.some((d) => d.code === 'PKG-TYPO' && d.message.includes('"scripts"')));
    assert.ok(diags.some((d) => d.code === 'PKG-TYPO' && d.message.includes('"dependencies"')));

    const badScript = JSON.stringify({ name: 'app', scripts: { dev: 123 } }, null, 2);
    const sDiags = analyzeJsonCode(badScript, 'package.json');
    assert.ok(sDiags.some((d) => d.severity === 'error' && d.message.includes('must be a string')));
  });

  it('allows comments and trailing commas in JSONC files like tsconfig.json', () => {
    const tsconfig = [
      '{',
      '  // Compiler options',
      '  "compilerOptions": {',
      '    "strict": true,',
      '  },',
      '}',
    ].join('\n');
    const diags = analyzeJsonCode(tsconfig, 'tsconfig.json');
    assert.equal(diags.filter((d) => d.severity === 'error').length, 0);
  });
});

describe('Lua / init.lua live diagnostics', () => {
  it('catches typos, unknown methods, invalid bare lines, and block mismatches immediately', () => {
    const broken = [
      'vim.op.number = true',
      'minforge.them = "nord"',
      'mindforge.unknownMethod()',
      'if x === 1 then',
      'garbage line here',
    ].join('\n');
    const diags = analyzeLuaCode(broken, '.mindforge/init.lua');
    assert.ok(diags.some((d) => d.message.includes('vim.opt')));
    assert.ok(diags.some((d) => d.message.includes('mindforge')));
    assert.ok(diags.some((d) => d.message.includes('unknownMethod')));
    assert.ok(diags.some((d) => d.message.includes('===')));
    assert.ok(diags.some((d) => d.message.includes('Invalid Lua syntax')));
    assert.ok(diags.some((d) => d.message.includes('missing "end"')));
  });
});

describe('JS/TS, CSS, HTML, YAML & TOML diagnostics', () => {
  it('catches JS/TS keyword typos, console.lg, uninitialized const, and unclosed braces', () => {
    const js = [
      'funtion demo() {',
      '  const x;',
      '  console.lg("hi");',
    ].join('\n');
    const diags = analyzeJsTsCode(js, true);
    assert.ok(diags.some((d) => d.message.includes('"function"')));
    assert.ok(diags.some((d) => d.message.includes('initialized')));
    assert.ok(diags.some((d) => d.message.includes('console.log')));
    assert.ok(diags.some((d) => d.message.includes('Unclosed "{"')));
  });

  it('catches CSS missing semicolons, HTML mismatched tags, YAML tabs, and TOML errors', () => {
    assert.ok(analyzeCssCode('.a {\n  color: red\n  display: block;\n}').some((d) => d.message.includes('semicolon')));
    assert.ok(analyzeHtmlCode('<div><span>hello</div>').some((d) => d.message.includes('Mismatched')));
    assert.ok(analyzeYamlCode('\tfoo:bar').some((d) => d.message.includes('tabs')));
    assert.ok(analyzeTomlCode('[package\nname = "demo"\n[package]\n').some((d) => d.message.includes('Unclosed')));
  });
});
