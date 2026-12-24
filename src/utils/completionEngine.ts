import { CodeLanguage, CompletionItem, FileWithPath, SqlDialect } from '../types';
import { fuzzyScore } from './wikilinks';
import { getSqlCompletions } from './sqlEngine';

const PYTHON_KEYWORDS: CompletionItem[] = [
  { id: 'py_def', label: 'def', insertText: 'def name(self) -> None:\n    ', kind: 'snippet', detail: 'Function definition', documentation: 'Define a Python function with return type annotation.' },
  { id: 'py_async_def', label: 'async def', insertText: 'async def name() -> None:\n    ', kind: 'snippet', detail: 'Async coroutine', documentation: 'Define an asynchronous Python coroutine function.' },
  { id: 'py_class', label: 'class', insertText: 'class Name:\n    def __init__(self) -> None:\n        pass', kind: 'snippet', detail: 'Class definition', documentation: 'Create a Python class with typed __init__.' },
  { id: 'py_if', label: 'if', insertText: 'if condition:\n    ', kind: 'keyword', detail: 'Conditional branch' },
  { id: 'py_elif', label: 'elif', insertText: 'elif condition:\n    ', kind: 'keyword', detail: 'Else-if branch' },
  { id: 'py_else', label: 'else', insertText: 'else:\n    ', kind: 'keyword', detail: 'Fallback branch' },
  { id: 'py_for', label: 'for', insertText: 'for item in items:\n    ', kind: 'keyword', detail: 'For loop' },
  { id: 'py_while', label: 'while', insertText: 'while condition:\n    ', kind: 'keyword', detail: 'While loop' },
  { id: 'py_with', label: 'with', insertText: 'with open("file.txt", "r", encoding="utf-8") as f:\n    ', kind: 'snippet', detail: 'Context manager' },
  { id: 'py_try', label: 'try', insertText: 'try:\n    pass\nexcept Exception as exc:\n    print(exc)', kind: 'snippet', detail: 'Try / except block' },
  { id: 'py_match', label: 'match', insertText: 'match value:\n    case _:\n        pass', kind: 'snippet', detail: 'Structural pattern match (3.10+)' },
  { id: 'py_return', label: 'return', insertText: 'return ', kind: 'keyword', detail: 'Return value' },
  { id: 'py_yield', label: 'yield', insertText: 'yield ', kind: 'keyword', detail: 'Generator yield' },
  { id: 'py_import', label: 'import', insertText: 'import ', kind: 'keyword', detail: 'Import module' },
  { id: 'py_from', label: 'from', insertText: 'from typing import ', kind: 'keyword', detail: 'Import symbol from module' },
  { id: 'py_lambda', label: 'lambda', insertText: 'lambda x: x', kind: 'keyword', detail: 'Anonymous function' },
  { id: 'py_raise', label: 'raise', insertText: 'raise ValueError("")', cursorBack: 2, kind: 'keyword', detail: 'Raise exception' },
  { id: 'py_assert', label: 'assert', insertText: 'assert ', kind: 'keyword', detail: 'Assertion check' },
];

const PYTHON_BUILTINS: CompletionItem[] = [
  { id: 'py_print', label: 'print', insertText: 'print()', cursorBack: 1, kind: 'function', detail: '(*values, sep=" ", end="\\n") -> None', documentation: 'Print objects to the text stream stdout.' },
  { id: 'py_len', label: 'len', insertText: 'len()', cursorBack: 1, kind: 'function', detail: '(obj: Sized) -> int', documentation: 'Return the number of items in a container.' },
  { id: 'py_range', label: 'range', insertText: 'range()', cursorBack: 1, kind: 'function', detail: '(start, stop[, step]) -> range', documentation: 'Return an immutable sequence of numbers.' },
  { id: 'py_enumerate', label: 'enumerate', insertText: 'enumerate()', cursorBack: 1, kind: 'function', detail: '(iterable, start=0) -> Iterator[tuple[int, T]]', documentation: 'Yield (index, item) pairs for an iterable.' },
  { id: 'py_zip', label: 'zip', insertText: 'zip()', cursorBack: 1, kind: 'function', detail: '(*iterables, strict=False)', documentation: 'Iterate over several iterables in parallel.' },
  { id: 'py_sorted', label: 'sorted', insertText: 'sorted()', cursorBack: 1, kind: 'function', detail: '(iterable, *, key=None, reverse=False) -> list', documentation: 'Return a new sorted list from items in iterable.' },
  { id: 'py_isinstance', label: 'isinstance', insertText: 'isinstance()', cursorBack: 1, kind: 'function', detail: '(obj, class_or_tuple) -> bool', documentation: 'Check whether an object is an instance of a class.' },
  { id: 'py_sum', label: 'sum', insertText: 'sum()', cursorBack: 1, kind: 'function', detail: '(iterable, start=0)', documentation: 'Sum items of an iterable from left to right.' },
  { id: 'py_map', label: 'map', insertText: 'map()', cursorBack: 1, kind: 'function', detail: '(func, *iterables) -> Iterator' },
  { id: 'py_filter', label: 'filter', insertText: 'filter()', cursorBack: 1, kind: 'function', detail: '(func, iterable) -> Iterator' },
  { id: 'py_any', label: 'any', insertText: 'any()', cursorBack: 1, kind: 'function', detail: '(iterable) -> bool' },
  { id: 'py_all', label: 'all', insertText: 'all()', cursorBack: 1, kind: 'function', detail: '(iterable) -> bool' },
  { id: 'py_open', label: 'open', insertText: 'open("", "r", encoding="utf-8")', cursorBack: 25, kind: 'function', detail: '(file, mode="r", encoding=None)' },
  { id: 'py_super', label: 'super', insertText: 'super().__init__()', kind: 'function', detail: 'Proxy to parent class' },
  { id: 'py_dict', label: 'dict', insertText: 'dict()', cursorBack: 1, kind: 'type', detail: 'Built-in mapping type' },
  { id: 'py_list', label: 'list', insertText: 'list()', cursorBack: 1, kind: 'type', detail: 'Built-in mutable sequence' },
  { id: 'py_set', label: 'set', insertText: 'set()', cursorBack: 1, kind: 'type', detail: 'Built-in unordered unique set' },
  { id: 'py_tuple', label: 'tuple', insertText: 'tuple()', cursorBack: 1, kind: 'type', detail: 'Built-in immutable sequence' },
  { id: 'py_Optional', label: 'Optional', insertText: 'Optional[]', cursorBack: 1, kind: 'type', detail: 'typing.Optional[T]' },
  { id: 'py_Union', label: 'Union', insertText: 'Union[]', cursorBack: 1, kind: 'type', detail: 'typing.Union[A, B]' },
  { id: 'py_Callable', label: 'Callable', insertText: 'Callable[[], None]', cursorBack: 7, kind: 'type', detail: 'typing.Callable' },
  { id: 'py_Any', label: 'Any', insertText: 'Any', kind: 'type', detail: 'typing.Any' },
  { id: 'py_Path', label: 'Path', insertText: 'Path()', cursorBack: 1, kind: 'class', detail: 'pathlib.Path', documentation: 'Object-oriented filesystem path.' },
  { id: 'py_dataclass', label: '@dataclass', insertText: '@dataclass(slots=True)\nclass Record:\n    id: str\n    value: int = 0', kind: 'snippet', detail: 'dataclasses.dataclass' },
  { id: 'py_ifmain', label: 'ifmain', insertText: 'if __name__ == "__main__":\n    main()', kind: 'snippet', detail: 'Python script entrypoint' },
];

const PYTHON_STDLIB_MODULES: CompletionItem[] = [
  { id: 'mod_os', label: 'os', insertText: 'os', kind: 'module', detail: 'stdlib · OS interfaces' },
  { id: 'mod_sys', label: 'sys', insertText: 'sys', kind: 'module', detail: 'stdlib · System parameters' },
  { id: 'mod_re', label: 're', insertText: 're', kind: 'module', detail: 'stdlib · Regular expressions' },
  { id: 'mod_json', label: 'json', insertText: 'json', kind: 'module', detail: 'stdlib · JSON encoder/decoder' },
  { id: 'mod_math', label: 'math', insertText: 'math', kind: 'module', detail: 'stdlib · Math functions' },
  { id: 'mod_pathlib', label: 'pathlib', insertText: 'pathlib', kind: 'module', detail: 'stdlib · OO filesystem paths' },
  { id: 'mod_asyncio', label: 'asyncio', insertText: 'asyncio', kind: 'module', detail: 'stdlib · Asynchronous I/O' },
  { id: 'mod_dataclasses', label: 'dataclasses', insertText: 'dataclasses', kind: 'module', detail: 'stdlib · Data classes' },
  { id: 'mod_collections', label: 'collections', insertText: 'collections', kind: 'module', detail: 'stdlib · Container datatypes' },
  { id: 'mod_itertools', label: 'itertools', insertText: 'itertools', kind: 'module', detail: 'stdlib · Iterator building blocks' },
  { id: 'mod_functools', label: 'functools', insertText: 'functools', kind: 'module', detail: 'stdlib · Higher-order functions' },
  { id: 'mod_typing', label: 'typing', insertText: 'typing', kind: 'module', detail: 'stdlib · Type hints' },
  { id: 'mod_datetime', label: 'datetime', insertText: 'datetime', kind: 'module', detail: 'stdlib · Date and time types' },
  { id: 'mod_logging', label: 'logging', insertText: 'logging', kind: 'module', detail: 'stdlib · Structured logging' },
];

const PYTHON_PLUGIN_SNIPPETS: CompletionItem[] = [
  {
    id: 'snip_fastapi',
    label: 'fastapi_route',
    insertText: '@app.get("/api/items/{item_id}")\nasync def get_item(item_id: int) -> dict:\n    return {"item_id": item_id}',
    kind: 'snippet',
    detail: 'Python Snippets · FastAPI GET endpoint',
  },
  {
    id: 'snip_pytest',
    label: 'pytest_case',
    insertText: 'def test_feature() -> None:\n    result = compute()\n    assert result is not None',
    kind: 'snippet',
    detail: 'Python Snippets · Pytest unit test',
  },
  {
    id: 'snip_asyncio_main',
    label: 'asyncio_run',
    insertText: 'async def main() -> None:\n    await asyncio.sleep(0.1)\n\nif __name__ == "__main__":\n    asyncio.run(main())',
    kind: 'snippet',
    detail: 'Python Snippets · Asyncio event loop',
  },
  {
    id: 'snip_pydantic',
    label: 'pydantic_model',
    insertText: 'class Payload(BaseModel):\n    name: str\n    tags: list[str] = []',
    kind: 'snippet',
    detail: 'Python Snippets · Pydantic BaseModel',
  },
];

const PYTHON_MEMBER_COMPLETIONS: Record<string, CompletionItem[]> = {
  path: [
    { id: 'm_read_text', label: 'read_text', insertText: 'read_text(encoding="utf-8")', kind: 'method', detail: 'Path.read_text() -> str' },
    { id: 'm_write_text', label: 'write_text', insertText: 'write_text(data, encoding="utf-8")', kind: 'method', detail: 'Path.write_text(data) -> int' },
    { id: 'm_exists', label: 'exists', insertText: 'exists()', kind: 'method', detail: 'Path.exists() -> bool' },
    { id: 'm_rglob', label: 'rglob', insertText: 'rglob("*.py")', kind: 'method', detail: 'Path.rglob(pattern) -> Iterator[Path]' },
    { id: 'm_mkdir', label: 'mkdir', insertText: 'mkdir(parents=True, exist_ok=True)', kind: 'method', detail: 'Path.mkdir()' },
    { id: 'm_stem', label: 'stem', insertText: 'stem', kind: 'property', detail: 'Final path component without suffix' },
  ],
  json: [
    { id: 'm_loads', label: 'loads', insertText: 'loads()', cursorBack: 1, kind: 'function', detail: 'json.loads(s) -> Any' },
    { id: 'm_dumps', label: 'dumps', insertText: 'dumps(, indent=2)', cursorBack: 11, kind: 'function', detail: 'json.dumps(obj, indent=2) -> str' },
    { id: 'm_load', label: 'load', insertText: 'load()', cursorBack: 1, kind: 'function', detail: 'json.load(fp) -> Any' },
    { id: 'm_dump', label: 'dump', insertText: 'dump()', cursorBack: 1, kind: 'function', detail: 'json.dump(obj, fp)' },
  ],
  os: [
    { id: 'm_getenv', label: 'getenv', insertText: 'getenv("")', cursorBack: 2, kind: 'function', detail: 'os.getenv(key, default=None)' },
    { id: 'm_getcwd', label: 'getcwd', insertText: 'getcwd()', kind: 'function', detail: 'os.getcwd() -> str' },
    { id: 'm_listdir', label: 'listdir', insertText: 'listdir(".")', kind: 'function', detail: 'os.listdir(path) -> list[str]' },
    { id: 'm_environ', label: 'environ', insertText: 'environ', kind: 'property', detail: 'Mapping of environment variables' },
  ],
  re: [
    { id: 'm_compile', label: 'compile', insertText: 'compile(r"")', cursorBack: 2, kind: 'function', detail: 're.compile(pattern) -> Pattern' },
    { id: 'm_findall', label: 'findall', insertText: 'findall(r"", text)', cursorBack: 8, kind: 'function', detail: 're.findall(pattern, string)' },
    { id: 'm_sub', label: 'sub', insertText: 'sub(r"", "", text)', cursorBack: 12, kind: 'function', detail: 're.sub(pattern, repl, string)' },
    { id: 'm_match', label: 'match', insertText: 'match(r"", text)', cursorBack: 8, kind: 'function', detail: 're.match(pattern, string)' },
  ],
  default: [
    { id: 'm_append', label: 'append', insertText: 'append()', cursorBack: 1, kind: 'method', detail: 'list.append(x) -> None' },
    { id: 'm_extend', label: 'extend', insertText: 'extend()', cursorBack: 1, kind: 'method', detail: 'list.extend(iterable) -> None' },
    { id: 'm_items', label: 'items', insertText: 'items()', kind: 'method', detail: 'dict.items() -> ItemsView' },
    { id: 'm_keys', label: 'keys', insertText: 'keys()', kind: 'method', detail: 'dict.keys() -> KeysView' },
    { id: 'm_values', label: 'values', insertText: 'values()', kind: 'method', detail: 'dict.values() -> ValuesView' },
    { id: 'm_get', label: 'get', insertText: 'get("", None)', cursorBack: 8, kind: 'method', detail: 'dict.get(key, default)' },
    { id: 'm_split', label: 'split', insertText: 'split()', cursorBack: 1, kind: 'method', detail: 'str.split(sep=None) -> list[str]' },
    { id: 'm_strip', label: 'strip', insertText: 'strip()', kind: 'method', detail: 'str.strip() -> str' },
    { id: 'm_join', label: 'join', insertText: 'join()', cursorBack: 1, kind: 'method', detail: 'str.join(iterable) -> str' },
    { id: 'm_replace', label: 'replace', insertText: 'replace("", "")', cursorBack: 6, kind: 'method', detail: 'str.replace(old, new) -> str' },
    { id: 'm_format', label: 'format', insertText: 'format()', cursorBack: 1, kind: 'method', detail: 'str.format(*args, **kwargs)' },
    { id: 'm_startswith', label: 'startswith', insertText: 'startswith("")', cursorBack: 2, kind: 'method', detail: 'str.startswith(prefix) -> bool' },
  ],
};

const TS_JS_COMPLETIONS: CompletionItem[] = [
  { id: 'ts_const', label: 'const', insertText: 'const ', kind: 'keyword', detail: 'Block-scoped constant' },
  { id: 'ts_export_fn', label: 'export function', insertText: 'export function name() {\n  \n}', cursorBack: 2, kind: 'snippet', detail: 'Exported function' },
  { id: 'ts_interface', label: 'interface', insertText: 'interface Name {\n  id: string;\n}', kind: 'snippet', detail: 'TypeScript interface' },
  { id: 'ts_useState', label: 'useState', insertText: 'const [state, setState] = useState();', cursorBack: 2, kind: 'function', detail: 'React state hook' },
  { id: 'ts_useEffect', label: 'useEffect', insertText: 'useEffect(() => {\n  \n}, []);', cursorBack: 7, kind: 'snippet', detail: 'React effect hook' },
  { id: 'ts_useMemo', label: 'useMemo', insertText: 'useMemo(() => , []);', cursorBack: 6, kind: 'function', detail: 'React memo hook' },
  { id: 'ts_console', label: 'console.log', insertText: 'console.log()', cursorBack: 1, kind: 'function', detail: 'Print to terminal console' },
  { id: 'ts_async', label: 'async', insertText: 'async ', kind: 'keyword', detail: 'Async modifier' },
  { id: 'ts_await', label: 'await', insertText: 'await ', kind: 'keyword', detail: 'Await Promise' },
  { id: 'ts_return', label: 'return', insertText: 'return ', kind: 'keyword', detail: 'Return expression' },
];

const LUA_COMPLETIONS: CompletionItem[] = [
  { id: 'lua_theme', label: 'vim.g.theme', insertText: 'vim.g.theme = "tokyonight"', kind: 'property', detail: 'Set active IDE theme' },
  { id: 'lua_accent', label: 'vim.g.accent', insertText: 'vim.g.accent = "#F43F5E"', kind: 'property', detail: 'Custom accent hex color' },
  { id: 'lua_caret', label: 'vim.g.caret', insertText: 'vim.g.caret = "neon"', kind: 'property', detail: 'Animated caret style' },
  { id: 'lua_sound', label: 'vim.g.sound', insertText: 'vim.g.sound = "thocky"', kind: 'property', detail: 'Mechanical sound profile' },
  { id: 'lua_mode', label: 'vim.g.mode', insertText: 'vim.g.mode = "vim"', kind: 'property', detail: 'vim or hybrid mode' },
  { id: 'lua_number', label: 'vim.opt.number', insertText: 'vim.opt.number = true', kind: 'property', detail: 'Show line numbers' },
  { id: 'lua_rnu', label: 'vim.opt.relativenumber', insertText: 'vim.opt.relativenumber = true', kind: 'property', detail: 'Relative line numbers' },
  { id: 'lua_zoom', label: 'vim.opt.zoom', insertText: 'vim.opt.zoom = 1.1', kind: 'property', detail: 'Editor zoom scale (0.7–2.0)' },
  { id: 'lua_fontsize', label: 'vim.opt.fontsize', insertText: 'vim.opt.fontsize = 14', kind: 'property', detail: 'Base font size in px' },
  { id: 'lua_tabstop', label: 'vim.opt.tabstop', insertText: 'vim.opt.tabstop = 4', kind: 'property', detail: 'Indentation width' },
  { id: 'lua_keymap', label: 'vim.keymap.set', insertText: 'vim.keymap.set("n", "<leader>p", ":plugins", { desc = "Open Marketplace" })', kind: 'function', detail: 'Bind custom Normal-mode shortcut' },
  { id: 'lua_plugin', label: 'mindforge.plugin', insertText: 'mindforge.plugin("code-minimap")', kind: 'function', detail: 'Install & enable Marketplace plugin' },
  { id: 'lua_setup', label: 'mindforge.setup', insertText: 'mindforge.setup({\n  inline_markdown = true,\n  caret_animations = true,\n})', kind: 'function', detail: 'Configure IDE setup table' },
];

const CSS_COMPLETIONS: CompletionItem[] = [
  { id: 'css_apply', label: '@apply', insertText: '@apply flex items-center gap-2;', kind: 'keyword', detail: 'Tailwind utility composition' },
  { id: 'css_layer', label: '@layer', insertText: '@layer components {\n  \n}', cursorBack: 2, kind: 'keyword', detail: 'Tailwind CSS cascade layer' },
  { id: 'css_theme', label: '@theme', insertText: '@theme {\n  --color-accent: #f43f5e;\n}', kind: 'keyword', detail: 'Tailwind v4 theme block' },
  { id: 'css_display', label: 'display: flex', insertText: 'display: flex;', kind: 'property', detail: 'Flex container layout' },
  { id: 'css_grid', label: 'display: grid', insertText: 'display: grid;', kind: 'property', detail: 'Grid container layout' },
  { id: 'css_tabular', label: 'font-variant-numeric', insertText: 'font-variant-numeric: tabular-nums;', kind: 'property', detail: 'Monospace-aligned digits' },
];

function extractBufferSymbols(content: string, language: CodeLanguage): CompletionItem[] {
  const seen = new Set<string>();
  const items: CompletionItem[] = [];
  const add = (name: string, kind: CompletionItem['kind'], detail: string, insertText?: string) => {
    if (!name || name.length < 2 || seen.has(name)) return;
    seen.add(name);
    items.push({
      id: `sym_${kind}_${name}`,
      label: name,
      insertText: insertText ?? name,
      kind,
      detail,
    });
  };

  const lines = content.split('\n');
  for (const line of lines) {
    if (language === 'python') {
      const fn = line.match(/^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/);
      if (fn) {
        add(fn[1], 'function', `def ${fn[1]}(${fn[2].slice(0, 32)})`, `${fn[1]}()`);
        continue;
      }
      const cls = line.match(/^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (cls) {
        add(cls[1], 'class', `class ${cls[1]}`);
        continue;
      }
      const v = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*(?::[^=]+)?=\s*/);
      if (v && v[1] !== 'self' && !v[1].startsWith('__')) {
        add(v[1], 'variable', 'Local variable');
      }
      const imp = line.match(/^\s*from\s+\S+\s+import\s+(.+)/);
      if (imp) {
        imp[1].split(',').forEach((s) => {
          const clean = s.trim().split(/\s+as\s+/).pop()?.trim();
          if (clean && /^[A-Za-z_][A-Za-z0-9_]*$/.test(clean)) add(clean, 'module', 'Imported symbol');
        });
      }
    } else if (language === 'typescript' || language === 'javascript') {
      const fn = line.match(/(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (fn) add(fn[1], 'function', `function ${fn[1]}()`, `${fn[1]}()`);
      const v = line.match(/(?:export\s+)?(?:const|let|var)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (v) add(v[1], 'variable', 'Local binding');
      const iface = line.match(/(?:export\s+)?(?:interface|type)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (iface) add(iface[1], 'type', 'Type definition');
    }
  }
  return items;
}

export interface CodeCompletionResult {
  triggerStart: number;
  query: string;
  items: CompletionItem[];
  isMemberAccess: boolean;
}

export function getCodeCompletions(
  content: string,
  cursor: number,
  language: CodeLanguage,
  files: FileWithPath[],
  activePlugins: Set<string>,
  forceManual = false,
  sqlDialect: SqlDialect = 'postgresql'
): CodeCompletionResult | null {
  const before = content.slice(0, cursor);
  const lastNl = before.lastIndexOf('\n');
  const lineBefore = before.slice(lastNl + 1);

  // Member completion after dot (e.g., Path. or self. or vim.opt.)
  const dotMatch = lineBefore.match(/([A-Za-z_][A-Za-z0-9_.]*)\.([A-Za-z0-9_]*)$/);
  if (dotMatch) {
    const owner = dotMatch[1].toLowerCase();
    const prefix = dotMatch[2];
    const triggerStart = cursor - prefix.length;

    let pool: CompletionItem[] = [];
    if (language === 'lua' && (owner === 'vim' || owner === 'vim.g' || owner === 'vim.opt' || owner === 'mindforge')) {
      pool = LUA_COMPLETIONS.filter((c) => c.label.startsWith(`${owner}.`)).map((c) => ({
        ...c,
        label: c.label.slice(owner.length + 1),
        insertText: c.insertText.slice(owner.length + 1),
      }));
    } else if (language === 'python') {
      const ownerBase = owner.split('.').pop() ?? '';
      if (ownerBase === 'self') {
        // Extract self.<attr> and methods from current Python file
        const selfItems: CompletionItem[] = [];
        const seen = new Set<string>();
        const attrRegex = /\bself\.([A-Za-z_][A-Za-z0-9_]*)/g;
        let m: RegExpExecArray | null;
        while ((m = attrRegex.exec(content)) !== null) {
          if (!seen.has(m[1])) {
            seen.add(m[1]);
            selfItems.push({ id: `self_${m[1]}`, label: m[1], insertText: m[1], kind: 'property', detail: `self.${m[1]}` });
          }
        }
        const defRegex = /^\s+def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(self/gm;
        while ((m = defRegex.exec(content)) !== null) {
          if (!seen.has(m[1]) && !m[1].startsWith('__')) {
            seen.add(m[1]);
            selfItems.push({ id: `selfm_${m[1]}`, label: m[1], insertText: `${m[1]}()`, cursorBack: 1, kind: 'method', detail: `self.${m[1]}()` });
          }
        }
        pool = selfItems.length > 0 ? selfItems : PYTHON_MEMBER_COMPLETIONS.default;
      } else if (ownerBase === 'path' || ownerBase.endsWith('path') || ownerBase === 'p') {
        pool = PYTHON_MEMBER_COMPLETIONS.path;
      } else if (PYTHON_MEMBER_COMPLETIONS[ownerBase]) {
        pool = PYTHON_MEMBER_COMPLETIONS[ownerBase];
      } else {
        pool = PYTHON_MEMBER_COMPLETIONS.default;
      }
    } else if (language === 'typescript' || language === 'javascript') {
      pool = [
        { id: 'js_map', label: 'map', insertText: 'map((item) => item)', kind: 'method', detail: 'Array.prototype.map' },
        { id: 'js_filter', label: 'filter', insertText: 'filter((item) => Boolean(item))', kind: 'method', detail: 'Array.prototype.filter' },
        { id: 'js_find', label: 'find', insertText: 'find((item) => )', cursorBack: 1, kind: 'method', detail: 'Array.prototype.find' },
        { id: 'js_slice', label: 'slice', insertText: 'slice(0)', cursorBack: 1, kind: 'method', detail: 'slice(start, end)' },
        { id: 'js_length', label: 'length', insertText: 'length', kind: 'property', detail: 'number' },
        { id: 'js_log', label: 'log', insertText: 'log()', cursorBack: 1, kind: 'method', detail: 'console.log(...data)' },
      ];
    } else if (language === 'sql') {
      const tableCols: Record<string, string[]> = {
        u: ['id', 'username', 'role', 'region', 'active'],
        users: ['id', 'username', 'role', 'region', 'active'],
        p: ['id', 'name', 'owner_id', 'language', 'stars'],
        projects: ['id', 'name', 'owner_id', 'language', 'stars'],
        d: ['id', 'project_id', 'env', 'latency_ms', 'status'],
        deployments: ['id', 'project_id', 'env', 'latency_ms', 'status'],
      };
      const cols = tableCols[owner] ?? ['id', 'name', 'created_at', 'status'];
      pool = cols.map((col) => ({
        id: `sql_col_${owner}_${col}`,
        label: col,
        insertText: col,
        kind: 'property',
        detail: `${owner}.${col}`,
      }));
    }

    const scored = pool
      .map((item) => ({ item, score: prefix ? fuzzyScore(prefix, item.label) : 100 }))
      .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map((x) => x.item);

    if (scored.length > 0) {
      return { triggerStart, query: prefix, items: scored, isMemberAccess: true };
    }
  }

  // Word token completion
  const wordMatch = lineBefore.match(/([@A-Za-z_][A-Za-z0-9_]*)$/);
  const query = wordMatch ? wordMatch[1] : '';
  if (!forceManual && query.length < 2) return null;

  const triggerStart = cursor - query.length;
  let pool: CompletionItem[] = [];

  if (language === 'python') {
    const pyEnabled =
      activePlugins.has('ms-python.python') ||
      activePlugins.has('ms-python.vscode-pylance') ||
      forceManual;
    if (!pyEnabled) return null;
    const bufferSyms = extractBufferSymbols(content, 'python');
    // Also grab Python module names from workspace .py files
    const pyFiles = files
      .filter((f) => f.language === 'python')
      .map((f) => {
        const stem = f.name.replace(/\.py$/i, '');
        return {
          id: `pyfile_${f.id}`,
          label: stem,
          insertText: stem,
          kind: 'module' as const,
          detail: `Workspace module · ${f.path}`,
        };
      });
    pool = [
      ...bufferSyms,
      ...PYTHON_KEYWORDS,
      ...PYTHON_BUILTINS,
      ...PYTHON_STDLIB_MODULES,
      ...pyFiles,
      ...(activePlugins.has('ms-python.python-snippets') ? PYTHON_PLUGIN_SNIPPETS : []),
    ];
  } else if (language === 'typescript' || language === 'javascript') {
    pool = [...extractBufferSymbols(content, language), ...TS_JS_COMPLETIONS];
  } else if (language === 'lua') {
    pool = LUA_COMPLETIONS;
  } else if (language === 'css') {
    pool = CSS_COMPLETIONS;
  } else if (language === 'sql') {
    pool = getSqlCompletions(sqlDialect);
  } else {
    return null;
  }

  // Deduplicate by label
  const seen = new Set<string>();
  const deduped = pool.filter((item) => {
    if (seen.has(item.label)) return false;
    seen.add(item.label);
    return true;
  });

  const scored = deduped
    .map((item) => ({ item, score: query ? fuzzyScore(query, item.label) : 100 }))
    .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
    .filter((x) => x.item.label !== query || forceManual)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((x) => x.item);

  if (scored.length === 0) return null;
  return { triggerStart, query, items: scored, isMemberAccess: false };
}
