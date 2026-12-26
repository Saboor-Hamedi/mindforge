/**
 * @file src/features/python/utils/pythonExprTransform.ts
 * @description Expression transpiler, f-string formatter, keyword-arg rewriter, and Python repr helpers.
 * @structure feature: python / utils / css
 * @calledBy pythonCompiler.ts, pythonDebugHelpers.ts, pythonRuntimeHelpers.ts, pythonEngine.ts
 */

export function pyRepr(val: unknown, topLevel = false): string {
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

export function pyFormatSpec(val: unknown, spec: string): string {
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

// Splits a top-level comma-separated argument list while respecting nested (), [], {}.

export function splitTopLevelCommas(src: string): string[] {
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

// Balanced keyword-argument rewriter: transforms `foo(a, key=bar(1, 2))` into `foo(a, __kw("key", bar(1, 2)))`
// without breaking on nested commas, dicts, or comparisons (==, !=, <=, >=).

export function rewriteCallKeywordArgs(expr: string): string {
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

// Decodes Python single/double/triple string literal contents into a safe JS JSON string literal.

export function pyBodyToJsString(body: string, isRaw: boolean): string {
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

// Balanced f-string parser supporting nested `{d['key']}`, `{expr:spec}`, `{expr=}`, and `{{`/`}}`.

export function transformFStringBody(body: string, isRaw: boolean, insideClassMethod: boolean): string {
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

// String-aware Python expression transformer to safe JavaScript.
// Handles single/double/triple quotes, raw/f-strings, implicit adjacent string concatenation,
// slices, negative indexing, lambdas, comprehensions, ternary, string multiplication, and balanced kwargs.

export function transformPyExpr(rawExpr: string, insideClassMethod = false): string {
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

// Checks if an assignment statement has a top-level `=` (not `==`, `!=`, `<=`, `>=`, or inside quotes/parens).

export function findTopLevelAssignIndex(stmt: string): number {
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
