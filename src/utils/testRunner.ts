import { DatabaseConnection, FileWithPath } from '../types';
import { runPythonInWorker } from './workerClient';

export interface DiscoveredTest {
  id: string;
  fileId: string;
  filePath: string;
  fileName: string;
  language: 'python' | 'javascript' | 'typescript';
  name: string;
  line: number; // 1-based
}

export interface TestRunResult {
  testId: string;
  status: 'idle' | 'running' | 'pass' | 'fail';
  durationMs: number;
  output?: string;
  error?: string;
  errorLine?: number;
}

/**
 * Discovers Python `def test_*` functions and JS/TS `test('name', ...)` / `it('name', ...)` / `function test*` tests.
 */
export function discoverWorkspaceTests(files: FileWithPath[]): DiscoveredTest[] {
  const discovered: DiscoveredTest[] = [];

  for (const file of files) {
    if (
      file.language !== 'python' &&
      file.language !== 'javascript' &&
      file.language !== 'typescript'
    ) {
      continue;
    }

    const lines = file.content.split('\n');

    if (file.language === 'python') {
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/^\s*(?:async\s+)?def\s+(test_[A-Za-z0-9_]*)\s*\(/);
        if (m) {
          discovered.push({
            id: `${file.id}::${m[1]}::${i + 1}`,
            fileId: file.id,
            filePath: file.path,
            fileName: file.name,
            language: 'python',
            name: m[1],
            line: i + 1,
          });
        }
      }
    } else {
      for (let i = 0; i < lines.length; i++) {
        const callMatch = lines[i].match(/^\s*(?:test|it)\s*\(\s*['"`]([^'"`]+)['"`]/);
        if (callMatch) {
          discovered.push({
            id: `${file.id}::${callMatch[1]}::${i + 1}`,
            fileId: file.id,
            filePath: file.path,
            fileName: file.name,
            language: file.language,
            name: callMatch[1],
            line: i + 1,
          });
          continue;
        }
        const fnMatch = lines[i].match(
          /^\s*(?:export\s+)?(?:async\s+)?function\s+(test[A-Z_][A-Za-z0-9_]*)\s*\(/
        );
        if (fnMatch) {
          discovered.push({
            id: `${file.id}::${fnMatch[1]}::${i + 1}`,
            fileId: file.id,
            filePath: file.path,
            fileName: file.name,
            language: file.language,
            name: fnMatch[1],
            line: i + 1,
          });
        }
      }
    }
  }

  return discovered;
}

/**
 * Executes a single discovered Python or JS/TS test case (Python runs off-thread via Web Worker).
 */
export async function executeDiscoveredTest(
  test: DiscoveredTest,
  file: FileWithPath,
  allFiles: FileWithPath[],
  activeDatabase?: DatabaseConnection | null
): Promise<TestRunResult> {
  const start = performance.now();

  if (test.language === 'python') {
    // Strip `if __name__ == "__main__":` guards cleanly by appending a direct test invocation
    const harness = [
      file.content,
      '',
      '# --- MF Test Runner Harness ---',
      `__mf_test_result__ = ${test.name}()`,
      `print("__MF_TEST_PASS__:${test.name}")`,
    ].join('\n');

    const res = await runPythonInWorker(harness, file.path, allFiles, activeDatabase);
    const durationMs = Math.max(1, Math.round(performance.now() - start));
    const passed = res.ok && res.output.includes(`__MF_TEST_PASS__:${test.name}`);

    if (passed) {
      const cleanedOut = res.output
        .split('\n')
        .filter((l) => !l.includes('__MF_TEST_PASS__:'))
        .join('\n')
        .trim();
      return {
        testId: test.id,
        status: 'pass',
        durationMs,
        output: cleanedOut,
      };
    }

    const lineMatch = res.output.match(/line\s+(\d+)/i);
    const errorLine = lineMatch ? Number(lineMatch[1]) : test.line;
    return {
      testId: test.id,
      status: 'fail',
      durationMs,
      error: res.output.trim() || `Assertion failed in ${test.name}`,
      errorLine,
    };
  }

  // JS / TS lightweight test runner with assert + expect(...) helpers
  try {
    let runnable = file.content
      .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
      .replace(/\bexport\s+(default\s+)?/g, '');
    if (file.language === 'typescript') {
      runnable = runnable
        .replace(/^\s*(?:interface|type)\s+[A-Za-z_][A-Za-z0-9_]*(?:<[^>]+>)?\s*(?:=\s*[^;]+;|\{[\s\S]*?\})/gm, '')
        .replace(/(:\s*[A-Za-z_][A-Za-z0-9_<>\[\]|&\s.?]*)(?=\s*[,)=;])/g, '')
        .replace(/\s+as\s+[A-Za-z_][A-Za-z0-9_<>\[\]|&]+/g, '');
    }

    const logs: string[] = [];
    const registered = new Map<string, () => unknown>();
    const registerTest = (name: string, fn: () => unknown) => {
      registered.set(name, fn);
    };
    const expect = (actual: unknown) => ({
      toBe: (expected: unknown) => {
        if (actual !== expected) {
          throw new Error(`Expected ${JSON.stringify(actual)} to be ${JSON.stringify(expected)}`);
        }
      },
      toEqual: (expected: unknown) => {
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
          throw new Error(`Expected ${JSON.stringify(actual)} to equal ${JSON.stringify(expected)}`);
        }
      },
      toBeTruthy: () => {
        if (!actual) throw new Error(`Expected ${JSON.stringify(actual)} to be truthy`);
      },
      toContain: (item: unknown) => {
        const ok =
          typeof actual === 'string'
            ? actual.includes(String(item))
            : Array.isArray(actual) && actual.includes(item);
        if (!ok) throw new Error(`Expected ${JSON.stringify(actual)} to contain ${JSON.stringify(item)}`);
      },
    });
    const assert = (cond: unknown, msg?: string) => {
      if (!cond) throw new Error(msg || 'Assertion failed');
    };
    const mockConsole = {
      log: (...args: unknown[]) => logs.push(args.map(String).join(' ')),
      warn: (...args: unknown[]) => logs.push(args.map(String).join(' ')),
      error: (...args: unknown[]) => logs.push(args.map(String).join(' ')),
    };

    const runnerFn = new Function(
      'test',
      'it',
      'describe',
      'expect',
      'assert',
      'console',
      `${runnable}\nif (typeof ${/^[A-Za-z_$]\w*$/.test(test.name) ? test.name : '__none__'} === 'function') { test(${JSON.stringify(test.name)}, ${/^[A-Za-z_$]\w*$/.test(test.name) ? test.name : '() => {}'}); }`
    );

    runnerFn(
      registerTest,
      registerTest,
      (_suite: string, fn: () => void) => fn(),
      expect,
      assert,
      mockConsole
    );

    const targetFn = registered.get(test.name);
    if (!targetFn) {
      throw new Error(`Could not locate executable test body for "${test.name}"`);
    }
    await targetFn();

    return {
      testId: test.id,
      status: 'pass',
      durationMs: Math.max(1, Math.round(performance.now() - start)),
      output: logs.join('\n'),
    };
  } catch (err) {
    return {
      testId: test.id,
      status: 'fail',
      durationMs: Math.max(1, Math.round(performance.now() - start)),
      error: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
      errorLine: test.line,
    };
  }
}
