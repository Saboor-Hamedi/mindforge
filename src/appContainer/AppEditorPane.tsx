/**
 * @file src/appContainer/AppEditorPane.tsx
 * @description Renders the primary code editor surface, optional side-by-side split pane
 * with drag-resizing and pane-swap controls, and the learner welcome empty state when no
 * file tab is open.
 * @calledBy src/appContainer/AppWorkbenchLayout.tsx (mounted inside StudioMainSurface)
 * @collaborators
 *  - src/components/CodeEditor.tsx (editor surface, syntax, Vim, breadcrumbs)
 *  - src/features/learn/LearnerWelcomeCard.tsx (empty workspace onboarding)
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Columns2,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PanelTop,
  Plus,
  Rows2,
  X,
} from 'lucide-react';
import { createInitialVimState } from '../utils/vimEngine';
import {
  MINDFORGE_DRAG_MIME,
  SPLIT_DRAG_EVENT,
  SplitDragEventDetail,
  getActiveMindforgeDrag,
  setActiveMindforgeDrag,
} from '../utils/dragBus';

type DropZone = 'left' | 'right' | 'top' | 'bottom' | 'center';
type SplitLayout = 'row' | 'row-reverse' | 'column' | 'column-reverse';

function computeDropZone(relX: number, relY: number): DropZone {
  const edge = 0.24;
  if (relX >= edge && relX <= 1 - edge && relY >= edge && relY <= 1 - edge) {
    return 'center';
  }
  const dLeft = relX;
  const dRight = 1 - relX;
  const dTop = relY;
  const dBottom = 1 - relY;
  const min = Math.min(dLeft, dRight, dTop, dBottom);
  if (min === dLeft) return 'left';
  if (min === dRight) return 'right';
  if (min === dTop) return 'top';
  return 'bottom';
}
import {
  AppMode,
  AppSettings,
  CustomKeymap,
  DatabaseConnection,
  FileWithPath,
  LuaDiagnostic,
  SqlDialect,
  ThemePalette,
} from '../types';
import { hexWithAlpha } from '../data/themes';
import { getLanguageBadge } from '../utils/workspace';
import { VimState } from '../utils/vimEngine';
import { FileSnapshot } from '../utils/fileHistory';
import { SymbolLocation } from '../utils/symbolNav';
import { CodeEditor } from '../components/CodeEditor';
import { ImageViewer, isImageFileName } from '../components/ImageViewer';
import { SettingsSection } from '../components/SettingsStudio';
import { LearnerWelcomeCard } from '../features/learn/LearnerWelcomeCard';

interface GutterTestItem {
  id: string;
  name: string;
  line: number;
  status: 'idle' | 'running' | 'pass' | 'fail';
}

export interface AppEditorPaneProps {
  tabBarNode?: React.ReactNode;
  activeFile: FileWithPath | null;
  splitFile: FileWithPath | null;
  files: FileWithPath[];
  visibleFiles: FileWithPath[];
  workspaceRootPath?: string | null;
  isWorkspaceLoading?: boolean;
  settings: AppSettings;
  activePlugins: Set<string>;
  palette: ThemePalette;
  activePane: 'primary' | 'split';
  setActivePane: (pane: 'primary' | 'split') => void;
  splitContainerRef: React.RefObject<HTMLDivElement | null>;
  splitRatio: number;
  startSplitResize: (e: React.MouseEvent) => void;
  swapSplitPanes: () => void;
  setSplitFileId: (id: string | null) => void;
  cursor: number;
  setCursor: (c: number) => void;
  setScrollPct: (pct: number) => void;
  splitCursor: number;
  setSplitCursor: (c: number) => void;
  vim: VimState;
  setVim: (v: VimState) => void;
  splitVim: VimState;
  setSplitVim: (v: VimState) => void;
  customKeymaps: CustomKeymap[];
  luaDiagnostics: LuaDiagnostic[];
  savedBaselines: Record<string, string>;
  breakpointsByFile: Record<string, number[]>;
  debugSession: { fileId: string; trace: { steps: Array<{ line: number }> }; stepIndex: number } | null;
  fileHistory: Record<string, FileSnapshot[]>;
  editorFocusSignal: number;
  splitFocusSignal: number;
  referencesPeek: { symbol: string; title: string; items: SymbolLocation[] } | null;
  activeFileGutterTests: GutterTestItem[];
  splitFileGutterTests: GutterTestItem[];
  activeDatabase: DatabaseConnection | null;
  handleChangeContent: (nextContent: string, nextCursor?: number) => void;
  handleChangeFileContent: (
    fileId: string,
    nextContent: string,
    nextCursor?: number,
    pane?: 'primary' | 'split'
  ) => void;
  openWikilink: (target: string) => void;
  openFileById: (fileId: string) => void;
  openInSplitPane: (fileId: string) => void;
  setCommandDockOpen: (open: boolean) => void;
  executeCommand: (cmd: string) => void;
  applyLuaConfig: (source: string) => void;
  runActiveCodeFile: () => void;
  runPythonFileAsync: (code: string, path: string) => Promise<void> | void;
  runQuickSql: (sql: string, label?: string) => Promise<void> | void;
  startPythonDebug: (file: FileWithPath) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  handleAdjustZoom: (deltaOrReset: number | 'reset') => void;
  recordKeystroke: () => void;
  toggleBreakpoint: (fileId: string, line: number) => void;
  recordFileSnapshot: (fileId: string, content: string, label: string) => void;
  handleGoToDefinition: (symbolName: string) => void;
  handleFindReferences: (symbolName: string) => void;
  triggerMentorPrompt: (prompt: string) => void;
  setReferencesPeek: (v: { symbol: string; title: string; items: SymbolLocation[] } | null) => void;
  handleJumpToSymbolLocation: (loc: SymbolLocation) => void;
  onOpenDiskFile?: (absPath: string, relPath: string, content: string, line1Based: number, col1Based: number) => void;
  runSingleTest: (id: string) => Promise<void> | void;
  createNodeByPath: (
    kind: 'file' | 'folder',
    parentId: string | null,
    rawName: string,
    initialContent?: string
  ) => void;
  setSettingsInitialSection: (s: SettingsSection) => void;
  setAppMode: (m: AppMode) => void;
  showToast: (msg: string) => void;
  recentProjects?: string[];
  onOpenFolder?: () => void;
  onOpenRecentProject?: (rootPath: string) => void;
  onRemoveRecentProject?: (rootPath: string) => void;
}

export const AppEditorPane: React.FC<AppEditorPaneProps> = ({
  tabBarNode,
  activeFile,
  splitFile,
  files,
  visibleFiles,
  workspaceRootPath,
  isWorkspaceLoading = false,
  settings,
  activePlugins,
  palette,
  activePane,
  setActivePane,
  splitContainerRef,
  splitRatio,
  startSplitResize,
  swapSplitPanes,
  setSplitFileId,
  cursor,
  setCursor,
  setScrollPct,
  splitCursor,
  setSplitCursor,
  vim,
  setVim,
  splitVim,
  setSplitVim,
  customKeymaps,
  luaDiagnostics,
  savedBaselines,
  breakpointsByFile,
  debugSession,
  fileHistory,
  editorFocusSignal,
  splitFocusSignal,
  referencesPeek,
  activeFileGutterTests,
  splitFileGutterTests,
  activeDatabase,
  handleChangeContent,
  handleChangeFileContent,
  openWikilink,
  openFileById,
  openInSplitPane,
  setCommandDockOpen,
  executeCommand,
  applyLuaConfig,
  runActiveCodeFile,
  runPythonFileAsync,
  runQuickSql,
  startPythonDebug,
  updateSettings,
  handleAdjustZoom,
  recordKeystroke,
  toggleBreakpoint,
  recordFileSnapshot,
  handleGoToDefinition,
  handleFindReferences,
  triggerMentorPrompt,
  setReferencesPeek,
  handleJumpToSymbolLocation,
  onOpenDiskFile,
  runSingleTest,
  createNodeByPath,
  setSettingsInitialSection,
  setAppMode,
  showToast,
  recentProjects,
  onOpenFolder,
  onOpenRecentProject,
  onRemoveRecentProject,
}) => {
  const paneRootRef = useRef<HTMLDivElement | null>(null);
  const [dropZone, setDropZone] = useState<DropZone | null>(null);
  const [dropLabel, setDropLabel] = useState<string>('');
  const [splitLayout, setSplitLayout] = useState<SplitLayout>('row');
  const [localRatio, setLocalRatio] = useState<number>(splitRatio);
  const [resizingSplit, setResizingSplit] = useState(false);
  const [extraSplits, setExtraSplits] = useState<
    Array<{ id: string; fileId: string; cursor: number; vim: VimState; focusSignal: number }>
  >([]);
  const [focusedExtraId, setFocusedExtraId] = useState<string | null>(null);

  const isVerticalSplit = splitLayout === 'column' || splitLayout === 'column-reverse';
  const isReversedSplit = splitLayout === 'row-reverse' || splitLayout === 'column-reverse';

  // Clear extra split instances whenever primary split closes (e.g. Close All Tabs)
  useEffect(() => {
    if (!splitFile) {
      setExtraSplits([]);
      setFocusedExtraId(null);
    }
  }, [splitFile]);

  const addExtraSplitInstance = useCallback((fileId: string) => {
    const newId = `extra_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setExtraSplits((prev) => {
      if (prev.length >= 2) {
        return [...prev.slice(1), { id: newId, fileId, cursor: 0, vim: createInitialVimState(), focusSignal: 1 }];
      }
      return [...prev, { id: newId, fileId, cursor: 0, vim: createInitialVimState(), focusSignal: 1 }];
    });
    setFocusedExtraId(newId);
    setActivePane('split');
  }, [setActivePane]);

  useEffect(() => {
    setLocalRatio(splitRatio);
  }, [splitRatio]);

  // Ensure the drop overlay never gets stuck if a drag ends outside the pane
  useEffect(() => {
    if (!dropZone) return;
    const clear = () => setDropZone(null);
    window.addEventListener('dragend', clear);
    window.addEventListener('drop', clear);
    return () => {
      window.removeEventListener('dragend', clear);
      window.removeEventListener('drop', clear);
    };
  }, [dropZone]);

  const handleSplitPointerResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const container = splitContainerRef.current;
      if (!container) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = container.getBoundingClientRect();
      setResizingSplit(true);
      document.body.style.cursor = isVerticalSplit ? 'row-resize' : 'col-resize';
      document.body.style.userSelect = 'none';

      const onMove = (ev: PointerEvent) => {
        let ratio = isVerticalSplit
          ? (ev.clientY - rect.top) / Math.max(1, rect.height)
          : (ev.clientX - rect.left) / Math.max(1, rect.width);
        if (isReversedSplit) ratio = 1 - ratio;
        setLocalRatio(Math.max(0.2, Math.min(0.8, ratio)));
      };

      const onUp = () => {
        setResizingSplit(false);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [splitContainerRef, isVerticalSplit, isReversedSplit]
  );

  const applyDroppedFiles = useCallback(
    (ids: string[], zone: DropZone) => {
      const validIds = ids.filter((id) => files.some((f) => f.id === id));
      if (validIds.length === 0) {
        showToast('Drag a file (not a folder) to open or split');
        return;
      }
      if (!activeFile || zone === 'center') {
        for (const id of validIds) openFileById(id);
        setActivePane('primary');
        return;
      }
      const nextLayout: SplitLayout =
        zone === 'right'
          ? 'row'
          : zone === 'left'
            ? 'row-reverse'
            : zone === 'bottom'
              ? 'column'
              : 'column-reverse';
      setSplitLayout(nextLayout);
      if (splitFile) {
        // Already split: add another live split instance (supports splitting a single file into 3–4 vertical/horizontal instances!)
        addExtraSplitInstance(validIds[0]);
      } else {
        setLocalRatio(0.5);
        setFocusedExtraId(null);
        openInSplitPane(validIds[0]);
      }
      if (validIds.length > 1) {
        for (const id of validIds.slice(1)) openFileById(id);
      }
    },
    [files, activeFile, splitFile, openFileById, setActivePane, openInSplitPane, addExtraSplitInstance, showToast]
  );

  // Listen to pointer-based tab-to-split drag events from EditorTabBar (100% reliable in Tauri v2)
  useEffect(() => {
    const onSplitDrag = (ev: Event) => {
      const detail = (ev as CustomEvent<SplitDragEventDetail>).detail;
      if (!detail) return;
      if (detail.phase === 'cancel') {
        setDropZone(null);
        setDropLabel('');
        return;
      }
      const hostEl = paneRootRef.current ?? splitContainerRef.current;
      if (!hostEl) {
        setDropZone(null);
        return;
      }
      const rect = hostEl.getBoundingClientRect();
      const inside =
        detail.clientX >= rect.left &&
        detail.clientX <= rect.right &&
        detail.clientY >= rect.top &&
        detail.clientY <= rect.bottom;
      if (!inside) {
        setDropZone(null);
        return;
      }
      const relX = Math.max(0, Math.min(1, (detail.clientX - rect.left) / Math.max(1, rect.width)));
      const relY = Math.max(0, Math.min(1, (detail.clientY - rect.top) / Math.max(1, rect.height)));
      const zone = computeDropZone(relX, relY);

      if (detail.phase === 'move') {
        setDropZone(zone);
        setDropLabel(detail.label);
      } else if (detail.phase === 'drop') {
        setDropZone(null);
        setDropLabel('');
        applyDroppedFiles(detail.fileIds, zone);
      }
    };
    window.addEventListener(SPLIT_DRAG_EVENT, onSplitDrag);
    return () => window.removeEventListener(SPLIT_DRAG_EVENT, onSplitDrag);
  }, [applyDroppedFiles, splitContainerRef]);

  // Fallback reference to prop so unused lint warnings stay clean
  void startSplitResize;

  const isMindforgeDrag = (dt: DataTransfer): boolean =>
    Array.from(dt.types).includes(MINDFORGE_DRAG_MIME) || Boolean(getActiveMindforgeDrag());

  const handlePaneDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isMindforgeDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    const nextZone = computeDropZone(relX, relY);
    if (nextZone !== dropZone) setDropZone(nextZone);
    const active = getActiveMindforgeDrag();
    if (active && active.label !== dropLabel) setDropLabel(active.label);
  };

  const handlePaneDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDropZone(null);
    setDropLabel('');
  };

  const handlePaneDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isMindforgeDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    const zone = dropZone ?? 'center';
    const fallbackIds = getActiveMindforgeDrag()?.fileIds ?? [];
    setDropZone(null);
    setDropLabel('');
    setActiveMindforgeDrag(null);
    try {
      const raw = e.dataTransfer.getData(MINDFORGE_DRAG_MIME);
      const ids = raw ? (JSON.parse(raw) as string[]) : fallbackIds;
      if (!Array.isArray(ids)) return;
      applyDroppedFiles(ids, zone);
    } catch {
      // ignore malformed payload
    }
  };

  const renderDropOverlay = (zone: DropZone, isEmptyState = false) => {
    const baseLabel = isEmptyState
      ? 'Drop to open file'
      : zone === 'right'
        ? 'Split Right'
        : zone === 'left'
          ? 'Split Left'
          : zone === 'top'
            ? 'Split Top'
            : zone === 'bottom'
              ? 'Split Bottom'
              : 'Open in Tab';
    const label = dropLabel ? `${baseLabel} · ${dropLabel}` : baseLabel;

    const Icon =
      zone === 'right'
        ? PanelRight
        : zone === 'left'
          ? PanelLeft
          : zone === 'top'
            ? PanelTop
            : zone === 'bottom'
              ? PanelBottom
              : Columns2;

    const bounds: React.CSSProperties =
      isEmptyState || zone === 'center'
        ? { top: '8px', bottom: '8px', left: '8px', right: '8px' }
        : zone === 'right'
          ? { top: '8px', bottom: '8px', left: '50%', right: '8px' }
          : zone === 'left'
            ? { top: '8px', bottom: '8px', left: '8px', right: '50%' }
            : zone === 'bottom'
              ? { top: '50%', bottom: '8px', left: '8px', right: '8px' }
              : { top: '8px', bottom: '50%', left: '8px', right: '8px' };

    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute z-40 flex items-center justify-center rounded-[5px] border border-dashed backdrop-blur-[1px]"
        style={{
          ...bounds,
          borderColor: palette.accent,
          backgroundColor: hexWithAlpha(palette.accent, 0.12),
          color: palette.accent,
          transition: 'all 120ms cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      >
        <span
          className="flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-[11.5px] font-semibold shadow-sm"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.92),
            color: palette.accent,
            boxShadow: `0 6px 18px rgba(0, 0, 0, 0.35), 0 0 0 1px ${hexWithAlpha(palette.accent, 0.35)}`,
            fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
          }}
        >
          <Icon className="h-3.5 w-3.5" />
          {label}
        </span>
      </div>
    );
  };

  if (!activeFile) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {tabBarNode}
        <div
          ref={paneRootRef}
          className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
          onDragOver={handlePaneDragOver}
          onDragLeave={handlePaneDragLeave}
          onDrop={handlePaneDrop}
        >
        {isWorkspaceLoading ? (
          <div
            className="flex h-full w-full flex-col items-center justify-center gap-3 select-none"
            style={{ backgroundColor: palette.bg, color: palette.muted }}
          >
            <div
              className="h-5 w-5 animate-spin rounded-full border-2 border-t-transparent"
              style={{ borderColor: hexWithAlpha(palette.border, 0.4), borderTopColor: palette.accent }}
            />
            <span className="text-[12px] font-medium tracking-tight" style={{ color: hexWithAlpha(palette.text, 0.72) }}>
              Opening workspace…
            </span>
          </div>
        ) : (
        <LearnerWelcomeCard
          palette={palette}
          recentProjects={recentProjects}
          onOpenFolder={onOpenFolder}
          onOpenRecentProject={onOpenRecentProject}
          onRemoveRecentProject={onRemoveRecentProject}
          onNewPythonFile={() =>
            createNodeByPath(
              'file',
              null,
              'main.py',
              '# Write your Python code here and press F5 to run!\n\ndef main() -> None:\n    print("Hello from MindForge!")\n\n\nif __name__ == "__main__":\n    main()\n'
            )
          }
          onNewSqlQuery={() => {
            const dbName = activeDatabase?.name ?? 'Database';
            createNodeByPath(
              'file',
              null,
              `query_${Date.now().toString(36).slice(-4)}.sql`,
              `-- ${dbName}\n-- Highlight a query or place cursor on a line and press Ctrl+Enter to run.\n\n`
            );
          }}
          onConnectDatabase={() => {
            setSettingsInitialSection('databases');
            setAppMode('settings');
          }}
          onOpenSnippet={(snippet) => {
            createNodeByPath('file', null, snippet.fileName, snippet.content);
            showToast(`Opened practice snippet: ${snippet.title}`);
          }}
        />
        )}
        {dropZone && renderDropOverlay(dropZone, true)}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={(el) => {
        paneRootRef.current = el;
        if (splitContainerRef && 'current' in splitContainerRef) {
          (splitContainerRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
        }
      }}
      className="relative flex min-h-0 flex-1 overflow-hidden"
      style={{ flexDirection: splitFile ? splitLayout : 'row' }}
      onDragOver={handlePaneDragOver}
      onDragLeave={handlePaneDragLeave}
      onDrop={handlePaneDrop}
    >
      {/* Primary Editor Pane — owns its own h-9 EditorTabBar so breadcrumbs & code align 1:1 with split pane */}
      <div
        onMouseDown={() => {
          setFocusedExtraId(null);
          if (splitFile && activePane !== 'primary') setActivePane('primary');
        }}
        className="relative flex min-h-0 min-w-0 flex-col overflow-hidden"
        style={{
          width: splitFile && !isVerticalSplit && extraSplits.length === 0 ? `${localRatio * 100}%` : undefined,
          height: splitFile && isVerticalSplit && extraSplits.length === 0 ? `${localRatio * 100}%` : undefined,
          flex: splitFile && extraSplits.length > 0 ? '1 1 0%' : splitFile ? '0 0 auto' : '1 1 0%',
        }}
      >
        {/* Sleek subtle top focus hairline when split (zero harsh box borders) */}
        {splitFile && activePane === 'primary' && !focusedExtraId && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 right-4 left-4 z-30 h-[2px] rounded-full"
            style={{
              background: `linear-gradient(90deg, transparent, ${hexWithAlpha(palette.accent, 0.85)}, transparent)`,
            }}
          />
        )}
        {tabBarNode}
        {isImageFileName(activeFile.name) ? (
          <ImageViewer
            file={activeFile}
            workspaceRootPath={workspaceRootPath}
            palette={palette}
          />
        ) : (
        <CodeEditor
          key={activeFile.id}
          file={activeFile}
          files={files}
          workspaceRootPath={workspaceRootPath}
          settings={settings}
          activePlugins={activePlugins}
          palette={palette}
          cursor={cursor}
          vim={vim}
          customKeymaps={customKeymaps}
          luaDiagnostics={luaDiagnostics}
          savedContentBaseline={savedBaselines[activeFile.id] ?? activeFile.content}
          onChangeContent={handleChangeContent}
          onCursorChange={(c, pct) => {
            setCursor(c);
            setScrollPct(pct);
          }}
          onVimChange={setVim}
          onOpenWikilink={openWikilink}
          onOpenFileById={openFileById}
          onSplitFile={(f) => openInSplitPane(f.id)}
          onOpenCommandDock={() => setCommandDockOpen(true)}
          onDispatchCommand={executeCommand}
          onApplyLuaConfig={() => applyLuaConfig(activeFile.content)}
          onRunCodeFile={runActiveCodeFile}
          onDebugCodeFile={() => startPythonDebug(activeFile)}
          onChangeSqlDialect={(dialect: SqlDialect) => {
            updateSettings({ sqlDialect: dialect });
            showToast(`SQL Dialect: ${dialect.toUpperCase()}`);
          }}
          onAdjustZoom={handleAdjustZoom}
          onStatusToast={showToast}
          onRecordKeystroke={recordKeystroke}
          editorFocusSignal={editorFocusSignal}
          breakpoints={breakpointsByFile[activeFile.id] ?? []}
          debugActiveLine={
            debugSession && debugSession.fileId === activeFile.id
              ? (debugSession.trace.steps[debugSession.stepIndex]?.line ?? null)
              : null
          }
          onToggleBreakpoint={(ln) => toggleBreakpoint(activeFile.id, ln)}
          snapshots={fileHistory[activeFile.id] ?? []}
          onSaveSnapshot={(label) => {
            recordFileSnapshot(activeFile.id, activeFile.content, label || 'Manual snapshot');
            showToast(`Snapshot saved for ${activeFile.name}`);
          }}
          onRestoreSnapshot={(restoredContent, label) => {
            recordFileSnapshot(activeFile.id, activeFile.content, 'Before restore');
            handleChangeContent(restoredContent, 0);
            showToast(`Restored "${label}"`);
          }}
          onFocusPane={() => setActivePane('primary')}
          onGoToDefinition={handleGoToDefinition}
          onFindReferences={handleFindReferences}
          onAskMentorSelection={(selectedCode, startLine, endLine) =>
            triggerMentorPrompt(
              `Walk me through lines ${startLine}-${endLine} of \`${activeFile.path}\`, explain any edge cases or subtle bugs, and guide me on improvements without rewriting the whole block:\n\n\`\`\`${activeFile.language}\n${selectedCode}\n\`\`\``
            )
          }
          referencesPeek={referencesPeek}
          onCloseReferencesPeek={() => setReferencesPeek(null)}
          onJumpToSymbolLocation={handleJumpToSymbolLocation}
          onOpenDiskFile={onOpenDiskFile}
          onApplyFileContent={(id, next) => handleChangeFileContent(id, next)}
          gutterTests={activeFileGutterTests}
          onRunSingleTest={(id) => void runSingleTest(id)}
        />
        )}
      </div>

      {/* Split Pane (Left / Right / Top / Bottom) */}
      {splitFile && (
        <>
          <div
            role="separator"
            aria-orientation={isVerticalSplit ? 'horizontal' : 'vertical'}
            onPointerDown={handleSplitPointerResize}
            onDoubleClick={() => setLocalRatio(0.5)}
            title="Drag to resize split panes (double-click to reset)"
            className={
              isVerticalSplit
                ? 'group relative z-20 -my-[3px] flex h-[7px] w-full shrink-0 cursor-row-resize items-center justify-center'
                : 'group relative z-20 -mx-[3px] flex h-full w-[7px] shrink-0 cursor-col-resize items-center justify-center'
            }
          >
            <span
              className={
                isVerticalSplit
                  ? 'h-px w-full transition-colors group-hover:h-[2px]'
                  : 'h-full w-px transition-colors group-hover:w-[2px]'
              }
              style={{
                backgroundColor: resizingSplit
                  ? palette.accent
                  : hexWithAlpha(palette.border, 0.55),
              }}
            />
          </div>

          <div
            onMouseDown={() => {
              setFocusedExtraId(null);
              if (activePane !== 'split') setActivePane('split');
            }}
            className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
          >
            {activePane === 'split' && !focusedExtraId && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 right-4 left-4 z-30 h-[2px] rounded-full"
                style={{
                  background: `linear-gradient(90deg, transparent, ${hexWithAlpha(palette.accent, 0.85)}, transparent)`,
                }}
              />
            )}
            {/* Exact h-9 (36px) height matching EditorTabBar so BreadcrumbBar & line 1 align pixel-for-pixel */}
            <div
              className="flex h-9 shrink-0 items-center justify-between gap-2 px-1.5 text-[11.5px] select-none"
              style={{
                backgroundColor: hexWithAlpha(palette.sidebarBg, 0.38),
                fontFamily: `"${settings.fontFamily}", monospace`,
              }}
            >
              {/* Clean borderless tab pill matching EditorTabBar (with close × button right on the tab!) */}
              <div
                role="tab"
                aria-selected={activePane === 'split'}
                onClick={() => setActivePane('split')}
                onMouseDown={(e) => {
                  if (e.button === 1) e.preventDefault();
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    e.stopPropagation();
                    setSplitFileId(null);
                    setActivePane('primary');
                  }
                }}
                className="group relative flex h-7 max-w-[220px] min-w-0 cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 text-[11.5px] transition-colors"
                style={{
                  backgroundColor:
                    activePane === 'split' ? palette.bg : 'transparent',
                  color: activePane === 'split' ? palette.text : hexWithAlpha(palette.muted, 0.72),
                  boxShadow: activePane === 'split' ? '0 1px 4px rgba(0, 0, 0, 0.28)' : 'none',
                }}
                title={splitFile.path}
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{
                    backgroundColor: getLanguageBadge(splitFile.language).color,
                    opacity: activePane === 'split' ? 1 : 0.65,
                  }}
                />
                <span className="truncate">{splitFile.name}</span>
                {savedBaselines[splitFile.id] !== undefined &&
                  savedBaselines[splitFile.id] !== splitFile.content && (
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: palette.accent }}
                    />
                  )}
                <button
                  type="button"
                  aria-label={`Close ${splitFile.name}`}
                  data-tooltip="Close split tab"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSplitFileId(null);
                    setActivePane('primary');
                  }}
                  className={`flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded transition-all hover:bg-white/10 hover:opacity-100 ${
                    activePane === 'split'
                      ? 'opacity-65 group-hover:opacity-95'
                      : 'opacity-40 group-hover:opacity-80'
                  }`}
                  style={{
                    color: activePane === 'split' ? palette.text : palette.muted,
                  }}
                >
                  <X className="h-3 w-3" />
                </button>
                {activePane === 'split' && (
                  <span
                    aria-hidden="true"
                    className="absolute right-2 bottom-0 left-2 h-[1.5px] rounded-full"
                    style={{ backgroundColor: palette.accent }}
                  />
                )}
              </div>

              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => addExtraSplitInstance(splitFile.id)}
                  data-tooltip="Split into another instance"
                  className="flex h-6 w-6 cursor-pointer items-center justify-center rounded opacity-65 transition-opacity hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <Plus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSplitLayout((prev) =>
                      prev === 'row'
                        ? 'column'
                        : prev === 'row-reverse'
                          ? 'column-reverse'
                          : prev === 'column'
                            ? 'row'
                            : 'row-reverse'
                    )
                  }
                  data-tooltip={
                    isVerticalSplit ? 'Switch to side-by-side split' : 'Switch to top/bottom split'
                  }
                  className="flex h-6 w-6 cursor-pointer items-center justify-center rounded opacity-65 transition-opacity hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  {isVerticalSplit ? (
                    <Columns2 className="h-3 w-3" />
                  ) : (
                    <Rows2 className="h-3 w-3" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={swapSplitPanes}
                  data-tooltip={isVerticalSplit ? 'Swap top & bottom panes' : 'Swap left & right panes'}
                  className="flex h-6 w-6 cursor-pointer items-center justify-center rounded opacity-65 transition-opacity hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <ArrowLeftRight className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSplitFileId(null);
                    setActivePane('primary');
                  }}
                  data-tooltip="Close split pane"
                  data-shortcut="Ctrl+\"
                  className="flex h-6 w-6 cursor-pointer items-center justify-center rounded opacity-65 transition-opacity hover:opacity-100"
                  style={{ color: palette.muted }}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>

            {isImageFileName(splitFile.name) ? (
              <ImageViewer
                file={splitFile}
                workspaceRootPath={workspaceRootPath}
                palette={palette}
              />
            ) : (
            <CodeEditor
              key={`split:${splitFile.id}`}
              file={splitFile}
              files={files}
              workspaceRootPath={workspaceRootPath}
              settings={settings}
              activePlugins={activePlugins}
              palette={palette}
              cursor={splitCursor}
              vim={splitVim}
              customKeymaps={customKeymaps}
              luaDiagnostics={luaDiagnostics}
              savedContentBaseline={savedBaselines[splitFile.id] ?? splitFile.content}
              onChangeContent={(nextContent, nextCur) =>
                handleChangeFileContent(splitFile.id, nextContent, nextCur, 'split')
              }
              onCursorChange={(c) => setSplitCursor(c)}
              onVimChange={setSplitVim}
              onOpenWikilink={openWikilink}
              onOpenFileById={openFileById}
              onSplitFile={(f) => setSplitFileId(f.id)}
              onOpenCommandDock={() => setCommandDockOpen(true)}
              onDispatchCommand={executeCommand}
              onApplyLuaConfig={() => applyLuaConfig(splitFile.content)}
              onRunCodeFile={() => {
                if (splitFile.language === 'python') {
                  void runPythonFileAsync(splitFile.content, splitFile.path);
                } else if (splitFile.language === 'sql') {
                  runQuickSql(splitFile.content, splitFile.path);
                } else {
                  runActiveCodeFile();
                }
              }}
              onDebugCodeFile={() => startPythonDebug(splitFile)}
              onChangeSqlDialect={(dialect: SqlDialect) => {
                updateSettings({ sqlDialect: dialect });
                showToast(`SQL Dialect: ${dialect.toUpperCase()}`);
              }}
              onAdjustZoom={handleAdjustZoom}
              onStatusToast={showToast}
              onRecordKeystroke={recordKeystroke}
              editorFocusSignal={splitFocusSignal}
              breakpoints={breakpointsByFile[splitFile.id] ?? []}
              debugActiveLine={
                debugSession && debugSession.fileId === splitFile.id
                  ? (debugSession.trace.steps[debugSession.stepIndex]?.line ?? null)
                  : null
              }
              onToggleBreakpoint={(ln) => toggleBreakpoint(splitFile.id, ln)}
              snapshots={fileHistory[splitFile.id] ?? []}
              onSaveSnapshot={(label) => {
                recordFileSnapshot(splitFile.id, splitFile.content, label || 'Manual snapshot');
                showToast(`Snapshot saved for ${splitFile.name}`);
              }}
              onRestoreSnapshot={(restoredContent, label) => {
                recordFileSnapshot(splitFile.id, splitFile.content, 'Before restore');
                handleChangeFileContent(splitFile.id, restoredContent, 0, 'split');
                showToast(`Restored "${label}"`);
              }}
              onFocusPane={() => setActivePane('split')}
              onGoToDefinition={handleGoToDefinition}
              onFindReferences={handleFindReferences}
              onAskMentorSelection={(selectedCode, startLine, endLine) =>
                triggerMentorPrompt(
                  `Walk me through lines ${startLine}-${endLine} of \`${splitFile.path}\`, explain any edge cases or subtle bugs, and guide me on improvements without rewriting the whole block:\n\n\`\`\`${splitFile.language}\n${selectedCode}\n\`\`\``
                )
              }
              onJumpToSymbolLocation={handleJumpToSymbolLocation}
              onOpenDiskFile={onOpenDiskFile}
              onApplyFileContent={(id, next) => handleChangeFileContent(id, next)}
              gutterTests={splitFileGutterTests}
              onRunSingleTest={(id) => void runSingleTest(id)}
            />
            )}
          </div>

          {/* Additional Multi-Instance Split Panes (same file or different files, horizontal or vertical) */}
          {extraSplits.map((ex) => {
            const exFile = files.find((f) => f.id === ex.fileId);
            if (!exFile) return null;
            const isExFocused = focusedExtraId === ex.id;
            return (
              <React.Fragment key={ex.id}>
                <div
                  className={isVerticalSplit ? 'h-px w-full shrink-0' : 'h-full w-px shrink-0'}
                  style={{ backgroundColor: hexWithAlpha(palette.border, 0.55) }}
                />
                <div
                  onMouseDown={() => {
                    setFocusedExtraId(ex.id);
                    setActivePane('split');
                  }}
                  className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
                >
                  {isExFocused && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute top-0 right-4 left-4 z-30 h-[2px] rounded-full"
                      style={{
                        background: `linear-gradient(90deg, transparent, ${hexWithAlpha(palette.accent, 0.85)}, transparent)`,
                      }}
                    />
                  )}
                  <div
                    className="flex h-9 shrink-0 items-center justify-between gap-2 px-1.5 text-[11.5px] select-none"
                    style={{
                      backgroundColor: hexWithAlpha(palette.sidebarBg, 0.38),
                      fontFamily: `"${settings.fontFamily}", monospace`,
                    }}
                  >
                    <div
                      className="group relative flex h-7 max-w-[220px] min-w-0 items-center gap-1.5 rounded-[5px] px-2.5 text-[11.5px]"
                      style={{
                        backgroundColor: isExFocused ? palette.bg : 'transparent',
                        color: isExFocused ? palette.text : hexWithAlpha(palette.muted, 0.72),
                        boxShadow: isExFocused ? '0 1px 4px rgba(0, 0, 0, 0.28)' : 'none',
                      }}
                    >
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: getLanguageBadge(exFile.language).color }}
                      />
                      <span className="truncate">{exFile.name}</span>
                      <button
                        type="button"
                        aria-label={`Close ${exFile.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setExtraSplits((prev) => prev.filter((item) => item.id !== ex.id));
                          if (focusedExtraId === ex.id) setFocusedExtraId(null);
                        }}
                        className="flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded opacity-65 hover:bg-white/10 hover:opacity-100"
                        style={{ color: palette.muted }}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <CodeEditor
                    key={`extra:${ex.id}:${exFile.id}`}
                    file={exFile}
                    files={files}
                    workspaceRootPath={workspaceRootPath}
                    settings={settings}
                    activePlugins={activePlugins}
                    palette={palette}
                    cursor={ex.cursor}
                    vim={ex.vim}
                    customKeymaps={customKeymaps}
                    luaDiagnostics={luaDiagnostics}
                    savedContentBaseline={savedBaselines[exFile.id] ?? exFile.content}
                    onChangeContent={(nextContent, nextCur) => {
                      handleChangeFileContent(exFile.id, nextContent, nextCur, 'split');
                      if (nextCur !== undefined) {
                        setExtraSplits((prev) =>
                          prev.map((item) => (item.id === ex.id ? { ...item, cursor: nextCur } : item))
                        );
                      }
                    }}
                    onCursorChange={(c) =>
                      setExtraSplits((prev) =>
                        prev.map((item) => (item.id === ex.id ? { ...item, cursor: c } : item))
                      )
                    }
                    onVimChange={(nextVim) =>
                      setExtraSplits((prev) =>
                        prev.map((item) => (item.id === ex.id ? { ...item, vim: nextVim } : item))
                      )
                    }
                    onOpenWikilink={openWikilink}
                    onOpenFileById={openFileById}
                    onSplitFile={(f) => addExtraSplitInstance(f.id)}
                    onOpenCommandDock={() => setCommandDockOpen(true)}
                    onDispatchCommand={executeCommand}
                    onApplyLuaConfig={() => applyLuaConfig(exFile.content)}
                    onRunCodeFile={runActiveCodeFile}
                    onDebugCodeFile={() => startPythonDebug(exFile)}
                    onChangeSqlDialect={(dialect: SqlDialect) => {
                      updateSettings({ sqlDialect: dialect });
                      showToast(`SQL Dialect: ${dialect.toUpperCase()}`);
                    }}
                    onAdjustZoom={handleAdjustZoom}
                    onStatusToast={showToast}
                    onRecordKeystroke={recordKeystroke}
                    editorFocusSignal={ex.focusSignal}
                    breakpoints={breakpointsByFile[exFile.id] ?? []}
                    onToggleBreakpoint={(ln) => toggleBreakpoint(exFile.id, ln)}
                    snapshots={fileHistory[exFile.id] ?? []}
                    onSaveSnapshot={(label) => {
                      recordFileSnapshot(exFile.id, exFile.content, label || 'Manual snapshot');
                      showToast(`Snapshot saved for ${exFile.name}`);
                    }}
                    onRestoreSnapshot={(restoredContent, label) => {
                      recordFileSnapshot(exFile.id, exFile.content, 'Before restore');
                      handleChangeFileContent(exFile.id, restoredContent, 0, 'split');
                      showToast(`Restored "${label}"`);
                    }}
                    onFocusPane={() => {
                      setFocusedExtraId(ex.id);
                      setActivePane('split');
                    }}
                    onGoToDefinition={handleGoToDefinition}
                    onFindReferences={handleFindReferences}
                    onOpenDiskFile={onOpenDiskFile}
                    onApplyFileContent={(id, next) => handleChangeFileContent(id, next)}
                  />
                </div>
              </React.Fragment>
            );
          })}
        </>
      )}

      {/* Visual 5-Zone Drop Placeholder Overlay for Explorer File Drag-and-Drop */}
      {dropZone && renderDropOverlay(dropZone, false)}
    </div>
  );
};
