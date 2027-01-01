/**
 * @file src/features/agent/verifySuggestionPatch.ts
 * @description Pure post-apply diagnostic verifier comparing live diagnostics on a file
 * before and after applying an Engineering Mentor suggestion patch.
 */
import type { CodeDiagnostic, CodeLanguage, FileWithPath, SqlDialect } from '../../types';
import { analyzePythonCode } from '../python/utils/pythonDiagnostics';
import { analyzeSqlCode } from '../../utils/sqlEngine';
import { analyzeUniversalCode } from '../editor/utils/universalDiagnostics';
import { getEditorPerfProfile } from '../editor/cm6/largeFileGuard';
import type { SuggestionDiagnosticDelta } from './suggestionCheckpointStore';

function runFileDiagnostics(
  content: string,
  filePath: string,
  language: CodeLanguage,
  luaCtx: Array<{ path: string; content: string }>,
  sqlDialect: SqlDialect
): CodeDiagnostic[] {
  if (!getEditorPerfProfile(content).enableLiveDiagnostics) return [];
  if (language === 'python') return analyzePythonCode(content, true);
  if (language === 'sql') return analyzeSqlCode(content, sqlDialect);
  return analyzeUniversalCode(content, filePath, language, luaCtx);
}

function diagSignature(d: CodeDiagnostic): string {
  return `${d.severity}|${d.code ?? ''}|${d.message}`;
}

/**
 * Compares diagnostics before and after applying a patch to report resolved vs newly
 * introduced errors/warnings without touching the UI or filesystem.
 */
export function verifySuggestionPatch(params: {
  file: Pick<FileWithPath, 'path' | 'language'>;
  prevContent: string;
  nextContent: string;
  allFiles?: ReadonlyArray<Pick<FileWithPath, 'path' | 'language' | 'content'>>;
  sqlDialect?: SqlDialect;
}): SuggestionDiagnosticDelta {
  const { file, prevContent, nextContent, allFiles = [], sqlDialect = 'postgresql' } = params;
  const luaCtx = allFiles
    .filter((f) => f.language === 'lua' || f.path.toLowerCase().endsWith('.lua'))
    .map((f) => ({
      path: f.path,
      content: f.path === file.path ? nextContent : f.content,
    }));

  const beforeDiags = runFileDiagnostics(prevContent, file.path, file.language, luaCtx, sqlDialect);
  const afterDiags = runFileDiagnostics(nextContent, file.path, file.language, luaCtx, sqlDialect);

  const beforeErrors = beforeDiags.filter((d) => d.severity === 'error').length;
  const afterErrors = afterDiags.filter((d) => d.severity === 'error').length;
  const beforeWarnings = beforeDiags.filter((d) => d.severity === 'warning').length;
  const afterWarnings = afterDiags.filter((d) => d.severity === 'warning').length;

  const beforeCounts = new Map<string, number>();
  for (const d of beforeDiags) {
    const sig = diagSignature(d);
    beforeCounts.set(sig, (beforeCounts.get(sig) ?? 0) + 1);
  }

  const topNewIssues: SuggestionDiagnosticDelta['topNewIssues'] = [];
  for (const d of afterDiags) {
    if (d.severity === 'info') continue;
    const sig = diagSignature(d);
    const prevCount = beforeCounts.get(sig) ?? 0;
    if (prevCount > 0) {
      beforeCounts.set(sig, prevCount - 1);
    } else if (topNewIssues.length < 4) {
      topNewIssues.push({
        line: Math.max(1, d.line),
        col: Math.max(1, d.col ?? 1),
        severity: d.severity,
        message: d.message,
      });
    }
  }

  return {
    beforeErrors,
    afterErrors,
    beforeWarnings,
    afterWarnings,
    errorDelta: afterErrors - beforeErrors,
    warningDelta: afterWarnings - beforeWarnings,
    topNewIssues,
  };
}

/** Human-readable concise label for the verification badge inside `AgentSuggestionCard`. */
export function formatDiagnosticDeltaLabel(delta: SuggestionDiagnosticDelta): {
  text: string;
  tone: 'good' | 'warn' | 'bad' | 'neutral';
} {
  if (delta.errorDelta > 0) {
    return {
      text: `${delta.errorDelta} new error${delta.errorDelta === 1 ? '' : 's'}`,
      tone: 'bad',
    };
  }
  if (delta.warningDelta > 0 && delta.errorDelta === 0) {
    return {
      text: `${delta.warningDelta} new warning${delta.warningDelta === 1 ? '' : 's'}`,
      tone: 'warn',
    };
  }
  if (delta.errorDelta < 0) {
    const fixed = Math.abs(delta.errorDelta);
    return {
      text: `${fixed} error${fixed === 1 ? '' : 's'} fixed`,
      tone: 'good',
    };
  }
  if (delta.warningDelta < 0) {
    const fixed = Math.abs(delta.warningDelta);
    return {
      text: `${fixed} warning${fixed === 1 ? '' : 's'} cleared`,
      tone: 'good',
    };
  }
  if (delta.afterErrors === 0 && delta.afterWarnings === 0) {
    return { text: 'Verified clean', tone: 'good' };
  }
  return {
    text: `${delta.afterErrors}E · ${delta.afterWarnings}W unchanged`,
    tone: 'neutral',
  };
}
