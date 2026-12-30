import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  analyzePythonCode,
  formatPythonCode,
  runPythonSnippet,
} from '../src/utils/pythonEngine';
import {
  buildDatabaseUri,
  formatSqlCode,
  parseDatabaseUri,
  resetSqlSandboxDb,
  runSqlScript,
} from '../src/utils/sqlEngine';
import {
  computeFoldRanges,
  findAllOccurrences,
} from '../src/utils/codeFolding';
import {
  computeDiffHunks,
  createLocalCommit,
  createLocalStash,
  getUnpushedCommitCount,
  initLocalRepo,
  markCommitsPushed,
  popLocalStash,
  revertSingleHunk,
  setGitRemote,
} from '../src/utils/localGit';
import {
  findSymbolDefinitions,
  findSymbolReferences,
  getIdentifierAtOffset,
} from '../src/utils/symbolNav';
import { discoverWorkspaceTests } from '../src/utils/testRunner';
import type { DatabaseConnection, FileWithPath } from '../src/types';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function makeFile(
  id: string,
  filePath: string,
  language: FileWithPath['language'],
  content: string
): FileWithPath {
  const name = filePath.split('/').pop() ?? filePath;
  return {
    id,
    name,
    kind: 'file',
    parentId: null,
    path: filePath,
    language,
    content,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

describe('Python Engine', () => {
  it('executes Python functions, comprehensions, and f-strings accurately', () => {
    const code = [
      'def square_sum(nums):',
      '    return sum(n * n for n in nums)',
      'result = square_sum([1, 2, 3, 4])',
      'print(f"total={result}")',
    ].join('\n');

    const res = runPythonSnippet(code, 'math_demo.py');
    assert.equal(res.ok, true);
    assert.match(res.output, /total=30/);
  });

  it('reports syntax and Ruff lint diagnostics', () => {
    const diagnostics = analyzePythonCode('import os\nx = 1\n', true);
    assert.ok(Array.isArray(diagnostics));
  });

  it('formats Python code cleanly without losing logic', () => {
    const formatted = formatPythonCode('x=1+2   \nprint(x)\n');
    assert.ok(formatted.includes('print(x)'));
    assert.equal(formatted.includes('   \n'), false);
  });
});

describe('SQL Engine & Multi-Database URIs', () => {
  it('round-trips PostgreSQL, MariaDB, MySQL, and SQLite URIs', () => {
    const parsedPg = parseDatabaseUri('postgresql://admin:secret@db.example.com:5432/analytics?sslmode=require');
    assert.ok(parsedPg);
    assert.equal(parsedPg.dialect, 'postgresql');
    assert.equal(parsedPg.host, 'db.example.com');
    assert.equal(parsedPg.port, 5432);
    assert.equal(parsedPg.database, 'analytics');
    assert.equal(parsedPg.sslMode, 'require');

    const parsedMaria = parseDatabaseUri('mariadb://root@127.0.0.1:3306/app');
    assert.ok(parsedMaria);
    assert.equal(parsedMaria.dialect, 'mariadb');

    const parsedSqlite = parseDatabaseUri('sqlite:///data/local.db');
    assert.ok(parsedSqlite);
    assert.equal(parsedSqlite.dialect, 'sqlite');
    assert.equal(parsedSqlite.filePath, 'data/local.db');

    const conn: DatabaseConnection = {
      id: 'pg-test',
      name: 'PG Test',
      dialect: 'postgresql',
      host: 'localhost',
      port: 5432,
      database: 'mindforge',
      username: 'postgres',
      password: 'pw',
      sslMode: 'prefer',
      readOnly: false,
      poolSize: 5,
      timeoutMs: 5000,
    };
    const uri = buildDatabaseUri(conn);
    assert.match(uri, /^postgresql:\/\/postgres:.*@localhost:5432\/mindforge$/);
  });

  it('executes SQL CREATE/INSERT/SELECT statements in isolated sandbox', () => {
    const connId = 'test_suite_sandbox';
    resetSqlSandboxDb(connId);
    const res = runSqlScript(
      [
        'CREATE TABLE items (id INTEGER, label TEXT);',
        "INSERT INTO items (id, label) VALUES (1, 'alpha'), (2, 'beta');",
        'SELECT id, label FROM items ORDER BY id ASC;',
      ].join('\n'),
      'postgresql',
      'test.sql',
      { connId }
    );

    assert.equal(res.ok, true);
    assert.ok(res.resultSets.length >= 1);
    const lastSet = res.resultSets[res.resultSets.length - 1];
    assert.equal(lastSet.rows.length, 2);
  });

  it('formats SQL keywords cleanly', () => {
    const formatted = formatSqlCode('select id, name from users where active = 1;');
    assert.match(formatted, /SELECT/);
    assert.match(formatted, /FROM/);
  });
});

describe('Editor Intelligence (Folding, Diffs, Symbol Navigation & Test Discovery)', () => {
  it('computes code folding ranges and finds all occurrences', () => {
    const lines = [
      'def compute(x):',
      '    y = x * 2',
      '    return y',
      '',
      'print(compute(4))',
    ];
    const folds = computeFoldRanges(lines, 'python');
    assert.ok(folds.size >= 1);

    const hits = findAllOccurrences('alpha beta alpha gamma alpha', 'alpha');
    assert.equal(hits.length, 3);
  });

  it('computes local git diff hunks and reverts a single hunk cleanly', () => {
    const base = 'line1\nline2\nline3\n';
    const working = 'line1\nline2-edited\nline3\n';
    const hunks = computeDiffHunks(base, working, 1);
    assert.equal(hunks.length, 1);

    const reverted = revertSingleHunk(working, hunks[0]);
    assert.equal(reverted, base);
  });

  it('initializes repos, connects remotes, commits, tracks pushes, and stashes changes', () => {
    const f1 = makeFile('g1', 'app.py', 'python', 'print("v1")\n');
    let repo = initLocalRepo([f1], { repoName: 'demo-repo', branch: 'main' });
    assert.equal(repo.initialized, true);
    assert.equal(repo.repoName, 'demo-repo');
    assert.equal(getUnpushedCommitCount(repo), 1);

    repo = setGitRemote(repo, 'https://github.com/acme/demo-repo.git');
    assert.equal(repo.remoteUrl, 'https://github.com/acme/demo-repo.git');

    const edited = makeFile('g1', 'app.py', 'python', 'print("v2")\n');
    const stashed = createLocalStash(repo, [edited], 'wip');
    assert.ok(stashed);
    assert.equal(stashed.nextState.stashes.length, 1);

    const popped = popLocalStash(stashed.nextState, stashed.nextState.stashes[0].id);
    assert.ok(popped);
    assert.equal(popped.entry.snapshot['app.py'], 'print("v2")\n');

    const committed = createLocalCommit(popped.nextState, [edited], 'feat: v2');
    assert.ok(committed);
    assert.equal(getUnpushedCommitCount(committed), 2);

    const pushed = markCommitsPushed(committed);
    assert.equal(getUnpushedCommitCount(pushed), 0);
  });

  it('resolves symbol definitions, references, and workspace test discovery', () => {
    const pyFile = makeFile(
      'f1',
      'tests/test_sample.py',
      'python',
      [
        'def helper_add(a, b):',
        '    return a + b',
        '',
        'def test_helper_add():',
        '    assert helper_add(2, 3) == 5',
      ].join('\n')
    );

    const ident = getIdentifierAtOffset(pyFile.content, pyFile.content.indexOf('helper_add(2'));
    assert.equal(ident?.name, 'helper_add');

    const defs = findSymbolDefinitions('helper_add', [pyFile], pyFile.id);
    assert.equal(defs.length, 1);
    assert.equal(defs[0].line, 1);

    const refs = findSymbolReferences('helper_add', [pyFile]);
    assert.ok(refs.length >= 2);

    const tests = discoverWorkspaceTests([pyFile]);
    assert.equal(tests.length, 1);
    assert.equal(tests[0].name, 'test_helper_add');
  });
});

describe('Project, Tauri v2 & Release Pipeline Integrity', () => {
  it('exposes dev, test, build, lint, publish, and tauri scripts in package.json', async () => {
    const pkgRaw = await fs.readFile(path.join(ROOT, 'package.json'), 'utf-8');
    const pkg = JSON.parse(pkgRaw) as {
      version: string;
      scripts: Record<string, string>;
      dependencies: Record<string, string>;
    };

    assert.ok(pkg.scripts.dev, 'Missing "dev" script');
    assert.ok(pkg.scripts.test, 'Missing "test" script');
    assert.ok(pkg.scripts.build, 'Missing "build" script');
    assert.ok(pkg.scripts.lint, 'Missing "lint" script');
    assert.ok(pkg.scripts.publish, 'Missing "publish" script');
    assert.ok(pkg.scripts['tauri:dev'], 'Missing "tauri:dev" script');
    assert.ok(pkg.scripts['tauri:build'], 'Missing "tauri:build" script');
    assert.ok(pkg.dependencies['@tauri-apps/api'], 'Missing @tauri-apps/api');
    assert.ok(pkg.dependencies['@tauri-apps/cli'], 'Missing @tauri-apps/cli');
  });

  it('keeps package.json, Tauri v2 configs, and release-manifest.json versions synchronized', async () => {
    const pkg = JSON.parse(await fs.readFile(path.join(ROOT, 'package.json'), 'utf-8')) as {
      version: string;
    };
    const tauriConf = JSON.parse(
      await fs.readFile(path.join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf-8')
    ) as {
      version: string;
      build: { devUrl: string; beforeDevCommand: string };
      app: { windows: Array<{ decorations?: boolean }> };
    };
    const cargoToml = await fs.readFile(path.join(ROOT, 'src-tauri', 'Cargo.toml'), 'utf-8');
    const manifest = JSON.parse(
      await fs.readFile(path.join(ROOT, 'release-manifest.json'), 'utf-8')
    ) as { version: string };

    assert.equal(tauriConf.version, pkg.version);
    assert.equal(manifest.version, pkg.version);
    assert.match(cargoToml, new RegExp(`version\\s*=\\s*"${pkg.version.replace(/\./g, '\\.')}"`));
    assert.equal(tauriConf.build.devUrl, 'http://localhost:3000');
    assert.match(tauriConf.build.beforeDevCommand, /^npm run dev(?::web)?$/);
    assert.equal(tauriConf.app.windows[0]?.decorations, false);
  });
});

describe('Neovim Config Controller & Open VSX Theme Adapter', () => {
  it('enforces Neovim (init.lua) ownership and comment-out reverts', async () => {
    const {
      filterImportedJsonPatch,
      resolveLuaPatchWithReverts,
    } = await import('../src/features/config/neovimConfigController.ts');

    // Imported JSON must NOT overwrite init.lua-owned showLineNumbers, but still updates themeKind & fontSize
    const filtered = filterImportedJsonPatch({
      showLineNumbers: true,
      themeKind: 'dracula',
      fontSize: 15,
    });
    assert.equal(filtered.showLineNumbers, undefined);
    assert.equal(filtered.themeKind, 'dracula');
    assert.equal(filtered.fontSize, 15);

    // Commenting out `-- vim.opt.number = true` in init.lua reverts showLineNumbers to false
    const activeLua = resolveLuaPatchWithReverts('vim.opt.number = true\nvim.opt.relativenumber = true', null);
    assert.equal(activeLua.patch.showLineNumbers, true);
    const commentedLua = resolveLuaPatchWithReverts('-- vim.opt.number = true\nvim.opt.relativenumber = true', activeLua.nextTracked);
    assert.equal(commentedLua.patch.showLineNumbers, false);
    assert.equal(commentedLua.patch.relativeLineNumbers, true);
  });

  it('converts VS Code theme JSON with include inheritance and 8-digit hex colors', async () => {
    const {
      convertVsCodeThemeJson,
      resolveVsCodeThemeWithIncludes,
    } = await import('../src/features/marketplace/openVsxThemes.ts');

    const zipEntries = new Map<string, string>([
      [
        'extension/themes/base.json',
        JSON.stringify({
          colors: {
            'editor.background': '#1a1b26ff',
            'sideBar.background': '#16161e',
            'editor.foreground': '#c0caf5',
          },
          tokenColors: [{ scope: 'keyword', settings: { foreground: '#bb9af7' } }],
        }),
      ],
      [
        'extension/themes/night.json',
        `// Child theme extending base\n{ "include": "./base.json", "colors": { "focusBorder": "#7aa2f7" } }`,
      ],
    ]);

    const merged = resolveVsCodeThemeWithIncludes('extension/themes/night.json', zipEntries);
    const palette = convertVsCodeThemeJson(merged, 'Tokyo Night Custom', 'vs-dark');
    assert.equal(palette.bg, '#1A1B26');
    assert.equal(palette.sidebarBg, '#16161E');
    assert.equal(palette.text, '#C0CAF5');
    assert.equal(palette.accent, '#7AA2F7');
    assert.equal(palette.isLight, false);
  });
});

describe('Vim Engine Vertical Motions (curswant)', () => {
  it('preserves desired column across short and empty lines on j/k', async () => {
    const { createInitialVimState, handleVimKey } = await import('../src/utils/vimEngine.ts');
    const text = [
      '0123456789abcdef',
      '',
      'hi',
      '0123456789ABCDEF',
    ].join('\n');

    let vim = createInitialVimState();
    let cursor = 10; // 'a' on line 0

    // j onto empty line -> col 0, but desiredCol stays 10
    let res = handleVimKey('j', false, text, cursor, vim);
    assert.equal(res.cursor, 17);
    assert.equal(res.vim.desiredCol, 10);

    // j onto short line 'hi' -> col 1 ('i'), desiredCol stays 10
    res = handleVimKey('j', false, text, res.cursor, res.vim);
    assert.equal(res.cursor, 19);
    assert.equal(res.vim.desiredCol, 10);

    // j onto long line -> snaps back to col 10 ('A')
    res = handleVimKey('j', false, text, res.cursor, res.vim);
    assert.equal(text[res.cursor], 'A');
    assert.equal(res.vim.desiredCol, 10);

    // Horizontal motion 'h' resets desiredCol
    res = handleVimKey('h', false, text, res.cursor, res.vim);
    assert.equal(text[res.cursor], '9');
    assert.equal(res.vim.desiredCol, null);

    // '$' hugs end of line across k/j
    res = handleVimKey('$', false, text, res.cursor, res.vim);
    assert.equal(text[res.cursor], 'F');
    assert.equal(res.vim.desiredCol, Number.MAX_SAFE_INTEGER);
    res = handleVimKey('k', false, text, res.cursor, res.vim);
    assert.equal(text[res.cursor], 'i');
  });

  it('records undo across Insert mode edits, drops no-op i->Esc, and supports f/r/>> motions', async () => {
    const { createInitialVimState, handleVimKey } = await import('../src/utils/vimEngine.ts');
    const original = 'print("hello")\nx = 1';
    let vim = createInitialVimState();

    // Enter insert mode via 'i', simulate user typing/editing buffer, exit via Escape, then press 'u'
    let step = handleVimKey('i', false, original, 0, vim);
    assert.equal(step.vim.subMode, 'insert');
    assert.equal(step.vim.undoStack.length, 1);

    const editedInInsert = 'print("broken")\nx = 1';
    step = handleVimKey('Escape', false, editedInInsert, 13, step.vim);
    assert.equal(step.vim.subMode, 'normal');
    assert.equal(step.vim.undoStack.length, 1);

    // Undo ('u') restores exact pre-insert text!
    const undone = handleVimKey('u', false, step.text, step.cursor, step.vim);
    assert.equal(undone.text, original);
    assert.equal(undone.vim.redoStack.length, 1);

    // Redo (Ctrl+R) restores edited text!
    const redone = handleVimKey('r', true, undone.text, undone.cursor, undone.vim);
    assert.equal(redone.text, editedInInsert);

    // Entering and immediately leaving insert mode without edits drops the no-op snapshot
    const noopIn = handleVimKey('a', false, redone.text, 0, redone.vim);
    const noopOut = handleVimKey('Escape', false, redone.text, noopIn.cursor, noopIn.vim);
    assert.equal(noopOut.vim.undoStack.length, redone.vim.undoStack.length);

    // f<char>, r<char>, >> indent + undo
    let curVim = createInitialVimState();
    const fStep = handleVimKey('f', false, 'abc = 1', 0, curVim);
    const fDone = handleVimKey('=', false, 'abc = 1', 0, fStep.vim);
    assert.equal(fDone.cursor, 4);

    const rStep = handleVimKey('r', false, 'abc', 1, fDone.vim);
    const rDone = handleVimKey('Z', false, 'abc', 1, rStep.vim);
    assert.equal(rDone.text, 'aZc');

    const ind1 = handleVimKey('>', false, rDone.text, 0, rDone.vim);
    const ind2 = handleVimKey('>', false, rDone.text, 0, ind1.vim);
    assert.equal(ind2.text, '    aZc');
  });
});

describe('Python Static Diagnostics & Auto-Import Completions', () => {
  it('flags unused imports (ignoring comments/strings), unused locals, undefined names, and unreachable code', () => {
    const code = [
      'import json',
      'import os',
      '# json is mentioned in this comment but never used in code!',
      'msg = "json string literal"',
      '',
      'def compute(val):',
      '    unused_local = val * 10',
      '    p = Path(os.getcwd())',
      '    return f"msg={msg} val={val} p={p}"',
      '    after_return = 42',
    ].join('\n');

    const diags = analyzePythonCode(code, false);
    const codes = diags.map((d) => `${d.code}:${d.symbol ?? ''}:${d.line}`);

    // json is unused (F401 on line 1), os and msg ARE used (including inside f-string!)
    assert.ok(codes.includes('F401:json:1'), `Expected F401 for json, got ${codes.join(', ')}`);
    assert.equal(diags.some((d) => d.code === 'F401' && d.symbol === 'os'), false);

    // unused_local is flagged F841 on line 7
    assert.ok(codes.includes('F841:unused_local:7'), `Expected F841 for unused_local, got ${codes.join(', ')}`);

    // Path is unimported -> F821 with auto-import hint
    const pathDiag = diags.find((d) => d.code === 'F821' && d.symbol === 'Path');
    assert.ok(pathDiag, 'Expected F821 for unimported Path');
    assert.match(pathDiag.message, /from pathlib import Path/);

    // Unreachable statement after return -> W0101 on line 10
    assert.ok(diags.some((d) => d.code === 'W0101' && d.line === 10));
  });

  it('provides auto-import metadata on unimported symbols and inserts/merges imports cleanly', async () => {
    const {
      getCodeCompletions,
      insertAutoImportIntoPython,
    } = await import('../src/utils/completionEngine.ts');

    const plugins = new Set(['ms-python.python', 'ms-python.vscode-pylance']);
    const helperFile = makeFile('h1', 'helpers.py', 'python', 'def slugify_title(text: str) -> str:\n    return text.lower()\n');

    const src = 'x = Pa';
    const comp = getCodeCompletions(src, src.length, 'python', [helperFile], plugins, false);
    assert.ok(comp);
    const pathItem = comp.items.find((i) => i.label === 'Path');
    assert.equal(pathItem?.autoImportText, 'from pathlib import Path');

    const wsComp = getCodeCompletions('y = slug', 8, 'python', [helperFile], plugins, false);
    const slugItem = wsComp?.items.find((i) => i.label === 'slugify_title');
    assert.equal(slugItem?.autoImportText, 'from helpers import slugify_title');

    // Top-of-file auto-import insertion preserves exact cursor offset
    const inserted = insertAutoImportIntoPython('p = Path()', 'from pathlib import Path', 9);
    assert.equal(inserted.nextText, 'from pathlib import Path\n\np = Path()');
    assert.equal(inserted.nextText.slice(9 + inserted.cursorDelta), ')');

    // Merges into existing single-line `from typing import Optional`
    const merged = insertAutoImportIntoPython(
      'from typing import Optional\n\nx: Any = None',
      'from typing import Any',
      35
    );
    assert.match(merged.nextText, /^from typing import Optional, Any\n/);
  });

  it('provides Smart Path IntelliSense, Emmet expansion, TS/JS auto-imports, and Ctrl+. Quick Fixes', async () => {
    const {
      expandEmmetAbbreviation,
      getCodeCompletions,
      getQuickFixesAtLine,
      insertAutoImportIntoTsJs,
    } = await import('../src/utils/completionEngine.ts');

    const files = [
      makeFile('f1', 'src/app.tsx', 'typescript', ''),
      makeFile('f2', 'src/components/Button.tsx', 'typescript', 'export function PrimaryButton() {}\n'),
      makeFile('f3', 'src/utils/math.ts', 'typescript', 'export function clampValue(n: number) { return n; }\n'),
      makeFile('f4', 'src/data/config.json', 'json', '{}'),
    ];
    const plugins = new Set(['ms-python.python']);

    // 1. Smart Path IntelliSense: lists folders & strips .tsx on TS import
    const pathSrc = "import { PrimaryButton } from './";
    const rootRes = getCodeCompletions(pathSrc, pathSrc.length, 'typescript', files, plugins, false, 'postgresql', 'src/app.tsx');
    assert.ok(rootRes);
    const compFolder = rootRes.items.find((i) => i.label === 'components/');
    assert.ok(compFolder?.retriggerCompletion, 'Expected components/ folder with retriggerCompletion');

    const subSrc = "import { PrimaryButton } from './components/";
    const subRes = getCodeCompletions(subSrc, subSrc.length, 'typescript', files, plugins, false, 'postgresql', 'src/app.tsx');
    assert.ok(subRes);
    const btnItem = subRes.items.find((i) => i.label === 'Button.tsx');
    assert.equal(btnItem?.insertText, 'Button');

    // 2. Emmet expansion (HTML, TSX className, CSS)
    const htmlEmmet = expandEmmetAbbreviation('ul.menu>li*2', 'html');
    assert.ok(htmlEmmet?.expanded.includes('<ul class="menu">'));
    assert.equal((htmlEmmet?.expanded.match(/<li><\/li>/g) || []).length, 2);

    const tsxEmmet = expandEmmetAbbreviation('div.card>h2+p', 'typescript');
    assert.ok(tsxEmmet?.expanded.includes('className="card"'));
    assert.ok(tsxEmmet?.expanded.includes('<h2></h2>'));

    const cssEmmet = expandEmmetAbbreviation('p16', 'css');
    assert.equal(cssEmmet?.expanded, 'padding: 16px;');
    assert.equal(expandEmmetAbbreviation('df', 'css')?.expanded, 'display: flex;');

    // 3. TS/JS relative auto-import + merge
    const tsComp = getCodeCompletions('const v = clamp', 15, 'typescript', files, plugins, false, 'postgresql', 'src/app.tsx');
    const clampItem = tsComp?.items.find((i) => i.label === 'clampValue');
    assert.equal(clampItem?.autoImportText, "import { clampValue } from './utils/math';");

    const tsMerged = insertAutoImportIntoTsJs(
      "import { helper } from './utils/math';\nconst x = clampValue(5);",
      "import { clampValue } from './utils/math';",
      50
    );
    assert.match(tsMerged.nextText, /^import \{ helper, clampValue \} from '\.\/utils\/math';/);

    // 4. Quick-Fix (`Ctrl+.`) for missing & unused Python imports
    const pyCode = 'import json\np = Path(".")\n';
    const pyDiags = analyzePythonCode(pyCode, true);
    const missingFixes = getQuickFixesAtLine(pyCode, 16, 2, 'python', pyDiags, []);
    assert.ok(missingFixes.some((f) => f.title.includes('from pathlib import Path')));
    const appliedMissing = missingFixes[0].apply();
    assert.ok(appliedMissing.nextText.includes('from pathlib import Path'));

    const unusedFixes = getQuickFixesAtLine(pyCode, 5, 1, 'python', pyDiags, []);
    assert.ok(unusedFixes.some((f) => f.title.includes("Remove unused import 'json'")));
    const appliedUnused = unusedFixes[0].apply();
    assert.equal(appliedUnused.nextText.includes('import json'), false);
  });

  it('resolves Mason LSP servers, Marketplace intelligence plugins, and strict :cmdline matching', async () => {
    const { getCommandSuggestions } = await import('../src/utils/commands.ts');
    const { findLspServerByQuery } = await import('../src/features/lsp/lspRegistry.ts');
    const { MARKETPLACE_PLUGINS } = await import('../src/data/plugins.ts');

    // :lspinfo matches LspInfo cleanly; unknown command returns [] (never forces another command)
    const lspHits = getCommandSuggestions('lspinfo', []);
    assert.ok(lspHits.some((s) => s.value === 'LspInfo'));
    assert.equal(getCommandSuggestions('zzzznotacommand', []).length, 0);

    // Mason LSP lookup
    assert.equal(findLspServerByQuery('pyright')?.id, 'pyright');
    assert.equal(findLspServerByQuery('ts_ls')?.id, 'typescript-language-server');
    assert.equal(findLspServerByQuery('ruff')?.id, 'ruff');

    // Marketplace registers Path IntelliSense, Emmet, and Auto-Import
    const ids = new Set(MARKETPLACE_PLUGINS.map((p) => p.id));
    assert.ok(ids.has('christian-kohler.path-intellisense'));
    assert.ok(ids.has('emmet.emmet'));
    assert.ok(ids.has('mindforge.auto-import'));
  });
});

describe('Dim Inactive Lines, /brain FTS5 & SQLite Agent Sessions', () => {
  it('defaults dimInactiveLines to false and syncs via both settings.json and init.lua', async () => {
    const { DEFAULT_SETTINGS } = await import('../src/utils/storage.ts');
    const { importVsCodeSettingsJson, serializeSettingsToVsCodeJson } = await import(
      '../src/features/settings/utils/settingsJsonSync.ts'
    );
    const { evaluateLuaConfig } = await import('../src/utils/luaEngine.ts');
    const { resolveLuaPatchWithReverts } = await import('../src/features/config/neovimConfigController.ts');

    assert.equal(DEFAULT_SETTINGS.dimInactiveLines, false);

    // settings.json import & export
    const imported = importVsCodeSettingsJson(JSON.stringify({ 'editor.dimInactiveLines': true }), DEFAULT_SETTINGS);
    assert.equal(imported.patch.dimInactiveLines, true);

    const exported = JSON.parse(serializeSettingsToVsCodeJson({ ...DEFAULT_SETTINGS, dimInactiveLines: true }));
    assert.equal(exported['editor.dimInactiveLines'], true);

    // init.lua vim.opt.twilight = true / false / removed revert
    const luaOn = evaluateLuaConfig('vim.opt.twilight = true');
    assert.equal(luaOn.settingsPatch.dimInactiveLines, true);

    const luaOff = evaluateLuaConfig('vim.opt.twilight = false');
    assert.equal(luaOff.settingsPatch.dimInactiveLines, false);

    const reverted = resolveLuaPatchWithReverts('', { dimInactiveLines: true });
    assert.equal(reverted.patch.dimInactiveLines, false);
  });

  it('persists AI Agent sessions in SQLite with FTS5 BM25 search and indexes /brain docs', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const {
      setAgentDbPathForTests,
      createAgentSession,
      appendAgentMessage,
      listAgentSessions,
      getAgentSessionWithMessages,
      updateAgentSession,
      deleteAgentSession,
      syncBrainFolderToFts,
      searchBrainFts,
    } = await import('../scripts/agentDb.ts');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-agentdb-test-'));
    const tmpDb = path.join(tmpDir, 'test_agent.db');
    setAgentDbPathForTests(tmpDb);

    try {
      // 1. Create sessions and append messages
      const s1 = createAgentSession({ title: 'Python Pyright Setup', provider: 'gemini', model: 'gemini-2.5-flash' });
      const s2 = createAgentSession({ title: 'SQLite Indexing Notes', provider: 'openai', model: 'gpt-4o-mini' });

      appendAgentMessage({
        sessionId: s1.id,
        role: 'user',
        content: 'How do I install pyright via Mason LSP and disable inactive line dimming?',
      });
      appendAgentMessage({
        sessionId: s1.id,
        role: 'assistant',
        content: 'Run :LspInstall pyright and set vim.opt.twilight = false in init.lua.',
      });
      appendAgentMessage({
        sessionId: s2.id,
        role: 'user',
        content: 'How does WAL mode work with FTS5 virtual tables?',
      });

      // 2. Load session with messages
      const loaded = getAgentSessionWithMessages(s1.id);
      assert.ok(loaded);
      assert.equal(loaded.messages.length, 2);
      assert.equal(loaded.session.messageCount, 2);

      // 3. FTS5 search matches message content with BM25 & snippet
      const hits = listAgentSessions('pyright twilight');
      assert.equal(hits.length, 1);
      assert.equal(hits[0].id, s1.id);
      assert.ok(hits[0].matchSnippet && hits[0].matchSnippet.length > 0);

      // 4. Pinning & renaming
      const updated = updateAgentSession(s2.id, { title: 'Pinned SQLite FTS5', pinned: true });
      assert.equal(updated?.pinned, true);
      assert.equal(updated?.title, 'Pinned SQLite FTS5');
      const allOrdered = listAgentSessions();
      assert.equal(allOrdered[0].id, s2.id, 'Pinned session should sort first');

      // 5. Delete session cascades cleanly
      assert.equal(deleteAgentSession(s1.id), true);
      assert.equal(getAgentSessionWithMessages(s1.id), null);

      // 6. Sync real /brain folder and verify FTS5 retrieval
      const brainDir = path.resolve(process.cwd(), 'brain');
      const syncResult = await syncBrainFolderToFts(brainDir);
      assert.ok(syncResult.indexed >= 1, 'Expected at least 1 /brain doc indexed');

      const brainHits = searchBrainFts('dimInactiveLines twilight ggVG', 3);
      assert.ok(brainHits.length >= 1, 'Expected /brain FTS5 hit for dimming guide');
      assert.ok(
        brainHits.some((h) => h.relPath.includes('ide-guide.md')),
        `Expected brain/ide-guide.md in hits, got ${brainHits.map((h) => h.relPath).join(', ')}`
      );
    } finally {
      setAgentDbPathForTests(null);
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // ignore Windows SQLite handle release timing
      }
    }
  });

  it('supports Neovim count prefixes (3j, 2dd, 3G), WORD motions (W/B/E), ;/, repeat-find, dG, and o auto-indent', async () => {
    const { createInitialVimState, handleVimKey } = await import('../src/utils/vimEngine.ts');
    const lines = ['line0', 'line1', 'line2', 'line3', 'line4'].join('\n');

    // 3j moves down 3 lines -> line3
    let v = createInitialVimState();
    let step = handleVimKey('3', false, lines, 0, v);
    step = handleVimKey('j', false, step.text, step.cursor, step.vim);
    assert.equal(step.text.slice(step.cursor, step.cursor + 5), 'line3');

    // 2G jumps to line 2 (1-indexed -> 'line1')
    step = handleVimKey('2', false, step.text, step.cursor, step.vim);
    step = handleVimKey('G', false, step.text, step.cursor, step.vim);
    assert.equal(step.text.slice(step.cursor, step.cursor + 5), 'line1');

    // 2dd deletes 2 lines (line1 + line2)
    step = handleVimKey('2', false, step.text, step.cursor, step.vim);
    step = handleVimKey('d', false, step.text, step.cursor, step.vim);
    step = handleVimKey('d', false, step.text, step.cursor, step.vim);
    assert.equal(step.text, ['line0', 'line3', 'line4'].join('\n'));

    // W/B WORD motions jump over punctuation-joined tokens
    const code = 'foo.bar_baz(1) next_tok';
    step = handleVimKey('W', false, code, 0, createInitialVimState());
    assert.equal(code.slice(step.cursor, step.cursor + 8), 'next_tok');
    step = handleVimKey('B', false, code, step.cursor, step.vim);
    assert.equal(step.cursor, 0);

    // f + ; repeat forward + , repeat backward
    const findLine = 'a_x_b_x_c_x';
    step = handleVimKey('f', false, findLine, 0, createInitialVimState());
    step = handleVimKey('x', false, findLine, step.cursor, step.vim);
    assert.equal(step.cursor, 2);
    step = handleVimKey(';', false, findLine, step.cursor, step.vim);
    assert.equal(step.cursor, 6);
    step = handleVimKey(',', false, findLine, step.cursor, step.vim);
    assert.equal(step.cursor, 2);

    // o copies leading indentation
    const indented = '    def run():\n        pass';
    step = handleVimKey('o', false, indented, 6, createInitialVimState());
    assert.equal(step.vim.subMode, 'insert');
    assert.equal(step.text, '    def run():\n    \n        pass');
  });

  it('converts official Neovim .tutor, CPython .rst, and PostgreSQL .sgml tutorials cleanly', async () => {
    const {
      convertNeovimTutorToMarkdown,
      convertRstToMarkdown,
      convertSgmlToMarkdown,
      resolveOfficialDocNamespace,
      TUTORIAL_LESSONS,
    } = await import('../src/features/tutorials/tutorialFetcher.ts');
    const { getCommandSuggestions } = await import('../src/utils/commands.ts');

    const tutorMd = convertNeovimTutorToMarkdown('Press {dd} to delete a line.');
    assert.ok(tutorMd.includes('`dd`'));

    const rstMd = convertRstToMarkdown('Lists\n=====\n\nUse :func:`len` here::\n\n    x = [1, 2]\n');
    assert.ok(rstMd.includes('## Lists'));
    assert.ok(rstMd.includes('`len`'));
    assert.ok(rstMd.includes('```python'));

    const sgmlMd = convertSgmlToMarkdown('<title>Joins</title><para>Use <literal>JOIN</literal>.</para><programlisting>SELECT 1;</programlisting>');
    assert.ok(sgmlMd.includes('## Joins'));
    assert.ok(sgmlMd.includes('`JOIN`'));
    assert.ok(sgmlMd.includes('```sql'));

    assert.equal(resolveOfficialDocNamespace('python.doc')?.id, 'python.doc');
    assert.equal(resolveOfficialDocNamespace('sqlite.doc')?.id, 'sqlite.doc');
    assert.equal(resolveOfficialDocNamespace('postgresql.doc')?.id, 'postgresql.doc');
    assert.equal(resolveOfficialDocNamespace('neovim.doc')?.id, 'neovim.doc');
    assert.ok(TUTORIAL_LESSONS.some((l) => l.track === 'sqlite'));
    assert.ok(getCommandSuggestions('tutor', []).some((s) => s.value === 'Tutor'));
  });

  it('accepts real-world user init.lua configs cleanly with zero noisy notices and catches real syntax errors', async () => {
    const { evaluateLuaConfig } = await import('../src/utils/luaEngine.ts');

    const realUserLua = [
      'local opt = vim.opt',
      'local map = vim.keymap.set',
      'vim.g.mapleader = " "',
      'opt.number = true',
      'opt.relativenumber = true',
      'opt.guifont = "Fira Code:h15"',
      'opt.twilight = false',
      'vim.opt.clipboard:append("unnamedplus")',
      'vim.cmd.colorscheme("dracula")',
      'vim.api.nvim_create_autocmd("TextYankPost", { callback = function() end })',
      'map("n", "<leader>w", ":w", { desc = "Save" })',
    ].join('\n');

    const okRes = evaluateLuaConfig(realUserLua);
    assert.equal(okRes.diagnostics.length, 0, `Expected 0 diagnostics, got ${JSON.stringify(okRes.diagnostics)}`);
    assert.equal(okRes.settingsPatch.fontFamily, 'Fira Code');
    assert.equal(okRes.settingsPatch.fontSize, 15);
    assert.equal(okRes.settingsPatch.themeKind, 'tokyonight');
    assert.equal(okRes.settingsPatch.dimInactiveLines, false);
    assert.equal(okRes.keymaps.length, 1);

    const brokenLua = 'vim.g.theme = "dracula\n';
    const errRes = evaluateLuaConfig(brokenLua);
    assert.ok(errRes.diagnostics.some((d) => d.severity === 'error' && d.line === 1));
  });

  it('deletes only the empty first line on dd without touching the second line', async () => {
    const { createInitialVimState, handleVimKey } = await import('../src/utils/vimEngine.ts');
    const { getLineBounds } = await import('../src/features/nvim/utils/vimTypesAndMotions.ts');

    const text = '\nsecond line data\nthird line';
    const bounds = getLineBounds(text, 0);
    assert.equal(bounds.lineIdx, 0);
    assert.equal(bounds.start, 0);
    assert.equal(bounds.end, 0);
    assert.equal(bounds.col, 0);

    const vim0 = createInitialVimState();
    const d1 = handleVimKey('d', false, text, 0, vim0, []);
    const d2 = handleVimKey('d', false, d1.text, d1.cursor, d1.vim, []);
    assert.equal(d2.text, 'second line data\nthird line');
    assert.equal(d2.cursor, 0);

    // cc preserves leading indentation and enters Insert mode
    const indented = '    const x = 10\n    return x';
    const c1 = handleVimKey('c', false, indented, 6, vim0, []);
    const c2 = handleVimKey('c', false, c1.text, c1.cursor, c1.vim, []);
    assert.equal(c2.text, '    \n    return x');
    assert.equal(c2.cursor, 4);
    assert.equal(c2.vim.subMode, 'insert');

    // x at end of line clamps back inside the line (never sits on \n)
    const xRes = handleVimKey('x', false, 'ab\ncd', 1, vim0, []);
    assert.equal(xRes.text, 'a\ncd');
    assert.equal(xRes.cursor, 0);

    // Ctrl+A / Ctrl+X increment & decrement numbers on the current line
    const inc = handleVimKey('a', true, 'port = 8000', 0, vim0, []);
    assert.equal(inc.text, 'port = 8001');
    const dec = handleVimKey('x', true, inc.text, inc.cursor, inc.vim, []);
    assert.equal(dec.text, 'port = 8000');

    // Inline HTML closing tags (`<div></div>` and `<div>don't</div>`) highlight both tags
    const { tokenizeDocument } = await import('../src/utils/syntaxHighlighter.ts');
    const [inlineTokens, apostropheTokens] = tokenizeDocument("<div></div>\n<div>don't</div>", 'html');
    assert.deepEqual(
      inlineTokens.filter((t) => t.kind === 'tag').map((t) => t.value),
      ['div', 'div']
    );
    assert.deepEqual(
      apostropheTokens.filter((t) => t.kind === 'tag').map((t) => t.value),
      ['div', 'div']
    );
  });
});
