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
  Plus,
  Rows2,
  X,
} from 'lucide-react';
import { createInitialVimState, VimState } from '../utils/vimEngine';
import { SqlDialect } from '../types';
import { hexWithAlpha } from '../data/themes';
import { getLanguageBadge } from '../utils/workspace';
import { CodeEditor } from '../components/CodeEditor';
import { ImageViewer, isImageFileName } from '../components/ImageViewer';
import { LearnerWelcomeCard } from '../features/learn/LearnerWelcomeCard';
import { WorkspaceSkeleton } from '../components/WorkspaceSkeleton';
import {
  AppEditorPaneProps,
  DropZone,
  SplitLayout,
} from './editorPane/editorPaneTypes';
import { DropZoneOverlay } from './editorPane/DropZoneOverlay';
import { ExtraSplitPanes } from './editorPane/ExtraSplitPanes';
import { useEditorPaneDragDrop } from './editorPane/useEditorPaneDragDrop';

export type { AppEditorPaneProps } from './editorPane/editorPaneTypes';

export const AppEditorPane: React.FC<AppEditorPaneProps> = ({
  tabBarNode,
  activeFile,
  splitFile,
  files,
  visibleFiles,
  workspaceRootPath,
  isWorkspaceLoading = false,
  loadingProjectPath = null,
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
  onNewFile,
  onOpenFolder,
  onOpenRecentProject,
  onRemoveRecentProject,
}) => {
  const paneRootRef = useRef<HTMLDivElement | null>(null);
  const [splitLayout, setSplitLayout] = useState<SplitLayout>('row');
  const [localRatio, setLocalRatio] = useState<number>(splitRatio);
  const [resizingSplit, setResizingSplit] = useState(false);
  const [extraSplits, setExtraSplits] = useState<
    Array<{ id: string; fileId: string; cursor: number; vim: VimState; focusSignal: number }>
  >([]);
  const [focusedExtraId, setFocusedExtraId] = useState<string | null>(null);

  const isVerticalSplit = splitLayout === 'column' || splitLayout === 'column-reverse';
  const isReversedSplit = splitLayout === 'row-reverse' || splitLayout === 'column-reverse';

  // Clear extra split instances whenever primary split closes or the project switches
  useEffect(() => {
    if (!splitFile) {
      setExtraSplits([]);
      setFocusedExtraId(null);
    }
  }, [splitFile]);

  useEffect(() => {
    setExtraSplits([]);
    setFocusedExtraId(null);
  }, [workspaceRootPath]);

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

  // Keep local divider ratio synced when parent resets or swaps split panes
  useEffect(() => {
    setLocalRatio(splitRatio);
  }, [splitRatio]);

  // Pointer-driven tab-to-split drag channel, Explorer HTML5 drops, and divider resizing
  const {
    dropZone,
    dropLabel,
    handleSplitPointerResize,
    handlePaneDragOver,
    handlePaneDragLeave,
    handlePaneDrop,
  } = useEditorPaneDragDrop({
    paneRootRef,
    splitContainerRef,
    files,
    activeFile,
    splitFile,
    isVerticalSplit,
    isReversedSplit,
    setSplitLayout,
    setLocalRatio,
    setResizingSplit,
    setFocusedExtraId,
    setActivePane,
    openFileById,
    openInSplitPane,
    addExtraSplitInstance,
    showToast,
  });

  // Preserve prop contract cleanly without unused warnings
  void startSplitResize;

  const renderDropOverlay = (zone: DropZone, isEmptyState = false) => (
    <DropZoneOverlay
      zone={zone}
      dropLabel={dropLabel}
      isEmptyState={isEmptyState}
      palette={palette}
    />
  );

  // Full-editor switching skeleton: covers BOTH the Welcome page AND any open tabs/split panes
  // so switching projects unmistakably replaces the whole editor just like VS Code.
  if (isWorkspaceLoading) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <WorkspaceSkeleton
          palette={palette}
          projectPath={loadingProjectPath ?? workspaceRootPath}
        />
      </div>
    );
  }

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
        <LearnerWelcomeCard
          palette={palette}
          recentProjects={recentProjects}
          currentProjectPath={workspaceRootPath}
          loadingProjectPath={loadingProjectPath}
          isWorkspaceLoading={isWorkspaceLoading}
          onOpenFolder={onOpenFolder}
          onOpenRecentProject={onOpenRecentProject}
          onRemoveRecentProject={onRemoveRecentProject}
          onNewFile={
            onNewFile ?? (() => createNodeByPath('file', null, 'untitled.txt', ''))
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
            key={activeFile.id}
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
                key={`split:${splitFile.id}`}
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

          {/* Additional Multi-Instance Split Panes */}
          <ExtraSplitPanes
            extraSplits={extraSplits}
            setExtraSplits={setExtraSplits}
            focusedExtraId={focusedExtraId}
            setFocusedExtraId={setFocusedExtraId}
            isVerticalSplit={isVerticalSplit}
            files={files}
            workspaceRootPath={workspaceRootPath}
            settings={settings}
            activePlugins={activePlugins}
            palette={palette}
            customKeymaps={customKeymaps}
            luaDiagnostics={luaDiagnostics}
            savedBaselines={savedBaselines}
            breakpointsByFile={breakpointsByFile}
            fileHistory={fileHistory}
            setActivePane={setActivePane}
            handleChangeFileContent={handleChangeFileContent}
            openWikilink={openWikilink}
            openFileById={openFileById}
            addExtraSplitInstance={addExtraSplitInstance}
            setCommandDockOpen={setCommandDockOpen}
            executeCommand={executeCommand}
            applyLuaConfig={applyLuaConfig}
            runActiveCodeFile={runActiveCodeFile}
            startPythonDebug={startPythonDebug}
            updateSettings={updateSettings}
            handleAdjustZoom={handleAdjustZoom}
            showToast={showToast}
            recordKeystroke={recordKeystroke}
            toggleBreakpoint={toggleBreakpoint}
            recordFileSnapshot={recordFileSnapshot}
            handleGoToDefinition={handleGoToDefinition}
            handleFindReferences={handleFindReferences}
            onOpenDiskFile={onOpenDiskFile}
          />
        </>
      )}

      {/* Visual 5-Zone Drop Placeholder Overlay for Explorer File Drag-and-Drop */}
      {dropZone && renderDropOverlay(dropZone, false)}
    </div>
  );
};
