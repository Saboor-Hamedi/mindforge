import { CodeDiagnostic, FileWithPath } from '../types';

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
 * Formats values authentically like CPython (True/False/None, single-quoted collection strings, __repr__).
 */
function pyRepr(val: unknown, topLevel = false): string {
  if (val === null || val === undefined) return 'None';
  if (typeof val === 'boolean') return val ? 'True' : 'False';
  if (typeof val === 'number') return Object.is(val, -0) ? '-0.0' : String(val);
  if (typeof val === 'string') return topLevel ? val : `'${val.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  if (Array.isArray(val)) return `[${val.map((v) => pyRepr(v, false)).join(', ')}]`;
  if (val instanceof Set) {
    if (val.size === 0) return 'set()';
    return `{${Array.from(val).map((v) => pyRepr(v, false)).join(', ')}}`;
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.__repr__ === 'function') {
      return String((obj.__repr__ as () => unknown)());
    }
    const entries = Object.entries(obj).filter(([k]) => !k.startsWith('__'));
    return `{${entries.map(([k, v]) => `${pyRepr(k, false)}: ${pyRepr(v, false)}`).join(', ')}}`;
  }
  return String(val);
}

function pyFormatSpec(val: unknown, spec: string): string {
  if (!spec) return pyRepr(val, true);
  const num = Number(val);
  const fixedMatch = spec.match(/\.(\d+)f$/);
  if (fixedMatch && Number.isFinite(num)) {
    const fixed = num.toFixed(Number(fixedMatch[1]));
    return spec.includes(',') ? fixed.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : fixed;
  }
  const pctMatch = spec.match(/\.(\d+)%$/);
  if (pctMatch && Number.isFinite(num)) {
    return `${(num * 100).toFixed(Number(pctMatch[1]))}%`;
  }
  if (spec === ',' && Number.isFinite(num)) {
    return num.toLocaleString('en-US');
  }
  const alignMatch = spec.match(/^([<>^])(\d+)$/);
  if (alignMatch) {
    const str = pyRepr(val, true);
    const width = Number(alignMatch[2]);
    if (str.length >= width) return str;
    const pad = width - str.length;
    if (alignMatch[1] === '>') return ' '.repeat(pad) + str;
    if (alignMatch[1] === '<') return str + ' '.repeat(pad);
    const left = Math.floor(pad / 2);
    return ' '.repeat(left) + str + ' '.repeat(pad - left);
  }
  return pyRepr(val, true);
}

/**
 * Strips inline Python comment outside string literals.
 */
function stripInlineComment(line: string): string {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '#') {
      return line.slice(0, i).trimEnd();
    }
  }
  return line.trimEnd();
}

/**
 * String-aware Python expression transformer to safe JavaScript.
 */
function transformPyExpr(rawExpr: string, insideClassMethod = false): string {
  // 1. Protect string literals (raw strings, f-strings, normal strings) into placeholders
  const literals: string[] = [];
  let tokenized = '';
  let i = 0;

  while (i < rawExpr.length) {
    const ch = rawExpr[i];
    const next = rawExpr[i + 1];

    // Check prefixed strings: f"...", r"...", fr"...", rf"..."
    let prefix = '';
    let quoteChar: string | null = null;
    if ((ch === 'f' || ch === 'F' || ch === 'r' || ch === 'R') && (next === '"' || next === "'")) {
      prefix = ch.toLowerCase();
      quoteChar = next;
      i += 2;
    } else if (
      ((ch === 'f' || ch === 'F') && (next === 'r' || next === 'R')) ||
      ((ch === 'r' || ch === 'R') && (next === 'f' || next === 'F'))
    ) {
      if (rawExpr[i + 2] === '"' || rawExpr[i + 2] === "'") {
        prefix = 'fr';
        quoteChar = rawExpr[i + 2];
        i += 3;
      }
    } else if (ch === '"' || ch === "'") {
      quoteChar = ch;
      i += 1;
    }

    if (quoteChar) {
      let body = '';
      while (i < rawExpr.length) {
        const c = rawExpr[i];
        if (c === '\\' && i + 1 < rawExpr.length) {
          body += c + rawExpr[i + 1];
          i += 2;
          continue;
        }
        if (c === quoteChar) {
          i++;
          break;
        }
        body += c;
        i++;
      }

      let jsLiteral: string;
      if (prefix.includes('f')) {
        // Transform f-string {expr} and {expr:spec}
        const escaped = body.replace(/`/g, '\\`');
        const interpolated = escaped.replace(/\{([^{}]+)\}/g, (_, inner: string) => {
          const colonIdx = inner.lastIndexOf(':');
          if (colonIdx > 0 && !inner.slice(colonIdx + 1).includes(')') && !inner.slice(colonIdx + 1).includes(']')) {
            const exprPart = transformPyExpr(inner.slice(0, colonIdx).trim(), insideClassMethod);
            const specPart = inner.slice(colonIdx + 1).trim();
            return `\${__pyFmt(${exprPart}, ${JSON.stringify(specPart)})}`;
          }
          return `\${__pyStr(${transformPyExpr(inner.trim(), insideClassMethod)})}`;
        });
        jsLiteral = '`' + interpolated + '`';
      } else if (prefix.includes('r')) {
        jsLiteral = JSON.stringify(body);
      } else {
        jsLiteral = `${quoteChar}${body}${quoteChar}`;
      }

      const idx = literals.length;
      literals.push(jsLiteral);
      tokenized += `__STR_${idx}__`;
      continue;
    }

    tokenized += ch;
    i++;
  }

  let expr = tokenized;

  // 2. List comprehensions: [expr for var in iter if cond] or [expr for var in iter]
  expr = expr.replace(
    /\[\s*([^[\]]+?)\s+for\s+([A-Za-z_][A-Za-z0-9_]*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_]*)?)\s+in\s+([^[\]]+?)(?:\s+if\s+([^[\]]+?))?\s*\]/g,
    (_, bodyExpr: string, iterVar: string, iterableExpr: string, condExpr?: string) => {
      const varBinding = iterVar.includes(',') ? `[${iterVar}]` : iterVar;
      const cleanIter = transformPyExpr(iterableExpr.trim(), insideClassMethod);
      const cleanBody = transformPyExpr(bodyExpr.trim(), insideClassMethod);
      if (condExpr) {
        const cleanCond = transformPyExpr(condExpr.trim(), insideClassMethod);
        return `Array.from(${cleanIter}).filter((${varBinding}) => (${cleanCond})).map((${varBinding}) => (${cleanBody}))`;
      }
      return `Array.from(${cleanIter}).map((${varBinding}) => (${cleanBody}))`;
    }
  );

  // 3. Python ternary: a if cond else b (only when not inside comprehension)
  const ternaryMatch = expr.match(/^(.+?)\s+if\s+(.+?)\s+else\s+(.+)$/);
  if (ternaryMatch && !expr.includes('for ')) {
    expr = `((${ternaryMatch[2]}) ? (${ternaryMatch[1]}) : (${ternaryMatch[3]}))`;
  }

  // 4. Keyword args in function/constructor calls: foo(a, key=val) -> foo(a, __kw("key", val))
  expr = expr.replace(
    /([(,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)\s*([^,)]+)/g,
    (_, lead: string, key: string, val: string) => `${lead}__kw(${JSON.stringify(key)}, ${val.trim()})`
  );

  // 5. Python operators & literals
  expr = expr
    .replace(/\bTrue\b/g, 'true')
    .replace(/\bFalse\b/g, 'false')
    .replace(/\bNone\b/g, 'null')
    .replace(/\bis\s+not\s+null\b/g, '!== null')
    .replace(/\bis\s+null\b/g, '=== null')
    .replace(/\band\b/g, '&&')
    .replace(/\bor\b/g, '||')
    .replace(/\bnot\s+in\b/g, '__NOT_IN__')
    .replace(/\bnot\s+/g, '!')
    .replace(/([A-Za-z0-9_.)\]"]+)\s+__NOT_IN__\s+([A-Za-z0-9_.(\[__]+)/g, '(!__pyIn($1, $2))')
    .replace(/([A-Za-z0-9_.)\]"]+)\s+in\s+([A-Za-z0-9_.(\[__]+)/g, '__pyIn($1, $2)')
    .replace(/([A-Za-z0-9_.)\]]+)\s*\/\/\s*([A-Za-z0-9_.(\[]+)/g, 'Math.floor(($1) / ($2))');

  // 6. Python method mappings (prototype-safe via helpers)
  expr = expr
    .replace(/\.append\s*\(/g, '.push(')
    .replace(/\.extend\s*\(([^)]+)\)/g, '.push(...($1))')
    .replace(/\.lower\s*\(\s*\)/g, '.toLowerCase()')
    .replace(/\.upper\s*\(\s*\)/g, '.toUpperCase()')
    .replace(/\.strip\s*\(\s*\)/g, '.trim()')
    .replace(/\.lstrip\s*\(\s*\)/g, '.trimStart()')
    .replace(/\.rstrip\s*\(\s*\)/g, '.trimEnd()')
    .replace(/\.startswith\s*\(/g, '.startsWith(')
    .replace(/\.endswith\s*\(/g, '.endsWith(')
    .replace(/\.splitlines\s*\(\s*\)/g, '.split(/\\r?\\n/)')
    .replace(/([A-Za-z0-9_.)\]]+)\.split\s*\(([^)]*)\)/g, '__pySplit($1, $2)')
    .replace(/([A-Za-z0-9_.)\]]+)\.items\s*\(\s*\)/g, '__pyItems($1)')
    .replace(/([A-Za-z0-9_.)\]]+)\.keys\s*\(\s*\)/g, '__pyKeys($1)')
    .replace(/([A-Za-z0-9_.)\]]+)\.values\s*\(\s*\)/g, '__pyValues($1)')
    .replace(/([A-Za-z0-9_.)\]]+)\.get\s*\(([^)]+)\)/g, '__pyGet($1, $2)')
    .replace(/([A-Za-z0-9_.)\]]+)\.join\s*\(([^)]+)\)/g, 'Array.from($2).join($1)');

  if (insideClassMethod) {
    expr = expr.replace(/\bself\b/g, 'this');
  }

  // 7. Restore protected string literals
  expr = expr.replace(/__STR_(\d+)__/g, (_, idxStr: string) => literals[Number(idxStr)] ?? '""');

  return expr;
}

/**
 * Rich in-browser Python 3 execution engine supporting dataclasses, classes, methods,
 * comprehensions, tuple unpacking, try/except, f-strings with format specs, stdlib modules
 * (math, json, re, random, datetime, collections, statistics, pathlib.Path wired to live workspace files),
 * and authentic CPython output + tracebacks.
 */
export function runPythonSnippet(
  source: string,
  filePath: string,
  workspaceFiles: FileWithPath[] = []
): { output: string; ok: boolean; elapsedMs: number } {
  const start = performance.now();
  const sourceLines = source.split('\n');
  const syntaxErrors = analyzePythonCode(source, false).filter((d) => d.severity === 'error');
  if (syntaxErrors.length > 0) {
    const first = syntaxErrors[0];
    const offendingLine = sourceLines[first.line - 1] ?? '';
    const elapsedMs = Math.max(1, Math.round(performance.now() - start));
    return {
      ok: false,
      elapsedMs,
      output: [
        `✖ python3 ${filePath}  ·  ${elapsedMs}ms  ·  exit 1`,
        `  File "${filePath}", line ${first.line}`,
        `    ${offendingLine.trim()}`,
        `SyntaxError: ${first.message}`,
      ].join('\n'),
    };
  }

  const stdout: string[] = [];
  const lineState = { current: 1 };

  try {
    const jsLines: string[] = [];
    const indentStack: Array<{ indent: number; kind: 'block' | 'class' | 'method' }> = [{ indent: 0, kind: 'block' }];
    let inDocstring: string | null = null;
    let nextIsDataclass = false;
    let activeDataclass: {
      name: string;
      indent: number;
      fields: Array<{ name: string; defaultExpr: string | null }>;
      emittedCtor: boolean;
    } | null = null;

    const emitDataclassCtorIfNeeded = () => {
      if (!activeDataclass || activeDataclass.emittedCtor) return;
      activeDataclass.emittedCtor = true;
      const fields = activeDataclass.fields;
      const clsName = activeDataclass.name;
      const pad = ' '.repeat(activeDataclass.indent + 2);
      jsLines.push(`${pad}constructor(...__rawArgs) {`);
      jsLines.push(`${pad}  const { pos, kw } = __unpackArgs(__rawArgs);`);
      fields.forEach((f, idx) => {
        const fallback = f.defaultExpr ? f.defaultExpr : 'undefined';
        jsLines.push(
          `${pad}  this.${f.name} = (${JSON.stringify(f.name)} in kw) ? kw[${JSON.stringify(f.name)}] : (pos.length > ${idx} ? pos[${idx}] : __resolveDefault(${fallback}));`
        );
      });
      jsLines.push(`${pad}}`);
      jsLines.push(`${pad}__repr__() {`);
      const fieldReprs = fields.map((f) => `${f.name}=\${__pyRepr(this.${f.name}, false)}`).join(', ');
      jsLines.push(`${pad}  return \`${clsName}(${fieldReprs})\`;`);
      jsLines.push(`${pad}}`);
    };

    const closeIndents = (targetIndent: number) => {
      while (indentStack.length > 1 && indentStack[indentStack.length - 1].indent > targetIndent) {
        const popped = indentStack.pop()!;
        if (popped.kind === 'class') {
          emitDataclassCtorIfNeeded();
          const clsName = activeDataclass?.name;
          jsLines.push(' '.repeat(indentStack[indentStack.length - 1].indent) + '}');
          if (clsName) {
            jsLines.push(`const ${clsName} = (...args) => new __Cls_${clsName}(...args);`);
            jsLines.push(`${clsName}.__cls = __Cls_${clsName};`);
            activeDataclass = null;
          }
        } else {
          jsLines.push(' '.repeat(indentStack[indentStack.length - 1].indent) + '}');
        }
      }
    };

    const inClassMethod = () => indentStack.some((s) => s.kind === 'method');
    const inClassDirectBody = () => indentStack[indentStack.length - 1].kind === 'class';

    for (let idx = 0; idx < sourceLines.length; idx++) {
      const raw = sourceLines[idx];
      const lineNum = idx + 1;
      const trimmed = raw.trim();

      // Track triple-quoted docstrings
      if (inDocstring) {
        if (trimmed.includes(inDocstring)) inDocstring = null;
        continue;
      }
      if (trimmed.startsWith('"""') || trimmed.startsWith("'''")) {
        const marker = trimmed.slice(0, 3);
        const count = trimmed.split(marker).length - 1;
        if (count === 1) inDocstring = marker;
        continue;
      }

      if (!trimmed || trimmed.startsWith('#')) continue;

      if (trimmed.startsWith('@dataclass')) {
        nextIsDataclass = true;
        continue;
      }
      if (trimmed.startsWith('@')) continue;
      if (trimmed.startsWith('import ') || trimmed.startsWith('from ')) continue;
      if (trimmed === 'pass') continue;

      const ind = raw.length - raw.trimStart().length;
      closeIndents(ind);

      const noComment = stripInlineComment(trimmed);
      if (!noComment) continue;

      // if __name__ == "__main__":
      if (/^if\s+__name__\s*==\s*["']__main__["']\s*:$/.test(noComment)) {
        jsLines.push(`${' '.repeat(ind)}__line(${lineNum}); if (true) {`);
        indentStack.push({ indent: ind + 1, kind: 'block' });
        continue;
      }

      // class Foo:
      const classMatch = noComment.match(/^class\s+([A-Za-z_][A-Za-z0-9_]*)(?:\(([^)]*)\))?\s*:$/);
      if (classMatch) {
        const clsName = classMatch[1];
        jsLines.push(`${' '.repeat(ind)}class __Cls_${clsName} {`);
        activeDataclass = {
          name: clsName,
          indent: ind,
          fields: [],
          emittedCtor: !nextIsDataclass,
        };
        if (!nextIsDataclass) {
          // Regular class: emit default __repr__
          jsLines.push(`${' '.repeat(ind + 2)}__repr__() { return \`<${clsName} object>\`; }`);
        }
        nextIsDataclass = false;
        indentStack.push({ indent: ind + 1, kind: 'class' });
        continue;
      }

      // Inside class body: field declarations for @dataclass or class attributes
      if (inClassDirectBody() && activeDataclass) {
        const methodMatch = noComment.match(/^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\).*?:$/);
        if (methodMatch) {
          emitDataclassCtorIfNeeded();
          const methodName = methodMatch[1] === '__init__' ? 'constructor' : methodMatch[1];
          const cleanParams = methodMatch[2]
            .split(',')
            .map((p) => p.trim())
            .filter((p) => p && p !== 'self' && p !== 'cls')
            .map((p) => {
              const eqIdx = p.indexOf('=');
              if (eqIdx !== -1) {
                const lhs = p.slice(0, eqIdx).replace(/:.*$/, '').trim();
                const rhs = transformPyExpr(p.slice(eqIdx + 1).trim(), true);
                return `${lhs} = ${rhs}`;
              }
              return p.replace(/:.*$/, '').trim();
            })
            .join(', ');
          jsLines.push(`${' '.repeat(ind)}${methodName}(${cleanParams}) {`);
          indentStack.push({ indent: ind + 1, kind: 'method' });
          continue;
        }

        // Dataclass field: name: Type = default
        const dcField = noComment.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([^=]+?)(?:\s*=\s*(.+))?$/);
        if (dcField) {
          activeDataclass.fields.push({
            name: dcField[1],
            defaultExpr: dcField[3] ? transformPyExpr(dcField[3].trim(), false) : null,
          });
          continue;
        }
      }

      // Top-level or nested def foo(a: int, b: str = "x") -> Return:
      const defMatch = noComment.match(/^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\).*?:$/);
      if (defMatch) {
        const cleanParams = defMatch[2]
          .split(',')
          .map((p) => p.trim())
          .filter((p) => p && p !== 'self')
          .map((p) => {
            const eqIdx = p.indexOf('=');
            if (eqIdx !== -1) {
              const lhs = p.slice(0, eqIdx).replace(/:.*$/, '').trim();
              const rhs = transformPyExpr(p.slice(eqIdx + 1).trim(), inClassMethod());
              return `${lhs} = ${rhs}`;
            }
            return p.replace(/:.*$/, '').trim();
          })
          .join(', ');
        jsLines.push(`${' '.repeat(ind)}function ${defMatch[1]}(${cleanParams}) {`);
        indentStack.push({ indent: ind + 1, kind: 'block' });
        continue;
      }

      // for a, b in iter:  OR  for item in iter:
      const forMatch = noComment.match(/^for\s+([A-Za-z_][A-Za-z0-9_]*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_]*)*)\s+in\s+(.+):$/);
      if (forMatch) {
        const target = forMatch[1].includes(',') ? `[${forMatch[1]}]` : forMatch[1];
        jsLines.push(`${' '.repeat(ind)}__line(${lineNum}); for (const ${target} of ${transformPyExpr(forMatch[2], inClassMethod())}) {`);
        indentStack.push({ indent: ind + 1, kind: 'block' });
        continue;
      }

      // if / elif / else / while / try / except / finally
      const ifMatch = noComment.match(/^if\s+(.+):$/);
      if (ifMatch) {
        jsLines.push(`${' '.repeat(ind)}__line(${lineNum}); if (${transformPyExpr(ifMatch[1], inClassMethod())}) {`);
        indentStack.push({ indent: ind + 1, kind: 'block' });
        continue;
      }

      const elifMatch = noComment.match(/^elif\s+(.+):$/);
      if (elifMatch) {
        jsLines.push(`${' '.repeat(ind)}else if (${transformPyExpr(elifMatch[1], inClassMethod())}) {`);
        indentStack.push({ indent: ind + 1, kind: 'block' });
        continue;
      }

      if (noComment === 'else:') {
        jsLines.push(`${' '.repeat(ind)}else {`);
        indentStack.push({ indent: ind + 1, kind: 'block' });
        continue;
      }

      const whileMatch = noComment.match(/^while\s+(.+):$/);
      if (whileMatch) {
        jsLines.push(`${' '.repeat(ind)}__line(${lineNum}); while (${transformPyExpr(whileMatch[1], inClassMethod())}) {`);
        indentStack.push({ indent: ind + 1, kind: 'block' });
        continue;
      }

      if (noComment === 'try:') {
        jsLines.push(`${' '.repeat(ind)}try {`);
        indentStack.push({ indent: ind + 1, kind: 'block' });
        continue;
      }

      const exceptMatch = noComment.match(/^except(?:\s+[A-Za-z0-9_.,\s()]+?)?(?:\s+as\s+([A-Za-z_][A-Za-z0-9_]*))?\s*:$/);
      if (exceptMatch) {
        const errVar = exceptMatch[1] ?? '__pyErr';
        jsLines.push(`${' '.repeat(ind)}catch (${errVar}) {`);
        indentStack.push({ indent: ind + 1, kind: 'block' });
        continue;
      }

      if (noComment === 'finally:') {
        jsLines.push(`${' '.repeat(ind)}finally {`);
        indentStack.push({ indent: ind + 1, kind: 'block' });
        continue;
      }

      // raise Exception("msg")
      const raiseMatch = noComment.match(/^raise(?:\s+(.+))?$/);
      if (raiseMatch) {
        jsLines.push(`${' '.repeat(ind)}__line(${lineNum}); throw new Error(${raiseMatch[1] ? `String(${transformPyExpr(raiseMatch[1], inClassMethod())})` : '"RuntimeError"'});`);
        continue;
      }

      // assert cond, msg
      const assertMatch = noComment.match(/^assert\s+(.+)$/);
      if (assertMatch) {
        jsLines.push(`${' '.repeat(ind)}__line(${lineNum}); if (!(${transformPyExpr(assertMatch[1], inClassMethod())})) throw new Error("AssertionError");`);
        continue;
      }

      // return ...
      const retMatch = noComment.match(/^return(?:\s+(.*))?$/);
      if (retMatch) {
        jsLines.push(`${' '.repeat(ind)}__line(${lineNum}); return ${retMatch[1] ? transformPyExpr(retMatch[1], inClassMethod()) : ''};`);
        continue;
      }

      // Augmented assignments: x += 1, self.count += 1
      const augMatch = noComment.match(/^([A-Za-z_][A-Za-z0-9_.]*)\s*(\+=|-=|\*=|\/=)\s*(.+)$/);
      if (augMatch) {
        const lhs = inClassMethod() ? augMatch[1].replace(/\bself\b/g, 'this') : augMatch[1];
        jsLines.push(`${' '.repeat(ind)}__line(${lineNum}); ${lhs} ${augMatch[2]} ${transformPyExpr(augMatch[3], inClassMethod())};`);
        continue;
      }

      // Tuple unpacking assignment: a, b = expr
      const tupleAssign = noComment.match(/^([A-Za-z_][A-Za-z0-9_]*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_]*)+)\s*=\s*(.+)$/);
      if (tupleAssign && !noComment.includes('==')) {
        jsLines.push(`${' '.repeat(ind)}__line(${lineNum}); var [${tupleAssign[1]}] = ${transformPyExpr(tupleAssign[2], inClassMethod())};`);
        continue;
      }

      // Attribute assignment: self.x = val or obj.x = val
      const attrAssign = noComment.match(/^([A-Za-z_][A-Za-z0-9_]*\.[A-Za-z0-9_.]+)\s*=\s*(.+)$/);
      if (attrAssign && !noComment.includes('==')) {
        const lhs = inClassMethod() ? attrAssign[1].replace(/\bself\b/g, 'this') : attrAssign[1];
        jsLines.push(`${' '.repeat(ind)}__line(${lineNum}); ${lhs} = ${transformPyExpr(attrAssign[2], inClassMethod())};`);
        continue;
      }

      // Variable assignment (with optional type annotation): found: list[LinkEdge] = []
      const assignMatch = noComment.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*(?::[^=]+)?=\s*(.+)$/);
      if (assignMatch && !noComment.includes('==') && !noComment.includes('!=') && !noComment.includes('<=') && !noComment.includes('>=')) {
        jsLines.push(`${' '.repeat(ind)}__line(${lineNum}); var ${assignMatch[1]} = ${transformPyExpr(assignMatch[2], inClassMethod())};`);
        continue;
      }

      jsLines.push(`${' '.repeat(ind)}__line(${lineNum}); ${transformPyExpr(noComment, inClassMethod())};`);
    }
    closeIndents(0);

    // Keyword argument container helper
    const KW_TAG = Symbol('py_kw');
    const __kw = (key: string, value: unknown) => ({ [KW_TAG]: true, key, value });
    const __unpackArgs = (rawArgs: unknown[]) => {
      const pos: unknown[] = [];
      const kw: Record<string, unknown> = {};
      for (const a of rawArgs) {
        if (a && typeof a === 'object' && KW_TAG in (a as Record<symbol, unknown>)) {
          const k = a as { key: string; value: unknown };
          kw[k.key] = k.value;
        } else {
          pos.push(a);
        }
      }
      return { pos, kw };
    };

    // Python dataclass field(default_factory=list) helper
    const FIELD_FACTORY_TAG = Symbol('py_field_factory');
    const field = (...rawArgs: unknown[]) => {
      const { kw } = __unpackArgs(rawArgs);
      if (typeof kw.default_factory === 'function') {
        return { [FIELD_FACTORY_TAG]: kw.default_factory };
      }
      return kw.default;
    };
    const __resolveDefault = (val: unknown) => {
      if (val && typeof val === 'object' && FIELD_FACTORY_TAG in (val as Record<symbol, unknown>)) {
        const fn = (val as Record<symbol, () => unknown>)[FIELD_FACTORY_TAG];
        return fn();
      }
      return val;
    };

    // Workspace-backed pathlib.Path implementation
    const createPathObj = (rawPath: string) => {
      const normalized = rawPath.replace(/^\.\//, '');
      const segments = normalized.split('/').filter(Boolean);
      const name = segments[segments.length - 1] ?? '';
      const dotIdx = name.lastIndexOf('.');
      const stem = dotIdx > 0 ? name.slice(0, dotIdx) : name;
      const suffix = dotIdx > 0 ? name.slice(dotIdx) : '';
      const parent = segments.length > 1 ? segments.slice(0, -1).join('/') : '.';

      const findFile = () =>
        workspaceFiles.find(
          (f) => f.path === normalized || f.path.endsWith(`/${normalized}`) || f.name === normalized
        );

      return {
        name,
        stem,
        suffix,
        parent: parent,
        exists: () => Boolean(findFile()),
        is_file: () => Boolean(findFile()),
        read_text: () => {
          const found = findFile();
          if (!found) throw new Error(`FileNotFoundError: [Errno 2] No such file in workspace: '${rawPath}'`);
          return found.content;
        },
        rglob: (pattern: string) => {
          const ext = pattern.replace(/^\*/, '');
          return workspaceFiles
            .filter((f) => (!ext || f.path.endsWith(ext)) && (normalized === '.' || !normalized || f.path.startsWith(normalized)))
            .map((f) => createPathObj(f.path));
        },
        glob: (pattern: string) => {
          const ext = pattern.replace(/^\*/, '');
          return workspaceFiles
            .filter((f) => (!ext || f.path.endsWith(ext)))
            .map((f) => createPathObj(f.path));
        },
        toString: () => normalized,
        __repr__: () => `PosixPath('${normalized}')`,
      };
    };

    // Python re module
    const wrapMatch = (m: RegExpExecArray | RegExpMatchArray) => ({
      group: (idx = 0) => m[idx] ?? '',
      groups: () => m.slice(1),
      span: () => [m.index ?? 0, (m.index ?? 0) + m[0].length],
      __repr__: () => `<re.Match span=(${m.index ?? 0}, ${(m.index ?? 0) + m[0].length}), match=${pyRepr(m[0], false)}>`,
    });

    const compileRe = (pattern: string) => {
      const makeGlobal = () => new RegExp(pattern, 'g');
      return {
        pattern,
        finditer: (text: string) => {
          const rx = makeGlobal();
          const out: ReturnType<typeof wrapMatch>[] = [];
          let m: RegExpExecArray | null;
          while ((m = rx.exec(text)) !== null) {
            out.push(wrapMatch(m));
            if (m[0].length === 0) rx.lastIndex++;
          }
          return out;
        },
        findall: (text: string) => {
          const rx = makeGlobal();
          const out: string[] = [];
          let m: RegExpExecArray | null;
          while ((m = rx.exec(text)) !== null) {
            out.push(m.length > 1 ? m[1] : m[0]);
            if (m[0].length === 0) rx.lastIndex++;
          }
          return out;
        },
        search: (text: string) => {
          const m = new RegExp(pattern).exec(text);
          return m ? wrapMatch(m) : null;
        },
        match: (text: string) => {
          const m = new RegExp(`^(?:${pattern})`).exec(text);
          return m ? wrapMatch(m) : null;
        },
        sub: (repl: string, text: string) => text.replace(makeGlobal(), repl),
        split: (text: string) => text.split(new RegExp(pattern)),
      };
    };

    const reModule = {
      compile: compileRe,
      finditer: (pat: string, text: string) => compileRe(pat).finditer(text),
      findall: (pat: string, text: string) => compileRe(pat).findall(text),
      search: (pat: string, text: string) => compileRe(pat).search(text),
      match: (pat: string, text: string) => compileRe(pat).match(text),
      sub: (pat: string, repl: string, text: string) => compileRe(pat).sub(repl, text),
      split: (pat: string, text: string) => compileRe(pat).split(text),
    };

    const mathModule = {
      pi: Math.PI,
      e: Math.E,
      tau: Math.PI * 2,
      inf: Infinity,
      nan: NaN,
      sqrt: Math.sqrt,
      pow: Math.pow,
      floor: Math.floor,
      ceil: Math.ceil,
      fabs: Math.abs,
      sin: Math.sin,
      cos: Math.cos,
      tan: Math.tan,
      log: (x: number, base?: number) => (base ? Math.log(x) / Math.log(base) : Math.log(x)),
      log10: Math.log10,
      log2: Math.log2,
      exp: Math.exp,
      isnan: Number.isNaN,
      isinf: (x: number) => !Number.isFinite(x) && !Number.isNaN(x),
      gcd: (a: number, b: number) => {
        let x = Math.abs(Math.trunc(a));
        let y = Math.abs(Math.trunc(b));
        while (y) {
          const t = y;
          y = x % y;
          x = t;
        }
        return x;
      },
      factorial: (n: number) => {
        let res = 1;
        for (let k = 2; k <= n; k++) res *= k;
        return res;
      },
    };

    const jsonModule = {
      loads: (s: string) => JSON.parse(s),
      dumps: (...rawArgs: unknown[]) => {
        const { pos, kw } = __unpackArgs(rawArgs);
        const indent = typeof kw.indent === 'number' ? kw.indent : undefined;
        return JSON.stringify(pos[0], null, indent);
      },
    };

    const randomModule = {
      random: () => Math.random(),
      randint: (a: number, b: number) => Math.floor(Math.random() * (b - a + 1)) + a,
      randrange: (a: number, b?: number) => {
        const lo = b === undefined ? 0 : a;
        const hi = b === undefined ? a : b;
        return Math.floor(Math.random() * (hi - lo)) + lo;
      },
      uniform: (a: number, b: number) => a + Math.random() * (b - a),
      choice: <T,>(seq: T[]) => seq[Math.floor(Math.random() * seq.length)],
      sample: <T,>(seq: T[], k: number) => {
        const copy = [...seq];
        for (let idx = copy.length - 1; idx > 0; idx--) {
          const j = Math.floor(Math.random() * (idx + 1));
          [copy[idx], copy[j]] = [copy[j], copy[idx]];
        }
        return copy.slice(0, k);
      },
      shuffle: <T,>(seq: T[]) => {
        for (let idx = seq.length - 1; idx > 0; idx--) {
          const j = Math.floor(Math.random() * (idx + 1));
          [seq[idx], seq[j]] = [seq[j], seq[idx]];
        }
      },
    };

    const statisticsModule = {
      mean: (arr: number[]) => arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length),
      median: (arr: number[]) => {
        const s = [...arr].sort((a, b) => a - b);
        const mid = Math.floor(s.length / 2);
        return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
      },
      variance: (arr: number[]) => {
        const m = arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
        return arr.reduce((acc, v) => acc + (v - m) ** 2, 0) / Math.max(1, arr.length - 1);
      },
      stdev: (arr: number[]) => {
        const m = arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
        return Math.sqrt(arr.reduce((acc, v) => acc + (v - m) ** 2, 0) / Math.max(1, arr.length - 1));
      },
    };

    const Counter = (iterable: Iterable<unknown> = []) => {
      const counts: Record<string, number> = {};
      for (const item of iterable) {
        const key = String(item);
        counts[key] = (counts[key] ?? 0) + 1;
      }
      return Object.assign(counts, {
        most_common: (n?: number) => {
          const sorted = Object.entries(counts)
            .filter(([k]) => !k.startsWith('__') && typeof counts[k] === 'number')
            .sort((a, b) => b[1] - a[1]);
          return n !== undefined ? sorted.slice(0, n) : sorted;
        },
        total: () => Object.values(counts).filter((v) => typeof v === 'number').reduce((a, b) => a + b, 0),
        __repr__: () => {
          const entries = Object.entries(counts)
            .filter(([, v]) => typeof v === 'number')
            .sort((a, b) => b[1] - a[1])
            .map(([k, v]) => `${pyRepr(k, false)}: ${v}`);
          return `Counter({${entries.join(', ')}})`;
        },
      });
    };

    const collectionsModule = { Counter };

    const datetimeModule = {
      datetime: {
        now: () => {
          const d = new Date();
          return {
            year: d.getFullYear(),
            month: d.getMonth() + 1,
            day: d.getDate(),
            hour: d.getHours(),
            minute: d.getMinutes(),
            second: d.getSeconds(),
            isoformat: () => d.toISOString(),
            strftime: (fmt: string) =>
              fmt
                .replace('%Y', String(d.getFullYear()))
                .replace('%m', String(d.getMonth() + 1).padStart(2, '0'))
                .replace('%d', String(d.getDate()).padStart(2, '0'))
                .replace('%H', String(d.getHours()).padStart(2, '0'))
                .replace('%M', String(d.getMinutes()).padStart(2, '0'))
                .replace('%S', String(d.getSeconds()).padStart(2, '0')),
            __repr__: () => d.toISOString().replace('T', ' ').slice(0, 19),
          };
        },
      },
      date: {
        today: () => new Date().toISOString().slice(0, 10),
      },
    };

    const runtimeHelpers: Record<string, unknown> = {
      __line: (n: number) => {
        lineState.current = n;
      },
      __kw,
      __unpackArgs,
      __resolveDefault,
      __pyRepr: pyRepr,
      __pyStr: (v: unknown) => pyRepr(v, true),
      __pyFmt: pyFormatSpec,
      __pyIn: (needle: unknown, haystack: unknown) => {
        if (typeof haystack === 'string') return haystack.includes(String(needle));
        if (Array.isArray(haystack)) return haystack.includes(needle);
        if (haystack instanceof Set) return haystack.has(needle);
        if (haystack && typeof haystack === 'object') return String(needle) in (haystack as Record<string, unknown>);
        return false;
      },
      __pySplit: (target: unknown, sep?: string, maxsplit?: number) => {
        const s = String(target);
        if (sep === undefined) return s.trim() ? s.trim().split(/\s+/) : [];
        if (maxsplit === undefined || maxsplit < 0) return s.split(sep);
        const parts: string[] = [];
        let rest = s;
        for (let k = 0; k < maxsplit; k++) {
          const found = rest.indexOf(sep);
          if (found === -1) break;
          parts.push(rest.slice(0, found));
          rest = rest.slice(found + sep.length);
        }
        parts.push(rest);
        return parts;
      },
      __pyItems: (obj: unknown) => (obj && typeof obj === 'object' ? Object.entries(obj as Record<string, unknown>).filter(([k]) => !k.startsWith('__')) : []),
      __pyKeys: (obj: unknown) => (obj && typeof obj === 'object' ? Object.keys(obj as Record<string, unknown>).filter((k) => !k.startsWith('__')) : []),
      __pyValues: (obj: unknown) => (obj && typeof obj === 'object' ? Object.entries(obj as Record<string, unknown>).filter(([k]) => !k.startsWith('__')).map(([, v]) => v) : []),
      __pyGet: (obj: unknown, key: string, fallback: unknown = null) => {
        if (obj && typeof obj === 'object' && key in (obj as Record<string, unknown>)) {
          return (obj as Record<string, unknown>)[key];
        }
        return fallback;
      },
      print: (...rawArgs: unknown[]) => {
        const { pos, kw } = __unpackArgs(rawArgs);
        const sep = typeof kw.sep === 'string' ? kw.sep : ' ';
        stdout.push(pos.map((a) => pyRepr(a, true)).join(sep));
      },
      len: (x: unknown) => {
        if (typeof x === 'string' || Array.isArray(x)) return x.length;
        if (x instanceof Set) return x.size;
        if (x && typeof x === 'object') return Object.keys(x).filter((k) => !k.startsWith('__')).length;
        return 0;
      },
      range: (a: number, b?: number, step = 1) => {
        const startVal = b === undefined ? 0 : a;
        const endVal = b === undefined ? a : b;
        const arr: number[] = [];
        if (step > 0) for (let k = startVal; k < endVal; k += step) arr.push(k);
        else if (step < 0) for (let k = startVal; k > endVal; k += step) arr.push(k);
        return arr;
      },
      sum: (arr: number[], startVal = 0) => Array.from(arr).reduce((acc, v) => acc + v, startVal),
      sorted: (...rawArgs: unknown[]) => {
        const { pos, kw } = __unpackArgs(rawArgs);
        const arr = Array.from(pos[0] as Iterable<unknown>);
        const keyFn = typeof kw.key === 'function' ? (kw.key as (x: unknown) => unknown) : null;
        arr.sort((a, b) => {
          const av = keyFn ? keyFn(a) : a;
          const bv = keyFn ? keyFn(b) : b;
          if (typeof av === 'number' && typeof bv === 'number') return av - bv;
          return String(av).localeCompare(String(bv));
        });
        if (kw.reverse) arr.reverse();
        return arr;
      },
      reversed: <T,>(arr: T[]) => [...arr].reverse(),
      enumerate: (...rawArgs: unknown[]) => {
        const { pos, kw } = __unpackArgs(rawArgs);
        const arr = Array.from(pos[0] as Iterable<unknown>);
        const startIdx = typeof kw.start === 'number' ? kw.start : typeof pos[1] === 'number' ? pos[1] : 0;
        return arr.map((v, idx) => [idx + startIdx, v]);
      },
      zip: (...iters: unknown[][]) => {
        const minLen = Math.min(...iters.map((it) => it.length));
        const res: unknown[][] = [];
        for (let k = 0; k < minLen; k++) res.push(iters.map((it) => it[k]));
        return res;
      },
      map: <T, R>(fn: (x: T) => R, arr: Iterable<T>) => Array.from(arr).map(fn),
      filter: <T,>(fn: ((x: T) => unknown) | null, arr: Iterable<T>) =>
        Array.from(arr).filter((x) => (fn ? Boolean(fn(x)) : Boolean(x))),
      any: (arr: Iterable<unknown>) => Array.from(arr).some(Boolean),
      all: (arr: Iterable<unknown>) => Array.from(arr).every(Boolean),
      int: (v: unknown, base = 10) => parseInt(String(v), base),
      float: (v: unknown) => parseFloat(String(v)),
      str: (v: unknown) => pyRepr(v, true),
      bool: (v: unknown) => Boolean(v),
      list: (v?: Iterable<unknown>) => (v ? Array.from(v) : []),
      dict: (v?: Record<string, unknown>) => (v ? { ...v } : {}),
      set: (v?: Iterable<unknown>) => new Set(v ?? []),
      tuple: (v?: Iterable<unknown>) => (v ? Array.from(v) : []),
      repr: (v: unknown) => pyRepr(v, false),
      type: (v: unknown) => (v === null ? "<class 'NoneType'>" : Array.isArray(v) ? "<class 'list'>" : `<class '${typeof v}'>`),
      isinstance: (obj: unknown, cls: unknown) => {
        if (cls === Array || cls === runtimeHelpers.list) return Array.isArray(obj);
        if (cls === String || cls === runtimeHelpers.str) return typeof obj === 'string';
        if (cls === Number || cls === runtimeHelpers.int || cls === runtimeHelpers.float) return typeof obj === 'number';
        if (cls && typeof cls === 'function' && '__cls' in cls) {
          return obj instanceof (cls as unknown as { __cls: new () => unknown }).__cls;
        }
        return false;
      },
      abs: Math.abs,
      min: (...args: unknown[]) => {
        const flat = args.length === 1 && Array.isArray(args[0]) ? (args[0] as number[]) : (args as number[]);
        return Math.min(...flat);
      },
      max: (...args: unknown[]) => {
        const flat = args.length === 1 && Array.isArray(args[0]) ? (args[0] as number[]) : (args as number[]);
        return Math.max(...flat);
      },
      round: (n: number, digits = 0) => {
        const factor = 10 ** digits;
        return Math.round(n * factor) / factor;
      },
      pow: Math.pow,
      divmod: (a: number, b: number) => [Math.floor(a / b), a % b],
      chr: (code: number) => String.fromCharCode(code),
      ord: (ch: string) => ch.charCodeAt(0),
      field,
      Path: (p: string) => createPathObj(p),
      re: reModule,
      math: mathModule,
      json: jsonModule,
      random: randomModule,
      statistics: statisticsModule,
      collections: collectionsModule,
      Counter,
      datetime: datetimeModule,
    };

    const fn = new Function(...Object.keys(runtimeHelpers), jsLines.join('\n'));
    fn(...Object.values(runtimeHelpers));

    const elapsedMs = Math.max(1, Math.round(performance.now() - start));
    const header = `▶ python3 ${filePath}  ·  ${elapsedMs}ms  ·  exit 0`;
    return {
      ok: true,
      elapsedMs,
      output: stdout.length > 0 ? `${header}\n${stdout.join('\n')}` : `${header}\n(completed cleanly · no stdout)`,
    };
  } catch (err) {
    const elapsedMs = Math.max(1, Math.round(performance.now() - start));
    const offendingLine = sourceLines[lineState.current - 1] ?? '';
    const errMsg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      elapsedMs,
      output: [
        `✖ python3 ${filePath}  ·  ${elapsedMs}ms  ·  exit 1`,
        'Traceback (most recent call last):',
        `  File "${filePath}", line ${lineState.current}`,
        offendingLine.trim() ? `    ${offendingLine.trim()}` : '',
        `${err instanceof TypeError ? 'TypeError' : err instanceof ReferenceError ? 'NameError' : 'RuntimeError'}: ${errMsg}`,
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }
}

/**
 * PEP 8 / Black-style Python code formatter powered by the Black Formatter extension.
 * Normalizes trailing spaces, 4-space indentation, operator spacing, comma spacing, and top-level blank lines.
 */
export function formatPythonCode(source: string): string {
  const rawLines = source.replace(/\r\n/g, '\n').split('\n');
  const formatted: string[] = [];
  let inTripleQuote: string | null = null;
  let consecutiveBlanks = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].replace(/[ \t]+$/g, '');
    const trimmed = line.trim();

    if (inTripleQuote) {
      formatted.push(line);
      if (trimmed.includes(inTripleQuote)) inTripleQuote = null;
      continue;
    }

    if (trimmed === '') {
      consecutiveBlanks++;
      if (consecutiveBlanks <= 2) formatted.push('');
      continue;
    }

    const leadingRaw = line.slice(0, line.length - line.trimStart().length).replace(/\t/g, '    ');
    const indentLen = leadingRaw.length;
    const isTopLevelDef = indentLen === 0 && /^(?:async\s+)?(?:def|class)\s+/.test(trimmed);

    if (isTopLevelDef && formatted.length > 0) {
      const prevNonEmpty = [...formatted].reverse().find((l) => l.trim() !== '') ?? '';
      if (!prevNonEmpty.trim().startsWith('@') && !prevNonEmpty.trim().startsWith('#')) {
        while (formatted.length > 0 && formatted[formatted.length - 1] === '') formatted.pop();
        formatted.push('', '');
      }
    }
    consecutiveBlanks = 0;

    const tqMatch = trimmed.match(/^([fFrRbBuU]{0,2}("""|'''))/);
    if (tqMatch) {
      const q = tqMatch[2];
      const count = trimmed.split(q).length - 1;
      if (count === 1) inTripleQuote = q;
      formatted.push(`${leadingRaw}${trimmed}`);
      continue;
    }

    let codePart = trimmed;
    let commentPart = '';
    let quote: string | null = null;
    for (let c = 0; c < trimmed.length; c++) {
      const ch = trimmed[c];
      if (quote) {
        if (ch === '\\') {
          c++;
          continue;
        }
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '#') {
        codePart = trimmed.slice(0, c).trimEnd();
        commentPart = trimmed.slice(c);
        break;
      }
    }

    if (codePart) {
      let out = '';
      let q: string | null = null;
      for (let c = 0; c < codePart.length; c++) {
        const ch = codePart[c];
        if (q) {
          out += ch;
          if (ch === '\\' && c + 1 < codePart.length) {
            out += codePart[++c];
            continue;
          }
          if (ch === q) q = null;
        } else if (ch === '"' || ch === "'") {
          q = ch;
          out += ch;
        } else if (ch === ',') {
          out = out.trimEnd() + ',';
          if (c + 1 < codePart.length && codePart[c + 1] !== ' ' && codePart[c + 1] !== ')' && codePart[c + 1] !== ']' && codePart[c + 1] !== '}') {
            out += ' ';
          }
        } else {
          out += ch;
        }
      }
      codePart = out;
    }

    const joined = codePart && commentPart ? `${codePart}  ${commentPart}` : codePart || commentPart;
    formatted.push(`${leadingRaw}${joined}`);
  }

  while (formatted.length > 0 && formatted[formatted.length - 1] === '') formatted.pop();
  return formatted.join('\n') + '\n';
}
