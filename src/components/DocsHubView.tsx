/**
 * @file src/components/DocsHubView.tsx
 * @description Unified Documentation & Learning Studio following MF IDE's exact
 * WorkbenchSplitView (`h-9` + `h-7` borderless) UI convention:
 *  - Official External Docs (Online + Offline cached): `neovim.doc`, `python.doc`,
 *    `postgresql.doc`, `sql.doc`, `sqlite.doc` with runnable practice files.
 *  - Agent Brain (`/brain`): unified personal MF IDE docs (`scale.md`, `ide-guide.md`,
 *    `vim.md`, `motions.md`, `shortcuts.md`, etc.) indexed in SQLite FTS5 for the AI Agent.
 *  - Reference: Settings Schema (`settings.json` <-> `init.lua`) & Commands/Shortcuts.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Braces,
  Brain,
  Check,
  Code2,
  Copy,
  Database,
  ExternalLink,
  FileCode2,
  Keyboard,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Settings2,
  Terminal,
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
import { CurriculumLessonView } from '../features/tutorials/CurriculumLessonView';

const PROGRESS_KEY = 'mf_doc_completed_v1';

function loadCompletedLessons(): Set<string> {
  try {
    const raw = window.localStorage.getItem(PROGRESS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x) => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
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
  onOpenSettingsJson?: () => void;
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
  onCreatePythonExample,
  onOpenInitLua,
  onOpenSettingsJson,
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

  // Official .doc chapter state (Deep Curriculum by default; optional live upstream fetch without dumping files into sidebar!)
  const [activeLessonId, setActiveLessonId] = useState<string>(TUTORIAL_LESSONS[0].id);
  const [activeCurriculumId, setActiveCurriculumId] = useState<string>(CURRICULUM_LESSONS[0].id);
  const [completedLessons, setCompletedLessons] = useState<Set<string>>(() => loadCompletedLessons());
  const [docSourceMode, setDocSourceMode] = useState<'guide' | 'upstream'>('guide');
  const [loadedLesson, setLoadedLesson] = useState<LoadedTutorialLesson | null>(null);
  const [lessonLoading, setLessonLoading] = useState(false);

  const toggleLessonComplete = (id: string) => {
    setCompletedLessons((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // ignore quota errors
      }
      return next;
    });
  };

  useEffect(() => {
    if (initialPageId) setSelection(resolveInitialSelection(initialPageId));
  }, [initialPageId]);

  // Support direct `:doc python.doc`, `:doc sqlite.doc`, `:doc brain` jumps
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

  const fetchLesson = async (id: string, forceRefresh = false) => {
    setLessonLoading(true);
    try {
      const res = await loadTutorialLesson(id, { forceRefresh });
      setLoadedLesson(res);
    } finally {
      setLessonLoading(false);
    }
  };

  useEffect(() => {
    if (selection.kind !== 'official' || docSourceMode !== 'upstream') return;
    if (!lessonsForActiveNs.some((l) => l.id === activeLessonId)) return;
    void fetchLesson(activeLessonId, false);
  }, [selection.kind, docSourceMode, activeLessonId, lessonsForActiveNs]);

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

  const settingsCategories = ['All', 'Appearance', 'Editor', 'Neovim & Caret', 'Layout & Status Bar', 'SQL & Privacy', 'Extensions'];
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

  const handleCopy = (id: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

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
          {onOpenSettingsJson && (
            <button
              type="button"
              onClick={onOpenSettingsJson}
              className="flex h-6 cursor-pointer items-center gap-1 rounded px-2 text-[10.5px] opacity-75 transition-opacity hover:bg-white/6 hover:opacity-100"
              style={{ color: palette.text }}
            >
              <Braces className="h-3 w-3" style={{ color: palette.accent }} />
              <span>settings.json</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenInitLua}
            className="flex h-6 cursor-pointer items-center gap-1 rounded px-2 text-[10.5px] opacity-75 transition-opacity hover:bg-white/6 hover:opacity-100"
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
          {/* OFFICIAL EXTERNAL DOCS (.doc) */}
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
                    className="flex w-full cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left transition-colors hover:bg-white/5"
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

          {/* UNIFIED AGENT BRAIN (/brain) */}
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
                    className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-left text-[11.5px] transition-colors hover:bg-white/5"
                    style={{
                      backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                      color: active ? palette.accent : palette.text,
                      fontWeight: active ? 600 : 400,
                    }}
                  >
                    <span className="truncate">{doc.title}</span>
                    <span className="shrink-0 font-mono text-[9.5px] opacity-55" style={{ color: palette.muted }}>
                      {doc.filename}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* REFERENCE TABLES */}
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
                { id: 'settings-reference', label: 'Settings Schema', icon: <Settings2 className="h-3.5 w-3.5" /> },
                { id: 'commands-shortcuts', label: 'Commands & Shortcuts', icon: <Keyboard className="h-3.5 w-3.5" /> },
              ] as const
            ).map((ref) => {
              const active = selection.kind === 'ref' && selection.id === ref.id;
              return (
                <button
                  key={ref.id}
                  type="button"
                  onClick={() => setSelection({ kind: 'ref', id: ref.id })}
                  className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-[11.5px] transition-colors hover:bg-white/5"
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
      {/* 1. OFFICIAL EXTERNAL DOCS (.doc) VIEW */}
      {selection.kind === 'official' && activeOfficialNs && activeLessonMeta && (
        <div className="mx-auto max-w-3xl space-y-5">
          {/* Header */}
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
                    onClick={() => setDocSourceMode('guide')}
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
                    onClick={() => setDocSourceMode('upstream')}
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
                onClick={() => handleCopy(`starter_${activeLessonMeta.id}`, activeLessonMeta.practiceStarterCode)}
                data-tooltip="Copy runnable example to clipboard (never clutters your Explorer)"
                className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors hover:bg-white/8"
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
                    onClick={() => void fetchLesson(activeLessonMeta.id, true)}
                    data-tooltip="Refresh live from official GitHub source"
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md opacity-75 transition-opacity hover:bg-white/6 hover:opacity-100 disabled:opacity-40"
                    style={{ color: palette.muted }}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${lessonLoading ? 'animate-spin' : ''}`} />
                  </button>
                  <a
                    href={activeLessonMeta.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-tooltip="Open raw upstream source"
                    className="flex h-7 w-7 items-center justify-center rounded-md opacity-75 transition-opacity hover:bg-white/6 hover:opacity-100"
                    style={{ color: palette.muted }}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </>
              )}
            </div>
          </div>

          {/* Chapter Switcher Pills (Deep Curriculum in Guide mode, Upstream chapters in Upstream mode) */}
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
                      onClick={() => setActiveCurriculumId(c.id)}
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
                    onClick={() => setActiveLessonId(lesson.id)}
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

          {/* Deep Structured Curriculum or Live Upstream Docs */}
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
                onToggleComplete={toggleLessonComplete}
              />
            ) : null}
          </div>
        </div>
      )}

      {/* 2. UNIFIED AGENT BRAIN (/brain/*.md) VIEW */}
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
                <span
                  className="rounded px-1.5 py-0.5 font-mono text-[9.5px]"
                  style={{
                    backgroundColor: 'rgba(16, 185, 129, 0.14)',
                    color: '#34D399',
                  }}
                >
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
              className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] opacity-75 transition-opacity hover:bg-white/6 hover:opacity-100"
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

      {/* 3. SETTINGS SCHEMA REFERENCE */}
      {selection.kind === 'ref' && selection.id === 'settings-reference' && (
        <div className="mx-auto max-w-3xl space-y-5">
          <div>
            <h1 className="text-[20px] font-bold tracking-tight" style={{ color: palette.text }}>
              Settings Schema Reference
            </h1>
            <p className="mt-1 text-[12px]" style={{ color: palette.muted }}>
              Every setting key in <code className="font-mono">settings.json</code> and its Neovim{' '}
              <code className="font-mono">init.lua</code> equivalent.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex min-w-[200px] flex-1 items-center gap-2 rounded-md px-2.5 py-1.5"
              style={{ backgroundColor: hexWithAlpha(palette.surface, 0.55) }}
            >
              <Search className="h-3.5 w-3.5 opacity-55" style={{ color: palette.muted }} />
              <input
                value={refFilter}
                onChange={(e) => setRefFilter(e.target.value)}
                placeholder="Filter keys (e.g. dimInactiveLines, twilight, fontSize)..."
                className="w-full bg-transparent text-xs outline-none"
                style={{ color: palette.text }}
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {settingsCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSettingsCat(cat)}
                  className="cursor-pointer rounded-md px-2 py-1 text-[10.5px] font-medium"
                  style={{
                    backgroundColor: settingsCat === cat ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                    color: settingsCat === cat ? palette.accent : palette.muted,
                  }}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y" style={{ borderColor: hexWithAlpha(palette.border, 0.22) }}>
            {filteredSettingsDocs.map((doc) => (
              <div
                key={doc.key}
                className="py-3"
                style={{ borderColor: hexWithAlpha(palette.border, 0.22) }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <code className="font-mono text-[12px] font-semibold" style={{ color: palette.accent }}>
                    {doc.key}
                  </code>
                  <code className="font-mono text-[11px]" style={{ color: palette.highlight }}>
                    {doc.luaKey}
                  </code>
                </div>
                <p className="mt-1 text-[12px]" style={{ color: palette.muted }}>
                  {doc.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. COMMANDS & SHORTCUTS REFERENCE */}
      {selection.kind === 'ref' && selection.id === 'commands-shortcuts' && (
        <div className="mx-auto max-w-3xl space-y-6">
          <div>
            <h1 className="text-[20px] font-bold tracking-tight" style={{ color: palette.text }}>
              Commands & Shortcuts
            </h1>
            <p className="mt-1 text-[12px]" style={{ color: palette.muted }}>
              Press <code className="font-mono">:</code> in Neovim mode or{' '}
              <code className="font-mono">Ctrl+Shift+P</code> to run any command.
            </p>
          </div>

          <div
            className="flex items-center gap-2 rounded-md px-2.5 py-1.5"
            style={{ backgroundColor: hexWithAlpha(palette.surface, 0.55) }}
          >
            <Search className="h-3.5 w-3.5 opacity-55" style={{ color: palette.muted }} />
            <input
              value={refFilter}
              onChange={(e) => setRefFilter(e.target.value)}
              placeholder="Filter :commands or shortcuts..."
              className="w-full bg-transparent text-xs outline-none"
              style={{ color: palette.text }}
            />
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: palette.muted }}>
              Commands ({filteredCommands.length})
            </div>
            <div className="divide-y" style={{ borderColor: hexWithAlpha(palette.border, 0.22) }}>
              {filteredCommands.map((c) => (
                <div
                  key={c.cmd}
                  className="flex items-center justify-between gap-3 py-2"
                  style={{ borderColor: hexWithAlpha(palette.border, 0.22) }}
                >
                  <div className="min-w-0">
                    <code className="font-mono text-[12px] font-semibold" style={{ color: palette.accent }}>
                      {c.usage}
                    </code>
                    <p className="text-[11.5px]" style={{ color: palette.muted }}>
                      {c.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onExecuteCommand(c.cmd)}
                    className="shrink-0 cursor-pointer rounded px-2 py-1 text-[10.5px] font-medium hover:bg-white/8"
                    style={{ color: palette.text }}
                  >
                    Run
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: palette.muted }}>
              Keyboard Shortcuts ({filteredShortcuts.length})
            </div>
            <div className="divide-y" style={{ borderColor: hexWithAlpha(palette.border, 0.22) }}>
              {filteredShortcuts.map((s, idx) => (
                <div
                  key={`${s.action}_${idx}`}
                  className="flex items-center justify-between gap-3 py-2 text-[12px]"
                  style={{ borderColor: hexWithAlpha(palette.border, 0.22) }}
                >
                  <span style={{ color: palette.text }}>{s.action}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    {s.keys.map((k) => (
                      <kbd
                        key={k}
                        className="rounded px-1.5 py-0.5 font-mono text-[10.5px]"
                        style={{
                          backgroundColor: hexWithAlpha(palette.surface, 0.8),
                          color: palette.accent,
                        }}
                      >
                        {k}
                      </kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </WorkbenchSplitView>
  );
};
