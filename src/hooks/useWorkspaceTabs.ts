import { useCallback, useRef } from 'react';
import { AppMode, FileWithPath, OpenTab } from '../types';
import {
  clearAllFileOriginViews,
  clearFileOriginView,
  consumeFileOriginView,
  getViewTabKind,
  isViewTab,
  resolveNextTabAfterClose,
} from '../utils/viewTabs';

interface UseWorkspaceTabsOptions {
  tabs: OpenTab[];
  files: FileWithPath[];
  appMode: AppMode;
  activeFileId: string | null;
  splitFileId: string | null;
  closedTabsHistory: string[];
  savedBaselines: Record<string, string>;
  splitContainerRef: React.RefObject<HTMLDivElement | null>;
  setTabs: React.Dispatch<React.SetStateAction<OpenTab[]>>;
  setClosedTabsHistory: React.Dispatch<React.SetStateAction<string[]>>;
  setActiveFileId: React.Dispatch<React.SetStateAction<string | null>>;
  setAppMode: React.Dispatch<React.SetStateAction<AppMode>>;
  setSplitFileId: React.Dispatch<React.SetStateAction<string | null>>;
  setSplitCursor: React.Dispatch<React.SetStateAction<number>>;
  setActivePane: React.Dispatch<React.SetStateAction<'primary' | 'split'>>;
  setSplitRatio: React.Dispatch<React.SetStateAction<number>>;
  setEditorFocusSignal: React.Dispatch<React.SetStateAction<number>>;
  setSplitFocusSignal: React.Dispatch<React.SetStateAction<number>>;
  openFileById: (fileId: string) => void;
  showToast: (msg: string) => void;
}

export function useWorkspaceTabs({
  tabs,
  files,
  appMode,
  activeFileId,
  splitFileId,
  closedTabsHistory,
  savedBaselines,
  splitContainerRef,
  setTabs,
  setClosedTabsHistory,
  setActiveFileId,
  setAppMode,
  setSplitFileId,
  setSplitCursor,
  setActivePane,
  setSplitRatio,
  setEditorFocusSignal,
  setSplitFocusSignal,
  openFileById,
  showToast,
}: UseWorkspaceTabsOptions) {
  const tabsRef = useRef<OpenTab[]>(tabs);
  tabsRef.current = tabs;

  const closeTab = useCallback(
    (fileId: string) => {
      const closingViewKind = getViewTabKind({ fileId });
      const originViewKind = closingViewKind ? null : consumeFileOriginView(fileId);
      const prev = tabsRef.current;
      const { nextTabs, adjacentTab, adjacentViewKind, fallbackFileTab, returnViewKind } =
        resolveNextTabAfterClose(prev, fileId, originViewKind);

      if (!closingViewKind) {
        setClosedTabsHistory((hist) => [fileId, ...hist.filter((id) => id !== fileId)].slice(0, 25));
      }

      if (closingViewKind) {
        tabsRef.current = nextTabs;
        setTabs(nextTabs);
        if (appMode === closingViewKind) {
          if (adjacentViewKind) {
            setAppMode(adjacentViewKind);
          } else {
            setAppMode('normal');
            if (adjacentTab) setActiveFileId(adjacentTab.fileId);
          }
        }
        return;
      }

      let finalTabs = nextTabs;
      if (activeFileId === fileId) {
        if (appMode === 'normal') {
          if (returnViewKind && !(splitFileId && splitFileId !== fileId && !fallbackFileTab)) {
            // Return straight to the origin/adjacent open view tab (Project Graph, GitHub Profile, Schema Graph).
            setAppMode(returnViewKind);
            setActiveFileId(fallbackFileTab?.fileId ?? null);
            if (splitFileId === fileId) {
              setSplitFileId(null);
              setActivePane('primary');
            }
          } else if (fallbackFileTab) {
            setActiveFileId(fallbackFileTab.fileId);
            if (splitFileId === fileId) {
              setSplitFileId(null);
              setActivePane('primary');
            }
          } else if (splitFileId && splitFileId !== fileId) {
            // Promote the surviving split pane cleanly to be the sole primary tab (never close both!)
            const splitNode = files.find((f) => f.id === splitFileId);
            setActiveFileId(splitFileId);
            setSplitFileId(null);
            setActivePane('primary');
            setEditorFocusSignal((s) => s + 1);
            if (splitNode) {
              finalTabs = [...nextTabs, { fileId: splitNode.id, title: splitNode.name, path: splitNode.path, isDirty: false }];
            }
          } else {
            setActiveFileId(null);
            if (splitFileId) {
              setSplitFileId(null);
              setActivePane('primary');
            }
          }
        } else {
          // Stay in the active view mode (e.g. Graph/GitHub Profile/Settings) while clearing closed activeFileId.
          setActiveFileId(fallbackFileTab?.fileId ?? null);
          if (splitFileId === fileId) {
            setSplitFileId(null);
            setActivePane('primary');
          }
        }
      } else if (splitFileId === fileId) {
        setSplitFileId(null);
        setActivePane('primary');
      }

      tabsRef.current = finalTabs;
      setTabs(finalTabs);
    },
    [
      appMode,
      activeFileId,
      splitFileId,
      files,
      setClosedTabsHistory,
      setTabs,
      setAppMode,
      setActiveFileId,
      setSplitFileId,
      setActivePane,
      setEditorFocusSignal,
    ]
  );

  const closeOtherTabs = useCallback(
    (keepFileId: string) => {
      const keepViewKind = getViewTabKind({ fileId: keepFileId });
      setTabs((prev) => {
        const removedFileIds = prev
          .filter((t) => t.fileId !== keepFileId && !isViewTab(t))
          .map((t) => t.fileId);
        if (removedFileIds.length > 0) {
          setClosedTabsHistory((hist) => [...removedFileIds.reverse(), ...hist].slice(0, 25));
        }
        return prev.filter((t) => t.fileId === keepFileId);
      });
      if (keepViewKind) {
        setAppMode(keepViewKind);
      } else {
        setActiveFileId(keepFileId);
        setAppMode('normal');
      }
    },
    [setTabs, setClosedTabsHistory, setActiveFileId, setAppMode]
  );

  const closeTabsToRight = useCallback(
    (anchorFileId: string) => {
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.fileId === anchorFileId);
        if (idx === -1 || idx >= prev.length - 1) return prev;
        const kept = prev.slice(0, idx + 1);
        const removedTabs = prev.slice(idx + 1);
        const removedFileIds = removedTabs.filter((t) => !isViewTab(t)).map((t) => t.fileId);
        if (removedFileIds.length > 0) {
          setClosedTabsHistory((hist) => [...removedFileIds.reverse(), ...hist].slice(0, 25));
        }
        if (removedTabs.some((t) => getViewTabKind(t) === appMode)) {
          const anchorView = getViewTabKind({ fileId: anchorFileId });
          setAppMode(anchorView ?? 'normal');
        }
        if (activeFileId && removedFileIds.includes(activeFileId)) {
          const fallbackFile = [...kept].reverse().find((t) => !isViewTab(t));
          setActiveFileId(fallbackFile?.fileId ?? null);
          if (appMode === 'normal' && !fallbackFile) {
            const fallbackView = [...kept].reverse().map(getViewTabKind).find((k) => k !== null);
            if (fallbackView) setAppMode(fallbackView);
          }
        }
        return kept;
      });
    },
    [appMode, activeFileId, setTabs, setClosedTabsHistory, setAppMode, setActiveFileId]
  );

  const closeSavedTabs = useCallback(() => {
    setTabs((prev) => {
      const next: OpenTab[] = [];
      const removedFileIds: string[] = [];
      for (const tab of prev) {
        if (isViewTab(tab)) {
          next.push(tab);
          continue;
        }
        const f = files.find((x) => x.id === tab.fileId);
        const isDirty =
          f !== undefined &&
          savedBaselines[tab.fileId] !== undefined &&
          savedBaselines[tab.fileId] !== f.content;
        if (isDirty) next.push(tab);
        else removedFileIds.push(tab.fileId);
      }
      if (removedFileIds.length > 0) {
        setClosedTabsHistory((hist) => [...removedFileIds.reverse(), ...hist].slice(0, 25));
      }
      if (activeFileId && !next.some((t) => t.fileId === activeFileId)) {
        const firstFile = next.find((t) => !isViewTab(t));
        setActiveFileId(firstFile?.fileId ?? null);
        if (appMode === 'normal' && !firstFile) {
          const firstView = next.map(getViewTabKind).find((k) => k !== null);
          if (firstView) setAppMode(firstView);
        }
      }
      return next;
    });
  }, [appMode, files, savedBaselines, activeFileId, setTabs, setClosedTabsHistory, setActiveFileId, setAppMode]);

  const closeAllTabs = useCallback(() => {
    clearAllFileOriginViews();
    const fileIds = tabsRef.current.filter((t) => !isViewTab(t)).map((t) => t.fileId);
    if (fileIds.length > 0) {
      setClosedTabsHistory((hist) => [...fileIds.reverse(), ...hist].slice(0, 25));
    }
    tabsRef.current = [];
    setTabs([]);
    setActiveFileId(null);
    setSplitFileId(null);
    setActivePane('primary');
    if (appMode === 'graph' || appMode === 'stats' || appMode === 'schema') {
      setAppMode('normal');
    }
  }, [appMode, setTabs, setClosedTabsHistory, setActiveFileId, setSplitFileId, setActivePane, setAppMode]);

  const reopenClosedTab = useCallback(() => {
    const validTarget = closedTabsHistory.find(
      (id) => !tabs.some((t) => t.fileId === id) && files.some((f) => f.id === id)
    );
    if (!validTarget) {
      showToast('No recently closed tabs to reopen');
      return;
    }
    setClosedTabsHistory((prev) => prev.filter((id) => id !== validTarget));
    clearFileOriginView(validTarget);
    openFileById(validTarget);
  }, [closedTabsHistory, tabs, files, setClosedTabsHistory, openFileById, showToast]);

  const reorderTabs = useCallback(
    (fromIndex: number, toIndex: number) => {
      setTabs((prev) => {
        if (fromIndex < 0 || fromIndex >= prev.length || toIndex < 0 || toIndex >= prev.length) return prev;
        const next = [...prev];
        const [moved] = next.splice(fromIndex, 1);
        next.splice(toIndex, 0, moved);
        return next;
      });
    },
    [setTabs]
  );

  const openInSplitPane = useCallback(
    (fileId: string) => {
      if (isViewTab({ fileId })) return;
      setSplitFileId(fileId);
      setSplitCursor(0);
      setActivePane('split');
      setAppMode('normal');
      setSplitFocusSignal((s) => s + 1);
    },
    [setSplitFileId, setSplitCursor, setActivePane, setAppMode, setSplitFocusSignal]
  );

  const toggleSplitEditor = useCallback(() => {
    if (splitFileId) {
      setSplitFileId(null);
      setActivePane('primary');
      setEditorFocusSignal((s) => s + 1);
      return;
    }
    if (!activeFileId) return;
    const otherTab = tabs.find((t) => !isViewTab(t) && t.fileId !== activeFileId);
    const targetId = otherTab?.fileId ?? activeFileId;
    setSplitFileId(targetId);
    setSplitCursor(0);
    setActivePane('split');
    setAppMode('normal');
    setSplitFocusSignal((s) => s + 1);
  }, [splitFileId, activeFileId, tabs, setSplitFileId, setActivePane, setEditorFocusSignal, setSplitCursor, setAppMode, setSplitFocusSignal]);

  const swapSplitPanes = useCallback(() => {
    if (!activeFileId || !splitFileId) return;
    const prevPrimary = activeFileId;
    const prevSplit = splitFileId;
    setActiveFileId(prevSplit);
    setSplitFileId(prevPrimary);
    setEditorFocusSignal((s) => s + 1);
  }, [activeFileId, splitFileId, setActiveFileId, setSplitFileId, setEditorFocusSignal]);

  const startSplitResize = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const onMove = (ev: MouseEvent) => {
        const next = Math.max(0.24, Math.min(0.76, (ev.clientX - rect.left) / Math.max(1, rect.width)));
        setSplitRatio(next);
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [splitContainerRef, setSplitRatio]
  );

  return {
    closeTab,
    closeOtherTabs,
    closeTabsToRight,
    closeSavedTabs,
    closeAllTabs,
    reopenClosedTab,
    reorderTabs,
    openInSplitPane,
    toggleSplitEditor,
    swapSplitPanes,
    startSplitResize,
  };
}
