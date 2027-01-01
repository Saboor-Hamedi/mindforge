/**
 * @file src/appContainer/useEditorBufferActions.ts
 * @description Encapsulates buffer content mutations (with automatic data-loss undo snapshots),
 * markdown task toggles, line jumps, file import/export, WebScan requests, exclusion toggling,
 * SQL dialect cycling, and one-click Mentor prompt triggers.
 * @calledBy src/appContainer/AppContainer.tsx
 */
import { useCallback } from 'react';
import type {
  AppMode,
  AppSettings,
  FileWithPath,
  OpenTab,
  RightPaneTab,
  ScanResult,
  SqlDialect,
  WorkspaceNode,
} from '../types';
import { createInitialVimState, type VimState } from '../utils/vimEngine';
import { appendFileSnapshot, type FileSnapshot } from '../utils/fileHistory';
import { inferLanguageFromName } from '../utils/workspace';
import {
  downloadTextFile,
  downloadWorkspaceBackup,
  postWebScan,
  readImportedFilePayloads,
} from './appIoHelpers';

export interface UseEditorBufferActionsArgs {
  nodes: WorkspaceNode[];
  files: FileWithPath[];
  activeFile: FileWithPath | null;
  activeFileId: string | null;
  scans: ScanResult[];
  settings: AppSettings;
  latestNodesRef: React.MutableRefObject<WorkspaceNode[]>;
  cursorRef: React.MutableRefObject<number>;
  vimByFileRef: React.MutableRefObject<Record<string, VimState>>;
  setNodes: React.Dispatch<React.SetStateAction<WorkspaceNode[]>>;
  setTabs: React.Dispatch<React.SetStateAction<OpenTab[]>>;
  setActiveFileId: React.Dispatch<React.SetStateAction<string | null>>;
  setSplitFileId: React.Dispatch<React.SetStateAction<string | null>>;
  setRightPaneTab: React.Dispatch<React.SetStateAction<RightPaneTab>>;
  setRightPaneOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setExternalMentorPrompt: React.Dispatch<React.SetStateAction<{ id: number; prompt: string } | null>>;
  setCursor: React.Dispatch<React.SetStateAction<number>>;
  setSplitCursor: React.Dispatch<React.SetStateAction<number>>;
  setFileHistory: React.Dispatch<React.SetStateAction<Record<string, FileSnapshot[]>>>;
  setAppMode: (mode: AppMode) => void;
  setScanning: React.Dispatch<React.SetStateAction<boolean>>;
  setScanError: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveScan: React.Dispatch<React.SetStateAction<ScanResult | null>>;
  setScans: React.Dispatch<React.SetStateAction<ScanResult[]>>;
  openFileById: (id: string, jumpOffset?: number) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  showToast: (msg: string) => void;
}

/**
 * Provides safe editor buffer updates, import/export, scanning, and quick utility actions.
 */
export function useEditorBufferActions({
  nodes,
  files,
  activeFile,
  activeFileId,
  scans,
  settings,
  latestNodesRef,
  cursorRef,
  vimByFileRef,
  setNodes,
  setTabs,
  setActiveFileId,
  setSplitFileId,
  setRightPaneTab,
  setRightPaneOpen,
  setExternalMentorPrompt,
  setCursor,
  setSplitCursor,
  setFileHistory,
  setAppMode,
  setScanning,
  setScanError,
  setActiveScan,
  setScans,
  openFileById,
  updateSettings,
  showToast,
}: UseEditorBufferActionsArgs) {
  /**
   * Writes content to a buffer while saving an undo + Code History snapshot if a non-empty
   * file is ever cleared to empty so accidental wipes can always be undone.
   */
  const handleChangeFileContent = useCallback(
    (
      targetFileId: string,
      nextContent: string,
      nextCursor?: number,
      pane: 'primary' | 'split' = 'primary'
    ) => {
      const targetNode = latestNodesRef.current.find((n) => n.id === targetFileId && n.kind === 'file');
      const prevContent = targetNode?.content ?? '';
      if (prevContent.trim().length > 0 && nextContent === '') {
        const savedVim = vimByFileRef.current[targetFileId] ?? createInitialVimState();
        const prevSnap = { text: prevContent, cursor: Math.min(cursorRef.current, prevContent.length) };
        const lastUndo = savedVim.undoStack[savedVim.undoStack.length - 1];
        if (!lastUndo || lastUndo.text !== prevContent) {
          vimByFileRef.current[targetFileId] = {
            ...savedVim,
            undoStack: [...savedVim.undoStack.slice(-79), prevSnap],
          };
        }
        setFileHistory((prevHist) => appendFileSnapshot(prevHist, targetFileId, prevContent, 'Before clear'));
      }
      const nowIso = new Date().toISOString();
      // Keep the React buffer in lockstep with CodeMirror's synchronous edit.
      // Shallow slice + index patch avoids scanning/mapping a new object array on every keypress.
      setNodes((prev) => {
        const idx = prev.findIndex((n) => n.id === targetFileId);
        if (idx === -1) return prev;
        const cur = prev[idx];
        if (cur.content === nextContent) return prev;
        const next = prev.slice();
        next[idx] = { ...cur, content: nextContent, updatedAt: nowIso };
        return next;
      });
      if (nextCursor !== undefined) {
        if (pane === 'split') setSplitCursor(nextCursor);
        else setCursor(nextCursor);
      }
    },
    [latestNodesRef, cursorRef, vimByFileRef, setFileHistory, setNodes, setCursor, setSplitCursor]
  );

  const handleChangeContent = useCallback(
    (nextContent: string, nextCursor?: number) => {
      if (!activeFileId) return;
      handleChangeFileContent(activeFileId, nextContent, nextCursor, 'primary');
    },
    [activeFileId, handleChangeFileContent]
  );

  const toggleCheckboxAtLine = useCallback(
    (lineIndex: number) => {
      if (!activeFile) return;
      const lines = activeFile.content.split('\n');
      const line = lines[lineIndex];
      if (line === undefined) return;
      if (/^(\s*[-*+]\s+)\[ \]/.test(line)) {
        lines[lineIndex] = line.replace(/^(\s*[-*+]\s+)\[ \]/, '$1[x]');
      } else if (/^(\s*[-*+]\s+)\[[xX]\]/.test(line)) {
        lines[lineIndex] = line.replace(/^(\s*[-*+]\s+)\[[xX]\]/, '$1[ ]');
      } else {
        return;
      }
      handleChangeContent(lines.join('\n'));
    },
    [activeFile, handleChangeContent]
  );

  const handleJumpToFileLine = useCallback(
    (targetPathOrName: string, line1Based: number) => {
      const norm = targetPathOrName.replace(/^\.?\//, '').toLowerCase();
      const found =
        files.find((f) => f.path.toLowerCase() === norm) ??
        files.find((f) => f.path.toLowerCase().endsWith(`/${norm}`)) ??
        files.find((f) => f.name.toLowerCase() === norm);
      if (!found) {
        showToast(`File not found: ${targetPathOrName}`);
        return;
      }
      const linesArr = found.content.split('\n');
      const clampedLine = Math.max(0, Math.min(line1Based - 1, linesArr.length - 1));
      let offset = 0;
      for (let i = 0; i < clampedLine; i++) offset += linesArr[i].length + 1;
      openFileById(found.id, offset);
      showToast(`Jumped to ${found.path}:${clampedLine + 1}`);
    },
    [files, openFileById, showToast]
  );

  const runWebScan = useCallback(
    async (url: string, opts: { full: boolean; probeForms: boolean; note: string }) => {
      setAppMode('scan_report');
      setScanning(true);
      setScanError(null);
      try {
        const data = await postWebScan(url, opts);
        setActiveScan(data);
        setScans((prev) => [data, ...prev.slice(0, 49)]);
        showToast(`Scan complete: ${data.findings.length} finding(s)`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Scan failed';
        setScanError(msg);
        showToast(msg);
      } finally {
        setScanning(false);
      }
    },
    [setAppMode, setScanning, setScanError, setActiveScan, setScans, showToast]
  );

  const exportActiveFile = useCallback(() => {
    if (!activeFile) return;
    downloadTextFile(activeFile.name, activeFile.content);
    showToast(`Exported ${activeFile.name}`);
  }, [activeFile, showToast]);

  const exportVaultJson = useCallback(() => {
    downloadWorkspaceBackup(nodes, scans, settings);
    showToast('Downloaded IDE workspace backup');
  }, [nodes, scans, settings, showToast]);

  const importFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const payloads = await readImportedFilePayloads(fileList);
      if (payloads.length === 0) return;
      const now = new Date().toISOString();

      let firstOpened: { id: string; name: string } | null = null;
      let addedCount = 0;
      let updatedCount = 0;

      setNodes((prev) => {
        const working = [...prev];
        for (const p of payloads) {
          const existingIdx = working.findIndex(
            (n) => n.parentId === null && n.kind === 'file' && n.name.toLowerCase() === p.name.toLowerCase()
          );
          if (existingIdx !== -1) {
            const existing = working[existingIdx];
            working[existingIdx] = { ...existing, content: p.content, updatedAt: now };
            if (!firstOpened) firstOpened = { id: existing.id, name: existing.name };
            updatedCount++;
          } else {
            const id = `file_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            working.push({
              id,
              name: p.name,
              kind: 'file',
              parentId: null,
              language: inferLanguageFromName(p.name),
              content: p.content,
              createdAt: now,
              updatedAt: now,
            });
            if (!firstOpened) firstOpened = { id, name: p.name };
            addedCount++;
          }
        }
        return working;
      });

      if (firstOpened) {
        const target = firstOpened as { id: string; name: string };
        setTabs((prev) =>
          prev.some((t) => t.fileId === target.id)
            ? prev
            : [...prev, { fileId: target.id, title: target.name, path: target.name, isDirty: false }]
        );
        setActiveFileId(target.id);
        setAppMode('normal');
      }
      const parts: string[] = [];
      if (addedCount > 0) parts.push(`Imported ${addedCount}`);
      if (updatedCount > 0) parts.push(`Updated ${updatedCount} existing`);
      showToast(parts.join(' · ') || 'Files imported');
    },
    [setNodes, setTabs, setActiveFileId, setAppMode, showToast]
  );

  /** Opens the AI Mentor sidebar and delivers a pre-filled guided prompt. */
  const triggerMentorPrompt = useCallback(
    (promptText: string) => {
      setSplitFileId(null);
      setRightPaneTab('ai');
      setRightPaneOpen(true);
      setExternalMentorPrompt({ id: Date.now() + Math.random(), prompt: promptText });
    },
    [setSplitFileId, setRightPaneTab, setRightPaneOpen, setExternalMentorPrompt]
  );

  const cycleSqlDialect = useCallback(() => {
    const order: SqlDialect[] = ['postgresql', 'mariadb', 'mysql', 'sqlite'];
    const idx = order.indexOf(settings.sqlDialect ?? 'postgresql');
    const next = order[(idx + 1) % order.length];
    updateSettings({ sqlDialect: next });
    showToast(`SQL Dialect: ${next.toUpperCase()}`);
  }, [settings.sqlDialect, updateSettings, showToast]);

  const handleToggleExcludePath = useCallback(
    (relPath: string, isCurrentlyExcluded: boolean) => {
      const norm = relPath.trim().replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/^\/+/, '').replace(/\/+$/, '');
      if (!norm) return;
      const current = settings.excludePatterns ?? [];
      if (isCurrentlyExcluded) {
        const next = current.filter(
          (p) =>
            p.trim().replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/^\/+/, '').replace(/\/+$/, '').toLowerCase() !==
            norm.toLowerCase()
        );
        if (next.length === current.length) {
          showToast(`"${norm}" is hidden by a broader exclusion pattern — manage in Settings → Exclusions`);
          return;
        }
        updateSettings({ excludePatterns: next });
        showToast(`Visible again in Search, Graph & AI: ${norm}`);
      } else {
        const next = current.some(
          (p) =>
            p.trim().replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/^\/+/, '').replace(/\/+$/, '').toLowerCase() ===
            norm.toLowerCase()
        )
          ? current
          : [...current, norm];
        updateSettings({ excludePatterns: next });
        showToast(`Hidden from Search, Graph & AI: ${norm}`);
      }
    },
    [settings.excludePatterns, updateSettings, showToast]
  );

  return {
    handleChangeFileContent,
    handleChangeContent,
    toggleCheckboxAtLine,
    handleJumpToFileLine,
    runWebScan,
    exportActiveFile,
    exportVaultJson,
    importFiles,
    triggerMentorPrompt,
    cycleSqlDialect,
    handleToggleExcludePath,
  };
}
