/**
 * @file src/features/editor/hooks/useEditorKeydown.ts
 * @description Capture-phase keyboard handler for CodeEditor: IDE chords, Zoom, Find/Replace,
 * F12 Go-to-Definition, Quick Fix (Ctrl+.), Autocomplete navigation, Modal Vim motions,
 * and Insert-mode completion triggers.
 * @calledBy src/components/CodeEditor.tsx
 */
import React, { useCallback, useEffect, useRef } from 'react';
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { foldAll, foldCode, unfoldAll, unfoldCode } from '@codemirror/language';
import { redo, undo } from '@codemirror/commands';
import {
  AppSettings,
  CodeDiagnostic,
  CompletionItem,
  CustomKeymap,
  FileWithPath,
} from '../../../types';
import { getQuickFixesAtLine, QuickFixAction } from '../../../utils/completionEngine';
import { eventToKeyCombo, normalizeKeyCombo } from '../../../utils/vscodeImport';
import { handleVimKey, VimState } from '../../../utils/vimEngine';
import { getVisualSelection } from '../../nvim/utils/vimTypesAndMotions';
import { setVisualLinesEffect } from '../cm6/cmExtensions';
import {
  computeMinimalChange,
  expandLineRangeForFolds,
  getFoldedBlockAtLine,
  getLinewiseDeleteRange,
} from '../cm6/editorDiff';
import { computeFastNavTarget, keyToFastNavDirection } from './editorKeydownMotion';
import { useEditorStore } from '../../../stores/useEditorStore';
import { KeySoundKind } from '../../../utils/soundEngine';
import { getIdentifierAtOffset } from '../../../utils/symbolNav';
import {
  AutocompleteState,
  LspHoverCardState,
  QuickFixMenuState,
} from './useEditorIntelligence';
import {
  CursorEchoEntry,
  DocEchoEntry,
  recordCursorEchoEntry,
  recordDocEchoEntry,
} from '../cm6/editorEchoGuard';

function writeToSystemClipboard(text: string): void {
  if (!text) return;
  try {
    void navigator.clipboard?.writeText(text).catch(() => {});
  } catch {
    // ignore clipboard errors in restricted iframes
  }
}

interface UseEditorKeydownArgs {
  file: FileWithPath;
  diagnostics: CodeDiagnostic[];
  autocomplete: AutocompleteState | null;
  autocompleteItems: CompletionItem[];
  quickFixMenu: QuickFixMenuState | null;
  lspHoverCard: LspHoverCardState | null;
  containerRef: React.MutableRefObject<HTMLDivElement | null>;
  viewRef: React.MutableRefObject<EditorView | null>;
  contentRef: React.MutableRefObject<string>;
  cursorRef: React.MutableRefObject<number>;
  vimRef: React.MutableRefObject<VimState>;
  filesRef: React.MutableRefObject<FileWithPath[]>;
  settingsRef: React.MutableRefObject<AppSettings>;
  customKeymapsRef: React.MutableRefObject<CustomKeymap[]>;
  isApplyingExternalRef: React.MutableRefObject<boolean>;
  cursorSyncRafRef: React.MutableRefObject<number | null>;
  lastReportedCursorRef: React.MutableRefObject<number>;
  pendingDocEchoesRef: React.MutableRefObject<DocEchoEntry[]>;
  pendingCursorEchoesRef: React.MutableRefObject<CursorEchoEntry[]>;
  wikilinksRef: React.MutableRefObject<Array<{ target: string; start: number; end: number; inComment: boolean }>>;
  onChangeContentRef: React.MutableRefObject<(nextContent: string, nextCursor?: number) => void>;
  onCursorChangeRef: React.MutableRefObject<(nextCursor: number, scrollPct: number) => void>;
  onVimChangeRef: React.MutableRefObject<(nextVim: VimState) => void>;
  onOpenWikilinkRef: React.MutableRefObject<(target: string) => void>;
  onOpenCommandDockRef: React.MutableRefObject<() => void>;
  onDispatchCommandRef: React.MutableRefObject<(cmd: string) => void>;
  onAdjustZoomRef: React.MutableRefObject<(deltaOrReset: number | 'reset') => void>;
  onStatusToastRef: React.MutableRefObject<(msg: string) => void>;
  onRecordKeystrokeRef: React.MutableRefObject<() => void>;
  setSearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setReplaceOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setSearchInput: React.Dispatch<React.SetStateAction<string>>;
  setSearchFocusSignal: React.Dispatch<React.SetStateAction<number>>;
  setAutocomplete: React.Dispatch<React.SetStateAction<AutocompleteState | null>>;
  setQuickFixMenu: React.Dispatch<React.SetStateAction<QuickFixMenuState | null>>;
  setLspHoverCard: React.Dispatch<React.SetStateAction<LspHoverCardState | null>>;
  playTypingSound: (isRepeat: boolean, kind: KeySoundKind) => void;
  getCoordsRelativeToContainer: (pos: number) => { left: number; top: number };
  showPopoverAt: (target: string, left: number, top: number, inComment: boolean, pinned: boolean) => void;
  handleLspJumpToDefinition: (realOffset: number, fallbackSymbol?: string) => Promise<void>;
  handleTriggerLspHover: (realOffset: number, left: number, top: number, quiet?: boolean) => Promise<boolean>;
  openRenameAtCursor: () => void;
  updateAutocompleteAt: (docText: string, offset: number, forceManual?: boolean) => void;
  applyAutocompleteItem: (item: CompletionItem) => void;
  applyQuickFix: (action: QuickFixAction) => void;
}

export function useEditorKeydown({
  file,
  diagnostics,
  autocomplete,
  autocompleteItems,
  quickFixMenu,
  lspHoverCard,
  containerRef,
  viewRef,
  contentRef,
  cursorRef,
  vimRef,
  filesRef,
  settingsRef,
  customKeymapsRef,
  isApplyingExternalRef,
  cursorSyncRafRef,
  lastReportedCursorRef,
  pendingDocEchoesRef,
  pendingCursorEchoesRef,
  wikilinksRef,
  onChangeContentRef,
  onCursorChangeRef,
  onVimChangeRef,
  onOpenWikilinkRef,
  onOpenCommandDockRef,
  onDispatchCommandRef,
  onAdjustZoomRef,
  onStatusToastRef,
  onRecordKeystrokeRef,
  setSearchOpen,
  setReplaceOpen,
  setSearchInput,
  setSearchFocusSignal,
  setAutocomplete,
  setQuickFixMenu,
  setLspHoverCard,
  playTypingSound,
  getCoordsRelativeToContainer,
  showPopoverAt,
  handleLspJumpToDefinition,
  handleTriggerLspHover,
  openRenameAtCursor,
  updateAutocompleteAt,
  applyAutocompleteItem,
  applyQuickFix,
}: UseEditorKeydownArgs) {
  const acTimerRef = useRef<number | null>(null);
  const keybindingMapCacheRef = useRef<{
    source: AppSettings['keybindings'] | null;
    byCombo: Map<string, AppSettings['keybindings'][number]['id']>;
    boundIds: Set<AppSettings['keybindings'][number]['id']>;
  }>({ source: null, byCombo: new Map(), boundIds: new Set() });

  useEffect(() => {
    return () => {
      if (acTimerRef.current !== null) window.clearTimeout(acTimerRef.current);
    };
  }, []);

  return useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const view = viewRef.current;
      if (!view) return;

      // Ignore events from nested inputs (Find bar input, Diff overlay inputs, etc.)
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT')) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      const currentVimNow = vimRef.current;

      // Ultra-fast Insert-mode hot path for plain character typing (98+ WPM bursts):
      // skips all shortcut map lookups, Vim checks, and modal guards when no popup is open.
      if (
        !mod &&
        !e.altKey &&
        e.key.length === 1 &&
        currentVimNow.subMode === 'insert' &&
        !autocomplete &&
        !quickFixMenu
      ) {
        playTypingSound(e.repeat, 'type');
        if (!e.repeat) onRecordKeystrokeRef.current();
        if (/[A-Za-z0-9_$.\/[\]<:!#@*+>-]/.test(e.key)) {
          const isImmediateTrigger =
            e.key === '!' ||
            e.key === '.' ||
            e.key === '<' ||
            e.key === ':' ||
            e.key === '*' ||
            (e.key >= '0' && e.key <= '9');
          if (acTimerRef.current !== null) window.clearTimeout(acTimerRef.current);
          acTimerRef.current = window.setTimeout(() => {
            acTimerRef.current = null;
            const liveView = viewRef.current;
            if (!liveView) return;
            const head = liveView.state.selection.main.head;
            if (!isImmediateTrigger) {
              const line = liveView.state.doc.lineAt(head);
              const lineBefore = line.text.slice(0, head - line.from);
              if (!/[A-Za-z0-9_]{2,}$|[!.<:*\/[\]-]$/.test(lineBefore)) {
                return;
              }
            }
            updateAutocompleteAt(liveView.state.doc.toString(), head, false);
          }, isImmediateTrigger ? 40 : 180);
        } else if (e.key === ' ' || e.key === ';' || e.key === ',') {
          if (acTimerRef.current !== null) {
            window.clearTimeout(acTimerRef.current);
            acTimerRef.current = null;
          }
        }
        return;
      }

      const key = e.key.toLowerCase();
      const isFunctionKey = e.key.length >= 2 && e.key[0] === 'F' && e.key.charCodeAt(1) >= 48 && e.key.charCodeAt(1) <= 57;

      const pressedCombo = mod || e.altKey || isFunctionKey ? eventToKeyCombo(e.nativeEvent) : '';
      const matchesAction = (id: AppSettings['keybindings'][number]['id'], fallback: string) => {
        if (!pressedCombo) return false;
        const kbs = settingsRef.current.keybindings;
        if (keybindingMapCacheRef.current.source !== kbs) {
          const byCombo = new Map<string, AppSettings['keybindings'][number]['id']>();
          const boundIds = new Set<AppSettings['keybindings'][number]['id']>();
          for (let i = 0; i < kbs.length; i++) {
            const kb = kbs[i];
            boundIds.add(kb.id);
            const norm = normalizeKeyCombo(kb.keys);
            if (norm && !byCombo.has(norm)) byCombo.set(norm, kb.id);
          }
          keybindingMapCacheRef.current = { source: kbs, byCombo, boundIds };
        }
        const { byCombo, boundIds } = keybindingMapCacheRef.current;
        const owner = byCombo.get(pressedCombo);
        if (owner) return owner === id;
        return !boundIds.has(id) && normalizeKeyCombo(fallback) === pressedCombo;
      };

      // Dynamic Zoom shortcuts
      if (matchesAction('zoomIn', 'ctrl+=')) {
        e.preventDefault();
        onAdjustZoomRef.current(0.1);
        return;
      }
      if (matchesAction('zoomOut', 'ctrl+-')) {
        e.preventDefault();
        onAdjustZoomRef.current(-0.1);
        return;
      }
      if (matchesAction('zoomReset', 'ctrl+0')) {
        e.preventDefault();
        onAdjustZoomRef.current('reset');
        return;
      }

      // Code Folding shortcuts (handles both e.code and shifted '{' / '}' keys across layouts)
      const isLeftBracket = e.code === 'BracketLeft' || e.key === '[' || e.key === '{';
      const isRightBracket = e.code === 'BracketRight' || e.key === ']' || e.key === '}';
      if (mod && e.shiftKey && !e.altKey && isLeftBracket) {
        e.preventDefault();
        e.stopPropagation();
        foldCode(view);
        return;
      }
      if (mod && e.shiftKey && !e.altKey && isRightBracket) {
        e.preventDefault();
        e.stopPropagation();
        unfoldCode(view);
        return;
      }
      if (mod && e.altKey && !e.shiftKey && isLeftBracket) {
        e.preventDefault();
        e.stopPropagation();
        foldAll(view);
        return;
      }
      if (mod && e.altKey && !e.shiftKey && isRightBracket) {
        e.preventDefault();
        e.stopPropagation();
        unfoldAll(view);
        return;
      }

      // Dynamic Find & Replace inside editor
      if (matchesAction('findInFile', 'ctrl+f')) {
        e.preventDefault();
        e.stopPropagation();
        const sel = view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to);
        if (sel && !sel.includes('\n')) setSearchInput(sel);
        setSearchOpen(true);
        setSearchFocusSignal((s) => s + 1);
        return;
      }
      if (matchesAction('replaceInFile', 'ctrl+h')) {
        e.preventDefault();
        e.stopPropagation();
        setSearchOpen(true);
        setReplaceOpen(true);
        setSearchFocusSignal((s) => s + 1);
        return;
      }

      // Dynamic Go to Definition (default F12)
      if (matchesAction('goToDefinition', 'f12')) {
        e.preventDefault();
        e.stopPropagation();
        const head = view.state.selection.main.head;
        const line = view.state.doc.lineAt(head);
        const ident = getIdentifierAtOffset(line.text, head - line.from);
        void handleLspJumpToDefinition(head, ident?.name);
        return;
      }

      // Dynamic Rename Symbol (default F2)
      if (matchesAction('renameSymbol', 'f2')) {
        e.preventDefault();
        e.stopPropagation();
        openRenameAtCursor();
        return;
      }

      // Never let Ctrl+? (Ctrl+Shift+/) fall through to CM6's Mod-/ comment toggle
      if (mod && !e.altKey && (e.key === '?' || (e.shiftKey && (e.key === '/' || e.code === 'Slash')))) {
        e.preventDefault();
        return;
      }

      // Ctrl+Space manual autocomplete
      if (mod && e.code === 'Space') {
        e.preventDefault();
        updateAutocompleteAt(view.state.doc.toString(), view.state.selection.main.head, true);
        return;
      }

      // Dynamic Quick Fix (default Ctrl+.)
      if (matchesAction('quickFix', 'ctrl+.')) {
        e.preventDefault();
        e.stopPropagation();
        const docStr = view.state.doc.toString();
        const head = view.state.selection.main.head;
        const ln = view.state.doc.lineAt(head).number;
        const fixes = getQuickFixesAtLine(docStr, head, ln, file.language, diagnostics, filesRef.current);
        if (fixes.length === 0) {
          onStatusToastRef.current('No quick fixes available on this line');
          setQuickFixMenu(null);
          return;
        }
        const coords = getCoordsRelativeToContainer(head);
        setAutocomplete(null);
        setQuickFixMenu({ actions: fixes, selectedIdx: 0, left: coords.left, top: coords.top });
        return;
      }

      // Active Quick Fix menu navigation
      if (quickFixMenu && quickFixMenu.actions.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setQuickFixMenu((p) => (p ? { ...p, selectedIdx: (p.selectedIdx + 1) % p.actions.length } : null));
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setQuickFixMenu((p) =>
            p ? { ...p, selectedIdx: (p.selectedIdx - 1 + p.actions.length) % p.actions.length } : null
          );
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          applyQuickFix(quickFixMenu.actions[quickFixMenu.selectedIdx]);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setQuickFixMenu(null);
          return;
        }
      }

      // Active Autocomplete menu navigation
      if (autocomplete && autocompleteItems.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          e.stopPropagation();
          setAutocomplete((p) => (p ? { ...p, selectedIdx: (p.selectedIdx + 1) % autocompleteItems.length } : null));
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopPropagation();
          setAutocomplete((p) =>
            p ? { ...p, selectedIdx: (p.selectedIdx - 1 + autocompleteItems.length) % autocompleteItems.length } : null
          );
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          e.stopPropagation();
          const chosen = autocompleteItems[Math.min(autocomplete.selectedIdx, autocompleteItems.length - 1)];
          if (chosen) applyAutocompleteItem(chosen);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setAutocomplete(null);
          return;
        }
      }

      if (e.key === 'Escape' && lspHoverCard) {
        setLspHoverCard(null);
      }

      // Typing sounds
      if (e.key === 'Backspace' || e.key === 'Delete') {
        playTypingSound(e.repeat, 'delete');
      } else if (e.key === 'Enter') {
        playTypingSound(e.repeat, 'enter');
      } else if (!mod && !e.altKey && e.key.length === 1) {
        playTypingSound(e.repeat, 'type');
        if (!e.repeat) onRecordKeystrokeRef.current();
      }

      // Ctrl+C in Visual / Visual-Line copies the active Vim selection cleanly (fold-aware)
      if (
        mod &&
        !e.shiftKey &&
        !e.altKey &&
        key === 'c' &&
        (vimRef.current.subMode === 'visual' || vimRef.current.subMode === 'visual_line')
      ) {
        e.preventDefault();
        e.stopPropagation();
        const docStr = view.state.doc.toString();
        const clampedCur = Math.max(0, Math.min(cursorRef.current, docStr.length));
        let copied = '';
        if (vimRef.current.subMode === 'visual_line') {
          const anchorPos = Math.max(0, Math.min(vimRef.current.anchor ?? clampedCur, docStr.length));
          const expanded = expandLineRangeForFolds(
            view.state,
            view.state.doc.lineAt(anchorPos).number,
            view.state.doc.lineAt(clampedCur).number
          );
          const delRange = getLinewiseDeleteRange(view.state, expanded.startLine, expanded.endLine);
          copied = docStr.slice(delRange.sliceFrom, delRange.sliceTo);
        } else {
          const [selS, selE] = getVisualSelection(
            docStr,
            vimRef.current.subMode,
            vimRef.current.anchor,
            clampedCur
          );
          copied = docStr.slice(selS, selE);
        }
        if (copied) {
          writeToSystemClipboard(copied);
          onStatusToastRef.current(`Copied ${copied.length} chars`);
        }
        return;
      }

      // Never let Vim intercept global IDE chords (Alt+<key>, Ctrl+Shift+<key>)
      const currentVim = vimRef.current;
      const vimInputKey =
        !mod &&
        !e.altKey &&
        currentVim.subMode !== 'insert' &&
        (e.key === 'J' || e.key === 'K')
          ? e.key.toLowerCase()
          : e.key;
      if (
        !e.altKey &&
        !(mod && e.shiftKey) &&
        (currentVim.subMode !== 'insert' || e.key === 'Escape')
      ) {
        const isCurrentVisual =
          currentVim.subMode === 'visual' || currentVim.subMode === 'visual_line';
        const curPos = isCurrentVisual
          ? Math.max(0, Math.min(cursorRef.current, view.state.doc.length))
          : view.state.selection.main.head;
        const prevRegister = currentVim.register;

        // Intercept u / Ctrl+r in Normal mode to use CM6's native undo/redo (zero doc serialization!)
        if (currentVim.subMode === 'normal' && !currentVim.pending && !mod && e.key === 'u') {
          e.preventDefault();
          e.stopPropagation();
          undo(view);
          onStatusToastRef.current('Undo');
          return;
        }
        if (currentVim.subMode === 'normal' && !currentVim.pending && mod && key === 'r') {
          e.preventDefault();
          e.stopPropagation();
          redo(view);
          onStatusToastRef.current('Redo');
          return;
        }

        const recordDocEcho = (docText: string, curPosVal: number) => {
          recordDocEchoEntry(
            pendingDocEchoesRef.current,
            pendingCursorEchoesRef.current,
            docText,
            curPosVal
          );
        };

        const scheduleCursorSync = (nextCur: number) => {
          cursorRef.current = nextCur;
          lastReportedCursorRef.current = nextCur;
          const liveDoc = view.state.doc;
          const safePos = Math.max(0, Math.min(nextCur, liveDoc.length));
          const fastLine = liveDoc.lineAt(safePos);
          const fastPct = liveDoc.lines <= 1 ? 0 : Math.round(((fastLine.number - 1) / (liveDoc.lines - 1)) * 100);
          useEditorStore.getState().setCursorMetrics({
            cursorOffset: safePos,
            row: fastLine.number,
            col: safePos - fastLine.from + 1,
            scrollPct: fastPct,
            lineCount: liveDoc.lines,
            charCount: liveDoc.length,
          });
          if (cursorSyncRafRef.current === null) {
            cursorSyncRafRef.current = window.setTimeout(() => {
              cursorSyncRafRef.current = null;
              const liveView = viewRef.current;
              if (!liveView) return;
              const safeCur = Math.max(0, Math.min(cursorRef.current, liveView.state.doc.length));
              const lineNum = liveView.state.doc.lineAt(safeCur).number;
              const totalLines = Math.max(1, liveView.state.doc.lines);
              const pct = totalLines <= 1 ? 0 : Math.round(((lineNum - 1) / (totalLines - 1)) * 100);
              lastReportedCursorRef.current = safeCur;
              recordCursorEchoEntry(pendingCursorEchoesRef.current, safeCur);
              onCursorChangeRef.current(safeCur, pct);
            }, 250);
          }
        };

        // O(log n) fast path for repeat navigation (j/k/h/l/Arrow* across Normal/Visual/Visual-Line
        // plus Backspace in Normal mode): skips folded blocks, avoids doc.toString() on huge files,
        // and scrolls the moving caret head cleanly into view.
        const fastDir = keyToFastNavDirection(e.key);
        const isNormalBackspace = currentVim.subMode === 'normal' && e.key === 'Backspace';
        if (
          !currentVim.pending &&
          !currentVim.recordingMacro &&
          !mod &&
          !e.altKey &&
          (fastDir !== null || isNormalBackspace)
        ) {
          e.preventDefault();
          e.stopPropagation();
          const doc = view.state.doc;
          const line = doc.lineAt(curPos);
          let nextCur = curPos;
          let nextDesiredCol: number | null = currentVim.desiredCol ?? null;
          let label = e.key;
          if (isNormalBackspace) {
            label = 'BS';
            nextCur = Math.max(0, curPos - 1);
            nextDesiredCol = null;
          } else if (fastDir !== null) {
            label =
              fastDir === 'down' ? 'j' : fastDir === 'up' ? 'k' : fastDir === 'left' ? 'h' : 'l';
            const nav = computeFastNavTarget({
              direction: fastDir,
              curPos,
              curLine: { number: line.number, from: line.from, to: line.to, length: line.length },
              lineCount: doc.lines,
              desiredCol: typeof currentVim.desiredCol === 'number' ? currentVim.desiredCol : null,
              isVisualChar: currentVim.subMode === 'visual',
              getLine: (ln) => {
                const l = doc.line(ln);
                return { number: l.number, from: l.from, to: l.to, length: l.length };
              },
              getFoldedBlockAtLine: (ln) => getFoldedBlockAtLine(view.state, ln),
            });
            nextCur = nav.nextCursor;
            nextDesiredCol = nav.nextDesiredCol;
          }

          const isVisualChar = currentVim.subMode === 'visual';
          const isVisualLine = currentVim.subMode === 'visual_line';
          const selection =
            isVisualChar && currentVim.anchor !== null
              ? (() => {
                  const anchorPos = Math.max(0, Math.min(currentVim.anchor, doc.length));
                  return nextCur >= anchorPos
                    ? EditorSelection.range(anchorPos, Math.min(nextCur + 1, doc.length))
                    : EditorSelection.range(Math.min(anchorPos + 1, doc.length), nextCur);
                })()
              : EditorSelection.cursor(nextCur);

          let visualLinesRange: { fromLine: number; toLine: number } | null = null;
          if (isVisualLine) {
            const anchorPos = Math.max(0, Math.min(currentVim.anchor ?? nextCur, doc.length));
            const expanded = expandLineRangeForFolds(
              view.state,
              doc.lineAt(anchorPos).number,
              doc.lineAt(nextCur).number
            );
            visualLinesRange = { fromLine: expanded.startLine, toLine: expanded.endLine };
          }

          isApplyingExternalRef.current = true;
          view.dispatch({
            selection,
            ...(isVisualLine ? { effects: [setVisualLinesEffect.of(visualLinesRange), EditorView.scrollIntoView(nextCur, { y: 'nearest' })] } : { effects: [EditorView.scrollIntoView(nextCur, { y: 'nearest' })] }),
          });
          isApplyingExternalRef.current = false;
          vimRef.current = { ...currentVim, desiredCol: nextDesiredCol, lastHudKey: label };
          scheduleCursorSync(nextCur);
          return;
        }

        const docStr = view.state.doc.toString();

        // Fold-aware Visual / Visual-Line operators (d, x, c, y, >, <):
        // expand selection across every touched CM6 folded block so V + d deletes ALL folded lines.
        if (
          isCurrentVisual &&
          !mod &&
          !currentVim.pending &&
          (e.key === 'd' || e.key === 'x' || e.key === 'c' || e.key === 'y' || e.key === '>' || e.key === '<')
        ) {
          const anchorPos = Math.max(0, Math.min(currentVim.anchor ?? curPos, docStr.length));
          const anchorLine = view.state.doc.lineAt(anchorPos).number;
          const cursorLine = view.state.doc.lineAt(curPos).number;
          const expanded = expandLineRangeForFolds(view.state, anchorLine, cursorLine);
          if (expanded.hasFolds) {
            e.preventDefault();
            e.stopPropagation();
            const totalLines = expanded.endLine - expanded.startLine + 1;
            const delRange = getLinewiseDeleteRange(view.state, expanded.startLine, expanded.endLine);
            const blockText = docStr.slice(delRange.sliceFrom, delRange.sliceTo);
            writeToSystemClipboard(blockText);

            if (e.key === 'y') {
              const nextCur = expanded.from;
              isApplyingExternalRef.current = true;
              view.dispatch({
                selection: EditorSelection.cursor(nextCur),
                effects: [setVisualLinesEffect.of(null)],
              });
              isApplyingExternalRef.current = false;
              cursorRef.current = nextCur;
              lastReportedCursorRef.current = nextCur;
              const nextVim: VimState = {
                ...currentVim,
                subMode: 'normal',
                anchor: null,
                pending: '',
                desiredCol: null,
                register: blockText,
                registerLinewise: true,
                lastHudKey: 'y',
              };
              vimRef.current = nextVim;
              const yankPct = view.state.doc.lines > 1
                ? Math.round(((view.state.doc.lineAt(nextCur).number - 1) / (view.state.doc.lines - 1)) * 100)
                : 0;
              recordCursorEchoEntry(pendingCursorEchoesRef.current, nextCur);
              onCursorChangeRef.current(nextCur, yankPct);
              onVimChangeRef.current(nextVim);
              onStatusToastRef.current(`Yanked ${totalLines} lines (incl. folded block)`);
              return;
            }

            if (e.key === '>' || e.key === '<') {
              const allLines = docStr.split('\n');
              for (let ln = expanded.startLine; ln <= expanded.endLine; ln++) {
                const idx = ln - 1;
                if (e.key === '>') {
                  if (allLines[idx].length > 0) allLines[idx] = '    ' + allLines[idx];
                } else {
                  allLines[idx] = allLines[idx].replace(/^(?: {1,4}|\t)/, '');
                }
              }
              const nextDoc = allLines.join('\n');
              const diff = computeMinimalChange(docStr, nextDoc);
              const nextCur = Math.max(0, Math.min(expanded.from, nextDoc.length));
              isApplyingExternalRef.current = true;
              view.dispatch({
                ...(diff ? { changes: diff } : {}),
                selection: EditorSelection.cursor(nextCur),
                effects: [
                  setVisualLinesEffect.of(null),
                  EditorView.scrollIntoView(nextCur, { y: 'nearest' }),
                ],
              });
              isApplyingExternalRef.current = false;
              contentRef.current = nextDoc;
              cursorRef.current = nextCur;
              lastReportedCursorRef.current = nextCur;
              const nextVim: VimState = {
                ...currentVim,
                subMode: 'normal',
                anchor: null,
                pending: '',
                desiredCol: null,
                lastHudKey: e.key,
              };
              vimRef.current = nextVim;
              recordDocEcho(nextDoc, nextCur);
              onChangeContentRef.current(nextDoc, nextCur);
              onVimChangeRef.current(nextVim);
              return;
            }

            const replaceFrom = e.key === 'c' ? expanded.from : delRange.from;
            const replaceTo = e.key === 'c' ? expanded.to : delRange.to;
            const nextDoc = docStr.slice(0, replaceFrom) + docStr.slice(replaceTo);
            const nextCur = Math.max(0, Math.min(replaceFrom, nextDoc.length));
            isApplyingExternalRef.current = true;
            view.dispatch({
              changes: { from: replaceFrom, to: replaceTo, insert: '' },
              selection: EditorSelection.cursor(nextCur),
              effects: [
                setVisualLinesEffect.of(null),
                EditorView.scrollIntoView(nextCur, { y: 'nearest' }),
              ],
            });
            isApplyingExternalRef.current = false;
            contentRef.current = nextDoc;
            cursorRef.current = nextCur;
            lastReportedCursorRef.current = nextCur;
            const nextVim: VimState = {
              ...currentVim,
              subMode: e.key === 'c' ? 'insert' : 'normal',
              anchor: null,
              pending: '',
              desiredCol: null,
              register: blockText,
              registerLinewise: true,
              lastHudKey: e.key,
            };
            vimRef.current = nextVim;
            recordDocEcho(nextDoc, nextCur);
            onChangeContentRef.current(nextDoc, nextCur);
            onVimChangeRef.current(nextVim);
            onStatusToastRef.current(
              `${e.key === 'c' ? 'Changed' : 'Deleted'} ${totalLines} lines (incl. folded block)`
            );
            return;
          }
        }

        // Fold-aware Normal-mode dd / yy / cc / D: operate on the ENTIRE folded block like real Neovim
        if (
          currentVim.subMode === 'normal' &&
          !mod &&
          ((currentVim.pending === 'd' && e.key === 'd') ||
            (currentVim.pending === 'y' && e.key === 'y') ||
            (currentVim.pending === 'c' && e.key === 'c') ||
            (!currentVim.pending && e.key === 'D'))
        ) {
          const curLine = view.state.doc.lineAt(curPos);
          const fold = getFoldedBlockAtLine(view.state, curLine.number);
          if (fold) {
            e.preventDefault();
            e.stopPropagation();
            const totalFoldLines = fold.endLine - fold.startLine + 1;
            const isDeleteToEol = !currentVim.pending && e.key === 'D';
            const delFrom = isDeleteToEol ? curPos : fold.from;
            const hasTrailingNl = !isDeleteToEol && fold.to < docStr.length;
            const delTo = isDeleteToEol
              ? fold.to
              : hasTrailingNl
                ? fold.to + 1
                : fold.to;
            const effectiveFrom =
              !isDeleteToEol && !hasTrailingNl && delFrom > 0 ? delFrom - 1 : delFrom;
            const blockText = docStr.slice(delFrom, delTo);
            writeToSystemClipboard(blockText);

            if (e.key === 'y') {
              const nextVim: VimState = {
                ...currentVim,
                pending: '',
                register: blockText,
                registerLinewise: true,
                lastHudKey: 'yy',
              };
              vimRef.current = nextVim;
              onVimChangeRef.current(nextVim);
              onStatusToastRef.current(`Yanked folded block (${totalFoldLines} lines)`);
              return;
            }

            const replaceTo = e.key === 'c' ? fold.to : delTo;
            const replaceFrom = e.key === 'c' ? fold.from : effectiveFrom;
            const nextDoc = docStr.slice(0, replaceFrom) + docStr.slice(replaceTo);
            const nextCur = Math.max(0, Math.min(replaceFrom, nextDoc.length));
            isApplyingExternalRef.current = true;
            view.dispatch({
              changes: { from: replaceFrom, to: replaceTo, insert: '' },
              selection: EditorSelection.cursor(nextCur),
              effects: EditorView.scrollIntoView(nextCur, { y: 'nearest' }),
            });
            isApplyingExternalRef.current = false;
            contentRef.current = nextDoc;
            cursorRef.current = nextCur;
            lastReportedCursorRef.current = nextCur;
            const nextVim: VimState = {
              ...currentVim,
              subMode: e.key === 'c' ? 'insert' : 'normal',
              pending: '',
              register: blockText,
              registerLinewise: !isDeleteToEol,
              lastHudKey: isDeleteToEol ? 'D' : `${e.key}${e.key}`,
            };
            vimRef.current = nextVim;
            recordDocEcho(nextDoc, nextCur);
            onChangeContentRef.current(nextDoc, nextCur);
            onVimChangeRef.current(nextVim);
            onStatusToastRef.current(
              `${e.key === 'c' ? 'Changed' : 'Deleted'} folded block (${totalFoldLines} lines)`
            );
            return;
          }
        }

        const res = handleVimKey(
          vimInputKey,
          mod,
          docStr,
          curPos,
          currentVim,
          customKeymapsRef.current,
          settingsRef.current.leaderKey
        );

        if (res.handled) {
          e.preventDefault();
          e.stopPropagation();

          if (res.vim.register && res.vim.register !== prevRegister) {
            writeToSystemClipboard(res.vim.register);
          }
          if (e.key === 'Escape') setAutocomplete(null);

          const nextDoc = res.text;
          const nextCur = Math.max(0, Math.min(res.cursor, nextDoc.length));
          const isVisualLine = res.vim.subMode === 'visual_line';
          const isVisualChar = res.vim.subMode === 'visual';
          const selection =
            isVisualChar && res.vim.anchor !== null
              ? (() => {
                  const anchorPos = Math.max(0, Math.min(res.vim.anchor, nextDoc.length));
                  return nextCur >= anchorPos
                    ? EditorSelection.range(anchorPos, Math.min(nextCur + 1, nextDoc.length))
                    : EditorSelection.range(Math.min(anchorPos + 1, nextDoc.length), nextCur);
                })()
              : // In normal, insert, and visual_line modes keep CM6 caret on exact nextCur;
                // visual_line renders uniform full-width line highlights via visualLinesDecorations.
                EditorSelection.cursor(nextCur);

          let visualLinesRange: { fromLine: number; toLine: number } | null = null;
          if (isVisualLine) {
            const anchorPos = Math.max(0, Math.min(res.vim.anchor ?? nextCur, nextDoc.length));
            if (nextDoc === docStr) {
              const l1 = view.state.doc.lineAt(anchorPos).number;
              const l2 = view.state.doc.lineAt(nextCur).number;
              const expanded = expandLineRangeForFolds(view.state, l1, l2);
              visualLinesRange = { fromLine: expanded.startLine, toLine: expanded.endLine };
            } else {
              const countLine = (offset: number) => {
                let ln = 1;
                for (let i = 0; i < offset; i++) if (nextDoc.charCodeAt(i) === 10) ln++;
                return ln;
              };
              const l1 = countLine(anchorPos);
              const l2 = countLine(nextCur);
              visualLinesRange = { fromLine: Math.min(l1, l2), toLine: Math.max(l1, l2) };
            }
          }

          isApplyingExternalRef.current = true;
          if (nextDoc !== docStr) {
            const diff = computeMinimalChange(docStr, nextDoc);
            view.dispatch({
              ...(diff ? { changes: diff } : {}),
              selection,
              effects: [
                setVisualLinesEffect.of(visualLinesRange),
                EditorView.scrollIntoView(nextCur, { y: 'nearest' }),
              ],
            });
            contentRef.current = nextDoc;
            cursorRef.current = nextCur;
            lastReportedCursorRef.current = nextCur;
            recordDocEcho(nextDoc, nextCur);
            onChangeContentRef.current(nextDoc, nextCur);
          } else {
            view.dispatch({
              selection,
              effects: [
                setVisualLinesEffect.of(visualLinesRange),
                EditorView.scrollIntoView(nextCur, { y: 'nearest' }),
              ],
            });
            scheduleCursorSync(nextCur);
          }
          isApplyingExternalRef.current = false;
          vimRef.current = res.vim;
          const isSimpleMotion =
            !mod &&
            !e.altKey &&
            ['h', 'j', 'k', 'l', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(vimInputKey);
          if (!isSimpleMotion) onVimChangeRef.current(res.vim);

          if (res.openCommandDock) onOpenCommandDockRef.current();
          if (res.openSearchPrompt) {
            setSearchOpen(true);
            setSearchFocusSignal((s) => s + 1);
          }
          if (res.dispatchCommand) onDispatchCommandRef.current(res.dispatchCommand);

          if (res.jumpWikilinkUnderCursor) {
            const hit = wikilinksRef.current.find((w) => nextCur >= w.start && w.end >= nextCur);
            if (hit) {
              onOpenWikilinkRef.current(hit.target);
            } else {
              const ident = getIdentifierAtOffset(nextDoc, nextCur);
              if (ident) void handleLspJumpToDefinition(nextCur, ident.name);
              else onStatusToastRef.current('No symbol or [[wikilink]] under cursor');
            }
          }

          if (res.previewWikilinkUnderCursor) {
            const hit = wikilinksRef.current.find((w) => nextCur >= w.start && w.end >= nextCur);
            if (hit && containerRef.current) {
              const rect = containerRef.current.getBoundingClientRect();
              const coords = getCoordsRelativeToContainer(nextCur);
              showPopoverAt(hit.target, rect.left + coords.left, rect.top + coords.top, hit.inComment, true);
            } else {
              const coords = getCoordsRelativeToContainer(nextCur);
              void handleTriggerLspHover(nextCur, coords.left, coords.top).then((shown) => {
                if (!shown) onStatusToastRef.current('No LSP hover info at cursor');
              });
            }
          }

          if (res.foldAction) {
            if (res.foldAction === 'closeAll') foldAll(view);
            else if (res.foldAction === 'openAll') unfoldAll(view);
            else if (res.foldAction === 'close') foldCode(view);
            else if (res.foldAction === 'open') unfoldCode(view);
            else if (!unfoldCode(view)) foldCode(view);
          }

          if (res.statusMessage) onStatusToastRef.current(res.statusMessage);
          return;
        }
      }

      // Live Insert-mode autocomplete trigger (debounced for 98+ WPM bursts so rapid typing
      // never serializes doc.toString() or forces coordsAtPos/getBoundingClientRect reflow mid-word)
      if (currentVim.subMode === 'insert' && !mod && !e.altKey) {
        const isImmediateTrigger =
          e.key === '!' ||
          e.key === '.' ||
          e.key === '<' ||
          e.key === ':' ||
          e.key === '*' ||
          (e.key >= '0' && e.key <= '9');
        if (e.key.length === 1 && /[A-Za-z0-9_$.\/[\]<:!#@*+>-]/.test(e.key)) {
          if (acTimerRef.current !== null) window.clearTimeout(acTimerRef.current);
          acTimerRef.current = window.setTimeout(() => {
            acTimerRef.current = null;
            const liveView = viewRef.current;
            if (!liveView) return;
            const head = liveView.state.selection.main.head;
            // Fast active-line check avoids serializing doc.toString() on single-char bursts
            if (!isImmediateTrigger) {
              const line = liveView.state.doc.lineAt(head);
              const lineBefore = line.text.slice(0, head - line.from);
              if (!/[A-Za-z0-9_]{2,}$|[!.<:*\/[\]-]$/.test(lineBefore)) {
                if (autocomplete) setAutocomplete(null);
                return;
              }
            }
            updateAutocompleteAt(liveView.state.doc.toString(), head, false);
          }, isImmediateTrigger ? 40 : 180);
        } else if (e.key === 'Backspace' && autocomplete) {
          if (acTimerRef.current !== null) window.clearTimeout(acTimerRef.current);
          acTimerRef.current = window.setTimeout(() => {
            acTimerRef.current = null;
            const liveView = viewRef.current;
            if (!liveView) return;
            updateAutocompleteAt(liveView.state.doc.toString(), liveView.state.selection.main.head, false);
          }, 120);
        } else if (e.key === ' ' || e.key === ';' || e.key === ',') {
          if (acTimerRef.current !== null) {
            window.clearTimeout(acTimerRef.current);
            acTimerRef.current = null;
          }
          if (autocomplete) setAutocomplete(null);
        }
      }
    },
    [
      file.language,
      diagnostics,
      quickFixMenu,
      autocomplete,
      autocompleteItems,
      lspHoverCard,
      applyQuickFix,
      applyAutocompleteItem,
      updateAutocompleteAt,
      handleLspJumpToDefinition,
      handleTriggerLspHover,
      openRenameAtCursor,
      getCoordsRelativeToContainer,
      showPopoverAt,
      playTypingSound,
      containerRef,
      viewRef,
      contentRef,
      cursorRef,
      vimRef,
      filesRef,
      settingsRef,
      customKeymapsRef,
      isApplyingExternalRef,
      cursorSyncRafRef,
      lastReportedCursorRef,
      pendingDocEchoesRef,
      pendingCursorEchoesRef,
      wikilinksRef,
      onChangeContentRef,
      onCursorChangeRef,
      onVimChangeRef,
      onOpenWikilinkRef,
      onOpenCommandDockRef,
      onDispatchCommandRef,
      onAdjustZoomRef,
      onStatusToastRef,
      onRecordKeystrokeRef,
      setSearchOpen,
      setReplaceOpen,
      setSearchInput,
      setSearchFocusSignal,
      setAutocomplete,
      setQuickFixMenu,
      setLspHoverCard,
    ]
  );
}
