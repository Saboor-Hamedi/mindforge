/**
 * @file src/appContainer/useAppFocusAndWindow.ts
 * @description Coordinates editor focus restoration (across Right Inspector, modals, and studio
 * modes), per-buffer Vim state isolation, auto-save baseline commits, pre-hydration boot theme
 * painting, active-time tracking, keystroke audio priming, and native Tauri window chrome state.
 * @calledBy src/appContainer/AppContainer.tsx
 */
import { useCallback, useEffect, useRef } from 'react';
import type {
  AppMode,
  AppSettings,
  DailyActivity,
  FileWithPath,
  ThemePalette,
  WorkspaceNode,
} from '../types';
import { createInitialVimState, type VimState } from '../utils/vimEngine';
import { soundEngine } from '../utils/soundEngine';
import { createWorkspaceLuaModuleResolver, evaluateLuaConfig } from '../utils/luaEngine';
import { getAllFilesWithPaths } from '../utils/workspace';
import {
  fsWriteTextFile,
  isTauriRuntime,
  joinDiskPath,
  tauriIsMaximized,
  tauriSetWindowTitle,
  tauriStartDragging,
  tauriToggleMaximizeWindow,
} from '../utils/tauriBridge';
import { loadWorkspaceRootPath } from '../utils/storage';

export interface UseAppFocusAndWindowArgs {
  appMode: AppMode;
  setAppMode: React.Dispatch<React.SetStateAction<AppMode>>;
  rightPaneOpen: boolean;
  activePane: 'primary' | 'split';
  activeFileId: string | null;
  splitFileId: string | null;
  activeFile: FileWithPath | null;
  initLuaFile: FileWithPath | null;
  cursor: number;
  splitCursor: number;
  setCursor: React.Dispatch<React.SetStateAction<number>>;
  vim: VimState;
  setVim: React.Dispatch<React.SetStateAction<VimState>>;
  setSplitVim: React.Dispatch<React.SetStateAction<VimState>>;
  setCustomKeymaps: React.Dispatch<React.SetStateAction<import('../types').CustomKeymap[]>>;
  setLuaDiagnostics: React.Dispatch<React.SetStateAction<import('../types').LuaDiagnostic[]>>;
  setActivity: React.Dispatch<React.SetStateAction<DailyActivity[]>>;
  setEditorFocusSignal: React.Dispatch<React.SetStateAction<number>>;
  setSplitFocusSignal: React.Dispatch<React.SetStateAction<number>>;
  setIsWindowMaximized: React.Dispatch<React.SetStateAction<boolean>>;
  setSavedBaselines: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  savedBaselines: Record<string, string>;
  activePlugins: Set<string>;
  nodes: WorkspaceNode[];
  settings: AppSettings;
  palette: ThemePalette;
  anyModalOpen: boolean;
  cursorByFileRef: React.MutableRefObject<Record<string, number>>;
  vimByFileRef: React.MutableRefObject<Record<string, VimState>>;
  preModalFocusRef: React.MutableRefObject<{
    pane: 'primary' | 'split';
    fileId: string | null;
    cursor: number;
  } | null>;
  onInstallPluginById: (pluginId: string) => void;
}

/**
 * Centralizes cross-cutting focus, buffer-isolation, and desktop window effects so
 * `AppContainer` stays focused on high-level workbench composition.
 */
export function useAppFocusAndWindow({
  appMode,
  setAppMode,
  rightPaneOpen,
  activePane,
  activeFileId,
  splitFileId,
  activeFile,
  initLuaFile,
  cursor,
  splitCursor,
  setCursor,
  vim,
  setVim,
  setSplitVim,
  setCustomKeymaps,
  setLuaDiagnostics,
  setActivity,
  setEditorFocusSignal,
  setSplitFocusSignal,
  setIsWindowMaximized,
  setSavedBaselines,
  savedBaselines,
  activePlugins,
  nodes,
  settings,
  palette,
  anyModalOpen,
  cursorByFileRef,
  vimByFileRef,
  preModalFocusRef,
  onInstallPluginById,
}: UseAppFocusAndWindowArgs) {
  const prevPrimaryFileIdForVimRef = useRef<string | null>(activeFileId);
  const prevSplitFileIdForVimRef = useRef<string | null>(splitFileId);
  const wasModalOpenRef = useRef(false);
  const anyModalOpenRef = useRef(anyModalOpen);
  anyModalOpenRef.current = anyModalOpen;

  const prevAppModeRef = useRef<AppMode>(appMode);
  const prevRightPaneOpenRef = useRef<boolean>(rightPaneOpen);
  const lastNonInspectorElRef = useRef<HTMLElement | null>(null);
  const preInspectorFocusRef = useRef<{
    el: HTMLElement | null;
    isEditorTextarea: boolean;
    pane: 'primary' | 'split';
  } | null>(null);

  // Track the most recently focused element outside the Right Inspector so closing it restores focus cleanly
  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (target.closest('[data-right-inspector="true"]')) return;
      if (target === document.body || target === document.documentElement) return;
      lastNonInspectorElRef.current = target;
    };
    document.addEventListener('focusin', onFocusIn, true);
    return () => document.removeEventListener('focusin', onFocusIn, true);
  }, []);

  // Save prior focus when the AI Mentor / Right Inspector opens, then restore it on close
  useEffect(() => {
    const wasOpen = prevRightPaneOpenRef.current;
    prevRightPaneOpenRef.current = rightPaneOpen;

    if (!wasOpen && rightPaneOpen) {
      const priorEl = lastNonInspectorElRef.current;
      preInspectorFocusRef.current = {
        el: priorEl,
        isEditorTextarea: Boolean(
          priorEl?.classList.contains('mf-editor-textarea') ||
          priorEl?.getAttribute('data-editor-input') === 'true' ||
          priorEl?.closest('.cm-editor')
        ),
        pane: activePane,
      };
      return;
    }

    if (wasOpen && !rightPaneOpen) {
      const saved = preInspectorFocusRef.current;
      preInspectorFocusRef.current = null;
      const rafId = window.requestAnimationFrame(() => {
        if (saved && !saved.isEditorTextarea && saved.el && saved.el.isConnected) {
          saved.el.focus({ preventScroll: true });
          return;
        }
        if (appMode === 'normal') {
          const targetPane = saved?.pane ?? activePane;
          if (targetPane === 'split' && splitFileId) {
            setSplitFocusSignal((s) => s + 1);
          } else if (activeFileId) {
            setEditorFocusSignal((s) => s + 1);
          }
        }
      });
      return () => window.cancelAnimationFrame(rafId);
    }
  }, [rightPaneOpen, appMode, activePane, activeFileId, splitFileId, setEditorFocusSignal, setSplitFocusSignal]);

  // Restore focus to the active editor pane after closing any modal/palette/command dock
  useEffect(() => {
    if (anyModalOpen && !wasModalOpenRef.current) {
      preModalFocusRef.current = {
        pane: activePane,
        fileId: activePane === 'split' ? splitFileId : activeFileId,
        cursor: activePane === 'split' ? splitCursor : cursor,
      };
    } else if (!anyModalOpen && wasModalOpenRef.current) {
      const snap = preModalFocusRef.current;
      preModalFocusRef.current = null;
      if (snap && appMode === 'normal') {
        const rafId = window.requestAnimationFrame(() => {
          if (anyModalOpenRef.current) return;
          if (snap.pane === 'split' && splitFileId && splitFileId === snap.fileId) {
            setSplitFocusSignal((s) => s + 1);
          } else if (activeFileId) {
            setEditorFocusSignal((s) => s + 1);
          }
        });
        wasModalOpenRef.current = anyModalOpen;
        return () => window.cancelAnimationFrame(rafId);
      }
    }
    wasModalOpenRef.current = anyModalOpen;
  }, [
    anyModalOpen,
    activePane,
    activeFileId,
    splitFileId,
    cursor,
    splitCursor,
    appMode,
    preModalFocusRef,
    setEditorFocusSignal,
    setSplitFocusSignal,
  ]);

  // Keep per-file Vim cache synchronized with the active primary buffer
  useEffect(() => {
    if (activeFileId && prevPrimaryFileIdForVimRef.current === activeFileId) {
      vimByFileRef.current[activeFileId] = vim;
    }
  }, [activeFileId, vim, vimByFileRef]);

  // Per-file Vim buffer isolation for the primary pane (shares unnamed register, macros & search)
  useEffect(() => {
    const prevId = prevPrimaryFileIdForVimRef.current;
    if (prevId === activeFileId) return;
    setVim((curVim) => {
      if (prevId) vimByFileRef.current[prevId] = curVim;
      if (!activeFileId) return curVim;
      const saved = vimByFileRef.current[activeFileId] ?? createInitialVimState();
      return {
        ...saved,
        subMode: saved.subMode === 'insert' ? 'normal' : saved.subMode,
        pending: '',
        anchor: null,
        register: curVim.register,
        registerLinewise: curVim.registerLinewise,
        macros: curVim.macros,
        lastMacroReg: curVim.lastMacroReg,
        recordingMacro: curVim.recordingMacro,
        searchQuery: curVim.searchQuery,
      };
    });
    prevPrimaryFileIdForVimRef.current = activeFileId;
  }, [activeFileId, setVim, vimByFileRef]);

  // Per-file Vim buffer isolation for the split pane
  useEffect(() => {
    const prevId = prevSplitFileIdForVimRef.current;
    if (prevId === splitFileId) return;
    setSplitVim((curVim) => {
      if (prevId) vimByFileRef.current[`split:${prevId}`] = curVim;
      if (!splitFileId) return curVim;
      const saved =
        vimByFileRef.current[`split:${splitFileId}`] ??
        vimByFileRef.current[splitFileId] ??
        createInitialVimState();
      return {
        ...saved,
        subMode: saved.subMode === 'insert' ? 'normal' : saved.subMode,
        pending: '',
        anchor: null,
        register: curVim.register,
        registerLinewise: curVim.registerLinewise,
        macros: curVim.macros,
        lastMacroReg: curVim.lastMacroReg,
        recordingMacro: null,
        searchQuery: curVim.searchQuery,
      };
    });
    prevSplitFileIdForVimRef.current = splitFileId;
  }, [splitFileId, setSplitVim, vimByFileRef]);

  // Restore focus & remembered caret offset when returning from Settings / Docs / Graph / Marketplace
  useEffect(() => {
    if (prevAppModeRef.current !== 'normal' && appMode === 'normal' && !rightPaneOpen) {
      if (activeFileId) {
        const remembered = cursorByFileRef.current[activeFileId];
        if (typeof remembered === 'number') setCursor(remembered);
      }
      const rafId = window.requestAnimationFrame(() => {
        if (activePane === 'split' && splitFileId) {
          setSplitFocusSignal((s) => s + 1);
        } else if (activeFileId) {
          setEditorFocusSignal((s) => s + 1);
        }
      });
      prevAppModeRef.current = appMode;
      return () => window.cancelAnimationFrame(rafId);
    }
    prevAppModeRef.current = appMode;
  }, [appMode, rightPaneOpen, activePane, activeFileId, splitFileId, cursorByFileRef, setCursor, setEditorFocusSignal, setSplitFocusSignal]);

  // Global custom events for one-click marketplace opening & dynamic plugin installation
  useEffect(() => {
    const onOpenMarketplace = () => setAppMode('marketplace');
    const onInstallEvent = (evt: Event) => {
      const pluginId = (evt as CustomEvent<{ pluginId?: string }>).detail?.pluginId;
      if (pluginId) onInstallPluginById(pluginId);
    };
    window.addEventListener('mindforge:open-marketplace', onOpenMarketplace);
    window.addEventListener('mindforge:install-plugin', onInstallEvent);
    return () => {
      window.removeEventListener('mindforge:open-marketplace', onOpenMarketplace);
      window.removeEventListener('mindforge:install-plugin', onInstallEvent);
    };
  }, [setAppMode, onInstallPluginById]);

  // Evaluate init.lua keymaps & diagnostics once on initial mount (including modular require() files)
  useEffect(() => {
    if (!initLuaFile) return;
    const resolveModule = createWorkspaceLuaModuleResolver(getAllFilesWithPaths(nodes));
    const res = evaluateLuaConfig(initLuaFile.content, { resolveModule });
    setCustomKeymaps(res.keymaps);
    setLuaDiagnostics(res.diagnostics);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-save plugin: persist modified workspace file to disk before updating savedBaselines
  // so live disk sync never reverts auto-saved changes back to stale disk contents.
  useEffect(() => {
    if (!activePlugins.has('vscode.auto-save') || !activeFile) return;
    const baseline = savedBaselines[activeFile.id];
    if (baseline === activeFile.content) return;
    const fileId = activeFile.id;
    const filePath = activeFile.path;
    const fileContent = activeFile.content;
    const timer = window.setTimeout(() => {
      const root = loadWorkspaceRootPath();
      const writePromise =
        root && !filePath.startsWith('.mindforge/')
          ? fsWriteTextFile(joinDiskPath(root, filePath), fileContent)
          : Promise.resolve();
      void writePromise.then(() => {
        setSavedBaselines((prev) =>
          prev[fileId] === fileContent ? prev : { ...prev, [fileId]: fileContent }
        );
      });
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [activePlugins, activeFile, savedBaselines, setSavedBaselines]);

  // Mirror current theme colors to index.html's pre-hydration boot loader to avoid flash on reload
  useEffect(() => {
    try {
      const root = document.documentElement;
      const isLight = Boolean(palette.isLight);
      root.style.colorScheme = isLight ? 'light' : 'dark';
      root.style.setProperty('--mf-boot-bg', palette.bg);
      root.style.setProperty('--mf-boot-fg', palette.text);
      root.style.setProperty('--mf-boot-accent', palette.accent);
      root.style.setProperty('--mf-surface', palette.surface);
      root.style.setProperty('--mf-sidebar-bg', palette.sidebarBg);
      root.style.setProperty('--mf-border', palette.border);
      root.style.setProperty('--mf-muted', palette.muted);
      root.style.setProperty('--mf-highlight', palette.highlight);
      root.style.setProperty('--mf-hover', isLight ? 'rgba(15, 23, 42, 0.06)' : 'rgba(255, 255, 255, 0.075)');
      root.style.setProperty('--mf-hover-strong', isLight ? 'rgba(15, 23, 42, 0.105)' : 'rgba(255, 255, 255, 0.13)');
      root.style.setProperty('--mf-border-subtle', isLight ? 'rgba(15, 23, 42, 0.11)' : 'rgba(255, 255, 255, 0.1)');
      root.style.setProperty('--mf-scrollbar', isLight ? 'rgba(15, 23, 42, 0.2)' : 'rgba(148, 163, 184, 0.2)');
      root.style.setProperty('--mf-scrollbar-hover', isLight ? 'rgba(15, 23, 42, 0.36)' : 'rgba(148, 163, 184, 0.4)');
      root.style.setProperty('--mf-focus-ring', palette.accent);
      root.classList.toggle('mf-boot-light', isLight);
      localStorage.setItem(
        'mf_boot_theme_v1',
        JSON.stringify({
          bg: palette.bg,
          text: palette.text,
          accent: palette.accent,
          isLight,
        })
      );
    } catch {
      // ignore storage errors in restricted contexts
    }
  }, [palette.bg, palette.text, palette.accent, palette.surface, palette.sidebarBg, palette.border, palette.muted, palette.highlight, palette.isLight]);

  // Sync native Tauri desktop window title with active file path (never on every typed character!)
  const activeFilePath = activeFile?.path ?? null;
  useEffect(() => {
    if (!isTauriRuntime()) return;
    void tauriSetWindowTitle(activeFilePath ? `${activeFilePath} — MF IDE` : 'MF IDE');
  }, [activeFilePath]);

  // Sync native desktop maximize button state
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let alive = true;
    const syncMax = async () => {
      const m = await tauriIsMaximized();
      if (alive) setIsWindowMaximized(m);
    };
    void syncMax();
    window.addEventListener('resize', syncMax);
    return () => {
      alive = false;
      window.removeEventListener('resize', syncMax);
    };
  }, [setIsWindowMaximized]);

  // Global Alt+Left-Click anywhere in the app to drag the frameless desktop window
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const onAltMouseDown = (e: MouseEvent) => {
      if (e.altKey && e.button === 0 && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        void tauriStartDragging();
      }
    };
    window.addEventListener('mousedown', onAltMouseDown, true);
    return () => window.removeEventListener('mousedown', onAltMouseDown, true);
  }, []);

  // Prime Web Audio synth for selected typing sound profile
  useEffect(() => {
    soundEngine.prime(settings.soundProfile);
  }, [settings.soundProfile]);

  const handleToggleMaximizeWindow = useCallback(async () => {
    if (isTauriRuntime()) {
      const next = await tauriToggleMaximizeWindow();
      setIsWindowMaximized(next);
      return;
    }
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
      setIsWindowMaximized(false);
    } else {
      await document.documentElement.requestFullscreen?.().catch(() => {});
      setIsWindowMaximized(true);
    }
  }, [setIsWindowMaximized]);

  return { handleToggleMaximizeWindow };
}
