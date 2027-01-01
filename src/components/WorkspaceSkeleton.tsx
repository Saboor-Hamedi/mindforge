/**
 * @file src/components/WorkspaceSkeleton.tsx
 * @description Cohesive theme-aware editor switching skeleton matching the Explorer
 * shimmer rows so switching between projects visually replaces the entire workbench
 * cleanly without bare spinners or lingering stale code.
 */
import React from 'react';
import { FolderOpen } from 'lucide-react';
import type { ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { getWorkspaceFolderName } from '../utils/workspacePath';

interface WorkspaceSkeletonProps {
  palette: ThemePalette;
  /** Target folder path currently being loaded from disk (if known). */
  projectPath?: string | null;
}

const CODE_ROWS: Array<{ indent: number; width: number; secondary?: number }> = [
  { indent: 0, width: 34 },
  { indent: 0, width: 48 },
  { indent: 0, width: 22 },
  { indent: 0, width: 0 },
  { indent: 0, width: 42 },
  { indent: 1, width: 58 },
  { indent: 1, width: 46, secondary: 16 },
  { indent: 2, width: 64 },
  { indent: 2, width: 38 },
  { indent: 2, width: 54, secondary: 12 },
  { indent: 1, width: 24 },
  { indent: 0, width: 10 },
  { indent: 0, width: 0 },
  { indent: 0, width: 52 },
  { indent: 1, width: 40 },
  { indent: 1, width: 62 },
  { indent: 2, width: 32, secondary: 22 },
  { indent: 2, width: 48 },
  { indent: 1, width: 28 },
  { indent: 0, width: 12 },
];

export const WorkspaceSkeleton: React.FC<WorkspaceSkeletonProps> = React.memo(
  ({ palette, projectPath }) => {
    const projectName = projectPath ? getWorkspaceFolderName(projectPath) : null;
    const hairline = hexWithAlpha(palette.border, palette.isLight ? 0.45 : 0.28);

    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        aria-label={projectName ? `Opening project ${projectName}` : 'Loading workspace'}
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden select-none"
        style={{ backgroundColor: palette.bg }}
      >
        {/* Tab bar shimmer strip matching EditorTabBar height (h-9) */}
        <div
          className="flex h-9 shrink-0 items-center gap-1.5 px-2.5"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.55),
            borderBottom: `1px solid ${hairline}`,
          }}
        >
          {[112, 92, 104].map((w, idx) => (
            <div
              key={idx}
              className="flex h-6 items-center gap-1.5 rounded-md px-2"
              style={{
                backgroundColor:
                  idx === 0 ? hexWithAlpha(palette.text, palette.isLight ? 0.06 : 0.07) : 'transparent',
              }}
            >
              <span
                className="mf-skeleton h-2.5 w-2.5 shrink-0 rounded-[2px]"
                style={{ animationDelay: `${idx * 90}ms`, opacity: idx === 0 ? 0.75 : 0.4 }}
              />
              <span
                className="mf-skeleton h-2 rounded-full"
                style={{
                  width: `${w - 28}px`,
                  animationDelay: `${idx * 90}ms`,
                  opacity: idx === 0 ? 0.85 : 0.45,
                }}
              />
            </div>
          ))}
        </div>

        {/* Breadcrumb shimmer bar */}
        <div
          className="flex h-7 shrink-0 items-center gap-2 px-4"
          style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.14)}` }}
        >
          <span className="mf-skeleton h-2 w-16 rounded-full" style={{ opacity: 0.45 }} />
          <span className="text-[10px] opacity-25" style={{ color: palette.muted }}>
            /
          </span>
          <span
            className="mf-skeleton h-2 w-24 rounded-full"
            style={{ animationDelay: '80ms', opacity: 0.6 }}
          />
        </div>

        {/* Full-canvas code editor skeleton */}
        <div className="relative min-h-0 flex-1 overflow-hidden px-4 py-4">
          <div className="space-y-2.5">
            {CODE_ROWS.map((row, idx) => (
              <div key={idx} className="flex h-4 items-center gap-4">
                <span
                  className="mf-skeleton h-2 w-5 shrink-0 rounded-full"
                  style={{ animationDelay: `${idx * 35}ms`, opacity: 0.28 }}
                />
                {row.width > 0 ? (
                  <div
                    className="flex min-w-0 flex-1 items-center gap-2.5"
                    style={{ paddingLeft: `${row.indent * 22}px` }}
                  >
                    <span
                      className="mf-skeleton h-2.5 rounded-full"
                      style={{
                        width: `${row.width}%`,
                        maxWidth: `${row.width * 7}px`,
                        animationDelay: `${idx * 35}ms`,
                        opacity: 0.62,
                      }}
                    />
                    {row.secondary && (
                      <span
                        className="mf-skeleton h-2.5 rounded-full"
                        style={{
                          width: `${row.secondary}%`,
                          maxWidth: `${row.secondary * 6}px`,
                          animationDelay: `${idx * 35 + 120}ms`,
                          opacity: 0.36,
                        }}
                      />
                    )}
                  </div>
                ) : (
                  <span className="h-2.5" />
                )}
              </div>
            ))}
          </div>

          {/* Quiet floating switching indicator (zero harsh card borders) */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
            <div
              className="flex max-w-sm items-center gap-2.5 rounded-xl px-4 py-2.5 backdrop-blur-md"
              style={{
                backgroundColor: hexWithAlpha(palette.surface, palette.isLight ? 0.88 : 0.82),
                boxShadow: `0 12px 32px ${hexWithAlpha('#000000', palette.isLight ? 0.12 : 0.35)}`,
                border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.55 : 0.32)}`,
              }}
            >
              <FolderOpen className="h-4 w-4 shrink-0" style={{ color: palette.accent }} />
              <div className="min-w-0">
                <div
                  className="flex items-center gap-2 text-xs font-medium"
                  style={{ color: palette.text }}
                >
                  <span className="truncate">
                    {projectName ? `Opening ${projectName}…` : 'Opening workspace…'}
                  </span>
                  <span
                    className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full"
                    style={{ backgroundColor: palette.accent }}
                  />
                </div>
                {projectPath && (
                  <div
                    className="truncate font-mono text-[10px] opacity-60"
                    style={{ color: palette.muted }}
                  >
                    {projectPath}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
);

WorkspaceSkeleton.displayName = 'WorkspaceSkeleton';
