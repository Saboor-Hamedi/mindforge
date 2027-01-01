/**
 * @file src/features/editor/hooks/useEditorLspActions.ts
 * @description Handles LSP Go-to-Definition and Symbol Rename (`F2` / `:rn`) with
 * graceful local workspace/file fallbacks when no external LSP server is running.
 * Extracted from `useEditorIntelligence.ts` to keep both hooks cleanly under 700 lines.
 */
import React, { useCallback, useEffect } from 'react';
import type { EditorView } from '@codemirror/view';
import type { CompletionItem, CompletionKind, FileWithPath } from '../../../types';
import { getIdentifierAtOffset, SymbolLocation } from '../../../utils/symbolNav';
import { fsReadTextFile, fsWriteTextFile } from '../../../utils/tauriBridge';
import { LspCompletionResultItem, requestLspDefinition, requestLspRename } from '../../lsp/lspClient';
import { offsetToLspPosition } from '../cm6/editorHelpers';
import { applyLspTextEdits, computeMinimalChange } from '../cm6/editorDiff';
import type { AutocompleteState, QuickFixMenuState, RenameSymbolState } from './useEditorIntelligence';
import type { LspHoverCardState } from '../components/EditorHoverCard';

interface UseEditorLspActionsArgs {
  file: FileWithPath;
  isLspSupportedLang: boolean;
  workspaceRootPath: string | null;
  viewRef: React.MutableRefObject<EditorView | null>;
  contentRef: React.MutableRefObject<string>;
  filesRef: React.MutableRefObject<FileWithPath[]>;
  onStatusToastRef: React.MutableRefObject<(msg: string) => void>;
  onGoToDefinition?: (symbolName: string) => void;
  onJumpToSymbolLocation?: (loc: SymbolLocation) => void;
  onOpenDiskFile?: (
    absPath: string,
    relPath: string,
    content: string,
    line1Based: number,
    col1Based: number
  ) => void;
  onApplyFileContent?: (fileId: string, nextContent: string) => void;
  getCoordsRelativeToContainer: (pos: number) => { left: number; top: number };
  renameState: RenameSymbolState | null;
  setRenameState: React.Dispatch<React.SetStateAction<RenameSymbolState | null>>;
  setAutocomplete: React.Dispatch<React.SetStateAction<AutocompleteState | null>>;
  setQuickFixMenu: React.Dispatch<React.SetStateAction<QuickFixMenuState | null>>;
  setLspHoverCard: React.Dispatch<React.SetStateAction<LspHoverCardState | null>>;
}

export function useEditorLspActions({
  file,
  isLspSupportedLang,
  workspaceRootPath,
  viewRef,
  contentRef,
  filesRef,
  onStatusToastRef,
  onGoToDefinition,
  onJumpToSymbolLocation,
  onOpenDiskFile,
  onApplyFileContent,
  getCoordsRelativeToContainer,
  renameState,
  setRenameState,
  setAutocomplete,
  setQuickFixMenu,
  setLspHoverCard,
}: UseEditorLspActionsArgs) {
  const handleLspJumpToDefinition = useCallback(
    async (realOffset: number, fallbackSymbol?: string) => {
      if (!isLspSupportedLang) {
        if (fallbackSymbol && onGoToDefinition) onGoToDefinition(fallbackSymbol);
        return;
      }
      const docText = viewRef.current?.state.doc.toString() ?? contentRef.current;
      const pos = offsetToLspPosition(docText, realOffset);
      const res = await requestLspDefinition({
        language: file.language,
        filePath: file.path,
        content: docText,
        line: pos.line,
        character: pos.character,
        workspaceRoot: workspaceRootPath,
      });
      if (res.ok && res.locations.length > 0 && onJumpToSymbolLocation) {
        const loc = res.locations[0];
        let decodedPath = loc.filePath;
        try {
          decodedPath = decodeURIComponent(decodedPath);
        } catch {
          // keep original path
        }
        const normTarget = decodedPath
          .replace(/^file:\/\/\/?/i, '')
          .replace(/^\/([a-zA-Z]:\/)/, '$1')
          .replace(/\\/g, '/')
          .toLowerCase();
        const normRoot = (workspaceRootPath ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
        const relTarget =
          normRoot && normTarget.startsWith(`${normRoot}/`)
            ? normTarget.slice(normRoot.length + 1)
            : normTarget;
        const matchedFile = filesRef.current.find((f) => {
          const fp = f.path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
          return fp === relTarget || fp === normTarget || normTarget.endsWith(`/${fp}`);
        });
        if (matchedFile) {
          const targetLines = matchedFile.content.split('\n');
          const lineIdx = Math.max(0, Math.min(loc.line - 1, targetLines.length - 1));
          let off = 0;
          for (let i = 0; i < lineIdx; i++) off += (targetLines[i]?.length ?? 0) + 1;
          off += Math.max(0, loc.col - 1);
          const sameSpot = matchedFile.id === file.id && Math.abs(off - realOffset) <= 2;
          if (!sameSpot) {
            onJumpToSymbolLocation({
              fileId: matchedFile.id,
              filePath: matchedFile.path,
              fileName: matchedFile.name,
              line: loc.line,
              col: loc.col,
              offset: off,
              preview: (targetLines[lineIdx] ?? '').trim(),
              kind: 'reference',
              isDefinition: true,
            });
            return;
          }
        } else if (onOpenDiskFile) {
          const diskPath = decodedPath
            .replace(/^file:\/\/\/?/i, '')
            .replace(/^\/([a-zA-Z]:\/)/, '$1');
          const diskContent = await fsReadTextFile(diskPath, workspaceRootPath);
          if (diskContent !== null) {
            const relClean =
              normRoot && normTarget.startsWith(`${normRoot}/`)
                ? diskPath.replace(/\\/g, '/').slice(normRoot.length + 1)
                : diskPath.split(/[\\/]/).pop() || relTarget;
            onOpenDiskFile(diskPath, relClean, diskContent, loc.line, loc.col);
            return;
          }
        }
      }
      if (fallbackSymbol && onGoToDefinition) {
        onGoToDefinition(fallbackSymbol);
      }
    },
    [
      isLspSupportedLang,
      file.id,
      file.language,
      file.path,
      workspaceRootPath,
      onJumpToSymbolLocation,
      onOpenDiskFile,
      onGoToDefinition,
      contentRef,
      filesRef,
      viewRef,
    ]
  );

  const openRenameAtCursor = useCallback(() => {
    const view = viewRef.current;
    if (!view) return;
    const head = view.state.selection.main.head;
    const ident = getIdentifierAtOffset(view.state.doc.toString(), head);
    if (!ident) {
      onStatusToastRef.current('Place cursor on a symbol to rename');
      return;
    }
    const pos = offsetToLspPosition(view.state.doc.toString(), head);
    const coords = getCoordsRelativeToContainer(ident.start);
    setAutocomplete(null);
    setQuickFixMenu(null);
    setLspHoverCard(null);
    setRenameState({
      oldName: ident.name,
      newName: ident.name,
      offset: head,
      line: pos.line,
      character: pos.character,
      left: coords.left,
      top: coords.top,
      submitting: false,
      error: null,
    });
  }, [viewRef, getCoordsRelativeToContainer, onStatusToastRef, setAutocomplete, setQuickFixMenu, setLspHoverCard, setRenameState]);

  const submitRename = useCallback(
    async (rawNextName: string) => {
      const state = renameState;
      const view = viewRef.current;
      if (!state || !view) return;
      const nextName = rawNextName.trim();
      if (!nextName) {
        setRenameState((p) => (p ? { ...p, error: 'Symbol name cannot be empty' } : null));
        return;
      }
      if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(nextName)) {
        setRenameState((p) => (p ? { ...p, error: 'Invalid identifier name' } : null));
        return;
      }
      if (nextName === state.oldName) {
        setRenameState(null);
        view.focus();
        return;
      }

      setRenameState((p) => (p ? { ...p, submitting: true, error: null } : null));

      const applyLocalWordBoundaryFallback = () => {
        const doc = view.state.doc.toString();
        const escaped = state.oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`\\b${escaped}\\b`, 'g');
        let count = 0;
        const nextDoc = doc.replace(re, () => {
          count++;
          return nextName;
        });
        if (nextDoc !== doc && count > 0) {
          const diff = computeMinimalChange(doc, nextDoc);
          if (diff) view.dispatch({ changes: diff });
          onStatusToastRef.current(
            `Renamed ${count} ${count === 1 ? 'occurrence' : 'occurrences'} in ${file.name}`
          );
        } else {
          onStatusToastRef.current(`No occurrences of "${state.oldName}" found`);
        }
        setRenameState(null);
        view.focus();
      };

      if (!isLspSupportedLang) {
        applyLocalWordBoundaryFallback();
        return;
      }

      const res = await requestLspRename({
        language: file.language,
        filePath: file.path,
        content: view.state.doc.toString(),
        line: state.line,
        character: state.character,
        newName: nextName,
        workspaceRoot: workspaceRootPath,
      });

      if (!res.ok || res.files.length === 0) {
        applyLocalWordBoundaryFallback();
        return;
      }

      const normRoot = (workspaceRootPath ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
      let totalEdits = 0;
      let filesChanged = 0;

      for (const fileEdit of res.files) {
        if (!fileEdit.edits || fileEdit.edits.length === 0) continue;
        let decoded = fileEdit.filePath;
        try {
          decoded = decodeURIComponent(decoded);
        } catch {
          // keep original path
        }
        const diskPath = decoded
          .replace(/^file:\/\/\/?/i, '')
          .replace(/^\/([a-zA-Z]:\/)/, '$1');
        const normTarget = diskPath.replace(/\\/g, '/').toLowerCase();
        const relTarget =
          normRoot && normTarget.startsWith(`${normRoot}/`)
            ? normTarget.slice(normRoot.length + 1)
            : normTarget;
        const matched = filesRef.current.find((f) => {
          const fp = f.path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
          return fp === relTarget || fp === normTarget || normTarget.endsWith(`/${fp}`);
        });

        const edits = fileEdit.edits.map((e) => ({
          startLine: e.startLine,
          startCol: e.startCol,
          endLine: e.endLine,
          endCol: e.endCol,
          newText: e.newText,
        }));

        if (matched) {
          const base = matched.id === file.id ? view.state.doc.toString() : matched.content;
          const patched = applyLspTextEdits(base, edits);
          if (patched !== base) {
            filesChanged++;
            totalEdits += edits.length;
            if (matched.id === file.id) {
              const diff = computeMinimalChange(base, patched);
              if (diff) view.dispatch({ changes: diff });
            } else if (onApplyFileContent) {
              onApplyFileContent(matched.id, patched);
            }
          }
        } else {
          const diskContent = await fsReadTextFile(diskPath, workspaceRootPath);
          if (diskContent !== null) {
            const patched = applyLspTextEdits(diskContent, edits);
            if (patched !== diskContent) {
              await fsWriteTextFile(diskPath, patched);
              filesChanged++;
              totalEdits += edits.length;
            }
          }
        }
      }

      setRenameState(null);
      view.focus();
      onStatusToastRef.current(
        filesChanged > 0
          ? `Renamed ${state.oldName} → ${nextName} (${totalEdits} ${totalEdits === 1 ? 'edit' : 'edits'} in ${filesChanged} ${filesChanged === 1 ? 'file' : 'files'})`
          : `No edits applied for "${state.oldName}"`
      );
    },
    [
      renameState,
      viewRef,
      isLspSupportedLang,
      file.id,
      file.language,
      file.name,
      file.path,
      workspaceRootPath,
      filesRef,
      onApplyFileContent,
      onStatusToastRef,
      setRenameState,
    ]
  );

  // Listen for `:rn` / `:renamesymbol` commands on the focused editor view
  useEffect(() => {
    const handler = () => {
      const view = viewRef.current;
      if (!view) return;
      if (view.hasFocus || document.activeElement?.closest('.cm-editor') === view.dom) {
        openRenameAtCursor();
      }
    };
    window.addEventListener('mindforge:rename-symbol', handler);
    return () => window.removeEventListener('mindforge:rename-symbol', handler);
  }, [viewRef, openRenameAtCursor]);

  return { handleLspJumpToDefinition, openRenameAtCursor, submitRename };
}

const VALID_COMPLETION_KINDS = new Set<CompletionKind>([
  'keyword', 'function', 'class', 'method', 'module',
  'variable', 'type', 'snippet', 'property', 'wikilink',
]);

/**
 * Merges external LSP completions with instant local completions, deduplicating by label
 * and ranking exact/prefix matches first.
 */
export function mergeLspAndLocalCompletions(
  localItems: CompletionItem[],
  lspCompletions: LspCompletionResultItem[],
  query: string
): CompletionItem[] {
  if (lspCompletions.length === 0) return localItems;
  const queryLower = query.trim().toLowerCase();
  const rankLabel = (label: string, isLsp: boolean): number => {
    const low = label.toLowerCase();
    if (!queryLower) return isLsp ? 10 : 5;
    if (low === queryLower) return 100 + (isLsp ? 2 : 0);
    if (low.startsWith(queryLower)) {
      return 80 + (isLsp ? 2 : 0) - Math.min(20, low.length - queryLower.length) * 0.1;
    }
    const idx = low.indexOf(queryLower);
    return idx !== -1 ? 40 + (isLsp ? 2 : 0) - Math.min(20, idx) * 0.2 : 0;
  };

  const seen = new Set(localItems.map((i) => i.label));
  const mappedLsp: CompletionItem[] = [];
  for (const item of lspCompletions) {
    if (seen.has(item.label)) continue;
    if (queryLower && !item.label.toLowerCase().includes(queryLower)) continue;
    seen.add(item.label);
    const kind: CompletionKind = VALID_COMPLETION_KINDS.has(item.kind as CompletionKind)
      ? (item.kind as CompletionKind)
      : item.kind === 'interface' || item.kind === 'constructor'
        ? 'type'
        : item.kind === 'field' || item.kind === 'constant'
          ? 'property'
          : 'variable';
    mappedLsp.push({
      id: `lsp_${item.label}_${item.kind}`,
      label: item.label,
      insertText: item.insertText || item.label,
      kind,
      detail: item.detail || 'LSP',
      documentation: item.documentation,
    });
    if (mappedLsp.length >= 32) break;
  }

  const combined = [...mappedLsp, ...localItems];
  if (queryLower) {
    combined.sort((a, b) => {
      const scoreDiff =
        rankLabel(b.label, b.id.startsWith('lsp_')) -
        rankLabel(a.label, a.id.startsWith('lsp_'));
      return scoreDiff !== 0 ? scoreDiff : a.label.length - b.label.length;
    });
  }
  return combined.slice(0, 40);
}
