import { useCallback } from 'react';
import { AppMode, FileWithPath, OpenTab } from '../types';

interface UseWorkspaceTabsOptions {
  tabs: OpenTab[];
  files: FileWithPath[];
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
  const closeTab = useCallback(
    (fileId: string) => {
      setClosedTabsHistory((hist) => [fileId, ...hist.filter((id) => id !== fileId)].slice(0, 25));
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.fileId === fileId);
        const next = prev.filter((t) => t.fileId !== fileId);
        if (activeFileId === fileId) {
          const fallback = next[Math.min(idx, next.length - 1)]?.fileId ?? null;
          if (fallback) {
            setActiveFileId(fallback);
          } else if (splitFileId && splitFileId !== fileId) {
            // Promote the surviving split pane cleanly to be the sole primary tab (never close both!)
            const splitNode = files.find((f) => f.id === splitFileId);
            setActiveFileId(splitFileId);
            setSplitFileId(null);
            setActivePane('primary');
            setEditorFocusSignal((s) => s + 1);
            if (splitNode) {
              return [{ fileId: splitNode.id, title: splitNode.name, path: splitNode.path, isDirty: false }];
            }
          } else {
            setActiveFileId(null);
            if (splitFileId) {
              setSplitFileId(null);
              setActivePane('primary');
            }
          }
        }
        return next;
      });
    },
    [
      activeFileId,
      splitFileId,
      files,
      setClosedTabsHistory,
      setTabs,
      setActiveFileId,
      setSplitFileId,
      setActivePane,
      setEditorFocusSignal,
    ]
  );

  const closeOtherTabs = useCallback(
    (keepFileId: string) => {
      setTabs((prev) => {
        const removedIds = prev.filter((t) => t.fileId !== keepFileId).map((t) => t.fileId);
        if (removedIds.length > 0) {
          setClosedTabsHistory((hist) => [...removedIds.reverse(), ...hist].slice(0, 25));
        }
        return prev.filter((t) => t.fileId === keepFileId);
      });
      setActiveFileId(keepFileId);
      setAppMode('normal');
    },
    [setTabs, setClosedTabsHistory, setActiveFileId, setAppMode]
  );

  const closeTabsToRight = useCallback(
    (anchorFileId: string) => {
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.fileId === anchorFileId);
        if (idx === -1 || idx >= prev.length - 1) return prev;
        const kept = prev.slice(0, idx + 1);
        const removedIds = prev.slice(idx + 1).map((t) => t.fileId);
        setClosedTabsHistory((hist) => [...removedIds.reverse(), ...hist].slice(0, 25));
        if (activeFileId && removedIds.includes(activeFileId)) {
          setActiveFileId(anchorFileId);
        }
        return kept;
      });
    },
    [activeFileId, setTabs, setClosedTabsHistory, setActiveFileId]
  );

  const closeSavedTabs = useCallback(() => {
    setTabs((prev) => {
      const next: OpenTab[] = [];
      const removedIds: string[] = [];
      for (const tab of prev) {
        const f = files.find((x) => x.id === tab.fileId);
        const isDirty =
          f !== undefined &&
          savedBaselines[tab.fileId] !== undefined &&
          savedBaselines[tab.fileId] !== f.content;
        if (isDirty) next.push(tab);
        else removedIds.push(tab.fileId);
      }
      if (removedIds.length > 0) {
        setClosedTabsHistory((hist) => [...removedIds.reverse(), ...hist].slice(0, 25));
      }
      if (activeFileId && !next.some((t) => t.fileId === activeFileId)) {
        setActiveFileId(next[0]?.fileId ?? null);
      }
      return next;
    });
  }, [files, savedBaselines, activeFileId, setTabs, setClosedTabsHistory, setActiveFileId]);

  const closeAllTabs = useCallback(() => {
    setTabs((prev) => {
      if (prev.length > 0) {
        setClosedTabsHistory((hist) => [...prev.map((t) => t.fileId).reverse(), ...hist].slice(0, 25));
      }
      return [];
    });
    setActiveFileId(null);
    setSplitFileId(null);
    setActivePane('primary');
  }, [setTabs, setClosedTabsHistory, setActiveFileId, setSplitFileId, setActivePane]);

  const reopenClosedTab = useCallback(() => {
    const validTarget = closedTabsHistory.find(
      (id) => !tabs.some((t) => t.fileId === id) && files.some((f) => f.id === id)
    );
    if (!validTarget) {
      showToast('No recently closed tabs to reopen');
      return;
    }
    setClosedTabsHistory((prev) => prev.filter((id) => id !== validTarget));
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
    const otherTab = tabs.find((t) => t.fileId !== activeFileId);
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
