/**
 * @file src/features/learn/LearnerWelcomeCard.tsx
 * @description Clean VS Code-style empty editor welcome canvas shown when no file tab is open.
 * Features Start quick actions (New File, Open Project, New Query, Connect Database) alongside
 * persistent Recent Projects for instant one-click switching, fully theme-aware for light & dark themes.
 */
import React, { useState } from 'react';
import { Check, Database, FileCode2, FilePlus2, FolderOpen, X } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { PracticeSnippet } from './practiceSnippets';
import { areWorkspaceRootsEqual, getWorkspaceFolderName } from '../../utils/workspacePath';

interface LearnerWelcomeCardProps {
  palette: ThemePalette;
  recentProjects?: string[];
  currentProjectPath?: string | null;
  loadingProjectPath?: string | null;
  isWorkspaceLoading?: boolean;
  onOpenFolder?: () => void;
  onOpenRecentProject?: (rootPath: string) => void;
  onRemoveRecentProject?: (rootPath: string) => void;
  onNewFile: () => void;
  onNewSqlQuery: () => void;
  onConnectDatabase: () => void;
  onOpenSnippet: (snippet: PracticeSnippet) => void;
}

export const LearnerWelcomeCard: React.FC<LearnerWelcomeCardProps> = ({
  palette,
  recentProjects = [],
  currentProjectPath = null,
  loadingProjectPath = null,
  isWorkspaceLoading = false,
  onOpenFolder,
  onOpenRecentProject,
  onRemoveRecentProject,
  onNewFile,
  onNewSqlQuery,
  onConnectDatabase,
}) => {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const hoverBg = hexWithAlpha(palette.text, palette.isLight ? 0.055 : 0.06);

  const actions = [
    {
      label: 'New File',
      shortcut: 'Ctrl+N',
      icon: <FilePlus2 className="h-3.5 w-3.5" />,
      onClick: onNewFile,
    },
    ...(onOpenFolder
      ? [
          {
            label: 'Open Project',
            shortcut: 'Ctrl+K O',
            icon: <FolderOpen className="h-3.5 w-3.5" />,
            onClick: onOpenFolder,
          },
        ]
      : []),
    {
      label: 'New Query',
      shortcut: 'Ctrl+Enter',
      icon: <FileCode2 className="h-3.5 w-3.5" />,
      onClick: onNewSqlQuery,
    },
    {
      label: 'Connect Database',
      shortcut: 'Ctrl+,',
      icon: <Database className="h-3.5 w-3.5" />,
      onClick: onConnectDatabase,
    },
  ];

  const hasRecent = recentProjects.length > 0 && Boolean(onOpenRecentProject);

  return (
    <div
      className="@container relative flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-4 py-8 select-none @[420px]:px-6"
      style={{
        color: palette.muted,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Crisp, responsive background watermark behind all Start & Recent items (zero glow) */}
      <img
        src="/icon.png"
        alt=""
        aria-hidden="true"
        draggable={false}
        className="pointer-events-none absolute top-1/2 left-1/2 z-0 -translate-x-1/2 -translate-y-1/2 object-contain"
        style={{
          width: 'clamp(140px, 40cqw, 290px)',
          height: 'clamp(140px, 40cqw, 290px)',
          opacity: palette.isLight ? 0.08 : 0.1,
        }}
      />

      <div className={`relative z-10 m-auto flex w-full min-w-0 ${hasRecent ? 'max-w-2xl' : 'max-w-xs'} flex-col items-center gap-7`}>

        {/* Container-responsive Start / Recent Grid: stacks cleanly whenever sidebar + Mentor narrow the canvas */}
        <div
          className={`grid w-full min-w-0 gap-7 ${
            hasRecent ? 'grid-cols-1 @[540px]:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] @[540px]:gap-8' : 'grid-cols-1'
          }`}
        >
          {/* Start Actions */}
          <div className="min-w-0 space-y-2">
            <div
              className="px-2.5 text-[10.5px] font-semibold tracking-wider uppercase opacity-70"
              style={{ color: palette.muted }}
            >
              Start
            </div>
            <div className="space-y-0.5">
              {actions.map((item) => {
                const key = `act:${item.label}`;
                const isHov = hoveredKey === key;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.onClick}
                    onMouseEnter={() => setHoveredKey(key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    className="flex w-full min-w-0 cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-xs transition-colors"
                    style={{
                      color: hexWithAlpha(palette.text, isHov ? 0.98 : 0.82),
                      backgroundColor: isHov ? hoverBg : 'transparent',
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="shrink-0 transition-opacity"
                        style={{ color: palette.accent, opacity: isHov ? 1 : 0.78 }}
                      >
                        {item.icon}
                      </span>
                      <span className="whitespace-nowrap font-medium">{item.label}</span>
                    </span>
                    <kbd
                      className="hidden shrink-0 font-mono text-[10px] whitespace-nowrap opacity-60 @[260px]:inline"
                      style={{ color: palette.muted }}
                    >
                      {item.shortcut}
                    </kbd>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Recent Projects */}
          {hasRecent && (
            <div className="min-w-0 space-y-2">
              <div
                className="px-2.5 text-[10.5px] font-semibold tracking-wider uppercase opacity-70"
                style={{ color: palette.muted }}
              >
                Recent Projects
              </div>
              <div className="space-y-0.5">
                {recentProjects.slice(0, 8).map((projPath) => {
                  const key = `rec:${projPath}`;
                  const isHov = hoveredKey === key;
                  const name = getWorkspaceFolderName(projPath);
                  const isCurrent = areWorkspaceRootsEqual(currentProjectPath, projPath);
                  const isOpening = isWorkspaceLoading && areWorkspaceRootsEqual(loadingProjectPath, projPath);
                  const currentGreen = palette.isLight ? '#059669' : '#22C55E';
                  return (
                    <div
                      key={projPath}
                      onMouseEnter={() => setHoveredKey(key)}
                      onMouseLeave={() => setHoveredKey(null)}
                      className="group flex min-w-0 items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 transition-colors"
                      style={{
                        backgroundColor: isOpening
                          ? hexWithAlpha(palette.accent, 0.1)
                          : isHov
                            ? hoverBg
                            : isCurrent
                              ? hexWithAlpha(currentGreen, palette.isLight ? 0.08 : 0.1)
                              : 'transparent',
                        boxShadow: isCurrent
                          ? `inset 0 0 0 1px ${hexWithAlpha(currentGreen, palette.isLight ? 0.25 : 0.28)}`
                          : 'none',
                      }}
                    >
                      <button
                        type="button"
                        disabled={isWorkspaceLoading}
                        onClick={() => onOpenRecentProject?.(projPath)}
                        title={isCurrent ? `${projPath} (current project)` : projPath}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left disabled:cursor-wait"
                      >
                        <span className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
                          style={{
                            backgroundColor: isCurrent
                              ? hexWithAlpha(currentGreen, palette.isLight ? 0.14 : 0.16)
                              : 'transparent',
                          }}
                        >
                          <FolderOpen
                            className="h-3.5 w-3.5 shrink-0"
                            style={{
                              color: isCurrent ? currentGreen : palette.accent,
                              opacity: isCurrent || isHov || isOpening ? 1 : 0.72,
                            }}
                          />
                          {isCurrent && (
                            <span
                              aria-hidden="true"
                              className="absolute -right-0.5 -bottom-0.5 flex h-2.5 w-2.5 items-center justify-center rounded-full"
                              style={{
                                backgroundColor: currentGreen,
                                boxShadow: `0 0 0 1.5px ${palette.bg}`,
                              }}
                            >
                              <Check className="h-[6.5px] w-[6.5px] text-white" strokeWidth={3.5} />
                            </span>
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              className="truncate text-xs font-medium"
                              style={{ color: hexWithAlpha(palette.text, isCurrent || isHov ? 0.98 : 0.85) }}
                            >
                              {name}
                            </span>
                            {isOpening && (
                              <span
                                className="shrink-0 text-[10px] font-medium"
                                style={{ color: palette.accent }}
                              >
                                Opening…
                              </span>
                            )}
                          </span>
                          <span
                            className="block truncate font-mono text-[10px] opacity-60"
                            style={{ color: palette.muted }}
                          >
                            {projPath}
                          </span>
                        </span>
                      </button>
                      {isCurrent && !isOpening ? (
                        <span
                          aria-label="Current project"
                          title="Current project"
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full"
                          style={{
                            backgroundColor: currentGreen,
                            boxShadow: `0 0 0 2px ${hexWithAlpha(currentGreen, palette.isLight ? 0.18 : 0.22)}`,
                          }}
                        >
                          <Check className="h-3 w-3 text-white" strokeWidth={3} />
                        </span>
                      ) : onRemoveRecentProject && !isOpening ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveRecentProject(projPath);
                          }}
                          title="Remove from recent"
                          aria-label={`Remove ${name} from recent projects`}
                          className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded opacity-0 transition-opacity group-hover:opacity-65 hover:!opacity-100"
                          style={{ color: palette.muted }}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Quiet Shortcut Footer */}
        <div
          className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10.5px] opacity-60"
          style={{ color: palette.muted }}
        >
          <span className="whitespace-nowrap">
            <kbd className="font-mono">Ctrl+P</kbd> Open file
          </span>
          <span className="hidden @[260px]:inline">·</span>
          <span className="whitespace-nowrap">
            <kbd className="font-mono">Ctrl+Shift+P</kbd> Commands
          </span>
        </div>
      </div>
    </div>
  );
};
