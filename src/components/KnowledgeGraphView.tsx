import React, { useMemo, useState } from 'react';
import { ArrowLeft, GitFork, Link2 } from 'lucide-react';
import { FileWithPath, ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { extractFileWikilinks, getLanguageBadge, resolveFileWikilink } from '../utils/workspace';

interface KnowledgeGraphViewProps {
  files: FileWithPath[];
  activeFileId: string | null;
  palette: ThemePalette;
  fontFamily: string;
  onOpenFile: (id: string) => void;
  onClose: () => void;
}

export const KnowledgeGraphView: React.FC<KnowledgeGraphViewProps> = ({
  files,
  activeFileId,
  palette,
  fontFamily,
  onOpenFile,
  onClose,
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const { nodes, edges } = useMemo(() => {
    const cx = 420;
    const cy = 260;
    const rx = 310;
    const ry = 185;
    const placed = files.map((file, idx) => {
      const angle = (idx / Math.max(1, files.length)) * Math.PI * 2 - Math.PI / 2;
      return {
        file,
        x: cx + Math.cos(angle) * rx,
        y: cy + Math.sin(angle) * ry,
        badge: getLanguageBadge(file.language),
      };
    });

    const byId = new Map(placed.map((p) => [p.file.id, p]));
    const edgeList: Array<{ fromId: string; toId: string; inComment: boolean }> = [];
    const seen = new Set<string>();

    for (const file of files) {
      const links = extractFileWikilinks(file.content, file.language, true);
      for (const l of links) {
        const target = resolveFileWikilink(l.target, files);
        if (target && target.id !== file.id) {
          const key = `${file.id}->${target.id}`;
          if (!seen.has(key)) {
            seen.add(key);
            edgeList.push({ fromId: file.id, toId: target.id, inComment: l.inComment });
          }
        }
      }
    }
    return { nodes: placed, edges: edgeList.filter((e) => byId.has(e.fromId) && byId.has(e.toId)) };
  }, [files]);

  const byId = useMemo(() => new Map(nodes.map((n) => [n.file.id, n])), [nodes]);
  const hoveredNode = hoveredId ? byId.get(hoveredId) : null;

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{ backgroundColor: palette.bg, fontFamily: `"${fontFamily}", monospace` }}
    >
      <div
        className="flex items-center justify-between px-6 py-3.5"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.75)}` }}
      >
        <div className="flex items-center gap-3">
          <GitFork className="h-4 w-4" style={{ color: palette.accent }} />
          <div>
            <h1 className="text-sm font-semibold" style={{ color: palette.text }}>
              Code ↔ Docs Knowledge Graph
            </h1>
            <div className="text-[11px] tabular-nums" style={{ color: palette.muted }}>
              {nodes.length} files · {edges.length} bi-directional links ({edges.filter((e) => e.inComment).length} from code comments)
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex cursor-pointer items-center gap-1.5 rounded px-3 py-1.5 text-xs whitespace-nowrap"
          style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Editor
        </button>
      </div>

      <div className="relative flex flex-1 items-center justify-center overflow-auto p-4">
        <svg viewBox="0 0 840 520" className="h-full max-h-[560px] w-full max-w-[900px]">
          <defs>
            <marker id="mf-arrow" viewBox="0 0 10 10" refX="22" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill={palette.accent} opacity="0.75" />
            </marker>
          </defs>

          {edges.map((edge, idx) => {
            const from = byId.get(edge.fromId);
            const to = byId.get(edge.toId);
            if (!from || !to) return null;
            const highlighted = hoveredId === edge.fromId || hoveredId === edge.toId;
            return (
              <line
                key={idx}
                x1={from.x}
                y1={from.y}
                x2={to.x}
                y2={to.y}
                stroke={edge.inComment ? palette.accent : palette.highlight}
                strokeWidth={highlighted ? 2.2 : 1.2}
                strokeDasharray={edge.inComment ? undefined : '4 3'}
                opacity={hoveredId ? (highlighted ? 0.95 : 0.16) : 0.48}
                markerEnd="url(#mf-arrow)"
              />
            );
          })}

          {nodes.map((node) => {
            const isHovered = hoveredId === node.file.id;
            const isActive = activeFileId === node.file.id;
            return (
              <g
                key={node.file.id}
                transform={`translate(${node.x}, ${node.y})`}
                onMouseEnter={() => setHoveredId(node.file.id)}
                onMouseLeave={() => setHoveredId(null)}
                onClick={() => onOpenFile(node.file.id)}
                className="cursor-pointer"
              >
                <circle
                  r={isHovered ? 20 : 16}
                  fill={palette.surface}
                  stroke={isHovered || isActive ? palette.accent : node.badge.color}
                  strokeWidth={isHovered || isActive ? 2.5 : 1.6}
                />
                <text
                  textAnchor="middle"
                  dy="0.35em"
                  fontSize="9"
                  fontWeight="700"
                  fill={node.badge.color}
                >
                  {node.badge.short}
                </text>
                <text
                  textAnchor="middle"
                  y="30"
                  fontSize="11"
                  fill={isHovered || isActive ? palette.text : palette.muted}
                >
                  {node.file.name}
                </text>
              </g>
            );
          })}
        </svg>

        {hoveredNode && (
          <div
            className="pointer-events-none absolute right-6 bottom-6 w-72 rounded-lg p-3.5 text-xs shadow-xl"
            style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}
          >
            <div className="flex items-center gap-1.5 font-semibold" style={{ color: palette.accent }}>
              <Link2 className="h-3.5 w-3.5" />
              <span className="truncate">{hoveredNode.file.path}</span>
            </div>
            <div className="mt-1 text-[11px]" style={{ color: palette.muted }}>
              Click node to open directly in editor. Solid lines indicate code-comment wikilinks; dashed lines indicate Markdown wikilinks.
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
