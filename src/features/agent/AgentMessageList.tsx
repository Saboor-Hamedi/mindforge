/**
 * @file src/features/agent/AgentMessageList.tsx
 * @description Airy, readable transcript list for the Engineering Mentor.
 * Renders prose in `Plus Jakarta Sans` at comfortable measure and line-height while
 * reserving monospace strictly for inline code, fenced blocks, and diff cards.
 * Supports Edit & Resend on user turns, Regenerate & Fork on assistant turns,
 * and batch Apply All / Revert Turn checkpoint bars when a turn has 2+ suggestions.
 */
import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  GitFork,
  Pencil,
  RotateCcw,
  RotateCw,
  Sparkles,
} from 'lucide-react';
import type { AiMessage, FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { MarkdownRenderer } from '../../utils/markdown';
import {
  parseSuggestEditBlock,
  type SuggestEditPayload,
  type SuggestionCardHandlers,
} from './AgentSuggestionCard';
import { computeSuggestionKey } from './applySuggestion';

const SUGGEST_FENCE_RE = /```(?:suggest-edit|suggestion)\s*\n([\s\S]*?)```/gi;

function extractSuggestionsFromMarkdown(markdown: string): SuggestEditPayload[] {
  const out: SuggestEditPayload[] = [];
  SUGGEST_FENCE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SUGGEST_FENCE_RE.exec(markdown)) !== null) {
    const parsed = parseSuggestEditBlock(m[1]);
    if (parsed) out.push(parsed);
  }
  return out;
}

interface AgentMessageRowProps {
  msg: AiMessage;
  index: number;
  isLast: boolean;
  loading: boolean;
  palette: ThemePalette;
  files: FileWithPath[];
  onOpenWikilink: (target: string) => void;
  onAskFollowUp?: (prompt: string) => void;
  suggestionHandlers?: SuggestionCardHandlers;
  onEditAndResend?: (index: number, nextText: string) => void;
  onRegenerate?: (index: number) => void;
  onForkFrom?: (index: number) => void;
}

const USER_INLINE_RE = /(`[^`\n]+`|@[A-Za-z0-9_./-]+\.[A-Za-z0-9]+|@[A-Za-z0-9_./-]+)/g;

function renderUserTextWithMentions(
  text: string,
  accent: string,
  accentBg: string,
  codeColor: string
): React.ReactNode {
  if (!text.includes('@') && !text.includes('`')) return text;
  const parts = text.split(USER_INLINE_RE);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="font-mono text-[0.9em] font-medium" style={{ color: codeColor }}>
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('@') && idx % 2 === 1) {
      return (
        <span
          key={idx}
          className="rounded-[4px] px-1 py-px font-medium"
          style={{ backgroundColor: accentBg, color: accent }}
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const AgentMessageRow: React.FC<AgentMessageRowProps> = React.memo(
  ({
    msg,
    index,
    isLast,
    loading,
    palette,
    files,
    onOpenWikilink,
    onAskFollowUp,
    suggestionHandlers,
    onEditAndResend,
    onRegenerate,
    onForkFrom,
  }) => {
    const [copied, setCopied] = useState(false);
    const [editing, setEditing] = useState(false);
    const [editDraft, setEditDraft] = useState(msg.content);

    const turnSuggestions = useMemo(() => {
      if (msg.role !== 'assistant' || !msg.content.includes('```')) return [];
      return extractSuggestionsFromMarkdown(msg.content);
    }, [msg.role, msg.content]);

    const batchState = useMemo(() => {
      if (turnSuggestions.length < 2 || !suggestionHandlers?.onApply) return null;
      const items = turnSuggestions.map((s) => ({
        suggestion: s,
        key: computeSuggestionKey(s),
      }));
      const appliedCount = suggestionHandlers.appliedKeys
        ? items.filter((it) => suggestionHandlers.appliedKeys!.has(it.key)).length
        : 0;
      const applicableCount = items.filter((it) =>
        suggestionHandlers.canApply ? suggestionHandlers.canApply(it.suggestion) : true
      ).length;
      return { items, appliedCount, applicableCount };
    }, [turnSuggestions, suggestionHandlers]);

    if (msg.role === 'user') {
      if (editing) {
        return (
          <div className="flex justify-end pt-1">
            <div
              className="w-full max-w-[92%] space-y-2 rounded-2xl p-3"
              style={{
                backgroundColor: hexWithAlpha(palette.surface, 0.96),
                border: `1px solid ${hexWithAlpha(palette.accent, 0.5)}`,
              }}
            >
              <textarea
                autoFocus
                rows={3}
                value={editDraft}
                onChange={(e) => setEditDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setEditing(false);
                    setEditDraft(msg.content);
                  } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    const next = editDraft.trim();
                    if (next) {
                      setEditing(false);
                      onEditAndResend?.(index, next);
                    }
                  }
                }}
                className="w-full resize-none bg-transparent text-[13px] leading-[1.55] outline-none"
                style={{ color: palette.text }}
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setEditDraft(msg.content);
                  }}
                  className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium hover:bg-[var(--mf-hover-strong)]"
                  style={{ color: palette.muted }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!editDraft.trim() || loading}
                  onClick={() => {
                    const next = editDraft.trim();
                    if (!next) return;
                    setEditing(false);
                    onEditAndResend?.(index, next);
                  }}
                  className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-40"
                  style={{ backgroundColor: palette.accent, color: palette.bg }}
                >
                  Resend
                </button>
              </div>
            </div>
          </div>
        );
      }

      return (
        <div className="group flex flex-col items-end gap-1 pt-1">
          <div
            className="max-w-[86%] rounded-2xl px-4 py-2.5 text-[13px] leading-[1.6] whitespace-pre-wrap"
            style={{
              backgroundColor: hexWithAlpha(palette.surface, 0.92),
              border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
              color: palette.text,
            }}
          >
            {renderUserTextWithMentions(
              msg.content,
              palette.accent,
              hexWithAlpha(palette.accent, 0.16),
              palette.highlight
            )}
          </div>
          {onEditAndResend && !loading && (
            <button
              type="button"
              onClick={() => {
                setEditDraft(msg.content);
                setEditing(true);
              }}
              data-tooltip="Edit & resend"
              data-tooltip-pos="top"
              className="mr-1 inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium opacity-0 transition-opacity group-hover:opacity-75 hover:bg-[var(--mf-hover-strong)] hover:!opacity-100"
              style={{ color: palette.muted }}
            >
              <Pencil className="h-2.5 w-2.5" />
              <span>Edit</span>
            </button>
          )}
        </div>
      );
    }

    return (
      <div className="group space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span
            className="text-[11px] font-semibold tracking-wide"
            style={{ color: hexWithAlpha(palette.accent, 0.92) }}
          >
            Mentor
          </span>
          <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-85 hover:!opacity-100">
            {onRegenerate && !loading && isLast && (
              <button
                type="button"
                onClick={() => onRegenerate(index)}
                data-tooltip="Regenerate response"
                data-tooltip-pos="top"
                aria-label="Regenerate response"
                className="flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium hover:bg-[var(--mf-hover-strong)]"
                style={{ color: palette.muted }}
              >
                <RotateCw className="h-3 w-3" />
                <span>Retry</span>
              </button>
            )}
            {onForkFrom && !loading && (
              <button
                type="button"
                onClick={() => onForkFrom(index)}
                data-tooltip="Fork session from here"
                data-tooltip-pos="top"
                aria-label="Fork session from here"
                className="flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium hover:bg-[var(--mf-hover-strong)]"
                style={{ color: palette.muted }}
              >
                <GitFork className="h-3 w-3" />
                <span>Fork</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(msg.content);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              }}
              data-tooltip={copied ? 'Copied' : 'Copy response'}
              data-tooltip-pos="top"
              aria-label="Copy response"
              className="flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium hover:bg-[var(--mf-hover-strong)]"
              style={{ color: copied ? '#10B981' : palette.muted }}
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        <div className="text-[13.5px] leading-[1.7]" style={{ color: hexWithAlpha(palette.text, 0.94) }}>
          <MarkdownRenderer
            content={msg.content}
            palette={palette}
            files={files}
            onOpenWikilink={onOpenWikilink}
            onAskFollowUp={onAskFollowUp}
            suggestionHandlers={suggestionHandlers}
            fontSize={13.5}
          />
        </div>

        {batchState && (batchState.applicableCount > 0 || batchState.appliedCount > 0) && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-[11px]"
            style={{
              backgroundColor: hexWithAlpha(palette.surface, 0.65),
              border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
              color: palette.muted,
            }}
          >
            <span className="tabular-nums">
              {batchState.appliedCount} / {batchState.items.length} patches applied
            </span>
            <div className="flex items-center gap-1.5">
              {batchState.appliedCount > 0 && suggestionHandlers?.onUndo && (
                <button
                  type="button"
                  onClick={() => {
                    for (const item of [...batchState.items].reverse()) {
                      if (suggestionHandlers.appliedKeys?.has(item.key)) {
                        suggestionHandlers.onUndo?.(item.suggestion, item.key);
                      }
                    }
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium hover:bg-[var(--mf-hover-strong)]"
                  style={{ color: palette.text }}
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Revert turn</span>
                </button>
              )}
              {batchState.appliedCount < batchState.applicableCount && suggestionHandlers?.onApply && (
                <button
                  type="button"
                  onClick={() => {
                    for (const item of batchState.items) {
                      if (!suggestionHandlers.appliedKeys?.has(item.key)) {
                        suggestionHandlers.onApply?.(item.suggestion, item.key);
                      }
                    }
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-opacity hover:opacity-90"
                  style={{
                    backgroundColor: hexWithAlpha(palette.accent, 0.16),
                    color: palette.accent,
                  }}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>Apply all ({batchState.applicableCount - batchState.appliedCount})</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }
);

AgentMessageRow.displayName = 'AgentMessageRow';

export interface AgentMessageListProps {
  messages: AiMessage[];
  loading?: boolean;
  palette: ThemePalette;
  files: FileWithPath[];
  onOpenWikilink: (target: string) => void;
  onAskFollowUp?: (prompt: string) => void;
  suggestionHandlers?: SuggestionCardHandlers;
  onEditAndResend?: (index: number, nextText: string) => void;
  onRegenerate?: (index: number) => void;
  onForkFrom?: (index: number) => void;
}

export const AgentMessageList: React.FC<AgentMessageListProps> = React.memo(
  ({
    messages,
    loading = false,
    palette,
    files,
    onOpenWikilink,
    onAskFollowUp,
    suggestionHandlers,
    onEditAndResend,
    onRegenerate,
    onForkFrom,
  }) => (
    <>
      {messages.map((msg, idx) => (
        <AgentMessageRow
          key={msg.id}
          msg={msg}
          index={idx}
          isLast={idx === messages.length - 1}
          loading={loading}
          palette={palette}
          files={files}
          onOpenWikilink={onOpenWikilink}
          onAskFollowUp={onAskFollowUp}
          suggestionHandlers={suggestionHandlers}
          onEditAndResend={onEditAndResend}
          onRegenerate={onRegenerate}
          onForkFrom={onForkFrom}
        />
      ))}
    </>
  )
);

AgentMessageList.displayName = 'AgentMessageList';
