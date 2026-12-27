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
  QuickFixAction,
} from '../../../utils/completionEngine';
import { analyzePythonCode } from '../../../utils/pythonEngine';
import { analyzeSqlCode } from '../../../utils/sqlEngine';
import { SymbolLocation } from '../../../utils/symbolNav';
import {
  LspCompletionResultItem,
  requestLspCompletion,
  requestLspDefinition,
  requestLspHover,
  subscribeLspDiagnostics,
  syncLspDocument,
} from '../../lsp/lspClient';
import { offsetToLspPosition } from '../cm6/editorHelpers';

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
  getCoordsRelativeToContainer,
}: UseEditorIntelligenceArgs) {
  const [lspDiagnostics, setLspDiagnostics] = useState<CodeDiagnostic[]>([]);
  const [lspHoverCard, setLspHoverCard] = useState<LspHoverCardState | null>(null);
  const [lspCompletions, setLspCompletions] = useState<LspCompletionResultItem[]>([]);
  const [autocomplete, setAutocomplete] = useState<AutocompleteState | null>(null);
  const [autocompletePos, setAutocompletePos] = useState<{ left: number; top: number }>({ left: 24, top: 60 });
  const [quickFixMenu, setQuickFixMenu] = useState<QuickFixMenuState | null>(null);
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

  // Debounced document sync with LSP server
  useEffect(() => {
    if (!isLspSupportedLang) return;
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
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [file.id, file.path, file.language, deferredContent, isLspSupportedLang, workspaceRootPath]);

  const builtinDiagnostics: CodeDiagnostic[] = useMemo(() => {
    if (
      isPythonFile &&
      (activePlugins.has('ms-python.python') ||
        activePlugins.has('ms-python.vscode-pylance') ||
        activePlugins.has('charliermarsh.ruff'))
    ) {
      return analyzePythonCode(deferredContent, activePlugins.has('charliermarsh.ruff'));
    }
    if (isSqlFile && sqlToolsActive) {
      return analyzeSqlCode(deferredContent, settings.sqlDialect);
    }
    if (isLuaConfig) {
      return luaDiagnostics.map((d) => ({
        line: d.line,
        severity: d.severity,
        source: 'lua',
        message: d.message,
      }));
    }
    return [];
  }, [isPythonFile, isSqlFile, sqlToolsActive, isLuaConfig, deferredContent, activePlugins, luaDiagnostics, settings.sqlDialect]);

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
        }
      }
      if (fallbackSymbol && onGoToDefinition) {
        onGoToDefinition(fallbackSymbol);
      }
    },
    [isLspSupportedLang, file.language, file.path, workspaceRootPath, onJumpToSymbolLocation, onGoToDefinition, contentRef, filesRef]
  );

  const handleTriggerLspHover = useCallback(
    async (realOffset: number, screenLeft: number, screenTop: number, quiet = false) => {
      if (!isLspSupportedLang) return false;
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
        const cRect = containerRef.current?.getBoundingClientRect();
        const maxW = cRect ? cRect.width : 900;
        const maxH = cRect ? cRect.height : 600;
        setLspHoverCard({
          text: res.contents.length > 900 ? `${res.contents.slice(0, 900)}…` : res.contents,
          serverId: res.serverId,
          left: Math.max(12, Math.min(screenLeft, maxW - 390)),
          top: Math.max(8, Math.min(screenTop, maxH - 180)),
        });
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
        const matchWord = before.match(/[A-Za-z0-9_$-]*$/);
        const query = matchWord ? matchWord[0] : '';
        setAutocomplete({
          mode: 'code',
          triggerOffset: offset - query.length,
          query,
          selectedIdx: 0,
        });
        setAutocompletePos(getCoordsRelativeToContainer(offset));
      } else if (!forceManual) {
        setAutocomplete(null);
      }
    },
    [commentWikilinksEnabled, file.language, file.path, activePlugins, getCoordsRelativeToContainer, filesRef, settingsRef]
  );

  // Async live LSP completions merged into popup without blocking local suggestions
  useEffect(() => {
    if (!autocomplete || autocomplete.mode !== 'code' || !isLspSupportedLang) {
      setLspCompletions([]);
      return;
    }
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
        if (!cancelled) setLspCompletions(items);
      });
    }, 80);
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
      if (mappedLsp.length >= 24) break;
    }
    return [...mappedLsp, ...localItems].slice(0, 40);
  }, [autocomplete, files, file.content, file.language, file.path, activePlugins, settings.sqlDialect, lspCompletions]);

  const applyAutocompleteItem = useCallback(
    (item: CompletionItem) => {
      const view = viewRef.current;
      const ac = autocompleteRef.current;
      if (!view || !ac) return;
      const from = ac.mode === 'wikilink' ? Math.max(0, ac.triggerOffset - 2) : ac.triggerOffset;
      const to = Math.min(view.state.doc.length, ac.triggerOffset + ac.query.length);
      const insertText = item.insertText;
      const cursorOffset = insertText.length - (item.cursorBack ?? 0);

      view.dispatch({
        changes: { from, to, insert: insertText },
        selection: EditorSelection.cursor(from + Math.max(0, cursorOffset)),
      });

      if (item.autoImportText) {
        const curDoc = view.state.doc.toString();
        const rawCur = from + Math.max(0, cursorOffset);
        const patched =
          file.language === 'python'
            ? insertAutoImportIntoPython(curDoc, item.autoImportText, rawCur)
            : insertAutoImportIntoTsJs(curDoc, item.autoImportText, rawCur);
        if (patched.nextText !== curDoc) {
          const nextCursor = Math.max(0, Math.min(patched.nextText.length, rawCur + patched.cursorDelta));
          isApplyingExternalRef.current = true;
          view.dispatch({
            changes: { from: 0, to: curDoc.length, insert: patched.nextText },
            selection: EditorSelection.cursor(nextCursor),
          });
          isApplyingExternalRef.current = false;
          onChangeContentRef.current(patched.nextText, nextCursor);
        }
      }

      setAutocomplete(null);
      view.focus();
    },
    [file.language, viewRef, isApplyingExternalRef, onChangeContentRef]
  );

  const applyQuickFix = useCallback(
    (action: QuickFixAction) => {
      const view = viewRef.current;
      if (!view) return;
      const res = action.apply();
      if (res.nextText !== view.state.doc.toString()) {
        const curPos = Math.max(0, Math.min(res.nextCursor, res.nextText.length));
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: res.nextText },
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
    handleLspJumpToDefinition,
    handleTriggerLspHover,
    updateAutocompleteAt,
    applyAutocompleteItem,
    applyQuickFix,
  };
}
