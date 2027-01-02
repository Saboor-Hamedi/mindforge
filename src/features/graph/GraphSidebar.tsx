/**
 * @file src/features/graph/GraphSidebar.tsx
 * @description Slim, bloat-free floating right-side overlay panel inside KnowledgeGraphView.
 * Closed by default so the graph fills the entire canvas; opens cleanly for link layers,
 * focus filters, color modes, export, and the interactive drag-to-pan minimap.
 */
import React, { useCallback, useEffect, useRef } from 'react';
import { Columns2, Maximize2, PanelRightClose } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { GraphColorBy, GraphNodeFilter } from './graphAnalysis';
import { GraphEdgeKind, GraphLayoutMode } from './graphTopology';
import {
  ActionsExportSection,
  FilterAndColorSection,
  LayersDisplaySection,
} from './GraphControlSections';

export type GraphSidebarTab = 'controls' | 'inspect';

export interface GraphSidebarProps {
  projectProfile: { title: string; subtitle: string };
  nodeCount: number;
  edgeCount: number;
  excludedCount: number;
  cycleCount: number;
  hotspotCount: number;
  orphanCount: number;
  collapsedCount: number;
  minimapCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  layoutMode: GraphLayoutMode;
  colorBy: GraphColorBy;
  nodeFilter: GraphNodeFilter;
  availableLayerOrder: GraphEdgeKind[];
  disabledLayers: Set<GraphEdgeKind>;
  flowEnabled: boolean;
  showHulls: boolean;
  hasActiveFileNode: boolean;
  graphSplitOpen?: boolean;
  onToggleGraphSplit?: () => void;
  palette: ThemePalette;
  onCloseSidebar: () => void;
  onSetColorBy: (mode: GraphColorBy) => void;
  onSetNodeFilter: (filter: GraphNodeFilter) => void;
  onExpandAllFolders: () => void;
  onToggleLayer: (kind: GraphEdgeKind) => void;
  onToggleFlow: () => void;
  onToggleHulls: () => void;
  onExportPng: () => void;
  onExportSvg: () => void;
  onMinimapPan: (clientX: number, clientY: number, commit: boolean) => void;
  onFocusActiveFile: () => void;
  onFitCamera: () => void;
  onResetLayout: () => void;
  onSidebarBodyChange?: () => void;
}

export const GraphSidebar: React.FC<GraphSidebarProps> = React.memo(({
  projectProfile,
  nodeCount,
  edgeCount,
  excludedCount,
  cycleCount,
  hotspotCount,
  orphanCount,
  collapsedCount,
  minimapCanvasRef,
  layoutMode,
  colorBy,
  nodeFilter,
  availableLayerOrder,
  disabledLayers,
  flowEnabled,
  showHulls,
  hasActiveFileNode,
  graphSplitOpen = false,
  onToggleGraphSplit,
  palette,
  onCloseSidebar,
  onSetColorBy,
  onSetNodeFilter,
  onExpandAllFolders,
  onToggleLayer,
  onToggleFlow,
  onToggleHulls,
  onExportPng,
  onExportSvg,
  onMinimapPan,
  onFocusActiveFile,
  onFitCamera,
  onResetLayout,
  onSidebarBodyChange,
}) => {
  const minimapDraggingRef = useRef(false);

  useEffect(() => {
    onSidebarBodyChange?.();
  }, [nodeCount, onSidebarBodyChange]);

  const handleMinimapPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      minimapDraggingRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      onMinimapPan(e.clientX, e.clientY, false);
    },
    [onMinimapPan]
  );

  const handleMinimapPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!minimapDraggingRef.current) return;
      e.stopPropagation();
      onMinimapPan(e.clientX, e.clientY, false);
    },
    [onMinimapPan]
  );

  const handleMinimapPointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!minimapDraggingRef.current) return;
      e.stopPropagation();
      minimapDraggingRef.current = false;
      onMinimapPan(e.clientX, e.clientY, true);
    },
    [onMinimapPan]
  );

  return (
    <aside
      aria-label="Graph filters and minimap"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      className="absolute top-3 right-3 bottom-10 z-20 flex w-[212px] max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-[8px]"
      style={{
        backgroundColor: hexWithAlpha(palette.sidebarBg, palette.isLight ? 0.96 : 0.94),
        border: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
        boxShadow: palette.isLight
          ? '0 14px 36px -8px rgba(15, 23, 42, 0.16), 0 4px 12px rgba(15, 23, 42, 0.08)'
          : '0 18px 44px -10px rgba(0, 0, 0, 0.62), 0 4px 14px rgba(0, 0, 0, 0.32)',
        backdropFilter: 'blur(12px)',
        contain: 'layout style',
      }}
    >
      {/* Slim Header */}
      <div
        className="flex shrink-0 items-center justify-between gap-1.5 px-2.5 py-2"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.3)}` }}
      >
        <div className="min-w-0 leading-tight">
          <div className="truncate text-[11px] font-semibold tracking-tight" style={{ color: palette.text }}>
            {projectProfile.title}
          </div>
          <div className="truncate font-mono text-[9.5px] tabular-nums" style={{ color: palette.muted }}>
            {nodeCount} nodes · {edgeCount} links{excludedCount > 0 ? ` · ${excludedCount} hidden` : ''}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {onToggleGraphSplit && (
            <button
              type="button"
              onClick={onToggleGraphSplit}
              data-tooltip={graphSplitOpen ? 'Close side-by-side editor' : 'Split with editor'}
              className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--mf-hover)]"
              style={{
                backgroundColor: graphSplitOpen ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                color: graphSplitOpen ? palette.accent : palette.muted,
              }}
            >
              <Columns2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onCloseSidebar}
            data-tooltip="Close panel"
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: palette.muted }}
          >
            <PanelRightClose className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="mf-no-scrollbar min-h-0 flex-1 space-y-3.5 overflow-y-auto px-2.5 py-2.5">
        <LayersDisplaySection
          availableLayerOrder={availableLayerOrder}
          disabledLayers={disabledLayers}
          layoutMode={layoutMode}
          flowEnabled={flowEnabled}
          showHulls={showHulls}
          collapsedCount={collapsedCount}
          palette={palette}
          onToggleLayer={onToggleLayer}
          onToggleFlow={onToggleFlow}
          onToggleHulls={onToggleHulls}
          onExpandAllFolders={onExpandAllFolders}
        />

        <div style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.24)}` }} />

        <FilterAndColorSection
          nodeFilter={nodeFilter}
          colorBy={colorBy}
          hotspotCount={hotspotCount}
          orphanCount={orphanCount}
          cycleCount={cycleCount}
          palette={palette}
          onSetNodeFilter={onSetNodeFilter}
          onSetColorBy={onSetColorBy}
        />

        <div style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.24)}` }} />

        <ActionsExportSection
          hasActiveFileNode={hasActiveFileNode}
          palette={palette}
          onFocusActiveFile={onFocusActiveFile}
          onResetLayout={onResetLayout}
          onExportPng={onExportPng}
          onExportSvg={onExportSvg}
        />
      </div>

      {/* Always-Mounted Interactive Minimap */}
      {nodeCount > 0 && (
        <div
          className="shrink-0 px-2.5 pt-2 pb-2.5"
          style={{
            borderTop: `1px solid ${hexWithAlpha(palette.border, 0.32)}`,
            backgroundColor: hexWithAlpha(palette.bg, 0.4),
          }}
        >
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[9.5px] font-semibold tracking-wider uppercase" style={{ color: palette.muted }}>
              Minimap
            </span>
            <button
              type="button"
              onClick={onFitCamera}
              data-tooltip="Fit entire graph"
              data-shortcut="F"
              className="flex h-4 w-4 cursor-pointer items-center justify-center rounded-[3px] transition-colors hover:bg-[var(--mf-hover)]"
              style={{ color: palette.muted }}
            >
              <Maximize2 className="h-2.5 w-2.5" />
            </button>
          </div>
          <div
            className="overflow-hidden rounded-[5px]"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.86),
              border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
            }}
          >
            <canvas
              ref={minimapCanvasRef}
              onPointerDown={handleMinimapPointerDown}
              onPointerMove={handleMinimapPointerMove}
              onPointerUp={handleMinimapPointerUp}
              onPointerCancel={handleMinimapPointerUp}
              data-tooltip="Click or drag to pan"
              className="block h-[84px] w-full cursor-crosshair touch-none"
            />
          </div>
        </div>
      )}
    </aside>
  );
});
GraphSidebar.displayName = 'GraphSidebar';
