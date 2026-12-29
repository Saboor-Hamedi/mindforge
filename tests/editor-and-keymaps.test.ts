import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { EditorState } from '@codemirror/state';
import { codeFolding, foldEffect } from '@codemirror/language';
import {
  applyLspTextEdits,
  computeMinimalChange,
  expandLineRangeForFolds,
  getLinewiseDeleteRange,
  lspLineColToOffset,
} from '../src/features/editor/cm6/editorDiff';
import { createInitialVimState, handleVimKey } from '../src/utils/vimEngine';
import {
  inlineDiagnosticsDecorations,
  setDiagnosticsEffect,
  setVisualLinesEffect,
  visualLinesDecorations,
} from '../src/features/editor/cm6/cmExtensions';
import { EditorView } from '@codemirror/view';
import {
  DEFAULT_KEYBINDINGS,
  findDuplicateKeybinding,
  formatKeyComboDisplay,
  normalizeKeyCombo,
} from '../src/features/settings/utils/settingsKeybindings';
import { COMMAND_CATALOG } from '../src/utils/commands';
import { getCodeCompletions, isPythonImportLine } from '../src/utils/completionEngine';
import { getEmmetCompletion } from '../src/features/editor/utils/smartIntelligence';
import { computeFrecencyScore } from '../src/utils/frecency';
import { resolveSignatureAtLine } from '../src/features/editor/utils/signatureHelp';
import { formatCss, formatHtml, formatJson } from '../src/features/editor/utils/webFormatter';
import {
  getOverlayDepth,
  hasOpenOverlay,
  isTopOverlay,
  popOverlay,
  pushOverlay,
} from '../src/utils/overlayStack';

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

describe('Folded Visual-Line selection and deletion', () => {
  it('expands line range across folded blocks so V + d deletes every folded line', () => {
    const doc = [
      'const top = 1;',
      'function demo() {',
      '  const a = 1;',
      '  const b = 2;',
      '  return a + b;',
      '}',
      'const bottom = 2;',
    ].join('\n');

    let state = EditorState.create({ doc, extensions: [codeFolding()] });
    const foldFrom = state.doc.line(2).to;
    const foldTo = state.doc.line(6).to;
    state = state.update({ effects: foldEffect.of({ from: foldFrom, to: foldTo }) }).state;

    // Selecting just the folded header line (line 2) expands to lines 2..6
    const expanded = expandLineRangeForFolds(state, 2, 2);
    assert.equal(expanded.hasFolds, true);
    assert.equal(expanded.startLine, 2);
    assert.equal(expanded.endLine, 6);

    const del = getLinewiseDeleteRange(state, expanded.startLine, expanded.endLine);
    const nextDoc = doc.slice(0, del.from) + doc.slice(del.to);
    assert.equal(nextDoc, 'const top = 1;\nconst bottom = 2;');
  });

  it('expands multi-line selection touching a folded block and handles EOF cleanly', () => {
    const doc = [
      'const keep = 0;',
      'const start = 1;',
      'function tail() {',
      '  return 42;',
      '}',
    ].join('\n');

    let state = EditorState.create({ doc, extensions: [codeFolding()] });
    state = state.update({
      effects: foldEffect.of({ from: state.doc.line(3).to, to: state.doc.line(5).to }),
    }).state;

    // Selecting lines 2..3 (ending on the folded header) expands through line 5 (EOF)
    const expanded = expandLineRangeForFolds(state, 2, 3);
    assert.equal(expanded.hasFolds, true);
    assert.equal(expanded.startLine, 2);
    assert.equal(expanded.endLine, 5);

    const del = getLinewiseDeleteRange(state, expanded.startLine, expanded.endLine);
    const nextDoc = doc.slice(0, del.from) + doc.slice(del.to);
    assert.equal(nextDoc, 'const keep = 0;');
  });

  it('deletes trailing visual-line selection at EOF without leaving a blank line and keeps D no-op on empty line', () => {
    const doc = 'alpha\nbeta\ngamma';
    let vim = createInitialVimState();
    let step = handleVimKey('V', false, doc, doc.indexOf('gamma'), vim);
    step = handleVimKey('d', false, step.text, step.cursor, step.vim);
    assert.equal(step.text, 'alpha\nbeta');
    assert.equal(step.vim.register, 'gamma');
    assert.equal(step.vim.registerLinewise, true);

    const emptyDoc = 'first\n\nlast';
    const dEmpty = handleVimKey('D', false, emptyDoc, 6, createInitialVimState());
    assert.equal(dEmpty.text, emptyDoc);
    assert.equal(dEmpty.vim.undoStack.length, 0);
  });

  it('recomputes CM6 inline diagnostics & visual-line decorations on doc changes without RangeError', () => {
    let state = EditorState.create({
      doc: 'x',
      extensions: [inlineDiagnosticsDecorations, visualLinesDecorations],
    });
    state = state.update({
      effects: [
        setDiagnosticsEffect.of([
          { line: 1, severity: 'error', source: 'ruff', message: 'Undefined x' },
        ]),
        setVisualLinesEffect.of({ fromLine: 1, toLine: 1 }),
      ],
    }).state;

    // Delete the entire document to length 0, then insert a new character (previously threw mapPos RangeError!)
    state = state.update({ changes: { from: 0, to: 1, insert: '' } }).state;
    const decosEmpty = state.facet(EditorView.decorations);
    assert.ok(Array.isArray(decosEmpty));
    state = state.update({ changes: { from: 0, to: 0, insert: 'a' } }).state;
    assert.equal(state.doc.toString(), 'a');
  });
});

describe('Autocomplete & snippet polish', () => {
  it('never inserts autoImportText or trailing () on Python import lines', () => {
    assert.equal(isPythonImportLine('from db.Database'), true);
    assert.equal(isPythonImportLine('from db import Dat'), true);
    assert.equal(isPythonImportLine('import os'), true);
    assert.equal(isPythonImportLine('db = Database'), false);

    const files = [
      {
        id: 'db_py',
        name: 'db.py',
        path: 'db.py',
        kind: 'file' as const,
        parentId: null,
        language: 'python' as const,
        content: 'class Database:\n    pass\n\ndef connect():\n    pass\n',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'main_py',
        name: 'main.py',
        path: 'main.py',
        kind: 'file' as const,
        parentId: null,
        language: 'python' as const,
        content: 'from db.Database',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ];

    const dotRes = getCodeCompletions(
      'from db.Database',
      'from db.Database'.length,
      'python',
      files,
      new Set(['ms-python.python']),
      true,
      'postgresql',
      'main.py'
    );
    assert.ok(dotRes && dotRes.items.length > 0);
    const dbItem = dotRes.items.find((i) => i.label === 'Database');
    assert.ok(dbItem);
    assert.equal(dbItem.insertText, 'Database');
    assert.equal(dbItem.autoImportText, undefined);

    const fromRes = getCodeCompletions(
      'from db import Database',
      'from db import Database'.length,
      'python',
      files,
      new Set(['ms-python.python']),
      true,
      'postgresql',
      'main.py'
    );
    assert.ok(fromRes && fromRes.items.length > 0);
    const dbFromItem = fromRes.items.find((i) => i.label === 'Database');
    assert.ok(dbFromItem);
    assert.equal(dbFromItem.insertText, 'Database');
    assert.equal(dbFromItem.autoImportText, undefined);
  });

  it('formats HTML5 ! boilerplate completion with clear detail and multiline preview', () => {
    const res = getEmmetCompletion('!', 1, 'html');
    assert.ok(res);
    assert.equal(res.item.label, '!');
    assert.equal(res.item.detail, 'HTML5 document boilerplate');
    assert.ok(res.item.documentation?.includes('<!DOCTYPE html>\n<html lang="en">'));
    assert.ok(res.item.insertText.includes('</body>\n</html>'));
  });

  it('tracks overlays in strict LIFO order for Escape dismissal', () => {
    assert.equal(hasOpenOverlay(), false);
    const a = pushOverlay('settings');
    const b = pushOverlay('menu');
    assert.equal(getOverlayDepth(), 2);
    assert.equal(isTopOverlay(a), false);
    assert.equal(isTopOverlay(b), true);
    popOverlay(b);
    assert.equal(isTopOverlay(a), true);
    popOverlay(a);
    assert.equal(hasOpenOverlay(), false);
  });

  it('scores recent frequent items higher in frecency Quick Open', () => {
    const now = 1_700_000_000_000;
    const recent = computeFrecencyScore({ hits: 3, lastUsed: now - 10 * 60_000 }, now);
    const old = computeFrecencyScore({ hits: 3, lastUsed: now - 10 * 24 * 3_600_000 }, now);
    assert.ok(recent > old);
    assert.equal(computeFrecencyScore(undefined, now), 0);
  });

  it('resolves active signature help and parameter index on ( and ,', () => {
    const r1 = resolveSignatureAtLine('range(0, ');
    assert.ok(r1);
    assert.equal(r1.name, 'range');
    assert.equal(r1.activeParam, 1);

    const r2 = resolveSignatureAtLine('setTimeout(fn, 100, ');
    assert.ok(r2);
    assert.equal(r2.activeParam, 2);

    assert.equal(resolveSignatureAtLine('foo(1, 2)'), null);
  });

  it('formats HTML, CSS, and JSON cleanly with proper indentation', () => {
    const html = formatHtml('<div><link rel="stylesheet" href="a.css"><link rel="stylesheet" href="b.css"><p>Hello</p></div>', 2);
    assert.ok(html.includes('<div>\n  <link rel="stylesheet" href="a.css">\n  <link rel="stylesheet" href="b.css">\n  <p>\n    Hello\n  </p>\n</div>'));

    const css = formatCss('body{margin:0;color:red;}', 2);
    assert.ok(css.includes('body {\n  margin:0;\n  color:red;\n}'));

    const json = formatJson('{"a":1,"b":[2,3]}', 2);
    assert.ok(json.includes('\n  "a": 1,'));
  });
});
