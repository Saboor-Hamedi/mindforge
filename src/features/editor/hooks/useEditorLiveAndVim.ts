/**
 * @file src/features/editor/hooks/useEditorLiveAndVim.ts
 * @description Coordinates editor-level plugin actions (Live Server preview lifecycle),
 * one-click AI Mentor snippet insertion (`mindforge:insert-snippet`), and the persistent
 * cross-file Vim jump list (`Ctrl+O` / `Ctrl+I`) so `CodeEditor.tsx` stays concise and
 * strictly under the 700-line project standard.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { FileWithPath } from '../../../types';
import { VimState } from '../../../utils/vimEngine';
import {
  DynamicMenuAction,
  isLiveServerInstalled,
  LIVE_SERVER_PLUGIN_ID,
  resolveDynamicEditorActions,
} from '../../menus/dynamicMenuRegistry';
import {
  loadPersistedVimData,
  pushVimJump,
  savePersistedVimData,
  stepVimJump,
} from '../../../utils/vimPersistence';

interface UseEditorLiveAndVimArgs {
  file: FileWithPath;
  activePlugins: Set<string>;
  isHtmlFile: boolean;
  isPythonFile: boolean;
  isSqlFile: boolean;
  cursor: number;
  vim: VimState;
  containerRef: React.MutableRefObject<HTMLDivElement | null>;
  viewRef: React.MutableRefObject<EditorView | null>;
  onChangeContent: (nextContent: string, nextCursor?: number) => void;
  onOpenFileById?: (fileId: string) => void;
  onStatusToast: (msg: string) => void;
}

export function useEditorLiveAndVim({
  file,
  activePlugins,
  isHtmlFile,
  isPythonFile,
  isSqlFile,
  cursor,
  vim,
  containerRef,
  viewRef,
  onChangeContent,
  onOpenFileById,
  onStatusToast,
}: UseEditorLiveAndVimArgs) {
  const [livePreviewOpen, setLivePreviewOpen] = useState(false);
  const liveServerInstalled = isLiveServerInstalled(activePlugins);
  const vimPersistRef = useRef(loadPersistedVimData());

  // Automatically close Live Preview when switching away from HTML or disabling the extension
  useEffect(() => {
    if (livePreviewOpen && (!isHtmlFile || !liveServerInstalled)) {
      setLivePreviewOpen(false);
    }
  }, [isHtmlFile, liveServerInstalled, livePreviewOpen]);

  // Listen for dynamic Live Server toggle events from Studio menu, Explorer, Command Palette, or Status Bar
  useEffect(() => {
    if (!isHtmlFile) return;
    const onToggleLive = () => {
      if (!isLiveServerInstalled(activePlugins)) {
        window.dispatchEvent(
          new CustomEvent('mindforge:install-plugin', {
            detail: { pluginId: LIVE_SERVER_PLUGIN_ID },
          })
        );
        return;
      }
      setLivePreviewOpen((prev) => !prev);
    };
    window.addEventListener('mindforge:toggle-live-preview', onToggleLive);
    return () => window.removeEventListener('mindforge:toggle-live-preview', onToggleLive);
  }, [activePlugins, isHtmlFile]);

  // Insert snippets sent from the Mentor panel's one-click "Insert" button at the active caret
  useEffect(() => {
    const onInsertSnippet = (evt: Event) => {
      const code = (evt as CustomEvent<{ code?: string }>).detail?.code;
      if (!code || typeof code !== 'string') return;
      const view = viewRef.current;
      const hasMultipleEditors = document.querySelectorAll('.cm-editor').length > 1;
      if (hasMultipleEditors && containerRef.current && !containerRef.current.contains(document.activeElement)) {
        return;
      }
      if (view) {
        const { from, to } = view.state.selection.main;
        view.dispatch({
          changes: { from, to, insert: code },
          selection: EditorSelection.cursor(from + code.length),
          scrollIntoView: true,
        });
        view.focus();
      } else {
        const before = file.content.slice(0, cursor);
        const after = file.content.slice(cursor);
        onChangeContent(before + code + after, cursor + code.length);
      }
      onStatusToast('Inserted snippet at cursor');
    };
    window.addEventListener('mindforge:insert-snippet', onInsertSnippet);
    return () => window.removeEventListener('mindforge:insert-snippet', onInsertSnippet);
  }, [containerRef, viewRef, file.content, cursor, onChangeContent, onStatusToast]);

  // Record persistent cross-file Vim jump history entries on meaningful caret moves
  useEffect(() => {
    const next = pushVimJump(vimPersistRef.current, {
      fileId: file.id,
      path: file.path,
      offset: cursor,
    });
    if (next !== vimPersistRef.current) {
      vimPersistRef.current = next;
      savePersistedVimData(next);
    }
  }, [file.id, file.path, cursor]);

  // Handle Normal-mode Ctrl+O (jump back) and Ctrl+I (jump forward)
  useEffect(() => {
    const onJumpKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const k = e.key.toLowerCase();
      if (k !== 'o' && k !== 'i') return;
      if (vim.subMode !== 'normal') return;
      if (containerRef.current && !containerRef.current.contains(document.activeElement)) return;
      const { next, target } = stepVimJump(vimPersistRef.current, k === 'o' ? 'back' : 'forward');
      if (!target) return;
      e.preventDefault();
      vimPersistRef.current = next;
      savePersistedVimData(next);
      if (target.fileId !== file.id && onOpenFileById) {
        onOpenFileById(target.fileId);
      } else if (viewRef.current) {
        const pos = Math.min(Math.max(0, target.offset), viewRef.current.state.doc.length);
        viewRef.current.dispatch({
          selection: EditorSelection.cursor(pos),
          scrollIntoView: true,
        });
      }
    };
    window.addEventListener('keydown', onJumpKey);
    return () => window.removeEventListener('keydown', onJumpKey);
  }, [vim.subMode, file.id, containerRef, viewRef, onOpenFileById]);

  const dynamicActions = useMemo(
    () =>
      resolveDynamicEditorActions({
        activePlugins,
        language: file.language,
        fileName: file.name,
        isHtmlFile,
        isPythonFile,
        isSqlFile,
        livePreviewOpen,
      }),
    [activePlugins, file.language, file.name, isHtmlFile, isPythonFile, isSqlFile, livePreviewOpen]
  );

  const handleDynamicAction = useCallback(
    (action: DynamicMenuAction) => {
      if (action.kind === 'run-live') {
        setLivePreviewOpen((prev) => {
          const next = !prev;
          onStatusToast(next ? 'Live Server started — auto-reloading' : 'Live Server stopped');
          return next;
        });
      } else if (action.kind === 'install-plugin') {
        window.dispatchEvent(
          new CustomEvent('mindforge:install-plugin', { detail: { pluginId: action.pluginId } })
        );
      } else if (action.kind === 'open-marketplace') {
        window.dispatchEvent(new CustomEvent('mindforge:open-marketplace'));
      }
    },
    [onStatusToast]
  );

  return {
    livePreviewOpen,
    setLivePreviewOpen,
    liveServerInstalled,
    dynamicActions,
    handleDynamicAction,
  };
}
