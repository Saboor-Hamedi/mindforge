import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { FileWithPath, WorkspaceNode } from '../src/types';
import { getQuickFixesAtLine } from '../src/features/editor/utils/smartIntelligence';
import { analyzeUniversalCode } from '../src/features/editor/utils/universalDiagnostics';
import {
  lineColToOffset,
  scanWorkspaceDiagnostics,
} from '../src/features/diagnostics/workspaceDiagnostics';
import {
  buildWorkspaceReplaceUpdates,
  runWorkspaceSearch,
} from '../src/features/search/workspaceSearch';
import { computeGitGutterDiff } from '../src/features/editor/cm6/gitGutterExtension';
import { getEnclosingScopesAtLine } from '../src/features/editor/cm6/stickyScrollExtension';
import { applySaveHygiene } from '../src/features/config/saveHygiene';
import {
  computeNestedCompanionMap,
  isPathGitignored,
  parseGitignorePatterns,
} from '../src/features/explorer/explorerPolish';
import { shouldOpenCmdlineOnColon } from '../src/features/nvim/cmdlineTrigger';

function makeFile(id: string, filePath: string, language: FileWithPath['language'], content: string): FileWithPath {
  const name = filePath.split('/').pop() ?? filePath;
  return {
    id,
    kind: 'file',
    parentId: null,
    name,
    path: filePath,
    language,
    content,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('Universal Quick Fixes (Ctrl+.)', () => {
  it('fixes package.json typoed key and trailing comma', () => {
    const src = '{\n  "name": "app",\n  "dependecies": {\n    "react": "^19.0.0",\n  }\n}';
    const diags = analyzeUniversalCode(src, 'package.json', 'json');
    const typoFixes = getQuickFixesAtLine(src, 0, 3, 'json', diags, []);
    assert.ok(typoFixes.some((f) => f.title.includes('"dependencies"')));
    assert.ok(typoFixes[0].apply().nextText.includes('"dependencies"'));

    const trailFixes = getQuickFixesAtLine(src, 0, 4, 'json', diags, []);
    assert.ok(trailFixes.some((f) => f.title.toLowerCase().includes('trailing comma')));
    assert.ok(trailFixes[0].apply().nextText.includes('"react": "^19.0.0"\n'));
  });

  it('fixes Lua namespace and operator typos', () => {
    const src = 'minforge.setup({})\nvim.op.number = true\nif a === b and c != d then\nend';
    const diags = analyzeUniversalCode(src, 'init.lua', 'lua');
    assert.ok(getQuickFixesAtLine(src, 0, 1, 'lua', diags, [])[0].apply().nextText.includes('mindforge.setup'));
    assert.ok(getQuickFixesAtLine(src, 0, 2, 'lua', diags, [])[0].apply().nextText.includes('vim.opt.number'));
    const opFixes = getQuickFixesAtLine(src, 0, 3, 'lua', diags, []);
    assert.ok(opFixes.length >= 2);
    assert.ok(opFixes.some((f) => f.apply().nextText.includes('a == b')));
    assert.ok(opFixes.some((f) => f.apply().nextText.includes('c ~= d')));
  });

  it('fixes JS/TS keyword and console.lg typos plus CSS missing semicolon', () => {
    const js = 'funtion run() {\n  console.lg("hi")\n}';
    const jsDiags = analyzeUniversalCode(js, 'app.js', 'javascript');
    assert.ok(getQuickFixesAtLine(js, 0, 1, 'javascript', jsDiags, [])[0].apply().nextText.includes('function run()'));
    assert.ok(getQuickFixesAtLine(js, 0, 2, 'javascript', jsDiags, [])[0].apply().nextText.includes('console.log("hi")'));

    const css = '.btn {\n  color: red\n  padding: 4px;\n}';
    const cssDiags = analyzeUniversalCode(css, 'style.css', 'css');
    assert.ok(getQuickFixesAtLine(css, 0, 2, 'css', cssDiags, [])[0].apply().nextText.includes('color: red;'));
  });
});

describe('Workspace Problems Aggregator', () => {
  it('aggregates diagnostics across languages and converts line/col to offset', () => {
    const files = [
      makeFile('1', 'package.json', 'json', '{\n  "dependecies": {}\n}'),
      makeFile('2', 'src/app.js', 'javascript', 'funtion broken() {}'),
      makeFile('3', 'src/ok.ts', 'typescript', 'export const ok = 1;\n'),
    ];
    const report = scanWorkspaceDiagnostics(files);
    assert.ok(report.errorCount + report.warningCount >= 2);
    assert.ok(report.errorCount >= 1);
    assert.deepEqual(report.fileGroups.map((g) => g.filePath).sort(), ['package.json', 'src/app.js']);
    assert.equal(lineColToOffset('abc\ndefg\nhi', 2, 3), 6);
  });
});

describe('Global Search & Replace Engine', () => {
  const files = [
    makeFile('1', 'src/index.ts', 'typescript', 'const user_id = 1;\nconsole.log(user_id);'),
    makeFile('2', 'src/index.test.ts', 'typescript', 'expect(user_id).toBe(1);'),
    makeFile('3', 'dist/bundle.js', 'javascript', 'var user_id = 1;'),
  ];

  it('respects include/exclude globs and whole-word matching', () => {
    const res = runWorkspaceSearch(files, {
      query: 'user_id',
      wholeWord: true,
      include: 'src/**',
      exclude: '*.test.ts',
    });
    assert.deepEqual(res.groups.map((g) => g.file.path), ['src/index.ts']);
    assert.equal(res.totalMatches, 2);
  });

  it('supports regex capture-group replacement', () => {
    const res = runWorkspaceSearch(files, {
      query: 'user_(\\w+)',
      regex: true,
      include: 'src/index.ts',
    });
    assert.ok(res.compiledRegex !== null);
    const updates = buildWorkspaceReplaceUpdates(res.groups, res.compiledRegex!, 'account_$1', {
      useRegexGroups: true,
    });
    assert.ok(updates[0].nextContent.includes('account_id = 1'));
    assert.equal(updates[0].count, 2);
  });
});

describe('Git Gutter, Sticky Scroll, Save Hygiene & Explorer Polish', () => {
  it('computes added, modified, and deleted diff bars', () => {
    const mod = computeGitGutterDiff('a\nb\nc', 'a\nB\nc\nd');
    assert.equal(mod.lines.get(2), 'modified');
    assert.equal(mod.lines.get(3), undefined);
    assert.equal(mod.lines.get(4), 'added');

    const del = computeGitGutterDiff('a\nb\nc', 'a\nc');
    assert.equal(del.lines.get(2), 'deleted');
    assert.equal(del.deleted, 1);
  });

  it('detects enclosing scopes for Sticky Scroll', () => {
    const code = [
      'export class Service {',
      '  async fetchAll() {',
      '    const a = 1;',
      '    const b = 2;',
      '    return a + b;',
      '  }',
      '}',
    ].join('\n');
    const scopes = getEnclosingScopesAtLine(code, 5, 3);
    assert.deepEqual(scopes.map((s) => s.line), [1, 2]);
  });

  it('applies .editorconfig save hygiene and leaves invalid JSON untouched', () => {
    const res = applySaveHygiene('{"a":1}   ', 'config.json', {
      indentStyle: 'space',
      indentSize: 2,
      trimTrailingWhitespace: true,
      insertFinalNewline: true,
    }, { formatJson: true });
    assert.equal(res.changed, true);
    assert.equal(res.content, '{\n  "a": 1\n}\n');

    const bad = '{"a": 1,}';
    const badRes = applySaveHygiene(bad, 'broken.json', { insertFinalNewline: false }, { formatJson: true });
    assert.equal(badRes.content, bad);
  });

  it('matches .gitignore patterns and nests companion files', () => {
    const patterns = parseGitignorePatterns('# comment\nnode_modules/\ndist/\n*.log\n');
    assert.equal(isPathGitignored('dist/main.js', patterns), true);
    assert.equal(isPathGitignored('error.log', patterns), true);
    assert.equal(isPathGitignored('src/app.ts', patterns), false);

    const siblings: WorkspaceNode[] = [
      { id: 'p', parentId: null, kind: 'file', name: 'package.json', content: '', createdAt: '', updatedAt: '' },
      { id: 'l', parentId: null, kind: 'file', name: 'package-lock.json', content: '', createdAt: '', updatedAt: '' },
      { id: 'f', parentId: null, kind: 'file', name: 'utils.ts', content: '', createdAt: '', updatedAt: '' },
      { id: 't', parentId: null, kind: 'file', name: 'utils.test.ts', content: '', createdAt: '', updatedAt: '' },
    ];
    const nested = computeNestedCompanionMap(siblings);
    assert.equal(nested.get('l'), 'p');
    assert.equal(nested.get('t'), 'f');
  });
});

describe('/brain knowledge base integrity', () => {
  it('bundles all /brain/*.md files and avoids stale Zen Mode Ctrl+. claims', () => {
    const brainDir = path.resolve(process.cwd(), 'brain');
    const mdFiles = fs.readdirSync(brainDir).filter((f) => f.endsWith('.md'));
    const brainDocsTs = fs.readFileSync(path.resolve(process.cwd(), 'src/data/brainDocs.ts'), 'utf8');
    for (const file of mdFiles) {
      assert.ok(brainDocsTs.includes(`brain/${file}?raw`), `Missing ${file} in brainDocs.ts`);
    }

    const welcome = fs.readFileSync(path.join(brainDir, 'welcome.md'), 'utf8');
    const basics = fs.readFileSync(path.join(brainDir, 'basics.md'), 'utf8');
    const features = fs.readFileSync(path.join(brainDir, 'features.md'), 'utf8');
    const terminal = fs.readFileSync(path.join(brainDir, 'terminal.md'), 'utf8');
    assert.doesNotMatch(welcome, /Ctrl \+ \.[^\n]*Zen/i);
    assert.doesNotMatch(basics, /Ctrl \+ \.[^\n]*Zen/i);
    assert.doesNotMatch(features, /Ctrl \+ \.[^\n]*Zen/i);
    assert.doesNotMatch(terminal, /open a SQL Console/i);
    assert.ok(terminal.includes('Alt + M'));
  });
});

describe('Neovim colon (:) command line trigger across panels', () => {
  const colonEvent = { key: ':', ctrlKey: false, metaKey: false, altKey: false };

  it('opens from Agent panel, Sidebar, and non-editable surfaces', () => {
    assert.equal(shouldOpenCmdlineOnColon(colonEvent, { tagName: 'ASIDE', closest: () => null }), true);
    assert.equal(shouldOpenCmdlineOnColon(colonEvent, { tagName: 'DIV', closest: () => null }), true);
    assert.equal(shouldOpenCmdlineOnColon(colonEvent, { tagName: 'BUTTON', closest: () => null }), true);
    assert.equal(shouldOpenCmdlineOnColon(colonEvent, null), true);
  });

  it('does not hijack colon inside Agent composer, inputs, terminal, or CodeMirror editor', () => {
    assert.equal(shouldOpenCmdlineOnColon(colonEvent, { tagName: 'TEXTAREA', closest: () => null }), false);
    assert.equal(shouldOpenCmdlineOnColon(colonEvent, { tagName: 'INPUT', closest: () => null }), false);
    assert.equal(shouldOpenCmdlineOnColon(colonEvent, { tagName: 'SELECT', closest: () => null }), false);
    assert.equal(shouldOpenCmdlineOnColon(colonEvent, { tagName: 'DIV', isContentEditable: true }), false);
    assert.equal(
      shouldOpenCmdlineOnColon(colonEvent, {
        tagName: 'DIV',
        closest: (sel) => (sel.includes('.cm-editor') ? {} : null),
      }),
      false
    );
    assert.equal(
      shouldOpenCmdlineOnColon(colonEvent, {
        tagName: 'DIV',
        closest: (sel) => (sel.includes('.xterm') ? {} : null),
      }),
      false
    );
    assert.equal(
      shouldOpenCmdlineOnColon({ key: ':', ctrlKey: true, metaKey: false, altKey: false }, { tagName: 'DIV' }),
      false
    );
  });
});
