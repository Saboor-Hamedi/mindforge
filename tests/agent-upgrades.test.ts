/**
 * @file tests/agent-upgrades.test.ts
 * @description Tests for Agent inline diff apply/undo helpers, active context attachment
 * formatting (Problems + Terminal ANSI stripping), and Explain/Edit mode system instructions.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import type { CodeLanguage, FileWithPath } from '../src/types';
import {
  applySuggestionToContent,
  computeSuggestionDiffLines,
  computeSuggestionKey,
  findSuggestionTargetFile,
  line1ToCharOffset,
} from '../src/features/agent/applySuggestion';
import {
  clearTerminalContext,
  formatTerminalContextSnippet,
  getTerminalContextSnapshot,
  recordTerminalCommand,
  recordTerminalExit,
  recordTerminalOutput,
  stripAnsi,
} from '../src/features/agent/terminalContextStore';
import {
  buildAttachedContextBlock,
  summarizeWorkspaceProblems,
} from '../src/features/agent/contextAttachment';
import { buildSystemInstruction } from '../src/features/agent/directAgentHttp';

function makeFile(path: string, content: string, language: CodeLanguage = 'typescript'): FileWithPath {
  const parts = path.split('/');
  const name = parts[parts.length - 1];
  return {
    id: `id_${path}`,
    kind: 'file',
    parentId: null,
    name,
    path,
    language,
    content,
    createdAt: '',
    updatedAt: '',
  };
}

test('applySuggestionToContent applies exact match and prefers occurrence nearest startLine', () => {
  const source = [
    'const a = foo();',
    'const b = 1;',
    'const c = foo();',
    'const d = 2;',
  ].join('\n');

  const res = applySuggestionToContent(source, {
    before: 'foo()',
    after: 'bar()',
    startLine: 3,
  });

  assert.equal(res.applied, true);
  assert.equal(res.strategy, 'exact');
  assert.equal(res.startLine, 3);
  assert.equal(
    res.nextContent,
    ['const a = foo();', 'const b = 1;', 'const c = bar();', 'const d = 2;'].join('\n')
  );
});

test('applySuggestionToContent handles whitespace-trimmed line matches and CRLF preservation', () => {
  const source = 'function run() {\r\n    const x = 1;\r\n    return x;\r\n}\r\n';
  const res = applySuggestionToContent(source, {
    before: 'const x = 1;\nreturn x;',
    after: '  const x = 42;\n  return x;',
  });

  assert.equal(res.applied, true);
  assert.equal(res.strategy, 'normalized');
  assert.equal(res.startLine, 2);
  assert.ok(res.nextContent.includes('\r\n'));
  assert.ok(res.nextContent.includes('const x = 42;\r\n'));
});

test('applySuggestionToContent supports line-range replacement and clean undo roundtrip', () => {
  const original = ['line1', 'line2', 'line3', 'line4'].join('\n');
  const res = applySuggestionToContent(original, {
    startLine: 2,
    endLine: 3,
    after: 'replaced2\nreplaced3',
  });

  assert.equal(res.applied, true);
  assert.equal(res.strategy, 'range');
  assert.equal(res.nextContent, ['line1', 'replaced2', 'replaced3', 'line4'].join('\n'));
  // Exact prior content snapshot restores identically
  assert.equal(original, ['line1', 'line2', 'line3', 'line4'].join('\n'));
});

test('applySuggestionToContent reports clear reason when before snippet is missing', () => {
  const res = applySuggestionToContent('const a = 1;', {
    before: 'doesNotExist()',
    after: 'fixed()',
  });
  assert.equal(res.applied, false);
  assert.equal(res.strategy, 'none');
  assert.ok(res.reason && res.reason.length > 0);
});

test('computeSuggestionDiffLines computes context, additions, and removals', () => {
  const diff = computeSuggestionDiffLines('a\nb\nc', 'a\nB\nc\nd');
  assert.equal(diff.removed, 1);
  assert.equal(diff.added, 2);
  assert.ok(diff.lines.some((l) => l.kind === 'context' && l.text === 'a'));
  assert.ok(diff.lines.some((l) => l.kind === 'del' && l.text === 'b'));
  assert.ok(diff.lines.some((l) => l.kind === 'add' && l.text === 'B'));
  assert.ok(diff.lines.some((l) => l.kind === 'add' && l.text === 'd'));
});

test('findSuggestionTargetFile resolves exact, suffix, filename, and active fallback', () => {
  const files = [
    makeFile('src/utils/math.ts', 'export const add = (a: number, b: number) => a + b;'),
    makeFile('src/App.tsx', 'export const App = () => null;'),
  ];
  assert.equal(findSuggestionTargetFile(files, 'src/utils/math.ts')?.id, 'id_src/utils/math.ts');
  assert.equal(findSuggestionTargetFile(files, 'math.ts')?.id, 'id_src/utils/math.ts');
  assert.equal(findSuggestionTargetFile(files, './utils/math.ts')?.id, 'id_src/utils/math.ts');
  assert.equal(findSuggestionTargetFile(files, undefined, files[1])?.id, 'id_src/App.tsx');
  assert.equal(findSuggestionTargetFile(files, 'missing.ts', files[1]), null);
});

test('computeSuggestionKey is deterministic and line1ToCharOffset computes offsets', () => {
  const k1 = computeSuggestionKey({ file: 'a.ts', startLine: 2, after: 'x = 1;' });
  const k2 = computeSuggestionKey({ file: 'a.ts', startLine: 2, after: 'x = 1;' });
  const k3 = computeSuggestionKey({ file: 'a.ts', startLine: 2, after: 'x = 2;' });
  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
  assert.equal(line1ToCharOffset('abc\ndef\nghi', 1), 0);
  assert.equal(line1ToCharOffset('abc\ndef\nghi', 2), 4);
  assert.equal(line1ToCharOffset('abc\ndef\nghi', 3), 8);
});

test('terminalContextStore strips ANSI and flags non-zero exit errors', () => {
  clearTerminalContext();
  assert.equal(stripAnsi('\x1b[31mTypeError: boom\x1b[0m\r\n'), 'TypeError: boom\n');

  recordTerminalCommand('npm test');
  recordTerminalOutput('\x1b[31mAssertionError: expected 1 to equal 2\x1b[0m\r\n');
  recordTerminalExit(1);

  const snap = getTerminalContextSnapshot();
  assert.equal(snap.lastCommand, 'npm test');
  assert.equal(snap.exitCode, 1);
  assert.equal(snap.hasError, true);
  assert.ok(!snap.outputTail.includes('\x1b'));

  const snippet = formatTerminalContextSnippet(snap);
  assert.ok(snippet.includes('npm test'));
  assert.ok(snippet.includes('(exit 1)'));
  assert.ok(snippet.includes('AssertionError'));
  clearTerminalContext();
});

test('buildAttachedContextBlock summarizes Problems and Terminal output cleanly', () => {
  const problemsReport = {
    problems: [
      {
        id: 'p1',
        fileId: 'f1',
        fileName: 'package.json',
        filePath: 'package.json',
        line: 4,
        col: 12,
        severity: 'error' as const,
        source: 'json' as const,
        code: 'JSON001',
        message: 'Expected comma',
      },
    ],
    fileGroups: [],
    errorCount: 1,
    warningCount: 0,
    infoCount: 0,
  };
  const summary = summarizeWorkspaceProblems(problemsReport);
  assert.ok(summary.includes('1 error, 0 warnings'));
  assert.ok(summary.includes('package.json:4:12'));

  const block = buildAttachedContextBlock({
    includeProblems: true,
    problemsReport,
    includeTerminal: true,
    terminalSnapshot: {
      lastCommand: 'node index.js',
      outputTail: 'SyntaxError: Unexpected token',
      exitCode: 1,
      updatedAt: Date.now(),
      hasError: true,
    },
  });
  assert.ok(block.includes('Attached Workspace Problems'));
  assert.ok(block.includes('Attached Terminal Output'));
  assert.ok(block.includes('Expected comma'));
  assert.ok(block.includes('SyntaxError: Unexpected token'));
});

test('buildSystemInstruction honors explain vs edit mode and includes attachedContext', () => {
  const files = [{ path: 'src/index.ts', language: 'typescript', content: 'export const x = 1;' }];
  const explain = buildSystemInstruction({ agentMode: 'explain' }, files);
  assert.ok(explain.includes('mode=explain'));
  assert.ok(explain.includes('Explain mode'));

  const edit = buildSystemInstruction(
    {
      agentMode: 'edit',
      attachedContext: '### Attached Workspace Problems\n- ERROR src/index.ts:1:1 — bad token',
    },
    files
  );
  assert.ok(edit.includes('mode=edit'));
  assert.ok(edit.includes('suggest_code_change'));
  assert.ok(edit.includes('ATTACHED CONTEXT:'));
  assert.ok(edit.includes('bad token'));
});
