import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Search, X } from 'lucide-react';
import { AppSettings, Note, ThemePalette, VimSubMode } from '../types';
import { hexWithAlpha } from '../data/themes';
import { fuzzyScore, resolveWikilink } from '../utils/wikilinks';
import { renderInlineTokens } from '../utils/markdown';
import { findNextSearchMatch, handleVimKey, VimState } from '../utils/vimEngine';
import { soundEngine } from '../utils/soundEngine';
import { CaretCanvas } from './CaretCanvas';

interface EditorPaneProps {
  note: Note;
  notes: Note[];
  settings: AppSettings;
  palette: ThemePalette;
  cursor: number;
  vim: VimState;
  onChangeBody: (nextBody: string, nextCursor?: number) => void;
  onCursorChange: (nextCursor: number, scrollPct: number) => void;
  onVimChange: (nextVim: VimState) => void;
  onOpenWikilink: (target: string) => void;
  onOpenCommandDock: () => void;
  onStatusToast: (msg: string) => void;
  onRecordKeystroke: () => void;
  editorFocusSignal: number;
}

interface WikiPopupState {
  startOffset: number;
  query: string;
  selectedIdx: number;
}

export const EditorPane: React.FC<EditorPaneProps> = ({
  note,
  notes,
  settings,
  palette,
  cursor,
  vim,
  onChangeBody,
  onCursorChange,
  onVimChange,
  onOpenWikilink,
  onOpenCommandDock,
  onStatusToast,
  onRecordKeystroke,
  editorFocusSignal,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const inlineInputRef = useRef<HTMLTextAreaElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [burstTick, setBurstTick] = useState(0);
  const [focused, setFocused] = useState(true);
  const [wikiPopup, setWikiPopup] = useState<WikiPopupState | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [hoverWiki, setHoverWiki] = useState<{ target: string; x: number; y: number } | null>(null);
  const [copiedFence, setCopiedFence] = useState<number | null>(null);
  const [caretCoords, setCaretCoords] = useState({ x: 64, y: 24 });

  const lines = useMemo(() => note.body.split('\n'), [note.body]);
  const lineHeight = Math.round(settings.fontSize * 1.65);
  const charWidth = settings.fontSize * 0.602;

  const { activeLineIdx, activeCol } = useMemo(() => {
    const clamped = Math.max(0, Math.min(cursor, note.body.length));
    const before = note.body.slice(0, clamped);
    const parts = before.split('\n');
    return {
      activeLineIdx: parts.length - 1,
      activeCol: parts[parts.length - 1].length,
    };
  }, [note.body, cursor]);

  const lineStartOffsets = useMemo(() => {
    const offsets: number[] = [];
    let acc = 0;
    for (const l of lines) {
      offsets.push(acc);
      acc += l.length + 1;
    }
    return offsets;
  }, [lines]);

  // Compute wikilink autocomplete candidates
  const wikiCandidates = useMemo(() => {
    if (!wikiPopup) return [];
    const q = wikiPopup.query.trim();
    const scored = notes
      .map((n) => ({ note: n, score: fuzzyScore(q, n.topic) }))
      .filter((x): x is { note: Note; score: number } => x.score !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 7)
      .map((x) => x.note);
    return scored;
  }, [wikiPopup, notes]);

  // Focus editor when signaled
  useEffect(() => {
    const target = settings.inlineMode ? inlineInputRef.current : textareaRef.current;
    if (target) {
      target.focus();
      setFocused(true);
    }
  }, [editorFocusSignal, settings.inlineMode, note.id]);

  // Sync raw textarea selection with cursor
  useEffect(() => {
    if (!settings.inlineMode && textareaRef.current) {
      const el = textareaRef.current;
      if (document.activeElement === el && el.selectionStart !== cursor && vim.subMode !== 'visual' && vim.subMode !== 'visual_line') {
        el.setSelectionRange(cursor, cursor);
      }
    }
  }, [cursor, settings.inlineMode, vim.subMode]);

  // Sync inline line textarea selection
  useEffect(() => {
    if (settings.inlineMode && inlineInputRef.current) {
      const el = inlineInputRef.current;
      const lineStart = lineStartOffsets[activeLineIdx] ?? 0;
      const localCol = Math.max(0, Math.min(cursor - lineStart, (lines[activeLineIdx] ?? '').length));
      if (document.activeElement === el && el.selectionStart !== localCol) {
        el.setSelectionRange(localCol, localCol);
      }
      // Measure caret position relative to container
      if (containerRef.current) {
        const containerRect = containerRef.current.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        setCaretCoords({
          x: elRect.left - containerRect.left + localCol * charWidth,
          y: elRect.top - containerRect.top + 2,
        });
      }
    }
  }, [cursor, activeLineIdx, settings.inlineMode, lineStartOffsets, lines, charWidth]);

  // Measure caret in raw textarea mode
  useEffect(() => {
    if (!settings.inlineMode && textareaRef.current && containerRef.current) {
      const gutterWidth = settings.showLineNumbers ? 56 : 16;
      const scrollTop = textareaRef.current.scrollTop;
      const scrollLeft = textareaRef.current.scrollLeft;
      setCaretCoords({
        x: gutterWidth + 16 + activeCol * charWidth - scrollLeft,
        y: 24 + activeLineIdx * lineHeight - scrollTop,
      });
    }
  }, [activeLineIdx, activeCol, settings.inlineMode, settings.showLineNumbers, charWidth, lineHeight]);

  // Detect `[[` wikilink autocomplete trigger
  const updateWikiTrigger = (body: string, pos: number) => {
    const before = body.slice(0, pos);
    const lastOpen = before.lastIndexOf('[[');
    const lastClose = before.lastIndexOf(']]');
    const lastNl = before.lastIndexOf('\n');
    if (lastOpen > lastClose && lastOpen > lastNl) {
      const query = before.slice(lastOpen + 2);
      if (query.length <= 60) {
        setWikiPopup({ startOffset: lastOpen, query, selectedIdx: 0 });
        return;
      }
    }
    setWikiPopup(null);
  };

  const insertWikiSuggestion = (topic: string) => {
    if (!wikiPopup) return;
    const before = note.body.slice(0, wikiPopup.startOffset);
    const after = note.body.slice(cursor);
    const inserted = `[[${topic}]]`;
    const nextBody = before + inserted + after;
    const nextCursor = before.length + inserted.length;
    setWikiPopup(null);
    onChangeBody(nextBody, nextCursor);
  };

  const toggleCheckboxAtLine = (lineIndex: number) => {
    const nextLines = [...lines];
    const line = nextLines[lineIndex];
    if (line === undefined) return;
    if (/^(\s*[-*+]\s+)\[ \]/.test(line)) {
      nextLines[lineIndex] = line.replace(/^(\s*[-*+]\s+)\[ \]/, '$1[x]');
    } else if (/^(\s*[-*+]\s+)\[[xX]\]/.test(line)) {
      nextLines[lineIndex] = line.replace(/^(\s*[-*+]\s+)\[[xX]\]/, '$1[ ]');
    } else {
      return;
    }
    onChangeBody(nextLines.join('\n'), cursor);
  };

  const handleKeyDownShared = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Wikilink popup navigation
    if (wikiPopup && (wikiCandidates.length > 0 || wikiPopup.query.trim().length > 0)) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setWikiPopup((p) => (p ? { ...p, selectedIdx: (p.selectedIdx + 1) % Math.max(1, wikiCandidates.length) } : null));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setWikiPopup((p) =>
          p
            ? {
                ...p,
                selectedIdx: (p.selectedIdx - 1 + Math.max(1, wikiCandidates.length)) % Math.max(1, wikiCandidates.length),
              }
            : null
        );
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        const chosen = wikiCandidates[wikiPopup.selectedIdx]?.topic || wikiPopup.query.trim();
        if (chosen) insertWikiSuggestion(chosen);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setWikiPopup(null);
        return;
      }
    }

    // Play mechanical switch sound & animate caret
    if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) {
      soundEngine.play(settings.soundProfile);
      setBurstTick((t) => t + 1);
      onRecordKeystroke();
    } else if (e.key === 'Backspace' || e.key === 'Enter' || e.key === 'Tab') {
      soundEngine.play(settings.soundProfile);
      setBurstTick((t) => t + 1);
    }

    // Ctrl+Shift+X toggles checkbox on current line
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'x') {
      e.preventDefault();
      const line = lines[activeLineIdx] ?? '';
      if (/^\s*[-*+]\s+\[[ xX]\]/.test(line)) {
        toggleCheckboxAtLine(activeLineIdx);
      } else {
        const nextLines = [...lines];
        nextLines[activeLineIdx] = `- [ ] ${line}`;
        onChangeBody(nextLines.join('\n'), cursor + 6);
      }
      return;
    }

    // Ctrl+[ / Ctrl+] indent / dedent current line
    if ((e.ctrlKey || e.metaKey) && (e.key === ']' || e.key === '[')) {
      e.preventDefault();
      const nextLines = [...lines];
      const line = nextLines[activeLineIdx] ?? '';
      if (e.key === ']') {
        nextLines[activeLineIdx] = '  ' + line;
        onChangeBody(nextLines.join('\n'), cursor + 2);
      } else if (line.startsWith('  ')) {
        nextLines[activeLineIdx] = line.slice(2);
        onChangeBody(nextLines.join('\n'), Math.max(lineStartOffsets[activeLineIdx] ?? 0, cursor - 2));
      }
      return;
    }

    // Modal Vim interception when in Vim mode
    if (settings.editorInputMode === 'vim') {
      if (vim.subMode !== 'insert' || e.key === 'Escape') {
        const res = handleVimKey(e.key, e.ctrlKey || e.metaKey, note.body, cursor, vim);
        if (res.handled) {
          e.preventDefault();
          onVimChange(res.vim);
          if (res.text !== note.body) {
            onChangeBody(res.text, res.cursor);
          } else {
            const pct = note.body.length > 0 ? Math.round((res.cursor / note.body.length) * 100) : 0;
            onCursorChange(res.cursor, pct);
          }
          if (res.openCommandDock) onOpenCommandDock();
          if (res.openSearchPrompt) {
            setSearchOpen(true);
            setSearchInput(vim.searchQuery);
          }
          if (res.statusMessage) onStatusToast(res.statusMessage);
          setBurstTick((t) => t + 1);
          return;
        }
      }
    }

    // Inline mode Enter / Up / Down / Backspace across lines
    if (settings.inlineMode) {
      const lineStart = lineStartOffsets[activeLineIdx] ?? 0;
      const localCol = cursor - lineStart;
      if (e.key === 'ArrowUp' && activeLineIdx > 0) {
        e.preventDefault();
        const prevLine = lines[activeLineIdx - 1];
        const nextCursor = (lineStartOffsets[activeLineIdx - 1] ?? 0) + Math.min(localCol, prevLine.length);
        onCursorChange(nextCursor, Math.round((nextCursor / Math.max(1, note.body.length)) * 100));
        return;
      }
      if (e.key === 'ArrowDown' && activeLineIdx < lines.length - 1) {
        e.preventDefault();
        const nextLine = lines[activeLineIdx + 1];
        const nextCursor = (lineStartOffsets[activeLineIdx + 1] ?? 0) + Math.min(localCol, nextLine.length);
        onCursorChange(nextCursor, Math.round((nextCursor / Math.max(1, note.body.length)) * 100));
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const before = note.body.slice(0, cursor);
        const after = note.body.slice(cursor);
        const currLine = lines[activeLineIdx] ?? '';
        const listContinuation = currLine.match(/^(\s*[-*+]\s+\[[ xX]\]\s+|\s*[-*+]\s+)/);
        const prefix =
          listContinuation && currLine.trim().length > listContinuation[1].trim().length
            ? listContinuation[1].replace(/\[[xX]\]/, '[ ]')
            : '';
        const nextBody = `${before}\n${prefix}${after}`;
        onChangeBody(nextBody, before.length + 1 + prefix.length);
        return;
      }
      if (e.key === 'Backspace' && localCol === 0 && activeLineIdx > 0) {
        e.preventDefault();
        const nextBody = note.body.slice(0, cursor - 1) + note.body.slice(cursor);
        onChangeBody(nextBody, cursor - 1);
        return;
      }
    }
  };

  // Precompute fenced code block ranges for inline renderer
  const fenceInfo = useMemo(() => {
    const info: Array<{ inFence: boolean; isFenceStart: boolean; isFenceEnd: boolean; lang: string; blockId: number }> = [];
    let inFence = false;
    let lang = '';
    let blockId = 0;
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (trimmed.startsWith('```')) {
        if (!inFence) {
          inFence = true;
          lang = trimmed.slice(3).trim() || 'CODE';
          blockId = i;
          info.push({ inFence: true, isFenceStart: true, isFenceEnd: false, lang, blockId });
        } else {
          info.push({ inFence: true, isFenceStart: false, isFenceEnd: true, lang, blockId });
          inFence = false;
          lang = '';
        }
      } else {
        info.push({ inFence, isFenceStart: false, isFenceEnd: false, lang, blockId });
      }
    }
    return info;
  }, [lines]);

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

  const handleHoverWiki = (target: string | null, rect?: DOMRect) => {
    if (!target || !rect) {
      setHoverWiki(null);
      return;
    }
    setHoverWiki({
      target,
      x: Math.min(rect.left, window.innerWidth - 340),
      y: rect.bottom + 8 > window.innerHeight - 180 ? rect.top - 150 : rect.bottom + 8,
    });
  };

  const hoverNote = hoverWiki ? resolveWikilink(hoverWiki.target, notes) : null;
  const isBlockCursor = settings.editorInputMode === 'vim' && vim.subMode !== 'insert';
  const showCustomCaret = focused && (settings.caretAnimations || isBlockCursor || settings.caretKind !== 'beam');

  const runSearch = (query: string) => {
    onVimChange({ ...vim, searchQuery: query });
    const idx = findNextSearchMatch(note.body, query, cursor, false);
    if (idx !== null) {
      onCursorChange(idx, Math.round((idx / Math.max(1, note.body.length)) * 100));
      onStatusToast(`Found "${query}"`);
    } else if (query) {
      onStatusToast(`Pattern not found: ${query}`);
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative flex h-full flex-1 flex-col overflow-hidden select-text"
      style={{
        backgroundColor: palette.bg,
        fontFamily: `"${settings.fontFamily}", monospace`,
      }}
    >
      {/* Animated Caret Overlay */}
      <CaretCanvas
        x={caretCoords.x}
        y={caretCoords.y}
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

      {/* Search bar (Vim `/`) */}
      {searchOpen && (
        <div
          className="absolute top-3 right-6 z-30 flex items-center gap-2 rounded-md px-3 py-1.5 shadow-lg"
          style={{
            backgroundColor: palette.surface,
            border: `1px solid ${palette.accent}`,
          }}
        >
          <Search className="h-3.5 w-3.5" style={{ color: palette.accent }} />
          <input
            autoFocus
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                runSearch(searchInput);
                setSearchOpen(false);
              } else if (e.key === 'Escape') {
                setSearchOpen(false);
              }
            }}
            placeholder="Search in note..."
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

      {/* Editor Body */}
      {settings.inlineMode ? (
        <div
          className="mf-ligatures flex-1 overflow-y-auto px-4 py-6 sm:px-8"
          onScroll={(e) => {
            const el = e.currentTarget;
            const max = Math.max(1, el.scrollHeight - el.clientHeight);
            const pct = Math.round((el.scrollTop / max) * 100);
            onCursorChange(cursor, pct);
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              const lastOffset = note.body.length;
              onCursorChange(lastOffset, 100);
              inlineInputRef.current?.focus();
            }
          }}
        >
          <div className="mx-auto max-w-3xl pb-36">
            {lines.map((line, idx) => {
              const isActive = idx === activeLineIdx;
              const f = fenceInfo[idx];
              const trimmed = line.trim();
              const lineOffset = lineStartOffsets[idx] ?? 0;

              const headingMatch = !f.inFence ? trimmed.match(/^(#{1,6})\s+(.*)$/) : null;
              const taskMatch = !f.inFence ? line.match(/^(\s*[-*+]\s+)\[([ xX])\]\s+(.*)$/) : null;
              const bulletMatch = !f.inFence && !taskMatch ? line.match(/^(\s*[-*+]\s+)(.*)$/) : null;
              const quoteMatch = !f.inFence ? line.match(/^>\s?(.*)$/) : null;
              const isHr = !f.inFence && /^(-{3,}|\*{3,}|_{3,})$/.test(trimmed);

              const handleLineClick = () => {
                const nextPos = lineOffset + line.length;
                onCursorChange(nextPos, Math.round((nextPos / Math.max(1, note.body.length)) * 100));
                setTimeout(() => inlineInputRef.current?.focus(), 0);
              };

              return (
                <div
                  key={idx}
                  className="group relative flex items-start rounded-sm transition-colors"
                  style={{
                    minHeight: `${lineHeight}px`,
                    backgroundColor: isActive
                      ? hexWithAlpha(palette.surface, 0.72)
                      : f.inFence
                      ? hexWithAlpha(palette.surface, 0.55)
                      : 'transparent',
                    borderLeft:
                      !isActive && quoteMatch
                        ? `3px solid ${palette.accent}`
                        : isActive
                        ? `2px solid ${hexWithAlpha(palette.accent, 0.85)}`
                        : '2px solid transparent',
                    borderTopLeftRadius: f.isFenceStart ? '6px' : undefined,
                    borderTopRightRadius: f.isFenceStart ? '6px' : undefined,
                    borderBottomLeftRadius: f.isFenceEnd ? '6px' : undefined,
                    borderBottomRightRadius: f.isFenceEnd ? '6px' : undefined,
                  }}
                >
                  {/* Line number gutter */}
                  {settings.showLineNumbers && (
                    <span
                      onClick={handleLineClick}
                      className="w-11 shrink-0 cursor-pointer pr-3 text-right select-none"
                      style={{
                        fontSize: `${Math.max(11, settings.fontSize - 2)}px`,
                        lineHeight: `${lineHeight}px`,
                        color: isActive ? palette.accent : hexWithAlpha(palette.muted, 0.5),
                      }}
                    >
                      {idx + 1}
                    </span>
                  )}

                  {/* Active line raw textarea */}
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
                        onChangeBody(nextBody, nextCursor);
                        updateWikiTrigger(nextBody, nextCursor);
                      }}
                      onSelect={(e) => {
                        const localPos = e.currentTarget.selectionStart ?? 0;
                        const globalPos = lineOffset + localPos;
                        onCursorChange(globalPos, Math.round((globalPos / Math.max(1, note.body.length)) * 100));
                        updateWikiTrigger(note.body, globalPos);
                      }}
                      className="mf-ligatures w-full resize-none overflow-hidden bg-transparent pr-2 outline-none"
                      style={{
                        fontSize: `${settings.fontSize}px`,
                        lineHeight: `${lineHeight}px`,
                        height: `${lineHeight}px`,
                        color: palette.text,
                        caretColor: showCustomCaret ? 'transparent' : palette.accent,
                      }}
                    />
                  ) : (
                    /* Inactive line live inline markdown rendering */
                    <div
                      onClick={handleLineClick}
                      className="mf-ligatures min-w-0 flex-1 cursor-text break-words pr-2"
                      style={{
                        fontSize: headingMatch
                          ? `${Math.round(
                              settings.fontSize *
                                (headingMatch[1].length === 1 ? 1.48 : headingMatch[1].length === 2 ? 1.24 : 1.1)
                            )}px`
                          : `${settings.fontSize}px`,
                        lineHeight: headingMatch ? `${Math.round(lineHeight * 1.2)}px` : `${lineHeight}px`,
                        color: palette.text,
                      }}
                    >
                      {f.isFenceStart ? (
                        <div
                          className="flex items-center justify-between px-2 text-[11px] uppercase tracking-wider"
                          style={{
                            color: palette.muted,
                            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
                          }}
                        >
                          <span>{f.lang}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              copyFenceBlock(idx);
                            }}
                            className="flex cursor-pointer items-center gap-1 text-[11px] normal-case hover:opacity-100"
                            style={{ color: copiedFence === idx ? palette.accent : palette.muted }}
                          >
                            {copiedFence === idx ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                            {copiedFence === idx ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      ) : f.isFenceEnd ? (
                        <div className="h-2" />
                      ) : f.inFence ? (
                        <code className="px-2" style={{ color: trimmed.startsWith('#') ? palette.muted : palette.text }}>
                          {line || ' '}
                        </code>
                      ) : headingMatch ? (
                        <div className="font-semibold" style={{ color: palette.text }}>
                          {renderInlineTokens(headingMatch[2], {
                            palette,
                            notes,
                            onOpenWikilink,
                            onHoverWikilink: handleHoverWiki,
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
                              borderColor:
                                taskMatch[2].toLowerCase() === 'x'
                                  ? palette.accent
                                  : hexWithAlpha(palette.muted, 0.7),
                              backgroundColor:
                                taskMatch[2].toLowerCase() === 'x' ? palette.accent : 'transparent',
                              color: palette.bg,
                            }}
                          >
                            {taskMatch[2].toLowerCase() === 'x' ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                          </button>
                          <span className={taskMatch[2].toLowerCase() === 'x' ? 'line-through opacity-60' : ''}>
                            {renderInlineTokens(taskMatch[3], {
                              palette,
                              notes,
                              onOpenWikilink,
                              onHoverWikilink: handleHoverWiki,
                            })}
                          </span>
                        </div>
                      ) : bulletMatch ? (
                        <div className="flex items-start gap-2">
                          <span style={{ color: palette.accent }}>•</span>
                          <span>
                            {renderInlineTokens(bulletMatch[2], {
                              palette,
                              notes,
                              onOpenWikilink,
                              onHoverWikilink: handleHoverWiki,
                            })}
                          </span>
                        </div>
                      ) : quoteMatch ? (
                        <div
                          className="rounded-r px-3 py-0.5"
                          style={{ backgroundColor: hexWithAlpha(palette.surface, 0.55) }}
                        >
                          {renderInlineTokens(quoteMatch[1], {
                            palette,
                            notes,
                            onOpenWikilink,
                            onHoverWikilink: handleHoverWiki,
                          })}
                        </div>
                      ) : isHr ? (
                        <div
                          className="my-3 h-px w-full"
                          style={{ backgroundColor: hexWithAlpha(palette.border, 0.9) }}
                        />
                      ) : trimmed ? (
                        renderInlineTokens(line, {
                          palette,
                          notes,
                          onOpenWikilink,
                          onHoverWikilink: handleHoverWiki,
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
        /* Raw Monospace Mode */
        <div className="relative flex flex-1 overflow-hidden">
          {settings.showLineNumbers && (
            <div
              className="w-14 shrink-0 overflow-hidden py-6 pr-3 text-right select-none"
              style={{
                backgroundColor: hexWithAlpha(palette.surface, 0.3),
                borderRight: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                fontSize: `${Math.max(11, settings.fontSize - 2)}px`,
                lineHeight: `${lineHeight}px`,
                color: hexWithAlpha(palette.muted, 0.55),
              }}
            >
              {lines.map((_, i) => (
                <div
                  key={i}
                  style={{
                    color: i === activeLineIdx ? palette.accent : undefined,
                    height: `${lineHeight}px`,
                  }}
                >
                  {i + 1}
                </div>
              ))}
            </div>
          )}
          <textarea
            ref={textareaRef}
            value={note.body}
            spellCheck={false}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={handleKeyDownShared}
            onChange={(e) => {
              if (settings.editorInputMode === 'vim' && vim.subMode !== 'insert') return;
              const nextBody = e.target.value;
              const nextCursor = e.target.selectionStart ?? nextBody.length;
              onChangeBody(nextBody, nextCursor);
              updateWikiTrigger(nextBody, nextCursor);
            }}
            onSelect={(e) => {
              const pos = e.currentTarget.selectionStart ?? 0;
              const max = Math.max(1, e.currentTarget.scrollHeight - e.currentTarget.clientHeight);
              const pct = Math.round((e.currentTarget.scrollTop / max) * 100);
              onCursorChange(pos, pct);
              updateWikiTrigger(note.body, pos);
            }}
            className="mf-ligatures flex-1 resize-none overflow-auto bg-transparent px-5 py-6 outline-none"
            style={{
              fontSize: `${settings.fontSize}px`,
              lineHeight: `${lineHeight}px`,
              color: palette.text,
              caretColor: showCustomCaret ? 'transparent' : palette.accent,
              tabSize: 2,
            }}
          />
        </div>
      )}

      {/* Screen-Adaptive [[Wikilink]] Autocomplete Popup */}
      {wikiPopup && (
        <div
          className="absolute z-40 w-72 overflow-hidden rounded-lg shadow-2xl"
          style={{
            left: `${Math.min(caretCoords.x + 12, 420)}px`,
            top: `${caretCoords.y + lineHeight + 6 > 420 ? Math.max(16, caretCoords.y - 210) : caretCoords.y + lineHeight + 6}px`,
            backgroundColor: palette.surface,
            border: `1px solid ${palette.accent}`,
          }}
        >
          <div
            className="flex items-center justify-between px-3 py-1.5 text-[11px]"
            style={{
              color: palette.muted,
              borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
            }}
          >
            <span>Wikilink Autocomplete</span>
            <span>Tab / Enter</span>
          </div>
          <div className="max-h-52 overflow-y-auto py-1">
            {wikiCandidates.map((n, idx) => (
              <button
                key={n.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertWikiSuggestion(n.topic);
                }}
                className="flex w-full cursor-pointer items-center justify-between px-3 py-1.5 text-left text-xs"
                style={{
                  backgroundColor:
                    idx === wikiPopup.selectedIdx ? hexWithAlpha(palette.accent, 0.2) : 'transparent',
                  color: idx === wikiPopup.selectedIdx ? palette.accent : palette.text,
                }}
              >
                <span className="truncate">{n.topic}</span>
                <span className="ml-2 text-[10px] opacity-60">#{n.id}</span>
              </button>
            ))}
            {wikiCandidates.length === 0 && wikiPopup.query.trim() && (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertWikiSuggestion(wikiPopup.query.trim());
                }}
                className="w-full cursor-pointer px-3 py-2 text-left text-xs"
                style={{ color: palette.accent }}
              >
                Create link to [[{wikiPopup.query.trim()}]]
              </button>
            )}
          </div>
        </div>
      )}

      {/* Hover Wikilink Preview Card */}
      {hoverWiki && (
        <div
          className="pointer-events-none fixed z-50 w-80 rounded-lg p-3 shadow-2xl"
          style={{
            left: `${hoverWiki.x}px`,
            top: `${hoverWiki.y}px`,
            backgroundColor: palette.surface,
            border: `1px solid ${palette.border}`,
          }}
        >
          <div className="mb-1 flex items-center justify-between text-xs font-semibold" style={{ color: palette.accent }}>
            <span className="truncate">{hoverNote ? hoverNote.topic : hoverWiki.target}</span>
            <span className="text-[10px]" style={{ color: palette.muted }}>
              {hoverNote ? 'Linked Note' : 'Uncreated'}
            </span>
          </div>
          <div className="line-clamp-4 whitespace-pre-wrap text-[11px] leading-relaxed" style={{ color: palette.text }}>
            {hoverNote
              ? hoverNote.body.slice(0, 260)
              : 'Click this wikilink to create a new note with this title.'}
          </div>
        </div>
      )}

      {/* Floating ShowCmd HUD */}
      {settings.showCmdHud && settings.editorInputMode === 'vim' && (vim.pending || vim.lastHudKey) && (
        <div
          className="pointer-events-none absolute right-5 bottom-4 z-30 flex items-center gap-2 rounded-md px-3 py-1.5 text-xs shadow-lg"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.94),
            border: `1px solid ${hexWithAlpha(palette.border, 0.9)}`,
            color: palette.text,
          }}
        >
          <span className="text-[10px] uppercase tracking-wider" style={{ color: palette.muted }}>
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
