/**
 * @file src/features/tutorials/tutorialFetcher.ts
 * @description Free, zero-API-key live tutorial fetcher for Neovim (:Tutor),
 * Python (CPython official docs), and SQL / PostgreSQL (official PostgreSQL docs),
 * with localStorage caching and rich offline practice fallbacks.
 */

export type TutorialTrackId = 'neovim' | 'python' | 'sql' | 'postgresql' | 'sqlite';

export type OfficialDocNamespaceId =
  | 'neovim.doc'
  | 'python.doc'
  | 'postgresql.doc'
  | 'sql.doc'
  | 'sqlite.doc';

export interface OfficialDocNamespace {
  id: OfficialDocNamespaceId;
  track: TutorialTrackId;
  label: string;
  tagline: string;
  sourceLabel: string;
  accentColor: string;
  monogram: string;
}

export const OFFICIAL_DOC_NAMESPACES: OfficialDocNamespace[] = [
  {
    id: 'neovim.doc',
    track: 'neovim',
    label: 'neovim.doc',
    tagline: 'Official Neovim :Tutor & modal editing reference',
    sourceLabel: 'neovim/neovim (GitHub)',
    accentColor: '#10B981',
    monogram: 'Nv',
  },
  {
    id: 'python.doc',
    track: 'python',
    label: 'python.doc',
    tagline: 'Official Python 3 CPython tutorial & standard patterns',
    sourceLabel: 'python/cpython (Official Docs)',
    accentColor: '#3B82F6',
    monogram: 'Py',
  },
  {
    id: 'postgresql.doc',
    track: 'postgresql',
    label: 'postgresql.doc',
    tagline: 'Official PostgreSQL SQL language, joins & window functions',
    sourceLabel: 'postgres/postgres (Official Docs)',
    accentColor: '#6366F1',
    monogram: 'PG',
  },
  {
    id: 'sql.doc',
    track: 'sql',
    label: 'sql.doc',
    tagline: 'SQL mastery: indexing, CTEs & query optimization',
    sourceLabel: 'Online + Offline SQL Reference',
    accentColor: '#0EA5E9',
    monogram: 'SQ',
  },
  {
    id: 'sqlite.doc',
    track: 'sqlite',
    label: 'sqlite.doc',
    tagline: 'SQLite WAL mode, FTS5 full-text search, BM25 & JSON1',
    sourceLabel: 'SQLite Official / FTS5 Reference',
    accentColor: '#14B8A6',
    monogram: 'SL',
  },
];

export function resolveOfficialDocNamespace(query: string): OfficialDocNamespace | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const normalized = q.endsWith('.doc') ? q : `${q}.doc`;
  return (
    OFFICIAL_DOC_NAMESPACES.find((ns) => ns.id === normalized || ns.track === q) ??
    OFFICIAL_DOC_NAMESPACES.find((ns) => ns.id.startsWith(q)) ??
    null
  );
}

export interface TutorialLessonMeta {
  id: string;
  track: TutorialTrackId;
  title: string;
  subtitle: string;
  sourceLabel: string;
  sourceUrl: string;
  format: 'neovim-tutor' | 'rst' | 'sgml' | 'markdown';
  practiceFilePath: string;
  practiceStarterCode: string;
  fallbackMarkdown: string;
}

export interface LoadedTutorialLesson {
  meta: TutorialLessonMeta;
  markdown: string;
  source: 'live' | 'cache' | 'offline';
  fetchedAt: string;
}

const CACHE_KEY = 'mf_tutorials_cache_v1';
const CACHE_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours

interface CachedEntry {
  markdown: string;
  fetchedAt: string;
}

function readCache(): Record<string, CachedEntry> {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, CachedEntry>) : {};
  } catch {
    return {};
  }
}

function writeCache(id: string, markdown: string): void {
  try {
    const map = readCache();
    map[id] = { markdown, fetchedAt: new Date().toISOString() };
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

/** Convert Neovim's official `.tutor` markup into clean readable Markdown. */
export function convertNeovimTutorToMarkdown(raw: string): string {
  const cleaned = raw
    .replace(/\r\n/g, '\n')
    // Strip tutor header directives
    .replace(/^#\s*vim:.*$/gm, '')
    // Convert {normal}, {cmd}, {key} inline markers to code spans
    .replace(/\{([^}\n]{1,40})\}/g, '`$1`')
    // Convert ~~~ code fences or indented practice blocks
    .replace(/^~~~\s*$/gm, '```')
    // Clean up lesson dividers
    .replace(/^={10,}$/gm, '---')
    .replace(/^-{10,}$/gm, '---');
  return cleaned.trim().slice(0, 32_000);
}

/** Convert CPython Sphinx `.rst` tutorial chapters into clean Markdown. */
export function convertRstToMarkdown(raw: string): string {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inCodeBlock = false;
  let codeIndent = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const next = lines[i + 1] ?? '';

    // Skip Sphinx cross-ref targets like `.. _tut-intro:`
    if (/^\.\.\s+_[^:]+:\s*$/.test(line)) continue;
    if (/^\.\.\s+(sectionauthor|index|seealso|note|warning|versionadded)::/i.test(line)) {
      const label = line.match(/^\.\.\s+(\w+)::/i)?.[1] ?? 'Note';
      if (label.toLowerCase() === 'note' || label.toLowerCase() === 'warning') {
        out.push(`> **${label.toUpperCase()}**:`);
      }
      continue;
    }

    // Code block directive `.. code-block:: python` or `::`
    if (/^\.\.\s+code-block::/i.test(line) || /::\s*$/.test(line)) {
      const textBefore = line.replace(/^\.\.\s+code-block::.*$/i, '').replace(/::\s*$/, ':').trim();
      if (textBefore) out.push(textBefore);
      if (!inCodeBlock) {
        out.push('```python');
        inCodeBlock = true;
        codeIndent = 0;
      }
      continue;
    }

    if (inCodeBlock) {
      if (line.trim() === '') {
        out.push('');
        continue;
      }
      const indent = line.match(/^[ \t]*/)?.[0].length ?? 0;
      if (codeIndent === 0 && indent > 0) codeIndent = indent;
      if (indent > 0) {
        out.push(line.slice(Math.min(indent, codeIndent)));
        continue;
      } else {
        out.push('```');
        inCodeBlock = false;
      }
    }

    // RST underlined headings (===, ---, ~~~, ^^^)
    if (line.trim() && /^[=\-~^*+]{3,}$/.test(next.trim()) && next.trim().length >= Math.min(3, line.trim().length)) {
      const ch = next.trim()[0];
      const level = ch === '=' || ch === '*' ? '##' : ch === '-' ? '###' : '####';
      out.push(`${level} ${line.trim()}`);
      i++;
      continue;
    }

    // Clean inline Sphinx roles like :func:`len`, :keyword:`for`, ``code``
    const cleanedLine = line
      .replace(/:(?:func|class|meth|mod|keyword|ref|term|exc|const|data|pep|file):`~?([^`]+)`/g, '`$1`')
      .replace(/``([^`]+)``/g, '`$1`');
    out.push(cleanedLine);
  }

  if (inCodeBlock) out.push('```');
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 28_000);
}

/** Convert PostgreSQL DocBook `.sgml` tutorial files into clean Markdown. */
export function convertSgmlToMarkdown(raw: string): string {
  const s = raw
    .replace(/\r\n/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<indexterm[\s\S]*?<\/indexterm>/gi, '')
    .replace(/<title>([\s\S]*?)<\/title>/gi, '\n\n## $1\n\n')
    .replace(/<(?:programlisting|screen)>([\s\S]*?)<\/(?:programlisting|screen)>/gi, (_m, code: string) => {
      const cleanCode = code
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .trim();
      return `\n\`\`\`sql\n${cleanCode}\n\`\`\`\n`;
    })
    .replace(/<(?:literal|command|type|function|varname|filename)>([\s\S]*?)<\/(?:literal|command|type|function|varname|filename)>/gi, '`$1`')
    .replace(/<emphasis>([\s\S]*?)<\/emphasis>/gi, '*$1*')
    .replace(/<para>/gi, '\n\n')
    .replace(/<\/para>/gi, '\n')
    .replace(/<listitem>/gi, '\n- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return s.slice(0, 28_000);
}

export const TUTORIAL_LESSONS: TutorialLessonMeta[] = [
  // ── NEOVIM ──────────────────────────────────────────────────────────────────
  {
    id: 'neovim-tutor',
    track: 'neovim',
    title: 'Neovim Official :Tutor (Lesson 1–7)',
    subtitle: 'Official Neovim interactive beginner tutorial fetched live from neovim/neovim',
    sourceLabel: 'neovim/neovim (GitHub)',
    sourceUrl: 'https://raw.githubusercontent.com/neovim/neovim/master/runtime/tutor/en/vim-01-beginner.tutor',
    format: 'neovim-tutor',
    practiceFilePath: 'tutorials/neovim-tutor.txt',
    practiceStarterCode: `===============================================================================
     W E L C O M E   T O   M F   I D E   N E O V I M   T U T O R
===============================================================================

Practice EVERY motion live right inside this buffer!
Tip: Switch to Neovim mode (bottom status bar or :mode vim) and press Esc.

--- LESSON 1: MOVING THE CURSOR (h j k l + counts) ----------------------------
  Try:  3j   (move down 3 lines)     2k   (move up 2 lines)
        w    (next word)             b    (previous word)
        W    (next WORD)             e    (end of word)
        0    (start of line)         ^    (first non-blank)      $ (end of line)
        gg   (top of file)           G    (bottom of file)       15G (line 15)

---> Practice moving along this line: alpha_one beta.two gamma_three delta_four

--- LESSON 2: DELETING & CHANGING (x, dw, dd, 2dd, cw, ciw, ci") --------------
  1. Delete the extra letters with x:
---> Thhiss liinee haas exxtraa chharacters.

  2. Delete the extra words with dw:
---> There are some EXTRA WRONG words in this sentence.

  3. Change inside quotes with ci" (put cursor inside quotes, type ci"hello<Esc>):
---> greeting = "replace_this_entire_string"

  4. Delete 2 lines at once with 2dd, then undo with u and redo with Ctrl+R:
---> Delete me line 1
---> Delete me line 2

--- LESSON 3: FIND, MATCH, VISUAL & INDENT (f, ;, %, V, >>, J) ----------------
  1. Jump to 'z' with fz, repeat with ;, reverse with ,:
---> find_z_here -> another_z_here -> final_z_here

  2. Put cursor on '(' and press % to jump to matching ')':
---> result = compute((alpha + beta) * (gamma - delta))

  3. Select lines with V + j, indent with >, or join two lines with J:
def hello():
print("indent me with >>")
`,
    fallbackMarkdown: `## Neovim Interactive Tutor

Practice real Neovim motions directly inside MF IDE! Click **Open Practice File** (or run \`:Tutor\`) to launch an editable practice buffer.

### Core Navigation
- \`h\` \`j\` \`k\` \`l\` — Left, Down, Up, Right (prefix with a count like \`5j\` or \`3k\`)
- \`w\` / \`b\` / \`e\` — Next word, previous word, end of word (\`W\` / \`B\` / \`E\` for whitespace-delimited WORDs)
- \`0\` / \`^\` / \`$\` — Start of line, first non-blank, end of line
- \`gg\` / \`G\` / \`<N>G\` — Top of file, bottom of file, jump to line \`N\`
- \`Ctrl+D\` / \`Ctrl+U\` — Half-page down / up
- \`f<c>\` / \`t<c>\` + \`;\` / \`,\` — Find char on line and repeat forward / backward
- \`%\` — Jump to matching bracket \`() [] {}\`

### Operators + Text Objects
- \`dw\`, \`dd\`, \`3dd\`, \`d$\`, \`D\`, \`dG\`, \`dj\` — Delete word, line(s), to EOL, to EOF
- \`cw\`, \`cc\`, \`C\`, \`ciw\`, \`ci"\`, \`ci(\`, \`ca{\` — Change word, line, or inner/around text object
- \`yy\`, \`yw\`, \`yiw\`, \`p\`, \`P\` — Yank & paste
- \`u\` / \`Ctrl+R\` — Multi-level Undo & Redo (works across Insert-mode edits)
- \`>>\` / \`<<\` — Indent / dedent lines (supports counts like \`3>>\` and Visual mode \`>\`)
- \`m<a>\` / \`'<a>\` / \`q<a>\` / \`@<a>\` — Marks & Macros
`,
  },

  // ── PYTHON ──────────────────────────────────────────────────────────────────
  {
    id: 'python-intro',
    track: 'python',
    title: 'Python 1: Informal Introduction',
    subtitle: 'Numbers, strings, slicing, and lists — live from python/cpython official docs',
    sourceLabel: 'python/cpython (Official Docs)',
    sourceUrl: 'https://raw.githubusercontent.com/python/cpython/main/Doc/tutorial/introduction.rst',
    format: 'rst',
    practiceFilePath: 'tutorials/python_01_intro.py',
    practiceStarterCode: `# Python Tutorial 1: Numbers, Strings, Slicing & Lists
# Press F5 or click Run to execute directly in MF IDE!

# 1. Numbers & f-strings
tax = 12.5 / 100
price = 100.50
total = round(price * (1 + tax), 2)
print(f"Total with tax: \${total}")

# 2. String slicing
word = "Python"
print("First two:", word[:2], "| Last two:", word[-2:], "| Reversed:", word[::-1])

# 3. Lists & comprehensions
squares = [n ** 2 for n in range(1, 8)]
print("Squares:", squares)
`,
    fallbackMarkdown: `## Python: An Informal Introduction

### Numbers & Strings
\`\`\`python
tax = 12.5 / 100
price = 100.50
print(round(price * (1 + tax), 2))

word = 'Python'
print(word[0], word[-1], word[2:5])
\`\`\`

### Lists
\`\`\`python
squares = [1, 4, 9, 16, 25]
squares.append(36)
print(squares[-3:])
\`\`\`
`,
  },
  {
    id: 'python-controlflow',
    track: 'python',
    title: 'Python 2: Control Flow & Functions',
    subtitle: 'if/elif, for loops, range(), match, def, *args/**kwargs, lambdas',
    sourceLabel: 'python/cpython (Official Docs)',
    sourceUrl: 'https://raw.githubusercontent.com/python/cpython/main/Doc/tutorial/controlflow.rst',
    format: 'rst',
    practiceFilePath: 'tutorials/python_02_controlflow.py',
    practiceStarterCode: `# Python Tutorial 2: Control Flow & Functions

def fibonacci(limit: int) -> list[int]:
    """Return Fibonacci numbers up to limit."""
    result: list[int] = []
    a, b = 0, 1
    while a < limit:
        result.append(a)
        a, b = b, a + b
    return result

print("Fibonacci(< 100):", fibonacci(100))

# Keyword & default arguments
def greet(name: str, role: str = "Developer") -> str:
    return f"Hello {name} ({role})!"

print(greet("Saboor", role="Systems Engineer"))
`,
    fallbackMarkdown: `## Python: Control Flow Tools

- \`if / elif / else\` branching
- \`for item in iterable:\` with \`enumerate()\` and \`range()\`
- Functions with type hints, default values, \`*args\`, \`**kwargs\`, and \`lambda\`
`,
  },
  {
    id: 'python-datastructures',
    track: 'python',
    title: 'Python 3: Data Structures',
    subtitle: 'Lists, comprehensions, tuples, sets, dicts, and looping techniques',
    sourceLabel: 'python/cpython (Official Docs)',
    sourceUrl: 'https://raw.githubusercontent.com/python/cpython/main/Doc/tutorial/datastructures.rst',
    format: 'rst',
    practiceFilePath: 'tutorials/python_03_datastructures.py',
    practiceStarterCode: `# Python Tutorial 3: Data Structures (List, Set, Dict, Comprehensions)

users = [
    {"name": "Alice", "role": "admin", "score": 95},
    {"name": "Bob", "role": "dev", "score": 88},
    {"name": "Cara", "role": "dev", "score": 92},
]

# Dict comprehension & filtering
dev_scores = {u["name"]: u["score"] for u in users if u["role"] == "dev"}
print("Dev scores:", dev_scores)

# Sets for fast deduplication & intersection
backend = {"python", "sql", "rust", "postgres"}
frontend = {"typescript", "react", "css", "sql"}
print("Shared skills:", backend & frontend)
`,
    fallbackMarkdown: `## Python: Data Structures

Covers list methods, list/dict/set comprehensions, tuple unpacking, \`set\` operations, and \`dict.items()\`.
`,
  },
  {
    id: 'python-classes',
    track: 'python',
    title: 'Python 4: Classes, Dataclasses & Errors',
    subtitle: 'OOP, inheritance, dataclasses, and try/except exception handling',
    sourceLabel: 'python/cpython (Official Docs)',
    sourceUrl: 'https://raw.githubusercontent.com/python/cpython/main/Doc/tutorial/classes.rst',
    format: 'rst',
    practiceFilePath: 'tutorials/python_04_classes.py',
    practiceStarterCode: `# Python Tutorial 4: Classes, Dataclasses & Exceptions
from dataclasses import dataclass

@dataclass
class Task:
    title: str
    done: bool = False

    def complete(self) -> None:
        self.done = True

t = Task("Master Neovim & Python in MF IDE")
t.complete()
print(t)
`,
    fallbackMarkdown: `## Python: Classes & Error Handling

Learn \`class\`, \`__init__\`, \`@dataclass\`, inheritance, and structured \`try / except / finally\` error handling.
`,
  },

  // ── SQL & POSTGRESQL ────────────────────────────────────────────────────────
  {
    id: 'postgres-query',
    track: 'postgresql',
    title: 'PostgreSQL 1: Tables, Queries & Joins',
    subtitle: 'CREATE TABLE, INSERT, SELECT, WHERE, JOIN, GROUP BY — live from postgres/postgres',
    sourceLabel: 'postgres/postgres (Official Docs)',
    sourceUrl: 'https://raw.githubusercontent.com/postgres/postgres/master/doc/src/sgml/query.sgml',
    format: 'sgml',
    practiceFilePath: 'tutorials/postgres_01_queries.sql',
    practiceStarterCode: `-- PostgreSQL & SQL Tutorial 1: Tables, Joins & Aggregations
-- Run directly in MF IDE's SQL runner!

CREATE TABLE departments (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE employees (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  dept_id INTEGER REFERENCES departments(id),
  salary INTEGER NOT NULL
);

INSERT INTO departments (id, name) VALUES
  (1, 'Engineering'),
  (2, 'Design'),
  (3, 'Data');

INSERT INTO employees (id, name, dept_id, salary) VALUES
  (1, 'Alice', 1, 145000),
  (2, 'Bob', 1, 132000),
  (3, 'Cara', 2, 118000),
  (4, 'Dan', 3, 140000);

SELECT d.name AS department,
       COUNT(e.id) AS headcount,
       ROUND(AVG(e.salary), 0) AS avg_salary
FROM departments d
LEFT JOIN employees e ON e.dept_id = d.id
GROUP BY d.name
ORDER BY avg_salary DESC;
`,
    fallbackMarkdown: `## PostgreSQL: The SQL Language (Queries & Joins)

### Creating Tables & Querying
\`\`\`sql
SELECT d.name, COUNT(e.id) AS headcount, AVG(e.salary) AS avg_salary
FROM departments d
LEFT JOIN employees e ON e.dept_id = d.id
GROUP BY d.name
HAVING COUNT(e.id) > 0
ORDER BY avg_salary DESC;
\`\`\`
`,
  },
  {
    id: 'postgres-advanced',
    track: 'postgresql',
    title: 'PostgreSQL 2: Window Functions, Views & Transactions',
    subtitle: 'OVER(), PARTITION BY, RANK(), CTEs, Views, Foreign Keys — live from postgres/postgres',
    sourceLabel: 'postgres/postgres (Official Docs)',
    sourceUrl: 'https://raw.githubusercontent.com/postgres/postgres/master/doc/src/sgml/advanced.sgml',
    format: 'sgml',
    practiceFilePath: 'tutorials/postgres_02_advanced.sql',
    practiceStarterCode: `-- PostgreSQL Tutorial 2: CTEs & Window Functions

CREATE TABLE sales (
  id INTEGER PRIMARY KEY,
  region TEXT NOT NULL,
  rep TEXT NOT NULL,
  amount INTEGER NOT NULL
);

INSERT INTO sales (id, region, rep, amount) VALUES
  (1, 'West', 'Alice', 5200),
  (2, 'West', 'Bob', 4800),
  (3, 'East', 'Cara', 6100),
  (4, 'East', 'Dan', 3900);

WITH ranked AS (
  SELECT
    region,
    rep,
    amount,
    RANK() OVER (PARTITION BY region ORDER BY amount DESC) AS region_rank,
    SUM(amount) OVER (PARTITION BY region) AS region_total
  FROM sales
)
SELECT * FROM ranked ORDER BY region, region_rank;
`,
    fallbackMarkdown: `## PostgreSQL: Advanced Features

- **Views**: \`CREATE VIEW myview AS SELECT ...\`
- **Foreign Keys**: Referential integrity across tables
- **Transactions**: \`BEGIN; ... SAVEPOINT sp1; ... COMMIT;\`
- **Window Functions**: \`SUM(x) OVER (PARTITION BY dept ORDER BY salary DESC)\`, \`RANK()\`, \`ROW_NUMBER()\`
`,
  },
  {
    id: 'sql-indexing-perf',
    track: 'sql',
    title: 'SQL Mastery: Indexing, FTS5 & Query Optimization',
    subtitle: 'B-Tree indexes, composite indexes, EXPLAIN QUERY PLAN, and FTS5 full-text search',
    sourceLabel: 'MF IDE Curated SQL Guide',
    sourceUrl: '',
    format: 'markdown',
    practiceFilePath: 'tutorials/sql_03_indexing.sql',
    practiceStarterCode: `-- SQL Mastery: Indexes & Query Plans

CREATE TABLE articles (
  id INTEGER PRIMARY KEY,
  author TEXT NOT NULL,
  title TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_articles_author_views ON articles (author, views DESC);

INSERT INTO articles (id, author, title, views) VALUES
  (1, 'Alice', 'PostgreSQL Indexing Deep Dive', 12400),
  (2, 'Alice', 'Window Functions in Practice', 8900),
  (3, 'Bob', 'SQLite FTS5 Search Engine', 15300);

SELECT author, title, views
FROM articles
WHERE author = 'Alice'
ORDER BY views DESC;
`,
    fallbackMarkdown: `## SQL Mastery: Indexing & Performance

### 1. Composite Index Column Order (Equality First, Range/Sort Second)
\`\`\`sql
CREATE INDEX idx_orders_user_created ON orders (user_id, created_at DESC);
\`\`\`
Put equality columns (\`WHERE user_id = ?\`) first, and range/sort columns (\`ORDER BY created_at DESC\`) second.

### 2. Inspect Plans with \`EXPLAIN ANALYZE\`
- **PostgreSQL**: \`EXPLAIN (ANALYZE, BUFFERS) SELECT ...\`
- **SQLite**: \`EXPLAIN QUERY PLAN SELECT ...\`
- Look for \`Seq Scan\` on large tables and verify index usage (\`Index Scan\` / \`Index Only Scan\`).

### 3. Avoid Non-Sargable Predicates
- Slow: \`WHERE LOWER(email) = 'a@b.com'\` (unless you have an expression index)
- Fast: \`CREATE INDEX idx_users_lower_email ON users (LOWER(email));\`
`,
  },

  // ── SQLITE (WAL + FTS5 + JSON1) ─────────────────────────────────────────────
  {
    id: 'sqlite-fts5-wal',
    track: 'sqlite',
    title: 'SQLite 1: WAL Mode, FTS5 Search & BM25 Ranking',
    subtitle: 'High-concurrency WAL journaling, FTS5 virtual tables, porter stemming & snippets',
    sourceLabel: 'SQLite WAL & FTS5 Official Reference',
    sourceUrl: '',
    format: 'markdown',
    practiceFilePath: 'tutorials/sqlite_01_fts5.sql',
    practiceStarterCode: `-- SQLite Tutorial 1: Tables, Indexes & FTS5 Full-Text Search
-- Run directly in MF IDE's SQL runner!

CREATE TABLE notes (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL
);

INSERT INTO notes (id, title, body) VALUES
  (1, 'Neovim Motions', 'Use 3j, ciw, f/;, and % to navigate code rapidly.'),
  (2, 'SQLite FTS5', 'FTS5 provides sub-millisecond full-text search with BM25 ranking.'),
  (3, 'PostgreSQL CTEs', 'Common Table Expressions and window functions simplify analytics.');

SELECT id, title, body
FROM notes
WHERE body LIKE '%FTS5%' OR title LIKE '%SQLite%';
`,
    fallbackMarkdown: `## SQLite: WAL Mode, FTS5 Full-Text Search & BM25

### 1. Enable WAL Mode & Foreign Keys
\`\`\`sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
\`\`\`
WAL (Write-Ahead Logging) allows concurrent readers alongside a writer without blocking, and makes crash recovery fast and atomic.

### 2. Create an FTS5 Virtual Table with Porter Stemming
\`\`\`sql
CREATE VIRTUAL TABLE docs_fts USING fts5(
  title,
  content,
  tokenize = 'porter unicode61'
);
\`\`\`

### 3. Query with BM25 Ranking & Highlighted Snippets
\`\`\`sql
SELECT
  title,
  snippet(docs_fts, 1, '[', ']', '…', 18) AS excerpt,
  bm25(docs_fts) AS rank
FROM docs_fts
WHERE docs_fts MATCH 'neovim* AND lsp*'
ORDER BY rank ASC
LIMIT 10;
\`\`\`
Lower \`bm25()\` scores indicate stronger relevance in SQLite FTS5.

### 4. Inspect Execution Plans
\`\`\`sql
EXPLAIN QUERY PLAN
SELECT * FROM notes WHERE title = 'SQLite FTS5';
\`\`\`
`,
  },
  {
    id: 'sqlite-json-schema',
    track: 'sqlite',
    title: 'SQLite 2: Strict Tables, JSON1 & Generated Columns',
    subtitle: 'STRICT typing, json_extract(), ->> operator, and indexed virtual columns',
    sourceLabel: 'SQLite Reference (Offline-Ready)',
    sourceUrl: '',
    format: 'markdown',
    practiceFilePath: 'tutorials/sqlite_02_json.sql',
    practiceStarterCode: `-- SQLite Tutorial 2: Structured Tables & Aggregations

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  msg_count INTEGER NOT NULL DEFAULT 0
);

INSERT INTO sessions (id, title, pinned, msg_count) VALUES
  ('s1', 'Pyright LSP Setup', 1, 8),
  ('s2', 'SQLite FTS5 Design', 1, 12),
  ('s3', 'Neovim Keymaps', 0, 5);

SELECT id, title, msg_count
FROM sessions
ORDER BY pinned DESC, msg_count DESC;
`,
    fallbackMarkdown: `## SQLite: Strict Tables & JSON1 Functions

### 1. \`STRICT\` Tables (SQLite 3.37+)
\`\`\`sql
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  age INTEGER CHECK (age >= 0)
) STRICT;
\`\`\`

### 2. Querying JSON Columns
\`\`\`sql
SELECT
  id,
  payload ->> '$.provider' AS provider,
  payload ->> '$.model' AS model
FROM agent_runs
WHERE json_extract(payload, '$.tokens') > 1000;
\`\`\`

### 3. Indexing JSON Fields via Generated Columns
\`\`\`sql
ALTER TABLE agent_runs
  ADD COLUMN provider TEXT GENERATED ALWAYS AS (payload ->> '$.provider') VIRTUAL;
CREATE INDEX idx_runs_provider ON agent_runs(provider);
\`\`\`
`,
  },
];

export async function loadTutorialLesson(
  lessonId: string,
  opts?: { forceRefresh?: boolean; signal?: AbortSignal }
): Promise<LoadedTutorialLesson> {
  const meta = TUTORIAL_LESSONS.find((l) => l.id === lessonId) ?? TUTORIAL_LESSONS[0];
  const force = Boolean(opts?.forceRefresh);

  if (!meta.sourceUrl) {
    return {
      meta,
      markdown: meta.fallbackMarkdown,
      source: 'offline',
      fetchedAt: new Date().toISOString(),
    };
  }

  if (!force) {
    const cached = readCache()[meta.id];
    if (cached && Date.now() - Date.parse(cached.fetchedAt) < CACHE_TTL_MS) {
      return {
        meta,
        markdown: cached.markdown,
        source: 'cache',
        fetchedAt: cached.fetchedAt,
      };
    }
  }

  try {
    const resp = await fetch(meta.sourceUrl, { signal: opts?.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const raw = await resp.text();
    if (!raw.trim() || raw.trimStart().toLowerCase().startsWith('<!doctype')) {
      throw new Error('Unexpected HTML response');
    }

    let markdown = raw;
    if (meta.format === 'neovim-tutor') markdown = convertNeovimTutorToMarkdown(raw);
    else if (meta.format === 'rst') markdown = convertRstToMarkdown(raw);
    else if (meta.format === 'sgml') markdown = convertSgmlToMarkdown(raw);

    if (markdown.trim().length < 120) {
      throw new Error('Parsed content too short');
    }

    writeCache(meta.id, markdown);
    return {
      meta,
      markdown,
      source: 'live',
      fetchedAt: new Date().toISOString(),
    };
  } catch {
    return {
      meta,
      markdown: meta.fallbackMarkdown,
      source: 'offline',
      fetchedAt: new Date().toISOString(),
    };
  }
}

/** Fetch official Neovim :Tutor text ready to open directly as an editable practice buffer. */
export async function fetchNeovimTutorBuffer(): Promise<{ content: string; source: 'live' | 'offline' }> {
  const meta = TUTORIAL_LESSONS.find((l) => l.id === 'neovim-tutor')!;
  try {
    const resp = await fetch(meta.sourceUrl);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const raw = await resp.text();
    if (!raw.trim() || raw.trimStart().toLowerCase().startsWith('<!doctype')) {
      throw new Error('Invalid tutor payload');
    }
    const clean = raw
      .replace(/\r\n/g, '\n')
      .replace(/^#\s*vim:.*$/gm, '')
      .replace(/\{([^}\n]{1,40})\}/g, '$1');
    return { content: clean.trim(), source: 'live' };
  } catch {
    return { content: meta.practiceStarterCode, source: 'offline' };
  }
}
