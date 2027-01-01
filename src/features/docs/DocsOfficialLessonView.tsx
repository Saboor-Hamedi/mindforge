/**
 * DocsOfficialLessonView.tsx
 * -----------------------------------------------------------------------------
 * Renders the Official External Docs (`.doc`) learning experience inside
 * `DocsHubView`: namespace header, Structured Guide vs. Official Upstream mode
 * toggle, Copy Example CTA, chapter switcher tabs, and lesson renderer.
 */

import React from 'react';
import { Check, Copy, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { MarkdownRenderer } from '../../utils/markdown';
import {
  LoadedTutorialLesson,
  OFFICIAL_DOC_NAMESPACES,
  TUTORIAL_LESSONS,
} from '../tutorials/tutorialFetcher';
import { CURRICULUM_LESSONS } from '../tutorials/curriculumData';
import { CurriculumLessonView } from '../tutorials/CurriculumLessonView';

type OfficialNamespace = (typeof OFFICIAL_DOC_NAMESPACES)[number];
type TutorialLessonMeta = (typeof TUTORIAL_LESSONS)[number];
type CurriculumLesson = (typeof CURRICULUM_LESSONS)[number];

interface DocsOfficialLessonViewProps {
  activeOfficialNs: OfficialNamespace;
  activeLessonMeta: TutorialLessonMeta;
  lessonsForActiveNs: TutorialLessonMeta[];
  curriculumForActiveNs: CurriculumLesson[];
  activeCurriculumLesson: CurriculumLesson | null;
  completedLessons: Set<string>;
  nsCompletedCount: number;
  docSourceMode: 'guide' | 'upstream';
  loadedLesson: LoadedTutorialLesson | null;
  lessonLoading: boolean;
  copiedId: string | null;
  files: FileWithPath[];
  palette: ThemePalette;
  onSetDocSourceMode: (mode: 'guide' | 'upstream') => void;
  onSelectCurriculumId: (id: string) => void;
  onSelectLessonId: (id: string) => void;
  onToggleLessonComplete: (id: string) => void;
  onRefreshUpstream: (id: string) => void;
  onCopy: (id: string, text: string) => void;
  onOpenFileById: (id: string) => void;
}

export const DocsOfficialLessonView: React.FC<DocsOfficialLessonViewProps> = React.memo(({
  activeOfficialNs,
  activeLessonMeta,
  lessonsForActiveNs,
  curriculumForActiveNs,
  activeCurriculumLesson,
  completedLessons,
  nsCompletedCount,
  docSourceMode,
  loadedLesson,
  lessonLoading,
  copiedId,
  files,
  palette,
  onSetDocSourceMode,
  onSelectCurriculumId,
  onSelectLessonId,
  onToggleLessonComplete,
  onRefreshUpstream,
  onCopy,
  onOpenFileById,
}) => (
  <div className="mx-auto max-w-3xl space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-center gap-3">
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg font-mono text-sm font-bold"
          style={{
            backgroundColor: hexWithAlpha(activeOfficialNs.accentColor, 0.18),
            color: activeOfficialNs.accentColor,
          }}
        >
          {activeOfficialNs.monogram}
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-mono text-[18px] font-bold tracking-tight" style={{ color: palette.text }}>
              {activeOfficialNs.label}
            </h1>
            {loadedLesson && (
              <span
                className="rounded px-1.5 py-0.5 font-mono text-[9.5px] uppercase"
                style={{
                  backgroundColor:
                    loadedLesson.source === 'offline'
                      ? hexWithAlpha(palette.border, 0.35)
                      : 'rgba(16, 185, 129, 0.14)',
                  color: loadedLesson.source === 'offline' ? palette.muted : '#34D399',
                }}
              >
                {loadedLesson.source}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[12px]" style={{ color: palette.muted }}>
            {activeOfficialNs.tagline} · <span className="opacity-80">{activeOfficialNs.sourceLabel}</span>
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {activeLessonMeta.sourceUrl && (
          <div
            className="flex items-center rounded-md p-0.5"
            style={{ backgroundColor: hexWithAlpha(palette.surface, 0.75) }}
          >
            <button
              type="button"
              onClick={() => onSetDocSourceMode('guide')}
              className="cursor-pointer rounded px-2 py-1 text-[10.5px] font-medium transition-colors"
              style={{
                backgroundColor: docSourceMode === 'guide' ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                color: docSourceMode === 'guide' ? palette.accent : palette.muted,
              }}
            >
              Structured Guide
            </button>
            <button
              type="button"
              onClick={() => onSetDocSourceMode('upstream')}
              className="cursor-pointer rounded px-2 py-1 text-[10.5px] font-medium transition-colors"
              style={{
                backgroundColor: docSourceMode === 'upstream' ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                color: docSourceMode === 'upstream' ? palette.accent : palette.muted,
              }}
            >
              Official Upstream
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => onCopy(`starter_${activeLessonMeta.id}`, activeLessonMeta.practiceStarterCode)}
          data-tooltip="Copy runnable example to clipboard (never clutters your Explorer)"
          className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.65),
            color: palette.text,
          }}
        >
          {copiedId === `starter_${activeLessonMeta.id}` ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              <span>Copied Example</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" style={{ color: palette.accent }} />
              <span>Copy Example</span>
            </>
          )}
        </button>

        {activeLessonMeta.sourceUrl && docSourceMode === 'upstream' && (
          <>
            <button
              type="button"
              disabled={lessonLoading}
              onClick={() => onRefreshUpstream(activeLessonMeta.id)}
              data-tooltip="Refresh live from official GitHub source"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md opacity-75 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100 disabled:opacity-40"
              style={{ color: palette.muted }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${lessonLoading ? 'animate-spin' : ''}`} />
            </button>
            <a
              href={activeLessonMeta.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-tooltip="Open raw upstream source"
              className="flex h-7 w-7 items-center justify-center rounded-md opacity-75 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </>
        )}
      </div>
    </div>

    {docSourceMode === 'guide' && curriculumForActiveNs.length > 0 && (
      <div
        className="flex flex-wrap items-center justify-between gap-2 pb-3"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.25)}` }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {curriculumForActiveNs.map((c) => {
            const isAct = c.id === activeCurriculumLesson?.id;
            const isDone = completedLessons.has(c.id);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onSelectCurriculumId(c.id)}
                className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors"
                style={{
                  backgroundColor: isAct
                    ? hexWithAlpha(palette.accent, 0.16)
                    : hexWithAlpha(palette.surface, 0.5),
                  color: isAct ? palette.accent : palette.muted,
                }}
              >
                {isDone && <Check className="h-3 w-3 text-emerald-400" />}
                <span>{c.title}</span>
              </button>
            );
          })}
        </div>
        <span className="font-mono text-[10.5px] tabular-nums" style={{ color: palette.muted }}>
          {nsCompletedCount}/{curriculumForActiveNs.length} complete
        </span>
      </div>
    )}

    {docSourceMode === 'upstream' && lessonsForActiveNs.length > 1 && (
      <div
        className="flex flex-wrap items-center gap-1.5 pb-3"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.25)}` }}
      >
        {lessonsForActiveNs.map((lesson) => {
          const isAct = lesson.id === activeLessonMeta.id;
          return (
            <button
              key={lesson.id}
              type="button"
              onClick={() => onSelectLessonId(lesson.id)}
              className="cursor-pointer rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors"
              style={{
                backgroundColor: isAct
                  ? hexWithAlpha(palette.accent, 0.16)
                  : hexWithAlpha(palette.surface, 0.5),
                color: isAct ? palette.accent : palette.muted,
              }}
            >
              {lesson.title}
            </button>
          );
        })}
      </div>
    )}

    <div className="space-y-6 pt-1">
      {docSourceMode === 'upstream' ? (
        lessonLoading ? (
          <div className="flex items-center gap-2 py-10 text-xs" style={{ color: palette.muted }}>
            <Loader2 className="h-4 w-4 animate-spin" style={{ color: palette.accent }} />
            <span>Fetching live upstream {activeOfficialNs.label}…</span>
          </div>
        ) : (
          <MarkdownRenderer
            content={loadedLesson ? loadedLesson.markdown : activeLessonMeta.fallbackMarkdown}
            palette={palette}
            files={files}
            onOpenWikilink={(target) => {
              const found = files.find((f) => f.path.toLowerCase().includes(target.toLowerCase()));
              if (found) onOpenFileById(found.id);
            }}
            fontSize={13}
          />
        )
      ) : activeCurriculumLesson ? (
        <CurriculumLessonView
          lesson={activeCurriculumLesson}
          palette={palette}
          completed={completedLessons.has(activeCurriculumLesson.id)}
          onToggleComplete={onToggleLessonComplete}
        />
      ) : null}
    </div>
  </div>
));
