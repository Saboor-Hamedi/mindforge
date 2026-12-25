/**
 * @file src/features/marketplace/OpenVsxThemesPanel.tsx
 * @description Live Open VSX Registry Theme Browser with VS Code-style paginated
 * infinite scrolling (50 themes per page via IntersectionObserver), 5-minute client cache,
 * sort controls (Popular / Top Rated / Newest), Installed-only filter, shimmer skeletons,
 * live mini code preview cards on installed themes, and clean 1-click Install/Apply/Uninstall.
 * @calledBy src/components/MarketplaceView.tsx
 * @collaborators
 *  - src/features/marketplace/openVsxThemes.ts
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Palette,
  RefreshCw,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import {
  InstalledOpenVsxTheme,
  OpenVsxSortBy,
  OpenVsxThemeExtension,
  clearOpenVsxSearchCache,
  installOpenVsxThemeExtension,
  loadInstalledOpenVsxThemes,
  removeInstalledOpenVsxExtension,
  searchOpenVsxThemes,
} from './openVsxThemes';

const PAGE_SIZE = 50;

interface OpenVsxThemesPanelProps {
  query: string;
  palette: ThemePalette;
  activeCustomThemeId?: string | null;
  onApplyCustomTheme: (themeId: string | null) => void;
  onStatusToast?: (msg: string) => void;
  onInstalledCountChange?: (count: number) => void;
}

function formatDownloads(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

const SORT_OPTIONS: Array<{ id: OpenVsxSortBy; label: string }> = [
  { id: 'downloadCount', label: 'Popular' },
  { id: 'averageRating', label: 'Top Rated' },
  { id: 'timestamp', label: 'Newest' },
];

export const OpenVsxThemesPanel: React.FC<OpenVsxThemesPanelProps> = ({
  query,
  palette,
  activeCustomThemeId,
  onApplyCustomTheme,
  onStatusToast,
  onInstalledCountChange,
}) => {
  const [results, setResults] = useState<OpenVsxThemeExtension[]>([]);
  const [totalSize, setTotalSize] = useState(0);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [installed, setInstalled] = useState<InstalledOpenVsxTheme[]>(() => loadInstalledOpenVsxThemes());
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<OpenVsxSortBy>('downloadCount');
  const [installedOnly, setInstalledOnly] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const activeQueryRef = useRef(query);
  const activeSortRef = useRef(sortBy);
  activeQueryRef.current = query;
  activeSortRef.current = sortBy;

  useEffect(() => {
    onInstalledCountChange?.(installed.length);
  }, [installed.length, onInstalledCountChange]);

  // Initial / query / sort fetch (loads first 50 themes with AbortController + 5m cache)
  useEffect(() => {
    if (installedOnly) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const page = await searchOpenVsxThemes(query, PAGE_SIZE, 0, controller.signal, sortBy);
        if (controller.signal.aborted) return;
        setResults(page.extensions);
        setTotalSize(page.totalSize);
        setOffset(page.offset);
        setHasMore(page.hasMore);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Unable to reach Open VSX Registry');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, query.trim() ? 220 : 0);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, sortBy, installedOnly, refreshTick]);

  // Load next 50 themes cleanly and deduplicate by extension id
  const loadNextPage = useCallback(async () => {
    if (installedOnly || loading || loadingMore || !hasMore) return;
    const snapshotQuery = activeQueryRef.current;
    const snapshotSort = activeSortRef.current;
    setLoadingMore(true);
    try {
      const page = await searchOpenVsxThemes(snapshotQuery, PAGE_SIZE, offset, undefined, snapshotSort);
      if (snapshotQuery !== activeQueryRef.current || snapshotSort !== activeSortRef.current) return;
      setResults((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        const merged = [...prev];
        for (const ext of page.extensions) {
          if (!seen.has(ext.id)) {
            seen.add(ext.id);
            merged.push(ext);
          }
        }
        return merged;
      });
      setTotalSize(page.totalSize);
      setOffset(page.offset);
      setHasMore(page.hasMore);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load more themes');
    } finally {
      setLoadingMore(false);
    }
  }, [installedOnly, loading, loadingMore, hasMore, offset]);

  // Infinite scroll IntersectionObserver
  useEffect(() => {
    const sentinel = sentinelRef.current;
    const root = scrollContainerRef.current;
    if (!sentinel || !hasMore || installedOnly) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void loadNextPage();
        }
      },
      { root, rootMargin: '260px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, installedOnly, loadNextPage]);

  const installedByExt = useMemo(() => {
    const map = new Map<string, InstalledOpenVsxTheme[]>();
    for (const t of installed) {
      const arr = map.get(t.extensionId) ?? [];
      arr.push(t);
      map.set(t.extensionId, arr);
    }
    return map;
  }, [installed]);

  // When "Installed Only" is active, build cards directly from local offline cache
  const displayedExtensions = useMemo<OpenVsxThemeExtension[]>(() => {
    if (!installedOnly) return results;
    const q = query.trim().toLowerCase();
    const out: OpenVsxThemeExtension[] = [];
    for (const [extId, themes] of installedByExt.entries()) {
      const first = themes[0];
      if (!first) continue;
      if (
        q &&
        !first.extensionName.toLowerCase().includes(q) &&
        !first.publisher.toLowerCase().includes(q) &&
        !themes.some((t) => t.label.toLowerCase().includes(q))
      ) {
        continue;
      }
      out.push({
        id: extId,
        namespace: first.publisher,
        name: extId.split('.')[1] ?? first.extensionName,
        displayName: first.extensionName,
        description: `${themes.length} theme variant${themes.length === 1 ? '' : 's'} cached offline`,
        version: 'installed',
        downloadCount: 0,
        averageRating: null,
        iconUrl: null,
        downloadUrl: null,
        homepage: `https://open-vsx.org/extension/${first.publisher}/${extId.split('.')[1] ?? ''}`,
      });
    }
    return out;
  }, [installedOnly, results, installedByExt, query]);

  const handleInstall = async (ext: OpenVsxThemeExtension) => {
    setInstallingId(ext.id);
    try {
      const added = await installOpenVsxThemeExtension(ext);
      setInstalled(loadInstalledOpenVsxThemes());
      if (added[0]) {
        onApplyCustomTheme(added[0].id);
        onStatusToast?.(
          `Installed ${ext.displayName} (${added.length} theme${added.length === 1 ? '' : 's'}) · Applied "${added[0].label}"`
        );
      }
    } catch (err) {
      onStatusToast?.(err instanceof Error ? err.message : `Failed to install ${ext.displayName}`);
    } finally {
      setInstallingId(null);
    }
  };

  const handleRemoveExt = (extensionId: string, displayName: string) => {
    const wasActive = installed.some((t) => t.extensionId === extensionId && t.id === activeCustomThemeId);
    const next = removeInstalledOpenVsxExtension(extensionId);
    setInstalled(next);
    if (wasActive) onApplyCustomTheme(null);
    onStatusToast?.(`Uninstalled ${displayName}`);
  };

  return (
    <div
      ref={scrollContainerRef}
      className="mf-no-scrollbar flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-4"
    >
      {/* Installed Open VSX Themes Quick Switcher */}
      {installed.length > 0 && (
        <div
          className="rounded-xl p-3.5"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.72),
            border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
          }}
        >
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold" style={{ color: palette.text }}>
              <Palette className="h-3.5 w-3.5" style={{ color: palette.accent }} />
              <span>Installed Themes ({installed.length})</span>
            </div>
            {activeCustomThemeId && (
              <button
                type="button"
                onClick={() => {
                  onApplyCustomTheme(null);
                  onStatusToast?.('Switched back to built-in theme');
                }}
                className="cursor-pointer rounded px-2 py-0.5 text-[11px] transition-colors hover:bg-white/5"
                style={{ color: palette.muted }}
              >
                Use Built-in Theme
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {installed.map((t) => {
              const isActive = t.id === activeCustomThemeId;
              return (
                <div
                  key={t.id}
                  className="group flex items-center gap-1 rounded-lg pr-1 transition-colors"
                  style={{
                    backgroundColor: isActive
                      ? hexWithAlpha(palette.accent, 0.18)
                      : hexWithAlpha(palette.bg, 0.65),
                    border: `1px solid ${isActive ? palette.accent : hexWithAlpha(palette.border, 0.55)}`,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onApplyCustomTheme(t.id);
                      onStatusToast?.(`Applied theme: ${t.label}`);
                    }}
                    className="flex cursor-pointer items-center gap-2 py-1.5 pl-2.5 pr-1 text-left text-[11.5px]"
                    style={{ color: isActive ? palette.accent : palette.text }}
                  >
                    <span className="flex items-center gap-0.5">
                      {[t.palette.bg, t.palette.sidebarBg, t.palette.accent, t.palette.text].map((hex, i) => (
                        <span
                          key={i}
                          className="h-2.5 w-2.5 rounded-full"
                          style={{
                            backgroundColor: hex,
                            border: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
                          }}
                        />
                      ))}
                    </span>
                    <span className="max-w-[170px] truncate font-medium">{t.label}</span>
                    {isActive && <Check className="h-3 w-3 shrink-0" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveExt(t.extensionId, t.extensionName)}
                    title={`Uninstall ${t.extensionName}`}
                    className="flex h-5 w-5 cursor-pointer items-center justify-center rounded opacity-45 transition-opacity hover:bg-rose-500/20 hover:opacity-100"
                    style={{ color: '#FB7185' }}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Registry Controls: Counter, All/Installed Filter, Sort Selector & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2" style={{ color: palette.muted }}>
          <Globe className="h-3.5 w-3.5" style={{ color: palette.accent }} />
          <span>
            <strong style={{ color: palette.text }}>Open VSX</strong>
            {!installedOnly && totalSize > 0 && (
              <>
                {' '}· Showing <strong style={{ color: palette.text }}>{results.length}</strong> of{' '}
                <strong style={{ color: palette.text }}>{totalSize.toLocaleString()}</strong>
              </>
            )}
          </span>

          <div
            className="ml-1 flex items-center rounded-md p-0.5 text-[11px]"
            style={{
              backgroundColor: hexWithAlpha(palette.surface, 0.8),
              border: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
            }}
          >
            <button
              type="button"
              onClick={() => setInstalledOnly(false)}
              className="cursor-pointer rounded px-2 py-0.5 font-medium transition-colors"
              style={{
                backgroundColor: !installedOnly ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                color: !installedOnly ? palette.accent : palette.muted,
              }}
            >
              Browse
            </button>
            <button
              type="button"
              onClick={() => setInstalledOnly(true)}
              className="cursor-pointer rounded px-2 py-0.5 font-medium transition-colors"
              style={{
                backgroundColor: installedOnly ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                color: installedOnly ? palette.accent : palette.muted,
              }}
            >
              Installed ({installedByExt.size})
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!installedOnly && (
            <div
              className="flex items-center rounded-md p-0.5 text-[11px]"
              style={{
                backgroundColor: hexWithAlpha(palette.surface, 0.8),
                border: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
              }}
            >
              {SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSortBy(opt.id)}
                  className="cursor-pointer rounded px-2 py-0.5 font-medium transition-colors"
                  style={{
                    backgroundColor: sortBy === opt.id ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                    color: sortBy === opt.id ? palette.accent : palette.muted,
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              clearOpenVsxSearchCache();
              setRefreshTick((n) => n + 1);
            }}
            className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] transition-colors hover:bg-white/5"
            style={{ color: palette.muted }}
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          className="flex items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 text-xs"
          style={{
            backgroundColor: hexWithAlpha('#F43F5E', 0.1),
            border: `1px solid ${hexWithAlpha('#F43F5E', 0.35)}`,
            color: '#FDA4AF',
          }}
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              clearOpenVsxSearchCache();
              setRefreshTick((n) => n + 1);
            }}
            className="shrink-0 cursor-pointer rounded px-2 py-0.5 text-[11px] font-semibold hover:bg-rose-500/20"
            style={{ color: '#FDA4AF', border: `1px solid ${hexWithAlpha('#FB7185', 0.45)}` }}
          >
            Retry
          </button>
        </div>
      )}

      {/* Smooth Shimmer Skeletons during Initial Load */}
      {loading && displayedExtensions.length === 0 ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 9 }).map((_, idx) => (
            <div
              key={idx}
              className="flex h-[142px] animate-pulse flex-col justify-between rounded-xl p-3.5"
              style={{
                backgroundColor: hexWithAlpha(palette.surface, 0.55),
                border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
              }}
            >
              <div className="flex items-start gap-3">
                <div className="h-9 w-9 shrink-0 rounded-lg" style={{ backgroundColor: hexWithAlpha(palette.border, 0.5) }} />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-2/3 rounded" style={{ backgroundColor: hexWithAlpha(palette.border, 0.55) }} />
                  <div className="h-2.5 w-1/2 rounded" style={{ backgroundColor: hexWithAlpha(palette.border, 0.35) }} />
                  <div className="h-2.5 w-full rounded" style={{ backgroundColor: hexWithAlpha(palette.border, 0.3) }} />
                </div>
              </div>
              <div className="ml-auto h-6 w-24 rounded-md" style={{ backgroundColor: hexWithAlpha(palette.border, 0.45) }} />
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {displayedExtensions.map((ext) => {
              const extThemes = installedByExt.get(ext.id) ?? [];
              const isInstalled = extThemes.length > 0;
              const activeVariant = extThemes.find((t) => t.id === activeCustomThemeId) ?? extThemes[0] ?? null;
              const isExtActive = extThemes.some((t) => t.id === activeCustomThemeId);
              const isInstalling = installingId === ext.id;

              return (
                <div
                  key={ext.id}
                  className="flex flex-col justify-between gap-3 rounded-xl p-3.5 transition-all duration-150"
                  style={{
                    backgroundColor: hexWithAlpha(palette.surface, 0.72),
                    border: `1px solid ${hexWithAlpha(
                      isExtActive ? '#34D399' : isInstalled ? palette.accent : palette.border,
                      isExtActive ? 0.72 : isInstalled ? 0.5 : 0.6
                    )}`,
                  }}
                >
                  <div className="flex items-start gap-3">
                    {ext.iconUrl ? (
                      <img
                        src={ext.iconUrl}
                        alt=""
                        loading="lazy"
                        className="h-9 w-9 shrink-0 rounded-lg object-cover"
                        style={{ backgroundColor: hexWithAlpha(palette.bg, 0.8) }}
                      />
                    ) : (
                      <div
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold"
                        style={{
                          backgroundColor: hexWithAlpha(palette.accent, 0.16),
                          color: palette.accent,
                        }}
                      >
                        {ext.displayName.slice(0, 2).toUpperCase()}
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[12.5px] font-semibold" style={{ color: palette.text }}>
                          {ext.displayName}
                        </span>
                        <span className="shrink-0 font-mono text-[10px]" style={{ color: palette.muted }}>
                          {ext.version === 'installed' ? 'cached' : `v${ext.version}`}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px]" style={{ color: palette.muted }}>
                        <span className="truncate">{ext.namespace}</span>
                        {ext.downloadCount > 0 && (
                          <>
                            <span>·</span>
                            <span className="tabular-nums">{formatDownloads(ext.downloadCount)}</span>
                          </>
                        )}
                        {ext.averageRating !== null && ext.averageRating > 0 && (
                          <>
                            <span>·</span>
                            <span className="inline-flex items-center gap-0.5 tabular-nums text-amber-400">
                              <Star className="h-2.5 w-2.5 fill-amber-400" />
                              {ext.averageRating.toFixed(1)}
                            </span>
                          </>
                        )}
                      </div>
                      <p
                        className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed"
                        style={{ color: hexWithAlpha(palette.text, 0.78) }}
                      >
                        {ext.description}
                      </p>
                    </div>
                  </div>

                  {/* Live Mini Code Preview + Variant Swatches once Installed */}
                  {isInstalled && activeVariant && (
                    <div className="space-y-2">
                      <div
                        className="flex items-center justify-between rounded-lg px-2.5 py-1.5 font-mono text-[10px]"
                        style={{
                          backgroundColor: activeVariant.palette.bg,
                          border: `1px solid ${activeVariant.palette.border}`,
                        }}
                      >
                        <div className="truncate">
                          <span style={{ color: activeVariant.palette.accent }}>def </span>
                          <span style={{ color: activeVariant.palette.highlight }}>query</span>
                          <span style={{ color: activeVariant.palette.text }}>(db): </span>
                          <span style={{ color: activeVariant.palette.muted }}># {activeVariant.label}</span>
                        </div>
                        <span
                          className="ml-2 h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: activeVariant.palette.accent }}
                        />
                      </div>

                      {extThemes.length > 1 && (
                        <div className="flex flex-wrap gap-1.5">
                          {extThemes.map((t) => {
                            const active = t.id === activeCustomThemeId;
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => {
                                  onApplyCustomTheme(t.id);
                                  onStatusToast?.(`Applied theme: ${t.label}`);
                                }}
                                className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-0.5 text-[10.5px]"
                                style={{
                                  backgroundColor: active
                                    ? hexWithAlpha(palette.accent, 0.2)
                                    : hexWithAlpha(palette.bg, 0.65),
                                  border: `1px solid ${active ? palette.accent : hexWithAlpha(palette.border, 0.5)}`,
                                  color: active ? palette.accent : palette.text,
                                }}
                              >
                                <span
                                  className="h-2 w-2 rounded-full"
                                  style={{ backgroundColor: t.palette.bg, border: `1px solid ${t.palette.accent}` }}
                                />
                                <span className="max-w-[120px] truncate">{t.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      {isExtActive ? (
                        <span
                          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-semibold"
                          style={{
                            backgroundColor: hexWithAlpha('#34D399', 0.16),
                            color: '#34D399',
                          }}
                        >
                          <Check className="h-3 w-3" />
                          Active
                        </span>
                      ) : isInstalled ? (
                        <span className="text-[10.5px]" style={{ color: palette.muted }}>
                          Installed
                        </span>
                      ) : ext.homepage ? (
                        <a
                          href={ext.homepage}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[10.5px] opacity-65 transition-opacity hover:opacity-100"
                          style={{ color: palette.muted }}
                        >
                          <ExternalLink className="h-2.5 w-2.5" />
                          <span>Details</span>
                        </a>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {isInstalled ? (
                        <>
                          {!isExtActive && extThemes[0] && (
                            <button
                              type="button"
                              onClick={() => {
                                onApplyCustomTheme(extThemes[0].id);
                                onStatusToast?.(`Applied theme: ${extThemes[0].label}`);
                              }}
                              className="flex h-7 cursor-pointer items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold transition-opacity hover:opacity-90"
                              style={{
                                backgroundColor: palette.accent,
                                color: palette.bg,
                              }}
                            >
                              <Check className="h-3 w-3" />
                              <span>Apply</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveExt(ext.id, ext.displayName)}
                            className="flex h-7 cursor-pointer items-center gap-1 rounded-md px-2.5 text-[11px] font-medium transition-colors hover:bg-rose-500/15"
                            style={{
                              color: '#FB7185',
                              border: `1px solid ${hexWithAlpha('#FB7185', 0.35)}`,
                            }}
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Uninstall</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={isInstalling}
                          onClick={() => void handleInstall(ext)}
                          className="flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-3 text-[11px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
                          style={{
                            backgroundColor: palette.accent,
                            color: palette.bg,
                          }}
                        >
                          {isInstalling ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Download className="h-3 w-3" />
                          )}
                          <span>{isInstalling ? 'Installing…' : 'Install & Apply'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Infinite Scroll Sentinel & Load-More Footer */}
          {!installedOnly && (
            <div ref={sentinelRef} className="flex items-center justify-center py-4 text-xs">
              {loadingMore ? (
                <div className="flex items-center gap-2" style={{ color: palette.muted }}>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: palette.accent }} />
                  <span>Loading next {PAGE_SIZE} themes…</span>
                </div>
              ) : hasMore ? (
                <button
                  type="button"
                  onClick={() => void loadNextPage()}
                  className="cursor-pointer rounded-md px-3 py-1.5 text-[11px] font-medium transition-colors hover:bg-white/5"
                  style={{
                    color: palette.accent,
                    border: `1px solid ${hexWithAlpha(palette.border, 0.65)}`,
                  }}
                >
                  Load more themes ({results.length} / {totalSize.toLocaleString()})
                </button>
              ) : results.length > 0 ? (
                <span className="text-[11px]" style={{ color: palette.muted }}>
                  End of results · {results.length} themes loaded
                </span>
              ) : (
                <span className="text-[11px]" style={{ color: palette.muted }}>
                  No themes matched &ldquo;{query}&rdquo;.
                </span>
              )}
            </div>
          )}

          {installedOnly && displayedExtensions.length === 0 && (
            <div className="py-12 text-center text-xs" style={{ color: palette.muted }}>
              {installed.length === 0
                ? 'No Open VSX themes installed yet — switch to Browse to install any theme.'
                : `No installed themes match "${query}".`}
            </div>
          )}
        </>
      )}
    </div>
  );
};
