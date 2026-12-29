/**
 * @file src/utils/overlayStack.ts
 * @description Central LIFO overlay stack so Escape always closes the topmost open
 * menu, popover, modal, or panel cleanly without fighting competing window listeners.
 */

const stack: string[] = [];
let nextId = 1;

export function pushOverlay(prefix = 'overlay'): string {
  const id = `${prefix}_${nextId++}`;
  stack.push(id);
  return id;
}

export function popOverlay(id: string): void {
  const idx = stack.lastIndexOf(id);
  if (idx !== -1) stack.splice(idx, 1);
}

export function isTopOverlay(id: string): boolean {
  return stack.length > 0 && stack[stack.length - 1] === id;
}

export function hasOpenOverlay(): boolean {
  return stack.length > 0;
}

export function getOverlayDepth(): number {
  return stack.length;
}
