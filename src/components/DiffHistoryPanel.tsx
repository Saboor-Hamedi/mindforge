import React, { useMemo, useState, useEffect } from 'react';
import { History, RotateCcw, Plus, X, Columns2, AlignJustify, Check } from 'lucide-react';
import { ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import {
  FileSnapshot,
  DiffLine,
  computeLineDiff,
  formatRelativeTime,
} from '../utils/fileHistory';

interface DiffHistoryPanelProps {
  fileName: string;
  currentContent: string;
  snapshots: FileSnapshot[];
  palette: ThemePalette;
  fontFamily: string;
  onSaveSnapshot: (label?: string) => void;
  onRestoreSnapshot: (content: string, label: string) => void;
  onClose: () => void;
}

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
  currentContent,
  snapshots,
  palette,
  fontFamily,
  onSaveSnapshot,
  onRestoreSnapshot,
  onClose,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(snapshots[0]?.id ?? null);
  const [viewMode, setViewMode] = useState<'unified' | 'split'>('unified');
  const [onlyChanges, setOnlyChanges] = useState(false);
  const [labelInput, setLabelInput] = useState('');
  const [showLabelInput, setShowLabelInput] = useState(false);
  const [justRestoredId, setJustRestoredId] = useState<string | null>(null);

  useEffect(() => {
    if (snapshots.length === 0) {
      setSelectedId(null);
    } else if (!selectedId || !snapshots.some((s) => s.id === selectedId)) {
      setSelectedId(snapshots[0].id);
    }
  }, [snapshots, selectedId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const selectedSnapshot = useMemo(
    () => snapshots.find((s) => s.id === selectedId) ?? snapshots[0] ?? null,
    [snapshots, selectedId]
  );

  const diffResult = useMemo(() => {
    if (!selectedSnapshot) return null;
    return computeLineDiff(selectedSnapshot.content, currentContent);
  }, [selectedSnapshot, currentContent]);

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

  const handleCreateSnapshot = () => {
    const trimmed = labelInput.trim();
    onSaveSnapshot(trimmed || 'Manual snapshot');
    setLabelInput('');
    setShowLabelInput(false);
  };

  const handleRestore = () => {
    if (!selectedSnapshot) return;
    onRestoreSnapshot(selectedSnapshot.content, selectedSnapshot.label);
    setJustRestoredId(selectedSnapshot.id);
    window.setTimeout(() => setJustRestoredId(null), 1600);
  };

  const borderCol = hexWithAlpha(palette.border, 0.45);
  const addedBg = palette.isLight ? 'rgba(16, 185, 129, 0.14)' : 'rgba(16, 185, 129, 0.13)';
  const removedBg = palette.isLight ? 'rgba(244, 63, 94, 0.14)' : 'rgba(244, 63, 94, 0.13)';

  return (
    <div
      className="absolute inset-0 z-30 flex flex-col overflow-hidden"
      style={{
        backgroundColor: palette.bg,
        color: palette.text,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Top Toolbar */}
      <div
        className="flex h-10 shrink-0 items-center justify-between px-3 border-b"
        style={{
          backgroundColor: palette.sidebarBg,
          borderColor: borderCol,
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <History className="w-3.5 h-3.5 shrink-0" style={{ color: palette.accent }} />
          <span className="text-[12px] font-medium truncate">{fileName}</span>
          <span className="text-[11px] tabular-nums" style={{ color: palette.muted }}>
            · {snapshots.length} {snapshots.length === 1 ? 'snapshot' : 'snapshots'}
          </span>
          {diffResult && (
            <span className="ml-2 text-[11px] font-mono tabular-nums flex items-center gap-1.5">
              <span style={{ color: '#10b981' }}>+{diffResult.added}</span>
              <span style={{ color: '#f43f5e' }}>-{diffResult.removed}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Unified / Split Segmented Toggle */}
          <div
            className="flex items-center rounded border p-0.5"
            style={{ borderColor: borderCol, backgroundColor: palette.bg }}
          >
            <button
              type="button"
              onClick={() => setViewMode('unified')}
              className="flex cursor-pointer items-center gap-1 px-2 py-0.5 text-[11px] rounded transition-colors"
              style={{
                backgroundColor: viewMode === 'unified' ? palette.surface : 'transparent',
                color: viewMode === 'unified' ? palette.text : palette.muted,
              }}
            >
              <AlignJustify className="w-3 h-3" />
              Unified
            </button>
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className="flex cursor-pointer items-center gap-1 px-2 py-0.5 text-[11px] rounded transition-colors"
              style={{
                backgroundColor: viewMode === 'split' ? palette.surface : 'transparent',
                color: viewMode === 'split' ? palette.text : palette.muted,
              }}
            >
              <Columns2 className="w-3 h-3" />
              Split
            </button>
          </div>

          <button
            type="button"
            onClick={() => setOnlyChanges((v) => !v)}
            className="cursor-pointer px-2 py-1 text-[11px] rounded border transition-colors"
            style={{
              borderColor: onlyChanges ? palette.accent : borderCol,
              backgroundColor: onlyChanges ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
              color: onlyChanges ? palette.accent : palette.muted,
            }}
          >
            Changes only
          </button>

          {selectedSnapshot && (
            <button
              type="button"
              onClick={handleRestore}
              disabled={selectedSnapshot.content === currentContent}
              className="flex cursor-pointer items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors disabled:opacity-40"
              style={{
                borderColor: borderCol,
                backgroundColor: palette.surface,
                color: palette.text,
              }}
            >
              {justRestoredId === selectedSnapshot.id ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" />
                  Restored
                </>
              ) : (
                <>
                  <RotateCcw className="w-3 h-3" />
                  Restore
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer p-1 rounded opacity-70 hover:opacity-100 transition-opacity"
            style={{ color: palette.muted }}
            title="Close History (Esc)"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Split Body */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Snapshot Timeline */}
        <aside
          className="w-60 shrink-0 border-r flex flex-col overflow-hidden"
          style={{
            backgroundColor: palette.sidebarBg,
            borderColor: borderCol,
          }}
        >
          <div className="p-2 border-b flex flex-col gap-1.5" style={{ borderColor: borderCol }}>
            {showLabelInput ? (
              <div className="flex items-center gap-1">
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
                  placeholder="Snapshot label…"
                  autoFocus
                  className="flex-1 min-w-0 px-2 py-1 text-[11px] rounded border outline-none"
                  style={{
                    backgroundColor: palette.bg,
                    borderColor: palette.accent,
                    color: palette.text,
                  }}
                />
                <button
                  type="button"
                  onClick={handleCreateSnapshot}
                  className="cursor-pointer px-2 py-1 text-[11px] rounded font-medium"
                  style={{
                    backgroundColor: palette.accent,
                    color: palette.bg,
                  }}
                >
                  Save
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowLabelInput(true)}
                className="w-full cursor-pointer flex items-center justify-center gap-1.5 py-1.5 px-2 text-[11px] font-medium rounded border transition-colors hover:opacity-90"
                style={{
                  borderColor: borderCol,
                  backgroundColor: palette.surface,
                  color: palette.text,
                }}
              >
                <Plus className="w-3 h-3" />
                Save Snapshot
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto mf-no-scrollbar">
            {snapshots.length === 0 ? (
              <div className="p-4 text-[11px] leading-relaxed" style={{ color: palette.muted }}>
                No snapshots for this file yet. Click Save Snapshot or press Ctrl+S while editing to record versions automatically.
              </div>
            ) : (
              snapshots.map((snap) => {
                const active = selectedSnapshot?.id === snap.id;
                const identical = snap.content === currentContent;
                return (
                  <button
                    key={snap.id}
                    type="button"
                    onClick={() => setSelectedId(snap.id)}
                    className="w-full cursor-pointer text-left px-3 py-2.5 border-b transition-colors flex flex-col gap-0.5"
                    style={{
                      backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                      borderColor: hexWithAlpha(palette.border, 0.25),
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[11.5px] font-medium truncate"
                        style={{ color: active ? palette.accent : palette.text }}
                      >
                        {snap.label}
                      </span>
                      <span
                        className="text-[10px] tabular-nums shrink-0"
                        style={{ color: palette.muted }}
                      >
                        {formatRelativeTime(snap.timestamp)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums">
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
              })
            )}
          </div>
        </aside>

        {/* Right Monospace Diff Surface */}
        <div className="flex-1 min-w-0 overflow-auto mf-no-scrollbar" style={{ backgroundColor: palette.bg }}>
          {!selectedSnapshot || !diffResult ? (
            <div className="h-full flex flex-col items-center justify-center gap-2 p-6 text-center">
              <History className="w-6 h-6 opacity-35" style={{ color: palette.muted }} />
              <p className="text-[12px]" style={{ color: palette.muted }}>
                Save a snapshot to inspect inline red/green line diffs and restore any earlier version.
              </p>
            </div>
          ) : diffResult.added === 0 && diffResult.removed === 0 ? (
            <div className="h-full flex flex-col items-center justify-center gap-1.5 p-6 text-center">
              <p className="text-[12.5px] font-medium" style={{ color: palette.text }}>No differences</p>
              <p className="text-[11.5px]" style={{ color: palette.muted }}>
                Current file content matches “{selectedSnapshot.label}”.
              </p>
            </div>
          ) : viewMode === 'unified' ? (
            <div
              className="py-2 text-[12px] leading-[1.6]"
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
                      className="w-10 shrink-0 select-none text-right pr-2 text-[11px] tabular-nums"
                      style={{ color: hexWithAlpha(palette.muted, 0.55) }}
                    >
                      {line.oldLine ?? ''}
                    </span>
                    <span
                      className="w-10 shrink-0 select-none text-right pr-2 text-[11px] tabular-nums"
                      style={{ color: hexWithAlpha(palette.muted, 0.55) }}
                    >
                      {line.newLine ?? ''}
                    </span>
                    <span
                      className="w-4 shrink-0 select-none text-center font-semibold"
                      style={{ color: signColor }}
                    >
                      {sign}
                    </span>
                    <span className="flex-1 min-w-0 pr-4">{line.text || ' '}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              className="grid grid-cols-2 min-w-full py-2 text-[12px] leading-[1.6]"
              style={{ fontFamily: `"${fontFamily}", monospace` }}
            >
              <div
                className="px-3 py-1 text-[10.5px] font-sans border-b border-r sticky top-0 z-10"
                style={{
                  backgroundColor: palette.sidebarBg,
                  borderColor: borderCol,
                  color: palette.muted,
                }}
              >
                Snapshot · {selectedSnapshot.label}
              </div>
              <div
                className="px-3 py-1 text-[10.5px] font-sans border-b sticky top-0 z-10"
                style={{
                  backgroundColor: palette.sidebarBg,
                  borderColor: borderCol,
                  color: palette.muted,
                }}
              >
                Current Editor
              </div>
              {sideBySideRows.map((row, idx) => (
                <React.Fragment key={idx}>
                  <div
                    className="flex items-stretch px-2 border-r whitespace-pre overflow-x-hidden"
                    style={{
                      borderColor: hexWithAlpha(palette.border, 0.35),
                      backgroundColor:
                        row.left?.kind === 'removed'
                          ? removedBg
                          : !row.left
                            ? hexWithAlpha(palette.surface, 0.35)
                            : 'transparent',
                    }}
                  >
                    <span
                      className="w-9 shrink-0 select-none text-right pr-2 text-[11px] tabular-nums"
                      style={{ color: hexWithAlpha(palette.muted, 0.55) }}
                    >
                      {row.left?.oldLine ?? ''}
                    </span>
                    <span className="flex-1 min-w-0 truncate">{row.left?.text ?? ''}</span>
                  </div>
                  <div
                    className="flex items-stretch px-2 whitespace-pre overflow-x-hidden"
                    style={{
                      backgroundColor:
                        row.right?.kind === 'added'
                          ? addedBg
                          : !row.right
                            ? hexWithAlpha(palette.surface, 0.35)
                            : 'transparent',
                    }}
                  >
                    <span
                      className="w-9 shrink-0 select-none text-right pr-2 text-[11px] tabular-nums"
                      style={{ color: hexWithAlpha(palette.muted, 0.55) }}
                    >
                      {row.right?.newLine ?? ''}
                    </span>
                    <span className="flex-1 min-w-0 truncate">{row.right?.text ?? ''}</span>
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
