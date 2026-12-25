import { useCallback, useState } from 'react';
import { AppMode, DatabaseConnection, FileWithPath } from '../types';
import { PythonDebugTrace, tracePythonSnippet } from '../utils/pythonEngine';

export interface PythonDebugSession {
  fileId: string;
  trace: PythonDebugTrace;
  stepIndex: number;
}

interface UsePythonDebuggerOptions {
  activeFile: FileWithPath | null;
  activeFileId: string | null;
  splitFileId: string | null;
  files: FileWithPath[];
  activeDatabase: DatabaseConnection | null;
  setRightPaneOpen: (open: boolean) => void;
  setAppMode: (mode: AppMode) => void;
  setCursor: (pos: number) => void;
  setSplitCursor: (pos: number) => void;
  setEditorFocusSignal: (updater: (s: number) => number) => void;
  setSplitFocusSignal: (updater: (s: number) => number) => void;
  openFileById: (fileId: string) => void;
  showToast: (msg: string) => void;
}

export function usePythonDebugger({
  activeFile,
  activeFileId,
  splitFileId,
  files,
  activeDatabase,
  setRightPaneOpen,
  setAppMode,
  setCursor,
  setSplitCursor,
  setEditorFocusSignal,
  setSplitFocusSignal,
  openFileById,
  showToast,
}: UsePythonDebuggerOptions) {
  const [breakpointsByFile, setBreakpointsByFile] = useState<Record<string, number[]>>({});
  const [debugSession, setDebugSession] = useState<PythonDebugSession | null>(null);

  const toggleBreakpoint = useCallback((fileId: string, line1Based: number) => {
    setBreakpointsByFile((prev) => {
      const cur = prev[fileId] ?? [];
      const exists = cur.includes(line1Based);
      const next = exists
        ? cur.filter((l) => l !== line1Based)
        : [...cur, line1Based].sort((a, b) => a - b);
      return { ...prev, [fileId]: next };
    });
  }, []);

  const clearBreakpointsForFile = useCallback((fileId: string) => {
    setBreakpointsByFile((prev) => ({ ...prev, [fileId]: [] }));
  }, []);

  const startPythonDebug = useCallback(
    (targetFile?: FileWithPath | null) => {
      const fileToDebug = targetFile ?? activeFile;
      if (!fileToDebug || fileToDebug.language !== 'python') {
        showToast('Open a Python (.py) file to start debugging');
        return;
      }
      const trace = tracePythonSnippet(fileToDebug.content, fileToDebug.path, files, activeDatabase);
      const bps = new Set(breakpointsByFile[fileToDebug.id] ?? []);
      let initialStep = 0;
      if (bps.size > 0 && trace.steps.length > 0) {
        const hitIdx = trace.steps.findIndex((s) => bps.has(s.line));
        if (hitIdx !== -1) initialStep = hitIdx;
      }
      setRightPaneOpen(false);
      setDebugSession({ fileId: fileToDebug.id, trace, stepIndex: initialStep });
      if (!trace.ok && trace.error) {
        showToast(`Debugger hit ${trace.error.kind} on line ${trace.error.line}`);
      } else if (trace.steps.length === 0) {
        showToast('No executable statements traced');
      } else {
        const pausedLine = trace.steps[initialStep]?.line ?? 1;
        showToast(`Debugger paused at line ${pausedLine} (${trace.steps.length} steps)`);
      }
    },
    [activeFile, files, activeDatabase, breakpointsByFile, setRightPaneOpen, showToast]
  );

  const debugContinue = useCallback(() => {
    setDebugSession((prev) => {
      if (!prev || prev.trace.steps.length === 0) return prev;
      const bps = new Set(breakpointsByFile[prev.fileId] ?? []);
      for (let i = prev.stepIndex + 1; i < prev.trace.steps.length; i++) {
        if (bps.has(prev.trace.steps[i].line)) {
          return { ...prev, stepIndex: i };
        }
      }
      return { ...prev, stepIndex: prev.trace.steps.length - 1 };
    });
  }, [breakpointsByFile]);

  const debugStepInto = useCallback(() => {
    setDebugSession((prev) => {
      if (!prev || prev.trace.steps.length === 0) return prev;
      return { ...prev, stepIndex: Math.min(prev.stepIndex + 1, prev.trace.steps.length - 1) };
    });
  }, []);

  const debugStepOver = useCallback(() => {
    setDebugSession((prev) => {
      if (!prev || prev.trace.steps.length === 0) return prev;
      const curDepth = prev.trace.steps[prev.stepIndex]?.depth ?? 0;
      for (let i = prev.stepIndex + 1; i < prev.trace.steps.length; i++) {
        if (prev.trace.steps[i].depth <= curDepth) {
          return { ...prev, stepIndex: i };
        }
      }
      return { ...prev, stepIndex: prev.trace.steps.length - 1 };
    });
  }, []);

  const debugStepOut = useCallback(() => {
    setDebugSession((prev) => {
      if (!prev || prev.trace.steps.length === 0) return prev;
      const curDepth = prev.trace.steps[prev.stepIndex]?.depth ?? 0;
      if (curDepth <= 0) return { ...prev, stepIndex: prev.trace.steps.length - 1 };
      for (let i = prev.stepIndex + 1; i < prev.trace.steps.length; i++) {
        if (prev.trace.steps[i].depth < curDepth) {
          return { ...prev, stepIndex: i };
        }
      }
      return { ...prev, stepIndex: prev.trace.steps.length - 1 };
    });
  }, []);

  const debugStepBack = useCallback(() => {
    setDebugSession((prev) => {
      if (!prev) return prev;
      return { ...prev, stepIndex: Math.max(0, prev.stepIndex - 1) };
    });
  }, []);

  const debugJumpToLine = useCallback(
    (line1Based: number) => {
      const targetId = debugSession?.fileId ?? activeFileId;
      const targetFile = files.find((f) => f.id === targetId);
      if (!targetFile) return;
      const fileLines = targetFile.content.split('\n');
      const clamped = Math.max(1, Math.min(line1Based, fileLines.length));
      let offset = 0;
      for (let i = 0; i < clamped - 1; i++) offset += fileLines[i].length + 1;
      setAppMode('normal');
      if (targetFile.id === activeFileId) {
        setCursor(offset);
        setEditorFocusSignal((s) => s + 1);
      } else if (targetFile.id === splitFileId) {
        setSplitCursor(offset);
        setSplitFocusSignal((s) => s + 1);
      } else {
        openFileById(targetFile.id);
        setCursor(offset);
      }
    },
    [
      debugSession?.fileId,
      activeFileId,
      splitFileId,
      files,
      setAppMode,
      setCursor,
      setSplitCursor,
      setEditorFocusSignal,
      setSplitFocusSignal,
      openFileById,
    ]
  );

  return {
    breakpointsByFile,
    debugSession,
    setDebugSession,
    toggleBreakpoint,
    clearBreakpointsForFile,
    startPythonDebug,
    debugContinue,
    debugStepInto,
    debugStepOver,
    debugStepOut,
    debugStepBack,
    debugJumpToLine,
  };
}
