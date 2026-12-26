/**
 * @file src/utils/dragBus.ts
 * @description Lightweight shared drag-and-drop state & event bus bridging
 * ExplorerSidebar (HTML5 DnD), EditorTabBar (pointer drag + drop target),
 * and AppEditorPane (5-zone split screen: left, right, top, bottom, center).
 * Works reliably in both Tauri v2 WebView2 and standard browsers.
 */

export const MINDFORGE_DRAG_MIME = 'application/x-mindforge-nodes';
export const SPLIT_DRAG_EVENT = 'mindforge:split-drag';

export interface ActiveDragPayload {
  fileIds: string[];
  label: string;
}

export interface SplitDragEventDetail {
  phase: 'move' | 'drop' | 'cancel';
  fileIds: string[];
  label: string;
  clientX: number;
  clientY: number;
}

let activeDrag: ActiveDragPayload | null = null;

export function setActiveMindforgeDrag(payload: ActiveDragPayload | null): void {
  activeDrag = payload;
}

export function getActiveMindforgeDrag(): ActiveDragPayload | null {
  return activeDrag;
}

export function emitSplitDrag(detail: SplitDragEventDetail): void {
  window.dispatchEvent(new CustomEvent<SplitDragEventDetail>(SPLIT_DRAG_EVENT, { detail }));
}
