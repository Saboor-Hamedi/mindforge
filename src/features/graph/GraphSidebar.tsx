/**
 * @file src/features/graph/GraphSidebar.tsx
 * @description Compact floating right-side overlay panel inside KnowledgeGraphView.
 * Uses absolute positioning so opening or closing NEVER pushes or resizes the graph
 * canvas, arranges all controls in clean two-column grids, and pins the interactive
 * drag-to-pan minimap at the very bottom across both Controls and Inspect tabs.
 */
import React, { useCallback, useEffect, useRef } from 'react';
import { ArrowLeft, ArrowUpRight, Columns2, Maximize2, PanelRightClose } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { GraphColorBy, GraphNodeFilter } from './graphAnalysis';
import { GraphEdgeKind, GraphLayoutMode, GraphNode } from './graphTopology';
import {
  CameraExportSection,
  LayersDisplaySection,
  LayoutFilterColorSection,
  SidebarSearchSection,
} from './GraphControlSections';
import { ConnectionItem, NodeInspectorSection } from './GraphInspectorSection';

export type GraphSidebarTab = 'controls' | 'inspect';

export interface GraphSidebarProps {
  projectProfile: { title: string; subtitle: string };
  activeTab: GraphSidebarTab;
  onSetActiveTab: (tab: GraphSidebarTab) => void;
  nodeCount: number;
  edgeCount: number;
  excludedCount: number;
  cycleCount: number;
  hotspotCount: number;
  orphanCount: number;
  collapsedCount: number;
  search: string;
  searchMatchCount: number;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  minimapCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  zoomLabelRef: React.RefObject<HTMLButtonElement | null>;
  layoutMode: GraphLayoutMode;
  colorBy: GraphColorBy;
  nodeFilter: GraphNodeFilter;
  availableLayerOrder: GraphEdgeKind[];
  disabledLayers: Set<GraphEdgeKind>;
  flowEnabled: boolean;
  showHulls: boolean;
  hopDepth: 1 | 2;
  hasActiveFileNode: boolean;
  graphSplitOpen?: boolean;
  onToggleGraphSplit?: () => void;
  selectedNode: GraphNode | null;
  isSelectedPinned: boolean;
  isSelectedInCycle: boolean;
  isSelectedFolderCollapsed: boolean;
  blastMode: boolean;
  blastCount: number;
  isPathStart: boolean;
  outgoing: ConnectionItem[];
  incoming: ConnectionItem[];
  symbols: Array<{ text: string; lineIndex: number }>;
  palette: ThemePalette;
  fontFamily: string;
  onCloseSidebar: () => void;
  onCloseGraph: () => void;
  onSearchChange: (value: string) => void;
  onSearchSubmit: () => void;
  onSetLayoutMode: (mode: GraphLayoutMode) => void;
  onSetColorBy: (mode: GraphColorBy) => void;
  onSetNodeFilter: (filter: GraphNodeFilter) => void;
  onExpandAllFolders: () => void;
  onToggleLayer: (kind: GraphEdgeKind) => void;
  onToggleFlow: () => void;
  onToggleHulls: () => void;
  onSetHopDepth: (depth: 1 | 2) => void;
  onExportPng: () => void;
  onExportSvg: () => void;
  onMinimapPan: (clientX: number, clientY: number, commit: boolean) => void;
  onFocusActiveFile: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitCamera: () => void;
  onResetLayout: () => void;
  onTogglePin: (id: string) => void;
  onToggleBlastMode: () => void;
  onStartPathFromSelected: () => void;
  onToggleCollapseFolder: (folderId: string) => void;
  onClearSelection: () => void;
  onOpenFile: (id: string) => void;
  onFocusNode: (id: string) => void;
  onExcludePath?: (relPath: string) => void;
  onSidebarBodyChange?: () => void;
}

export const GraphSidebar: React.FC<GraphSidebarProps> = React.memo(({
  projectProfile,
  activeTab,
  onSetActiveTab,
  nodeCount,
  edgeCount,
  excludedCount,
  cycleCount,
  hotspotCount,
  orphanCount,
  collapsedCount,
  search,
  searchMatchCount,
  searchInputRef,
  minimapCanvasRef,
  zoomLabelRef,
  layoutMode,
  colorBy,
  nodeFilter,
  availableLayerOrder,
  disabledLayers,
  flowEnabled,
  showHulls,
  hopDepth,
  hasActiveFileNode,
  graphSplitOpen = false,
  onToggleGraphSplit,
  selectedNode,
  isSelectedPinned,
  isSelectedInCycle,
  isSelectedFolderCollapsed,
  blastMode,
  blastCount,
  isPathStart,
  outgoing,
  incoming,
  symbols,
  palette,
  fontFamily,
  onCloseSidebar,
  onCloseGraph,
  onSearchChange,
  onSearchSubmit,
  onSetLayoutMode,
  onSetColorBy,
  onSetNodeFilter,
  onExpandAllFolders,
  onToggleLayer,
  onToggleFlow,
  onToggleHulls,
  onSetHopDepth,
  onExportPng,
  onExportSvg,
  onMinimapPan,
  onFocusActiveFile,
  onZoomIn,
  onZoomOut,
  onFitCamera,
  onResetLayout,
  onTogglePin,
  onToggleBlastMode,
  onStartPathFromSelected,
  onToggleCollapseFolder,
  onClearSelection,
  onOpenFile,
  onFocusNode,
  onExcludePath,
  onSidebarBodyChange,
}) => {
  const minimapDraggingRef = useRef(false);

  useEffect(() => {
    onSidebarBodyChange?.();
  }, [activeTab, nodeCount, onSidebarBodyChange]);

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
      aria-label="Knowledge graph controls"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      className="absolute top-2.5 right-2.5 bottom-2.5 z-20 flex w-[224px] max-w-[calc(100%-20px)] flex-col overflow-hidden rounded-[8px]"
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
      {/* Compact Header */}
      <div
        className="flex shrink-0 items-center justify-between gap-1.5 px-2.5 py-2"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.35)}` }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onCloseGraph}
            data-tooltip="Back to editor"
            data-shortcut="Esc"
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: palette.muted }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <div className="min-w-0 leading-tight">
            <div className="truncate text-[11.5px] font-semibold tracking-tight" style={{ color: palette.text }}>
              {projectProfile.title}
            </div>
            <div className="truncate font-mono text-[9.5px] tabular-nums" style={{ color: palette.muted }}>
              {nodeCount} nodes · {edgeCount} links{excludedCount > 0 ? ` · ${excludedCount} hidden` : ''}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {onToggleGraphSplit && (
            <button
              type="button"
              onClick={onToggleGraphSplit}
              data-tooltip={graphSplitOpen ? 'Close side-by-side editor' : 'Split graph with live editor'}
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
            data-tooltip="Close sidebar"
            className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: palette.muted }}
          >
            <PanelRightClose className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Two-Column Tab Switcher */}
      <div
        className="shrink-0 px-2.5 py-1.5"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.3)}` }}
      >
        <div
          className="grid grid-cols-2 gap-0.5 rounded-[5px] p-0.5 text-[10.5px]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.65),
            border: `1px solid ${hexWithAlpha(palette.border, 0.32)}`,
          }}
        >
          <button
            type="button"
            onClick={() => onSetActiveTab('controls')}
            className="cursor-pointer rounded-[4px] px-2 py-1 font-medium whitespace-nowrap transition-colors"
            style={{
              backgroundColor: activeTab === 'controls' ? hexWithAlpha(palette.surface, 0.96) : 'transparent',
              color: activeTab === 'controls' ? palette.text : palette.muted,
            }}
          >
            Controls
          </button>
          <button
            type="button"
            onClick={() => onSetActiveTab('inspect')}
            className="flex cursor-pointer items-center justify-center gap-1 rounded-[4px] px-2 py-1 font-medium whitespace-nowrap transition-colors"
            style={{
              backgroundColor: activeTab === 'inspect' ? hexWithAlpha(palette.surface, 0.96) : 'transparent',
              color: activeTab === 'inspect' ? palette.text : palette.muted,
            }}
          >
            <span>Inspect</span>
            {selectedNode && (
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: selectedNode.color }}
              />
            )}
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto px-2.5 py-2.5">
        {activeTab === 'controls' ? (
          <div className="space-y-3">
            <SidebarSearchSection
              search={search}
              matchCount={searchMatchCount}
              searchInputRef={searchInputRef}
              palette={palette}
              onSearchChange={onSearchChange}
              onSearchSubmit={onSearchSubmit}
            />

            {selectedNode && (
              <div
                className="flex items-center justify-between gap-1.5 rounded-[5px] px-2 py-1"
                style={{
                  backgroundColor: hexWithAlpha(palette.bg, 0.62),
                  border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
                }}
              >
                <button
                  type="button"
                  onClick={() => onSetActiveTab('inspect')}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: selectedNode.color }}
                  />
                  <span className="truncate text-[10.5px] font-medium" style={{ color: palette.text }}>
                    {selectedNode.label}
                  </span>
                </button>
                {selectedNode.file && (
                  <button
                    type="button"
                    onClick={() => onOpenFile(selectedNode.file!.id)}
                    data-tooltip="Switch to editor tab"
                    className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--mf-hover)]"
                    style={{ color: palette.accent }}
                  >
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                )}
              </div>
            )}

            <LayoutFilterColorSection
              layoutMode={layoutMode}
              nodeFilter={nodeFilter}
              colorBy={colorBy}
              hotspotCount={hotspotCount}
              orphanCount={orphanCount}
              cycleCount={cycleCount}
              palette={palette}
              onSetLayoutMode={onSetLayoutMode}
              onSetNodeFilter={onSetNodeFilter}
              onSetColorBy={onSetColorBy}
              onResetLayout={onResetLayout}
            />

            <div style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.26)}` }} />

            <LayersDisplaySection
              availableLayerOrder={availableLayerOrder}
              disabledLayers={disabledLayers}
              layoutMode={layoutMode}
              flowEnabled={flowEnabled}
              showHulls={showHulls}
              hopDepth={hopDepth}
              collapsedCount={collapsedCount}
              palette={palette}
              onToggleLayer={onToggleLayer}
              onToggleFlow={onToggleFlow}
              onToggleHulls={onToggleHulls}
              onSetHopDepth={onSetHopDepth}
              onExpandAllFolders={onExpandAllFolders}
            />

            <div style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.26)}` }} />

            <CameraExportSection
              hasActiveFileNode={hasActiveFileNode}
              palette={palette}
              onFocusActiveFile={onFocusActiveFile}
              onZoomOut={onZoomOut}
              onZoomIn={onZoomIn}
              onFitCamera={onFitCamera}
              onExportPng={onExportPng}
              onExportSvg={onExportSvg}
            />
          </div>
        ) : (
          <NodeInspectorSection
            selectedNode={selectedNode}
            isSelectedPinned={isSelectedPinned}
            isInCycle={isSelectedInCycle}
            isFolderCollapsed={isSelectedFolderCollapsed}
            blastMode={blastMode}
            blastCount={blastCount}
            isPathStart={isPathStart}
            outgoing={outgoing}
            incoming={incoming}
            symbols={symbols}
            palette={palette}
            fontFamily={fontFamily}
            onTogglePin={onTogglePin}
            onToggleBlastMode={onToggleBlastMode}
            onStartPathFromSelected={onStartPathFromSelected}
            onToggleCollapseFolder={onToggleCollapseFolder}
            onClearSelection={onClearSelection}
            onOpenFile={onOpenFile}
            onFocusNode={onFocusNode}
            onExcludePath={onExcludePath}
          />
        )}
      </div>

      {/* Always-Mounted Interactive Minimap Docked at the Very Bottom */}
      {nodeCount > 0 && (
        <div
          className="shrink-0 px-2.5 pt-2 pb-2.5"
          style={{
            borderTop: `1px solid ${hexWithAlpha(palette.border, 0.38)}`,
            backgroundColor: hexWithAlpha(palette.bg, 0.42),
          }}
        >
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="text-[10px] font-medium" style={{ color: palette.muted }}>
              Minimap
            </span>
            <div className="flex items-center gap-1">
              <button
                ref={zoomLabelRef}
                type="button"
                onClick={onFitCamera}
                data-tooltip="Current zoom — click to fit"
                data-shortcut="F"
                className="cursor-pointer rounded-[3px] px-1 py-0.5 font-mono text-[10px] font-medium tabular-nums transition-colors hover:bg-[var(--mf-hover)]"
                style={{ color: palette.text }}
              >
                100%
              </button>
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
          </div>
          <div
            className="overflow-hidden rounded-[5px]"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.86),
              border: `1px solid ${hexWithAlpha(palette.border, 0.42)}`,
            }}
          >
            <canvas
              ref={minimapCanvasRef}
              onPointerDown={handleMinimapPointerDown}
              onPointerMove={handleMinimapPointerMove}
              onPointerUp={handleMinimapPointerUp}
              onPointerCancel={handleMinimapPointerUp}
              data-tooltip="Click or drag minimap to pan camera"
              className="block h-[88px] w-full cursor-crosshair touch-none"
            />
          </div>
        </div>
      )}
    </aside>
  );
});
GraphSidebar.displayName = 'GraphSidebar';
