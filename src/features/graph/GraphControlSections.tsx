/**
 * @file src/features/graph/GraphControlSections.tsx
 * @description Strictly memoized, uniform two-column control leaf sections for
 * the compact floating GraphSidebar. Every control group uses a crisp `grid-cols-2`
 * spine so the 224px overlay stays clean, scannable, and zero-clutter.
 */
import React from 'react';
import {
  Activity,
  Brain,
  Check,
  Code2,
  Compass,
  Crosshair,
  Download,
  FolderOpen,
  Layers,
  Maximize2,
  RotateCcw,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { GraphColorBy, GraphNodeFilter } from './graphAnalysis';
import { EDGE_COLORS, EDGE_LABELS, GraphEdgeKind, GraphLayoutMode } from './graphTopology';

export const SectionLabel: React.FC<{ title: string; right?: React.ReactNode; palette: ThemePalette }> = ({
  title,
  right,
  palette,
}) => (
  <div className="mb-1 flex items-center justify-between gap-2">
    <span className="text-[10.5px] font-medium" style={{ color: palette.muted }}>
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
    className="flex items-center gap-1.5 rounded-[5px] px-2 py-1"
    style={{
      backgroundColor: hexWithAlpha(palette.bg, 0.74),
      border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
    }}
  >
    <Search className="h-3 w-3 shrink-0" style={{ color: palette.muted }} />
    <input
      ref={searchInputRef}
      value={search}
      onChange={(e) => onSearchChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onSearchSubmit();
      }}
      placeholder="Locate node ( / )"
      aria-label="Locate file or folder in graph"
      className="min-w-0 flex-1 bg-transparent text-[11px] outline-none"
      style={{ color: palette.text }}
    />
    {search.trim().length > 0 && (
      <span
        className="shrink-0 font-mono text-[9.5px] tabular-nums"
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
  onResetLayout: () => void;
}

const LAYOUT_OPTIONS = [
  { id: 'radial', label: 'Brain', icon: Brain, key: '1', tip: 'Bilateral neural cortex layout with entry file at center' },
  { id: 'hierarchy', label: 'Code', icon: Code2, key: '2', tip: 'Clean blueprint architecture tiers from entry point' },
  { id: 'force', label: 'Force', icon: Compass, key: '3', tip: 'Organic elastic constellation physics' },
] as const;

const EDGE_LAYER_TIPS: Record<GraphEdgeKind, string> = {
  structure: 'Show folder nodes and folder containment lines',
  import: 'Show direct file-to-file import dependencies',
  symbol: 'Show cross-file exported symbol references',
  wikilink: 'Show [[wikilink]] connections in docs and comments',
  sql: 'Show SQL table and schema references',
};

const COLOR_OPTIONS = [
  { id: 'language', label: 'Language' },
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
  onResetLayout,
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
    <div className="space-y-3">
      <div>
        <SectionLabel title="Layout" palette={palette} />
        <div className="grid grid-cols-2 gap-1 text-[10.5px]">
          {LAYOUT_OPTIONS.map((m) => {
            const Icon = m.icon;
            const active = layoutMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSetLayoutMode(m.id)}
                data-tooltip={m.tip}
                data-shortcut={m.key}
                className="flex cursor-pointer items-center justify-between gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
                style={{
                  backgroundColor: hexWithAlpha(palette.bg, active ? 0.85 : 0.45),
                  border: `1px solid ${hexWithAlpha(palette.border, active ? 0.52 : 0.28)}`,
                  color: active ? palette.text : palette.muted,
                }}
              >
                <span className="flex items-center gap-1.5 truncate">
                  <Icon className="h-3 w-3 shrink-0 opacity-80" />
                  <span>{m.label}</span>
                </span>
                {active && (
                  <Check className="h-3 w-3 shrink-0" strokeWidth={2.4} style={{ color: palette.accent }} />
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={onResetLayout}
            data-tooltip="Reset layout, pins & folders"
            className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
            style={{
              backgroundColor: hexWithAlpha(palette.bg, 0.45),
              border: `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
              color: palette.muted,
            }}
          >
            <RotateCcw className="h-3 w-3 shrink-0 opacity-80" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      <div>
        <SectionLabel title="Focus" palette={palette} />
        <div className="grid grid-cols-2 gap-1 text-[10.5px]">
          {filters.map((f) => {
            const active = nodeFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onSetNodeFilter(active && f.id !== 'all' ? 'all' : f.id)}
                className="flex cursor-pointer items-center justify-between gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
                style={{
                  backgroundColor: hexWithAlpha(palette.bg, active ? 0.85 : 0.45),
                  border: `1px solid ${hexWithAlpha(palette.border, active ? 0.52 : 0.28)}`,
                  color: active ? palette.text : f.id === 'cycles' && cycleCount > 0 ? amberTone : palette.muted,
                }}
              >
                <span className="truncate">{f.label}</span>
                <span className="flex items-center gap-1">
                  {f.count > 0 && <span className="font-mono text-[9.5px] tabular-nums opacity-75">{f.count}</span>}
                  {active && (
                    <Check className="h-3 w-3 shrink-0" strokeWidth={2.4} style={{ color: palette.accent }} />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <SectionLabel title="Color By" palette={palette} />
        <div className="grid grid-cols-2 gap-1 text-[10.5px]">
          {COLOR_OPTIONS.map((c) => {
            const active = colorBy === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onSetColorBy(c.id)}
                className="flex cursor-pointer items-center justify-between gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
                style={{
                  backgroundColor: hexWithAlpha(palette.bg, active ? 0.85 : 0.45),
                  border: `1px solid ${hexWithAlpha(palette.border, active ? 0.52 : 0.28)}`,
                  color: active ? palette.text : palette.muted,
                }}
              >
                <span>{c.label}</span>
                {active && (
                  <Check className="h-3 w-3 shrink-0" strokeWidth={2.4} style={{ color: palette.accent }} />
                )}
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
  <div className="space-y-2.5">
    {availableLayerOrder.length > 0 && (
      <div>
        <SectionLabel title="Edge Layers" palette={palette} />
        <div className="grid grid-cols-2 gap-1 text-[10.5px]">
          {availableLayerOrder.map((kind) => {
            const active = !disabledLayers.has(kind);
            const [r, g, b] = EDGE_COLORS[kind];
            const dotColor = `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
            return (
              <button
                key={kind}
                type="button"
                onClick={() => onToggleLayer(kind)}
                data-tooltip={EDGE_LAYER_TIPS[kind]}
                className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.surface, 0.92) : 'transparent',
                  border: `1px solid ${hexWithAlpha(palette.border, active ? 0.5 : 0.28)}`,
                  color: active ? palette.text : palette.muted,
                  opacity: active ? 1 : 0.55,
                }}
              >
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: dotColor }} />
                <span className="truncate">{EDGE_LABELS[kind]}</span>
              </button>
            );
          })}
        </div>
      </div>
    )}

    <div>
      <SectionLabel title="Display & Hops" palette={palette} />
      <div className="grid grid-cols-2 gap-1 text-[10.5px]">
        <button
          type="button"
          onClick={onToggleFlow}
          className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors"
          style={{
            backgroundColor: flowEnabled ? hexWithAlpha(palette.accent, 0.16) : hexWithAlpha(palette.bg, 0.55),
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
          className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-40"
          style={{
            backgroundColor: showHulls && layoutMode === 'force' ? hexWithAlpha('#0D9488', 0.14) : hexWithAlpha(palette.bg, 0.55),
            border: `1px solid ${hexWithAlpha(showHulls && layoutMode === 'force' ? '#0D9488' : palette.border, 0.42)}`,
            color: showHulls && layoutMode === 'force' ? (palette.isLight ? '#0F766E' : '#5EEAD4') : palette.muted,
          }}
        >
          <Layers className="h-3 w-3 shrink-0" />
          <span>Clusters</span>
        </button>
        {([1, 2] as const).map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => onSetHopDepth(d)}
            className="cursor-pointer rounded-[5px] px-2 py-1 text-center font-medium whitespace-nowrap transition-colors"
            style={{
              backgroundColor: hopDepth === d ? hexWithAlpha(palette.accent, 0.16) : hexWithAlpha(palette.bg, 0.55),
              border: `1px solid ${hexWithAlpha(hopDepth === d ? palette.accent : palette.border, hopDepth === d ? 0.45 : 0.32)}`,
              color: hopDepth === d ? palette.accent : palette.muted,
            }}
          >
            {d}-Hop
          </button>
        ))}
      </div>

      {collapsedCount > 0 && (
        <button
          type="button"
          onClick={onExpandAllFolders}
          className="mt-1.5 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[5px] px-2 py-1 text-[10.5px] font-medium whitespace-nowrap transition-colors"
          style={{
            backgroundColor: hexWithAlpha('#0284C7', 0.14),
            border: `1px solid ${hexWithAlpha('#0284C7', 0.38)}`,
            color: palette.isLight ? '#0369A1' : '#7DD3FC',
          }}
        >
          <FolderOpen className="h-3 w-3 shrink-0" />
          <span>Expand folded ({collapsedCount})</span>
        </button>
      )}
    </div>
  </div>
));
LayersDisplaySection.displayName = 'LayersDisplaySection';

interface CameraExportProps {
  hasActiveFileNode: boolean;
  palette: ThemePalette;
  onFocusActiveFile: () => void;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onFitCamera: () => void;
  onExportPng: () => void;
  onExportSvg: () => void;
}

export const CameraExportSection = React.memo<CameraExportProps>(({
  hasActiveFileNode,
  palette,
  onFocusActiveFile,
  onZoomOut,
  onZoomIn,
  onFitCamera,
  onExportPng,
  onExportSvg,
}) => (
  <div className="space-y-2.5">
    <div>
      <SectionLabel title="Camera" palette={palette} />
      <div className="grid grid-cols-2 gap-1 text-[10.5px]">
        <button
          type="button"
          onClick={onZoomOut}
          data-tooltip="Zoom out"
          className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.55),
            border: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
            color: palette.text,
          }}
        >
          <ZoomOut className="h-3 w-3 shrink-0" />
          <span>Zoom Out</span>
        </button>
        <button
          type="button"
          onClick={onZoomIn}
          data-tooltip="Zoom in"
          className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.55),
            border: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
            color: palette.text,
          }}
        >
          <ZoomIn className="h-3 w-3 shrink-0" />
          <span>Zoom In</span>
        </button>
        <button
          type="button"
          onClick={onFitCamera}
          data-tooltip="Fit entire graph"
          data-shortcut="F"
          className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.55),
            border: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
            color: palette.text,
          }}
        >
          <Maximize2 className="h-3 w-3 shrink-0" />
          <span>Fit View</span>
        </button>
        <button
          type="button"
          onClick={onFocusActiveFile}
          disabled={!hasActiveFileNode}
          data-tooltip="Focus active editor file"
          className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)] disabled:cursor-not-allowed disabled:opacity-40"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.55),
            border: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
            color: hasActiveFileNode ? palette.accent : palette.muted,
          }}
        >
          <Crosshair className="h-3 w-3 shrink-0" />
          <span>Active</span>
        </button>
      </div>
    </div>

    <div>
      <SectionLabel title="Export" palette={palette} />
      <div className="grid grid-cols-2 gap-1 text-[10.5px]">
        <button
          type="button"
          onClick={onExportPng}
          className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.55),
            border: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
            color: palette.text,
          }}
        >
          <Download className="h-3 w-3 shrink-0" />
          <span>PNG</span>
        </button>
        <button
          type="button"
          onClick={onExportSvg}
          className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.55),
            border: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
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
