/**
 * @file src/features/graph/GraphInspectorSection.tsx
 * @description Strictly memoized node inspector section for the floating GraphSidebar,
 * including direct "Hide from Graph & Search" exclusion support.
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
import { GraphEdgeKind, GraphNode } from './graphTopology';
import { SectionLabel } from './GraphControlSections';

export interface ConnectionItem {
  node: GraphNode;
  relation: string;
  kind: GraphEdgeKind;
}

interface NodeInspectorSectionProps {
  selectedNode: GraphNode | null;
  isSelectedPinned: boolean;
  isInCycle: boolean;
  isFolderCollapsed: boolean;
  blastMode: boolean;
  blastCount: number;
  isPathStart: boolean;
  outgoing: ConnectionItem[];
  incoming: ConnectionItem[];
  symbols: Array<{ text: string; lineIndex: number }>;
  palette: ThemePalette;
  fontFamily: string;
  onTogglePin: (id: string) => void;
  onToggleBlastMode: () => void;
  onStartPathFromSelected: () => void;
  onToggleCollapseFolder: (folderId: string) => void;
  onClearSelection: () => void;
  onOpenFile: (id: string) => void;
  onFocusNode: (id: string) => void;
  onExcludePath?: (relPath: string) => void;
}

export const NodeInspectorSection = React.memo<NodeInspectorSectionProps>(({
  selectedNode,
  isSelectedPinned,
  isInCycle,
  isFolderCollapsed,
  blastMode,
  blastCount,
  isPathStart,
  outgoing,
  incoming,
  symbols,
  palette,
  fontFamily,
  onTogglePin,
  onToggleBlastMode,
  onStartPathFromSelected,
  onToggleCollapseFolder,
  onClearSelection,
  onOpenFile,
  onFocusNode,
  onExcludePath,
}) => {
  if (!selectedNode) {
    return (
      <div className="py-8 text-center">
        <div className="text-[12px] font-medium" style={{ color: palette.text }}>
          No node selected
        </div>
        <p className="mt-1 text-[11px] leading-relaxed" style={{ color: palette.muted }}>
          Click a file node to open its tab after the graph and inspect its links here. Right-click any node for quick actions.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3.5 text-xs">
      <div className="flex items-start justify-between gap-2">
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
            data-tooltip={isSelectedPinned ? 'Unpin node' : 'Pin position'}
            className="cursor-pointer rounded-[4px] p-1 transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: isSelectedPinned ? palette.accent : palette.muted }}
          >
            {isSelectedPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClearSelection}
            data-tooltip="Clear selection"
            className="cursor-pointer rounded-[4px] p-1 opacity-70 transition-opacity hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2 font-mono text-[10.5px] tabular-nums" style={{ color: palette.muted }}>
        <span>{selectedNode.inDegree} in</span>
        <span aria-hidden="true">·</span>
        <span>{selectedNode.outDegree} out</span>
        {selectedNode.lineCount !== undefined && (
          <>
            <span aria-hidden="true">·</span>
            <span>{selectedNode.lineCount} lines</span>
          </>
        )}
      </div>

      {isInCycle && (
        <div
          className="flex items-center gap-2 rounded-[5px] px-2.5 py-1.5 text-[11px]"
          style={{
            backgroundColor: hexWithAlpha('#F59E0B', 0.12),
            border: `1px solid ${hexWithAlpha('#F59E0B', 0.36)}`,
            color: palette.isLight ? '#B45309' : '#FBBF24',
          }}
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>In circular dependency</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-1 text-[10.5px]">
        {selectedNode.file && (
          <button
            type="button"
            onClick={() => onOpenFile(selectedNode.file!.id)}
            className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
            style={{ backgroundColor: palette.accent, color: palette.isLight ? '#FFFFFF' : '#0D1117' }}
          >
            <span className="truncate">Open Tab</span>
            <ArrowUpRight className="h-3 w-3 shrink-0" />
          </button>
        )}
        {selectedNode.kind === 'folder' && (
          <button
            type="button"
            onClick={() => onToggleCollapseFolder(selectedNode.id)}
            className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
            style={{
              backgroundColor: hexWithAlpha(palette.surface, 0.85),
              border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
              color: palette.text,
            }}
          >
            {isFolderCollapsed ? <FolderOpen className="h-3 w-3 shrink-0" /> : <FolderClosed className="h-3 w-3 shrink-0" />}
            <span className="truncate">{isFolderCollapsed ? `Expand (${selectedNode.collapsedChildCount ?? 0})` : 'Collapse'}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => onTogglePin(selectedNode.id)}
          className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
          style={{
            backgroundColor: isSelectedPinned ? hexWithAlpha(palette.accent, 0.16) : hexWithAlpha(palette.bg, 0.58),
            border: `1px solid ${hexWithAlpha(isSelectedPinned ? palette.accent : palette.border, 0.42)}`,
            color: isSelectedPinned ? palette.accent : palette.text,
          }}
        >
          {isSelectedPinned ? <PinOff className="h-3 w-3 shrink-0" /> : <Pin className="h-3 w-3 shrink-0" />}
          <span>{isSelectedPinned ? 'Unpin' : 'Pin'}</span>
        </button>
        <button
          type="button"
          onClick={onToggleBlastMode}
          className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors"
          style={{
            backgroundColor: blastMode ? hexWithAlpha('#F59E0B', 0.16) : hexWithAlpha(palette.bg, 0.58),
            border: `1px solid ${hexWithAlpha(blastMode ? '#F59E0B' : palette.border, 0.42)}`,
            color: blastMode ? (palette.isLight ? '#B45309' : '#FBBF24') : palette.text,
          }}
        >
          <Radar className="h-3 w-3 shrink-0" />
          <span className="truncate">{blastMode ? `Impact (${blastCount})` : 'Blast'}</span>
        </button>
        <button
          type="button"
          onClick={onStartPathFromSelected}
          className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors"
          style={{
            backgroundColor: isPathStart ? hexWithAlpha('#0891B2', 0.16) : hexWithAlpha(palette.bg, 0.58),
            border: `1px solid ${hexWithAlpha(isPathStart ? '#0891B2' : palette.border, 0.42)}`,
            color: isPathStart ? (palette.isLight ? '#0E7490' : '#67E8F9') : palette.text,
          }}
        >
          <Route className="h-3 w-3 shrink-0" />
          <span className="truncate">{isPathStart ? 'Target…' : 'Path'}</span>
        </button>
        {onExcludePath && selectedNode.path && (
          <button
            type="button"
            onClick={() => {
              onExcludePath(selectedNode.path);
              onClearSelection();
            }}
            className="col-span-2 flex cursor-pointer items-center justify-center gap-1.5 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.55),
              border: `1px solid ${hexWithAlpha(palette.border, 0.36)}`,
              color: palette.muted,
            }}
          >
            <EyeOff className="h-3 w-3 shrink-0" />
            <span>Hide from Graph & Search</span>
          </button>
        )}
      </div>

      {outgoing.length > 0 && (
        <div>
          <SectionLabel title={`Outgoing (${outgoing.length})`} palette={palette} />
          <div className="space-y-0.5">
            {outgoing.slice(0, 10).map((c, idx) => (
              <button
                key={`${c.node.id}_${idx}`}
                type="button"
                onClick={() => onFocusNode(c.node.id)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[4px] px-2 py-1 text-left transition-colors hover:bg-[var(--mf-hover)]"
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
          <SectionLabel title={`Incoming (${incoming.length})`} palette={palette} />
          <div className="space-y-0.5">
            {incoming.slice(0, 10).map((c, idx) => (
              <button
                key={`${c.node.id}_${idx}`}
                type="button"
                onClick={() => onFocusNode(c.node.id)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[4px] px-2 py-1 text-left transition-colors hover:bg-[var(--mf-hover)]"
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
          <SectionLabel title="Symbols" palette={palette} />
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
  );
});
NodeInspectorSection.displayName = 'NodeInspectorSection';
