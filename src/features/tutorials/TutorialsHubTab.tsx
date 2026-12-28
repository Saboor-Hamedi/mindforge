/**
 * @file src/features/tutorials/TutorialsHubTab.tsx
 * @description Live interactive tutorials view for Neovim (:Tutor), Python, SQL, and PostgreSQL,
 * fetching free open-source official docs from GitHub Raw with 1-click "Open Practice File" in Editor.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Code2,
  Database,
  ExternalLink,
  Loader2,
  Play,
  RefreshCw,
  Terminal,
} from 'lucide-react';
import { FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { MarkdownRenderer } from '../../utils/markdown';
import {
  LoadedTutorialLesson,
  loadTutorialLesson,
  TUTORIAL_LESSONS,
  TutorialTrackId,
} from './tutorialFetcher';

interface TutorialsHubTabProps {
  palette: ThemePalette;
  files: FileWithPath[];
  onOpenPracticeFile: (path: string, content: string) => void;
  onOpenTutorInEditor?: () => void;
}

const TRACKS: Array<{ id: TutorialTrackId | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'neovim', label: 'Neovim' },
  { id: 'python', label: 'Python' },
  { id: 'postgresql', label: 'PostgreSQL' },
  { id: 'sql', label: 'SQL' },
];

export const TutorialsHubTab: React.FC<TutorialsHubTabProps> = ({
  palette,
  files,
  onOpenPracticeFile,
  onOpenTutorInEditor,
}) => {
  const [activeTrack, setActiveTrack] = useState<TutorialTrackId | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string>(TUTORIAL_LESSONS[0].id);
  const [loaded, setLoaded] = useState<LoadedTutorialLesson | null>(null);
  const [loading, setLoading] = useState(false);

  const visibleLessons = useMemo(
    () =>
      activeTrack === 'all'
        ? TUTORIAL_LESSONS
        : TUTORIAL_LESSONS.filter((l) => l.track === activeTrack),
    [activeTrack]
  );

  useEffect(() => {
    if (!visibleLessons.some((l) => l.id === selectedId) && visibleLessons[0]) {
      setSelectedId(visibleLessons[0].id);
    }
  }, [visibleLessons, selectedId]);

  const fetchLesson = async (id: string, forceRefresh = false) => {
    setLoading(true);
    try {
      const res = await loadTutorialLesson(id, { forceRefresh });
      setLoaded(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchLesson(selectedId, false);
  }, [selectedId]);

  const activeMeta =
    TUTORIAL_LESSONS.find((l) => l.id === selectedId) ?? TUTORIAL_LESSONS[0];

  const trackIcon = (track: TutorialTrackId) => {
    if (track === 'neovim') return <Terminal className="h-3.5 w-3.5" />;
    if (track === 'python') return <Code2 className="h-3.5 w-3.5" />;
    return <Database className="h-3.5 w-3.5" />;
  };

  return (
    <div className="space-y-6">
      {/* Header + Track Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight" style={{ color: palette.text }}>
            Interactive Tutorials
          </h1>
          <p className="mt-1 text-[12.5px]" style={{ color: palette.muted }}>
            Live official lessons from Neovim, Python.org (CPython), and PostgreSQL — open any exercise directly in the editor.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {TRACKS.map((t) => {
            const active = activeTrack === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTrack(t.id)}
                className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.accent, 0.16) : hexWithAlpha(palette.surface, 0.55),
                  color: active ? palette.accent : palette.muted,
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Lesson Selector Grid */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {visibleLessons.map((lesson) => {
          const isSel = lesson.id === selectedId;
          return (
            <button
              key={lesson.id}
              type="button"
              onClick={() => setSelectedId(lesson.id)}
              className="flex cursor-pointer items-start gap-2.5 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-[var(--mf-hover)]"
              style={{
                backgroundColor: isSel
                  ? hexWithAlpha(palette.accent, 0.13)
                  : hexWithAlpha(palette.surface, 0.45),
                border: `1px solid ${isSel ? hexWithAlpha(palette.accent, 0.45) : hexWithAlpha(palette.border, 0.25)}`,
              }}
            >
              <span
                className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
                style={{
                  backgroundColor: hexWithAlpha(palette.accent, 0.14),
                  color: palette.accent,
                }}
              >
                {trackIcon(lesson.track)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[12.5px] font-semibold" style={{ color: palette.text }}>
                  {lesson.title}
                </div>
                <div className="mt-0.5 line-clamp-1 text-[11px]" style={{ color: palette.muted }}>
                  {lesson.subtitle}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Lesson Action Bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3.5 py-2.5"
        style={{
          backgroundColor: hexWithAlpha(palette.surface, 0.55),
          border: `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
        }}
      >
        <div className="flex min-w-0 items-center gap-2 text-[11px]" style={{ color: palette.muted }}>
          <BookOpen className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
          <span className="truncate font-medium" style={{ color: palette.text }}>
            {activeMeta.sourceLabel}
          </span>
          {loaded && (
            <span
              className="rounded px-1.5 py-0.5 font-mono text-[9.5px] uppercase"
              style={{
                backgroundColor:
                  loaded.source === 'offline'
                    ? hexWithAlpha(palette.border, 0.35)
                    : 'rgba(16, 185, 129, 0.14)',
                color: loaded.source === 'offline' ? palette.muted : '#34D399',
              }}
            >
              {loaded.source}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeMeta.id === 'neovim-tutor' && onOpenTutorInEditor && (
            <button
              type="button"
              onClick={onOpenTutorInEditor}
              className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-90"
              style={{ backgroundColor: palette.accent, color: palette.bg }}
            >
              <Terminal className="h-3 w-3" />
              <span>Launch Live :Tutor</span>
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              onOpenPracticeFile(activeMeta.practiceFilePath, activeMeta.practiceStarterCode)
            }
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-90"
            style={{
              backgroundColor:
                activeMeta.id === 'neovim-tutor'
                  ? hexWithAlpha(palette.accent, 0.16)
                  : palette.accent,
              color: activeMeta.id === 'neovim-tutor' ? palette.accent : palette.bg,
            }}
          >
            <Play className="h-3 w-3" />
            <span>Open Practice File</span>
          </button>

          {activeMeta.sourceUrl && (
            <>
              <button
                type="button"
                disabled={loading}
                onClick={() => void fetchLesson(activeMeta.id, true)}
                data-tooltip="Refresh live from GitHub"
                className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-75 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100 disabled:opacity-40"
                style={{ color: palette.muted }}
              >
                <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <a
                href={activeMeta.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-tooltip="View raw official source"
                className="flex h-6 w-6 items-center justify-center rounded-md opacity-75 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
                style={{ color: palette.muted }}
              >
                <ExternalLink className="h-3 w-3" />
              </a>
            </>
          )}
        </div>
      </div>

      {/* Rendered Lesson Content */}
      <div
        className="rounded-xl p-5"
        style={{
          backgroundColor: hexWithAlpha(palette.surface, 0.35),
          border: `1px solid ${hexWithAlpha(palette.border, 0.24)}`,
        }}
      >
        {loading && !loaded ? (
          <div className="flex items-center gap-2 py-8 text-xs" style={{ color: palette.muted }}>
            <Loader2 className="h-4 w-4 animate-spin" style={{ color: palette.accent }} />
            <span>Fetching official tutorial from {activeMeta.sourceLabel}…</span>
          </div>
        ) : (
          <MarkdownRenderer
            content={loaded?.markdown ?? activeMeta.fallbackMarkdown}
            palette={palette}
            files={files}
            onOpenWikilink={() => {}}
            fontSize={13}
          />
        )}
      </div>
    </div>
  );
};
