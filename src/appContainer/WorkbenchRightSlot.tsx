/**
 * @file src/appContainer/WorkbenchRightSlot.tsx
 * @description Resizable right companion drawer slot for MF IDE.
 * Hosts either PythonDebugPane (when an active debug session is running) or RightInspector
 * (AI Mentor / Graph / Outline), with a smooth 12px drag splitter and double-click width reset.
 * @calledBy src/appContainer/AppWorkbenchLayout.tsx
 */
import React, { Suspense, useCallback, useState } from 'react';
import { getAppConfig, setAppConfig } from '../utils/appConfigStore';
import { hexWithAlpha } from '../data/themes';
import type { PythonDebugPane as PythonDebugPaneComponent } from '../components/PythonDebugPane';
import type { RightInspector as RightInspectorComponent } from '../components/RightInspector';
import { PaneErrorBoundary } from '../features/errors/GlobalErrorBell';
import { GlobalViewLoader } from '../components/ui/GlobalViewLoader';
import { ThemePalette } from '../types';

const PythonDebugPane = React.lazy(() =>
  import('../components/PythonDebugPane').then((m) => ({ default: m.PythonDebugPane }))
);
const RightInspector = React.lazy(() =>
  import('../components/RightInspector').then((m) => ({ default: m.RightInspector }))
);

const RIGHT_PANE_WIDTH_KEY = 'mindforge_right_pane_width_v1';
const DEFAULT_RIGHT_WIDTH = 380;

export interface WorkbenchRightSlotProps {
  debugPaneProps: React.ComponentProps<typeof PythonDebugPaneComponent> | null;
  rightInspectorProps: React.ComponentProps<typeof RightInspectorComponent> | null;
  palette: ThemePalette;
  visible: boolean;
}

export const WorkbenchRightSlot: React.FC<WorkbenchRightSlotProps> = React.memo(({
  debugPaneProps,
  rightInspectorProps,
  palette,
  visible,
}) => {
  const [rightPaneWidth, setRightPaneWidth] = useState<number>(() => {
    const saved = Number(getAppConfig<number | string>(RIGHT_PANE_WIDTH_KEY, DEFAULT_RIGHT_WIDTH));
    if (Number.isFinite(saved) && saved >= 260 && saved <= 720) return saved;
    return DEFAULT_RIGHT_WIDTH;
  });
  const [resizingRight, setResizingRight] = useState(false);

  const startRightResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startW = rightPaneWidth;
      setResizingRight(true);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const maxRightWidth = () => Math.max(260, Math.min(720, Math.floor(window.innerWidth * 0.42)));

      const onMove = (ev: PointerEvent) => {
        const delta = startX - ev.clientX;
        const next = Math.max(260, Math.min(maxRightWidth(), Math.round(startW + delta)));
        setRightPaneWidth(next);
      };
      const onUp = (ev: PointerEvent) => {
        const delta = startX - ev.clientX;
        const finalW = Math.max(260, Math.min(maxRightWidth(), Math.round(startW + delta)));
        setResizingRight(false);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        setAppConfig(RIGHT_PANE_WIDTH_KEY, finalW);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [rightPaneWidth]
  );

  if (!visible || (!debugPaneProps && !rightInspectorProps)) return null;

  return (
    <div
      data-right-slot="true"
      className="relative flex h-full shrink-0"
      style={{ width: rightPaneWidth, maxWidth: '42vw' }}
    >
      {/* Smooth 12px Left-Edge Resize Splitter with Visible Pill Handle */}
      <div
        role="separator"
        aria-orientation="vertical"
        title="Drag to resize right sidebar (double-click to reset)"
        onPointerDown={startRightResize}
        onDoubleClick={() => {
          setRightPaneWidth(DEFAULT_RIGHT_WIDTH);
          setAppConfig(RIGHT_PANE_WIDTH_KEY, DEFAULT_RIGHT_WIDTH);
        }}
        className="group absolute top-0 bottom-0 -left-1.5 z-30 flex w-3 cursor-col-resize items-center justify-center select-none"
      >
        <span
          className="pointer-events-none absolute top-0 bottom-0 w-px transition-opacity duration-150 group-hover:opacity-100"
          style={{
            backgroundColor: resizingRight ? palette.accent : hexWithAlpha(palette.border, 0.55),
            opacity: resizingRight ? 1 : 0,
          }}
        />
        <span
          className="relative h-9 w-[3px] rounded-full transition-all duration-150 group-hover:h-14"
          style={{
            backgroundColor: resizingRight
              ? palette.accent
              : hexWithAlpha(palette.muted, palette.isLight ? 0.55 : 0.45),
          }}
        />
      </div>

      {/* Right Companion Container */}
      <div
        className="flex h-full w-full min-w-0 overflow-hidden rounded-[5px]"
        style={{
          backgroundColor: palette.bg,
          boxShadow: `0 8px 26px -8px rgba(0, 0, 0, 0.48), 0 0 0 1px ${hexWithAlpha(palette.border, 0.24)}`,
        }}
      >
        <PaneErrorBoundary resetKey={debugPaneProps ? 'debug' : rightInspectorProps?.activeTab ?? 'right'}>
          <Suspense fallback={<GlobalViewLoader palette={palette} />}>
            {debugPaneProps ? (
              <PythonDebugPane {...debugPaneProps} />
            ) : (
              rightInspectorProps && <RightInspector {...rightInspectorProps} />
            )}
          </Suspense>
        </PaneErrorBoundary>
      </div>
    </div>
  );
});
WorkbenchRightSlot.displayName = 'WorkbenchRightSlot';
