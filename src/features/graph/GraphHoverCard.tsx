/**
 * @file src/features/graph/GraphHoverCard.tsx
 * @description Floating hover preview card for KnowledgeGraphView with live code
 * peek, git status badge, circular dependency alert, folded folder count,
 * in/out counts, top connections, and quick interaction hints.
 */
import React from 'react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { getLanguageBadge } from '../../utils/workspace';
import { EDGE_COLORS, GraphEdgeKind, GraphNode } from './graphTopology';

export interface HoverRelationSummary {
  label: string;
  relation: string;
  direction: 'out' | 'in';
  kind: GraphEdgeKind;
}

interface GraphHoverCardProps {
  cardRef: React.RefObject<HTMLDivElement | null>;
  node: GraphNode;
  displayColor: string;
  isPinned: boolean;
  isInCycle: boolean;
  gitStatus?: 'M' | 'A' | 'D' | 'U' | null;
  codePeek: string[];
  relations: HoverRelationSummary[];
  palette: ThemePalette;
  fontFamily: string;
}

export const GraphHoverCard: React.FC<GraphHoverCardProps> = React.memo(({
  cardRef,
  node,
  displayColor,
  isPinned,
  isInCycle,
  gitStatus,
  codePeek,
  relations,
  palette,
  fontFamily,
}) => {
  const badge = node.language ? getLanguageBadge(node.language) : null;
  const kindLabel =
    node.kind === 'folder'
      ? node.collapsedChildCount
        ? `Folded · ${node.collapsedChildCount}`
        : 'Folder'
      : node.kind === 'table'
        ? 'SQL Table'
        : badge?.short ?? 'File';

  const gitColor =
    gitStatus === 'M' ? '#FBBF24' : gitStatus === 'A' || gitStatus === 'U' ? '#34D399' : '#FB7185';
  const gitLabel =
    gitStatus === 'M' ? 'Modified' : gitStatus === 'A' ? 'Staged' : gitStatus === 'U' ? 'Untracked' : gitStatus === 'D' ? 'Deleted' : '';

  return (
    <div
      ref={cardRef}
      className="pointer-events-none fixed top-0 left-0 z-30 w-72 rounded-xl px-3.5 py-2.5 backdrop-blur-md transition-opacity duration-100"
      style={{
        backgroundColor: hexWithAlpha(palette.sidebarBg, 0.96),
        border: `1px solid ${hexWithAlpha(isInCycle ? '#F59E0B' : displayColor, 0.45)}`,
        boxShadow: `0 16px 36px -10px ${hexWithAlpha('#000000', 0.65)}`,
        opacity: 0,
        willChange: 'transform',
      }}
    >
      <div className="flex items-center gap-2">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: displayColor }} />
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold" style={{ color: palette.text }}>
          {node.label}
        </span>
        <span
          className="shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide"
          style={{
            backgroundColor: hexWithAlpha(displayColor, 0.16),
            color: displayColor,
          }}
        >
          {kindLabel}
        </span>
      </div>

      <div
        className="mt-1 truncate text-[10px]"
        style={{ color: palette.muted, fontFamily: `"${fontFamily}", monospace` }}
      >
        {node.path}
      </div>

      <div
        className="mt-2 flex flex-wrap items-center gap-2 text-[10.5px] tabular-nums"
        style={{ color: palette.muted }}
      >
        <span>
          <strong style={{ color: palette.text }}>{node.inDegree}</strong> in
        </span>
        <span>
          <strong style={{ color: palette.text }}>{node.outDegree}</strong> out
        </span>
        {node.lineCount !== undefined && (
          <span>
            <strong style={{ color: palette.text }}>{node.lineCount}</strong> lines
          </span>
        )}
        {gitStatus && (
          <span
            className="rounded px-1.5 py-0.5 text-[9.5px] font-semibold"
            style={{ backgroundColor: hexWithAlpha(gitColor, 0.16), color: gitColor }}
          >
            {gitLabel}
          </span>
        )}
        {isInCycle && (
          <span
            className="rounded px-1.5 py-0.5 text-[9.5px] font-semibold"
            style={{ backgroundColor: hexWithAlpha('#F59E0B', 0.16), color: '#FBBF24' }}
          >
            Cycle
          </span>
        )}
        {isPinned && (
          <span className="ml-auto font-medium" style={{ color: '#79C0FF' }}>
            Pinned
          </span>
        )}
      </div>

      {codePeek.length > 0 && (
        <pre
          className="mt-2 overflow-hidden rounded-lg px-2 py-1.5 text-[9.5px] leading-[1.45]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.78),
            border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
            color: hexWithAlpha(palette.text, 0.88),
            fontFamily: `"${fontFamily}", monospace`,
          }}
        >
          {codePeek.join('\n')}
        </pre>
      )}

      {relations.length > 0 && (
        <div
          className="mt-2 space-y-1 pt-2"
          style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.45)}` }}
        >
          {relations.map((rel, idx) => {
            const [r, g, b] = EDGE_COLORS[rel.kind];
            const dot = `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
            return (
              <div key={idx} className="flex items-center gap-1.5 text-[10.5px]">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: dot }} />
                <span className="shrink-0 text-[10px]" style={{ color: palette.muted }}>
                  {rel.direction === 'out' ? '→' : '←'}
                </span>
                <span className="min-w-0 flex-1 truncate font-medium" style={{ color: palette.text }}>
                  {rel.label}
                </span>
                <span className="max-w-[82px] shrink-0 truncate text-[9.5px]" style={{ color: palette.muted }}>
                  {rel.relation}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-2 text-[9.5px]" style={{ color: hexWithAlpha(palette.muted, 0.85) }}>
        {node.kind === 'folder'
          ? 'Double-click to fold/expand · Drag to move'
          : 'Click to open · Shift+Click for path · Right-click to pin'}
      </div>
    </div>
  );
});
GraphHoverCard.displayName = 'GraphHoverCard';
