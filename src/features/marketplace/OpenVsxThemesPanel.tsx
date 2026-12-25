/**
 * @file src/features/marketplace/OpenVsxThemesPanel.tsx
 * @description VS Code-style Master-Detail Open VSX Theme Marketplace.
 * Left rail: clean, uncrowded scrollable list (50 themes per page with infinite scroll).
 * Right pane: spacious detail view with publisher metadata, 1-click Install & Apply /
 * Apply / Uninstall, multi-variant switcher, and live Python + SQL theme preview.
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
  Loader2,
  Palette,
  RefreshCw,
  Star,
  Trash2,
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
  { id: 'averageRating', label: 'Rated' },
  { id: 'timestamp', label: 'New' },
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const listScrollRef = useRef<HTMLDivElement | null>(null);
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
        setSelectedId((prev) =>
          prev && page.extensions.some((e) => e.id === prev) ? prev : (page.extensions[0]?.id ?? null)
        );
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

  // Infinite scroll IntersectionObserver inside left VS Code sidebar
  useEffect(() => {
    const sentinel = sentinelRef.current;
    const root = listScrollRef.current;
    if (!sentinel || !hasMore || installedOnly) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void loadNextPage();
      },
      { root, rootMargin: '220px' }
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
        description: `${themes.length} color theme variant${themes.length === 1 ? '' : 's'} installed locally`,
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

  const selectedExt = useMemo(
    () => displayedExtensions.find((e) => e.id === selectedId) ?? displayedExtensions[0] ?? null,
    [displayedExtensions, selectedId]
  );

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

  const selectedThemes = selectedExt ? (installedByExt.get(selectedExt.id) ?? []) : [];
  const selectedInstalled = selectedThemes.length > 0;
  const selectedActive = selectedThemes.some((t) => t.id === activeCustomThemeId);
  const previewVariant =
    selectedThemes.find((t) => t.id === activeCustomThemeId) ?? selectedThemes[0] ?? null;

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* ── LEFT VS CODE EXTENSIONS RAIL ── */}
      <div
        className="flex w-72 shrink-0 flex-col overflow-hidden md:w-80"
        style={{
          backgroundColor: palette.sidebarBg,
          borderRight: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
        }}
      >
        {/* Compact Filter + Sort Strip */}
        <div
          className="flex shrink-0 items-center justify-between gap-2 px-3 py-2 text-[11px]"
          style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
        >
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setInstalledOnly(false)}
              className="cursor-pointer rounded px-2 py-0.5 font-medium transition-colors"
              style={{
                backgroundColor: !installedOnly ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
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
                backgroundColor: installedOnly ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                color: installedOnly ? palette.accent : palette.muted,
              }}
            >
              Installed ({installedByExt.size})
            </button>
          </div>

          <div className="flex items-center gap-1">
            {!installedOnly &&
              SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSortBy(opt.id)}
                  className="cursor-pointer rounded px-1.5 py-0.5 text-[10px] transition-colors"
                  style={{
                    color: sortBy === opt.id ? palette.text : palette.muted,
                    backgroundColor: sortBy === opt.id ? hexWithAlpha(palette.surface, 0.9) : 'transparent',
                  }}
                >
                  {opt.label}
                </button>
              ))}
            <button
              type="button"
              onClick={() => {
                clearOpenVsxSearchCache();
                setRefreshTick((n) => n + 1);
              }}
              title="Refresh Open VSX"
              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded opacity-65 hover:bg-white/5 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Scrollable Extension Rows (Exact VS Code Density) */}
        <div ref={listScrollRef} className="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto">
          {error && (
            <div className="m-2.5 flex items-center justify-between gap-2 rounded-lg bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
              <span className="truncate">{error}</span>
              <button
                type="button"
                onClick={() => {
                  clearOpenVsxSearchCache();
                  setRefreshTick((n) => n + 1);
                }}
                className="shrink-0 cursor-pointer font-semibold underline"
              >
                Retry
              </button>
            </div>
          )}

          {loading && displayedExtensions.length === 0 ? (
            <div className="space-y-1 p-2">
              {Array.from({ length: 10 }).map((_, idx) => (
                <div key={idx} className="flex animate-pulse items-center gap-2.5 rounded-md px-2 py-2.5">
                  <div className="h-8 w-8 shrink-0 rounded" style={{ backgroundColor: hexWithAlpha(palette.border, 0.45) }} />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3 w-2/3 rounded" style={{ backgroundColor: hexWithAlpha(palette.border, 0.45) }} />
                    <div className="h-2.5 w-5/6 rounded" style={{ backgroundColor: hexWithAlpha(palette.border, 0.28) }} />
                  </div>
                </div>
              ))}
            </div>
          ) : displayedExtensions.length === 0 ? (
            <div className="px-5 py-12 text-center text-xs" style={{ color: palette.muted }}>
              {installedOnly
                ? 'No Open VSX themes installed yet.'
                : `No color themes match "${query}".`}
            </div>
          ) : (
            <>
              <div>
                {displayedExtensions.map((ext) => {
                  const isSel = selectedExt?.id === ext.id;
                  const extThemes = installedByExt.get(ext.id) ?? [];
                  const isInst = extThemes.length > 0;
                  const isAct = extThemes.some((t) => t.id === activeCustomThemeId);
                  const isBusy = installingId === ext.id;

                  return (
                    <div
                      key={ext.id}
                      onClick={() => setSelectedId(ext.id)}
                      className="flex cursor-pointer items-center gap-3 px-3.5 py-2.5 transition-colors"
                      style={{
                        backgroundColor: isSel ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
                        borderLeft: `2px solid ${isSel ? palette.accent : 'transparent'}`,
                      }}
                    >
                      {ext.iconUrl ? (
                        <img
                          src={ext.iconUrl}
                          alt=""
                          loading="lazy"
                          className="h-8 w-8 shrink-0 rounded object-cover"
                          style={{ backgroundColor: hexWithAlpha(palette.bg, 0.6) }}
                        />
                      ) : (
                        <div
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded font-mono text-[11px] font-bold"
                          style={{
                            backgroundColor: hexWithAlpha(palette.accent, 0.14),
                            color: palette.accent,
                          }}
                        >
                          {ext.displayName.slice(0, 2).toUpperCase()}
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate text-[12px] font-semibold" style={{ color: palette.text }}>
                            {ext.displayName}
                          </span>
                          {isAct ? (
                            <span
                              className="shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-semibold"
                              style={{ backgroundColor: hexWithAlpha('#34D399', 0.18), color: '#34D399' }}
                            >
                              Active
                            </span>
                          ) : isInst ? (
                            <Check className="h-3 w-3 shrink-0" style={{ color: palette.accent }} />
                          ) : null}
                        </div>
                        <p className="truncate text-[11px]" style={{ color: palette.muted }}>
                          {ext.description}
                        </p>
                        <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px]" style={{ color: hexWithAlpha(palette.muted, 0.8) }}>
                          <span className="truncate">{ext.namespace}</span>
                          <div className="flex shrink-0 items-center gap-2">
                            {ext.downloadCount > 0 && (
                              <span className="tabular-nums">{formatDownloads(ext.downloadCount)}</span>
                            )}
                            {!isInst && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedId(ext.id);
                                  void handleInstall(ext);
                                }}
                                className="cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
                                style={{ backgroundColor: palette.accent, color: palette.bg }}
                              >
                                {isBusy ? '…' : 'Install'}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {!installedOnly && (
                <div ref={sentinelRef} className="flex items-center justify-center py-3 text-[11px]">
                  {loadingMore ? (
                    <span className="flex items-center gap-1.5" style={{ color: palette.muted }}>
                      <Loader2 className="h-3 w-3 animate-spin" style={{ color: palette.accent }} />
                      Loading next {PAGE_SIZE}…
                    </span>
                  ) : hasMore ? (
                    <button
                      type="button"
                      onClick={() => void loadNextPage()}
                      className="cursor-pointer rounded px-2.5 py-1 text-[11px] hover:bg-white/5"
                      style={{ color: palette.accent }}
                    >
                      Load more ({results.length} / {totalSize.toLocaleString()})
                    </button>
                  ) : (
                    <span style={{ color: palette.muted }}>
                      {results.length} of {totalSize.toLocaleString()} themes
                    </span>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* ── RIGHT SPACIOUS VS CODE DETAIL PANE ── */}
      <div className="mf-no-scrollbar min-w-0 flex-1 overflow-y-auto px-8 py-8 sm:px-10">
        {!selectedExt ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-xs" style={{ color: palette.muted }}>
            <Palette className="h-6 w-6 opacity-40" />
            <span>Select a theme on the left to inspect or install it.</span>
          </div>
        ) : (
          <div className="mx-auto max-w-2xl space-y-6">
            {/* Extension Hero Header */}
            <div
              className="flex flex-wrap items-start gap-5 pb-6"
              style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.3)}` }}
            >
              {selectedExt.iconUrl ? (
                <img
                  src={selectedExt.iconUrl}
                  alt=""
                  className="h-14 w-14 shrink-0 rounded-xl object-cover"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.8) }}
                />
              ) : (
                <div
                  className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl font-mono text-lg font-bold"
                  style={{ backgroundColor: hexWithAlpha(palette.accent, 0.16), color: palette.accent }}
                >
                  {selectedExt.displayName.slice(0, 2).toUpperCase()}
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-lg font-semibold tracking-tight" style={{ color: palette.text }}>
                    {selectedExt.displayName}
                  </h2>
                  <span
                    className="rounded px-1.5 py-0.5 font-mono text-[10.5px]"
                    style={{ backgroundColor: hexWithAlpha(palette.surface, 0.8), color: palette.muted }}
                  >
                    {selectedExt.version === 'installed' ? 'cached' : `v${selectedExt.version}`}
                  </span>
                  {selectedActive && (
                    <span
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-semibold"
                      style={{ backgroundColor: hexWithAlpha('#34D399', 0.16), color: '#34D399' }}
                    >
                      <Check className="h-3 w-3" />
                      Active
                    </span>
                  )}
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs" style={{ color: palette.muted }}>
                  <span>{selectedExt.namespace}</span>
                  {selectedExt.downloadCount > 0 && (
                    <>
                      <span>·</span>
                      <span className="tabular-nums">{formatDownloads(selectedExt.downloadCount)} downloads</span>
                    </>
                  )}
                  {selectedExt.averageRating !== null && selectedExt.averageRating > 0 && (
                    <>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1 text-amber-400 tabular-nums">
                        <Star className="h-3 w-3 fill-amber-400" />
                        {selectedExt.averageRating.toFixed(1)}
                      </span>
                    </>
                  )}
                  {selectedExt.homepage && (
                    <>
                      <span>·</span>
                      <a
                        href={selectedExt.homepage}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 hover:underline"
                        style={{ color: palette.accent }}
                      >
                        Open VSX
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </>
                  )}
                </div>

                <p className="mt-2.5 text-xs leading-relaxed" style={{ color: hexWithAlpha(palette.text, 0.82) }}>
                  {selectedExt.description}
                </p>

                {/* Primary Actions */}
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {selectedInstalled ? (
                    <>
                      {!selectedActive && selectedThemes[0] && (
                        <button
                          type="button"
                          onClick={() => {
                            onApplyCustomTheme(selectedThemes[0].id);
                            onStatusToast?.(`Applied theme: ${selectedThemes[0].label}`);
                          }}
                          className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3.5 text-xs font-semibold transition-opacity hover:opacity-90"
                          style={{ backgroundColor: palette.accent, color: palette.bg }}
                        >
                          <Check className="h-3.5 w-3.5" />
                          Apply Theme
                        </button>
                      )}
                      {activeCustomThemeId && (
                        <button
                          type="button"
                          onClick={() => {
                            onApplyCustomTheme(null);
                            onStatusToast?.('Restored built-in theme');
                          }}
                          className="h-8 cursor-pointer rounded-md px-3 text-xs font-medium transition-colors hover:bg-white/5"
                          style={{
                            border: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
                            color: palette.text,
                          }}
                        >
                          Use Built-in Theme
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemoveExt(selectedExt.id, selectedExt.displayName)}
                        className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors hover:bg-rose-500/15"
                        style={{
                          color: '#FB7185',
                          border: `1px solid ${hexWithAlpha('#FB7185', 0.35)}`,
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Uninstall
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={installingId === selectedExt.id}
                      onClick={() => void handleInstall(selectedExt)}
                      className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-4 text-xs font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
                      style={{ backgroundColor: palette.accent, color: palette.bg }}
                    >
                      {installingId === selectedExt.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      {installingId === selectedExt.id ? 'Installing…' : 'Install & Apply'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Variants & Live Preview once Installed */}
            {selectedInstalled && previewVariant && (
              <div className="space-y-4">
                <div>
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider" style={{ color: palette.muted }}>
                    Theme Variants ({selectedThemes.length})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {selectedThemes.map((t) => {
                      const active = t.id === activeCustomThemeId;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            onApplyCustomTheme(t.id);
                            onStatusToast?.(`Applied theme: ${t.label}`);
                          }}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-xs transition-colors"
                          style={{
                            backgroundColor: active
                              ? hexWithAlpha(palette.accent, 0.16)
                              : hexWithAlpha(palette.surface, 0.65),
                            border: `1px solid ${active ? palette.accent : hexWithAlpha(palette.border, 0.45)}`,
                            color: active ? palette.accent : palette.text,
                          }}
                        >
                          <span className="flex items-center gap-0.5">
                            {[t.palette.bg, t.palette.sidebarBg, t.palette.accent, t.palette.text].map((hex, i) => (
                              <span
                                key={i}
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: hex, border: `1px solid ${hexWithAlpha(palette.border, 0.5)}` }}
                              />
                            ))}
                          </span>
                          <span className="font-medium">{t.label}</span>
                          {active && <Check className="h-3 w-3" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live Mini IDE Preview */}
                <div
                  className="overflow-hidden rounded-xl"
                  style={{
                    backgroundColor: previewVariant.palette.bg,
                    border: `1px solid ${previewVariant.palette.border}`,
                  }}
                >
                  <div
                    className="flex items-center justify-between px-3.5 py-2 font-mono text-[11px]"
                    style={{
                      backgroundColor: previewVariant.palette.sidebarBg,
                      borderBottom: `1px solid ${previewVariant.palette.border}`,
                      color: previewVariant.palette.muted,
                    }}
                  >
                    <span>analytics.py — {previewVariant.label}</span>
                    <span>{previewVariant.palette.isLight ? 'Light' : 'Dark'}</span>
                  </div>
                  <pre className="m-0 overflow-x-auto p-4 font-mono text-xs leading-relaxed">
                    <span style={{ color: previewVariant.palette.muted }}># Python + SQL preview{'\n'}</span>
                    <span style={{ color: previewVariant.palette.accent }}>def </span>
                    <span style={{ color: previewVariant.palette.highlight }}>fetch_top_users</span>
                    <span style={{ color: previewVariant.palette.text }}>(conn, limit=25):{'\n'}</span>
                    <span style={{ color: previewVariant.palette.text }}>{'    '}query = </span>
                    <span style={{ color: previewVariant.palette.highlight }}>&quot;SELECT id, email FROM users LIMIT %s;&quot;</span>
                    <span style={{ color: previewVariant.palette.text }}>{'\n    '}</span>
                    <span style={{ color: previewVariant.palette.accent }}>return </span>
                    <span style={{ color: previewVariant.palette.text }}>conn.execute(query, (limit,)).fetchall()</span>
                  </pre>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
