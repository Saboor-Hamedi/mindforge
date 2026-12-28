import React, { useMemo } from 'react';
import {
  CheckCircle2,
  FlaskConical,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  XCircle,
} from 'lucide-react';
import { ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { DiscoveredTest, TestRunResult } from '../utils/testRunner';

interface TestRunnerPanelProps {
  tests: DiscoveredTest[];
  resultsById: Record<string, TestRunResult>;
  isRunningAll: boolean;
  palette: ThemePalette;
  onRunAll: () => void;
  onRunFileTests: (fileId: string) => void;
  onRunSingleTest: (testId: string) => void;
  onJumpToTest: (fileId: string, line1Based: number) => void;
  onAskMentorAboutTestFailure?: (test: DiscoveredTest, errorText: string) => void;
  onCreateSampleTestFile: () => void;
}

export const TestRunnerPanel: React.FC<TestRunnerPanelProps> = ({
  tests,
  resultsById,
  isRunningAll,
  palette,
  onRunAll,
  onRunFileTests,
  onRunSingleTest,
  onJumpToTest,
  onAskMentorAboutTestFailure,
  onCreateSampleTestFile,
}) => {
  const grouped = useMemo(() => {
    const map = new Map<string, { fileId: string; filePath: string; fileName: string; tests: DiscoveredTest[] }>();
    for (const t of tests) {
      const existing = map.get(t.fileId);
      if (existing) existing.tests.push(t);
      else map.set(t.fileId, { fileId: t.fileId, filePath: t.filePath, fileName: t.fileName, tests: [t] });
    }
    return Array.from(map.values());
  }, [tests]);

  const summary = useMemo(() => {
    let pass = 0;
    let fail = 0;
    let running = 0;
    for (const t of tests) {
      const r = resultsById[t.id];
      if (!r) continue;
      if (r.status === 'pass') pass++;
      else if (r.status === 'fail') fail++;
      else if (r.status === 'running') running++;
    }
    return { pass, fail, running, total: tests.length };
  }, [tests, resultsById]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Header Controls & Pass/Fail Tally */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 px-3 py-2 text-xs"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.5)}` }}
      >
        <div className="flex items-center gap-2 font-mono text-[10.5px] tabular-nums">
          <span className="text-emerald-400">{summary.pass} pass</span>
          <span className="text-rose-400">{summary.fail} fail</span>
          <span style={{ color: palette.muted }}>/ {summary.total}</span>
        </div>

        <button
          type="button"
          disabled={isRunningAll || tests.length === 0}
          onClick={onRunAll}
          className="flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          style={{ backgroundColor: palette.accent, color: palette.bg }}
        >
          {isRunningAll ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
          <span>Run All</span>
        </button>
      </div>

      {/* Test Tree */}
      <div className="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto p-2 text-xs">
        {tests.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 px-3 py-8 text-center">
            <FlaskConical className="h-6 w-6 opacity-45" style={{ color: palette.muted }} />
            <div className="text-[11.5px] leading-relaxed" style={{ color: palette.muted }}>
              No <span className="font-mono">def test_*()</span> or <span className="font-mono">test(...)</span> suites found in workspace yet.
            </div>
            <button
              type="button"
              onClick={onCreateSampleTestFile}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition-opacity hover:opacity-90"
              style={{ backgroundColor: hexWithAlpha(palette.accent, 0.16), color: palette.accent }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create tests/test_core.py</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {grouped.map((group) => (
              <div key={group.fileId}>
                <div className="mb-1 flex items-center justify-between gap-1 px-1">
                  <button
                    type="button"
                    onClick={() => onJumpToTest(group.fileId, 1)}
                    className="min-w-0 flex-1 cursor-pointer truncate text-left font-mono text-[11px] font-semibold hover:underline"
                    style={{ color: palette.text }}
                    title={group.filePath}
                  >
                    {group.filePath}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunFileTests(group.fileId)}
                    title={`Run all tests in ${group.fileName}`}
                    className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] opacity-75 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
                    style={{ color: palette.accent }}
                  >
                    <Play className="h-2.5 w-2.5" />
                    <span>Run</span>
                  </button>
                </div>

                <div className="space-y-1 pl-1">
                  {group.tests.map((test) => {
                    const res = resultsById[test.id];
                    const status = res?.status ?? 'idle';
                    return (
                      <div
                        key={test.id}
                        className="rounded-lg px-2 py-1.5 transition-colors"
                        style={{
                          backgroundColor:
                            status === 'fail'
                              ? 'rgba(244, 63, 94, 0.08)'
                              : hexWithAlpha(palette.surface, 0.42),
                          border: `1px solid ${hexWithAlpha(
                            status === 'fail' ? '#F43F5E' : palette.border,
                            status === 'fail' ? 0.35 : 0.32
                          )}`,
                        }}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => onJumpToTest(test.fileId, test.line)}
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                          >
                            {status === 'running' ? (
                              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" style={{ color: palette.accent }} />
                            ) : status === 'pass' ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                            ) : status === 'fail' ? (
                              <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                            ) : (
                              <FlaskConical className="h-3.5 w-3.5 shrink-0 opacity-60" style={{ color: palette.muted }} />
                            )}
                            <span className="truncate font-mono text-[11px]" style={{ color: palette.text }}>
                              {test.name}
                            </span>
                          </button>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {res && status !== 'running' && (
                              <span className="font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
                                {res.durationMs}ms
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => onRunSingleTest(test.id)}
                              title={`Run ${test.name}`}
                              className="cursor-pointer rounded p-0.5 opacity-70 transition-opacity hover:bg-[var(--mf-hover-strong)] hover:opacity-100"
                              style={{ color: palette.accent }}
                            >
                              <Play className="h-3 w-3" />
                            </button>
                          </div>
                        </div>

                        {status === 'fail' && res?.error && (
                          <div className="mt-1.5 space-y-1.5">
                            <pre
                              onClick={() => onJumpToTest(test.fileId, res.errorLine ?? test.line)}
                              className="max-h-24 cursor-pointer overflow-auto rounded p-1.5 font-mono text-[10px] leading-snug whitespace-pre-wrap text-rose-300"
                              style={{ backgroundColor: 'rgba(15, 23, 42, 0.45)' }}
                              title="Click to jump to failure line"
                            >
                              {res.error}
                            </pre>
                            {onAskMentorAboutTestFailure && (
                              <button
                                type="button"
                                onClick={() => onAskMentorAboutTestFailure(test, res.error || 'Test failed')}
                                className="inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium transition-opacity hover:opacity-90"
                                style={{
                                  backgroundColor: hexWithAlpha(palette.accent, 0.16),
                                  color: palette.accent,
                                }}
                              >
                                <MessageSquare className="h-2.5 w-2.5" />
                                <span>Ask Mentor why this failed</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
