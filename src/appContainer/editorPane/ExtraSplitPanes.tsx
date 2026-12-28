/**
 * @file src/appContainer/editorPane/ExtraSplitPanes.tsx
 * @description Renders additional multi-instance split panes spawned from `AppEditorPane`
 * (allowing two or more views of the same or different files side-by-side or stacked).
 */
import React from 'react';
import { X } from 'lucide-react';
import {
  AppSettings,
  CustomKeymap,
  FileWithPath,
  LuaDiagnostic,
  SqlDialect,
  ThemePalette,
} from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { getLanguageBadge } from '../../utils/workspace';
import { VimState } from '../../utils/vimEngine';
import { FileSnapshot } from '../../utils/fileHistory';
import { CodeEditor } from '../../components/CodeEditor';

export interface ExtraSplitInstance {
  id: string;
  fileId: string;
  cursor: number;
  vim: VimState;
  focusSignal: number;
}

interface ExtraSplitPanesProps {
  extraSplits: ExtraSplitInstance[];
  setExtraSplits: React.Dispatch<React.SetStateAction<ExtraSplitInstance[]>>;
  focusedExtraId: string | null;
  setFocusedExtraId: (id: string | null) => void;
  isVerticalSplit: boolean;
  files: FileWithPath[];
  workspaceRootPath?: string | null;
  settings: AppSettings;
  activePlugins: Set<string>;
  palette: ThemePalette;
  customKeymaps: CustomKeymap[];
  luaDiagnostics: LuaDiagnostic[];
  savedBaselines: Record<string, string>;
  breakpointsByFile: Record<string, number[]>;
  fileHistory: Record<string, FileSnapshot[]>;
  setActivePane: (pane: 'primary' | 'split') => void;
  handleChangeFileContent: (
    fileId: string,
    nextContent: string,
    nextCursor?: number,
    pane?: 'primary' | 'split'
  ) => void;
  openWikilink: (target: string) => void;
  openFileById: (fileId: string) => void;
  addExtraSplitInstance: (fileId: string) => void;
  setCommandDockOpen: (open: boolean) => void;
  executeCommand: (cmd: string) => void;
  applyLuaConfig: (source: string) => void;
  runActiveCodeFile: () => void;
  startPythonDebug: (file: FileWithPath) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  handleAdjustZoom: (deltaOrReset: number | 'reset') => void;
  showToast: (msg: string) => void;
  recordKeystroke: () => void;
  toggleBreakpoint: (fileId: string, line: number) => void;
  recordFileSnapshot: (fileId: string, content: string, label: string) => void;
  handleGoToDefinition: (symbolName: string) => void;
  handleFindReferences: (symbolName: string) => void;
  onOpenDiskFile?: (
    absPath: string,
    relPath: string,
    content: string,
    line1Based: number,
    col1Based: number
  ) => void;
}

export const ExtraSplitPanes: React.FC<ExtraSplitPanesProps> = ({
  extraSplits,
  setExtraSplits,
  focusedExtraId,
  setFocusedExtraId,
  isVerticalSplit,
  files,
  workspaceRootPath,
  settings,
  activePlugins,
  palette,
  customKeymaps,
  luaDiagnostics,
  savedBaselines,
  breakpointsByFile,
  fileHistory,
  setActivePane,
  handleChangeFileContent,
  openWikilink,
  openFileById,
  addExtraSplitInstance,
  setCommandDockOpen,
  executeCommand,
  applyLuaConfig,
  runActiveCodeFile,
  startPythonDebug,
  updateSettings,
  handleAdjustZoom,
  showToast,
  recordKeystroke,
  toggleBreakpoint,
  recordFileSnapshot,
  handleGoToDefinition,
  handleFindReferences,
  onOpenDiskFile,
}) => (
  <>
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
);
