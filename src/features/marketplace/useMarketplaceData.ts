/**
 * useMarketplaceData.ts
 * -----------------------------------------------------------------------------
 * Encapsulates asynchronous data fetching and mutations for `MarketplaceView`:
 * - Mason / LSP server status polling, optimistic uninstall, install & restart
 * - Open VSX debounced search, infinite-scroll pagination, and detail loading
 * - Synced `installedThemes` / `installedVsxExts` lists with `EXTENSIONS_CHANGED_EVENT`
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EXTENSIONS_CHANGED_EVENT,
  InstalledOpenVsxExtension,
  InstalledOpenVsxTheme,
  OpenVsxExtensionDetails,
  OpenVsxSortBy,
  OpenVsxThemeExtension,
  fetchOpenVsxExtensionDetails,
  installOpenVsxThemeExtension,
  loadInstalledOpenVsxExtensions,
  loadInstalledOpenVsxThemes,
  notifyExtensionsChanged,
  recordThemeHistory,
  removeInstalledOpenVsxExtension,
  removeInstalledOpenVsxGeneralExtension,
  resolveFallbackThemeAfterUninstall,
  searchOpenVsxThemes,
} from './openVsxThemes';
import { LspServerId, LspServerStatus, MASON_LSP_SERVERS } from '../lsp/lspRegistry';
import {
  fetchLspStatus,
  installLspServer,
  restartLspServers,
  uninstallLspServer,
} from '../lsp/lspClient';
import { PAGE_SIZE, SelectedItem } from './marketplaceShared';
import { MARKETPLACE_PLUGINS } from '../../data/plugins';

interface UseMarketplaceDataParams {
  isActive: boolean;
  cleanQuery: string;
  onlyInstalled: boolean;
  onlyBuiltin: boolean;
  onlyThemes: boolean;
  categoryFilter: 'all' | 'lsp' | 'themes' | 'plugins' | 'disabled';
  sortBy: OpenVsxSortBy;
  refreshTick: number;
  marketplaceOpen: boolean;
  activeRailTab: 'browse' | 'installed';
  installedSet: Set<string>;
  activeCustomThemeId?: string | null;
  selectedThemeExt: OpenVsxThemeExtension | null;
  railScrollRef: React.RefObject<HTMLDivElement | null>;
  sentinelRef: React.RefObject<HTMLDivElement | null>;
  setSelected: React.Dispatch<React.SetStateAction<SelectedItem | null>>;
  onApplyCustomTheme?: (themeId: string | null) => void;
  onStatusToast?: (msg: string) => void;
}

export function useMarketplaceData(p: UseMarketplaceDataParams) {
  const {
    isActive,
    cleanQuery,
    onlyInstalled,
    onlyBuiltin,
    onlyThemes,
    categoryFilter,
    sortBy,
    refreshTick,
    marketplaceOpen,
    activeRailTab,
    installedSet,
    activeCustomThemeId,
    selectedThemeExt,
    railScrollRef,
    sentinelRef,
    setSelected,
    onApplyCustomTheme,
    onStatusToast,
  } = p;

  const [lspStatuses, setLspStatuses] = useState<LspServerStatus[]>([]);
  const [lspBusyId, setLspBusyId] = useState<LspServerId | null>(null);

  const [vsxResults, setVsxResults] = useState<OpenVsxThemeExtension[]>([]);
  const [vsxTotal, setVsxTotal] = useState(0);
  const [vsxOffset, setVsxOffset] = useState(0);
  const [vsxHasMore, setVsxHasMore] = useState(false);
  const [vsxLoading, setVsxLoading] = useState(false);
  const [vsxLoadingMore, setVsxLoadingMore] = useState(false);
  const [vsxError, setVsxError] = useState<string | null>(null);

  const [installedThemes, setInstalledThemes] = useState<InstalledOpenVsxTheme[]>(() =>
    loadInstalledOpenVsxThemes()
  );
  const [installedVsxExts, setInstalledVsxExts] = useState<InstalledOpenVsxExtension[]>(() =>
    loadInstalledOpenVsxExtensions()
  );
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [extDetails, setExtDetails] = useState<OpenVsxExtensionDetails | null>(null);
  const [extDetailsLoading, setExtDetailsLoading] = useState(false);

  const activeQueryRef = useRef(cleanQuery);
  activeQueryRef.current = cleanQuery;

  // Poll Mason / LSP status on mount & manual refresh
  useEffect(() => {
    let alive = true;
    void fetchLspStatus().then((res) => {
      if (alive) setLspStatuses(res.servers);
    });
    return () => {
      alive = false;
    };
  }, [refreshTick]);

  const lspStatusMap = useMemo(() => {
    const m = new Map<LspServerId, LspServerStatus>();
    for (const s of lspStatuses) m.set(s.id, s);
    return m;
  }, [lspStatuses]);

  // Keep installed Open VSX lists synced across tabs/windows
  useEffect(() => {
    const onChanged = () => {
      setInstalledThemes(loadInstalledOpenVsxThemes());
      setInstalledVsxExts(loadInstalledOpenVsxExtensions());
    };
    window.addEventListener(EXTENSIONS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(EXTENSIONS_CHANGED_EVENT, onChanged);
  }, []);

  useEffect(() => {
    if (!isActive) return;
    setInstalledThemes(loadInstalledOpenVsxThemes());
    setInstalledVsxExts(loadInstalledOpenVsxExtensions());
  }, [isActive]);

  // Debounced Open VSX query
  useEffect(() => {
    if (
      onlyInstalled ||
      onlyBuiltin ||
      categoryFilter === 'lsp' ||
      categoryFilter === 'plugins' ||
      categoryFilter === 'disabled'
    ) {
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setVsxLoading(true);
      setVsxError(null);
      try {
        const page = await searchOpenVsxThemes(
          cleanQuery,
          PAGE_SIZE,
          0,
          controller.signal,
          sortBy,
          onlyThemes || categoryFilter === 'themes' ? 'Themes' : undefined
        );
        if (controller.signal.aborted) return;
        setVsxResults(page.extensions);
        setVsxTotal(page.totalSize);
        setVsxOffset(page.offset);
        setVsxHasMore(page.hasMore);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!controller.signal.aborted) {
          setVsxError(err instanceof Error ? err.message : 'Unable to reach Open VSX');
        }
      } finally {
        if (!controller.signal.aborted) setVsxLoading(false);
      }
    }, cleanQuery ? 220 : 0);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [cleanQuery, onlyInstalled, onlyBuiltin, onlyThemes, categoryFilter, sortBy, refreshTick]);

  const loadNextVsxPage = useCallback(async () => {
    if (
      onlyInstalled ||
      onlyBuiltin ||
      categoryFilter === 'lsp' ||
      categoryFilter === 'plugins' ||
      categoryFilter === 'disabled' ||
      vsxLoading ||
      vsxLoadingMore ||
      !vsxHasMore
    ) {
      return;
    }
    const snap = activeQueryRef.current;
    setVsxLoadingMore(true);
    try {
      const page = await searchOpenVsxThemes(
        snap,
        PAGE_SIZE,
        vsxOffset,
        undefined,
        sortBy,
        onlyThemes || categoryFilter === 'themes' ? 'Themes' : undefined
      );
      if (snap !== activeQueryRef.current) return;
      setVsxResults((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const merged = [...prev];
        for (const ext of page.extensions) {
          if (!seen.has(ext.id)) {
            seen.add(ext.id);
            merged.push(ext);
          }
        }
        return merged;
      });
      setVsxTotal(page.totalSize);
      setVsxOffset(page.offset);
      setVsxHasMore(page.hasMore);
    } catch {
      // ignore transient pagination error
    } finally {
      setVsxLoadingMore(false);
    }
  }, [
    onlyInstalled,
    onlyBuiltin,
    onlyThemes,
    categoryFilter,
    sortBy,
    vsxLoading,
    vsxLoadingMore,
    vsxHasMore,
    vsxOffset,
  ]);

  // Infinite scroll sentinel observer
  useEffect(() => {
    const sentinel = sentinelRef.current;
    const root = railScrollRef.current;
    if (!sentinel || !vsxHasMore || onlyInstalled || onlyBuiltin || !marketplaceOpen) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void loadNextVsxPage();
      },
      { root, rootMargin: '220px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [vsxHasMore, onlyInstalled, onlyBuiltin, marketplaceOpen, loadNextVsxPage, railScrollRef, sentinelRef]);

  // Fetch Open VSX detail readme/metadata when selecting a theme/extension
  useEffect(() => {
    if (!selectedThemeExt) {
      setExtDetails(null);
      setExtDetailsLoading(false);
      return;
    }
    const controller = new AbortController();
    setExtDetails(null);
    setExtDetailsLoading(true);
    void fetchOpenVsxExtensionDetails(selectedThemeExt.namespace, selectedThemeExt.name, controller.signal)
      .then((details) => {
        if (!controller.signal.aborted) setExtDetails(details);
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setExtDetailsLoading(false);
      });
    return () => controller.abort();
  }, [selectedThemeExt?.id]);

  const handleInstallLsp = useCallback(
    async (id: LspServerId) => {
      const label = MASON_LSP_SERVERS.find((s) => s.id === id)?.name ?? id;
      setLspBusyId(id);
      onStatusToast?.(`Installing ${label}…`);
      const res = await installLspServer(id);
      setLspBusyId(null);
      if (res.status) {
        setLspStatuses((prev) => {
          const idx = prev.findIndex((s) => s.id === id);
          if (idx === -1) return [...prev, res.status!];
          const copy = prev.slice();
          copy[idx] = res.status!;
          return copy;
        });
      }
      onStatusToast?.(res.ok ? res.message : `✗ ${res.message}`);
      notifyExtensionsChanged();
      const refreshed = await fetchLspStatus();
      setLspStatuses(refreshed.servers);
    },
    [onStatusToast]
  );

  const handleUninstallLsp = useCallback(
    async (id: LspServerId) => {
      const label = MASON_LSP_SERVERS.find((s) => s.id === id)?.name ?? id;
      const prevSnapshot = lspStatuses;
      setLspBusyId(id);
      setLspStatuses((prev) =>
        prev.map((s) =>
          s.id === id ? { ...s, installed: false, running: false, binaryPath: null, source: 'none' } : s
        )
      );
      const res = await uninstallLspServer(id);
      setLspBusyId(null);
      if (!res.ok) {
        setLspStatuses(prevSnapshot);
        onStatusToast?.(`✗ ${res.message || `Failed to uninstall ${label}`}`);
        return;
      }
      if (res.status) {
        setLspStatuses((prev) => prev.map((s) => (s.id === id ? res.status! : s)));
      }
      onStatusToast?.(res.message);
      notifyExtensionsChanged();
      const refreshed = await fetchLspStatus();
      setLspStatuses(refreshed.servers);
    },
    [lspStatuses, onStatusToast]
  );

  const handleRestartLsp = useCallback(
    async (id: LspServerId) => {
      const res = await restartLspServers(id);
      onStatusToast?.(res.message);
      const refreshed = await fetchLspStatus();
      setLspStatuses(refreshed.servers);
    },
    [onStatusToast]
  );

  const handleInstallVsx = useCallback(
    async (ext: OpenVsxThemeExtension) => {
      setInstallingId(ext.id);
      try {
        const added = await installOpenVsxThemeExtension(ext);
        setInstalledThemes(loadInstalledOpenVsxThemes());
        setInstalledVsxExts(loadInstalledOpenVsxExtensions());
        if (added[0]) {
          if (activeCustomThemeId && activeCustomThemeId !== added[0].id) {
            recordThemeHistory(activeCustomThemeId);
          }
          onApplyCustomTheme?.(added[0].id);
          onStatusToast?.(`✓ ${ext.displayName} installed & applied`);
        } else {
          onStatusToast?.(`✓ ${ext.displayName} installed`);
        }
      } catch (err) {
        onStatusToast?.(`✗ ${err instanceof Error ? err.message : `Failed to install ${ext.displayName}`}`);
      } finally {
        setInstallingId(null);
      }
    },
    [activeCustomThemeId, onApplyCustomTheme, onStatusToast]
  );

  const handleUninstallVsx = useCallback(
    (extId: string, displayName: string) => {
      const wasActive = installedThemes.some(
        (t) => t.extensionId === extId && t.id === activeCustomThemeId
      );
      const nextThemes = removeInstalledOpenVsxExtension(extId);
      const { extensions: nextExts, restoredIconTheme } =
        removeInstalledOpenVsxGeneralExtension(extId);
      setInstalledThemes(nextThemes);
      setInstalledVsxExts(nextExts);
      let toastSuffix = '';
      if (wasActive) {
        const fallback = resolveFallbackThemeAfterUninstall(extId, nextThemes);
        onApplyCustomTheme?.(fallback.themeId);
        toastSuffix = fallback.isDefault
          ? ' · Restored default theme: Tokyo Night'
          : ` · Restored previous theme: ${fallback.label}`;
      } else if (restoredIconTheme) {
        toastSuffix = ' · Restored previous icon theme';
      }
      setSelected((cur) => {
        if (cur?.kind === 'theme' && cur.ext.id === extId && activeRailTab === 'installed') {
          const fallbackPlugin = MARKETPLACE_PLUGINS.find((pl) => installedSet.has(pl.id));
          return fallbackPlugin ? { kind: 'plugin', id: fallbackPlugin.id } : null;
        }
        return cur;
      });
      onStatusToast?.(`✓ ${displayName} uninstalled${toastSuffix}`);
    },
    [
      installedThemes,
      activeCustomThemeId,
      activeRailTab,
      installedSet,
      onApplyCustomTheme,
      onStatusToast,
      setSelected,
    ]
  );

  return {
    lspStatuses,
    lspStatusMap,
    lspBusyId,
    vsxResults,
    vsxTotal,
    vsxHasMore,
    vsxLoading,
    vsxLoadingMore,
    vsxError,
    installedThemes,
    installedVsxExts,
    installingId,
    extDetails,
    extDetailsLoading,
    loadNextVsxPage,
    handleInstallLsp,
    handleUninstallLsp,
    handleRestartLsp,
    handleInstallVsx,
    handleUninstallVsx,
  };
}

/** Normalizes installed Open VSX themes and general extensions into unified cards filtered by query. */
export function buildInstalledThemeExts(
  installedThemesByExt: Map<string, InstalledOpenVsxTheme[]>,
  installedVsxExts: InstalledOpenVsxExtension[],
  cleanQuery: string
): OpenVsxThemeExtension[] {
  const q = cleanQuery.toLowerCase();
  const out: OpenVsxThemeExtension[] = [];
  const seenIds = new Set<string>();
  for (const [extId, list] of installedThemesByExt.entries()) {
    const first = list[0];
    if (!first) continue;
    if (
      q &&
      !first.extensionName.toLowerCase().includes(q) &&
      !first.publisher.toLowerCase().includes(q) &&
      !list.some((t) => t.label.toLowerCase().includes(q))
    ) {
      continue;
    }
    seenIds.add(extId);
    out.push({
      id: extId,
      namespace: first.publisher,
      name: extId.split('.')[1] ?? first.extensionName,
      displayName: first.extensionName,
      description: `${list.length} color theme${list.length === 1 ? '' : 's'} installed`,
      version: 'installed',
      downloadCount: 0,
      averageRating: null,
      iconUrl: null,
      downloadUrl: null,
      homepage: `https://open-vsx.org/extension/${first.publisher}/${extId.split('.')[1] ?? ''}`,
    });
  }
  for (const ext of installedVsxExts) {
    if (seenIds.has(ext.id)) continue;
    if (
      q &&
      !ext.displayName.toLowerCase().includes(q) &&
      !ext.namespace.toLowerCase().includes(q) &&
      !ext.name.toLowerCase().includes(q) &&
      !ext.description.toLowerCase().includes(q)
    ) {
      continue;
    }
    out.push({
      id: ext.id,
      namespace: ext.namespace,
      name: ext.name,
      displayName: ext.displayName,
      description:
        ext.kind === 'icon-theme' ? 'Icon theme installed' : ext.description || 'Extension installed',
      version: ext.version || 'installed',
      downloadCount: ext.downloadCount ?? 0,
      averageRating: null,
      iconUrl: ext.iconUrl ?? null,
      downloadUrl: null,
      homepage: ext.homepage ?? `https://open-vsx.org/extension/${ext.namespace}/${ext.name}`,
    });
  }
  return out;
}

