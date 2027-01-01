/**
 * @file tests/ide-robustness.test.ts
 * @description Comprehensive unit tests for .editorconfig resolution, .vscode/settings.json
 * parsing, multi-language project task detection, inline Git merge-conflict parsing/resolution,
 * large-file performance profiling, and multi-language shell run commands.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FileWithPath } from '../src/types.ts';
import {
  applyEditorConfigOnSave,
  parseEditorConfig,
  parseVsCodeProjectSettings,
  resolveEditorConfigForPath,
} from '../src/features/config/editorConfig.ts';
import { detectProjectTasks } from '../src/features/config/projectTasks.ts';
import {
  findMergeConflicts,
  resolveMergeConflictText,
} from '../src/features/editor/cm6/mergeConflictExtension.ts';
import {
  getEditorPerfProfile,
  LARGE_FILE_LINES,
} from '../src/features/editor/cm6/largeFileGuard.ts';
import { buildRunCommandForShell } from '../src/features/terminal/ptyCommandBus.ts';

function mkFile(path: string, content: string, language: FileWithPath['language'] = 'text'): FileWithPath {
  const name = path.split('/').pop() ?? path;
  const now = '2026-12-31T00:00:00.000Z';
  return { id: `id_${path}`, name, path, kind: 'file', parentId: null, language, content, createdAt: now, updatedAt: now };
}

describe('.editorconfig & .vscode/settings.json support', () => {
  it('parses root=true, globs, and resolves nested overrides top-down', () => {
    const rootCfg = [
      'root = true',
      '[*]',
      'indent_style = space',
      'indent_size = 2',
      'trim_trailing_whitespace = true',
      'insert_final_newline = true',
      '[*.py]',
      'indent_size = 4',
      '[Makefile]',
      'indent_style = tab',
      'tab_width = 8',
    ].join('\n');
    const nestedCfg = [
      '[*.ts]',
      'indent_size = 4',
    ].join('\n');

    const files = [
      mkFile('.editorconfig', rootCfg),
      mkFile('pkg/.editorconfig', nestedCfg),
      mkFile('src/app.js', ''),
      mkFile('pkg/mod.ts', ''),
      mkFile('scripts/run.py', ''),
      mkFile('Makefile', ''),
    ];

    assert.equal(parseEditorConfig(rootCfg).root, true);

    const js = resolveEditorConfigForPath('src/app.js', files);
    assert.equal(js.indentStyle, 'space');
    assert.equal(js.indentSize, 2);
    assert.equal(js.trimTrailingWhitespace, true);
    assert.equal(js.insertFinalNewline, true);

    const ts = resolveEditorConfigForPath('pkg/mod.ts', files);
    assert.equal(ts.indentSize, 4);
    assert.equal(ts.indentStyle, 'space');

    const py = resolveEditorConfigForPath('scripts/run.py', files);
    assert.equal(py.indentSize, 4);

    const mk = resolveEditorConfigForPath('Makefile', files);
    assert.equal(mk.indentStyle, 'tab');
    assert.equal(mk.tabWidth, 8);
  });

  it('applies trailing whitespace trim and final newline hygiene on save', () => {
    const res = applyEditorConfigOnSave('const a = 1;   \nconst b = 2;\t', {
      trimTrailingWhitespace: true,
      insertFinalNewline: true,
      endOfLine: 'lf',
    });
    assert.equal(res, 'const a = 1;\nconst b = 2;\n');
  });

  it('parses JSONC .vscode/settings.json safely', () => {
    const raw = `{
      // Editor defaults
      "editor.tabSize": 2,
      "editor.insertSpaces": true,
      "editor.wordWrap": "on",
      "editor.fontSize": 14,
      "editor.formatOnSave": true,
      "files.exclude": {
        "**/node_modules": true,
        "dist": false,
      },
    }`;
    const parsed = parseVsCodeProjectSettings(raw);
    assert.equal(parsed.tabSize, 2);
    assert.equal(parsed.insertSpaces, true);
    assert.equal(parsed.wordWrap, true);
    assert.equal(parsed.fontSize, 14);
    assert.equal(parsed.formatOnSave, true);
    assert.deepEqual(parsed.excludeGlobs, ['**/node_modules']);
  });
});

describe('Language-agnostic project task detection', () => {
  it('detects npm, Cargo, Python, Go, Makefile, and custom tasks.json entries', () => {
    const files = [
      mkFile('package.json', JSON.stringify({ scripts: { dev: 'vite', test: 'node --test', build: 'vite build' } }), 'json'),
      mkFile('Cargo.toml', '[package]\nname = "demo"\n', 'text'),
      mkFile('pyproject.toml', '[tool.ruff]\nline-length = 100\n[tool.mypy]\nstrict = true\n', 'text'),
      mkFile('go.mod', 'module example.com/demo\n', 'text'),
      mkFile('Makefile', '.PHONY: all test\nall:\n\techo hi\ntest:\n\techo test\n', 'text'),
      mkFile('.mindforge/tasks.json', '{ "tasks": [ { "label": "Deploy", "command": "npm run deploy", "group": "build" } ] }', 'json'),
    ];
    const tasks = detectProjectTasks(files);
    assert.equal(tasks[0].label, 'Deploy');
    assert.ok(tasks.some((t) => t.label === 'npm: dev' && t.group === 'dev'));
    assert.ok(tasks.some((t) => t.label === 'npm: test' && t.group === 'test'));
    assert.ok(tasks.some((t) => t.label === 'cargo: build'));
    assert.ok(tasks.some((t) => t.label === 'python: ruff check'));
    assert.ok(tasks.some((t) => t.label === 'python: mypy'));
    assert.ok(tasks.some((t) => t.label === 'go: test ./...'));
    assert.ok(tasks.some((t) => t.label === 'make: test'));
    assert.ok(!tasks.some((t) => t.label === 'make: .PHONY'));
  });
});

describe('Inline Git merge conflict parser & resolver', () => {
  it('parses standard and diff3 conflict markers and resolves current/incoming/both', () => {
    const doc = [
      'const a = 1;',
      '<<<<<<< HEAD',
      'const b = "current";',
      '=======',
      'const b = "incoming";',
      '>>>>>>> feature/x',
      'const c = 3;',
    ].join('\n');

    const blocks = findMergeConflicts(doc);
    assert.equal(blocks.length, 1);
    assert.equal(blocks[0].startLine, 2);
    assert.equal(blocks[0].sepLine, 4);
    assert.equal(blocks[0].endLine, 6);

    assert.equal(
      resolveMergeConflictText(doc, blocks[0], 'current'),
      'const a = 1;\nconst b = "current";\nconst c = 3;'
    );
    assert.equal(
      resolveMergeConflictText(doc, blocks[0], 'incoming'),
      'const a = 1;\nconst b = "incoming";\nconst c = 3;'
    );
    assert.equal(
      resolveMergeConflictText(doc, blocks[0], 'both'),
      'const a = 1;\nconst b = "current";\nconst b = "incoming";\nconst c = 3;'
    );

    const diff3 = [
      '<<<<<<< ours',
      'x = 1',
      '||||||| base',
      'x = 0',
      '=======',
      'x = 2',
      '>>>>>>> theirs',
    ].join('\n');
    const d3Blocks = findMergeConflicts(diff3);
    assert.equal(d3Blocks.length, 1);
    assert.equal(d3Blocks[0].baseLine, 3);
    assert.equal(resolveMergeConflictText(diff3, d3Blocks[0], 'current'), 'x = 1');
    assert.equal(resolveMergeConflictText(diff3, d3Blocks[0], 'incoming'), 'x = 2');
  });
});

describe('Large-file performance guard & multi-language run commands', () => {
  it('classifies normal, large, and huge documents accurately', () => {
    assert.equal(getEditorPerfProfile('hello\nworld\n').tier, 'normal');
    assert.equal(getEditorPerfProfile('x\n'.repeat(LARGE_FILE_LINES + 50)).tier, 'large');
    const large = getEditorPerfProfile('x\n'.repeat(LARGE_FILE_LINES + 50));
    assert.equal(large.enableInlineMarkup, false);
    assert.equal(large.enableLiveDiagnostics, true);
    const huge = getEditorPerfProfile('a'.repeat(2_100_000));
    assert.equal(huge.tier, 'huge');
    assert.equal(huge.enableLiveDiagnostics, false);
    assert.equal(huge.enableMergeConflictLens, false);
  });

  it('builds run commands for Go, Lua, Ruby, C, and C++ in addition to Python/TS/JS/Rust', () => {
    assert.equal(buildRunCommandForShell({ relPath: 'main.go', language: 'text', profileId: 'bash' }), 'go run "main.go"');
    assert.equal(buildRunCommandForShell({ relPath: 'script.lua', language: 'lua', profileId: 'bash' }), 'lua "script.lua"');
    assert.equal(buildRunCommandForShell({ relPath: 'app.rb', language: 'text', profileId: 'bash' }), 'ruby "app.rb"');
    assert.equal(buildRunCommandForShell({ relPath: 'main.c', language: 'text', profileId: 'bash' }), 'cc "main.c" -o a.out && ./a.out');
    assert.equal(buildRunCommandForShell({ relPath: 'main.cpp', language: 'text', profileId: 'bash' }), 'c++ -std=c++17 "main.cpp" -o a.out && ./a.out');
  });
});
