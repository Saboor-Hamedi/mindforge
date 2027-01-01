/**
 * @file src/features/editor/hooks/useEditorIntelligence.ts
 * @description Manages native Rust / Mason LSP diagnostics, hover cards, Go-to-Definition,
 * instant local + live LSP autocomplete merging, and Ctrl+. Quick Fix actions for CodeEditor.
 * @calledBy src/components/CodeEditor.tsx
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  AppSettings,
  CodeDiagnostic,
  CompletionItem,
  CompletionKind,
  FileWithPath,
  LuaDiagnostic,
} from '../../../types';
import { fuzzyScore } from '../../../utils/wikilinks';
import { getLanguageBadge, isCursorInComment } from '../../../utils/workspace';
import {
  getCodeCompletions,
  insertAutoImportIntoPython,
  insertAutoImportIntoTsJs,
  isPythonImportLine,
  QuickFixAction,
} from '../../../utils/completionEngine';
import { analyzePythonCode } from '../../../utils/pythonEngine';
import { analyzeSqlCode } from '../../../utils/sqlEngine';
import { getIdentifierAtOffset, SymbolLocation } from '../../../utils/symbolNav';
import { fsReadTextFile, fsWriteTextFile } from '../../../utils/tauriBridge';
import {
  LspCompletionResultItem,
  requestLspCompletion,
  requestLspDefinition,
  requestLspHover,
  requestLspRename,
  subscribeLspDiagnostics,
  syncLspDocument,
} from '../../lsp/lspClient';
import { offsetToLspPosition } from '../cm6/editorHelpers';
import { applyLspTextEdits, computeMinimalChange } from '../cm6/editorDiff';
import { getBuiltinHoverInfo } from '../utils/builtinHover';
import { getEditorPerfProfile } from '../cm6/largeFileGuard';
import { analyzeUniversalCode } from '../utils/universalDiagnostics';

export interface RenameSymbolState {
  oldName: string;
  newName: string;
  offset: number;
  line: number; // 0-based LSP line
  character: number; // 0-based LSP char
  left: number;
  top: number;
  submitting: boolean;
  error: string | null;
}

export interface AutocompleteState {
  mode: 'code' | 'wikilink';
  triggerOffset: number;
  query: string;
  selectedIdx: number;
}

export interface QuickFixMenuState {
  actions: QuickFixAction[];
  selectedIdx: number;
  left: number;
  top: number;
}

export interface LspHoverCardState {
  text: string;
  serverId?: string;
  left: number;
  top: number;
}

interface UseEditorIntelligenceArgs {
  file: FileWithPath;
  files: FileWithPath[];
  deferredContent: string;
  settings: AppSettings;
  activePlugins: Set<string>;
  luaDiagnostics: LuaDiagnostic[];
  workspaceRootPath: string | null;
  isPythonFile: boolean;
  isSqlFile: boolean;
  isLuaConfig: boolean;
  sqlToolsActive: boolean;
  isLspSupportedLang: boolean;
  commentWikilinksEnabled: boolean;
  containerRef: React.MutableRefObject<HTMLDivElement | null>;
  viewRef: React.MutableRefObject<EditorView | null>;
  contentRef: React.MutableRefObject<string>;
  filesRef: React.MutableRefObject<FileWithPath[]>;
  settingsRef: React.MutableRefObject<AppSettings>;
  isApplyingExternalRef: React.MutableRefObject<boolean>;
  onChangeContentRef: React.MutableRefObject<(nextContent: string, nextCursor?: number) => void>;
  onStatusToastRef: React.MutableRefObject<(msg: string) => void>;
  onGoToDefinition?: (symbolName: string) => void;
  onJumpToSymbolLocation?: (loc: SymbolLocation) => void;
  onOpenDiskFile?: (absPath: string, relPath: string, content: string, line1Based: number, col1Based: number) => void;
  onApplyFileContent?: (fileId: string, nextContent: string) => void;
  getCoordsRelativeToContainer: (pos: number) => { left: number; top: number };
}

export function useEditorIntelligence({
  file,
  files,
  deferredContent,
  settings,
  activePlugins,
  luaDiagnostics,
  workspaceRootPath,
  isPythonFile,
  isSqlFile,
  isLuaConfig,
  sqlToolsActive,
  isLspSupportedLang,
  commentWikilinksEnabled,
  containerRef,
  viewRef,
  contentRef,
  filesRef,
  settingsRef,
  isApplyingExternalRef,
  onChangeContentRef,
  onStatusToastRef,
  onGoToDefinition,
  onJumpToSymbolLocation,
  onOpenDiskFile,
  onApplyFileContent,
  getCoordsRelativeToContainer,
}: UseEditorIntelligenceArgs) {
  const [lspDiagnostics, setLspDiagnostics] = useState<CodeDiagnostic[]>([]);
  const [lspHoverCard, setLspHoverCard] = useState<LspHoverCardState | null>(null);
  const [lspCompletions, setLspCompletions] = useState<LspCompletionResultItem[]>([]);
  const [autocomplete, setAutocomplete] = useState<AutocompleteState | null>(null);
  const [autocompletePos, setAutocompletePos] = useState<{ left: number; top: number }>({ left: 24, top: 60 });
  const [quickFixMenu, setQuickFixMenu] = useState<QuickFixMenuState | null>(null);
  const [renameState, setRenameState] = useState<RenameSymbolState | null>(null);
  const autocompleteListRef = useRef<HTMLDivElement | null>(null);
  const autocompleteRef = useRef(autocomplete);
  autocompleteRef.current = autocomplete;

  // Reset per-file transient overlays on tab switch
  useEffect(() => {
    setLspDiagnostics([]);
    setLspHoverCard(null);
    setLspCompletions([]);
    setAutocomplete(null);
    setQuickFixMenu(null);
    setRenameState(null);
  }, [file.id, file.language]);

  // Subscribe to native Rust LSP push diagnostics
  useEffect(() => {
    if (!isLspSupportedLang) return;
    const normCurrent = file.path.replace(/\\/g, '/').toLowerCase();
    return subscribeLspDiagnostics((ev) => {
      const normEv = ev.filePath.replace(/\\/g, '/').toLowerCase();
      if (normEv === normCurrent || normEv.endsWith(`/${normCurrent}`)) {
        setLspDiagnostics(ev.diagnostics);
      }
    });
  }, [file.path, isLspSupportedLang]);

  const liveDiagnosticsEnabled = useMemo(
    () => getEditorPerfProfile(deferredContent).enableLiveDiagnostics,
    [deferredContent]
  );

  // Debounced document sync with LSP server
  useEffect(() => {
    if (!isLspSupportedLang || !liveDiagnosticsEnabled) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void syncLspDocument({
        language: file.language,
        filePath: file.path,
        content: deferredContent,
        workspaceRoot: workspaceRootPath,
      }).then((res) => {
        if (!cancelled && res.ok) setLspDiagnostics(res.diagnostics);
      });
    }, 450);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [file.id, file.path, file.language, deferredContent, isLspSupportedLang, liveDiagnosticsEnabled, workspaceRootPath]);

  const builtinDiagnostics: CodeDiagnostic[] = useMemo(() => {
    if (!liveDiagnosticsEnabled) return [];
    if (isPythonFile) {
      return analyzePythonCode(deferredContent, activePlugins.has('charliermarsh.ruff'));
    }
    if (isSqlFile && sqlToolsActive) {
      return analyzeSqlCode(deferredContent, settings.sqlDialect);
    }
    if (isLuaConfig) {
      const liveLua = analyzeUniversalCode(deferredContent, file.path, file.language, files);
      const lowerName = file.name.toLowerCase();
      const lowerPath = file.path.toLowerCase();
      const savedScoped: CodeDiagnostic[] =
        lowerName === 'init.lua'
          ? luaDiagnostics
              .filter((d) => !/^\[.+?:\d+\]\s/.test(d.message))
              .map((d) => ({ line: d.line, severity: d.severity, source: 'lua' as const, message: d.message }))
          : luaDiagnostics.flatMap((d) => {
              const m = d.message.match(/^\[(.+?):(\d+)\]\s*(.*)$/);
              if (!m) return [];
              const diagPath = m[1].toLowerCase().replace(/\\/g, '/');
              if (lowerPath === diagPath || lowerPath.endsWith(`/${diagPath}`) || diagPath.endsWith(`/${lowerPath}`)) {
                return [{ line: Number(m[2]) || d.line, severity: d.severity, source: 'lua' as const, message: m[3] }];
              }
              return [];
            });
      const seen = new Set<string>();
      const out: CodeDiagnostic[] = [];
      for (const d of [...liveLua, ...savedScoped]) {
        const key = `${d.line}:${d.message.slice(0, 32)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(d);
      }
      return out.sort((a, b) => a.line - b.line);
    }
    return analyzeUniversalCode(deferredContent, file.path, file.language, files);
  }, [isPythonFile, isSqlFile, sqlToolsActive, isLuaConfig, deferredContent, activePlugins, luaDiagnostics, settings.sqlDialect, file.name, file.path, file.language, files, liveDiagnosticsEnabled]);

  const diagnostics: CodeDiagnostic[] = useMemo(() => {
    if (lspDiagnostics.length === 0) return builtinDiagnostics;
    const seen = new Set<string>();
    const merged: CodeDiagnostic[] = [];
    for (const d of [...lspDiagnostics, ...builtinDiagnostics]) {
      const key = `${d.line}:${d.code ?? d.message.slice(0, 24)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(d);
    }
    return merged.sort((a, b) => a.line - b.line).slice(0, 80);
  }, [lspDiagnostics, builtinDiagnostics]);

  const diagnosticsByLine = useMemo(() => {
    const map = new Map<number, CodeDiagnostic>();
    for (const d of diagnostics) {
      if (!map.has(d.line - 1)) map.set(d.line - 1, d);
    }
    return map;
  }, [diagnostics]);

  const errorCount = useMemo(() => diagnostics.filter((d) => d.severity === 'error').length, [diagnostics]);
  const warnCount = useMemo(() => diagnostics.filter((d) => d.severity === 'warning').length, [diagnostics]);
  const infoCount = useMemo(() => diagnostics.filter((d) => d.severity === 'info').length, [diagnostics]);

  const handleLspJumpToDefinition = useCallback(
    async (realOffset: number, fallbackSymbol?: string) => {
      if (!isLspSupportedLang) {
        if (fallbackSymbol && onGoToDefinition) onGoToDefinition(fallbackSymbol);
        return;
      }
      const pos = offsetToLspPosition(contentRef.current, realOffset);
      const res = await requestLspDefinition({
        language: file.language,
        filePath: file.path,
        content: contentRef.current,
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
          // Avoid jumping to the exact same offset the cursor is already on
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
          // Cross-file disk-read fallback for symbols outside currently loaded files[]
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
  }, [viewRef, getCoordsRelativeToContainer, onStatusToastRef]);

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
          if (diff) {
            view.dispatch({ changes: diff });
          }
          onStatusToastRef.current(`Renamed ${count} ${count === 1 ? 'occurrence' : 'occurrences'} in ${file.name}`);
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
        content: contentRef.current,
        line: state.line,
        character: state.character,
        newName: nextName,
        workspaceRoot: workspaceRootPath,
      });

      if (!res.ok || res.files.length === 0) {
        // Gracefully fall back to safe in-file identifier rename when LSP isn't active (e.g. web preview)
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
          // Unloaded workspace file on disk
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
      contentRef,
      workspaceRootPath,
      filesRef,
      onApplyFileContent,
      onStatusToastRef,
    ]
  );

  // Listen for :rn / :renamesymbol (and init.lua mappings) on the focused editor view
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

  const handleTriggerLspHover = useCallback(
    async (realOffset: number, screenLeft: number, screenTop: number, quiet = false) => {
      const showHoverCard = (text: string, serverId?: string) => {
        const cRect = containerRef.current?.getBoundingClientRect();
        const maxW = cRect ? cRect.width : 900;
        const maxH = cRect ? cRect.height : 600;
        setLspHoverCard({
          text: text.length > 900 ? `${text.slice(0, 900)}…` : text,
          serverId,
          left: Math.max(12, Math.min(screenLeft, maxW - 390)),
          top: Math.max(8, Math.min(screenTop, maxH - 180)),
        });
      };

      if (isLspSupportedLang) {
        const pos = offsetToLspPosition(contentRef.current, realOffset);
        const res = await requestLspHover({
          language: file.language,
          filePath: file.path,
          content: contentRef.current,
          line: pos.line,
          character: pos.character,
          workspaceRoot: workspaceRootPath,
        });
        if (res.ok && res.contents) {
          showHoverCard(res.contents, res.serverId);
          return true;
        }
      }

      // Instant built-in hover fallback for HTML tags/attrs, CSS props, JS Web APIs, Python builtins
      const builtin = getBuiltinHoverInfo(contentRef.current, realOffset, file.language);
      if (builtin) {
        showHoverCard(builtin.text, builtin.serverId);
        return true;
      }

      if (!quiet) setLspHoverCard(null);
      return false;
    },
    [isLspSupportedLang, file.language, file.path, workspaceRootPath, contentRef, containerRef]
  );

  // Trigger autocomplete helper (Insert mode typing or Ctrl+Space)
  const updateAutocompleteAt = useCallback(
    (docText: string, offset: number, forceManual = false) => {
      const before = docText.slice(0, offset);
      if (commentWikilinksEnabled || file.language === 'markdown') {
        const wikiMatch = before.match(/\[\[([^\[\]\n]{0,60})$/);
        if (wikiMatch) {
          const allowWiki =
            file.language === 'markdown' || isCursorInComment(docText, offset, file.language);
          if (allowWiki) {
            setAutocomplete({
              mode: 'wikilink',
              triggerOffset: offset - wikiMatch[1].length,
              query: wikiMatch[1],
              selectedIdx: 0,
            });
            setAutocompletePos(getCoordsRelativeToContainer(offset));
            return;
          }
        }
      }

      const codeRes = getCodeCompletions(
        docText,
        offset,
        file.language,
        filesRef.current,
        activePlugins,
        forceManual,
        settingsRef.current.sqlDialect,
        file.path
      );
      if (codeRes && codeRes.items.length > 0) {
        setAutocomplete({
          mode: 'code',
          triggerOffset: codeRes.triggerStart,
          query: codeRes.query,
          selectedIdx: 0,
        });
        setAutocompletePos(getCoordsRelativeToContainer(offset));
      } else if (!forceManual) {
        setAutocomplete(null);
      }
    },
    [commentWikilinksEnabled, file.language, file.path, activePlugins, getCoordsRelativeToContainer, filesRef, settingsRef]
  );

  const lspCompletionSeqRef = useRef(0);

  // Async live LSP completions merged into popup without blocking local suggestions
  useEffect(() => {
    if (!autocomplete || autocomplete.mode !== 'code' || !isLspSupportedLang) {
      lspCompletionSeqRef.current += 1;
      setLspCompletions([]);
      return;
    }
    const seq = ++lspCompletionSeqRef.current;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const targetOffset = autocomplete.triggerOffset + autocomplete.query.length;
      const pos = offsetToLspPosition(contentRef.current, targetOffset);
      void requestLspCompletion({
        language: file.language,
        filePath: file.path,
        content: contentRef.current,
        line: pos.line,
        character: pos.character,
        workspaceRoot: workspaceRootPath,
      }).then((items) => {
        if (!cancelled && seq === lspCompletionSeqRef.current) {
          setLspCompletions(items);
        }
      });
    }, 110);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    autocomplete?.mode,
    autocomplete?.triggerOffset,
    autocomplete?.query,
    isLspSupportedLang,
    file.language,
    file.path,
    workspaceRootPath,
    contentRef,
  ]);

  const autocompleteItems: CompletionItem[] = useMemo(() => {
    if (!autocomplete) return [];
    if (autocomplete.mode === 'wikilink') {
      const q = autocomplete.query.trim();
      const matched = files
        .map((f) => ({ file: f, score: fuzzyScore(q, `${f.path} ${f.name}`) }))
        .filter((x): x is { file: FileWithPath; score: number } => x.score !== null)
        .sort((a, b) => b.score - a.score)
        .slice(0, 10)
        .map<CompletionItem>((x) => {
          const label =
            x.file.language === 'markdown' ? x.file.path.replace(/\.md$/i, '') : x.file.path;
          return {
            id: `wiki_${x.file.id}`,
            label: x.file.path,
            insertText: `[[${label}]]`,
            kind: 'wikilink',
            detail: getLanguageBadge(x.file.language).short,
            fileId: x.file.id,
          };
        });
      if (matched.length === 0 && q) {
        matched.push({
          id: `wiki_new_${q}`,
          label: `Create [[${q}]]`,
          insertText: `[[${q}]]`,
          kind: 'wikilink',
          detail: 'NEW',
        });
      }
      return matched;
    }

    const res = getCodeCompletions(
      file.content,
      autocomplete.triggerOffset + autocomplete.query.length,
      file.language,
      files,
      activePlugins,
      true,
      settings.sqlDialect,
      file.path
    );
    const localItems = res?.items ?? [];
    if (lspCompletions.length === 0) return localItems;

    const queryLower = autocomplete.query.trim().toLowerCase();
    const rankLabel = (label: string, isLsp: boolean): number => {
      const low = label.toLowerCase();
      if (!queryLower) return isLsp ? 10 : 5;
      if (low === queryLower) return 100 + (isLsp ? 2 : 0);
      if (low.startsWith(queryLower)) return 80 + (isLsp ? 2 : 0) - Math.min(20, low.length - queryLower.length) * 0.1;
      const idx = low.indexOf(queryLower);
      if (idx !== -1) return 40 + (isLsp ? 2 : 0) - Math.min(20, idx) * 0.2;
      return 0;
    };

    const seen = new Set(localItems.map((i) => i.label));
    const validKinds = new Set<CompletionKind>([
      'keyword', 'function', 'class', 'method', 'module',
      'variable', 'type', 'snippet', 'property', 'wikilink',
    ]);
    const mappedLsp: CompletionItem[] = [];
    for (const item of lspCompletions) {
      if (seen.has(item.label)) continue;
      if (queryLower && !item.label.toLowerCase().includes(queryLower)) continue;
      seen.add(item.label);
      const kind: CompletionKind = validKinds.has(item.kind as CompletionKind)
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
        if (scoreDiff !== 0) return scoreDiff;
        return a.label.length - b.label.length;
      });
    }
    return combined.slice(0, 40);
  }, [autocomplete, files, file.content, file.language, file.path, activePlugins, settings.sqlDialect, lspCompletions]);

  const applyAutocompleteItem = useCallback(
    (item: CompletionItem) => {
      const view = viewRef.current;
      const ac = autocompleteRef.current;
      if (!view || !ac) return;
      const docLen = view.state.doc.length;
      const liveHead = view.state.selection.main.head;
      const from = Math.max(0, Math.min(docLen, ac.mode === 'wikilink' ? Math.max(0, ac.triggerOffset - 2) : ac.triggerOffset));
      const to = Math.max(from, Math.min(docLen, Math.max(ac.triggerOffset + ac.query.length, liveHead)));
      const lineObj = view.state.doc.lineAt(from);
      const lineBefore = lineObj.text.slice(0, from - lineObj.from);
      const lineIndent = lineObj.text.match(/^\s*/)?.[0] ?? '';
      const isPyImport = file.language === 'python' && isPythonImportLine(lineBefore);
      const rawInsert = isPyImport ? item.insertText.replace(/\(\)$/, '') : item.insertText;
      // Preserve current line indentation on lines 2..N of multi-line Emmet/snippet insertions (e.g. link*2, div*2)
      const insertText =
        lineIndent && rawInsert.includes('\n')
          ? rawInsert.replace(/\n/g, `\n${lineIndent}`)
          : rawInsert;
      const effectiveCursorBack = isPyImport && rawInsert !== item.insertText ? 0 : (item.cursorBack ?? 0);
      const cursorOffset = insertText.length - effectiveCursorBack;

      view.dispatch({
        changes: { from, to, insert: insertText },
        selection: EditorSelection.cursor(Math.min(from + Math.max(0, cursorOffset), docLen - (to - from) + insertText.length)),
      });

      if (item.autoImportText && !isPyImport) {
        const curDoc = view.state.doc.toString();
        const rawCur = from + Math.max(0, cursorOffset);
        const patched =
          file.language === 'python'
            ? insertAutoImportIntoPython(curDoc, item.autoImportText, rawCur)
            : insertAutoImportIntoTsJs(curDoc, item.autoImportText, rawCur);
        if (patched.nextText !== curDoc) {
          const nextCursor = Math.max(0, Math.min(patched.nextText.length, rawCur + patched.cursorDelta));
          const diff = computeMinimalChange(curDoc, patched.nextText);
          isApplyingExternalRef.current = true;
          view.dispatch({
            ...(diff ? { changes: diff } : {}),
            selection: EditorSelection.cursor(nextCursor),
          });
          isApplyingExternalRef.current = false;
          contentRef.current = patched.nextText;
          onChangeContentRef.current(patched.nextText, nextCursor);
        }
      }

      if (item.retriggerCompletion) {
        view.focus();
        window.requestAnimationFrame(() => {
          const liveView = viewRef.current;
          if (!liveView) return;
          updateAutocompleteAt(liveView.state.doc.toString(), liveView.state.selection.main.head, true);
        });
        return;
      }

      setAutocomplete(null);
      view.focus();
    },
    [file.language, viewRef, isApplyingExternalRef, onChangeContentRef, updateAutocompleteAt]
  );

  const applyQuickFix = useCallback(
    (action: QuickFixAction) => {
      const view = viewRef.current;
      if (!view) return;
      const res = action.apply();
      const curDoc = view.state.doc.toString();
      if (res.nextText !== curDoc) {
        const curPos = Math.max(0, Math.min(res.nextCursor, res.nextText.length));
        const diff = computeMinimalChange(curDoc, res.nextText);
        view.dispatch({
          ...(diff ? { changes: diff } : {}),
          selection: EditorSelection.cursor(curPos),
        });
        onStatusToastRef.current(res.toast || `Applied: ${action.title}`);
      }
      setQuickFixMenu(null);
      view.focus();
    },
    [viewRef, onStatusToastRef]
  );

  // Keep selected autocomplete item scrolled into view
  useEffect(() => {
    if (!autocomplete || !autocompleteListRef.current) return;
    const btn = autocompleteListRef.current.children[autocomplete.selectedIdx] as HTMLElement | undefined;
    btn?.scrollIntoView({ block: 'nearest' });
  }, [autocomplete?.selectedIdx, autocomplete]);

  return {
    diagnostics,
    diagnosticsByLine,
    errorCount,
    warnCount,
    infoCount,
    lspHoverCard,
    setLspHoverCard,
    autocomplete,
    setAutocomplete,
    autocompletePos,
    autocompleteItems,
    autocompleteListRef,
    quickFixMenu,
    setQuickFixMenu,
    renameState,
    setRenameState,
    openRenameAtCursor,
    submitRename,
    handleLspJumpToDefinition,
    handleTriggerLspHover,
    updateAutocompleteAt,
    applyAutocompleteItem,
    applyQuickFix,
  };
}
