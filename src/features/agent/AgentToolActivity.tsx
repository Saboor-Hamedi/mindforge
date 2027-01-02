/**
 * @file src/features/agent/AgentToolActivity.tsx
 * @description Clean, collapsible tool-call trace component for the Engineering Mentor.
 * Replaces crowded inline icon chips with a single quiet summary line and expandable step list.
 */
import React, { useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Database,
  FileCode2,
  FlaskConical,
  Gauge,
  GitCompare,
  Network,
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
  if (l.includes('architect')) return <Network className="h-3 w-3 shrink-0" style={{ color }} />;
  if (l.includes('trace') || l.includes('flow') || l.includes('dep') || l.includes('import')) {
    return <Waypoints className="h-3 w-3 shrink-0" style={{ color }} />;
  }
  if (l.includes('role') || l.includes('definition') || l.includes('brain')) {
    return <BookOpen className="h-3 w-3 shrink-0" style={{ color }} />;
  }
  if (l.includes('complex')) return <Gauge className="h-3 w-3 shrink-0" style={{ color }} />;
  if (l.includes('test map') || l.includes('coverage')) {
    return <FlaskConical className="h-3 w-3 shrink-0" style={{ color }} />;
  }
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
  onStop?: () => void;
}

export const AgentToolActivity: React.FC<AgentToolActivityProps> = React.memo(
  ({ events, loading, palette, onStop }) => {
    const [expanded, setExpanded] = useState(false);

    if (events.length === 0) return null;

    const latest = events[events.length - 1];
    const countLabel = `${events.length} ${events.length === 1 ? 'step' : 'steps'}`;

    return (
      <div
        className="overflow-hidden rounded-[5px]"
        style={{
          backgroundColor: hexWithAlpha(palette.surface, 0.42),
          border: `1px solid ${hexWithAlpha(palette.border, 0.38)}`,
        }}
      >
        <div className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-[11.5px]" style={{ color: palette.muted }}>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left transition-colors hover:opacity-100"
          >
            {loading ? (
              <span
                aria-hidden="true"
                className="mf-thinking-dot h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: palette.accent }}
              />
            ) : (
              toolIcon(latest.detail, palette.accent)
            )}
            <span
              className={`truncate font-medium ${loading ? 'mf-thinking-text' : ''}`}
              style={{ color: hexWithAlpha(palette.text, loading ? 0.92 : 0.84) }}
            >
              {loading ? `Thinking · ${latest.detail}` : 'Checked workspace'}
            </span>
            <span aria-hidden="true" className="opacity-40">
              ·
            </span>
            <span className="shrink-0 tabular-nums opacity-75">{countLabel}</span>
          </button>
          <div className="flex shrink-0 items-center gap-1.5">
            {loading && onStop && (
              <button
                type="button"
                onClick={onStop}
                className="cursor-pointer rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-medium text-rose-400 transition-colors hover:bg-rose-500/15"
              >
                Stop
              </button>
            )}
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-label={expanded ? 'Collapse tool steps' : 'Expand tool steps'}
              className="flex cursor-pointer items-center justify-center rounded-[4px] p-0.5 opacity-65 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
            >
              {expanded ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0" />
              )}
            </button>
          </div>
        </div>

        {loading && (
          <div
            className="mf-thinking-bar"
            style={{
              backgroundColor: hexWithAlpha(palette.border, 0.2),
              color: hexWithAlpha(palette.accent, 0.8),
            }}
          />
        )}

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
