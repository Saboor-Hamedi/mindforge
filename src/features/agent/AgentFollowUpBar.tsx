/**
 * @file src/features/agent/AgentFollowUpBar.tsx
 * @description Subtle contextual follow-up actions rendered below the latest Mentor reply.
 * Keeps suggestions unboxed and lightweight so the transcript stays airy and readable.
 */
import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

export interface AgentFollowUpBarProps {
  palette: ThemePalette;
  activeFileName?: string | null;
  onSelectPrompt: (prompt: string) => void;
}

export const AgentFollowUpBar: React.FC<AgentFollowUpBarProps> = React.memo(
  ({ palette, activeFileName, onSelectPrompt }) => {
    const actions = [
      {
        label: 'Check dependencies',
        prompt: activeFileName
          ? `Use get_file_imports on ${activeFileName} and explain its dependencies and dependents clearly.`
          : 'Trace the key imports and module dependencies across this project.',
      },
      {
        label: 'Find hotspots',
        prompt: 'Use find_todos_and_hotspots to scan the workspace and summarize the top issues worth fixing first.',
      },
      {
        label: 'Suggest a focused edit',
        prompt: activeFileName
          ? `Suggest one high-impact improvement for ${activeFileName} using suggest_code_change so I can inspect the diff card.`
          : 'Suggest one high-impact improvement using suggest_code_change so I can inspect the diff card.',
      },
    ];

    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-2">
        {actions.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => onSelectPrompt(item.prompt)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
            style={{
              color: hexWithAlpha(palette.muted, 0.92),
              border: `1px solid ${hexWithAlpha(palette.border, 0.48)}`,
            }}
          >
            <span>{item.label}</span>
            <ArrowUpRight className="h-3 w-3 opacity-65" />
          </button>
        ))}
      </div>
    );
  }
);

AgentFollowUpBar.displayName = 'AgentFollowUpBar';
