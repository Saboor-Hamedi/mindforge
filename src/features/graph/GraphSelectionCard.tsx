/**
 * @file src/features/graph/GraphSelectionCard.tsx
 * @description Sleek, compact floating bottom-left node card shown whenever a node
 * is selected on the Knowledge Graph canvas. Lets users surf upstream ("Used by")
 * and downstream ("Uses") links directly with smooth camera glides, trace Impact
 * (blast radius), find shortest Paths, or jump straight to the source file.
 */
import React from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  EyeOff,
  FolderClosed,
  FolderOpen,
  Pin,
  PinOff,
  Radar,
  Route,
  X,
} from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { GraphNode } from './graphTopology';
import { ConnectionItem } from './GraphInspectorSection';

interface GraphSelectionCardProps {
  node: GraphNode;
  isPinned: boolean;
  isInCycle: boolean;
  isFolderCollapsed: boolean;
  blastMode: boolean;
  blastCount: number;
  isPathStart: boolean;
  incoming: ConnectionItem[];
  outgoing: ConnectionItem[];
  palette: ThemePalette;
  fontFamily: string;
  onOpenFile: (id: string) => void;
  onFocusNode: (id: string) => void;
  onTogglePin: (id: string) => void;
  onToggleBlastMode: () => void;
  onStartPath: () => void;
  onToggleCollapseFolder: (folderId: string) => void;
  onExcludePath?: (relPath: string) => void;
  onClose: () => void;
}

export const GraphSelectionCard: React.FC<GraphSelectionCardProps> = React.memo(({
  node,
  isPinned,
  isInCycle,
  isFolderCollapsed,
  blastMode,
  blastCount,
  isPathStart,
  incoming,
  outgoing,
  palette,
  fontFamily,
  onOpenFile,
  onFocusNode,
  onTogglePin,
  onToggleBlastMode,
  onStartPath,
  onToggleCollapseFolder,
  onExcludePath,
  onClose,
}) => {
  const amber = palette.isLight ? '#B45309' : '#FBBF24';
  const sky = palette.isLight ? '#0369A1' : '#38BDF8';
  const cyan = palette.isLight ? '#0E7490' : '#67E8F9';

  return (
    <div
      aria-label={`Selected node ${node.label}`}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      className="absolute bottom-3 left-3 z-20 flex max-h-[340px] w-[268px] max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-[8px]"
      style={{
        backgroundColor: hexWithAlpha(palette.sidebarBg, palette.isLight ? 0.96 : 0.94),
        border: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
        boxShadow: palette.isLight
          ? '0 12px 32px -8px rgba(15, 23, 42, 0.16), 0 2px 8px rgba(15, 23, 42, 0.08)'
          : '0 16px 40px -10px rgba(0, 0, 0, 0.6), 0 2px 10px rgba(0, 0, 0, 0.35)',
        backdropFilter: 'blur(12px)',
      }}
    >
      {/* Header */}
      <div
        className="flex shrink-0 items-start justify-between gap-2 px-3 pt-2.5 pb-2"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.3)}` }}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: node.color }} />
            <span className="truncate text-[12.5px] font-semibold tracking-tight" style={{ color: palette.text }}>
              {node.label}
            </span>
          </div>
          <div
            className="mt-0.5 truncate text-[10px]"
            style={{ color: palette.muted, fontFamily: `"${fontFamily}", monospace` }}
          >
            {node.path}
          </div>
          <div className="mt-1 flex items-center gap-1.5 font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
            <span style={{ color: incoming.length > 0 ? amber : palette.muted }}>{incoming.length} in</span>
            <span aria-hidden="true">·</span>
            <span style={{ color: outgoing.length > 0 ? sky : palette.muted }}>{outgoing.length} out</span>
            {node.lineCount !== undefined && (
              <>
                <span aria-hidden="true">·</span>
                <span>{node.lineCount}L</span>
              </>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {onExcludePath && node.path && (
            <button
              type="button"
              onClick={() => {
                onExcludePath(node.path);
                onClose();
              }}
              data-tooltip="Hide from graph"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <EyeOff className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            data-tooltip="Clear selection"
            data-shortcut="Esc"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] opacity-70 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Quick actions */}
      <div
        className="flex shrink-0 items-center gap-1 px-2.5 py-1.5 text-[10.5px]"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.24)}` }}
      >
        {node.file && (
          <button
            type="button"
            onClick={() => onOpenFile(node.file!.id)}
            className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
            style={{ backgroundColor: palette.accent, color: palette.isLight ? '#FFFFFF' : '#0D1117' }}
          >
            <span>Open</span>
            <ArrowUpRight className="h-3 w-3 shrink-0" />
          </button>
        )}
        {node.kind === 'folder' && (
          <button
            type="button"
            onClick={() => onToggleCollapseFolder(node.id)}
            className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.55),
              border: `1px solid ${hexWithAlpha(palette.border, 0.36)}`,
              color: palette.text,
            }}
          >
            {isFolderCollapsed ? <FolderOpen className="h-3 w-3 shrink-0" /> : <FolderClosed className="h-3 w-3 shrink-0" />}
            <span>{isFolderCollapsed ? 'Expand' : 'Fold'}</span>
          </button>
        )}
        <button
          type="button"
          onClick={onToggleBlastMode}
          data-tooltip="Trace everything affected if this changes"
          className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
          style={{
            backgroundColor: blastMode ? hexWithAlpha('#F59E0B', 0.16) : hexWithAlpha(palette.bg, 0.5),
            border: `1px solid ${hexWithAlpha(blastMode ? '#F59E0B' : palette.border, 0.36)}`,
            color: blastMode ? amber : palette.text,
          }}
        >
          <Radar className="h-3 w-3 shrink-0" />
          <span>{blastMode ? blastCount : 'Impact'}</span>
        </button>
        <button
          type="button"
          onClick={onStartPath}
          data-tooltip="Find shortest path to another node"
          className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
          style={{
            backgroundColor: isPathStart ? hexWithAlpha('#0891B2', 0.16) : hexWithAlpha(palette.bg, 0.5),
            border: `1px solid ${hexWithAlpha(isPathStart ? '#0891B2' : palette.border, 0.36)}`,
            color: isPathStart ? cyan : palette.text,
          }}
        >
          <Route className="h-3 w-3 shrink-0" />
          <span>{isPathStart ? 'Target…' : 'Path'}</span>
        </button>
        <button
          type="button"
          onClick={() => onTogglePin(node.id)}
          data-tooltip={isPinned ? 'Unpin node' : 'Pin position'}
          className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[5px] transition-colors hover:bg-[var(--mf-hover)]"
          style={{
            backgroundColor: isPinned ? hexWithAlpha(palette.accent, 0.16) : hexWithAlpha(palette.bg, 0.5),
            border: `1px solid ${hexWithAlpha(isPinned ? palette.accent : palette.border, 0.36)}`,
            color: isPinned ? palette.accent : palette.muted,
          }}
        >
          {isPinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
        </button>
      </div>

      {isInCycle && (
        <div
          className="mx-2.5 mt-2 flex shrink-0 items-center gap-1.5 rounded-[5px] px-2 py-1 text-[10.5px]"
          style={{
            backgroundColor: hexWithAlpha('#F59E0B', 0.12),
            border: `1px solid ${hexWithAlpha('#F59E0B', 0.32)}`,
            color: amber,
          }}
        >
          <AlertTriangle className="h-3 w-3 shrink-0" />
          <span>Part of a circular dependency</span>
        </div>
      )}

      {/* Clickable neighbor surfer */}
      {(incoming.length > 0 || outgoing.length > 0) && (
        <div className="mf-no-scrollbar min-h-0 flex-1 space-y-2 overflow-y-auto px-2.5 py-2">
          {incoming.length > 0 && (
            <div>
              <div className="mb-1 flex items-center gap-1.5 text-[9.5px] font-semibold tracking-wider uppercase" style={{ color: amber }}>
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: amber }} />
                <span>Used by ({incoming.length})</span>
              </div>
              <div className="space-y-0.5">
                {incoming.slice(0, 8).map((c, idx) => (
                  <button
                    key={`in_${c.node.id}_${idx}`}
                    type="button"
                    onClick={() => onFocusNode(c.node.id)}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[4px] px-1.5 py-1 text-left transition-colors hover:bg-[var(--mf-hover)]"
                  >
                    <span className="truncate text-[11px]" style={{ color: palette.text }}>
                      {c.node.label}
                    </span>
                    <span className="shrink-0 font-mono text-[9.5px]" style={{ color: palette.muted }}>
                      {c.kind}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {outgoing.length > 0 && (
            <div>
              <div className="mb-1 flex items-center gap-1.5 text-[9.5px] font-semibold tracking-wider uppercase" style={{ color: sky }}>
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: sky }} />
                <span>Uses ({outgoing.length})</span>
              </div>
              <div className="space-y-0.5">
                {outgoing.slice(0, 8).map((c, idx) => (
                  <button
                    key={`out_${c.node.id}_${idx}`}
                    type="button"
                    onClick={() => onFocusNode(c.node.id)}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[4px] px-1.5 py-1 text-left transition-colors hover:bg-[var(--mf-hover)]"
                  >
                    <span className="truncate text-[11px]" style={{ color: palette.text }}>
                      {c.node.label}
                    </span>
                    <span className="shrink-0 font-mono text-[9.5px]" style={{ color: palette.muted }}>
                      {c.kind}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
});
GraphSelectionCard.displayName = 'GraphSelectionCard';
