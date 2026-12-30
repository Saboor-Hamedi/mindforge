/**
 * @file src/utils/appModeHistory.ts
 * @description Tracks the navigation stack between top-level IDE modes (editor, settings,
 * marketplace, etc.) so toggling or closing Settings/Extensions returns to the previous mode.
 */
import type { AppMode } from '../types';

const MAX_HISTORY = 20;
const modeStack: AppMode[] = [];
let suppressNextRecord = false;

export function recordAppModeTransition(from: AppMode, to: AppMode): void {
  if (from === to) return;
  if (suppressNextRecord) {
    suppressNextRecord = false;
    return;
  }
  if (to === 'normal') {
    modeStack.length = 0;
    return;
  }
  if (modeStack[modeStack.length - 1] !== from) {
    modeStack.push(from);
    if (modeStack.length > MAX_HISTORY) {
      modeStack.splice(0, modeStack.length - MAX_HISTORY);
    }
  }
}

export function popPreviousAppMode(current: AppMode): AppMode {
  suppressNextRecord = true;
  while (modeStack.length > 0) {
    const prev = modeStack.pop()!;
    if (prev !== current) return prev;
  }
  return 'normal';
}
