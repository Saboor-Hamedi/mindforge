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
import React from 'react';
import { ArrowLeftRight, X } from 'lucide-react';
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
import { VimState } from '../utils/vimEngine';
import { FileSnapshot } from '../utils/fileHistory';
import { SymbolLocation } from '../utils/symbolNav';
import { CodeEditor } from '../components/CodeEditor';
import { SettingsSection } from '../components/SettingsStudio';
import { LearnerWelcomeCard } from '../features/learn/LearnerWelcomeCard';

interface GutterTestItem {
  id: string;
  name: string;
  line: number;
  status: 'idle' | 'running' | 'pass' | 'fail';
}

export interface AppEditorPaneProps {
  activeFile: FileWithPath | null;
  splitFile: FileWithPath | null;
  files: FileWithPath[];
  visibleFiles: FileWithPath[];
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
  applySettingsJsonConfig: (source: string) => void;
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
}

export const AppEditorPane: React.FC<AppEditorPaneProps> = ({
  activeFile,
  splitFile,
  files,
  visibleFiles,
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
  applySettingsJsonConfig,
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
  runSingleTest,
  createNodeByPath,
  setSettingsInitialSection,
  setAppMode,
  showToast,
}) => {
  if (!activeFile) {
    return (
      <LearnerWelcomeCard
        palette={palette}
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
    );
  }

  return (
    <div ref={splitContainerRef} className="flex min-h-0 flex-1 overflow-hidden">
      {/* Primary Editor Pane */}
      <div
        className="flex min-h-0 min-w-0 flex-col overflow-hidden"
        style={{
          width: splitFile ? `${splitRatio * 100}%` : '100%',
          borderTop:
            splitFile && activePane === 'primary'
              ? `1.5px solid ${palette.accent}`
              : splitFile
                ? '1.5px solid transparent'
                : undefined,
        }}
      >
        <CodeEditor
          file={activeFile}
          files={files}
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
          onApplySettingsJson={() => applySettingsJsonConfig(activeFile.content)}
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
          gutterTests={activeFileGutterTests}
          onRunSingleTest={(id) => void runSingleTest(id)}
        />
      </div>

      {/* Side-by-Side Split Pane */}
      {splitFile && (
        <>
          <div
            role="separator"
            aria-orientation="vertical"
            onMouseDown={startSplitResize}
            title="Drag to resize split panes"
            className="group relative z-20 -mx-[3px] flex w-[7px] shrink-0 cursor-col-resize items-center justify-center"
          >
            <span
              className="h-full w-px transition-colors group-hover:w-[2px]"
              style={{ backgroundColor: hexWithAlpha(palette.border, 0.55) }}
            />
          </div>

          <div
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
            style={{
              borderTop:
                activePane === 'split'
                  ? `1.5px solid ${palette.accent}`
                  : '1.5px solid transparent',
            }}
          >
            <div
              className="flex h-8 shrink-0 items-center justify-between gap-2 px-2.5 text-[11px] select-none"
              style={{
                backgroundColor: hexWithAlpha(palette.surface, 0.55),
                borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
              }}
            >
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{
                    backgroundColor:
                      activePane === 'split' ? palette.accent : hexWithAlpha(palette.muted, 0.45),
                  }}
                />
                <select
                  aria-label="Split pane file"
                  value={splitFile.id}
                  onChange={(e) => {
                    setSplitFileId(e.target.value);
                    setSplitCursor(0);
                    setActivePane('split');
                  }}
                  className="max-w-[220px] cursor-pointer truncate rounded bg-transparent py-0.5 text-[11.5px] font-medium outline-none"
                  style={{ color: palette.text }}
                >
                  {visibleFiles.map((f) => (
                    <option
                      key={f.id}
                      value={f.id}
                      style={{ backgroundColor: palette.surface, color: palette.text }}
                    >
                      {f.path}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={swapSplitPanes}
                  data-tooltip="Swap left & right panes"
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

            <CodeEditor
              file={splitFile}
              files={files}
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
              onApplySettingsJson={() => applySettingsJsonConfig(splitFile.content)}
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
              gutterTests={splitFileGutterTests}
              onRunSingleTest={(id) => void runSingleTest(id)}
            />
          </div>
        </>
      )}
    </div>
  );
};
