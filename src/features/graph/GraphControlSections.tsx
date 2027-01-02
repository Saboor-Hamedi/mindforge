/**
 * @file src/features/graph/GraphControlSections.tsx
 * @description Clean, minimal, zero-bloat control sections for the floating GraphSidebar.
 * Layouts, search, and fit live in the slim top-left toolbar; this panel focuses strictly
 * on edge layers, focus filters, coloring, visual overlays, and export.
 */
import React from 'react';
import {
  Activity,
  Check,
  Crosshair,
  Download,
  FolderOpen,
  Layers,
  RotateCcw,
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
  <div className="mb-1.5 flex items-center justify-between gap-2">
    <span className="text-[10px] font-semibold tracking-wider uppercase" style={{ color: palette.muted }}>
      {title}
    </span>
    {right}
  </div>
);

interface FilterColorProps {
  nodeFilter: GraphNodeFilter;
  colorBy: GraphColorBy;
  hotspotCount: number;
  orphanCount: number;
  cycleCount: number;
  palette: ThemePalette;
  onSetNodeFilter: (filter: GraphNodeFilter) => void;
  onSetColorBy: (mode: GraphColorBy) => void;
}

const EDGE_LAYER_TIPS: Record<GraphEdgeKind, string> = {
  structure: 'Folder nodes and containment lines',
  import: 'File-to-file import dependencies',
  symbol: 'Cross-file exported symbol links',
  wikilink: '[[wikilink]] references in docs and comments',
  sql: 'SQL table and schema references',
};

const COLOR_OPTIONS = [
  { id: 'folder', label: 'Folder' },
  { id: 'language', label: 'Language' },
  { id: 'size', label: 'Size' },
  { id: 'git', label: 'Git' },
] as const;

export const FilterAndColorSection = React.memo<FilterColorProps>(({
  nodeFilter,
  colorBy,
  hotspotCount,
  orphanCount,
  cycleCount,
  palette,
  onSetNodeFilter,
  onSetColorBy,
}) => {
  const amberTone = palette.isLight ? '#B45309' : '#FBBF24';

  const filters = [
    { id: 'all' as const, label: 'All', count: 0 },
    { id: 'hotspots' as const, label: 'Hubs', count: hotspotCount },
    { id: 'cycles' as const, label: 'Cycles', count: cycleCount },
    { id: 'orphans' as const, label: 'Orphans', count: orphanCount },
  ];

  return (
    <div className="space-y-3.5">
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
                  backgroundColor: active ? hexWithAlpha(palette.surface, 0.95) : hexWithAlpha(palette.bg, 0.4),
                  border: `1px solid ${hexWithAlpha(palette.border, active ? 0.52 : 0.25)}`,
                  color: active ? palette.text : f.id === 'cycles' && cycleCount > 0 ? amberTone : palette.muted,
                }}
              >
                <span className="truncate">{f.label}</span>
                <span className="flex items-center gap-1">
                  {f.count > 0 && <span className="font-mono text-[9.5px] tabular-nums opacity-75">{f.count}</span>}
                  {active && <Check className="h-2.5 w-2.5 shrink-0" strokeWidth={2.5} style={{ color: palette.accent }} />}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <SectionLabel title="Color" palette={palette} />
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
                  backgroundColor: active ? hexWithAlpha(palette.surface, 0.95) : hexWithAlpha(palette.bg, 0.4),
                  border: `1px solid ${hexWithAlpha(palette.border, active ? 0.52 : 0.25)}`,
                  color: active ? palette.text : palette.muted,
                }}
              >
                <span>{c.label}</span>
                {active && <Check className="h-2.5 w-2.5 shrink-0" strokeWidth={2.5} style={{ color: palette.accent }} />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});
FilterAndColorSection.displayName = 'FilterAndColorSection';

interface LayersDisplayProps {
  availableLayerOrder: GraphEdgeKind[];
  disabledLayers: Set<GraphEdgeKind>;
  layoutMode: GraphLayoutMode;
  flowEnabled: boolean;
  showHulls: boolean;
  collapsedCount: number;
  palette: ThemePalette;
  onToggleLayer: (kind: GraphEdgeKind) => void;
  onToggleFlow: () => void;
  onToggleHulls: () => void;
  onExpandAllFolders: () => void;
}

export const LayersDisplaySection = React.memo<LayersDisplayProps>(({
  availableLayerOrder,
  disabledLayers,
  layoutMode,
  flowEnabled,
  showHulls,
  collapsedCount,
  palette,
  onToggleLayer,
  onToggleFlow,
  onToggleHulls,
  onExpandAllFolders,
}) => (
  <div className="space-y-3.5">
    {availableLayerOrder.length > 0 && (
      <div>
        <SectionLabel title="Connections" palette={palette} />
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
                  border: `1px solid ${hexWithAlpha(palette.border, active ? 0.48 : 0.24)}`,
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
      <SectionLabel title="Overlays" palette={palette} />
      <div className="grid grid-cols-2 gap-1 text-[10.5px]">
        <button
          type="button"
          onClick={onToggleFlow}
          data-tooltip="Animate subtle flow pulses on all links"
          className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors"
          style={{
            backgroundColor: flowEnabled ? hexWithAlpha(palette.accent, 0.16) : hexWithAlpha(palette.bg, 0.4),
            border: `1px solid ${hexWithAlpha(flowEnabled ? palette.accent : palette.border, flowEnabled ? 0.45 : 0.25)}`,
            color: flowEnabled ? palette.accent : palette.muted,
          }}
        >
          <Activity className="h-3 w-3 shrink-0" />
          <span>Ambient Flow</span>
        </button>
        <button
          type="button"
          onClick={onToggleHulls}
          disabled={layoutMode !== 'force'}
          data-tooltip="Show soft module halos in Clusters mode"
          className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-40"
          style={{
            backgroundColor: showHulls && layoutMode === 'force' ? hexWithAlpha('#0D9488', 0.14) : hexWithAlpha(palette.bg, 0.4),
            border: `1px solid ${hexWithAlpha(showHulls && layoutMode === 'force' ? '#0D9488' : palette.border, 0.35)}`,
            color: showHulls && layoutMode === 'force' ? (palette.isLight ? '#0F766E' : '#5EEAD4') : palette.muted,
          }}
        >
          <Layers className="h-3 w-3 shrink-0" />
          <span>Halos</span>
        </button>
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

interface ActionsExportProps {
  hasActiveFileNode: boolean;
  palette: ThemePalette;
  onFocusActiveFile: () => void;
  onResetLayout: () => void;
  onExportPng: () => void;
  onExportSvg: () => void;
}

export const ActionsExportSection = React.memo<ActionsExportProps>(({
  hasActiveFileNode,
  palette,
  onFocusActiveFile,
  onResetLayout,
  onExportPng,
  onExportSvg,
}) => (
  <div>
    <SectionLabel title="Actions" palette={palette} />
    <div className="grid grid-cols-2 gap-1 text-[10.5px]">
      <button
        type="button"
        onClick={onFocusActiveFile}
        disabled={!hasActiveFileNode}
        data-tooltip="Focus active editor file"
        className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)] disabled:cursor-not-allowed disabled:opacity-40"
        style={{
          backgroundColor: hexWithAlpha(palette.bg, 0.4),
          border: `1px solid ${hexWithAlpha(palette.border, 0.25)}`,
          color: hasActiveFileNode ? palette.accent : palette.muted,
        }}
      >
        <Crosshair className="h-3 w-3 shrink-0" />
        <span>Active File</span>
      </button>
      <button
        type="button"
        onClick={onResetLayout}
        data-tooltip="Reset layout, dragged nodes & folders"
        className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
        style={{
          backgroundColor: hexWithAlpha(palette.bg, 0.4),
          border: `1px solid ${hexWithAlpha(palette.border, 0.25)}`,
          color: palette.muted,
        }}
      >
        <RotateCcw className="h-3 w-3 shrink-0" />
        <span>Reset</span>
      </button>
      <button
        type="button"
        onClick={onExportPng}
        className="flex cursor-pointer items-center justify-center gap-1 rounded-[5px] px-2 py-1 font-medium whitespace-nowrap transition-colors hover:bg-[var(--mf-hover)]"
        style={{
          backgroundColor: hexWithAlpha(palette.bg, 0.4),
          border: `1px solid ${hexWithAlpha(palette.border, 0.25)}`,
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
          backgroundColor: hexWithAlpha(palette.bg, 0.4),
          border: `1px solid ${hexWithAlpha(palette.border, 0.25)}`,
          color: palette.text,
        }}
      >
        <Download className="h-3 w-3 shrink-0" />
        <span>SVG</span>
      </button>
    </div>
  </div>
));
ActionsExportSection.displayName = 'ActionsExportSection';
