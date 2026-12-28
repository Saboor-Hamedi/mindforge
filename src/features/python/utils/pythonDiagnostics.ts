/**
 * @file src/features/python/utils/pythonDiagnostics.ts
 * @description Fast multi-line & triple-quote-aware Python static analyzer (PyForge LSP + optional Ruff).
 * Re-exports PYTHON_KNOWN_AUTO_IMPORTS, buildLogicalLines, and formatPythonCode for compatibility.
 */
import { CodeDiagnostic } from '../../../types';
import { PYTHON_HARD_KEYWORDS } from './pythonTypes';
import {
  PYTHON_BUILTINS_SET,
  PYTHON_KNOWN_AUTO_IMPORTS,
  buildLogicalLines,
  extractCodeFromLine,
  formatPythonCode,
} from './pythonDiagnosticHelpers';

export { PYTHON_KNOWN_AUTO_IMPORTS, buildLogicalLines, formatPythonCode };

export function analyzePythonCode(source: string, enableRuff: boolean): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = [];
  const lines = source.split('\n');

  const importedSymbols: Array<{ name: string; line: number; moduleName: string }> = [];
  const definedNames = new Set<string>();
  const exportedInAll = new Set<string>();
  let hasWildcardImport = false;

  const strippedLines: string[] = new Array(lines.length).fill('');
  const lineIndents: number[] = new Array(lines.length).fill(0);
  const tripleState = { activeTriple: null as '"""' | "'''" | null, activeTripleIsF: false };

  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  let openParenLine = 1;
  let multilineImportMod: string | null = null;
  let expectIndentAfterLine: { line: number; indent: number; keyword: string } | null = null;
  let terminatedIndent: { indent: number; keyword: string } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const lineNum = i + 1;
    const inTripleBefore = tripleState.activeTriple !== null;

    if (!inTripleBefore) {
      const indentStr = raw.match(/^([ \t]+)/)?.[1] ?? '';
      if (indentStr.includes('\t') && indentStr.includes(' ')) {
        diagnostics.push({
          line: lineNum,
          severity: 'error',
          source: 'pyforge',
          code: 'E101',
          message: 'TabError: inconsistent use of tabs and spaces in indentation',
        });
      }
      lineIndents[i] = indentStr.replace(/\t/g, '    ').length;
    }

    const prevBalanced = parenDepth === 0 && bracketDepth === 0 && braceDepth === 0;
    const { code, unterminatedSingle, wasEntirelyTriple } = extractCodeFromLine(raw, tripleState);
    strippedLines[i] = code;

    if (unterminatedSingle) {
      diagnostics.push({ line: lineNum, severity: 'error', source: 'pyforge', code: 'E999', message: 'SyntaxError: unterminated string literal' });
      continue;
    }

    for (let c = 0; c < code.length; c++) {
      const ch = code[c];
      if (ch === '(') { if (parenDepth === 0) openParenLine = lineNum; parenDepth++; }
      else if (ch === ')') parenDepth--;
      else if (ch === '[') bracketDepth++;
      else if (ch === ']') bracketDepth--;
      else if (ch === '{') braceDepth++;
      else if (ch === '}') braceDepth--;
    }

    if (parenDepth < 0 || bracketDepth < 0 || braceDepth < 0) {
      diagnostics.push({ line: lineNum, severity: 'error', source: 'pyforge', code: 'E999', message: 'SyntaxError: unmatched closing delimiter' });
      parenDepth = Math.max(0, parenDepth);
      bracketDepth = Math.max(0, bracketDepth);
      braceDepth = Math.max(0, braceDepth);
    }

    const trimmed = code.trim();
    if (!trimmed || wasEntirelyTriple || inTripleBefore) {
      if (inTripleBefore && expectIndentAfterLine && raw.trim()) {
        const docIndent = (raw.match(/^([ \t]*)/)?.[1] ?? '').replace(/\t/g, '    ').length;
        if (docIndent > expectIndentAfterLine.indent) expectIndentAfterLine = null;
      }
      continue;
    }

    const curIndent = lineIndents[i];
    if (prevBalanced && expectIndentAfterLine) {
      if (curIndent <= expectIndentAfterLine.indent) {
        diagnostics.push({
          line: lineNum,
          severity: 'error',
          source: 'pyforge',
          code: 'E999',
          message: `IndentationError: expected an indented block after '${expectIndentAfterLine.keyword}' statement on line ${expectIndentAfterLine.line}`,
        });
      }
      expectIndentAfterLine = null;
    }

    if (prevBalanced && terminatedIndent !== null) {
      if (curIndent === terminatedIndent.indent && !/^(?:elif|else|except|finally|case)\b/.test(trimmed)) {
        diagnostics.push({
          line: lineNum,
          severity: 'warning',
          source: enableRuff ? 'ruff' : 'pyforge',
          code: 'W0101',
          unused: true,
          message: `W0101: Unreachable code after '${terminatedIndent.keyword}'`,
        });
      }
      if (curIndent <= terminatedIndent.indent) terminatedIndent = null;
    }

    if (multilineImportMod !== null) {
      trimmed.replace(/[()]/g, '').split(',').forEach((part) => {
        const item = part.trim();
        if (!item) return;
        const asParts = item.split(/\s+as\s+/);
        const alias = (asParts[1] ?? asParts[0])?.trim();
        if (alias && /^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) {
          importedSymbols.push({ name: alias, line: lineNum, moduleName: multilineImportMod! });
          definedNames.add(alias);
        }
      });
      if (trimmed.includes(')')) multilineImportMod = null;
      continue;
    }

    if (/^__all__\s*=/.test(trimmed)) {
      const strRe = /["']([A-Za-z_][A-Za-z0-9_]*)["']/g;
      let sm: RegExpExecArray | null;
      while ((sm = strRe.exec(raw)) !== null) exportedInAll.add(sm[1]);
    }

    const impMatch = trimmed.match(/^import\s+(.+)$/);
    if (impMatch) {
      impMatch[1].split(',').forEach((clause) => {
        const item = clause.trim();
        if (!item) return;
        const asParts = item.split(/\s+as\s+/);
        const rawMod = asParts[0]?.trim() ?? '';
        const boundName = (asParts[1]?.trim() ?? rawMod.split('.')[0]?.trim()) || '';
        if (boundName && /^[A-Za-z_][A-Za-z0-9_]*$/.test(boundName)) {
          importedSymbols.push({ name: boundName, line: lineNum, moduleName: rawMod });
          definedNames.add(boundName);
        }
      });
      strippedLines[i] = '';
      continue;
    }

    const fromMatch = trimmed.match(/^from\s+([A-Za-z0-9_.]+)\s+import\s+(.+)$/);
    if (fromMatch) {
      const modName = fromMatch[1];
      const rhs = fromMatch[2].trim();
      if (rhs === '*') hasWildcardImport = true;
      else {
        const hasOpenParen = rhs.startsWith('(') && !rhs.includes(')');
        rhs.replace(/[()]/g, '').split(',').forEach((part) => {
          const item = part.trim();
          if (!item) return;
          const asParts = item.split(/\s+as\s+/);
          const alias = (asParts[1] ?? asParts[0])?.trim();
          if (alias && /^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) {
            importedSymbols.push({ name: alias, line: lineNum, moduleName: modName });
            definedNames.add(alias);
          }
        });
        if (hasOpenParen) multilineImportMod = modName;
      }
      strippedLines[i] = '';
      continue;
    }

    const classDefMatch = trimmed.match(/^(?:async\s+)?(class|def)\s+([A-Za-z_][A-Za-z0-9_]*)\b/);
    if (classDefMatch) {
      const [, kwKind, symName] = classDefMatch;
      if (PYTHON_HARD_KEYWORDS.has(symName)) {
        diagnostics.push({
          line: lineNum, severity: 'error', source: 'pyforge', code: 'E999', symbol: symName,
          message: `SyntaxError: '${symName}' is a Python keyword and cannot be used as a ${kwKind} name`,
        });
      } else {
        definedNames.add(symName);
      }
      if (kwKind === 'def') {
        const paramSig = trimmed.match(/^(?:async\s+)?def\s+[A-Za-z_][A-Za-z0-9_]*\s*\(([^)]*)\)/);
        if (paramSig) {
          const seenParams = new Set<string>();
          paramSig[1].split(',').forEach((rawP) => {
            const cleaned = rawP.trim().replace(/^\*+/, '');
            if (!cleaned || cleaned === '/') return;
            const pm = cleaned.match(/^([A-Za-z_][A-Za-z0-9_]*)/);
            if (pm) {
              if (seenParams.has(pm[1])) {
                diagnostics.push({
                  line: lineNum, severity: 'error', source: 'pyforge', code: 'F811', symbol: pm[1],
                  message: `SyntaxError: duplicate argument '${pm[1]}' in function definition`,
                });
              }
              seenParams.add(pm[1]);
              definedNames.add(pm[1]);
            }
          });
        }
      }
    } else {
      const assignKwMatch = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)/);
      if (assignKwMatch && PYTHON_HARD_KEYWORDS.has(assignKwMatch[1])) {
        diagnostics.push({
          line: lineNum, severity: 'error', source: 'pyforge', code: 'E999', symbol: assignKwMatch[1],
          message: `SyntaxError: cannot assign to Python keyword '${assignKwMatch[1]}'`,
        });
      }
    }

    if (parenDepth === 0 && bracketDepth === 0 && braceDepth === 0) {
      const blockStart = trimmed.match(/^(?:async\s+)?(def|class|if|elif|else|for|while|try|except|finally|with|match|case)\b/);
      if (blockStart) {
        const kw = blockStart[1];
        const isInlineTernary = kw === 'if' && /\belse\b/.test(trimmed) && !trimmed.endsWith(':');
        if (!isInlineTernary && !trimmed.endsWith(':') && !trimmed.endsWith('\\')) {
          diagnostics.push({
            line: lineNum, severity: 'error', source: 'pyforge', code: 'E999', symbol: kw,
            message: `SyntaxError: expected ':' at end of '${kw}' statement`,
          });
        } else if (trimmed.endsWith(':')) {
          const colonIdx = trimmed.indexOf(':');
          const hasInlineSuite = !/^(?:def|class|if|elif|for|while|with|except|case)\b/.test(trimmed) ? colonIdx < trimmed.length - 1 : false;
          if (!hasInlineSuite) expectIndentAfterLine = { line: lineNum, indent: curIndent, keyword: kw };
        }
      }
      const termMatch = trimmed.match(/^(return|raise|break|continue)\b/);
      if (termMatch && curIndent > 0) terminatedIndent = { indent: curIndent, keyword: termMatch[1] };
    }

    if (/^except\s*:$/.test(trimmed)) {
      diagnostics.push({
        line: lineNum, severity: 'warning', source: enableRuff ? 'ruff' : 'pyforge', code: 'E722', symbol: 'except',
        message: 'E722: Do not use bare `except:`; catch `Exception` or a specific error',
      });
    }
    if (/def\s+[A-Za-z_][A-Za-z0-9_]*\([^)]*=\s*(\[\]|\{\})/.test(trimmed)) {
      diagnostics.push({
        line: lineNum, severity: 'warning', source: enableRuff ? 'ruff' : 'pyforge', code: 'B006',
        message: 'B006: Mutable default argument (`[]` or `{}`) is shared across calls',
      });
    }
    if (enableRuff && /(?:==|!=)\s*None\b/.test(trimmed)) {
      diagnostics.push({
        line: lineNum, severity: 'info', source: 'ruff', code: 'E711', symbol: 'None',
        message: "E711: Comparison to `None` — prefer `is None` / `is not None`",
      });
    }
  }

  if (tripleState.activeTriple) {
    diagnostics.push({ line: lines.length, severity: 'error', source: 'pyforge', code: 'E999', message: 'SyntaxError: unterminated triple-quoted string literal' });
  } else if (parenDepth > 0 || bracketDepth > 0 || braceDepth > 0) {
    diagnostics.push({ line: openParenLine, severity: 'error', source: 'pyforge', code: 'E999', message: 'SyntaxError: unclosed opening delimiter "(" / "[" / "{"' });
  }

  // Pass 2: Collect variable bindings & enclosing def ranges
  const localVarCandidates: Array<{ name: string; line: number; defEndLine: number }> = [];
  const defRanges: Array<{ startLine: number; endLine: number; indent: number; params: Set<string>; globals: Set<string> }> = [];

  for (let i = 0; i < strippedLines.length; i++) {
    const trimmed = strippedLines[i].trim();
    if (!trimmed) continue;
    const defM = trimmed.match(/^(?:async\s+)?def\s+[A-Za-z_][A-Za-z0-9_]*\s*\(([^)]*)\)/);
    if (defM) {
      const defIndent = lineIndents[i];
      let endIdx = strippedLines.length - 1;
      for (let j = i + 1; j < strippedLines.length; j++) {
        if (strippedLines[j].trim() && lineIndents[j] <= defIndent) { endIdx = j - 1; break; }
      }
      const params = new Set<string>();
      defM[1].split(',').forEach((p) => {
        const pm = p.trim().replace(/^\*+/, '').match(/^([A-Za-z_][A-Za-z0-9_]*)/);
        if (pm) params.add(pm[1]);
      });
      defRanges.push({ startLine: i + 1, endLine: endIdx + 1, indent: defIndent, params, globals: new Set() });
    }
  }

  const findEnclosingDef = (lineNum: number, indent: number) => {
    for (let d = defRanges.length - 1; d >= 0; d--) {
      const r = defRanges[d];
      if (lineNum > r.startLine && lineNum <= r.endLine && indent > r.indent) return r;
    }
    return null;
  };

  for (let i = 0; i < strippedLines.length; i++) {
    const code = strippedLines[i];
    const trimmed = code.trim();
    if (!trimmed) continue;
    const lineNum = i + 1;
    const encDef = findEnclosingDef(lineNum, lineIndents[i]);

    const globM = trimmed.match(/^(?:global|nonlocal)\s+(.+)$/);
    if (globM) {
      globM[1].split(',').forEach((g) => {
        const name = g.trim();
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) { definedNames.add(name); encDef?.globals.add(name); }
      });
      continue;
    }

    for (const fm of code.matchAll(/\bfor\s+([A-Za-z_][A-Za-z0-9_,\s()[\]*]*?)\s+in\b/g)) {
      for (const idm of fm[1].matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\b/g)) definedNames.add(idm[1]);
    }
    for (const am of code.matchAll(/\bas\s+([A-Za-z_][A-Za-z0-9_]*)\b/g)) definedNames.add(am[1]);
    for (const lm of code.matchAll(/\blambda\s+([^:]+):/g)) {
      lm[1].split(',').forEach((p) => {
        const pm = p.trim().replace(/^\*+/, '').match(/^([A-Za-z_][A-Za-z0-9_]*)/);
        if (pm) definedNames.add(pm[1]);
      });
    }
    for (const wm of code.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\s*:=/g)) definedNames.add(wm[1]);
    if (/^case\s+/.test(trimmed)) {
      const caseBody = trimmed.replace(/^case\s+/, '').replace(/:$/, '');
      for (const cm of caseBody.matchAll(/\b([a-z_][A-Za-z0-9_]*)\b/g)) {
        if (!PYTHON_HARD_KEYWORDS.has(cm[1])) definedNames.add(cm[1]);
      }
    }

    if (!/^(?:if|elif|while|for|return|assert|raise|def|class|with|except|yield|del|import|from)\b/.test(trimmed)) {
      const assignM = trimmed.match(/^([A-Za-z_][A-Za-z0-9_,\s]*?)\s*(?::\s*[^=]+?)?(?:[+\-*/%&|^]?=|\*\*=|\/\/=|<<=|>>=)(?!=)/);
      if (assignM) {
        const isAug = /[+\-*/%&|^]=$/.test(trimmed.slice(0, assignM[0].length));
        for (const rawT of assignM[1].split(',')) {
          const name = rawT.trim();
          if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !PYTHON_HARD_KEYWORDS.has(name)) {
            definedNames.add(name);
            if (encDef && !isAug && !name.startsWith('_') && !encDef.params.has(name) && !encDef.globals.has(name)) {
              localVarCandidates.push({ name, line: lineNum, defEndLine: encDef.endLine });
            }
          }
        }
      } else {
        const bareAnn = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*[A-Za-z_]/);
        if (bareAnn && !PYTHON_HARD_KEYWORDS.has(bareAnn[1])) definedNames.add(bareAnn[1]);
      }
    }
  }

  // Pass 3: Count identifier reads and report F821, F401, F841
  const globalReadCounts = new Map<string, number>();
  const lineReadSets: Array<Set<string>> = strippedLines.map(() => new Set<string>());
  const reportedUndefined = new Set<string>();

  for (let i = 0; i < strippedLines.length; i++) {
    const code = strippedLines[i];
    const trimmed = code.trim();
    if (!trimmed) continue;
    const lineNum = i + 1;

    let lhsEndOffset = -1;
    let isAugmentedAssign = false;
    if (!/^(?:if|elif|while|for|return|assert|raise|def|class|with|except|yield|del)\b/.test(trimmed)) {
      const lhsM = code.match(/^(\s*[A-Za-z_][A-Za-z0-9_,\s]*?)\s*(?::\s*([^=]+?))?(\*\*=|\/\/=|<<=|>>=|[+\-*/%&|^]?=)(?!=)/);
      if (lhsM) { lhsEndOffset = lhsM[1].length; isAugmentedAssign = lhsM[3] !== '='; }
    }

    let localParen = 0;
    const tokRe = /\.?\b([A-Za-z_][A-Za-z0-9_]*)\b|[()[\]{},]/g;
    let prevSigChar = '';
    let tm: RegExpExecArray | null;

    while ((tm = tokRe.exec(code)) !== null) {
      const full = tm[0];
      if (full === '(' || full === '[' || full === '{') { localParen++; prevSigChar = full; continue; }
      if (full === ')' || full === ']' || full === '}') { localParen = Math.max(0, localParen - 1); prevSigChar = full; continue; }
      if (full === ',') { prevSigChar = ','; continue; }
      if (full.startsWith('.')) { prevSigChar = 'id'; continue; }

      const ident = tm[1];
      if (!ident || PYTHON_HARD_KEYWORDS.has(ident)) { prevSigChar = ident || ''; continue; }
      const afterSlice = code.slice(tm.index + full.length);
      if (/(?:^|\s)(?:def|class)\s*$/.test(code.slice(0, tm.index).trimEnd())) { prevSigChar = 'decl'; continue; }
      if (localParen > 0 && (prevSigChar === '(' || prevSigChar === ',') && /^\s*=(?!=)/.test(afterSlice)) { prevSigChar = 'kwarg'; continue; }
      if (lhsEndOffset !== -1 && tm.index < lhsEndOffset && !isAugmentedAssign) { prevSigChar = 'lhs'; continue; }
      if (/^\s*(?:async\s+)?def\s+/.test(code) && localParen > 0 && (prevSigChar === '(' || prevSigChar === ',') && /^\s*(?:[,):]|=)/.test(afterSlice)) { prevSigChar = 'param'; continue; }

      globalReadCounts.set(ident, (globalReadCounts.get(ident) ?? 0) + 1);
      lineReadSets[i].add(ident);
      prevSigChar = 'id';

      if (!hasWildcardImport && !PYTHON_BUILTINS_SET.has(ident) && !definedNames.has(ident) && !reportedUndefined.has(`${lineNum}:${ident}`)) {
        reportedUndefined.add(`${lineNum}:${ident}`);
        const autoImp = PYTHON_KNOWN_AUTO_IMPORTS[ident];
        diagnostics.push({
          line: lineNum, severity: 'error', source: 'pyforge', code: 'F821', symbol: ident,
          message: autoImp ? `F821: '${ident}' is not defined — missing \`${autoImp}\`` : `F821: Undefined name '${ident}'`,
        });
      }
    }
  }

  for (const imp of importedSymbols) {
    if (exportedInAll.has(imp.name) || imp.name.startsWith('_')) continue;
    if ((globalReadCounts.get(imp.name) ?? 0) === 0) {
      diagnostics.push({
        line: imp.line, severity: 'warning', source: enableRuff ? 'ruff' : 'pyforge', code: 'F401', symbol: imp.name, unused: true,
        message: `F401: '${imp.name}' imported but unused`,
      });
    }
  }

  const seenLocalVars = new Set<string>();
  for (const lv of localVarCandidates) {
    const key = `${lv.defEndLine}:${lv.name}`;
    if (seenLocalVars.has(key)) continue;
    seenLocalVars.add(key);
    let readInsideFn = false;
    for (let li = lv.line - 1; li < lv.defEndLine && li < lineReadSets.length; li++) {
      if (lineReadSets[li].has(lv.name)) { readInsideFn = true; break; }
    }
    if (!readInsideFn) {
      diagnostics.push({
        line: lv.line, severity: 'warning', source: enableRuff ? 'ruff' : 'pyforge', code: 'F841', symbol: lv.name, unused: true,
        message: `F841: Local variable '${lv.name}' is assigned to but never used`,
      });
    }
  }

  diagnostics.sort((a, b) => a.line - b.line);
  return diagnostics.slice(0, 60);
}
