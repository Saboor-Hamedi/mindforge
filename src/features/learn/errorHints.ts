/**
 * @file src/features/learn/errorHints.ts
 * @description Translates common Python & SQL runtime errors into concise plain-English
 * hints and extracts missing Python package names for one-click pip installation.
 * @calledBy src/components/InteractiveTerminal.tsx
 */

/** Extract the top-level package name from a Python ModuleNotFoundError traceback. */
export function extractMissingPythonPackage(errorText: string): string | null {
  const m = errorText.match(/ModuleNotFoundError:\s*No module named\s+['"]([A-Za-z0-9_.-]+)['"]/i);
  if (!m?.[1]) return null;
  return m[1].split('.')[0] || null;
}

export function getPlainEnglishErrorHint(errorText: string): string | null {
  const t = errorText;

  // Python errors
  if (/NameError:\s*name\s+['"]([^'"]+)['"]\s+is not defined/i.test(t)) {
    const m = t.match(/NameError:\s*name\s+['"]([^'"]+)['"]/i);
    return `Python hint: "${m?.[1] ?? 'That name'}" wasn't defined yet. Check spelling, capitalization, or define it above this line.`;
  }
  if (/IndentationError/i.test(t)) {
    return 'Python hint: Indentation is off. Python uses consistent spaces (usually 4) to group code inside if, for, def, and class blocks.';
  }
  if (/SyntaxError/i.test(t)) {
    return 'Python hint: Syntax error — check for a missing colon (:), unclosed quote (\' or "), or mismatched parenthesis.';
  }
  if (/TypeError/i.test(t)) {
    return 'Python hint: Incompatible types — e.g., mixing text (str) and numbers (int), or calling a function with the wrong number of arguments.';
  }
  if (/ModuleNotFoundError:\s*No module named\s+['"]([^'"]+)['"]/i.test(t)) {
    const m = t.match(/No module named\s+['"]([^'"]+)['"]/i);
    return `Python hint: Package "${m?.[1] ?? 'module'}" isn't installed in your active Python/Conda env. Switch envs with :env or install it with pip.`;
  }
  if (/KeyError/i.test(t)) {
    return 'Python hint: That dictionary key does not exist. Try dict.get("key", default) to look up safely.';
  }
  if (/IndexError/i.test(t)) {
    return 'Python hint: List index is out of range. Remember Python counts from 0, so the last item is at len(items) - 1.';
  }
  if (/ZeroDivisionError/i.test(t)) {
    return 'Python hint: You cannot divide by zero. Guard the denominator with an if check first.';
  }
  if (/AttributeError/i.test(t)) {
    return 'Python hint: That object does not have that attribute or method. Double-check the variable type and spelling.';
  }
  if (/FileNotFoundError/i.test(t)) {
    return 'Python hint: File path was not found. Check the filename and your current project folder.';
  }
  if (/ValueError/i.test(t)) {
    return 'Python hint: Right type, but invalid value — e.g., calling int("abc") on text that is not a number.';
  }

  // SQL errors
  if (/relation\s+"?([^"\s]+)"?\s+does not exist|table\s+['"`]?([^'"`\s]+)['"`]?\s+doesn't exist|no such table/i.test(t)) {
    return 'SQL hint: Table not found. Open the DB tab on the left to check exact table names and spelling.';
  }
  if (/column\s+"?([^"\s]+)"?\s+does not exist|unknown column|no such column/i.test(t)) {
    return 'SQL hint: Column not found. Expand the table in the DB tab to see its exact column names.';
  }
  if (/syntax error at or near|error in your sql syntax/i.test(t)) {
    return 'SQL hint: Check clause order (SELECT → FROM → WHERE → GROUP BY → ORDER BY → LIMIT) and commas between columns.';
  }
  if (/duplicate key|unique constraint/i.test(t)) {
    return 'SQL hint: A row with that UNIQUE or PRIMARY KEY value already exists.';
  }
  if (/foreign key constraint/i.test(t)) {
    return 'SQL hint: That referenced ID does not exist in the parent table (or is still used by another row).';
  }
  if (/ECONNREFUSED|connection refused/i.test(t)) {
    return 'SQL hint: Database server is not reachable. Make sure PostgreSQL/MariaDB is running and check the host and port.';
  }
  if (/password authentication failed|access denied for user/i.test(t)) {
    return 'SQL hint: Username or password was rejected by the database. Verify credentials in Settings → Databases.';
  }

  return null;
}
