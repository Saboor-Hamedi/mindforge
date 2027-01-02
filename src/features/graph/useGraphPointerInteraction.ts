/**
 * @file src/features/graph/useGraphPointerInteraction.ts
 * @description Zero-reflow canvas pointer, wheel zoom, context-menu, and keyboard
 * shortcut controller for KnowledgeGraphView.
 */
import React, { MutableRefObject, useCallback, useEffect, useRef } from 'react';
import { SpatialHashGrid } from '../../utils/graphSpatial';
import { ActiveGraph, GraphLayoutMode } from './graphTopology';
import { GraphSimState } from './graphRenderLoop';
import { GraphContextMenuState } from './GraphContextMenu';
import { GRAPH_MAX_SCALE, GRAPH_MIN_SCALE } from './useGraphLayoutState';
import { GraphSidebarTab } from './GraphSidebar';

export interface UseGraphPointerInteractionParams {
  isActive: boolean;
  selectedId: string | null;
  pathStartId: string | null;
  pathEndId: string | null;
  containerRef: MutableRefObject<HTMLDivElement | null>;
  searchInputRef: MutableRefObject<HTMLInputElement | null>;
  simRef: MutableRefObject<GraphSimState>;
  graphRef: MutableRefObject<ActiveGraph>;
  spatialHashRef: MutableRefObject<SpatialHashGrid | null>;
  wakeLoop: () => void;
  snapshotPositions: () => void;
  schedulePersistPrefs: (immediate?: boolean) => void;
  fitCamera: () => void;
  onClose: () => void;
  onOpenFile: (id: string) => void;
  onOpenFileInBackground?: (id: string) => void;
  toggleCollapseFolder: (folderId: string) => void;
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  setBlastMode: React.Dispatch<React.SetStateAction<boolean>>;
  setPathStartId: React.Dispatch<React.SetStateAction<string | null>>;
  setPathEndId: React.Dispatch<React.SetStateAction<string | null>>;
  setSidebarOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setSidebarTab: React.Dispatch<React.SetStateAction<GraphSidebarTab>>;
  setLayoutMode: React.Dispatch<React.SetStateAction<GraphLayoutMode>>;
  setContextMenu: React.Dispatch<React.SetStateAction<GraphContextMenuState | null>>;
}

export function useGraphPointerInteraction(params: UseGraphPointerInteractionParams) {
  const {
    isActive,
    selectedId,
    pathStartId,
    pathEndId,
    containerRef,
    searchInputRef,
    simRef,
    graphRef,
    spatialHashRef,
    wakeLoop,
    snapshotPositions,
    schedulePersistPrefs,
    fitCamera,
    onClose,
    onOpenFile,
    onOpenFileInBackground,
    toggleCollapseFolder,
    setSelectedId,
    setBlastMode,
    setPathStartId,
    setPathEndId,
    setSidebarOpen,
    setSidebarTab,
    setLayoutMode,
    setContextMenu,
  } = params;

  const cachedPointerRectRef = useRef<DOMRect | null>(null);
  const lastCursorRef = useRef<string>('');

  const setCursorFast = (el: HTMLDivElement, next: string) => {
    if (lastCursorRef.current === next) return;
    lastCursorRef.current = next;
    el.style.cursor = next;
  };

  const refreshPointerRect = useCallback(() => {
    cachedPointerRectRef.current = containerRef.current?.getBoundingClientRect() ?? null;
  }, [containerRef]);

  const getPointerRect = (): DOMRect | null => {
    const container = containerRef.current;
    if (!container) return null;
    if (!cachedPointerRectRef.current) {
      cachedPointerRectRef.current = container.getBoundingClientRect();
    }
    return cachedPointerRectRef.current;
  };

  const pickNodeAt = (clientX: number, clientY: number, rect?: DOMRect | null): number => {
    const r = rect ?? getPointerRect();
    if (!r) return -1;
    const sim = simRef.current;
    const count = graphRef.current.nodes.length;
    if (count === 0 || sim.px.length !== count) return -1;
    const wx = (clientX - r.left - r.width * 0.5) / sim.scale + sim.camX;
    const wy = (clientY - r.top - r.height * 0.5) / sim.scale + sim.camY;
    const hash = spatialHashRef.current!;
    if (hash.dirty) hash.rebuild(sim.px, sim.py, count);
    return hash.pickNearest(wx, wy, sim.px, sim.py, sim.radii, sim.scale);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    setContextMenu(null);
    const container = containerRef.current;
    const rect = container ? container.getBoundingClientRect() : null;
    cachedPointerRectRef.current = rect;
    const sim = simRef.current;
    const hit = pickNodeAt(e.clientX, e.clientY, rect);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (hit !== -1) {
      sim.dragIdx = hit;
      sim.dragMoved = false;
      sim.panStartX = e.clientX;
      sim.panStartY = e.clientY;
    } else {
      sim.isPanning = true;
      sim.panStartX = e.clientX;
      sim.panStartY = e.clientY;
      sim.panCamX = sim.camX;
      sim.panCamY = sim.camY;
      sim.targetCamX = sim.camX;
      sim.targetCamY = sim.camY;
      sim.hoveredIdx = -1;
    }
    wakeLoop();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const sim = simRef.current;
    const container = containerRef.current;
    if (!container) return;
    if (sim.isPanning) {
      const nextX = sim.panCamX - (e.clientX - sim.panStartX) / sim.scale;
      const nextY = sim.panCamY - (e.clientY - sim.panStartY) / sim.scale;
      sim.camX = nextX;
      sim.camY = nextY;
      sim.targetCamX = nextX;
      sim.targetCamY = nextY;
      wakeLoop();
      return;
    }
    const rect = getPointerRect();
    if (sim.dragIdx !== -1 && rect) {
      const wx = (e.clientX - rect.left - rect.width * 0.5) / sim.scale + sim.camX;
      const wy = (e.clientY - rect.top - rect.height * 0.5) / sim.scale + sim.camY;
      sim.px[sim.dragIdx] = wx;
      sim.py[sim.dragIdx] = wy;
      // Preserve home targets (`sim.tx`/`sim.ty`) so releasing an unpinned node springs it smoothly back home.
      if (spatialHashRef.current) spatialHashRef.current.dirty = true;
      if (Math.hypot(e.clientX - sim.panStartX, e.clientY - sim.panStartY) > 5) sim.dragMoved = true;
      wakeLoop();
      return;
    }
    const hit = pickNodeAt(e.clientX, e.clientY, rect);
    if (sim.hoveredIdx !== hit) {
      sim.hoveredIdx = hit;
      setCursorFast(container, hit !== -1 ? 'pointer' : 'grab');
      wakeLoop();
    }
  };

  const handlePointerLeave = () => {
    const sim = simRef.current;
    if (sim.dragIdx === -1 && !sim.isPanning && sim.hoveredIdx !== -1) {
      sim.hoveredIdx = -1;
      wakeLoop();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const sim = simRef.current;
    if (sim.dragIdx !== -1) {
      const idx = sim.dragIdx;
      const moved = sim.dragMoved;
      sim.dragIdx = -1;
      if (moved) {
        // Elastic snap-back: wake physics so the released node smoothly returns to its place.
        sim.energy = Math.max(sim.energy, 0.78);
        if (spatialHashRef.current) spatialHashRef.current.dirty = true;
        wakeLoop();
      } else {
        snapshotPositions();
        wakeLoop();
        const node = graphRef.current.nodes[idx];
        if (node) {
          if (e.shiftKey || (pathStartId && !pathEndId && node.id !== pathStartId)) {
            setBlastMode(false);
            if (pathStartId && !pathEndId && node.id !== pathStartId) {
              setPathEndId(node.id);
            } else if (selectedId && selectedId !== node.id) {
              setPathStartId(selectedId);
              setPathEndId(node.id);
            } else {
              setPathStartId(node.id);
              setPathEndId(null);
            }
            setSelectedId(node.id);
          } else if (node.kind === 'file' && node.file) {
            if (onOpenFileInBackground) {
              onOpenFileInBackground(node.file.id);
            } else {
              onOpenFile(node.file.id);
            }
            setSelectedId(node.id);
          } else {
            setSelectedId((prev) => (prev === node.id ? null : node.id));
          }
        }
      }
    }
    if (sim.isPanning) {
      const moved = Math.hypot(e.clientX - sim.panStartX, e.clientY - sim.panStartY) > 6;
      sim.isPanning = false;
      wakeLoop();
      if (moved) {
        schedulePersistPrefs();
      } else {
        setSelectedId(null);
        setBlastMode(false);
      }
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    const hit = pickNodeAt(e.clientX, e.clientY);
    if (hit !== -1) {
      e.preventDefault();
      const node = graphRef.current.nodes[hit];
      if (node) {
        setSelectedId(node.id);
        setContextMenu({ x: e.clientX, y: e.clientY, node });
      }
    } else {
      setContextMenu(null);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const hit = pickNodeAt(e.clientX, e.clientY);
    if (hit !== -1) {
      const node = graphRef.current.nodes[hit];
      if (!node) return;
      if (node.kind === 'folder') {
        toggleCollapseFolder(node.id);
      } else if (node.file) {
        onOpenFile(node.file.id);
      }
    }
  };

  const handlePointerCancel = () => {
    const sim = simRef.current;
    if (sim.isPanning || sim.dragIdx !== -1) {
      sim.isPanning = false;
      sim.dragIdx = -1;
      wakeLoop();
    }
  };

  // Attach native non-passive wheel listener so preventDefault never triggers passive listener warnings.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = cachedPointerRectRef.current ?? container.getBoundingClientRect();
      cachedPointerRectRef.current = rect;
      const sim = simRef.current;
      const zoomFactor = Math.exp(-Math.max(-240, Math.min(240, e.deltaY)) * 0.0016);
      const nextScale = Math.max(GRAPH_MIN_SCALE, Math.min(GRAPH_MAX_SCALE, sim.targetScale * zoomFactor));
      const mx = e.clientX - rect.left - rect.width * 0.5;
      const my = e.clientY - rect.top - rect.height * 0.5;
      const worldX = mx / sim.targetScale + sim.targetCamX;
      const worldY = my / sim.targetScale + sim.targetCamY;
      sim.targetScale = nextScale;
      sim.targetCamX = worldX - mx / nextScale;
      sim.targetCamY = worldY - my / nextScale;
      wakeLoop();
      schedulePersistPrefs();
    };
    container.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => container.removeEventListener('wheel', onNativeWheel);
  }, [containerRef, simRef, schedulePersistPrefs, wakeLoop]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';
      if (e.key === 'Escape') {
        if (inInput) {
          target?.blur();
          return;
        }
        setContextMenu(null);
        if (pathStartId || pathEndId) {
          setPathStartId(null);
          setPathEndId(null);
          return;
        }
        if (selectedId) {
          setSelectedId(null);
          setBlastMode(false);
          return;
        }
        // Graph acts as a true workspace tab — never close it on Escape.
        return;
      }
      if (inInput) return;
      if (e.key === '/') {
        e.preventDefault();
        setSidebarOpen(true);
        setSidebarTab('controls');
        window.requestAnimationFrame(() => searchInputRef.current?.focus());
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        fitCamera();
      } else if (e.key === '1') setLayoutMode('force');
      else if (e.key === '2') setLayoutMode('radial');
      else if (e.key === '3') setLayoutMode('hierarchy');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isActive,
    selectedId,
    pathStartId,
    pathEndId,
    searchInputRef,
    onClose,
    fitCamera,
    setContextMenu,
    setPathStartId,
    setPathEndId,
    setSelectedId,
    setBlastMode,
    setSidebarOpen,
    setSidebarTab,
    setLayoutMode,
  ]);

  return {
    refreshPointerRect,
    handlePointerDown,
    handlePointerMove,
    handlePointerLeave,
    handlePointerUp,
    handlePointerCancel,
    handleContextMenu,
    handleDoubleClick,
  };
}
