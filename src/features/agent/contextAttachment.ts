/**
 * @file src/features/agent/contextAttachment.ts
 * @description Pure helpers for summarizing live workspace Problems diagnostics and
 * formatting optional Agent context attachments (Problems + Terminal output) cleanly
 * without bloating the visible user chat bubble.
 */
import type { WorkspaceProblemsReport } from '../diagnostics/workspaceDiagnostics';
import { formatTerminalContextSnippet, type TerminalContextSnapshot } from './terminalContextStore';

/** Produces a concise, token-efficient summary of the workspace Problems report. */
export function summarizeWorkspaceProblems(
  report: WorkspaceProblemsReport,
  maxItems = 12
): string {
  if (!report || report.problems.length === 0) return '';
  const header = `Diagnostics (${report.errorCount} error${report.errorCount === 1 ? '' : 's'}, ${report.warningCount} warning${report.warningCount === 1 ? '' : 's'}):`;
  const rows = report.problems.slice(0, maxItems).map((p) => {
    const tag = p.severity.toUpperCase();
    const code = p.code ? ` [${p.code}]` : '';
    return `- ${tag} ${p.filePath}:${p.line}:${p.col}${code} — ${p.message}`;
  });
  const remaining = report.problems.length - rows.length;
  if (remaining > 0) {
    rows.push(`- …and ${remaining} more diagnostic${remaining === 1 ? '' : 's'}.`);
  }
  return `${header}\n${rows.join('\n')}`;
}

export interface AttachedContextBuildArgs {
  includeProblems: boolean;
  problemsReport: WorkspaceProblemsReport | null;
  includeTerminal: boolean;
  terminalSnapshot: TerminalContextSnapshot | null;
}

/** Combines toggled context attachments into a single compact markdown block for the Mentor payload. */
export function buildAttachedContextBlock(args: AttachedContextBuildArgs): string {
  const sections: string[] = [];

  if (args.includeProblems && args.problemsReport && args.problemsReport.problems.length > 0) {
    const summary = summarizeWorkspaceProblems(args.problemsReport, 12);
    if (summary) sections.push(`### Attached Workspace Problems\n${summary}`);
  }

  if (args.includeTerminal && args.terminalSnapshot) {
    const hasData = Boolean(args.terminalSnapshot.lastCommand || args.terminalSnapshot.outputTail);
    if (hasData) {
      const formatted = formatTerminalContextSnippet(args.terminalSnapshot, 1500);
      if (formatted) sections.push(`### Attached Terminal Output\n${formatted}`);
    }
  }

  return sections.join('\n\n').trim();
}
