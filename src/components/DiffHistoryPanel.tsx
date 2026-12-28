import React, { useMemo, useState, useEffect, useRef } from 'react';
import {
  History,
  RotateCcw,
  Plus,
  X,
  Columns2,
  AlignJustify,
  Code2,
  Check,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { CodeLanguage, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import {
  FileSnapshot,
  DiffLine,
  computeLineDiff,
  formatRelativeTime,
} from '../utils/fileHistory';
import { getTokenColor, SyntaxToken, tokenizeDocument } from '../utils/syntaxHighlighter';
import { inferLanguageFromName } from '../utils/workspace';

interface DiffHistoryPanelProps {
  fileName: string;
  language?: CodeLanguage;
  currentContent: string;
  snapshots: FileSnapshot[];
  palette: ThemePalette;
  fontFamily: string;
  onSaveSnapshot: (label?: string) => void;
  onRestoreSnapshot: (content: string, label: string) => void;
  onClose: () => void;
}

const CURRENT_ENTRY_ID = '__current__';

type TimelineEntry =
  | { kind: 'current'; id: typeof CURRENT_ENTRY_ID; label: string; content: string }
  | { kind: 'snapshot'; id: string; snapshot: FileSnapshot };

interface SideBySideRow {
  left: DiffLine | null;
  right: DiffLine | null;
}

function buildSideBySideRows(lines: DiffLine[]): SideBySideRow[] {
  const rows: SideBySideRow[] = [];
  let i = 0;
  while (i < lines.length) {
    const cur = lines[i];
    if (cur.kind === 'equal') {
      rows.push({ left: cur, right: cur });
      i++;
      continue;
    }
    const removedRun: DiffLine[] = [];
    const addedRun: DiffLine[] = [];
    while (i < lines.length && lines[i].kind !== 'equal') {
      if (lines[i].kind === 'removed') removedRun.push(lines[i]);
      else addedRun.push(lines[i]);
      i++;
    }
    const maxLen = Math.max(removedRun.length, addedRun.length);
    for (let k = 0; k < maxLen; k++) {
      rows.push({
        left: removedRun[k] ?? null,
        right: addedRun[k] ?? null,
      });
    }
  }
  return rows;
}

export const DiffHistoryPanel: React.FC<DiffHistoryPanelProps> = ({
  fileName,
  language,
  currentContent,
  snapshots,
  palette,
  fontFamily,
  onSaveSnapshot,
  onRestoreSnapshot,
  onClose,
}) => {
  const effectiveLang = useMemo<CodeLanguage>(
    () => (language && language !== 'text' ? language : inferLanguageFromName(fileName)),
    [language, fileName]
  );
  const timeline = useMemo<TimelineEntry[]>(() => {
    const list: TimelineEntry[] = [
      {
        kind: 'current',
        id: CURRENT_ENTRY_ID,
        label: 'Current (Working Buffer)',
        content: currentContent,
      },
      ...snapshots.map((snapshot) => ({
        kind: 'snapshot' as const,
        id: snapshot.id,
        snapshot,
      })),
    ];
    return list;
  }, [currentContent, snapshots]);

  const [selectedId, setSelectedId] = useState<string>(CURRENT_ENTRY_ID);
  const [viewMode, setViewMode] = useState<'code' | 'unified' | 'split'>('unified');
  const [onlyChanges, setOnlyChanges] = useState(false);
  const [labelInput, setLabelInput] = useState('');
  const [showLabelInput, setShowLabelInput] = useState(false);
  const [justRestoredId, setJustRestoredId] = useState<string | null>(null);
  const itemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const selectedIndex = useMemo(() => {
    const idx = timeline.findIndex((t) => t.id === selectedId);
    return idx >= 0 ? idx : 0;
  }, [timeline, selectedId]);

  const selectedEntry = timeline[selectedIndex] ?? timeline[0];
  const selectedSnapshot = selectedEntry?.kind === 'snapshot' ? selectedEntry.snapshot : null;

  // Keep selectedId valid if snapshots change
  useEffect(() => {
    if (!timeline.some((t) => t.id === selectedId)) {
      setSelectedId(CURRENT_ENTRY_ID);
    }
  }, [timeline, selectedId]);

  // Auto-scroll active timeline row into view
  useEffect(() => {
    const el = itemRefs.current.get(selectedId);
    el?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);

  const handleCheckoutSnapshot = (snap: FileSnapshot) => {
    if (snap.content === currentContent) return;
    // Safety net: preserve the current buffer if it differs from the newest snapshot
    if (snapshots.length === 0 || snapshots[0].content !== currentContent) {
      onSaveSnapshot('Before checkout');
    }
    onRestoreSnapshot(snap.content, snap.label);
    setJustRestoredId(snap.id);
    window.setTimeout(() => setJustRestoredId(null), 1600);
  };

  // Keyboard navigation: ArrowUp/ArrowDown, Alt+K/Alt+J, k/j, Enter to checkout, Escape to close
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typingInInput =
        showLabelInput && (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA');

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (showLabelInput) {
          setShowLabelInput(false);
        } else {
          onClose();
        }
        return;
      }

      if (typingInInput) return;

      const lower = e.key.toLowerCase();
      const moveDown =
        e.key === 'ArrowDown' ||
        (e.altKey && lower === 'j') ||
        (!e.ctrlKey && !e.metaKey && !e.altKey && lower === 'j');
      const moveUp =
        e.key === 'ArrowUp' ||
        (e.altKey && lower === 'k') ||
        (!e.ctrlKey && !e.metaKey && !e.altKey && lower === 'k');

      if (moveDown) {
        e.preventDefault();
        e.stopPropagation();
        const nextIdx = Math.min(timeline.length - 1, selectedIndex + 1);
        setSelectedId(timeline[nextIdx].id);
        return;
      }

      if (moveUp) {
        e.preventDefault();
        e.stopPropagation();
        const prevIdx = Math.max(0, selectedIndex - 1);
        setSelectedId(timeline[prevIdx].id);
        return;
      }

      if (e.key === 'Enter' && selectedSnapshot && selectedSnapshot.content !== currentContent) {
        e.preventDefault();
        e.stopPropagation();
        handleCheckoutSnapshot(selectedSnapshot);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [timeline, selectedIndex, selectedSnapshot, currentContent, showLabelInput, onClose]);

  const diffResult = useMemo(() => {
    if (!selectedSnapshot) {
      // When "Current" is selected, diff latest snapshot -> current if one exists
      const latest = snapshots[0];
      if (!latest) return null;
      return computeLineDiff(latest.content, currentContent);
    }
    return computeLineDiff(selectedSnapshot.content, currentContent);
  }, [selectedSnapshot, snapshots, currentContent]);

  const visibleLines = useMemo(() => {
    if (!diffResult) return [];
    if (!onlyChanges) return diffResult.lines;
    const raw = diffResult.lines;
    const keep = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) {
      if (raw[i].kind !== 'equal') {
        for (let k = Math.max(0, i - 2); k <= Math.min(raw.length - 1, i + 2); k++) {
          keep[k] = 1;
        }
      }
    }
    return raw.filter((_, idx) => keep[idx] === 1);
  }, [diffResult, onlyChanges]);

  const sideBySideRows = useMemo(
    () => (viewMode === 'split' ? buildSideBySideRows(visibleLines) : []),
    [viewMode, visibleLines]
  );

  const previewCodeLines = useMemo(() => {
    const text = selectedSnapshot ? selectedSnapshot.content : currentContent;
    return text.split('\n');
  }, [selectedSnapshot, currentContent]);

  const currentTokens = useMemo(
    () => tokenizeDocument(currentContent, effectiveLang, false),
    [currentContent, effectiveLang]
  );

  const oldContentForDiff = useMemo(
    () => (selectedSnapshot ? selectedSnapshot.content : snapshots[0]?.content ?? currentContent),
    [selectedSnapshot, snapshots, currentContent]
  );

  const oldTokens = useMemo(
    () => tokenizeDocument(oldContentForDiff, effectiveLang, false),
    [oldContentForDiff, effectiveLang]
  );

  const previewTokens = useMemo(
    () => (selectedSnapshot ? oldTokens : currentTokens),
    [selectedSnapshot, oldTokens, currentTokens]
  );

  const renderHighlighted = (tokens: SyntaxToken[] | undefined, fallback: string) => {
    if (!tokens || tokens.length === 0) return fallback || ' ';
    return tokens.map((tok, ti) => (
      <span
        key={ti}
        style={{
          color: getTokenColor(tok.kind, palette),
          opacity: tok.kind === 'comment' ? 0.78 : 1,
        }}
      >
        {tok.value}
      </span>
    ));
  };

  const handleCreateSnapshot = () => {
    const trimmed = labelInput.trim();
    onSaveSnapshot(trimmed || 'Manual snapshot');
    setLabelInput('');
    setShowLabelInput(false);
  };

  const borderCol = hexWithAlpha(palette.border, 0.32);
  const addedBg = palette.isLight ? 'rgba(16, 185, 129, 0.13)' : 'rgba(16, 185, 129, 0.12)';
  const removedBg = palette.isLight ? 'rgba(244, 63, 94, 0.13)' : 'rgba(244, 63, 94, 0.12)';
  const isViewingCurrent = selectedEntry?.kind === 'current';

  return (
    <div
      className="absolute inset-0 z-30 flex flex-col overflow-hidden"
      style={{
        backgroundColor: palette.bg,
        color: palette.text,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Subtle 2px Accent Bar — distinguishes History Mode cleanly from live editor */}
      <div
        className="h-[2px] w-full shrink-0"
        style={{
          background: `linear-gradient(90deg, ${palette.accent}, ${hexWithAlpha(palette.accent, 0.25)})`,
        }}
      />

      {/* Seamless h-9 Header matching Editor Tab Bar rhythm */}
      <div
        className="flex h-9 shrink-0 items-center justify-between px-3"
        style={{
          backgroundColor: hexWithAlpha(palette.sidebarBg, 0.92),
          borderBottom: `1px solid ${borderCol}`,
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <History className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
          <span className="truncate text-[12px] font-semibold">{fileName}</span>
          <span
            className="rounded px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide"
            style={{
              backgroundColor: isViewingCurrent
                ? 'rgba(16, 185, 129, 0.14)'
                : hexWithAlpha(palette.accent, 0.15),
              color: isViewingCurrent ? '#34D399' : palette.accent,
            }}
          >
            {isViewingCurrent ? 'Live Buffer' : 'History Preview'}
          </span>
          {diffResult && (diffResult.added > 0 || diffResult.removed > 0) && (
            <span className="ml-1 flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
              <span style={{ color: '#10b981' }}>+{diffResult.added}</span>
              <span style={{ color: '#f43f5e' }}>-{diffResult.removed}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Code / Unified / Split Segmented Toggle */}
          <div
            className="flex items-center rounded-md p-0.5"
            style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7) }}
          >
            {(
              [
                { id: 'code', label: 'Code', icon: <Code2 className="h-3 w-3" /> },
                { id: 'unified', label: 'Diff', icon: <AlignJustify className="h-3 w-3" /> },
                { id: 'split', label: 'Split', icon: <Columns2 className="h-3 w-3" /> },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setViewMode(m.id)}
                className="flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] transition-colors"
                style={{
                  backgroundColor: viewMode === m.id ? palette.surface : 'transparent',
                  color: viewMode === m.id ? palette.text : palette.muted,
                }}
              >
                {m.icon}
                <span>{m.label}</span>
              </button>
            ))}
          </div>

          {viewMode !== 'code' && (
            <button
              type="button"
              onClick={() => setOnlyChanges((v) => !v)}
              className="cursor-pointer rounded-md px-2 py-1 text-[11px] transition-colors"
              style={{
                backgroundColor: onlyChanges ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                color: onlyChanges ? palette.accent : palette.muted,
              }}
            >
              Changes
            </button>
          )}

          {selectedSnapshot && (
            <button
              type="button"
              onClick={() => handleCheckoutSnapshot(selectedSnapshot)}
              disabled={selectedSnapshot.content === currentContent}
              data-tooltip="Checkout this version into the editor (Enter)"
              className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              style={{
                backgroundColor:
                  justRestoredId === selectedSnapshot.id ? 'rgba(16, 185, 129, 0.2)' : palette.accent,
                color: justRestoredId === selectedSnapshot.id ? '#34D399' : palette.bg,
              }}
            >
              {justRestoredId === selectedSnapshot.id ? (
                <>
                  <Check className="h-3 w-3" />
                  <span>Checked Out</span>
                </>
              ) : (
                <>
                  <RotateCcw className="h-3 w-3" />
                  <span>Checkout</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded p-1 opacity-70 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
            style={{ color: palette.muted }}
            title="Close History (Esc)"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Main Split Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Timeline Rail — Current pinned on top, snapshots below */}
        <aside
          className="flex w-64 shrink-0 flex-col overflow-hidden"
          style={{
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.72),
            borderRight: `1px solid ${borderCol}`,
          }}
        >
          <div className="flex items-center justify-between gap-1.5 px-2.5 py-2" style={{ borderBottom: `1px solid ${borderCol}` }}>
            {showLabelInput ? (
              <div className="flex w-full items-center gap-1">
                <input
                  type="text"
                  value={labelInput}
                  onChange={(e) => setLabelInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCreateSnapshot();
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      setShowLabelInput(false);
                    }
                  }}
                  placeholder="Checkpoint name…"
                  autoFocus
                  className="min-w-0 flex-1 rounded px-2 py-1 text-[11px] outline-none"
                  style={{
                    backgroundColor: palette.bg,
                    border: `1px solid ${palette.accent}`,
                    color: palette.text,
                  }}
                />
                <button
                  type="button"
                  onClick={handleCreateSnapshot}
                  className="cursor-pointer rounded px-2 py-1 text-[11px] font-semibold"
                  style={{ backgroundColor: palette.accent, color: palette.bg }}
                >
                  Save
                </button>
              </div>
            ) : (
              <>
                <span className="flex items-center gap-1 text-[10px] font-medium" style={{ color: palette.muted }}>
                  <ArrowUp className="h-2.5 w-2.5" />
                  <ArrowDown className="h-2.5 w-2.5" />
                  <span>Navigate · Enter checkout</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowLabelInput(true)}
                  data-tooltip="Save manual checkpoint"
                  className="flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[10.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
                  style={{ color: palette.accent }}
                >
                  <Plus className="h-3 w-3" />
                  <span>Save</span>
                </button>
              </>
            )}
          </div>

          <div className="mf-no-scrollbar flex-1 overflow-y-auto py-1">
            {timeline.map((entry, idx) => {
              const active = entry.id === selectedId;
              if (entry.kind === 'current') {
                const lineCount = currentContent.split('\n').length;
                return (
                  <button
                    key={entry.id}
                    ref={(el) => {
                      if (el) itemRefs.current.set(entry.id, el);
                      else itemRefs.current.delete(entry.id);
                    }}
                    type="button"
                    onClick={() => setSelectedId(entry.id)}
                    className="flex w-full cursor-pointer flex-col gap-0.5 px-3 py-2.5 text-left transition-colors hover:bg-[var(--mf-hover)]"
                    style={{
                      backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                      borderLeft: active ? `2px solid ${palette.accent}` : '2px solid transparent',
                      borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.22)}`,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                        <span
                          className="truncate text-[11.5px] font-semibold"
                          style={{ color: active ? palette.accent : palette.text }}
                        >
                          Current
                        </span>
                      </span>
                      <span
                        className="shrink-0 rounded px-1 py-0.5 font-mono text-[9.5px] font-medium"
                        style={{
                          backgroundColor: 'rgba(16, 185, 129, 0.14)',
                          color: '#34D399',
                        }}
                      >
                        Live
                      </span>
                    </div>
                    <div className="flex items-center justify-between pl-3.5 font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
                      <span>Working buffer · {lineCount} lines</span>
                    </div>
                  </button>
                );
              }

              const snap = entry.snapshot;
              const identical = snap.content === currentContent;
              const versionNum = snapshots.length - (idx - 1);
              return (
                <button
                  key={snap.id}
                  ref={(el) => {
                    if (el) itemRefs.current.set(snap.id, el);
                    else itemRefs.current.delete(snap.id);
                  }}
                  type="button"
                  onClick={() => setSelectedId(snap.id)}
                  className="flex w-full cursor-pointer flex-col gap-0.5 px-3 py-2 text-left transition-colors hover:bg-[var(--mf-hover)]"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                    borderLeft: active ? `2px solid ${palette.accent}` : '2px solid transparent',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="font-mono text-[9.5px] opacity-55" style={{ color: palette.muted }}>
                        #{versionNum}
                      </span>
                      <span
                        className="truncate text-[11.5px] font-medium"
                        style={{ color: active ? palette.accent : palette.text }}
                      >
                        {snap.label}
                      </span>
                    </span>
                    <span className="shrink-0 text-[10px] tabular-nums" style={{ color: palette.muted }}>
                      {formatRelativeTime(snap.timestamp)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-mono text-[10px] tabular-nums">
                    <span style={{ color: palette.muted }}>
                      {identical ? 'Matches current' : `${snap.content.split('\n').length} lines`}
                    </span>
                    {(snap.added > 0 || snap.removed > 0) && (
                      <span className="flex items-center gap-1.5">
                        {snap.added > 0 && <span style={{ color: '#10b981' }}>+{snap.added}</span>}
                        {snap.removed > 0 && <span style={{ color: '#f43f5e' }}>-{snap.removed}</span>}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}

            {snapshots.length === 0 && (
              <div className="px-3 py-4 text-[11px] leading-relaxed" style={{ color: palette.muted }}>
                No saved versions yet. Press <span className="font-mono">Ctrl+S</span> or click{' '}
                <strong style={{ color: palette.text }}>Save</strong> to record checkpoints you can switch between with{' '}
                <span className="font-mono">Alt+J/K</span>.
              </div>
            )}
          </div>
        </aside>

        {/* Right Monospace Editor/Diff Surface */}
        <div
          className="mf-no-scrollbar min-w-0 flex-1 overflow-auto"
          style={{
            backgroundColor: palette.bg,
            boxShadow: isViewingCurrent
              ? undefined
              : `inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.14)}`,
          }}
        >
          {viewMode === 'code' || (isViewingCurrent && (!diffResult || (diffResult.added === 0 && diffResult.removed === 0))) ? (
            <div
              className="py-2.5 text-[12.5px] leading-[1.65]"
              style={{ fontFamily: `"${fontFamily}", monospace` }}
            >
              {previewCodeLines.map((line, idx) => (
                <div key={idx} className="flex items-stretch px-2 whitespace-pre hover:bg-[var(--mf-hover)]">
                  <span
                    className="w-11 shrink-0 select-none pr-3 text-right text-[11px] tabular-nums"
                    style={{ color: hexWithAlpha(palette.muted, 0.5) }}
                  >
                    {idx + 1}
                  </span>
                  <span className="min-w-0 flex-1 pr-4">
                    {renderHighlighted(previewTokens[idx], line)}
                  </span>
                </div>
              ))}
            </div>
          ) : !diffResult || (diffResult.added === 0 && diffResult.removed === 0) ? (
            <div className="flex h-full flex-col items-center justify-center gap-1.5 p-6 text-center">
              <p className="text-[12.5px] font-medium" style={{ color: palette.text }}>
                Identical to current buffer
              </p>
              <p className="text-[11.5px]" style={{ color: palette.muted }}>
                Switch to <strong style={{ color: palette.text }}>Code</strong> view to read this version directly.
              </p>
            </div>
          ) : viewMode === 'unified' ? (
            <div
              className="py-2.5 text-[12.5px] leading-[1.65]"
              style={{ fontFamily: `"${fontFamily}", monospace` }}
            >
              {visibleLines.map((line, idx) => {
                const bg =
                  line.kind === 'added'
                    ? addedBg
                    : line.kind === 'removed'
                      ? removedBg
                      : 'transparent';
                const signColor =
                  line.kind === 'added'
                    ? '#10b981'
                    : line.kind === 'removed'
                      ? '#f43f5e'
                      : palette.muted;
                const sign = line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' ';
                return (
                  <div
                    key={idx}
                    className="flex items-stretch px-2 whitespace-pre"
                    style={{ backgroundColor: bg }}
                  >
                    <span
                      className="w-10 shrink-0 select-none pr-2 text-right text-[11px] tabular-nums"
                      style={{ color: hexWithAlpha(palette.muted, 0.5) }}
                    >
                      {line.oldLine ?? ''}
                    </span>
                    <span
                      className="w-10 shrink-0 select-none pr-2 text-right text-[11px] tabular-nums"
                      style={{ color: hexWithAlpha(palette.muted, 0.5) }}
                    >
                      {line.newLine ?? ''}
                    </span>
                    <span
                      className="w-4 shrink-0 select-none text-center font-semibold"
                      style={{ color: signColor }}
                    >
                      {sign}
                    </span>
                    <span className="min-w-0 flex-1 pr-4">
                      {renderHighlighted(
                        line.kind === 'removed'
                          ? oldTokens[(line.oldLine ?? 1) - 1]
                          : currentTokens[(line.newLine ?? 1) - 1],
                        line.text
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              className="grid min-w-full grid-cols-2 py-2 text-[12px] leading-[1.6]"
              style={{ fontFamily: `"${fontFamily}", monospace` }}
            >
              <div
                className="sticky top-0 z-10 px-3 py-1 font-sans text-[10.5px]"
                style={{
                  backgroundColor: palette.sidebarBg,
                  borderBottom: `1px solid ${borderCol}`,
                  borderRight: `1px solid ${borderCol}`,
                  color: palette.muted,
                }}
              >
                {selectedSnapshot ? `Snapshot · ${selectedSnapshot.label}` : `Latest Snapshot`}
              </div>
              <div
                className="sticky top-0 z-10 px-3 py-1 font-sans text-[10.5px]"
                style={{
                  backgroundColor: palette.sidebarBg,
                  borderBottom: `1px solid ${borderCol}`,
                  color: palette.muted,
                }}
              >
                Current Editor
              </div>
              {sideBySideRows.map((row, idx) => (
                <React.Fragment key={idx}>
                  <div
                    className="flex items-stretch overflow-x-hidden px-2 whitespace-pre"
                    style={{
                      borderRight: `1px solid ${hexWithAlpha(palette.border, 0.25)}`,
                      backgroundColor:
                        row.left?.kind === 'removed'
                          ? removedBg
                          : !row.left
                            ? hexWithAlpha(palette.surface, 0.3)
                            : 'transparent',
                    }}
                  >
                    <span
                      className="w-9 shrink-0 select-none pr-2 text-right text-[11px] tabular-nums"
                      style={{ color: hexWithAlpha(palette.muted, 0.5) }}
                    >
                      {row.left?.oldLine ?? ''}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {row.left
                        ? renderHighlighted(oldTokens[(row.left.oldLine ?? 1) - 1], row.left.text)
                        : ''}
                    </span>
                  </div>
                  <div
                    className="flex items-stretch overflow-x-hidden px-2 whitespace-pre"
                    style={{
                      backgroundColor:
                        row.right?.kind === 'added'
                          ? addedBg
                          : !row.right
                            ? hexWithAlpha(palette.surface, 0.3)
                            : 'transparent',
                    }}
                  >
                    <span
                      className="w-9 shrink-0 select-none pr-2 text-right text-[11px] tabular-nums"
                      style={{ color: hexWithAlpha(palette.muted, 0.5) }}
                    >
                      {row.right?.newLine ?? ''}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {row.right
                        ? renderHighlighted(currentTokens[(row.right.newLine ?? 1) - 1], row.right.text)
                        : ''}
                    </span>
                  </div>
                </React.Fragment>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
