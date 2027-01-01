/**
 * @file src/components/MarketplaceView.tsx
 * @description Clean, uncrowded VS Code-style Extensions & Open VSX Theme Marketplace.
 * Orchestrates search directives, Open VSX pagination, Mason LSP actions, and
 * keyboard navigation while delegating rendering to MarketplaceInstalledTab,
 * MarketplaceBrowseTab, and MarketplaceDetailPane.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, RefreshCw, Search, X } from 'lucide-react';
import { PluginManifest, ThemePalette } from '../types';
import { MARKETPLACE_PLUGINS } from '../data/plugins';
import { hexWithAlpha } from '../data/themes';
import { MenuContainer } from './ui';
import { WorkbenchSplitView } from './WorkbenchSplitView';
import {
  EXTENSIONS_CHANGED_EVENT,
  InstalledOpenVsxExtension,
  InstalledOpenVsxTheme,
  OpenVsxExtensionDetails,
  OpenVsxSortBy,
  OpenVsxThemeExtension,
  clearOpenVsxSearchCache,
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
} from '../features/marketplace/openVsxThemes';
import { LspServerId, LspServerStatus, MASON_LSP_SERVERS } from '../features/lsp/lspRegistry';
import { fetchLspStatus, installLspServer, restartLspServers, uninstallLspServer } from '../features/lsp/lspClient';
import { PAGE_SIZE, SelectedItem } from '../features/marketplace/marketplaceShared';
import { MarketplaceInstalledTab } from '../features/marketplace/MarketplaceInstalledTab';
import { MarketplaceBrowseTab } from '../features/marketplace/MarketplaceBrowseTab';
import { MarketplaceDetailPane } from '../features/marketplace/MarketplaceDetailPane';

interface MarketplaceViewProps {
  isActive?: boolean;
  installedPlugins: string[];
  disabledPlugins: string[];
  activeCustomThemeId?: string | null;
  sidebarWidth?: number;
  onResizeSidebarWidth?: (nextWidth: number) => void;
  palette: ThemePalette;
  fontFamily: string;
  onInstallPlugin: (plugin: PluginManifest) => void;
  onUninstallPlugin: (plugin: PluginManifest) => void;
  onTogglePluginEnabled: (plugin: PluginManifest) => void;
  onApplyCustomTheme?: (themeId: string | null) => void;
  onStatusToast?: (msg: string) => void;
  onSyncPluginsToLua: () => void;
  onOpenInitLua: () => void;
  onClose: () => void;
}

export const MarketplaceView: React.FC<MarketplaceViewProps> = React.memo(({
  isActive = true,
  installedPlugins,
  disabledPlugins,
  activeCustomThemeId,
  sidebarWidth = 228,
  onResizeSidebarWidth,
  palette,
  onInstallPlugin,
  onUninstallPlugin,
  onTogglePluginEnabled,
  onApplyCustomTheme,
  onStatusToast,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [activeRailTab, setActiveRailTab] = useState<'browse' | 'installed'>('browse');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'lsp' | 'themes' | 'plugins' | 'disabled'>('all');
  const [sortBy, setSortBy] = useState<OpenVsxSortBy>('downloadCount');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sortBtnRef = useRef<HTMLButtonElement | null>(null);
  const [lspOpen, setLspOpen] = useState(true);
  const [installedOpen, setInstalledOpen] = useState(true);
  const [marketplaceOpen, setMarketplaceOpen] = useState(true);
  const [lspStatuses, setLspStatuses] = useState<LspServerStatus[]>([]);
  const [lspBusyId, setLspBusyId] = useState<LspServerId | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [selected, setSelected] = useState<SelectedItem | null>({
    kind: 'plugin',
    id: MARKETPLACE_PLUGINS[0].id,
  });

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

  const filteredLspServers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || q.startsWith('@')) return MASON_LSP_SERVERS;
    return MASON_LSP_SERVERS.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        s.masonName.toLowerCase().includes(q) ||
        s.languages.some((l) => l.includes(q)) ||
        s.description.toLowerCase().includes(q)
    );
  }, [query]);

  const handleInstallLsp = useCallback(async (id: LspServerId) => {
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
  }, [onStatusToast]);

  const handleUninstallLsp = useCallback(async (id: LspServerId) => {
    const label = MASON_LSP_SERVERS.find((s) => s.id === id)?.name ?? id;
    const prevSnapshot = lspStatuses;
    setLspBusyId(id);
    // Remove from Installed lists immediately without waiting for disk/server round-trip.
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
      setLspStatuses((prev) =>
        prev.map((s) => (s.id === id ? res.status! : s))
      );
    }
    onStatusToast?.(res.message);
    notifyExtensionsChanged();
    const refreshed = await fetchLspStatus();
    setLspStatuses(refreshed.servers);
  }, [lspStatuses, onStatusToast]);

  const handleRestartLsp = useCallback(async (id: LspServerId) => {
    const res = await restartLspServers(id);
    onStatusToast?.(res.message);
    const refreshed = await fetchLspStatus();
    setLspStatuses(refreshed.servers);
  }, [onStatusToast]);

  // Live Open VSX themes state (50/page infinite scroll)
  const [vsxResults, setVsxResults] = useState<OpenVsxThemeExtension[]>([]);
  const [vsxTotal, setVsxTotal] = useState(0);
  const [vsxOffset, setVsxOffset] = useState(0);
  const [vsxHasMore, setVsxHasMore] = useState(false);
  const [vsxLoading, setVsxLoading] = useState(false);
  const [vsxLoadingMore, setVsxLoadingMore] = useState(false);
  const [vsxError, setVsxError] = useState<string | null>(null);
  const [installedThemes, setInstalledThemes] = useState<InstalledOpenVsxTheme[]>(() => loadInstalledOpenVsxThemes());
  const [installedVsxExts, setInstalledVsxExts] = useState<InstalledOpenVsxExtension[]>(() => loadInstalledOpenVsxExtensions());
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [copiedLua, setCopiedLua] = useState(false);
  const [extDetails, setExtDetails] = useState<OpenVsxExtensionDetails | null>(null);
  const [extDetailsLoading, setExtDetailsLoading] = useState(false);

  // Stay synced immediately if extensions/themes are changed anywhere in the app.
  useEffect(() => {
    const onChanged = () => {
      setInstalledThemes(loadInstalledOpenVsxThemes());
      setInstalledVsxExts(loadInstalledOpenVsxExtensions());
    };
    window.addEventListener(EXTENSIONS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(EXTENSIONS_CHANGED_EVENT, onChanged);
  }, []);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const railScrollRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const installedSet = useMemo(() => new Set(installedPlugins), [installedPlugins]);
  const disabledSet = useMemo(() => new Set(disabledPlugins), [disabledPlugins]);

  // Parse VS Code-style search directives (@installed, @themes, @builtin)
  const { cleanQuery, onlyInstalled, onlyBuiltin, onlyThemes } = useMemo(() => {
    const tokens = query.trim().split(/\s+/).filter(Boolean);
    const flags = new Set(tokens.filter((t) => t.startsWith('@')).map((t) => t.toLowerCase()));
    return {
      cleanQuery: tokens.filter((t) => !t.startsWith('@')).join(' '),
      onlyInstalled: flags.has('@installed'),
      onlyBuiltin: flags.has('@builtin'),
      onlyThemes: flags.has('@themes'),
    };
  }, [query]);

  const activeQueryRef = useRef(cleanQuery);
  activeQueryRef.current = cleanQuery;

  useEffect(() => {
    if (!isActive) return;
    setInstalledThemes(loadInstalledOpenVsxThemes());
    setInstalledVsxExts(loadInstalledOpenVsxExtensions());
    const focusSearch = () => {
      const el = searchInputRef.current;
      if (el && document.activeElement !== el) el.focus();
    };
    const onFocusEvent = () => {
      focusSearch();
      window.requestAnimationFrame(focusSearch);
    };
    const raf = window.requestAnimationFrame(focusSearch);
    const t1 = window.setTimeout(focusSearch, 70);
    const t2 = window.setTimeout(() => {
      const active = document.activeElement as HTMLElement | null;
      if (!active || active === document.body || active.closest('.cm-editor')) {
        focusSearch();
      }
    }, 180);
    window.addEventListener('mindforge:focus-marketplace-search', onFocusEvent);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('mindforge:focus-marketplace-search', onFocusEvent);
    };
  }, [isActive]);

  useEffect(() => {
    if (!isActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (
          document.querySelector(
            '[data-keybinding-recorder="true"], [role="dialog"], [aria-modal="true"], [data-mf-dropdown="true"], [data-mf-submenu="true"]'
          )
        ) {
          return;
        }
        if (query) setQuery('');
        else onClose();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive, query, onClose]);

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
      setVsxTotal(page.totalSize);
      setVsxOffset(page.offset);
      setVsxHasMore(page.hasMore);
    } catch {
      // ignore transient pagination error
    } finally {
      setVsxLoadingMore(false);
    }
  }, [onlyInstalled, onlyBuiltin, onlyThemes, categoryFilter, sortBy, vsxLoading, vsxLoadingMore, vsxHasMore, vsxOffset]);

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
  }, [vsxHasMore, onlyInstalled, onlyBuiltin, marketplaceOpen, loadNextVsxPage]);

  const installedThemesByExt = useMemo(() => {
    const map = new Map<string, InstalledOpenVsxTheme[]>();
    for (const t of installedThemes) {
      const arr = map.get(t.extensionId) ?? [];
      arr.push(t);
      map.set(t.extensionId, arr);
    }
    return map;
  }, [installedThemes]);

  const installedThemeExts = useMemo<OpenVsxThemeExtension[]>(() => {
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
    // Also surface installed Open VSX icon packs & general extensions so they appear
    // in Installed and can be uninstalled instantly without refreshing.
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
        description: ext.kind === 'icon-theme' ? 'Icon theme installed' : (ext.description || 'Extension installed'),
        version: ext.version || 'installed',
        downloadCount: ext.downloadCount ?? 0,
        averageRating: null,
        iconUrl: ext.iconUrl ?? null,
        downloadUrl: null,
        homepage: ext.homepage ?? `https://open-vsx.org/extension/${ext.namespace}/${ext.name}`,
      });
    }
    return out;
  }, [installedThemesByExt, installedVsxExts, cleanQuery]);

  const matchingBuiltinPlugins = useMemo(() => {
    const q = cleanQuery.toLowerCase();
    return MARKETPLACE_PLUGINS.filter((p) => {
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.publisher.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [cleanQuery]);

  const installedBuiltin = useMemo(() => matchingBuiltinPlugins.filter((p) => installedSet.has(p.id)), [matchingBuiltinPlugins, installedSet]);
  const availableBuiltin = useMemo(() => matchingBuiltinPlugins.filter((p) => !installedSet.has(p.id)), [matchingBuiltinPlugins, installedSet]);

  const handleInstallVsx = useCallback(async (ext: OpenVsxThemeExtension) => {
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
  }, [activeCustomThemeId, onApplyCustomTheme, onStatusToast]);

  const handleUninstallVsx = useCallback((extId: string, displayName: string) => {
    const wasActive = installedThemes.some((t) => t.extensionId === extId && t.id === activeCustomThemeId);
    const nextThemes = removeInstalledOpenVsxExtension(extId);
    const { extensions: nextExts, restoredIconTheme } = removeInstalledOpenVsxGeneralExtension(extId);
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
      toastSuffix = ` · Restored previous icon theme`;
    }
    setSelected((cur) => {
      if (cur?.kind === 'theme' && cur.ext.id === extId && activeRailTab === 'installed') {
        const fallbackPlugin = MARKETPLACE_PLUGINS.find((p) => installedSet.has(p.id));
        return fallbackPlugin ? { kind: 'plugin', id: fallbackPlugin.id } : null;
      }
      return cur;
    });
    onStatusToast?.(`✓ ${displayName} uninstalled${toastSuffix}`);
  }, [installedThemes, activeCustomThemeId, activeRailTab, installedSet, onApplyCustomTheme, onStatusToast]);

  const handleUninstallBuiltinPlugin = useCallback((plugin: PluginManifest) => {
    onUninstallPlugin(plugin);
    notifyExtensionsChanged();
    setSelected((cur) => {
      if (cur?.kind === 'plugin' && cur.id === plugin.id && activeRailTab === 'installed') {
        const nextPlugin = MARKETPLACE_PLUGINS.find((p) => p.id !== plugin.id && installedSet.has(p.id));
        return nextPlugin ? { kind: 'plugin', id: nextPlugin.id } : null;
      }
      return cur;
    });
  }, [onUninstallPlugin, activeRailTab, installedSet]);

  const installedLspServers = useMemo(() => {
    const q = cleanQuery.trim().toLowerCase();
    return MASON_LSP_SERVERS.filter((srv) => {
      if (!lspStatusMap.get(srv.id)?.installed) return false;
      if (!q) return true;
      return (
        srv.name.toLowerCase().includes(q) ||
        srv.id.toLowerCase().includes(q) ||
        srv.masonName.toLowerCase().includes(q) ||
        srv.languages.some((l) => l.includes(q))
      );
    });
  }, [lspStatusMap, cleanQuery]);

  const installedCount = installedBuiltin.length + installedThemeExts.length + installedLspServers.length;
  const disabledInstalledPlugins = useMemo(() => installedBuiltin.filter((p) => disabledSet.has(p.id)), [installedBuiltin, disabledSet]);

  const showLspSection = (categoryFilter === 'all' || categoryFilter === 'lsp') && filteredLspServers.length > 0;
  const showThemesSection = (categoryFilter === 'all' || categoryFilter === 'themes') && !onlyBuiltin;
  const showPluginsSection = categoryFilter === 'all' || categoryFilter === 'plugins' || categoryFilter === 'disabled';

  const visibleInstalledPlugins = useMemo(() => {
    if (categoryFilter === 'lsp' || categoryFilter === 'themes') return [];
    return categoryFilter === 'disabled' ? disabledInstalledPlugins : installedBuiltin;
  }, [categoryFilter, disabledInstalledPlugins, installedBuiltin]);

  const visibleAvailablePlugins = useMemo(
    () => (categoryFilter === 'lsp' || categoryFilter === 'themes' || categoryFilter === 'disabled' ? [] : availableBuiltin),
    [categoryFilter, availableBuiltin]
  );

  const visibleInstalledThemes = useMemo(
    () => (categoryFilter === 'all' || categoryFilter === 'themes' ? installedThemeExts : []),
    [categoryFilter, installedThemeExts]
  );

  const visibleInstalledLsps = useMemo(
    () => (categoryFilter === 'all' || categoryFilter === 'lsp' ? installedLspServers : []),
    [categoryFilter, installedLspServers]
  );

  // If an item was uninstalled while selected in the Installed tab, clear stale detail view immediately.
  useEffect(() => {
    if (activeRailTab !== 'installed' || !selected) return;
    if (selected.kind === 'lsp' && !lspStatusMap.get(selected.id)?.installed) {
      const next = visibleInstalledLsps[0]
        ? ({ kind: 'lsp', id: visibleInstalledLsps[0].id } as SelectedItem)
        : visibleInstalledThemes[0]
          ? ({ kind: 'theme', ext: visibleInstalledThemes[0] } as SelectedItem)
          : visibleInstalledPlugins[0]
            ? ({ kind: 'plugin', id: visibleInstalledPlugins[0].id } as SelectedItem)
            : null;
      setSelected(next);
    } else if (selected.kind === 'plugin' && !installedSet.has(selected.id)) {
      const next = visibleInstalledPlugins[0]
        ? ({ kind: 'plugin', id: visibleInstalledPlugins[0].id } as SelectedItem)
        : visibleInstalledLsps[0]
          ? ({ kind: 'lsp', id: visibleInstalledLsps[0].id } as SelectedItem)
          : visibleInstalledThemes[0]
            ? ({ kind: 'theme', ext: visibleInstalledThemes[0] } as SelectedItem)
            : null;
      setSelected(next);
    } else if (
      selected.kind === 'theme' &&
      !installedThemesByExt.has(selected.ext.id) &&
      !installedVsxExts.some((e) => e.id === selected.ext.id)
    ) {
      const next = visibleInstalledThemes[0]
        ? ({ kind: 'theme', ext: visibleInstalledThemes[0] } as SelectedItem)
        : visibleInstalledLsps[0]
          ? ({ kind: 'lsp', id: visibleInstalledLsps[0].id } as SelectedItem)
          : visibleInstalledPlugins[0]
            ? ({ kind: 'plugin', id: visibleInstalledPlugins[0].id } as SelectedItem)
            : null;
      setSelected(next);
    }
  }, [
    activeRailTab,
    selected,
    lspStatusMap,
    installedSet,
    installedThemesByExt,
    installedVsxExts,
    visibleInstalledLsps,
    visibleInstalledThemes,
    visibleInstalledPlugins,
  ]);

  const visibleKeyboardItems = useMemo<SelectedItem[]>(() => {
    const items: SelectedItem[] = [];
    if (activeRailTab === 'installed') {
      for (const s of visibleInstalledLsps) items.push({ kind: 'lsp', id: s.id });
      for (const t of visibleInstalledThemes) items.push({ kind: 'theme', ext: t });
      for (const p of visibleInstalledPlugins) items.push({ kind: 'plugin', id: p.id });
    } else {
      if (showLspSection) for (const s of filteredLspServers) items.push({ kind: 'lsp', id: s.id });
      if (showThemesSection) for (const t of visibleInstalledThemes) items.push({ kind: 'theme', ext: t });
      if (showPluginsSection) for (const p of visibleInstalledPlugins) items.push({ kind: 'plugin', id: p.id });
      if (!onlyInstalled && showPluginsSection) for (const p of visibleAvailablePlugins) items.push({ kind: 'plugin', id: p.id });
      if (!onlyInstalled && showThemesSection) for (const ext of vsxResults) items.push({ kind: 'theme', ext });
    }
    return items;
  }, [
    activeRailTab, visibleInstalledLsps, visibleInstalledThemes, visibleInstalledPlugins,
    showLspSection, filteredLspServers, showThemesSection, showPluginsSection,
    onlyInstalled, visibleAvailablePlugins, vsxResults,
  ]);

  useEffect(() => {
    const onArrowNav = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (visibleKeyboardItems.length === 0) return;
      e.preventDefault();
      const idx = visibleKeyboardItems.findIndex((it) => {
        if (!selected || it.kind !== selected.kind) return false;
        if (it.kind === 'theme' && selected.kind === 'theme') return it.ext.id === selected.ext.id;
        if (it.kind !== 'theme' && selected.kind !== 'theme') return it.id === selected.id;
        return false;
      });
      const nextIdx = e.key === 'ArrowDown'
        ? (idx + 1) % visibleKeyboardItems.length
        : (idx - 1 + visibleKeyboardItems.length) % visibleKeyboardItems.length;
      setSelected(visibleKeyboardItems[nextIdx]);
    };
    window.addEventListener('keydown', onArrowNav);
    return () => window.removeEventListener('keydown', onArrowNav);
  }, [visibleKeyboardItems, selected]);

  const handleEnableAllPlugins = useCallback(() => {
    let count = 0;
    for (const plugin of disabledInstalledPlugins) {
      onTogglePluginEnabled(plugin);
      count++;
    }
    if (count > 0) onStatusToast?.(`Enabled ${count} plugin${count === 1 ? '' : 's'}`);
  }, [disabledInstalledPlugins, onTogglePluginEnabled, onStatusToast]);

  const handleCopyLuaSnippet = useCallback((snippet: string) => {
    void navigator.clipboard?.writeText(snippet);
    setCopiedLua(true);
    window.setTimeout(() => setCopiedLua(false), 1400);
  }, []);

  const handleSwitchToBrowse = useCallback(() => setActiveRailTab('browse'), []);
  const handleToggleLspOpen = useCallback(() => setLspOpen((v) => !v), []);
  const handleToggleInstalledOpen = useCallback(() => setInstalledOpen((v) => !v), []);
  const handleToggleMarketplaceOpen = useCallback(() => setMarketplaceOpen((v) => !v), []);

  const selectedPlugin =
    selected?.kind === 'plugin'
      ? MARKETPLACE_PLUGINS.find((p) => p.id === selected.id) ?? MARKETPLACE_PLUGINS[0]
      : null;
  const selectedThemeExt = selected?.kind === 'theme' ? selected.ext : null;
  const selectedLsp =
    selected?.kind === 'lsp' ? MASON_LSP_SERVERS.find((s) => s.id === selected.id) ?? null : null;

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

  const selectedThemeVariants = selectedThemeExt ? (installedThemesByExt.get(selectedThemeExt.id) ?? []) : [];
  const selectedThemeActive = selectedThemeVariants.some((t) => t.id === activeCustomThemeId);
  const previewVariant =
    selectedThemeVariants.find((t) => t.id === activeCustomThemeId) ?? selectedThemeVariants[0] ?? null;
  const activeBreadcrumb = selectedLsp
    ? selectedLsp.name
    : selectedThemeExt
      ? selectedThemeExt.displayName
      : selectedPlugin
        ? selectedPlugin.name
        : 'Browse';

  return (
    <WorkbenchSplitView
      sidebarWidth={sidebarWidth}
      onResizeSidebarWidth={onResizeSidebarWidth}
      sidebarTitle="Extensions"
      activeBreadcrumb={activeBreadcrumb}
      palette={palette}
      onClose={onClose}
      sidebarHeaderActions={
        <button
          type="button"
          onClick={() => {
            clearOpenVsxSearchCache();
            setRefreshTick((n) => n + 1);
          }}
          data-tooltip="Refresh Marketplace"
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-65 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
          style={{ color: palette.muted }}
        >
          <RefreshCw className={`h-3 w-3 ${vsxLoading ? 'animate-spin' : ''}`} />
        </button>
      }
      topBarActions={
        activeCustomThemeId ? (
          <button
            type="button"
            onClick={() => {
              recordThemeHistory(activeCustomThemeId);
              onApplyCustomTheme?.(null);
              onStatusToast?.('Restored default theme: Tokyo Night');
            }}
            className="flex h-6 cursor-pointer items-center gap-1 rounded px-2 text-[10.5px] opacity-75 transition-opacity hover:bg-[var(--mf-hover)] hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <span>Use Tokyo Night</span>
          </button>
        ) : null
      }
      contentClassName="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto px-7 py-6 sm:px-9"
      sidebarSubHeader={
        <div className="flex w-full items-center gap-1.5 px-1">
          <Search className="h-3 w-3 shrink-0 opacity-60" style={{ color: palette.muted }} />
          <input
            ref={searchInputRef}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search extensions & themes..."
            aria-label="Search extensions and themes"
            className="min-w-0 flex-1 bg-transparent text-[11px] outline-none"
            style={{ color: palette.text }}
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                searchInputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="cursor-pointer opacity-60 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-3 w-3" />
            </button>
          ) : (
            <kbd
              aria-hidden="true"
              className="hidden rounded-[4px] px-1 py-px text-[9.5px] font-medium opacity-55 sm:inline-block"
              style={{
                border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                color: palette.muted,
              }}
            >
              /
            </kbd>
          )}
        </div>
      }
      sidebarBody={
        <>
          <div className="flex shrink-0 items-center gap-4 px-3" style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.24)}` }}>
            <button
              type="button"
              onClick={() => setActiveRailTab('browse')}
              className="relative flex cursor-pointer items-center py-2 text-[11px] font-medium whitespace-nowrap transition-colors"
              style={{ color: activeRailTab === 'browse' ? palette.text : hexWithAlpha(palette.muted, 0.8) }}
            >
              <span>Browse</span>
              {activeRailTab === 'browse' && (
                <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-[1.5px]" style={{ backgroundColor: palette.accent }} />
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveRailTab('installed')}
              className="relative flex cursor-pointer items-center gap-1.5 py-2 text-[11px] font-medium whitespace-nowrap transition-colors"
              style={{ color: activeRailTab === 'installed' ? palette.text : hexWithAlpha(palette.muted, 0.8) }}
            >
              <span>Installed</span>
              <span className="font-mono text-[10px] tabular-nums opacity-60" style={{ color: palette.muted }}>{installedCount}</span>
              {activeRailTab === 'installed' && (
                <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-[1.5px]" style={{ backgroundColor: palette.accent }} />
              )}
            </button>
          </div>

          <div
            className="flex shrink-0 flex-wrap items-center justify-between gap-1 px-2.5 py-1.5"
            style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.2)}` }}
          >
            <div className="flex flex-wrap items-center gap-1">
              {([
                { id: 'all', label: 'All' },
                { id: 'lsp', label: 'LSP' },
                { id: 'themes', label: 'Themes' },
                { id: 'plugins', label: 'Plugins' },
                { id: 'disabled', label: 'Disabled' },
              ] as const).map((chip) => {
                const active = categoryFilter === chip.id;
                const badgeCount = chip.id === 'disabled' ? disabledInstalledPlugins.length : 0;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setCategoryFilter(chip.id)}
                    className="cursor-pointer rounded-[4px] px-1.5 py-[2px] text-[10px] font-medium transition-colors"
                    style={{
                      backgroundColor: active ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                      color: active ? palette.accent : hexWithAlpha(palette.muted, 0.85),
                      border: `1px solid ${active ? hexWithAlpha(palette.accent, 0.4) : 'transparent'}`,
                    }}
                  >
                    {chip.label}
                    {badgeCount > 0 ? ` (${badgeCount})` : ''}
                  </button>
                );
              })}
            </div>
            {activeRailTab === 'browse' && showThemesSection && (
              <>
                <button
                  ref={sortBtnRef}
                  type="button"
                  onClick={() => setSortMenuOpen((v) => !v)}
                  aria-label="Sort marketplace extensions"
                  className="mf-menu-row flex cursor-pointer items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[10.5px] font-medium outline-none"
                  style={{
                    color: hexWithAlpha(palette.text, 0.78),
                    backgroundColor: sortMenuOpen
                      ? hexWithAlpha(palette.text, palette.isLight ? 0.06 : 0.08)
                      : 'transparent',
                  }}
                >
                  <span>
                    {sortBy === 'downloadCount'
                      ? 'Popular'
                      : sortBy === 'averageRating'
                        ? 'Top Rated'
                        : 'Recent'}
                  </span>
                  <ChevronDown className="h-3 w-3 opacity-55" />
                </button>
                <MenuContainer
                  open={sortMenuOpen}
                  anchorRef={sortBtnRef}
                  palette={palette}
                  placement="bottom-end"
                  width={148}
                  onClose={() => setSortMenuOpen(false)}
                  items={[
                    {
                      id: 'sort_popular',
                      label: 'Popular',
                      checked: sortBy === 'downloadCount',
                      onSelect: () => setSortBy('downloadCount'),
                    },
                    {
                      id: 'sort_rating',
                      label: 'Top Rated',
                      checked: sortBy === 'averageRating',
                      onSelect: () => setSortBy('averageRating'),
                    },
                    {
                      id: 'sort_recent',
                      label: 'Recent',
                      checked: sortBy === 'timestamp',
                      onSelect: () => setSortBy('timestamp'),
                    },
                  ]}
                />
              </>
            )}
          </div>

          {activeRailTab === 'installed' ? (
            <MarketplaceInstalledTab
              installedCount={installedCount}
              installedBuiltinCount={installedBuiltin.length}
              disabledInstalledCount={disabledInstalledPlugins.length}
              installedLspServers={installedLspServers}
              installedThemesByExt={installedThemesByExt}
              visibleInstalledLsps={visibleInstalledLsps}
              visibleInstalledThemes={visibleInstalledThemes}
              visibleInstalledPlugins={visibleInstalledPlugins}
              lspStatusMap={lspStatusMap}
              lspBusyId={lspBusyId}
              disabledSet={disabledSet}
              selected={selected}
              activeCustomThemeId={activeCustomThemeId}
              cleanQuery={cleanQuery}
              palette={palette}
              onSelect={setSelected}
              onSwitchToBrowse={handleSwitchToBrowse}
              onEnableAllPlugins={handleEnableAllPlugins}
              onUninstallLsp={(id) => void handleUninstallLsp(id)}
              onUninstallVsx={handleUninstallVsx}
              onTogglePluginEnabled={onTogglePluginEnabled}
              onUninstallPlugin={handleUninstallBuiltinPlugin}
            />
          ) : (
            <MarketplaceBrowseTab
              railScrollRef={railScrollRef}
              sentinelRef={sentinelRef}
              showLspSection={showLspSection}
              showThemesSection={showThemesSection}
              onlyInstalled={onlyInstalled}
              onlyBuiltin={onlyBuiltin}
              lspOpen={lspOpen}
              installedOpen={installedOpen}
              marketplaceOpen={marketplaceOpen}
              onToggleLspOpen={handleToggleLspOpen}
              onToggleInstalledOpen={handleToggleInstalledOpen}
              onToggleMarketplaceOpen={handleToggleMarketplaceOpen}
              filteredLspServers={filteredLspServers}
              lspStatuses={lspStatuses}
              lspStatusMap={lspStatusMap}
              lspBusyId={lspBusyId}
              installedCount={installedCount}
              visibleInstalledThemes={visibleInstalledThemes}
              visibleInstalledPlugins={visibleInstalledPlugins}
              visibleAvailablePlugins={visibleAvailablePlugins}
              installedThemesByExt={installedThemesByExt}
              installedVsxExts={installedVsxExts}
              disabledSet={disabledSet}
              selected={selected}
              activeCustomThemeId={activeCustomThemeId}
              vsxResults={vsxResults}
              vsxTotal={vsxTotal}
              vsxLoading={vsxLoading}
              vsxLoadingMore={vsxLoadingMore}
              vsxHasMore={vsxHasMore}
              vsxError={vsxError}
              installingId={installingId}
              palette={palette}
              onSelect={setSelected}
              onInstallLsp={(id) => void handleInstallLsp(id)}
              onInstallPlugin={onInstallPlugin}
              onTogglePluginEnabled={onTogglePluginEnabled}
              onInstallVsx={(ext) => void handleInstallVsx(ext)}
              onLoadMoreVsx={() => void loadNextVsxPage()}
            />
          )}
        </>
      }
    >
      <MarketplaceDetailPane
        selectedLsp={selectedLsp}
        selectedThemeExt={selectedThemeExt}
        selectedPlugin={selectedPlugin}
        lspStatusMap={lspStatusMap}
        lspBusyId={lspBusyId}
        extDetails={extDetails}
        extDetailsLoading={extDetailsLoading}
        selectedThemeVariants={selectedThemeVariants}
        selectedThemeActive={selectedThemeActive}
        previewVariant={previewVariant}
        installedVsxExts={installedVsxExts}
        installingId={installingId}
        activeCustomThemeId={activeCustomThemeId}
        installedSet={installedSet}
        disabledSet={disabledSet}
        copiedLua={copiedLua}
        palette={palette}
        onInstallLsp={(id) => void handleInstallLsp(id)}
        onRestartLsp={(id) => void handleRestartLsp(id)}
        onUninstallLsp={(id) => void handleUninstallLsp(id)}
        onInstallVsx={(ext) => void handleInstallVsx(ext)}
        onUninstallVsx={handleUninstallVsx}
        onApplyCustomTheme={onApplyCustomTheme}
        onStatusToast={onStatusToast}
        onInstallPlugin={onInstallPlugin}
        onTogglePluginEnabled={onTogglePluginEnabled}
        onUninstallPlugin={handleUninstallBuiltinPlugin}
        onCopyLuaSnippet={handleCopyLuaSnippet}
      />
    </WorkbenchSplitView>
  );
});
