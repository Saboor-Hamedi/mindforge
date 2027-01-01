/**
 * useAgentSuggestionPatch.ts
 * -----------------------------------------------------------------------------
 * Manages apply / preview / undo checkpoints and diagnostic delta verification
 * for Agent code suggestions inside `RightInspector`, plus the streaming
 * Markdown fence-aware splitter (`splitStreamingMarkdown`).
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import { FileWithPath, SqlDialect } from '../../types';
import type { SuggestEditPayload, SuggestionCardHandlers } from './AgentSuggestionCard';
import {
  applySuggestionToContent,
  findSuggestionTargetFile,
  line1ToCharOffset,
} from './applySuggestion';
import {
  getCheckpointsSnapshot,
  getSuggestionCheckpoint,
  recordSuggestionCheckpoint,
  removeSuggestionCheckpoint,
  type SuggestionDiagnosticDelta,
} from './suggestionCheckpointStore';
import { verifySuggestionPatch } from './verifySuggestionPatch';
import { extractInlineToolCalls } from './inlineToolCalls';

export interface SuggestionDiffPreviewState {
  key: string;
  suggestion: SuggestEditPayload;
  fileId: string;
  filePath: string;
  currentContent: string;
  proposedContent: string;
  startLine?: number;
}

/**
 * Splits streaming text at the last blank-line break outside code fences so
 * settled Markdown blocks stay memoized while only the active tail re-parses.
 */
export function splitStreamingMarkdown(text: string): { settled: string; live: string } {
  const cleaned = text.includes('<') ? extractInlineToolCalls(text).visibleText : text;
  const len = cleaned.length;
  if (len === 0) return { settled: '', live: '' };
  let inFence = false;
  let lastSafeBreak = -1;
  let i = 0;
  while (i < len) {
    const lineEnd = cleaned.indexOf('\n', i);
    const end = lineEnd === -1 ? len : lineEnd;
    const line = cleaned.slice(i, end);
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
    } else if (!inFence && line.trim() === '' && i > 0) {
      lastSafeBreak = end + (lineEnd === -1 ? 0 : 1);
    }
    if (lineEnd === -1) break;
    i = lineEnd + 1;
  }
  if (lastSafeBreak <= 0 || lastSafeBreak >= len) {
    return { settled: '', live: cleaned };
  }
  return { settled: cleaned.slice(0, lastSafeBreak), live: cleaned.slice(lastSafeBreak) };
}

interface UseAgentSuggestionPatchParams {
  accessibleFiles: FileWithPath[];
  activeFileAccessible: FileWithPath | null;
  sqlDialect: SqlDialect;
  onApplyFileContent?: (fileId: string, nextContent: string) => void;
  onOpenFileById: (id: string, jumpOffset?: number) => void;
}

export function useAgentSuggestionPatch({
  accessibleFiles,
  activeFileAccessible,
  sqlDialect,
  onApplyFileContent,
  onOpenFileById,
}: UseAgentSuggestionPatchParams) {
  const [appliedSuggestionKeys, setAppliedSuggestionKeys] = useState<Set<string>>(
    () => new Set(getCheckpointsSnapshot().keys())
  );
  const [diagnosticDeltas, setDiagnosticDeltas] = useState<Map<string, SuggestionDiagnosticDelta>>(() => {
    const map = new Map<string, SuggestionDiagnosticDelta>();
    for (const [k, cp] of getCheckpointsSnapshot()) {
      if (cp.diagDelta) map.set(k, cp.diagDelta);
    }
    return map;
  });
  const [diffPreview, setDiffPreview] = useState<SuggestionDiffPreviewState | null>(null);

  const accessibleFilesRef = useRef(accessibleFiles);
  accessibleFilesRef.current = accessibleFiles;
  const activeFileAccessibleRef = useRef(activeFileAccessible);
  activeFileAccessibleRef.current = activeFileAccessible;
  const onApplyFileContentRef = useRef(onApplyFileContent);
  onApplyFileContentRef.current = onApplyFileContent;
  const onOpenFileByIdRef = useRef(onOpenFileById);
  onOpenFileByIdRef.current = onOpenFileById;
  const sqlDialectRef = useRef(sqlDialect);
  sqlDialectRef.current = sqlDialect;

  const applySuggestionDirect = useCallback((suggestion: SuggestEditPayload, key: string) => {
    const applyFn = onApplyFileContentRef.current;
    if (!applyFn) return { ok: false, reason: 'Direct editing is unavailable in this view.' };
    const target = findSuggestionTargetFile(
      accessibleFilesRef.current,
      suggestion.file,
      activeFileAccessibleRef.current
    );
    if (!target) {
      return {
        ok: false,
        reason: suggestion.file
          ? `Could not find "${suggestion.file}" in the current workspace.`
          : 'Open a target file first to apply this patch.',
      };
    }
    const res = applySuggestionToContent(target.content, suggestion);
    if (!res.applied) return { ok: false, reason: res.reason };

    const diagDelta = verifySuggestionPatch({
      file: target,
      prevContent: target.content,
      nextContent: res.nextContent,
      allFiles: accessibleFilesRef.current,
      sqlDialect: sqlDialectRef.current,
    });

    recordSuggestionCheckpoint({
      key,
      fileId: target.id,
      filePath: target.path,
      title: suggestion.title || 'Suggested change',
      prevContent: target.content,
      nextContent: res.nextContent,
      appliedAt: Date.now(),
      diagDelta,
    });

    applyFn(target.id, res.nextContent);
    const jumpOffset =
      res.startLine && res.startLine >= 1
        ? line1ToCharOffset(res.nextContent, res.startLine)
        : undefined;
    onOpenFileByIdRef.current(target.id, jumpOffset);
    setAppliedSuggestionKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    setDiagnosticDeltas((prev) => {
      const next = new Map(prev);
      next.set(key, diagDelta);
      return next;
    });
    return { ok: true, diagDelta };
  }, []);

  const undoSuggestionDirect = useCallback((_suggestion: SuggestEditPayload, key: string) => {
    const applyFn = onApplyFileContentRef.current;
    const cp = getSuggestionCheckpoint(key);
    if (!applyFn || !cp) return false;
    applyFn(cp.fileId, cp.prevContent);
    removeSuggestionCheckpoint(key);
    setAppliedSuggestionKeys((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    setDiagnosticDeltas((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Map(prev);
      next.delete(key);
      return next;
    });
    return true;
  }, []);

  const suggestionHandlers = useMemo<SuggestionCardHandlers>(
    () => ({
      appliedKeys: appliedSuggestionKeys,
      diagnosticDeltas,
      canApply: (suggestion: SuggestEditPayload) =>
        Boolean(
          onApplyFileContentRef.current &&
            findSuggestionTargetFile(
              accessibleFilesRef.current,
              suggestion.file,
              activeFileAccessibleRef.current
            )
        ),
      onPreview: (suggestion: SuggestEditPayload, key: string) => {
        const target = findSuggestionTargetFile(
          accessibleFilesRef.current,
          suggestion.file,
          activeFileAccessibleRef.current
        );
        if (!target) return;
        const existingCp = getSuggestionCheckpoint(key);
        if (existingCp) {
          setDiffPreview({
            key,
            suggestion,
            fileId: target.id,
            filePath: target.path,
            currentContent: existingCp.prevContent,
            proposedContent: existingCp.nextContent,
            startLine: suggestion.startLine,
          });
          return;
        }
        const res = applySuggestionToContent(target.content, suggestion);
        if (res.applied) {
          setDiffPreview({
            key,
            suggestion,
            fileId: target.id,
            filePath: target.path,
            currentContent: target.content,
            proposedContent: res.nextContent,
            startLine: res.startLine,
          });
        } else {
          const jumpOffset =
            suggestion.startLine && suggestion.startLine >= 1
              ? line1ToCharOffset(target.content, suggestion.startLine)
              : undefined;
          onOpenFileByIdRef.current(target.id, jumpOffset);
        }
      },
      onApply: applySuggestionDirect,
      onUndo: undoSuggestionDirect,
    }),
    [appliedSuggestionKeys, diagnosticDeltas, applySuggestionDirect, undoSuggestionDirect]
  );

  return {
    appliedSuggestionKeys,
    diffPreview,
    setDiffPreview,
    applySuggestionDirect,
    undoSuggestionDirect,
    suggestionHandlers,
  };
}
