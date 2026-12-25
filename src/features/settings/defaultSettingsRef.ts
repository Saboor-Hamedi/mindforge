/**
 * @file src/features/settings/defaultSettingsRef.ts
 * @description Generates and protects the read-only `.mindforge/defaultSettings.json`
 * reference file (cannot be edited, renamed, or deleted by the user — just like VS Code's
 * Default Settings JSON reference).
 * @calledBy
 *  - src/components/CodeEditor.tsx (read-only lock + banner)
 *  - src/hooks/useNodeOperations.ts (blocks rename & delete)
 *  - src/appContainer/AppContainer.tsx (opens read-only reference tab)
 * @collaborators
 *  - src/utils/vscodeImport.ts (SETTINGS_SCHEMA_DOCS)
 */
import { SETTINGS_SCHEMA_DOCS } from '../../utils/vscodeImport';

export const DEFAULT_SETTINGS_PATH = '.mindforge/defaultSettings.json';

/** Returns true when a workspace path points to a protected read-only reference file. */
export function isProtectedReferencePath(rawPath?: string | null): boolean {
  if (!rawPath) return false;
  const norm = rawPath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  return norm === '.mindforge/defaultsettings.json' || norm.endsWith('/.mindforge/defaultsettings.json');
}

/** Generate a complete, commented JSONC reference of all MF IDE default settings. */
export function buildDefaultSettingsReferenceJson(): string {
  const lines: string[] = [
    '// ============================================================================',
    '// MF IDE — Default Settings Reference (READ-ONLY)',
    '// This file cannot be edited, renamed, or deleted.',
    '// Copy any setting below into `.mindforge/settings.json` to customize it.',
    '// ============================================================================',
    '{',
  ];

  const byCategory = new Map<string, typeof SETTINGS_SCHEMA_DOCS>();
  for (const item of SETTINGS_SCHEMA_DOCS) {
    const list = byCategory.get(item.category) ?? [];
    list.push(item);
    byCategory.set(item.category, list);
  }

  const entries: Array<{ category: string; docs: typeof SETTINGS_SCHEMA_DOCS }> = [];
  byCategory.forEach((docs, category) => entries.push({ category, docs }));

  entries.forEach(({ category, docs }, cIdx) => {
    lines.push(`  // ── ${category} ───────────────────────────────────────────`);
    docs.forEach((doc, dIdx) => {
      const isLastOverall = cIdx === entries.length - 1 && dIdx === docs.length - 1;
      const allowed = doc.enumValues ? ` (${doc.enumValues.join(' | ')})` : '';
      lines.push(`  // ${doc.description}${allowed}`);
      lines.push(`  // Lua equivalent: ${doc.luaKey}`);
      lines.push(`  "${doc.key}": ${doc.defaultValue}${isLastOverall ? '' : ','}`);
    });
    if (cIdx < entries.length - 1) lines.push('');
  });

  lines.push('}');
  lines.push('');
  return lines.join('\n');
}
