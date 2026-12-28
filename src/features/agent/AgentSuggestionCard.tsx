/**
 * @file src/features/agent/AgentSuggestionCard.tsx
 * @description Renders structured `suggest-edit` diff cards emitted by the Engineering Mentor
 * with clean before/after preview, rationale, Copy, Insert-at-cursor, and Follow-up actions.
 */
import React, { useState } from 'react';
import { Check, Copy, CornerDownLeft, FileCode2, MessageSquareText } from 'lucide-react';
import type { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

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
}

export const AgentSuggestionCard: React.FC<AgentSuggestionCardProps> = React.memo(
  ({ suggestion, palette, onOpenWikilink, onAskFollowUp }) => {
    const [copied, setCopied] = useState(false);
    const [inserted, setInserted] = useState(false);

    const lineRange =
      suggestion.startLine && suggestion.endLine
        ? `L${suggestion.startLine}–${suggestion.endLine}`
        : suggestion.startLine
          ? `L${suggestion.startLine}`
          : null;

    const beforeLines = suggestion.before ? suggestion.before.split('\n') : [];
    const afterLines = suggestion.after.split('\n');

    return (
      <div
        className="my-4 overflow-hidden rounded-xl"
        style={{
          backgroundColor: hexWithAlpha(palette.surface, 0.72),
          border: `1px solid ${hexWithAlpha(palette.border, 0.65)}`,
        }}
      >
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
          style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.42)}` }}
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="text-[12.5px] font-semibold leading-snug" style={{ color: palette.text }}>
              {suggestion.title || 'Suggested change'}
            </div>
            {(suggestion.file || lineRange) && (
              <div className="flex items-center gap-1.5 font-mono text-[10.5px]" style={{ color: palette.muted }}>
                <FileCode2 className="h-3 w-3 shrink-0" style={{ color: palette.accent }} />
                {suggestion.file ? (
                  <button
                    type="button"
                    onClick={() => onOpenWikilink?.(suggestion.file!)}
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
          className="overflow-x-auto font-mono text-[11.5px] leading-[1.6]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.55),
            borderTop: `1px solid ${hexWithAlpha(palette.border, 0.38)}`,
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.38)}`,
          }}
        >
          {beforeLines.map((line, idx) => (
            <div
              key={`b_${idx}`}
              className="flex gap-2.5 px-3.5 py-0.5 whitespace-pre"
              style={{
                backgroundColor: hexWithAlpha('#F43F5E', 0.08),
                color: hexWithAlpha('#FDA4AF', 0.92),
              }}
            >
              <span className="w-3 shrink-0 select-none opacity-75">−</span>
              <span>{line || ' '}</span>
            </div>
          ))}
          {afterLines.map((line, idx) => (
            <div
              key={`a_${idx}`}
              className="flex gap-2.5 px-3.5 py-0.5 whitespace-pre"
              style={{
                backgroundColor: hexWithAlpha('#10B981', 0.09),
                color: hexWithAlpha('#A7F3D0', 0.95),
              }}
            >
              <span className="w-3 shrink-0 select-none opacity-75">+</span>
              <span>{line || ' '}</span>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5 px-3 py-2">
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
              <span>Why this?</span>
            </button>
          )}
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
            className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
            style={{ color: inserted ? palette.accent : palette.text }}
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
            className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-opacity hover:opacity-90"
            style={{ backgroundColor: hexWithAlpha(palette.accent, 0.14), color: palette.accent }}
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? 'Copied' : 'Copy patch'}</span>
          </button>
        </div>
      </div>
    );
  }
);

AgentSuggestionCard.displayName = 'AgentSuggestionCard';
