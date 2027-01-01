/**
 * @file src/features/agent/AgentSuggestionCard.tsx
 * @description Renders structured `suggest-edit` diff cards emitted by the Engineering Mentor
 * with compact unified diff preview, line stats, full Diff Modal preview, one-click Apply,
 * durable Undo rollback, post-apply diagnostic verification badge, Insert-at-cursor, Copy,
 * and Follow-up actions.
 */
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  CornerDownLeft,
  FileCode2,
  FileDiff,
  MessageSquareText,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { computeSuggestionDiffLines, computeSuggestionKey } from './applySuggestion';
import type { SuggestionDiagnosticDelta } from './suggestionCheckpointStore';
import { formatDiagnosticDeltaLabel } from './verifySuggestionPatch';

export interface SuggestEditPayload {
  file?: string;
  startLine?: number;
  endLine?: number;
  title?: string;
  rationale?: string;
  before?: string;
  after: string;
  language?: string;
}

export interface SuggestionCardHandlers {
  onApply?: (
    suggestion: SuggestEditPayload,
    key: string
  ) => { ok: boolean; reason?: string; diagDelta?: SuggestionDiagnosticDelta };
  onPreview?: (suggestion: SuggestEditPayload, key: string) => void;
  onUndo?: (suggestion: SuggestEditPayload, key: string) => boolean;
  canApply?: (suggestion: SuggestEditPayload) => boolean;
  appliedKeys?: ReadonlySet<string>;
  diagnosticDeltas?: ReadonlyMap<string, SuggestionDiagnosticDelta>;
}

export function parseSuggestEditBlock(raw: string): SuggestEditPayload | null {
  try {
    const parsed = JSON.parse(raw.trim()) as Partial<SuggestEditPayload>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.after !== 'string') return null;
    return {
      file: typeof parsed.file === 'string' ? parsed.file : undefined,
      startLine: typeof parsed.startLine === 'number' ? parsed.startLine : undefined,
      endLine: typeof parsed.endLine === 'number' ? parsed.endLine : undefined,
      title: typeof parsed.title === 'string' ? parsed.title : 'Suggested change',
      rationale: typeof parsed.rationale === 'string' ? parsed.rationale : undefined,
      before: typeof parsed.before === 'string' ? parsed.before : undefined,
      after: parsed.after,
      language: typeof parsed.language === 'string' ? parsed.language : undefined,
    };
  } catch {
    return null;
  }
}

export interface AgentSuggestionCardProps {
  suggestion: SuggestEditPayload;
  palette: ThemePalette;
  onOpenWikilink?: (target: string) => void;
  onAskFollowUp?: (prompt: string) => void;
  handlers?: SuggestionCardHandlers;
}

export const AgentSuggestionCard: React.FC<AgentSuggestionCardProps> = React.memo(
  ({ suggestion, palette, onOpenWikilink, onAskFollowUp, handlers }) => {
    const [copied, setCopied] = useState(false);
    const [inserted, setInserted] = useState(false);
    const [localApplied, setLocalApplied] = useState(false);
    const [applyError, setApplyError] = useState<string | null>(null);

    const suggestionKey = useMemo(() => computeSuggestionKey(suggestion), [suggestion]);
    const isApplied = handlers?.appliedKeys ? handlers.appliedKeys.has(suggestionKey) : localApplied;
    const canApply = handlers?.onApply ? (handlers.canApply ? handlers.canApply(suggestion) : true) : false;
    const diagDelta = isApplied ? handlers?.diagnosticDeltas?.get(suggestionKey) ?? null : null;
    const diagLabel = diagDelta ? formatDiagnosticDeltaLabel(diagDelta) : null;

    const lineRange =
      suggestion.startLine && suggestion.endLine
        ? `L${suggestion.startLine}–${suggestion.endLine}`
        : suggestion.startLine
          ? `L${suggestion.startLine}`
          : null;

    const diff = useMemo(
      () => computeSuggestionDiffLines(suggestion.before, suggestion.after),
      [suggestion.before, suggestion.after]
    );

    const delColor = palette.isLight ? '#BE123C' : '#FDA4AF';
    const delBg = palette.isLight ? 'rgba(244, 63, 94, 0.08)' : hexWithAlpha('#F43F5E', 0.1);
    const addColor = palette.isLight ? '#047857' : '#A7F3D0';
    const addBg = palette.isLight ? 'rgba(16, 185, 129, 0.09)' : hexWithAlpha('#10B981', 0.1);
    const warnColor = palette.isLight ? '#B45309' : '#FCD34D';
    const warnBg = palette.isLight ? 'rgba(245, 158, 11, 0.1)' : hexWithAlpha('#F59E0B', 0.12);

    const handleApplyClick = () => {
      if (!handlers?.onApply) return;
      setApplyError(null);
      const res = handlers.onApply(suggestion, suggestionKey);
      if (res.ok) {
        setLocalApplied(true);
      } else {
        setApplyError(res.reason || 'Could not apply patch automatically.');
      }
    };

    const handleUndoClick = () => {
      if (!handlers?.onUndo) return;
      setApplyError(null);
      if (handlers.onUndo(suggestion, suggestionKey)) {
        setLocalApplied(false);
      }
    };

    const handlePreviewClick = () => {
      if (handlers?.onPreview) {
        handlers.onPreview(suggestion, suggestionKey);
      } else if (suggestion.file) {
        onOpenWikilink?.(suggestion.file);
      }
    };

    return (
      <div
        className="my-4 overflow-hidden rounded-xl"
        style={{
          backgroundColor: hexWithAlpha(palette.surface, 0.72),
          border: `1px solid ${hexWithAlpha(isApplied ? '#10B981' : palette.border, isApplied ? 0.45 : 0.6)}`,
        }}
      >
        <div
          className="flex flex-wrap items-start justify-between gap-2 px-3.5 py-2.5"
          style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.36)}` }}
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-[12.5px] font-semibold leading-snug" style={{ color: palette.text }}>
                {suggestion.title || 'Suggested change'}
              </span>
              {isApplied && (
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-px text-[10px] font-medium"
                  style={{ backgroundColor: addBg, color: addColor }}
                >
                  <Check className="h-2.5 w-2.5" />
                  Applied
                </span>
              )}
              {diagLabel && (
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-px text-[10px] font-medium tabular-nums"
                  style={{
                    backgroundColor:
                      diagLabel.tone === 'good'
                        ? addBg
                        : diagLabel.tone === 'bad'
                          ? delBg
                          : diagLabel.tone === 'warn'
                            ? warnBg
                            : hexWithAlpha(palette.border, 0.25),
                    color:
                      diagLabel.tone === 'good'
                        ? addColor
                        : diagLabel.tone === 'bad'
                          ? delColor
                          : diagLabel.tone === 'warn'
                            ? warnColor
                            : palette.muted,
                  }}
                >
                  {diagLabel.tone === 'bad' || diagLabel.tone === 'warn' ? (
                    <AlertTriangle className="h-2.5 w-2.5" />
                  ) : (
                    <ShieldCheck className="h-2.5 w-2.5" />
                  )}
                  {diagLabel.text}
                </span>
              )}
            </div>
            {(suggestion.file || lineRange) && (
              <div className="flex items-center gap-1.5 font-mono text-[10.5px]" style={{ color: palette.muted }}>
                <FileCode2 className="h-3 w-3 shrink-0" style={{ color: palette.accent }} />
                {suggestion.file ? (
                  <button
                    type="button"
                    onClick={handlePreviewClick}
                    className="cursor-pointer truncate underline-offset-2 hover:underline"
                    style={{ color: hexWithAlpha(palette.text, 0.85) }}
                  >
                    {suggestion.file}
                  </button>
                ) : null}
                {lineRange && (
                  <>
                    <span className="opacity-45">·</span>
                    <span className="shrink-0 tabular-nums">{lineRange}</span>
                  </>
                )}
              </div>
            )}
          </div>

          {(diff.added > 0 || diff.removed > 0) && (
            <div className="flex shrink-0 items-center gap-1.5 pt-0.5 font-mono text-[10.5px] font-medium tabular-nums">
              {diff.added > 0 && <span style={{ color: addColor }}>+{diff.added}</span>}
              {diff.removed > 0 && <span style={{ color: delColor }}>−{diff.removed}</span>}
            </div>
          )}
        </div>

        {suggestion.rationale && (
          <p
            className="px-3.5 pt-2.5 pb-2 text-[12.5px] leading-[1.6]"
            style={{ color: hexWithAlpha(palette.text, 0.82) }}
          >
            {suggestion.rationale}
          </p>
        )}

        <div
          className="max-h-72 overflow-auto font-mono text-[11.5px] leading-[1.6]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.55),
            borderTop: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
          }}
        >
          {diff.lines.map((line, idx) => {
            const isDel = line.kind === 'del';
            const isAdd = line.kind === 'add';
            return (
              <div
                key={`d_${idx}`}
                className="flex gap-2.5 px-3.5 py-0.5 whitespace-pre"
                style={{
                  backgroundColor: isDel ? delBg : isAdd ? addBg : 'transparent',
                  color: isDel ? delColor : isAdd ? addColor : hexWithAlpha(palette.text, 0.64),
                }}
              >
                <span className="w-3 shrink-0 select-none opacity-75">
                  {isDel ? '−' : isAdd ? '+' : ' '}
                </span>
                <span>{line.text || ' '}</span>
              </div>
            );
          })}
        </div>

        {diagDelta && diagDelta.topNewIssues.length > 0 && (
          <div
            className="flex items-center justify-between gap-2 px-3.5 py-1.5 text-[11px]"
            style={{
              backgroundColor: delBg,
              color: delColor,
              borderBottom: `1px solid ${hexWithAlpha('#F43F5E', 0.22)}`,
            }}
          >
            <span className="truncate">
              L{diagDelta.topNewIssues[0].line}: {diagDelta.topNewIssues[0].message}
            </span>
            {onAskFollowUp && (
              <button
                type="button"
                onClick={() => {
                  const list = diagDelta.topNewIssues
                    .map((iss) => `- L${iss.line}:${iss.col} [${iss.severity}] ${iss.message}`)
                    .join('\n');
                  onAskFollowUp(
                    `After applying "${suggestion.title || 'the patch'}"${suggestion.file ? ` to ${suggestion.file}` : ''}, these new diagnostics appeared:\n${list}\nPlease propose a minimal fix using suggest_code_change.`
                  );
                }}
                className="shrink-0 cursor-pointer rounded px-2 py-0.5 text-[10.5px] font-semibold underline-offset-2 hover:underline"
                style={{ color: delColor }}
              >
                Fix with Mentor
              </button>
            )}
          </div>
        )}

        {applyError && (
          <div
            className="px-3.5 py-1.5 text-[11px] leading-snug"
            style={{
              backgroundColor: delBg,
              color: delColor,
              borderBottom: `1px solid ${hexWithAlpha('#F43F5E', 0.25)}`,
            }}
          >
            {applyError}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-2">
          <div className="flex items-center gap-1">
            {onAskFollowUp && (
              <button
                type="button"
                onClick={() =>
                  onAskFollowUp(
                    `Explain the trade-offs and edge cases of your suggested change "${suggestion.title || 'update'}"${suggestion.file ? ` in ${suggestion.file}` : ''}.`
                  )
                }
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
                style={{ color: palette.muted }}
              >
                <MessageSquareText className="h-3 w-3" />
                <span>Why?</span>
              </button>
            )}
            {(suggestion.file || handlers?.onPreview) && (
              <button
                type="button"
                onClick={handlePreviewClick}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
                style={{ color: palette.muted }}
                title="Open line-numbered diff preview"
              >
                <FileDiff className="h-3 w-3" />
                <span>Diff</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(
                  new CustomEvent('mindforge:insert-snippet', {
                    detail: { code: suggestion.after, lang: suggestion.language || '' },
                  })
                );
                setInserted(true);
                window.setTimeout(() => setInserted(false), 1400);
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
              style={{ color: inserted ? palette.accent : palette.muted }}
              title="Insert after-code at editor cursor"
            >
              {inserted ? <Check className="h-3 w-3" /> : <CornerDownLeft className="h-3 w-3" />}
              <span>{inserted ? 'Inserted' : 'Insert'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(suggestion.after);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1400);
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
              style={{ color: copied ? addColor : palette.muted }}
              title="Copy replacement snippet"
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>

            {isApplied && handlers?.onUndo ? (
              <button
                type="button"
                onClick={handleUndoClick}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: hexWithAlpha(palette.border, 0.28),
                  color: palette.text,
                }}
                title="Restore exact content from before this patch"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Undo</span>
              </button>
            ) : canApply ? (
              <button
                type="button"
                onClick={handleApplyClick}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-90"
                style={{
                  backgroundColor: hexWithAlpha(palette.accent, 0.16),
                  color: palette.accent,
                }}
                title="Apply patch directly to target file and verify diagnostics"
              >
                <Sparkles className="h-3 w-3" />
                <span>Apply</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>
    );
  }
);

AgentSuggestionCard.displayName = 'AgentSuggestionCard';
