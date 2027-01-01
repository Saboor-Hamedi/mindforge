/**
 * @file src/components/DocsHubView.tsx
 * @description Unified Documentation & Learning Studio following MF IDE's exact
 * WorkbenchSplitView (`h-9` + `h-7` borderless) UI convention:
 *  - Official External Docs (Online + Offline cached): `neovim.doc`, `python.doc`,
 *    `postgresql.doc`, `sql.doc`, `sqlite.doc` (rendered by `DocsOfficialLessonView`).
 *  - Agent Brain (`/brain`): unified personal MF IDE docs indexed in SQLite FTS5.
 *  - Reference: Settings Schema & Commands/Shortcuts (`DocsReferenceViews`).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  Check,
  Copy,
  FileCode2,
  Keyboard,
  Search,
  Settings2,
  X,
} from 'lucide-react';
import { FileWithPath, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { WorkbenchSplitView } from './WorkbenchSplitView';
import { MarkdownRenderer } from '../utils/markdown';
import { BRAIN_DOCS } from '../data/brainDocs';
import { COMMAND_CATALOG } from '../utils/commands';
import { SETTINGS_SCHEMA_DOCS } from '../utils/vscodeImport';
import { KEYBOARD_SHORTCUTS } from '../data/ideDocs';
import {
  LoadedTutorialLesson,
  loadTutorialLesson,
  OFFICIAL_DOC_NAMESPACES,
  OfficialDocNamespaceId,
  resolveOfficialDocNamespace,
  TUTORIAL_LESSONS,
} from '../features/tutorials/tutorialFetcher';
import { CURRICULUM_LESSONS } from '../features/tutorials/curriculumData';
import { getAppConfig, setAppConfig } from '../utils/appConfigStore';
import { DocsOfficialLessonView } from '../features/docs/DocsOfficialLessonView';
import {
  CommandsShortcutsReferenceView,
  SettingsSchemaReferenceView,
} from '../features/docs/DocsReferenceViews';

const PROGRESS_KEY = 'mf_doc_completed_v1';

function loadCompletedLessons(): Set<string> {
  const arr = getAppConfig<unknown>(PROGRESS_KEY, []);
  return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === 'string')) : new Set();
}

interface DocsHubViewProps {
  files: FileWithPath[];
  palette: ThemePalette;
  initialPageId?: string;
  sidebarWidth?: number;
  onResizeSidebarWidth?: (nextWidth: number) => void;
  onOpenFileById: (id: string) => void;
  onCreatePythonExample: (path: string, content: string) => void;
  onOpenInitLua: () => void;
  onOpenDatabaseSettings?: () => void;
  onOpenUpdateWizard?: () => void;
  onOpenMarketplace: () => void;
  onOpenGraph: () => void;
  onExecuteCommand: (cmd: string) => void;
  onClose: () => void;
}

type Selection =
  | { kind: 'official'; docId: OfficialDocNamespaceId }
  | { kind: 'brain'; id: string }
  | { kind: 'ref'; id: 'settings-reference' | 'commands-shortcuts' };

function resolveInitialSelection(initialPageId?: string): Selection {
  if (!initialPageId) return { kind: 'official', docId: 'neovim.doc' };
  const ns = resolveOfficialDocNamespace(initialPageId);
  if (ns) return { kind: 'official', docId: ns.id };
  if (initialPageId === 'settings-reference') return { kind: 'ref', id: 'settings-reference' };
  if (initialPageId === 'commands-shortcuts') return { kind: 'ref', id: 'commands-shortcuts' };
  const brainMatch = BRAIN_DOCS.find(
    (b) => b.id === initialPageId || b.filename.toLowerCase() === initialPageId.toLowerCase()
  );
  if (brainMatch) return { kind: 'brain', id: brainMatch.id };
  return { kind: 'official', docId: 'neovim.doc' };
}

export const DocsHubView: React.FC<DocsHubViewProps> = ({
  files,
  palette,
  initialPageId,
  sidebarWidth = 228,
  onResizeSidebarWidth,
  onOpenFileById,
  onOpenInitLua,
  onExecuteCommand,
  onClose,
}) => {
  const [selection, setSelection] = useState<Selection>(() => resolveInitialSelection(initialPageId));
  const [navSearch, setNavSearch] = useState('');
  const [refFilter, setRefFilter] = useState('');
  const [settingsCat, setSettingsCat] = useState<string>('All');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const contentScrollRef = useRef<HTMLDivElement | null>(null);
  const lastGTimeRef = useRef<number>(0);

  // Neovim-style reading navigation inside Docs & Brain:
  // j/k (scroll down/up), Ctrl+D/Ctrl+U (half-page), gg/G (top/bottom)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.metaKey || e.altKey) return;
      const el = contentScrollRef.current;
      if (!el) return;

      const lower = e.key.toLowerCase();
      if (e.ctrlKey && (lower === 'd' || lower === 'u')) {
        e.preventDefault();
        const half = Math.max(180, Math.round(el.clientHeight * 0.5));
        el.scrollBy({ top: lower === 'd' ? half : -half, behavior: 'smooth' });
        return;
      }
      if (e.ctrlKey) return;

      if (e.key === 'j') {
        e.preventDefault();
        el.scrollBy({ top: 72, behavior: 'smooth' });
      } else if (e.key === 'k') {
        e.preventDefault();
        el.scrollBy({ top: -72, behavior: 'smooth' });
      } else if (e.key === 'G') {
        e.preventDefault();
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      } else if (e.key === 'g') {
        const now = performance.now();
        if (now - lastGTimeRef.current < 450) {
          e.preventDefault();
          el.scrollTo({ top: 0, behavior: 'smooth' });
          lastGTimeRef.current = 0;
        } else {
          lastGTimeRef.current = now;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const [activeLessonId, setActiveLessonId] = useState<string>(TUTORIAL_LESSONS[0].id);
  const [activeCurriculumId, setActiveCurriculumId] = useState<string>(CURRICULUM_LESSONS[0].id);
  const [completedLessons, setCompletedLessons] = useState<Set<string>>(() => loadCompletedLessons());
  const [docSourceMode, setDocSourceMode] = useState<'guide' | 'upstream'>('guide');
  const [loadedLesson, setLoadedLesson] = useState<LoadedTutorialLesson | null>(null);
  const [lessonLoading, setLessonLoading] = useState(false);

  const toggleLessonComplete = useCallback((id: string) => {
    setCompletedLessons((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      setAppConfig(PROGRESS_KEY, Array.from(next));
      return next;
    });
  }, []);

  useEffect(() => {
    if (initialPageId) setSelection(resolveInitialSelection(initialPageId));
  }, [initialPageId]);

  useEffect(() => {
    const onOpenDoc = (e: Event) => {
      const target = (e as CustomEvent<string>).detail;
      if (typeof target === 'string' && target.trim()) {
        setSelection(resolveInitialSelection(target));
      }
    };
    window.addEventListener('mf:open-doc', onOpenDoc);
    return () => window.removeEventListener('mf:open-doc', onOpenDoc);
  }, []);

  const activeOfficialNs = useMemo(() => {
    if (selection.kind !== 'official') return null;
    return OFFICIAL_DOC_NAMESPACES.find((n) => n.id === selection.docId) ?? OFFICIAL_DOC_NAMESPACES[0];
  }, [selection]);

  const lessonsForActiveNs = useMemo(() => {
    if (!activeOfficialNs) return [];
    return TUTORIAL_LESSONS.filter((l) => l.track === activeOfficialNs.track);
  }, [activeOfficialNs]);

  useEffect(() => {
    if (!activeOfficialNs || lessonsForActiveNs.length === 0) return;
    if (!lessonsForActiveNs.some((l) => l.id === activeLessonId)) {
      setActiveLessonId(lessonsForActiveNs[0].id);
    }
  }, [activeOfficialNs, lessonsForActiveNs, activeLessonId]);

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
    if (selection.kind !== 'official' || docSourceMode !== 'upstream') return;
    if (!lessonsForActiveNs.some((l) => l.id === activeLessonId)) return;
    void fetchLesson(activeLessonId, false);
  }, [selection.kind, docSourceMode, activeLessonId, lessonsForActiveNs, fetchLesson]);

  const q = navSearch.trim().toLowerCase();
  const filteredOfficial = useMemo(
    () =>
      !q
        ? OFFICIAL_DOC_NAMESPACES
        : OFFICIAL_DOC_NAMESPACES.filter(
            (n) =>
              n.id.toLowerCase().includes(q) ||
              n.tagline.toLowerCase().includes(q) ||
              n.track.toLowerCase().includes(q)
          ),
    [q]
  );

  const filteredBrain = useMemo(
    () =>
      !q
        ? BRAIN_DOCS
        : BRAIN_DOCS.filter(
            (b) =>
              b.title.toLowerCase().includes(q) ||
              b.filename.toLowerCase().includes(q) ||
              b.content.toLowerCase().includes(q)
          ),
    [q]
  );

  const activeBrainDoc = useMemo(() => {
    if (selection.kind !== 'brain') return null;
    return BRAIN_DOCS.find((b) => b.id === selection.id) ?? BRAIN_DOCS[0];
  }, [selection]);

  const activeLessonMeta = useMemo(
    () => lessonsForActiveNs.find((l) => l.id === activeLessonId) ?? lessonsForActiveNs[0] ?? null,
    [lessonsForActiveNs, activeLessonId]
  );

  const curriculumForActiveNs = useMemo(() => {
    if (!activeOfficialNs) return [];
    return CURRICULUM_LESSONS.filter((c) => c.docId === activeOfficialNs.id);
  }, [activeOfficialNs]);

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

  const filteredSettingsDocs = useMemo(() => {
    const rq = refFilter.trim().toLowerCase();
    return SETTINGS_SCHEMA_DOCS.filter((doc) => {
      if (settingsCat !== 'All' && doc.category !== settingsCat) return false;
      if (!rq) return true;
      return (
        doc.key.toLowerCase().includes(rq) ||
        doc.luaKey.toLowerCase().includes(rq) ||
        doc.label.toLowerCase().includes(rq) ||
        doc.description.toLowerCase().includes(rq)
      );
    });
  }, [refFilter, settingsCat]);

  const filteredCommands = useMemo(() => {
    const rq = refFilter.trim().toLowerCase();
    if (!rq) return COMMAND_CATALOG;
    return COMMAND_CATALOG.filter(
      (c) =>
        c.usage.toLowerCase().includes(rq) ||
        c.description.toLowerCase().includes(rq) ||
        c.category.toLowerCase().includes(rq)
    );
  }, [refFilter]);

  const filteredShortcuts = useMemo(() => {
    const rq = refFilter.trim().toLowerCase();
    if (!rq) return KEYBOARD_SHORTCUTS;
    return KEYBOARD_SHORTCUTS.filter(
      (s) =>
        s.action.toLowerCase().includes(rq) ||
        s.keys.join(' ').toLowerCase().includes(rq) ||
        s.category.toLowerCase().includes(rq)
    );
  }, [refFilter]);

  const activeBreadcrumb =
    selection.kind === 'official'
      ? selection.docId
      : selection.kind === 'brain'
        ? `brain/${activeBrainDoc?.filename ?? 'scale.md'}`
        : selection.id === 'settings-reference'
          ? 'Settings Schema'
          : 'Commands & Shortcuts';

  const handleCopy = useCallback((id: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  }, []);

  return (
    <WorkbenchSplitView
      sidebarWidth={sidebarWidth}
      onResizeSidebarWidth={onResizeSidebarWidth}
      sidebarTitle="Docs & Brain"
      activeBreadcrumb={activeBreadcrumb}
      palette={palette}
      onClose={onClose}
      topBarActions={
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenInitLua}
            className="flex h-6 cursor-pointer items-center gap-1 rounded px-2 text-[10.5px] opacity-75 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
            style={{ color: palette.text }}
          >
            <FileCode2 className="h-3 w-3" style={{ color: palette.highlight }} />
            <span>init.lua</span>
          </button>
        </div>
      }
      contentRef={contentScrollRef}
      contentClassName="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto px-8 py-7 sm:px-11"
      sidebarSubHeader={
        <div className="flex w-full items-center gap-1.5 px-1">
          <Search className="h-3 w-3 shrink-0 opacity-50" style={{ color: palette.muted }} />
          <input
            value={navSearch}
            onChange={(e) => setNavSearch(e.target.value)}
            placeholder="python.doc, sqlite.doc, brain..."
            className="min-w-0 flex-1 bg-transparent text-[11px] outline-none"
            style={{ color: palette.text }}
          />
          {navSearch && (
            <button
              type="button"
              onClick={() => setNavSearch('')}
              className="cursor-pointer opacity-60 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      }
      sidebarBody={
        <div className="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto py-1">
          {filteredOfficial.length > 0 && (
            <div className="pb-1">
              <div
                className="flex items-center justify-between px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider"
                style={{ color: palette.muted }}
              >
                <span>Official Docs</span>
                <span className="font-mono opacity-70">{filteredOfficial.length}</span>
              </div>
              {filteredOfficial.map((ns) => {
                const active = selection.kind === 'official' && selection.docId === ns.id;
                return (
                  <button
                    key={ns.id}
                    type="button"
                    onClick={() => setSelection({ kind: 'official', docId: ns.id })}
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
          )}

          {filteredBrain.length > 0 && (
            <div
              className="pb-1"
              style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.22)}` }}
            >
              <div
                className="flex items-center justify-between px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider"
                style={{ color: palette.muted }}
              >
                <span className="flex items-center gap-1">
                  <Brain className="h-3 w-3" style={{ color: palette.accent }} />
                  <span>Agent Brain</span>
                </span>
                <span className="font-mono opacity-70">/brain</span>
              </div>
              {filteredBrain.map((doc) => {
                const active = selection.kind === 'brain' && selection.id === doc.id;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => setSelection({ kind: 'brain', id: doc.id })}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-left text-[11.5px] transition-colors hover:bg-[var(--mf-hover)]"
                    style={{
                      backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                      color: active ? palette.accent : palette.text,
                      fontWeight: active ? 600 : 400,
                    }}
                  >
                    <span className="truncate">{doc.title}</span>
                    <span
                      className="shrink-0 font-mono text-[9.5px] opacity-55"
                      style={{ color: palette.muted }}
                    >
                      {doc.filename}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div
            className="pb-2"
            style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.22)}` }}
          >
            <div
              className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider"
              style={{ color: palette.muted }}
            >
              Reference
            </div>
            {(
              [
                {
                  id: 'settings-reference',
                  label: 'Settings Schema',
                  icon: <Settings2 className="h-3.5 w-3.5" />,
                },
                {
                  id: 'commands-shortcuts',
                  label: 'Commands & Shortcuts',
                  icon: <Keyboard className="h-3.5 w-3.5" />,
                },
              ] as const
            ).map((ref) => {
              const active = selection.kind === 'ref' && selection.id === ref.id;
              return (
                <button
                  key={ref.id}
                  type="button"
                  onClick={() => setSelection({ kind: 'ref', id: ref.id })}
                  className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-[11.5px] transition-colors hover:bg-[var(--mf-hover)]"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                    color: active ? palette.accent : palette.text,
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  <span style={{ color: active ? palette.accent : palette.muted }}>{ref.icon}</span>
                  <span className="truncate">{ref.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      }
    >
      {selection.kind === 'official' && activeOfficialNs && activeLessonMeta && (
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

      {selection.kind === 'brain' && activeBrainDoc && (
        <div className="mx-auto max-w-3xl space-y-5">
          <div
            className="flex flex-wrap items-center justify-between gap-2 pb-4"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.25)}` }}
          >
            <div>
              <div className="flex items-center gap-2">
                <Brain className="h-4 w-4" style={{ color: palette.accent }} />
                <span className="font-mono text-[11px]" style={{ color: palette.muted }}>
                  brain/{activeBrainDoc.filename}
                </span>
                <span className="opacity-35" style={{ color: palette.muted }}>
                  ·
                </span>
                <span className="font-mono text-[10.5px]" style={{ color: '#34D399' }}>
                  FTS5 Agent Brain
                </span>
              </div>
              <h1 className="mt-1 text-[20px] font-bold tracking-tight" style={{ color: palette.text }}>
                {activeBrainDoc.title}
              </h1>
            </div>
            <button
              type="button"
              onClick={() => handleCopy(activeBrainDoc.id, activeBrainDoc.content)}
              className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] opacity-75 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
              style={{ color: palette.muted }}
            >
              {copiedId === activeBrainDoc.id ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>Copy Markdown</span>
                </>
              )}
            </button>
          </div>

          <MarkdownRenderer
            content={activeBrainDoc.content}
            palette={palette}
            files={files}
            onOpenWikilink={(target) => {
              const found = files.find((f) => f.path.toLowerCase().includes(target.toLowerCase()));
              if (found) onOpenFileById(found.id);
            }}
            fontSize={13}
          />
        </div>
      )}

      {selection.kind === 'ref' && selection.id === 'settings-reference' && (
        <SettingsSchemaReferenceView
          refFilter={refFilter}
          settingsCat={settingsCat}
          filteredDocs={filteredSettingsDocs}
          palette={palette}
          onChangeFilter={setRefFilter}
          onSelectCategory={setSettingsCat}
        />
      )}

      {selection.kind === 'ref' && selection.id === 'commands-shortcuts' && (
        <CommandsShortcutsReferenceView
          refFilter={refFilter}
          filteredCommands={filteredCommands}
          filteredShortcuts={filteredShortcuts}
          palette={palette}
          onChangeFilter={setRefFilter}
          onExecuteCommand={onExecuteCommand}
        />
      )}
    </WorkbenchSplitView>
  );
};
