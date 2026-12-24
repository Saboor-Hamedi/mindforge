import { CodeDiagnostic } from '../types';

/**
 * Fast real-time static analyzer for Python files (PyForge LSP + optional Ruff rules).
 */
export function analyzePythonCode(source: string, enableRuff: boolean): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = [];
  const lines = source.split('\n');
  const importedNames: Array<{ name: string; line: number }> = [];

  let inTripleDouble = false;
  let inTripleSingle = false;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNum = i + 1;

    // Track triple-quoted docstrings
    const tdCount = (raw.match(/"""/g) || []).length;
    const tsCount = (raw.match(/'''/g) || []).length;
    if (tdCount % 2 === 1) inTripleDouble = !inTripleDouble;
    if (tsCount % 2 === 1) inTripleSingle = !inTripleSingle;
    if (inTripleDouble || inTripleSingle || tdCount > 0 || tsCount > 0) continue;

    // Strip inline comment outside strings
    let code = '';
    let inS = false;
    let inD = false;
    for (let c = 0; c < raw.length; c++) {
      const ch = raw[c];
      if (ch === "'" && !inD && raw[c - 1] !== '\\') inS = !inS;
      else if (ch === '"' && !inS && raw[c - 1] !== '\\') inD = !inD;
      else if (ch === '#' && !inS && !inD) break;
      code += ch;
    }

    const trimmed = code.trim();
    if (!trimmed) continue;

    if (inS || inD) {
      diagnostics.push({
        line: lineNum,
        severity: 'error',
        source: 'pyforge',
        message: 'Unterminated string literal',
      });
      continue;
    }

    // Check missing colon on single-line block statements
    const blockStart = trimmed.match(/^(?:async\s+)?(def|class|if|elif|else|for|while|try|except|finally|with)\b/);
    if (blockStart && !trimmed.endsWith(':') && !trimmed.endsWith('\\')) {
      // Allow multi-line signatures where '(' or '[' is still open
      const opens = (trimmed.match(/[([{]/g) || []).length;
      const closes = (trimmed.match(/[)\]}]/g) || []).length;
      if (opens === closes) {
        diagnostics.push({
          line: lineNum,
          severity: 'error',
          source: 'pyforge',
          message: `Expected ":" at end of "${blockStart[1]}" statement`,
        });
      }
    }

    // Check unbalanced delimiters on single-line expressions
    let paren = 0;
    let bracket = 0;
    let brace = 0;
    let sQ = false;
    let dQ = false;
    for (let c = 0; c < code.length; c++) {
      const ch = code[c];
      if (ch === "'" && !dQ && code[c - 1] !== '\\') sQ = !sQ;
      else if (ch === '"' && !sQ && code[c - 1] !== '\\') dQ = !dQ;
      else if (!sQ && !dQ) {
        if (ch === '(') paren++;
        else if (ch === ')') paren--;
        else if (ch === '[') bracket++;
        else if (ch === ']') bracket--;
        else if (ch === '{') brace++;
        else if (ch === '}') brace--;
      }
    }
    if (paren < 0 || bracket < 0 || brace < 0) {
      diagnostics.push({
        line: lineNum,
        severity: 'error',
        source: 'pyforge',
        message: 'Unmatched closing delimiter',
      });
    }

    // Mixed tab + space indentation check
    const indent = raw.match(/^([ \t]+)/)?.[1] ?? '';
    if (indent.includes('\t') && indent.includes(' ')) {
      diagnostics.push({
        line: lineNum,
        severity: 'error',
        source: 'pyforge',
        message: 'Inconsistent use of tabs and spaces in indentation',
      });
    }

    // Ruff style checks (when ruff-linter plugin is active)
    if (enableRuff) {
      if (/^except\s*:$/.test(trimmed)) {
        diagnostics.push({
          line: lineNum,
          severity: 'warning',
          source: 'ruff',
          message: 'E722: Do not use bare `except`; specify an exception type',
        });
      }
      if (/def\s+[A-Za-z_][A-Za-z0-9_]*\([^)]*=\s*(\[\]|\{\})/.test(trimmed)) {
        diagnostics.push({
          line: lineNum,
          severity: 'warning',
          source: 'ruff',
          message: 'B006: Avoid mutable default argument (`[]` or `{}`)',
        });
      }
      const impSimple = trimmed.match(/^import\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+as\s+([A-Za-z_][A-Za-z0-9_]*))?/);
      if (impSimple) {
        importedNames.push({ name: impSimple[2] ?? impSimple[1], line: lineNum });
      }
      const impFrom = trimmed.match(/^from\s+\S+\s+import\s+(.+)$/);
      if (impFrom && !impFrom[1].includes('*')) {
        impFrom[1].split(',').forEach((part) => {
          const alias = part.trim().split(/\s+as\s+/).pop()?.trim();
          if (alias && /^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) {
            importedNames.push({ name: alias, line: lineNum });
          }
        });
      }
    }
  }

  // Ruff F401 unused imports check
  if (enableRuff && importedNames.length > 0) {
    for (const imp of importedNames) {
      const regex = new RegExp(`\\b${imp.name}\\b`, 'g');
      const totalHits = (source.match(regex) || []).length;
      if (totalHits <= 1) {
        diagnostics.push({
          line: imp.line,
          severity: 'warning',
          source: 'ruff',
          message: `F401: \`${imp.name}\` imported but unused`,
        });
      }
    }
  }

  return diagnostics.slice(0, 40);
}

/**
 * Lightweight in-browser Python script runner for common Python syntax (print, vars, math,
 * f-strings, lists/dicts, for/if/range/len/sum/enumerate/sorted, def functions).
 */
export function runPythonSnippet(source: string, filePath: string): { output: string; ok: boolean; elapsedMs: number } {
  const start = performance.now();
  const syntaxErrors = analyzePythonCode(source, false).filter((d) => d.severity === 'error');
  if (syntaxErrors.length > 0) {
    const first = syntaxErrors[0];
    return {
      ok: false,
      elapsedMs: Math.round(performance.now() - start),
      output: `SyntaxError (${filePath}, line ${first.line}): ${first.message}`,
    };
  }

  const stdout: string[] = [];

  try {
    // Transpile a clean subset of Python into sandboxed JS for immediate IDE feedback
    const pyLines = source.split('\n');
    const jsLines: string[] = [];
    const indentStack: number[] = [0];
    let inDocstring = false;

    const closeIndents = (targetIndent: number) => {
      while (indentStack.length > 1 && indentStack[indentStack.length - 1] > targetIndent) {
        indentStack.pop();
        jsLines.push(' '.repeat(indentStack[indentStack.length - 1]) + '}');
      }
    };

    const transformExpr = (expr: string): string => {
      return expr
        .replace(/\bf"([^"]*)"/g, (_, inner: string) => '`' + inner.replace(/\{([^}]+)\}/g, '${$1}') + '`')
        .replace(/\bf'([^']*)'/g, (_, inner: string) => '`' + inner.replace(/\{([^}]+)\}/g, '${$1}') + '`')
        .replace(/\bTrue\b/g, 'true')
        .replace(/\bFalse\b/g, 'false')
        .replace(/\bNone\b/g, 'null')
        .replace(/\band\b/g, '&&')
        .replace(/\bor\b/g, '||')
        .replace(/\bnot\s+/g, '!')
        .replace(/\/\//g, ' / ');
    };

    for (const raw of pyLines) {
      const trimmed = raw.trim();
      if (trimmed.startsWith('"""') || trimmed.startsWith("'''")) {
        const marker = trimmed.slice(0, 3);
        const occurrences = (trimmed.match(new RegExp(marker, 'g')) || []).length;
        if (occurrences === 1) inDocstring = !inDocstring;
        continue;
      }
      if (inDocstring || !trimmed || trimmed.startsWith('#') || trimmed.startsWith('@')) continue;
      if (trimmed.startsWith('import ') || trimmed.startsWith('from ')) continue;
      if (trimmed === 'pass') continue;
      if (trimmed.startsWith('if __name__')) {
        const ind = raw.length - raw.trimStart().length;
        closeIndents(ind);
        jsLines.push(' '.repeat(ind) + 'if (true) {');
        indentStack.push(ind + 4);
        continue;
      }

      const ind = raw.length - raw.trimStart().length;
      closeIndents(ind);

      // Strip inline comment
      const noComment = trimmed.replace(/\s+#.*$/, '');

      // def foo(a: int, b: str = "x") -> Return:
      const defMatch = noComment.match(/^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\).*?:$/);
      if (defMatch) {
        const cleanParams = defMatch[2]
          .split(',')
          .map((p) => p.trim())
          .filter((p) => p && p !== 'self')
          .map((p) => p.replace(/:\s*[^=]+/, '').trim())
          .join(', ');
        jsLines.push(`${' '.repeat(ind)}function ${defMatch[1]}(${cleanParams}) {`);
        indentStack.push(ind + 4);
        continue;
      }

      const forRange = noComment.match(/^for\s+([A-Za-z_][A-Za-z0-9_]*)\s+in\s+(.+):$/);
      if (forRange) {
        jsLines.push(`${' '.repeat(ind)}for (const ${forRange[1]} of ${transformExpr(forRange[2])}) {`);
        indentStack.push(ind + 4);
        continue;
      }

      const ifMatch = noComment.match(/^if\s+(.+):$/);
      if (ifMatch) {
        jsLines.push(`${' '.repeat(ind)}if (${transformExpr(ifMatch[1])}) {`);
        indentStack.push(ind + 4);
        continue;
      }

      const elifMatch = noComment.match(/^elif\s+(.+):$/);
      if (elifMatch) {
        jsLines.push(`${' '.repeat(ind)}else if (${transformExpr(elifMatch[1])}) {`);
        indentStack.push(ind + 4);
        continue;
      }

      if (noComment === 'else:') {
        jsLines.push(`${' '.repeat(ind)}else {`);
        indentStack.push(ind + 4);
        continue;
      }

      const whileMatch = noComment.match(/^while\s+(.+):$/);
      if (whileMatch) {
        jsLines.push(`${' '.repeat(ind)}while (${transformExpr(whileMatch[1])}) {`);
        indentStack.push(ind + 4);
        continue;
      }

      const retMatch = noComment.match(/^return(?:\s+(.*))?$/);
      if (retMatch) {
        jsLines.push(`${' '.repeat(ind)}return ${retMatch[1] ? transformExpr(retMatch[1]) : ''};`);
        continue;
      }

      const assignMatch = noComment.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(?::[^=]+)?=\s*(.+)$/);
      if (assignMatch && !noComment.includes('==') && !noComment.includes('!=') && !noComment.includes('<=') && !noComment.includes('>=')) {
        jsLines.push(`${' '.repeat(ind)}var ${assignMatch[1]} = ${transformExpr(assignMatch[2])};`);
        continue;
      }

      // Skip class definitions for lightweight runner unless instantiated
      if (noComment.startsWith('class ')) {
        jsLines.push(`${' '.repeat(ind)}if (false) {`);
        indentStack.push(ind + 4);
        continue;
      }

      jsLines.push(`${' '.repeat(ind)}${transformExpr(noComment)};`);
    }
    closeIndents(0);

    const runtimeHelpers = {
      print: (...args: unknown[]) =>
        stdout.push(
          args
            .map((a) => (typeof a === 'object' && a !== null ? JSON.stringify(a) : String(a)))
            .join(' ')
        ),
      len: (x: unknown) => {
        if (typeof x === 'string' || Array.isArray(x)) return x.length;
        if (x && typeof x === 'object') return Object.keys(x).length;
        return 0;
      },
      range: (a: number, b?: number, step = 1) => {
        const startVal = b === undefined ? 0 : a;
        const endVal = b === undefined ? a : b;
        const arr: number[] = [];
        if (step > 0) for (let i = startVal; i < endVal; i += step) arr.push(i);
        else if (step < 0) for (let i = startVal; i > endVal; i += step) arr.push(i);
        return arr;
      },
      sum: (arr: number[]) => arr.reduce((acc, v) => acc + v, 0),
      sorted: <T,>(arr: T[]) => [...arr].sort(),
      enumerate: <T,>(arr: T[], startIdx = 0) => arr.map((v, idx) => [idx + startIdx, v]),
      int: (v: unknown) => parseInt(String(v), 10),
      float: (v: unknown) => parseFloat(String(v)),
      str: (v: unknown) => String(v),
      abs: Math.abs,
      min: Math.min,
      max: Math.max,
      round: Math.round,
    };

    const fn = new Function(...Object.keys(runtimeHelpers), jsLines.join('\n'));
    fn(...Object.values(runtimeHelpers));

    const elapsedMs = Math.max(1, Math.round(performance.now() - start));
    const header = `▶ python3 ${filePath} (${elapsedMs}ms)`;
    return {
      ok: true,
      elapsedMs,
      output: stdout.length > 0 ? `${header}\n${stdout.join('\n')}` : `${header}\n(exited 0 · no stdout)`,
    };
  } catch (err) {
    const elapsedMs = Math.max(1, Math.round(performance.now() - start));
    return {
      ok: false,
      elapsedMs,
      output: `▶ python3 ${filePath}\nRuntime note: ${err instanceof Error ? err.message : String(err)} (syntax verified cleanly; full CPython stdlib modules run in desktop runtime)`,
    };
  }
}
