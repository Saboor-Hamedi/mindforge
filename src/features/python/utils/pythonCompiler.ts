/**
 * @file src/features/python/utils/pythonCompiler.ts
 * @description Compiles logical Python 3 lines (classes, dataclasses, defs, loops, try/except,
 * match/case, comprehensions, assignments) into executable instrumented JS lines.
 * @structure feature: python / utils / css
 * @calledBy pythonEngine.ts
 */
import { buildLogicalLines } from './pythonDiagnostics';
import {
  findTopLevelAssignIndex,
  splitTopLevelCommas,
  transformPyExpr,
} from './pythonExprTransform';

export function compilePythonToJs(
  source: string,
  traceMode: boolean
): { jsLines: string[]; lastExecLine: number } {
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
        const forVarNames = forMatch[1].split(',').map((s: string) => s.trim()).filter(Boolean);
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
          addVarsToCurrentScope(rawLhs.split(',').map((s: string) => s.trim()));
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

  return { jsLines, lastExecLine };
}
