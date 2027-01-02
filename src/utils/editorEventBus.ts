/**
 * @file src/utils/editorEventBus.ts
 * @description Backwards-compatible editor subset re-exporting from `appEventBus.ts`.
 * Aligned payload shapes (`{ replace?: boolean }`, `{ dir?: 1 | -1 }`) with actual callers.
 */
import { emitAppEvent, onAppEvent, type AppEventMap } from './appEventBus';

export type EditorEventMap = Pick<
  AppEventMap,
  'mindforge:find-in-file' | 'mindforge:find-step' | 'mindforge:close-find-bar'
>;

export type EditorEventName = keyof EditorEventMap;

export function emitEditorEvent<K extends EditorEventName>(
  name: K,
  detail?: EditorEventMap[K]
): void {
  if (name === 'mindforge:close-find-bar') {
    emitAppEvent('mindforge:close-find-bar');
  } else if (name === 'mindforge:find-in-file') {
    emitAppEvent('mindforge:find-in-file', detail as EditorEventMap['mindforge:find-in-file']);
  } else {
    emitAppEvent('mindforge:find-step', detail as EditorEventMap['mindforge:find-step']);
  }
}

export function onEditorEvent<K extends EditorEventName>(
  name: K,
  handler: (detail: EditorEventMap[K]) => void
): () => void {
  return onAppEvent(name, handler);
}
