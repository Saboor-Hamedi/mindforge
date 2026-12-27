/**
 * @file src/features/editor/hooks/useEditorKeydown.ts
 * @description Capture-phase keyboard handler for CodeEditor: IDE chords, Zoom, Find/Replace,
 * F12 Go-to-Definition, Quick Fix (Ctrl+.), Autocomplete navigation, O(1) 120fps CM6
 * Normal-mode j/k/h/l navigation, Modal Neovim engine, and Insert-mode completion triggers.
 * @calledBy src/components/CodeEditor.tsx
 */
import React, { useCallback } from 'react';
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
import { computeMinimalChange } from '../cm6/editorDiff';
import { KeySoundKind } from '../../../utils/soundEngine';
import { getIdentifierAtOffset } from '../../../utils/symbolNav';
import {
  AutocompleteState,
  LspHoverCardState,
  QuickFixMenuState,
} from './useEditorIntelligence';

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
      const key = e.key.toLowerCase();
      const pressedCombo = eventToKeyCombo(e.nativeEvent);
      const matchesAction = (id: AppSettings['keybindings'][number]['id'], fallback: string) => {
        if (!pressedCombo) return false;
        const bound = settingsRef.current.keybindings.find((k) => k.id === id);
        const combo = normalizeKeyCombo(bound ? bound.keys : fallback);
        if (!combo || pressedCombo !== combo) return false;
        const claimedByOther = settingsRef.current.keybindings.some(
          (k) => k.id !== id && normalizeKeyCombo(k.keys) === pressedCombo
        );
        return !claimedByOther;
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
        const ident = getIdentifierAtOffset(view.state.doc.toString(), head);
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

      // Ctrl+C in Visual / Visual-Line copies the active Vim selection cleanly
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
        const [selS, selE] = getVisualSelection(
          docStr,
          vimRef.current.subMode,
          vimRef.current.anchor,
          Math.max(0, Math.min(cursorRef.current, docStr.length))
        );
        const copied = docStr.slice(selS, selE);
        if (copied) {
          writeToSystemClipboard(copied);
          onStatusToastRef.current(`Copied ${copied.length} chars`);
        }
        return;
      }

      // Never let Vim intercept global IDE chords (Alt+<key>, Ctrl+Shift+<key>)
      const currentVim = vimRef.current;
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

        // Ultra-fast O(1) native CM6 path for single-step j / k / h / l / Arrow motions in Normal mode
        if (
          currentVim.subMode === 'normal' &&
          !currentVim.pending &&
          !mod &&
          (e.key === 'j' || e.key === 'k' || e.key === 'h' || e.key === 'l' ||
            e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        ) {
          e.preventDefault();
          e.stopPropagation();
          const doc = view.state.doc;
          const curLine = doc.lineAt(curPos);
          const curCol = curPos - curLine.from;
          let nextCur = curPos;
          let nextWant = currentVim.desiredCol ?? null;

          if (e.key === 'j' || e.key === 'ArrowDown') {
            const want = nextWant ?? curCol;
            nextWant = want;
            if (curLine.number < doc.lines) {
              const targetLine = doc.line(curLine.number + 1);
              const maxCol = Math.max(0, targetLine.length - 1);
              nextCur = targetLine.from + Math.min(want, targetLine.length > 0 ? maxCol : 0);
            }
          } else if (e.key === 'k' || e.key === 'ArrowUp') {
            const want = nextWant ?? curCol;
            nextWant = want;
            if (curLine.number > 1) {
              const targetLine = doc.line(curLine.number - 1);
              const maxCol = Math.max(0, targetLine.length - 1);
              nextCur = targetLine.from + Math.min(want, targetLine.length > 0 ? maxCol : 0);
            }
          } else if (e.key === 'h' || e.key === 'ArrowLeft') {
            nextCur = Math.max(curLine.from, curPos - 1);
            nextWant = nextCur - curLine.from;
          } else if (e.key === 'l' || e.key === 'ArrowRight') {
            const maxPos = curLine.length > 0 ? curLine.to - 1 : curLine.from;
            nextCur = Math.min(maxPos, curPos + 1);
            nextWant = nextCur - curLine.from;
          }

          vimRef.current = { ...currentVim, desiredCol: nextWant };
          if (nextCur !== curPos) {
            isApplyingExternalRef.current = true;
            view.dispatch({
              selection: EditorSelection.cursor(nextCur),
              effects: EditorView.scrollIntoView(nextCur, { y: 'nearest', yMargin: 48 }),
            });
            isApplyingExternalRef.current = false;
            cursorRef.current = nextCur;
            if (cursorSyncRafRef.current === null) {
              cursorSyncRafRef.current = window.requestAnimationFrame(() => {
                cursorSyncRafRef.current = null;
                const liveView = viewRef.current;
                if (!liveView) return;
                const scroller = liveView.scrollDOM;
                const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
                onCursorChangeRef.current(
                  cursorRef.current,
                  Math.round((scroller.scrollTop / maxScroll) * 100)
                );
              });
            }
          }
          return;
        }

        const docStr = view.state.doc.toString();

        // Intercept u / Ctrl+r in Normal mode to use CM6's native undo/redo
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

        const res = handleVimKey(
          e.key,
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
              visualLinesRange = { fromLine: Math.min(l1, l2), toLine: Math.max(l1, l2) };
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
                EditorView.scrollIntoView(nextCur, { y: 'nearest', yMargin: 48 }),
              ],
            });
            contentRef.current = nextDoc;
            cursorRef.current = nextCur;
            onChangeContentRef.current(nextDoc, nextCur);
          } else {
            view.dispatch({
              selection,
              effects: [
                setVisualLinesEffect.of(visualLinesRange),
                EditorView.scrollIntoView(nextCur, { y: 'nearest', yMargin: 48 }),
              ],
            });
            cursorRef.current = nextCur;
            const scroller = view.scrollDOM;
            const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
            onCursorChangeRef.current(nextCur, Math.round((scroller.scrollTop / maxScroll) * 100));
          }
          isApplyingExternalRef.current = false;
          vimRef.current = res.vim;
          onVimChangeRef.current(res.vim);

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

      // Live Insert-mode autocomplete trigger after typing identifier chars / dot / slash
      if (currentVim.subMode === 'insert' && !mod && !e.altKey) {
        if (e.key.length === 1 && /[A-Za-z0-9_$.\/[\]<:-]/.test(e.key)) {
          window.requestAnimationFrame(() => {
            const liveView = viewRef.current;
            if (!liveView) return;
            updateAutocompleteAt(liveView.state.doc.toString(), liveView.state.selection.main.head, false);
          });
        } else if (e.key === 'Backspace' && autocomplete) {
          window.requestAnimationFrame(() => {
            const liveView = viewRef.current;
            if (!liveView) return;
            updateAutocompleteAt(liveView.state.doc.toString(), liveView.state.selection.main.head, false);
          });
        } else if (e.key === ' ' || e.key === ';' || e.key === ',') {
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
