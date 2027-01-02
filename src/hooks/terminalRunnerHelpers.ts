/**
 * @file src/hooks/terminalRunnerHelpers.ts
 * @description Pure path resolution, profile fetching, inline JS/TS evaluation,
 * and built-in interactive terminal command handlers extracted from `useTerminalRunner.ts`.
 */
import React from 'react';
import { removeAppConfig, setAppConfig } from '../utils/appConfigStore';
import { DatabaseConnection, FileWithPath, SqlDialect } from '../types';
import { TerminalEntry } from '../components/InteractiveTerminal';
import { searchWorkspaceInWorker } from '../utils/workerClient';
import { resetSqlSandboxDb, SQL_DIALECT_META } from '../utils/sqlEngine';
import {
  discoverWorkspaceTests,
  executeDiscoveredTest,
  TestRunResult,
} from '../utils/testRunner';
import {
  detectPythonEnvs,
  isTauriRuntime,
  PythonEnvInfo,
  tauriGetSystemInfo,
} from '../utils/tauriBridge';

export interface TerminalProfileInfo {
  user: string;
  host: string;
  shellLabel: string;
  shellPath?: string;
  gitBranch: string;
  bashrcExists: boolean;
  bashrcPath: string;
  profileFiles?: string[];
  ohMyPosh?: boolean;
}

export const DEFAULT_TERMINAL_PROFILE: TerminalProfileInfo = {
  user: 'dev',
  host: 'mindforge',
  shellLabel:
    typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('win')
      ? 'MINGW64'
      : 'bash',
  gitBranch: '',
  bashrcExists: false,
  bashrcPath: '~/.bashrc',
};

export function normalizeRelPosix(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

export function resolvePosixPath(baseRel: string, targetRaw: string): string {
  const cleaned = targetRaw.trim().replace(/\\/g, '/');
  if (!cleaned || cleaned === '~' || cleaned === '~/') return '';
  const startParts =
    cleaned.startsWith('/') || cleaned.startsWith('~/')
      ? []
      : baseRel
        ? normalizeRelPosix(baseRel).split('/').filter(Boolean)
        : [];
  const rel = cleaned.startsWith('~/') ? cleaned.slice(2) : cleaned.replace(/^\/+/, '');
  for (const seg of rel.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') startParts.pop();
    else startParts.push(seg);
  }
  return startParts.join('/');
}

export async function fetchTerminalProfile(cwd?: string | null): Promise<Partial<TerminalProfileInfo> | null> {
  try {
    const qs = cwd ? `?cwd=${encodeURIComponent(cwd)}` : '';
    const resp = await fetch(`/api/terminal/profile${qs}`);
    if (!resp.ok) return null;
    const ct = (resp.headers.get('content-type') ?? '').toLowerCase();
    if (!ct.includes('application/json')) return null;
    return (await resp.json()) as Partial<TerminalProfileInfo>;
  } catch {
    return null;
  }
}

export const TERMINAL_HELP_TEXT = [
  'Interactive MF Console Commands:',
  '  conda activate <env>   Switch active Anaconda/Miniconda/venv Python environment',
  '  conda env list         List all detected Conda, venv, and system Python interpreters',
  '  python envs            Same as conda env list (shows active environment)',
  '  python <file.py>       Run a Python file using the active real Python interpreter',
  '  py <expr/stmt>         Evaluate a Python 3 snippet immediately',
  '  ls [prefix]            List workspace files (click any path:line in output to jump)',
  '  cat <file>             Print file contents with line numbers',
  '  grep <pattern>         Search workspace off-thread via Web Worker',
  '  sql <query>            Run SQL on active database in the terminal',
  '  db / reset-db          Show active database or reset sandbox tables',
  '  clear                  Clear console output',
  '  :<cmd>                 Run any IDE colon command (e.g. :graph, :settings, :run)',
].join('\n');

export function executeInlineJsTs(file: FileWithPath): { text: string; kind: TerminalEntry['kind'] } {
  const startMs = performance.now();
  const logs: string[] = [];
  const fmtArg = (a: unknown) =>
    typeof a === 'object' && a !== null ? JSON.stringify(a, null, 2) : String(a);
  const mockConsole = {
    log: (...args: unknown[]) => logs.push(args.map(fmtArg).join(' ')),
    info: (...args: unknown[]) => logs.push(args.map(fmtArg).join(' ')),
    warn: (...args: unknown[]) => logs.push('[warn] ' + args.map(fmtArg).join(' ')),
    error: (...args: unknown[]) => logs.push('[error] ' + args.map(fmtArg).join(' ')),
    table: (data: unknown) => logs.push(JSON.stringify(data, null, 2)),
  };
  const runnerTag = file.language === 'typescript' ? 'tsx' : 'node';
  try {
    let runnable = file.content
      .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
      .replace(/\bexport\s+(default\s+)?/g, '');
    if (file.language === 'typescript') {
      runnable = runnable
        .replace(
          /^\s*(?:interface|type)\s+[A-Za-z_][A-Za-z0-9_]*(?:<[^>]+>)?\s*(?:=\s*[^;]+;|\{[\s\S]*?\})/gm,
          ''
        )
        .replace(/(:\s*[A-Za-z_][A-Za-z0-9_<>\[\]|&\s.?]*)(?=\s*[,)=;])/g, '')
        .replace(/\s+as\s+[A-Za-z_][A-Za-z0-9_<>\[\]|&]+/g, '');
    }
    const fn = new Function('console', runnable);
    fn(mockConsole);
    const elapsed = Math.max(1, Math.round(performance.now() - startMs));
    return {
      kind: 'output',
      text: `▶ ${runnerTag} ${file.path}  ·  ${elapsed}ms  ·  exit 0\n${
        logs.length ? logs.join('\n') : '(completed cleanly · no stdout)'
      }`,
    };
  } catch (err) {
    const elapsed = Math.max(1, Math.round(performance.now() - startMs));
    return {
      kind: 'error',
      text: `✖ ${runnerTag} ${file.path}  ·  ${elapsed}ms  ·  exit 1\n${
        err instanceof Error ? `${err.name}: ${err.message}` : String(err)
      }`,
    };
  }
}

export interface VirtualCommandContext {
  verb: string;
  rest: string[];
  arg: string;
  files: FileWithPath[];
  activeFile: FileWithPath | null;
  activeDatabase: DatabaseConnection | null;
  sqlDialect: SqlDialect;
  terminalCwd: string;
  setTerminalCwd: React.Dispatch<React.SetStateAction<string>>;
  terminalProfile: TerminalProfileInfo;
  workspaceRootPath?: string | null;
  activePythonEnv: PythonEnvInfo | null;
  setActivePythonEnv: React.Dispatch<React.SetStateAction<PythonEnvInfo | null>>;
  setTerminalEntries: React.Dispatch<React.SetStateAction<TerminalEntry[]>>;
  appendTerminalEntry: (text: string, kind?: TerminalEntry['kind']) => void;
  runQuickSql: (sqlText: string, label?: string) => Promise<void>;
  runPythonFileAsync: (source: string, filePath: string) => Promise<void>;
  setTestResultsById: React.Dispatch<React.SetStateAction<Record<string, TestRunResult>>>;
  showToast: (msg: string) => void;
}

/**
 * Handles built-in console commands (`clear`, `help`, `conda`, `pwd`, `cd`, `ls`,
 * `cat`, `grep`, `db`, `reset-db`, `sql`, `py`, `python`, `npm` preview, `tauri`).
 * Returns `true` if handled, `false` to fall through to native shell execution.
 */
export async function tryHandleVirtualTerminalCommand(ctx: VirtualCommandContext): Promise<boolean> {
  const {
    verb,
    rest,
    arg,
    files,
    activeFile,
    activeDatabase,
    sqlDialect,
    terminalCwd,
    setTerminalCwd,
    terminalProfile,
    workspaceRootPath,
    activePythonEnv,
    setActivePythonEnv,
    setTerminalEntries,
    appendTerminalEntry,
    runQuickSql,
    runPythonFileAsync,
    setTestResultsById,
    showToast,
  } = ctx;

  if (verb === 'clear' || verb === 'cls') {
    setTerminalEntries([]);
    return true;
  }

  if (verb === 'help' || verb === '?') {
    appendTerminalEntry(TERMINAL_HELP_TEXT, 'info');
    return true;
  }

  if (
    verb === 'conda' ||
    verb === 'anaconda' ||
    verb === 'mamba' ||
    (verb === 'source' && (rest[0] ?? '').toLowerCase() === 'activate') ||
    (verb === 'python' && (rest[0] ?? '').toLowerCase() === 'envs')
  ) {
    const sub = (rest[0] ?? '').toLowerCase();
    const sub2 = (rest[1] ?? '').toLowerCase();

    if (
      (sub === 'env' && sub2 === 'list') ||
      (sub === 'info' && sub2.includes('env')) ||
      sub === 'envs' ||
      sub === 'list'
    ) {
      appendTerminalEntry('Scanning Anaconda, Miniconda, venv, and system Python environments…', 'info');
      const envs = await detectPythonEnvs(workspaceRootPath);
      if (envs.length === 0) {
        appendTerminalEntry('No Python environments detected on this machine.', 'error');
        return true;
      }
      const lines = envs.map((e) => {
        const mark = activePythonEnv?.path.toLowerCase() === e.path.toLowerCase() ? '* ' : '  ';
        return `${mark}${e.name.padEnd(18)} [${e.kind.padEnd(6)}] ${e.version ?? ''}  ${e.path}`;
      });
      appendTerminalEntry(
        `Detected Python environments (* = active):\n${lines.join('\n')}\n\nActivate with: conda activate <name>`,
        'output'
      );
      return true;
    }

    if (sub === 'activate' || (verb === 'source' && sub === 'activate')) {
      const targetName = rest[1]?.trim() || 'base';
      const envs = await detectPythonEnvs(workspaceRootPath);
      const match = envs.find(
        (e) =>
          e.name.toLowerCase() === targetName.toLowerCase() ||
          e.path.toLowerCase().includes(targetName.toLowerCase())
      );
      if (!match) {
        const available = envs.map((e) => e.name).join(', ') || '(none)';
        appendTerminalEntry(
          `Environment "${targetName}" not found.\nAvailable environments: ${available}\nTip: run "conda env list" to inspect all paths.`,
          'error'
        );
        return true;
      }
      setActivePythonEnv(match);
      setAppConfig('mindforge_active_python_env_v1', match);
      appendTerminalEntry(
        `Activated (${match.kind}) ${match.name}${match.version ? ` · ${match.version}` : ''}\nInterpreter: ${match.path}`,
        'output'
      );
      showToast(`Python env: ${match.name} (${match.kind})`);
      return true;
    }

    if (sub === 'deactivate') {
      setActivePythonEnv(null);
      removeAppConfig('mindforge_active_python_env_v1');
      appendTerminalEntry('Deactivated custom Python environment (reverted to default system Python).', 'info');
      showToast('Python env deactivated');
      return true;
    }
  }

  if (verb === 'pwd') {
    const rootName = workspaceRootPath
      ? workspaceRootPath.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() || 'workspace'
      : 'workspace';
    appendTerminalEntry(terminalCwd ? `~/${rootName}/${terminalCwd}` : `~/${rootName}`, 'info');
    return true;
  }

  if (verb === 'cd') {
    const targetRaw = arg.replace(/^["']|["']$/g, '').trim();
    if (!targetRaw || targetRaw === '~' || targetRaw === '/' || targetRaw === '~/') {
      setTerminalCwd('');
      return true;
    }
    const resolved = resolvePosixPath(terminalCwd, targetRaw);
    if (!resolved) {
      setTerminalCwd('');
      return true;
    }
    const normLower = resolved.toLowerCase();
    const isDir = files.some((f) => f.path.toLowerCase().startsWith(`${normLower}/`));
    if (isDir) {
      setTerminalCwd(resolved);
      return true;
    }
    const matchedFile = files.find((f) => f.path.toLowerCase() === normLower);
    if (matchedFile) {
      const parent = matchedFile.path.includes('/')
        ? matchedFile.path.slice(0, matchedFile.path.lastIndexOf('/'))
        : '';
      setTerminalCwd(parent);
      appendTerminalEntry(
        `bash: cd: ${targetRaw}: Not a directory — switched to ${parent ? `${parent}/` : '/'}`,
        'info'
      );
      return true;
    }
    appendTerminalEntry(`bash: cd: ${targetRaw}: No such file or directory`, 'error');
    return true;
  }

  if ((verb === 'source' || verb === '.') && arg.includes('.bashrc')) {
    appendTerminalEntry(
      terminalProfile.bashrcExists
        ? `Loaded profile: ${terminalProfile.bashrcPath} (${terminalProfile.user}@${terminalProfile.host} ${terminalProfile.shellLabel})`
        : `No ~/.bashrc found at ${terminalProfile.bashrcPath} — using MF IDE Git Bash profile defaults.`,
      'info'
    );
    return true;
  }

  if (verb === 'ls') {
    const lsTarget =
      arg && !arg.startsWith('-') ? resolvePosixPath(terminalCwd, arg) : terminalCwd;
    const prefix = lsTarget ? `${lsTarget.toLowerCase()}/` : '';
    const dirs = new Set<string>();
    const directFiles: Array<{ path: string; name: string; lines: number }> = [];

    for (const f of files) {
      const low = f.path.toLowerCase();
      if (prefix && !low.startsWith(prefix)) continue;
      const restPath = prefix ? f.path.slice(prefix.length) : f.path;
      if (!restPath) continue;
      const slashIdx = restPath.indexOf('/');
      if (slashIdx !== -1) {
        dirs.add(`${restPath.slice(0, slashIdx)}/`);
      } else {
        directFiles.push({ path: f.path, name: restPath, lines: f.content.split('\n').length });
      }
    }

    const out = [
      ...Array.from(dirs).sort(),
      ...directFiles
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((f) => `${f.path}:1  (${f.lines}L)`),
    ];

    appendTerminalEntry(
      out.length > 0
        ? out.join('\n')
        : lsTarget
          ? `ls: cannot access '${lsTarget}': No such file or directory`
          : '(empty directory)',
      out.length > 0 ? 'output' : 'info'
    );
    return true;
  }

  if (verb === 'cat') {
    if (!arg) {
      appendTerminalEntry('Usage: cat <file-path>', 'error');
      return true;
    }
    const resolved = resolvePosixPath(terminalCwd, arg).toLowerCase();
    const norm = arg.toLowerCase();
    const found =
      files.find((f) => f.path.toLowerCase() === resolved) ??
      files.find((f) => f.path.toLowerCase() === norm) ??
      files.find((f) => f.name.toLowerCase() === norm) ??
      files.find((f) => f.path.toLowerCase().includes(norm));
    if (!found) {
      appendTerminalEntry(`cat: ${arg}: No such file in workspace`, 'error');
      return true;
    }
    const preview = found.content
      .split('\n')
      .slice(0, 80)
      .map((l, idx) => `${String(idx + 1).padStart(3, ' ')} | ${l}`)
      .join('\n');
    appendTerminalEntry(`${found.path}:1\n${preview}`, 'output');
    return true;
  }

  if (verb === 'grep') {
    if (!arg) {
      appendTerminalEntry('Usage: grep <pattern>', 'error');
      return true;
    }
    const res = await searchWorkspaceInWorker(files, arg, { maxMatches: 80 });
    if (res.error) {
      appendTerminalEntry(`grep error: ${res.error}`, 'error');
      return true;
    }
    if (res.hits.length === 0) {
      appendTerminalEntry(`No matches for "${arg}" across ${files.length} files.`, 'info');
      return true;
    }
    appendTerminalEntry(
      res.hits.map((h) => `${h.filePath}:${h.line}  ${h.preview}`).join('\n'),
      'output'
    );
    return true;
  }

  if (verb === 'db') {
    const dialect = activeDatabase?.dialect ?? sqlDialect ?? 'postgresql';
    const meta = SQL_DIALECT_META[dialect];
    appendTerminalEntry(
      `Active DB: ${activeDatabase?.name ?? 'Default Sandbox'} (${meta.label} · driver: ${meta.pythonDriver})\nBanner: ${meta.versionBanner}`,
      'info'
    );
    return true;
  }

  if (verb === 'reset-db') {
    resetSqlSandboxDb(activeDatabase?.id ?? 'default');
    appendTerminalEntry('Sandbox database tables reset to initial seed state.', 'info');
    return true;
  }

  if (verb === 'sql') {
    if (!arg) {
      appendTerminalEntry('Usage: sql SELECT * FROM users;', 'error');
      return true;
    }
    void runQuickSql(arg, 'console.sql');
    return true;
  }

  if (verb === 'py') {
    if (!arg) {
      appendTerminalEntry(
        'Usage: py <expression or statement>  (e.g. py sum(x*x for x in range(10)))',
        'error'
      );
      return true;
    }
    const looksLikeStmt =
      /^(print\b|for\b|if\b|while\b|def\b|class\b|import\b|from\b|with\b|[A-Za-z_]\w*\s*=[^=])/.test(
        arg
      );
    await runPythonFileAsync(looksLikeStmt ? arg : `print(${arg})`, '<repl>');
    return true;
  }

  if (verb === 'python' || verb === 'python3') {
    const target = rest.join(' ').trim();
    const resolved = target ? resolvePosixPath(terminalCwd, target).toLowerCase() : '';
    const found = target
      ? files.find((f) => f.path.toLowerCase() === resolved) ??
        files.find((f) => f.path.toLowerCase() === target.toLowerCase()) ??
        files.find((f) => f.name.toLowerCase() === target.toLowerCase())
      : activeFile?.language === 'python'
        ? activeFile
        : null;
    if (!found) {
      appendTerminalEntry(
        target ? `python: can't open file '${target}'` : 'Usage: python <file.py> (or open a .py file)',
        'error'
      );
      return true;
    }
    await runPythonFileAsync(found.content, found.path);
    return true;
  }

  if (verb === 'npm' && !isTauriRuntime()) {
    const sub = (rest[0] ?? '').toLowerCase();
    const script = sub === 'run' ? (rest[1] ?? '').toLowerCase() : sub;

    if (script === 'test' || script === 't') {
      const suite = discoverWorkspaceTests(files);
      if (suite.length === 0) {
        appendTerminalEntry(
          'No workspace tests found (`def test_*` in .py or `test(...)` in .js/.ts). Open the Test Runner sidebar to create a starter test file.',
          'info'
        );
        return true;
      }
      appendTerminalEntry(`Running ${suite.length} discovered workspace test(s)…`, 'info');
      let passed = 0;
      let failed = 0;
      for (const testCase of suite) {
        const file = files.find((f) => f.id === testCase.fileId);
        if (!file) continue;
        setTestResultsById((prev) => ({
          ...prev,
          [testCase.id]: { testId: testCase.id, status: 'running', durationMs: 0 },
        }));
        const res = await executeDiscoveredTest(testCase, file, files, activeDatabase);
        setTestResultsById((prev) => ({ ...prev, [testCase.id]: res }));
        if (res.status === 'pass') {
          passed++;
          appendTerminalEntry(
            `  PASS ${testCase.filePath}:${testCase.line} ${testCase.name} (${res.durationMs}ms)`,
            'output'
          );
        } else {
          failed++;
          appendTerminalEntry(
            `  FAIL ${testCase.filePath}:${res.errorLine ?? testCase.line} ${testCase.name}\n       ${
              res.error ?? 'Assertion failed'
            }`,
            'error'
          );
        }
      }
      appendTerminalEntry(
        `Test summary: ${passed} passed, ${failed} failed (${suite.length} total).`,
        failed > 0 ? 'error' : 'info'
      );
      return true;
    }

    if (script === 'dev' || script === 'start') {
      try {
        const res = await fetch('/api/health');
        const data = (await res.json()) as { ok?: boolean; app?: string };
        appendTerminalEntry(
          data.ok
            ? `Dev server active (${data.app ?? 'mindforge-web'}) on ${window.location.origin}.`
            : 'Dev server responded with non-OK status.',
          data.ok ? 'output' : 'error'
        );
      } catch {
        appendTerminalEntry('Dev server health check failed. Start locally with `npm run dev`.', 'error');
      }
      return true;
    }

    if (script === 'publish' || script === 'release') {
      try {
        const res = await fetch('/api/release');
        const ct = res.headers.get('content-type') ?? '';
        if (!res.ok || !ct.toLowerCase().includes('application/json')) {
          throw new Error('Local API server not running');
        }
        const data = (await res.json()) as { version?: string; channel?: string };
        appendTerminalEntry(
          `Release pipeline ready (current v${data.version ?? '1.2.5'} · ${
            data.channel ?? 'stable'
          }). Run \`npm run publish\` locally to release.`,
          'info'
        );
      } catch {
        appendTerminalEntry('Run `npm run publish` in your local shell to tag a release.', 'info');
      }
      return true;
    }

    appendTerminalEntry(
      'Available npm scripts: dev, test, build, lint, publish, release, tauri:dev, tauri:build.',
      'info'
    );
    return true;
  }

  if (verb === 'tauri' || verb === 'sysinfo') {
    if (!isTauriRuntime()) {
      appendTerminalEntry(
        'Running in browser preview. Run `npm run tauri:dev` locally to launch the native Tauri v2 desktop app.',
        'info'
      );
      return true;
    }
    const info = await tauriGetSystemInfo();
    appendTerminalEntry(
      info
        ? `Tauri v2 Native Desktop · ${info.os}/${info.arch}\nAppData: ${info.appDataDir}\nCWD: ${info.cwd}`
        : 'Tauri v2 runtime active.',
      'info'
    );
    return true;
  }

  return false;
}
