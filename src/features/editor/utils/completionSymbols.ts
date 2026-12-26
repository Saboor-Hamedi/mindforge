/**
 * @file src/features/editor/utils/completionSymbols.ts
 * @description Python class/variable inference, buffer symbol extraction, and SQL schema alias analysis.
 * @structure feature: editor / utils / css
 * @calledBy src/features/editor/utils/completionEngine.ts
 */
import { CodeLanguage, CompletionItem, FileWithPath } from '../../../types';
import { getSqlSchemaTables } from '../../../utils/sqlEngine';

export interface ParsedPythonClass {
  name: string;
  fields: Array<{ name: string; typeHint: string }>;
  methods: Array<{ name: string; params: string; returnType: string }>;
}

const PYTHON_CLASS_CACHE = new Map<string, { content: string; result: Map<string, ParsedPythonClass> }>();
const BUFFER_SYMBOL_CACHE = new Map<string, { content: string; result: CompletionItem[] }>();

/**
 * Extracts Python class definitions (fields + methods) from a Python source buffer.
 */
export function parsePythonClasses(content: string): Map<string, ParsedPythonClass> {
  const key = `${content.length}:${content.slice(0, 64)}`;
  const hit = PYTHON_CLASS_CACHE.get(key);
  if (hit && hit.content === content) return hit.result;
  const classes = new Map<string, ParsedPythonClass>();
  const lines = content.split('\n');
  let activeClass: ParsedPythonClass | null = null;
  let classIndent = 0;

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = raw.length - raw.trimStart().length;

    const clsMatch = raw.match(/^(\s*)class\s+([A-Za-z_][A-Za-z0-9_]*)/);
    if (clsMatch) {
      classIndent = clsMatch[1].length;
      activeClass = { name: clsMatch[2], fields: [], methods: [] };
      classes.set(clsMatch[2], activeClass);
      continue;
    }

    if (activeClass && indent <= classIndent) {
      activeClass = null;
    }

    if (!activeClass) continue;

    // Method inside class
    const defMatch = trimmed.match(/^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)(?:\s*->\s*([^:]+))?:/);
    if (defMatch) {
      const methodName = defMatch[1];
      if (!methodName.startsWith('__')) {
        const cleanParams = defMatch[2]
          .split(',')
          .map((p) => p.trim())
          .filter((p) => p && p !== 'self' && p !== 'cls')
          .join(', ');
        activeClass.methods.push({
          name: methodName,
          params: cleanParams,
          returnType: defMatch[3]?.trim() ?? 'Any',
        });
      }
      continue;
    }

    // Class / dataclass field annotation (direct child indent)
    if (indent === classIndent + 4 || indent === classIndent + 2) {
      const fieldMatch = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([^=]+)/);
      if (fieldMatch && !activeClass.fields.some((f) => f.name === fieldMatch[1])) {
        activeClass.fields.push({ name: fieldMatch[1], typeHint: fieldMatch[2].trim() });
      }
    }

    // self.attr assignment inside methods
    const selfAssign = trimmed.match(/^self\.([A-Za-z_][A-Za-z0-9_]*)\s*(?::\s*([^=]+))?=/);
    if (selfAssign && !activeClass.fields.some((f) => f.name === selfAssign[1])) {
      activeClass.fields.push({ name: selfAssign[1], typeHint: selfAssign[2]?.trim() ?? 'Any' });
    }
  }

  if (PYTHON_CLASS_CACHE.size > 400) PYTHON_CLASS_CACHE.clear();
  PYTHON_CLASS_CACHE.set(key, { content, result: classes });
  return classes;
}

/**
 * Infers variable types in a Python file from annotations, literals, and constructor calls.
 */
export function inferPythonVarTypes(content: string): Map<string, string> {
  const varTypes = new Map<string, string>();
  const lines = content.split('\n');

  const normalizeType = (rawType: string): string => {
    const clean = rawType.trim().replace(/^Optional\[(.+)\]$/, '$1');
    const base = clean.split('[')[0].trim();
    if (base === 'list' || base === 'List' || base === 'Sequence') return 'list';
    if (base === 'dict' || base === 'Dict' || base === 'Mapping') return 'dict';
    if (base === 'set' || base === 'Set') return 'set';
    if (base === 'str') return 'str';
    if (base === 'Path' || base === 'PurePath') return 'path';
    if (base === 'Pattern') return 'pattern';
    if (base === 'Match') return 'match';
    if (base === 'Counter') return 'counter';
    return base;
  };

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    // Function parameters: def foo(path: Path, name: str = "x"):
    const defParams = trimmed.match(/^(?:async\s+)?def\s+[A-Za-z_][A-Za-z0-9_]*\s*\(([^)]*)\)/);
    if (defParams) {
      defParams[1].split(',').forEach((param) => {
        const pm = param.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([^=]+)/);
        if (pm && pm[1] !== 'self') {
          varTypes.set(pm[1], normalizeType(pm[2]));
        }
      });
      continue;
    }

    // Annotated assignment: found: list[LinkEdge] = []
    const annAssign = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([^=]+?)(?:\s*=|$)/);
    if (annAssign && annAssign[1] !== 'self') {
      varTypes.set(annAssign[1], normalizeType(annAssign[2]));
      continue;
    }

    // Value assignment inference
    const assign = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/);
    if (assign && !trimmed.includes('==')) {
      const name = assign[1];
      const rhs = assign[2].trim();
      if (rhs.startsWith('[') || rhs.startsWith('list(') || rhs.endsWith('.splitlines()') || rhs.includes('.split(')) {
        varTypes.set(name, 'list');
      } else if (rhs.startsWith('{') && rhs.includes(':')) {
        varTypes.set(name, 'dict');
      } else if (rhs.startsWith('dict(')) {
        varTypes.set(name, 'dict');
      } else if (rhs.startsWith('set(')) {
        varTypes.set(name, 'set');
      } else if (/^[fFrRbB]?["']/.test(rhs) || rhs.endsWith('.lower()') || rhs.endsWith('.upper()') || rhs.endsWith('.strip()') || rhs.endsWith('.read_text()')) {
        varTypes.set(name, 'str');
      } else if (/^re\.compile\s*\(/.test(rhs)) {
        varTypes.set(name, 'pattern');
      } else if (/^Path\s*\(/.test(rhs)) {
        varTypes.set(name, 'path');
      } else if (/^Counter\s*\(/.test(rhs)) {
        varTypes.set(name, 'counter');
      } else {
        const ctor = rhs.match(/^([A-Z][A-Za-z0-9_]*)\s*\(/);
        if (ctor) varTypes.set(name, ctor[1]);
      }
    }
  }

  return varTypes;
}

export function findEnclosingPythonClass(content: string, cursor: number): string | null {
  const beforeLines = content.slice(0, cursor).split('\n');
  const curLine = beforeLines[beforeLines.length - 1] ?? '';
  const curIndent = curLine.length - curLine.trimStart().length;
  for (let i = beforeLines.length - 1; i >= 0; i--) {
    const m = beforeLines[i].match(/^(\s*)class\s+([A-Za-z_][A-Za-z0-9_]*)/);
    if (m && m[1].length < curIndent) return m[2];
  }
  return null;
}

export function classMembersToCompletions(cls: ParsedPythonClass, ownerLabel: string): CompletionItem[] {
  const items: CompletionItem[] = [];
  for (const field of cls.fields) {
    items.push({
      id: `cls_f_${cls.name}_${field.name}`,
      label: field.name,
      insertText: field.name,
      kind: 'property',
      detail: `${cls.name}.${field.name}: ${field.typeHint}`,
      documentation: `Attribute on ${ownerLabel} (${cls.name}).`,
    });
  }
  for (const method of cls.methods) {
    const hasParams = method.params.length > 0;
    items.push({
      id: `cls_m_${cls.name}_${method.name}`,
      label: method.name,
      insertText: `${method.name}()`,
      cursorBack: hasParams ? 1 : 0,
      kind: 'method',
      detail: `(${method.params}) -> ${method.returnType}`,
      documentation: `Method defined on ${cls.name}.`,
    });
  }
  return items;
}

export function extractBufferSymbols(content: string, language: CodeLanguage, sourceTag?: string): CompletionItem[] {
  const cacheKey = `${language}:${sourceTag ?? 'cur'}:${content.length}:${content.slice(0, 48)}`;
  const cached = BUFFER_SYMBOL_CACHE.get(cacheKey);
  if (cached && cached.content === content) return cached.result;
  const seen = new Set<string>();
  const items: CompletionItem[] = [];
  const prefix = sourceTag ? `${sourceTag} · ` : '';

  const add = (
    name: string,
    kind: CompletionItem['kind'],
    detail: string,
    insertText?: string,
    cursorBack?: number,
    documentation?: string
  ) => {
    if (!name || name.length < 2 || seen.has(name)) return;
    seen.add(name);
    items.push({
      id: `sym_${sourceTag ?? 'buf'}_${kind}_${name}`,
      label: name,
      insertText: insertText ?? name,
      cursorBack,
      kind,
      detail: `${prefix}${detail}`,
      documentation,
    });
  };

  const lines = content.split('\n');
  for (const line of lines) {
    if (language === 'python') {
      const fn = line.match(/^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)(?:\s*->\s*([^:]+))?/);
      if (fn && !fn[1].startsWith('__')) {
        const cleanParams = fn[2].replace(/\bself\s*,?\s*/, '').trim();
        const ret = fn[3]?.trim() ?? 'Any';
        add(
          fn[1],
          'function',
          `def ${fn[1]}(${cleanParams.slice(0, 30)}) -> ${ret}`,
          `${fn[1]}()`,
          cleanParams ? 1 : 0,
          sourceTag ? `Workspace Python function from ${sourceTag}.` : 'Function defined in current buffer.'
        );
      }
      // Extract function parameters as local variables inside the active buffer
      if (!sourceTag && fn && fn[2].trim()) {
        fn[2].split(',').forEach((rawParam) => {
          const p = rawParam.trim().replace(/^\*+/, '');
          const pm = p.match(/^([A-Za-z_][A-Za-z0-9_]*)(?:\s*:\s*([^=]+))?/);
          if (pm && pm[1] !== 'self' && pm[1] !== 'cls') {
            add(pm[1], 'variable', pm[2] ? `param: ${pm[2].trim()}` : 'Parameter');
          }
        });
      }
      const cls = line.match(/^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (cls) {
        add(
          cls[1],
          'class',
          `class ${cls[1]}`,
          `${cls[1]}()`,
          1,
          sourceTag ? `Workspace Python class from ${sourceTag}.` : 'Class defined in current buffer.'
        );
        continue;
      }
      if (!sourceTag) {
        // Variable assignments including tuple unpacking (`a, b = ...`), type annotations (`x: int = ...`),
        // augmented assignment (`total += ...`), and `self.attr = ...`
        const assign = line.match(/^\s*([A-Za-z_][A-Za-z0-9_,\s]*)\s*(?::\s*([^=]+))?(?:[+\-*/%]?=)(?!=)\s*/);
        if (assign && !/^\s*(?:if|elif|while|for|return|assert|raise|def|class|with|except)\b/.test(line)) {
          const targets = assign[1].split(',');
          for (const t of targets) {
            const name = t.trim();
            if (name && name !== 'self' && name !== 'cls' && !name.startsWith('__') && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
              add(name, 'variable', assign[2] ? `var: ${assign[2].trim()}` : 'Variable');
            }
          }
        }
        // `self.attribute = ...`
        const selfAttr = line.match(/^\s*self\.([A-Za-z_][A-Za-z0-9_]*)\s*(?::\s*([^=]+))?=\s*/);
        if (selfAttr) {
          add(`self.${selfAttr[1]}`, 'property', selfAttr[2] ? `attr: ${selfAttr[2].trim()}` : 'Instance attribute');
        }
        // `for x in ...:` / `for k, v in ...:` / comprehensions
        const forVar = line.match(/\bfor\s+([A-Za-z_][A-Za-z0-9_,\s]*)\s+in\b/);
        if (forVar) {
          forVar[1].split(',').forEach((t) => {
            const name = t.trim();
            if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && name !== '_') {
              add(name, 'variable', 'Loop variable');
            }
          });
        }
        // `with ... as alias:` and `except Err as err:`
        const asAlias = line.match(/\bas\s+([A-Za-z_][A-Za-z0-9_]*)\s*:/);
        if (asAlias) {
          add(asAlias[1], 'variable', 'Bound alias');
        }
        // `import module` / `import tkinter as tk`
        const bareImp = line.match(/^\s*import\s+(.+)/);
        if (bareImp) {
          bareImp[1].split(',').forEach((s) => {
            const parts = s.trim().split(/\s+as\s+/);
            const alias = (parts[1] ?? parts[0]?.split('.')[0])?.trim();
            if (alias && /^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) {
              add(alias, 'module', `Imported module (${parts[0].trim()})`);
            }
          });
        }
        // `from pkg import Name as Alias`
        const imp = line.match(/^\s*from\s+(\S+)\s+import\s+(.+)/);
        if (imp) {
          imp[2].split(',').forEach((s) => {
            const clean = s.trim().split(/\s+as\s+/).pop()?.trim();
            if (clean && /^[A-Za-z_][A-Za-z0-9_]*$/.test(clean)) {
              add(clean, 'module', `Imported from ${imp[1]}`);
            }
          });
        }
      }
    } else if (language === 'typescript' || language === 'javascript') {
      const fn = line.match(/(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/);
      if (fn) {
        add(
          fn[1],
          'function',
          `function ${fn[1]}(${fn[2].slice(0, 28)})`,
          `${fn[1]}()`,
          fn[2].trim() ? 1 : 0,
          sourceTag ? `Exported function from ${sourceTag}.` : 'Function in current module.'
        );
      }
      const v = line.match(/(?:export\s+)?(?:const|let|var)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (v && (!sourceTag || line.includes('export '))) {
        add(v[1], 'variable', sourceTag ? 'Exported binding' : 'Local binding');
      }
      const iface = line.match(/(?:export\s+)?(?:interface|type)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (iface) {
        add(iface[1], 'type', `type ${iface[1]}`, iface[1], 0, sourceTag ? `Type from ${sourceTag}.` : 'Type definition.');
      }
    }
  }
  if (BUFFER_SYMBOL_CACHE.size > 400) BUFFER_SYMBOL_CACHE.clear();
  BUFFER_SYMBOL_CACHE.set(cacheKey, { content, result: items });
  return items;
}

/**
 * Extracts SQL tables, columns, and query aliases from current file + all workspace .sql files.
 */
export function extractSqlSchemaAndAliases(content: string, files: FileWithPath[]): {
  tables: Record<string, string[]>;
  aliases: Record<string, string>;
} {
  const tables: Record<string, string[]> = {
    users: ['id', 'username', 'role', 'region', 'active'],
    projects: ['id', 'name', 'owner_id', 'language', 'stars'],
    deployments: ['id', 'project_id', 'env', 'latency_ms', 'status'],
  };

  const scanSources = [content, ...files.filter((f) => f.language === 'sql').map((f) => f.content)];
  for (const src of scanSources) {
    const createRe = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\(([^;]+?)\)/gi;
    let m: RegExpExecArray | null;
    while ((m = createRe.exec(src)) !== null) {
      const tableName = m[1].toLowerCase();
      const body = m[2];
      const cols = body
        .split(',')
        .map((line) => line.trim().split(/\s+/)[0]?.replace(/[`"[\]]/g, ''))
        .filter((col): col is string => Boolean(col) && !/^(PRIMARY|FOREIGN|UNIQUE|CHECK|CONSTRAINT|INDEX|KEY)$/i.test(col));
      if (cols.length > 0) tables[tableName] = Array.from(new Set(cols));
    }
  }

  const aliases: Record<string, string> = {
    u: 'users',
    p: 'projects',
    d: 'deployments',
  };
  const aliasRe = /\b(?:FROM|JOIN)\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+(?:AS\s+)?([A-Za-z_][A-Za-z0-9_]*))?/gi;
  let am: RegExpExecArray | null;
  while ((am = aliasRe.exec(content)) !== null) {
    const tbl = am[1].toLowerCase();
    const alias = am[2]?.toLowerCase();
    if (alias && !/^(on|where|inner|left|right|outer|cross|group|order|limit|set|values|join|union)$/i.test(alias)) {
      aliases[alias] = tbl;
    }
  }

  return { tables, aliases };
}
