/**
 * @file src/utils/appEventBus.ts
 * @description Single typed event bus for all cross-component `mindforge:*` window events.
 * Enforces exact event names and payload shapes at compile time so emitters and listeners
 * never drift apart silently.
 */

export interface AppEventMap {
  // Editor
  'mindforge:find-in-file': { replace?: boolean };
  'mindforge:find-step': { dir?: 1 | -1 };
  'mindforge:close-find-bar': undefined;
  'mindforge:open-editor-menu': undefined;
  'mindforge:rename-symbol': undefined;
  'mindforge:toggle-live-preview': undefined;
  'mindforge:insert-snippet': { code: string; lang?: string };

  // Terminal
  'mindforge:focus-terminal': undefined;
  'mindforge:cycle-terminal-session': { dir?: 1 | -1 };
  'mindforge:new-terminal-session': undefined;
  'mindforge:split-terminal': undefined;
  'mindforge:clear-terminal': undefined;
  'mindforge:close-terminal-session': undefined;
  'mindforge:toggle-terminal-sessions': undefined;
  'mindforge:terminal-default-profile-changed': string | null;

  // Workbench & Panels
  'mindforge:toggle-problems': { open?: boolean } | undefined;
  'mindforge:toggle-recorder': undefined;
  'mindforge:open-settings-tab': { section: string };
  'mindforge:open-marketplace': undefined;
  'mindforge:focus-marketplace-search': undefined;
  'mindforge:install-plugin': { pluginId: string };
  'mindforge:open-theme-picker': undefined;
  'mindforge:open-icon-theme-picker': undefined;
  'mindforge:explorer-inline-create': { kind?: 'file' | 'folder'; parentId?: string | null };
  'mindforge:reveal-node': { nodeId: string };
  'mindforge:workspace-switched': { rootPath: string | null };

  // Data, Extensions, Git & Updates
  'mindforge:git-refresh': undefined;
  'mindforge:db-refresh': undefined;
  'mindforge:extensions-changed': undefined;
  'mindforge:icon-theme-changed': string;
  'mindforge:github-auth-changed': undefined;
  'mindforge:update-available': unknown;
}

export type AppEventName = keyof AppEventMap;

type NoPayloadEventName = {
  [K in AppEventName]: undefined extends AppEventMap[K] ? K : never;
}[AppEventName];

type PayloadEventName = Exclude<AppEventName, NoPayloadEventName>;

export function emitAppEvent<K extends NoPayloadEventName>(name: K, detail?: AppEventMap[K]): void;
export function emitAppEvent<K extends PayloadEventName>(name: K, detail: AppEventMap[K]): void;
export function emitAppEvent<K extends AppEventName>(name: K, detail?: AppEventMap[K]): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    detail === undefined ? new CustomEvent(name) : new CustomEvent(name, { detail })
  );
}

export function onAppEvent<K extends AppEventName>(
  name: K,
  handler: (detail: AppEventMap[K]) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (evt: Event) => {
    handler((evt as CustomEvent<AppEventMap[K]>).detail);
  };
  window.addEventListener(name, listener);
  return () => window.removeEventListener(name, listener);
}
