/**
 * @file src/features/graph/GraphSidebarSections.tsx
 * @description Strictly memoized leaf sections for GraphSidebar so toggling any
 * single control only re-renders its own slice with zero canvas stall.
 */
import React from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Compass,
  Crosshair,
  Download,
  FolderClosed,
  FolderOpen,
  GitBranch,
  Layers,
  Maximize2,
  Orbit,
  Pin,
  PinOff,
  Radar,
  RotateCcw,
  Route,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { GraphColorBy, GraphNodeFilter } from './graphAnalysis';
import { EDGE_COLORS, EDGE_LABELS, GraphEdgeKind, GraphLayoutMode, GraphNode } from './graphTopology';

export interface ConnectionItem {
  node: GraphNode;
  relation: string;
  kind: GraphEdgeKind;
}

const SectionLabel: React.FC<{ title: string; right?: React.ReactNode; palette: ThemePalette }> = ({
  title,
  right,
  palette,
}) => (
  <div className="mb-1.5 flex items-center justify-between gap-2">
    <span className="text-[11px] font-medium" style={{ color: palette.muted }}>
      {title}
    </span>
    {right}
  </div>
);

interface SidebarSearchProps {
  search: string;
  matchCount: number;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  palette: ThemePalette;
  onSearchChange: (val: string) => void;
  onSearchSubmit: () => void;
}

export const SidebarSearchSection = React.memo<SidebarSearchProps>(({
  search,
  matchCount,
  searchInputRef,
  palette,
  onSearchChange,
  onSearchSubmit,
}) => (
  <div
    className="flex items-center gap-1.5 rounded-[5px] px-2.5 py-1.5"
    style={{
      backgroundColor: hexWithAlpha(palette.bg, 0.72),
      border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
    }}
  >
    <Search className="h-3.5 w-3.5 shrink-0" style={{ color: palette.muted }} />
    <input
      ref={searchInputRef}
      value={search}
      onChange={(e) => onSearchChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onSearchSubmit();
      }}
      placeholder="Locate file or folder ( / )"
      aria-label="Locate file or folder in graph"
      className="min-w-0 flex-1 bg-transparent text-[11.5px] outline-none"
      style={{ color: palette.text }}
    />
    {search.trim().length > 0 && (
      <span
        className="shrink-0 font-mono text-[10px] tabular-nums"
        style={{ color: matchCount > 0 ? palette.muted : palette.isLight ? '#B91C1C' : '#F87171' }}
      >
        {matchCount}
      </span>
    )}
    {search && (
      <button
        type="button"
        onClick={() => onSearchChange('')}
        aria-label="Clear search"
        className="cursor-pointer opacity-70 transition-opacity hover:opacity-100"
        style={{ color: palette.muted }}
      >
        <X className="h-3 w-3" />
      </button>
    )}
  </div>
));
SidebarSearchSection.displayName = 'SidebarSearchSection';

interface LayoutFilterColorProps {
  layoutMode: GraphLayoutMode;
  nodeFilter: GraphNodeFilter;
  colorBy: GraphColorBy;
  hotspotCount: number;
  orphanCount: number;
  cycleCount: number;
  palette: ThemePalette;
  onSetLayoutMode: (mode: GraphLayoutMode) => void;
  onSetNodeFilter: (filter: GraphNodeFilter) => void;
  onSetColorBy: (mode: GraphColorBy) => void;
}

const LAYOUT_OPTIONS = [
  { id: 'force', label: 'Force', icon: Compass, key: '1' },
  { id: 'radial', label: 'Radial', icon: Orbit, key: '2' },
  { id: 'hierarchy', label: 'Layers', icon: GitBranch, key: '3' },
] as const;

const COLOR_OPTIONS = [
  { id: 'language', label: 'Lang' },
  { id: 'folder', label: 'Folder' },
  { id: 'size', label: 'Size' },
  { id: 'git', label: 'Git' },
] as const;

export const LayoutFilterColorSection = React.memo<LayoutFilterColorProps>(({
  layoutMode,
  nodeFilter,
  colorBy,
  hotspotCount,
  orphanCount,
  cycleCount,
  palette,
  onSetLayoutMode,
  onSetNodeFilter,
  onSetColorBy,
}) => {
  const amberTone = palette.isLight ? '#B45309' : '#FBBF24';
  const skyTone = palette.isLight ? '#0369A1' : '#38BDF8';
  const slateTone = palette.isLight ? '#475569' : '#94A3B8';

  const filters = [
    { id: 'all' as const, label: 'All', count: 0, tone: palette.accent },
    { id: 'hotspots' as const, label: 'Hotspots', count: hotspotCount, tone: skyTone },
    { id: 'orphans' as const, label: 'Orphans', count: orphanCount, tone: slateTone },
    { id: 'cycles' as const, label: 'Cycles', count: cycleCount, tone: amberTone },
  ];

  return (
    <div className="space-y-3.5">
      <div>
        <SectionLabel title="Layout" palette={palette} />
        <div
          className="grid grid-cols-3 gap-0.5 rounded-[5px] p-0.5 text-[11px]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.65),
            border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
          }}
        >
          {LAYOUT_OPTIONS.map((m) => {
            const Icon = m.icon;
            const active = layoutMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSetLayoutMode(m.id)}
                data-tooltip={`${m.label} layout`}
                data-shortcut={m.key}
                className="flex cursor-pointer items-center justify-center gap-1 rounded-[4px] px-1.5 py-1.5 font-medium whitespace-nowrap transition-colors"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                  color: active ? palette.accent : palette.muted,
                }}
              >
                <Icon className="h-3 w-3 shrink-0" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <SectionLabel title="Focus Filter" palette={palette} />
        <div className="grid grid-cols-2 gap-1 text-[11px]">
          {filters.map((f) => {
            const active = nodeFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onSetNodeFilter(active && f.id !== 'all' ? 'all' : f.id)}
                className="flex cursor-pointer items-center justify-between gap-1.5 rounded-[5px] px-2.5 py-1.5 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
                style={{
                  backgroundColor: active ? hexWithAlpha(f.tone, 0.15) : hexWithAlpha(palette.bg, 0.5),
                  border: `1px solid ${hexWithAlpha(active ? f.tone : palette.border, active ? 0.48 : 0.32)}`,
                  color: active ? f.tone : f.id === 'cycles' && cycleCount > 0 ? amberTone : palette.text,
                }}
              >
                <span>{f.label}</span>
                {f.count > 0 && <span className="font-mono text-[10px] tabular-nums opacity-80">{f.count}</span>}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <SectionLabel title="Color Nodes By" palette={palette} />
        <div
          className="grid grid-cols-4 gap-0.5 rounded-[5px] p-0.5 text-[11px]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.65),
            border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
          }}
        >
          {COLOR_OPTIONS.map((c) => {
            const active = colorBy === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onSetColorBy(c.id)}
                className="cursor-pointer rounded-[4px] px-1.5 py-1 font-medium whitespace-nowrap transition-colors"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.surface, 0.96) : 'transparent',
                  color: active ? palette.text : palette.muted,
                }}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});
LayoutFilterColorSection.displayName = 'LayoutFilterColorSection';

interface LayersDisplayProps {
  availableLayerOrder: GraphEdgeKind[];
  disabledLayers: Set<GraphEdgeKind>;
  layoutMode: GraphLayoutMode;
  flowEnabled: boolean;
  showHulls: boolean;
  hopDepth: 1 | 2;
  collapsedCount: number;
  palette: ThemePalette;
  onToggleLayer: (kind: GraphEdgeKind) => void;
  onToggleFlow: () => void;
  onToggleHulls: () => void;
  onSetHopDepth: (depth: 1 | 2) => void;
  onExpandAllFolders: () => void;
}

export const LayersDisplaySection = React.memo<LayersDisplayProps>(({
  availableLayerOrder,
  disabledLayers,
  layoutMode,
  flowEnabled,
  showHulls,
  hopDepth,
  collapsedCount,
  palette,
  onToggleLayer,
  onToggleFlow,
  onToggleHulls,
  onSetHopDepth,
  onExpandAllFolders,
}) => (
  <div className="space-y-3.5">
    {availableLayerOrder.length > 0 && (
      <div>
        <SectionLabel title="Edge Layers" palette={palette} />
        <div className="flex flex-wrap gap-1 text-[11px]">
          {availableLayerOrder.map((kind) => {
            const active = !disabledLayers.has(kind);
            const [r, g, b] = EDGE_COLORS[kind];
            const dotColor = `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
            return (
              <button
                key={kind}
                type="button"
                onClick={() => onToggleLayer(kind)}
                className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.surface, 0.92) : 'transparent',
                  border: `1px solid ${hexWithAlpha(palette.border, active ? 0.5 : 0.28)}`,
                  color: active ? palette.text : palette.muted,
                  opacity: active ? 1 : 0.58,
                }}
              >
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: dotColor }} />
                <span>{EDGE_LABELS[kind]}</span>
              </button>
            );
          })}
        </div>
      </div>
    )}

    <div>
      <SectionLabel
        title="Display"
        palette={palette}
        right={
          <div
            className="flex items-center rounded-[4px] p-0.5 text-[10px]"
            style={{ backgroundColor: hexWithAlpha(palette.bg, 0.72) }}
          >
            {([1, 2] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => onSetHopDepth(d)}
                className="cursor-pointer rounded-[3px] px-1.5 py-0.5 font-medium whitespace-nowrap transition-colors"
                style={{
                  backgroundColor: hopDepth === d ? hexWithAlpha(palette.accent, 0.2) : 'transparent',
                  color: hopDepth === d ? palette.accent : palette.muted,
                }}
              >
                {d}-hop
              </button>
            ))}
          </div>
        }
      />
      <div className="grid grid-cols-2 gap-1 text-[11px]">
        <button
          type="button"
          onClick={onToggleFlow}
          className="flex cursor-pointer items-center justify-center gap-1.5 rounded-[5px] px-2 py-1.5 font-medium whitespace-nowrap transition-colors"
          style={{
            backgroundColor: flowEnabled ? hexWithAlpha(palette.accent, 0.16) : hexWithAlpha(palette.bg, 0.5),
            border: `1px solid ${hexWithAlpha(flowEnabled ? palette.accent : palette.border, flowEnabled ? 0.45 : 0.32)}`,
            color: flowEnabled ? palette.accent : palette.muted,
          }}
        >
          <Activity className="h-3 w-3 shrink-0" />
          <span>Flow</span>
        </button>
        <button
          type="button"
          onClick={onToggleHulls}
          disabled={layoutMode !== 'force'}
          className="flex cursor-pointer items-center justify-center gap-1.5 rounded-[5px] px-2 py-1.5 font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-40"
          style={{
            backgroundColor: showHulls && layoutMode === 'force' ? hexWithAlpha('#0D9488', 0.14) : hexWithAlpha(palette.bg, 0.5),
            border: `1px solid ${hexWithAlpha(showHulls && layoutMode === 'force' ? '#0D9488' : palette.border, 0.42)}`,
            color: showHulls && layoutMode === 'force' ? (palette.isLight ? '#0F766E' : '#5EEAD4') : palette.muted,
          }}
        >
          <Layers className="h-3 w-3 shrink-0" />
          <span>Clusters</span>
        </button>
      </div>

      {collapsedCount > 0 && (
        <button
          type="button"
          onClick={onExpandAllFolders}
          className="mt-1.5 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[5px] px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors"
          style={{
            backgroundColor: hexWithAlpha('#0284C7', 0.14),
            border: `1px solid ${hexWithAlpha('#0284C7', 0.38)}`,
            color: palette.isLight ? '#0369A1' : '#7DD3FC',
          }}
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0" />
          <span>Expand folded folders ({collapsedCount})</span>
        </button>
      )}
    </div>
  </div>
));
LayersDisplaySection.displayName = 'LayersDisplaySection';

interface CameraExportProps {
  nodeCount: number;
  hasActiveFileNode: boolean;
  minimapCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  zoomLabelRef: React.RefObject<HTMLButtonElement | null>;
  palette: ThemePalette;
  onMinimapClick: (e: React.MouseEvent<HTMLCanvasElement>) => void;
  onFocusActiveFile: () => void;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFitCamera: () => void;
  onResetLayout: () => void;
  onExportPng: () => void;
  onExportSvg: () => void;
}

export const CameraExportSection = React.memo<CameraExportProps>(({
  nodeCount,
  hasActiveFileNode,
  minimapCanvasRef,
  zoomLabelRef,
  palette,
  onMinimapClick,
  onFocusActiveFile,
  onZoomOut,
  onZoomIn,
  onFitCamera,
  onResetLayout,
  onExportPng,
  onExportSvg,
}) => (
  <div className="space-y-3">
    <div>
      <SectionLabel title="Overview & Camera" palette={palette} />
      {nodeCount > 0 && (
        <div
          className="mb-2 overflow-hidden rounded-[5px]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.8),
            border: `1px solid ${hexWithAlpha(palette.border, 0.38)}`,
          }}
        >
          <canvas
            ref={minimapCanvasRef}
            onClick={onMinimapClick}
            data-tooltip="Click minimap to pan camera"
            className="block w-full cursor-crosshair"
            style={{ width: '236px', height: '104px' }}
          />
        </div>
      )}

      <div
        className="flex items-center justify-between gap-0.5 rounded-[5px] p-1"
        style={{
          backgroundColor: hexWithAlpha(palette.bg, 0.65),
          border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
        }}
      >
        {hasActiveFileNode && (
          <button
            type="button"
            onClick={onFocusActiveFile}
            data-tooltip="Focus active editor file"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: palette.accent }}
          >
            <Crosshair className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={onZoomOut}
          data-tooltip="Zoom out"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--mf-hover)]"
          style={{ color: palette.muted }}
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          ref={zoomLabelRef}
          type="button"
          onClick={onFitCamera}
          data-tooltip="Zoom level — click to fit"
          data-shortcut="F"
          className="min-w-[44px] flex-1 cursor-pointer rounded-[4px] px-1.5 py-1 text-center font-mono text-[10.5px] font-medium tabular-nums transition-colors hover:bg-[var(--mf-hover)]"
          style={{ color: palette.text }}
        >
          100%
        </button>
        <button
          type="button"
          onClick={onZoomIn}
          data-tooltip="Zoom in"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--mf-hover)]"
          style={{ color: palette.muted }}
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onFitCamera}
          data-tooltip="Fit graph"
          data-shortcut="F"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--mf-hover)]"
          style={{ color: palette.muted }}
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onResetLayout}
          data-tooltip="Reset layout, pins & folders"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--mf-hover)]"
          style={{ color: palette.muted }}
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>

    <div>
      <SectionLabel title="Export Snapshot" palette={palette} />
      <div className="grid grid-cols-2 gap-1 text-[11px]">
        <button
          type="button"
          onClick={onExportPng}
          className="flex cursor-pointer items-center justify-center gap-1.5 rounded-[5px] px-2 py-1.5 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.55),
            border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
            color: palette.text,
          }}
        >
          <Download className="h-3 w-3 shrink-0" />
          <span>PNG</span>
        </button>
        <button
          type="button"
          onClick={onExportSvg}
          className="flex cursor-pointer items-center justify-center gap-1.5 rounded-[5px] px-2 py-1.5 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.55),
            border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
            color: palette.text,
          }}
        >
          <Download className="h-3 w-3 shrink-0" />
          <span>SVG</span>
        </button>
      </div>
    </div>
  </div>
));
CameraExportSection.displayName = 'CameraExportSection';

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
}) => {
  if (!selectedNode) {
    return (
      <div className="py-8 text-center">
        <div className="text-[12px] font-medium" style={{ color: palette.text }}>
          No node selected
        </div>
        <p className="mt-1 text-[11px] leading-relaxed" style={{ color: palette.muted }}>
          Click a file node to open its tab after the graph and inspect its links here.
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
            data-tooltip={isSelectedPinned ? 'Unpin node' : 'Pin position (Right-click)'}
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

      {selectedNode.file && (
        <button
          type="button"
          onClick={() => onOpenFile(selectedNode.file!.id)}
          className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[5px] py-1.5 text-[11.5px] font-semibold transition-opacity hover:opacity-90"
          style={{ backgroundColor: palette.accent, color: palette.isLight ? '#FFFFFF' : '#0D1117' }}
        >
          <span>Switch to Editor Tab</span>
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      )}

      {selectedNode.kind === 'folder' && (
        <button
          type="button"
          onClick={() => onToggleCollapseFolder(selectedNode.id)}
          className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[5px] py-1.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.85),
            border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
            color: palette.text,
          }}
        >
          {isFolderCollapsed ? <FolderOpen className="h-3.5 w-3.5" /> : <FolderClosed className="h-3.5 w-3.5" />}
          <span>
            {isFolderCollapsed
              ? `Expand (${selectedNode.collapsedChildCount ?? 0} hidden)`
              : 'Collapse folder'}
          </span>
        </button>
      )}

      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={onToggleBlastMode}
          className="flex cursor-pointer items-center justify-center gap-1.5 rounded-[5px] px-2 py-1.5 text-[10.5px] font-medium whitespace-nowrap transition-colors"
          style={{
            backgroundColor: blastMode ? hexWithAlpha('#F59E0B', 0.16) : hexWithAlpha(palette.bg, 0.6),
            border: `1px solid ${hexWithAlpha(blastMode ? '#F59E0B' : palette.border, 0.42)}`,
            color: blastMode ? (palette.isLight ? '#B45309' : '#FBBF24') : palette.text,
          }}
        >
          <Radar className="h-3 w-3 shrink-0" />
          <span className="truncate">{blastMode ? `Impact (${blastCount})` : 'Blast radius'}</span>
        </button>
        <button
          type="button"
          onClick={onStartPathFromSelected}
          className="flex cursor-pointer items-center justify-center gap-1.5 rounded-[5px] px-2 py-1.5 text-[10.5px] font-medium whitespace-nowrap transition-colors"
          style={{
            backgroundColor: isPathStart ? hexWithAlpha('#0891B2', 0.16) : hexWithAlpha(palette.bg, 0.6),
            border: `1px solid ${hexWithAlpha(isPathStart ? '#0891B2' : palette.border, 0.42)}`,
            color: isPathStart ? (palette.isLight ? '#0E7490' : '#67E8F9') : palette.text,
          }}
        >
          <Route className="h-3 w-3 shrink-0" />
          <span className="truncate">{isPathStart ? 'Pick target…' : 'Find path'}</span>
        </button>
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
