export interface PracticeSnippet {
  id: string;
  lang: 'python' | 'sql';
  title: string;
  summary: string;
  fileName: string;
  content: string;
}

export const PRACTICE_SNIPPETS: PracticeSnippet[] = [
  {
    id: 'py_basics',
    lang: 'python',
    title: 'Variables & Loops',
    summary: 'f-strings, lists, and for loops',
    fileName: 'practice_loops.py',
    content: `# Practice: Variables, Lists & Loops — press F5 to run!

languages = ["Python", "PostgreSQL", "MariaDB", "SQLite"]

for index, lang in enumerate(languages, start=1):
    print(f"{index}. Learning {lang}")
`,
  },
  {
    id: 'py_functions',
    lang: 'python',
    title: 'Functions & Types',
    summary: 'Typed functions and return values',
    fileName: 'practice_functions.py',
    content: `# Practice: Functions & Type Hints — press F5 to run!

def average(numbers: list[float]) -> float:
    if not numbers:
        return 0.0
    return sum(numbers) / len(numbers)

scores = [88, 92, 79, 95]
print(f"Scores: {scores}")
print(f"Average: {average(scores):.1f}")
`,
  },
  {
    id: 'py_dicts',
    lang: 'python',
    title: 'Dictionaries',
    summary: 'Safe .get() lookups and iteration',
    fileName: 'practice_dicts.py',
    content: `# Practice: Dictionaries — press F5 to run!

user = {"name": "Ada", "role": "Engineer", "skills": ["Python", "SQL"]}

print(user.get("name", "Unknown"), "—", user.get("role"))
for skill in user["skills"]:
    print(" •", skill)
`,
  },
  {
    id: 'sql_select',
    lang: 'sql',
    title: 'SELECT & WHERE',
    summary: 'Filter and sort rows',
    fileName: 'practice_select.sql',
    content: `-- Practice: SELECT, WHERE, ORDER BY, LIMIT
-- Highlight any query or keep cursor on a line and press Ctrl+Enter!

SELECT *
FROM users
LIMIT 20;
`,
  },
  {
    id: 'sql_group',
    lang: 'sql',
    title: 'GROUP BY & COUNT',
    summary: 'Summarize rows with aggregates',
    fileName: 'practice_group_by.sql',
    content: `-- Practice: GROUP BY & COUNT
-- Replace "users" and "role" with your own table/column from the DB tab!

SELECT role, COUNT(*) AS total
FROM users
GROUP BY role
ORDER BY total DESC;
`,
  },
  {
    id: 'sql_join',
    lang: 'sql',
    title: 'INNER JOIN',
    summary: 'Combine two related tables',
    fileName: 'practice_join.sql',
    content: `-- Practice: INNER JOIN
-- Combine matching rows across two tables using a foreign key.

SELECT u.id, p.name
FROM users u
INNER JOIN projects p ON p.owner_id = u.id
LIMIT 20;
`,
  },
];
