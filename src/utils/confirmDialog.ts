/**
 * @file src/utils/confirmDialog.ts
 * @description Lightweight promise-based in-app confirmation bus replacing blocking
 * native `window.confirm(...)` calls, with optional "Never ask me again" persistence
 * backed by `appConfigStore` (`~/.mindforge/appData/app_config.json`).
 */
import { getAppConfig, setAppConfig } from './appConfigStore';

export interface ConfirmDialogRequest {
  title: string;
  subtitle?: string;
  message: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  /** Optional checkbox label (defaults to "Never ask me again" when `dontAskAgainConfigKey` is set). */
  dontAskAgainLabel?: string;
  /** Optional `app_config.json` key; skips the dialog when already `true` and saves `true` on confirm + check. */
  dontAskAgainConfigKey?: string;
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
export function resolveActiveConfirmDialog(confirmed: boolean, dontAskAgain = false): void {
  if (!active) return;
  const current = active;
  active = null;
  notify();
  if (confirmed && dontAskAgain && current.dontAskAgainConfigKey) {
    setAppConfig(current.dontAskAgainConfigKey, true);
  }
  current.resolve(confirmed);
}

/** Requests user confirmation via the mounted in-app `ConfirmDialogHost`. */
export function requestConfirmDialog(req: ConfirmDialogRequest): Promise<boolean> {
  if (req.dontAskAgainConfigKey && getAppConfig<boolean>(req.dontAskAgainConfigKey, false)) {
    return Promise.resolve(true);
  }
  if (active) {
    active.resolve(false);
    active = null;
  }
  return new Promise<boolean>((resolve) => {
    active = { ...req, resolve };
    notify();
  });
}
