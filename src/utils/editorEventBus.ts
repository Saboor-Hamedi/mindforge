/**
 * @file src/utils/editorEventBus.ts
 * @description Typed event bus for cross-component editor commands (find, replace, step, close)
 * so global keybindings and editor panes share a single contract and never silently drop listeners.
 */

export interface EditorEventMap {
  'mindforge:find-in-file': { mode?: 'find' | 'replace' };
  'mindforge:find-step': { direction: 'next' | 'prev' };
  'mindforge:close-find-bar': Record<string, never>;
}

export type EditorEventName = keyof EditorEventMap;

export function emitEditorEvent<K extends EditorEventName>(
  name: K,
  detail: EditorEventMap[K]
): void {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

export function onEditorEvent<K extends EditorEventName>(
  name: K,
  handler: (detail: EditorEventMap[K]) => void
): () => void {
  const listener = (evt: Event) => {
    handler((evt as CustomEvent<EditorEventMap[K]>).detail);
  };
  window.addEventListener(name, listener);
  return () => window.removeEventListener(name, listener);
}
