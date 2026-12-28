/**
 * @file src/features/agent/AgentMessageList.tsx
 * @description Memoized transcript list for the Engineering Mentor. Every completed message
 * bubble is individually memoized so streaming deltas only re-render the single active live
 * bubble without re-parsing prior Markdown messages or lagging editor typing.
 */
import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { AiMessage, FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { MarkdownRenderer } from '../../utils/markdown';

interface AgentMessageRowProps {
  msg: AiMessage;
  palette: ThemePalette;
  files: FileWithPath[];
  onOpenWikilink: (target: string) => void;
}

const AgentMessageRow: React.FC<AgentMessageRowProps> = React.memo(
  ({ msg, palette, files, onOpenWikilink }) => {
    const [copied, setCopied] = useState(false);

    if (msg.role === 'user') {
      return (
        <div className="flex justify-end">
          <div
            className="max-w-[88%] rounded-xl px-3.5 py-2.5 text-[12px] leading-relaxed whitespace-pre-wrap"
            style={{
              backgroundColor: hexWithAlpha(palette.surface, 0.9),
              color: palette.text,
            }}
          >
            {msg.content}
          </div>
        </div>
      );
    }

    return (
      <div className="group space-y-1.5">
        <div className="space-y-1">
          <div className="text-[11px] font-semibold" style={{ color: palette.accent }}>
            Mentor
          </div>
          <div className="text-[12px] leading-relaxed" style={{ color: palette.text }}>
            <MarkdownRenderer
              content={msg.content}
              palette={palette}
              files={files}
              onOpenWikilink={onOpenWikilink}
              fontSize={12}
            />
          </div>
          <div className="flex items-center pt-0.5">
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
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-45 transition-all hover:bg-white/8 hover:opacity-100"
              style={{ color: copied ? '#10B981' : palette.muted }}
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            </button>
          </div>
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
}

export const AgentMessageList: React.FC<AgentMessageListProps> = React.memo(
  ({ messages, palette, files, onOpenWikilink }) => (
    <>
      {messages.map((msg) => (
        <AgentMessageRow
          key={msg.id}
          msg={msg}
          palette={palette}
          files={files}
          onOpenWikilink={onOpenWikilink}
        />
      ))}
    </>
  )
);

AgentMessageList.displayName = 'AgentMessageList';
