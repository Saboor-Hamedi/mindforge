/**
 * @file src/features/diagnostics/ProblemsPanel.tsx
 * @description Sleek, collapsible Workspace Problems Panel listing errors, warnings, and info
 * diagnostics across all project files with severity filters, search, and one-click jump to file:line:col.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Info,
  Search,
  X,
} from 'lucide-react';
import type { FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { lineColToOffset, WorkspaceProblemsReport } from './workspaceDiagnostics';
import { scanWorkspaceDiagnosticsAsync } from '../../workers/workspaceIndexClient';

export interface ProblemsPanelProps {
  open: boolean;
  files: FileWithPath[];
  palette: ThemePalette;
  enableRuff?: boolean;
  sqlDialect?: 'postgresql' | 'mysql' | 'mariadb' | 'sqlite';
  onJumpToProblem: (fileId: string, offset: number) => void;
  onClose: () => void;
  /** When embedded inside the unified Terminal drawer, omit outer rounded frame & close button. */
  embedded?: boolean;
  onCountChange?: (total: number) => void;
}

type SeverityFilter = 'all' | 'error' | 'warning';

export const ProblemsPanel: React.FC<ProblemsPanelProps> = ({
  open,
  files,
  palette,
  enableRuff = true,
  sqlDialect = 'postgresql',
  onJumpToProblem,
  onClose,
  embedded = false,
  onCountChange,
}) => {
  const [filter, setFilter] = useState<SeverityFilter>('all');
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const [report, setReport] = useState<WorkspaceProblemsReport>({
    problems: [],
    fileGroups: [],
    errorCount: 0,
    warningCount: 0,
    infoCount: 0,
  });
  const reqSeqRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    const seq = ++reqSeqRef.current;
    const timer = window.setTimeout(() => {
      void scanWorkspaceDiagnosticsAsync(files, { enableRuff, sqlDialect }).then((next) => {
        if (reqSeqRef.current === seq) {
          setReport(next);
          onCountChange?.(next.errorCount + next.warningCount);
        }
      });
    }, 45);
    return () => window.clearTimeout(timer);
  }, [open, files, enableRuff, sqlDialect, onCountChange]);

  const fileMap = useMemo(() => {
    const map = new Map<string, FileWithPath>();
    for (const f of files) map.set(f.id, f);
    return map;
  }, [files]);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return report.fileGroups
      .map((g) => ({
        ...g,
        items: g.items.filter((item) => {
          if (filter === 'error' && item.severity !== 'error') return false;
          if (filter === 'warning' && item.severity !== 'warning') return false;
          if (q && !`${item.filePath} ${item.message} ${item.code ?? ''}`.toLowerCase().includes(q)) return false;
          return true;
        }),
      }))
      .filter((g) => g.items.length > 0);
  }, [report.fileGroups, filter, query]);

  if (!open) return null;

  const totalShown = filteredGroups.reduce((sum, g) => sum + g.items.length, 0);

  return (
    <div
      data-problems-panel="true"
      className={
        embedded
          ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
          : 'mt-1.5 flex h-[220px] shrink-0 flex-col overflow-hidden rounded-[6px]'
      }
      style={{
        backgroundColor: embedded ? palette.bg : palette.sidebarBg,
        boxShadow: embedded
          ? undefined
          : `0 8px 24px -8px rgba(0, 0, 0, 0.42), 0 0 0 1px ${hexWithAlpha(palette.border, 0.28)}`,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Header */}
      <div
        className="flex h-8 shrink-0 items-center justify-between gap-2 px-3 text-[11px] select-none"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.22)}` }}
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="font-semibold tracking-tight" style={{ color: palette.text }}>
            Problems
          </span>

          <div className="flex items-center gap-1">
            {(
              [
                { id: 'all', label: `All ${report.errorCount + report.warningCount + report.infoCount}`, color: palette.muted },
                { id: 'error', label: `${report.errorCount}`, icon: AlertCircle, color: '#FB7185' },
                { id: 'warning', label: `${report.warningCount}`, icon: AlertTriangle, color: '#FBBF24' },
              ] as const
            ).map((btn) => {
              const active = filter === btn.id;
              const Icon = 'icon' in btn ? btn.icon : null;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setFilter(btn.id)}
                  className="flex cursor-pointer items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums transition-colors"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.text, 0.085) : 'transparent',
                    color: active ? palette.text : btn.color,
                  }}
                >
                  {Icon && <Icon className="h-3 w-3" style={{ color: btn.color }} />}
                  <span>{btn.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div
            className="flex h-[22px] w-44 items-center gap-1.5 rounded-[5px] px-2"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.55),
              border: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
            }}
          >
            <Search className="h-3 w-3 shrink-0 opacity-50" style={{ color: palette.muted }} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter problems..."
              className="min-w-0 flex-1 bg-transparent text-[11px] outline-none"
              style={{ color: palette.text }}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="cursor-pointer opacity-60 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <X className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
          {!embedded && (
            <button
              type="button"
              onClick={onClose}
              title="Close Problems panel"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-colors hover:bg-[var(--mf-hover)] hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto px-2 py-1.5">
        {totalShown === 0 ? (
          <div
            className="flex h-full flex-col items-center justify-center gap-1.5 text-[12px]"
            style={{ color: hexWithAlpha(palette.muted, 0.78) }}
          >
            <CheckCircle2 className="h-4.5 w-4.5 text-emerald-400/80" />
            <span>{query || filter !== 'all' ? 'No matching problems.' : 'No problems detected in workspace.'}</span>
          </div>
        ) : (
          <div className="space-y-1">
            {filteredGroups.map((group) => {
              const isCollapsed = Boolean(collapsed[group.fileId]);
              return (
                <div key={group.fileId}>
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsed((prev) => ({ ...prev, [group.fileId]: !prev[group.fileId] }))
                    }
                    className="flex w-full cursor-pointer items-center gap-1.5 rounded-[5px] px-1.5 py-1 text-left transition-colors hover:bg-[var(--mf-hover)]"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="h-3 w-3 shrink-0 opacity-55" style={{ color: palette.muted }} />
                    ) : (
                      <ChevronDown className="h-3 w-3 shrink-0 opacity-55" style={{ color: palette.muted }} />
                    )}
                    <span className="truncate text-[11.5px] font-semibold" style={{ color: palette.text }}>
                      {group.fileName}
                    </span>
                    {group.filePath !== group.fileName && (
                      <span className="truncate text-[10.5px] opacity-50" style={{ color: palette.muted }}>
                        {group.filePath.slice(0, Math.max(0, group.filePath.length - group.fileName.length - 1))}
                      </span>
                    )}
                    <span
                      className="ml-auto shrink-0 font-mono text-[10px] tabular-nums opacity-60"
                      style={{ color: palette.muted }}
                    >
                      {group.items.length}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div className="mt-0.5 space-y-px pl-5">
                      {group.items.map((item) => {
                        const sevColor =
                          item.severity === 'error'
                            ? '#FB7185'
                            : item.severity === 'warning'
                              ? '#FBBF24'
                              : '#60A5FA';
                        const SevIcon =
                          item.severity === 'error'
                            ? AlertCircle
                            : item.severity === 'warning'
                              ? AlertTriangle
                              : Info;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              const file = fileMap.get(item.fileId);
                              const offset = file ? lineColToOffset(file.content, item.line, item.col) : 0;
                              onJumpToProblem(item.fileId, offset);
                            }}
                            className="flex w-full cursor-pointer items-center gap-2 rounded-[4px] px-2 py-1 text-left transition-colors hover:bg-[var(--mf-hover)]"
                          >
                            <SevIcon className="h-3.5 w-3.5 shrink-0" style={{ color: sevColor }} />
                            <span
                              className="min-w-0 flex-1 truncate text-[11.5px]"
                              style={{ color: hexWithAlpha(palette.text, 0.9) }}
                            >
                              {item.message}
                            </span>
                            {item.code && (
                              <span
                                className="hidden shrink-0 font-mono text-[10px] opacity-45 sm:inline"
                                style={{ color: palette.muted }}
                              >
                                {item.code}
                              </span>
                            )}
                            <span
                              className="shrink-0 font-mono text-[10.5px] tabular-nums opacity-55"
                              style={{ color: palette.muted }}
                            >
                              [{item.line}, {item.col}]
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
