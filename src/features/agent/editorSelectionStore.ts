/**
 * @file src/features/agent/editorSelectionStore.ts
 * @description Zero-overhead pub/sub store holding the active CodeMirror selection range
 * so the Engineering Mentor composer can offer a one-click `Selection Lx–Ly` context chip
 * without triggering parent re-renders while dragging or moving the cursor.
 */

export interface EditorSelectionSnapshot {
  filePath: string;
  startLine: number;
  endLine: number;
  text: string;
  updatedAt: number;
}

const MAX_SELECTION_CHARS = 3200;

let currentSelection: EditorSelectionSnapshot | null = null;
const listeners = new Set<() => void>();
let emitTimer: number | null = null;

function scheduleEmit(): void {
  if (typeof window === 'undefined') {
    listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        /* listener isolation */
      }
    });
    return;
  }
  if (emitTimer !== null) return;
  emitTimer = window.setTimeout(() => {
    emitTimer = null;
    listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        /* listener isolation */
      }
    });
  }, 120);
}

export function setEditorSelectionSnapshot(next: Omit<EditorSelectionSnapshot, 'updatedAt'> | null): void {
  if (!next || !next.text.trim()) {
    if (currentSelection === null) return;
    currentSelection = null;
    scheduleEmit();
    return;
  }
  const clipped =
    next.text.length > MAX_SELECTION_CHARS
      ? `${next.text.slice(0, MAX_SELECTION_CHARS)}\n…(truncated)`
      : next.text;
  if (
    currentSelection &&
    currentSelection.filePath === next.filePath &&
    currentSelection.startLine === next.startLine &&
    currentSelection.endLine === next.endLine &&
    currentSelection.text === clipped
  ) {
    return;
  }
  currentSelection = {
    filePath: next.filePath,
    startLine: next.startLine,
    endLine: next.endLine,
    text: clipped,
    updatedAt: Date.now(),
  };
  scheduleEmit();
}

export function getEditorSelectionSnapshot(): EditorSelectionSnapshot | null {
  return currentSelection;
}

export function subscribeEditorSelection(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
