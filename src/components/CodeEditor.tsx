import React, { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bug,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ChevronUp,
  History,
  Link2,
  MessageSquare,
  Play,
  RefreshCw,
  Replace,
  Search,
  X,
} from 'lucide-react';
import {
  AppSettings,
  CodeDiagnostic,
  CompletionItem,
  CustomKeymap,
  FileWithPath,
  LuaDiagnostic,
  SqlDialect,
  ThemePalette,
  WikiLinkMatch,
} from '../types';
import { hexWithAlpha } from '../data/themes';
import { fuzzyScore } from '../utils/wikilinks';
import {
  createWikilinkIndex,
  extractFileWikilinks,
  getLanguageBadge,
  inferLanguageFromName,
  isCursorInComment,
  resolveFileWikilinkFromIndex,
} from '../utils/workspace';
import {
  getTokenColor,
  IncrementalTokenState,
  SyntaxToken,
  tokenizeLinesIncremental,
} from '../utils/syntaxHighlighter';
import {
  getCodeCompletions,
  getQuickFixesAtLine,
  insertAutoImportIntoPython,
  insertAutoImportIntoTsJs,
  QuickFixAction,
} from '../utils/completionEngine';
import { analyzePythonCode, formatPythonCode } from '../utils/pythonEngine';
import { analyzeSqlCode, formatSqlCode } from '../utils/sqlEngine';
import { analyzeSettingsJson, eventToKeyCombo, normalizeKeyCombo } from '../utils/vscodeImport';
import { handleVimKey, VimState } from '../utils/vimEngine';
import { KeySoundKind, soundEngine } from '../utils/soundEngine';
import { CaretCanvas, CaretHandle } from './CaretCanvas';
import { ActivePopoverState, WikilinkPopover } from './WikilinkPopover';
import { DiffHistoryPanel } from './DiffHistoryPanel';
import {
  MultiCursorRange,
  MultiEditOp,
  FoldPlaceholder,
  applyMultiCursorOp,
  buildFoldProjection,
  computeFoldRanges,
  findAllOccurrences,
  findEnclosingFoldStart,
  findNextOccurrence,
  getFoldPlaceholder,
  getTopLevelFoldStarts,
  getWordBoundsAt,
  normalizeMultiRanges,
  realOffsetToViewOffset,
  reconcileFoldedEdit,
  viewOffsetToRealOffset,
} from '../utils/codeFolding';
import { FileSnapshot } from '../utils/fileHistory';
import { getIdentifierAtOffset, SymbolLocation } from '../utils/symbolNav';
import {
  CompletionKind,
} from '../types';
import {
  LspCompletionResultItem,
  requestLspCompletion,
  requestLspDefinition,
  requestLspHover,
  subscribeLspDiagnostics,
  syncLspDocument,
} from '../features/lsp/lspClient';
import { BreadcrumbBar } from '../features/breadcrumb';
import { EditorActionBar } from '../features/editorActions';
import { EditorFindBar } from '../features/editor/EditorFindBar';

interface CodeEditorProps {
  file: FileWithPath;
  files: FileWithPath[];
  settings: AppSettings;
  activePlugins: Set<string>;
  palette: ThemePalette;
  cursor: number;
  vim: VimState;
  customKeymaps: CustomKeymap[];
  luaDiagnostics: LuaDiagnostic[];
  savedContentBaseline: string;
  onChangeContent: (nextContent: string, nextCursor?: number) => void;
  onCursorChange: (nextCursor: number, scrollPct: number) => void;
  onVimChange: (nextVim: VimState) => void;
  onOpenWikilink: (target: string) => void;
  onOpenFileById?: (fileId: string) => void;
  onSplitFile: (file: FileWithPath) => void;
  onOpenCommandDock: () => void;
  onDispatchCommand: (cmd: string) => void;
  onApplyLuaConfig: () => void;
  onRunCodeFile?: () => void;
  onDebugCodeFile?: () => void;
  onChangeSqlDialect?: (dialect: SqlDialect) => void;
  onAdjustZoom: (deltaOrReset: number | 'reset') => void;
  onStatusToast: (msg: string) => void;
  onRecordKeystroke: () => void;
  editorFocusSignal: number;
  breakpoints?: number[];
  debugActiveLine?: number | null;
  onToggleBreakpoint?: (line1Based: number) => void;
  snapshots?: FileSnapshot[];
  onSaveSnapshot?: (label?: string) => void;
  onRestoreSnapshot?: (content: string, label: string) => void;
  onFocusPane?: () => void;
  onGoToDefinition?: (symbolName: string) => void;
  onFindReferences?: (symbolName: string) => void;
  onAskMentorSelection?: (selectedCode: string, startLine: number, endLine: number) => void;
  referencesPeek?: { symbol: string; title: string; items: SymbolLocation[] } | null;
  onCloseReferencesPeek?: () => void;
  onJumpToSymbolLocation?: (loc: SymbolLocation) => void;
  workspaceRootPath?: string | null;
  gutterTests?: Array<{ id: string; name: string; line: number; status: 'idle' | 'running' | 'pass' | 'fail' }>;
  onRunSingleTest?: (testId: string) => void;
}

interface AutocompleteState {
  mode: 'code' | 'wikilink';
  triggerOffset: number;
  query: string;
  selectedIdx: number;
  anchorLine: number;
  anchorCol: number;
  forceManual: boolean;
}

interface SelectionBounds {
  linewise: boolean;
  startLine: number;
  startCol: number;
  endLine: number;
  endCol: number;
}

const CODE_PAD_TOP = 24;
const CODE_PAD_LEFT = 22;

/**
 * Pure O(line) arithmetic caret positioning for non-wrapped monospace code.
 * Zero DOM mutation, zero getComputedStyle, zero forced layout reflow.
 */
function computeFastMonospaceCaret(
  text: string,
  offset: number,
  lineHeight: number,
  charWidth: number,
  tabSize: number,
  scrollLeft: number,
  scrollTop: number
): { x: number; y: number; contentX: number; contentY: number } {
  const clamped = Math.max(0, Math.min(offset, text.length));
  let lineIdx = 0;
  let lineStart = 0;
  for (let i = 0; i < clamped; i++) {
    if (text.charCodeAt(i) === 10) {
      lineIdx++;
      lineStart = i + 1;
    }
  }
  let visualCol = 0;
  const ts = Math.max(1, tabSize);
  for (let i = lineStart; i < clamped; i++) {
    if (text.charCodeAt(i) === 9) {
      visualCol += ts - (visualCol % ts);
    } else {
      visualCol += 1;
    }
  }
  const contentX = CODE_PAD_LEFT + visualCol * charWidth;
  const contentY = CODE_PAD_TOP + lineIdx * lineHeight;
  return {
    x: contentX - scrollLeft,
    y: contentY - scrollTop,
    contentX,
    contentY,
  };
}

function visualColForRawCol(line: string, rawCol: number, tabSize: number): number {
  const limit = Math.max(0, Math.min(rawCol, line.length));
  const ts = Math.max(1, tabSize);
  let col = 0;
  for (let i = 0; i < limit; i++) {
    if (line.charCodeAt(i) === 9) col += ts - (col % ts);
    else col += 1;
  }
  return col;
}

const AUTO_PAIR_MAP: Record<string, string> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  "'": "'",
};

const CLOSING_CHARS = new Set([')', ']', '}', '"', "'"]);

function findMatchingBracket(
  text: string,
  cursor: number,
  isBlockMode: boolean
): { open: number; close: number } | null {
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const rev: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

  const probe = (idx: number): { open: number; close: number } | null => {
    const ch = text[idx];
    if (!ch) return null;
    if (pairs[ch]) {
      const target = pairs[ch];
      let depth = 1;
      for (let i = idx + 1; i < text.length && i - idx < 4000; i++) {
        if (text[i] === ch) depth++;
        else if (text[i] === target) {
          depth--;
          if (depth === 0) return { open: idx, close: i };
        }
      }
    } else if (rev[ch]) {
      const target = rev[ch];
      let depth = 1;
      for (let i = idx - 1; i >= 0 && idx - i < 4000; i--) {
        if (text[i] === ch) depth++;
        else if (text[i] === target) {
          depth--;
          if (depth === 0) return { open: i, close: idx };
        }
      }
    }
    return null;
  };

  if (isBlockMode) return probe(cursor);
  return probe(cursor) ?? (cursor > 0 ? probe(cursor - 1) : null);
}

const KIND_BADGE: Record<CompletionItem['kind'], { letter: string; color: string }> = {
  keyword: { letter: 'K', color: '#C084FC' },
  function: { letter: 'f', color: '#60A5FA' },
  class: { letter: 'C', color: '#F59E0B' },
  method: { letter: 'm', color: '#38BDF8' },
  module: { letter: 'M', color: '#4ADE80' },
  variable: { letter: 'v', color: '#FB7185' },
  type: { letter: 'T', color: '#2DD4BF' },
  snippet: { letter: 'S', color: '#FACC15' },
  property: { letter: 'p', color: '#A78BFA' },
  wikilink: { letter: 'L', color: '#F43F5E' },
};

let caretMirrorEl: HTMLDivElement | null = null;
let lastCaretMeasureCache: {
  value: string;
  offset: number;
  width: number;
  fontFamily: string;
  fontSize: string;
  tabSize: string;
  whiteSpace: string;
  contentX: number;
  contentY: number;
} | null = null;

function measureWrappedTextareaCaret(
  ta: HTMLTextAreaElement,
  offset: number
): { x: number; y: number } {
  if (typeof document === 'undefined') return { x: CODE_PAD_LEFT, y: CODE_PAD_TOP };
  const clamped = Math.max(0, Math.min(offset, ta.value.length));
  const cs = window.getComputedStyle(ta);
  const w = ta.clientWidth;
  if (
    lastCaretMeasureCache &&
    lastCaretMeasureCache.value === ta.value &&
    lastCaretMeasureCache.offset === clamped &&
    lastCaretMeasureCache.width === w &&
    lastCaretMeasureCache.fontFamily === cs.fontFamily &&
    lastCaretMeasureCache.fontSize === cs.fontSize &&
    lastCaretMeasureCache.tabSize === cs.tabSize &&
    lastCaretMeasureCache.whiteSpace === cs.whiteSpace
  ) {
    return {
      x: lastCaretMeasureCache.contentX - ta.scrollLeft,
      y: lastCaretMeasureCache.contentY - ta.scrollTop,
    };
  }

  if (!caretMirrorEl) {
    caretMirrorEl = document.createElement('div');
    caretMirrorEl.setAttribute('aria-hidden', 'true');
    caretMirrorEl.style.position = 'fixed';
    caretMirrorEl.style.top = '-9999px';
    caretMirrorEl.style.left = '-9999px';
    caretMirrorEl.style.visibility = 'hidden';
    caretMirrorEl.style.pointerEvents = 'none';
    document.body.appendChild(caretMirrorEl);
  }

  const mirror = caretMirrorEl;
  mirror.style.boxSizing = cs.boxSizing;
  mirror.style.width = `${w}px`;
  mirror.style.fontFamily = cs.fontFamily;
  mirror.style.fontSize = cs.fontSize;
  mirror.style.fontWeight = cs.fontWeight;
  mirror.style.fontStyle = cs.fontStyle;
  mirror.style.letterSpacing = cs.letterSpacing;
  mirror.style.lineHeight = cs.lineHeight;
  mirror.style.paddingTop = cs.paddingTop;
  mirror.style.paddingRight = cs.paddingRight;
  mirror.style.paddingBottom = cs.paddingBottom;
  mirror.style.paddingLeft = cs.paddingLeft;
  mirror.style.tabSize = cs.tabSize;
  mirror.style.whiteSpace = cs.whiteSpace;
  mirror.style.wordBreak = cs.wordBreak;
  mirror.style.overflowWrap = cs.overflowWrap;

  const beforeText = ta.value.slice(0, clamped);
  const marker = document.createElement('span');
  marker.style.display = 'inline-block';
  marker.style.width = '0px';
  marker.style.height = cs.lineHeight;
  marker.style.lineHeight = cs.lineHeight;
  marker.style.verticalAlign = 'top';
  marker.textContent = '\u200B';

  mirror.textContent = beforeText;
  mirror.appendChild(marker);

  const contentX = marker.offsetLeft;
  const contentY = marker.offsetTop;
  lastCaretMeasureCache = {
    value: ta.value,
    offset: clamped,
    width: w,
    fontFamily: cs.fontFamily,
    fontSize: cs.fontSize,
    tabSize: cs.tabSize,
    whiteSpace: cs.whiteSpace,
    contentX,
    contentY,
  };

  return {
    x: contentX - ta.scrollLeft,
    y: contentY - ta.scrollTop,
  };
}

function computeSelectionBounds(
  text: string,
  lowOffset: number,
  highOffset: number,
  linewise: boolean,
  inclusiveEnd: boolean
): SelectionBounds | null {
  const low = Math.max(0, Math.min(lowOffset, text.length));
  const high = Math.max(0, Math.min(highOffset, text.length));
  if (!linewise && !inclusiveEnd && low === high) return null;

  const beforeLow = text.slice(0, low).split('\n');
  const beforeHigh = text.slice(0, high).split('\n');
  const startLine = beforeLow.length - 1;
  const startCol = beforeLow[beforeLow.length - 1].length;
  const endLine = beforeHigh.length - 1;
  const endCol = beforeHigh[beforeHigh.length - 1].length + (inclusiveEnd ? 1 : 0);

  return { linewise, startLine, startCol, endLine, endCol };
}

interface MultiLineSlice {
  startCol: number;
  endCol: number;
  caretCol: number;
}

interface SearchMatchSlice {
  colStart: number;
  colEnd: number;
  isActive: boolean;
}

interface BreadcrumbSymbol {
  name: string;
  kind: 'class' | 'fn' | 'type' | 'table' | 'heading';
  line: number; // 0-based
  indent: number;
}

const EMPTY_MULTI_SLICES: MultiLineSlice[] = [];
const EMPTY_SEARCH_SLICES: SearchMatchSlice[] = [];

/**
 * Write text reliably to the OS system clipboard so users can paste outside MF IDE.
 * Uses `navigator.clipboard.writeText` first and falls back to a hidden `<textarea>`
 * + `document.execCommand('copy')` (works in WebView2/Tauri & non-HTTPS contexts).
 */
function writeToSystemClipboard(text: string): void {
  if (!text) return;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {
        fallbackExecCopy(text);
      });
      return;
    }
  } catch {
    // fall through to execCommand fallback
  }
  fallbackExecCopy(text);
}

function fallbackExecCopy(text: string): void {
  if (typeof document === 'undefined') return;
  try {
    const tmp = document.createElement('textarea');
    tmp.value = text;
    tmp.setAttribute('readonly', '');
    tmp.style.position = 'fixed';
    tmp.style.left = '-9999px';
    tmp.style.top = '-9999px';
    tmp.style.opacity = '0';
    document.body.appendChild(tmp);
    tmp.select();
    document.execCommand('copy');
    document.body.removeChild(tmp);
  } catch {
    // ignore clipboard errors
  }
}

const VIRTUALIZE_THRESHOLD = 80;
const VIRTUALIZE_OVERSCAN = 18;

function extractBreadcrumbSymbols(lines: string[], language: FileWithPath['language']): BreadcrumbSymbol[] {
  const out: BreadcrumbSymbol[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trimStart();
    if (!trimmed) continue;
    const indent = raw.length - trimmed.length;

    if (language === 'python') {
      const cls = trimmed.match(/^class\s+([A-Za-z_]\w*)/);
      if (cls) {
        out.push({ name: cls[1], kind: 'class', line: i, indent });
        continue;
      }
      const fn = trimmed.match(/^(?:async\s+)?def\s+([A-Za-z_]\w*)/);
      if (fn) {
        out.push({ name: fn[1], kind: 'fn', line: i, indent });
      }
    } else if (language === 'typescript' || language === 'javascript') {
      const cls = trimmed.match(/^(?:export\s+)?(?:abstract\s+)?class\s+([A-Za-z_$]\w*)/);
      if (cls) {
        out.push({ name: cls[1], kind: 'class', line: i, indent });
        continue;
      }
      const typ = trimmed.match(/^(?:export\s+)?(?:interface|type|enum)\s+([A-Za-z_$]\w*)/);
      if (typ) {
        out.push({ name: typ[1], kind: 'type', line: i, indent });
        continue;
      }
      const fn = trimmed.match(
        /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$]\w*)|^(?:export\s+)?const\s+([A-Za-z_$]\w*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$]\w*)\s*=>/
      );
      if (fn) {
        out.push({ name: fn[1] || fn[2], kind: 'fn', line: i, indent });
      }
    } else if (language === 'sql') {
      const tbl = trimmed.match(/^CREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMP\s+|TEMPORARY\s+)?(?:TABLE|VIEW|FUNCTION|PROCEDURE|SEQUENCE)\s+(?:IF\s+NOT\s+EXISTS\s+)?["`]?([A-Za-z_][\w.]*)/i);
      if (tbl) {
        out.push({ name: tbl[1], kind: 'table', line: i, indent });
      }
    } else if (language === 'rust') {
      const st = trimmed.match(/^(?:pub\s+)?(?:struct|enum|trait|impl)\s+([A-Za-z_]\w*)/);
      if (st) {
        out.push({ name: st[1], kind: 'type', line: i, indent });
        continue;
      }
      const fn = trimmed.match(/^(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/);
      if (fn) {
        out.push({ name: fn[1], kind: 'fn', line: i, indent });
      }
    } else if (language === 'lua') {
      const fn = trimmed.match(/^(?:local\s+)?function\s+([A-Za-z_][\w.:]*)/);
      if (fn) {
        out.push({ name: fn[1], kind: 'fn', line: i, indent });
      }
    } else if (language === 'markdown') {
      const hd = trimmed.match(/^(#{1,3})\s+(.+)/);
      if (hd) {
        out.push({ name: hd[2].trim(), kind: 'heading', line: i, indent: (hd[1].length - 1) * 2 });
      }
    }
  }
  return out;
}

/* ── MEMOIZED SINGLE CODE LINE FOR ZERO-JANK 120FPS TYPING & SELECTION ── */
interface CodeLineRowProps {
  realLineIdx: number;
  tokens: SyntaxToken[];
  rawLine: string;
  lineHeight: number;
  charWidth: number;
  tabSize: number;
  wordWrap: boolean;
  isActive: boolean;
  isDebugLine: boolean;
  foldedHiddenCount: number;
  foldPlaceholder?: FoldPlaceholder | null;
  multiSlices: MultiLineSlice[];
  searchSlices: SearchMatchSlice[];
  highlightActiveLine: boolean;
  dimInactive: boolean;
  showIndentGuides: boolean;
  highlightTodos: boolean;
  bracketCols: number[];
  diagSeverity?: 'error' | 'warning' | 'info' | null;
  diagMessage?: string | null;
  diagSymbol?: string | null;
  diagUnused?: boolean;
  selStartCol: number;
  selEndCol: number;
  selFullLine: boolean;
  selectionBg: string;
  palette: ThemePalette;
  resolvedWikiSet: Set<string>;
}

const MemoizedCodeLine = React.memo<CodeLineRowProps>(
  ({
    realLineIdx,
    tokens,
    rawLine,
    lineHeight,
    charWidth,
    tabSize,
    wordWrap,
    isActive,
    isDebugLine,
    foldedHiddenCount,
    foldPlaceholder = null,
    multiSlices,
    searchSlices,
    highlightActiveLine,
    dimInactive,
    showIndentGuides,
    highlightTodos,
    bracketCols,
    diagSeverity = null,
    diagMessage = null,
    diagSymbol = null,
    diagUnused = false,
    selStartCol,
    selEndCol,
    selFullLine,
    selectionBg,
    palette,
    resolvedWikiSet,
  }) => {
    let leadingSpaces = 0;
    if (showIndentGuides) {
      while (leadingSpaces < rawLine.length && rawLine.charCodeAt(leadingSpaces) === 32) {
        leadingSpaces++;
      }
    }
    const guideCount = showIndentGuides ? Math.floor(leadingSpaces / Math.max(2, tabSize)) : 0;
    const hasSel = selFullLine || (selStartCol >= 0 && selEndCol > selStartCol);

    const visualStart = hasSel && !selFullLine ? visualColForRawCol(rawLine, selStartCol, tabSize) : 0;
    const visualEnd =
      hasSel && !selFullLine
        ? selEndCol > rawLine.length
          ? visualColForRawCol(rawLine, rawLine.length, tabSize) + (selEndCol - rawLine.length)
          : visualColForRawCol(rawLine, selEndCol, tabSize)
        : 0;

    return (
      <div
        data-code-line={realLineIdx}
        className="relative"
        style={{
          height: wordWrap ? undefined : `${lineHeight}px`,
          minHeight: `${lineHeight}px`,
          lineHeight: `${lineHeight}px`,
          opacity: dimInactive ? 0.34 : 1,
          transition: dimInactive ? 'opacity 140ms ease' : undefined,
        }}
      >
        {/* Active Python Debugger Execution Line Highlight */}
        {isDebugLine && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0"
            style={{
              left: `${-CODE_PAD_LEFT}px`,
              right: '-48px',
              backgroundColor: 'rgba(245, 158, 11, 0.16)',
              boxShadow: 'inset 0 1px 0 rgba(245, 158, 11, 0.34), inset 0 -1px 0 rgba(245, 158, 11, 0.34)',
            }}
          />
        )}

        {/* Seamless Full-Width Active Line Highlight (controlled by editor.renderLineHighlight / vim.opt.cursorline) */}
        {!selFullLine && !isDebugLine && isActive && highlightActiveLine && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0"
            style={{
              left: `${-CODE_PAD_LEFT}px`,
              right: '-48px',
              backgroundColor: hexWithAlpha(palette.surface, 0.52),
            }}
          />
        )}

        {/* Seamless Full-Line Visual Selection (renders strictly BEHIND text) */}
        {selFullLine && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 z-0"
            style={{
              left: `${-CODE_PAD_LEFT}px`,
              right: '-48px',
              backgroundColor: selectionBg,
            }}
          />
        )}

        {/* Unified Crisp Character Selection Layer (renders strictly BEHIND text) */}
        {hasSel && !selFullLine && visualEnd > visualStart && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 z-0"
            style={{
              left: `${visualStart * charWidth}px`,
              width: `${Math.max(1, visualEnd - visualStart) * charWidth}px`,
              backgroundColor: selectionBg,
            }}
          />
        )}

        {/* Crisp Vertical Indent Guides */}
        {guideCount > 0 &&
          Array.from({ length: guideCount }).map((_, g) => (
            <span
              key={g}
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 w-px"
              style={{
                left: `${g * tabSize * charWidth + 0.5}px`,
                backgroundColor: hexWithAlpha(palette.border, 0.45),
              }}
            />
          ))}

        {/* Subtle 2px Matching Bracket Underline */}
        {bracketCols.map((col) => {
          const vCol = visualColForRawCol(rawLine, col, tabSize);
          return (
            <span
              key={`br_${col}`}
              aria-hidden="true"
              className="pointer-events-none absolute bottom-[2px] h-[2px] rounded-full"
              style={{
                left: `${vCol * charWidth}px`,
                width: `${charWidth}px`,
                backgroundColor: hexWithAlpha(palette.highlight, 0.85),
              }}
            />
          );
        })}

        {/* Live In-Editor Find Match Highlights */}
        {searchSlices.length > 0 &&
          searchSlices.map((m, idx) => {
            const vStart = visualColForRawCol(rawLine, m.colStart, tabSize);
            const vEnd = visualColForRawCol(rawLine, m.colEnd, tabSize);
            if (vEnd <= vStart) return null;
            return (
              <span
                key={`sm_${idx}`}
                aria-hidden="true"
                className="pointer-events-none absolute rounded-[2px]"
                style={{
                  left: `${vStart * charWidth}px`,
                  width: `${Math.max(1, vEnd - vStart) * charWidth}px`,
                  top: '1px',
                  bottom: '1px',
                  backgroundColor: m.isActive
                    ? hexWithAlpha(palette.accent, palette.isLight ? 0.36 : 0.45)
                    : hexWithAlpha('#F59E0B', palette.isLight ? 0.24 : 0.28),
                  boxShadow: m.isActive ? `inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.9)}` : undefined,
                }}
              />
            );
          })}

        {/* Multi-Cursor Secondary Selections & Carets */}
        {multiSlices.length > 0 &&
          multiSlices.map((sl, idx) => {
            const vStart = visualColForRawCol(rawLine, sl.startCol, tabSize);
            const vEnd = visualColForRawCol(rawLine, sl.endCol, tabSize);
            const vCaret = visualColForRawCol(rawLine, sl.caretCol, tabSize);
            return (
              <React.Fragment key={`mc_${idx}`}>
                {vEnd > vStart && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 bottom-0"
                    style={{
                      left: `${vStart * charWidth}px`,
                      width: `${Math.max(1, vEnd - vStart) * charWidth}px`,
                      backgroundColor: hexWithAlpha(palette.accent, palette.isLight ? 0.24 : 0.34),
                    }}
                  />
                )}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-[2px] bottom-[2px] w-[2px] rounded-full"
                  style={{
                    left: `${vCaret * charWidth}px`,
                    backgroundColor: palette.accent,
                    boxShadow: `0 0 6px ${hexWithAlpha(palette.accent, 0.55)}`,
                  }}
                />
              </React.Fragment>
            );
          })}

        {/* Strict 400 normal weight/style on all spans; targeted token underline instead of noisy full-line underline */}
        <span
          className="relative z-[1]"
          style={diagUnused ? { opacity: 0.54 } : undefined}
        >
        {tokens.length === 0 ? (
          '\u200B'
        ) : (() => {
          const diagColor =
            diagSeverity === 'error'
              ? '#FB7185'
              : diagSeverity === 'warning'
                ? '#F59E0B'
                : diagSeverity === 'info'
                  ? '#38BDF8'
                  : null;
          // Fast-path: skip token findIndex scans when line has no diagnostics
          let underlineIdx = -1;
          if (diagColor) {
            const firstNonWsIdx = tokens.findIndex((t) => t.value.trim().length > 0 && t.kind !== 'comment');
            const symbolIdx = diagSymbol
              ? tokens.findIndex((t) => t.kind !== 'comment' && (t.value === diagSymbol || t.value.includes(diagSymbol)))
              : -1;
            underlineIdx = symbolIdx !== -1 ? symbolIdx : firstNonWsIdx;
          }

          // When folded and the header ends with the opener (e.g. `{`), trim that trailing opener
          // so `{...}` renders as one cohesive pill with zero duplicate `{` and zero caret drift.
          let renderTokens = tokens;
          const mergeTrailingOpener =
            foldedHiddenCount > 0 &&
            foldPlaceholder !== null &&
            foldPlaceholder.replacesTrailingOpener &&
            foldPlaceholder.opener.length > 0;
          if (mergeTrailingOpener && foldPlaceholder) {
            const nextTokens = tokens.slice();
            let trimmedRight = false;
            for (let k = nextTokens.length - 1; k >= 0; k--) {
              const val = nextTokens[k].value;
              const noTrail = val.trimEnd();
              if (!noTrail) {
                nextTokens.pop();
                continue;
              }
              if (noTrail.endsWith(foldPlaceholder.opener)) {
                const sliced = noTrail.slice(0, noTrail.length - foldPlaceholder.opener.length);
                if (sliced) {
                  nextTokens[k] = { ...nextTokens[k], value: sliced };
                } else {
                  nextTokens.pop();
                }
                trimmedRight = true;
              }
              break;
            }
            if (trimmedRight) renderTokens = nextTokens;
          }

          return renderTokens.map((tok, ti) => {
            const underlineStyle: React.CSSProperties | undefined =
              ti === underlineIdx && diagColor
                ? {
                    textDecorationLine: 'underline',
                    textDecorationStyle: 'wavy',
                    textDecorationColor: diagColor,
                    textUnderlineOffset: '3px',
                  }
                : undefined;

            if (tok.kind === 'comment-wikilink' || tok.kind === 'markdown-wikilink') {
              const exists = tok.wikiTarget ? resolvedWikiSet.has(tok.wikiTarget.toLowerCase()) : false;
              return (
                <span
                  key={ti}
                  style={{
                    color: exists ? palette.accent : palette.muted,
                    backgroundColor: exists ? hexWithAlpha(palette.accent, 0.14) : hexWithAlpha(palette.muted, 0.1),
                    textDecoration: 'underline',
                    textDecorationStyle: exists ? 'solid' : 'dashed',
                    textUnderlineOffset: '3px',
                  }}
                >
                  {tok.value}
                </span>
              );
            }

            if (highlightTodos && tok.kind === 'comment' && /\b(TODO|FIXME|NOTE|HACK)\b:?/.test(tok.value)) {
              const parts = tok.value.split(/(\b(?:TODO|FIXME|NOTE|HACK)\b:?)/g);
              return (
                <span key={ti} style={{ color: getTokenColor(tok.kind, palette), opacity: 0.88 }}>
                  {parts.map((part, pi) => {
                    if (/^(TODO|FIXME|NOTE|HACK):?$/.test(part)) {
                      const tagColor =
                        part.startsWith('FIXME') || part.startsWith('HACK')
                          ? '#F43F5E'
                          : part.startsWith('TODO')
                          ? '#F59E0B'
                          : '#38BDF8';
                      return (
                        <span
                          key={pi}
                          style={{
                            color: tagColor,
                            backgroundColor: hexWithAlpha(tagColor, 0.18),
                          }}
                        >
                          {part}
                        </span>
                      );
                    }
                    return <React.Fragment key={pi}>{part}</React.Fragment>;
                  })}
                </span>
              );
            }

            return (
              <span
                key={ti}
                style={{
                  color: getTokenColor(tok.kind, palette),
                  opacity: tok.kind === 'comment' ? 0.78 : 1,
                  ...underlineStyle,
                }}
              >
                {tok.value}
              </span>
            );
          });
        })()}
        </span>

        {/* Neovim-style Inline Virtual-Text Diagnostic (out-of-flow in wordWrap so <pre> height always matches <textarea> 1:1) */}
        {diagMessage && foldedHiddenCount === 0 && (
          <span
            aria-hidden="true"
            className={
              wordWrap
                ? 'pointer-events-none absolute top-0 right-2 max-w-[42%] truncate text-[0.82em] whitespace-nowrap select-none'
                : 'pointer-events-none ml-5 inline-block text-[0.84em] whitespace-pre select-none'
            }
            style={{
              backgroundColor: wordWrap ? hexWithAlpha(palette.bg, 0.86) : undefined,
              paddingLeft: wordWrap ? '6px' : undefined,
              color:
                diagSeverity === 'error'
                  ? hexWithAlpha('#FB7185', 0.82)
                  : diagSeverity === 'warning'
                    ? hexWithAlpha('#F59E0B', 0.76)
                    : hexWithAlpha('#38BDF8', 0.76),
            }}
          >
            ■ {diagMessage}
          </span>
        )}

        {/* Robust Inline Folded Block Summary (e.g. `{...}`, `[...]`, `(...)`, `/* ... *\/` + line count) */}
        {foldedHiddenCount > 0 && (() => {
          const phLabel = foldPlaceholder?.label ?? '...';
          const merged = Boolean(foldPlaceholder?.replacesTrailingOpener && foldPlaceholder.opener.length > 0);
          return (
            <span
              aria-hidden="true"
              className={`${merged ? 'ml-0' : 'ml-1.5'} pointer-events-none inline-flex items-center gap-1.5 align-baseline whitespace-nowrap select-none`}
            >
              <span
                className="rounded-[3px]"
                style={{
                  padding: merged ? '0px 3px 0px 0px' : '0px 5px',
                  backgroundColor: hexWithAlpha(palette.accent, palette.isLight ? 0.14 : 0.18),
                  boxShadow: `inset 0 0 0 1px ${hexWithAlpha(palette.accent, palette.isLight ? 0.34 : 0.38)}`,
                  color: palette.accent,
                  fontWeight: 500,
                }}
              >
                {phLabel}
              </span>
              <span
                className="text-[10px] font-medium tabular-nums"
                style={{
                  color: hexWithAlpha(palette.muted, 0.85),
                  fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
                }}
              >
                {foldedHiddenCount} {foldedHiddenCount === 1 ? 'line' : 'lines'}
              </span>
            </span>
          );
        })()}
      </div>
    );
  }
);

MemoizedCodeLine.displayName = 'MemoizedCodeLine';

interface CodeMinimapProps {
  lines: string[];
  activeLineIdx: number;
  diagnosticsByLine: Map<number, CodeDiagnostic>;
  palette: ThemePalette;
  onJumpToLine: (lineIdx: number) => void;
}

/**
 * Zero-DOM-churn HTML5 Canvas minimap: renders 1,000–50,000+ lines in <0.15ms
 * instead of rebuilding 280 DOM nodes on every keystroke and cursor move.
 */
const MemoizedMinimap = React.memo<CodeMinimapProps>(
  ({ lines, activeLineIdx, diagnosticsByLine, palette, onJumpToLine }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const wrapRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
      const canvas = canvasRef.current;
      const wrap = wrapRef.current;
      if (!canvas || !wrap) return;
      const rect = wrap.getBoundingClientRect();
      const w = Math.max(48, Math.floor(rect.width - 12));
      const h = Math.max(120, Math.floor(rect.height - 16));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const total = lines.length;
      if (total === 0) return;

      const rowPitch = 4;
      const maxSlots = Math.max(1, Math.floor(h / rowPitch));
      const useDownsample = total > maxSlots;
      const mutedFill = hexWithAlpha(palette.muted, 0.34);

      for (let slot = 0; slot < Math.min(total, maxSlots); slot++) {
        const lineIdx = useDownsample ? Math.floor((slot / maxSlots) * total) : slot;
        const raw = lines[lineIdx] ?? '';
        let indent = 0;
        while (indent < raw.length && (raw.charCodeAt(indent) === 32 || raw.charCodeAt(indent) === 9)) {
          indent += raw.charCodeAt(indent) === 9 ? 2 : 1;
        }
        const trimmedLen = raw.length - indent;
        const y = slot * rowPitch;

        if (lineIdx === activeLineIdx || (useDownsample && Math.abs(lineIdx - activeLineIdx) < Math.ceil(total / maxSlots))) {
          ctx.fillStyle = hexWithAlpha(palette.accent, 0.24);
          ctx.fillRect(0, y - 0.5, w, 3.5);
        }

        if (diagnosticsByLine.has(lineIdx)) {
          ctx.fillStyle = '#F43F5E';
          ctx.fillRect(0, y, w, 2);
          continue;
        }

        if (trimmedLen <= 0) continue;
        const x = Math.min(w * 0.4, indent * 1.1);
        const bw = Math.min(w - x, Math.max(4, trimmedLen * 0.85));
        ctx.fillStyle = lineIdx === activeLineIdx ? palette.accent : mutedFill;
        ctx.fillRect(x, y, bw, 2);
      }
    }, [lines, activeLineIdx, diagnosticsByLine, palette.accent, palette.muted]);

    return (
      <div
        ref={wrapRef}
        className="hidden w-16 shrink-0 cursor-pointer overflow-hidden px-1.5 py-2 select-none lg:block"
        style={{
          backgroundColor: 'transparent',
          borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.24)}`,
        }}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
          onJumpToLine(Math.floor(ratio * lines.length));
        }}
        data-tooltip="Click minimap to jump to line"
        data-tooltip-pos="left"
      >
        <canvas ref={canvasRef} className="block" />
      </div>
    );
  }
);

MemoizedMinimap.displayName = 'MemoizedMinimap';

/**
 * Single Unified MINDFORGE Code & Document Editor:
 * - Every file (.lua, .py, .sql, .ts, .js, .css, .md, .json) runs inside ONE unified editor surface.
 * - Subpixel-exact DOM font metrics (auto-refreshed on webfont load) eliminate all cursor/line drift.
 * - Unified selection renderer cleanly paints mouse drags & Vim visual mode with zero overlap.
 */
export const CodeEditor: React.FC<CodeEditorProps> = ({
  file: rawFile,
  files,
  settings,
  activePlugins,
  palette,
  cursor,
  vim,
  customKeymaps,
  luaDiagnostics,
  savedContentBaseline,
  onChangeContent,
  onCursorChange,
  onVimChange,
  onOpenWikilink,
  onOpenFileById,
  onSplitFile,
  onOpenCommandDock,
  onDispatchCommand,
  onApplyLuaConfig,
  onRunCodeFile,
  onDebugCodeFile,
  onChangeSqlDialect,
  onAdjustZoom,
  onStatusToast,
  onRecordKeystroke,
  editorFocusSignal,
  breakpoints,
  debugActiveLine,
  onToggleBreakpoint,
  snapshots,
  onSaveSnapshot,
  onRestoreSnapshot,
  onFocusPane,
  onGoToDefinition,
  onFindReferences: _onFindReferences,
  onAskMentorSelection,
  referencesPeek,
  onCloseReferencesPeek,
  onJumpToSymbolLocation,
  workspaceRootPath = null,
  gutterTests,
  onRunSingleTest,
}) => {
  // HTML <textarea> always normalizes CRLF -> LF; keep file.content strictly LF so offsets & caret never drift upward on Windows!
  const file = useMemo(
    () =>
      rawFile.content.includes('\r')
        ? { ...rawFile, content: rawFile.content.replace(/\r\n?/g, '\n') }
        : rawFile,
    [rawFile]
  );
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const preRef = useRef<HTMLPreElement | null>(null);
  const preContentRef = useRef<HTMLDivElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const gutterContentRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const charMeasureRef = useRef<HTMLSpanElement | null>(null);
  const caretRef = useRef<CaretHandle | null>(null);
  const caretCoordsRef = useRef({ x: CODE_PAD_LEFT, y: CODE_PAD_TOP });
  const caretContentCoordsRef = useRef({ contentX: CODE_PAD_LEFT, contentY: CODE_PAD_TOP });
  const autocompleteListRef = useRef<HTMLDivElement | null>(null);
  const savedAutocompleteScrollTop = useRef<number>(0);
  const acDebounceRef = useRef<number | null>(null);
  const popoverHideTimer = useRef<number | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const scrollPctTimerRef = useRef<number | null>(null);
  const hoverRafRef = useRef<number | null>(null);
  const isMouseDraggingRef = useRef<boolean>(false);
  const prevCursorForScrollRef = useRef<number>(cursor);
  const prevFileIdForScrollRef = useRef<string>('');
  const prevFocusSignalRef = useRef<number>(editorFocusSignal);
  const pendingProgrammaticCursorRef = useRef<number | null>(null);
  const suppressNextSelectOffsetRef = useRef<number | null>(null);
  const lastKeyEventRef = useRef<{ key: string; repeat: boolean }>({ key: '', repeat: false });

  const [focused, setFocused] = useState(false);
  const [quickFixMenu, setQuickFixMenu] = useState<{
    actions: QuickFixAction[];
    selectedIdx: number;
    left: number;
    top: number;
  } | null>(null);

  // Focus the editor textarea on initial load/reload so keys work immediately
  // without showing a misleading fake caret when the DOM isn't actually focused.
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    const active = document.activeElement;
    if (!active || active === document.body || active === document.documentElement) {
      ta.focus({ preventScroll: true });
    }
    setFocused(document.activeElement === ta);
  }, []);
  const [autocomplete, setAutocomplete] = useState<AutocompleteState | null>(null);
  const [autocompleteScrollRev, setAutocompleteScrollRev] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchFocusSignal, setSearchFocusSignal] = useState(0);
  const [searchInput, setSearchInput] = useState('');

  // Listen for global Find / Replace / Close shortcuts (customizable in Settings → Keyboard Shortcuts)
  useEffect(() => {
    const onGlobalFind = (ev: Event) => {
      const detail = (ev as CustomEvent<{ replace?: boolean }>).detail;
      const ta = textareaRef.current;
      if (ta && ta.selectionEnd > ta.selectionStart && ta.selectionEnd - ta.selectionStart < 80) {
        const selText = ta.value.slice(ta.selectionStart, ta.selectionEnd);
        if (selText && !selText.includes('\n')) setSearchInput(selText);
      }
      setSearchOpen(true);
      if (detail?.replace) setReplaceOpen(true);
      setSearchFocusSignal((n) => n + 1);
    };
    const onCloseFind = () => {
      setSearchOpen(false);
      textareaRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener('mindforge:find-in-file', onGlobalFind);
    window.addEventListener('mindforge:close-find-bar', onCloseFind);
    return () => {
      window.removeEventListener('mindforge:find-in-file', onGlobalFind);
      window.removeEventListener('mindforge:close-find-bar', onCloseFind);
    };
  }, []);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replaceInput, setReplaceInput] = useState('');
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  const [searchWholeWord, setSearchWholeWord] = useState(false);
  const [searchRegex, setSearchRegex] = useState(false);
  const [symbolMenuOpen, setSymbolMenuOpen] = useState(false);
  const symbolMenuRef = useRef<HTMLDivElement | null>(null);
  const [popover, setPopover] = useState<ActivePopoverState | null>(null);
  const [containerSize, setContainerSize] = useState({ width: 900, height: 600 });
  const [hoveredCommentLink, setHoveredCommentLink] = useState<WikiLinkMatch | null>(null);
  const [hoveredFoldLine, setHoveredFoldLine] = useState<number | null>(null);
  const [lspHoverCard, setLspHoverCard] = useState<{
    text: string;
    serverId?: string;
    left: number;
    top: number;
  } | null>(null);
  const [lspCompletions, setLspCompletions] = useState<LspCompletionResultItem[]>([]);
  const lspHoverTimerRef = useRef<number | null>(null);
  const [mouseSelection, setMouseSelection] = useState<{ start: number; end: number } | null>(null);
  const [foldedStarts, setFoldedStarts] = useState<Set<number>>(() => new Set());
  const [multiRanges, setMultiRanges] = useState<MultiCursorRange[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const autocompleteBoxRef = useRef<HTMLDivElement | null>(null);

  const effectiveFontSize = Math.round(settings.fontSize * settings.zoomLevel * 10) / 10;
  const lineHeight = Math.round(effectiveFontSize * 1.62);

  // Quantized virtual viewport range for 10,000+ line files (only triggers React update when crossing overscan buffer)
  const [virtualWindow, setVirtualWindow] = useState<{ start: number; end: number }>({
    start: 0,
    end: 120,
  });
  const virtualWindowRef = useRef(virtualWindow);
  virtualWindowRef.current = virtualWindow;
  const lineHeightRef = useRef(lineHeight);
  lineHeightRef.current = lineHeight;
  const containerHeightRef = useRef(containerSize.height);
  containerHeightRef.current = containerSize.height;

  const updateVirtualWindowForScroll = useCallback((top: number) => {
    const lh = Math.max(12, lineHeightRef.current);
    const viewH = Math.max(320, containerHeightRef.current);
    const firstVisible = Math.max(0, Math.floor(Math.max(0, top - CODE_PAD_TOP) / lh));
    const visibleCount = Math.ceil(viewH / lh) + 4;
    const cur = virtualWindowRef.current;
    // Only re-render when scrolled within half an overscan of rendered edge
    const margin = Math.floor(VIRTUALIZE_OVERSCAN / 2);
    if (
      firstVisible < cur.start + margin &&
      cur.start > 0
    ) {
      const nextStart = Math.max(0, firstVisible - VIRTUALIZE_OVERSCAN);
      const nextEnd = firstVisible + visibleCount + VIRTUALIZE_OVERSCAN;
      setVirtualWindow({ start: nextStart, end: nextEnd });
    } else if (firstVisible + visibleCount > cur.end - margin) {
      const nextStart = Math.max(0, firstVisible - VIRTUALIZE_OVERSCAN);
      const nextEnd = firstVisible + visibleCount + VIRTUALIZE_OVERSCAN;
      setVirtualWindow({ start: nextStart, end: nextEnd });
    }
  }, []);

  const applyScrollTransform = useCallback(
    (top: number, left: number) => {
      if (preContentRef.current) {
        preContentRef.current.style.transform = `translate3d(${-left}px, ${-top}px, 0)`;
      }
      if (gutterContentRef.current) {
        gutterContentRef.current.style.transform = `translate3d(0px, ${-top}px, 0)`;
      }
      updateVirtualWindowForScroll(top);
    },
    [updateVirtualWindowForScroll]
  );

  // Defer heavy static analysis & wikilink scans so typing stays < 1ms per keystroke!
  const deferredContent = useDeferredValue(file.content);
  const [charWidth, setCharWidth] = useState<number>(() => effectiveFontSize * 0.6);

  // Measure EXACT DOM monospace glyph width from the live rendered font (re-runs when webfonts finish loading!)
  useLayoutEffect(() => {
    const measure = () => {
      const span = charMeasureRef.current;
      if (!span) return;
      const w = span.getBoundingClientRect().width / 40;
      if (w > 2) setCharWidth(w);
    };
    measure();
    let cancelled = false;
    if (typeof document !== 'undefined' && 'fonts' in document) {
      void document.fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }
    return () => {
      cancelled = true;
    };
  }, [settings.fontFamily, effectiveFontSize]);

  const commentWikilinksEnabled =
    settings.wikilinksInComments && activePlugins.has('mindforge.comment-wikilinks');
  const lines = useMemo(() => file.content.split('\n'), [file.content]);
  const deferredLines = useMemo(() => deferredContent.split('\n'), [deferredContent]);
  const lineDigits = String(Math.max(99, lines.length)).length;
  const effectiveLanguage = useMemo(
    () => (file.language && file.language !== 'text' ? file.language : inferLanguageFromName(file.name)),
    [file.language, file.name]
  );
  const isLuaConfig = file.path.toLowerCase().endsWith('init.lua');
  const isPythonFile = effectiveLanguage === 'python';
  const isSqlFile = effectiveLanguage === 'sql';
  const isRunnableJs = effectiveLanguage === 'javascript' || effectiveLanguage === 'typescript';

  const lineStartOffsets = useMemo(() => {
    const offsets = new Array<number>(lines.length);
    let acc = 0;
    for (let i = 0; i < lines.length; i++) {
      offsets[i] = acc;
      acc += lines[i].length + 1;
    }
    return offsets;
  }, [lines]);

  const foldRanges = useMemo(
    () => computeFoldRanges(deferredLines, effectiveLanguage),
    [deferredLines, effectiveLanguage]
  );
  const foldProjection = useMemo(
    () => buildFoldProjection(file.content, lines, foldRanges, foldedStarts, lineStartOffsets),
    [file.content, lines, foldRanges, foldedStarts, lineStartOffsets]
  );
  const viewCursor = useMemo(
    () => realOffsetToViewOffset(cursor, lines, foldProjection),
    [cursor, lines, foldProjection]
  );
  const breakpointSet = useMemo(() => new Set(breakpoints ?? []), [breakpoints]);
  const testByLine = useMemo(() => {
    const map = new Map<number, { id: string; name: string; line: number; status: 'idle' | 'running' | 'pass' | 'fail' }>();
    for (const t of gutterTests ?? []) {
      map.set(t.line - 1, t);
    }
    return map;
  }, [gutterTests]);

  // Always reserve a centered 18px folding lane (like Neovim signcolumn=yes) so chevrons stay crisp & never shift the gutter
  const gutterExtra =
    (isPythonFile && onToggleBreakpoint ? 14 : 0) +
    (testByLine.size > 0 ? 14 : 0) +
    18;
  const gutterWidth = settings.showLineNumbers
    ? Math.max(60, Math.ceil(lineDigits * charWidth + 24 + gutterExtra))
    : 0;
  const showMinimap = activePlugins.has('wfxr.minimap');
  const showGitGutter = activePlugins.has('lewis6991.gitsigns');
  const showIndentGuides = activePlugins.has('lukas-reineke.indent-blankline');
  const showBracketMatch = activePlugins.has('hiphish.rainbow-delimiters');
  const highlightTodos = activePlugins.has('folke.todo-comments');
  const zenDimActive = Boolean(settings.dimInactiveLines);
  const blackFormatterActive = activePlugins.has('ms-python.black-formatter');
  const sqlToolsActive = activePlugins.has('mtxr.sqltools') || isSqlFile;

  const liveVimCursorRef = useRef<number>(cursor);
  const liveVimStateRef = useRef<VimState>(vim);
  const inFlightVimCursorRef = useRef<number | null>(null);
  const prevPropsCursorRef = useRef<number>(cursor);
  const prevPropsFileIdRef = useRef<string>(file.id);
  const vimRepeatFlushRafRef = useRef<number | null>(null);
  const pendingVimFlushRef = useRef<{ cursor: number; vim: VimState; pct: number } | null>(null);

  // Keep synchronous Vim refs locked to committed props without ever snapping backward mid-repeat
  if (prevPropsFileIdRef.current !== file.id) {
    prevPropsFileIdRef.current = file.id;
    prevPropsCursorRef.current = cursor;
    inFlightVimCursorRef.current = null;
    pendingVimFlushRef.current = null;
    liveVimCursorRef.current = cursor;
    liveVimStateRef.current = vim;
  } else if (prevPropsCursorRef.current !== cursor) {
    prevPropsCursorRef.current = cursor;
    if (inFlightVimCursorRef.current === null || inFlightVimCursorRef.current === cursor) {
      inFlightVimCursorRef.current = null;
      liveVimCursorRef.current = cursor;
      liveVimStateRef.current = vim;
    }
  } else if (inFlightVimCursorRef.current === null && pendingVimFlushRef.current === null) {
    liveVimStateRef.current = vim;
  }

  useEffect(() => {
    return () => {
      if (vimRepeatFlushRafRef.current !== null) {
        window.cancelAnimationFrame(vimRepeatFlushRafRef.current);
      }
    };
  }, []);

  const flushPendingVimMotion = () => {
    if (vimRepeatFlushRafRef.current !== null) {
      window.cancelAnimationFrame(vimRepeatFlushRafRef.current);
      vimRepeatFlushRafRef.current = null;
    }
    const pending = pendingVimFlushRef.current;
    if (!pending) return;
    pendingVimFlushRef.current = null;
    inFlightVimCursorRef.current = pending.cursor;
    onVimChange(pending.vim);
    onCursorChange(pending.cursor, pending.pct);
  };

  useEffect(() => {
    const onWindowKeyUp = () => {
      if (pendingVimFlushRef.current) flushPendingVimMotion();
      else inFlightVimCursorRef.current = null;
    };
    window.addEventListener('keyup', onWindowKeyUp);
    return () => window.removeEventListener('keyup', onWindowKeyUp);
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (!r) return;
      setContainerSize((prev) =>
        Math.abs(prev.width - r.width) > 0.5 || Math.abs(prev.height - r.height) > 0.5
          ? { width: r.width, height: r.height }
          : prev
      );
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
    };
  }, []);

  useEffect(() => {
    setAutocomplete(null);
    setMouseSelection(null);
    setMultiRanges([]);
    setFoldedStarts(new Set());
    setHoveredFoldLine(null);
    setHistoryOpen(false);
    setSymbolMenuOpen(false);
    // Start virtual window around the restored cursor line so Ctrl+P opens instantly without blank flash
    let initLine = 0;
    const clampedCursor = Math.max(0, Math.min(cursor, file.content.length));
    for (let i = 0; i < clampedCursor; i++) {
      if (file.content.charCodeAt(i) === 10) initLine++;
    }
    const winStart = Math.max(0, initLine - 24);
    setVirtualWindow({ start: winStart, end: winStart + 120 });
    savedAutocompleteScrollTop.current = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id]);

  useEffect(() => {
    return () => {
      if (scrollPctTimerRef.current) window.clearTimeout(scrollPctTimerRef.current);
      if (scrollRafRef.current) window.cancelAnimationFrame(scrollRafRef.current);
    };
  }, []);

  // Close symbol breadcrumb dropdown on outside click
  useEffect(() => {
    if (!symbolMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (symbolMenuRef.current && !symbolMenuRef.current.contains(e.target as Node)) {
        setSymbolMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown, true);
    return () => window.removeEventListener('mousedown', onDown, true);
  }, [symbolMenuOpen]);

  // Smoothly scroll editor when Python debugger steps to a new line
  useEffect(() => {
    if (!debugActiveLine || debugActiveLine < 1) return;
    const realLineIdx = Math.max(0, Math.min(debugActiveLine - 1, lines.length - 1));
    const viewLineIdx = foldProjection.realToViewLine[realLineIdx] ?? realLineIdx;
    const ta = textareaRef.current;
    if (ta) {
      const targetTop = Math.max(0, viewLineIdx * lineHeight - ta.clientHeight * 0.35);
      ta.scrollTo({ top: targetTop, behavior: 'auto' });
      applyScrollTransform(ta.scrollTop, ta.scrollLeft);
    }
  }, [debugActiveLine, lines.length, foldProjection.realToViewLine, lineHeight, applyScrollTransform]);

  const toggleFoldAtRealLine = useCallback((realLine: number) => {
    setMultiRanges([]);
    setMouseSelection(null);
    setFoldedStarts((prev) => {
      const next = new Set(prev);
      if (next.has(realLine)) next.delete(realLine);
      else next.add(realLine);
      return next;
    });
  }, []);

  const foldAllTopLevel = useCallback(() => {
    const topLevel = getTopLevelFoldStarts(foldRanges);
    if (topLevel.length === 0) {
      onStatusToast('No foldable blocks found');
      return;
    }
    setMultiRanges([]);
    setMouseSelection(null);
    setFoldedStarts(new Set(topLevel));
    onStatusToast(`Folded ${topLevel.length} top-level block${topLevel.length === 1 ? '' : 's'}`);
  }, [foldRanges, onStatusToast]);

  const unfoldAllBlocks = useCallback(() => {
    setFoldedStarts((prev) => (prev.size === 0 ? prev : new Set()));
    onStatusToast('Unfolded all blocks');
  }, [onStatusToast]);

  const incrementalTokensRef = useRef<{ fileId: string; state: IncrementalTokenState | null }>({
    fileId: file.id,
    state: null,
  });
  const tokenizedLines = useMemo(() => {
    const prevState =
      incrementalTokensRef.current.fileId === file.id ? incrementalTokensRef.current.state : null;
    const nextState = tokenizeLinesIncremental(
      lines,
      effectiveLanguage,
      commentWikilinksEnabled,
      prevState
    );
    incrementalTokensRef.current = { fileId: file.id, state: nextState };
    return nextState.tokens;
  }, [file.id, lines, effectiveLanguage, commentWikilinksEnabled]);

  const selectionBg = useMemo(
    () =>
      settings.selectionBackground
        ? /^#[0-9a-fA-F]{6}$/.test(settings.selectionBackground.trim())
          ? hexWithAlpha(settings.selectionBackground.trim(), 0.34)
          : settings.selectionBackground.trim()
        : hexWithAlpha(palette.accent, palette.isLight ? 0.22 : 0.28),
    [settings.selectionBackground, palette.accent, palette.isLight]
  );

  const [lspDiagnostics, setLspDiagnostics] = useState<CodeDiagnostic[]>([]);

  // Auto-focus editor textarea immediately when mounting a newly switched tab (unless user is typing in an input/modal)
  // Always sync selectionStart to the saved cursor BEFORE focusing so Chromium never leaves caret at value.length!
  useEffect(() => {
    const activeEl = document.activeElement as HTMLElement | null;
    const tag = activeEl?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || (tag === 'TEXTAREA' && activeEl !== textareaRef.current)) {
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      if (document.querySelector('[role="dialog"]')) return;
      const ta = textareaRef.current;
      if (!ta) return;
      const target = Math.max(0, Math.min(liveVimCursorRef.current, ta.value.length));
      suppressNextSelectOffsetRef.current = target;
      ta.setSelectionRange(target, target);
      ta.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, []);

  // Clear stale LSP diagnostics & hover card when switching files or leaving LSP-supported languages
  useEffect(() => {
    setLspDiagnostics([]);
    setLspHoverCard(null);
    setLspCompletions([]);
  }, [file.id, file.language]);

  // Helper to convert raw offset <-> 0-based LSP { line, character }
  const offsetToLspPosition = useCallback((content: string, offset: number) => {
    const clamped = Math.max(0, Math.min(offset, content.length));
    let line = 0;
    let lastNl = -1;
    for (let i = 0; i < clamped; i++) {
      if (content.charCodeAt(i) === 10) {
        line++;
        lastNl = i;
      }
    }
    return { line, character: clamped - lastNl - 1 };
  }, []);

  const isLspSupportedLang =
    file.language === 'python' ||
    file.language === 'typescript' ||
    file.language === 'javascript' ||
    file.language === 'html' ||
    file.language === 'css' ||
    file.language === 'json' ||
    file.language === 'lua' ||
    file.language === 'rust';

  // Subscribe to background Tauri `lsp:diagnostics` push events for instant updates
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

  // Live native Rust / Mason LSP JSON-RPC diagnostics sync (debounced 180ms; non-blocking)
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

  const handleLspJumpToDefinition = useCallback(
    async (realOffset: number, fallbackSymbol?: string) => {
      if (!isLspSupportedLang) {
        if (fallbackSymbol && onGoToDefinition) onGoToDefinition(fallbackSymbol);
        return;
      }
      const pos = offsetToLspPosition(file.content, realOffset);
      const res = await requestLspDefinition({
        language: file.language,
        filePath: file.path,
        content: file.content,
        line: pos.line,
        character: pos.character,
        workspaceRoot: workspaceRootPath,
      });
      if (res.ok && res.locations.length > 0 && onJumpToSymbolLocation) {
        const loc = res.locations[0];
        const normTarget = loc.filePath.replace(/\\/g, '/').toLowerCase();
        const normRoot = (workspaceRootPath ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
        const relTarget =
          normRoot && normTarget.startsWith(`${normRoot}/`)
            ? normTarget.slice(normRoot.length + 1)
            : normTarget;
        const matchedFile = files.find((f) => {
          const fp = f.path.replace(/\\/g, '/').toLowerCase();
          return fp === relTarget || fp === normTarget || normTarget.endsWith(`/${fp}`);
        });
        if (matchedFile) {
          const targetLines = matchedFile.content.split('\n');
          const lineIdx = Math.max(0, Math.min(loc.line - 1, targetLines.length - 1));
          let off = 0;
          for (let i = 0; i < lineIdx; i++) off += (targetLines[i]?.length ?? 0) + 1;
          off += Math.max(0, loc.col - 1);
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
      if (fallbackSymbol && onGoToDefinition) {
        onGoToDefinition(fallbackSymbol);
      }
    },
    [
      isLspSupportedLang,
      offsetToLspPosition,
      file.content,
      file.language,
      file.path,
      workspaceRootPath,
      files,
      onJumpToSymbolLocation,
      onGoToDefinition,
    ]
  );

  const handleTriggerLspHover = useCallback(
    async (realOffset: number, screenLeft: number, screenTop: number, quiet = false) => {
      if (!isLspSupportedLang) return false;
      const pos = offsetToLspPosition(file.content, realOffset);
      const res = await requestLspHover({
        language: file.language,
        filePath: file.path,
        content: file.content,
        line: pos.line,
        character: pos.character,
        workspaceRoot: workspaceRootPath,
      });
      if (res.ok && res.contents) {
        setLspHoverCard({
          text: res.contents.length > 900 ? `${res.contents.slice(0, 900)}…` : res.contents,
          serverId: res.serverId,
          left: Math.max(12, Math.min(screenLeft, containerSize.width - 390)),
          top: Math.max(8, Math.min(screenTop, containerSize.height - 180)),
        });
        return true;
      }
      if (!quiet) {
        setLspHoverCard(null);
      }
      return false;
    },
    [
      isLspSupportedLang,
      offsetToLspPosition,
      file.content,
      file.language,
      file.path,
      workspaceRootPath,
      containerSize.width,
      containerSize.height,
    ]
  );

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
  }, [isPythonFile, isSqlFile, sqlToolsActive, isLuaConfig, deferredContent, activePlugins, luaDiagnostics, settings]);

  // Merge live Mason LSP diagnostics (when installed & running) with built-in instant diagnostics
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
    return merged.sort((a, b) => a.line - b.line).slice(0, 60);
  }, [lspDiagnostics, builtinDiagnostics]);

  const diagnosticsByLine = useMemo(() => {
    const map = new Map<number, CodeDiagnostic>();
    for (const d of diagnostics) {
      if (!map.has(d.line - 1)) map.set(d.line - 1, d);
    }
    return map;
  }, [diagnostics]);

  const diffLines = useMemo(() => {
    if (!showGitGutter) return new Map<number, 'added' | 'modified'>();
    if (deferredContent === savedContentBaseline) return new Map<number, 'added' | 'modified'>();
    const baseLines = savedContentBaseline.split('\n');
    const map = new Map<number, 'added' | 'modified'>();
    for (let i = 0; i < deferredLines.length; i++) {
      if (i >= baseLines.length) map.set(i, 'added');
      else if (deferredLines[i] !== baseLines[i]) map.set(i, 'modified');
    }
    return map;
  }, [showGitGutter, file.id, deferredContent, deferredLines, savedContentBaseline]);

  const allWikilinks = useMemo(
    () => extractFileWikilinks(deferredContent, file.language, commentWikilinksEnabled),
    [deferredContent, file.language, commentWikilinksEnabled]
  );

  const wikilinkIndex = useMemo(() => createWikilinkIndex(files), [files]);

  const resolvedWikiSet = useMemo(() => {
    const set = new Set<string>();
    for (const w of allWikilinks) {
      if (resolveFileWikilinkFromIndex(w.target, wikilinkIndex)) set.add(w.target.toLowerCase());
    }
    return set;
  }, [allWikilinks, wikilinkIndex]);

  const wikilinksByLine = useMemo(() => {
    const map = new Map<number, WikiLinkMatch[]>();
    for (const w of allWikilinks) {
      const arr = map.get(w.lineIndex) ?? [];
      arr.push(w);
      map.set(w.lineIndex, arr);
    }
    return map;
  }, [allWikilinks]);

  // (lineStartOffsets is precomputed above and shared with foldProjection)

  // O(log N) binary search for activeLineIdx (eliminates 40,000+ char scan on 1,000-line files)
  const activeLineIdx = useMemo(() => {
    const clamped = Math.max(0, Math.min(cursor, file.content.length));
    let lo = 0;
    let hi = lineStartOffsets.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStartOffsets[mid] <= clamped) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }, [cursor, file.content.length, lineStartOffsets]);

  const isBlockCursor = vim.subMode !== 'insert';

  const bracketByLine = useMemo(() => {
    const map = new Map<number, number[]>();
    if (!showBracketMatch) return map;
    const match = findMatchingBracket(file.content, cursor, isBlockCursor);
    if (!match) return map;
    const addOffset = (offset: number) => {
      let lo = 0;
      let hi = lineStartOffsets.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (lineStartOffsets[mid] <= offset) lo = mid + 1;
        else hi = mid - 1;
      }
      const lineIdx = Math.max(0, hi);
      const col = offset - lineStartOffsets[lineIdx];
      const arr = map.get(lineIdx) ?? [];
      arr.push(col);
      map.set(lineIdx, arr);
    };
    addOffset(match.open);
    addOffset(match.close);
    return map;
  }, [showBracketMatch, file.content, cursor, isBlockCursor, lineStartOffsets]);

  // Breadcrumb symbols for instant symbol navigation & live cursor context
  const breadcrumbSymbols = useMemo(
    () => extractBreadcrumbSymbols(deferredLines, file.language),
    [deferredLines, file.language]
  );

  const activeBreadcrumbChain = useMemo(() => {
    const chain: BreadcrumbSymbol[] = [];
    for (const sym of breadcrumbSymbols) {
      if (sym.line > activeLineIdx) break;
      while (chain.length > 0 && chain[chain.length - 1].indent >= sym.indent) {
        chain.pop();
      }
      chain.push(sym);
    }
    return chain;
  }, [breadcrumbSymbols, activeLineIdx]);

  // In-editor Find & Replace regex scan (decoupled from cursor so cursor moves never re-run regex)
  const searchMatchData = useMemo(() => {
    const empty = {
      matches: [] as Array<{ start: number; end: number }>,
      regexError: null as string | null,
    };
    if (!searchOpen || !searchInput) return empty;

    const flags = searchCaseSensitive ? 'g' : 'gi';
    let rx: RegExp;
    try {
      const pattern = searchRegex
        ? searchInput
        : searchInput.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const finalPattern = searchWholeWord ? `\\b(?:${pattern})\\b` : pattern;
      rx = new RegExp(finalPattern, flags);
    } catch (err) {
      return {
        ...empty,
        regexError: err instanceof Error ? err.message : 'Invalid regex',
      };
    }

    const matches: Array<{ start: number; end: number }> = [];
    let m: RegExpExecArray | null;
    while ((m = rx.exec(file.content)) !== null) {
      if (m[0].length === 0) {
        rx.lastIndex++;
        continue;
      }
      matches.push({ start: m.index, end: m.index + m[0].length });
      if (matches.length >= 1000) break;
    }

    return { matches, regexError: null };
  }, [searchOpen, searchInput, searchCaseSensitive, searchWholeWord, searchRegex, file.content]);

  const searchResult = useMemo(() => {
    const { matches, regexError } = searchMatchData;
    if (matches.length === 0) {
      return {
        matches,
        activeIdx: -1,
        byLine: new Map<number, SearchMatchSlice[]>(),
        regexError,
      };
    }

    const activeIdx = Math.max(
      0,
      matches.findIndex((item) => item.start >= cursor)
    );

    const byLine = new Map<number, SearchMatchSlice[]>();
    const findLineForOffset = (off: number) => {
      let lo = 0;
      let hi = lineStartOffsets.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (lineStartOffsets[mid] <= off) lo = mid + 1;
        else hi = mid - 1;
      }
      return Math.max(0, hi);
    };

    for (let idx = 0; idx < matches.length; idx++) {
      const item = matches[idx];
      const sLine = findLineForOffset(item.start);
      const eLine = findLineForOffset(Math.max(item.start, item.end - 1));
      const isActive = idx === activeIdx;
      for (let li = sLine; li <= eLine; li++) {
        const lineStart = lineStartOffsets[li] ?? 0;
        const lineLen = (lines[li] ?? '').length;
        const colStart = li === sLine ? Math.max(0, item.start - lineStart) : 0;
        const colEnd = li === eLine ? Math.min(lineLen, item.end - lineStart) : lineLen;
        if (colEnd > colStart) {
          const arr = byLine.get(li) ?? [];
          arr.push({ colStart, colEnd, isActive });
          byLine.set(li, arr);
        }
      }
    }

    return { matches, activeIdx, byLine, regexError };
  }, [searchMatchData, cursor, lineStartOffsets, lines]);

  // Unified Selection Bounds in view-text coordinates: Vim Visual Mode OR Native Mouse Drag Selection
  const activeSelection = useMemo<SelectionBounds | null>(() => {
    if (multiRanges.length > 1) return null;
    if (
      (vim.subMode === 'visual' || vim.subMode === 'visual_line') &&
      vim.anchor !== null
    ) {
      const aView = realOffsetToViewOffset(vim.anchor, lines, foldProjection);
      return computeSelectionBounds(
        foldProjection.viewText,
        Math.min(aView, viewCursor),
        Math.max(aView, viewCursor),
        vim.subMode === 'visual_line',
        true
      );
    }
    if (mouseSelection && mouseSelection.end > mouseSelection.start) {
      return computeSelectionBounds(
        foldProjection.viewText,
        mouseSelection.start,
        mouseSelection.end,
        false,
        false
      );
    }
    return null;
  }, [vim.subMode, vim.anchor, viewCursor, mouseSelection, lines, foldProjection, multiRanges.length]);

  // Pre-group multi-cursor ranges by visible line index for O(1) lookup in render
  const multiSlicesByViewLine = useMemo(() => {
    const map = new Map<number, MultiLineSlice[]>();
    if (multiRanges.length < 2) return map;
    const starts = foldProjection.viewLineStarts;
    const visLines = foldProjection.visibleLines;
    const findLineForOffset = (off: number) => {
      let lo = 0;
      let hi = starts.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (starts[mid] <= off) lo = mid + 1;
        else hi = mid - 1;
      }
      return Math.max(0, hi);
    };
    for (const r of multiRanges) {
      const sLine = findLineForOffset(r.start);
      const eLine = findLineForOffset(r.end);
      for (let li = sLine; li <= eLine; li++) {
        const lineStart = starts[li] ?? 0;
        const lineLen = (visLines[li] ?? '').length;
        const startCol = li === sLine ? Math.max(0, r.start - lineStart) : 0;
        const endCol = li === eLine ? Math.max(0, r.end - lineStart) : lineLen;
        const caretCol = li === eLine ? endCol : -1;
        const arr = map.get(li) ?? [];
        arr.push({ startCol, endCol, caretCol: caretCol >= 0 ? caretCol : endCol });
        map.set(li, arr);
      }
    }
    return map;
  }, [multiRanges, foldProjection]);

  // Async live LSP completions (never blocks instant local completions)
  useEffect(() => {
    if (!autocomplete || autocomplete.mode !== 'code' || !isLspSupportedLang) {
      setLspCompletions([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const targetOffset = autocomplete.triggerOffset + autocomplete.query.length;
      const pos = offsetToLspPosition(file.content, targetOffset);
      void requestLspCompletion({
        language: file.language,
        filePath: file.path,
        content: file.content,
        line: pos.line,
        character: pos.character,
        workspaceRoot: workspaceRootPath,
      }).then((items) => {
        if (!cancelled) setLspCompletions(items);
      });
    }, 90);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    autocomplete?.mode,
    autocomplete?.triggerOffset,
    autocomplete?.query,
    isLspSupportedLang,
    offsetToLspPosition,
    file.content,
    file.language,
    file.path,
    workspaceRootPath,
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
      autocomplete.forceManual,
      settings.sqlDialect,
      file.path
    );
    const localItems = res?.items ?? [];
    if (lspCompletions.length === 0) return localItems;

    const queryLower = autocomplete.query.trim().toLowerCase();
    const seen = new Set(localItems.map((i) => i.label));
    const validKinds = new Set<CompletionKind>([
      'keyword',
      'function',
      'class',
      'method',
      'module',
      'variable',
      'type',
      'snippet',
      'property',
      'wikilink',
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

  useLayoutEffect(() => {
    if (autocomplete && autocompleteListRef.current) {
      autocompleteListRef.current.scrollTop = savedAutocompleteScrollTop.current;
    }
  }, [settings.zoomLevel, settings.fontSize, autocomplete]);

  // Close autocomplete immediately if user clicks outside editor/menu or presses Escape anywhere
  useEffect(() => {
    if (!autocomplete) return;
    const onGlobalPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        (autocompleteBoxRef.current?.contains(target) || textareaRef.current?.contains(target))
      ) {
        return;
      }
      setAutocomplete(null);
    };
    window.addEventListener('mousedown', onGlobalPointerDown, true);
    return () => window.removeEventListener('mousedown', onGlobalPointerDown, true);
  }, [autocomplete]);

  // Single-pass atomic selection sync + O(line) auto-scroll + instant 0-frame GPU caret snap.
  // Never calls setSelectionRange during native typing or held Backspace so key-repeat runs at 60Hz.
  useLayoutEffect(() => {
    const fileChanged = prevFileIdForScrollRef.current !== file.id;
    const focusSignalChanged = prevFocusSignalRef.current !== editorFocusSignal;
    prevFileIdForScrollRef.current = file.id;
    prevFocusSignalRef.current = editorFocusSignal;

    const ta = textareaRef.current;
    if (!ta) return;

    if (fileChanged || focusSignalChanged) {
      if (mouseSelection !== null) setMouseSelection(null);
      if (!document.querySelector('[role="dialog"]')) {
        ta.focus({ preventScroll: true });
        setFocused(true);
      }
    }

    const liveText = ta.value;
    if (
      mouseSelection !== null &&
      !isMouseDraggingRef.current &&
      document.activeElement === ta &&
      ta.selectionStart === ta.selectionEnd
    ) {
      setMouseSelection(null);
    }
    const canSyncSelection =
      !isMouseDraggingRef.current &&
      (mouseSelection === null || focusSignalChanged || fileChanged) &&
      document.activeElement === ta &&
      vim.subMode !== 'visual' &&
      vim.subMode !== 'visual_line';

    let liveOffset: number;
    const programmaticTarget = pendingProgrammaticCursorRef.current;
    if (programmaticTarget !== null) {
      pendingProgrammaticCursorRef.current = null;
      inFlightVimCursorRef.current = null;
      liveVimCursorRef.current = programmaticTarget;
      const viewTarget = realOffsetToViewOffset(programmaticTarget, lines, foldProjection);
      const target = Math.max(0, Math.min(viewTarget, liveText.length));
      if (canSyncSelection && (ta.selectionStart !== target || ta.selectionEnd !== target)) {
        suppressNextSelectOffsetRef.current = target;
        ta.setSelectionRange(target, target);
      }
      liveOffset = target;
    } else if (fileChanged || focusSignalChanged) {
      const target = Math.max(0, Math.min(viewCursor, liveText.length));
      if (canSyncSelection) {
        suppressNextSelectOffsetRef.current = target;
        ta.setSelectionRange(target, target);
      }
      liveOffset = target;
    } else if (isBlockCursor) {
      // Always read the latest synchronous Vim cursor (never yank backward to a stale prop mid-repeat!)
      const latestReal = inFlightVimCursorRef.current ?? liveVimCursorRef.current ?? cursor;
      const latestView = realOffsetToViewOffset(latestReal, lines, foldProjection);
      liveOffset = Math.max(0, Math.min(latestView, liveText.length));
    } else if (document.activeElement === ta && ta.selectionStart === ta.selectionEnd) {
      liveOffset = ta.selectionStart;
    } else {
      liveOffset = Math.max(0, Math.min(viewCursor, liveText.length));
    }

    const cursorChanged =
      prevCursorForScrollRef.current !== liveOffset || fileChanged || focusSignalChanged;
    prevCursorForScrollRef.current = liveOffset;

    let contentX: number;
    let contentY: number;
    if (!settings.wordWrap) {
      const fast = computeFastMonospaceCaret(
        liveText,
        liveOffset,
        lineHeight,
        charWidth,
        settings.tabSize,
        ta.scrollLeft,
        ta.scrollTop
      );
      contentX = fast.contentX;
      contentY = fast.contentY;
    } else {
      const measured = measureWrappedTextareaCaret(ta, liveOffset);
      contentX = measured.x + ta.scrollLeft;
      contentY = measured.y + ta.scrollTop;
    }

    if (cursorChanged && !isMouseDraggingRef.current) {
      const scrollOffY = Math.min(lineHeight * 3, Math.floor(ta.clientHeight * 0.25));
      let nextTop = ta.scrollTop;
      if (contentY < ta.scrollTop + scrollOffY) {
        nextTop = Math.max(0, contentY - scrollOffY);
      } else if (contentY + lineHeight > ta.scrollTop + ta.clientHeight - scrollOffY) {
        nextTop = Math.max(0, contentY + lineHeight + scrollOffY - ta.clientHeight);
      }

      let nextLeft = ta.scrollLeft;
      if (!settings.wordWrap) {
        const marginX = Math.max(36, charWidth * 4);
        if (contentX < ta.scrollLeft + marginX) {
          nextLeft = Math.max(0, contentX - marginX);
        } else if (contentX + charWidth > ta.scrollLeft + ta.clientWidth - marginX) {
          nextLeft = Math.max(0, contentX + charWidth + marginX - ta.clientWidth);
        }
      }

      if (Math.abs(nextTop - ta.scrollTop) > 0.5 || Math.abs(nextLeft - ta.scrollLeft) > 0.5) {
        ta.scrollTop = nextTop;
        ta.scrollLeft = nextLeft;
      }
    }

    // Always lock <pre> & gutter transforms 1:1 to textarea's actual scrollTop/scrollLeft (zero bottom clamp drift!)
    applyScrollTransform(ta.scrollTop, ta.scrollLeft);

    caretContentCoordsRef.current = { contentX, contentY };
    const viewX = contentX - ta.scrollLeft;
    const viewY = contentY - ta.scrollTop;
    const prevCoords = caretCoordsRef.current;
    const coordsChanged =
      Math.abs(prevCoords.x - viewX) > 0.5 || Math.abs(prevCoords.y - viewY) > 0.5;
    caretCoordsRef.current = { x: viewX, y: viewY };
    if (fileChanged || focusSignalChanged) {
      caretRef.current?.setPosition(viewX, viewY, false, false);
    } else if (coordsChanged) {
      caretRef.current?.setPosition(viewX, viewY, cursorChanged, cursorChanged);
    }
  }, [
    cursor,
    file.id,
    file.content,
    editorFocusSignal,
    isBlockCursor,
    vim.subMode,
    effectiveFontSize,
    lineHeight,
    charWidth,
    settings.fontFamily,
    settings.tabSize,
    settings.wordWrap,
    containerSize.width,
    containerSize.height,
  ]);

  // Subpixel-exact gutter-to-line synchronization for wordWrap mode (and exact scrollbar-adjusted <pre> wrap width).
  // Reads all wrapped line heights in one batch, then writes matching gutter row heights with zero React re-renders.
  useLayoutEffect(() => {
    const preContent = preContentRef.current;
    const gutterContent = gutterContentRef.current;
    const ta = textareaRef.current;
    if (!preContent) return;

    if (!settings.wordWrap) {
      preContent.style.width = 'max-content';
      if (gutterContent) {
        const gRows = gutterContent.querySelectorAll<HTMLElement>('[data-gutter-line]');
        for (let i = 0; i < gRows.length; i++) {
          gRows[i].style.height = `${lineHeight}px`;
        }
      }
      return;
    }

    if (ta && ta.clientWidth > 0) {
      preContent.style.width = `${ta.clientWidth}px`;
    } else {
      preContent.style.width = '100%';
    }

    if (!gutterContent) return;
    const codeEls = preContent.querySelectorAll<HTMLElement>('[data-code-line]');
    const gutterEls = gutterContent.querySelectorAll<HTMLElement>('[data-gutter-line]');
    if (codeEls.length === 0 || gutterEls.length === 0) return;

    // Batch read phase (avoids layout thrashing)
    const count = Math.min(codeEls.length, gutterEls.length);
    const heights = new Array<number>(count);
    for (let i = 0; i < count; i++) {
      heights[i] = Math.max(lineHeight, codeEls[i].getBoundingClientRect().height);
    }

    // Batch write phase (locks every gutter line number & active highlight 1:1 with its wrapped code line)
    for (let i = 0; i < count; i++) {
      const targetH = `${heights[i]}px`;
      if (gutterEls[i].style.height !== targetH) {
        gutterEls[i].style.height = targetH;
      }
    }
  }, [
    settings.wordWrap,
    settings.showLineNumbers,
    settings.fontFamily,
    settings.tabSize,
    effectiveFontSize,
    lineHeight,
    containerSize.width,
    containerSize.height,
    file.id,
    file.content,
    foldProjection.visibleLines.length,
    virtualWindow.start,
    virtualWindow.end,
  ]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        onAdjustZoom(e.deltaY < 0 ? 0.1 : -0.1);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [onAdjustZoom]);

  const scheduleHidePopover = () => {
    // Do NOT reset an already-running hide timer while moving the mouse off a wikilink
    if (popoverHideTimer.current) return;
    popoverHideTimer.current = window.setTimeout(() => {
      popoverHideTimer.current = null;
      setPopover((prev) => (prev?.pinned ? prev : null));
    }, 140);
  };

  // Close wikilink hover popover and stale wikilink autocomplete whenever cursor moves away or file changes
  useEffect(() => {
    setPopover((prev) => (prev ? null : prev));
    setAutocomplete((prev) => {
      if (!prev || prev.mode !== 'wikilink') return prev;
      const before = file.content.slice(0, Math.max(0, Math.min(cursor, file.content.length)));
      const lastNl = before.lastIndexOf('\n');
      const lastOpen = before.lastIndexOf('[[');
      const lastClose = before.lastIndexOf(']]');
      const stillInside = lastOpen === prev.triggerOffset && lastOpen > lastClose && lastOpen > lastNl;
      return stillInside ? prev : null;
    });
  }, [cursor, file.id]);

  const cancelHidePopover = () => {
    if (popoverHideTimer.current) {
      window.clearTimeout(popoverHideTimer.current);
      popoverHideTimer.current = null;
    }
  };

  const showPopoverAt = (target: string, x: number, y: number, inComment: boolean, pinned = false) => {
    cancelHidePopover();
    setPopover({ target, x, y, inComment, pinned });
  };

  const getWikilinkAtOffset = (offset: number): WikiLinkMatch | undefined =>
    allWikilinks.find((w) => offset >= w.start && offset <= w.end);

  const computeAnchorFromOffset = (body: string, offset: number) => {
    const before = body.slice(0, Math.max(0, Math.min(offset, body.length)));
    const parts = before.split('\n');
    return { line: parts.length - 1, col: parts[parts.length - 1].length };
  };

  const updateAutocompleteTrigger = useCallback(
    (body: string, pos: number, forceManual = false) => {
      const before = body.slice(0, pos);
      const lastNl = before.lastIndexOf('\n');

      if (commentWikilinksEnabled || file.language === 'markdown') {
        const lastOpen = before.lastIndexOf('[[');
        const lastClose = before.lastIndexOf(']]');
        if (lastOpen > lastClose && lastOpen > lastNl && isCursorInComment(body, pos, file.language)) {
          const query = before.slice(lastOpen + 2);
          if (query.length <= 60) {
            const anchor = computeAnchorFromOffset(body, lastOpen);
            setAutocomplete((prev) => {
              const keepIdx =
                prev && prev.mode === 'wikilink' && prev.triggerOffset === lastOpen ? prev.selectedIdx : 0;
              return {
                mode: 'wikilink',
                triggerOffset: lastOpen,
                query,
                selectedIdx: keepIdx,
                anchorLine: anchor.line,
                anchorCol: anchor.col,
                forceManual: false,
              };
            });
            return;
          }
        }
      }

      if (file.language !== 'markdown' && !isCursorInComment(body, pos, file.language)) {
        const res = getCodeCompletions(body, pos, file.language, files, activePlugins, forceManual, settings.sqlDialect, file.path);
        if (res && res.items.length > 0) {
          const anchor = computeAnchorFromOffset(body, res.triggerStart);
          setAutocomplete((prev) => {
            const sameSession = prev && prev.mode === 'code' && prev.triggerOffset === res.triggerStart;
            return {
              mode: 'code',
              triggerOffset: res.triggerStart,
              query: res.query,
              selectedIdx: sameSession ? Math.min(prev.selectedIdx, res.items.length - 1) : 0,
              anchorLine: anchor.line,
              anchorCol: anchor.col,
              forceManual,
            };
          });
          return;
        }
      }

      if (!forceManual) {
        setAutocomplete(null);
        savedAutocompleteScrollTop.current = 0;
      }
    },
    [commentWikilinksEnabled, file.language, file.path, files, activePlugins, settings.sqlDialect]
  );

  const playTypingSound = (isRepeat: boolean, kind: KeySoundKind = 'type') => {
    soundEngine.play(settings.soundProfile, { kind, isRepeat });
  };

  const snapCaretImmediately = (
    text: string,
    offset: number,
    ta: HTMLTextAreaElement | null,
    animate = true
  ) => {
    if (!ta) return;
    const fast = !settings.wordWrap
      ? computeFastMonospaceCaret(
          text,
          offset,
          lineHeight,
          charWidth,
          settings.tabSize,
          ta.scrollLeft,
          ta.scrollTop
        )
      : (() => {
          const measured = measureWrappedTextareaCaret(ta, offset);
          return {
            x: measured.x,
            y: measured.y,
            contentX: measured.x + ta.scrollLeft,
            contentY: measured.y + ta.scrollTop,
          };
        })();
    const scrollOffY = Math.min(lineHeight * 3, Math.floor(ta.clientHeight * 0.25));
    let nextTop = ta.scrollTop;
    if (fast.contentY < ta.scrollTop + scrollOffY) {
      nextTop = Math.max(0, fast.contentY - scrollOffY);
    } else if (fast.contentY + lineHeight > ta.scrollTop + ta.clientHeight - scrollOffY) {
      nextTop = Math.max(0, fast.contentY + lineHeight + scrollOffY - ta.clientHeight);
    }
    let nextLeft = ta.scrollLeft;
    if (!settings.wordWrap) {
      const marginX = Math.max(36, charWidth * 4);
      if (fast.contentX < ta.scrollLeft + marginX) {
        nextLeft = Math.max(0, fast.contentX - marginX);
      } else if (fast.contentX + charWidth > ta.scrollLeft + ta.clientWidth - marginX) {
        nextLeft = Math.max(0, fast.contentX + charWidth + marginX - ta.clientWidth);
      }
    }
    if (Math.abs(nextTop - ta.scrollTop) > 0.5 || Math.abs(nextLeft - ta.scrollLeft) > 0.5) {
      ta.scrollTop = nextTop;
      ta.scrollLeft = nextLeft;
      applyScrollTransform(nextTop, nextLeft);
    }
    caretContentCoordsRef.current = { contentX: fast.contentX, contentY: fast.contentY };
    const viewX = fast.contentX - ta.scrollLeft;
    const viewY = fast.contentY - ta.scrollTop;
    caretCoordsRef.current = { x: viewX, y: viewY };
    caretRef.current?.setPosition(viewX, viewY, true, animate);
  };

  const lastUndoCheckpointTsRef = useRef<number>(0);

  const recordUndoCheckpoint = useCallback(
    (forceImmediate = false, boundaryChar = '') => {
      const curVim = liveVimStateRef.current;
      const top = curVim.undoStack[curVim.undoStack.length - 1];
      if (top && top.text === file.content) return;
      const now = performance.now();
      const isWordBoundary = boundaryChar === '\n' || boundaryChar === ' ' || boundaryChar === '\t';
      if (!forceImmediate && !isWordBoundary && now - lastUndoCheckpointTsRef.current < 650) {
        return;
      }
      lastUndoCheckpointTsRef.current = now;
      const nextVim: VimState = {
        ...curVim,
        undoStack: [...curVim.undoStack.slice(-79), { text: file.content, cursor }],
        redoStack: [],
      };
      liveVimStateRef.current = nextVim;
      onVimChange(nextVim);
    },
    [file.content, cursor, onVimChange]
  );

  const acceptCompletion = (item: CompletionItem) => {
    if (!autocomplete) return;
    recordUndoCheckpoint(true);
    const ta = textareaRef.current;
    const liveVal = ta ? ta.value : file.content;
    const currentOffset =
      ta && document.activeElement === ta && ta.selectionStart === ta.selectionEnd
        ? ta.selectionStart
        : cursor;
    const before = liveVal.slice(0, autocomplete.triggerOffset);
    const after = liveVal.slice(currentOffset);
    let nextContent = before + item.insertText + after;
    let nextCursor = before.length + item.insertText.length - (item.cursorBack ?? 0);

    // Automatically insert missing Python or TS/JS import at top of file without shifting active token caret
    if (item.autoImportText && !foldProjection.isFolded) {
      if (file.language === 'python') {
        const imported = insertAutoImportIntoPython(nextContent, item.autoImportText, nextCursor);
        nextContent = imported.nextText;
        nextCursor += imported.cursorDelta;
        if (imported.cursorDelta > 0) {
          onStatusToast(`Auto-imported: ${item.autoImportText}`);
        }
      } else if (file.language === 'typescript' || file.language === 'javascript') {
        const imported = insertAutoImportIntoTsJs(nextContent, item.autoImportText, nextCursor);
        nextContent = imported.nextText;
        nextCursor += imported.cursorDelta;
        if (imported.cursorDelta > 0) {
          onStatusToast(`Auto-imported: ${item.autoImportText}`);
        }
      }
    }

    pendingProgrammaticCursorRef.current = nextCursor;
    snapCaretImmediately(nextContent, nextCursor, ta);
    setAutocomplete(null);
    savedAutocompleteScrollTop.current = 0;
    onChangeContent(nextContent, nextCursor);
    ta?.focus({ preventScroll: true });

    // If user accepted a folder in Smart Path IntelliSense (e.g. `components/` or `../`),
    // immediately drill into that folder so they can keep selecting files without retyping.
    if (item.retriggerCompletion) {
      window.requestAnimationFrame(() => {
        updateAutocompleteTrigger(nextContent, nextCursor, true);
      });
    }
  };

  const toggleCheckboxAtLine = (lineIndex: number) => {
    const nextLines = [...lines];
    const line = nextLines[lineIndex];
    if (line === undefined) return;
    if (/^(\s*[-*+]\s+)\[ \]/.test(line)) nextLines[lineIndex] = line.replace(/^(\s*[-*+]\s+)\[ \]/, '$1[x]');
    else if (/^(\s*[-*+]\s+)\[[xX]\]/.test(line)) nextLines[lineIndex] = line.replace(/^(\s*[-*+]\s+)\[[xX]\]/, '$1[ ]');
    else return;
    pendingProgrammaticCursorRef.current = cursor;
    onChangeContent(nextLines.join('\n'), cursor);
  };

  const handleKeyDownShared = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.ctrlKey || e.metaKey;
    const isInsertMode = vim.subMode === 'insert';

    // Unified Undo / Redo in Insert mode (handles native typing AND programmatic edits like autopairs/Enter/Tab/completions!)
    if (mod && !e.altKey && isInsertMode && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
      const wantRedo = e.key.toLowerCase() === 'y' || e.shiftKey;
      const curVim = liveVimStateRef.current;
      if (!wantRedo) {
        if (curVim.undoStack.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          // Skip top snapshot if identical to current text (e.g. fresh insert entry before typing)
          let idx = curVim.undoStack.length - 1;
          while (idx > 0 && curVim.undoStack[idx].text === file.content) idx--;
          const prevSnap = curVim.undoStack[idx];
          if (prevSnap && prevSnap.text !== file.content) {
            const nextVim: VimState = {
              ...curVim,
              undoStack: curVim.undoStack.slice(0, idx),
              redoStack: [...curVim.redoStack, { text: file.content, cursor }],
            };
            liveVimStateRef.current = nextVim;
            liveVimCursorRef.current = prevSnap.cursor;
            onVimChange(nextVim);
            pendingProgrammaticCursorRef.current = prevSnap.cursor;
            snapCaretImmediately(prevSnap.text, prevSnap.cursor, e.currentTarget, true);
            onChangeContent(prevSnap.text, prevSnap.cursor);
          } else {
            onStatusToast('Already at oldest change');
          }
          return;
        }
      } else if (curVim.redoStack.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        const nextSnap = curVim.redoStack[curVim.redoStack.length - 1];
        const nextVim: VimState = {
          ...curVim,
          undoStack: [...curVim.undoStack, { text: file.content, cursor }],
          redoStack: curVim.redoStack.slice(0, -1),
        };
        liveVimStateRef.current = nextVim;
        liveVimCursorRef.current = nextSnap.cursor;
        onVimChange(nextVim);
        pendingProgrammaticCursorRef.current = nextSnap.cursor;
        snapCaretImmediately(nextSnap.text, nextSnap.cursor, e.currentTarget, true);
        onChangeContent(nextSnap.text, nextSnap.cursor);
        return;
      }
    }

    if (mod && (e.key === '=' || e.key === '+' || e.key === '-' || e.key === '0')) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === '0') onAdjustZoom('reset');
      else onAdjustZoom(e.key === '-' ? -0.1 : 0.1);
      return;
    }

    // Ctrl/Cmd + Enter -> Run active Python/JS file directly (let .sql bubble so selection/statement-at-cursor runs!)
    if (mod && e.key === 'Enter' && (isPythonFile || isRunnableJs) && onRunCodeFile) {
      e.preventDefault();
      e.stopPropagation();
      onRunCodeFile();
      return;
    }

    // Alt + Shift + F -> Format Python / SQL file
    if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'f' && ((isPythonFile && blackFormatterActive) || isSqlFile)) {
      e.preventDefault();
      e.stopPropagation();
      const formatted = isSqlFile ? formatSqlCode(e.currentTarget.value) : formatPythonCode(e.currentTarget.value);
      if (formatted === e.currentTarget.value) {
        onStatusToast(isSqlFile ? 'SQL already formatted' : 'Already formatted');
      } else {
        const nextC = Math.min(e.currentTarget.selectionStart ?? cursor, formatted.length);
        pendingProgrammaticCursorRef.current = nextC;
        onChangeContent(formatted, nextC);
        onStatusToast(isSqlFile ? `Formatted SQL (${settings.sqlDialect})` : 'Formatted Python');
      }
      return;
    }

    // Ctrl/Cmd + / -> Language-aware Toggle Line Comment (single line or multi-line selection)
    if (mod && e.key === '/') {
      e.preventDefault();
      e.stopPropagation();
      const ta = e.currentTarget;
      const liveVal = ta.value;
      const sStart = ta.selectionStart ?? cursor;
      const sEnd = ta.selectionEnd ?? cursor;
      const prefix =
        file.language === 'python' || file.language === 'bash'
          ? '#'
          : file.language === 'sql' || file.language === 'lua'
            ? '--'
            : '//';
      const allLines = liveVal.split('\n');
      const startLineIdx = liveVal.slice(0, sStart).split('\n').length - 1;
      const endLineIdx = liveVal.slice(0, sEnd).split('\n').length - 1;
      const targetSlice = allLines.slice(startLineIdx, endLineIdx + 1);
      const allCommented = targetSlice.every((ln) => ln.trim() === '' || ln.trimStart().startsWith(prefix));
      let delta = 0;
      for (let li = startLineIdx; li <= endLineIdx; li++) {
        const ln = allLines[li];
        if (!ln.trim()) continue;
        if (allCommented) {
          const idx = ln.indexOf(prefix);
          if (idx !== -1) {
            const removeLen = ln[idx + prefix.length] === ' ' ? prefix.length + 1 : prefix.length;
            allLines[li] = ln.slice(0, idx) + ln.slice(idx + removeLen);
            if (li === startLineIdx) delta -= removeLen;
          }
        } else {
          const indentLen = ln.length - ln.trimStart().length;
          allLines[li] = ln.slice(0, indentLen) + `${prefix} ` + ln.slice(indentLen);
          if (li === startLineIdx) delta += prefix.length + 1;
        }
      }
      const nextContent = allLines.join('\n');
      const nextCursor = Math.max(0, Math.min(nextContent.length, sStart + delta));
      recordUndoCheckpoint(true);
      pendingProgrammaticCursorRef.current = nextCursor;
      snapCaretImmediately(nextContent, nextCursor, ta);
      setMouseSelection(null);
      onChangeContent(nextContent, nextCursor);
      return;
    }

    // Alt + ArrowUp / ArrowDown -> Move current line up or down
    if (e.altKey && !mod && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      e.stopPropagation();
      const ta = e.currentTarget;
      const liveVal = ta.value;
      const pos = ta.selectionStart ?? cursor;
      const allLines = liveVal.split('\n');
      const lineIdx = liveVal.slice(0, pos).split('\n').length - 1;
      const lineStart = pos === 0 ? 0 : liveVal.lastIndexOf('\n', pos - 1) + 1;
      const colInLine = pos - lineStart;
      const swapIdx = e.key === 'ArrowUp' ? lineIdx - 1 : lineIdx + 1;
      if (swapIdx >= 0 && swapIdx < allLines.length) {
        recordUndoCheckpoint(true);
        [allLines[lineIdx], allLines[swapIdx]] = [allLines[swapIdx], allLines[lineIdx]];
        const nextContent = allLines.join('\n');
        let newLineStart = 0;
        for (let k = 0; k < swapIdx; k++) newLineStart += allLines[k].length + 1;
        const nextCursor = newLineStart + Math.min(colInLine, allLines[swapIdx].length);
        pendingProgrammaticCursorRef.current = nextCursor;
        snapCaretImmediately(nextContent, nextCursor, ta);
        setMouseSelection(null);
        onChangeContent(nextContent, nextCursor);
      }
      return;
    }

    // Ctrl/Cmd + Shift + D -> Duplicate current line below
    if (mod && e.shiftKey && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      e.stopPropagation();
      recordUndoCheckpoint(true);
      const ta = e.currentTarget;
      const liveVal = ta.value;
      const pos = ta.selectionStart ?? cursor;
      const allLines = liveVal.split('\n');
      const lineIdx = liveVal.slice(0, pos).split('\n').length - 1;
      const lineStart = pos === 0 ? 0 : liveVal.lastIndexOf('\n', pos - 1) + 1;
      const colInLine = pos - lineStart;
      allLines.splice(lineIdx + 1, 0, allLines[lineIdx]);
      const nextContent = allLines.join('\n');
      let nextLineStart = 0;
      for (let k = 0; k <= lineIdx; k++) nextLineStart += allLines[k].length + 1;
      const nextCursor = nextLineStart + Math.min(colInLine, allLines[lineIdx + 1].length);
      pendingProgrammaticCursorRef.current = nextCursor;
      snapCaretImmediately(nextContent, nextCursor, ta);
      setMouseSelection(null);
      onChangeContent(nextContent, nextCursor);
      return;
    }

    if (mod && e.code === 'Space') {
      e.preventDefault();
      updateAutocompleteTrigger(file.content, cursor, true);
      return;
    }

    if (e.key === 'F12' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const ident = getIdentifierAtOffset(file.content, liveVimCursorRef.current);
      void handleLspJumpToDefinition(liveVimCursorRef.current, ident?.name);
      return;
    }
    if (e.key === 'Escape' && lspHoverCard) {
      setLspHoverCard(null);
    }
    // Configurable Quick Fix shortcut (default Ctrl+.) — respects rebinding & yields to global shortcuts (e.g. Zen Mode)
    const pressedComboForQuickFix = eventToKeyCombo(e.nativeEvent);
    const quickFixKb = settings.keybindings.find((k) => k.id === 'quickFix');
    const quickFixCombo = normalizeKeyCombo(quickFixKb ? quickFixKb.keys : 'ctrl+.');
    const quickFixClaimedByOther =
      Boolean(pressedComboForQuickFix) &&
      settings.keybindings.some(
        (k) => k.id !== 'quickFix' && normalizeKeyCombo(k.keys) === pressedComboForQuickFix
      );
    if (
      quickFixCombo &&
      pressedComboForQuickFix === quickFixCombo &&
      !quickFixClaimedByOther
    ) {
      e.preventDefault();
      e.stopPropagation();
      const fixes = getQuickFixesAtLine(
        file.content,
        cursor,
        activeLineIdx + 1,
        file.language,
        diagnostics,
        files
      );
      if (fixes.length === 0) {
        onStatusToast('No quick fixes available on this line');
        setQuickFixMenu(null);
        return;
      }
      const cc = caretCoordsRef.current;
      const left = Math.max(12, Math.min(gutterWidth + cc.x, containerSize.width - 300));
      const top = Math.max(8, Math.min(cc.y + lineHeight + 28, containerSize.height - 160));
      setAutocomplete(null);
      setQuickFixMenu({ actions: fixes, selectedIdx: 0, left, top });
      return;
    }

    if (quickFixMenu && quickFixMenu.actions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setQuickFixMenu((p) =>
          p ? { ...p, selectedIdx: (p.selectedIdx + 1) % p.actions.length } : null
        );
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setQuickFixMenu((p) =>
          p ? { ...p, selectedIdx: (p.selectedIdx - 1 + p.actions.length) % p.actions.length } : null
        );
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = quickFixMenu.actions[quickFixMenu.selectedIdx];
        if (chosen) {
          recordUndoCheckpoint(true);
          const applied = chosen.apply();
          pendingProgrammaticCursorRef.current = applied.nextCursor;
          snapCaretImmediately(applied.nextText, applied.nextCursor, textareaRef.current);
          onChangeContent(applied.nextText, applied.nextCursor);
          onStatusToast(applied.toast);
        }
        setQuickFixMenu(null);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setQuickFixMenu(null);
        return;
      }
    }

    // Default Select All (Ctrl/Cmd+A): select entire editor independent of Vim/Neovim mode
    if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      e.stopPropagation();
      const ta = textareaRef.current;
      const len = ta ? ta.value.length : foldProjection.viewText.length;
      if (ta) {
        ta.focus({ preventScroll: true });
        ta.setSelectionRange(0, len);
      }
      setAutocomplete(null);
      if (vim.subMode === 'visual' || vim.subMode === 'visual_line') {
        onVimChange({ ...vim, subMode: 'normal', anchor: null });
      }
      setMouseSelection(len > 0 ? { start: 0, end: len } : null);
      return;
    }

    // Copy selected text (or current line when nothing selected in Vim Normal mode) to OS system clipboard
    if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'c') {
      const targetTa = e.currentTarget;
      const selStart = targetTa.selectionStart ?? 0;
      const selEnd = targetTa.selectionEnd ?? 0;
      if (selEnd > selStart) {
        writeToSystemClipboard(targetTa.value.slice(selStart, selEnd));
      } else if (mouseSelection && mouseSelection.end > mouseSelection.start) {
        writeToSystemClipboard(file.content.slice(mouseSelection.start, mouseSelection.end));
      } else if (liveVimStateRef.current.subMode === 'normal') {
        const lineText = lines[activeLineIdx] ?? '';
        if (lineText) writeToSystemClipboard(lineText + '\n');
      }
      return;
    }

    if (autocomplete && autocompleteItems.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAutocomplete((p) =>
          p ? { ...p, selectedIdx: (p.selectedIdx + 1) % autocompleteItems.length } : null
        );
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAutocomplete((p) =>
          p ? { ...p, selectedIdx: (p.selectedIdx - 1 + autocompleteItems.length) % autocompleteItems.length } : null
        );
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        const chosen = autocompleteItems[Math.min(autocomplete.selectedIdx, autocompleteItems.length - 1)];
        if (chosen) acceptCompletion(chosen);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setAutocomplete(null);
        savedAutocompleteScrollTop.current = 0;
        return;
      }
    }

    // Alt + H / Alt + J / Alt + K -> Open Code History & Inline Diff Switcher
    const altHistoryLetter =
      e.code === 'KeyH' ? 'h' : e.code === 'KeyJ' ? 'j' : e.code === 'KeyK' ? 'k' : e.key.toLowerCase();
    if (
      e.altKey &&
      !mod &&
      !e.shiftKey &&
      (altHistoryLetter === 'h' || altHistoryLetter === 'j' || altHistoryLetter === 'k') &&
      onRestoreSnapshot
    ) {
      e.preventDefault();
      e.stopPropagation();
      setHistoryOpen((v) => (altHistoryLetter === 'h' ? !v : true));
      return;
    }

    // Ctrl/Cmd + Alt + [ / ] -> Fold All / Unfold All blocks
    if (mod && e.altKey && !e.shiftKey && (e.key === '[' || e.key === ']' || e.code === 'BracketLeft' || e.code === 'BracketRight')) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === '[' || e.code === 'BracketLeft') foldAllTopLevel();
      else unfoldAllBlocks();
      return;
    }

    // Ctrl/Cmd + Shift + [ / ] -> Fold / Unfold current block
    if (mod && e.shiftKey && (e.key === '{' || e.key === '[' || e.key === '}' || e.key === ']' || e.code === 'BracketLeft' || e.code === 'BracketRight')) {
      const foldStart = findEnclosingFoldStart(foldRanges, activeLineIdx);
      if (foldStart !== -1) {
        e.preventDefault();
        e.stopPropagation();
        const isFold = e.key === '{' || e.key === '[' || e.code === 'BracketLeft';
        setFoldedStarts((prev) => {
          const next = new Set(prev);
          if (isFold) next.add(foldStart);
          else next.delete(foldStart);
          return next;
        });
        return;
      }
    }

    // Ctrl/Cmd + D (without Shift) -> Multi-Cursor: Select word / Add next occurrence
    if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      e.stopPropagation();
      const taEl = e.currentTarget;
      const text = taEl.value;
      const sStart = taEl.selectionStart ?? viewCursor;
      const sEnd = taEl.selectionEnd ?? viewCursor;

      if (multiRanges.length === 0 && sStart === sEnd) {
        const word = getWordBoundsAt(text, sStart);
        if (word.end > word.start) {
          setMultiRanges([word]);
          setMouseSelection(null);
          suppressNextSelectOffsetRef.current = word.end;
          taEl.setSelectionRange(word.start, word.end);
          onStatusToast(`Selected "${text.slice(word.start, word.end)}"`);
        }
        return;
      }

      const baseRanges: MultiCursorRange[] =
        multiRanges.length > 0 ? multiRanges : [{ start: sStart, end: sEnd }];
      const first = baseRanges[0];
      const needle = text.slice(first.start, first.end);
      const nextMatch = findNextOccurrence(text, needle, baseRanges);
      if (nextMatch) {
        const updated = normalizeMultiRanges([...baseRanges, nextMatch]);
        setMultiRanges(updated);
        setMouseSelection(null);
        suppressNextSelectOffsetRef.current = nextMatch.end;
        taEl.setSelectionRange(nextMatch.start, nextMatch.end);
        onStatusToast(`${updated.length} cursors active`);
      } else {
        onStatusToast('No more occurrences found');
      }
      return;
    }

    // Ctrl/Cmd + Shift + L -> Multi-Cursor: Select all occurrences of word/selection
    if (mod && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      e.stopPropagation();
      const taEl = e.currentTarget;
      const text = taEl.value;
      const sStart = taEl.selectionStart ?? viewCursor;
      const sEnd = taEl.selectionEnd ?? viewCursor;
      let needle = sEnd > sStart ? text.slice(sStart, sEnd) : '';
      if (!needle && multiRanges.length > 0) {
        needle = text.slice(multiRanges[0].start, multiRanges[0].end);
      }
      if (!needle) {
        const word = getWordBoundsAt(text, sStart);
        needle = text.slice(word.start, word.end);
      }
      const allRanges = findAllOccurrences(text, needle);
      if (allRanges.length > 0) {
        setMultiRanges(allRanges);
        setMouseSelection(null);
        const last = allRanges[allRanges.length - 1];
        suppressNextSelectOffsetRef.current = last.end;
        taEl.setSelectionRange(last.start, last.end);
        onStatusToast(`Selected all ${allRanges.length} occurrences`);
      }
      return;
    }

    if (e.key === 'Escape') {
      if (referencesPeek && onCloseReferencesPeek) {
        e.preventDefault();
        onCloseReferencesPeek();
        return;
      }
      if (multiRanges.length > 0) {
        e.preventDefault();
        const primary = multiRanges[multiRanges.length - 1];
        setMultiRanges([]);
        const taEl = e.currentTarget;
        suppressNextSelectOffsetRef.current = primary.end;
        taEl.setSelectionRange(primary.end, primary.end);
        return;
      }
      if (popover) setPopover(null);
      if (mouseSelection) {
        setMouseSelection(null);
        textareaRef.current?.setSelectionRange(viewCursor, viewCursor);
      }
    }

    const isInsertLike = vim.subMode === 'insert';
    const ta = e.currentTarget;
    const liveVal = ta.value;
    const selStart = ta.selectionStart ?? viewCursor;
    const selEnd = ta.selectionEnd ?? viewCursor;
    lastKeyEventRef.current = { key: e.key, repeat: e.repeat };

    // Multi-Cursor Simultaneous Editing Engine (typing, backspace, delete, enter, tab, left/right)
    if (multiRanges.length > 1 && isInsertLike && !mod && !e.altKey) {
      let op: MultiEditOp | null = null;
      let soundKind: KeySoundKind = 'type';

      if (e.key === 'Backspace') {
        op = { kind: 'backspace' };
        soundKind = 'delete';
      } else if (e.key === 'Delete') {
        op = { kind: 'delete' };
        soundKind = 'delete';
      } else if (e.key === 'Enter') {
        op = { kind: 'insert', text: '\n' };
        soundKind = 'enter';
      } else if (e.key === 'Tab') {
        op = { kind: 'insert', text: ' '.repeat(settings.tabSize) };
        soundKind = 'type';
      } else if (e.key === 'ArrowLeft') {
        op = { kind: 'moveLeft' };
        soundKind = 'move';
      } else if (e.key === 'ArrowRight') {
        op = { kind: 'moveRight' };
        soundKind = 'move';
      } else if (e.key.length === 1) {
        op = { kind: 'insert', text: e.key };
        soundKind = 'type';
      }

      if (op) {
        e.preventDefault();
        const res = applyMultiCursorOp(liveVal, multiRanges, op);
        const lastRange = res.nextRanges[res.nextRanges.length - 1] ?? { start: 0, end: 0 };
        setMultiRanges(res.nextRanges);
        setMouseSelection(null);
        if (op.kind === 'moveLeft' || op.kind === 'moveRight') {
          suppressNextSelectOffsetRef.current = lastRange.end;
          ta.setSelectionRange(lastRange.end, lastRange.end);
          snapCaretImmediately(liveVal, lastRange.end, ta);
          const realPos = viewOffsetToRealOffset(lastRange.end, lines, foldProjection);
          onCursorChange(realPos, Math.round((realPos / Math.max(1, file.content.length)) * 100));
        } else {
          const reconciled = reconcileFoldedEdit(res.nextText, lines, foldProjection);
          if (reconciled.shiftedFoldStarts) setFoldedStarts(reconciled.shiftedFoldStarts);
          const nextFullLines = reconciled.nextFullText.split('\n');
          const nextFoldStarts = reconciled.shiftedFoldStarts ?? foldedStarts;
          const nextProj = buildFoldProjection(
            reconciled.nextFullText,
            nextFullLines,
            computeFoldRanges(nextFullLines, file.language),
            nextFoldStarts
          );
          const realCursor = viewOffsetToRealOffset(lastRange.end, nextFullLines, nextProj);
          pendingProgrammaticCursorRef.current = realCursor;
          snapCaretImmediately(res.nextText, lastRange.end, ta);
          onChangeContent(reconciled.nextFullText, realCursor);
          if (!e.repeat && soundKind === 'type') onRecordKeystroke();
        }
        playTypingSound(e.repeat, soundKind);
        return;
      }
    }

    // nvim-autopairs plugin (live DOM value + synchronous programmatic caret sync)
    if (isInsertLike && activePlugins.has('windwp.nvim-autopairs') && !mod && !e.altKey) {
      const nextChar = liveVal[selEnd];
      // Auto-delete matching empty pair on Backspace: `[]`, `()`, `{}`, `""`, `''`
      if (e.key === 'Backspace' && selStart === selEnd && selStart > 0) {
        const prevChar = liveVal[selStart - 1];
        const expectedClosing = AUTO_PAIR_MAP[prevChar];
        if (expectedClosing && nextChar === expectedClosing) {
          e.preventDefault();
          recordUndoCheckpoint(true);
          const nextContent = liveVal.slice(0, selStart - 1) + liveVal.slice(selEnd + 1);
          const nextCursor = selStart - 1;
          pendingProgrammaticCursorRef.current = nextCursor;
          snapCaretImmediately(nextContent, nextCursor, ta, true);
          setMouseSelection(null);
          onChangeContent(nextContent, nextCursor);
          playTypingSound(e.repeat, 'delete');
          return;
        }
      }

      if (selStart === selEnd && CLOSING_CHARS.has(e.key) && nextChar === e.key) {
        e.preventDefault();
        const nextPos = selStart + 1;
        pendingProgrammaticCursorRef.current = nextPos;
        suppressNextSelectOffsetRef.current = nextPos;
        ta.setSelectionRange(nextPos, nextPos);
        snapCaretImmediately(liveVal, nextPos, ta);
        onCursorChange(nextPos, Math.round((nextPos / Math.max(1, liveVal.length)) * 100));
        playTypingSound(e.repeat);
        return;
      }

      const closing = AUTO_PAIR_MAP[e.key];
      const beforeCursor = liveVal.slice(Math.max(0, selStart - 3), selStart);
      const isPythonStringPrefix =
        (e.key === '"' || e.key === "'") &&
        /(?:^|[^A-Za-z0-9_])(?:[fFrRbBuU]|[rR][fF]|[fF][rR]|[rR][bB]|[bB][rR])$/.test(beforeCursor);
      const allowQuotePair =
        (e.key !== '"' && e.key !== "'") ||
        isPythonStringPrefix ||
        !/[A-Za-z0-9_]/.test(liveVal[selStart - 1] ?? '');
      if (closing && allowQuotePair) {
        e.preventDefault();
        recordUndoCheckpoint(true);
        const selectedText = liveVal.slice(selStart, selEnd);
        const nextContent =
          liveVal.slice(0, selStart) + e.key + selectedText + closing + liveVal.slice(selEnd);
        const nextCursor = selStart + 1 + selectedText.length;
        pendingProgrammaticCursorRef.current = nextCursor;
        snapCaretImmediately(nextContent, nextCursor, ta);
        setMouseSelection(null);
        onChangeContent(nextContent, nextCursor);
        playTypingSound(e.repeat);
        return;
      }
    }

    // Smart Auto-Indent on Enter (including clean pair expansion for {}, (), [])
    if (e.key === 'Enter' && isInsertLike && !e.shiftKey) {
      e.preventDefault();
      recordUndoCheckpoint(true);
      const lineStart = selStart === 0 ? 0 : liveVal.lastIndexOf('\n', selStart - 1) + 1;
      const beforeInLine = liveVal.slice(lineStart, selStart);
      const baseIndent = beforeInLine.match(/^(\s*)/)?.[1] ?? '';
      const trimmedBefore = beforeInLine.trimEnd();
      const prevChar = liveVal[selStart - 1];
      const nextChar = liveVal[selEnd];
      const betweenBracketPair =
        selStart === selEnd &&
        ((prevChar === '{' && nextChar === '}') ||
          (prevChar === '(' && nextChar === ')') ||
          (prevChar === '[' && nextChar === ']'));

      if (betweenBracketPair) {
        const innerIndent = baseIndent + ' '.repeat(settings.tabSize);
        const insert = `\n${innerIndent}\n${baseIndent}`;
        const nextContent = liveVal.slice(0, selStart) + insert + liveVal.slice(selEnd);
        const nextCursor = selStart + 1 + innerIndent.length;
        pendingProgrammaticCursorRef.current = nextCursor;
        snapCaretImmediately(nextContent, nextCursor, ta);
        setMouseSelection(null);
        onChangeContent(nextContent, nextCursor);
        playTypingSound(e.repeat, 'enter');
        return;
      }

      const shouldIncrease =
        (file.language === 'python' && trimmedBefore.endsWith(':')) ||
        trimmedBefore.endsWith('{') ||
        trimmedBefore.endsWith('[') ||
        (file.language === 'lua' && /\b(then|do|function\([^)]*\))$/.test(trimmedBefore));
      const extraIndent = shouldIncrease ? ' '.repeat(settings.tabSize) : '';
      const insert = `\n${baseIndent}${extraIndent}`;
      const nextContent = liveVal.slice(0, selStart) + insert + liveVal.slice(selEnd);
      const nextCursor = selStart + insert.length;
      pendingProgrammaticCursorRef.current = nextCursor;
      snapCaretImmediately(nextContent, nextCursor, ta);
      setMouseSelection(null);
      onChangeContent(nextContent, nextCursor);
      playTypingSound(e.repeat, 'enter');
      return;
    }

    // Tab indentation
    if (e.key === 'Tab' && isInsertLike) {
      e.preventDefault();
      recordUndoCheckpoint(true);
      const spaces = ' '.repeat(settings.tabSize);
      const nextContent = liveVal.slice(0, selStart) + spaces + liveVal.slice(selEnd);
      const nextCursor = selStart + spaces.length;
      pendingProgrammaticCursorRef.current = nextCursor;
      snapCaretImmediately(nextContent, nextCursor, ta);
      setMouseSelection(null);
      onChangeContent(nextContent, nextCursor);
      playTypingSound(e.repeat, 'type');
      return;
    }

    // Instant zero-latency tactile audio for cursor navigation, editing, and rapid key-hold
    const isNavKey =
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowRight' ||
      e.key === 'ArrowUp' ||
      e.key === 'ArrowDown' ||
      e.key === 'Home' ||
      e.key === 'End' ||
      e.key === 'PageUp' ||
      e.key === 'PageDown';
    const isVimMotionKey =
      vim.subMode !== 'insert' &&
      !mod &&
      !e.altKey &&
      'hjklwbe0$gG{}%ft'.includes(e.key);

    if (isNavKey || isVimMotionKey) {
      playTypingSound(e.repeat, 'move');
      if (isNavKey) {
        // Never allow stale programmatic cursor locks or stale mouse selections to desync activeLineIdx
        pendingProgrammaticCursorRef.current = null;
        suppressNextSelectOffsetRef.current = null;
        if (!e.shiftKey && mouseSelection !== null) {
          setMouseSelection(null);
        }
        if (isInsertLike) {
          const targetTa = ta;
          window.requestAnimationFrame(() => {
            if (document.activeElement !== targetTa) return;
            const s = targetTa.selectionStart ?? 0;
            const en = targetTa.selectionEnd ?? 0;
            const p = targetTa.selectionDirection === 'backward' ? s : en;
            if (en === s) {
              setMouseSelection((prev) => (prev ? null : prev));
            }
            const realPos = viewOffsetToRealOffset(p, lines, foldProjection);
            const max = Math.max(1, targetTa.scrollHeight - targetTa.clientHeight);
            onCursorChange(realPos, Math.round((targetTa.scrollTop / max) * 100));
            snapCaretImmediately(targetTa.value, p, targetTa);
          });
        }
      }
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      playTypingSound(e.repeat, 'delete');
    } else if (e.key === 'Enter') {
      playTypingSound(e.repeat, 'enter');
    } else if (!mod && !e.altKey && e.key.length === 1) {
      playTypingSound(e.repeat, 'type');
      if (!e.repeat) onRecordKeystroke();
    }

    // Modal Neovim engine (never intercept Alt+<key> or Ctrl+Shift+<key> IDE shortcuts like Ctrl+Shift+X, Alt+T, Alt+W)
    if (!e.altKey && !(mod && e.shiftKey) && (liveVimStateRef.current.subMode !== 'insert' || e.key === 'Escape')) {
        const prevRegister = liveVimStateRef.current.register;
        const res = handleVimKey(
          e.key,
          mod,
          file.content,
          liveVimCursorRef.current,
          liveVimStateRef.current,
          customKeymaps,
          settings.leaderKey
        );
        if (res.handled) {
          e.preventDefault();
          // Mirror every Vim yank / delete register update to the OS system clipboard
          if (res.vim.register && res.vim.register !== prevRegister) {
            writeToSystemClipboard(res.vim.register);
          }
          if (e.key === 'Escape') setAutocomplete(null);
          if (mouseSelection) {
            setMouseSelection(null);
          }
          liveVimCursorRef.current = res.cursor;
          liveVimStateRef.current = res.vim;
          inFlightVimCursorRef.current = res.cursor;
          pendingProgrammaticCursorRef.current = res.cursor;
          const savedScrollTop = ta.scrollTop;
          const savedScrollLeft = ta.scrollLeft;
          // Sync native textarea selection in visual mode so copy/onSelect stay exact
          if (
            res.vim.subMode === 'visual' ||
            res.vim.subMode === 'visual_line'
          ) {
            const vStart = realOffsetToViewOffset(res.selectionStart, lines, foldProjection);
            const vEnd = realOffsetToViewOffset(res.selectionEnd, lines, foldProjection);
            suppressNextSelectOffsetRef.current = vStart;
            ta.setSelectionRange(vStart, vEnd);
          } else {
            const vPos = realOffsetToViewOffset(res.cursor, lines, foldProjection);
            suppressNextSelectOffsetRef.current = vPos;
            ta.setSelectionRange(vPos, vPos);
          }
          // Restore scroll position before scrolloff calc so native textarea scroll never causes a double jump
          if (ta.scrollTop !== savedScrollTop) ta.scrollTop = savedScrollTop;
          if (ta.scrollLeft !== savedScrollLeft) ta.scrollLeft = savedScrollLeft;
          // Instant 0ms GPU caret glide + smooth 1-line scrolloff auto-scroll BEFORE React renders
          if (res.text === file.content) {
            const snapOffset = realOffsetToViewOffset(res.cursor, lines, foldProjection);
            snapCaretImmediately(foldProjection.viewText, snapOffset, ta, true);
          } else {
            snapCaretImmediately(res.text, res.cursor, ta, true);
          }
          const isPureRepeatMotion =
            e.repeat &&
            res.text === file.content &&
            res.vim.subMode === 'normal' &&
            !res.openCommandDock &&
            !res.openSearchPrompt &&
            !res.dispatchCommand &&
            !res.jumpWikilinkUnderCursor &&
            !res.previewWikilinkUnderCursor;

          if (isPureRepeatMotion) {
            // Coalesce parent React updates per animation frame so held j/k glides 1 line per tick at 60Hz
            pendingVimFlushRef.current = {
              cursor: res.cursor,
              vim: res.vim,
              pct: Math.round((res.cursor / Math.max(1, file.content.length)) * 100),
            };
            if (vimRepeatFlushRafRef.current === null) {
              vimRepeatFlushRafRef.current = window.requestAnimationFrame(() => {
                vimRepeatFlushRafRef.current = null;
                const pending = pendingVimFlushRef.current;
                if (!pending) return;
                pendingVimFlushRef.current = null;
                inFlightVimCursorRef.current = pending.cursor;
                onVimChange(pending.vim);
                onCursorChange(pending.cursor, pending.pct);
              });
            }
          } else {
            pendingVimFlushRef.current = null;
            if (vimRepeatFlushRafRef.current !== null) {
              window.cancelAnimationFrame(vimRepeatFlushRafRef.current);
              vimRepeatFlushRafRef.current = null;
            }
            onVimChange(res.vim);
            if (res.text !== file.content) {
              onChangeContent(res.text, res.cursor);
            } else {
              onCursorChange(res.cursor, Math.round((res.cursor / Math.max(1, file.content.length)) * 100));
            }
          }
          if (res.openCommandDock) onOpenCommandDock();
          if (res.openSearchPrompt) {
            setSearchOpen(true);
            setSearchInput(vim.searchQuery);
          }
          if (res.dispatchCommand) onDispatchCommand(res.dispatchCommand);
          if (res.jumpWikilinkUnderCursor) {
            const match = getWikilinkAtOffset(cursor) ?? wikilinksByLine.get(activeLineIdx)?.[0];
            if (match) {
              onOpenWikilink(match.target);
            } else {
              const ident = getIdentifierAtOffset(file.content, res.cursor);
              if (ident) {
                void handleLspJumpToDefinition(res.cursor, ident.name);
              } else {
                onStatusToast('No symbol or [[wikilink]] under cursor');
              }
            }
          }
          if (res.previewWikilinkUnderCursor) {
            const match = getWikilinkAtOffset(cursor) ?? wikilinksByLine.get(activeLineIdx)?.[0];
            if (match && containerRef.current) {
              const rect = containerRef.current.getBoundingClientRect();
              const cc = caretCoordsRef.current;
              showPopoverAt(
                match.target,
                rect.left + gutterWidth + cc.x,
                rect.top + cc.y + lineHeight,
                match.inComment,
                true
              );
            } else {
              const cc = caretCoordsRef.current;
              void handleTriggerLspHover(res.cursor, gutterWidth + cc.x, cc.y + lineHeight + 26).then(
                (shown) => {
                  if (!shown) {
                    onStatusToast('No LSP hover info at cursor');
                  }
                }
              );
            }
          }
          if (res.foldAction) {
            if (res.foldAction === 'closeAll') foldAllTopLevel();
            else if (res.foldAction === 'openAll') unfoldAllBlocks();
            else {
              const target = findEnclosingFoldStart(foldRanges, activeLineIdx);
              if (target === -1) {
                onStatusToast('No foldable block at cursor');
              } else {
                setFoldedStarts((prev) => {
                  const next = new Set(prev);
                  if (res.foldAction === 'close') next.add(target);
                  else if (res.foldAction === 'open') next.delete(target);
                  else if (next.has(target)) next.delete(target);
                  else next.add(target);
                  return next;
                });
              }
            }
          }
          if (res.statusMessage) onStatusToast(res.statusMessage);
          return;
        }
    }
  };

  const handleCodeMouseMove = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    if (isMouseDraggingRef.current) {
      const ta = e.currentTarget;
      const start = ta.selectionStart ?? 0;
      const end = ta.selectionEnd ?? 0;
      if (end > start) {
        setMouseSelection((prev) =>
          prev && prev.start === start && prev.end === end ? prev : { start, end }
        );
      } else {
        setMouseSelection((prev) => (prev ? null : prev));
      }
      return;
    }

    const clientX = e.clientX;
    const clientY = e.clientY;
    const ta = e.currentTarget;

    if (isLspSupportedLang && !settings.wordWrap) {
      if (lspHoverTimerRef.current !== null) {
        window.clearTimeout(lspHoverTimerRef.current);
        lspHoverTimerRef.current = null;
      }
      const rectSnapshot = ta.getBoundingClientRect();
      const scrollLeftSnapshot = ta.scrollLeft;
      const scrollTopSnapshot = ta.scrollTop;
      const relX = clientX - rectSnapshot.left + scrollLeftSnapshot - CODE_PAD_LEFT;
      const relY = clientY - rectSnapshot.top + scrollTopSnapshot - CODE_PAD_TOP;
      const hLine = Math.floor(relY / lineHeight);
      const hCol = Math.floor(relX / charWidth);
      if (hLine >= 0 && hCol >= 0) {
        lspHoverTimerRef.current = window.setTimeout(() => {
          lspHoverTimerRef.current = null;
          const realLine = foldProjection.viewToRealLine[hLine] ?? hLine;
          const lineText = lines[realLine] ?? '';
          if (hCol > lineText.length) return;
          let off = 0;
          for (let i = 0; i < realLine; i++) off += (lines[i]?.length ?? 0) + 1;
          off += hCol;
          const ident = getIdentifierAtOffset(file.content, off);
          if (!ident) return;
          const screenLeft = gutterWidth + (clientX - rectSnapshot.left);
          const screenTop = clientY - rectSnapshot.top + lineHeight + 6;
          void handleTriggerLspHover(off, screenLeft, screenTop, true);
        }, 520);
      }
    }

    if (!commentWikilinksEnabled || allWikilinks.length === 0) return;
    if (hoverRafRef.current) return;
    hoverRafRef.current = window.requestAnimationFrame(() => {
      hoverRafRef.current = null;
      const rect = ta.getBoundingClientRect();
      const relX = clientX - rect.left + ta.scrollLeft - CODE_PAD_LEFT;
      const relY = clientY - rect.top + ta.scrollTop - CODE_PAD_TOP;
      const hoveredLine = Math.floor(relY / lineHeight);
      const hoveredCol = Math.floor(relX / charWidth);

      const lineLinks = wikilinksByLine.get(hoveredLine);
      const hit = lineLinks?.find((w) => hoveredCol >= w.colStart && hoveredCol <= w.colEnd);
      if (hit) {
        setHoveredCommentLink(hit);
        setHoveredFoldLine((prev) => (prev !== null ? null : prev));
        showPopoverAt(hit.target, clientX, clientY + 6, hit.inComment, false);
      } else {
        setHoveredCommentLink((prev) => (prev ? null : prev));
        if (popover && !popover.pinned) scheduleHidePopover();
        if (!settings.wordWrap && foldProjection.isFolded) {
          const realLine = foldProjection.viewToRealLine[hoveredLine] ?? hoveredLine;
          const hidden = foldProjection.hiddenCountByRealStart.get(realLine) ?? 0;
          if (hidden > 0) {
            const rawLen = (foldProjection.visibleLines[hoveredLine] ?? '').trimEnd().length;
            const hitStartCol = Math.max(0, rawLen - 1);
            const hitEndCol = rawLen + 14;
            if (hoveredCol >= hitStartCol && hoveredCol <= hitEndCol) {
              setHoveredFoldLine((prev) => (prev === realLine ? prev : realLine));
              return;
            }
          }
        }
        setHoveredFoldLine((prev) => (prev !== null ? null : prev));
      }
    });
  };

  const handleCodeClick = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    onFocusPane?.();
    if (hoveredFoldLine !== null && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      toggleFoldAtRealLine(hoveredFoldLine);
      setHoveredFoldLine(null);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && hoveredCommentLink) {
      e.preventDefault();
      onOpenWikilink(hoveredCommentLink.target);
      setPopover(null);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const ta = e.currentTarget;
      const clickedViewOffset = ta.selectionStart ?? viewCursor;
      const clickedRealOffset = viewOffsetToRealOffset(clickedViewOffset, lines, foldProjection);
      const ident = getIdentifierAtOffset(file.content, clickedRealOffset);
      if (ident) {
        e.preventDefault();
        void handleLspJumpToDefinition(clickedRealOffset, ident.name);
        return;
      }
    }
    if (lspHoverCard) setLspHoverCard(null);
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      const ta = e.currentTarget;
      const clickedOffset = ta.selectionStart ?? viewCursor;
      setMultiRanges((prev) => {
        const base = prev.length > 0 ? prev : [{ start: viewCursor, end: viewCursor }];
        const existingIdx = base.findIndex((r) => r.start === clickedOffset && r.end === clickedOffset);
        if (existingIdx !== -1 && base.length > 1) {
          return base.filter((_, idx) => idx !== existingIdx);
        }
        return normalizeMultiRanges([...base, { start: clickedOffset, end: clickedOffset }]);
      });
      return;
    }
    if (multiRanges.length > 0) {
      setMultiRanges([]);
    }
  };

  const syncCodeScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    const top = el.scrollTop;
    const left = el.scrollLeft;
    applyScrollTransform(top, left);

    if (!settings.wordWrap) {
      // O(1) GPU-aligned caret reposition on scroll: scrolling never changes caret content coordinates
      const viewX = caretContentCoordsRef.current.contentX - left;
      const viewY = caretContentCoordsRef.current.contentY - top;
      caretCoordsRef.current = { x: viewX, y: viewY };
      caretRef.current?.setPosition(viewX, viewY, false, false);
    } else {
      const liveOffset =
        pendingProgrammaticCursorRef.current !== null
          ? realOffsetToViewOffset(pendingProgrammaticCursorRef.current, lines, foldProjection)
          : isBlockCursor
            ? realOffsetToViewOffset(
                inFlightVimCursorRef.current ?? liveVimCursorRef.current ?? cursor,
                lines,
                foldProjection
              )
            : document.activeElement === el && el.selectionStart === el.selectionEnd
              ? el.selectionStart
              : viewCursor;
      const measured = measureWrappedTextareaCaret(el, liveOffset);
      caretContentCoordsRef.current = { contentX: measured.x + left, contentY: measured.y + top };
      caretCoordsRef.current = measured;
      caretRef.current?.setPosition(measured.x, measured.y, false, false);
    }

    if (autocomplete) {
      setAutocompleteScrollRev((r) => r + 1);
    }

    // Debounce parent scrollPct updates so wheel scrolling NEVER re-renders AppContainer per frame
    if (scrollPctTimerRef.current) window.clearTimeout(scrollPctTimerRef.current);
    scrollPctTimerRef.current = window.setTimeout(() => {
      scrollPctTimerRef.current = null;
      const ta = textareaRef.current;
      if (!ta) return;
      const max = Math.max(1, ta.scrollHeight - ta.clientHeight);
      const currentPos =
        !isBlockCursor && document.activeElement === ta && ta.selectionStart === ta.selectionEnd
          ? viewOffsetToRealOffset(ta.selectionStart, lines, foldProjection)
          : cursor;
      onCursorChange(currentPos, Math.round((ta.scrollTop / max) * 100));
    }, 140);
  };

  const jumpToLine = (lineIdx: number) => {
    const clampedIdx = Math.max(0, Math.min(lineIdx, lines.length - 1));
    const offset = lineStartOffsets[clampedIdx] ?? 0;
    pendingProgrammaticCursorRef.current = offset;
    setMouseSelection(null);
    onCursorChange(offset, Math.round((clampedIdx / Math.max(1, lines.length - 1)) * 100));
    if (textareaRef.current) {
      let targetScrollTop = Math.max(0, clampedIdx * lineHeight - textareaRef.current.clientHeight * 0.35);
      if (settings.wordWrap && preContentRef.current) {
        const lineEl = preContentRef.current.querySelector<HTMLElement>(`[data-code-line="${clampedIdx}"]`);
        if (lineEl) {
          targetScrollTop = Math.max(0, lineEl.offsetTop - textareaRef.current.clientHeight * 0.35);
        }
      }
      textareaRef.current.scrollTo({ top: targetScrollTop, behavior: 'auto' });
      applyScrollTransform(textareaRef.current.scrollTop, textareaRef.current.scrollLeft);
      suppressNextSelectOffsetRef.current = offset;
      textareaRef.current.setSelectionRange(offset, offset);
      textareaRef.current.focus({ preventScroll: true });
    }
  };

  // Auto-keep active completion item scrolled into view on ArrowUp/ArrowDown
  useEffect(() => {
    if (!autocomplete || !autocompleteListRef.current) return;
    const activeBtn = autocompleteListRef.current.children[autocomplete.selectedIdx] as HTMLElement | undefined;
    activeBtn?.scrollIntoView({ block: 'nearest' });
  }, [autocomplete?.selectedIdx, autocomplete]);

  const autocompleteCoords = useMemo(() => {
    if (!autocomplete) {
      return { left: 24, top: 64 as number | undefined, bottom: undefined as number | undefined, maxListH: 210 };
    }
    const menuWidth = 348;
    const itemCount = Math.min(autocompleteItems.length, 7);
    const activeItem =
      autocompleteItems[Math.min(autocomplete.selectedIdx, Math.max(0, autocompleteItems.length - 1))];
    const docH = activeItem?.documentation ? 40 : 0;
    const estimatedMenuH = itemCount * 28 + docH + 14;

    let anchorX: number;
    let anchorY: number;
    if (textareaRef.current) {
      const ta = textareaRef.current;
      const anchor = !settings.wordWrap
        ? computeFastMonospaceCaret(
            file.content,
            autocomplete.triggerOffset,
            lineHeight,
            charWidth,
            settings.tabSize,
            ta.scrollLeft,
            ta.scrollTop
          )
        : measureWrappedTextareaCaret(ta, autocomplete.triggerOffset);
      if (containerRef.current) {
        const containerRect = containerRef.current.getBoundingClientRect();
        const taRect = ta.getBoundingClientRect();
        anchorX = taRect.left - containerRect.left + anchor.x;
        anchorY = taRect.top - containerRect.top + anchor.y;
      } else {
        anchorX = gutterWidth + anchor.x;
        anchorY = anchor.y;
      }
    } else {
      anchorX = gutterWidth + CODE_PAD_LEFT + autocomplete.anchorCol * charWidth;
      anchorY = CODE_PAD_TOP + autocomplete.anchorLine * lineHeight;
    }

    const left = Math.max(12, Math.min(anchorX, Math.max(12, containerSize.width - menuWidth - 16)));
    const spaceBelow = Math.max(0, containerSize.height - (anchorY + lineHeight + 8) - 12);
    const spaceAbove = Math.max(0, anchorY - 12);

    // Always place cleanly below the cursor line (6px gap) when space permits, or 6px above cursor line
    if (spaceBelow >= estimatedMenuH || (spaceBelow >= 120 && spaceBelow >= spaceAbove)) {
      const top = Math.max(8, Math.min(anchorY + lineHeight + 6, containerSize.height - 96));
      const maxListH = Math.max(84, Math.min(210, spaceBelow - docH - 14));
      return { left, top, bottom: undefined, maxListH };
    }

    const bottom = Math.max(12, containerSize.height - anchorY + 6);
    const maxListH = Math.max(84, Math.min(210, spaceAbove - docH - 14));
    return { left, top: undefined, bottom, maxListH };
  }, [
    autocomplete,
    autocompleteItems,
    autocompleteScrollRev,
    file.content,
    gutterWidth,
    charWidth,
    lineHeight,
    containerSize,
    settings.wordWrap,
    settings.tabSize,
  ]);

  const showCustomCaret = focused && multiRanges.length < 2;
  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warnCount = diagnostics.filter((d) => d.severity === 'warning').length;
  const infoCount = diagnostics.filter((d) => d.severity === 'info').length;

  return (
    <div
      ref={containerRef}
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{
        backgroundColor: palette.bg,
        fontFamily: `"${settings.fontFamily}", monospace`,
      }}
    >
      {/* Hidden exact-font DOM glyph probe (re-measures automatically when webfonts load) */}
      <span
        ref={charMeasureRef}
        aria-hidden="true"
        className="pointer-events-none fixed top-[-9999px] left-[-9999px] whitespace-pre opacity-0 select-none"
        style={{
          fontFamily: `"${settings.fontFamily}", monospace`,
          fontSize: `${effectiveFontSize}px`,
          fontWeight: 400,
          fontStyle: 'normal',
          letterSpacing: '0px',
          lineHeight: `${lineHeight}px`,
        }}
      >
        MMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMM
      </span>

      {/* Single Unified Breadcrumb & Compact Actions Row (eliminates redundant 28px 3rd header bar!) */}
      <BreadcrumbBar
        file={file}
        files={files}
        activeBreadcrumbChain={activeBreadcrumbChain}
        breadcrumbSymbols={breadcrumbSymbols}
        palette={palette}
        searchOpen={searchOpen}
        lineCount={foldProjection.visibleLines.length}
        virtualized={!settings.wordWrap && foldProjection.visibleLines.length > VIRTUALIZE_THRESHOLD}
        onToggleSearch={() => setSearchOpen((v) => !v)}
        onJumpToLine={jumpToLine}
        onOpenFileById={onOpenFileById}
        onOpenWikilink={onOpenWikilink}
        onFocusEditor={() => textareaRef.current?.focus({ preventScroll: true })}
        trailingActions={
          <EditorActionBar
            palette={palette}
            canFormat={(isPythonFile && blackFormatterActive) || isSqlFile}
            onFormat={() => {
              const formatted = isSqlFile
                ? formatSqlCode(file.content, settings.sqlFormatUppercase ?? true)
                : formatPythonCode(file.content);
              if (formatted === file.content) {
                onStatusToast(isSqlFile ? 'SQL already formatted' : 'Already formatted');
              } else {
                recordUndoCheckpoint(true);
                onChangeContent(formatted, Math.min(cursor, formatted.length));
                onStatusToast(isSqlFile ? `Formatted SQL (${settings.sqlDialect})` : 'Formatted Python');
              }
            }}
            canShowHistory={Boolean(onRestoreSnapshot)}
            historyOpen={historyOpen}
            onToggleHistory={() => setHistoryOpen((v) => !v)}
            canDebug={Boolean(isPythonFile && onDebugCodeFile)}
            isDebugging={Boolean(debugActiveLine)}
            onDebug={onDebugCodeFile}
            canRun={Boolean((isPythonFile || isRunnableJs || isSqlFile) && onRunCodeFile)}
            isSqlFile={isSqlFile}
            isPythonFile={isPythonFile}
            onRun={onRunCodeFile}
            leading={
              <>
                {(errorCount > 0 || warnCount > 0 || infoCount > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      const first = diagnostics[0];
                      if (first) jumpToLine(first.line - 1);
                    }}
                    data-tooltip={diagnostics[0]?.message || 'Jump to first diagnostic'}
                    className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-1.5 py-0.5 whitespace-nowrap hover:bg-white/6"
                  >
                    {errorCount > 0 && (
                      <span className="flex items-center gap-0.5 text-rose-400 tabular-nums">
                        <AlertCircle className="h-3 w-3" />
                        {errorCount}
                      </span>
                    )}
                    {warnCount > 0 && (
                      <span className="flex items-center gap-0.5 text-amber-400 tabular-nums">
                        <AlertTriangle className="h-3 w-3" />
                        {warnCount}
                      </span>
                    )}
                    {infoCount > 0 && errorCount === 0 && warnCount === 0 && (
                      <span className="font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
                        {infoCount}
                      </span>
                    )}
                  </button>
                )}

                {isLuaConfig && savedContentBaseline !== undefined && file.content !== savedContentBaseline && (
                  <button
                    type="button"
                    onClick={onApplyLuaConfig}
                    data-tooltip="Apply init.lua live"
                    data-shortcut-action="saveFile"
                    data-shortcut="Ctrl+S"
                    className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
                    style={{ backgroundColor: palette.accent, color: palette.bg }}
                  >
                    <RefreshCw className="h-3 w-3" />
                    Apply
                  </button>
                )}

                {multiRanges.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setMultiRanges([])}
                    data-tooltip="Collapse multi-cursors (Esc)"
                    className="cursor-pointer rounded-[5px] px-1.5 py-0.5 font-mono text-[10.5px] font-medium tabular-nums whitespace-nowrap"
                    style={{
                      backgroundColor: hexWithAlpha(palette.accent, 0.16),
                      color: palette.accent,
                    }}
                  >
                    {multiRanges.length} cursors
                  </button>
                )}

                {foldRanges.size > 0 && (
                  <button
                    type="button"
                    onClick={() => (foldedStarts.size > 0 ? unfoldAllBlocks() : foldAllTopLevel())}
                    data-tooltip={
                      foldedStarts.size > 0
                        ? `Unfold all blocks (Ctrl+Alt+] / zR)`
                        : `Fold all top-level blocks (Ctrl+Alt+[ / zM)`
                    }
                    className="flex cursor-pointer items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[10.5px] font-medium whitespace-nowrap transition-colors hover:bg-white/6"
                    style={{ color: foldedStarts.size > 0 ? palette.accent : palette.muted }}
                  >
                    {foldedStarts.size > 0 ? (
                      <>
                        <ChevronsUpDown className="h-3 w-3" />
                        <span>Unfold ({foldedStarts.size})</span>
                      </>
                    ) : (
                      <>
                        <ChevronsDownUp className="h-3 w-3" />
                        <span>Fold All</span>
                      </>
                    )}
                  </button>
                )}

                {activeSelection && onAskMentorSelection && (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      const startReal = foldProjection.viewToRealLine[activeSelection.startLine] ?? activeSelection.startLine;
                      const endReal = foldProjection.viewToRealLine[activeSelection.endLine] ?? activeSelection.endLine;
                      const snippet = lines.slice(startReal, endReal + 1).join('\n');
                      onAskMentorSelection(snippet, startReal + 1, endReal + 1);
                    }}
                    data-tooltip="Ask AI Mentor to explain or review selected lines"
                    className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap"
                    style={{
                      backgroundColor: hexWithAlpha(palette.accent, 0.16),
                      color: palette.accent,
                    }}
                  >
                    <MessageSquare className="h-3 w-3" />
                    Ask Mentor
                  </button>
                )}
              </>
            }
          />
        }
      />

      {/* Floating Find & Replace Bar (Ctrl+F / Ctrl+H / Vim `/`) with Regex & Whole Word */}
      {searchOpen && (() => {
        const needle = searchInput;
        const { matches, activeIdx: activeMatchIdx, regexError } = searchResult;

        const jumpToMatch = (dir: 1 | -1) => {
          if (matches.length === 0) {
            if (needle) onStatusToast(regexError ? `Regex error: ${regexError}` : `No matches for "${needle}"`);
            return;
          }
          onVimChange({ ...vim, searchQuery: needle });
          let targetIdx: number;
          if (dir === 1) {
            const next = matches.findIndex((m) => m.start > cursor);
            targetIdx = next !== -1 ? next : 0;
          } else {
            let prev = -1;
            for (let k = matches.length - 1; k >= 0; k--) {
              if (matches[k].start < cursor) {
                prev = k;
                break;
              }
            }
            targetIdx = prev !== -1 ? prev : matches.length - 1;
          }
          const offset = matches[targetIdx].start;
          pendingProgrammaticCursorRef.current = offset;
          onCursorChange(offset, Math.round((offset / Math.max(1, file.content.length)) * 100));
        };

        const replaceCurrent = () => {
          if (matches.length === 0 || !needle) return;
          const exactIdx = matches.findIndex((m) => m.start >= cursor);
          const target = matches[exactIdx !== -1 ? exactIdx : 0];
          const nextContent =
            file.content.slice(0, target.start) + replaceInput + file.content.slice(target.end);
          const nextCursor = target.start + replaceInput.length;
          pendingProgrammaticCursorRef.current = nextCursor;
          onChangeContent(nextContent, nextCursor);
          onStatusToast(`Replaced 1 occurrence`);
        };

        const replaceAllMatches = () => {
          if (matches.length === 0 || !needle || regexError) return;
          try {
            const pattern = searchRegex
              ? needle
              : needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const finalPattern = searchWholeWord ? `\\b(?:${pattern})\\b` : pattern;
            const rx = new RegExp(finalPattern, searchCaseSensitive ? 'g' : 'gi');
            const nextContent = file.content.replace(rx, replaceInput);
            const nextCursor = Math.min(cursor, nextContent.length);
            pendingProgrammaticCursorRef.current = nextCursor;
            onChangeContent(nextContent, nextCursor);
            onStatusToast(`Replaced ${matches.length} occurrence${matches.length === 1 ? '' : 's'}`);
          } catch {
            onStatusToast('Invalid regex replacement');
          }
        };

        return (
          <EditorFindBar
            palette={palette}
            keybindings={settings.keybindings}
            searchInput={searchInput}
            onSearchChange={setSearchInput}
            replaceOpen={replaceOpen}
            onToggleReplace={() => setReplaceOpen((v) => !v)}
            replaceInput={replaceInput}
            onReplaceChange={setReplaceInput}
            caseSensitive={searchCaseSensitive}
            onToggleCase={() => setSearchCaseSensitive((v) => !v)}
            wholeWord={searchWholeWord}
            onToggleWholeWord={() => setSearchWholeWord((v) => !v)}
            regex={searchRegex}
            onToggleRegex={() => setSearchRegex((v) => !v)}
            matchCount={matches.length}
            activeMatchIdx={activeMatchIdx}
            regexError={regexError}
            focusSignal={searchFocusSignal}
            onJumpMatch={jumpToMatch}
            onReplaceCurrent={replaceCurrent}
            onReplaceAll={replaceAllMatches}
            onClose={() => {
              setSearchOpen(false);
              textareaRef.current?.focus({ preventScroll: true });
            }}
          />
        );
      })()}

      {/* SINGLE UNIFIED CODE & DOCUMENT EDITOR SURFACE */}
      {(() => {
        const totalVisible = foldProjection.visibleLines.length;
        const isVirtualized = !settings.wordWrap && totalVisible > VIRTUALIZE_THRESHOLD;
        const visStart = isVirtualized ? Math.max(0, Math.min(virtualWindow.start, totalVisible)) : 0;
        const visEnd = isVirtualized
          ? Math.min(totalVisible, Math.max(visStart + 1, virtualWindow.end))
          : totalVisible;
        const renderedSlice = isVirtualized
          ? foldProjection.visibleLines.slice(visStart, visEnd)
          : foldProjection.visibleLines;
        const topSpacerPx = visStart * lineHeight;
        const bottomSpacerPx = Math.max(0, totalVisible - visEnd) * lineHeight;

        return (
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {settings.showLineNumbers && (
          <div
            ref={gutterRef}
            className="group/gutter shrink-0 overflow-hidden select-none"
            style={{
              width: `${gutterWidth}px`,
              backgroundColor: 'transparent',
              fontSize: `${Math.max(10, effectiveFontSize - 1.5)}px`,
              lineHeight: `${lineHeight}px`,
            }}
          >
            <div
              ref={gutterContentRef}
              className="will-change-transform"
              style={{
                paddingTop: `${CODE_PAD_TOP}px`,
                paddingBottom: '120px',
              }}
            >
              {topSpacerPx > 0 && <div aria-hidden="true" style={{ height: `${topSpacerPx}px` }} />}
              {renderedSlice.map((_, sliceIdx) => {
                const viewIdx = visStart + sliceIdx;
                const realLine = foldProjection.viewToRealLine[viewIdx] ?? viewIdx;
                const isActive = realLine === activeLineIdx;
                const isDebugLine = debugActiveLine === realLine + 1;
                const hasBreakpoint = isPythonFile && breakpointSet.has(realLine + 1);
                const canFold = foldRanges.has(realLine);
                const isFoldedHere = foldedStarts.has(realLine);
                const lineLinks = wikilinksByLine.get(realLine);
                const diag = diagnosticsByLine.get(realLine);
                const diffKind = diffLines.get(realLine);
                const displayNum =
                  settings.relativeLineNumbers && !isActive ? Math.abs(realLine - activeLineIdx) : realLine + 1;

                return (
                  <div
                    key={`${file.id}:${realLine}`}
                    data-gutter-line={realLine}
                    onClick={() => jumpToLine(realLine)}
                    onDoubleClick={
                      canFold
                        ? (e) => {
                            e.stopPropagation();
                            toggleFoldAtRealLine(realLine);
                          }
                        : undefined
                    }
                    data-tooltip={diag ? `${diag.source.toUpperCase()}: ${diag.message}` : undefined}
                    data-tooltip-pos="right"
                    className={`group relative flex cursor-pointer justify-end tabular-nums outline-none ${
                      settings.wordWrap ? 'items-start' : 'items-center'
                    } ${foldRanges.size > 0 ? 'gap-0.5 pr-1' : 'gap-1 pr-2'}`}
                    style={{
                      height: `${lineHeight}px`,
                      lineHeight: `${lineHeight}px`,
                      fontWeight: isActive ? 600 : 400,
                      boxShadow:
                        isActive && settings.highlightActiveLine
                          ? `inset 2px 0 0 ${palette.accent}`
                          : undefined,
                      backgroundColor: isDebugLine
                        ? 'rgba(245, 158, 11, 0.18)'
                        : isActive && settings.highlightActiveLine
                          ? hexWithAlpha(palette.surface, 0.56)
                          : 'transparent',
                      color: isDebugLine
                        ? '#fbbf24'
                        : diag?.severity === 'error'
                          ? '#FB7185'
                          : diag?.severity === 'warning'
                            ? '#F59E0B'
                            : diag?.severity === 'info'
                              ? '#38BDF8'
                              : isActive
                                ? palette.accent
                                : hexWithAlpha(palette.muted, 0.62),
                    }}
                  >
                    {/* Python Breakpoint Lane */}
                    {isPythonFile && onToggleBreakpoint && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleBreakpoint(realLine + 1);
                        }}
                        title={hasBreakpoint ? `Remove breakpoint on line ${realLine + 1}` : `Add breakpoint on line ${realLine + 1}`}
                        className="mr-auto ml-1 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full transition-opacity"
                      >
                        {isDebugLine ? (
                          <span className="text-[9px] leading-none text-amber-400">▶</span>
                        ) : hasBreakpoint ? (
                          <span className="h-2 w-2 rounded-full bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.6)]" />
                        ) : (
                          <span className="h-1.5 w-1.5 rounded-full bg-rose-500/45 opacity-0 transition-opacity group-hover:opacity-100" />
                        )}
                      </button>
                    )}

                    {/* Inline Test Runner Gutter Play / Pass / Fail Badge */}
                    {(() => {
                      const rowTest = testByLine.get(realLine);
                      if (!rowTest || !onRunSingleTest) return null;
                      const glyph =
                        rowTest.status === 'pass'
                          ? '✓'
                          : rowTest.status === 'fail'
                            ? '✕'
                            : rowTest.status === 'running'
                              ? '◌'
                              : '▶';
                      const color =
                        rowTest.status === 'pass'
                          ? '#10B981'
                          : rowTest.status === 'fail'
                            ? '#FB7185'
                            : rowTest.status === 'running'
                              ? '#F59E0B'
                              : palette.accent;
                      return (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRunSingleTest(rowTest.id);
                          }}
                          title={`Run test ${rowTest.name} (${rowTest.status})`}
                          className="flex h-3.5 w-3.5 shrink-0 cursor-pointer items-center justify-center rounded text-[9.5px] font-bold transition-transform hover:scale-110"
                          style={{
                            color,
                            backgroundColor: hexWithAlpha(color, 0.14),
                          }}
                        >
                          {glyph}
                        </button>
                      );
                    })()}

                    <span className="flex w-2.5 shrink-0 items-center justify-center text-[9px] font-bold">
                      {diag ? (diag.severity === 'error' ? '!' : diag.severity === 'warning' ? '▲' : 'i') : null}
                    </span>

                    {!diag && lineLinks && lineLinks.length > 0 && (
                      <button
                        type="button"
                        data-tooltip={`Preview [[${lineLinks[0].target}]]`}
                        data-tooltip-pos="right"
                        onMouseEnter={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          showPopoverAt(lineLinks[0].target, rect.right + 12, rect.top, lineLinks[0].inComment, false);
                        }}
                        onMouseLeave={scheduleHidePopover}
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenWikilink(lineLinks[0].target);
                        }}
                        className="cursor-pointer opacity-75 transition-opacity hover:opacity-100"
                        style={{ color: palette.accent }}
                      >
                        <Link2 className="h-2.5 w-2.5" />
                      </button>
                    )}

                    <span className="min-w-[1.5ch] text-right leading-none">{displayNum}</span>

                    {/* Centered 18px Code Folding Chevron Lane */}
                    <span
                      className="ml-0.5 flex w-[18px] shrink-0 items-center justify-center self-start"
                      style={{ height: `${lineHeight}px` }}
                    >
                      {canFold ? (() => {
                        const foldEnd = foldRanges.get(realLine) ?? realLine;
                        const foldSpan = Math.max(0, foldEnd - realLine);
                        return (
                          <button
                            type="button"
                            aria-label={isFoldedHere ? `Unfold ${foldSpan} lines` : `Fold ${foldSpan} lines`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFoldAtRealLine(realLine);
                            }}
                            title={
                              isFoldedHere
                                ? `Unfold ${foldSpan} lines (Ctrl+Shift+] / zo)`
                                : `Fold ${foldSpan} lines (Ctrl+Shift+[ / zc)`
                            }
                            className={`flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-[4px] transition-all hover:bg-white/10 ${
                              isFoldedHere
                                ? 'opacity-100'
                                : isActive
                                  ? 'opacity-80 group-hover/gutter:opacity-95 hover:!opacity-100'
                                  : 'opacity-30 group-hover/gutter:opacity-70 group-hover:opacity-95 hover:!opacity-100'
                            }`}
                            style={{
                              color: isFoldedHere ? palette.accent : palette.muted,
                              backgroundColor: isFoldedHere
                                ? hexWithAlpha(palette.accent, 0.16)
                                : undefined,
                            }}
                          >
                            {isFoldedHere ? (
                              <ChevronRight className="block h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
                            ) : (
                              <ChevronDown className="block h-3.5 w-3.5 shrink-0" strokeWidth={2.25} />
                            )}
                          </button>
                        );
                      })() : null}
                    </span>
                  </div>
                );
              })}
              {bottomSpacerPx > 0 && <div aria-hidden="true" style={{ height: `${bottomSpacerPx}px` }} />}
            </div>
          </div>
        )}

        {/* Pixel-Locked Syntax Layer (GPU translate3d synced 1:1 with textarea) + Instant Caret + Transparent Native Input */}
        <div className="relative min-w-0 flex-1 overflow-hidden">
          <pre
            ref={preRef}
            aria-hidden="true"
            className="mf-ligatures pointer-events-none absolute inset-0 m-0 overflow-hidden border-0 p-0"
            style={{
              boxSizing: 'border-box',
              fontSize: `${effectiveFontSize}px`,
              fontWeight: 400,
              fontStyle: 'normal',
              lineHeight: `${lineHeight}px`,
              letterSpacing: '0px',
              tabSize: settings.tabSize,
              whiteSpace: settings.wordWrap ? 'pre-wrap' : 'pre',
              wordBreak: settings.wordWrap ? 'break-word' : 'normal',
              overflowWrap: settings.wordWrap ? 'break-word' : 'normal',
              fontFamily: `"${settings.fontFamily}", monospace`,
            }}
          >
            <div
              ref={preContentRef}
              className="will-change-transform"
              style={{
                boxSizing: 'border-box',
                paddingTop: `${CODE_PAD_TOP}px`,
                paddingLeft: `${CODE_PAD_LEFT}px`,
                paddingRight: '48px',
                paddingBottom: '120px',
                minWidth: '100%',
                width: settings.wordWrap ? '100%' : 'max-content',
              }}
            >
              {topSpacerPx > 0 && <div aria-hidden="true" style={{ height: `${topSpacerPx}px` }} />}
              {renderedSlice.map((rawLine, sliceIdx) => {
                const viewIdx = visStart + sliceIdx;
                const realLineIdx = foldProjection.viewToRealLine[viewIdx] ?? viewIdx;
                const lineTokens = tokenizedLines[realLineIdx] ?? [];
                let selStartCol = -1;
                let selEndCol = -1;
                let selFullLine = false;
                if (activeSelection && viewIdx >= activeSelection.startLine && viewIdx <= activeSelection.endLine) {
                  if (activeSelection.linewise) {
                    selFullLine = true;
                  } else {
                    selStartCol = viewIdx === activeSelection.startLine ? activeSelection.startCol : 0;
                    selEndCol =
                      viewIdx === activeSelection.endLine
                        ? activeSelection.endCol
                        : Math.max(1, rawLine.length + 1);
                  }
                }
                const hiddenHere = foldProjection.isFolded
                  ? foldProjection.hiddenCountByRealStart.get(realLineIdx) ?? 0
                  : 0;
                const diagHere = diagnosticsByLine.size > 0 ? diagnosticsByLine.get(realLineIdx) : undefined;
                return (
                  <MemoizedCodeLine
                    key={realLineIdx}
                    realLineIdx={realLineIdx}
                    tokens={lineTokens}
                    rawLine={rawLine}
                    lineHeight={lineHeight}
                    charWidth={charWidth}
                    tabSize={settings.tabSize}
                    wordWrap={settings.wordWrap}
                    isActive={realLineIdx === activeLineIdx}
                    isDebugLine={debugActiveLine === realLineIdx + 1}
                    foldedHiddenCount={hiddenHere}
                    foldPlaceholder={hiddenHere > 0 ? getFoldPlaceholder(rawLine, effectiveLanguage) : null}
                    multiSlices={
                      multiSlicesByViewLine.size > 0
                        ? multiSlicesByViewLine.get(viewIdx) ?? EMPTY_MULTI_SLICES
                        : EMPTY_MULTI_SLICES
                    }
                    searchSlices={
                      searchResult.byLine.size > 0
                        ? searchResult.byLine.get(realLineIdx) ?? EMPTY_SEARCH_SLICES
                        : EMPTY_SEARCH_SLICES
                    }
                    highlightActiveLine={settings.highlightActiveLine}
                    dimInactive={
                      zenDimActive &&
                      !activeSelection &&
                      vim.subMode !== 'visual' &&
                      vim.subMode !== 'visual_line' &&
                      Math.abs(realLineIdx - activeLineIdx) > 6
                    }
                    showIndentGuides={showIndentGuides}
                    highlightTodos={highlightTodos}
                    bracketCols={
                      bracketByLine.size > 0
                        ? bracketByLine.get(realLineIdx) ?? EMPTY_NUM_ARR
                        : EMPTY_NUM_ARR
                    }
                    diagSeverity={diagHere?.severity ?? null}
                    diagMessage={diagHere?.message ?? null}
                    diagSymbol={diagHere?.symbol ?? null}
                    diagUnused={diagHere?.unused ?? false}
                    selStartCol={selStartCol}
                    selEndCol={selEndCol}
                    selFullLine={selFullLine}
                    selectionBg={selectionBg}
                    palette={palette}
                    resolvedWikiSet={resolvedWikiSet}
                  />
                );
              })}
              {bottomSpacerPx > 0 && <div aria-hidden="true" style={{ height: `${bottomSpacerPx}px` }} />}
            </div>
          </pre>

          <CaretCanvas
            ref={caretRef}
            x={caretCoordsRef.current.x}
            y={caretCoordsRef.current.y}
            lineHeight={lineHeight}
            charWidth={charWidth}
            visible={showCustomCaret}
            caretKind={settings.caretKind}
            animations={settings.caretAnimations}
            blink={settings.caretBlink}
            isBlockMode={isBlockCursor}
            palette={palette}
          />

          <textarea
            ref={textareaRef}
            value={foldProjection.viewText}
            wrap={settings.wordWrap ? 'soft' : 'off'}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onFocus={() => {
              setFocused(true);
              onFocusPane?.();
            }}
            onBlur={() => {
              flushPendingVimMotion();
              inFlightVimCursorRef.current = null;
              setFocused(false);
              setAutocomplete(null);
              setQuickFixMenu(null);
            }}
            onScroll={syncCodeScroll}
            onMouseDown={(e) => {
              onFocusPane?.();
              isMouseDraggingRef.current = true;
              pendingProgrammaticCursorRef.current = null;
              suppressNextSelectOffsetRef.current = null;
              setMouseSelection(null);
              if (vim.subMode === 'visual' || vim.subMode === 'visual_line') {
                onVimChange({ ...vim, subMode: 'normal', anchor: null });
              }
              if (!e.altKey && multiRanges.length > 0) {
                setMultiRanges([]);
              }
            }}
            onMouseUp={(e) => {
              isMouseDraggingRef.current = false;
              pendingProgrammaticCursorRef.current = null;
              suppressNextSelectOffsetRef.current = null;
              const el = e.currentTarget;
              const start = el.selectionStart ?? 0;
              const end = el.selectionEnd ?? 0;
              const pos = el.selectionDirection === 'backward' ? start : end;
              if (end > start) {
                setMouseSelection({ start, end });
              } else {
                setMouseSelection(null);
              }
              if (!settings.wordWrap) {
                const fast = computeFastMonospaceCaret(
                  el.value,
                  pos,
                  lineHeight,
                  charWidth,
                  settings.tabSize,
                  el.scrollLeft,
                  el.scrollTop
                );
                caretContentCoordsRef.current = { contentX: fast.contentX, contentY: fast.contentY };
                caretCoordsRef.current = { x: fast.x, y: fast.y };
                caretRef.current?.setPosition(fast.x, fast.y, false);
              }
              const max = Math.max(1, el.scrollHeight - el.clientHeight);
              const realPos = viewOffsetToRealOffset(pos, lines, foldProjection);
              inFlightVimCursorRef.current = null;
              liveVimCursorRef.current = realPos;
              onCursorChange(realPos, Math.round((el.scrollTop / max) * 100));
            }}
            onMouseMove={handleCodeMouseMove}
            onMouseLeave={() => {
              if (lspHoverTimerRef.current !== null) {
                window.clearTimeout(lspHoverTimerRef.current);
                lspHoverTimerRef.current = null;
              }
              setHoveredCommentLink(null);
              if (popover && !popover.pinned) scheduleHidePopover();
            }}
            onClick={handleCodeClick}
            onKeyDown={handleKeyDownShared}
            onChange={(e) => {
              // Guard against stray native onChange events firing mid tab-switch before React commits new file.id
              if (prevPropsFileIdRef.current !== file.id) return;
              if (vim.subMode !== 'insert') return;
              const nextViewBody = e.target.value;
              const nextViewCursor = e.target.selectionStart ?? nextViewBody.length;
              suppressNextSelectOffsetRef.current = nextViewCursor;
              setMouseSelection((prev) => (prev ? null : prev));
              if (multiRanges.length > 0) setMultiRanges([]);
              if (!settings.wordWrap) {
                const fast = computeFastMonospaceCaret(
                  nextViewBody,
                  nextViewCursor,
                  lineHeight,
                  charWidth,
                  settings.tabSize,
                  e.target.scrollLeft,
                  e.target.scrollTop
                );
                caretContentCoordsRef.current = { contentX: fast.contentX, contentY: fast.contentY };
                caretCoordsRef.current = { x: fast.x, y: fast.y };
                caretRef.current?.setPosition(fast.x, fast.y, true);
              }
              let nextFullText = nextViewBody;
              let realCursor = nextViewCursor;
              if (foldProjection.isFolded) {
                const reconciled = reconcileFoldedEdit(nextViewBody, lines, foldProjection);
                nextFullText = reconciled.nextFullText;
                if (reconciled.shiftedFoldStarts) setFoldedStarts(reconciled.shiftedFoldStarts);
                const nextFullLines = nextFullText.split('\n');
                const nextFoldStarts = reconciled.shiftedFoldStarts ?? foldedStarts;
                const nextProj = buildFoldProjection(
                  nextFullText,
                  nextFullLines,
                  computeFoldRanges(nextFullLines, file.language),
                  nextFoldStarts
                );
                realCursor = viewOffsetToRealOffset(nextViewCursor, nextFullLines, nextProj);
              }
              const isDeleteKey =
                lastKeyEventRef.current.key === 'Backspace' ||
                lastKeyEventRef.current.key === 'Delete';
              const typedChar = lastKeyEventRef.current.key.length === 1 ? lastKeyEventRef.current.key : '';
              recordUndoCheckpoint(false, typedChar);
              // Never defer controlled <textarea> value updates with startTransition:
              // Chromium/WebView2 jumps the caret to value.length (very last line) on held Backspace.
              inFlightVimCursorRef.current = null;
              liveVimCursorRef.current = realCursor;
              if (isDeleteKey) {
                pendingProgrammaticCursorRef.current = realCursor;
              }
              onChangeContent(nextFullText, realCursor);
              // Keep key-repeat and Backspace/Delete silky-smooth at 60–120Hz:
              // never block the paint frame with synchronous full-workspace completion scans.
              if (acDebounceRef.current !== null) {
                window.clearTimeout(acDebounceRef.current);
                acDebounceRef.current = null;
              }
              const prevCh = nextFullText[Math.max(0, realCursor - 1)] ?? '';
              const isWhitespaceEdit = !prevCh || /\s/.test(prevCh);

              if (isDeleteKey && (lastKeyEventRef.current.repeat || isWhitespaceEdit)) {
                setAutocomplete((prev) => (prev ? null : prev));
              } else if (isDeleteKey) {
                acDebounceRef.current = window.setTimeout(() => {
                  acDebounceRef.current = null;
                  updateAutocompleteTrigger(nextFullText, realCursor);
                }, 40);
              } else if (isWhitespaceEdit && autocomplete) {
                setAutocomplete(null);
              } else {
                acDebounceRef.current = window.setTimeout(() => {
                  acDebounceRef.current = null;
                  updateAutocompleteTrigger(nextFullText, realCursor);
                }, 16);
              }
            }}
            onSelect={(e) => {
              // In Vim Normal/Visual mode, vimEngine owns keyboard cursor movement; only accept mouse click/drag selection changes
              if (
                liveVimStateRef.current.subMode !== 'insert' &&
                !isMouseDraggingRef.current
              ) {
                suppressNextSelectOffsetRef.current = null;
                pendingProgrammaticCursorRef.current = null;
                return;
              }
              const el = e.currentTarget;
              const start = el.selectionStart ?? 0;
              const end = el.selectionEnd ?? 0;
              const pos = el.selectionDirection === 'backward' ? start : end;
              const realPos = viewOffsetToRealOffset(pos, lines, foldProjection);
              // Do NOT let transient Chromium onSelect events (fired while React updates textarea.value)
              // wipe pendingProgrammaticCursorRef or overwrite cursor before useLayoutEffect restores it.
              if (pendingProgrammaticCursorRef.current !== null) {
                return;
              }
              if (end === start && suppressNextSelectOffsetRef.current === pos) {
                suppressNextSelectOffsetRef.current = null;
                if (mouseSelection !== null) setMouseSelection(null);
                if (realPos !== cursor) {
                  inFlightVimCursorRef.current = null;
                  liveVimCursorRef.current = realPos;
                  const max = Math.max(1, el.scrollHeight - el.clientHeight);
                  onCursorChange(realPos, Math.round((el.scrollTop / max) * 100));
                }
                return;
              }
              inFlightVimCursorRef.current = null;
              liveVimCursorRef.current = realPos;
              suppressNextSelectOffsetRef.current = null;
              if (end > start && multiRanges.length < 2) {
                // In Vim visual mode, vimEngine owns the selection range — never overwrite with stale textarea events
                if (vim.subMode === 'visual' || vim.subMode === 'visual_line') {
                  return;
                }
                setMouseSelection((prev) =>
                  prev && prev.start === start && prev.end === end ? prev : { start, end }
                );
              } else {
                setMouseSelection((prev) => (prev ? null : prev));
              }
              if (!settings.wordWrap) {
                const fast = computeFastMonospaceCaret(
                  el.value,
                  pos,
                  lineHeight,
                  charWidth,
                  settings.tabSize,
                  el.scrollLeft,
                  el.scrollTop
                );
                caretContentCoordsRef.current = { contentX: fast.contentX, contentY: fast.contentY };
                caretCoordsRef.current = { x: fast.x, y: fast.y };
                caretRef.current?.setPosition(fast.x, fast.y, false);
              }
              const max = Math.max(1, el.scrollHeight - el.clientHeight);
              onCursorChange(realPos, Math.round((el.scrollTop / max) * 100));
            }}
            className="mf-ligatures mf-editor-textarea absolute inset-0 h-full w-full resize-none overflow-auto border-0 bg-transparent outline-none"
            style={{
              boxSizing: 'border-box',
              paddingTop: `${CODE_PAD_TOP}px`,
              paddingLeft: `${CODE_PAD_LEFT}px`,
              paddingRight: '48px',
              paddingBottom: '120px',
              fontSize: `${effectiveFontSize}px`,
              fontWeight: 400,
              fontStyle: 'normal',
              lineHeight: `${lineHeight}px`,
              letterSpacing: '0px',
              tabSize: settings.tabSize,
              whiteSpace: settings.wordWrap ? 'pre-wrap' : 'pre',
              wordBreak: settings.wordWrap ? 'break-word' : 'normal',
              overflowWrap: settings.wordWrap ? 'break-word' : 'normal',
              fontFamily: `"${settings.fontFamily}", monospace`,
              color: 'transparent',
              caretColor: showCustomCaret ? 'transparent' : palette.accent,
              cursor: hoveredCommentLink || hoveredFoldLine !== null ? 'pointer' : 'text',
            }}
          />
        </div>

        {/* Zero-DOM-Churn Canvas Minimap (optional Marketplace plugin) */}
        {showMinimap && (
          <MemoizedMinimap
            lines={deferredLines}
            activeLineIdx={activeLineIdx}
            diagnosticsByLine={diagnosticsByLine}
            palette={palette}
            onJumpToLine={jumpToLine}
          />
        )}
      </div>
        );
      })()}

      {/* COMPACT NVIM-CMP / BLINK.CMP TWO-PANE AUTOCOMPLETE + SIDE DETAIL SUB-MENU */}
      {autocomplete && autocompleteItems.length > 0 && (() => {
        const clampedIdx = Math.min(autocomplete.selectedIdx, autocompleteItems.length - 1);
        const activeItem = autocompleteItems[clampedIdx];
        const hasSideDetail = Boolean(
          activeItem && (activeItem.autoImportText || activeItem.documentation || activeItem.detail)
        );
        const listW = 276;
        const sideW = 224;
        const placeSideOnLeft =
          autocompleteCoords.left + listW + sideW + 16 > containerSize.width &&
          autocompleteCoords.left - sideW - 8 >= 8;

        return (
          <div
            ref={autocompleteBoxRef}
            onMouseDown={(e) => e.preventDefault()}
            className="mf-tooltip-pop absolute z-40 flex items-start gap-1"
            style={{
              left: `${placeSideOnLeft ? autocompleteCoords.left - sideW - 4 : autocompleteCoords.left}px`,
              top: autocompleteCoords.top !== undefined ? `${autocompleteCoords.top}px` : undefined,
              bottom: autocompleteCoords.bottom !== undefined ? `${autocompleteCoords.bottom}px` : undefined,
              flexDirection: placeSideOnLeft ? 'row-reverse' : 'row',
            }}
          >
            {/* Primary Completion List (fixed row heights — zero vertical jitter) */}
            <div
              className="overflow-hidden rounded-[5px] p-1"
              style={{
                width: `${listW}px`,
                backgroundColor: palette.surface,
                boxShadow: palette.isLight
                  ? `0 14px 34px rgba(15, 23, 42, 0.16), 0 0 0 1px ${hexWithAlpha(palette.border, 0.35)}`
                  : `0 18px 42px rgba(0, 0, 0, 0.58), 0 0 0 1px ${hexWithAlpha(palette.border, 0.24)}`,
              }}
            >
              <div
                ref={autocompleteListRef}
                onScroll={(e) => {
                  savedAutocompleteScrollTop.current = e.currentTarget.scrollTop;
                }}
                className="mf-no-scrollbar overflow-y-auto"
                style={{ maxHeight: `${autocompleteCoords.maxListH}px` }}
              >
                {autocompleteItems.map((item, idx) => {
                  const active = idx === clampedIdx;
                  const badge = KIND_BADGE[item.kind];
                  const isAutoImp = Boolean(item.autoImportText);
                  const shortTail = isAutoImp
                    ? 'auto-import'
                    : item.detail.replace(/^stdlib\s*·\s*/i, '');
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() =>
                        setAutocomplete((p) => (p ? { ...p, selectedIdx: idx } : null))
                      }
                      onMouseDown={(e) => {
                        e.preventDefault();
                        acceptCompletion(item);
                      }}
                      className="flex h-[26px] w-full cursor-pointer items-center justify-between gap-2 rounded-[4px] px-2 text-left text-[11.5px] transition-colors"
                      style={{
                        backgroundColor: active ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                        color: active ? palette.accent : palette.text,
                      }}
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] text-[9px] font-bold"
                          style={{
                            backgroundColor: hexWithAlpha(badge.color, 0.16),
                            color: badge.color,
                          }}
                        >
                          {badge.letter}
                        </span>
                        <span className="truncate font-medium">{item.label}</span>
                      </div>
                      <span
                        className="max-w-[96px] shrink-0 truncate rounded-[3px] px-1 text-[9.5px]"
                        style={
                          isAutoImp
                            ? {
                                backgroundColor: hexWithAlpha(palette.accent, 0.14),
                                color: palette.accent,
                              }
                            : { color: palette.muted }
                        }
                      >
                        {shortTail}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Attached Side Detail & Auto-Import Sub-Menu (nvim-cmp documentation window) */}
            {hasSideDetail && activeItem && (
              <div
                className="flex flex-col gap-1.5 rounded-[5px] px-2.5 py-2 text-[10.5px]"
                style={{
                  width: `${sideW}px`,
                  backgroundColor: palette.surface,
                  boxShadow: palette.isLight
                    ? `0 14px 34px rgba(15, 23, 42, 0.14), 0 0 0 1px ${hexWithAlpha(palette.border, 0.32)}`
                    : `0 18px 42px rgba(0, 0, 0, 0.54), 0 0 0 1px ${hexWithAlpha(palette.border, 0.22)}`,
                  fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
                }}
              >
                <div
                  className="truncate font-mono text-[10.5px] font-medium"
                  style={{ color: palette.text }}
                >
                  {activeItem.detail.replace(/^auto-import\s*·\s*/i, '') || activeItem.label}
                </div>
                {activeItem.autoImportText && (
                  <div
                    className="truncate rounded-[4px] px-1.5 py-0.5 font-mono text-[10px]"
                    style={{
                      backgroundColor: hexWithAlpha('#10B981', 0.14),
                      color: '#34D399',
                    }}
                  >
                    + {activeItem.autoImportText}
                  </div>
                )}
                {activeItem.documentation && (
                  <div className="leading-snug" style={{ color: palette.muted }}>
                    {activeItem.documentation}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Compact VS Code Quick-Fix Menu (Ctrl+.) */}
      {quickFixMenu && quickFixMenu.actions.length > 0 && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="mf-tooltip-pop absolute z-40 w-[296px] overflow-hidden rounded-[5px] p-1"
          style={{
            left: `${quickFixMenu.left}px`,
            top: `${quickFixMenu.top}px`,
            backgroundColor: palette.surface,
            boxShadow: palette.isLight
              ? `0 14px 34px rgba(15, 23, 42, 0.16), 0 0 0 1px ${hexWithAlpha(palette.border, 0.35)}`
              : `0 18px 42px rgba(0, 0, 0, 0.58), 0 0 0 1px ${hexWithAlpha(palette.border, 0.24)}`,
            fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
          }}
        >
          <div
            className="px-2 py-1 text-[9.5px] font-semibold tracking-wider uppercase"
            style={{ color: palette.muted }}
          >
            Quick Fix
          </div>
          {quickFixMenu.actions.map((act, idx) => {
            const active = idx === quickFixMenu.selectedIdx;
            return (
              <button
                key={act.id}
                type="button"
                onMouseEnter={() =>
                  setQuickFixMenu((p) => (p ? { ...p, selectedIdx: idx } : null))
                }
                onMouseDown={(e) => {
                  e.preventDefault();
                  recordUndoCheckpoint(true);
                  const applied = act.apply();
                  pendingProgrammaticCursorRef.current = applied.nextCursor;
                  snapCaretImmediately(applied.nextText, applied.nextCursor, textareaRef.current);
                  onChangeContent(applied.nextText, applied.nextCursor);
                  onStatusToast(applied.toast);
                  setQuickFixMenu(null);
                }}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[4px] px-2 py-1.5 text-left text-[11.5px] transition-colors"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                  color: active ? palette.accent : palette.text,
                }}
              >
                <span className="truncate font-medium">{act.title}</span>
                <span className="shrink-0 text-[9.5px]" style={{ color: palette.muted }}>
                  {act.detail}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Rich Floating Comment & Markdown Wikilink Preview Popover */}
      <WikilinkPopover
        popover={popover}
        files={files}
        palette={palette}
        fontFamily={settings.fontFamily}
        onMouseEnter={cancelHidePopover}
        onMouseLeave={scheduleHidePopover}
        onOpenTarget={onOpenWikilink}
        onSplitTarget={onSplitFile}
        onClose={() => setPopover(null)}
      />

      {/* Inline File History & Diff Overlay */}
      {historyOpen && onRestoreSnapshot && (
        <DiffHistoryPanel
          fileName={file.name}
          language={effectiveLanguage}
          currentContent={file.content}
          snapshots={snapshots ?? []}
          palette={palette}
          fontFamily={settings.fontFamily}
          onSaveSnapshot={(label) => onSaveSnapshot?.(label)}
          onRestoreSnapshot={(content, label) => {
            onRestoreSnapshot(content, label);
          }}
          onClose={() => setHistoryOpen(false)}
        />
      )}

      {/* Inline Symbol Definitions & References Peek Panel (F12 / Shift+F12) */}
      {referencesPeek && (
        <div
          className="mf-tooltip-pop absolute right-5 bottom-5 left-5 z-35 flex max-h-64 flex-col overflow-hidden rounded-xl backdrop-blur-md"
          style={{
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.96),
            border: `1px solid ${hexWithAlpha(palette.border, 0.72)}`,
            boxShadow: palette.isLight
              ? '0 18px 42px rgba(15, 23, 42, 0.18)'
              : '0 22px 52px rgba(0, 0, 0, 0.62)',
            fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
          }}
        >
          <div
            className="flex shrink-0 items-center justify-between gap-2 px-3.5 py-2 text-[11px]"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.45)}` }}
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="font-semibold" style={{ color: palette.text }}>
                {referencesPeek.title}
              </span>
              <span
                className="rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums"
                style={{
                  backgroundColor: hexWithAlpha(palette.accent, 0.14),
                  color: palette.accent,
                }}
              >
                {referencesPeek.items.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                onCloseReferencesPeek?.();
                textareaRef.current?.focus({ preventScroll: true });
              }}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-70 transition-opacity hover:opacity-100"
              style={{ color: palette.muted }}
              data-tooltip="Close peek (Esc)"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="overflow-y-auto py-1">
            {referencesPeek.items.map((item, idx) => (
              <button
                key={`${item.fileId}_${item.line}_${item.col}_${idx}`}
                type="button"
                onClick={() => {
                  onJumpToSymbolLocation?.(item);
                  onCloseReferencesPeek?.();
                }}
                className="flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-1.5 text-left transition-colors hover:bg-white/5"
              >
                <div className="flex min-w-0 items-center gap-2">
                  {item.isDefinition && (
                    <span
                      className="shrink-0 rounded px-1 py-0.5 font-mono text-[9px] font-bold tracking-wide"
                      style={{
                        backgroundColor: hexWithAlpha(palette.accent, 0.18),
                        color: palette.accent,
                      }}
                    >
                      DEF
                    </span>
                  )}
                  <span
                    className="shrink-0 font-mono text-[11px] font-medium"
                    style={{ color: palette.text }}
                  >
                    {item.filePath}
                  </span>
                  <span className="shrink-0 font-mono text-[10.5px] tabular-nums" style={{ color: palette.accent }}>
                    :{item.line}
                  </span>
                </div>
                <span
                  className="truncate font-mono text-[11px]"
                  style={{ color: palette.muted }}
                >
                  {item.preview}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Sleek Flat LSP Hover Card (K in Normal mode / debounced mouse hover) */}
      {lspHoverCard && (
        <div
          className="mf-tooltip-pop absolute z-35 max-w-[380px] max-h-[210px] overflow-y-auto rounded-[6px] px-3 py-2 text-[11.5px] leading-relaxed"
          style={{
            left: `${lspHoverCard.left}px`,
            top: `${lspHoverCard.top}px`,
            backgroundColor: palette.sidebarBg,
            border: `1px solid ${hexWithAlpha(palette.border, 0.72)}`,
            boxShadow: palette.isLight
              ? '0 10px 28px rgba(15, 23, 42, 0.14)'
              : '0 12px 32px rgba(0, 0, 0, 0.5)',
            color: palette.text,
          }}
        >
          <div className="mb-1 flex items-center justify-between gap-3">
            <span className="font-mono text-[9.5px] uppercase tracking-wider" style={{ color: palette.muted }}>
              {lspHoverCard.serverId || 'LSP'}
            </span>
            <button
              type="button"
              onClick={() => setLspHoverCard(null)}
              className="flex h-4 w-4 cursor-pointer items-center justify-center rounded opacity-60 hover:opacity-100"
              style={{ color: palette.muted }}
              aria-label="Close hover"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          <pre
            className="whitespace-pre-wrap break-words font-mono text-[11px] leading-[1.45]"
            style={{ color: palette.text }}
          >
            {lspHoverCard.text}
          </pre>
        </div>
      )}

      {/* Clean, Readable, Borderless Neovim showCmd HUD (offset clear of minimap) */}
      {settings.showCmdHud && (vim.pending || vim.lastHudKey) && (
        <div
          className="pointer-events-none absolute bottom-4 z-30 flex items-center gap-2 rounded-[5px] px-3 py-1.5 text-xs"
          style={{
            right: showMinimap ? '88px' : '16px',
            backgroundColor: hexWithAlpha(palette.surface, 0.94),
            boxShadow: '0 8px 22px -6px rgba(0, 0, 0, 0.5)',
            color: palette.text,
          }}
        >
          <span className="text-[10.5px] uppercase tracking-wider" style={{ color: palette.muted }}>
            {vim.subMode.replace('_', '-')}
          </span>
          <span className="font-mono text-[12px] font-semibold" style={{ color: palette.accent }}>
            {vim.pending || vim.lastHudKey}
          </span>
        </div>
      )}
    </div>
  );
};

const EMPTY_NUM_ARR: number[] = [];
