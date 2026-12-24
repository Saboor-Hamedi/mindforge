import { Note } from '../types';

const nowIso = new Date().toISOString();

export const SEED_NOTES: Note[] = [
  {
    id: 1,
    topic: 'Sqlite Shell Commands',
    createdAt: nowIso,
    updatedAt: nowIso,
    body: `# Sqlite Shell Commands

**Date:** September 15, 2026

> Lesson 3 of 10. Needs [[Introduction Sqlite]] and [[Installing Sqlite]]. Used by [[Creating Tables Sqlite]], [[Querying Sqlite]], [[Joins Sqlite]], and [[Test note for vim]].

## Open and Query Fast

\`sqlite3\` takes file plus SQL. There is no server login like Postgres, the file path is the whole connection. Two styles cover all homework:

\`\`\`bash
# one-liner from OS shell
sqlite3 shop.db "SELECT date('now');"

# interactive shell
sqlite3 shop.db
# prompt: sqlite>
sqlite> SELECT 1+1;
sqlite> .quit
\`\`\`

One-liners are great for quick checks and scripts. Interactive mode is great for exploring tables from [[Creating Tables Sqlite]] and testing queries for [[Querying Sqlite]].

## Essential Dot-Commands

| Command | Purpose |
|---|---|
| \`.tables\` | List all tables in the current database |
| \`.schema\` | Show CREATE statements for every table |
| \`.headers on\` | Display column names above query output |
| \`.mode box\` | Format results as crisp Unicode tables |

## Practice Checklist

- [x] Verify \`sqlite3 --version\` in terminal (\`Ctrl+J\`)
- [x] Create a sandbox database and inspect \`.schema\`
- [ ] Practice \`JOIN\` queries in [[Joins Sqlite]]
- [ ] Press \`:\` and run \`:scan example.com\` to test WebScan
`,
  },
  {
    id: 2,
    topic: 'Test note for vim',
    createdAt: nowIso,
    updatedAt: nowIso,
    body: `# Test note for vim

Use this sandbox to test MINDFORGE's **Modal Vim Engine** (\`:vim on\` or \`Ctrl+,\` -> Editor Mode).

## Motions & Text Objects

Try placing your cursor inside "quoted text" and pressing \`ci"\` or \`di"\`, or inside (parentheses) and pressing \`vi(\`.

- Press \`j\` / \`k\` / \`h\` / \`l\` to move around in **NORMAL** mode.
- Press \`i\` or \`a\` to enter **INSERT** mode, and \`Esc\` to return.
- Press \`v\` or \`V\` for **VISUAL** and **V-LINE** selection.
- Press \`dd\` to delete a line, \`yy\` to yank, \`p\` to paste, and \`u\` to undo.
- Press \`/\` to search forward (e.g. \`/sqlite\`) and \`n\` / \`N\` to jump matches.

## Ligatures & Code

\`\`\`rust
fn evaluate(x: i32, y: i32) -> bool {
    x != y && x <= y || x >= 10
}
\`\`\`

Connected to [[Sqlite Shell Commands]] and [[Links]].
`,
  },
  {
    id: 3,
    topic: 'Links',
    createdAt: nowIso,
    updatedAt: nowIso,
    body: `# Knowledge Graph Index

Welcome to your local-first **MINDFORGE** vault. Type \`[[\` anywhere in Insert or Hybrid mode to autocomplete wikilinks.

## Core Series
- [[Introduction Sqlite]] — Why SQLite powers local-first developer apps
- [[Installing Sqlite]] — CLI setup across Linux, macOS, and Windows
- [[Sqlite Shell Commands]] — Dot-commands, one-liners, and interactive mode
- [[Creating Tables Sqlite]] — Schema design, primary keys, and constraints
- [[Querying Sqlite]] — Filtering, sorting, and aggregations
- [[Joins Sqlite]] — Inner, left, and self joins

## Workspace Tips
- Press **Ctrl + P** for instant subsequence fuzzy search
- Press **Ctrl + \\** for side-by-side Live Preview
- Press **Ctrl + Shift + I** for the AI Knowledge Companion
- Press **Ctrl + .** for distraction-free Zen Mode
- Type **:doc** to read all 8 built-in MINDFORGE guides
`,
  },
  {
    id: 4,
    topic: 'Introduction Sqlite',
    createdAt: nowIso,
    updatedAt: nowIso,
    body: `# Introduction Sqlite

> Lesson 1 of 10. Leads into [[Installing Sqlite]] and [[Sqlite Shell Commands]].

SQLite is an in-process, self-contained, serverless, zero-configuration transactional SQL database engine.

- **Single file**: Your entire database — tables, indexes, triggers, and views — lives in one cross-platform file.
- **ACID compliant**: Safe against crashes and power loss with WAL journaling.
- **Zero latency**: Runs directly inside the application process with no TCP hop.

Next up: [[Installing Sqlite]].
`,
  },
  {
    id: 5,
    topic: 'Installing Sqlite',
    createdAt: nowIso,
    updatedAt: nowIso,
    body: `# Installing Sqlite

> Lesson 2 of 10. Follows [[Introduction Sqlite]], prepares for [[Sqlite Shell Commands]].

\`\`\`bash
# macOS (preinstalled or via Homebrew)
brew install sqlite

# Debian / Ubuntu
sudo apt install sqlite3

# Verify installation
sqlite3 --version
\`\`\`

Once installed, open [[Sqlite Shell Commands]] to run your first interactive session.
`,
  },
  {
    id: 6,
    topic: 'Creating Tables Sqlite',
    createdAt: nowIso,
    updatedAt: nowIso,
    body: `# Creating Tables Sqlite

> Lesson 4 of 10. Builds on [[Sqlite Shell Commands]] and connects to [[Querying Sqlite]].

\`\`\`sql
CREATE TABLE notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
\`\`\`

Continue to [[Querying Sqlite]] or explore [[Joins Sqlite]].
`,
  },
  {
    id: 7,
    topic: 'Querying Sqlite',
    createdAt: nowIso,
    updatedAt: nowIso,
    body: `# Querying Sqlite

> Lesson 5 of 10. Uses tables from [[Creating Tables Sqlite]] and shell tricks from [[Sqlite Shell Commands]].

\`\`\`sql
SELECT topic, length(body) AS chars
FROM notes
WHERE topic LIKE '%Sqlite%'
ORDER BY chars DESC
LIMIT 10;
\`\`\`

Next lesson: [[Joins Sqlite]].
`,
  },
  {
    id: 8,
    topic: 'Joins Sqlite',
    createdAt: nowIso,
    updatedAt: nowIso,
    body: `# Joins Sqlite

> Lesson 6 of 10. Combines concepts from [[Creating Tables Sqlite]] and [[Querying Sqlite]].

\`\`\`sql
SELECT n.topic, t.name AS tag
FROM notes n
LEFT JOIN note_tags nt ON nt.note_id = n.id
LEFT JOIN tags t ON t.id = nt.tag_id;
\`\`\`

Return to [[Links]] or review [[Sqlite Shell Commands]].
`,
  },
];
