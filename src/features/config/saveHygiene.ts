/**
 * @file src/features/config/saveHygiene.ts
 * @description Manual-save-only hygiene helper applying `.editorconfig` rules
 * (`trim_trailing_whitespace`, `insert_final_newline`) and optional safe JSON formatting.
 * NEVER run during background auto-save so the caret never jumps while typing.
 */
import type { ResolvedEditorConfig } from './editorConfig';

export interface SaveHygieneResult {
  content: string;
  changed: boolean;
  applied: string[];
}

export function applySaveHygiene(
  content: string,
  filePath: string,
  rules: ResolvedEditorConfig,
  options?: { formatJson?: boolean }
): SaveHygieneResult {
  let next = content;
  const applied: string[] = [];

  const lower = filePath.replace(/\\/g, '/').toLowerCase();
  const isStrictJson = lower.endsWith('.json') && !lower.endsWith('tsconfig.json') && !lower.includes('/.vscode/');

  if (options?.formatJson && isStrictJson) {
    try {
      const parsed = JSON.parse(next);
      const tab = rules.indentStyle === 'tab' ? '\t' : Math.max(1, Math.min(8, rules.indentSize ?? rules.tabWidth ?? 2));
      const formatted = JSON.stringify(parsed, null, tab);
      if (formatted !== next.replace(/\r?\n$/, '')) {
        next = formatted;
        applied.push('formatted JSON');
      }
    } catch {
      // Leave invalid JSON untouched so the user keeps their edits and red underlines
    }
  }

  if (rules.trimTrailingWhitespace) {
    const trimmed = next
      .split('\n')
      .map((line) => line.replace(/[ \t]+$/, ''))
      .join('\n');
    if (trimmed !== next) {
      next = trimmed;
      applied.push('trimmed trailing whitespace');
    }
  }

  if (rules.insertFinalNewline && next.length > 0 && !next.endsWith('\n')) {
    next += '\n';
    applied.push('added final newline');
  }

  return { content: next, changed: next !== content, applied };
}
