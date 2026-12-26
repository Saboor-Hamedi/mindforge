/**
 * @file src/features/tutorials/curriculumData.ts
 * @description Deep, structured, engineering-grade learning curriculum for MF IDE's
 * individual `.doc` namespaces: `python.doc`, `sqlite.doc`, `postgresql.doc`,
 * `sql.doc`, and `neovim.doc`.
 *
 * Each lesson includes learning objectives, syntax-highlighted code blocks,
 * comparison/complexity tables, real-world gotchas, pro tips, and interactive
 * self-check quizzes.
 */
import type { CodeLanguage } from '../../types';
import type { OfficialDocNamespaceId } from './tutorialFetcher';

export type LessonLevel = 'Core' | 'Intermediate' | 'Deep Dive';

export type CurriculumBlock =
  | { kind: 'text'; body: string }
  | { kind: 'code'; language: CodeLanguage; filename?: string; code: string; caption?: string }
  | { kind: 'bullets'; items: Array<{ lead: string; detail: string }> }
  | { kind: 'table'; headers: string[]; rows: string[][] }
  | { kind: 'gotcha'; title: string; body: string }
  | { kind: 'tip'; title: string; body: string };

export interface CurriculumSection {
  id: string;
  heading: string;
  blocks: CurriculumBlock[];
}

export interface CurriculumQuiz {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface CurriculumLesson {
  id: string;
  docId: OfficialDocNamespaceId;
  title: string;
  subtitle: string;
  level: LessonLevel;
  readTime: string;
  objectives: string[];
  sections: CurriculumSection[];
  quiz?: CurriculumQuiz;
}

export const CURRICULUM_LESSONS: CurriculumLesson[] = [
  // ═══════════════════════════════════════════════════════════════════════════
  //  PYTHON.DOC
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: 'py-data-model',
    docId: 'python.doc',
    title: 'Data Model & Mutability',
    subtitle: 'References vs values, shallow vs deep copies, hashing, and Big-O container tradeoffs.',
    level: 'Core',
    readTime: '6 min',
    objectives: [
      'Explain why mutating a list alias changes both variables',
      'Choose between list, tuple, dict, and set using time complexity',
      'Avoid the mutable default argument bug (Ruff B006)',
    ],
    sections: [
      {
        id: 'py-refs',
        heading: 'Everything Is an Object Reference',
        blocks: [
          {
            kind: 'text',
            body: 'In Python, variable names are labels bound to objects in memory—not typed boxes. Assignment (`b = a`) never copies data; it creates a second reference to the same object.',
          },
          {
            kind: 'code',
            language: 'python',
            filename: 'references.py',
            code: `a = [1, 2, 3]
b = a                # Same list object in memory!
b.append(4)
print(a)             # [1, 2, 3, 4]
print(a is b)        # True  (identity check)

# Safe independent copies
shallow = a.copy()   # New outer list (inner nested dicts/lists still shared)
import copy
deep = copy.deepcopy(a)  # Completely independent recursive copy`,
          },
          {
            kind: 'gotcha',
            title: 'Mutable Default Arguments (B006)',
            body: 'Default arguments are evaluated ONCE when `def` runs—not on every call. Using `def add(item, target=[]):` shares the same list across every caller. Always default to `None` and allocate inside the function body.',
          },
          {
            kind: 'code',
            language: 'python',
            filename: 'default_args_fix.py',
            code: `# BAD: shared state across calls!
def bad_append(x: int, items: list[int] = []) -> list[int]:
    items.append(x)
    return items

# GOOD: fresh list per call
def safe_append(x: int, items: list[int] | None = None) -> list[int]:
    out = [] if items is None else items
    out.append(x)
    return out`,
          },
        ],
      },
      {
        id: 'py-complexity',
        heading: 'Container Performance (Big-O Cheat Sheet)',
        blocks: [
          {
            kind: 'text',
            body: 'Picking the right built-in container often turns a slow O(n²) script into an instant O(n) pass.',
          },
          {
            kind: 'table',
            headers: ['Container', 'Ordered', 'Mutable', 'Lookup (x in c)', 'Append / Insert', 'Best For'],
            rows: [
              ['list', 'Yes', 'Yes', 'O(n)', 'O(1) append / O(n) insert(0)', 'Sequential items, stacks'],
              ['tuple', 'Yes', 'No', 'O(n)', 'Immutable', 'Fixed records, dict keys'],
              ['dict', 'Yes (3.7+)', 'Yes', 'O(1) avg', 'O(1) avg', 'Key-value maps, caching'],
              ['set', 'No', 'Yes', 'O(1) avg', 'O(1) avg', 'Deduplication, membership'],
              ['deque', 'Yes', 'Yes', 'O(n)', 'O(1) both ends', 'Queues, sliding windows'],
            ],
          },
          {
            kind: 'tip',
            title: 'Convert Lookup Lists to Sets',
            body: 'If you check `if user_id in blocked_ids:` inside a loop over 100,000 rows, making `blocked_ids = set(...)` reduces total lookups from 100,000 × N to O(1) per row.',
          },
        ],
      },
    ],
    quiz: {
      question: 'Why does `def log(msg, buf=[]): buf.append(msg); return buf` cause subtle bugs?',
      options: [
        'Python lists cannot be returned from functions',
        'Default arguments are created once at function definition time and reused across calls',
        'Append mutates the string instead of the list',
      ],
      correctIndex: 1,
      explanation: 'Python evaluates default parameter expressions when executing `def`, so every call without an explicit `buf` mutates the exact same list object.',
    },
  },
  {
    id: 'py-functions-typing',
    docId: 'python.doc',
    title: 'Functions, Type Hints & Dataclasses',
    subtitle: 'Clean APIs with *args/**kwargs, comprehensions, type annotations, and dataclasses.',
    level: 'Intermediate',
    readTime: '7 min',
    objectives: [
      'Write self-documenting typed functions using modern Python 3.10+ unions',
      'Model structured records cleanly with @dataclass(frozen=True, slots=True)',
      'Replace verbose accumulator loops with readable comprehensions and generators',
    ],
    sections: [
      {
        id: 'py-dataclasses',
        heading: 'Modern @dataclass Design',
        blocks: [
          {
            kind: 'text',
            body: 'Using `frozen=True` makes data objects immutable and hashable (safe as dict keys), while `slots=True` eliminates the per-instance `__dict__`, cutting memory usage and speeding up attribute access.',
          },
          {
            kind: 'code',
            language: 'python',
            filename: 'models.py',
            code: `from dataclasses import dataclass, field
from typing import Iterable

@dataclass(frozen=True, slots=True)
class User:
    id: int
    email: str
    roles: tuple[str, ...] = field(default_factory=tuple)

    @property
    def is_admin(self) -> bool:
        return "admin" in self.roles

def active_emails(users: Iterable[User]) -> list[str]:
    return [u.email.lower() for u in users if "@" in u.email]`,
          },
          {
            kind: 'bullets',
            items: [
              { lead: 'Generator expressions', detail: 'Use `(x * x for x in big)` instead of `[x * x for x in big]` to stream values lazily with O(1) memory.' },
              { lead: 'Keyword-only arguments', detail: 'Add `*` in `def query(sql: str, *, timeout: float = 5.0):` to prevent callers from mixing up positional flags.' },
              { lead: 'Unpacking', detail: '`first, *middle, last = items` extracts boundaries cleanly without manual index math.' },
            ],
          },
        ],
      },
      {
        id: 'py-errors',
        heading: 'Exceptions & Context Managers',
        blocks: [
          {
            kind: 'code',
            language: 'python',
            filename: 'errors.py',
            code: `from pathlib import Path

def read_config(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8")
    except FileNotFoundError as exc:
        raise RuntimeError(f"Missing config file: {path}") from exc
    # Never write bare except: — it swallows KeyboardInterrupt & SystemExit!`,
          },
        ],
      },
    ],
  },
  {
    id: 'py-fastapi-async',
    docId: 'python.doc',
    title: 'FastAPI, Async & Uvicorn',
    subtitle: 'Build typed REST APIs, validate payloads with Pydantic, and run/stop live servers in MF IDE.',
    level: 'Deep Dive',
    readTime: '9 min',
    objectives: [
      'Understand async def vs def endpoints in FastAPI (event loop vs threadpool)',
      'Validate request/response models cleanly with Pydantic',
      'Run and stop FastAPI/Uvicorn cleanly right inside MF IDE Terminal',
    ],
    sections: [
      {
        id: 'py-fastapi-app',
        heading: 'Production FastAPI Starter',
        blocks: [
          {
            kind: 'text',
            body: 'MF IDE streams Python stdout/stderr in real time (`PYTHONUNBUFFERED=1`), so running a FastAPI script prints Uvicorn logs live and clicking **Stop** terminates the entire process tree (releasing the port).',
          },
          {
            kind: 'code',
            language: 'python',
            filename: 'main.py',
            code: `from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
import uvicorn

app = FastAPI(title="MindForge API")

class ItemIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    price: float = Field(gt=0)

DB: dict[int, ItemIn] = {}

@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}

@app.post("/items/{item_id}", status_code=201)
def create_item(item_id: int, item: ItemIn) -> ItemIn:
    if item_id in DB:
        raise HTTPException(status_code=409, detail="Item already exists")
    DB[item_id] = item
    return item

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)`,
          },
          {
            kind: 'gotcha',
            title: 'async def vs def in FastAPI',
            body: 'Calling blocking libraries (`time.sleep`, sync `psycopg2`, `requests.get`) inside an `async def` route FREEZES the entire event loop for every user. Use plain `def` for blocking I/O (FastAPI runs it in a threadpool) or use true async drivers (`asyncpg`, `httpx.AsyncClient`).',
          },
        ],
      },
    ],
    quiz: {
      question: 'You have a FastAPI endpoint using synchronous `requests.get()`. How should you declare it?',
      options: [
        'async def endpoint(): — async is always faster',
        'def endpoint(): — FastAPI offloads sync routes to a worker threadpool',
        'Wrap it in a while True loop',
      ],
      correctIndex: 1,
      explanation: 'Synchronous blocking calls inside `async def` block the main event loop. Using `def` lets FastAPI run the blocking call safely on a threadpool.',
    },
  },

  // ═══════════════════════════════════════════════════════════════════════════
  //  SQLITE.DOC
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: 'sqlite-wal-concurrency',
    docId: 'sqlite.doc',
    title: 'Architecture, WAL & PRAGMAs',
    subtitle: 'Tune SQLite for high-throughput concurrent reads, crash safety, and foreign keys.',
    level: 'Core',
    readTime: '7 min',
    objectives: [
      'Enable WAL mode so readers never block writers',
      'Enforce real foreign key integrity on every connection',
      'Avoid SQLITE_BUSY errors with busy_timeout and short transactions',
    ],
    sections: [
      {
        id: 'sqlite-pragmas',
        heading: 'Production Connection PRAGMAs',
        blocks: [
          {
            kind: 'text',
            body: 'Out of the box, SQLite uses conservative defaults (`DELETE` journal mode, foreign keys OFF!). Always run these four PRAGMAs on every new connection.',
          },
          {
            kind: 'code',
            language: 'sql',
            filename: 'init_pragmas.sql',
            code: `PRAGMA journal_mode = WAL;       -- Concurrent readers + 1 writer
PRAGMA synchronous = NORMAL;     -- Fast & crash-safe with WAL
PRAGMA foreign_keys = ON;        -- Disabled by default in SQLite!
PRAGMA busy_timeout = 5000;      -- Wait up to 5s instead of failing SQLITE_BUSY
PRAGMA cache_size = -64000;      -- 64 MB page cache in RAM`,
          },
          {
            kind: 'table',
            headers: ['PRAGMA', 'Default', 'Recommended', 'Why It Matters'],
            rows: [
              ['journal_mode', 'DELETE', 'WAL', 'Allows readers while writing; dramatically faster'],
              ['foreign_keys', 'OFF (0)', 'ON (1)', 'Without this, ON DELETE CASCADE never runs'],
              ['synchronous', 'FULL', 'NORMAL (with WAL)', 'Avoids fsync on every single commit'],
              ['busy_timeout', '0 ms', '5000 ms', 'Prevents instant SQLITE_BUSY under write spikes'],
            ],
          },
          {
            kind: 'gotcha',
            title: 'Foreign Keys Are Per-Connection',
            body: 'Setting `PRAGMA foreign_keys = ON;` does NOT persist inside the `.db` file header. You must execute it every time your app opens a connection (e.g., on startup in Rust `rusqlite`, Python `sqlite3`, or Node `node:sqlite`).',
          },
        ],
      },
    ],
    quiz: {
      question: 'Which statement about SQLite foreign keys is true?',
      options: [
        'Foreign keys are enabled globally once after CREATE TABLE',
        'PRAGMA foreign_keys = ON must be run on every database connection',
        'SQLite does not support ON DELETE CASCADE',
      ],
      correctIndex: 1,
      explanation: 'SQLite defaults to `foreign_keys = OFF` per connection for legacy compatibility, so every opened connection must opt in.',
    },
  },
  {
    id: 'sqlite-fts5',
    docId: 'sqlite.doc',
    title: 'FTS5 Search & BM25 Ranking',
    subtitle: 'Build sub-millisecond full-text search with porter stemming, snippets, and triggers.',
    level: 'Deep Dive',
    readTime: '8 min',
    objectives: [
      'Create an FTS5 virtual table with porter unicode61 tokenization',
      'Rank results accurately using bm25() and highlight excerpts with snippet()',
      'Sanitize user queries to prevent FTS5 syntax errors',
    ],
    sections: [
      {
        id: 'sqlite-fts5-setup',
        heading: 'External-Content FTS5 Table + Auto-Sync Triggers',
        blocks: [
          {
            kind: 'text',
            body: 'This is the exact pattern MF IDE uses in `~/.mindforge/appData/mindforge_agent.db` to index Agent sessions and `/brain/*.md` documents with instant BM25 ranking.',
          },
          {
            kind: 'code',
            language: 'sql',
            filename: 'fts5_schema.sql',
            code: `CREATE TABLE notes (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL
) STRICT;

CREATE VIRTUAL TABLE notes_fts USING fts5(
  title,
  body,
  content='notes',
  content_rowid='id',
  tokenize='porter unicode61'
);

-- Keep FTS5 automatically synced on INSERT / DELETE / UPDATE
CREATE TRIGGER notes_ai AFTER INSERT ON notes BEGIN
  INSERT INTO notes_fts(rowid, title, body) VALUES (new.id, new.title, new.body);
END;

CREATE TRIGGER notes_ad AFTER DELETE ON notes BEGIN
  INSERT INTO notes_fts(notes_fts, rowid, title, body)
  VALUES ('delete', old.id, old.title, old.body);
END;`,
          },
          {
            kind: 'code',
            language: 'sql',
            filename: 'fts5_query.sql',
            code: `-- Weight title matches 5x higher than body matches!
SELECT
  n.id,
  n.title,
  snippet(notes_fts, 1, '[', ']', '…', 16) AS preview,
  bm25(notes_fts, 5.0, 1.0) AS score
FROM notes_fts
JOIN notes n ON n.id = notes_fts.rowid
WHERE notes_fts MATCH 'sqlite* AND fts5*'
ORDER BY score ASC   -- Lower bm25() = stronger match!
LIMIT 15;`,
          },
          {
            kind: 'tip',
            title: 'Always Sanitize Raw User Input for MATCH',
            body: 'Characters like `-`, `:`, `"`, or unmatched `(` crash `MATCH` with an FTS5 syntax error. Strip punctuation and wrap each token as `"term"*` for safe prefix matching.',
          },
        ],
      },
    ],
  },
  {
    id: 'sqlite-strict-json',
    docId: 'sqlite.doc',
    title: 'STRICT Tables & JSON1',
    subtitle: 'Prevent silent type bugs with STRICT mode and query/index nested JSON cleanly.',
    level: 'Intermediate',
    readTime: '6 min',
    objectives: [
      'Enforce real column types with SQLite 3.37+ STRICT tables',
      'Extract nested JSON fields using ->> and json_extract()',
      'Index JSON attributes via virtual generated columns',
    ],
    sections: [
      {
        id: 'sqlite-json-code',
        heading: 'Typed Schemas + Indexed JSON Extraction',
        blocks: [
          {
            kind: 'code',
            language: 'sql',
            filename: 'strict_json.sql',
            code: `CREATE TABLE agent_events (
  id INTEGER PRIMARY KEY,
  session_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  -- Virtual generated column: zero extra storage until indexed!
  provider TEXT GENERATED ALWAYS AS (payload ->> '$.provider') VIRTUAL
) STRICT;

CREATE INDEX idx_events_provider ON agent_events (provider);

SELECT
  id,
  session_id,
  payload ->> '$.model' AS model,
  json_extract(payload, '$.tokens') AS tokens
FROM agent_events
WHERE provider = 'gemini'
  AND json_extract(payload, '$.tokens') > 500;`,
          },
        ],
      },
    ],
  },

  // ═══════════════════════════════════════════════════════════════════════════
  //  POSTGRESQL.DOC
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: 'pg-cte-windows',
    docId: 'postgresql.doc',
    title: 'CTEs & Window Functions',
    subtitle: 'Master analytics queries with WITH, RANK(), LAG()/LEAD(), and frame clauses.',
    level: 'Intermediate',
    readTime: '8 min',
    objectives: [
      'Distinguish ROW_NUMBER(), RANK(), and DENSE_RANK()',
      'Compute running totals, moving averages, and period-over-period deltas',
      'Structure complex SQL cleanly with readable CTEs',
    ],
    sections: [
      {
        id: 'pg-window-query',
        heading: 'Top-N Per Group + Running Revenue',
        blocks: [
          {
            kind: 'text',
            body: 'Unlike `GROUP BY` (which collapses rows), window functions compute aggregates **across related rows while keeping every individual row intact**.',
          },
          {
            kind: 'code',
            language: 'sql',
            filename: 'windows.sql',
            code: `WITH ranked_sales AS (
  SELECT
    region,
    rep,
    sale_date,
    amount,
    ROW_NUMBER() OVER (PARTITION BY region ORDER BY amount DESC) AS rn,
    SUM(amount) OVER (
      PARTITION BY region
      ORDER BY sale_date
      ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) AS running_total,
    amount - LAG(amount) OVER (PARTITION BY rep ORDER BY sale_date) AS delta_vs_prev
  FROM sales
)
SELECT region, rep, amount, running_total, delta_vs_prev
FROM ranked_sales
WHERE rn <= 3
ORDER BY region, rn;`,
          },
          {
            kind: 'table',
            headers: ['Function', 'On Ties (100, 100, 90)', 'Use Case'],
            rows: [
              ['ROW_NUMBER()', '1, 2, 3', 'Strict Top-1 / pagination / deduplication'],
              ['RANK()', '1, 1, 3', 'Leaderboards with Olympic gaps'],
              ['DENSE_RANK()', '1, 1, 2', 'Distinct salary/score tiers without gaps'],
              ['LAG() / LEAD()', 'Previous / Next row', 'Growth deltas, sessionization, streaks'],
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'pg-indexes-explain',
    docId: 'postgresql.doc',
    title: 'Index Types & EXPLAIN ANALYZE',
    subtitle: 'Pick B-Tree, GIN, GiST, or BRIN indexes and read PostgreSQL execution plans.',
    level: 'Deep Dive',
    readTime: '9 min',
    objectives: [
      'Choose the right PostgreSQL index type for JSONB, arrays, ranges, and timestamps',
      'Spot Seq Scan bottlenecks and buffer cache misses with EXPLAIN (ANALYZE, BUFFERS)',
      'Create partial and covering indexes to shrink disk & RAM footprint',
    ],
    sections: [
      {
        id: 'pg-index-matrix',
        heading: 'Choosing the Right PostgreSQL Index',
        blocks: [
          {
            kind: 'table',
            headers: ['Index Type', 'Best For', 'Operators / Example'],
            rows: [
              ['B-Tree (default)', 'Equality, ranges, sorting, UNIQUE', '=, <, >, BETWEEN, ORDER BY'],
              ['GIN', 'JSONB, arrays, full-text tsvector', '@>, ?, &&, @@'],
              ['GiST', 'Geo points, ranges, nearest neighbor', '&&, <->, @>'],
              ['BRIN', 'Huge append-only time-series tables', 'created_at ranges (tiny size!)'],
            ],
          },
          {
            kind: 'code',
            language: 'sql',
            filename: 'pg_indexes.sql',
            code: `-- Partial index: only index active unpaid orders (10x smaller & faster)
CREATE INDEX idx_orders_open
  ON orders (user_id, created_at DESC)
  WHERE status = 'open';

-- Covering index (Index-Only Scan — zero heap lookup!)
CREATE INDEX idx_users_email_cover
  ON users (email) INCLUDE (name, role);

-- Inspect real runtime & cache hits
EXPLAIN (ANALYZE, BUFFERS)
SELECT name, role FROM users WHERE email = 'dev@mindforge.dev';`,
          },
          {
            kind: 'gotcha',
            title: 'Seq Scan Is Not Always Bad',
            body: 'For small tables (< ~1,000 rows) or queries reading > 15–20% of a table, PostgreSQL intentionally prefers a sequential scan because it is faster than jumping back and forth between index and heap pages.',
          },
        ],
      },
    ],
  },

  // ═══════════════════════════════════════════════════════════════════════════
  //  SQL.DOC
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: 'sql-execution-order',
    docId: 'sql.doc',
    title: 'Execution Order & Composite Indexes',
    subtitle: 'Why WHERE cannot use SELECT aliases, and the ESR rule for fast indexes.',
    level: 'Core',
    readTime: '6 min',
    objectives: [
      'Memorize SQL logical execution order (FROM → WHERE → GROUP BY → HAVING → SELECT → ORDER BY)',
      'Apply the ESR rule (Equality, Sort, Range) when ordering composite index columns',
      'Spot and fix NOT IN with NULLs and non-sargable predicates',
    ],
    sections: [
      {
        id: 'sql-order',
        heading: 'Logical Execution Order vs Written Order',
        blocks: [
          {
            kind: 'table',
            headers: ['Step', 'Clause', 'What Happens'],
            rows: [
              ['1', 'FROM / JOIN', 'Load tables and combine rows via join conditions'],
              ['2', 'WHERE', 'Filter individual rows (before grouping!)'],
              ['3', 'GROUP BY', 'Bucket surviving rows by group keys'],
              ['4', 'HAVING', 'Filter entire groups using aggregates'],
              ['5', 'SELECT', 'Compute expressions, aliases & window functions'],
              ['6', 'ORDER BY', 'Sort final result set'],
              ['7', 'LIMIT / OFFSET', 'Trim output rows'],
            ],
          },
          {
            kind: 'code',
            language: 'sql',
            filename: 'esr_rule.sql',
            code: `-- ESR Rule: Equality -> Sort -> Range
-- Query:
SELECT id, total
FROM orders
WHERE status = 'paid'             -- (E) Equality first
  AND created_at >= '2026-01-01'  -- (R) Range last
ORDER BY customer_id ASC;         -- (S) Sort between E and R

-- Optimal composite index:
CREATE INDEX idx_orders_esr ON orders (status, customer_id, created_at);`,
          },
          {
            kind: 'gotcha',
            title: 'Never Use NOT IN With Nullable Subqueries',
            body: 'If the subquery returns even a SINGLE `NULL`, `WHERE id NOT IN (SELECT user_id FROM bans)` evaluates to `UNKNOWN` and returns **zero rows**! Always use `NOT EXISTS` instead.',
          },
        ],
      },
    ],
    quiz: {
      question: 'Why does `WHERE email_lower = ...` fail if `email_lower` is an alias defined in `SELECT`?',
      options: [
        'SQL executes WHERE before SELECT, so the alias does not exist yet',
        'String aliases are only supported in ORDER BY',
        'Aliases cannot contain underscores',
      ],
      correctIndex: 0,
      explanation: 'In SQL logical execution order, `FROM` and `WHERE` run before `SELECT` evaluates expressions and aliases.',
    },
  },

  // ═══════════════════════════════════════════════════════════════════════════
  //  NEOVIM.DOC
  // ═══════════════════════════════════════════════════════════════════════════
  {
    id: 'nvim-grammar',
    docId: 'neovim.doc',
    title: 'Modal Grammar & Precision Motions',
    subtitle: 'Think in [count][operator][motion|text-object] instead of memorizing isolated shortcuts.',
    level: 'Core',
    readTime: '7 min',
    objectives: [
      'Compose operators (d, c, y, >, <) with motions and text objects fluently',
      'Navigate files effortlessly using counts (3j, 15G), WORD motions (W/B/E), and f/t + ;/,',
      'Use marks, macros, and undo cleanly across Insert and Normal modes',
    ],
    sections: [
      {
        id: 'nvim-formula',
        heading: 'The One Formula Behind Everything in Neovim',
        blocks: [
          {
            kind: 'text',
            body: 'Almost every powerful edit in Neovim follows one simple grammar: **`[count] [operator] [motion or text-object]`**.',
          },
          {
            kind: 'table',
            headers: ['Command', 'Breakdown', 'Result'],
            rows: [
              ['3j / 5k', 'count + motion', 'Jump 3 lines down / 5 lines up'],
              ['2dd', 'count + line operator', 'Delete 2 lines immediately'],
              ['ci"', 'change + inner quote', 'Clear inside quotes & enter Insert mode'],
              ['da(', 'delete + around parens', 'Delete parentheses and everything inside'],
              ['dG / dgg', 'delete + EOF / BOF', 'Delete to bottom or top of file'],
              ['d%', 'delete + match bracket', 'Delete through the matching () [] {}'],
              ['f( then ;', 'find + repeat', 'Jump to next ( on line, repeat with ; / ,'],
              ['3>>', 'count + indent', 'Indent current 3 lines right'],
            ],
          },
          {
            kind: 'code',
            language: 'lua',
            filename: '.mindforge/init.lua',
            code: `-- Minimal, clean MF IDE init.lua (applied ONLY when you press Ctrl+S / :w!)
local opt = vim.opt
local map = vim.keymap.set

vim.g.mapleader = " "
opt.number = true
opt.relativenumber = true
opt.twilight = false          -- Keep all lines bright (especially during ggVG)
opt.guifont = "JetBrains Mono:h14"

map("n", "<leader>w", ":w", { desc = "Save buffer" })
map("n", "<leader>r", ":run", { desc = "Run Python / SQL / JS" })
map("n", "<leader>t", ":term", { desc = "Toggle terminal" })`,
          },
          {
            kind: 'tip',
            title: 'Save-Only Config Safety',
            body: 'Typing in `.mindforge/init.lua` validates syntax live in the gutter without breaking your editor mid-edit. Your changes take effect strictly when you save (`Ctrl+S`, `:w`, or `:source`).',
          },
        ],
      },
    ],
  },
];
