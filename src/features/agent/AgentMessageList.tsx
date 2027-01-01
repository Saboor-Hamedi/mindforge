/**
 * @file src/features/agent/AgentMessageList.tsx
 * @description Airy, readable transcript list for the Engineering Mentor.
 * Renders prose in `Plus Jakarta Sans` at comfortable measure and line-height while
 * reserving monospace strictly for inline code, fenced blocks, and diff cards.
 * Every completed message is memoized so streaming deltas never re-parse prior turns.
 */
import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { AiMessage, FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { MarkdownRenderer } from '../../utils/markdown';
import type { SuggestionCardHandlers } from './AgentSuggestionCard';

interface AgentMessageRowProps {
  msg: AiMessage;
  palette: ThemePalette;
  files: FileWithPath[];
  onOpenWikilink: (target: string) => void;
  onAskFollowUp?: (prompt: string) => void;
  suggestionHandlers?: SuggestionCardHandlers;
}

const USER_MENTION_RE = /(@[A-Za-z0-9_./-]+\.[A-Za-z0-9]+|@[A-Za-z0-9_./-]+)/g;

function renderUserTextWithMentions(text: string, accent: string, accentBg: string): React.ReactNode {
  if (!text.includes('@')) return text;
  const parts = text.split(USER_MENTION_RE);
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <span
        key={idx}
        className="rounded-[4px] px-1 py-px font-medium"
        style={{ backgroundColor: accentBg, color: accent }}
      >
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

const AgentMessageRow: React.FC<AgentMessageRowProps> = React.memo(
  ({ msg, palette, files, onOpenWikilink, onAskFollowUp, suggestionHandlers }) => {
    const [copied, setCopied] = useState(false);

    if (msg.role === 'user') {
      return (
        <div className="flex justify-end pt-1">
          <div
            className="max-w-[86%] rounded-2xl px-4 py-2.5 text-[13px] leading-[1.6] whitespace-pre-wrap"
            style={{
              backgroundColor: hexWithAlpha(palette.surface, 0.92),
              border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
              color: palette.text,
            }}
          >
            {renderUserTextWithMentions(msg.content, palette.accent, hexWithAlpha(palette.accent, 0.16))}
          </div>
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
            className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[10.5px] font-medium opacity-0 transition-all group-hover:opacity-80 hover:bg-[var(--mf-hover-strong)] hover:!opacity-100"
            style={{ color: copied ? '#10B981' : palette.muted }}
          >
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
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
      </div>
    );
  }
);

AgentMessageRow.displayName = 'AgentMessageRow';

export interface AgentMessageListProps {
  messages: AiMessage[];
  palette: ThemePalette;
  files: FileWithPath[];
  onOpenWikilink: (target: string) => void;
  onAskFollowUp?: (prompt: string) => void;
  suggestionHandlers?: SuggestionCardHandlers;
}

export const AgentMessageList: React.FC<AgentMessageListProps> = React.memo(
  ({ messages, palette, files, onOpenWikilink, onAskFollowUp, suggestionHandlers }) => (
    <>
      {messages.map((msg) => (
        <AgentMessageRow
          key={msg.id}
          msg={msg}
          palette={palette}
          files={files}
          onOpenWikilink={onOpenWikilink}
          onAskFollowUp={onAskFollowUp}
          suggestionHandlers={suggestionHandlers}
        />
      ))}
    </>
  )
);

AgentMessageList.displayName = 'AgentMessageList';
