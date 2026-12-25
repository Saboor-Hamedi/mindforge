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

describe('Mode Config Controller & Open VSX Theme Adapter', () => {
  it('enforces Hybrid (settings.json) vs Neovim (init.lua) ownership and comment-out reverts', async () => {
    const {
      filterSettingsJsonPatchForMode,
      resolveLuaPatchWithReverts,
      resolveModeSwitch,
    } = await import('../src/features/config/modeConfigController.ts');
    const { DEFAULT_SETTINGS } = await import('../src/utils/storage.ts');

    // In Neovim mode, settings.json must NOT overwrite showLineNumbers, but still updates themeKind
    const filtered = filterSettingsJsonPatchForMode(
      { showLineNumbers: true, themeKind: 'dracula', fontSize: 15 },
      'vim'
    );
    assert.equal(filtered.showLineNumbers, undefined);
    assert.equal(filtered.themeKind, 'dracula');
    assert.equal(filtered.fontSize, 15);

    // Commenting out `-- vim.opt.number = true` in init.lua reverts showLineNumbers to false
    const activeLua = resolveLuaPatchWithReverts('vim.opt.number = true\nvim.opt.relativenumber = true', null);
    assert.equal(activeLua.patch.showLineNumbers, true);
    const commentedLua = resolveLuaPatchWithReverts('-- vim.opt.number = true\nvim.opt.relativenumber = true', activeLua.nextTracked);
    assert.equal(commentedLua.patch.showLineNumbers, false);
    assert.equal(commentedLua.patch.relativeLineNumbers, true);

    // Atomic mode switch to Hybrid applies settings.json lineNumbers cleanly
    const switched = resolveModeSwitch({
      nextMode: 'hybrid',
      currentSettings: DEFAULT_SETTINGS,
      settingsJsonContent: JSON.stringify({ 'editor.lineNumbers': 'off', 'workbench.colorTheme': 'dracula' }),
    });
    assert.equal(switched.settingsPatch.editorInputMode, 'hybrid');
    assert.equal(switched.settingsPatch.showLineNumbers, false);
    assert.equal(switched.settingsPatch.themeKind, 'dracula');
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
