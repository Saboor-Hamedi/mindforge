import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronRight,
  Copy,
  Link2,
  Minus,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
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
import { renderInlineTokens } from '../utils/markdown';
import { findNextSearchMatch, handleVimKey, VimState } from '../utils/vimEngine';
import { soundEngine } from '../utils/soundEngine';
import { CaretCanvas } from './CaretCanvas';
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

const CODE_PAD_TOP = 18;
const CODE_PAD_LEFT = 16;

const AUTO_PAIR_MAP: Record<string, string> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  "'": "'",
};

const CLOSING_CHARS = new Set([')', ']', '}', '"', "'"]);

// Exact monospace glyph measurement cached per font+size for pixel-perfect zoom alignment
const charWidthCache = new Map<string, number>();
let measureCanvas: HTMLCanvasElement | null = null;

function measureMonospaceCharWidth(fontFamily: string, fontSize: number): number {
  const key = `${fontFamily}|${fontSize.toFixed(2)}`;
  const cached = charWidthCache.get(key);
  if (cached !== undefined) return cached;
  if (typeof document === 'undefined') return fontSize * 0.602;
  if (!measureCanvas) measureCanvas = document.createElement('canvas');
  const ctx = measureCanvas.getContext('2d');
  if (!ctx) return fontSize * 0.602;
  ctx.font = `${fontSize}px "${fontFamily}", monospace`;
  const sample = 'MMMMMMMMMM';
  const measured = ctx.measureText(sample).width / sample.length;
  const result = measured > 2 ? measured : fontSize * 0.602;
  charWidthCache.set(key, result);
  return result;
}

function findMatchingBracket(text: string, cursor: number): { open: number; close: number } | null {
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

function measureTextareaCaret(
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
  mirror.style.fontVariantLigatures = cs.fontVariantLigatures;
  mirror.style.fontFeatureSettings = cs.fontFeatureSettings;
  mirror.style.letterSpacing = cs.letterSpacing;
  mirror.style.lineHeight = cs.lineHeight;
  mirror.style.paddingTop = cs.paddingTop;
  mirror.style.paddingRight = cs.paddingRight;
  mirror.style.paddingBottom = cs.paddingBottom;
  mirror.style.paddingLeft = cs.paddingLeft;
  mirror.style.borderTopWidth = cs.borderTopWidth;
  mirror.style.borderLeftWidth = cs.borderLeftWidth;
  mirror.style.tabSize = cs.tabSize;
  mirror.style.whiteSpace = cs.whiteSpace;
  mirror.style.wordBreak = cs.wordBreak;
  mirror.style.overflowWrap = cs.overflowWrap;

  const clamped = Math.max(0, Math.min(offset, ta.value.length));
  const beforeText = ta.value.slice(0, clamped);

  const marker = document.createElement('span');
  marker.style.display = 'inline-block';
  marker.style.width = '0px';
  marker.style.overflow = 'hidden';
  marker.style.height = cs.lineHeight;
  marker.style.lineHeight = cs.lineHeight;
  marker.style.verticalAlign = 'top';
  marker.textContent = '\u200B';

  // Fast O(line) path when wordWrap is off: exact line-box y + exact glyph/tab x
  if (cs.whiteSpace === 'pre') {
    const lastNl = beforeText.lastIndexOf('\n');
    let lineIdx = 0;
    for (let i = 0; i < beforeText.length; i++) {
      if (beforeText.charCodeAt(i) === 10) lineIdx++;
    }
    const linePrefix = lastNl === -1 ? beforeText : beforeText.slice(lastNl + 1);
    mirror.textContent = linePrefix;
    mirror.appendChild(marker);

    const padTop = parseFloat(cs.paddingTop) || CODE_PAD_TOP;
    const lh = parseFloat(cs.lineHeight) || 22;
    const x = marker.offsetLeft - ta.scrollLeft;
    const y = padTop + lineIdx * lh - ta.scrollTop;
    return { x, y };
  }

  // Wrapped mode: full mirror layout with top-aligned line-box marker
  mirror.textContent = beforeText;
  mirror.appendChild(marker);

  const x = marker.offsetLeft - ta.scrollLeft;
  const y = marker.offsetTop - ta.scrollTop;
  return { x, y };
}

/* ── MEMOIZED SINGLE CODE LINE FOR 60FPS TYPING SPEED ── */
interface CodeLineRowProps {
  tokens: SyntaxToken[];
  rawLine: string;
  lineIdx: number;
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
  visualSelStart: number;
  visualSelEnd: number;
  visualSelFullLine: boolean;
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
    visualSelStart,
    visualSelEnd,
    visualSelFullLine,
    palette,
    resolvedWikiSet,
  }) => {
    const leadingSpaces = rawLine.match(/^ */)?.[0].length ?? 0;
    const guideCount = showIndentGuides ? Math.floor(leadingSpaces / Math.max(2, tabSize)) : 0;
    const hasVisualSel = visualSelFullLine || (visualSelStart >= 0 && visualSelEnd > visualSelStart);

    return (
      <div
        className="relative"
        style={{
          height: wordWrap ? undefined : `${lineHeight}px`,
          minHeight: `${lineHeight}px`,
          lineHeight: `${lineHeight}px`,
          backgroundColor: visualSelFullLine
            ? hexWithAlpha(palette.accent, palette.isLight ? 0.22 : 0.28)
            : isActive && highlightActiveLine
            ? hexWithAlpha(palette.surface, 0.58)
            : 'transparent',
          opacity: dimInactive ? 0.44 : 1,
          transition: 'opacity 140ms ease',
        }}
      >
        {/* Vim Characterwise Visual Selection Highlight (v + h/j/k/l/motions) */}
        {hasVisualSel && !visualSelFullLine && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 rounded-[2px]"
            style={{
              left: `${visualSelStart * charWidth}px`,
              width: `${Math.max(1, visualSelEnd - visualSelStart) * charWidth}px`,
              backgroundColor: hexWithAlpha(palette.accent, palette.isLight ? 0.26 : 0.34),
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
                left: `${g * tabSize * charWidth + 1}px`,
                backgroundColor: hexWithAlpha(palette.border, 0.6),
              }}
            />
          ))}

        {/* Matching Bracket Highlight Boxes */}
        {bracketCols.map((col) => (
          <span
            key={`br_${col}`}
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 rounded-[2px]"
            style={{
              left: `${col * charWidth}px`,
              width: `${charWidth}px`,
              backgroundColor: hexWithAlpha(palette.accent, 0.24),
              boxShadow: `inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.7)}`,
            }}
          />
        ))}

        {tokens.length === 0 ? (
          '\u200B'
        ) : (
          tokens.map((tok, ti) => {
            if (tok.kind === 'comment-wikilink' || tok.kind === 'markdown-wikilink') {
              const exists = tok.wikiTarget ? resolvedWikiSet.has(tok.wikiTarget.toLowerCase()) : false;
              return (
                <span
                  key={ti}
                  className="rounded-xs"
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
                <span key={ti} className="italic" style={{ color: getTokenColor(tok.kind, palette) }}>
                  {parts.map((part, pi) => {
                    if (/^(TODO|FIXME|NOTE|HACK):?$/.test(part)) {
                      const tagColor = part.startsWith('FIXME') || part.startsWith('HACK') ? '#F43F5E' : part.startsWith('TODO') ? '#F59E0B' : '#38BDF8';
                      return (
                        <span
                          key={pi}
                          className="not-italic font-bold rounded-[2px]"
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
                className={tok.kind === 'comment' ? 'italic' : undefined}
                style={{ color: getTokenColor(tok.kind, palette) }}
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
  const inlineInputRef = useRef<HTMLTextAreaElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const autocompleteListRef = useRef<HTMLDivElement | null>(null);
  const savedAutocompleteScrollTop = useRef<number>(0);
  const popoverHideTimer = useRef<number | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const hoverRafRef = useRef<number | null>(null);

  const [burstTick, setBurstTick] = useState(0);
  const [focused, setFocused] = useState(true);
  const [autocomplete, setAutocomplete] = useState<AutocompleteState | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [popover, setPopover] = useState<ActivePopoverState | null>(null);
  const [copiedFence, setCopiedFence] = useState<number | null>(null);
  const [caretCoords, setCaretCoords] = useState({ x: 76, y: 56 });
  const [scrollState, setScrollState] = useState({ top: 0, left: 0 });
  const [containerSize, setContainerSize] = useState({ width: 900, height: 600 });
  const [hoveredCommentLink, setHoveredCommentLink] = useState<WikiLinkMatch | null>(null);

  const commentWikilinksEnabled =
    settings.wikilinksInComments && activePlugins.has('mindforge.comment-wikilinks');
  const useInlineMarkdown = file.language === 'markdown' && settings.inlineMode;
  const lines = useMemo(() => file.content.split('\n'), [file.content]);

  // Exact zoomed font metrics (pixel-accurate across 70%–200% zoom!)
  const effectiveFontSize = Math.round(settings.fontSize * settings.zoomLevel * 10) / 10;
  const lineHeight = Math.round(effectiveFontSize * 1.62);
  const charWidth = useMemo(
    () => measureMonospaceCharWidth(settings.fontFamily, effectiveFontSize),
    [settings.fontFamily, effectiveFontSize]
  );
  const lineDigits = String(Math.max(99, lines.length)).length;
  const gutterWidth = settings.showLineNumbers
    ? Math.max(54, Math.ceil(lineDigits * charWidth + 32))
    : 0;
  const langBadge = getLanguageBadge(file.language);

  const isLuaConfig = file.path.toLowerCase().endsWith('init.lua');
  const isPythonFile = file.language === 'python';
  const isSqlFile = file.language === 'sql';
  const isRunnableJs = file.language === 'javascript';
  const showMinimap = !useInlineMarkdown && activePlugins.has('wfxr.minimap');
  const showGitGutter = !useInlineMarkdown && activePlugins.has('lewis6991.gitsigns');
  const showIndentGuides = activePlugins.has('lukas-reineke.indent-blankline');
  const showBracketMatch = activePlugins.has('hiphish.rainbow-delimiters');
  const highlightTodos = activePlugins.has('folke.todo-comments');
  const zenDimActive = activePlugins.has('folke.twilight');
  const smoothGlide = activePlugins.has('neovide.smooth-caret');
  const blackFormatterActive = activePlugins.has('ms-python.black-formatter');
  const sqlToolsActive = activePlugins.has('mtxr.sqltools') || isSqlFile;

  // Track editor viewport dimensions cleanly for popup clamping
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

  // Reset file-bound popup only when switching files (NEVER on zoom!)
  useEffect(() => {
    setAutocomplete(null);
    savedAutocompleteScrollTop.current = 0;
  }, [file.id]);

  // Real-time syntax tokenization
  const tokenizedLines = useMemo(
    () => tokenizeDocument(file.content, file.language, commentWikilinksEnabled),
    [file.content, file.language, commentWikilinksEnabled]
  );

  // Real-time Python Pylance / Ruff, SQL dialect & Lua diagnostics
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

  // Git gutter diff against saved baseline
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

  const { activeLineIdx, activeCol } = useMemo(() => {
    const clamped = Math.max(0, Math.min(cursor, file.content.length));
    const before = file.content.slice(0, clamped);
    const parts = before.split('\n');
    return {
      activeLineIdx: parts.length - 1,
      activeCol: parts[parts.length - 1].length,
    };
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

  // Matching bracket coordinates per line
  const bracketByLine = useMemo(() => {
    const map = new Map<number, number[]>();
    if (!showBracketMatch || useInlineMarkdown) return map;
    const match = findMatchingBracket(file.content, cursor);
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
  }, [showBracketMatch, useInlineMarkdown, file.content, cursor, lineStartOffsets]);

  // Exact Vim visual & visual-line selection bounds for painted background highlights
  const visualSelection = useMemo(() => {
    if (settings.editorInputMode !== 'vim') return null;
    if ((vim.subMode !== 'visual' && vim.subMode !== 'visual_line') || vim.anchor === null) return null;
    const low = Math.max(0, Math.min(vim.anchor, cursor, file.content.length));
    const high = Math.max(0, Math.min(Math.max(vim.anchor, cursor), file.content.length));
    const beforeLow = file.content.slice(0, low).split('\n');
    const beforeHigh = file.content.slice(0, high).split('\n');
    const startLine = beforeLow.length - 1;
    const startCol = beforeLow[beforeLow.length - 1].length;
    const endLine = beforeHigh.length - 1;
    const endCol = beforeHigh[beforeHigh.length - 1].length + 1;
    return {
      linewise: vim.subMode === 'visual_line',
      startLine,
      startCol,
      endLine,
      endCol,
    };
  }, [settings.editorInputMode, vim.subMode, vim.anchor, cursor, file.content]);

  // Compute live autocomplete items purely from `autocomplete` state (immune to zoom changes!)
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

  // Preserve autocomplete list scrollTop across ANY zoom change!
  useLayoutEffect(() => {
    if (autocomplete && autocompleteListRef.current) {
      autocompleteListRef.current.scrollTop = savedAutocompleteScrollTop.current;
    }
  }, [settings.zoomLevel, settings.fontSize, autocomplete]);

  // Focus active editor surface on file switch / signal
  useEffect(() => {
    const target = useInlineMarkdown ? inlineInputRef.current : textareaRef.current;
    if (target) {
      target.focus();
      setFocused(true);
    }
  }, [editorFocusSignal, useInlineMarkdown, file.id]);

  // Sync textarea cursor
  useEffect(() => {
    if (!useInlineMarkdown && textareaRef.current) {
      const el = textareaRef.current;
      if (
        document.activeElement === el &&
        el.selectionStart !== cursor &&
        vim.subMode !== 'visual' &&
        vim.subMode !== 'visual_line'
      ) {
        el.setSelectionRange(cursor, cursor);
      }
    }
  }, [cursor, useInlineMarkdown, vim.subMode]);

  // Pixel-exact DOM mirror caret measurement in Code mode (0.0px drift at any zoom, wrap, or scroll!)
  useLayoutEffect(() => {
    if (!useInlineMarkdown && textareaRef.current) {
      const pos = measureTextareaCaret(textareaRef.current, cursor);
      setCaretCoords(pos);
    }
  }, [
    cursor,
    file.content,
    useInlineMarkdown,
    effectiveFontSize,
    lineHeight,
    settings.fontFamily,
    settings.tabSize,
    settings.wordWrap,
    scrollState,
    containerSize.width,
  ]);

  // Pixel-exact caret measurement in Inline Markdown mode
  useLayoutEffect(() => {
    if (useInlineMarkdown && inlineInputRef.current && containerRef.current) {
      const el = inlineInputRef.current;
      const lineStart = lineStartOffsets[activeLineIdx] ?? 0;
      const localCol = Math.max(0, Math.min(cursor - lineStart, (lines[activeLineIdx] ?? '').length));
      if (document.activeElement === el && el.selectionStart !== localCol) {
        el.setSelectionRange(localCol, localCol);
      }
      const cRect = containerRef.current.getBoundingClientRect();
      const eRect = el.getBoundingClientRect();
      const localPos = measureTextareaCaret(el, localCol);
      setCaretCoords({
        x: eRect.left - cRect.left + localPos.x,
        y: eRect.top - cRect.top + localPos.y,
      });
    }
  }, [cursor, activeLineIdx, useInlineMarkdown, lineStartOffsets, lines, effectiveFontSize, settings.fontFamily]);

  // Smooth Ctrl+Wheel zoom inside editor without losing focus or autocomplete state!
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

  // Trigger or update unified autocomplete (Wikilink in comments/MD OR Code LSP)
  const updateAutocompleteTrigger = useCallback(
    (body: string, pos: number, forceManual = false) => {
      const before = body.slice(0, pos);
      const lastNl = before.lastIndexOf('\n');

      // 1. Check [[wikilink]] inside comments or Markdown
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

      // 2. Code IntelliSense (outside comments for code files)
      if (file.language !== 'markdown' && !isCursorInComment(body, pos, file.language)) {
        const res = getCodeCompletions(body, pos, file.language, files, activePlugins, forceManual, settings.sqlDialect);
        if (res && res.items.length > 0) {
          const anchor = computeAnchorFromOffset(body, res.triggerStart);
          setAutocomplete((prev) => {
            const sameSession =
              prev && prev.mode === 'code' && prev.triggerOffset === res.triggerStart;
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

    // Zoom shortcuts handled here too so they NEVER disturb autocomplete state or textarea focus!
    if (mod && (e.key === '=' || e.key === '+' || e.key === '-' || e.key === '0')) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === '0') onAdjustZoom('reset');
      else onAdjustZoom(e.key === '-' ? -0.1 : 0.1);
      return;
    }

    // Manual IntelliSense trigger (Ctrl+Space)
    if (mod && e.code === 'Space') {
      e.preventDefault();
      updateAutocompleteTrigger(file.content, cursor, true);
      return;
    }

    // Autocomplete keyboard navigation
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

    if (e.key === 'Escape' && popover) {
      setPopover(null);
    }

    const isInsertLike = settings.editorInputMode === 'hybrid' || vim.subMode === 'insert';

    // nvim-autopairs plugin (insert/hybrid mode in code buffers)
    if (isInsertLike && !useInlineMarkdown && activePlugins.has('windwp.nvim-autopairs') && !mod && !e.altKey) {
      const nextChar = file.content[cursor];
      if (CLOSING_CHARS.has(e.key) && nextChar === e.key) {
        e.preventDefault();
        onCursorChange(cursor + 1, Math.round(((cursor + 1) / Math.max(1, file.content.length)) * 100));
        return;
      }
      const closing = AUTO_PAIR_MAP[e.key];
      if (closing && (e.key !== '"' && e.key !== "'" || !/[A-Za-z0-9_]/.test(file.content[cursor - 1] ?? ''))) {
        e.preventDefault();
        const nextContent = file.content.slice(0, cursor) + e.key + closing + file.content.slice(cursor);
        onChangeContent(nextContent, cursor + 1);
        soundEngine.play(settings.soundProfile);
        setBurstTick((t) => t + 1);
        return;
      }
    }

    // Python / Code Smart Auto-Indent on Enter
    if (e.key === 'Enter' && isInsertLike && !useInlineMarkdown && !e.shiftKey) {
      e.preventDefault();
      const currLine = lines[activeLineIdx] ?? '';
      const lineStart = lineStartOffsets[activeLineIdx] ?? 0;
      const beforeInLine = currLine.slice(0, Math.max(0, cursor - lineStart));
      const baseIndent = beforeInLine.match(/^(\s*)/)?.[1] ?? '';
      const trimmedBefore = beforeInLine.trimEnd();
      const shouldIncrease =
        (file.language === 'python' && trimmedBefore.endsWith(':')) ||
        trimmedBefore.endsWith('{') ||
        trimmedBefore.endsWith('[') ||
        (file.language === 'lua' && /\b(then|do|function\([^)]*\))$/.test(trimmedBefore));
      const extraIndent = shouldIncrease ? ' '.repeat(settings.tabSize) : '';
      const insert = `\n${baseIndent}${extraIndent}`;
      const nextContent = file.content.slice(0, cursor) + insert + file.content.slice(cursor);
      onChangeContent(nextContent, cursor + insert.length);
      soundEngine.play(settings.soundProfile);
      setBurstTick((t) => t + 1);
      return;
    }

    // Tab indentation in insert/hybrid mode
    if (e.key === 'Tab' && isInsertLike) {
      e.preventDefault();
      const spaces = ' '.repeat(settings.tabSize);
      const nextContent = file.content.slice(0, cursor) + spaces + file.content.slice(cursor);
      onChangeContent(nextContent, cursor + spaces.length);
      return;
    }

    // Mechanical switch sound & caret burst
    if (!mod && !e.altKey && e.key.length === 1) {
      soundEngine.play(settings.soundProfile);
      setBurstTick((t) => t + 1);
      onRecordKeystroke();
    } else if (e.key === 'Backspace' || e.key === 'Enter') {
      soundEngine.play(settings.soundProfile);
      setBurstTick((t) => t + 1);
    }

    // Ctrl+Shift+X toggles Markdown task checkbox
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
              const xOff = useInlineMarkdown ? caretCoords.x : gutterWidth + caretCoords.x;
              const yOff = useInlineMarkdown ? caretCoords.y : 36 + caretCoords.y;
              showPopoverAt(
                match.target,
                rect.left + xOff,
                rect.top + yOff + lineHeight,
                match.inComment,
                true
              );
            } else {
              onStatusToast('Place cursor on a [[wikilink]] and press K to preview');
            }
          }
          if (res.statusMessage) onStatusToast(res.statusMessage);
          setBurstTick((t) => t + 1);
          return;
        }
      }
    }

    // Inline Markdown line navigation
    if (useInlineMarkdown) {
      const lineStart = lineStartOffsets[activeLineIdx] ?? 0;
      const localCol = cursor - lineStart;
      if (e.key === 'ArrowUp' && activeLineIdx > 0) {
        e.preventDefault();
        const prevLine = lines[activeLineIdx - 1];
        const nextCursor = (lineStartOffsets[activeLineIdx - 1] ?? 0) + Math.min(localCol, prevLine.length);
        onCursorChange(nextCursor, Math.round((nextCursor / Math.max(1, file.content.length)) * 100));
        return;
      }
      if (e.key === 'ArrowDown' && activeLineIdx < lines.length - 1) {
        e.preventDefault();
        const nextLine = lines[activeLineIdx + 1];
        const nextCursor = (lineStartOffsets[activeLineIdx + 1] ?? 0) + Math.min(localCol, nextLine.length);
        onCursorChange(nextCursor, Math.round((nextCursor / Math.max(1, file.content.length)) * 100));
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const before = file.content.slice(0, cursor);
        const after = file.content.slice(cursor);
        const currLine = lines[activeLineIdx] ?? '';
        const listContinuation = currLine.match(/^(\s*[-*+]\s+\[[ xX]\]\s+|\s*[-*+]\s+)/);
        const prefix =
          listContinuation && currLine.trim().length > listContinuation[1].trim().length
            ? listContinuation[1].replace(/\[[xX]\]/, '[ ]')
            : '';
        onChangeContent(`${before}\n${prefix}${after}`, before.length + 1 + prefix.length);
        return;
      }
      if (e.key === 'Backspace' && localCol === 0 && activeLineIdx > 0) {
        e.preventDefault();
        onChangeContent(file.content.slice(0, cursor - 1) + file.content.slice(cursor), cursor - 1);
        return;
      }
    }
  };

  // RAF-throttled monospace hover hit-testing for [[wikilinks]] inside code comments
  const handleCodeMouseMove = (e: React.MouseEvent<HTMLTextAreaElement>) => {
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

  // 60fps RAF-synchronized scroll across textarea, syntax layer, gutter, and caret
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
    if (scrollRafRef.current) window.cancelAnimationFrame(scrollRafRef.current);
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const latestTop = el.scrollTop;
      const latestLeft = el.scrollLeft;
      setScrollState({ top: latestTop, left: latestLeft });
      const max = Math.max(1, el.scrollHeight - el.clientHeight);
      onCursorChange(cursor, Math.round((latestTop / max) * 100));
    });
  };

  const jumpToLine = (lineIdx: number) => {
    const clampedIdx = Math.max(0, Math.min(lineIdx, lines.length - 1));
    const offset = lineStartOffsets[clampedIdx] ?? 0;
    onCursorChange(offset, Math.round((clampedIdx / Math.max(1, lines.length - 1)) * 100));
    if (textareaRef.current) {
      const targetScrollTop = Math.max(0, clampedIdx * lineHeight - textareaRef.current.clientHeight * 0.35);
      textareaRef.current.scrollTo({ top: targetScrollTop, behavior: smoothGlide ? 'smooth' : 'auto' });
      textareaRef.current.focus();
    }
  };

  // Markdown fence calculation for inline mode
  const fenceInfo = useMemo(() => {
    if (!useInlineMarkdown) return [];
    const info: Array<{ inFence: boolean; isFenceStart: boolean; isFenceEnd: boolean; lang: string }> = [];
    let inFence = false;
    let lang = '';
    for (const l of lines) {
      const trimmed = l.trim();
      if (trimmed.startsWith('```')) {
        if (!inFence) {
          inFence = true;
          lang = trimmed.slice(3).trim() || 'code';
          info.push({ inFence: true, isFenceStart: true, isFenceEnd: false, lang });
        } else {
          info.push({ inFence: true, isFenceStart: false, isFenceEnd: true, lang });
          inFence = false;
          lang = '';
        }
      } else {
        info.push({ inFence, isFenceStart: false, isFenceEnd: false, lang });
      }
    }
    return info;
  }, [lines, useInlineMarkdown]);

  const copyFenceBlock = (startIdx: number) => {
    const codeLines: string[] = [];
    for (let i = startIdx + 1; i < lines.length; i++) {
      if (lines[i].trim().startsWith('```')) break;
      codeLines.push(lines[i]);
    }
    void navigator.clipboard?.writeText(codeLines.join('\n'));
    setCopiedFence(startIdx);
    setTimeout(() => setCopiedFence(null), 1400);
  };

  // Compute Zoom-Invariant Autocomplete Popup Coordinates via exact DOM mirror
  const autocompleteCoords = useMemo(() => {
    if (!autocomplete) return { left: 24, top: 64 };
    const menuWidth = 340;
    const menuMaxH = 264;
    let rawX: number;
    let rawY: number;
    if (useInlineMarkdown) {
      rawX = caretCoords.x + 8;
      rawY = caretCoords.y + lineHeight + 6;
    } else if (textareaRef.current) {
      const anchor = measureTextareaCaret(textareaRef.current, autocomplete.triggerOffset);
      rawX = gutterWidth + anchor.x;
      rawY = 36 + anchor.y + lineHeight + 4;
    } else {
      rawX = gutterWidth + CODE_PAD_LEFT + autocomplete.anchorCol * charWidth - scrollState.left;
      rawY = 36 + CODE_PAD_TOP + (autocomplete.anchorLine + 1) * lineHeight - scrollState.top + 4;
    }

    const left = Math.max(16, Math.min(rawX, Math.max(16, containerSize.width - menuWidth - 20)));
    const top =
      rawY + menuMaxH > containerSize.height - 24
        ? Math.max(42, rawY - lineHeight - menuMaxH - 8)
        : Math.max(42, rawY);
    return { left, top };
  }, [
    autocomplete,
    useInlineMarkdown,
    caretCoords,
    gutterWidth,
    charWidth,
    lineHeight,
    scrollState,
    containerSize,
    effectiveFontSize,
    settings.wordWrap,
    settings.tabSize,
  ]);

  const isBlockCursor = settings.editorInputMode === 'vim' && vim.subMode !== 'insert';
  const showCustomCaret = focused && (settings.caretAnimations || isBlockCursor || settings.caretKind !== 'beam');
  const pathSegments = file.path.split('/');
  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warnCount = diagnostics.filter((d) => d.severity === 'warning').length;
  const zoomPct = Math.round(settings.zoomLevel * 100);
  const selectedCompletion =
    autocomplete && autocompleteItems.length > 0
      ? autocompleteItems[Math.min(autocomplete.selectedIdx, autocompleteItems.length - 1)]
      : null;

  return (
    <div
      ref={containerRef}
      className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{
        backgroundColor: palette.bg,
        fontFamily: `"${settings.fontFamily}", monospace`,
      }}
    >
      {/* IDE Breadcrumb, Diagnostics, Zoom Controls & Runner Bar */}
      <div
        className="flex h-9 shrink-0 items-center justify-between gap-3 px-3.5 text-[11px] select-none"
        style={{
          backgroundColor: hexWithAlpha(palette.surface, 0.45),
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
        }}
      >
        <div className="flex min-w-0 items-center gap-1 overflow-hidden">
          {pathSegments.map((seg, idx) => (
            <React.Fragment key={idx}>
              {idx > 0 && <ChevronRight className="h-3 w-3 shrink-0 opacity-45" style={{ color: palette.muted }} />}
              <span
                className="truncate"
                style={{ color: idx === pathSegments.length - 1 ? palette.text : palette.muted }}
              >
                {seg}
              </span>
            </React.Fragment>
          ))}
          <span className="ml-2 shrink-0 font-semibold" style={{ color: langBadge.color }}>
            {langBadge.short}
          </span>
          {allWikilinks.length > 0 && (
            <span className="ml-2 hidden items-center gap-1 truncate md:inline-flex" style={{ color: palette.muted }}>
              <span aria-hidden="true">·</span>
              <Link2 className="h-3 w-3" style={{ color: palette.accent }} />
              <span>{allWikilinks.length} links</span>
            </span>
          )}
          {(errorCount > 0 || warnCount > 0) && (
            <button
              type="button"
              onClick={() => {
                const first = diagnostics[0];
                if (first) jumpToLine(first.line - 1);
              }}
              data-tooltip={diagnostics[0]?.message || 'Jump to first diagnostic'}
              className="ml-2 flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap"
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
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {/* SQL Dialect Switcher (PostgreSQL / MySQL / SQLite) */}
          {isSqlFile && (
            <div
              className="flex items-center overflow-hidden rounded"
              style={{
                backgroundColor: hexWithAlpha(palette.bg, 0.55),
                border: `1px solid ${hexWithAlpha(palette.border, 0.75)}`,
              }}
            >
              {(['postgresql', 'mysql', 'sqlite'] as SqlDialect[]).map((dialect) => {
                const active = settings.sqlDialect === dialect;
                const label = dialect === 'postgresql' ? 'PostgreSQL' : dialect === 'mysql' ? 'MySQL' : 'SQLite';
                return (
                  <button
                    key={dialect}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onChangeSqlDialect?.(dialect)}
                    data-tooltip={`Switch SQL engine & linter to ${label}`}
                    className="cursor-pointer px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap transition-colors"
                    style={{
                      backgroundColor: active ? hexWithAlpha(palette.accent, 0.2) : 'transparent',
                      color: active ? palette.accent : palette.muted,
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Smooth Zoom Controls — onMouseDown preventDefault keeps editor focus & autocomplete open! */}
          <div
            className="flex items-center rounded"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.55),
              border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
            }}
          >
            <button
              type="button"
              data-tooltip="Zoom Out Editor"
              data-shortcut="Ctrl+-"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onAdjustZoom(-0.1)}
              className="cursor-pointer px-1.5 py-0.5 opacity-75 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <Minus className="h-3 w-3" />
            </button>
            <button
              type="button"
              data-tooltip="Reset Editor Zoom to 100%"
              data-shortcut="Ctrl+0"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onAdjustZoom('reset')}
              className="min-w-[40px] cursor-pointer px-1 py-0.5 text-center text-[10.5px] tabular-nums"
              style={{ color: zoomPct === 100 ? palette.muted : palette.accent }}
            >
              {zoomPct}%
            </button>
            <button
              type="button"
              data-tooltip="Zoom In Editor"
              data-shortcut="Ctrl+="
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onAdjustZoom(0.1)}
              className="cursor-pointer px-1.5 py-0.5 opacity-75 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>

          {isLuaConfig && (
            <button
              type="button"
              onClick={onApplyLuaConfig}
              data-tooltip="Evaluate init.lua and apply settings immediately"
              data-shortcut="Ctrl+S"
              className="flex cursor-pointer items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
              style={{ backgroundColor: palette.accent, color: palette.bg }}
            >
              <RefreshCw className="h-3 w-3" />
              Apply init.lua
            </button>
          )}

          {((isPythonFile && blackFormatterActive) || isSqlFile) && (
            <button
              type="button"
              onClick={() => {
                const formatted = isSqlFile ? formatSqlCode(file.content) : formatPythonCode(file.content);
                if (formatted === file.content) {
                  onStatusToast(isSqlFile ? 'SQL query is already formatted' : 'Already PEP 8 formatted (Black)');
                } else {
                  onChangeContent(formatted, Math.min(cursor, formatted.length));
                  onStatusToast(isSqlFile ? `Formatted SQL (${settings.sqlDialect})` : 'Formatted with Black Formatter (PEP 8)');
                }
              }}
              data-tooltip={isSqlFile ? 'Format SQL clauses & uppercase keywords' : 'Format Python with Black Formatter'}
              data-shortcut="Alt+Shift+F"
              className="flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-opacity hover:opacity-100"
              style={{
                backgroundColor: palette.surface,
                border: `1px solid ${hexWithAlpha(palette.border, 0.85)}`,
                color: palette.text,
              }}
            >
              <span>Format</span>
            </button>
          )}

          {(isPythonFile || isRunnableJs || isSqlFile) && onRunCodeFile && (
            <button
              type="button"
              onClick={onRunCodeFile}
              data-tooltip={
                isSqlFile
                  ? `Execute SQL script against ${settings.sqlDialect} sandbox`
                  : isPythonFile
                  ? 'Run Python script in integrated terminal'
                  : 'Run JavaScript file in integrated terminal'
              }
              data-shortcut="Ctrl+Enter"
              className="flex cursor-pointer items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, 0.16),
                border: `1px solid ${hexWithAlpha(palette.accent, 0.45)}`,
                color: palette.accent,
              }}
            >
              <Play className="h-3 w-3" />
              {isSqlFile ? 'Run SQL' : isPythonFile ? 'Run Python' : 'Run JS'}
            </button>
          )}
        </div>
      </div>

      {/* Inline Markdown Caret Overlay (Code mode renders its clipped CaretCanvas inside the code viewport) */}
      {useInlineMarkdown && (
        <CaretCanvas
          x={caretCoords.x}
          y={caretCoords.y}
          lineHeight={lineHeight}
          charWidth={charWidth}
          visible={showCustomCaret}
          caretKind={settings.caretKind}
          animations={settings.caretAnimations}
          blink={settings.caretBlink}
          smoothGlide={smoothGlide}
          isBlockMode={isBlockCursor}
          palette={palette}
          burstTick={burstTick}
        />
      )}

      {/* Vim `/` Search Bar */}
      {searchOpen && (
        <div
          className="absolute top-12 right-6 z-30 flex items-center gap-2 rounded-md px-3 py-1.5 shadow-lg"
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

      {/* EDITOR BODY */}
      {useInlineMarkdown ? (
        /* ── LIVE INLINE MARKDOWN MODE (.md) ── */
        <div
          className="mf-ligatures flex-1 overflow-y-auto px-4 py-6 sm:px-8"
          onScroll={(e) => {
            const el = e.currentTarget;
            const max = Math.max(1, el.scrollHeight - el.clientHeight);
            onCursorChange(cursor, Math.round((el.scrollTop / max) * 100));
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              onCursorChange(file.content.length, 100);
              inlineInputRef.current?.focus();
            }
          }}
        >
          <div className="mx-auto max-w-3xl pb-36">
            {lines.map((line, idx) => {
              const isActive = idx === activeLineIdx;
              const f = fenceInfo[idx] ?? { inFence: false, isFenceStart: false, isFenceEnd: false, lang: '' };
              const trimmed = line.trim();
              const lineOffset = lineStartOffsets[idx] ?? 0;

              const headingMatch = !f.inFence ? trimmed.match(/^(#{1,6})\s+(.*)$/) : null;
              const taskMatch = !f.inFence ? line.match(/^(\s*[-*+]\s+)\[([ xX])\]\s+(.*)$/) : null;
              const bulletMatch = !f.inFence && !taskMatch ? line.match(/^(\s*[-*+]\s+)(.*)$/) : null;
              const quoteMatch = !f.inFence ? line.match(/^>\s?(.*)$/) : null;
              const isHr = !f.inFence && /^(-{3,}|\*{3,}|_{3,})$/.test(trimmed);

              const handleLineClick = () => {
                const nextPos = lineOffset + line.length;
                onCursorChange(nextPos, Math.round((nextPos / Math.max(1, file.content.length)) * 100));
                setTimeout(() => inlineInputRef.current?.focus(), 0);
              };

              const displayLineNum =
                settings.relativeLineNumbers && !isActive ? Math.abs(idx - activeLineIdx) : idx + 1;

              return (
                <div
                  key={idx}
                  className="group relative flex items-start rounded-sm transition-colors"
                  style={{
                    minHeight: `${lineHeight}px`,
                    backgroundColor:
                      isActive && settings.highlightActiveLine
                        ? hexWithAlpha(palette.surface, 0.75)
                        : f.inFence
                        ? hexWithAlpha(palette.surface, 0.52)
                        : 'transparent',
                  }}
                >
                  {settings.showLineNumbers && (
                    <span
                      onClick={handleLineClick}
                      className="shrink-0 cursor-pointer pr-3 text-right tabular-nums select-none"
                      style={{
                        width: `${Math.max(44, gutterWidth - 10)}px`,
                        fontSize: `${Math.max(10, effectiveFontSize - 2)}px`,
                        lineHeight: `${lineHeight}px`,
                        color: isActive ? palette.accent : hexWithAlpha(palette.muted, 0.5),
                      }}
                    >
                      {displayLineNum}
                    </span>
                  )}

                  {isActive ? (
                    <textarea
                      ref={inlineInputRef}
                      rows={1}
                      value={line}
                      spellCheck={false}
                      onFocus={() => setFocused(true)}
                      onBlur={() => setFocused(false)}
                      onKeyDown={handleKeyDownShared}
                      onChange={(e) => {
                        if (settings.editorInputMode === 'vim' && vim.subMode !== 'insert') return;
                        const nextLines = [...lines];
                        nextLines[idx] = e.target.value;
                        const nextBody = nextLines.join('\n');
                        const nextCursor = lineOffset + (e.target.selectionStart ?? e.target.value.length);
                        onChangeContent(nextBody, nextCursor);
                        updateAutocompleteTrigger(nextBody, nextCursor);
                      }}
                      onSelect={(e) => {
                        const globalPos = lineOffset + (e.currentTarget.selectionStart ?? 0);
                        onCursorChange(globalPos, Math.round((globalPos / Math.max(1, file.content.length)) * 100));
                      }}
                      className="mf-ligatures w-full resize-none overflow-hidden bg-transparent pr-2 outline-none"
                      style={{
                        fontSize: `${effectiveFontSize}px`,
                        lineHeight: `${lineHeight}px`,
                        height: `${lineHeight}px`,
                        color: palette.text,
                        caretColor: showCustomCaret ? 'transparent' : palette.accent,
                      }}
                    />
                  ) : (
                    <div
                      onClick={handleLineClick}
                      className="mf-ligatures min-w-0 flex-1 cursor-text break-words pr-2"
                      style={{
                        fontSize: headingMatch
                          ? `${Math.round(
                              effectiveFontSize *
                                (headingMatch[1].length === 1 ? 1.45 : headingMatch[1].length === 2 ? 1.22 : 1.08)
                            )}px`
                          : `${effectiveFontSize}px`,
                        lineHeight: headingMatch ? `${Math.round(lineHeight * 1.2)}px` : `${lineHeight}px`,
                        color: palette.text,
                      }}
                    >
                      {f.isFenceStart ? (
                        <div
                          className="flex items-center justify-between px-2 text-[11px]"
                          style={{ color: palette.muted, borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.5)}` }}
                        >
                          <span>{f.lang}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              copyFenceBlock(idx);
                            }}
                            className="flex cursor-pointer items-center gap-1 text-[11px] hover:opacity-100"
                            style={{ color: copiedFence === idx ? palette.accent : palette.muted }}
                          >
                            {copiedFence === idx ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                            {copiedFence === idx ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      ) : f.isFenceEnd ? (
                        <div className="h-2" />
                      ) : f.inFence ? (
                        <code className="px-2" style={{ color: trimmed.startsWith('#') || trimmed.startsWith('//') ? palette.muted : palette.text }}>
                          {line || ' '}
                        </code>
                      ) : headingMatch ? (
                        <div className="font-semibold" style={{ color: palette.text }}>
                          {renderInlineTokens(headingMatch[2], {
                            palette,
                            files,
                            onOpenWikilink,
                            onHoverWikilink: (target, rect, inC) =>
                              target && rect ? showPopoverAt(target, rect.left, rect.bottom, Boolean(inC)) : scheduleHidePopover(),
                          })}
                        </div>
                      ) : taskMatch ? (
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleCheckboxAtLine(idx);
                            }}
                            className="flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded border"
                            style={{
                              borderColor: taskMatch[2].toLowerCase() === 'x' ? palette.accent : hexWithAlpha(palette.muted, 0.7),
                              backgroundColor: taskMatch[2].toLowerCase() === 'x' ? palette.accent : 'transparent',
                              color: palette.bg,
                            }}
                          >
                            {taskMatch[2].toLowerCase() === 'x' ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                          </button>
                          <span className={taskMatch[2].toLowerCase() === 'x' ? 'line-through opacity-60' : ''}>
                            {renderInlineTokens(taskMatch[3], {
                              palette,
                              files,
                              onOpenWikilink,
                              onHoverWikilink: (target, rect, inC) =>
                                target && rect ? showPopoverAt(target, rect.left, rect.bottom, Boolean(inC)) : scheduleHidePopover(),
                            })}
                          </span>
                        </div>
                      ) : bulletMatch ? (
                        <div className="flex items-start gap-2">
                          <span style={{ color: palette.accent }}>•</span>
                          <span>
                            {renderInlineTokens(bulletMatch[2], {
                              palette,
                              files,
                              onOpenWikilink,
                              onHoverWikilink: (target, rect, inC) =>
                                target && rect ? showPopoverAt(target, rect.left, rect.bottom, Boolean(inC)) : scheduleHidePopover(),
                            })}
                          </span>
                        </div>
                      ) : quoteMatch ? (
                        <div
                          className="rounded px-3 py-0.5"
                          style={{
                            backgroundColor: hexWithAlpha(palette.surface, 0.6),
                            border: `1px solid ${hexWithAlpha(palette.border, 0.65)}`,
                          }}
                        >
                          {renderInlineTokens(quoteMatch[1], {
                            palette,
                            files,
                            onOpenWikilink,
                            onHoverWikilink: (target, rect, inC) =>
                              target && rect ? showPopoverAt(target, rect.left, rect.bottom, Boolean(inC)) : scheduleHidePopover(),
                          })}
                        </div>
                      ) : isHr ? (
                        <div className="my-3 h-px w-full" style={{ backgroundColor: hexWithAlpha(palette.border, 0.9) }} />
                      ) : trimmed ? (
                        renderInlineTokens(line, {
                          palette,
                          files,
                          onOpenWikilink,
                          onHoverWikilink: (target, rect, inC) =>
                            target && rect ? showPopoverAt(target, rect.left, rect.bottom, Boolean(inC)) : scheduleHidePopover(),
                        })
                      ) : (
                        <span>&nbsp;</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* ── MULTI-LANGUAGE PYTHON-GRADE SYNTAX HIGHLIGHTED CODE EDITOR ── */
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {/* Zoom-Synchronized Line Numbers, Diagnostics, Git Diff & Comment-Wikilink Gutter */}
          {settings.showLineNumbers && (
            <div
              ref={gutterRef}
              className="shrink-0 overflow-hidden select-none"
              style={{
                width: `${gutterWidth}px`,
                paddingTop: `${CODE_PAD_TOP}px`,
                paddingBottom: '120px',
                backgroundColor: hexWithAlpha(palette.surface, 0.32),
                borderRight: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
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
                    className="relative flex cursor-pointer items-center justify-end gap-1 pr-2.5 tabular-nums transition-colors"
                    style={{
                      height: `${lineHeight}px`,
                      backgroundColor:
                        isActive && settings.highlightActiveLine
                          ? hexWithAlpha(palette.surface, 0.72)
                          : 'transparent',
                      color:
                        diag?.severity === 'error'
                          ? '#FB7185'
                          : diag?.severity === 'warning'
                          ? '#F59E0B'
                          : isActive
                          ? palette.accent
                          : hexWithAlpha(palette.muted, 0.58),
                    }}
                  >
                    {/* Git Diff Gutter Marker */}
                    {diffKind && (
                      <span
                        aria-hidden="true"
                        className="absolute top-0.5 bottom-0.5 left-0 w-[2.5px] rounded-r"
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
                        className="cursor-pointer opacity-80 transition-opacity hover:opacity-100"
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

          {/* Stacked Memoized Syntax Layer + Clipped CaretCanvas + Transparent Interactive Textarea */}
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
                let visualSelStart = -1;
                let visualSelEnd = -1;
                let visualSelFullLine = false;
                if (visualSelection && lineIdx >= visualSelection.startLine && lineIdx <= visualSelection.endLine) {
                  if (visualSelection.linewise) {
                    visualSelFullLine = true;
                  } else {
                    visualSelStart = lineIdx === visualSelection.startLine ? visualSelection.startCol : 0;
                    visualSelEnd =
                      lineIdx === visualSelection.endLine
                        ? Math.max(visualSelStart + 1, visualSelection.endCol)
                        : Math.max(1, rawLine.length + 1);
                  }
                }
                return (
                  <MemoizedCodeLine
                    key={lineIdx}
                    tokens={lineTokens}
                    rawLine={rawLine}
                    lineIdx={lineIdx}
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
                    visualSelStart={visualSelStart}
                    visualSelEnd={visualSelEnd}
                    visualSelFullLine={visualSelFullLine}
                    palette={palette}
                    resolvedWikiSet={resolvedWikiSet}
                  />
                );
              })}
            </pre>

            {/* Clipped, Sub-Pixel Aligned Code Caret Canvas */}
            <CaretCanvas
              x={caretCoords.x}
              y={caretCoords.y}
              lineHeight={lineHeight}
              charWidth={charWidth}
              visible={showCustomCaret}
              caretKind={settings.caretKind}
              animations={settings.caretAnimations}
              blink={settings.caretBlink}
              smoothGlide={smoothGlide}
              isBlockMode={isBlockCursor}
              palette={palette}
              burstTick={burstTick}
            />

            {/* Transparent Interactive Textarea */}
            <textarea
              ref={textareaRef}
              value={file.content}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onScroll={syncCodeScroll}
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
                onChangeContent(nextBody, nextCursor);
                updateAutocompleteTrigger(nextBody, nextCursor);
              }}
              onSelect={(e) => {
                const pos = e.currentTarget.selectionStart ?? 0;
                const max = Math.max(1, e.currentTarget.scrollHeight - e.currentTarget.clientHeight);
                onCursorChange(pos, Math.round((e.currentTarget.scrollTop / max) * 100));
              }}
              className="mf-ligatures absolute inset-0 h-full w-full resize-none overflow-auto border-0 bg-transparent outline-none"
              style={{
                boxSizing: 'border-box',
                paddingTop: `${CODE_PAD_TOP}px`,
                paddingLeft: `${CODE_PAD_LEFT}px`,
                paddingRight: '48px',
                paddingBottom: '120px',
                fontSize: `${effectiveFontSize}px`,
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

          {/* Fast Code Minimap (activated via Marketplace "code-minimap" plugin) */}
          {showMinimap && (
            <div
              className="hidden w-20 shrink-0 cursor-pointer overflow-hidden py-3 px-1.5 select-none lg:block"
              style={{
                backgroundColor: hexWithAlpha(palette.sidebarBg, 0.72),
                borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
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
                              : hexWithAlpha(palette.muted, 0.36),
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
      )}

      {/* Comment Wikilinks Quick Strip at Bottom of Code File */}
      {!useInlineMarkdown && allWikilinks.length > 0 && (
        <div
          className="flex shrink-0 items-center gap-3 overflow-x-auto px-4 py-1.5 text-[11px]"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.72),
            borderTop: `1px solid ${hexWithAlpha(palette.border, 0.65)}`,
          }}
        >
          <span className="shrink-0 font-medium" style={{ color: palette.muted }}>
            Comment links:
          </span>
          {allWikilinks.map((w, idx) => {
            const exists = resolvedWikiSet.has(w.target.toLowerCase());
            return (
              <button
                key={`${w.target}_${idx}`}
                type="button"
                onMouseEnter={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  showPopoverAt(w.target, rect.left, rect.top - 10, w.inComment, false);
                }}
                onMouseLeave={scheduleHidePopover}
                onClick={() => onOpenWikilink(w.target)}
                className="flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap underline-offset-2 hover:underline"
                style={{ color: exists ? palette.accent : palette.muted }}
              >
                <span>[[{w.alias || w.target}]]</span>
                <span className="text-[10px] opacity-60 tabular-nums">L{w.lineIndex + 1}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* ZOOM-INVARIANT AUTOCOMPLETE POPUP (Python LSP, Multi-Language & Comment Wikilinks) */}
      {autocomplete && autocompleteItems.length > 0 && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="absolute z-40 w-[340px] overflow-hidden rounded-lg shadow-2xl"
          style={{
            left: `${autocompleteCoords.left}px`,
            top: `${autocompleteCoords.top}px`,
            backgroundColor: palette.sidebarBg,
            border: `1px solid ${palette.accent}`,
            transition: smoothGlide ? 'left 90ms ease-out, top 90ms ease-out' : undefined,
          }}
        >
          <div
            className="flex items-center justify-between px-3 py-1.5 text-[10.5px]"
            style={{
              backgroundColor: palette.surface,
              color: palette.muted,
              borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
            }}
          >
            <span className="flex items-center gap-1.5 font-semibold" style={{ color: palette.text }}>
              <Sparkles className="h-3 w-3" style={{ color: palette.accent }} />
              {autocomplete.mode === 'wikilink'
                ? file.language === 'markdown'
                  ? 'Wikilink'
                  : 'Comment Wikilink'
                : `${langBadge.short} IntelliSense`}
            </span>
            <span className="tabular-nums">
              {autocomplete.selectedIdx + 1}/{autocompleteItems.length} · Tab / Enter
            </span>
          </div>

          <div
            ref={autocompleteListRef}
            onScroll={(e) => {
              savedAutocompleteScrollTop.current = e.currentTarget.scrollTop;
            }}
            className="max-h-52 overflow-y-auto py-1"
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
                  className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-left text-xs"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.accent, 0.2) : 'transparent',
                    color: active ? palette.accent : palette.text,
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[9.5px] font-bold"
                      style={{
                        backgroundColor: hexWithAlpha(badge.color, 0.16),
                        color: badge.color,
                      }}
                    >
                      {badge.letter}
                    </span>
                    <span className="truncate font-medium">{item.label}</span>
                  </div>
                  <span className="max-w-[140px] shrink-0 truncate text-[10px]" style={{ color: palette.muted }}>
                    {item.detail}
                  </span>
                </button>
              );
            })}
          </div>

          {selectedCompletion?.documentation && (
            <div
              className="px-3 py-1.5 text-[10.5px] leading-snug"
              style={{
                backgroundColor: hexWithAlpha(palette.surface, 0.72),
                borderTop: `1px solid ${hexWithAlpha(palette.border, 0.65)}`,
                color: palette.muted,
              }}
            >
              {selectedCompletion.documentation}
            </div>
          )}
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
          className="pointer-events-none absolute right-5 bottom-11 z-30 flex items-center gap-2 rounded-md px-3 py-1.5 text-xs shadow-lg"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.94),
            border: `1px solid ${hexWithAlpha(palette.border, 0.9)}`,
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
