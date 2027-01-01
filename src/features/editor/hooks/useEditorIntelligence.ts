/**
 * @file src/features/editor/hooks/useEditorIntelligence.ts
 * @description Manages instantaneous live diagnostics, rich JSDoc/docstring/JSON/module hover cards,
 * live LSP push diagnostics, instant local + LSP autocomplete merging, and Ctrl+. Quick Fix actions.
 * LSP Go-to-Definition and Symbol Rename live in `useEditorLspActions.ts` to keep both files <= 700 lines.
 * @calledBy src/components/CodeEditor.tsx
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  AppSettings,
  CodeDiagnostic,
  CompletionItem,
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
import { SymbolLocation } from '../../../utils/symbolNav';
import {
  LspCompletionResultItem,
  requestLspCompletion,
  requestLspHover,
  subscribeLspDiagnostics,
  syncLspDocument,
} from '../../lsp/lspClient';
import { offsetToLspPosition } from '../cm6/editorHelpers';
import { computeMinimalChange } from '../cm6/editorDiff';
import { getEditorPerfProfile } from '../cm6/largeFileGuard';
import { analyzeUniversalCode } from '../utils/universalDiagnostics';
import { resolveRichHoverInfo } from '../utils/symbolHoverDocs';
import type { LspHoverCardState } from '../components/EditorHoverCard';
import { mergeLspAndLocalCompletions, useEditorLspActions } from './useEditorLspActions';

export type { LspHoverCardState };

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
  onOpenDiskFile?: (
    absPath: string,
    relPath: string,
    content: string,
    line1Based: number,
    col1Based: number
  ) => void;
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
  // Fast-path live document text updated ~80ms after keystrokes so inline squiggles feel instantaneous
  const [liveDiagContent, setLiveDiagContent] = useState<string | null>(null);
  const autocompleteListRef = useRef<HTMLDivElement | null>(null);
  const autocompleteRef = useRef(autocomplete);
  autocompleteRef.current = autocomplete;
  const hoverSeqRef = useRef(0);
  const hoverHideTimerRef = useRef<number | null>(null);

  // Reset per-file transient overlays on tab switch
  useEffect(() => {
    setLspDiagnostics([]);
    setLspHoverCard(null);
    setLspCompletions([]);
    setAutocomplete(null);
    setQuickFixMenu(null);
    setRenameState(null);
    setLiveDiagContent(null);
    hoverSeqRef.current += 1;
  }, [file.id, file.language]);

  // Once React state catches up with the active file content, clear fast-path override
  useEffect(() => {
    if (liveDiagContent !== null && liveDiagContent === deferredContent) {
      setLiveDiagContent(null);
    }
  }, [deferredContent, liveDiagContent]);

  useEffect(() => {
    return () => {
      if (hoverHideTimerRef.current !== null) {
        window.clearTimeout(hoverHideTimerRef.current);
        hoverHideTimerRef.current = null;
      }
    };
  }, []);

  const cancelHideHoverCard = useCallback(() => {
    if (hoverHideTimerRef.current !== null) {
      window.clearTimeout(hoverHideTimerRef.current);
      hoverHideTimerRef.current = null;
    }
  }, []);

  const scheduleHideHoverCard = useCallback(() => {
    cancelHideHoverCard();
    hoverHideTimerRef.current = window.setTimeout(() => {
      hoverHideTimerRef.current = null;
      setLspHoverCard(null);
    }, 150);
  }, [cancelHideHoverCard]);

  /** Invoked ~80ms after keystrokes by CM6 so JSON/syntax errors appear instantaneously. */
  const notifyLiveDocForDiagnostics = useCallback((nextText: string) => {
    if (getEditorPerfProfile(nextText).enableLiveDiagnostics) {
      setLiveDiagContent(nextText);
    }
  }, []);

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

  const effectiveDiagContent = liveDiagContent ?? deferredContent;

  const liveDiagnosticsEnabled = useMemo(
    () => getEditorPerfProfile(effectiveDiagContent).enableLiveDiagnostics,
    [effectiveDiagContent]
  );

  // Debounced document sync with native LSP server
  useEffect(() => {
    if (!isLspSupportedLang || !liveDiagnosticsEnabled) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void syncLspDocument({
        language: file.language,
        filePath: file.path,
        content: effectiveDiagContent,
        workspaceRoot: workspaceRootPath,
      }).then((res) => {
        if (!cancelled && res.ok) setLspDiagnostics(res.diagnostics);
      });
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [file.id, file.path, file.language, effectiveDiagContent, isLspSupportedLang, liveDiagnosticsEnabled, workspaceRootPath]);

  const builtinDiagnostics: CodeDiagnostic[] = useMemo(() => {
    if (!liveDiagnosticsEnabled) return [];
    if (isPythonFile) {
      return analyzePythonCode(effectiveDiagContent, activePlugins.has('charliermarsh.ruff'));
    }
    if (isSqlFile && sqlToolsActive) {
      return analyzeSqlCode(effectiveDiagContent, settings.sqlDialect);
    }
    if (isLuaConfig) {
      const liveLua = analyzeUniversalCode(effectiveDiagContent, file.path, file.language, files);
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
    return analyzeUniversalCode(effectiveDiagContent, file.path, file.language, files);
  }, [
    isPythonFile,
    isSqlFile,
    sqlToolsActive,
    isLuaConfig,
    effectiveDiagContent,
    activePlugins,
    luaDiagnostics,
    settings.sqlDialect,
    file.name,
    file.path,
    file.language,
    files,
    liveDiagnosticsEnabled,
  ]);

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

  const { handleLspJumpToDefinition, openRenameAtCursor, submitRename } = useEditorLspActions({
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
  });

  const handleTriggerLspHover = useCallback(
    async (realOffset: number, screenLeft: number, screenTop: number, quiet = false) => {
      cancelHideHoverCard();
      const seq = ++hoverSeqRef.current;
      const liveText = viewRef.current?.state.doc.toString() ?? contentRef.current;

      const placeCard = (card: Omit<LspHoverCardState, 'left' | 'top'>) => {
        const cRect = containerRef.current?.getBoundingClientRect();
        const maxW = cRect ? cRect.width : 900;
        const maxH = cRect ? cRect.height : 600;
        // Prefer below cursor, flip above if near bottom edge of viewport
        const estimatedHeight = 230;
        const clampedTop =
          screenTop + estimatedHeight > maxH && screenTop > estimatedHeight + 30
            ? Math.max(8, screenTop - estimatedHeight - 24)
            : Math.max(8, Math.min(screenTop, maxH - 180));
        setLspHoverCard({
          ...card,
          left: Math.max(12, Math.min(screenLeft, Math.max(12, maxW - 436))),
          top: clampedTop,
        });
      };

      // 1. Instant local JSDoc / docstring / Rustdoc / JSON schema / module import hover (0ms!)
      const richLocal = resolveRichHoverInfo({
        content: liveText,
        offset: realOffset,
        language: file.language,
        filePath: file.path,
        fileId: file.id,
        files: filesRef.current,
      });

      if (richLocal) {
        placeCard({
          text: richLocal.rawText,
          serverId: richLocal.serverId,
          rich: richLocal,
        });
      }

      // 2. If native LSP is available, query in background and enrich if it returns richer info
      if (isLspSupportedLang) {
        const pos = offsetToLspPosition(liveText, realOffset);
        const res = await requestLspHover({
          language: file.language,
          filePath: file.path,
          content: liveText,
          line: pos.line,
          character: pos.character,
          workspaceRoot: workspaceRootPath,
        });
        if (seq !== hoverSeqRef.current) return Boolean(richLocal);
        if (res.ok && res.contents) {
          // Keep structured local JSDoc/file hover when richLocal already has full docs,
          // otherwise show the LSP hover directly.
          if (!richLocal || richLocal.kind === 'builtin') {
            placeCard({
              text: res.contents.length > 1400 ? `${res.contents.slice(0, 1400)}…` : res.contents,
              serverId: res.serverId,
            });
          }
          return true;
        }
      }

      if (richLocal) return true;
      if (!quiet) setLspHoverCard(null);
      return false;
    },
    [
      cancelHideHoverCard,
      isLspSupportedLang,
      file.id,
      file.language,
      file.path,
      workspaceRootPath,
      contentRef,
      containerRef,
      filesRef,
      viewRef,
    ]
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
      const liveText = viewRef.current?.state.doc.toString() ?? contentRef.current;
      const targetOffset = autocomplete.triggerOffset + autocomplete.query.length;
      const pos = offsetToLspPosition(liveText, targetOffset);
      void requestLspCompletion({
        language: file.language,
        filePath: file.path,
        content: liveText,
        line: pos.line,
        character: pos.character,
        workspaceRoot: workspaceRootPath,
      }).then((items) => {
        if (!cancelled && seq === lspCompletionSeqRef.current) {
          setLspCompletions(items);
        }
      });
    }, 95);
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
    viewRef,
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

    // Use live CM6 buffer so autocomplete never lags behind the debounced React file.content prop!
    const liveDocText = viewRef.current?.state.doc.toString() ?? file.content;
    const res = getCodeCompletions(
      liveDocText,
      Math.min(liveDocText.length, autocomplete.triggerOffset + autocomplete.query.length),
      file.language,
      files,
      activePlugins,
      true,
      settings.sqlDialect,
      file.path
    );
    return mergeLspAndLocalCompletions(res?.items ?? [], lspCompletions, autocomplete.query);
  }, [autocomplete, files, file.content, file.language, file.path, activePlugins, settings.sqlDialect, lspCompletions, viewRef]);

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
    [file.language, viewRef, contentRef, isApplyingExternalRef, onChangeContentRef, updateAutocompleteAt]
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
        notifyLiveDocForDiagnostics(res.nextText);
        onStatusToastRef.current(res.toast || `Applied: ${action.title}`);
      }
      setQuickFixMenu(null);
      view.focus();
    },
    [viewRef, onStatusToastRef, notifyLiveDocForDiagnostics]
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
    cancelHideHoverCard,
    scheduleHideHoverCard,
    notifyLiveDocForDiagnostics,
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
