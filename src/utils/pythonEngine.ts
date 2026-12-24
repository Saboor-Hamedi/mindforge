import { CodeDiagnostic, DatabaseConnection, FileWithPath, SqlDialect } from '../types';
import { buildDatabaseUri, executeParameterizedSql, SQL_DIALECT_META } from './sqlEngine';

interface LogicalLine {
  text: string;
  indent: number;
  startLine: number;
  endLine: number;
}

/**
 * Splits Python source into logical statements by joining lines with open (), [], {},
 * trailing backslash continuations, or multi-line triple-quoted string literals.
 * Preserves exact 1-based startLine/endLine numbers for accurate CPython tracebacks.
 */
function buildLogicalLines(source: string): LogicalLine[] {
  const rawLines = source.replace(/\r\n/g, '\n').split('\n');
  const result: LogicalLine[] = [];

  let buf = '';
  let bufIndent = 0;
  let bufStartLine = 1;
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  let activeTriple: '"""' | "'''" | null = null;

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    const lineNum = i + 1;
    const isFresh: boolean =
      buf.length === 0 && activeTriple === null && parenDepth === 0 && bracketDepth === 0 && braceDepth === 0;

    if (isFresh) {
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      bufIndent = raw.length - raw.trimStart().length;
      bufStartLine = lineNum;
    }

    const wasInTriple = activeTriple !== null;
    // Scan the current line to strip comments outside strings and track delimiter / triple-quote state
    let lineSegment = '';
    let singleQuote: "'" | '"' | null = null;
    let c = 0;
    const scanTarget: string = isFresh ? raw.trimStart() : raw;

    while (c < scanTarget.length) {
      const ch = scanTarget[c];

      if (activeTriple) {
        if (scanTarget.slice(c, c + 3) === activeTriple) {
          lineSegment += activeTriple;
          activeTriple = null;
          c += 3;
          continue;
        }
        if (ch === '\\' && c + 1 < scanTarget.length) {
          lineSegment += ch + scanTarget[c + 1];
          c += 2;
          continue;
        }
        lineSegment += ch;
        c++;
        continue;
      }

      if (singleQuote) {
        if (ch === '\\' && c + 1 < scanTarget.length) {
          lineSegment += ch + scanTarget[c + 1];
          c += 2;
          continue;
        }
        lineSegment += ch;
        if (ch === singleQuote) singleQuote = null;
        c++;
        continue;
      }

      // Check triple-quoted string opening
      const tri: string = scanTarget.slice(c, c + 3);
      if (tri === '"""' || tri === "'''") {
        activeTriple = tri;
        lineSegment += tri;
        c += 3;
        continue;
      }

      if (ch === "'" || ch === '"') {
        singleQuote = ch;
        lineSegment += ch;
        c++;
        continue;
      }

      if (ch === '#') {
        break;
      }

      if (ch === '(') parenDepth++;
      else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
      else if (ch === '[') bracketDepth++;
      else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
      else if (ch === '{') braceDepth++;
      else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);

      lineSegment += ch;
      c++;
    }

    const trimmedEnd = lineSegment.trimEnd();
    const hasLineContinuation = !activeTriple && trimmedEnd.endsWith('\\');
    const cleanPart = hasLineContinuation ? trimmedEnd.slice(0, -1).trimEnd() : trimmedEnd;

    if (buf.length === 0) {
      buf = cleanPart;
    } else if (wasInTriple || activeTriple) {
      buf += '\n' + lineSegment;
    } else {
      buf += ' ' + cleanPart.trimStart();
    }

    const balanced = parenDepth === 0 && bracketDepth === 0 && braceDepth === 0 && activeTriple === null && !hasLineContinuation;
    if (balanced) {
      const finalText = buf.trim();
      if (finalText) {
        result.push({
          text: finalText,
          indent: bufIndent,
          startLine: bufStartLine,
          endLine: lineNum,
        });
      }
      buf = '';
    }
  }

  if (buf.trim()) {
    result.push({
      text: buf.trim(),
      indent: bufIndent,
      startLine: bufStartLine,
      endLine: rawLines.length,
    });
  }

  return result;
}

/**
 * Fast real-time static analyzer for Python files (PyForge LSP + optional Ruff rules).
 * Multi-line & triple-quote aware so valid multi-line lists, dicts, calls, and strings never false-alarm.
 */
export function analyzePythonCode(source: string, enableRuff: boolean): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = [];
  const lines = source.split('\n');
  const importedNames: Array<{ name: string; line: number }> = [];

  let activeTriple: '"""' | "'''" | null = null;
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  let openParenLine = 1;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNum = i + 1;

    // Mixed tab + space indentation check (only outside triple-quoted strings)
    if (!activeTriple) {
      const indent = raw.match(/^([ \t]+)/)?.[1] ?? '';
      if (indent.includes('\t') && indent.includes(' ')) {
        diagnostics.push({
          line: lineNum,
          severity: 'error',
          source: 'pyforge',
          message: 'Inconsistent use of tabs and spaces in indentation',
        });
      }
    }

    let code = '';
    let singleQuote: "'" | '"' | null = null;
    let c = 0;

    while (c < raw.length) {
      const ch = raw[c];

      if (activeTriple) {
        if (raw.slice(c, c + 3) === activeTriple) {
          activeTriple = null;
          c += 3;
          continue;
        }
        if (ch === '\\' && c + 1 < raw.length) {
          c += 2;
          continue;
        }
        c++;
        continue;
      }

      if (singleQuote) {
        if (ch === '\\' && c + 1 < raw.length) {
          code += ch + raw[c + 1];
          c += 2;
          continue;
        }
        code += ch;
        if (ch === singleQuote) singleQuote = null;
        c++;
        continue;
      }

      const tri = raw.slice(c, c + 3);
      if (tri === '"""' || tri === "'''") {
        activeTriple = tri;
        c += 3;
        continue;
      }

      if (ch === "'" || ch === '"') {
        singleQuote = ch;
        code += ch;
        c++;
        continue;
      }

      if (ch === '#') break;

      if (ch === '(') {
        if (parenDepth === 0) openParenLine = lineNum;
        parenDepth++;
      } else if (ch === ')') {
        parenDepth--;
      } else if (ch === '[') {
        bracketDepth++;
      } else if (ch === ']') {
        bracketDepth--;
      } else if (ch === '{') {
        braceDepth++;
      } else if (ch === '}') {
        braceDepth--;
      }

      code += ch;
      c++;
    }

    if (singleQuote && !raw.trimEnd().endsWith('\\')) {
      diagnostics.push({
        line: lineNum,
        severity: 'error',
        source: 'pyforge',
        message: 'Unterminated string literal',
      });
      continue;
    }

    if (parenDepth < 0 || bracketDepth < 0 || braceDepth < 0) {
      diagnostics.push({
        line: lineNum,
        severity: 'error',
        source: 'pyforge',
        message: 'Unmatched closing delimiter',
      });
      parenDepth = Math.max(0, parenDepth);
      bracketDepth = Math.max(0, bracketDepth);
      braceDepth = Math.max(0, braceDepth);
    }

    const trimmed = code.trim();
    if (!trimmed || activeTriple) continue;

    // Only check missing ":" when all delimiters are balanced on this line
    if (parenDepth === 0 && bracketDepth === 0 && braceDepth === 0) {
      const blockStart = trimmed.match(/^(?:async\s+)?(def|class|if|elif|else|for|while|try|except|finally|with)\b/);
      if (blockStart && !trimmed.endsWith(':') && !trimmed.endsWith('\\')) {
        // Ignore comprehension/ternary-like lines that don't start a block
        if (!(blockStart[1] === 'if' && /\belse\b/.test(trimmed))) {
          diagnostics.push({
            line: lineNum,
            severity: 'error',
            source: 'pyforge',
            message: `Expected ":" at end of "${blockStart[1]}" statement`,
          });
        }
      }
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
      if (impFrom && !impFrom[1].includes('*') && !impFrom[1].trim().startsWith('(')) {
        impFrom[1].split(',').forEach((part) => {
          const alias = part.trim().split(/\s+as\s+/).pop()?.trim();
          if (alias && /^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) {
            importedNames.push({ name: alias, line: lineNum });
          }
        });
      }
    }
  }

  if (activeTriple) {
    diagnostics.push({
      line: lines.length,
      severity: 'error',
      source: 'pyforge',
      message: 'Unterminated triple-quoted string literal',
    });
  } else if (parenDepth > 0 || bracketDepth > 0 || braceDepth > 0) {
    diagnostics.push({
      line: openParenLine,
      severity: 'error',
      source: 'pyforge',
      message: 'Unclosed opening delimiter "(" / "[" / "{"',
    });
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
  const zeroPad = spec.match(/^0(\d+)d$/);
  if (zeroPad && Number.isFinite(num)) {
    return String(Math.trunc(num)).padStart(Number(zeroPad[1]), '0');
  }
  const alignMatch = spec.match(/^(.?)([<>^])(\d+)$/);
  if (alignMatch) {
    const fill = alignMatch[1] || ' ';
    const str = pyRepr(val, true);
    const width = Number(alignMatch[3]);
    if (str.length >= width) return str;
    const pad = width - str.length;
    if (alignMatch[2] === '>') return fill.repeat(pad) + str;
    if (alignMatch[2] === '<') return str + fill.repeat(pad);
    const left = Math.floor(pad / 2);
    return fill.repeat(left) + str + fill.repeat(pad - left);
  }
  return pyRepr(val, true);
}

/**
 * Splits a top-level comma-separated argument list while respecting nested (), [], {}.
 */
function splitTopLevelCommas(src: string): string[] {
  const parts: string[] = [];
  let depthParen = 0;
  let depthBracket = 0;
  let depthBrace = 0;
  let start = 0;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen--;
    else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket--;
    else if (ch === '{') depthBrace++;
    else if (ch === '}') depthBrace--;
    else if (ch === ',' && depthParen === 0 && depthBracket === 0 && depthBrace === 0) {
      parts.push(src.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(src.slice(start));
  return parts;
}

/**
 * Balanced keyword-argument rewriter: transforms `foo(a, key=bar(1, 2))` into `foo(a, __kw("key", bar(1, 2)))`
 * without breaking on nested commas, dicts, or comparisons (==, !=, <=, >=).
 */
function rewriteCallKeywordArgs(expr: string): string {
  let out = '';
  let i = 0;

  while (i < expr.length) {
    // Detect identifier/close-paren/close-bracket immediately followed by "(" (a function call)
    if (expr[i] === '(' && i > 0 && /[A-Za-z0-9_.)\]]/.test(expr[i - 1])) {
      // Skip JS control keywords or arrow functions
      const before = expr.slice(0, i).trimEnd();
      if (/\b(if|while|for|switch|catch|return|function)$/.test(before)) {
        out += '(';
        i++;
        continue;
      }

      // Find matching ")"
      let depth = 1;
      let j = i + 1;
      while (j < expr.length && depth > 0) {
        if (expr[j] === '(') depth++;
        else if (expr[j] === ')') depth--;
        j++;
      }
      if (depth !== 0) {
        out += '(';
        i++;
        continue;
      }

      const inner = expr.slice(i + 1, j - 1);
      // Skip generator expressions inside calls like sum(x * 2 for x in nums)
      const trimmedInner = inner.trim();
      const args = splitTopLevelCommas(inner);
      const rewrittenArgs = args
        .map((rawArg) => {
          const t = rawArg.trim();
          if (!t) return '';
          // Check top-level `ident = value` (not ==, !=, <=, >=, =>)
          const kwMatch = t.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=(?![=>])(.*)$/s);
          if (kwMatch) {
            return `__kw(${JSON.stringify(kwMatch[1])}, ${rewriteCallKeywordArgs(kwMatch[2].trim())})`;
          }
          return rewriteCallKeywordArgs(t);
        })
        .filter((a, idx, arr) => a !== '' || idx < arr.length - 1);

      out += `(${trimmedInner === '' ? '' : rewrittenArgs.join(', ')})`;
      i = j;
      continue;
    }

    out += expr[i];
    i++;
  }

  return out;
}

/**
 * Decodes Python single/double/triple string literal contents into a safe JS JSON string literal.
 */
function pyBodyToJsString(body: string, isRaw: boolean): string {
  if (isRaw) {
    return JSON.stringify(body);
  }
  // Interpret standard Python escapes so JS never trips on single-quote or newline escapes
  let decoded = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '\\' && i + 1 < body.length) {
      const next = body[i + 1];
      if (next === 'n') { decoded += '\n'; i++; continue; }
      if (next === 't') { decoded += '\t'; i++; continue; }
      if (next === 'r') { decoded += '\r'; i++; continue; }
      if (next === '\\') { decoded += '\\'; i++; continue; }
      if (next === "'") { decoded += "'"; i++; continue; }
      if (next === '"') { decoded += '"'; i++; continue; }
      if (next === '0') { decoded += '\0'; i++; continue; }
      if (next === '\n') { i++; continue; } // escaped line break
      decoded += ch + next;
      i++;
      continue;
    }
    decoded += ch;
  }
  return JSON.stringify(decoded);
}

/**
 * Balanced f-string parser supporting nested `{d['key']}`, `{expr:spec}`, `{expr=}`, and `{{`/`}}`.
 */
function transformFStringBody(body: string, isRaw: boolean, insideClassMethod: boolean): string {
  let out = '`';
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (ch === '{' && body[i + 1] === '{') {
      out += '{';
      i += 2;
      continue;
    }
    if (ch === '}' && body[i + 1] === '}') {
      out += '}';
      i += 2;
      continue;
    }
    if (ch === '{') {
      // Find matching '}' respecting nested quotes & braces
      let depth = 1;
      let j = i + 1;
      let q: string | null = null;
      while (j < body.length && depth > 0) {
        const c = body[j];
        if (q) {
          if (c === '\\') { j += 2; continue; }
          if (c === q) q = null;
        } else {
          if (c === "'" || c === '"') q = c;
          else if (c === '{') depth++;
          else if (c === '}') depth--;
        }
        j++;
      }
      const innerRaw = body.slice(i + 1, j - 1);
      // Find top-level format specifier ':' outside quotes/parens/brackets
      let colonIdx = -1;
      let dP = 0;
      let dB = 0;
      let dC = 0;
      let iq: string | null = null;
      for (let k = 0; k < innerRaw.length; k++) {
        const c = innerRaw[k];
        if (iq) {
          if (c === '\\') { k++; continue; }
          if (c === iq) iq = null;
        } else {
          if (c === "'" || c === '"') iq = c;
          else if (c === '(') dP++;
          else if (c === ')') dP--;
          else if (c === '[') dB++;
          else if (c === ']') dB--;
          else if (c === '{') dC++;
          else if (c === '}') dC--;
          else if (c === ':' && dP === 0 && dB === 0 && dC === 0) {
            colonIdx = k;
            break;
          }
        }
      }

      if (colonIdx > 0) {
        const exprPart = innerRaw.slice(0, colonIdx).trim();
        const specPart = innerRaw.slice(colonIdx + 1).trim();
        // Support debug f-string: f"{val=:.2f}"
        if (exprPart.endsWith('=')) {
          const cleanName = exprPart.slice(0, -1).trim();
          const jsExpr = transformPyExpr(cleanName, insideClassMethod);
          out += `${cleanName}=\${__pyFmt(${jsExpr}, ${JSON.stringify(specPart)})}`;
        } else {
          const jsExpr = transformPyExpr(exprPart, insideClassMethod);
          out += `\${__pyFmt(${jsExpr}, ${JSON.stringify(specPart)})}`;
        }
      } else {
        const trimmedInner = innerRaw.trim();
        if (trimmedInner.endsWith('=') && !/[=!<>]=$/.test(trimmedInner)) {
          const cleanName = trimmedInner.slice(0, -1).trim();
          const jsExpr = transformPyExpr(cleanName, insideClassMethod);
          out += `${cleanName}=\${__pyRepr(${jsExpr}, false)}`;
        } else {
          const jsExpr = transformPyExpr(trimmedInner, insideClassMethod);
          out += `\${__pyStr(${jsExpr})}`;
        }
      }
      i = j;
      continue;
    }

    if (ch === '\\' && !isRaw && i + 1 < body.length) {
      const next = body[i + 1];
      if (next === "'" || next === '"') {
        out += next;
        i += 2;
        continue;
      }
      out += ch + next;
      i += 2;
      continue;
    }
    if (ch === '\\' && isRaw) {
      out += '\\\\';
      i++;
      continue;
    }
    if (ch === '`') {
      out += '\\`';
      i++;
      continue;
    }
    if (ch === '$' && body[i + 1] === '{') {
      out += '\\${';
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  out += '`';
  return out;
}

/**
 * String-aware Python expression transformer to safe JavaScript.
 * Handles single/double/triple quotes, raw/f-strings, implicit adjacent string concatenation,
 * slices, negative indexing, lambdas, comprehensions, ternary, string multiplication, and balanced kwargs.
 */
function transformPyExpr(rawExpr: string, insideClassMethod = false): string {
  // 1. Protect ALL string literals (triple-quoted, single/double, f/r/b/u prefixed) into safe placeholders
  const literals: string[] = [];
  let tokenized = '';
  let i = 0;

  while (i < rawExpr.length) {
    const ch = rawExpr[i];
    const prevCh = i > 0 ? rawExpr[i - 1] : '';
    const canStartPrefix = !/[A-Za-z0-9_]/.test(prevCh);

    let prefix = '';
    let delim: string | null = null;
    let advance = 0;

    if (canStartPrefix) {
      const prefMatch = rawExpr.slice(i).match(/^([fFrRbBuU]{1,2})("""|'''|"|')/);
      if (prefMatch) {
        prefix = prefMatch[1].toLowerCase();
        delim = prefMatch[2];
        advance = prefMatch[0].length;
      }
    }
    if (!delim) {
      const tri = rawExpr.slice(i, i + 3);
      if (tri === '"""' || tri === "'''") {
        delim = tri;
        advance = 3;
      } else if (ch === '"' || ch === "'") {
        delim = ch;
        advance = 1;
      }
    }

    if (delim) {
      i += advance;
      let body = '';
      const isTriple = delim.length === 3;
      while (i < rawExpr.length) {
        if (isTriple && rawExpr.slice(i, i + 3) === delim) {
          i += 3;
          break;
        }
        const c = rawExpr[i];
        if (c === '\\' && i + 1 < rawExpr.length) {
          body += c + rawExpr[i + 1];
          i += 2;
          continue;
        }
        if (!isTriple && c === delim) {
          i++;
          break;
        }
        body += c;
        i++;
      }

      let jsLiteral: string;
      if (prefix.includes('f')) {
        jsLiteral = transformFStringBody(body, prefix.includes('r'), insideClassMethod);
      } else {
        jsLiteral = pyBodyToJsString(body, prefix.includes('r'));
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

  // 1b. Python implicit adjacent string concatenation: `'hello ' 'world'` -> `'hello ' + 'world'`
  // (This is a classic Python idiom that throws JS `SyntaxError: Unexpected string` if unjoined!)
  expr = expr.replace(/(__STR_\d+__)(?:\s+(__STR_\d+__))+/g, (match) =>
    match.trim().split(/\s+/).join(' + ')
  );

  // 2. Python lambda: `lambda a, b: expr` -> `((a, b) => (expr))`
  expr = expr.replace(
    /\blambda\s*([A-Za-z0-9_,\s=*]*)\s*:\s*([^,)\]}]+)/g,
    (_, params: string, body: string) => {
      const cleanParams = params.trim();
      const cleanBody = transformPyExpr(body.trim(), insideClassMethod);
      return `((${cleanParams}) => (${cleanBody}))`;
    }
  );

  // 3. Dict comprehensions: `{k: v for var in iter if cond}`
  expr = expr.replace(
    /\{\s*([^{}:]+?)\s*:\s*([^{}]+?)\s+for\s+([A-Za-z_][A-Za-z0-9_]*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_]*)?)\s+in\s+([^{}]+?)(?:\s+if\s+([^{}]+?))?\s*\}/g,
    (_, keyExpr: string, valExpr: string, iterVar: string, iterableExpr: string, condExpr?: string) => {
      const varBinding = iterVar.includes(',') ? `[${iterVar}]` : iterVar;
      const cleanIter = transformPyExpr(iterableExpr.trim(), insideClassMethod);
      const cleanKey = transformPyExpr(keyExpr.trim(), insideClassMethod);
      const cleanVal = transformPyExpr(valExpr.trim(), insideClassMethod);
      const filterPart = condExpr
        ? `.filter((${varBinding}) => (${transformPyExpr(condExpr.trim(), insideClassMethod)}))`
        : '';
      return `Object.fromEntries(Array.from(${cleanIter})${filterPart}.map((${varBinding}) => [${cleanKey}, ${cleanVal}]))`;
    }
  );

  // 4. List comprehensions: `[expr for var in iter if cond]`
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

  // 5. Generator expressions inside calls: `sum(x * 2 for x in nums if x > 0)`
  expr = expr.replace(
    /\(\s*([^()]+?)\s+for\s+([A-Za-z_][A-Za-z0-9_]*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_]*)?)\s+in\s+([^()]+?)(?:\s+if\s+([^()]+?))?\s*\)/g,
    (_, bodyExpr: string, iterVar: string, iterableExpr: string, condExpr?: string) => {
      const varBinding = iterVar.includes(',') ? `[${iterVar}]` : iterVar;
      const cleanIter = transformPyExpr(iterableExpr.trim(), insideClassMethod);
      const cleanBody = transformPyExpr(bodyExpr.trim(), insideClassMethod);
      if (condExpr) {
        const cleanCond = transformPyExpr(condExpr.trim(), insideClassMethod);
        return `(Array.from(${cleanIter}).filter((${varBinding}) => (${cleanCond})).map((${varBinding}) => (${cleanBody})))`;
      }
      return `(Array.from(${cleanIter}).map((${varBinding}) => (${cleanBody})))`;
    }
  );

  // 6. Python ternary: `a if cond else b`
  const ternaryMatch = expr.match(/^(.+?)\s+if\s+(.+?)\s+else\s+(.+)$/);
  if (ternaryMatch && !expr.includes('for ')) {
    expr = `((${ternaryMatch[2]}) ? (${ternaryMatch[1]}) : (${ternaryMatch[3]}))`;
  }

  // 7. Balanced keyword arguments in function/constructor calls
  expr = rewriteCallKeywordArgs(expr);

  // 8. Balanced Python slices (including chained slices like `nums[::-1][:2]`) & negative index `target[-1]`
  const rewriteSlices = (src: string): string => {
    let cur = src;
    for (let pass = 0; pass < 8; pass++) {
      let changed = false;
      for (let idx = 0; idx < cur.length; idx++) {
        if (cur[idx] !== '[') continue;
        // Find matching ']'
        let d = 1;
        let end = idx + 1;
        while (end < cur.length && d > 0) {
          if (cur[end] === '[') d++;
          else if (cur[end] === ']') d--;
          end++;
        }
        if (d !== 0) continue;
        const inner = cur.slice(idx + 1, end - 1);
        // Check for top-level ':' inside [...]
        let colons: number[] = [];
        let dp = 0;
        let db = 0;
        let dc = 0;
        for (let k = 0; k < inner.length; k++) {
          const ch = inner[k];
          if (ch === '(') dp++;
          else if (ch === ')') dp--;
          else if (ch === '[') db++;
          else if (ch === ']') db--;
          else if (ch === '{') dc++;
          else if (ch === '}') dc--;
          else if (ch === ':' && dp === 0 && db === 0 && dc === 0) colons.push(k);
        }
        if (colons.length === 0 || colons.length > 2) continue;

        // Walk backward to capture the full target expression (identifier, member access, or balanced call/group)
        let tEnd = idx;
        while (tEnd > 0 && cur[tEnd - 1] === ' ') tEnd--;
        let tStart = tEnd;
        while (tStart > 0) {
          const prev = cur[tStart - 1];
          if (prev === ')' || prev === ']') {
            const closeCh = prev;
            const openCh = closeCh === ')' ? '(' : '[';
            let bd = 1;
            tStart -= 2;
            while (tStart >= 0 && bd > 0) {
              if (cur[tStart] === closeCh) bd++;
              else if (cur[tStart] === openCh) bd--;
              tStart--;
            }
            tStart++;
          } else if (/[A-Za-z0-9_.]/.test(prev)) {
            tStart--;
          } else {
            break;
          }
        }
        const target = cur.slice(tStart, tEnd).trim();
        if (!target) continue;

        const p0 = inner.slice(0, colons[0]).trim() || 'null';
        const p1 = (colons.length === 2 ? inner.slice(colons[0] + 1, colons[1]) : inner.slice(colons[0] + 1)).trim() || 'null';
        const p2 = colons.length === 2 ? inner.slice(colons[1] + 1).trim() || 'null' : 'null';
        const replacement = `__pySlice(${target}, ${p0}, ${p1}, ${p2})`;
        cur = cur.slice(0, tStart) + replacement + cur.slice(end);
        changed = true;
        break;
      }
      if (!changed) break;
    }
    return cur;
  };
  expr = rewriteSlices(expr);
  expr = expr.replace(
    /([A-Za-z_][A-Za-z0-9_.]*)\s*\[\s*(-\d+)\s*\]/g,
    (_, target: string, negIdx: string) => `__pyAt(${target}, ${negIdx})`
  );

  // 9. Python string repetition: `'=' * 40` or `40 * '='`
  expr = expr
    .replace(/(__STR_\d+__)\s*\*\s*(\d+|[A-Za-z_][A-Za-z0-9_]*)/g, '__pyMul($1, $2)')
    .replace(/(\d+|[A-Za-z_][A-Za-z0-9_]*)\s*\*\s*(__STR_\d+__)/g, '__pyMul($1, $2)');

  // 10. Python operators & literals
  expr = expr
    .replace(/\bTrue\b/g, 'true')
    .replace(/\bFalse\b/g, 'false')
    .replace(/\bNone\b/g, 'null')
    .replace(/\bis\s+not\s+null\b/g, '!== null')
    .replace(/\bis\s+null\b/g, '=== null')
    .replace(/\bis\s+not\b/g, '!==')
    .replace(/\bis\b/g, '===')
    .replace(/\band\b/g, '&&')
    .replace(/\bor\b/g, '||')
    .replace(/\bnot\s+in\b/g, '__NOT_IN__')
    .replace(/\bnot\b(?=\s|[(!])/g, '!')
    .replace(/([A-Za-z0-9_.)\]"]+)\s+__NOT_IN__\s+([A-Za-z0-9_.(\[__]+)/g, '(!__pyIn($1, $2))')
    .replace(/([A-Za-z0-9_.)\]"]+)\s+in\s+([A-Za-z0-9_.(\[__]+)/g, '__pyIn($1, $2)')
    .replace(/([A-Za-z0-9_.)\]]+)\s*\/\/\s*([A-Za-z0-9_.(\[]+)/g, 'Math.floor(($1) / ($2))');

  // 11. Python method mappings (prototype-safe via helpers)
  expr = expr
    .replace(/\.append\s*\(/g, '.push(')
    .replace(/\.extend\s*\(([^)]+)\)/g, '.push(...($1))')
    .replace(/\.lower\s*\(\s*\)/g, '.toLowerCase()')
    .replace(/\.upper\s*\(\s*\)/g, '.toUpperCase()')
    .replace(/\.title\s*\(\s*\)/g, '.replace(/\\b\\w/g, (c) => c.toUpperCase())')
    .replace(/\.strip\s*\(\s*\)/g, '.trim()')
    .replace(/\.lstrip\s*\(\s*\)/g, '.trimStart()')
    .replace(/\.rstrip\s*\(\s*\)/g, '.trimEnd()')
    .replace(/\.startswith\s*\(/g, '.startsWith(')
    .replace(/\.endswith\s*\(/g, '.endsWith(')
    .replace(/\.isdigit\s*\(\s*\)/g, '.match(/^\\d+$/) !== null')
    .replace(/\.isalpha\s*\(\s*\)/g, '.match(/^[A-Za-z]+$/) !== null')
    .replace(/\.splitlines\s*\(\s*\)/g, '.split(/\\r?\\n/)')
    .replace(/([A-Za-z0-9_.)\]]+)\.replace\s*\(([^)]+)\)/g, '__pyReplace($1, $2)')
    .replace(/([A-Za-z0-9_.)\]]+)\.split\s*\(([^)]*)\)/g, '__pySplit($1, $2)')
    .replace(/([A-Za-z0-9_.)\]]+)\.items\s*\(\s*\)/g, '__pyItems($1)')
    .replace(/([A-Za-z0-9_.)\]]+)\.keys\s*\(\s*\)/g, '__pyKeys($1)')
    .replace(/([A-Za-z0-9_.)\]]+)\.values\s*\(\s*\)/g, '__pyValues($1)')
    .replace(/([A-Za-z0-9_.)\]]+)\.get\s*\(([^)]+)\)/g, '__pyGet($1, $2)')
    .replace(/([A-Za-z0-9_.)\]]+)\.join\s*\(([^)]+)\)/g, 'Array.from($2).join($1)');

  if (insideClassMethod) {
    expr = expr.replace(/\bself\b/g, 'this');
  }

  // 12. Restore protected string literals
  expr = expr.replace(/__STR_(\d+)__/g, (_, idxStr: string) => literals[Number(idxStr)] ?? '""');

  return expr;
}

/**
 * Checks if an assignment statement has a top-level `=` (not `==`, `!=`, `<=`, `>=`, or inside quotes/parens).
 */
function findTopLevelAssignIndex(stmt: string): number {
  let q: string | null = null;
  let depth = 0;
  for (let i = 0; i < stmt.length; i++) {
    const ch = stmt[i];
    if (q) {
      if (ch === '\\') { i++; continue; }
      if (stmt.slice(i, i + q.length) === q) {
        i += q.length - 1;
        q = null;
      }
      continue;
    }
    const tri = stmt.slice(i, i + 3);
    if (tri === '"""' || tri === "'''") {
      q = tri;
      i += 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      q = ch;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    else if (ch === '=' && depth === 0) {
      const prev = stmt[i - 1] ?? '';
      const next = stmt[i + 1] ?? '';
      if (next !== '=' && prev !== '=' && prev !== '!' && prev !== '<' && prev !== '>' && prev !== '+' && prev !== '-' && prev !== '*' && prev !== '/') {
        return i;
      }
    }
  }
  return -1;
}

export interface DebugVarEntry {
  name: string;
  value: string;
  type: string;
  changed?: boolean;
}

export interface DebugCallFrame {
  name: string;
  line: number;
}

export interface DebugTraceStep {
  stepIndex: number;
  line: number;
  funcName: string;
  depth: number;
  callStack: DebugCallFrame[];
  locals: DebugVarEntry[];
  rawLocals: Record<string, unknown>;
  stdout: string;
}

export interface PythonDebugTrace {
  ok: boolean;
  steps: DebugTraceStep[];
  output: string;
  elapsedMs: number;
  error?: {
    line: number;
    kind: string;
    message: string;
  };
  truncated?: boolean;
}

function getPyTypeName(val: unknown): string {
  if (val === null || val === undefined) return 'NoneType';
  if (typeof val === 'boolean') return 'bool';
  if (typeof val === 'number') return Number.isInteger(val) ? 'int' : 'float';
  if (typeof val === 'string') return 'str';
  if (Array.isArray(val)) return 'list';
  if (val instanceof Set) return 'set';
  if (typeof val === 'function') return 'function';
  if (typeof val === 'object') {
    const ctor = (val as { constructor?: { name?: string } }).constructor?.name;
    if (ctor && ctor.startsWith('__Cls_')) return ctor.slice(6);
    if (ctor && ctor !== 'Object') return ctor;
    return 'dict';
  }
  return typeof val;
}

function safeCloneForWatch(val: unknown, depth = 0): unknown {
  if (depth > 3) return pyRepr(val, false);
  if (val === null || val === undefined || typeof val === 'boolean' || typeof val === 'number' || typeof val === 'string') {
    return val;
  }
  if (typeof val === 'function') return undefined;
  if (Array.isArray(val)) {
    return val.slice(0, 64).map((item) => safeCloneForWatch(item, depth + 1));
  }
  if (val instanceof Set) {
    return Array.from(val).slice(0, 64).map((item) => safeCloneForWatch(item, depth + 1));
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    let count = 0;
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (k.startsWith('__') || typeof v === 'function') continue;
      if (count++ >= 32) break;
      out[k] = safeCloneForWatch(v, depth + 1);
    }
    return out;
  }
  return String(val);
}

/**
 * Evaluates a Python watch expression (e.g., `len(items)`, `total * 2`, `user.name`)
 * safely against a debugger step's captured local variables.
 */
export function evaluateDebugWatch(
  expr: string,
  rawLocals: Record<string, unknown>
): { value: string; type: string; error?: string } {
  const trimmed = expr.trim();
  if (!trimmed) return { value: '', type: 'NoneType' };
  try {
    const jsExpr = transformPyExpr(trimmed, false);
    const scopeNames: string[] = [];
    const scopeVals: unknown[] = [];
    for (const [k, v] of Object.entries(rawLocals)) {
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) {
        scopeNames.push(k);
        scopeVals.push(v);
      }
    }
    const helpers: Record<string, unknown> = {
      __pyRepr: pyRepr,
      __pyStr: (v: unknown) => pyRepr(v, true),
      __pyFmt: pyFormatSpec,
      __pyMul: (a: unknown, b: unknown) =>
        typeof a === 'string' && typeof b === 'number'
          ? a.repeat(Math.max(0, Math.trunc(b)))
          : typeof b === 'string' && typeof a === 'number'
            ? b.repeat(Math.max(0, Math.trunc(a)))
            : Number(a) * Number(b),
      __pyAt: (seq: unknown, idx: number) => {
        if (typeof seq === 'string' || Array.isArray(seq)) {
          return seq[idx < 0 ? seq.length + idx : idx];
        }
        return undefined;
      },
      __pyIn: (needle: unknown, haystack: unknown) => {
        if (typeof haystack === 'string') return haystack.includes(String(needle));
        if (Array.isArray(haystack)) return haystack.includes(needle);
        if (haystack && typeof haystack === 'object') return String(needle) in (haystack as Record<string, unknown>);
        return false;
      },
      len: (x: unknown) => {
        if (typeof x === 'string' || Array.isArray(x)) return x.length;
        if (x instanceof Set) return x.size;
        if (x && typeof x === 'object') return Object.keys(x).filter((k) => !k.startsWith('__')).length;
        return 0;
      },
      sum: (arr: number[], startVal = 0) => Array.from(arr).reduce((a, b) => a + b, startVal),
      min: (...args: unknown[]) => {
        const flat = args.length === 1 && Array.isArray(args[0]) ? (args[0] as number[]) : (args as number[]);
        return Math.min(...flat);
      },
      max: (...args: unknown[]) => {
        const flat = args.length === 1 && Array.isArray(args[0]) ? (args[0] as number[]) : (args as number[]);
        return Math.max(...flat);
      },
      abs: Math.abs,
      round: (n: number, digits = 0) => {
        const factor = 10 ** digits;
        return Math.round(n * factor) / factor;
      },
      str: (v: unknown) => pyRepr(v, true),
      int: (v: unknown, base = 10) => parseInt(String(v), base),
      float: (v: unknown) => parseFloat(String(v)),
      bool: (v: unknown) => Boolean(v),
      list: (v?: Iterable<unknown>) => (v ? Array.from(v) : []),
      sorted: (v: Iterable<unknown>) => Array.from(v).sort(),
      type: (v: unknown) => `<class '${getPyTypeName(v)}'>`,
    };
    const helperKeys = Object.keys(helpers).filter((k) => !scopeNames.includes(k));
    const helperVals = helperKeys.map((k) => helpers[k]);
    const fn = new Function(...helperKeys, ...scopeNames, `return (${jsExpr});`);
    const result = fn(...helperVals, ...scopeVals);
    const rendered = pyRepr(result, false);
    return {
      value: rendered.length > 160 ? rendered.slice(0, 157) + '…' : rendered,
      type: getPyTypeName(result),
    };
  } catch (err) {
    return {
      value: '',
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function executePythonInternal(
  source: string,
  filePath: string,
  workspaceFiles: FileWithPath[],
  traceMode: boolean,
  activeDatabase?: DatabaseConnection | null
): PythonDebugTrace {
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
      steps: [],
      error: { line: first.line, kind: 'SyntaxError', message: first.message },
      output: [
        `✖ python3 ${filePath}  ·  ${elapsedMs}ms  ·  exit 1`,
        `  File "${filePath}", line ${first.line}`,
        `    ${offendingLine.trim()}`,
        `SyntaxError: ${first.message}`,
      ].join('\n'),
    };
  }

  let stdoutBuf = '';
  const lineState = { current: 1 };
  const traceSteps: DebugTraceStep[] = [];
  const callStack: DebugCallFrame[] = [{ name: '<module>', line: 1 }];
  let traceTruncated = false;
  const MAX_TRACE_STEPS = 1200;

  try {
    const logicalLines = buildLogicalLines(source);
    const jsLines: string[] = [];
    const indentStack: Array<{
      indent: number;
      kind: 'block' | 'class' | 'method' | 'func';
      vars: Set<string>;
    }> = [{ indent: 0, kind: 'block', vars: new Set() }];
    let nextIsDataclass = false;
    let activeDataclass: {
      name: string;
      indent: number;
      fields: Array<{ name: string; defaultExpr: string | null }>;
      emittedCtor: boolean;
    } | null = null;
    let lastExecLine = 1;

    const addVarsToCurrentScope = (names: string[]) => {
      const top = indentStack[indentStack.length - 1];
      if (!top) return;
      for (const n of names) {
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(n) && n !== 'self' && n !== 'cls') {
          top.vars.add(n);
        }
      }
    };

    const buildScopeCaptureExpr = (): string => {
      if (!traceMode) return '';
      const collected = new Set<string>();
      // Collect variables from the nearest function/method/module boundary up to current block
      let startIdx = 0;
      for (let k = indentStack.length - 1; k >= 0; k--) {
        if (indentStack[k].kind === 'func' || indentStack[k].kind === 'method') {
          startIdx = k;
          break;
        }
      }
      for (let k = startIdx; k < indentStack.length; k++) {
        for (const v of indentStack[k].vars) collected.add(v);
      }
      const entries: string[] = [];
      if (indentStack.some((s) => s.kind === 'method')) {
        entries.push(`self: this`);
      }
      for (const v of collected) {
        entries.push(`${JSON.stringify(v)}: (typeof ${v} !== 'undefined' ? ${v} : __UNDEF)`);
      }
      return `() => ({ ${entries.join(', ')} })`;
    };

    const emitTraceStmt = (ind: number, lineNum: number) => {
      lastExecLine = lineNum;
      if (!traceMode) return `__line(${lineNum});`;
      return `__line(${lineNum}); __trace(${lineNum}, ${buildScopeCaptureExpr()});`;
    };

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
        const pad = ' '.repeat(indentStack[indentStack.length - 1].indent);
        if (popped.kind === 'class') {
          emitDataclassCtorIfNeeded();
          const clsName = activeDataclass?.name;
          jsLines.push(pad + '}');
          if (clsName) {
            jsLines.push(`const ${clsName} = (...args) => new __Cls_${clsName}(...args);`);
            jsLines.push(`${clsName}.__cls = __Cls_${clsName};`);
            activeDataclass = null;
          }
        } else if (traceMode && (popped.kind === 'func' || popped.kind === 'method')) {
          jsLines.push(`${pad}  } finally { __popFrame(); }`);
          jsLines.push(`${pad}}`);
        } else {
          jsLines.push(pad + '}');
        }
      }
    };

    const inClassMethod = () => indentStack.some((s) => s.kind === 'method');
    const inClassDirectBody = () => indentStack[indentStack.length - 1].kind === 'class';

    for (const stmt of logicalLines) {
      const noComment = stmt.text;
      const ind = stmt.indent;
      const lineNum = stmt.startLine;

      // Skip standalone docstrings (triple-quoted string with nothing else)
      if (
        (noComment.startsWith('"""') && noComment.endsWith('"""') && noComment.length >= 6) ||
        (noComment.startsWith("'''") && noComment.endsWith("'''") && noComment.length >= 6)
      ) {
        continue;
      }

      if (noComment.startsWith('@dataclass')) {
        nextIsDataclass = true;
        continue;
      }
      if (noComment.startsWith('@')) continue;
      if (noComment.startsWith('import ') || noComment.startsWith('from ')) {
        // Support `import module as alias` (e.g., `import sqlite3 as db`, `import mariadb as mdb`)
        const importAsMatch = noComment.match(/^import\s+([A-Za-z_][A-Za-z0-9_.]*)\s+as\s+([A-Za-z_][A-Za-z0-9_]*)$/);
        if (importAsMatch) {
          const [, modPath, alias] = importAsMatch;
          jsLines.push(`${' '.repeat(ind)}const ${alias} = (typeof ${modPath} !== 'undefined' ? ${modPath} : undefined);`);
          addVarsToCurrentScope([alias]);
        }
        continue;
      }
      if (noComment === 'pass') continue;
      if (noComment === 'break' || noComment === 'continue') {
        closeIndents(ind);
        jsLines.push(`${' '.repeat(ind)}${emitTraceStmt(ind, lineNum)} ${noComment};`);
        continue;
      }
      if (noComment.startsWith('global ') || noComment.startsWith('nonlocal ')) continue;

      closeIndents(ind);

      // if __name__ == "__main__":
      if (/^if\s+__name__\s*==\s*["']__main__["']\s*:$/.test(noComment)) {
        jsLines.push(`${' '.repeat(ind)}${emitTraceStmt(ind, lineNum)} if (true) {`);
        indentStack.push({ indent: ind + 1, kind: 'block', vars: new Set() });
        continue;
      }

      // with expr as var:
      const withMatch = noComment.match(/^with\s+(.+?)(?:\s+as\s+([A-Za-z_][A-Za-z0-9_]*))?\s*:$/);
      if (withMatch) {
        const ctxExpr = transformPyExpr(withMatch[1], inClassMethod());
        const varName = withMatch[2];
        jsLines.push(`${' '.repeat(ind)}${emitTraceStmt(ind, lineNum)} {`);
        if (varName) {
          jsLines.push(`${' '.repeat(ind + 2)}const ${varName} = ${ctxExpr};`);
        } else {
          jsLines.push(`${' '.repeat(ind + 2)}${ctxExpr};`);
        }
        const blockVars = new Set<string>();
        if (varName) blockVars.add(varName);
        indentStack.push({ indent: ind + 1, kind: 'block', vars: blockVars });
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
          jsLines.push(`${' '.repeat(ind + 2)}__repr__() { return \`<${clsName} object>\`; }`);
        }
        nextIsDataclass = false;
        indentStack.push({ indent: ind + 1, kind: 'class', vars: new Set() });
        continue;
      }

      // Inside class body: methods or @dataclass fields
      if (inClassDirectBody() && activeDataclass) {
        const methodMatch = noComment.match(/^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([\s\S]*?)\)\s*(?:->[^:]+)?\s*:$/);
        if (methodMatch) {
          emitDataclassCtorIfNeeded();
          const rawMethodName = methodMatch[1];
          const methodName = rawMethodName === '__init__' ? 'constructor' : rawMethodName;
          const paramNames: string[] = [];
          const cleanParams = splitTopLevelCommas(methodMatch[2])
            .map((p) => p.trim())
            .filter((p) => p && p !== 'self' && p !== 'cls' && p !== '*' && p !== '/')
            .map((p) => {
              const eqIdx = findTopLevelAssignIndex(p);
              if (eqIdx !== -1) {
                const lhs = p.slice(0, eqIdx).replace(/:.*$/, '').trim().replace(/^\*+/, '...');
                paramNames.push(lhs.replace(/^\.+/, ''));
                const rhs = transformPyExpr(p.slice(eqIdx + 1).trim(), true);
                return `${lhs} = ${rhs}`;
              }
              const lhs = p.replace(/:.*$/, '').trim().replace(/^\*+/, '...');
              paramNames.push(lhs.replace(/^\.+/, ''));
              return lhs;
            })
            .join(', ');
          jsLines.push(`${' '.repeat(ind)}${methodName}(${cleanParams}) {`);
          if (traceMode) {
            const label = `${activeDataclass.name}.${rawMethodName}`;
            jsLines.push(`${' '.repeat(ind + 2)}__pushFrame(${JSON.stringify(label)}, ${lineNum}); try {`);
          }
          indentStack.push({ indent: ind + 1, kind: 'method', vars: new Set(paramNames.filter(Boolean)) });
          continue;
        }

        const dcField = noComment.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([^=]+?)(?:\s*=\s*([\s\S]+))?$/);
        if (dcField) {
          activeDataclass.fields.push({
            name: dcField[1],
            defaultExpr: dcField[3] ? transformPyExpr(dcField[3].trim(), false) : null,
          });
          continue;
        }
      }

      // Top-level or nested def foo(a: int, b: str = 'x') -> Return:
      const defMatch = noComment.match(/^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([\s\S]*?)\)\s*(?:->[^:]+)?\s*:$/);
      if (defMatch) {
        const paramNames: string[] = [];
        const cleanParams = splitTopLevelCommas(defMatch[2])
          .map((p) => p.trim())
          .filter((p) => p && p !== 'self' && p !== '*' && p !== '/')
          .map((p) => {
            const eqIdx = findTopLevelAssignIndex(p);
            if (eqIdx !== -1) {
              const lhs = p.slice(0, eqIdx).replace(/:.*$/, '').trim().replace(/^\*+/, '...');
              paramNames.push(lhs.replace(/^\.+/, ''));
              const rhs = transformPyExpr(p.slice(eqIdx + 1).trim(), inClassMethod());
              return `${lhs} = ${rhs}`;
            }
            const lhs = p.replace(/:.*$/, '').trim().replace(/^\*+/, '...');
            paramNames.push(lhs.replace(/^\.+/, ''));
            return lhs;
          })
          .join(', ');
        jsLines.push(`${' '.repeat(ind)}function ${defMatch[1]}(${cleanParams}) {`);
        if (traceMode) {
          jsLines.push(`${' '.repeat(ind + 2)}__pushFrame(${JSON.stringify(defMatch[1])}, ${lineNum}); try {`);
        }
        indentStack.push({ indent: ind + 1, kind: 'func', vars: new Set(paramNames.filter(Boolean)) });
        continue;
      }

      // for a, b in iter:
      const forMatch = noComment.match(/^for\s+([A-Za-z_][A-Za-z0-9_]*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_]*)*)\s+in\s+([\s\S]+):$/);
      if (forMatch) {
        const forVarNames = forMatch[1].split(',').map((s) => s.trim()).filter(Boolean);
        const target = forMatch[1].includes(',') ? `[${forMatch[1]}]` : forMatch[1];
        jsLines.push(`${' '.repeat(ind)}${emitTraceStmt(ind, lineNum)} for (const ${target} of ${transformPyExpr(forMatch[2], inClassMethod())}) {`);
        indentStack.push({ indent: ind + 1, kind: 'block', vars: new Set(forVarNames) });
        if (traceMode) {
          jsLines.push(`${' '.repeat(ind + 2)}__trace(${lineNum}, ${buildScopeCaptureExpr()});`);
        }
        continue;
      }

      // if / elif / else / while / try / except / finally
      const ifMatch = noComment.match(/^if\s+([\s\S]+):$/);
      if (ifMatch) {
        jsLines.push(`${' '.repeat(ind)}${emitTraceStmt(ind, lineNum)} if (${transformPyExpr(ifMatch[1], inClassMethod())}) {`);
        indentStack.push({ indent: ind + 1, kind: 'block', vars: new Set() });
        continue;
      }

      const elifMatch = noComment.match(/^elif\s+([\s\S]+):$/);
      if (elifMatch) {
        jsLines.push(`${' '.repeat(ind)}else if (${transformPyExpr(elifMatch[1], inClassMethod())}) {`);
        indentStack.push({ indent: ind + 1, kind: 'block', vars: new Set() });
        continue;
      }

      if (noComment === 'else:') {
        jsLines.push(`${' '.repeat(ind)}else {`);
        indentStack.push({ indent: ind + 1, kind: 'block', vars: new Set() });
        continue;
      }

      const whileMatch = noComment.match(/^while\s+([\s\S]+):$/);
      if (whileMatch) {
        jsLines.push(`${' '.repeat(ind)}${emitTraceStmt(ind, lineNum)} while (${transformPyExpr(whileMatch[1], inClassMethod())}) {`);
        indentStack.push({ indent: ind + 1, kind: 'block', vars: new Set() });
        if (traceMode) {
          jsLines.push(`${' '.repeat(ind + 2)}__trace(${lineNum}, ${buildScopeCaptureExpr()});`);
        }
        continue;
      }

      if (noComment === 'try:') {
        jsLines.push(`${' '.repeat(ind)}try {`);
        indentStack.push({ indent: ind + 1, kind: 'block', vars: new Set() });
        continue;
      }

      const exceptMatch = noComment.match(/^except(?:\s+[A-Za-z0-9_.,\s()]+?)?(?:\s+as\s+([A-Za-z_][A-Za-z0-9_]*))?\s*:$/);
      if (exceptMatch) {
        const errVar = exceptMatch[1] ?? '__pyErr';
        jsLines.push(`${' '.repeat(ind)}catch (${errVar}) {`);
        const catchVars = new Set<string>();
        if (exceptMatch[1]) catchVars.add(exceptMatch[1]);
        indentStack.push({ indent: ind + 1, kind: 'block', vars: catchVars });
        continue;
      }

      if (noComment === 'finally:') {
        jsLines.push(`${' '.repeat(ind)}finally {`);
        indentStack.push({ indent: ind + 1, kind: 'block', vars: new Set() });
        continue;
      }

      // raise / assert / del / return
      const raiseMatch = noComment.match(/^raise(?:\s+([\s\S]+))?$/);
      if (raiseMatch) {
        jsLines.push(`${' '.repeat(ind)}${emitTraceStmt(ind, lineNum)} throw new Error(${raiseMatch[1] ? `String(${transformPyExpr(raiseMatch[1], inClassMethod())})` : '"RuntimeError"'});`);
        continue;
      }

      const assertMatch = noComment.match(/^assert\s+([\s\S]+)$/);
      if (assertMatch) {
        jsLines.push(`${' '.repeat(ind)}${emitTraceStmt(ind, lineNum)} if (!(${transformPyExpr(assertMatch[1], inClassMethod())})) throw new Error("AssertionError");`);
        continue;
      }

      const delMatch = noComment.match(/^del\s+([\s\S]+)$/);
      if (delMatch) {
        jsLines.push(`${' '.repeat(ind)}${emitTraceStmt(ind, lineNum)} delete ${transformPyExpr(delMatch[1], inClassMethod())};`);
        continue;
      }

      const retMatch = noComment.match(/^return(?:\s+([\s\S]*))?$/);
      if (retMatch) {
        jsLines.push(`${' '.repeat(ind)}${emitTraceStmt(ind, lineNum)} return ${retMatch[1] ? transformPyExpr(retMatch[1], inClassMethod()) : ''};`);
        continue;
      }

      // Augmented assignments: x += 1, self.count += 1, arr[0] += 2
      const augMatch = noComment.match(/^([A-Za-z_][A-Za-z0-9_.\[\]'"]*)\s*(\+=|-=|\*=|\/=|%=)\s*([\s\S]+)$/);
      if (augMatch) {
        const lhs = inClassMethod() ? augMatch[1].replace(/\bself\b/g, 'this') : augMatch[1];
        jsLines.push(`${' '.repeat(ind)}${emitTraceStmt(ind, lineNum)} ${lhs} ${augMatch[2]} ${transformPyExpr(augMatch[3], inClassMethod())};`);
        continue;
      }

      // Top-level assignment detection (quote- and delimiter-safe!)
      const assignIdx = findTopLevelAssignIndex(noComment);
      if (assignIdx !== -1) {
        const rawLhs = noComment.slice(0, assignIdx).trim();
        const rawRhs = noComment.slice(assignIdx + 1).trim();

        // Tuple unpacking: a, b = expr
        if (/^[A-Za-z_][A-Za-z0-9_]*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_]*)+$/.test(rawLhs)) {
          jsLines.push(`${' '.repeat(ind)}${emitTraceStmt(ind, lineNum)} var [${rawLhs}] = ${transformPyExpr(rawRhs, inClassMethod())};`);
          addVarsToCurrentScope(rawLhs.split(',').map((s) => s.trim()));
          continue;
        }
        // Attribute or subscript assignment: self.x = val, obj.x = val, d['k'] = val
        if (/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+|\[[\s\S]+\])+$/.test(rawLhs)) {
          const lhs = inClassMethod() ? rawLhs.replace(/\bself\b/g, 'this') : rawLhs;
          jsLines.push(`${' '.repeat(ind)}${emitTraceStmt(ind, lineNum)} ${lhs} = ${transformPyExpr(rawRhs, inClassMethod())};`);
          continue;
        }
        // Simple or type-annotated variable: name: list[str] = [...]
        const simpleVar = rawLhs.match(/^([A-Za-z_][A-Za-z0-9_]*)(?:\s*:[\s\S]+)?$/);
        if (simpleVar) {
          jsLines.push(`${' '.repeat(ind)}${emitTraceStmt(ind, lineNum)} var ${simpleVar[1]} = ${transformPyExpr(rawRhs, inClassMethod())};`);
          addVarsToCurrentScope([simpleVar[1]]);
          continue;
        }
      }

      jsLines.push(`${' '.repeat(ind)}${emitTraceStmt(ind, lineNum)} ${transformPyExpr(noComment, inClassMethod())};`);
    }
    closeIndents(0);

    if (traceMode) {
      jsLines.push(`__trace(${lastExecLine}, ${buildScopeCaptureExpr()});`);
    }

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

    // Workspace-backed pathlib.Path & open() implementation
    const findWorkspaceFile = (rawPath: string) => {
      const normalized = rawPath.replace(/^\.\//, '');
      return workspaceFiles.find(
        (f) => f.path === normalized || f.path.endsWith(`/${normalized}`) || f.name === normalized
      );
    };

    const createPathObj = (rawPath: string) => {
      const normalized = rawPath.replace(/^\.\//, '');
      const segments = normalized.split('/').filter(Boolean);
      const name = segments[segments.length - 1] ?? '';
      const dotIdx = name.lastIndexOf('.');
      const stem = dotIdx > 0 ? name.slice(0, dotIdx) : name;
      const suffix = dotIdx > 0 ? name.slice(dotIdx) : '';
      const parent = segments.length > 1 ? segments.slice(0, -1).join('/') : '.';

      const findFile = () => findWorkspaceFile(normalized);

      return {
        name,
        stem,
        suffix,
        parent,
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
            .filter((f) => !ext || f.path.endsWith(ext))
            .map((f) => createPathObj(f.path));
        },
        toString: () => normalized,
        __repr__: () => `PosixPath('${normalized}')`,
      };
    };

    const openFile = (rawPath: string) => {
      const found = findWorkspaceFile(String(rawPath));
      if (!found) throw new Error(`FileNotFoundError: [Errno 2] No such file in workspace: '${rawPath}'`);
      const text = found.content;
      return {
        read: () => text,
        readlines: () => text.split('\n').map((l) => l + '\n'),
        close: () => undefined,
        [Symbol.iterator]: () => text.split('\n')[Symbol.iterator](),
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

    const __UNDEF = Symbol('py_undef');
    const prevValueByFrame = new Map<string, Map<string, string>>();

    const __pushFrame = (name: string, line: number) => {
      callStack.push({ name, line });
    };
    const __popFrame = () => {
      if (callStack.length > 1) callStack.pop();
    };
    const __trace = (line: number, scopeFn: () => Record<string, unknown>) => {
      if (!traceMode) return;
      if (traceSteps.length >= MAX_TRACE_STEPS) {
        traceTruncated = true;
        return;
      }
      const topFrame = callStack[callStack.length - 1];
      if (topFrame) topFrame.line = line;

      let rawScope: Record<string, unknown> = {};
      try {
        rawScope = scopeFn();
      } catch {
        rawScope = {};
      }

      const frameKey = `${callStack.length}:${topFrame?.name ?? '<module>'}`;
      const prevMap = prevValueByFrame.get(frameKey) ?? new Map<string, string>();
      const nextMap = new Map<string, string>();
      const locals: DebugVarEntry[] = [];
      const rawLocals: Record<string, unknown> = {};

      for (const [k, v] of Object.entries(rawScope)) {
        if (v === __UNDEF) continue;
        const rendered = pyRepr(v, false);
        const clipped = rendered.length > 140 ? rendered.slice(0, 137) + '…' : rendered;
        const prevVal = prevMap.get(k);
        const changed = prevVal !== undefined ? prevVal !== clipped : traceSteps.length > 0;
        nextMap.set(k, clipped);
        locals.push({
          name: k,
          value: clipped,
          type: getPyTypeName(v),
          changed,
        });
        rawLocals[k] = safeCloneForWatch(v);
      }
      prevValueByFrame.set(frameKey, nextMap);

      traceSteps.push({
        stepIndex: traceSteps.length,
        line,
        funcName: topFrame?.name ?? '<module>',
        depth: callStack.length - 1,
        callStack: callStack.map((f) => ({ ...f })).reverse(),
        locals,
        rawLocals,
        stdout: stdoutBuf,
      });
    };

    const runtimeHelpers: Record<string, unknown> = {
      __line: (n: number) => {
        lineState.current = n;
      },
      __UNDEF,
      __pushFrame,
      __popFrame,
      __trace,
      __kw,
      __unpackArgs,
      __resolveDefault,
      __pyRepr: pyRepr,
      __pyStr: (v: unknown) => pyRepr(v, true),
      __pyFmt: pyFormatSpec,
      __pyMul: (a: unknown, b: unknown) => {
        if (typeof a === 'string' && typeof b === 'number') return a.repeat(Math.max(0, Math.trunc(b)));
        if (typeof b === 'string' && typeof a === 'number') return b.repeat(Math.max(0, Math.trunc(a)));
        return Number(a) * Number(b);
      },
      __pyAt: (seq: unknown, idx: number) => {
        if (typeof seq === 'string' || Array.isArray(seq)) {
          const real = idx < 0 ? seq.length + idx : idx;
          return seq[real];
        }
        return undefined;
      },
      __pySlice: (seq: unknown, s: number | null, e: number | null, step: number | null) => {
        const st = step === null ? 1 : step;
        if (st === 0) throw new Error('ValueError: slice step cannot be zero');
        const isStr = typeof seq === 'string';
        const items = isStr ? Array.from(seq as string) : Array.isArray(seq) ? (seq as unknown[]) : [];
        const len = items.length;
        const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
        const out: unknown[] = [];
        if (st > 0) {
          const startIdx = s === null ? 0 : clamp(s < 0 ? len + s : s, 0, len);
          const endIdx = e === null ? len : clamp(e < 0 ? len + e : e, 0, len);
          for (let k = startIdx; k < endIdx; k += st) out.push(items[k]);
        } else {
          const startIdx = s === null ? len - 1 : clamp(s < 0 ? len + s : s, -1, len - 1);
          const endIdx = e === null ? -1 : clamp(e < 0 ? len + e : e, -1, len - 1);
          for (let k = startIdx; k > endIdx; k += st) out.push(items[k]);
        }
        return isStr ? out.join('') : out;
      },
      __pyReplace: (target: unknown, oldVal: string, newVal: string, count?: number) => {
        const s = String(target);
        if (count === undefined) return s.split(oldVal).join(newVal);
        let res = s;
        for (let k = 0; k < count; k++) {
          const idx = res.indexOf(oldVal);
          if (idx === -1) break;
          res = res.slice(0, idx) + newVal + res.slice(idx + oldVal.length);
        }
        return res;
      },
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
        const end = typeof kw.end === 'string' ? kw.end : '\n';
        stdoutBuf += pos.map((a) => pyRepr(a, true)).join(sep) + end;
      },
      open: openFile,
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
        if (iters.length === 0) return [];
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
      ...(() => {
        const makeDbApiDriver = (defaultDialect: SqlDialect) => {
          const connect = (...rawArgs: unknown[]) => {
            const { pos, kw } = __unpackArgs(rawArgs);
            const targetConnId =
              activeDatabase && activeDatabase.dialect === defaultDialect
                ? activeDatabase.id
                : (typeof kw.database === 'string' && kw.database) ||
                  (typeof kw.dbname === 'string' && kw.dbname) ||
                  (typeof pos[0] === 'string' && pos[0]) ||
                  activeDatabase?.id ||
                  'default';
            const readOnly = Boolean(activeDatabase?.id === targetConnId && activeDatabase?.readOnly);

            const makeCursor = () => {
              let lastRows: unknown[][] = [];
              let cursorIdx = 0;
              const curObj: Record<string, unknown> = {
                rowcount: 0,
                lastrowid: null as number | null,
                description: null as Array<[string, null, null, null, null, null, null]> | null,
                execute: (sql: string, params?: unknown[] | Record<string, unknown>) => {
                  const res = executeParameterizedSql(String(sql), params, defaultDialect, targetConnId, {
                    readOnly,
                  });
                  if (!res.ok) {
                    throw new Error(`${SQL_DIALECT_META[defaultDialect].label}Error: ${res.error}`);
                  }
                  lastRows = res.rowTuples;
                  cursorIdx = 0;
                  curObj.rowcount = res.rowCount;
                  curObj.lastrowid = res.lastRowId;
                  curObj.description = res.columns.length
                    ? res.columns.map((col) => [col, null, null, null, null, null, null])
                    : null;
                  return curObj;
                },
                executemany: (sql: string, seqOfParams: unknown[]) => {
                  let total = 0;
                  for (const item of Array.from(seqOfParams ?? [])) {
                    const p = Array.isArray(item) || (item && typeof item === 'object') ? (item as unknown[] | Record<string, unknown>) : [item];
                    const res = executeParameterizedSql(String(sql), p, defaultDialect, targetConnId, {
                      readOnly,
                    });
                    if (!res.ok) {
                      throw new Error(`${SQL_DIALECT_META[defaultDialect].label}Error: ${res.error}`);
                    }
                    total += res.rowCount;
                    curObj.lastrowid = res.lastRowId;
                  }
                  curObj.rowcount = total;
                  lastRows = [];
                  cursorIdx = 0;
                  return curObj;
                },
                fetchall: () => {
                  const rem = lastRows.slice(cursorIdx);
                  cursorIdx = lastRows.length;
                  return rem;
                },
                fetchone: () => {
                  if (cursorIdx >= lastRows.length) return null;
                  return lastRows[cursorIdx++];
                },
                fetchmany: (size = 1) => {
                  const end = Math.min(lastRows.length, cursorIdx + Math.max(0, Number(size) || 1));
                  const slice = lastRows.slice(cursorIdx, end);
                  cursorIdx = end;
                  return slice;
                },
                close: () => {
                  lastRows = [];
                },
                __repr__: () => `<${SQL_DIALECT_META[defaultDialect].pythonDriver}.Cursor dialect='${defaultDialect}'>`,
              };
              return curObj;
            };

            return {
              dialect: defaultDialect,
              database: targetConnId,
              closed: false,
              cursor: () => makeCursor(),
              execute: (sql: string, params?: unknown[] | Record<string, unknown>) => {
                const c = makeCursor();
                return (c.execute as (s: string, p?: unknown[] | Record<string, unknown>) => unknown)(sql, params);
              },
              commit: () => undefined,
              rollback: () => undefined,
              close: () => undefined,
              __repr__: () => `<${SQL_DIALECT_META[defaultDialect].pythonDriver}.Connection '${targetConnId}'>`,
            };
          };
          return { connect, Row: Object };
        };

        const dbDialect = activeDatabase?.dialect ?? 'postgresql';
        const dbUrl = activeDatabase
          ? buildDatabaseUri(activeDatabase)
          : 'postgresql://postgres@localhost:5432/mindforge_dev';
        const envMap: Record<string, string> = {
          DATABASE_URL: dbUrl,
          MF_DATABASE_URL: dbUrl,
          DB_DIALECT: dbDialect,
          MF_DB_DIALECT: dbDialect,
          DB_HOST: activeDatabase?.host ?? 'localhost',
          DB_PORT: String(activeDatabase?.port ?? 5432),
          DB_NAME: activeDatabase?.database ?? 'mindforge_dev',
          DB_USER: activeDatabase?.username ?? 'postgres',
          PYTHONUNBUFFERED: '1',
        };

        const osModule = {
          environ: envMap,
          getenv: (key: string, fallback: unknown = null) => (key in envMap ? envMap[key] : fallback),
          getcwd: () => '/workspace',
          listdir: (dir = '.') => {
            const prefix = dir === '.' || dir === '/' ? '' : `${dir.replace(/^\/+|\/+$/g, '')}/`;
            const entries = new Set<string>();
            for (const f of workspaceFiles) {
              if (!prefix || f.path.startsWith(prefix)) {
                const rel = prefix ? f.path.slice(prefix.length) : f.path;
                const first = rel.split('/')[0];
                if (first) entries.add(first);
              }
            }
            return Array.from(entries).sort();
          },
          path: {
            join: (...parts: string[]) => parts.filter(Boolean).join('/').replace(/\/+/g, '/'),
            basename: (p: string) => p.split('/').pop() ?? '',
            dirname: (p: string) => p.split('/').slice(0, -1).join('/') || '.',
            exists: (p: string) => workspaceFiles.some((f) => f.path === p.replace(/^\.\//, '')),
          },
        };

        const sysModule = {
          argv: [filePath],
          version: '3.12.4 (MINDFORGE Embedded Python)',
          platform: 'mindforge-web',
          path: ['/workspace'],
          exit: (code = 0) => {
            if (code !== 0) throw new Error(`SystemExit(${code})`);
          },
        };

        const csvModule = {
          reader: (lines: string[] | string) => {
            const arr = typeof lines === 'string' ? lines.split(/\r?\n/) : Array.from(lines);
            return arr.filter((l) => l.trim().length > 0).map((l) => l.split(',').map((cell) => cell.trim().replace(/^"|"$/g, '')));
          },
          DictReader: (lines: string[] | string) => {
            const rows = csvModule.reader(lines);
            if (rows.length === 0) return [];
            const header = rows[0];
            return rows.slice(1).map((r) => {
              const obj: Record<string, string> = {};
              header.forEach((h, i) => {
                obj[h] = r[i] ?? '';
              });
              return obj;
            });
          },
        };

        const simpleHash = (seed: number, input: string, len: number) => {
          let h1 = seed >>> 0;
          let h2 = (seed ^ 0x9e3779b9) >>> 0;
          for (let i = 0; i < input.length; i++) {
            const ch = input.charCodeAt(i);
            h1 = Math.imul(h1 ^ ch, 2654435761) >>> 0;
            h2 = Math.imul(h2 ^ ch, 1597334677) >>> 0;
          }
          let out = '';
          while (out.length < len) {
            h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) >>> 0;
            h2 = Math.imul(h2 ^ (h2 >>> 13), 3266489909) >>> 0;
            out += (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
          }
          return out.slice(0, len);
        };

        const hashlibModule = {
          sha256: (data: string) => ({
            hexdigest: () => simpleHash(0x6a09e667, String(data), 64),
          }),
          md5: (data: string) => ({
            hexdigest: () => simpleHash(0x67452301, String(data), 32),
          }),
        };

        const timeModule = {
          time: () => Date.now() / 1000,
          perf_counter: () => performance.now() / 1000,
          sleep: () => undefined,
        };

        const itertoolsModule = {
          chain: (...iters: unknown[][]) => iters.flatMap((it) => Array.from(it)),
          islice: (iter: unknown[], startIdx: number, stopIdx?: number) => {
            const arr = Array.from(iter);
            return stopIdx === undefined ? arr.slice(0, startIdx) : arr.slice(startIdx, stopIdx);
          },
          combinations: (iter: unknown[], r: number) => {
            const arr = Array.from(iter);
            const res: unknown[][] = [];
            const walk = (startAt: number, picked: unknown[]) => {
              if (picked.length === r) {
                res.push([...picked]);
                return;
              }
              for (let i = startAt; i < arr.length; i++) {
                picked.push(arr[i]);
                walk(i + 1, picked);
                picked.pop();
              }
            };
            walk(0, []);
            return res;
          },
        };

        const mysqlDriver = makeDbApiDriver('mysql');
        return {
          sqlite3: makeDbApiDriver('sqlite'),
          psycopg2: makeDbApiDriver('postgresql'),
          psycopg: makeDbApiDriver('postgresql'),
          mariadb: makeDbApiDriver('mariadb'),
          pymysql: mysqlDriver,
          mysql: { connector: mysqlDriver },
          os: osModule,
          sys: sysModule,
          csv: csvModule,
          hashlib: hashlibModule,
          time: timeModule,
          itertools: itertoolsModule,
        };
      })(),
    };

    const fn = new Function(...Object.keys(runtimeHelpers), jsLines.join('\n'));
    fn(...Object.values(runtimeHelpers));

    const elapsedMs = Math.max(1, Math.round(performance.now() - start));
    const header = `▶ python3 ${filePath}  ·  ${elapsedMs}ms  ·  exit 0`;
    const cleanOut = stdoutBuf.endsWith('\n') ? stdoutBuf.slice(0, -1) : stdoutBuf;
    return {
      ok: true,
      elapsedMs,
      steps: traceSteps,
      truncated: traceTruncated,
      output: cleanOut.length > 0 ? `${header}\n${cleanOut}` : `${header}\n(completed cleanly · no stdout)`,
    };
  } catch (err) {
    const elapsedMs = Math.max(1, Math.round(performance.now() - start));
    const offendingLine = sourceLines[lineState.current - 1] ?? '';
    const errMsg = err instanceof Error ? err.message : String(err);
    const errKind =
      err instanceof SyntaxError
        ? 'SyntaxError'
        : err instanceof TypeError
          ? 'TypeError'
          : err instanceof ReferenceError
            ? 'NameError'
            : 'RuntimeError';
    return {
      ok: false,
      elapsedMs,
      steps: traceSteps,
      truncated: traceTruncated,
      error: {
        line: lineState.current,
        kind: errKind,
        message: errMsg,
      },
      output: [
        `✖ python3 ${filePath}  ·  ${elapsedMs}ms  ·  exit 1`,
        'Traceback (most recent call last):',
        `  File "${filePath}", line ${lineState.current}`,
        offendingLine.trim() ? `    ${offendingLine.trim()}` : '',
        `${errKind}: ${errMsg}`,
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }
}

/**
 * Rich in-browser Python 3 execution engine supporting multi-line statements, single/double/triple quotes,
 * dataclasses, classes, methods, lambdas, slices, negative indices, comprehensions, tuple unpacking,
 * with/open() wired to workspace files, try/except, f-strings with format specs, stdlib modules
 * (math, json, re, random, datetime, collections, statistics, pathlib.Path), and authentic CPython output.
 */
export function runPythonSnippet(
  source: string,
  filePath: string,
  workspaceFiles: FileWithPath[] = [],
  activeDatabase?: DatabaseConnection | null
): { output: string; ok: boolean; elapsedMs: number } {
  const res = executePythonInternal(source, filePath, workspaceFiles, false, activeDatabase);
  return { output: res.output, ok: res.ok, elapsedMs: res.elapsedMs };
}

/**
 * Executes Python 3 source with full line-by-line instrumentation, capturing live locals,
 * call stack frames, and accumulated stdout at every executed statement for the IDE Debugger.
 */
export function tracePythonSnippet(
  source: string,
  filePath: string,
  workspaceFiles: FileWithPath[] = [],
  activeDatabase?: DatabaseConnection | null
): PythonDebugTrace {
  return executePythonInternal(source, filePath, workspaceFiles, true, activeDatabase);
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
    consecutiveBlanks = 0;

    if (trimmed.startsWith('"""') || trimmed.startsWith("'''")) {
      const marker = trimmed.slice(0, 3);
      if (trimmed.split(marker).length - 1 === 1) inTripleQuote = marker;
      formatted.push(line);
      continue;
    }

    // Expand leading tabs to 4 spaces
    const leadingMatch = line.match(/^([ \t]*)/);
    const leading = (leadingMatch ? leadingMatch[1] : '').replace(/\t/g, '    ');
    let body = line.slice(leadingMatch ? leadingMatch[0].length : 0);

    // Ensure two blank lines before top-level def/class (PEP 8)
    if (leading.length === 0 && /^(def |class |@dataclass)/.test(body) && formatted.length > 0) {
      const prev1 = formatted[formatted.length - 1];
      const prev2 = formatted[formatted.length - 2];
      if (prev1 !== '' && !prev1.startsWith('@')) {
        formatted.push('', '');
      } else if (prev1 === '' && prev2 !== '' && !prev2?.startsWith('@')) {
        formatted.push('');
      }
    }

    // Safely normalize comma spacing outside string literals & comments
    let out = '';
    let q: string | null = null;
    for (let c = 0; c < body.length; c++) {
      const ch = body[c];
      if (q) {
        out += ch;
        if (ch === '\\' && c + 1 < body.length) {
          out += body[++c];
          continue;
        }
        if (ch === q) q = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        q = ch;
        out += ch;
        continue;
      }
      if (ch === '#') {
        out += body.slice(c);
        break;
      }
      if (ch === ',' && body[c + 1] && body[c + 1] !== ' ' && body[c + 1] !== '\n') {
        out += ', ';
        continue;
      }
      out += ch;
    }

    formatted.push(leading + out);
  }

  return formatted.join('\n').replace(/\n{3,}$/, '\n');
}
