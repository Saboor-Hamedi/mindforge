/**
 * @file src/components/UpdateWizardModal.tsx
 * @description Cross-platform, OS-aware MF IDE Updater & Installer Wizard. Checks live
 * GitHub Releases for Windows (`.exe` / `.msi`), macOS Universal (`.dmg`), and Linux
 * (`.AppImage` / `.deb`), compares semver against the installed version, and provides
 * direct 1-click native downloads or copyable terminal install commands.
 * @calledBy src/appContainer/AppModalsLayer.tsx
 * @collaborators
 *  - src/features/updater/releaseClient.ts
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { ThemePalette } from '../types';
import { hexWithAlpha } from '../data/themes';
import { Version, getAppVersion } from './Version';
import {
  buildInstallCommand,
  detectHostPlatform,
  fetchLiveReleaseInfo,
  formatBytes,
  LiveReleaseInfo,
  TargetPlatform,
} from '../features/updater/releaseClient';

interface UpdateWizardModalProps {
  open: boolean;
  palette: ThemePalette;
  onStatusToast?: (msg: string) => void;
  onClose: () => void;
}

const STEPS = [
  { id: 1, label: 'Release' },
  { id: 2, label: 'Platform' },
  { id: 3, label: 'Download' },
  { id: 4, label: 'Done' },
];

const PLATFORM_LABELS: Record<TargetPlatform, string> = {
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
};

export const UpdateWizardModal: React.FC<UpdateWizardModalProps> = ({
  open,
  palette,
  onStatusToast,
  onClose,
}) => {
  const [step, setStep] = useState(1);
  const [platform, setPlatform] = useState<TargetPlatform>(() => detectHostPlatform());
  const [release, setRelease] = useState<LiveReleaseInfo | null>(null);
  const [selectedAssetName, setSelectedAssetName] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const loadReleaseInfo = async () => {
    setLoading(true);
    setError(null);
    try {
      const info = await fetchLiveReleaseInfo();
      setRelease(info);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to check for updates');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setCopiedCmd(false);
    setPlatform(detectHostPlatform());
    void loadReleaseInfo();
  }, [open]);

  const platformAssets = useMemo(() => {
    if (!release) return [];
    return release.assets.filter((a) => a.platform === platform);
  }, [release, platform]);

  useEffect(() => {
    if (platformAssets.length > 0 && !platformAssets.some((a) => a.name === selectedAssetName)) {
      setSelectedAssetName(platformAssets[0].name);
    }
  }, [platformAssets, selectedAssetName]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activeAsset = platformAssets.find((a) => a.name === selectedAssetName) ?? platformAssets[0] ?? null;
  const installCmd = buildInstallCommand(platform, activeAsset);

  const handleCopyCommand = () => {
    void navigator.clipboard?.writeText(installCmd);
    setCopiedCmd(true);
    onStatusToast?.(`Copied ${PLATFORM_LABELS[platform]} install command`);
    window.setTimeout(() => setCopiedCmd(false), 1600);
  };

  const handleDirectDownload = () => {
    const targetUrl = activeAsset?.url ?? release?.releaseUrl;
    if (!targetUrl) return;
    const a = document.createElement('a');
    a.href = targetUrl;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
    onStatusToast?.(`Downloading ${activeAsset?.name ?? 'MF IDE installer'}…`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-xs"
      style={{ backgroundColor: hexWithAlpha('#000000', 0.62) }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="mf-tooltip-pop w-full max-w-lg overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: palette.bg,
          border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
          color: palette.text,
          fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
        }}
      >
        {/* Header with App Icon & Name */}
        <div
          className="flex items-center justify-between px-5 py-3.5"
          style={{
            backgroundColor: palette.sidebarBg,
            borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
          }}
        >
          <div className="flex items-center gap-2.5">
            <img src="/icon.png" alt="MF IDE" className="h-6 w-6 rounded-md object-contain shadow-sm" />
            <div className="flex items-baseline gap-2">
              <span className="text-sm font-semibold">MF IDE</span>
              <span className="text-[11px]" style={{ color: palette.muted }}>
                Updater
              </span>
            </div>
            {release && (
              <span className="font-mono text-xs tabular-nums" style={{ color: palette.muted }}>
                v{release.version}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void loadReleaseInfo()}
              data-tooltip="Check GitHub Releases"
              className="cursor-pointer rounded-md p-1 opacity-70 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-md p-1 opacity-70 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 4-Step Progress Rail */}
        <div
          className="grid grid-cols-4 gap-2 px-5 py-3 text-[11px]"
          style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.35)}` }}
        >
          {STEPS.map((s) => {
            const done = step > s.id;
            const current = step === s.id;
            return (
              <div key={s.id} className="flex items-center gap-1.5">
                <span
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-semibold tabular-nums"
                  style={{
                    backgroundColor: done || current ? palette.accent : hexWithAlpha(palette.surface, 0.9),
                    color: done || current ? palette.bg : palette.muted,
                  }}
                >
                  {done ? <Check className="h-2.5 w-2.5" /> : s.id}
                </span>
                <span className="truncate font-medium" style={{ color: current ? palette.text : palette.muted }}>
                  {s.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Body */}
        <div className="min-h-[248px] px-5 py-5">
          {loading ? (
            <div className="flex h-48 items-center justify-center gap-2 text-xs" style={{ color: palette.muted }}>
              <RefreshCw className="h-4 w-4 animate-spin" style={{ color: palette.accent }} />
              <span>Checking latest GitHub Release…</span>
            </div>
          ) : error ? (
            <div className="space-y-3 py-6 text-center text-xs">
              <p className="text-rose-400">{error}</p>
              <button
                type="button"
                onClick={() => void loadReleaseInfo()}
                className="cursor-pointer rounded-lg px-3 py-1.5 font-medium"
                style={{ backgroundColor: palette.surface, color: palette.text }}
              >
                Retry
              </button>
            </div>
          ) : step === 1 && release ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <img
                    src="/icon.png"
                    alt="MF IDE"
                    className="h-11 w-11 shrink-0 rounded-xl object-contain shadow-md"
                    style={{
                      backgroundColor: hexWithAlpha(palette.surface, 0.7),
                      border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
                      padding: '4px',
                    }}
                  />
                  <div>
                    <h3 className="text-base font-semibold">
                      MF IDE v{release.version}
                    </h3>
                    <p className="mt-0.5 text-xs" style={{ color: palette.muted }}>
                      Installed: <Version version={release.currentVersion} /> · Detected: {PLATFORM_LABELS[platform]}
                    </p>
                  </div>
                </div>
                <span
                  className="rounded-full px-2 py-0.5 font-mono text-[10.5px] font-medium"
                  style={{
                    backgroundColor: hexWithAlpha(release.hasUpdate ? palette.accent : '#34D399', 0.14),
                    color: release.hasUpdate ? palette.accent : '#34D399',
                  }}
                >
                  {release.hasUpdate ? 'Update Available' : 'Up to Date'}
                </span>
              </div>

              <div
                className="space-y-2 rounded-xl p-3.5 text-xs"
                style={{
                  backgroundColor: hexWithAlpha(palette.surface, 0.55),
                  border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                }}
              >
                <div className="flex items-center justify-between font-semibold" style={{ color: palette.text }}>
                  <span>Release Notes</span>
                  <a
                    href={release.releaseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[10.5px] font-medium hover:underline"
                    style={{ color: palette.accent }}
                  >
                    GitHub <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <ul className="space-y-1.5 pl-4" style={{ color: hexWithAlpha(palette.text, 0.85) }}>
                  {release.notes.map((n, i) => (
                    <li key={i} className="list-disc leading-relaxed">
                      {n}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : step === 2 && release ? (
            <div className="space-y-3.5">
              {/* OS Selector Pills */}
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium" style={{ color: palette.muted }}>
                  Select target platform &amp; installer:
                </span>
                <div
                  className="flex rounded-lg p-0.5 text-[11px]"
                  style={{ backgroundColor: palette.surface, border: `1px solid ${hexWithAlpha(palette.border, 0.5)}` }}
                >
                  {(['windows', 'macos', 'linux'] as TargetPlatform[]).map((os) => (
                    <button
                      key={os}
                      type="button"
                      onClick={() => setPlatform(os)}
                      className="cursor-pointer rounded-md px-2 py-0.5 font-medium transition-colors"
                      style={{
                        backgroundColor: platform === os ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                        color: platform === os ? palette.accent : palette.muted,
                      }}
                    >
                      {PLATFORM_LABELS[os]}
                    </button>
                  ))}
                </div>
              </div>

              {platformAssets.length === 0 ? (
                <div
                  className="rounded-xl p-4 text-center text-xs"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.5), color: palette.muted }}
                >
                  No {PLATFORM_LABELS[platform]} installer attached to this release yet — open GitHub Releases to check build progress.
                </div>
              ) : (
                <div className="space-y-2">
                  {platformAssets.map((asset) => {
                    const selected = activeAsset?.name === asset.name;
                    return (
                      <button
                        key={asset.name}
                        type="button"
                        onClick={() => setSelectedAssetName(asset.name)}
                        className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-3.5 py-3 text-left transition-colors"
                        style={{
                          backgroundColor: selected
                            ? hexWithAlpha(palette.accent, 0.14)
                            : hexWithAlpha(palette.surface, 0.45),
                          border: `1px solid ${selected ? palette.accent : hexWithAlpha(palette.border, 0.45)}`,
                        }}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Laptop className="h-4 w-4 shrink-0" style={{ color: selected ? palette.accent : palette.muted }} />
                          <div className="min-w-0">
                            <div className="truncate font-mono text-xs font-semibold" style={{ color: palette.text }}>
                              {asset.name}
                            </div>
                            <div className="mt-0.5 text-[10.5px]" style={{ color: palette.muted }}>
                              Native {PLATFORM_LABELS[platform]} (.{asset.kind})
                              {asset.sizeBytes ? ` · ${formatBytes(asset.sizeBytes)}` : ''}
                            </div>
                          </div>
                        </div>
                        {selected && <Check className="h-4 w-4 shrink-0" style={{ color: palette.accent }} />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : step === 3 && release ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <span>
                  Download MF IDE v{release.version} for {PLATFORM_LABELS[platform]}
                </span>
              </div>

              <button
                type="button"
                onClick={handleDirectDownload}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-opacity hover:opacity-95"
                style={{ backgroundColor: palette.accent, color: palette.bg }}
              >
                <Download className="h-4 w-4" />
                <span>Download {activeAsset?.name ?? 'Installer'}</span>
              </button>

              <div
                className="rounded-xl p-3.5"
                style={{
                  backgroundColor: palette.sidebarBg,
                  border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
                }}
              >
                <div className="mb-1.5 flex items-center justify-between text-[11px]" style={{ color: palette.muted }}>
                  <span>Or install via Terminal ({PLATFORM_LABELS[platform]})</span>
                  <button
                    type="button"
                    onClick={handleCopyCommand}
                    className="flex cursor-pointer items-center gap-1 font-medium"
                    style={{ color: palette.accent }}
                  >
                    {copiedCmd ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedCmd ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <pre className="overflow-x-auto font-mono text-[11px] leading-relaxed" style={{ color: palette.text }}>
                  {installCmd}
                </pre>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-6 text-center">
              <div className="relative">
                <img
                  src="/icon.png"
                  alt="MF IDE"
                  className="h-14 w-14 rounded-2xl object-contain shadow-lg"
                  style={{
                    backgroundColor: hexWithAlpha(palette.surface, 0.7),
                    border: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
                    padding: '6px',
                  }}
                />
                <CheckCircle2
                  className="absolute -right-1.5 -bottom-1.5 h-5 w-5 rounded-full text-emerald-400"
                  style={{ backgroundColor: palette.bg }}
                />
              </div>
              <h3 className="mt-3.5 text-base font-semibold">MF IDE Is Ready</h3>
              <p className="mt-1 max-w-sm text-xs leading-relaxed" style={{ color: palette.muted }}>
                Run the downloaded installer to update MF IDE v{release?.version ?? getAppVersion()} on{' '}
                {PLATFORM_LABELS[platform]}.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="flex items-center justify-between px-5 py-3.5"
          style={{
            backgroundColor: palette.sidebarBg,
            borderTop: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
          }}
        >
          <button
            type="button"
            onClick={() => (step > 1 && step < 4 ? setStep(step - 1) : onClose())}
            className="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium"
            style={{ color: palette.muted }}
          >
            {step > 1 && step < 4 ? 'Back' : 'Close'}
          </button>

          {step < 4 ? (
            <button
              type="button"
              disabled={loading || Boolean(error)}
              onClick={() => setStep(step + 1)}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold whitespace-nowrap disabled:opacity-40"
              style={{ backgroundColor: palette.accent, color: palette.bg }}
            >
              <span>Next</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold whitespace-nowrap"
              style={{ backgroundColor: palette.accent, color: palette.bg }}
            >
              <Check className="h-3.5 w-3.5" />
              <span>Done</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
