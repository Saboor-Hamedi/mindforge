/**
 * @file src/appContainer/useAppPersistence.ts
 * @description Manages debounced persistence of workspace nodes, settings, tabs,
 * active file ID, activity telemetry, security scans, command history, AI chat,
 * and file history snapshots to AppData (`~/.mindforge/appData/app_config.json`). Also flushes batched keystrokes
 * every 3 seconds without re-rendering during fast typing.
 * @calledBy src/appContainer/AppContainer.tsx
 * @collaborators
 *  - src/utils/storage.ts
 *  - src/utils/appDataIndex.ts (syncAppDataIndex)
 */
import { useEffect } from 'react';
import {
  AiMessage,
  AppDataIndexSnapshot,
  AppSettings,
  DailyActivity,
  OpenTab,
  ScanResult,
  WorkspaceNode,
} from '../types';
import {
  saveActiveFileId,
  saveActivity,
  saveAiMessages,
  saveCmdHistory,
  saveScans,
  saveSettings,
  saveTabs,
  saveWorkspace,
  todayKey,
} from '../utils/storage';
import { FileSnapshot, saveFileHistory } from '../utils/fileHistory';
import { syncAppDataIndex } from '../utils/appDataIndex';
import { idbSet, scheduleIdleTask } from '../utils/indexedStorage';
import { syncWorkspaceIndex } from '../utils/workspaceIndexClient';

interface UseAppPersistenceArgs {
  nodes: WorkspaceNode[];
  latestNodesRef: React.MutableRefObject<WorkspaceNode[]>;
  settings: AppSettings;
  tabs: OpenTab[];
  activeFileId: string | null;
  splitFileId: string | null;
  cursor: number;
  splitCursor: number;
  cursorByFileRef: React.MutableRefObject<Record<string, number>>;
  activity: DailyActivity[];
  scans: ScanResult[];
  cmdHistory: string[];
  aiMessages: AiMessage[];
  fileHistory: Record<string, FileSnapshot[]>;
  pendingKeystrokesRef: React.MutableRefObject<number>;
  setActivity: React.Dispatch<React.SetStateAction<DailyActivity[]>>;
  setAppDataIndex: React.Dispatch<React.SetStateAction<AppDataIndexSnapshot>>;
}

export function useAppPersistence({
  nodes,
  latestNodesRef,
  settings,
  tabs,
  activeFileId,
  splitFileId,
  cursor,
  splitCursor,
  cursorByFileRef,
  activity,
  scans,
  cmdHistory,
  aiMessages,
  fileHistory,
  pendingKeystrokesRef,
  setActivity,
  setAppDataIndex,
}: UseAppPersistenceArgs): void {
  // Persist workspace nodes off the hot typing path + mirror asynchronously to IndexedDB
  useEffect(() => {
    let cancelIdle = () => {};
    const id = window.setTimeout(() => {
      cancelIdle = scheduleIdleTask(() => {
        saveWorkspace(nodes);
        void idbSet('workspace_nodes', nodes);
        syncWorkspaceIndex(
          nodes
            .filter((n) => n.kind === 'file')
            .map((n) => ({ id: n.id, path: n.name, name: n.name, content: n.content ?? '' }))
        );
      });
    }, 650);
    return () => {
      window.clearTimeout(id);
      cancelIdle();
    };
  }, [nodes]);

  useEffect(() => {
    const flushOnUnload = () => saveWorkspace(latestNodesRef.current);
    window.addEventListener('beforeunload', flushOnUnload);
    return () => window.removeEventListener('beforeunload', flushOnUnload);
  }, [latestNodesRef]);

  useEffect(() => {
    saveSettings(settings);
    setAppDataIndex(syncAppDataIndex(settings));
  }, [settings, setAppDataIndex]);

  useEffect(() => saveTabs(tabs), [tabs]);
  useEffect(() => saveActiveFileId(activeFileId), [activeFileId]);

  useEffect(() => {
    if (activeFileId) cursorByFileRef.current[activeFileId] = cursor;
  }, [activeFileId, cursor, cursorByFileRef]);

  useEffect(() => {
    if (splitFileId) cursorByFileRef.current[splitFileId] = splitCursor;
  }, [splitFileId, splitCursor, cursorByFileRef]);

  useEffect(() => {
    let cancelIdle = () => {};
    const id = window.setTimeout(() => {
      cancelIdle = scheduleIdleTask(() => saveActivity(activity));
    }, 1500);
    return () => {
      window.clearTimeout(id);
      cancelIdle();
    };
  }, [activity]);

  useEffect(() => saveScans(scans), [scans]);
  useEffect(() => saveCmdHistory(cmdHistory), [cmdHistory]);
  useEffect(() => saveAiMessages(aiMessages), [aiMessages]);
  useEffect(() => {
    return scheduleIdleTask(() => {
      saveFileHistory(fileHistory);
      void idbSet('file_history', fileHistory);
    });
  }, [fileHistory]);

  // Flush batched keystrokes every 3s without per-key re-renders (skip work when hidden)
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const count = pendingKeystrokesRef.current;
      if (count <= 0) return;
      pendingKeystrokesRef.current = 0;
      const key = todayKey();
      const approxWords = Math.floor(count / 5);
      setActivity((prev) => {
        const exists = prev.some((d) => d.date === key);
        if (!exists) {
          return [
            ...prev,
            { date: key, activeSeconds: 0, keystrokes: count, wordsWritten: approxWords, notesCreated: 0, notesEdited: 0 },
          ];
        }
        return prev.map((d) =>
          d.date === key
            ? { ...d, keystrokes: d.keystrokes + count, wordsWritten: d.wordsWritten + approxWords }
            : d
        );
      });
    }, 3000);
    return () => window.clearInterval(id);
  }, [pendingKeystrokesRef, setActivity]);

  // Track active seconds every 30s while window is visible
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const key = todayKey();
      setActivity((prev) => {
        const exists = prev.some((d) => d.date === key);
        if (!exists) {
          return [
            ...prev,
            { date: key, activeSeconds: 30, keystrokes: 0, wordsWritten: 0, notesCreated: 0, notesEdited: 0 },
          ];
        }
        return prev.map((d) => (d.date === key ? { ...d, activeSeconds: d.activeSeconds + 30 } : d));
      });
    }, 30000);
    return () => window.clearInterval(id);
  }, [setActivity]);
}
