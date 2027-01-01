/**
 * @file src/features/graph/GraphSidebar.tsx
 * @description Clean, snappy docked right sidebar inside KnowledgeGraphView.
 * Consolidates all graph controls, search, minimap, camera, export, and node
 * inspection into a single collapsible panel with zero canvas crowding.
 */
import React, { useEffect } from 'react';
import { ArrowLeft, ArrowUpRight, PanelRightClose } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { GraphColorBy, GraphNodeFilter } from './graphAnalysis';
import { GraphEdgeKind, GraphLayoutMode, GraphNode } from './graphTopology';
import {
  CameraExportSection,
  ConnectionItem,
  LayersDisplaySection,
  LayoutFilterColorSection,
  NodeInspectorSection,
  SidebarSearchSection,
} from './GraphSidebarSections';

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
  onMinimapClick: (e: React.MouseEvent<HTMLCanvasElement>) => void;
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
  onMinimapClick,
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
  onSidebarBodyChange,
}) => {
  // Wake canvas minimap & zoom label immediately whenever Controls tab mounts
  useEffect(() => {
    if (activeTab === 'controls') onSidebarBodyChange?.();
  }, [activeTab, onSidebarBodyChange]);

  return (
    <aside
      aria-label="Knowledge graph controls"
      className="flex h-full w-[268px] shrink-0 flex-col overflow-hidden"
      style={{
        backgroundColor: palette.sidebarBg,
        borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
        contain: 'layout style',
      }}
    >
      {/* Top Header */}
      <div
        className="flex items-center justify-between gap-2 px-3 py-2.5"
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
            <div className="truncate text-[12px] font-semibold tracking-tight" style={{ color: palette.text }}>
              {projectProfile.title}
            </div>
            <div className="truncate font-mono text-[10px] tabular-nums" style={{ color: palette.muted }}>
              {nodeCount} nodes · {edgeCount} links{excludedCount > 0 ? ` · ${excludedCount} excluded` : ''}
            </div>
          </div>
        </div>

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

      {/* Segmented Sidebar View Switcher */}
      <div
        className="px-3 py-2"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.3)}` }}
      >
        <div
          className="grid grid-cols-2 gap-0.5 rounded-[5px] p-0.5 text-[11px]"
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
            className="flex cursor-pointer items-center justify-center gap-1.5 rounded-[4px] px-2 py-1 font-medium whitespace-nowrap transition-colors"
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
      <div className="mf-no-scrollbar flex-1 overflow-y-auto px-3 py-3">
        {activeTab === 'controls' ? (
          <div className="space-y-4">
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
                className="flex items-center justify-between gap-2 rounded-[5px] px-2.5 py-1.5"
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
                  <span className="truncate text-[11px] font-medium" style={{ color: palette.text }}>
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
            />

            <div style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }} />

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

            <div style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }} />

            <CameraExportSection
              nodeCount={nodeCount}
              hasActiveFileNode={hasActiveFileNode}
              minimapCanvasRef={minimapCanvasRef}
              zoomLabelRef={zoomLabelRef}
              palette={palette}
              onMinimapClick={onMinimapClick}
              onFocusActiveFile={onFocusActiveFile}
              onZoomOut={onZoomOut}
              onZoomIn={onZoomIn}
              onFitCamera={onFitCamera}
              onResetLayout={onResetLayout}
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
          />
        )}
      </div>
    </aside>
  );
});
GraphSidebar.displayName = 'GraphSidebar';
