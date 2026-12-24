import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Link2,
  Play,
  RefreshCw,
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
  extractFileWikilinks,
  getLanguageBadge,
  isCursorInComment,
  resolveFileWikilink,
} from '../utils/workspace';
import { getTokenColor, SyntaxToken, tokenizeDocument } from '../utils/syntaxHighlighter';
import { getCodeCompletions } from '../utils/completionEngine';
import { analyzePythonCode, formatPythonCode } from '../utils/pythonEngine';
import { analyzeSqlCode, formatSqlCode } from '../utils/sqlEngine';
import { findNextSearchMatch, handleVimKey, VimState } from '../utils/vimEngine';
import { soundEngine } from '../utils/soundEngine';
import { CaretCanvas, CaretHandle } from './CaretCanvas';
import { ActivePopoverState, WikilinkPopover } from './WikilinkPopover';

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
  onSplitFile: (file: FileWithPath) => void;
  onOpenCommandDock: () => void;
  onDispatchCommand: (cmd: string) => void;
  onApplyLuaConfig: () => void;
  onRunCodeFile?: () => void;
  onChangeSqlDialect?: (dialect: SqlDialect) => void;
  onAdjustZoom: (deltaOrReset: number | 'reset') => void;
  onStatusToast: (msg: string) => void;
  onRecordKeystroke: () => void;
  editorFocusSignal: number;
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

function measureWrappedTextareaCaret(
  ta: HTMLTextAreaElement,
  offset: number
): { x: number; y: number } {
  if (typeof document === 'undefined') return { x: CODE_PAD_LEFT, y: CODE_PAD_TOP };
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

  const cs = window.getComputedStyle(ta);
  const mirror = caretMirrorEl;
  mirror.style.boxSizing = cs.boxSizing;
  mirror.style.width = `${ta.clientWidth}px`;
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

  const clamped = Math.max(0, Math.min(offset, ta.value.length));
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

  return {
    x: marker.offsetLeft - ta.scrollLeft,
    y: marker.offsetTop - ta.scrollTop,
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

/* ── MEMOIZED SINGLE CODE LINE FOR ZERO-JANK 120FPS TYPING & SELECTION ── */
interface CodeLineRowProps {
  tokens: SyntaxToken[];
  rawLine: string;
  lineHeight: number;
  charWidth: number;
  tabSize: number;
  wordWrap: boolean;
  isActive: boolean;
  highlightActiveLine: boolean;
  dimInactive: boolean;
  showIndentGuides: boolean;
  highlightTodos: boolean;
  bracketCols: number[];
  selStartCol: number;
  selEndCol: number;
  selFullLine: boolean;
  palette: ThemePalette;
  resolvedWikiSet: Set<string>;
}

const MemoizedCodeLine = React.memo<CodeLineRowProps>(
  ({
    tokens,
    rawLine,
    lineHeight,
    charWidth,
    tabSize,
    wordWrap,
    isActive,
    highlightActiveLine,
    dimInactive,
    showIndentGuides,
    highlightTodos,
    bracketCols,
    selStartCol,
    selEndCol,
    selFullLine,
    palette,
    resolvedWikiSet,
  }) => {
    const leadingSpaces = rawLine.match(/^ */)?.[0].length ?? 0;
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
        className="relative"
        style={{
          height: wordWrap ? undefined : `${lineHeight}px`,
          minHeight: `${lineHeight}px`,
          lineHeight: `${lineHeight}px`,
          backgroundColor: selFullLine
            ? hexWithAlpha(palette.accent, palette.isLight ? 0.2 : 0.26)
            : isActive && highlightActiveLine
            ? hexWithAlpha(palette.surface, 0.52)
            : 'transparent',
          opacity: dimInactive ? 0.44 : 1,
          transition: 'opacity 140ms ease',
        }}
      >
        {/* Unified Crisp Selection Layer (Mouse Drag + Vim Visual — ZERO double-layer overlap!) */}
        {hasSel && !selFullLine && visualEnd > visualStart && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 rounded-[2px]"
            style={{
              left: `${visualStart * charWidth}px`,
              width: `${Math.max(1, visualEnd - visualStart) * charWidth}px`,
              backgroundColor: hexWithAlpha(palette.accent, palette.isLight ? 0.24 : 0.32),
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

        {/* Strict 400 normal weight/style on all spans so <pre> and <textarea> align to 0.00px */}
        {tokens.length === 0 ? (
          '\u200B'
        ) : (
          tokens.map((tok, ti) => {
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
                }}
              >
                {tok.value}
              </span>
            );
          })
        )}
      </div>
    );
  }
);

MemoizedCodeLine.displayName = 'MemoizedCodeLine';

/**
 * Single Unified MINDFORGE Code & Document Editor:
 * - Every file (.lua, .py, .sql, .ts, .js, .css, .md, .json) runs inside ONE unified editor surface.
 * - Subpixel-exact DOM font metrics (auto-refreshed on webfont load) eliminate all cursor/line drift.
 * - Unified selection renderer cleanly paints mouse drags & Vim visual mode with zero overlap.
 */
export const CodeEditor: React.FC<CodeEditorProps> = ({
  file,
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
  onSplitFile,
  onOpenCommandDock,
  onDispatchCommand,
  onApplyLuaConfig,
  onRunCodeFile,
  onChangeSqlDialect,
  onAdjustZoom,
  onStatusToast,
  onRecordKeystroke,
  editorFocusSignal,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const preRef = useRef<HTMLPreElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const charMeasureRef = useRef<HTMLSpanElement | null>(null);
  const caretRef = useRef<CaretHandle | null>(null);
  const caretCoordsRef = useRef({ x: CODE_PAD_LEFT, y: CODE_PAD_TOP });
  const autocompleteListRef = useRef<HTMLDivElement | null>(null);
  const savedAutocompleteScrollTop = useRef<number>(0);
  const popoverHideTimer = useRef<number | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const hoverRafRef = useRef<number | null>(null);
  const isMouseDraggingRef = useRef<boolean>(false);
  const prevCursorForScrollRef = useRef<number>(cursor);
  const prevFileIdForScrollRef = useRef<string>(file.id);

  const [burstTick, setBurstTick] = useState(0);
  const [focused, setFocused] = useState(true);
  const [autocomplete, setAutocomplete] = useState<AutocompleteState | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [popover, setPopover] = useState<ActivePopoverState | null>(null);
  const [containerSize, setContainerSize] = useState({ width: 900, height: 600 });
  const [hoveredCommentLink, setHoveredCommentLink] = useState<WikiLinkMatch | null>(null);
  const [mouseSelection, setMouseSelection] = useState<{ start: number; end: number } | null>(null);

  const effectiveFontSize = Math.round(settings.fontSize * settings.zoomLevel * 10) / 10;
  const lineHeight = Math.round(effectiveFontSize * 1.62);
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
  const lineDigits = String(Math.max(99, lines.length)).length;
  const gutterWidth = settings.showLineNumbers
    ? Math.max(52, Math.ceil(lineDigits * charWidth + 28))
    : 0;

  const isLuaConfig = file.path.toLowerCase().endsWith('init.lua');
  const isPythonFile = file.language === 'python';
  const isSqlFile = file.language === 'sql';
  const isRunnableJs = file.language === 'javascript';
  const showMinimap = activePlugins.has('wfxr.minimap');
  const showGitGutter = activePlugins.has('lewis6991.gitsigns');
  const showIndentGuides = activePlugins.has('lukas-reineke.indent-blankline');
  const showBracketMatch = activePlugins.has('hiphish.rainbow-delimiters');
  const highlightTodos = activePlugins.has('folke.todo-comments');
  const zenDimActive = activePlugins.has('folke.twilight');
  const blackFormatterActive = activePlugins.has('ms-python.black-formatter');
  const sqlToolsActive = activePlugins.has('mtxr.sqltools') || isSqlFile;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r) setContainerSize({ width: r.width, height: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setAutocomplete(null);
    setMouseSelection(null);
    savedAutocompleteScrollTop.current = 0;
  }, [file.id]);

  const tokenizedLines = useMemo(
    () => tokenizeDocument(file.content, file.language, commentWikilinksEnabled),
    [file.content, file.language, commentWikilinksEnabled]
  );

  const diagnostics: CodeDiagnostic[] = useMemo(() => {
    if (
      isPythonFile &&
      (activePlugins.has('ms-python.python') ||
        activePlugins.has('ms-python.vscode-pylance') ||
        activePlugins.has('charliermarsh.ruff'))
    ) {
      return analyzePythonCode(file.content, activePlugins.has('charliermarsh.ruff'));
    }
    if (isSqlFile && sqlToolsActive) {
      return analyzeSqlCode(file.content, settings.sqlDialect);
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
  }, [isPythonFile, isSqlFile, sqlToolsActive, isLuaConfig, file.content, activePlugins, luaDiagnostics, settings.sqlDialect]);

  const diagnosticsByLine = useMemo(() => {
    const map = new Map<number, CodeDiagnostic>();
    for (const d of diagnostics) {
      if (!map.has(d.line - 1)) map.set(d.line - 1, d);
    }
    return map;
  }, [diagnostics]);

  const diffLines = useMemo(() => {
    if (!showGitGutter) return new Map<number, 'added' | 'modified'>();
    const baseLines = savedContentBaseline.split('\n');
    const map = new Map<number, 'added' | 'modified'>();
    for (let i = 0; i < lines.length; i++) {
      if (i >= baseLines.length) map.set(i, 'added');
      else if (lines[i] !== baseLines[i]) map.set(i, 'modified');
    }
    return map;
  }, [showGitGutter, lines, savedContentBaseline]);

  const allWikilinks = useMemo(
    () => extractFileWikilinks(file.content, file.language, commentWikilinksEnabled),
    [file.content, file.language, commentWikilinksEnabled]
  );

  const resolvedWikiSet = useMemo(() => {
    const set = new Set<string>();
    for (const w of allWikilinks) {
      if (resolveFileWikilink(w.target, files)) set.add(w.target.toLowerCase());
    }
    return set;
  }, [allWikilinks, files]);

  const wikilinksByLine = useMemo(() => {
    const map = new Map<number, WikiLinkMatch[]>();
    for (const w of allWikilinks) {
      const arr = map.get(w.lineIndex) ?? [];
      arr.push(w);
      map.set(w.lineIndex, arr);
    }
    return map;
  }, [allWikilinks]);

  const { activeLineIdx } = useMemo(() => {
    const clamped = Math.max(0, Math.min(cursor, file.content.length));
    let lineIdx = 0;
    for (let i = 0; i < clamped; i++) {
      if (file.content.charCodeAt(i) === 10) lineIdx++;
    }
    return { activeLineIdx: lineIdx };
  }, [file.content, cursor]);

  const lineStartOffsets = useMemo(() => {
    const offsets: number[] = [];
    let acc = 0;
    for (const l of lines) {
      offsets.push(acc);
      acc += l.length + 1;
    }
    return offsets;
  }, [lines]);

  const isBlockCursor = settings.editorInputMode === 'vim' && vim.subMode !== 'insert';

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

  // Unified Selection Bounds: Vim Visual Mode OR Native Mouse Drag Selection
  const activeSelection = useMemo<SelectionBounds | null>(() => {
    if (
      settings.editorInputMode === 'vim' &&
      (vim.subMode === 'visual' || vim.subMode === 'visual_line') &&
      vim.anchor !== null
    ) {
      return computeSelectionBounds(
        file.content,
        Math.min(vim.anchor, cursor),
        Math.max(vim.anchor, cursor),
        vim.subMode === 'visual_line',
        true
      );
    }
    if (mouseSelection && mouseSelection.end > mouseSelection.start) {
      return computeSelectionBounds(
        file.content,
        mouseSelection.start,
        mouseSelection.end,
        false,
        false
      );
    }
    return null;
  }, [settings.editorInputMode, vim.subMode, vim.anchor, cursor, mouseSelection, file.content]);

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
      settings.sqlDialect
    );
    return res?.items ?? [];
  }, [autocomplete, files, file.content, file.language, activePlugins, settings.sqlDialect]);

  useLayoutEffect(() => {
    if (autocomplete && autocompleteListRef.current) {
      autocompleteListRef.current.scrollTop = savedAutocompleteScrollTop.current;
    }
  }, [settings.zoomLevel, settings.fontSize, autocomplete]);

  useEffect(() => {
    const target = textareaRef.current;
    if (target) {
      target.focus();
      setFocused(true);
    }
  }, [editorFocusSignal, file.id]);

  // Sync textarea cursor ONLY when there is NO active mouse drag selection!
  useEffect(() => {
    const el = textareaRef.current;
    if (!el || isMouseDraggingRef.current || mouseSelection !== null) return;
    if (
      document.activeElement === el &&
      el.selectionStart === el.selectionEnd &&
      el.selectionStart !== cursor &&
      vim.subMode !== 'visual' &&
      vim.subMode !== 'visual_line'
    ) {
      el.setSelectionRange(cursor, cursor);
    }
  }, [cursor, vim.subMode, mouseSelection]);

  // Single-pass O(line) auto-scroll + instant 0-frame GPU caret snap
  useLayoutEffect(() => {
    const cursorChanged =
      prevCursorForScrollRef.current !== cursor || prevFileIdForScrollRef.current !== file.id;
    prevCursorForScrollRef.current = cursor;
    prevFileIdForScrollRef.current = file.id;

    const ta = textareaRef.current;
    if (!ta) return;

    let contentX: number;
    let contentY: number;
    if (!settings.wordWrap) {
      const fast = computeFastMonospaceCaret(
        file.content,
        cursor,
        lineHeight,
        charWidth,
        settings.tabSize,
        ta.scrollLeft,
        ta.scrollTop
      );
      contentX = fast.contentX;
      contentY = fast.contentY;
    } else {
      const measured = measureWrappedTextareaCaret(ta, cursor);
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
        if (preRef.current) {
          preRef.current.scrollTop = nextTop;
          preRef.current.scrollLeft = nextLeft;
        }
        if (gutterRef.current) {
          gutterRef.current.scrollTop = nextTop;
        }
      }
    }

    const viewX = contentX - ta.scrollLeft;
    const viewY = contentY - ta.scrollTop;
    caretCoordsRef.current = { x: viewX, y: viewY };
    caretRef.current?.setPosition(viewX, viewY, cursorChanged);
  }, [
    cursor,
    file.id,
    file.content,
    effectiveFontSize,
    lineHeight,
    charWidth,
    settings.fontFamily,
    settings.tabSize,
    settings.wordWrap,
    containerSize.width,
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
    if (popoverHideTimer.current) window.clearTimeout(popoverHideTimer.current);
    popoverHideTimer.current = window.setTimeout(() => {
      setPopover((prev) => (prev?.pinned ? prev : null));
    }, 240);
  };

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
        const res = getCodeCompletions(body, pos, file.language, files, activePlugins, forceManual, settings.sqlDialect);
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
    [commentWikilinksEnabled, file.language, files, activePlugins, settings.sqlDialect]
  );

  const acceptCompletion = (item: CompletionItem) => {
    if (!autocomplete) return;
    const before = file.content.slice(0, autocomplete.triggerOffset);
    const after = file.content.slice(cursor);
    const nextContent = before + item.insertText + after;
    const nextCursor = before.length + item.insertText.length - (item.cursorBack ?? 0);
    setAutocomplete(null);
    savedAutocompleteScrollTop.current = 0;
    onChangeContent(nextContent, nextCursor);
  };

  const toggleCheckboxAtLine = (lineIndex: number) => {
    const nextLines = [...lines];
    const line = nextLines[lineIndex];
    if (line === undefined) return;
    if (/^(\s*[-*+]\s+)\[ \]/.test(line)) nextLines[lineIndex] = line.replace(/^(\s*[-*+]\s+)\[ \]/, '$1[x]');
    else if (/^(\s*[-*+]\s+)\[[xX]\]/.test(line)) nextLines[lineIndex] = line.replace(/^(\s*[-*+]\s+)\[[xX]\]/, '$1[ ]');
    else return;
    onChangeContent(nextLines.join('\n'), cursor);
  };

  const handleKeyDownShared = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.ctrlKey || e.metaKey;

    if (mod && (e.key === '=' || e.key === '+' || e.key === '-' || e.key === '0')) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === '0') onAdjustZoom('reset');
      else onAdjustZoom(e.key === '-' ? -0.1 : 0.1);
      return;
    }

    if (mod && e.code === 'Space') {
      e.preventDefault();
      updateAutocompleteTrigger(file.content, cursor, true);
      return;
    }

    // Allow native Copy / Select All cleanly even in Vim Normal mode when using mouse selection
    if (mod && (e.key.toLowerCase() === 'c' || e.key.toLowerCase() === 'a')) {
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

    if (e.key === 'Escape') {
      if (popover) setPopover(null);
      if (mouseSelection) {
        setMouseSelection(null);
        textareaRef.current?.setSelectionRange(cursor, cursor);
      }
    }

    const isInsertLike = settings.editorInputMode === 'hybrid' || vim.subMode === 'insert';
    const ta = e.currentTarget;
    const selStart = ta.selectionStart ?? cursor;
    const selEnd = ta.selectionEnd ?? cursor;

    // nvim-autopairs plugin
    if (isInsertLike && activePlugins.has('windwp.nvim-autopairs') && !mod && !e.altKey) {
      const nextChar = file.content[selEnd];
      if (selStart === selEnd && CLOSING_CHARS.has(e.key) && nextChar === e.key) {
        e.preventDefault();
        onCursorChange(cursor + 1, Math.round(((cursor + 1) / Math.max(1, file.content.length)) * 100));
        return;
      }
      const closing = AUTO_PAIR_MAP[e.key];
      if (closing && ((e.key !== '"' && e.key !== "'") || !/[A-Za-z0-9_]/.test(file.content[selStart - 1] ?? ''))) {
        e.preventDefault();
        const selectedText = file.content.slice(selStart, selEnd);
        const nextContent =
          file.content.slice(0, selStart) + e.key + selectedText + closing + file.content.slice(selEnd);
        setMouseSelection(null);
        onChangeContent(nextContent, selStart + 1 + selectedText.length);
        soundEngine.play(settings.soundProfile);
        setBurstTick((t) => t + 1);
        return;
      }
    }

    // Smart Auto-Indent on Enter
    if (e.key === 'Enter' && isInsertLike && !e.shiftKey) {
      e.preventDefault();
      const currLine = lines[activeLineIdx] ?? '';
      const lineStart = lineStartOffsets[activeLineIdx] ?? 0;
      const beforeInLine = currLine.slice(0, Math.max(0, selStart - lineStart));
      const baseIndent = beforeInLine.match(/^(\s*)/)?.[1] ?? '';
      const trimmedBefore = beforeInLine.trimEnd();
      const shouldIncrease =
        (file.language === 'python' && trimmedBefore.endsWith(':')) ||
        trimmedBefore.endsWith('{') ||
        trimmedBefore.endsWith('[') ||
        (file.language === 'lua' && /\b(then|do|function\([^)]*\))$/.test(trimmedBefore));
      const extraIndent = shouldIncrease ? ' '.repeat(settings.tabSize) : '';
      const insert = `\n${baseIndent}${extraIndent}`;
      const nextContent = file.content.slice(0, selStart) + insert + file.content.slice(selEnd);
      setMouseSelection(null);
      onChangeContent(nextContent, selStart + insert.length);
      soundEngine.play(settings.soundProfile);
      setBurstTick((t) => t + 1);
      return;
    }

    // Tab indentation
    if (e.key === 'Tab' && isInsertLike) {
      e.preventDefault();
      const spaces = ' '.repeat(settings.tabSize);
      const nextContent = file.content.slice(0, selStart) + spaces + file.content.slice(selEnd);
      setMouseSelection(null);
      onChangeContent(nextContent, selStart + spaces.length);
      return;
    }

    if (!mod && !e.altKey && e.key.length === 1) {
      soundEngine.play(settings.soundProfile);
      setBurstTick((t) => t + 1);
      onRecordKeystroke();
    } else if (e.key === 'Backspace' || e.key === 'Enter') {
      soundEngine.play(settings.soundProfile);
      setBurstTick((t) => t + 1);
    }

    if (mod && e.shiftKey && e.key.toLowerCase() === 'x' && file.language === 'markdown') {
      e.preventDefault();
      const line = lines[activeLineIdx] ?? '';
      if (/^\s*[-*+]\s+\[[ xX]\]/.test(line)) toggleCheckboxAtLine(activeLineIdx);
      else {
        const nextLines = [...lines];
        nextLines[activeLineIdx] = `- [ ] ${line}`;
        onChangeContent(nextLines.join('\n'), cursor + 6);
      }
      return;
    }

    // Modal Neovim engine
    if (settings.editorInputMode === 'vim') {
      if (vim.subMode !== 'insert' || e.key === 'Escape') {
        const res = handleVimKey(
          e.key,
          mod,
          file.content,
          cursor,
          vim,
          customKeymaps,
          settings.leaderKey
        );
        if (res.handled) {
          e.preventDefault();
          if (e.key === 'Escape') setAutocomplete(null);
          if (mouseSelection) {
            setMouseSelection(null);
            ta.setSelectionRange(res.cursor, res.cursor);
          }
          // Instant 0ms GPU caret snap BEFORE React schedules a render
          if (!settings.wordWrap) {
            const fast = computeFastMonospaceCaret(
              res.text,
              res.cursor,
              lineHeight,
              charWidth,
              settings.tabSize,
              ta.scrollLeft,
              ta.scrollTop
            );
            caretCoordsRef.current = { x: fast.x, y: fast.y };
            caretRef.current?.setPosition(fast.x, fast.y, true);
          }
          onVimChange(res.vim);
          if (res.text !== file.content) {
            onChangeContent(res.text, res.cursor);
          } else {
            onCursorChange(res.cursor, Math.round((res.cursor / Math.max(1, file.content.length)) * 100));
          }
          if (res.openCommandDock) onOpenCommandDock();
          if (res.openSearchPrompt) {
            setSearchOpen(true);
            setSearchInput(vim.searchQuery);
          }
          if (res.dispatchCommand) onDispatchCommand(res.dispatchCommand);
          if (res.jumpWikilinkUnderCursor) {
            const match = getWikilinkAtOffset(cursor) ?? wikilinksByLine.get(activeLineIdx)?.[0];
            if (match) onOpenWikilink(match.target);
            else onStatusToast('No [[wikilink]] on current line');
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
              onStatusToast('Place cursor on a [[wikilink]] and press K to preview');
            }
          }
          if (res.statusMessage) onStatusToast(res.statusMessage);
          return;
        }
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

    if (!commentWikilinksEnabled || allWikilinks.length === 0) return;
    const clientX = e.clientX;
    const clientY = e.clientY;
    const ta = e.currentTarget;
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
        showPopoverAt(hit.target, clientX, clientY + 6, hit.inComment, false);
      } else {
        setHoveredCommentLink((prev) => (prev ? null : prev));
        if (popover && !popover.pinned) scheduleHidePopover();
      }
    });
  };

  const handleCodeClick = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && hoveredCommentLink) {
      e.preventDefault();
      onOpenWikilink(hoveredCommentLink.target);
      setPopover(null);
    }
  };

  const syncCodeScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    const top = el.scrollTop;
    const left = el.scrollLeft;
    if (preRef.current) {
      preRef.current.scrollTop = top;
      preRef.current.scrollLeft = left;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = top;
    }
    if (!settings.wordWrap) {
      const fast = computeFastMonospaceCaret(
        file.content,
        cursor,
        lineHeight,
        charWidth,
        settings.tabSize,
        left,
        top
      );
      caretCoordsRef.current = { x: fast.x, y: fast.y };
      caretRef.current?.setPosition(fast.x, fast.y, false);
    } else {
      const measured = measureWrappedTextareaCaret(el, cursor);
      caretCoordsRef.current = measured;
      caretRef.current?.setPosition(measured.x, measured.y, false);
    }

    if (scrollRafRef.current) window.cancelAnimationFrame(scrollRafRef.current);
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const max = Math.max(1, el.scrollHeight - el.clientHeight);
      onCursorChange(cursor, Math.round((el.scrollTop / max) * 100));
    });
  };

  const jumpToLine = (lineIdx: number) => {
    const clampedIdx = Math.max(0, Math.min(lineIdx, lines.length - 1));
    const offset = lineStartOffsets[clampedIdx] ?? 0;
    setMouseSelection(null);
    onCursorChange(offset, Math.round((clampedIdx / Math.max(1, lines.length - 1)) * 100));
    if (textareaRef.current) {
      const targetScrollTop = Math.max(0, clampedIdx * lineHeight - textareaRef.current.clientHeight * 0.35);
      textareaRef.current.scrollTo({ top: targetScrollTop, behavior: 'auto' });
      textareaRef.current.setSelectionRange(offset, offset);
      textareaRef.current.focus();
    }
  };

  const autocompleteCoords = useMemo(() => {
    if (!autocomplete) return { left: 24, top: 64 };
    const menuWidth = 320;
    const menuMaxH = 248;
    let rawX: number;
    let rawY: number;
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
      rawX = gutterWidth + anchor.x;
      rawY = anchor.y + lineHeight + 4;
    } else {
      rawX = gutterWidth + CODE_PAD_LEFT + autocomplete.anchorCol * charWidth;
      rawY = CODE_PAD_TOP + (autocomplete.anchorLine + 1) * lineHeight + 4;
    }

    const left = Math.max(16, Math.min(rawX, Math.max(16, containerSize.width - menuWidth - 20)));
    const top =
      rawY + menuMaxH > containerSize.height - 24
        ? Math.max(16, rawY - lineHeight - menuMaxH - 8)
        : Math.max(16, rawY);
    return { left, top };
  }, [
    autocomplete,
    file.content,
    gutterWidth,
    charWidth,
    lineHeight,
    containerSize,
    settings.wordWrap,
    settings.tabSize,
  ]);

  const showCustomCaret =
    focused && (settings.caretAnimations || isBlockCursor || settings.caretKind !== 'beam');
  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warnCount = diagnostics.filter((d) => d.severity === 'warning').length;
  const hasFloatingActions =
    isLuaConfig || isSqlFile || isPythonFile || isRunnableJs || errorCount > 0 || warnCount > 0;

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

      {/* Whisper-quiet floating contextual action dock (fades softly until hovered) */}
      {hasFloatingActions && (
        <div
          className="absolute top-3 right-5 z-25 flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] opacity-80 backdrop-blur-md transition-opacity hover:opacity-100 select-none"
          style={{
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.86),
            border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
          }}
        >
          {(errorCount > 0 || warnCount > 0) && (
            <button
              type="button"
              onClick={() => {
                const first = diagnostics[0];
                if (first) jumpToLine(first.line - 1);
              }}
              data-tooltip={diagnostics[0]?.message || 'Jump to first diagnostic'}
              className="flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-0.5 whitespace-nowrap"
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
            </button>
          )}

          {isSqlFile && (
            <div className="flex items-center gap-0.5">
              {(['postgresql', 'mysql', 'sqlite'] as SqlDialect[]).map((dialect) => {
                const active = settings.sqlDialect === dialect;
                const label = dialect === 'postgresql' ? 'PG' : dialect === 'mysql' ? 'MySQL' : 'SQLite';
                return (
                  <button
                    key={dialect}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onChangeSqlDialect?.(dialect)}
                    data-tooltip={`Switch SQL engine to ${dialect.toUpperCase()}`}
                    className="cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] font-medium whitespace-nowrap transition-colors"
                    style={{
                      backgroundColor: active ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                      color: active ? palette.accent : palette.muted,
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          {((isPythonFile && blackFormatterActive) || isSqlFile) && (
            <button
              type="button"
              onClick={() => {
                const formatted = isSqlFile ? formatSqlCode(file.content) : formatPythonCode(file.content);
                if (formatted === file.content) {
                  onStatusToast(isSqlFile ? 'SQL already formatted' : 'Already formatted');
                } else {
                  onChangeContent(formatted, Math.min(cursor, formatted.length));
                  onStatusToast(isSqlFile ? `Formatted SQL (${settings.sqlDialect})` : 'Formatted Python');
                }
              }}
              data-tooltip="Format file"
              data-shortcut="Alt+Shift+F"
              className="cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] font-medium whitespace-nowrap transition-colors hover:opacity-100"
              style={{ color: palette.muted }}
            >
              Format
            </button>
          )}

          {isLuaConfig && (
            <button
              type="button"
              onClick={onApplyLuaConfig}
              data-tooltip="Apply init.lua live"
              data-shortcut="Ctrl+S"
              className="flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
              style={{ backgroundColor: palette.accent, color: palette.bg }}
            >
              <RefreshCw className="h-3 w-3" />
              Apply
            </button>
          )}

          {(isPythonFile || isRunnableJs || isSqlFile) && onRunCodeFile && (
            <button
              type="button"
              onClick={onRunCodeFile}
              data-tooltip="Run active file"
              data-shortcut="Ctrl+Enter"
              className="flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
              style={{ backgroundColor: palette.accent, color: palette.bg }}
            >
              <Play className="h-3 w-3" />
              Run
            </button>
          )}
        </div>
      )}

      {/* Vim `/` Search Bar */}
      {searchOpen && (
        <div
          className="absolute top-12 right-6 z-30 flex items-center gap-2 rounded-lg px-3 py-1.5 shadow-xl"
          style={{ backgroundColor: palette.surface, border: `1px solid ${palette.accent}` }}
        >
          <Search className="h-3.5 w-3.5" style={{ color: palette.accent }} />
          <input
            autoFocus
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onVimChange({ ...vim, searchQuery: searchInput });
                const idx = findNextSearchMatch(file.content, searchInput, cursor, false);
                if (idx !== null) {
                  onCursorChange(idx, Math.round((idx / Math.max(1, file.content.length)) * 100));
                  onStatusToast(`/${searchInput}`);
                } else if (searchInput) {
                  onStatusToast(`Pattern not found: ${searchInput}`);
                }
                setSearchOpen(false);
              } else if (e.key === 'Escape') {
                setSearchOpen(false);
              }
            }}
            placeholder="Search in file..."
            className="w-48 bg-transparent text-xs outline-none"
            style={{ color: palette.text }}
          />
          <button
            type="button"
            onClick={() => setSearchOpen(false)}
            className="cursor-pointer opacity-70 hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* SINGLE UNIFIED CODE & DOCUMENT EDITOR SURFACE */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {settings.showLineNumbers && (
          <div
            ref={gutterRef}
            className="shrink-0 overflow-hidden select-none"
            style={{
              width: `${gutterWidth}px`,
              paddingTop: `${CODE_PAD_TOP}px`,
              paddingBottom: '120px',
              backgroundColor: 'transparent',
              borderRight: `1px solid ${hexWithAlpha(palette.border, 0.22)}`,
              fontSize: `${Math.max(10, effectiveFontSize - 1.5)}px`,
              lineHeight: `${lineHeight}px`,
            }}
          >
            {lines.map((_, i) => {
              const isActive = i === activeLineIdx;
              const lineLinks = wikilinksByLine.get(i);
              const diag = diagnosticsByLine.get(i);
              const diffKind = diffLines.get(i);
              const displayNum =
                settings.relativeLineNumbers && !isActive ? Math.abs(i - activeLineIdx) : i + 1;

              return (
                <div
                  key={i}
                  onClick={() => jumpToLine(i)}
                  data-tooltip={diag ? `${diag.source.toUpperCase()}: ${diag.message}` : undefined}
                  data-tooltip-pos="right"
                  className="relative flex cursor-pointer items-center justify-end gap-1 pr-3 tabular-nums transition-colors"
                  style={{
                    height: `${lineHeight}px`,
                    backgroundColor:
                      isActive && settings.highlightActiveLine
                        ? hexWithAlpha(palette.surface, 0.52)
                        : 'transparent',
                    color:
                      diag?.severity === 'error'
                        ? '#FB7185'
                        : diag?.severity === 'warning'
                        ? '#F59E0B'
                        : isActive
                        ? palette.accent
                        : hexWithAlpha(palette.muted, 0.5),
                  }}
                >
                  {diffKind && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0.5 bottom-0.5 left-0 w-[2px] rounded-r"
                      style={{
                        backgroundColor: diffKind === 'added' ? '#10B981' : '#38BDF8',
                      }}
                    />
                  )}

                  {diag && (
                    <span className="shrink-0 text-[9px] font-bold">
                      {diag.severity === 'error' ? '!' : '▲'}
                    </span>
                  )}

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

                  <span>{displayNum}</span>
                </div>
              );
            })}
          </div>
        )}

        {/* Pixel-Locked Syntax Layer + Instant GPU Caret + Transparent Native Input */}
        <div className="relative min-w-0 flex-1 overflow-hidden">
          <pre
            ref={preRef}
            aria-hidden="true"
            className="mf-ligatures pointer-events-none absolute inset-0 m-0 overflow-hidden border-0"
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
            }}
          >
            {tokenizedLines.map((lineTokens, lineIdx) => {
              const rawLine = lines[lineIdx] ?? '';
              let selStartCol = -1;
              let selEndCol = -1;
              let selFullLine = false;
              if (activeSelection && lineIdx >= activeSelection.startLine && lineIdx <= activeSelection.endLine) {
                if (activeSelection.linewise) {
                  selFullLine = true;
                } else {
                  selStartCol = lineIdx === activeSelection.startLine ? activeSelection.startCol : 0;
                  selEndCol =
                    lineIdx === activeSelection.endLine
                      ? activeSelection.endCol
                      : Math.max(1, rawLine.length + 1);
                }
              }
              return (
                <MemoizedCodeLine
                  key={lineIdx}
                  tokens={lineTokens}
                  rawLine={rawLine}
                  lineHeight={lineHeight}
                  charWidth={charWidth}
                  tabSize={settings.tabSize}
                  wordWrap={settings.wordWrap}
                  isActive={lineIdx === activeLineIdx}
                  highlightActiveLine={settings.highlightActiveLine}
                  dimInactive={zenDimActive && Math.abs(lineIdx - activeLineIdx) > 6}
                  showIndentGuides={showIndentGuides}
                  highlightTodos={highlightTodos}
                  bracketCols={bracketByLine.get(lineIdx) ?? EMPTY_NUM_ARR}
                  selStartCol={selStartCol}
                  selEndCol={selEndCol}
                  selFullLine={selFullLine}
                  palette={palette}
                  resolvedWikiSet={resolvedWikiSet}
                />
              );
            })}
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
            burstTick={burstTick}
          />

          <textarea
            ref={textareaRef}
            value={file.content}
            wrap={settings.wordWrap ? 'soft' : 'off'}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onScroll={syncCodeScroll}
            onMouseDown={() => {
              isMouseDraggingRef.current = true;
              setMouseSelection(null);
            }}
            onMouseUp={(e) => {
              isMouseDraggingRef.current = false;
              const el = e.currentTarget;
              const start = el.selectionStart ?? 0;
              const end = el.selectionEnd ?? 0;
              if (end > start) {
                setMouseSelection({ start, end });
              } else {
                setMouseSelection(null);
              }
            }}
            onMouseMove={handleCodeMouseMove}
            onMouseLeave={() => {
              setHoveredCommentLink(null);
              if (popover && !popover.pinned) scheduleHidePopover();
            }}
            onClick={handleCodeClick}
            onKeyDown={handleKeyDownShared}
            onChange={(e) => {
              if (settings.editorInputMode === 'vim' && vim.subMode !== 'insert') return;
              const nextBody = e.target.value;
              const nextCursor = e.target.selectionStart ?? nextBody.length;
              setMouseSelection(null);
              if (!settings.wordWrap) {
                const fast = computeFastMonospaceCaret(
                  nextBody,
                  nextCursor,
                  lineHeight,
                  charWidth,
                  settings.tabSize,
                  e.target.scrollLeft,
                  e.target.scrollTop
                );
                caretCoordsRef.current = { x: fast.x, y: fast.y };
                caretRef.current?.setPosition(fast.x, fast.y, true);
              }
              onChangeContent(nextBody, nextCursor);
              updateAutocompleteTrigger(nextBody, nextCursor);
            }}
            onSelect={(e) => {
              const el = e.currentTarget;
              const start = el.selectionStart ?? 0;
              const end = el.selectionEnd ?? 0;
              const pos = el.selectionDirection === 'backward' ? start : end;
              if (end > start) {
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
                caretCoordsRef.current = { x: fast.x, y: fast.y };
                caretRef.current?.setPosition(fast.x, fast.y, false);
              }
              const max = Math.max(1, el.scrollHeight - el.clientHeight);
              onCursorChange(pos, Math.round((el.scrollTop / max) * 100));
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
              cursor: hoveredCommentLink ? 'pointer' : 'text',
            }}
          />
        </div>

        {/* Fast Code Minimap (optional Marketplace plugin) */}
        {showMinimap && (
          <div
            className="hidden w-16 shrink-0 cursor-pointer overflow-hidden px-1.5 py-3 select-none lg:block"
            style={{
              backgroundColor: 'transparent',
              borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.24)}`,
            }}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
              jumpToLine(Math.floor(ratio * lines.length));
            }}
            data-tooltip="Click minimap to jump to line"
            data-tooltip-pos="left"
          >
            <div className="space-y-[2px]">
              {lines.slice(0, 140).map((l, idx) => {
                const trimmedLen = l.trim().length;
                const indent = l.length - l.trimStart().length;
                const widthPct = Math.min(100, Math.max(trimmedLen > 0 ? 12 : 0, trimmedLen * 1.4));
                const isAct = idx === activeLineIdx;
                const hasDiag = diagnosticsByLine.has(idx);
                return (
                  <div key={idx} className="h-[3px] w-full">
                    {widthPct > 0 && (
                      <div
                        className="h-full rounded-xs"
                        style={{
                          marginLeft: `${Math.min(40, indent * 1.8)}%`,
                          width: `${widthPct}%`,
                          backgroundColor: hasDiag
                            ? '#F43F5E'
                            : isAct
                            ? palette.accent
                            : hexWithAlpha(palette.muted, 0.3),
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* BORDERLESS FLOATING AUTOCOMPLETE & WIKILINK MENU */}
      {autocomplete && autocompleteItems.length > 0 && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="mf-tooltip-pop absolute z-40 w-[320px] overflow-hidden rounded-xl border-0 p-1.5"
          style={{
            left: `${autocompleteCoords.left}px`,
            top: `${autocompleteCoords.top}px`,
            backgroundColor: palette.surface,
            boxShadow: palette.isLight
              ? '0 16px 40px rgba(15, 23, 42, 0.16), 0 4px 12px rgba(15, 23, 42, 0.08)'
              : '0 20px 48px rgba(0, 0, 0, 0.56), 0 4px 14px rgba(0, 0, 0, 0.3)',
          }}
        >
          <div
            ref={autocompleteListRef}
            onScroll={(e) => {
              savedAutocompleteScrollTop.current = e.currentTarget.scrollTop;
            }}
            className="mf-no-scrollbar max-h-56 overflow-y-auto"
          >
            {autocompleteItems.map((item, idx) => {
              const active = idx === Math.min(autocomplete.selectedIdx, autocompleteItems.length - 1);
              const badge = KIND_BADGE[item.kind];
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
                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                    color: active ? palette.accent : palette.text,
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[9.5px] font-bold"
                      style={{
                        backgroundColor: hexWithAlpha(badge.color, 0.14),
                        color: badge.color,
                      }}
                    >
                      {badge.letter}
                    </span>
                    <span className="truncate font-medium">{item.label}</span>
                  </div>
                  <span className="max-w-[120px] shrink-0 truncate text-[10px]" style={{ color: palette.muted }}>
                    {item.detail}
                  </span>
                </button>
              );
            })}
          </div>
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

      {/* Floating Neovim ShowCmd Keystroke HUD */}
      {settings.showCmdHud && settings.editorInputMode === 'vim' && (vim.pending || vim.lastHudKey) && (
        <div
          className="pointer-events-none absolute right-5 bottom-6 z-30 flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs shadow-lg"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.94),
            border: `1px solid ${hexWithAlpha(palette.border, 0.65)}`,
            color: palette.text,
          }}
        >
          <span className="text-[10px] tracking-wide" style={{ color: palette.muted }}>
            {vim.subMode.replace('_', '-')}
          </span>
          <span className="font-semibold" style={{ color: palette.accent }}>
            {vim.pending || vim.lastHudKey}
          </span>
        </div>
      )}
    </div>
  );
};

const EMPTY_NUM_ARR: number[] = [];
