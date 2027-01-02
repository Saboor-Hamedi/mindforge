/**
 * @file src/features/officialDocs/OfficialDocsView.tsx
 * @description Completely isolated Official External Documentation viewer (`.doc` namespaces:
 * `neovim.doc`, `python.doc`, `postgresql.doc`, `sql.doc`, `sqlite.doc`).
 * Intentionally separated from Agent Brain (`DocsHubView`) so language/tool docs never
 * mix with MindForge's internal Agent Brain, `init.lua` recipes, or IDE reference.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookMarked, Search, X } from 'lucide-react';
import { FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { WorkbenchSplitView } from '../../components/WorkbenchSplitView';
import { DocsOfficialLessonView } from '../docs/DocsOfficialLessonView';
import {
  LoadedTutorialLesson,
  loadTutorialLesson,
  OFFICIAL_DOC_NAMESPACES,
  OfficialDocNamespaceId,
  resolveOfficialDocNamespace,
  TUTORIAL_LESSONS,
} from '../tutorials/tutorialFetcher';
import { CURRICULUM_LESSONS } from '../tutorials/curriculumData';
import { getAppConfig, setAppConfig } from '../../utils/appConfigStore';

const PROGRESS_KEY = 'mf_doc_completed_v1';

function loadCompletedLessons(): Set<string> {
  const arr = getAppConfig<unknown>(PROGRESS_KEY, []);
  return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === 'string')) : new Set();
}

function resolveNsId(initialDocId?: string): OfficialDocNamespaceId {
  if (!initialDocId) return 'python.doc';
  const match = resolveOfficialDocNamespace(initialDocId);
  return match ? match.id : 'python.doc';
}

interface OfficialDocsViewProps {
  files: FileWithPath[];
  palette: ThemePalette;
  initialDocId?: string;
  sidebarWidth?: number;
  onResizeSidebarWidth?: (nextWidth: number) => void;
  onOpenFileById: (id: string) => void;
  onClose: () => void;
}

export const OfficialDocsView: React.FC<OfficialDocsViewProps> = ({
  files,
  palette,
  initialDocId,
  sidebarWidth = 228,
  onResizeSidebarWidth,
  onOpenFileById,
  onClose,
}) => {
  const [activeDocId, setActiveDocId] = useState<OfficialDocNamespaceId>(() => resolveNsId(initialDocId));
  const [navSearch, setNavSearch] = useState('');
  const [activeLessonId, setActiveLessonId] = useState<string>(TUTORIAL_LESSONS[0].id);
  const [activeCurriculumId, setActiveCurriculumId] = useState<string>(CURRICULUM_LESSONS[0].id);
  const [completedLessons, setCompletedLessons] = useState<Set<string>>(() => loadCompletedLessons());
  const [docSourceMode, setDocSourceMode] = useState<'guide' | 'upstream'>('guide');
  const [loadedLesson, setLoadedLesson] = useState<LoadedTutorialLesson | null>(null);
  const [lessonLoading, setLessonLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [focusedIdx, setFocusedIdx] = useState(0);
  const contentScrollRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialDocId) setActiveDocId(resolveNsId(initialDocId));
  }, [initialDocId]);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const onOpenOfficial = (e: Event) => {
      const target = (e as CustomEvent<string>).detail;
      if (typeof target === 'string' && target.trim()) {
        setActiveDocId(resolveNsId(target));
      }
    };
    window.addEventListener('mf:open-official-doc', onOpenOfficial);
    return () => window.removeEventListener('mf:open-official-doc', onOpenOfficial);
  }, []);

  const q = navSearch.trim().toLowerCase();
  const filteredOfficial = useMemo(
    () =>
      !q
        ? OFFICIAL_DOC_NAMESPACES
        : OFFICIAL_DOC_NAMESPACES.filter(
            (n) =>
              n.id.toLowerCase().includes(q) ||
              n.label.toLowerCase().includes(q) ||
              n.tagline.toLowerCase().includes(q) ||
              n.track.toLowerCase().includes(q)
          ),
    [q]
  );

  useEffect(() => {
    const idx = filteredOfficial.findIndex((n) => n.id === activeDocId);
    setFocusedIdx(idx >= 0 ? idx : 0);
  }, [filteredOfficial, activeDocId]);

  const handleNavKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (filteredOfficial.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = Math.min(filteredOfficial.length - 1, focusedIdx + 1);
      setFocusedIdx(next);
      setActiveDocId(filteredOfficial[next].id);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const next = Math.max(0, focusedIdx - 1);
      setFocusedIdx(next);
      setActiveDocId(filteredOfficial[next].id);
    } else if (e.key === 'Escape' && navSearch) {
      e.preventDefault();
      setNavSearch('');
    }
  };

  const activeOfficialNs = useMemo(
    () => OFFICIAL_DOC_NAMESPACES.find((n) => n.id === activeDocId) ?? OFFICIAL_DOC_NAMESPACES[0],
    [activeDocId]
  );

  const lessonsForActiveNs = useMemo(
    () => TUTORIAL_LESSONS.filter((l) => l.track === activeOfficialNs.track),
    [activeOfficialNs]
  );

  useEffect(() => {
    if (lessonsForActiveNs.length === 0) return;
    if (!lessonsForActiveNs.some((l) => l.id === activeLessonId)) {
      setActiveLessonId(lessonsForActiveNs[0].id);
    }
  }, [lessonsForActiveNs, activeLessonId]);

  const fetchLesson = useCallback(async (id: string, forceRefresh = false) => {
    setLessonLoading(true);
    try {
      const res = await loadTutorialLesson(id, { forceRefresh });
      setLoadedLesson(res);
    } finally {
      setLessonLoading(false);
    }
  }, []);

  useEffect(() => {
    if (docSourceMode !== 'upstream') return;
    if (!lessonsForActiveNs.some((l) => l.id === activeLessonId)) return;
    void fetchLesson(activeLessonId, false);
  }, [docSourceMode, activeLessonId, lessonsForActiveNs, fetchLesson]);

  const toggleLessonComplete = useCallback((id: string) => {
    setCompletedLessons((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      setAppConfig(PROGRESS_KEY, Array.from(next));
      return next;
    });
  }, []);

  const activeLessonMeta = useMemo(
    () => lessonsForActiveNs.find((l) => l.id === activeLessonId) ?? lessonsForActiveNs[0] ?? null,
    [lessonsForActiveNs, activeLessonId]
  );

  const curriculumForActiveNs = useMemo(
    () => CURRICULUM_LESSONS.filter((c) => c.docId === activeOfficialNs.id),
    [activeOfficialNs]
  );

  useEffect(() => {
    if (curriculumForActiveNs.length === 0) return;
    if (!curriculumForActiveNs.some((c) => c.id === activeCurriculumId)) {
      setActiveCurriculumId(curriculumForActiveNs[0].id);
    }
  }, [curriculumForActiveNs, activeCurriculumId]);

  const activeCurriculumLesson = useMemo(
    () =>
      curriculumForActiveNs.find((c) => c.id === activeCurriculumId) ??
      curriculumForActiveNs[0] ??
      null,
    [curriculumForActiveNs, activeCurriculumId]
  );

  const nsCompletedCount = useMemo(
    () => curriculumForActiveNs.filter((c) => completedLessons.has(c.id)).length,
    [curriculumForActiveNs, completedLessons]
  );

  const handleCopy = useCallback((id: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  }, []);

  return (
    <WorkbenchSplitView
      sidebarWidth={sidebarWidth}
      onResizeSidebarWidth={onResizeSidebarWidth}
      sidebarTitle="Official Docs"
      activeBreadcrumb={activeOfficialNs.id}
      palette={palette}
      onClose={onClose}
      contentRef={contentScrollRef}
      contentClassName="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto px-8 py-7 sm:px-11"
      sidebarSubHeader={
        <div className="flex w-full items-center gap-1.5 px-1">
          <Search className="h-3 w-3 shrink-0 opacity-50" style={{ color: palette.muted }} />
          <input
            ref={searchInputRef}
            value={navSearch}
            onChange={(e) => setNavSearch(e.target.value)}
            onKeyDown={handleNavKeyDown}
            placeholder="python.doc, neovim.doc..."
            aria-label="Search official documentation"
            className="min-w-0 flex-1 bg-transparent text-[11px] outline-none"
            style={{ color: palette.text }}
          />
          {navSearch && (
            <button
              type="button"
              onClick={() => setNavSearch('')}
              className="cursor-pointer opacity-60 hover:opacity-100"
              style={{ color: palette.muted }}
              aria-label="Clear search"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      }
      sidebarBody={
        <div className="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto py-1">
          <div
            className="flex items-center justify-between px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider"
            style={{ color: palette.muted }}
          >
            <span className="flex items-center gap-1.5">
              <BookMarked className="h-3 w-3" style={{ color: palette.accent }} />
              <span>Language & Tools</span>
            </span>
            <span className="font-mono opacity-70">{filteredOfficial.length}</span>
          </div>
          {filteredOfficial.map((ns) => {
            const active = activeDocId === ns.id;
            return (
              <button
                key={ns.id}
                type="button"
                onClick={() => setActiveDocId(ns.id)}
                className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left transition-colors hover:bg-[var(--mf-hover)]"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                }}
              >
                <span
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded font-mono text-[9.5px] font-bold"
                  style={{
                    backgroundColor: hexWithAlpha(ns.accentColor, 0.18),
                    color: ns.accentColor,
                  }}
                >
                  {ns.monogram}
                </span>
                <div className="min-w-0 flex-1">
                  <div
                    className="truncate font-mono text-[11.5px] font-medium"
                    style={{ color: active ? palette.accent : palette.text }}
                  >
                    {ns.label}
                  </div>
                  <div className="truncate text-[10px]" style={{ color: palette.muted }}>
                    {ns.tagline}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      }
    >
      {activeLessonMeta && (
        <DocsOfficialLessonView
          activeOfficialNs={activeOfficialNs}
          activeLessonMeta={activeLessonMeta}
          lessonsForActiveNs={lessonsForActiveNs}
          curriculumForActiveNs={curriculumForActiveNs}
          activeCurriculumLesson={activeCurriculumLesson}
          completedLessons={completedLessons}
          nsCompletedCount={nsCompletedCount}
          docSourceMode={docSourceMode}
          loadedLesson={loadedLesson}
          lessonLoading={lessonLoading}
          copiedId={copiedId}
          files={files}
          palette={palette}
          onSetDocSourceMode={setDocSourceMode}
          onSelectCurriculumId={setActiveCurriculumId}
          onSelectLessonId={setActiveLessonId}
          onToggleLessonComplete={toggleLessonComplete}
          onRefreshUpstream={(id) => void fetchLesson(id, true)}
          onCopy={handleCopy}
          onOpenFileById={onOpenFileById}
        />
      )}
    </WorkbenchSplitView>
  );
};
