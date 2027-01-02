import { useEffect, useMemo, useRef } from 'react';
import {
  AppMode,
  AppSettings,
  FileWithPath,
  KeybindingActionId,
  OpenTab,
  RightPaneTab,
  SidebarView,
  WorkspaceNode,
} from '../types';
import { SettingsSection } from '../components/SettingsStudio';
import { eventToKeyCombo, importVsCodeSettingsJson, normalizeKeyCombo } from '../utils/vscodeImport';
import { saveWorkspace } from '../utils/storage';
import { popPreviousAppMode } from '../utils/appModeHistory';
import { VIEW_TAB_IDS } from '../utils/viewTabs';
import { fsWriteTextFile, joinDiskPath } from '../utils/tauriBridge';
import { PythonDebugSession } from './usePythonDebugger';
import { extractStatementAtCursor, isDestructiveSql } from '../features/sql/sqlStatement';
import { requestConfirmDialog } from '../utils/confirmDialog';
import { resolveEditorConfigForPath } from '../features/config/editorConfig';
import { applySaveHygiene } from '../features/config/saveHygiene';
import { shouldOpenCmdlineOnColon } from '../features/nvim/cmdlineTrigger';

interface UseIdeKeybindingsOptions {
  nodes: WorkspaceNode[];
  files?: FileWithPath[];
  onApplyFileContent?: (fileId: string, nextContent: string) => void;
  settings: AppSettings;
  appMode: AppMode;
  activeFile: FileWithPath | null;
  activeFileId: string | null;
  splitFile: FileWithPath | null;
  activePane?: 'primary' | 'split';
  setActivePane?: React.Dispatch<React.SetStateAction<'primary' | 'split'>>;
  setEditorFocusSignal?: React.Dispatch<React.SetStateAction<number>>;
  setSplitFocusSignal?: React.Dispatch<React.SetStateAction<number>>;
  tabs: OpenTab[];
  workspaceRootPath: string | null;
  debugSession: PythonDebugSession | null;
  navHistoryRef: React.MutableRefObject<Array<{ fileId: string; offset: number }>>;
  setPaletteModal: React.Dispatch<
    React.SetStateAction<{ open: boolean; mode: 'files' | 'commands' | 'symbols' | 'line' }>
  >;
  sidebarView: SidebarView;
  setSidebarView: React.Dispatch<React.SetStateAction<SidebarView>>;
  setSavedBaselines: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  setCreateRequest: React.Dispatch<
    React.SetStateAction<{ kind: 'file' | 'folder'; parentId: string | null; parentPath: string } | null>
  >;
  setAppMode: React.Dispatch<React.SetStateAction<AppMode>>;
  setSettingsInitialSection: React.Dispatch<React.SetStateAction<SettingsSection>>;
  setRightPaneOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setRightPaneTab: React.Dispatch<React.SetStateAction<RightPaneTab>>;
  setSplitFileId: React.Dispatch<React.SetStateAction<string | null>>;
  setTerminalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setRenameTarget: React.Dispatch<React.SetStateAction<WorkspaceNode | null>>;
  setCommandDockOpen: React.Dispatch<React.SetStateAction<boolean>>;
  applyLuaConfig: (source?: string, silent?: boolean, isPartialModule?: boolean) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  handleAdjustZoom: (deltaOrReset: number | 'reset') => void;
  closeTab: (fileId: string) => void;
  reopenClosedTab: () => void;
  openFileById: (fileId: string) => void;
  executeCommand: (raw: string) => void;
  runActiveCodeFile: () => void;
  runQuickSql?: (sqlText: string, label?: string) => Promise<void> | void;
  cursor?: number;
  toggleSplitEditor: () => void;
  recordFileSnapshot: (fileId: string, content: string, label: string) => void;
  startPythonDebug: (targetFile?: FileWithPath | null) => void;
  debugContinue: () => void;
  debugStepOver: () => void;
  debugStepInto: () => void;
  debugStepOut: () => void;
  handleGoToDefinition: () => void;
  handleFindReferences: () => void;
  handleNavigateBack: () => void;
  showToast: (msg: string) => void;
}

export function useIdeKeybindings(options: UseIdeKeybindingsOptions) {
  const latestRef = useRef(options);
  latestRef.current = options;

  const { comboToAction, plainSingleKeys } = useMemo(() => {
    const map = new Map<string, KeybindingActionId>();
    const plain = new Set<string>();
    for (const kb of options.settings.keybindings) {
      const norm = normalizeKeyCombo(kb.keys);
      if (norm && !map.has(norm)) {
        map.set(norm, kb.id);
        if (norm.length === 1 && !norm.includes('+')) {
          plain.add(norm);
        }
      }
    }
    return { comboToAction: map, plainSingleKeys: plain };
  }, [options.settings.keybindings]);

  const comboToActionRef = useRef(comboToAction);
  comboToActionRef.current = comboToAction;
  const plainSingleKeysRef = useRef(plainSingleKeys);
  plainSingleKeysRef.current = plainSingleKeys;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Ultra-fast O(1) bailout for normal unmodified typing keys before any DOM query or destructuring
      // Allow ':' (Shift+;) through so Neovim command line opens from Agent panel, Sidebar, and non-editable surfaces.
      if (
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.key.length === 1 &&
        e.key !== ':' &&
        !plainSingleKeysRef.current.has(e.key.toLowerCase())
      ) {
        return;
      }

      // Never fire IDE shortcuts while the centered Keybinding Recorder Modal is capturing keys
      if (document.querySelector('[data-keybinding-recorder="true"]')) return;

      const {
        nodes,
        settings,
        appMode,
        activeFile,
        activeFileId,
        splitFile,
        activePane = 'primary',
        setActivePane,
        setEditorFocusSignal,
        setSplitFocusSignal,
        tabs,
        workspaceRootPath,
        debugSession,
        navHistoryRef,
        setPaletteModal,
        sidebarView,
        setSidebarView,
        setSavedBaselines,
        setCreateRequest,
        setAppMode,
        setSettingsInitialSection,
        setRightPaneOpen,
        setRightPaneTab,
        setSplitFileId,
        setTerminalOpen,
        setRenameTarget,
        setCommandDockOpen,
        applyLuaConfig,
        updateSettings,
        handleAdjustZoom,
        closeTab,
        reopenClosedTab,
        openFileById,
        executeCommand,
        runActiveCodeFile,
        runQuickSql,
        cursor = 0,
        toggleSplitEditor,
        recordFileSnapshot,
        startPythonDebug,
        debugContinue,
        debugStepOver,
        debugStepInto,
        debugStepOut,
        handleGoToDefinition,
        handleFindReferences,
        handleNavigateBack,
        showToast,
      } = latestRef.current;
      const comboToAction = comboToActionRef.current;

      const focusActiveEditor = () => {
        if (activePane === 'split' && splitFile) {
          setSplitFocusSignal?.((s) => s + 1);
        } else {
          setEditorFocusSignal?.((s) => s + 1);
        }
      };

      const toggleSidebarView = (view: SidebarView) => {
        if (appMode === 'normal' && settings.sidebarOpen && sidebarView === view) {
          updateSettings({ sidebarOpen: false });
          focusActiveEditor();
        } else {
          setAppMode('normal');
          setSidebarView(view);
          updateSettings({ sidebarOpen: true });
        }
      };

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // Priority capture for Command Palette (Ctrl+Shift+P) & Quick Open (Ctrl+P):
      // immune to CapsLock / non-US layouts / e.repeat toggles / editor textarea eating keydown.
      if (mod && !e.altKey && (key === 'p' || e.code === 'KeyP')) {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        const targetMode = e.shiftKey ? 'commands' : 'files';
        setPaletteModal((prev) =>
          prev.open && prev.mode === targetMode
            ? { ...prev, open: false }
            : { open: true, mode: targetMode }
        );
        return;
      }

      // Priority capture for Ctrl+? (Ctrl+Shift+/) -> Open Settings directly to Shortcuts tab
      if (
        mod &&
        !e.altKey &&
        (e.key === '?' || (e.shiftKey && (e.key === '/' || e.code === 'Slash')))
      ) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (e.repeat) return;
        setSettingsInitialSection('keybindings');
        setAppMode('settings');
        window.dispatchEvent(
          new CustomEvent('mindforge:open-settings-tab', { detail: { section: 'keybindings' } })
        );
        return;
      }

      // Priority capture for Alt+T Twilight / Telescope (Dim Inactive Lines) default shortcut
      // when not explicitly rebound to another action (handles macOS Option+T '†' and editor focus).
      if (
        e.altKey &&
        !mod &&
        !e.shiftKey &&
        (key === 't' || e.code === 'KeyT') &&
        (!comboToAction.has('alt+t') || comboToAction.get('alt+t') === 'toggleTwilight')
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        executeCommand(':twilight');
        return;
      }

      // Priority capture for Alt+M terminal session switcher (handles macOS Option+M 'µ')
      if (
        e.altKey &&
        !mod &&
        !e.shiftKey &&
        (key === 'm' || e.code === 'KeyM') &&
        (!comboToAction.has('alt+m') || comboToAction.get('alt+m') === 'cycleTerminalSession')
      ) {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        setTerminalOpen(true);
        window.requestAnimationFrame(() => {
          window.dispatchEvent(new CustomEvent('mindforge:cycle-terminal-session', { detail: { dir: 1 } }));
        });
        return;
      }

      if (e.defaultPrevented) return;

      const pressedCombo = eventToKeyCombo(e);
      const matchedAction = pressedCombo ? comboToAction.get(pressedCombo) : undefined;

      if (matchedAction) {
        // Only intercept closeFindBar (default Escape) when the Find bar is actually open
        if (matchedAction === 'closeFindBar') {
          if (document.querySelector('[data-mindforge-find-bar="true"]')) {
            e.preventDefault();
            window.dispatchEvent(new CustomEvent('mindforge:close-find-bar'));
            return;
          }
        } else if (matchedAction === 'quickFix') {
          // Let CodeEditor handle Quick Fix cleanly when bound to its own key
          return;
        } else if (matchedAction === 'renameSymbol') {
          const target = e.target as HTMLElement | null;
          const inEditor = Boolean(
            target && (target.closest('.cm-editor') || target.getAttribute('data-editor-input') === 'true')
          );
          if (inEditor) {
            // Let CodeEditor open inline LSP Rename Symbol popover right at cursor
            return;
          }
          if (activeFile && (!target || target.tagName !== 'INPUT')) {
            e.preventDefault();
            e.stopPropagation();
            setRenameTarget(activeFile);
          }
          return;
        } else {
          e.preventDefault();
          e.stopPropagation();
          switch (matchedAction) {
          case 'quickOpen':
            if (e.repeat) return;
            setPaletteModal((prev) =>
              prev.open && prev.mode === 'files'
                ? { ...prev, open: false }
                : { open: true, mode: 'files' }
            );
            return;
          case 'commandPalette':
            if (e.repeat) return;
            setPaletteModal((prev) =>
              prev.open && prev.mode === 'commands'
                ? { ...prev, open: false }
                : { open: true, mode: 'commands' }
            );
            return;
          case 'globalSearch':
            toggleSidebarView('search');
            return;
          case 'saveFile': {
            saveWorkspace(nodes);
            const saveWithHygiene = (f: FileWithPath): { content: string; notes: string[] } => {
              const ec = resolveEditorConfigForPath(f.path, latestRef.current.files ?? [f]);
              const res = applySaveHygiene(f.content, f.path, ec, { formatJson: true });
              const finalContent = res.changed ? res.content : f.content;
              if (res.changed) {
                latestRef.current.onApplyFileContent?.(f.id, finalContent);
              }
              setSavedBaselines((prev) => ({ ...prev, [f.id]: finalContent }));
              recordFileSnapshot(f.id, finalContent, 'Saved');
              if (workspaceRootPath && !f.path.startsWith('.mindforge/')) {
                void fsWriteTextFile(joinDiskPath(workspaceRootPath, f.path), finalContent);
              }
              return { content: finalContent, notes: res.applied };
            };
            let activeHygieneNotes: string[] = [];
            let savedActiveContent = activeFile?.content ?? '';
            if (activeFile) {
              const out = saveWithHygiene(activeFile);
              savedActiveContent = out.content;
              activeHygieneNotes = out.notes;
            }
            let savedSplitContent = splitFile?.content ?? '';
            if (splitFile && splitFile.id !== activeFile?.id) {
              const out = saveWithHygiene(splitFile);
              savedSplitContent = out.content;
            }
            let appliedConfig = false;
            const checkAndApply = (f: typeof activeFile, content: string) => {
              if (!f) return;
              const lower = f.path.toLowerCase();
              if (lower.endsWith('init.lua')) {
                applyLuaConfig(content);
                appliedConfig = true;
              } else if (
                lower.endsWith('.lua') &&
                /\b(?:mindforge|vim)\./.test(content)
              ) {
                applyLuaConfig(content, false, true);
                appliedConfig = true;
              } else if (lower.endsWith('settings.json')) {
                const res = importVsCodeSettingsJson(content, settings);
                if (res.ok) {
                  if (Object.keys(res.patch).length > 0) {
                    updateSettings(res.patch);
                  }
                  showToast(
                    res.appliedKeys.length > 0
                      ? `✓ Applied ${res.appliedKeys.length} setting${res.appliedKeys.length === 1 ? '' : 's'} from ${f.name}`
                      : `Saved ${f.name}`
                  );
                } else {
                  showToast(`✗ settings.json error: ${res.error ?? 'Invalid JSON'}`);
                }
                appliedConfig = true;
              }
            };
            checkAndApply(activeFile, savedActiveContent);
            if (splitFile && splitFile.id !== activeFile?.id) checkAndApply(splitFile, savedSplitContent);
            if (!appliedConfig) {
              const suffix = activeHygieneNotes.length > 0 ? ` (${activeHygieneNotes.join(', ')})` : '';
              showToast(
                activeFile && workspaceRootPath && !activeFile.path.startsWith('.mindforge/')
                  ? `Saved to disk: ${joinDiskPath(workspaceRootPath, activeFile.path)}${suffix}`
                  : `Saved ${activeFile?.path ?? 'workspace'}${suffix}`
              );
            }
            return;
          }
          case 'newFile':
            setAppMode('normal');
            setSidebarView('explorer');
            updateSettings({ sidebarOpen: true });
            window.requestAnimationFrame(() => {
              window.dispatchEvent(
                new CustomEvent('mindforge:explorer-inline-create', { detail: { kind: 'file' } })
              );
            });
            return;
          case 'newFolder':
            setAppMode('normal');
            setSidebarView('explorer');
            updateSettings({ sidebarOpen: true });
            window.requestAnimationFrame(() => {
              window.dispatchEvent(
                new CustomEvent('mindforge:explorer-inline-create', { detail: { kind: 'folder' } })
              );
            });
            return;
          case 'closeTab':
            if (appMode === 'graph' || appMode === 'stats' || appMode === 'schema') {
              // Remove BOTH the unified view tab and its active view content atomically.
              closeTab(VIEW_TAB_IDS[appMode]);
            } else if (appMode !== 'normal') {
              setAppMode('normal');
            } else if (activePane === 'split' && splitFile) {
              // Only close the focused split pane, leaving primary tabs untouched
              setSplitFileId(null);
              setActivePane?.('primary');
              setEditorFocusSignal?.((s) => s + 1);
            } else if (activeFileId) {
              closeTab(activeFileId);
            }
            return;
          case 'openSettings':
            if (e.repeat) return;
            setSettingsInitialSection('appearance');
            if (appMode === 'settings') {
              const target = popPreviousAppMode('settings');
              setAppMode(target);
              if (target === 'normal') focusActiveEditor();
            } else {
              setAppMode('settings');
            }
            return;
          case 'openShortcuts':
            if (e.repeat) return;
            setSettingsInitialSection('keybindings');
            setAppMode('settings');
            window.dispatchEvent(
              new CustomEvent('mindforge:open-settings-tab', { detail: { section: 'keybindings' } })
            );
            return;
          case 'toggleSidebar': {
            const nextOpen = !settings.sidebarOpen;
            updateSettings({ sidebarOpen: nextOpen });
            if (!nextOpen && appMode === 'normal') focusActiveEditor();
            return;
          }
          case 'toggleInspector':
            setRightPaneOpen((v) => {
              if (v) focusActiveEditor();
              return !v;
            });
            return;
          case 'toggleTerminal':
            setTerminalOpen((v) => {
              if (v) focusActiveEditor();
              return !v;
            });
            return;
          case 'focusTerminal':
            setTerminalOpen(true);
            window.requestAnimationFrame(() => {
              window.dispatchEvent(new CustomEvent('mindforge:focus-terminal'));
            });
            return;
          case 'cycleTerminalSession':
            setTerminalOpen(true);
            window.requestAnimationFrame(() => {
              window.dispatchEvent(new CustomEvent('mindforge:cycle-terminal-session', { detail: { dir: 1 } }));
            });
            return;
          case 'prevTerminalSession':
            setTerminalOpen(true);
            window.requestAnimationFrame(() => {
              window.dispatchEvent(new CustomEvent('mindforge:cycle-terminal-session', { detail: { dir: -1 } }));
            });
            return;
          case 'newTerminalSession':
            setTerminalOpen(true);
            window.requestAnimationFrame(() => {
              window.dispatchEvent(new CustomEvent('mindforge:new-terminal-session'));
            });
            return;
          case 'splitTerminal':
            setTerminalOpen(true);
            window.requestAnimationFrame(() => {
              window.dispatchEvent(new CustomEvent('mindforge:split-terminal'));
            });
            return;
          case 'clearTerminal':
            window.dispatchEvent(new CustomEvent('mindforge:clear-terminal'));
            return;
          case 'closeTerminalSession':
            window.dispatchEvent(new CustomEvent('mindforge:close-terminal-session'));
            return;
          case 'toggleTerminalSessions':
            setTerminalOpen(true);
            window.requestAnimationFrame(() => {
              window.dispatchEvent(new CustomEvent('mindforge:toggle-terminal-sessions'));
            });
            return;
          case 'openDbView':
            toggleSidebarView('db');
            return;
          case 'openTestsView':
            toggleSidebarView('tests');
            return;
          case 'toggleZen':
            if (e.repeat) return;
            {
              const nextZen = !settings.zenMode;
              if (nextZen) {
                setTerminalOpen(false);
                setRightPaneOpen(false);
              }
              updateSettings(nextZen ? { zenMode: true, sidebarOpen: false } : { zenMode: false });
              showToast(nextZen ? 'Zen Mode enabled' : 'Zen Mode disabled');
            }
            return;
          case 'toggleTwilight':
            if (e.repeat) return;
            executeCommand(':twilight');
            return;
          case 'toggleMinimap':
            if (e.repeat) return;
            executeCommand(':minimap');
            return;
          case 'toggleRecorder':
            if (e.repeat) return;
            window.dispatchEvent(new CustomEvent('mindforge:toggle-recorder'));
            return;
          case 'goToLine':
            if (e.repeat) return;
            setPaletteModal({ open: true, mode: 'line' });
            return;
          case 'openMarketplace':
            if (e.repeat) return;
            if (appMode === 'marketplace') {
              const target = popPreviousAppMode('marketplace');
              setAppMode(target);
              if (target === 'normal') focusActiveEditor();
            } else {
              setAppMode('marketplace');
              window.setTimeout(() => {
                window.dispatchEvent(new CustomEvent('mindforge:focus-marketplace-search'));
              }, 80);
            }
            return;
          case 'toggleInlineMd':
            updateSettings({ inlineMode: !settings.inlineMode });
            return;
          case 'formatCode':
            executeCommand(':format');
            return;
          case 'runCode':
            runActiveCodeFile();
            return;
          case 'zoomIn':
            handleAdjustZoom(0.1);
            return;
          case 'zoomOut':
            handleAdjustZoom(-0.1);
            return;
          case 'zoomReset':
            handleAdjustZoom('reset');
            return;
          case 'openAi':
            executeCommand(':ai');
            return;
          case 'goToDefinition':
            handleGoToDefinition();
            return;
          case 'findReferences':
            handleFindReferences();
            return;
          case 'navigateBack':
            handleNavigateBack();
            return;
          case 'openEditorMenu':
            window.dispatchEvent(new CustomEvent('mindforge:open-editor-menu'));
            return;
          case 'openGitProfile':
            setAppMode((m) => (m === 'stats' ? 'normal' : 'stats'));
            return;
          case 'openDocs':
            setAppMode((m) => (m === 'doc' ? 'normal' : 'doc'));
            return;
          case 'openGraph':
            setAppMode((m) => (m === 'graph' ? 'normal' : 'graph'));
            return;
          case 'reopenTab':
            reopenClosedTab();
            return;
          case 'splitEditor':
            toggleSplitEditor();
            return;
          case 'nextTab':
            if (tabs.length > 1) {
              const curIdx = tabs.findIndex((t) => t.fileId === activeFileId);
              const nextIdx = (curIdx + 1) % tabs.length;
              openFileById(tabs[nextIdx].fileId);
            }
            return;
          case 'prevTab':
            if (tabs.length > 1) {
              const curIdx = tabs.findIndex((t) => t.fileId === activeFileId);
              const prevIdx = (curIdx - 1 + tabs.length) % tabs.length;
              openFileById(tabs[prevIdx].fileId);
            }
            return;
          case 'findInFile':
            window.dispatchEvent(new CustomEvent('mindforge:find-in-file', { detail: { replace: false } }));
            return;
          case 'replaceInFile':
            window.dispatchEvent(new CustomEvent('mindforge:find-in-file', { detail: { replace: true } }));
            return;
          case 'findNext':
            if (document.querySelector('[data-mindforge-find-bar="true"]')) {
              window.dispatchEvent(new CustomEvent('mindforge:find-step', { detail: { dir: 1 } }));
            }
            return;
          case 'findPrev':
            if (document.querySelector('[data-mindforge-find-bar="true"]')) {
              window.dispatchEvent(new CustomEvent('mindforge:find-step', { detail: { dir: -1 } }));
            }
            return;
          case 'goToSymbol':
            if (e.repeat) return;
            setPaletteModal({ open: true, mode: 'symbols' });
            return;
          case 'focusPrimaryPane':
            if (splitFile && setActivePane) {
              setActivePane('primary');
              setEditorFocusSignal?.((s) => s + 1);
            }
            return;
          case 'focusSplitPane':
            if (splitFile && setActivePane) {
              setActivePane('split');
              setSplitFocusSignal?.((s) => s + 1);
            }
            return;
          case 'switchPane':
            if (splitFile && setActivePane) {
              const next = activePane === 'primary' ? 'split' : 'primary';
              setActivePane(next);
              if (next === 'primary') setEditorFocusSignal?.((s) => s + 1);
              else setSplitFocusSignal?.((s) => s + 1);
            }
            return;
          case 'openExplorer':
            toggleSidebarView('explorer');
            return;
          case 'openSearchView':
            toggleSidebarView('search');
            return;
          case 'tab1':
            if (tabs[0]) openFileById(tabs[0].fileId);
            return;
          case 'tab2':
            if (tabs[1]) openFileById(tabs[1].fileId);
            return;
          case 'tab3':
            if (tabs[2]) openFileById(tabs[2].fileId);
            return;
          case 'saveAll':
            saveWorkspace(nodes);
            for (const f of nodes) {
              if (f.kind === 'file' && typeof f.content === 'string') {
                setSavedBaselines((prev) => ({ ...prev, [f.id]: f.content ?? '' }));
              }
            }
            showToast('Saved all open files');
            return;
          case 'closeOtherTabs':
            if (activeFileId) {
              for (const t of tabs) {
                if (t.fileId !== activeFileId) closeTab(t.fileId);
              }
            }
            return;
          case 'renameFile':
            if (activeFile) setRenameTarget(activeFile);
            return;
          case 'openThemePicker':
            if (e.repeat) return;
            window.dispatchEvent(new CustomEvent('mindforge:open-theme-picker'));
            setPaletteModal({ open: true, mode: 'commands' });
            return;
          case 'openIconThemePicker':
            if (e.repeat) return;
            window.dispatchEvent(new CustomEvent('mindforge:open-icon-theme-picker'));
            setPaletteModal({ open: true, mode: 'commands' });
            return;
          case 'toggleLineNumbers': {
            const nextNu = !settings.showLineNumbers;
            updateSettings({ showLineNumbers: nextNu });
            showToast(`Line numbers: ${nextNu ? 'ON' : 'OFF'}`);
            return;
          }
          case 'toggleRelativeNumbers': {
            const nextRnu = !settings.relativeLineNumbers;
            updateSettings({ relativeLineNumbers: nextRnu });
            showToast(`Relative line numbers: ${nextRnu ? 'ON' : 'OFF'}`);
            return;
          }
          case 'toggleWordWrap': {
            const nextWrap = !settings.wordWrap;
            updateSettings({ wordWrap: nextWrap });
            showToast(`Word wrap: ${nextWrap ? 'ON' : 'OFF'}`);
            return;
          }
          case 'openGitView':
            toggleSidebarView('git');
            return;
          case 'gitRefresh':
            window.dispatchEvent(new CustomEvent('mindforge:git-refresh'));
            showToast('Refreshed Git status');
            return;
          case 'openInitLua':
            executeCommand(':lua');
            return;
          case 'reloadConfig':
            applyLuaConfig();
            return;
          case 'openCommandDock':
            setCommandDockOpen(true);
            return;
          case 'openHelp':
            setAppMode((m) => (m === 'help' ? 'normal' : 'help'));
            return;
          case 'debugStart':
            if (debugSession) debugContinue();
            else runActiveCodeFile();
            return;
          case 'debugPython':
            if (activeFile?.language === 'python') startPythonDebug(activeFile);
            else showToast('Open a .py file to start the Python debugger');
            return;
          case 'debugStepOver':
            if (debugSession) debugStepOver();
            return;
          case 'debugStepInto':
            if (debugSession) debugStepInto();
            return;
          case 'debugStepOut':
            if (debugSession) debugStepOut();
            return;
        }
        }
      }

      // Default Ctrl+Tab / Ctrl+Shift+Tab fallback for workspaces whose saved keybindings predate nextTab/prevTab
      if (mod && !e.altKey && e.key === 'Tab' && tabs.length > 1) {
        e.preventDefault();
        const curIdx = tabs.findIndex((t) => t.fileId === activeFileId);
        const delta = e.shiftKey ? -1 : 1;
        const nextIdx = (curIdx + delta + tabs.length) % tabs.length;
        openFileById(tabs[nextIdx].fileId);
        return;
      }

      // Prevent browser/WebView2 page reload on Ctrl+R (which kicks users back to the Files tab).
      // Dispatch a soft DB schema refresh event instead!
      if (mod && !e.shiftKey && !e.altKey && key === 'r') {
        const target = e.target as HTMLElement | null;
        const inEditorInput =
          target &&
          (target.tagName === 'TEXTAREA' ||
            target.isContentEditable ||
            target.getAttribute('data-editor-input') === 'true' ||
            Boolean(target.closest('.cm-editor')));
        if (!inEditorInput) {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('mindforge:db-refresh'));
          return;
        }
      }

      // Ctrl+Shift+B -> toggle AI Mentor Agent panel (works even if saved keybindings predate new default)
      if (mod && e.shiftKey && !e.altKey && key === 'b') {
        e.preventDefault();
        executeCommand(':ai');
        return;
      }

      // Ctrl+Shift+G -> toggle Git / Source Control panel (blocks WebView2 browser find-previous)
      if (mod && e.shiftKey && !e.altKey && key === 'g') {
        e.preventDefault();
        toggleSidebarView('git');
        return;
      }

      // Ctrl+Shift+E -> toggle Explorer sidebar
      if (mod && e.shiftKey && !e.altKey && key === 'e') {
        e.preventDefault();
        toggleSidebarView('explorer');
        return;
      }

      if (mod && !e.shiftKey && !e.altKey && key === 'g') {
        e.preventDefault();
        setPaletteModal({ open: true, mode: 'line' });
        return;
      }
      if (mod && e.shiftKey && key === 'o') {
        e.preventDefault();
        setPaletteModal({ open: true, mode: 'symbols' });
        return;
      }
      if (mod && e.key === '+') {
        e.preventDefault();
        handleAdjustZoom(0.1);
        return;
      }
      if (mod && e.shiftKey && key === 't') {
        e.preventDefault();
        reopenClosedTab();
        return;
      }
      if (e.altKey && !mod && e.key === 'ArrowLeft' && navHistoryRef.current.length > 0) {
        e.preventDefault();
        handleNavigateBack();
        return;
      }
      if (e.altKey && !mod && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && tabs.length > 1) {
        const curIdx = tabs.findIndex((t) => t.fileId === activeFileId);
        if (curIdx !== -1) {
          e.preventDefault();
          const delta = e.key === 'ArrowRight' ? 1 : -1;
          const nextIdx = (curIdx + delta + tabs.length) % tabs.length;
          openFileById(tabs[nextIdx].fileId);
          return;
        }
      }
      if (e.key === 'F12' && !mod && !e.altKey) {
        e.preventDefault();
        if (e.shiftKey) handleFindReferences();
        else handleGoToDefinition();
        return;
      }
      // Unified workspace tabs (Graph, Stats, Schema) behave like real editor tabs — never close on Escape.
      if (
        e.key === 'Escape' &&
        appMode !== 'normal' &&
        appMode !== 'graph' &&
        appMode !== 'stats' &&
        appMode !== 'schema' &&
        appMode !== 'doc' &&
        appMode !== 'official_docs'
      ) {
        const target = e.target as HTMLElement | null;
        if (
          !target ||
          (target.tagName !== 'INPUT' &&
            target.tagName !== 'TEXTAREA' &&
            !target.isContentEditable &&
            !target.closest('.cm-editor'))
        ) {
          setAppMode('normal');
          return;
        }
      }
      if (mod && !e.shiftKey && key >= '1' && key <= '9') {
        const t = tabs[Number(key) - 1];
        if (t) {
          e.preventDefault();
          openFileById(t.fileId);
        }
        return;
      }
      if (mod && !e.shiftKey && e.key === '\\') {
        e.preventDefault();
        toggleSplitEditor();
        return;
      }

      // Split-pane focus navigation (horizontal & vertical):
      // Alt+W cycles panes; Ctrl+Alt+H/J/K/L or Ctrl+Alt+Arrow moves directly to Primary or Split pane
      if (splitFile && setActivePane) {
        if (e.altKey && !mod && !e.shiftKey && key === 'w') {
          e.preventDefault();
          const next = activePane === 'primary' ? 'split' : 'primary';
          setActivePane(next);
          if (next === 'primary') setEditorFocusSignal?.((s) => s + 1);
          else setSplitFocusSignal?.((s) => s + 1);
          return;
        }
        if (mod && e.altKey && !e.shiftKey) {
          const goPrimary = key === 'h' || key === 'k' || e.key === 'ArrowLeft' || e.key === 'ArrowUp';
          const goSplit = key === 'l' || key === 'j' || e.key === 'ArrowRight' || e.key === 'ArrowDown';
          if (goPrimary) {
            e.preventDefault();
            setActivePane('primary');
            setEditorFocusSignal?.((s) => s + 1);
            return;
          }
          if (goSplit) {
            e.preventDefault();
            setActivePane('split');
            setSplitFocusSignal?.((s) => s + 1);
            return;
          }
        }
      }

      // Ctrl/Cmd + Enter inside a .sql file executes highlighted SQL OR the statement at cursor!
      if (mod && e.key === 'Enter' && activeFile?.language === 'sql' && runQuickSql) {
        e.preventDefault();
        const activeEl = document.activeElement;
        let stmt = '';
        if (activeEl instanceof HTMLTextAreaElement && activeEl.selectionEnd > activeEl.selectionStart) {
          stmt = activeEl.value.slice(activeEl.selectionStart, activeEl.selectionEnd).trim();
        }
        if (!stmt) {
          stmt = extractStatementAtCursor(activeFile.content, cursor);
        }
        if (!stmt) {
          showToast('No SQL statement selected or under cursor');
          return;
        }
        const warning = isDestructiveSql(stmt);
        if (warning) {
          void requestConfirmDialog({
            title: 'Confirm SQL statement',
            message: warning,
            detail: stmt.slice(0, 320),
            confirmLabel: 'Run statement',
            cancelLabel: 'Cancel',
            destructive: true,
          }).then((ok) => {
            if (!ok) {
              showToast('Cancelled destructive SQL statement');
              return;
            }
            void runQuickSql(stmt, `${activeFile.name} (query)`);
          });
          return;
        }
        void runQuickSql(stmt, `${activeFile.name} (query)`);
        return;
      }

      if (e.key === 'F5') {
        e.preventDefault();
        if (e.shiftKey) {
          if (activeFile?.language === 'python') startPythonDebug(activeFile);
          else showToast('Open a .py file to start the Python debugger');
        } else if (debugSession) {
          debugContinue();
        } else {
          runActiveCodeFile();
        }
        return;
      }
      if (debugSession && e.key === 'F10') {
        e.preventDefault();
        debugStepOver();
        return;
      }
      if (debugSession && e.key === 'F11') {
        e.preventDefault();
        if (e.shiftKey) debugStepOut();
        else debugStepInto();
        return;
      }

      if (e.key === 'F1') {
        e.preventDefault();
        setAppMode((m) => (m === 'help' ? 'normal' : 'help'));
        return;
      }
      if (e.key === 'F2' && activeFile && !comboToAction.has('f2')) {
        const target = e.target as HTMLElement | null;
        if (!target || target.tagName !== 'INPUT') {
          e.preventDefault();
          setRenameTarget(activeFile);
        }
        return;
      }
      if (shouldOpenCmdlineOnColon(e, e.target as HTMLElement | null)) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) setCommandDockOpen(true);
      }
    };
    const onEscapeZenFallback = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const { settings, appMode, updateSettings, showToast } = latestRef.current;
      if (!settings.zenMode) return;
      // Never exit Zen Mode if any modal, dialog, find bar, popover, or non-editor input is open
      if (
        document.querySelector(
          '[data-keybinding-recorder="true"], [data-mindforge-find-bar="true"], [role="dialog"], [aria-modal="true"], [data-modal-open="true"], .mf-tooltip-pop, [data-command-dock="true"]'
        )
      ) {
        return;
      }
      if (appMode !== 'normal') return;
      const active = document.activeElement as HTMLElement | null;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT' ||
          active.closest('.xterm'))
      ) {
        return;
      }
      // Stay in Zen Mode when sidebar, terminal, or AI/inspector right panel is open
      if (settings.sidebarOpen) {
        e.preventDefault();
        updateSettings({ sidebarOpen: false });
        return;
      }
      if (document.querySelector('[data-terminal-drawer="true"], [data-right-slot="true"]')) {
        return;
      }
      e.preventDefault();
      updateSettings({ zenMode: false });
      showToast('Zen Mode disabled');
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keydown', onEscapeZenFallback, false);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keydown', onEscapeZenFallback, false);
    };
  }, []);
}
