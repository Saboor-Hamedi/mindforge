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
import { useEffect, useRef } from 'react';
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
import { scheduleIdleTask } from '../utils/indexedStorage';
import { syncWorkspaceIndex } from '../utils/workspaceIndexClient';
import { buildNodePathMap } from '../utils/workspace';

interface UseAppPersistenceArgs {
  workspaceRootPath: string | null;
  isWorkspaceLoading: boolean;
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

/**
 * Helper that schedules a debounced idle write so neither fast typing nor
 * streaming AI responses ever run synchronous JSON serialization on the active frame.
 */
function useDebouncedIdleEffect(effect: () => void, deps: React.DependencyList, delayMs: number): void {
  const effectRef = useRef(effect);
  effectRef.current = effect;
  useEffect(() => {
    let cancelIdle = () => {};
    const timer = window.setTimeout(() => {
      cancelIdle = scheduleIdleTask(() => effectRef.current());
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
      cancelIdle();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export function useAppPersistence({
  workspaceRootPath,
  isWorkspaceLoading,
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
  // Keep latest refs so `beforeunload` flushes pending debounced state safely without data loss.
  const latestSettingsRef = useRef(settings);
  const latestTabsRef = useRef(tabs);
  const latestActiveFileIdRef = useRef(activeFileId);
  const latestScansRef = useRef(scans);
  const latestCmdHistoryRef = useRef(cmdHistory);
  const latestAiMessagesRef = useRef(aiMessages);
  const lastSyncedNodeRef = useRef<Map<string, WorkspaceNode>>(new Map());
  const cachedPathMapRef = useRef<{ len: number; firstId: string; lastId: string; map: Map<string, string> } | null>(null);
  latestSettingsRef.current = settings;
  latestTabsRef.current = tabs;
  latestActiveFileIdRef.current = activeFileId;
  latestScansRef.current = scans;
  latestCmdHistoryRef.current = cmdHistory;
  latestAiMessagesRef.current = aiMessages;

  const prevIndexedRootRef = useRef<string | null>(workspaceRootPath);

  // Re-index fuzzy search promptly on workspace switch so Ctrl+P never shows the old project.
  useEffect(() => {
    if (isWorkspaceLoading) return;
    if (prevIndexedRootRef.current === workspaceRootPath) return;
    prevIndexedRootRef.current = workspaceRootPath;
    lastSyncedNodeRef.current.clear();
    cachedPathMapRef.current = null;
    const cancel = scheduleIdleTask(() => {
      const currentNodes = latestNodesRef.current;
      const pathMap = buildNodePathMap(currentNodes);
      const allFiles = [];
      for (let i = 0; i < currentNodes.length; i++) {
        const n = currentNodes[i];
        if (n.kind !== 'file') continue;
        lastSyncedNodeRef.current.set(n.id, n);
        allFiles.push({
          id: n.id,
          path: pathMap.get(n.id) ?? n.name,
          name: n.name,
          content: n.content ?? '',
        });
      }
      syncWorkspaceIndex(allFiles);
    });
    return cancel;
  }, [workspaceRootPath, isWorkspaceLoading, latestNodesRef]);

  // Persist only changed init.lua + keep the search indexer strictly scoped to the active project.
  // Never structured-clone the entire project tree into IndexedDB on the main thread.
  useDebouncedIdleEffect(
    () => {
      saveWorkspace(nodes);
      if (isWorkspaceLoading) return;

      const prevNodeMap = lastSyncedNodeRef.current;
      let hasChanges = false;
      const currentFileNodes: WorkspaceNode[] = [];
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n.kind !== 'file') continue;
        currentFileNodes.push(n);
        if (prevNodeMap.get(n.id) !== n) {
          prevNodeMap.set(n.id, n);
          hasChanges = true;
        }
      }
      if (currentFileNodes.length < prevNodeMap.size) {
        const seenIds = new Set(currentFileNodes.map((n) => n.id));
        for (const id of Array.from(prevNodeMap.keys())) {
          if (!seenIds.has(id)) {
            prevNodeMap.delete(id);
            hasChanges = true;
          }
        }
      }

      if (hasChanges) {
        const firstId = nodes[0]?.id ?? '';
        const lastId = nodes[nodes.length - 1]?.id ?? '';
        let pathMap = cachedPathMapRef.current;
        if (!pathMap || pathMap.len !== nodes.length || pathMap.firstId !== firstId || pathMap.lastId !== lastId) {
          pathMap = { len: nodes.length, firstId, lastId, map: buildNodePathMap(nodes) };
          cachedPathMapRef.current = pathMap;
        }
        syncWorkspaceIndex(
          currentFileNodes.map((n) => ({
            id: n.id,
            path: pathMap!.map.get(n.id) ?? n.name,
            name: n.name,
            content: n.content ?? '',
          }))
        );
      }
    },
    [workspaceRootPath, isWorkspaceLoading, nodes],
    2200
  );

  // Flush critical state once when the window closes or reloads.
  useEffect(() => {
    const flushOnUnload = () => {
      saveWorkspace(latestNodesRef.current);
      saveSettings(latestSettingsRef.current);
      saveTabs(latestTabsRef.current);
      saveActiveFileId(latestActiveFileIdRef.current);
      saveScans(latestScansRef.current);
      saveCmdHistory(latestCmdHistoryRef.current);
      saveAiMessages(latestAiMessagesRef.current);
    };
    window.addEventListener('beforeunload', flushOnUnload);
    return () => window.removeEventListener('beforeunload', flushOnUnload);
  }, [latestNodesRef]);

  useDebouncedIdleEffect(
    () => {
      saveSettings(settings);
      setAppDataIndex(syncAppDataIndex(settings));
    },
    [settings, setAppDataIndex],
    320
  );

  useDebouncedIdleEffect(() => saveTabs(tabs), [tabs], 280);
  useDebouncedIdleEffect(() => saveActiveFileId(activeFileId), [activeFileId], 240);

  useEffect(() => {
    if (activeFileId) cursorByFileRef.current[activeFileId] = cursor;
  }, [activeFileId, cursor, cursorByFileRef]);

  useEffect(() => {
    if (splitFileId) cursorByFileRef.current[splitFileId] = splitCursor;
  }, [splitFileId, splitCursor, cursorByFileRef]);

  useDebouncedIdleEffect(() => saveActivity(activity), [activity], 1500);
  useDebouncedIdleEffect(() => saveScans(scans), [scans], 500);
  useDebouncedIdleEffect(() => saveCmdHistory(cmdHistory), [cmdHistory], 500);

  // AI messages mutate rapidly while streaming: debounce heavily so streaming stays silky smooth.
  useDebouncedIdleEffect(() => saveAiMessages(aiMessages), [aiMessages], 900);

  useDebouncedIdleEffect(
    () => {
      saveFileHistory(fileHistory);
    },
    [fileHistory],
    800
  );

  // Flush batched keystrokes every 15s (off the active typing burst so AppContainer doesn't re-render every 3s)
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
    }, 15000);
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
