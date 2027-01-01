/**
 * @file src/features/editor/utils/jsonIntelligence.ts
 * @description Context-aware JSON / JSONC IntelliSense and hover documentation for
 * `package.json`, `tsconfig.json` / `jsconfig.json`, `tauri.conf.json`, and `settings.json`.
 * Keeps `completionEngine.ts` lean while giving instant schema completions and hover docs
 * without requiring an external JSON language server.
 */
import type { CompletionItem } from '../../../types';
import { getSettingSchemaByKey, SETTINGS_SCHEMA_DOCS } from '../../../utils/vscodeImport';

export interface JsonFieldSchema {
  key: string;
  type: string;
  defaultValue: string;
  description: string;
  enumValues?: string[];
  /** Cursor characters to step back after inserting `defaultValue` (e.g. inside `""` or `{}`). */
  cursorBack?: number;
}

export interface JsonHoverDoc {
  key: string;
  schemaName: string;
  type: string;
  description: string;
  enumValues?: string[];
  defaultValue?: string;
}

const PACKAGE_JSON_ROOT_FIELDS: JsonFieldSchema[] = [
  { key: 'name', type: 'string', defaultValue: '""', cursorBack: 1, description: 'Package identifier (lowercase, URL-safe, optionally scoped like @org/pkg).' },
  { key: 'version', type: 'string', defaultValue: '"0.1.0"', cursorBack: 1, description: 'SemVer version string (major.minor.patch).' },
  { key: 'description', type: 'string', defaultValue: '""', cursorBack: 1, description: 'Concise summary shown in registries and search results.' },
  { key: 'private', type: 'boolean', defaultValue: 'true', enumValues: ['true', 'false'], description: 'Prevents accidental publishing to npm when set to true.' },
  { key: 'type', type: '"module" | "commonjs"', defaultValue: '"module"', enumValues: ['module', 'commonjs'], description: 'Defines whether .js files in this package are treated as ES modules or CommonJS.' },
  { key: 'scripts', type: 'Record<string, string>', defaultValue: '{\n    "dev": ""\n  }', cursorBack: 5, description: 'CLI lifecycle scripts runnable via `npm run <name>`.' },
  { key: 'dependencies', type: 'Record<string, string>', defaultValue: '{\n    \n  }', cursorBack: 4, description: 'Runtime packages required by the application in production.' },
  { key: 'devDependencies', type: 'Record<string, string>', defaultValue: '{\n    \n  }', cursorBack: 4, description: 'Build, test, lint, and type-checking packages used only during development.' },
  { key: 'peerDependencies', type: 'Record<string, string>', defaultValue: '{\n    \n  }', cursorBack: 4, description: 'Host-provided packages this library is compatible with.' },
  { key: 'optionalDependencies', type: 'Record<string, string>', defaultValue: '{\n    \n  }', cursorBack: 4, description: 'Optional packages that will not fail install if unavailable.' },
  { key: 'main', type: 'string', defaultValue: '"./dist/index.js"', cursorBack: 1, description: 'Primary CommonJS entry point module path.' },
  { key: 'module', type: 'string', defaultValue: '"./dist/index.mjs"', cursorBack: 1, description: 'Primary ES module entry point used by bundlers.' },
  { key: 'types', type: 'string', defaultValue: '"./dist/index.d.ts"', cursorBack: 1, description: 'Path to the bundled TypeScript declaration entry file.' },
  { key: 'exports', type: 'object | string', defaultValue: '{\n    ".": "./dist/index.js"\n  }', cursorBack: 4, description: 'Modern Node.js package subpath exports map.' },
  { key: 'bin', type: 'string | Record<string, string>', defaultValue: '{\n    \n  }', cursorBack: 4, description: 'Executable CLI scripts installed into node_modules/.bin.' },
  { key: 'files', type: 'string[]', defaultValue: '["dist"]', cursorBack: 2, description: 'Whitelist of files/directories included when packing or publishing.' },
  { key: 'workspaces', type: 'string[]', defaultValue: '["packages/*"]', cursorBack: 2, description: 'Monorepo workspace glob patterns managed together.' },
  { key: 'engines', type: 'Record<string, string>', defaultValue: '{\n    "node": ">=20.0.0"\n  }', cursorBack: 4, description: 'Supported Node.js / package manager runtime version ranges.' },
  { key: 'packageManager', type: 'string', defaultValue: '"pnpm@9.0.0"', cursorBack: 1, description: 'Pins the exact package manager and version for Corepack.' },
  { key: 'license', type: 'string', defaultValue: '"MIT"', enumValues: ['MIT', 'Apache-2.0', 'ISC', 'BSD-3-Clause', 'GPL-3.0-only', 'UNLICENSED'], description: 'SPDX license identifier for this package.' },
  { key: 'author', type: 'string | object', defaultValue: '""', cursorBack: 1, description: 'Package author name, email, and URL.' },
  { key: 'repository', type: 'string | object', defaultValue: '{\n    "type": "git",\n    "url": ""\n  }', cursorBack: 5, description: 'Source control repository location.' },
  { key: 'homepage', type: 'string', defaultValue: '"https://"', cursorBack: 1, description: 'Project documentation or homepage URL.' },
  { key: 'keywords', type: 'string[]', defaultValue: '[""]', cursorBack: 2, description: 'Discovery keywords for package registries.' },
  { key: 'overrides', type: 'Record<string, unknown>', defaultValue: '{\n    \n  }', cursorBack: 4, description: 'Overrides nested transitive dependency versions.' },
];

const PACKAGE_JSON_SCRIPTS_FIELDS: JsonFieldSchema[] = [
  { key: 'dev', type: 'string', defaultValue: '"vite"', description: 'Starts the local development server.' },
  { key: 'build', type: 'string', defaultValue: '"vite build"', description: 'Compiles and bundles the production output.' },
  { key: 'preview', type: 'string', defaultValue: '"vite preview"', description: 'Serves the built production bundle locally.' },
  { key: 'lint', type: 'string', defaultValue: '"tsc --noEmit"', description: 'Runs static type checks and linter rules.' },
  { key: 'test', type: 'string', defaultValue: '"node --import tsx --test tests/*.test.ts"', description: 'Executes the automated test suite.' },
  { key: 'typecheck', type: 'string', defaultValue: '"tsc --noEmit"', description: 'Verifies TypeScript types without emitting files.' },
  { key: 'format', type: 'string', defaultValue: '"prettier --write ."', description: 'Formats source files according to project rules.' },
  { key: 'start', type: 'string', defaultValue: '"node server.ts"', description: 'Starts the production application server.' },
];

const TSCONFIG_ROOT_FIELDS: JsonFieldSchema[] = [
  { key: 'compilerOptions', type: 'object', defaultValue: '{\n    "strict": true\n  }', cursorBack: 4, description: 'TypeScript compiler flags controlling target, modules, JSX, and strictness.' },
  { key: 'include', type: 'string[]', defaultValue: '["src"]', cursorBack: 2, description: 'Glob patterns of files/directories included in compilation.' },
  { key: 'exclude', type: 'string[]', defaultValue: '["node_modules", "dist"]', cursorBack: 2, description: 'Files/directories excluded from `include` patterns.' },
  { key: 'extends', type: 'string', defaultValue: '"./tsconfig.base.json"', cursorBack: 1, description: 'Base tsconfig file path whose options this config inherits.' },
  { key: 'files', type: 'string[]', defaultValue: '[]', cursorBack: 1, description: 'Explicit allowlist of source files to compile.' },
  { key: 'references', type: 'Array<{ path: string }>', defaultValue: '[]', cursorBack: 1, description: 'Project References for composite TypeScript builds.' },
];

export const TSCONFIG_COMPILER_OPTIONS: JsonFieldSchema[] = [
  { key: 'target', type: 'string', defaultValue: '"ES2022"', enumValues: ['ES2020', 'ES2021', 'ES2022', 'ES2023', 'ES2024', 'ESNext'], description: 'ECMAScript target version for emitted JavaScript.' },
  { key: 'module', type: 'string', defaultValue: '"ESNext"', enumValues: ['ESNext', 'ES2022', 'NodeNext', 'Node16', 'CommonJS', 'Preserve'], description: 'Module code generation format.' },
  { key: 'moduleResolution', type: 'string', defaultValue: '"bundler"', enumValues: ['bundler', 'nodenext', 'node16', 'node', 'classic'], description: 'Strategy TypeScript uses to resolve module specifiers.' },
  { key: 'jsx', type: 'string', defaultValue: '"react-jsx"', enumValues: ['react-jsx', 'react-jsxdev', 'preserve', 'react', 'react-native'], description: 'Controls how JSX constructs are emitted in JS files.' },
  { key: 'strict', type: 'boolean', defaultValue: 'true', enumValues: ['true', 'false'], description: 'Enables the full family of strict type-checking checks.' },
  { key: 'noEmit', type: 'boolean', defaultValue: 'true', enumValues: ['true', 'false'], description: 'Disables emitting JS/d.ts output files (type-check only).' },
  { key: 'skipLibCheck', type: 'boolean', defaultValue: 'true', enumValues: ['true', 'false'], description: 'Skips type checking of all `.d.ts` declaration files for faster builds.' },
  { key: 'esModuleInterop', type: 'boolean', defaultValue: 'true', enumValues: ['true', 'false'], description: 'Emits helpers to ease importing CommonJS modules.' },
  { key: 'isolatedModules', type: 'boolean', defaultValue: 'true', enumValues: ['true', 'false'], description: 'Ensures every file can be safely transpiled in isolation (required by Vite/esbuild).' },
  { key: 'resolveJsonModule', type: 'boolean', defaultValue: 'true', enumValues: ['true', 'false'], description: 'Allows importing `.json` files with inferred static types.' },
  { key: 'verbatimModuleSyntax', type: 'boolean', defaultValue: 'false', enumValues: ['true', 'false'], description: 'Requires explicit `import type` for type-only imports.' },
  { key: 'allowImportingTsExtensions', type: 'boolean', defaultValue: 'true', enumValues: ['true', 'false'], description: 'Permits imports with explicit `.ts` / `.tsx` extensions.' },
  { key: 'allowJs', type: 'boolean', defaultValue: 'false', enumValues: ['true', 'false'], description: 'Allows JavaScript files to be compiled alongside TypeScript.' },
  { key: 'declaration', type: 'boolean', defaultValue: 'true', enumValues: ['true', 'false'], description: 'Generates `.d.ts` type definition files for every TS module.' },
  { key: 'sourceMap', type: 'boolean', defaultValue: 'true', enumValues: ['true', 'false'], description: 'Emits `.js.map` source maps for debugging.' },
  { key: 'noUnusedLocals', type: 'boolean', defaultValue: 'true', enumValues: ['true', 'false'], description: 'Reports errors on unused local variables.' },
  { key: 'noUnusedParameters', type: 'boolean', defaultValue: 'true', enumValues: ['true', 'false'], description: 'Reports errors on unused function parameters.' },
  { key: 'noFallthroughCasesInSwitch', type: 'boolean', defaultValue: 'true', enumValues: ['true', 'false'], description: 'Reports errors for fallthrough switch cases.' },
  { key: 'lib', type: 'string[]', defaultValue: '["ES2022", "DOM", "DOM.Iterable"]', cursorBack: 2, description: 'Built-in ambient type libraries included in compilation.' },
  { key: 'types', type: 'string[]', defaultValue: '["node"]', cursorBack: 2, description: 'Explicit list of `@types/*` packages included in global scope.' },
  { key: 'baseUrl', type: 'string', defaultValue: '"."', cursorBack: 1, description: 'Base directory for resolving non-relative module names.' },
  { key: 'paths', type: 'Record<string, string[]>', defaultValue: '{\n      "@/*": ["./src/*"]\n    }', cursorBack: 6, description: 'Path alias mappings relative to `baseUrl`.' },
  { key: 'rootDir', type: 'string', defaultValue: '"src"', cursorBack: 1, description: 'Root directory of TypeScript input files.' },
  { key: 'outDir', type: 'string', defaultValue: '"dist"', cursorBack: 1, description: 'Output directory for emitted files.' },
];

type JsonKind = 'package' | 'tsconfig' | 'settings' | 'generic';

function detectJsonFileKind(filePath?: string): JsonKind {
  const base = (filePath ?? '').replace(/\\/g, '/').toLowerCase().split('/').pop() ?? '';
  if (base === 'package.json') return 'package';
  if (base === 'tsconfig.json' || base === 'jsconfig.json' || (base.startsWith('tsconfig.') && base.endsWith('.json'))) {
    return 'tsconfig';
  }
  if (base === 'settings.json') return 'settings';
  return 'generic';
}

/**
 * Lightweight stack walker that finds the enclosing JSON object key path at `cursor`
 * (e.g. `[]` for root, `['compilerOptions']` inside compilerOptions, `['scripts']` inside scripts).
 */
export function getJsonParentKeyPath(content: string, cursor: number): string[] {
  const stack: Array<{ kind: 'object' | 'array'; key: string | null }> = [];
  let inStr: string | null = null;
  let lastString: string | null = null;
  let sawColon = false;
  let strBuf = '';

  const limit = Math.min(cursor, content.length);
  for (let i = 0; i < limit; i++) {
    const ch = content[i];
    if (inStr) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === inStr) {
        lastString = strBuf;
        strBuf = '';
        inStr = null;
      } else {
        strBuf += ch;
      }
      continue;
    }

    if (ch === '/' && content[i + 1] === '/') {
      while (i < limit && content[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && content[i + 1] === '*') {
      i += 2;
      while (i < limit && !(content[i] === '*' && content[i + 1] === '/')) i++;
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      inStr = ch;
      strBuf = '';
      continue;
    }
    if (ch === ':') {
      sawColon = true;
      continue;
    }
    if (ch === '{') {
      stack.push({ kind: 'object', key: sawColon ? lastString : null });
      lastString = null;
      sawColon = false;
      continue;
    }
    if (ch === '[') {
      stack.push({ kind: 'array', key: sawColon ? lastString : null });
      lastString = null;
      sawColon = false;
      continue;
    }
    if (ch === '}' || ch === ']') {
      stack.pop();
      lastString = null;
      sawColon = false;
      continue;
    }
    if (ch === ',') {
      lastString = null;
      sawColon = false;
    }
  }

  return stack.map((entry) => entry.key).filter((k): k is string => Boolean(k));
}

function getSchemaPoolForContext(kind: JsonKind, parentPath: string[]): {
  schemaName: string;
  fields: JsonFieldSchema[];
} {
  const topParent = parentPath[parentPath.length - 1] ?? null;

  if (kind === 'package') {
    if (topParent === 'scripts') {
      return { schemaName: 'package.json · scripts', fields: PACKAGE_JSON_SCRIPTS_FIELDS };
    }
    if (parentPath.length === 0) {
      return { schemaName: 'package.json', fields: PACKAGE_JSON_ROOT_FIELDS };
    }
    return { schemaName: 'package.json', fields: [] };
  }

  if (kind === 'tsconfig') {
    if (topParent === 'compilerOptions') {
      return { schemaName: 'tsconfig.json · compilerOptions', fields: TSCONFIG_COMPILER_OPTIONS };
    }
    if (parentPath.length === 0) {
      return { schemaName: 'tsconfig.json', fields: TSCONFIG_ROOT_FIELDS };
    }
    return { schemaName: 'tsconfig.json', fields: [] };
  }

  // settings.json or generic JSON falls back to MindForge/VS Code settings schema
  const settingFields: JsonFieldSchema[] = SETTINGS_SCHEMA_DOCS.map((doc) => ({
    key: doc.key,
    type: doc.type,
    defaultValue: doc.defaultValue,
    description: `${doc.description} (Lua: ${doc.luaKey})`,
    enumValues: doc.enumValues,
  }));
  return { schemaName: kind === 'settings' ? 'settings.json' : 'JSON', fields: settingFields };
}

function rankJsonItem(query: string, label: string): number | null {
  if (!query) return 100;
  const q = query.toLowerCase();
  const l = label.toLowerCase();
  if (l === q) return 1500;
  if (l.startsWith(q)) return 1200 - Math.min(180, l.length - q.length);
  const idx = l.indexOf(q);
  if (idx !== -1) return 600 - idx * 4;
  return null;
}

/**
 * Provides schema-aware JSON / JSONC completions for keys, booleans, and enum values across
 * `package.json`, `tsconfig.json`, and `settings.json`.
 */
export function getJsonCompletions(
  content: string,
  lineBefore: string,
  cursor: number,
  filePath: string | undefined,
  forceManual: boolean
): { triggerStart: number; query: string; items: CompletionItem[]; isMemberAccess: boolean } | null {
  const kind = detectJsonFileKind(filePath);
  const parentPath = getJsonParentKeyPath(content, cursor);
  const { schemaName, fields } = getSchemaPoolForContext(kind, parentPath);

  const findField = (key: string): JsonFieldSchema | undefined => {
    const direct = fields.find((f) => f.key === key);
    if (direct) return direct;
    const setting = getSettingSchemaByKey(key);
    if (setting) {
      return {
        key: setting.key,
        type: setting.type,
        defaultValue: setting.defaultValue,
        description: setting.description,
        enumValues: setting.enumValues,
      };
    }
    return undefined;
  };

  // 1. Quoted string value completion: `"target": "ES|`
  const valQuoteMatch = lineBefore.match(/"([A-Za-z0-9_.-]+)"\s*:\s*"([^"]*)$/);
  if (valQuoteMatch) {
    const key = valQuoteMatch[1];
    const prefix = valQuoteMatch[2];
    const field = findField(key);
    if (field?.enumValues && field.enumValues.length > 0) {
      const triggerStart = cursor - prefix.length;
      const items = field.enumValues
        .map<CompletionItem>((val) => ({
          id: `json_val_${key}_${val}`,
          label: val,
          insertText: val,
          kind: 'property',
          detail: `${schemaName} · ${key}`,
          documentation: field.description,
        }))
        .map((item) => ({ item, score: rankJsonItem(prefix, item.label) }))
        .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
        .sort((a, b) => b.score - a.score)
        .slice(0, 14)
        .map((x) => x.item);
      if (items.length > 0) {
        return { triggerStart, query: prefix, items, isMemberAccess: true };
      }
    }
    return null;
  }

  // 2. Unquoted value completion: `"strict": tr|` or `"target": |` (Ctrl+Space)
  const valBareMatch = lineBefore.match(/"([A-Za-z0-9_.-]+)"\s*:\s*([A-Za-z0-9_-]*)$/);
  if (valBareMatch) {
    const key = valBareMatch[1];
    const prefix = valBareMatch[2];
    const field = findField(key);
    if (field && (prefix.length >= 1 || forceManual)) {
      const triggerStart = cursor - prefix.length;
      let pool: CompletionItem[] = [];
      if (field.type === 'boolean') {
        pool = [
          { id: `json_bool_t_${key}`, label: 'true', insertText: 'true', kind: 'keyword', detail: 'boolean', documentation: field.description },
          { id: `json_bool_f_${key}`, label: 'false', insertText: 'false', kind: 'keyword', detail: 'boolean', documentation: field.description },
        ];
      } else if (field.enumValues) {
        pool = field.enumValues.map((val) => ({
          id: `json_eval_${key}_${val}`,
          label: `"${val}"`,
          insertText: `"${val}"`,
          kind: 'property',
          detail: `${schemaName} · ${key}`,
          documentation: field.description,
        }));
      }
      const items = pool
        .map((item) => ({ item, score: rankJsonItem(prefix, item.label.replace(/^"|"$/g, '')) }))
        .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
        .sort((a, b) => b.score - a.score)
        .slice(0, 14)
        .map((x) => x.item);
      if (items.length > 0) {
        return { triggerStart, query: prefix, items, isMemberAccess: true };
      }
    } else if (prefix.length >= 1) {
      // Generic JSON literal completions (`true`, `false`, `null`)
      const triggerStart = cursor - prefix.length;
      const literals: CompletionItem[] = [
        { id: 'json_lit_true', label: 'true', insertText: 'true', kind: 'keyword', detail: 'JSON boolean' },
        { id: 'json_lit_false', label: 'false', insertText: 'false', kind: 'keyword', detail: 'JSON boolean' },
        { id: 'json_lit_null', label: 'null', insertText: 'null', kind: 'keyword', detail: 'JSON null' },
      ];
      const items = literals
        .map((item) => ({ item, score: rankJsonItem(prefix, item.label) }))
        .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
        .sort((a, b) => b.score - a.score)
        .map((x) => x.item);
      if (items.length > 0) {
        return { triggerStart, query: prefix, items, isMemberAccess: true };
      }
    }
    return null;
  }

  // 3. Property key completion inside leading quotes: `  "dep|`
  const keyMatch = lineBefore.match(/^\s*"([A-Za-z0-9_.-]*)$/);
  if (keyMatch && fields.length > 0 && (keyMatch[1].length >= 1 || forceManual)) {
    const prefix = keyMatch[1];
    const triggerStart = cursor - prefix.length;
    const afterCursor = content.slice(cursor, cursor + 2);
    const hasClosingQuote = afterCursor.startsWith('"');
    const items = fields
      .map<CompletionItem>((f) => ({
        id: `json_key_${schemaName}_${f.key}`,
        label: f.key,
        insertText: hasClosingQuote ? f.key : `${f.key}": ${f.defaultValue}`,
        cursorBack: hasClosingQuote ? 0 : (f.cursorBack ?? 0),
        kind: 'property',
        detail: `${f.type} · ${schemaName}`,
        documentation: f.description,
      }))
      .map((item) => ({ item, score: rankJsonItem(prefix, item.label) }))
      .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 16)
      .map((x) => x.item);
    if (items.length > 0) {
      return { triggerStart, query: prefix, items, isMemberAccess: true };
    }
  }

  return null;
}

/**
 * Resolves hover documentation when hovering over a JSON property key in
 * `package.json`, `tsconfig.json`, `jsconfig.json`, or `settings.json`.
 */
export function getJsonHoverInfo(
  content: string,
  offset: number,
  filePath?: string
): JsonHoverDoc | null {
  if (!content || offset < 0 || offset > content.length) return null;

  // Locate the enclosing double-quoted string literal on the hovered line
  const lineStart = content.lastIndexOf('\n', Math.max(0, offset - 1)) + 1;
  const lineEndIdx = content.indexOf('\n', offset);
  const lineEnd = lineEndIdx === -1 ? content.length : lineEndIdx;
  const line = content.slice(lineStart, lineEnd);
  const relCol = offset - lineStart;

  const keyRe = /"([^"\n]+)"\s*:/g;
  let m: RegExpExecArray | null;
  let hoveredKey: string | null = null;
  while ((m = keyRe.exec(line)) !== null) {
    const start = m.index;
    const end = m.index + m[1].length + 2;
    if (relCol >= start && relCol <= end) {
      hoveredKey = m[1];
      break;
    }
  }
  if (!hoveredKey) return null;

  const kind = detectJsonFileKind(filePath);
  const parentPath = getJsonParentKeyPath(content, lineStart + relCol);
  const { schemaName, fields } = getSchemaPoolForContext(kind, parentPath);

  const match = fields.find((f) => f.key === hoveredKey);
  if (match) {
    return {
      key: match.key,
      schemaName,
      type: match.type,
      description: match.description,
      enumValues: match.enumValues,
      defaultValue: match.defaultValue.replace(/\n\s*/g, ' '),
    };
  }

  // Fallback: check MindForge/VS Code settings schema even in generic JSON
  const setting = getSettingSchemaByKey(hoveredKey);
  if (setting) {
    return {
      key: setting.key,
      schemaName: 'MindForge Settings',
      type: setting.type,
      description: `${setting.description} (Lua: ${setting.luaKey})`,
      enumValues: setting.enumValues,
      defaultValue: setting.defaultValue,
    };
  }

  return null;
}
