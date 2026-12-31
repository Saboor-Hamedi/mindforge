/**
 * @file src/features/updater/releaseClient.ts
 * @description Cross-platform OS detection, semver comparison, and live GitHub Releases
 * client (with `/api/release` fallback) for the MF IDE Updater & Installer Wizard.
 * @calledBy src/components/UpdateWizardModal.tsx
 */

import { getAppVersion } from '../../utils/appVersion';

export type TargetPlatform = 'windows' | 'macos' | 'linux';

export interface ReleaseAssetInfo {
  name: string;
  url: string;
  sizeBytes?: number;
  kind: 'exe' | 'msi' | 'dmg' | 'pkg' | 'appimage' | 'deb' | 'tarball' | 'other';
  platform: TargetPlatform | 'unknown';
}

export interface LiveReleaseInfo {
  version: string;
  currentVersion: string;
  hasUpdate: boolean;
  publishedAt: string;
  releaseUrl: string;
  notes: string[];
  assets: ReleaseAssetInfo[];
  source: 'github' | 'local';
}

export const GITHUB_REPO = 'Saboor-Hamedi/mindforge';
export const UPDATE_AVAILABLE_EVENT = 'mindforge:update-available';

export function broadcastUpdateInfo(info: LiveReleaseInfo): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<LiveReleaseInfo>(UPDATE_AVAILABLE_EVENT, { detail: info }));
}

/** Detect the host OS from browser/WebView navigator metadata. */
export function detectHostPlatform(): TargetPlatform {
  if (typeof navigator === 'undefined') return 'windows';
  const ua = `${navigator.userAgent} ${navigator.platform}`.toLowerCase();
  if (ua.includes('mac') || ua.includes('darwin')) return 'macos';
  if (ua.includes('linux') && !ua.includes('android')) return 'linux';
  return 'windows';
}

/** Compare two semver strings (`a > b` returns `1`, `a < b` returns `-1`, equal returns `0`). */
export function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) > (pb[i] ?? 0)) return 1;
    if ((pa[i] ?? 0) < (pb[i] ?? 0)) return -1;
  }
  return 0;
}

function classifyAsset(name: string, url: string, sizeBytes?: number): ReleaseAssetInfo {
  const lower = name.toLowerCase();
  if (lower.endsWith('.exe')) return { name, url, sizeBytes, kind: 'exe', platform: 'windows' };
  if (lower.endsWith('.msi')) return { name, url, sizeBytes, kind: 'msi', platform: 'windows' };
  if (lower.endsWith('.dmg')) return { name, url, sizeBytes, kind: 'dmg', platform: 'macos' };
  if (lower.endsWith('.pkg')) return { name, url, sizeBytes, kind: 'pkg', platform: 'macos' };
  if (lower.endsWith('.appimage')) return { name, url, sizeBytes, kind: 'appimage', platform: 'linux' };
  if (lower.endsWith('.deb')) return { name, url, sizeBytes, kind: 'deb', platform: 'linux' };
  if (lower.endsWith('.tar.gz')) {
    return { name, url, sizeBytes, kind: 'tarball', platform: lower.includes('mac') ? 'macos' : 'linux' };
  }
  return { name, url, sizeBytes, kind: 'other', platform: 'unknown' };
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

function isJsonResponse(resp: Response): boolean {
  const ct = resp.headers.get('content-type') ?? '';
  return ct.toLowerCase().includes('application/json');
}

async function safeParseJson<T>(resp: Response): Promise<T | null> {
  if (!isJsonResponse(resp)) return null;
  const text = await resp.text();
  const trimmed = text.trimStart();
  if (!trimmed || trimmed.startsWith('<')) return null;
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    return null;
  }
}

/** Fetch live release metadata from GitHub Releases API, falling back to `/api/release`. */
export async function fetchLiveReleaseInfo(): Promise<LiveReleaseInfo> {
  let localVersion = getAppVersion();
  let localNotes: string[] = [];
  let localPublishedAt = new Date().toISOString();

  try {
    const localResp = await fetch('/api/release', { cache: 'no-store' });
    if (localResp.ok) {
      const localData = await safeParseJson<{
        version?: string;
        notes?: string[];
        releasedAt?: string;
      }>(localResp);
      if (localData?.version) localVersion = localData.version;
      if (Array.isArray(localData?.notes)) localNotes = localData.notes;
      if (localData?.releasedAt) localPublishedAt = localData.releasedAt;
    }
  } catch {
    // ignore local fallback error (e.g. packaged Tauri app without Express dev server)
  }

  try {
    const ghResp = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (ghResp.ok) {
      const gh = await safeParseJson<{
        tag_name?: string;
        published_at?: string;
        html_url?: string;
        body?: string;
        assets?: Array<{ name: string; browser_download_url: string; size?: number }>;
      }>(ghResp);
      if (gh) {
        const version = (gh.tag_name ?? localVersion).replace(/^v/i, '');
        const assets = (gh.assets ?? [])
          .map((a) => classifyAsset(a.name, a.browser_download_url, a.size))
          .filter((a) => a.platform !== 'unknown');
        const parsedNotes = (gh.body ?? '')
          .split('\n')
          .map((l) => l.replace(/^[-*•]\s*/, '').trim())
          .filter((l) => l && !l.startsWith('#') && !l.startsWith('|'))
          .slice(0, 6);

        return {
          version,
          currentVersion: localVersion,
          hasUpdate: compareSemver(version, localVersion) > 0,
          publishedAt: gh.published_at ?? localPublishedAt,
          releaseUrl: gh.html_url ?? `https://github.com/${GITHUB_REPO}/releases/latest`,
          notes: parsedNotes.length > 0 ? parsedNotes : localNotes,
          assets,
          source: 'github',
        };
      }
    }
  } catch {
    // offline or rate-limited -> fall back cleanly to local manifest
  }

  const tag = `v${localVersion}`;
  const base = `https://github.com/${GITHUB_REPO}/releases/download/${tag}`;
  return {
    version: localVersion,
    currentVersion: localVersion,
    hasUpdate: false,
    publishedAt: localPublishedAt,
    releaseUrl: `https://github.com/${GITHUB_REPO}/releases/tag/${tag}`,
    notes: localNotes.length > 0 ? localNotes : ['Cross-platform native desktop build for Windows, macOS, and Linux.'],
    assets: [
      classifyAsset(`MF IDE_${localVersion}_x64-setup.exe`, `${base}/MF.IDE_${localVersion}_x64-setup.exe`),
      classifyAsset(`MF IDE_${localVersion}_x64_en-US.msi`, `${base}/MF.IDE_${localVersion}_x64_en-US.msi`),
      classifyAsset(`MF IDE_${localVersion}_universal.dmg`, `${base}/MF.IDE_${localVersion}_universal.dmg`),
      classifyAsset(`MF IDE_${localVersion}_amd64.AppImage`, `${base}/MF.IDE_${localVersion}_amd64.AppImage`),
      classifyAsset(`MF IDE_${localVersion}_amd64.deb`, `${base}/MF.IDE_${localVersion}_amd64.deb`),
    ],
    source: 'local',
  };
}

export function buildInstallCommand(platform: TargetPlatform, asset: ReleaseAssetInfo | null): string {
  if (!asset) {
    return `https://github.com/${GITHUB_REPO}/releases/latest`;
  }
  if (platform === 'windows') {
    return `Invoke-WebRequest -Uri "${asset.url}" -OutFile "${asset.name}"; Start-Process ".\\${asset.name}"`;
  }
  if (platform === 'macos') {
    return `curl -fLO "${asset.url}" && open "${asset.name}"`;
  }
  if (asset.kind === 'deb') {
    return `curl -fLO "${asset.url}" && sudo apt install -y "./${asset.name}"`;
  }
  return `curl -fLO "${asset.url}" && chmod +x "${asset.name}" && "./${asset.name}"`;
}

/** Downloads the release installer to `~/.mindforge/updates/<filename>` via Tauri Rust or Express backend. */
export async function downloadUpdateAsset(
  url: string,
  filename: string,
  totalBytes?: number,
  onProgress?: (pct: number) => void
): Promise<{ ok: boolean; path?: string; error?: string }> {
  let unlisten: (() => void) | null = null;
  try {
    const isTauri =
      typeof window !== 'undefined' &&
      ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
    if (isTauri) {
      const { invoke } = await import('@tauri-apps/api/core');
      if (onProgress) {
        const { listen } = await import('@tauri-apps/api/event');
        unlisten = await listen<number>('update:progress', (ev) => {
          if (typeof ev.payload === 'number' && Number.isFinite(ev.payload)) {
            onProgress(Math.max(0, Math.min(100, Math.round(ev.payload))));
          }
        });
      }
      const savedPath = await invoke<string>('download_update_installer', {
        url,
        filename,
        totalBytes: totalBytes ?? null,
      });
      onProgress?.(100);
      return { ok: true, path: savedPath };
    }
    onProgress?.(10);
    const resp = await fetch('/api/update/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, filename }),
    });
    const data = await safeParseJson<{ ok?: boolean; path?: string; error?: string }>(resp);
    if (!resp.ok || !data?.ok || !data.path) {
      return { ok: false, error: data?.error ?? `Download failed (HTTP ${resp.status})` };
    }
    onProgress?.(100);
    return { ok: true, path: data.path };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Download failed' };
  } finally {
    unlisten?.();
  }
}

/** Launches the downloaded update installer and restarts/closes the app. */
export async function launchDownloadedUpdate(
  installerPath: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const isTauri =
      typeof window !== 'undefined' &&
      ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);
    if (isTauri) {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('launch_update_installer', { installerPath });
      return { ok: true };
    }
    const resp = await fetch('/api/update/launch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: installerPath }),
    });
    const data = await safeParseJson<{ ok?: boolean; error?: string }>(resp);
    if (!resp.ok || !data?.ok) {
      return { ok: false, error: data?.error ?? 'Failed to launch installer' };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to launch installer' };
  }
}
