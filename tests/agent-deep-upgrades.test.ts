/**
 * @file tests/agent-deep-upgrades.test.ts
 * @description Tests for durable suggestion checkpoints, post-apply diagnostic verification,
 * active editor selection attachment, and slash command parsing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearSuggestionCheckpoints,
  getSuggestionCheckpoint,
  listSuggestionCheckpoints,
  recordSuggestionCheckpoint,
  removeSuggestionCheckpoint,
} from '../src/features/agent/suggestionCheckpointStore';
import {
  formatDiagnosticDeltaLabel,
  verifySuggestionPatch,
} from '../src/features/agent/verifySuggestionPatch';
import {
  matchSlashCommands,
  parseLeadingSlashCommand,
} from '../src/features/agent/slashCommands';
import { buildAttachedContextBlock } from '../src/features/agent/contextAttachment';
import {
  getEditorSelectionSnapshot,
  setEditorSelectionSnapshot,
} from '../src/features/agent/editorSelectionStore';

test('suggestionCheckpointStore persists, retrieves, lists, and removes checkpoints', () => {
  clearSuggestionCheckpoints();
  recordSuggestionCheckpoint({
    key: 'k1',
    fileId: 'f1',
    filePath: 'src/index.ts',
    title: 'Fix typo',
    prevContent: 'const x = 1;',
    nextContent: 'const x = 2;',
    appliedAt: 1000,
  });
  recordSuggestionCheckpoint({
    key: 'k2',
    fileId: 'f2',
    filePath: 'package.json',
    title: 'Add comma',
    prevContent: '{"a": 1 "b": 2}',
    nextContent: '{"a": 1, "b": 2}',
    appliedAt: 2000,
  });

  assert.equal(getSuggestionCheckpoint('k1')?.prevContent, 'const x = 1;');
  const listed = listSuggestionCheckpoints();
  assert.equal(listed.length, 2);
  assert.equal(listed[0].key, 'k2');

  const removed = removeSuggestionCheckpoint('k1');
  assert.equal(removed?.fileId, 'f1');
  assert.equal(getSuggestionCheckpoint('k1'), null);
  clearSuggestionCheckpoints();
});

test('verifySuggestionPatch detects resolved JSON errors and newly introduced errors', () => {
  const fixedDelta = verifySuggestionPatch({
    file: { path: 'package.json', language: 'json' },
    prevContent: '{\n  "name": "demo"\n  "version": "1.0.0"\n}',
    nextContent: '{\n  "name": "demo",\n  "version": "1.0.0"\n}',
  });
  assert.ok(fixedDelta.errorDelta < 0);
  const fixedLabel = formatDiagnosticDeltaLabel(fixedDelta);
  assert.equal(fixedLabel.tone, 'good');
  assert.ok(fixedLabel.text.includes('fixed'));

  const brokenDelta = verifySuggestionPatch({
    file: { path: 'package.json', language: 'json' },
    prevContent: '{\n  "name": "demo",\n  "version": "1.0.0"\n}',
    nextContent: '{\n  "name": "demo",\n  "version": "1.0.0",\n}',
  });
  assert.ok(brokenDelta.errorDelta > 0);
  assert.ok(brokenDelta.topNewIssues.length > 0);
  const brokenLabel = formatDiagnosticDeltaLabel(brokenDelta);
  assert.equal(brokenLabel.tone, 'bad');
  assert.ok(brokenLabel.text.includes('new error'));
});

test('slashCommands filters interactively and parses commands with arguments', () => {
  assert.ok(matchSlashCommands('/').length >= 5);
  assert.deepEqual(
    matchSlashCommands('/fi').map((c) => c.id),
    ['fix']
  );
  assert.equal(matchSlashCommands('hello /fix').length, 0);
  assert.equal(matchSlashCommands('/fix something').length, 0);

  const parsedFix = parseLeadingSlashCommand('/fix missing comma', 'package.json');
  assert.ok(parsedFix);
  assert.equal(parsedFix.command.id, 'fix');
  assert.equal(parsedFix.command.preferredMode, 'edit');
  assert.ok(parsedFix.prompt.includes('package.json'));
  assert.ok(parsedFix.prompt.includes('missing comma'));

  const parsedClear = parseLeadingSlashCommand('/clear', null);
  assert.equal(parsedClear?.command.id, 'clear');
  assert.equal(parseLeadingSlashCommand('normal prompt', 'a.ts'), null);
});

test('editorSelectionStore and buildAttachedContextBlock include selected lines cleanly', () => {
  setEditorSelectionSnapshot({
    filePath: 'src/math.ts',
    startLine: 10,
    endLine: 14,
    text: 'export function add(a: number, b: number) {\n  return a + b;\n}',
  });
  const snap = getEditorSelectionSnapshot();
  assert.ok(snap);
  assert.equal(snap.filePath, 'src/math.ts');

  const block = buildAttachedContextBlock({
    includeSelection: true,
    selectionSnapshot: snap,
    includeProblems: false,
    problemsReport: null,
    includeTerminal: false,
    terminalSnapshot: null,
  });
  assert.ok(block.includes('Attached Editor Selection (src/math.ts:L10–L14)'));
  assert.ok(block.includes('```ts'));
  assert.ok(block.includes('return a + b;'));
  setEditorSelectionSnapshot(null);
});
