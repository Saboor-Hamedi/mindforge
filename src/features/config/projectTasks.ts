/**
 * @file src/features/config/projectTasks.ts
 * @description Language-agnostic project task detector scanning `package.json`, `Cargo.toml`,
 * `pyproject.toml`, `go.mod`, `Makefile`, `.vscode/tasks.json`, and `.mindforge/tasks.json`.
 */
import type { FileWithPath } from '../../types';
import { stripJsonComments } from './editorConfig';

export type ProjectTaskSource =
  | 'npm'
  | 'cargo'
  | 'python'
  | 'go'
  | 'make'
  | 'vscode'
  | 'mindforge';

export interface ProjectTask {
  id: string;
  label: string;
  command: string;
  source: ProjectTaskSource;
  group?: 'build' | 'test' | 'dev' | 'lint' | 'task';
  detail?: string;
}

function inferGroup(label: string, cmd: string): ProjectTask['group'] {
  const s = `${label} ${cmd}`.toLowerCase();
  if (/\b(test|pytest|vitest|jest|mocha|spec)\b/.test(s)) return 'test';
  if (/\b(build|compile|bundle|tsc)\b/.test(s)) return 'build';
  if (/\b(dev|start|serve|watch)\b/.test(s)) return 'dev';
  if (/\b(lint|eslint|clippy|ruff|mypy|fmt|format|check|vet)\b/.test(s)) return 'lint';
  return 'task';
}

function detectPackageJsonTasks(file: FileWithPath): ProjectTask[] {
  try {
    const parsed = JSON.parse(file.content) as { scripts?: Record<string, unknown> };
    const scripts = parsed?.scripts;
    if (!scripts || typeof scripts !== 'object') return [];
    return Object.entries(scripts)
      .filter(([, cmd]) => typeof cmd === 'string' && cmd.trim().length > 0)
      .map(([name, cmd]) => ({
        id: `npm:${file.path}:${name}`,
        label: `npm: ${name}`,
        command: `npm run ${name}`,
        source: 'npm' as const,
        group: inferGroup(name, String(cmd)),
        detail: String(cmd).trim(),
      }));
  } catch {
    return [];
  }
}

function detectCargoTasks(file: FileWithPath): ProjectTask[] {
  const prefix = file.path.includes('/') ? `--manifest-path "${file.path}" ` : '';
  return [
    { id: `cargo:${file.path}:build`, label: 'cargo: build', command: `cargo build ${prefix}`.trim(), source: 'cargo', group: 'build', detail: 'Compile Rust crate' },
    { id: `cargo:${file.path}:test`, label: 'cargo: test', command: `cargo test ${prefix}`.trim(), source: 'cargo', group: 'test', detail: 'Run Rust test suite' },
    { id: `cargo:${file.path}:run`, label: 'cargo: run', command: `cargo run ${prefix}`.trim(), source: 'cargo', group: 'dev', detail: 'Run binary target' },
    { id: `cargo:${file.path}:clippy`, label: 'cargo: clippy', command: `cargo clippy ${prefix}`.trim(), source: 'cargo', group: 'lint', detail: 'Run Clippy lints' },
  ];
}

function detectPythonTasks(file: FileWithPath): ProjectTask[] {
  const tasks: ProjectTask[] = [
    { id: `py:${file.path}:pytest`, label: 'python: pytest', command: 'pytest', source: 'python', group: 'test', detail: 'Run pytest test suite' },
  ];
  const lower = file.content.toLowerCase();
  if (lower.includes('[tool.ruff')) {
    tasks.push({ id: `py:${file.path}:ruff`, label: 'python: ruff check', command: 'ruff check .', source: 'python', group: 'lint', detail: 'Lint with Ruff' });
  }
  if (lower.includes('[tool.mypy')) {
    tasks.push({ id: `py:${file.path}:mypy`, label: 'python: mypy', command: 'mypy .', source: 'python', group: 'lint', detail: 'Type-check with mypy' });
  }
  return tasks;
}

function detectGoTasks(file: FileWithPath): ProjectTask[] {
  return [
    { id: `go:${file.path}:build`, label: 'go: build ./...', command: 'go build ./...', source: 'go', group: 'build', detail: 'Build all Go packages' },
    { id: `go:${file.path}:test`, label: 'go: test ./...', command: 'go test ./...', source: 'go', group: 'test', detail: 'Run all Go tests' },
    { id: `go:${file.path}:vet`, label: 'go: vet ./...', command: 'go vet ./...', source: 'go', group: 'lint', detail: 'Run static analysis' },
  ];
}

function detectMakefileTasks(file: FileWithPath): ProjectTask[] {
  const tasks: ProjectTask[] = [];
  const seen = new Set<string>();
  const targetRe = /^([A-Za-z0-9][A-Za-z0-9_.-]*)\s*:(?!=)/gm;
  let m: RegExpExecArray | null;
  while ((m = targetRe.exec(file.content)) !== null) {
    const name = m[1];
    if (name.startsWith('.') || seen.has(name)) continue;
    seen.add(name);
    tasks.push({
      id: `make:${file.path}:${name}`,
      label: `make: ${name}`,
      command: `make ${name}`,
      source: 'make',
      group: inferGroup(name, name),
      detail: `Target in ${file.path}`,
    });
    if (tasks.length >= 24) break;
  }
  return tasks;
}

function detectJsonTasksFile(file: FileWithPath, source: 'vscode' | 'mindforge'): ProjectTask[] {
  try {
    const parsed = JSON.parse(stripJsonComments(file.content)) as {
      tasks?: Array<{ label?: string; command?: string; args?: string[]; group?: unknown }>;
    };
    const list = parsed?.tasks;
    if (!Array.isArray(list)) return [];
    const out: ProjectTask[] = [];
    for (const item of list) {
      if (!item || typeof item.command !== 'string' || !item.command.trim()) continue;
      const args = Array.isArray(item.args)
        ? item.args.map((a) => (/\s/.test(String(a)) ? `"${String(a)}"` : String(a))).join(' ')
        : '';
      const fullCmd = args ? `${item.command.trim()} ${args}` : item.command.trim();
      const label = (item.label && item.label.trim()) || fullCmd;
      let group: ProjectTask['group'] = inferGroup(label, fullCmd);
      if (item.group === 'build' || (typeof item.group === 'object' && item.group && (item.group as { kind?: string }).kind === 'build')) {
        group = 'build';
      } else if (item.group === 'test' || (typeof item.group === 'object' && item.group && (item.group as { kind?: string }).kind === 'test')) {
        group = 'test';
      }
      out.push({
        id: `${source}:${file.path}:${label}`,
        label,
        command: fullCmd,
        source,
        group,
        detail: file.path,
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Discovers runnable workspace tasks from common build manifests and task configs.
 * Custom `.mindforge/tasks.json` and `.vscode/tasks.json` tasks appear first.
 */
export function detectProjectTasks(files: FileWithPath[]): ProjectTask[] {
  const tasks: ProjectTask[] = [];
  const rootFiles = files.filter((f) => f.kind === 'file');

  for (const file of rootFiles) {
    const norm = file.path.replace(/\\/g, '/').replace(/^\/+/, '');
    const lower = norm.toLowerCase();
    const isRootLevel = !norm.includes('/');

    if (lower === '.mindforge/tasks.json') {
      tasks.unshift(...detectJsonTasksFile(file, 'mindforge'));
    } else if (lower === '.vscode/tasks.json') {
      tasks.unshift(...detectJsonTasksFile(file, 'vscode'));
    } else if (isRootLevel && lower === 'package.json') {
      tasks.push(...detectPackageJsonTasks(file));
    } else if (isRootLevel && lower === 'cargo.toml') {
      tasks.push(...detectCargoTasks(file));
    } else if (isRootLevel && lower === 'pyproject.toml') {
      tasks.push(...detectPythonTasks(file));
    } else if (isRootLevel && lower === 'go.mod') {
      tasks.push(...detectGoTasks(file));
    } else if (isRootLevel && (lower === 'makefile' || lower === 'gnumakefile')) {
      tasks.push(...detectMakefileTasks(file));
    }
  }

  return tasks;
}
