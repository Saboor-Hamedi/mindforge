/**
 * @file src/utils/appVersion.ts
 * @description Single source of truth for the runtime application version injected at build time
 * from package.json via Vite's `__APP_VERSION__` define.
 */

export function getAppVersion(): string {
  if (typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()) {
    return __APP_VERSION__.trim().replace(/^v/i, '');
  }
  return '0.0.0';
}
