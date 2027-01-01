/**
 * @file src/features/graph/GraphInspectorPanel.tsx
 * @description Floating node inspector card for KnowledgeGraphView showing
 * file metadata, Blast Radius impact toggle, shortest-path finder trigger,
 * folder collapse/expand button, cycle alert, pin toggle, 1-hop / 2-hop
 * switcher, outgoing/incoming relations, and top symbols.
 */
import React from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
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
import { GraphEdgeKind, GraphNode } from './graphTopology';

interface ConnectionItem {
  node: GraphNode;
  relation: string;
  kind: GraphEdgeKind;
}

interface GraphInspectorPanelProps {
  selectedNode: GraphNode;
  isSelectedPinned: boolean;
  isInCycle: boolean;
  isFolderCollapsed: boolean;
  blastMode: boolean;
  blastCount: number;
  isPathStart: boolean;
  hopDepth: 1 | 2;
  outgoing: ConnectionItem[];
  incoming: ConnectionItem[];
  symbols: Array<{ text: string; lineIndex: number }>;
  palette: ThemePalette;
  fontFamily: string;
  onTogglePin: (id: string) => void;
  onToggleBlastMode: () => void;
  onStartPathFromSelected: () => void;
  onToggleCollapseFolder: (folderId: string) => void;
  onClose: () => void;
  onOpenFile: (id: string) => void;
  onSetHopDepth: (depth: 1 | 2) => void;
  onFocusNode: (id: string) => void;
}

export const GraphInspectorPanel: React.FC<GraphInspectorPanelProps> = React.memo(({
  selectedNode,
  isSelectedPinned,
  isInCycle,
  isFolderCollapsed,
  blastMode,
  blastCount,
  isPathStart,
  hopDepth,
  outgoing,
  incoming,
  symbols,
  palette,
  fontFamily,
  onTogglePin,
  onToggleBlastMode,
  onStartPathFromSelected,
  onToggleCollapseFolder,
  onClose,
  onOpenFile,
  onSetHopDepth,
  onFocusNode,
}) => (
  <aside
    className="mf-tooltip-pop absolute top-16 right-4 z-25 flex max-h-[calc(100%-13.5rem)] w-72 flex-col overflow-hidden rounded-xl backdrop-blur-md"
    style={{
      backgroundColor: hexWithAlpha(palette.sidebarBg, 0.94),
      border: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
      boxShadow: `0 20px 44px -12px ${hexWithAlpha('#000000', 0.55)}`,
    }}
  >
    <div
      className="flex items-start justify-between gap-2 px-4 py-3"
      style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.35)}` }}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: selectedNode.color }} />
          <span className="truncate text-[13px] font-semibold" style={{ color: palette.text }}>
            {selectedNode.label}
          </span>
        </div>
        <div
          className="mt-0.5 truncate text-[10.5px]"
          style={{ color: palette.muted, fontFamily: `"${fontFamily}", monospace` }}
        >
          {selectedNode.path}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={() => onTogglePin(selectedNode.id)}
          data-tooltip={isSelectedPinned ? 'Unpin node' : 'Pin node position (Right-click)'}
          className="cursor-pointer rounded p-1 transition-colors hover:bg-[var(--mf-hover)]"
          style={{ color: isSelectedPinned ? '#79C0FF' : palette.muted }}
        >
          {isSelectedPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer rounded p-1 opacity-60 hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>

    <div className="mf-no-scrollbar flex-1 space-y-3.5 overflow-y-auto px-4 py-3 text-xs">
      {isInCycle && (
        <div
          className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-[11px]"
          style={{
            backgroundColor: hexWithAlpha('#F59E0B', 0.12),
            border: `1px solid ${hexWithAlpha('#F59E0B', 0.35)}`,
            color: '#FBBF24',
          }}
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>Part of a circular dependency</span>
        </div>
      )}

      {selectedNode.file && (
        <button
          type="button"
          onClick={() => onOpenFile(selectedNode.file!.id)}
          className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg py-2 text-[11.5px] font-semibold transition-opacity hover:opacity-90"
          style={{ backgroundColor: '#58A6FF', color: '#0D1117' }}
        >
          Open in Editor
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      )}

      {selectedNode.kind === 'folder' && (
        <button
          type="button"
          onClick={() => onToggleCollapseFolder(selectedNode.id)}
          className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.85),
            border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
            color: palette.text,
          }}
        >
          {isFolderCollapsed ? <FolderOpen className="h-3.5 w-3.5" /> : <FolderClosed className="h-3.5 w-3.5" />}
          {isFolderCollapsed
            ? `Expand folder (${selectedNode.collapsedChildCount ?? 0} hidden)`
            : 'Collapse folder'}
        </button>
      )}

      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={onToggleBlastMode}
          className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[10.5px] font-medium transition-colors"
          style={{
            backgroundColor: blastMode ? hexWithAlpha('#F59E0B', 0.18) : hexWithAlpha(palette.bg, 0.6),
            border: `1px solid ${hexWithAlpha(blastMode ? '#F59E0B' : palette.border, 0.45)}`,
            color: blastMode ? '#FBBF24' : palette.text,
          }}
        >
          <Radar className="h-3 w-3 shrink-0" />
          <span className="truncate">{blastMode ? `Impact (${blastCount})` : 'Blast radius'}</span>
        </button>
        <button
          type="button"
          onClick={onStartPathFromSelected}
          className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[10.5px] font-medium transition-colors"
          style={{
            backgroundColor: isPathStart ? hexWithAlpha('#22D3EE', 0.18) : hexWithAlpha(palette.bg, 0.6),
            border: `1px solid ${hexWithAlpha(isPathStart ? '#22D3EE' : palette.border, 0.45)}`,
            color: isPathStart ? '#67E8F9' : palette.text,
          }}
        >
          <Route className="h-3 w-3 shrink-0" />
          <span className="truncate">{isPathStart ? 'Pick target…' : 'Find path'}</span>
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums" style={{ color: palette.muted }}>
        <span>
          {selectedNode.degree} links
          {selectedNode.lineCount !== undefined ? ` · ${selectedNode.lineCount} lines` : ''}
        </span>
        <div
          className="flex items-center rounded-md p-0.5 text-[10px]"
          style={{ backgroundColor: hexWithAlpha(palette.bg, 0.7) }}
        >
          {([1, 2] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => onSetHopDepth(d)}
              className="cursor-pointer rounded px-1.5 py-0.5 font-medium transition-colors"
              style={{
                backgroundColor: hopDepth === d ? hexWithAlpha('#58A6FF', 0.2) : 'transparent',
                color: hopDepth === d ? '#79C0FF' : palette.muted,
              }}
            >
              {d}-hop
            </button>
          ))}
        </div>
      </div>

      {outgoing.length > 0 && (
        <div>
          <div className="mb-1.5 text-[11px] font-medium" style={{ color: palette.muted }}>
            Outgoing ({outgoing.length})
          </div>
          <div className="space-y-1">
            {outgoing.slice(0, 8).map((c, idx) => (
              <button
                key={`${c.node.id}_${idx}`}
                type="button"
                onClick={() => onFocusNode(c.node.id)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-[var(--mf-hover)]"
              >
                <span className="truncate text-[11.5px]" style={{ color: palette.text }}>
                  {c.node.label}
                </span>
                <span className="shrink-0 text-[10px]" style={{ color: palette.muted }}>
                  {c.relation}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {incoming.length > 0 && (
        <div>
          <div className="mb-1.5 text-[11px] font-medium" style={{ color: palette.muted }}>
            Incoming ({incoming.length})
          </div>
          <div className="space-y-1">
            {incoming.slice(0, 8).map((c, idx) => (
              <button
                key={`${c.node.id}_${idx}`}
                type="button"
                onClick={() => onFocusNode(c.node.id)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-[var(--mf-hover)]"
              >
                <span className="truncate text-[11.5px]" style={{ color: palette.text }}>
                  {c.node.label}
                </span>
                <span className="shrink-0 text-[10px]" style={{ color: palette.muted }}>
                  {c.relation}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {symbols.length > 0 && (
        <div>
          <div className="mb-1.5 text-[11px] font-medium" style={{ color: palette.muted }}>
            Symbols
          </div>
          <div className="space-y-1" style={{ fontFamily: `"${fontFamily}", monospace` }}>
            {symbols.map((sym, idx) => (
              <div key={idx} className="flex items-center justify-between text-[11px]">
                <span className="truncate" style={{ color: palette.text }}>
                  {sym.text}
                </span>
                <span className="shrink-0 tabular-nums" style={{ color: palette.muted }}>
                  L{sym.lineIndex + 1}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  </aside>
));
GraphInspectorPanel.displayName = 'GraphInspectorPanel';
