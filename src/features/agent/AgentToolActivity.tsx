/**
 * @file src/features/agent/AgentToolActivity.tsx
 * @description Clean, collapsible tool-call trace component for the Engineering Mentor.
 * Replaces crowded inline icon chips with a single quiet summary line and expandable step list.
 */
import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Database,
  FileCode2,
  GitCompare,
  Loader2,
  Search,
  Sparkles,
  Stethoscope,
  Waypoints,
} from 'lucide-react';
import type { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';

export interface AgentToolEvent {
  name?: string;
  detail: string;
}

function toolIcon(label: string, color: string) {
  const l = label.toLowerCase();
  if (l.includes('sql') || l.includes('schema')) return <Database className="h-3 w-3 shrink-0" style={{ color }} />;
  if (l.includes('dep') || l.includes('import')) return <Waypoints className="h-3 w-3 shrink-0" style={{ color }} />;
  if (l.includes('compare')) return <GitCompare className="h-3 w-3 shrink-0" style={{ color }} />;
  if (l.includes('diagnos') || l.includes('hotspot')) {
    return <Stethoscope className="h-3 w-3 shrink-0" style={{ color }} />;
  }
  if (l.includes('search') || l.includes('usage') || l.includes('list')) {
    return <Search className="h-3 w-3 shrink-0" style={{ color }} />;
  }
  if (l.includes('suggest')) return <Sparkles className="h-3 w-3 shrink-0" style={{ color }} />;
  return <FileCode2 className="h-3 w-3 shrink-0" style={{ color }} />;
}

export interface AgentToolActivityProps {
  events: AgentToolEvent[];
  loading: boolean;
  palette: ThemePalette;
}

export const AgentToolActivity: React.FC<AgentToolActivityProps> = React.memo(
  ({ events, loading, palette }) => {
    const [expanded, setExpanded] = useState(false);

    if (events.length === 0) return null;

    const latest = events[events.length - 1];
    const countLabel = `${events.length} ${events.length === 1 ? 'step' : 'steps'}`;

    return (
      <div
        className="overflow-hidden rounded-lg"
        style={{
          backgroundColor: hexWithAlpha(palette.surface, 0.48),
          border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
        }}
      >
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-[11.5px] transition-colors hover:bg-[var(--mf-hover)]"
          style={{ color: palette.muted }}
        >
          <span className="flex min-w-0 items-center gap-2">
            {loading ? (
              <Loader2 className="h-3 w-3 shrink-0 animate-spin" style={{ color: palette.accent }} />
            ) : (
              toolIcon(latest.detail, palette.accent)
            )}
            <span className="truncate font-medium" style={{ color: hexWithAlpha(palette.text, 0.85) }}>
              {loading ? latest.detail : `Checked workspace`}
            </span>
            <span aria-hidden="true" className="opacity-45">
              ·
            </span>
            <span className="shrink-0 tabular-nums opacity-80">{countLabel}</span>
          </span>
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-65" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-65" />
          )}
        </button>

        {expanded && (
          <div
            className="space-y-1 px-3 py-2"
            style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.35)}` }}
          >
            {events.map((evt, idx) => (
              <div
                key={`${evt.detail}_${idx}`}
                className="flex items-center gap-2 font-mono text-[10.5px] leading-relaxed"
                style={{ color: hexWithAlpha(palette.muted, 0.92) }}
              >
                {toolIcon(evt.detail, hexWithAlpha(palette.accent, 0.85))}
                <span className="truncate">{evt.detail}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }
);

AgentToolActivity.displayName = 'AgentToolActivity';
