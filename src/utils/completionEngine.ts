import { CodeLanguage, CompletionItem, FileWithPath, SqlDialect } from '../types';
import { fuzzyScore } from './wikilinks';
import { getSqlCompletions } from './sqlEngine';
import { getSettingSchemaByKey, SETTINGS_SCHEMA_DOCS } from './vscodeImport';

const PYTHON_KEYWORDS: CompletionItem[] = [
  { id: 'py_def', label: 'def', insertText: 'def name(self) -> None:\n    ', kind: 'snippet', detail: 'Function definition', documentation: 'Define a Python function with return type annotation.' },
  { id: 'py_async_def', label: 'async def', insertText: 'async def name() -> None:\n    ', kind: 'snippet', detail: 'Async coroutine', documentation: 'Define an asynchronous coroutine function.' },
  { id: 'py_class', label: 'class', insertText: 'class Name:\n    def __init__(self) -> None:\n        pass', kind: 'snippet', detail: 'Class definition', documentation: 'Define a Python class with typed __init__ constructor.' },
  { id: 'py_if', label: 'if', insertText: 'if condition:\n    ', kind: 'keyword', detail: 'Conditional branch', documentation: 'Execute block when condition evaluates truthy.' },
  { id: 'py_elif', label: 'elif', insertText: 'elif condition:\n    ', kind: 'keyword', detail: 'Else-if branch', documentation: 'Secondary conditional branch.' },
  { id: 'py_else', label: 'else', insertText: 'else:\n    ', kind: 'keyword', detail: 'Fallback branch', documentation: 'Fallback branch when prior conditions fail.' },
  { id: 'py_for', label: 'for', insertText: 'for item in items:\n    ', kind: 'keyword', detail: 'For loop', documentation: 'Iterate over any iterable sequence or generator.' },
  { id: 'py_while', label: 'while', insertText: 'while condition:\n    ', kind: 'keyword', detail: 'While loop', documentation: 'Repeat block while condition holds.' },
  { id: 'py_with', label: 'with', insertText: 'with open("file.txt", "r", encoding="utf-8") as f:\n    ', kind: 'snippet', detail: 'Context manager', documentation: 'Manage resource acquisition and automatic cleanup.' },
  { id: 'py_try', label: 'try', insertText: 'try:\n    pass\nexcept Exception as exc:\n    print(exc)', kind: 'snippet', detail: 'Try / except block', documentation: 'Catch and handle runtime exceptions safely.' },
  { id: 'py_match', label: 'match', insertText: 'match value:\n    case _:\n        pass', kind: 'snippet', detail: 'Pattern match (3.10+)', documentation: 'Structural pattern matching statement.' },
  { id: 'py_return', label: 'return', insertText: 'return ', kind: 'keyword', detail: 'Return value', documentation: 'Return a value from the enclosing function.' },
  { id: 'py_yield', label: 'yield', insertText: 'yield ', kind: 'keyword', detail: 'Generator yield', documentation: 'Yield next value lazily from a generator.' },
  { id: 'py_import', label: 'import', insertText: 'import ', kind: 'keyword', detail: 'Import module', documentation: 'Import a Python module into scope.' },
  { id: 'py_from', label: 'from', insertText: 'from typing import ', kind: 'keyword', detail: 'Import from module', documentation: 'Import specific symbols from a module.' },
  { id: 'py_lambda', label: 'lambda', insertText: 'lambda x: x', kind: 'keyword', detail: 'Anonymous function', documentation: 'Inline single-expression function.' },
  { id: 'py_raise', label: 'raise', insertText: 'raise ValueError("")', cursorBack: 2, kind: 'keyword', detail: 'Raise exception', documentation: 'Raise an exception instance.' },
  { id: 'py_assert', label: 'assert', insertText: 'assert ', kind: 'keyword', detail: 'Assertion check', documentation: 'Verify invariant condition during execution.' },
  { id: 'py_await', label: 'await', insertText: 'await ', kind: 'keyword', detail: 'Await coroutine', documentation: 'Suspend coroutine until awaitable resolves.' },
];

const PYTHON_BUILTINS: CompletionItem[] = [
  { id: 'py_print', label: 'print', insertText: 'print()', cursorBack: 1, kind: 'function', detail: '(*values, sep=" ", end="\\n") -> None', documentation: 'Print formatted objects to standard output.' },
  { id: 'py_len', label: 'len', insertText: 'len()', cursorBack: 1, kind: 'function', detail: '(obj: Sized) -> int', documentation: 'Return the number of items in a container.' },
  { id: 'py_range', label: 'range', insertText: 'range()', cursorBack: 1, kind: 'function', detail: '(start, stop[, step]) -> range', documentation: 'Immutable arithmetic sequence of integers.' },
  { id: 'py_enumerate', label: 'enumerate', insertText: 'enumerate()', cursorBack: 1, kind: 'function', detail: '(iterable, start=0) -> Iterator[tuple[int, T]]', documentation: 'Yield (index, item) pairs for any iterable.' },
  { id: 'py_zip', label: 'zip', insertText: 'zip()', cursorBack: 1, kind: 'function', detail: '(*iterables, strict=False)', documentation: 'Aggregate elements from multiple iterables in parallel.' },
  { id: 'py_sorted', label: 'sorted', insertText: 'sorted()', cursorBack: 1, kind: 'function', detail: '(iterable, *, key=None, reverse=False) -> list', documentation: 'Return a new sorted list from items in iterable.' },
  { id: 'py_reversed', label: 'reversed', insertText: 'reversed()', cursorBack: 1, kind: 'function', detail: '(sequence) -> Iterator', documentation: 'Return a reverse iterator over a sequence.' },
  { id: 'py_isinstance', label: 'isinstance', insertText: 'isinstance()', cursorBack: 1, kind: 'function', detail: '(obj, class_or_tuple) -> bool', documentation: 'Return True if object is an instance of class or subclass.' },
  { id: 'py_sum', label: 'sum', insertText: 'sum()', cursorBack: 1, kind: 'function', detail: '(iterable, start=0)', documentation: 'Sum numeric values from left to right.' },
  { id: 'py_min', label: 'min', insertText: 'min()', cursorBack: 1, kind: 'function', detail: '(iterable, *, key=None)', documentation: 'Return the smallest item in an iterable or arguments.' },
  { id: 'py_max', label: 'max', insertText: 'max()', cursorBack: 1, kind: 'function', detail: '(iterable, *, key=None)', documentation: 'Return the largest item in an iterable or arguments.' },
  { id: 'py_abs', label: 'abs', insertText: 'abs()', cursorBack: 1, kind: 'function', detail: '(x: float) -> float', documentation: 'Return absolute value of a number.' },
  { id: 'py_round', label: 'round', insertText: 'round()', cursorBack: 1, kind: 'function', detail: '(number, ndigits=None)', documentation: 'Round a number to a given precision in decimal digits.' },
  { id: 'py_map', label: 'map', insertText: 'map()', cursorBack: 1, kind: 'function', detail: '(func, *iterables) -> Iterator', documentation: 'Apply function to every item of iterable lazily.' },
  { id: 'py_filter', label: 'filter', insertText: 'filter()', cursorBack: 1, kind: 'function', detail: '(func, iterable) -> Iterator', documentation: 'Yield items for which predicate returns truthy.' },
  { id: 'py_any', label: 'any', insertText: 'any()', cursorBack: 1, kind: 'function', detail: '(iterable) -> bool', documentation: 'Return True if any element in iterable is truthy.' },
  { id: 'py_all', label: 'all', insertText: 'all()', cursorBack: 1, kind: 'function', detail: '(iterable) -> bool', documentation: 'Return True if all elements in iterable are truthy.' },
  { id: 'py_type', label: 'type', insertText: 'type()', cursorBack: 1, kind: 'function', detail: '(object) -> type', documentation: 'Return the runtime type of an object.' },
  { id: 'py_repr', label: 'repr', insertText: 'repr()', cursorBack: 1, kind: 'function', detail: '(object) -> str', documentation: 'Return canonical printable string representation.' },
  { id: 'py_open', label: 'open', insertText: 'open("", "r", encoding="utf-8")', cursorBack: 25, kind: 'function', detail: '(file, mode="r", encoding=None)', documentation: 'Open file and return a corresponding stream object.' },
  { id: 'py_super', label: 'super', insertText: 'super().__init__()', kind: 'function', detail: 'Proxy to parent class', documentation: 'Delegate method calls to a superclass.' },
  { id: 'py_dict', label: 'dict', insertText: 'dict()', cursorBack: 1, kind: 'type', detail: 'Built-in mapping type', documentation: 'Create a key-value dictionary.' },
  { id: 'py_list', label: 'list', insertText: 'list()', cursorBack: 1, kind: 'type', detail: 'Built-in mutable sequence', documentation: 'Create a mutable ordered list.' },
  { id: 'py_set', label: 'set', insertText: 'set()', cursorBack: 1, kind: 'type', detail: 'Built-in unique set', documentation: 'Create an unordered collection of unique elements.' },
  { id: 'py_tuple', label: 'tuple', insertText: 'tuple()', cursorBack: 1, kind: 'type', detail: 'Built-in immutable sequence', documentation: 'Create an immutable ordered tuple.' },
  { id: 'py_int', label: 'int', insertText: 'int()', cursorBack: 1, kind: 'type', detail: '(x=0, base=10) -> int', documentation: 'Convert string or number to integer.' },
  { id: 'py_float', label: 'float', insertText: 'float()', cursorBack: 1, kind: 'type', detail: '(x=0.0) -> float', documentation: 'Convert string or number to floating-point.' },
  { id: 'py_str', label: 'str', insertText: 'str()', cursorBack: 1, kind: 'type', detail: '(object="") -> str', documentation: 'Create string representation of object.' },
  { id: 'py_bool', label: 'bool', insertText: 'bool()', cursorBack: 1, kind: 'type', detail: '(x=False) -> bool', documentation: 'Convert value to Boolean truth value.' },
  { id: 'py_Optional', label: 'Optional', insertText: 'Optional[]', cursorBack: 1, kind: 'type', detail: 'typing.Optional[T]', documentation: 'Equivalent to Union[T, None].' },
  { id: 'py_Union', label: 'Union', insertText: 'Union[]', cursorBack: 1, kind: 'type', detail: 'typing.Union[A, B]', documentation: 'Value matching any of the listed types.' },
  { id: 'py_Callable', label: 'Callable', insertText: 'Callable[[], None]', cursorBack: 7, kind: 'type', detail: 'typing.Callable[[Args], Return]', documentation: 'Type annotation for callable objects.' },
  { id: 'py_Any', label: 'Any', insertText: 'Any', kind: 'type', detail: 'typing.Any', documentation: 'Unconstrained dynamic type.' },
  { id: 'py_Path', label: 'Path', insertText: 'Path()', cursorBack: 1, kind: 'class', detail: 'pathlib.Path', documentation: 'Object-oriented filesystem path.' },
  { id: 'py_dataclass', label: '@dataclass', insertText: '@dataclass\nclass Record:\n    id: str\n    value: int = 0', kind: 'snippet', detail: 'dataclasses.dataclass', documentation: 'Auto-generate __init__ and __repr__ from type annotations.' },
  { id: 'py_ifmain', label: 'ifmain', insertText: 'if __name__ == "__main__":\n    main()', kind: 'snippet', detail: 'Python script entrypoint', documentation: 'Run block only when executed directly as main script.' },
];

const PYTHON_STDLIB_MODULES: CompletionItem[] = [
  { id: 'mod_os', label: 'os', insertText: 'os', kind: 'module', detail: 'stdlib · OS interfaces', documentation: 'Operating system paths, env vars, and process utilities.' },
  { id: 'mod_sys', label: 'sys', insertText: 'sys', kind: 'module', detail: 'stdlib · System parameters', documentation: 'Interpreter runtime parameters and argv/stdout streams.' },
  { id: 'mod_re', label: 're', insertText: 're', kind: 'module', detail: 'stdlib · Regular expressions', documentation: 'Regular expression compilation, search, and substitution.' },
  { id: 'mod_json', label: 'json', insertText: 'json', kind: 'module', detail: 'stdlib · JSON encoder/decoder', documentation: 'Serialize and parse JSON payloads.' },
  { id: 'mod_math', label: 'math', insertText: 'math', kind: 'module', detail: 'stdlib · Math functions', documentation: 'Floating-point mathematical functions and constants.' },
  { id: 'mod_pathlib', label: 'pathlib', insertText: 'pathlib', kind: 'module', detail: 'stdlib · OO filesystem paths', documentation: 'Cross-platform object-oriented filesystem paths.' },
  { id: 'mod_asyncio', label: 'asyncio', insertText: 'asyncio', kind: 'module', detail: 'stdlib · Asynchronous I/O', documentation: 'Event loop, coroutines, tasks, and async primitives.' },
  { id: 'mod_dataclasses', label: 'dataclasses', insertText: 'dataclasses', kind: 'module', detail: 'stdlib · Data classes', documentation: 'Decorator and helpers for structured data classes.' },
  { id: 'mod_collections', label: 'collections', insertText: 'collections', kind: 'module', detail: 'stdlib · Container datatypes', documentation: 'Counter, defaultdict, deque, namedtuple, OrderedDict.' },
  { id: 'mod_itertools', label: 'itertools', insertText: 'itertools', kind: 'module', detail: 'stdlib · Iterator building blocks', documentation: 'Fast combinatorial and lazy iterator utilities.' },
  { id: 'mod_functools', label: 'functools', insertText: 'functools', kind: 'module', detail: 'stdlib · Higher-order functions', documentation: 'lru_cache, partial, reduce, wraps.' },
  { id: 'mod_typing', label: 'typing', insertText: 'typing', kind: 'module', detail: 'stdlib · Type hints', documentation: 'Static type annotations and generics.' },
  { id: 'mod_datetime', label: 'datetime', insertText: 'datetime', kind: 'module', detail: 'stdlib · Date and time types', documentation: 'Date, time, datetime, and timedelta arithmetic.' },
  { id: 'mod_random', label: 'random', insertText: 'random', kind: 'module', detail: 'stdlib · Pseudo-random numbers', documentation: 'Random sampling, shuffling, and distributions.' },
  { id: 'mod_statistics', label: 'statistics', insertText: 'statistics', kind: 'module', detail: 'stdlib · Descriptive statistics', documentation: 'Mean, median, mode, standard deviation, and variance.' },
  { id: 'mod_logging', label: 'logging', insertText: 'logging', kind: 'module', detail: 'stdlib · Structured logging', documentation: 'Flexible event logging for applications and libraries.' },
];

const PYTHON_PLUGIN_SNIPPETS: CompletionItem[] = [
  {
    id: 'snip_fastapi',
    label: 'fastapi_route',
    insertText: '@app.get("/api/items/{item_id}")\nasync def get_item(item_id: int) -> dict:\n    return {"item_id": item_id}',
    kind: 'snippet',
    detail: 'Python Snippets · FastAPI GET endpoint',
    documentation: 'Scaffold an async FastAPI route handler with typed path parameter.',
  },
  {
    id: 'snip_pytest',
    label: 'pytest_case',
    insertText: 'def test_feature() -> None:\n    result = compute()\n    assert result is not None',
    kind: 'snippet',
    detail: 'Python Snippets · Pytest unit test',
    documentation: 'Create a typed pytest test function.',
  },
  {
    id: 'snip_asyncio_main',
    label: 'asyncio_run',
    insertText: 'async def main() -> None:\n    await asyncio.sleep(0.1)\n\nif __name__ == "__main__":\n    asyncio.run(main())',
    kind: 'snippet',
    detail: 'Python Snippets · Asyncio event loop',
    documentation: 'Asyncio entrypoint with asyncio.run().',
  },
  {
    id: 'snip_pydantic',
    label: 'pydantic_model',
    insertText: 'class Payload(BaseModel):\n    name: str\n    tags: list[str] = []',
    kind: 'snippet',
    detail: 'Python Snippets · Pydantic BaseModel',
    documentation: 'Validated Pydantic schema model.',
  },
];

const PYTHON_TYPE_MEMBERS: Record<string, CompletionItem[]> = {
  list: [
    { id: 'list_append', label: 'append', insertText: 'append()', cursorBack: 1, kind: 'method', detail: '(x: T) -> None', documentation: 'Append item to the end of the list in-place.' },
    { id: 'list_extend', label: 'extend', insertText: 'extend()', cursorBack: 1, kind: 'method', detail: '(iterable: Iterable[T]) -> None', documentation: 'Extend list by appending all elements from iterable.' },
    { id: 'list_insert', label: 'insert', insertText: 'insert(0, )', cursorBack: 1, kind: 'method', detail: '(index: int, object: T) -> None', documentation: 'Insert item before the given index.' },
    { id: 'list_pop', label: 'pop', insertText: 'pop()', cursorBack: 1, kind: 'method', detail: '(index: int = -1) -> T', documentation: 'Remove and return item at index (default last).' },
    { id: 'list_remove', label: 'remove', insertText: 'remove()', cursorBack: 1, kind: 'method', detail: '(value: T) -> None', documentation: 'Remove first occurrence of value.' },
    { id: 'list_sort', label: 'sort', insertText: 'sort()', cursorBack: 1, kind: 'method', detail: '(*, key=None, reverse=False) -> None', documentation: 'Sort list in-place in ascending order.' },
    { id: 'list_reverse', label: 'reverse', insertText: 'reverse()', kind: 'method', detail: '() -> None', documentation: 'Reverse elements of list in-place.' },
    { id: 'list_copy', label: 'copy', insertText: 'copy()', kind: 'method', detail: '() -> list[T]', documentation: 'Return a shallow copy of the list.' },
    { id: 'list_clear', label: 'clear', insertText: 'clear()', kind: 'method', detail: '() -> None', documentation: 'Remove all items from the list.' },
    { id: 'list_count', label: 'count', insertText: 'count()', cursorBack: 1, kind: 'method', detail: '(value: T) -> int', documentation: 'Return number of occurrences of value.' },
    { id: 'list_index', label: 'index', insertText: 'index()', cursorBack: 1, kind: 'method', detail: '(value: T) -> int', documentation: 'Return first index of value.' },
  ],
  dict: [
    { id: 'dict_get', label: 'get', insertText: 'get("", None)', cursorBack: 8, kind: 'method', detail: '(key: K, default=None) -> V | None', documentation: 'Return value for key if present, else default.' },
    { id: 'dict_items', label: 'items', insertText: 'items()', kind: 'method', detail: '() -> ItemsView[K, V]', documentation: 'Return view of (key, value) pairs.' },
    { id: 'dict_keys', label: 'keys', insertText: 'keys()', kind: 'method', detail: '() -> KeysView[K]', documentation: 'Return view of dictionary keys.' },
    { id: 'dict_values', label: 'values', insertText: 'values()', kind: 'method', detail: '() -> ValuesView[V]', documentation: 'Return view of dictionary values.' },
    { id: 'dict_update', label: 'update', insertText: 'update()', cursorBack: 1, kind: 'method', detail: '(mapping) -> None', documentation: 'Merge key/value pairs from another mapping.' },
    { id: 'dict_pop', label: 'pop', insertText: 'pop("", None)', cursorBack: 8, kind: 'method', detail: '(key: K, default=...) -> V', documentation: 'Remove specified key and return its value.' },
    { id: 'dict_setdefault', label: 'setdefault', insertText: 'setdefault("", )', cursorBack: 1, kind: 'method', detail: '(key: K, default=None) -> V', documentation: 'Insert key with default if not already present.' },
    { id: 'dict_copy', label: 'copy', insertText: 'copy()', kind: 'method', detail: '() -> dict[K, V]', documentation: 'Return shallow copy of dictionary.' },
    { id: 'dict_clear', label: 'clear', insertText: 'clear()', kind: 'method', detail: '() -> None', documentation: 'Remove all entries from dictionary.' },
  ],
  str: [
    { id: 'str_split', label: 'split', insertText: 'split()', cursorBack: 1, kind: 'method', detail: '(sep=None, maxsplit=-1) -> list[str]', documentation: 'Split string into list of substrings.' },
    { id: 'str_splitlines', label: 'splitlines', insertText: 'splitlines()', kind: 'method', detail: '(keepends=False) -> list[str]', documentation: 'Split string at line boundaries.' },
    { id: 'str_strip', label: 'strip', insertText: 'strip()', cursorBack: 1, kind: 'method', detail: '(chars=None) -> str', documentation: 'Remove leading and trailing whitespace or chars.' },
    { id: 'str_lstrip', label: 'lstrip', insertText: 'lstrip()', cursorBack: 1, kind: 'method', detail: '(chars=None) -> str', documentation: 'Remove leading whitespace or chars.' },
    { id: 'str_rstrip', label: 'rstrip', insertText: 'rstrip()', cursorBack: 1, kind: 'method', detail: '(chars=None) -> str', documentation: 'Remove trailing whitespace or chars.' },
    { id: 'str_join', label: 'join', insertText: 'join()', cursorBack: 1, kind: 'method', detail: '(iterable: Iterable[str]) -> str', documentation: 'Concatenate iterable of strings using this separator.' },
    { id: 'str_replace', label: 'replace', insertText: 'replace("", "")', cursorBack: 6, kind: 'method', detail: '(old: str, new: str) -> str', documentation: 'Return copy with occurrences of old replaced by new.' },
    { id: 'str_lower', label: 'lower', insertText: 'lower()', kind: 'method', detail: '() -> str', documentation: 'Return lowercase copy of string.' },
    { id: 'str_upper', label: 'upper', insertText: 'upper()', kind: 'method', detail: '() -> str', documentation: 'Return uppercase copy of string.' },
    { id: 'str_startswith', label: 'startswith', insertText: 'startswith("")', cursorBack: 2, kind: 'method', detail: '(prefix: str) -> bool', documentation: 'Return True if string starts with prefix.' },
    { id: 'str_endswith', label: 'endswith', insertText: 'endswith("")', cursorBack: 2, kind: 'method', detail: '(suffix: str) -> bool', documentation: 'Return True if string ends with suffix.' },
    { id: 'str_find', label: 'find', insertText: 'find("")', cursorBack: 2, kind: 'method', detail: '(sub: str) -> int', documentation: 'Return lowest index where substring is found, or -1.' },
    { id: 'str_format', label: 'format', insertText: 'format()', cursorBack: 1, kind: 'method', detail: '(*args, **kwargs) -> str', documentation: 'Perform string formatting operation.' },
  ],
  set: [
    { id: 'set_add', label: 'add', insertText: 'add()', cursorBack: 1, kind: 'method', detail: '(elem: T) -> None', documentation: 'Add element to set.' },
    { id: 'set_discard', label: 'discard', insertText: 'discard()', cursorBack: 1, kind: 'method', detail: '(elem: T) -> None', documentation: 'Remove element if present without raising KeyError.' },
    { id: 'set_union', label: 'union', insertText: 'union()', cursorBack: 1, kind: 'method', detail: '(*others) -> set[T]', documentation: 'Return union of sets as a new set.' },
    { id: 'set_intersection', label: 'intersection', insertText: 'intersection()', cursorBack: 1, kind: 'method', detail: '(*others) -> set[T]', documentation: 'Return intersection of sets as a new set.' },
    { id: 'set_difference', label: 'difference', insertText: 'difference()', cursorBack: 1, kind: 'method', detail: '(*others) -> set[T]', documentation: 'Return elements in this set not in others.' },
  ],
  path: [
    { id: 'm_read_text', label: 'read_text', insertText: 'read_text(encoding="utf-8")', kind: 'method', detail: 'Path.read_text() -> str', documentation: 'Open file in text mode, read contents, and close.' },
    { id: 'm_write_text', label: 'write_text', insertText: 'write_text(data, encoding="utf-8")', kind: 'method', detail: 'Path.write_text(data) -> int', documentation: 'Write string data to file.' },
    { id: 'm_exists', label: 'exists', insertText: 'exists()', kind: 'method', detail: 'Path.exists() -> bool', documentation: 'Check whether path points to an existing file or directory.' },
    { id: 'm_is_file', label: 'is_file', insertText: 'is_file()', kind: 'method', detail: 'Path.is_file() -> bool', documentation: 'Return True if path points to a regular file.' },
    { id: 'm_glob', label: 'glob', insertText: 'glob("*.py")', kind: 'method', detail: 'Path.glob(pattern) -> Iterator[Path]', documentation: 'Glob relative pattern in this directory.' },
    { id: 'm_rglob', label: 'rglob', insertText: 'rglob("*.py")', kind: 'method', detail: 'Path.rglob(pattern) -> Iterator[Path]', documentation: 'Recursively glob pattern in subtree.' },
    { id: 'm_mkdir', label: 'mkdir', insertText: 'mkdir(parents=True, exist_ok=True)', kind: 'method', detail: 'Path.mkdir()', documentation: 'Create a new directory at this path.' },
    { id: 'm_stem', label: 'stem', insertText: 'stem', kind: 'property', detail: 'str · Filename without final suffix', documentation: 'Final path component without its extension.' },
    { id: 'm_suffix', label: 'suffix', insertText: 'suffix', kind: 'property', detail: 'str · File extension', documentation: 'File extension of final component (e.g. ".py").' },
    { id: 'm_name', label: 'name', insertText: 'name', kind: 'property', detail: 'str · Final path component', documentation: 'Filename including extension.' },
    { id: 'm_parent', label: 'parent', insertText: 'parent', kind: 'property', detail: 'Path · Logical parent directory', documentation: 'Immediate parent path.' },
  ],
  pattern: [
    { id: 'pat_finditer', label: 'finditer', insertText: 'finditer()', cursorBack: 1, kind: 'method', detail: '(string: str) -> Iterator[Match]', documentation: 'Yield Match objects for all non-overlapping matches.' },
    { id: 'pat_findall', label: 'findall', insertText: 'findall()', cursorBack: 1, kind: 'method', detail: '(string: str) -> list[str]', documentation: 'Return list of all non-overlapping matches.' },
    { id: 'pat_search', label: 'search', insertText: 'search()', cursorBack: 1, kind: 'method', detail: '(string: str) -> Match | None', documentation: 'Scan through string looking for first match.' },
    { id: 'pat_match', label: 'match', insertText: 'match()', cursorBack: 1, kind: 'method', detail: '(string: str) -> Match | None', documentation: 'Match pattern at beginning of string.' },
    { id: 'pat_sub', label: 'sub', insertText: 'sub("", )', cursorBack: 1, kind: 'method', detail: '(repl: str, string: str) -> str', documentation: 'Replace pattern occurrences with replacement string.' },
    { id: 'pat_split', label: 'split', insertText: 'split()', cursorBack: 1, kind: 'method', detail: '(string: str) -> list[str]', documentation: 'Split string by occurrences of pattern.' },
  ],
  match: [
    { id: 'mat_group', label: 'group', insertText: 'group(1)', kind: 'method', detail: '(group=0) -> str', documentation: 'Return one or more subgroups of the regex match.' },
    { id: 'mat_groups', label: 'groups', insertText: 'groups()', kind: 'method', detail: '() -> tuple[str, ...]', documentation: 'Return tuple containing all captured subgroups.' },
    { id: 'mat_span', label: 'span', insertText: 'span()', kind: 'method', detail: '() -> tuple[int, int]', documentation: 'Return (start, end) character offsets of match.' },
  ],
  counter: [
    { id: 'cnt_most_common', label: 'most_common', insertText: 'most_common(5)', kind: 'method', detail: '(n=None) -> list[tuple[T, int]]', documentation: 'List the n most common elements and their counts.' },
    { id: 'cnt_total', label: 'total', insertText: 'total()', kind: 'method', detail: '() -> int', documentation: 'Compute sum of all counts.' },
    { id: 'cnt_update', label: 'update', insertText: 'update()', cursorBack: 1, kind: 'method', detail: '(iterable) -> None', documentation: 'Add counts from iterable or mapping.' },
    { id: 'cnt_items', label: 'items', insertText: 'items()', kind: 'method', detail: '() -> ItemsView', documentation: 'Return (element, count) pairs.' },
  ],
  json: [
    { id: 'm_loads', label: 'loads', insertText: 'loads()', cursorBack: 1, kind: 'function', detail: 'json.loads(s: str) -> Any', documentation: 'Deserialize JSON string to Python object.' },
    { id: 'm_dumps', label: 'dumps', insertText: 'dumps(, indent=2)', cursorBack: 11, kind: 'function', detail: 'json.dumps(obj, indent=2) -> str', documentation: 'Serialize Python object to formatted JSON string.' },
    { id: 'm_load', label: 'load', insertText: 'load()', cursorBack: 1, kind: 'function', detail: 'json.load(fp) -> Any', documentation: 'Deserialize JSON from file-like stream.' },
    { id: 'm_dump', label: 'dump', insertText: 'dump()', cursorBack: 1, kind: 'function', detail: 'json.dump(obj, fp)', documentation: 'Serialize Python object directly to stream.' },
  ],
  os: [
    { id: 'm_getenv', label: 'getenv', insertText: 'getenv("")', cursorBack: 2, kind: 'function', detail: 'os.getenv(key, default=None)', documentation: 'Read environment variable value.' },
    { id: 'm_getcwd', label: 'getcwd', insertText: 'getcwd()', kind: 'function', detail: 'os.getcwd() -> str', documentation: 'Return current working directory.' },
    { id: 'm_listdir', label: 'listdir', insertText: 'listdir(".")', kind: 'function', detail: 'os.listdir(path) -> list[str]', documentation: 'Return list of entries in directory.' },
    { id: 'm_environ', label: 'environ', insertText: 'environ', kind: 'property', detail: 'Mapping[str, str]', documentation: 'Environment variables mapping.' },
    { id: 'm_os_path', label: 'path', insertText: 'path', kind: 'module', detail: 'os.path submodule', documentation: 'Pathname manipulation utilities.' },
  ],
  re: [
    { id: 'm_compile', label: 'compile', insertText: 'compile(r"")', cursorBack: 2, kind: 'function', detail: 're.compile(pattern) -> Pattern', documentation: 'Compile regular expression into reusable Pattern object.' },
    { id: 'm_findall', label: 'findall', insertText: 'findall(r"", text)', cursorBack: 8, kind: 'function', detail: 're.findall(pattern, string) -> list', documentation: 'Return all non-overlapping matches in string.' },
    { id: 'm_finditer', label: 'finditer', insertText: 'finditer(r"", text)', cursorBack: 8, kind: 'function', detail: 're.finditer(pattern, string) -> Iterator[Match]', documentation: 'Yield Match objects for every match.' },
    { id: 'm_search', label: 'search', insertText: 'search(r"", text)', cursorBack: 8, kind: 'function', detail: 're.search(pattern, string) -> Match | None', documentation: 'Scan string for first regex match.' },
    { id: 'm_sub', label: 'sub', insertText: 'sub(r"", "", text)', cursorBack: 12, kind: 'function', detail: 're.sub(pattern, repl, string) -> str', documentation: 'Replace matches of pattern with replacement.' },
    { id: 'm_match', label: 'match', insertText: 'match(r"", text)', cursorBack: 8, kind: 'function', detail: 're.match(pattern, string) -> Match | None', documentation: 'Match pattern at start of string.' },
  ],
  math: [
    { id: 'math_sqrt', label: 'sqrt', insertText: 'sqrt()', cursorBack: 1, kind: 'function', detail: 'math.sqrt(x) -> float', documentation: 'Return square root of x.' },
    { id: 'math_floor', label: 'floor', insertText: 'floor()', cursorBack: 1, kind: 'function', detail: 'math.floor(x) -> int', documentation: 'Return largest integer <= x.' },
    { id: 'math_ceil', label: 'ceil', insertText: 'ceil()', cursorBack: 1, kind: 'function', detail: 'math.ceil(x) -> int', documentation: 'Return smallest integer >= x.' },
    { id: 'math_log', label: 'log', insertText: 'log()', cursorBack: 1, kind: 'function', detail: 'math.log(x[, base]) -> float', documentation: 'Return natural logarithm (or logarithm to base).' },
    { id: 'math_sin', label: 'sin', insertText: 'sin()', cursorBack: 1, kind: 'function', detail: 'math.sin(x) -> float', documentation: 'Sine of x radians.' },
    { id: 'math_cos', label: 'cos', insertText: 'cos()', cursorBack: 1, kind: 'function', detail: 'math.cos(x) -> float', documentation: 'Cosine of x radians.' },
    { id: 'math_gcd', label: 'gcd', insertText: 'gcd()', cursorBack: 1, kind: 'function', detail: 'math.gcd(*integers) -> int', documentation: 'Greatest common divisor.' },
    { id: 'math_factorial', label: 'factorial', insertText: 'factorial()', cursorBack: 1, kind: 'function', detail: 'math.factorial(n) -> int', documentation: 'Return n! as an integer.' },
    { id: 'math_pi', label: 'pi', insertText: 'pi', kind: 'property', detail: 'float · 3.141592653589793', documentation: 'Mathematical constant π.' },
    { id: 'math_e', label: 'e', insertText: 'e', kind: 'property', detail: 'float · 2.718281828459045', documentation: 'Euler constant e.' },
  ],
  datetime: [
    { id: 'dt_now', label: 'now', insertText: 'now()', kind: 'method', detail: 'datetime.now() -> datetime', documentation: 'Return current local date and time.' },
    { id: 'dt_datetime', label: 'datetime', insertText: 'datetime', kind: 'class', detail: 'datetime.datetime', documentation: 'Combined date and time object.' },
    { id: 'dt_date', label: 'date', insertText: 'date', kind: 'class', detail: 'datetime.date', documentation: 'Calendar date (year, month, day).' },
    { id: 'dt_timedelta', label: 'timedelta', insertText: 'timedelta(days=1)', kind: 'class', detail: 'datetime.timedelta', documentation: 'Duration expressing difference between two dates/times.' },
    { id: 'dt_strftime', label: 'strftime', insertText: 'strftime("%Y-%m-%d")', kind: 'method', detail: '(format: str) -> str', documentation: 'Format date/time according to directive string.' },
  ],
  collections: [
    { id: 'col_Counter', label: 'Counter', insertText: 'Counter()', cursorBack: 1, kind: 'class', detail: 'collections.Counter', documentation: 'Dict subclass for counting hashable objects.' },
    { id: 'col_defaultdict', label: 'defaultdict', insertText: 'defaultdict(list)', kind: 'class', detail: 'collections.defaultdict', documentation: 'Dict subclass invoking factory for missing keys.' },
    { id: 'col_deque', label: 'deque', insertText: 'deque()', cursorBack: 1, kind: 'class', detail: 'collections.deque', documentation: 'Double-ended queue with O(1) pops/appends.' },
    { id: 'col_namedtuple', label: 'namedtuple', insertText: 'namedtuple("Name", [])', cursorBack: 2, kind: 'function', detail: 'collections.namedtuple', documentation: 'Factory function for tuple subclasses with named fields.' },
  ],
  random: [
    { id: 'rnd_randint', label: 'randint', insertText: 'randint(1, 10)', kind: 'function', detail: 'random.randint(a, b) -> int', documentation: 'Return random integer N such that a <= N <= b.' },
    { id: 'rnd_choice', label: 'choice', insertText: 'choice()', cursorBack: 1, kind: 'function', detail: 'random.choice(seq) -> T', documentation: 'Return a random element from non-empty sequence.' },
    { id: 'rnd_sample', label: 'sample', insertText: 'sample(, k=1)', cursorBack: 6, kind: 'function', detail: 'random.sample(population, k) -> list', documentation: 'Return k unique elements chosen from population.' },
    { id: 'rnd_shuffle', label: 'shuffle', insertText: 'shuffle()', cursorBack: 1, kind: 'function', detail: 'random.shuffle(x) -> None', documentation: 'Shuffle list x in-place.' },
    { id: 'rnd_random', label: 'random', insertText: 'random()', kind: 'function', detail: 'random.random() -> float', documentation: 'Return float in interval [0.0, 1.0).' },
    { id: 'rnd_uniform', label: 'uniform', insertText: 'uniform(0.0, 1.0)', kind: 'function', detail: 'random.uniform(a, b) -> float', documentation: 'Return random float between a and b.' },
  ],
  statistics: [
    { id: 'stat_mean', label: 'mean', insertText: 'mean()', cursorBack: 1, kind: 'function', detail: 'statistics.mean(data) -> float', documentation: 'Sample arithmetic mean of data.' },
    { id: 'stat_median', label: 'median', insertText: 'median()', cursorBack: 1, kind: 'function', detail: 'statistics.median(data) -> float', documentation: 'Median (middle value) of numeric data.' },
    { id: 'stat_stdev', label: 'stdev', insertText: 'stdev()', cursorBack: 1, kind: 'function', detail: 'statistics.stdev(data) -> float', documentation: 'Sample standard deviation of data.' },
    { id: 'stat_variance', label: 'variance', insertText: 'variance()', cursorBack: 1, kind: 'function', detail: 'statistics.variance(data) -> float', documentation: 'Sample variance of data.' },
  ],
  asyncio: [
    { id: 'aio_run', label: 'run', insertText: 'run(main())', kind: 'function', detail: 'asyncio.run(coro)', documentation: 'Execute top-level coroutine and close event loop.' },
    { id: 'aio_gather', label: 'gather', insertText: 'gather()', cursorBack: 1, kind: 'function', detail: 'asyncio.gather(*aws)', documentation: 'Run awaitables concurrently and collect results.' },
    { id: 'aio_sleep', label: 'sleep', insertText: 'sleep(0.1)', kind: 'function', detail: 'asyncio.sleep(delay)', documentation: 'Block current task for delay seconds.' },
    { id: 'aio_create_task', label: 'create_task', insertText: 'create_task()', cursorBack: 1, kind: 'function', detail: 'asyncio.create_task(coro)', documentation: 'Schedule coroutine execution concurrently.' },
  ],
  dataclasses: [
    { id: 'dc_dataclass', label: 'dataclass', insertText: 'dataclass', kind: 'function', detail: 'dataclasses.dataclass', documentation: 'Class decorator generating boilerplate methods.' },
    { id: 'dc_field', label: 'field', insertText: 'field(default_factory=list)', kind: 'function', detail: 'dataclasses.field', documentation: 'Customize individual dataclass field behavior.' },
    { id: 'dc_asdict', label: 'asdict', insertText: 'asdict()', cursorBack: 1, kind: 'function', detail: 'dataclasses.asdict(obj) -> dict', documentation: 'Convert dataclass instance recursively to dict.' },
  ],
  sys: [
    { id: 'sys_argv', label: 'argv', insertText: 'argv', kind: 'property', detail: 'list[str]', documentation: 'Command-line arguments passed to Python script.' },
    { id: 'sys_exit', label: 'exit', insertText: 'exit(0)', kind: 'function', detail: 'sys.exit(code=0)', documentation: 'Exit interpreter with status code.' },
    { id: 'sys_version', label: 'version', insertText: 'version', kind: 'property', detail: 'str', documentation: 'Python runtime version string.' },
    { id: 'sys_path', label: 'path', insertText: 'path', kind: 'property', detail: 'list[str]', documentation: 'Module search path list.' },
  ],
  pathlib: [
    { id: 'pl_Path', label: 'Path', insertText: 'Path()', cursorBack: 1, kind: 'class', detail: 'pathlib.Path', documentation: 'Concrete filesystem path for current OS.' },
    { id: 'pl_PurePath', label: 'PurePath', insertText: 'PurePath()', cursorBack: 1, kind: 'class', detail: 'pathlib.PurePath', documentation: 'Pure path without I/O operations.' },
  ],
  sqlite3: [
    { id: 'sq3_connect', label: 'connect', insertText: 'connect("workspace.db")', kind: 'function', detail: 'sqlite3.connect(database) -> Connection', documentation: 'Open a SQLite database connection (use ":memory:" for ephemeral DB).' },
    { id: 'sq3_row', label: 'Row', insertText: 'Row', kind: 'class', detail: 'sqlite3.Row', documentation: 'Row factory supporting index and column-name access.' },
  ],
  psycopg2: [
    { id: 'pg2_connect', label: 'connect', insertText: 'connect(host="localhost", port=5432, dbname="mindforge_dev", user="postgres")', kind: 'function', detail: 'psycopg2.connect(...) -> Connection', documentation: 'Connect to a PostgreSQL database using DB-API 2.0.' },
  ],
  psycopg: [
    { id: 'pg3_connect', label: 'connect', insertText: 'connect("postgresql://postgres@localhost:5432/mindforge_dev")', kind: 'function', detail: 'psycopg.connect(conninfo) -> Connection', documentation: 'Open a PostgreSQL connection via psycopg 3.' },
  ],
  mariadb: [
    { id: 'mdb_connect', label: 'connect', insertText: 'connect(host="127.0.0.1", port=3306, database="analytics_db", user="root")', kind: 'function', detail: 'mariadb.connect(...) -> Connection', documentation: 'Connect to a MariaDB server instance.' },
  ],
  pymysql: [
    { id: 'pmy_connect', label: 'connect', insertText: 'connect(host="127.0.0.1", port=3306, database="app_production", user="root")', kind: 'function', detail: 'pymysql.connect(...) -> Connection', documentation: 'Connect to a MySQL / MariaDB server via PyMySQL.' },
  ],
  mysql: [
    { id: 'my_connector', label: 'connector', insertText: 'connector.connect(host="127.0.0.1", port=3306, database="app_production", user="root")', kind: 'module', detail: 'mysql.connector', documentation: 'Official MySQL Connector/Python driver.' },
  ],
  conn: [
    { id: 'db_cursor', label: 'cursor', insertText: 'cursor()', kind: 'method', detail: '() -> Cursor', documentation: 'Create a DB-API 2.0 cursor for executing SQL statements.' },
    { id: 'db_execute', label: 'execute', insertText: 'execute("SELECT * FROM users LIMIT 10")', kind: 'method', detail: '(sql, params=None) -> Cursor', documentation: 'Shortcut to execute a SQL query directly on the connection.' },
    { id: 'db_commit', label: 'commit', insertText: 'commit()', kind: 'method', detail: '() -> None', documentation: 'Commit the current database transaction.' },
    { id: 'db_rollback', label: 'rollback', insertText: 'rollback()', kind: 'method', detail: '() -> None', documentation: 'Roll back pending changes in the current transaction.' },
    { id: 'db_close', label: 'close', insertText: 'close()', kind: 'method', detail: '() -> None', documentation: 'Close the database connection cleanly.' },
  ],
  cur: [
    { id: 'cur_execute', label: 'execute', insertText: 'execute("SELECT * FROM projects WHERE stars > %s", (2000,))', kind: 'method', detail: '(sql: str, params=None) -> Cursor', documentation: 'Execute a parameterized SQL query.' },
    { id: 'cur_executemany', label: 'executemany', insertText: 'executemany("", [])', cursorBack: 6, kind: 'method', detail: '(sql: str, seq_of_params) -> Cursor', documentation: 'Execute a parameterized SQL statement for every item in sequence.' },
    { id: 'cur_fetchall', label: 'fetchall', insertText: 'fetchall()', kind: 'method', detail: '() -> list[tuple]', documentation: 'Fetch all remaining rows of the query result set.' },
    { id: 'cur_fetchone', label: 'fetchone', insertText: 'fetchone()', kind: 'method', detail: '() -> tuple | None', documentation: 'Fetch the next row of the query result set, or None.' },
    { id: 'cur_fetchmany', label: 'fetchmany', insertText: 'fetchmany(10)', kind: 'method', detail: '(size: int = 1) -> list[tuple]', documentation: 'Fetch the next batch of rows from the query result.' },
    { id: 'cur_rowcount', label: 'rowcount', insertText: 'rowcount', kind: 'property', detail: 'int', documentation: 'Number of rows returned or affected by the last execute().' },
    { id: 'cur_description', label: 'description', insertText: 'description', kind: 'property', detail: 'list[tuple]', documentation: 'Column metadata tuples for the active result set.' },
    { id: 'cur_lastrowid', label: 'lastrowid', insertText: 'lastrowid', kind: 'property', detail: 'int | None', documentation: 'Row ID generated by the most recent INSERT statement.' },
    { id: 'cur_close', label: 'close', insertText: 'close()', kind: 'method', detail: '() -> None', documentation: 'Close the cursor.' },
  ],
  csv: [
    { id: 'csv_reader', label: 'reader', insertText: 'reader()', cursorBack: 1, kind: 'function', detail: 'csv.reader(lines)', documentation: 'Parse CSV lines into lists of field values.' },
    { id: 'csv_dictreader', label: 'DictReader', insertText: 'DictReader()', cursorBack: 1, kind: 'class', detail: 'csv.DictReader(lines)', documentation: 'Parse CSV rows into dictionaries keyed by header row.' },
  ],
  hashlib: [
    { id: 'hl_sha256', label: 'sha256', insertText: 'sha256(b"").hexdigest()', cursorBack: 14, kind: 'function', detail: 'hashlib.sha256(data)', documentation: 'Compute a SHA-256 hash digest.' },
    { id: 'hl_md5', label: 'md5', insertText: 'md5(b"").hexdigest()', cursorBack: 14, kind: 'function', detail: 'hashlib.md5(data)', documentation: 'Compute an MD5 digest.' },
  ],
  time: [
    { id: 'tm_time', label: 'time', insertText: 'time()', kind: 'function', detail: 'time.time() -> float', documentation: 'Current Unix timestamp in seconds.' },
    { id: 'tm_perf', label: 'perf_counter', insertText: 'perf_counter()', kind: 'function', detail: 'time.perf_counter() -> float', documentation: 'High-resolution monotonic timer in seconds.' },
  ],
  typing: [
    { id: 'tp_Any', label: 'Any', insertText: 'Any', kind: 'type', detail: 'typing.Any', documentation: 'Dynamic untyped annotation.' },
    { id: 'tp_Optional', label: 'Optional', insertText: 'Optional[]', cursorBack: 1, kind: 'type', detail: 'typing.Optional[T]', documentation: 'Shortcut for Union[T, None].' },
    { id: 'tp_Union', label: 'Union', insertText: 'Union[]', cursorBack: 1, kind: 'type', detail: 'typing.Union[A, B]', documentation: 'Union of multiple candidate types.' },
    { id: 'tp_Callable', label: 'Callable', insertText: 'Callable[[], None]', cursorBack: 7, kind: 'type', detail: 'typing.Callable', documentation: 'Function / callable signature type.' },
    { id: 'tp_Protocol', label: 'Protocol', insertText: 'Protocol', kind: 'type', detail: 'typing.Protocol', documentation: 'Structural subtyping (duck-typing) protocol.' },
    { id: 'tp_TypedDict', label: 'TypedDict', insertText: 'TypedDict', kind: 'type', detail: 'typing.TypedDict', documentation: 'Dictionary with fixed typed keys.' },
  ],
};

const PYTHON_DEFAULT_MEMBERS: CompletionItem[] = [
  ...PYTHON_TYPE_MEMBERS.list.slice(0, 4),
  ...PYTHON_TYPE_MEMBERS.dict.slice(0, 4),
  ...PYTHON_TYPE_MEMBERS.str.slice(0, 5),
];

const TS_JS_COMPLETIONS: CompletionItem[] = [
  { id: 'ts_const', label: 'const', insertText: 'const ', kind: 'keyword', detail: 'Block-scoped constant', documentation: 'Declare an immutable binding.' },
  { id: 'ts_let', label: 'let', insertText: 'let ', kind: 'keyword', detail: 'Block-scoped variable', documentation: 'Declare a reassignable block-scoped binding.' },
  { id: 'ts_export_fn', label: 'export function', insertText: 'export function name() {\n  \n}', cursorBack: 2, kind: 'snippet', detail: 'Exported function', documentation: 'Declare and export a named function.' },
  { id: 'ts_interface', label: 'interface', insertText: 'interface Name {\n  id: string;\n}', kind: 'snippet', detail: 'TypeScript interface', documentation: 'Declare a structural object contract.' },
  { id: 'ts_type', label: 'type', insertText: 'type Name = ', kind: 'keyword', detail: 'TypeScript type alias', documentation: 'Define a named type alias or union.' },
  { id: 'ts_useState', label: 'useState', insertText: 'const [state, setState] = useState();', cursorBack: 2, kind: 'function', detail: 'React state hook', documentation: 'Manage reactive local component state.' },
  { id: 'ts_useEffect', label: 'useEffect', insertText: 'useEffect(() => {\n  \n}, []);', cursorBack: 7, kind: 'snippet', detail: 'React effect hook', documentation: 'Synchronize component with external side effects.' },
  { id: 'ts_useMemo', label: 'useMemo', insertText: 'useMemo(() => , []);', cursorBack: 6, kind: 'function', detail: 'React memo hook', documentation: 'Cache an expensive derived calculation.' },
  { id: 'ts_useCallback', label: 'useCallback', insertText: 'useCallback(() => {\n  \n}, []);', cursorBack: 7, kind: 'snippet', detail: 'React callback hook', documentation: 'Preserve stable function identity across renders.' },
  { id: 'ts_console', label: 'console.log', insertText: 'console.log()', cursorBack: 1, kind: 'function', detail: 'Print to terminal console', documentation: 'Emit diagnostic values to stdout.' },
  { id: 'ts_async', label: 'async', insertText: 'async ', kind: 'keyword', detail: 'Async modifier', documentation: 'Mark function as returning a Promise.' },
  { id: 'ts_await', label: 'await', insertText: 'await ', kind: 'keyword', detail: 'Await Promise', documentation: 'Pause async execution until Promise settles.' },
  { id: 'ts_return', label: 'return', insertText: 'return ', kind: 'keyword', detail: 'Return expression', documentation: 'Return value from function.' },
];

const TS_JS_MEMBER_POOLS: Record<string, CompletionItem[]> = {
  console: [
    { id: 'con_log', label: 'log', insertText: 'log()', cursorBack: 1, kind: 'method', detail: 'console.log(...data)', documentation: 'Print formatted values to output.' },
    { id: 'con_warn', label: 'warn', insertText: 'warn()', cursorBack: 1, kind: 'method', detail: 'console.warn(...data)', documentation: 'Emit warning message.' },
    { id: 'con_error', label: 'error', insertText: 'error()', cursorBack: 1, kind: 'method', detail: 'console.error(...data)', documentation: 'Emit error message.' },
    { id: 'con_table', label: 'table', insertText: 'table()', cursorBack: 1, kind: 'method', detail: 'console.table(data)', documentation: 'Display tabular data.' },
  ],
  math: [
    { id: 'jsm_floor', label: 'floor', insertText: 'floor()', cursorBack: 1, kind: 'method', detail: 'Math.floor(x) -> number', documentation: 'Round downward to nearest integer.' },
    { id: 'jsm_ceil', label: 'ceil', insertText: 'ceil()', cursorBack: 1, kind: 'method', detail: 'Math.ceil(x) -> number', documentation: 'Round upward to nearest integer.' },
    { id: 'jsm_round', label: 'round', insertText: 'round()', cursorBack: 1, kind: 'method', detail: 'Math.round(x) -> number', documentation: 'Round to nearest integer.' },
    { id: 'jsm_max', label: 'max', insertText: 'max()', cursorBack: 1, kind: 'method', detail: 'Math.max(...values)', documentation: 'Return largest value.' },
    { id: 'jsm_min', label: 'min', insertText: 'min()', cursorBack: 1, kind: 'method', detail: 'Math.min(...values)', documentation: 'Return smallest value.' },
    { id: 'jsm_sqrt', label: 'sqrt', insertText: 'sqrt()', cursorBack: 1, kind: 'method', detail: 'Math.sqrt(x)', documentation: 'Square root of x.' },
    { id: 'jsm_random', label: 'random', insertText: 'random()', kind: 'method', detail: 'Math.random() -> number', documentation: 'Random float in [0, 1).' },
  ],
  json: [
    { id: 'jsj_parse', label: 'parse', insertText: 'parse()', cursorBack: 1, kind: 'method', detail: 'JSON.parse(text)', documentation: 'Parse JSON string into JavaScript value.' },
    { id: 'jsj_stringify', label: 'stringify', insertText: 'stringify(, null, 2)', cursorBack: 10, kind: 'method', detail: 'JSON.stringify(value, replacer, space)', documentation: 'Serialize value to formatted JSON.' },
  ],
  object: [
    { id: 'jso_keys', label: 'keys', insertText: 'keys()', cursorBack: 1, kind: 'method', detail: 'Object.keys(o) -> string[]', documentation: 'Array of own enumerable property names.' },
    { id: 'jso_values', label: 'values', insertText: 'values()', cursorBack: 1, kind: 'method', detail: 'Object.values(o)', documentation: 'Array of own enumerable property values.' },
    { id: 'jso_entries', label: 'entries', insertText: 'entries()', cursorBack: 1, kind: 'method', detail: 'Object.entries(o)', documentation: 'Array of [key, value] pairs.' },
    { id: 'jso_fromEntries', label: 'fromEntries', insertText: 'fromEntries()', cursorBack: 1, kind: 'method', detail: 'Object.fromEntries(entries)', documentation: 'Build object from [key, value] pairs.' },
  ],
  promise: [
    { id: 'jsp_all', label: 'all', insertText: 'all([])', cursorBack: 2, kind: 'method', detail: 'Promise.all(iterable)', documentation: 'Resolve when all promises fulfill.' },
    { id: 'jsp_allSettled', label: 'allSettled', insertText: 'allSettled([])', cursorBack: 2, kind: 'method', detail: 'Promise.allSettled(iterable)', documentation: 'Wait until every promise settles.' },
    { id: 'jsp_resolve', label: 'resolve', insertText: 'resolve()', cursorBack: 1, kind: 'method', detail: 'Promise.resolve(value)', documentation: 'Create already-fulfilled Promise.' },
  ],
  default: [
    { id: 'js_map', label: 'map', insertText: 'map((item) => item)', kind: 'method', detail: 'Array.prototype.map', documentation: 'Transform each element into a new array.' },
    { id: 'js_filter', label: 'filter', insertText: 'filter((item) => Boolean(item))', kind: 'method', detail: 'Array.prototype.filter', documentation: 'Keep elements matching predicate.' },
    { id: 'js_find', label: 'find', insertText: 'find((item) => )', cursorBack: 1, kind: 'method', detail: 'Array.prototype.find', documentation: 'Return first matching element.' },
    { id: 'js_reduce', label: 'reduce', insertText: 'reduce((acc, item) => acc, 0)', kind: 'method', detail: 'Array.prototype.reduce', documentation: 'Fold array into single accumulated value.' },
    { id: 'js_includes', label: 'includes', insertText: 'includes()', cursorBack: 1, kind: 'method', detail: 'includes(searchElement) -> boolean', documentation: 'Determine whether array/string contains value.' },
    { id: 'js_slice', label: 'slice', insertText: 'slice(0)', cursorBack: 1, kind: 'method', detail: 'slice(start, end)', documentation: 'Return shallow sub-slice without mutating.' },
    { id: 'js_trim', label: 'trim', insertText: 'trim()', kind: 'method', detail: 'String.prototype.trim() -> string', documentation: 'Remove surrounding whitespace.' },
    { id: 'js_split', label: 'split', insertText: 'split("")', cursorBack: 2, kind: 'method', detail: 'String.prototype.split(sep)', documentation: 'Split string by separator.' },
    { id: 'js_length', label: 'length', insertText: 'length', kind: 'property', detail: 'number', documentation: 'Number of elements or UTF-16 code units.' },
  ],
};

const LUA_COMPLETIONS: CompletionItem[] = [
  { id: 'lua_theme', label: 'vim.g.theme', insertText: 'vim.g.theme = "tokyonight"', kind: 'property', detail: 'Set active IDE theme', documentation: 'Switch editor theme palette live on save.' },
  { id: 'lua_accent', label: 'vim.g.accent', insertText: 'vim.g.accent = "#F43F5E"', kind: 'property', detail: 'Custom accent hex color', documentation: 'Override highlight accent color.' },
  { id: 'lua_caret', label: 'vim.g.caret', insertText: 'vim.g.caret = "neon"', kind: 'property', detail: 'Animated caret style', documentation: 'Set caret renderer (neon, block, beam, fire, electric, matrix).' },
  { id: 'lua_sound', label: 'vim.g.sound', insertText: 'vim.g.sound = "thocky"', kind: 'property', detail: 'Mechanical sound profile', documentation: 'Audio keystroke feedback profile.' },
  { id: 'lua_mode', label: 'vim.g.mode', insertText: 'vim.g.mode = "vim"', kind: 'property', detail: 'vim or hybrid mode', documentation: 'Toggle modal Vim vs modeless Hybrid input.' },
  { id: 'lua_number', label: 'vim.opt.number', insertText: 'vim.opt.number = true', kind: 'property', detail: 'Show line numbers', documentation: 'Toggle absolute line numbers in gutter.' },
  { id: 'lua_rnu', label: 'vim.opt.relativenumber', insertText: 'vim.opt.relativenumber = true', kind: 'property', detail: 'Relative line numbers', documentation: 'Show relative distance from active line.' },
  { id: 'lua_zoom', label: 'vim.opt.zoom', insertText: 'vim.opt.zoom = 100', kind: 'property', detail: 'Editor zoom scale (70–200%)', documentation: 'Adjust editor font zoom percentage.' },
  { id: 'lua_fontsize', label: 'vim.opt.fontsize', insertText: 'vim.opt.fontsize = 14', kind: 'property', detail: 'Base font size in px', documentation: 'Set base monospace font size.' },
  { id: 'lua_tabstop', label: 'vim.opt.tabstop', insertText: 'vim.opt.tabstop = 4', kind: 'property', detail: 'Indentation width', documentation: 'Spaces inserted per Tab press.' },
  { id: 'lua_keymap', label: 'vim.keymap.set', insertText: 'vim.keymap.set("n", "<leader>p", ":plugins", { desc = "Open Marketplace" })', kind: 'function', detail: 'Bind custom Normal-mode shortcut', documentation: 'Map a Normal-mode key sequence to any IDE command.' },
  { id: 'lua_colorscheme', label: 'vim.cmd.colorscheme', insertText: 'vim.cmd.colorscheme("tokyonight")', kind: 'function', detail: 'Switch Neovim colorscheme', documentation: 'Standard Neovim colorscheme command mapped directly to MINDFORGE themes.' },
  { id: 'lua_sql', label: 'vim.g.sql_dialect', insertText: 'vim.g.sql_dialect = "postgresql"', kind: 'property', detail: 'SQL engine dialect', documentation: 'Choose postgresql, mariadb, mysql, or sqlite for SQL linting & execution.' },
  { id: 'lua_lunaline', label: 'vim.g.lunaline_style', insertText: 'vim.g.lunaline_style = "pill"', kind: 'property', detail: 'Status bar geometry', documentation: 'Select pill, powerline, floating, or minimal status bar.' },
  { id: 'lua_guifont', label: 'vim.opt.guifont', insertText: 'vim.opt.guifont = "JetBrains Mono:h14"', kind: 'property', detail: 'Neovim GUI font + size', documentation: 'Standard Neovim guifont format (FontName:hSize).' },
  { id: 'lua_plugin', label: 'mindforge.plugin', insertText: 'mindforge.plugin("ms-python.python")', kind: 'function', detail: 'Install & enable plugin', documentation: 'Ensure a Marketplace extension is installed and active.' },
  { id: 'lua_setup', label: 'mindforge.setup', insertText: 'mindforge.setup({\n  inline_markdown = true,\n  caret_animations = true,\n  show_cmd_hud = true,\n})', kind: 'function', detail: 'Configure IDE setup table', documentation: 'Apply declarative MINDFORGE workspace options.' },
  { id: 'lua_ui', label: 'mindforge.ui', insertText: 'mindforge.ui({\n  sidebar = true,\n  statusbar = true,\n  lunaline_color = "dynamic",\n})', kind: 'function', detail: 'Customize IDE layout & status bar', documentation: 'Control sidebar, status bar segments, Zen mode, and workspace exclusions.' },
];

const CSS_COMPLETIONS: CompletionItem[] = [
  { id: 'css_apply', label: '@apply', insertText: '@apply flex items-center gap-2;', kind: 'keyword', detail: 'Tailwind utility composition', documentation: 'Inline Tailwind utility classes.' },
  { id: 'css_layer', label: '@layer', insertText: '@layer components {\n  \n}', cursorBack: 2, kind: 'keyword', detail: 'Tailwind CSS cascade layer', documentation: 'Place custom styles into Tailwind layer.' },
  { id: 'css_theme', label: '@theme', insertText: '@theme {\n  --color-accent: #f43f5e;\n}', kind: 'keyword', detail: 'Tailwind v4 theme block', documentation: 'Declare custom CSS theme design tokens.' },
  { id: 'css_display', label: 'display: flex', insertText: 'display: flex;', kind: 'property', detail: 'Flex container layout', documentation: 'Establish flexible box formatting context.' },
  { id: 'css_grid', label: 'display: grid', insertText: 'display: grid;', kind: 'property', detail: 'Grid container layout', documentation: 'Establish 2D CSS grid layout.' },
  { id: 'css_tabular', label: 'font-variant-numeric', insertText: 'font-variant-numeric: tabular-nums;', kind: 'property', detail: 'Monospace-aligned digits', documentation: 'Align numeric columns evenly.' },
];

interface ParsedPythonClass {
  name: string;
  fields: Array<{ name: string; typeHint: string }>;
  methods: Array<{ name: string; params: string; returnType: string }>;
}

/**
 * Extracts Python class definitions (fields + methods) from a Python source buffer.
 */
function parsePythonClasses(content: string): Map<string, ParsedPythonClass> {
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

  return classes;
}

/**
 * Infers variable types in a Python file from annotations, literals, and constructor calls.
 */
function inferPythonVarTypes(content: string): Map<string, string> {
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

function findEnclosingPythonClass(content: string, cursor: number): string | null {
  const beforeLines = content.slice(0, cursor).split('\n');
  const curLine = beforeLines[beforeLines.length - 1] ?? '';
  const curIndent = curLine.length - curLine.trimStart().length;
  for (let i = beforeLines.length - 1; i >= 0; i--) {
    const m = beforeLines[i].match(/^(\s*)class\s+([A-Za-z_][A-Za-z0-9_]*)/);
    if (m && m[1].length < curIndent) return m[2];
  }
  return null;
}

function classMembersToCompletions(cls: ParsedPythonClass, ownerLabel: string): CompletionItem[] {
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

function extractBufferSymbols(content: string, language: CodeLanguage, sourceTag?: string): CompletionItem[] {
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
  return items;
}

/**
 * Extracts SQL tables, columns, and query aliases from current file + all workspace .sql files.
 */
function extractSqlSchemaAndAliases(content: string, files: FileWithPath[]): {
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

export interface CodeCompletionResult {
  triggerStart: number;
  query: string;
  items: CompletionItem[];
  isMemberAccess: boolean;
}

const PYTHON_DECLARATION_NAME_RE = /^\s*(?:async\s+)?(?:def|class)\s+[A-Za-z_][A-Za-z0-9_]*$/;

function scoreCompletion(query: string, item: CompletionItem, forceManual: boolean): number | null {
  if (!query) return 100;
  const qLower = query.toLowerCase();
  const label = item.label;
  const labelLower = label.toLowerCase();

  // Exact match: keep if it expands into a richer snippet/call (e.g. `class`, `def`, `print`) or manual Ctrl+Space
  if (labelLower === qLower) {
    if (item.insertText.trim() !== query) return 2000;
    return forceManual ? 1800 : null;
  }

  // Strong priority for true prefix matches (case-sensitive then case-insensitive)
  if (label.startsWith(query)) {
    return 1500 - Math.min(200, label.length - query.length);
  }
  if (labelLower.startsWith(qLower)) {
    return 1250 - Math.min(200, label.length - query.length);
  }

  // Only allow non-prefix fuzzy/substring hits when query has >= 3 chars OR user explicitly pressed Ctrl+Space
  // Also prevent typing `class` or `def` from showing noisy `@dataclass` / `dataclasses` unless query starts with `@` or `dat`
  if (!forceManual && !query.startsWith('@') && label.startsWith('@')) {
    return null;
  }

  const subIdx = labelLower.indexOf(qLower);
  if (subIdx > 0) {
    // Allow snake_case/camelCase word-boundary hits (e.g. `text` matching `read_text`), reject mid-word noise on keywords
    const prevCh = label[subIdx - 1];
    const isBoundary = prevCh === '_' || (prevCh === prevCh.toLowerCase() && label[subIdx] === label[subIdx].toUpperCase());
    if (isBoundary) {
      return 650 - subIdx * 4;
    }
    // Suppress mid-word substring matches like `dataclasses` when user typed a keyword prefix like `class`
    if (!forceManual && item.kind === 'module') return null;
    if (!forceManual && query.length >= 4 && ['class', 'def', 'from', 'import', 'return', 'while', 'yield', 'match'].includes(qLower)) {
      return null;
    }
    return 320 - subIdx * 5;
  }

  const fz = fuzzyScore(query, label);
  if (fz === null) return null;
  return forceManual ? Math.min(260, fz) : null;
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

  // Never annoy user with completions while typing the name of a brand-new class or function (`class MyFoo`, `def my_bar`)
  if (language === 'python' && !forceManual && PYTHON_DECLARATION_NAME_RE.test(lineBefore)) {
    return null;
  }

  // 0. JSON settings.json IntelliSense (keys + enum/boolean value completions like VS Code!)
  if (language === 'json') {
    // 0a. Enum / boolean value completion after `"setting.key": "` or `"setting.key": `
    const valQuoteMatch = lineBefore.match(/"([A-Za-z0-9_.]+)"\s*:\s*"([^"]*)$/);
    if (valQuoteMatch) {
      const settingKey = valQuoteMatch[1];
      const prefix = valQuoteMatch[2];
      const schema = getSettingSchemaByKey(settingKey);
      if (schema?.enumValues && schema.enumValues.length > 0) {
        const triggerStart = cursor - prefix.length;
        const pool: CompletionItem[] = schema.enumValues.map((val) => ({
          id: `json_val_${settingKey}_${val}`,
          label: val,
          insertText: val,
          kind: 'property',
          detail: `${schema.label}`,
          documentation: schema.description,
        }));
        const scored = pool
          .map((item) => ({ item, score: scoreCompletion(prefix, item, true) }))
          .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
          .sort((a, b) => b.score - a.score)
          .slice(0, 14)
          .map((x) => x.item);
        if (scored.length > 0) {
          return { triggerStart, query: prefix, items: scored, isMemberAccess: true };
        }
      }
      return null;
    }

    const valBareMatch = lineBefore.match(/"([A-Za-z0-9_.]+)"\s*:\s*([A-Za-z0-9_-]*)$/);
    if (valBareMatch) {
      const settingKey = valBareMatch[1];
      const prefix = valBareMatch[2];
      const schema = getSettingSchemaByKey(settingKey);
      if (schema && (prefix.length >= 1 || forceManual)) {
        const triggerStart = cursor - prefix.length;
        let pool: CompletionItem[] = [];
        if (schema.type === 'boolean') {
          pool = [
            { id: `json_bool_t_${settingKey}`, label: 'true', insertText: 'true', kind: 'keyword', detail: 'boolean', documentation: schema.description },
            { id: `json_bool_f_${settingKey}`, label: 'false', insertText: 'false', kind: 'keyword', detail: 'boolean', documentation: schema.description },
          ];
        } else if (schema.enumValues) {
          pool = schema.enumValues.map((val) => ({
            id: `json_eval_${settingKey}_${val}`,
            label: `"${val}"`,
            insertText: `"${val}"`,
            kind: 'property',
            detail: schema.label,
            documentation: schema.description,
          }));
        }
        const scored = pool
          .map((item) => ({ item, score: scoreCompletion(prefix, item, true) }))
          .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
          .sort((a, b) => b.score - a.score)
          .slice(0, 12)
          .map((x) => x.item);
        if (scored.length > 0) {
          return { triggerStart, query: prefix, items: scored, isMemberAccess: true };
        }
      }
      return null;
    }

    // 0b. Setting key completion inside leading quotes `"editor.fo` or Ctrl+Space on empty line
    const keyMatch = lineBefore.match(/^\s*"([A-Za-z0-9_.]*)$/);
    if (keyMatch && (keyMatch[1].length >= 1 || forceManual)) {
      const prefix = keyMatch[1];
      const triggerStart = cursor - prefix.length;
      const afterCursor = content.slice(cursor, cursor + 2);
      const hasClosingQuote = afterCursor.startsWith('"');
      const pool: CompletionItem[] = SETTINGS_SCHEMA_DOCS.map((doc) => ({
        id: `json_key_${doc.key}`,
        label: doc.key,
        insertText: hasClosingQuote ? doc.key : `${doc.key}": ${doc.defaultValue}`,
        kind: 'property',
        detail: `${doc.category} · ${doc.defaultValue}`,
        documentation: `${doc.description} (Lua: ${doc.luaKey})`,
      }));
      const scored = pool
        .map((item) => ({ item, score: scoreCompletion(prefix, item, true) }))
        .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
        .sort((a, b) => b.score - a.score)
        .slice(0, 14)
        .map((x) => x.item);
      if (scored.length > 0) {
        return { triggerStart, query: prefix, items: scored, isMemberAccess: true };
      }
    }
    return null;
  }

  // 1. Python import-statement completions ("import ma" or "from collections import Co")
  if (language === 'python') {
    const fromImportMatch = lineBefore.match(/^\s*from\s+([A-Za-z0-9_.]+)\s+import\s+(?:.*,\s*)?([A-Za-z0-9_]*)$/);
    if (fromImportMatch) {
      const modName = fromImportMatch[1].split('.').pop()?.toLowerCase() ?? '';
      const prefix = fromImportMatch[2];
      const triggerStart = cursor - prefix.length;
      let pool: CompletionItem[] = PYTHON_TYPE_MEMBERS[modName] ?? [];

      const wsFile = files.find(
        (f) => f.language === 'python' && f.name.replace(/\.py$/i, '').toLowerCase() === modName
      );
      if (wsFile) {
        pool = [...extractBufferSymbols(wsFile.content, 'python', wsFile.path), ...pool];
      }
      const scored = pool
        .map((item) => ({ item, score: scoreCompletion(prefix, item, true) }))
        .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
        .sort((a, b) => b.score - a.score)
        .slice(0, 12)
        .map((x) => x.item);
      if (scored.length > 0) {
        return { triggerStart, query: prefix, items: scored, isMemberAccess: true };
      }
    }

    const importModMatch = lineBefore.match(/^\s*(?:import|from)\s+([A-Za-z0-9_]*)$/);
    if (importModMatch && (importModMatch[1].length >= 1 || forceManual)) {
      const prefix = importModMatch[1];
      const triggerStart = cursor - prefix.length;
      const pyWorkspaceMods: CompletionItem[] = files
        .filter((f) => f.language === 'python')
        .map((f) => {
          const stem = f.name.replace(/\.py$/i, '');
          return {
            id: `imp_ws_${f.id}`,
            label: stem,
            insertText: stem,
            kind: 'module',
            detail: `Workspace · ${f.path}`,
            documentation: `Import symbols from ${f.path}.`,
          };
        });
      const pool = [...pyWorkspaceMods, ...PYTHON_STDLIB_MODULES];
      const scored = pool
        .map((item) => ({ item, score: scoreCompletion(prefix, item, true) }))
        .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
        .sort((a, b) => b.score - a.score)
        .slice(0, 12)
        .map((x) => x.item);
      if (scored.length > 0) {
        return { triggerStart, query: prefix, items: scored, isMemberAccess: true };
      }
    }
  }

  // 2. Member completion after dot (e.g., indexer., Path., self., math., u., vim.opt.)
  const dotMatch = lineBefore.match(/([A-Za-z_][A-Za-z0-9_.]*)\.([A-Za-z0-9_]*)$/);
  if (dotMatch) {
    const rawOwner = dotMatch[1];
    const owner = rawOwner.toLowerCase();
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
      const ownerLastRaw = rawOwner.split('.').pop() ?? '';
      const ownerBase = ownerLastRaw.toLowerCase();
      const bufferClasses = parsePythonClasses(content);
      for (const f of files) {
        if (f.language === 'python' && f.content !== content) {
          const otherClasses = parsePythonClasses(f.content);
          otherClasses.forEach((cls, key) => {
            if (!bufferClasses.has(key)) bufferClasses.set(key, cls);
          });
        }
      }

      if (ownerBase === 'self') {
        const enclosingName = findEnclosingPythonClass(content, cursor);
        const enclosingCls = enclosingName ? bufferClasses.get(enclosingName) : null;
        if (enclosingCls) {
          pool = classMembersToCompletions(enclosingCls, 'self');
        }
        if (pool.length === 0) {
          const seen = new Set<string>();
          const attrRegex = /\bself\.([A-Za-z_][A-Za-z0-9_]*)/g;
          let m: RegExpExecArray | null;
          while ((m = attrRegex.exec(content)) !== null) {
            if (!seen.has(m[1])) {
              seen.add(m[1]);
              pool.push({ id: `self_${m[1]}`, label: m[1], insertText: m[1], kind: 'property', detail: `self.${m[1]}` });
            }
          }
          const defRegex = /^\s+def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(self/gm;
          while ((m = defRegex.exec(content)) !== null) {
            if (!seen.has(m[1]) && !m[1].startsWith('__')) {
              seen.add(m[1]);
              pool.push({ id: `selfm_${m[1]}`, label: m[1], insertText: `${m[1]}()`, cursorBack: 1, kind: 'method', detail: `self.${m[1]}()` });
            }
          }
        }
      } else {
        const varTypes = inferPythonVarTypes(content);
        const inferred = varTypes.get(ownerLastRaw) ?? varTypes.get(ownerBase);

        if (inferred && bufferClasses.has(inferred)) {
          pool = classMembersToCompletions(bufferClasses.get(inferred)!, ownerLastRaw);
        } else if (bufferClasses.has(ownerLastRaw)) {
          pool = classMembersToCompletions(bufferClasses.get(ownerLastRaw)!, ownerLastRaw);
        } else if (inferred && PYTHON_TYPE_MEMBERS[inferred.toLowerCase()]) {
          pool = PYTHON_TYPE_MEMBERS[inferred.toLowerCase()];
        } else if (PYTHON_TYPE_MEMBERS[ownerBase]) {
          pool = PYTHON_TYPE_MEMBERS[ownerBase];
        } else if (ownerBase.endsWith('path') || ownerBase === 'p') {
          pool = PYTHON_TYPE_MEMBERS.path;
        } else {
          const wsMod = files.find(
            (f) => f.language === 'python' && f.name.replace(/\.py$/i, '').toLowerCase() === ownerBase
          );
          pool = wsMod ? extractBufferSymbols(wsMod.content, 'python', wsMod.path) : PYTHON_DEFAULT_MEMBERS;
        }
      }
    } else if (language === 'typescript' || language === 'javascript') {
      const ownerBase = owner.split('.').pop() ?? '';
      pool = TS_JS_MEMBER_POOLS[ownerBase] ?? TS_JS_MEMBER_POOLS.default;
    } else if (language === 'sql') {
      const { tables, aliases } = extractSqlSchemaAndAliases(content, files);
      const resolvedTable = aliases[owner] ?? owner;
      const cols = tables[resolvedTable] ?? ['id', 'name', 'created_at', 'status'];
      pool = cols.map((col) => ({
        id: `sql_col_${owner}_${col}`,
        label: col,
        insertText: col,
        kind: 'property',
        detail: `${resolvedTable}.${col}`,
        documentation: `Column on SQL table "${resolvedTable}".`,
      }));
    }

    const scored = pool
      .map((item) => ({ item, score: scoreCompletion(prefix, item, true) }))
      .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map((x) => x.item);

    if (scored.length > 0) {
      return { triggerStart, query: prefix, items: scored, isMemberAccess: true };
    }
  }

  // 3. Word token completion
  // Suppress automatic code completions when typing inside a string literal (e.g. print('hello'))
  if (!forceManual) {
    let inQuote: string | null = null;
    for (let i = 0; i < lineBefore.length; i++) {
      const ch = lineBefore[i];
      if (ch === '\\' && inQuote) {
        i++;
        continue;
      }
      if (!inQuote && (ch === '"' || ch === "'" || ch === '`')) {
        inQuote = ch;
      } else if (inQuote === ch) {
        inQuote = null;
      }
    }
    if (inQuote) return null;
  }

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
    const workspaceSyms: CompletionItem[] = [];
    for (const f of files) {
      if (f.language === 'python' && f.content !== content) {
        workspaceSyms.push(...extractBufferSymbols(f.content, 'python', f.path));
      }
    }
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
          documentation: `Python module at ${f.path}.`,
        };
      });
    pool = [
      ...PYTHON_KEYWORDS,
      ...bufferSyms,
      ...workspaceSyms,
      ...PYTHON_BUILTINS,
      ...PYTHON_STDLIB_MODULES,
      ...pyFiles,
      ...(activePlugins.has('ms-python.python-snippets') ? PYTHON_PLUGIN_SNIPPETS : []),
    ];
  } else if (language === 'typescript' || language === 'javascript') {
    const workspaceSyms: CompletionItem[] = [];
    for (const f of files) {
      if ((f.language === 'typescript' || f.language === 'javascript') && f.content !== content) {
        workspaceSyms.push(...extractBufferSymbols(f.content, f.language, f.path));
      }
    }
    pool = [...extractBufferSymbols(content, language), ...workspaceSyms, ...TS_JS_COMPLETIONS];
  } else if (language === 'lua') {
    pool = LUA_COMPLETIONS;
  } else if (language === 'css') {
    pool = CSS_COMPLETIONS;
  } else if (language === 'sql') {
    const { tables } = extractSqlSchemaAndAliases(content, files);
    const dynamicTableItems: CompletionItem[] = Object.keys(tables).map((tbl) => ({
      id: `sql_tbl_${tbl}`,
      label: tbl,
      insertText: tbl,
      kind: 'class',
      detail: `Table (${tables[tbl].length} cols)`,
      documentation: `Columns: ${tables[tbl].join(', ')}`,
    }));
    pool = [...dynamicTableItems, ...getSqlCompletions(sqlDialect)];
  } else {
    return null;
  }

  // Deduplicate by label (keep first / highest priority)
  const seen = new Set<string>();
  const deduped = pool.filter((item) => {
    if (seen.has(item.label)) return false;
    seen.add(item.label);
    return true;
  });

  const scored = deduped
    .map((item) => ({ item, score: scoreCompletion(query, item, forceManual) }))
    .filter((x): x is { item: CompletionItem; score: number } => x.score !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((x) => x.item);

  if (scored.length === 0) return null;
  return { triggerStart, query, items: scored, isMemberAccess: false };
}
