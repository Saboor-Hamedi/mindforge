/**
 * @file src/utils/confirmDialog.ts
 * @description Lightweight promise-based in-app confirmation bus replacing blocking
 * native `window.confirm(...)` calls so confirmations work seamlessly inside iframes,
 * browsers, and packaged Tauri desktop windows.
 */

export interface ConfirmDialogRequest {
  title: string;
  message: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

interface PendingConfirm extends ConfirmDialogRequest {
  resolve: (confirmed: boolean) => void;
}

type Listener = (req: PendingConfirm | null) => void;

const listeners = new Set<Listener>();
let active: PendingConfirm | null = null;

function notify() {
  for (const fn of listeners) fn(active);
}

/** Subscribes a UI host component to confirmation dialog requests. */
export function subscribeConfirmDialog(listener: Listener): () => void {
  listeners.add(listener);
  listener(active);
  return () => {
    listeners.delete(listener);
  };
}

/** Resolves the currently active confirmation request (if any). */
export function resolveActiveConfirmDialog(confirmed: boolean): void {
  if (!active) return;
  const current = active;
  active = null;
  notify();
  current.resolve(confirmed);
}

/** Requests user confirmation via the mounted in-app `ConfirmDialogHost`. */
export function requestConfirmDialog(req: ConfirmDialogRequest): Promise<boolean> {
  if (active) {
    active.resolve(false);
    active = null;
  }
  return new Promise<boolean>((resolve) => {
    active = { ...req, resolve };
    notify();
  });
}
