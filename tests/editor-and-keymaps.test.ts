import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  applyLspTextEdits,
  computeMinimalChange,
  lspLineColToOffset,
} from '../src/features/editor/cm6/editorDiff';
import {
  DEFAULT_KEYBINDINGS,
  findDuplicateKeybinding,
  formatKeyComboDisplay,
  normalizeKeyCombo,
} from '../src/features/settings/utils/settingsKeybindings';
import { COMMAND_CATALOG } from '../src/utils/commands';

describe('CM6 minimal diff-hunk helper', () => {
  it('returns null when previous and next text are identical', () => {
    assert.equal(computeMinimalChange('const x = 1;', 'const x = 1;'), null);
  });

  it('computes single-slice insertion, deletion, and middle replacement', () => {
    const ins = computeMinimalChange('hello world', 'hello brave world');
    assert.deepEqual(ins, { from: 6, to: 6, insert: 'brave ' });

    const del = computeMinimalChange('hello brave world', 'hello world');
    assert.deepEqual(del, { from: 6, to: 12, insert: '' });

    const rep = computeMinimalChange('function foo() { return 1; }', 'function bar() { return 1; }');
    assert.deepEqual(rep, { from: 9, to: 12, insert: 'bar' });
  });

  it('handles multi-line edits identically to full replacement', () => {
    const prev = 'def run():\n    old_val = 1\n    return old_val\n';
    const next = 'def run():\n    new_val = 1\n    return new_val\n';
    const change = computeMinimalChange(prev, next);
    assert.ok(change);
    const applied = prev.slice(0, change.from) + change.insert + prev.slice(change.to);
    assert.equal(applied, next);
    assert.ok(change.to - change.from < prev.length);
  });
});

describe('LSP TextEdit applier (Rename Symbol)', () => {
  it('converts 1-based line and column coordinates and clamps safely', () => {
    const src = 'alpha\nbeta\ngamma';
    assert.equal(lspLineColToOffset(src, 1, 1), 0);
    assert.equal(lspLineColToOffset(src, 2, 1), 6);
    assert.equal(lspLineColToOffset(src, 2, 3), 8);
    assert.equal(lspLineColToOffset(src, 99, 5), src.length);
  });

  it('applies multiple symbol rename edits safely in reverse order', () => {
    const src = 'const count = 1;\nconsole.log(count);\nreturn count + 1;\n';
    const renamed = applyLspTextEdits(src, [
      { startLine: 1, startCol: 7, endLine: 1, endCol: 12, newText: 'totalCount' },
      { startLine: 2, startCol: 13, endLine: 2, endCol: 18, newText: 'totalCount' },
      { startLine: 3, startCol: 8, endLine: 3, endCol: 13, newText: 'totalCount' },
    ]);
    assert.equal(
      renamed,
      'const totalCount = 1;\nconsole.log(totalCount);\nreturn totalCount + 1;\n'
    );
  });

  it('skips overlapping edits without corrupting text', () => {
    const src = 'abcdef';
    const out = applyLspTextEdits(src, [
      { startLine: 1, startCol: 1, endLine: 1, endCol: 4, newText: 'XYZ' },
      { startLine: 1, startCol: 2, endLine: 1, endCol: 5, newText: 'NO' },
    ]);
    assert.equal(out, 'aNOef');
  });
});

describe('Dynamic keybindings & command catalog', () => {
  it('includes customizable renameSymbol (F2) with zero default key collisions', () => {
    const renameKb = DEFAULT_KEYBINDINGS.find((k) => k.id === 'renameSymbol');
    assert.ok(renameKb, 'Expected renameSymbol in DEFAULT_KEYBINDINGS');
    assert.equal(renameKb.keys, 'f2');
    assert.equal(formatKeyComboDisplay(renameKb.keys), 'F2');

    for (const kb of DEFAULT_KEYBINDINGS) {
      const dup = findDuplicateKeybinding(DEFAULT_KEYBINDINGS, kb.id, kb.keys);
      assert.equal(dup, null, `Duplicate key "${kb.keys}" between ${kb.id} and ${dup?.id}`);
    }
  });

  it('normalizes shifted and platform modifier aliases cleanly', () => {
    assert.equal(normalizeKeyCombo('Cmd + Shift + P'), 'ctrl+shift+p');
    assert.equal(normalizeKeyCombo('Option + T'), 'alt+t');
    assert.equal(normalizeKeyCombo('Ctrl + Shift + /'), 'ctrl+?');
  });

  it('documents :rn / :renamesymbol without colliding with :rename file command', () => {
    const rn = COMMAND_CATALOG.find((c) => c.cmd === 'rn');
    const fileRename = COMMAND_CATALOG.find((c) => c.cmd === 'r');
    assert.ok(rn);
    assert.ok(rn.aliases?.includes('renamesymbol'));
    assert.ok(fileRename?.aliases?.includes('rename'));
  });
});
