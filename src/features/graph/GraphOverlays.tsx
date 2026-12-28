/**
 * @file src/features/graph/GraphOverlays.tsx
 * @description Floating HUD overlays for KnowledgeGraphView: top-left
 * architecture bar & layout mode switcher, bottom-left dynamic layer/effect
 * toggles, and bottom-right interactive minimap + camera controls.
 */
import React from 'react';
import {
  Activity,
  ArrowLeft,
  Compass,
  Crosshair,
  GitBranch,
  Layers,
  Maximize2,
  Orbit,
  RotateCcw,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { EDGE_COLORS, EDGE_LABELS, GraphEdgeKind, GraphLayoutMode } from './graphTopology';

interface GraphOverlaysProps {
  projectProfile: { title: string; subtitle: string };
  nodeCount: number;
  edgeCount: number;
  search: string;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  minimapCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  layoutMode: GraphLayoutMode;
  availableLayerOrder: GraphEdgeKind[];
  disabledLayers: Set<GraphEdgeKind>;
  flowEnabled: boolean;
  showHulls: boolean;
  activeFileId: string | null;
  hasActiveFileNode: boolean;
  palette: ThemePalette;
  onClose: () => void;
  onSearchChange: (value: string) => void;
  onSearchSubmit: () => void;
  onSetLayoutMode: (mode: GraphLayoutMode) => void;
  onToggleLayer: (kind: GraphEdgeKind) => void;
  onToggleFlow: () => void;
  onToggleHulls: () => void;
  onMinimapClick: (e: React.MouseEvent<HTMLCanvasElement>) => void;
  onFocusActiveFile: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFitCamera: () => void;
  onResetLayout: () => void;
}

export const GraphOverlays: React.FC<GraphOverlaysProps> = React.memo(({
  projectProfile,
  nodeCount,
  edgeCount,
  search,
  searchInputRef,
  minimapCanvasRef,
  layoutMode,
  availableLayerOrder,
  disabledLayers,
  flowEnabled,
  showHulls,
  hasActiveFileNode,
  palette,
  onClose,
  onSearchChange,
  onSearchSubmit,
  onSetLayoutMode,
  onToggleLayer,
  onToggleFlow,
  onToggleHulls,
  onMinimapClick,
  onFocusActiveFile,
  onZoomIn,
  onZoomOut,
  onFitCamera,
  onResetLayout,
}) => (
  <>
    {/* Top-Left Floating Architecture Bar */}
    <div className="pointer-events-none absolute top-4 left-4 z-20 flex flex-wrap items-center gap-2.5">
      <div
        className="pointer-events-auto flex items-center gap-3 rounded-xl px-3 py-2 backdrop-blur-md"
        style={{
          backgroundColor: hexWithAlpha(palette.sidebarBg, 0.86),
          border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
        }}
      >
        <button
          type="button"
          onClick={onClose}
          data-tooltip="Back to editor"
          data-shortcut="Esc"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--mf-hover)]"
          style={{ color: palette.muted }}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
        </button>

        <div className="min-w-0 pr-1">
          <div className="text-[12.5px] font-semibold tracking-tight whitespace-nowrap" style={{ color: palette.text }}>
            {projectProfile.title}
          </div>
          <div className="text-[10.5px] tabular-nums whitespace-nowrap" style={{ color: palette.muted }}>
            {projectProfile.subtitle} · {edgeCount} links
          </div>
        </div>

        <div
          className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5"
          style={{
            backgroundColor: hexWithAlpha(palette.bg, 0.65),
            border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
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
            placeholder="Locate node..."
            className="w-32 bg-transparent text-[11.5px] outline-none"
            style={{ color: palette.text }}
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="cursor-pointer opacity-70 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* 3 Live Morphing Layout Modes */}
      <div
        className="pointer-events-auto flex items-center gap-0.5 rounded-xl p-1 text-[11px] backdrop-blur-md"
        style={{
          backgroundColor: hexWithAlpha(palette.sidebarBg, 0.86),
          border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
        }}
      >
        {(
          [
            { id: 'force', label: 'Force', icon: Compass, key: '1' },
            { id: 'radial', label: 'Radial', icon: Orbit, key: '2' },
            { id: 'hierarchy', label: 'Layers', icon: GitBranch, key: '3' },
          ] as const
        ).map((m) => {
          const Icon = m.icon;
          const active = layoutMode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onSetLayoutMode(m.id)}
              data-tooltip={`${m.label} layout`}
              data-shortcut={m.key}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium whitespace-nowrap transition-colors"
              style={{
                backgroundColor: active ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                color: active ? palette.accent : palette.muted,
              }}
            >
              <Icon className="h-3 w-3" />
              {m.label}
            </button>
          );
        })}
      </div>
    </div>

    {/* Bottom-Left Floating Dynamic Layer & Visual Controls */}
    <div className="pointer-events-none absolute bottom-4 left-4 z-20 flex flex-wrap items-center gap-2">
      {availableLayerOrder.length > 0 && (
        <div
          className="pointer-events-auto flex items-center gap-1 rounded-xl p-1 text-[11px] backdrop-blur-md"
          style={{
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.86),
            border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
          }}
        >
          {availableLayerOrder.map((kind) => {
            const active = !disabledLayers.has(kind);
            const [r, g, b] = EDGE_COLORS[kind];
            const dotColor = `rgb(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)})`;
            return (
              <button
                key={kind}
                type="button"
                onClick={() => onToggleLayer(kind)}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium whitespace-nowrap transition-colors"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.surface, 0.92) : 'transparent',
                  color: active ? palette.text : palette.muted,
                  opacity: active ? 1 : 0.62,
                }}
              >
                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: dotColor }} />
                {EDGE_LABELS[kind]}
              </button>
            );
          })}
        </div>
      )}

      <div
        className="pointer-events-auto flex items-center gap-1 rounded-xl p-1 text-[11px] backdrop-blur-md"
        style={{
          backgroundColor: hexWithAlpha(palette.sidebarBg, 0.86),
          border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
        }}
      >
        <button
          type="button"
          onClick={onToggleFlow}
          data-tooltip="Toggle directional data-flow pulses"
          className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 font-medium whitespace-nowrap transition-colors"
          style={{
            backgroundColor: flowEnabled ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
            color: flowEnabled ? palette.accent : palette.muted,
          }}
        >
          <Activity className="h-3 w-3" />
          Flow
        </button>
        {layoutMode === 'force' && (
          <button
            type="button"
            onClick={onToggleHulls}
            data-tooltip="Toggle folder cluster halos"
            className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 font-medium whitespace-nowrap transition-colors"
            style={{
              backgroundColor: showHulls ? hexWithAlpha(palette.highlight, 0.14) : 'transparent',
              color: showHulls ? palette.highlight : palette.muted,
            }}
          >
            <Layers className="h-3 w-3" />
            Clusters
          </button>
        )}
      </div>
    </div>

    {/* Bottom-Right Minimap + Camera Controls */}
    <div className="pointer-events-none absolute right-4 bottom-4 z-20 flex flex-col items-end gap-2">
      {nodeCount > 0 && (
        <div
          className="pointer-events-auto overflow-hidden rounded-xl backdrop-blur-md"
          style={{
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.82),
            border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
          }}
        >
          <canvas
            ref={minimapCanvasRef}
            onClick={onMinimapClick}
            data-tooltip="Click minimap to pan camera"
            className="block cursor-crosshair"
            style={{ width: '136px', height: '88px' }}
          />
        </div>
      )}

      <div
        className="pointer-events-auto flex items-center gap-1 rounded-xl p-1 backdrop-blur-md"
        style={{
          backgroundColor: hexWithAlpha(palette.sidebarBg, 0.86),
          border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
        }}
      >
        {hasActiveFileNode && (
          <button
            type="button"
            onClick={onFocusActiveFile}
            data-tooltip="Focus active editor file"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: palette.accent }}
          >
            <Crosshair className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={onZoomIn}
          data-tooltip="Zoom in"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--mf-hover)]"
          style={{ color: palette.muted }}
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onZoomOut}
          data-tooltip="Zoom out"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--mf-hover)]"
          style={{ color: palette.muted }}
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onFitCamera}
          data-tooltip="Fit graph"
          data-shortcut="F"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--mf-hover)]"
          style={{ color: palette.muted }}
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onResetLayout}
          data-tooltip="Reset layout & pins"
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors hover:bg-[var(--mf-hover)]"
          style={{ color: palette.muted }}
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  </>
));
GraphOverlays.displayName = 'GraphOverlays';
