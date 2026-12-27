/**
 * @file src/components/MarketplaceView.tsx
 * @description Clean, uncrowded VS Code-style Extensions & Open VSX Theme Marketplace.
 * Zero top category tabs and zero double headers:
 *  - Left rail: single search bar (`@installed`, `@themes`, `@builtin`, or any query)
 *    with collapsible `INSTALLED` and `MARKETPLACE` sections + 50/page infinite scroll.
 *  - Right pane: spacious VS Code detail view with 1-click Install & Apply, Apply,
 *    Uninstall, theme variants, and live Python + SQL code preview.
 * @calledBy src/components/StudioMainSurface.tsx
 * @collaborators
 *  - src/data/plugins.ts (MARKETPLACE_PLUGINS)
 *  - src/features/marketplace/openVsxThemes.ts
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Power,
  RefreshCw,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { PluginManifest, ThemePalette } from '../types';
import { MARKETPLACE_PLUGINS } from '../data/plugins';
import { hexWithAlpha } from '../data/themes';
import { WorkbenchSplitView } from './WorkbenchSplitView';
import {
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
  removeInstalledOpenVsxExtension,
  removeInstalledOpenVsxGeneralExtension,
  searchOpenVsxThemes,
} from '../features/marketplace/openVsxThemes';
import {
  detectIconThemeFromExtension,
  getActiveIconTheme,
  setActiveIconTheme,
} from '../features/explorer/iconThemeStore';
import { MarkdownRenderer } from '../utils/markdown';
import {
  LspServerId,
  LspServerStatus,
  MASON_LSP_SERVERS,
} from '../features/lsp/lspRegistry';
import {
  fetchLspStatus,
  installLspServer,
  restartLspServers,
  uninstallLspServer,
} from '../features/lsp/lspClient';

interface MarketplaceViewProps {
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

type SelectedItem =
  | { kind: 'plugin'; id: string }
  | { kind: 'theme'; ext: OpenVsxThemeExtension }
  | { kind: 'lsp'; id: LspServerId };

const PAGE_SIZE = 50;

function formatDownloads(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function getPluginMonogram(plugin: PluginManifest): { text: string; color: string } {
  if (plugin.id === 'mindforge.gitignore') return { text: 'GI', color: '#CF7758' };
  if (plugin.publisher === 'GitHub') return { text: 'GH', color: '#A3AEBC' };
  if (plugin.id === 'yzhang.markdown-all-in-one') return { text: 'MD', color: '#6B9AC4' };
  if (plugin.category === 'SQL') return { text: 'SQ', color: '#64B2A9' };
  if (plugin.id.startsWith('ms-python.')) return { text: 'Py', color: '#589AC4' };
  if (plugin.id.includes('ruff')) return { text: 'Rf', color: '#9D8EC9' };
  if (plugin.id.startsWith('vscode.')) return { text: 'MS', color: '#6BA8C9' };
  if (plugin.publisher === 'Neovim') return { text: 'Nv', color: '#68B09A' };
  if (plugin.publisher === 'folke') return { text: 'Fk', color: '#8792C9' };
  return { text: plugin.name.slice(0, 2).toUpperCase(), color: '#8A94A3' };
}

/** Resilient, compact Marketplace icon with graceful fallback monogram. */
const ExtensionIcon: React.FC<{
  url?: string | null;
  label: string;
  color: string;
  bg?: string;
  size: 'sm' | 'lg';
  borderColor?: string;
}> = ({ url, label, color, bg, size, borderColor }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [url]);
  const cls =
    size === 'lg'
      ? 'h-10 w-10 rounded-[5px] text-[13px]'
      : 'h-5 w-5 rounded-[3px] text-[8.5px]';
  const showImg = Boolean(url) && !failed;
  if (showImg) {
    return (
      <img
        src={url ?? ''}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${cls} shrink-0 object-cover`}
        style={{ backgroundColor: bg ?? 'transparent' }}
      />
    );
  }
  return (
    <div
      className={`${cls} flex shrink-0 items-center justify-center font-mono font-semibold tracking-tight select-none`}
      style={{
        backgroundColor: bg ?? hexWithAlpha(color, 0.14),
        color,
        border: borderColor ? `1px solid ${borderColor}` : undefined,
      }}
    >
      {label}
    </div>
  );
};

export const MarketplaceView: React.FC<MarketplaceViewProps> = ({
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

  const handleInstallLsp = async (id: LspServerId) => {
    const label = MASON_LSP_SERVERS.find((s) => s.id === id)?.name ?? id;
    setLspBusyId(id);
    onStatusToast?.(`Installing ${label}…`);
    const res = await installLspServer(id);
    setLspBusyId(null);
    onStatusToast?.(res.ok ? res.message : `✗ ${res.message}`);
    const refreshed = await fetchLspStatus();
    setLspStatuses(refreshed.servers);
  };

  const handleUninstallLsp = async (id: LspServerId) => {
    setLspBusyId(id);
    const res = await uninstallLspServer(id);
    setLspBusyId(null);
    onStatusToast?.(res.message);
    const refreshed = await fetchLspStatus();
    setLspStatuses(refreshed.servers);
  };

  const handleRestartLsp = async (id: LspServerId) => {
    const res = await restartLspServers(id);
    onStatusToast?.(res.message);
    const refreshed = await fetchLspStatus();
    setLspStatuses(refreshed.servers);
  };

  // Live Open VSX themes state (50/page infinite scroll)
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
  const [copiedLua, setCopiedLua] = useState(false);
  const [extDetails, setExtDetails] = useState<OpenVsxExtensionDetails | null>(null);
  const [extDetailsLoading, setExtDetailsLoading] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const railScrollRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const installedSet = useMemo(() => new Set(installedPlugins), [installedPlugins]);
  const disabledSet = useMemo(() => new Set(disabledPlugins), [disabledPlugins]);

  // Parse VS Code-style search directives (@installed, @themes, @builtin)
  const { cleanQuery, onlyInstalled, onlyBuiltin, onlyThemes } = useMemo(() => {
    const raw = query.trim();
    const tokens = raw.split(/\s+/).filter(Boolean);
    const flags = new Set(tokens.filter((t) => t.startsWith('@')).map((t) => t.toLowerCase()));
    const text = tokens.filter((t) => !t.startsWith('@')).join(' ');
    return {
      cleanQuery: text,
      onlyInstalled: flags.has('@installed'),
      onlyBuiltin: flags.has('@builtin'),
      onlyThemes: flags.has('@themes'),
    };
  }, [query]);

  const activeQueryRef = useRef(cleanQuery);
  activeQueryRef.current = cleanQuery;

  // Press "/" to focus search, "Esc" to clear search or return to editor
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (query) {
          setQuery('');
        } else {
          onClose();
        }
        return;
      }
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [query, onClose]);

  // Fetch Open VSX themes (first 50)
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
    return out;
  }, [installedThemesByExt, cleanQuery]);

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

  const installedBuiltin = useMemo(
    () => matchingBuiltinPlugins.filter((p) => installedSet.has(p.id)),
    [matchingBuiltinPlugins, installedSet]
  );
  const availableBuiltin = useMemo(
    () => matchingBuiltinPlugins.filter((p) => !installedSet.has(p.id)),
    [matchingBuiltinPlugins, installedSet]
  );

  const handleInstallVsx = async (ext: OpenVsxThemeExtension) => {
    setInstallingId(ext.id);
    try {
      const added = await installOpenVsxThemeExtension(ext);
      setInstalledThemes(loadInstalledOpenVsxThemes());
      setInstalledVsxExts(loadInstalledOpenVsxExtensions());
      if (added[0]) {
        onApplyCustomTheme?.(added[0].id);
      }
      onStatusToast?.(`✓ ${ext.displayName} installed`);
    } catch (err) {
      onStatusToast?.(`✗ ${err instanceof Error ? err.message : `Failed to install ${ext.displayName}`}`);
    } finally {
      setInstallingId(null);
    }
  };

  const handleUninstallVsx = (extId: string, displayName: string) => {
    const wasActive = installedThemes.some((t) => t.extensionId === extId && t.id === activeCustomThemeId);
    const next = removeInstalledOpenVsxExtension(extId);
    setInstalledThemes(next);
    setInstalledVsxExts(removeInstalledOpenVsxGeneralExtension(extId));
    if (wasActive) onApplyCustomTheme?.(null);
    onStatusToast?.(`✓ ${displayName} uninstalled`);
  };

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
  const disabledInstalledPlugins = useMemo(
    () => installedBuiltin.filter((p) => disabledSet.has(p.id)),
    [installedBuiltin, disabledSet]
  );

  const showLspSection =
    (categoryFilter === 'all' || categoryFilter === 'lsp') && filteredLspServers.length > 0;
  const showThemesSection =
    (categoryFilter === 'all' || categoryFilter === 'themes') && !onlyBuiltin;
  const showPluginsSection =
    categoryFilter === 'all' || categoryFilter === 'plugins' || categoryFilter === 'disabled';

  const visibleInstalledPlugins = useMemo(() => {
    if (categoryFilter === 'lsp' || categoryFilter === 'themes') return [];
    if (categoryFilter === 'disabled') return disabledInstalledPlugins;
    return installedBuiltin;
  }, [categoryFilter, disabledInstalledPlugins, installedBuiltin]);

  const visibleAvailablePlugins = useMemo(() => {
    if (categoryFilter === 'lsp' || categoryFilter === 'themes' || categoryFilter === 'disabled') {
      return [];
    }
    return availableBuiltin;
  }, [categoryFilter, availableBuiltin]);

  const visibleInstalledThemes = useMemo(
    () => (categoryFilter === 'all' || categoryFilter === 'themes' ? installedThemeExts : []),
    [categoryFilter, installedThemeExts]
  );

  const visibleInstalledLsps = useMemo(
    () => (categoryFilter === 'all' || categoryFilter === 'lsp' ? installedLspServers : []),
    [categoryFilter, installedLspServers]
  );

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
      if (!onlyInstalled && showPluginsSection) {
        for (const p of visibleAvailablePlugins) items.push({ kind: 'plugin', id: p.id });
      }
      if (!onlyInstalled && showThemesSection) {
        for (const ext of vsxResults) items.push({ kind: 'theme', ext });
      }
    }
    return items;
  }, [
    activeRailTab,
    visibleInstalledLsps,
    visibleInstalledThemes,
    visibleInstalledPlugins,
    showLspSection,
    filteredLspServers,
    showThemesSection,
    showPluginsSection,
    onlyInstalled,
    visibleAvailablePlugins,
    vsxResults,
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
      const nextIdx =
        e.key === 'ArrowDown'
          ? (idx + 1) % visibleKeyboardItems.length
          : (idx - 1 + visibleKeyboardItems.length) % visibleKeyboardItems.length;
      setSelected(visibleKeyboardItems[nextIdx]);
    };
    window.addEventListener('keydown', onArrowNav);
    return () => window.removeEventListener('keydown', onArrowNav);
  }, [visibleKeyboardItems, selected]);

  const handleEnableAllPlugins = () => {
    let count = 0;
    for (const plugin of disabledInstalledPlugins) {
      onTogglePluginEnabled(plugin);
      count++;
    }
    if (count > 0) {
      onStatusToast?.(`Enabled ${count} plugin${count === 1 ? '' : 's'}`);
    }
  };

  const selectedPlugin =
    selected?.kind === 'plugin'
      ? MARKETPLACE_PLUGINS.find((p) => p.id === selected.id) ?? MARKETPLACE_PLUGINS[0]
      : null;
  const selectedThemeExt = selected?.kind === 'theme' ? selected.ext : null;

  // Fetch full Open VSX metadata + README when a theme extension is selected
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
      .catch(() => {
        // fallback to summary description from search results
      })
      .finally(() => {
        if (!controller.signal.aborted) setExtDetailsLoading(false);
      });
    return () => controller.abort();
  }, [selectedThemeExt?.id]);
  const selectedThemeVariants = selectedThemeExt
    ? (installedThemesByExt.get(selectedThemeExt.id) ?? [])
    : [];
  const selectedThemeActive = selectedThemeVariants.some((t) => t.id === activeCustomThemeId);
  const previewVariant =
    selectedThemeVariants.find((t) => t.id === activeCustomThemeId) ?? selectedThemeVariants[0] ?? null;

  const selectedLsp =
    selected?.kind === 'lsp' ? MASON_LSP_SERVERS.find((s) => s.id === selected.id) ?? null : null;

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
          className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md opacity-65 transition-opacity hover:bg-white/5 hover:opacity-100"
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
              onApplyCustomTheme?.(null);
              onStatusToast?.('Restored built-in theme');
            }}
            className="flex h-6 cursor-pointer items-center gap-1 rounded px-2 text-[10.5px] opacity-75 transition-opacity hover:bg-white/5 hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <span>Use Built-in Theme</span>
          </button>
        ) : null
      }
      contentClassName="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto px-7 py-6 sm:px-9"
      sidebarSubHeader={
        <div className="flex w-full items-center gap-1.5 px-1">
          <Search className="h-3 w-3 shrink-0 opacity-50" style={{ color: palette.muted }} />
          <input
            ref={searchInputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search extensions & themes..."
            className="min-w-0 flex-1 bg-transparent text-[11px] outline-none"
            style={{ color: palette.text }}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="cursor-pointer opacity-60 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      }
      sidebarBody={
        <>
          {/* Quiet VS Code-style underline tab strip */}
          <div
            className="flex shrink-0 items-center gap-4 px-3"
            style={{
              borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.24)}`,
            }}
          >
            <button
              type="button"
              onClick={() => setActiveRailTab('browse')}
              className="relative flex cursor-pointer items-center py-2 text-[11px] font-medium whitespace-nowrap transition-colors"
              style={{
                color: activeRailTab === 'browse' ? palette.text : hexWithAlpha(palette.muted, 0.8),
              }}
            >
              <span>Browse</span>
              {activeRailTab === 'browse' && (
                <span
                  aria-hidden="true"
                  className="absolute right-0 bottom-0 left-0 h-[1.5px]"
                  style={{ backgroundColor: palette.accent }}
                />
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveRailTab('installed')}
              className="relative flex cursor-pointer items-center gap-1.5 py-2 text-[11px] font-medium whitespace-nowrap transition-colors"
              style={{
                color: activeRailTab === 'installed' ? palette.text : hexWithAlpha(palette.muted, 0.8),
              }}
            >
              <span>Installed</span>
              <span
                className="font-mono text-[10px] tabular-nums opacity-60"
                style={{ color: palette.muted }}
              >
                {installedCount}
              </span>
              {activeRailTab === 'installed' && (
                <span
                  aria-hidden="true"
                  className="absolute right-0 bottom-0 left-0 h-[1.5px]"
                  style={{ backgroundColor: palette.accent }}
                />
              )}
            </button>
          </div>

          {/* Compact category filters + Open VSX sort selector */}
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
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as OpenVsxSortBy)}
                aria-label="Sort marketplace extensions"
                className="cursor-pointer rounded-[4px] bg-transparent px-1 py-0.5 text-[10px] outline-none"
                style={{
                  color: hexWithAlpha(palette.muted, 0.9),
                  border: `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
                }}
              >
                <option value="downloadCount" style={{ backgroundColor: palette.bg, color: palette.text }}>
                  Popular
                </option>
                <option value="averageRating" style={{ backgroundColor: palette.bg, color: palette.text }}>
                  Top Rated
                </option>
                <option value="timestamp" style={{ backgroundColor: palette.bg, color: palette.text }}>
                  Recent
                </option>
              </select>
            )}
          </div>

          {activeRailTab === 'installed' ? (
            /* DEDICATED INSTALLED TAB — summary bar + quick Enable/Disable + 1-click uninstall */
            <div className="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto py-1">
              {installedCount > 0 && (
                <div
                  className="mx-2 mb-1 flex items-center justify-between gap-2 rounded-[4px] px-2 py-1 text-[10px]"
                  style={{
                    backgroundColor: hexWithAlpha(palette.surface, 0.42),
                    color: hexWithAlpha(palette.muted, 0.9),
                  }}
                >
                  <span className="truncate tabular-nums">
                    {installedBuiltin.length - disabledInstalledPlugins.length} active · {disabledInstalledPlugins.length} disabled · {installedLspServers.length} LSP
                  </span>
                  {disabledInstalledPlugins.length > 0 && (
                    <button
                      type="button"
                      onClick={handleEnableAllPlugins}
                      className="shrink-0 cursor-pointer font-medium hover:underline"
                      style={{ color: palette.accent }}
                    >
                      Enable all
                    </button>
                  )}
                </div>
              )}
              {installedCount === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
                  <p className="text-[11.5px]" style={{ color: palette.muted }}>
                    {cleanQuery
                      ? `No installed extensions match "${cleanQuery}".`
                      : 'No extensions installed yet.'}
                  </p>
                  {!cleanQuery && (
                    <button
                      type="button"
                      onClick={() => setActiveRailTab('browse')}
                      className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium"
                      style={{ backgroundColor: hexWithAlpha(palette.accent, 0.16), color: palette.accent }}
                    >
                      Browse Marketplace
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* Installed Mason LSP Servers */}
                  {installedLspServers.length > 0 && (
                    <div className="pb-1">
                      <div
                        className="flex items-center justify-between px-3 py-1.5 text-[10px] font-medium tracking-[0.04em]"
                        style={{ color: hexWithAlpha(palette.muted, 0.8) }}
                      >
                        <span>LSP Servers</span>
                        <span className="font-mono tabular-nums opacity-65">{installedLspServers.length}</span>
                      </div>
                      {installedLspServers.map((srv) => {
                        const st = lspStatusMap.get(srv.id);
                        const isSel = selected?.kind === 'lsp' && selected.id === srv.id;
                        const isBusy = lspBusyId === srv.id;
                        return (
                          <div
                            key={`inst_tab_lsp_${srv.id}`}
                            onClick={() => setSelected({ kind: 'lsp', id: srv.id })}
                            className="group mx-1 flex cursor-pointer items-center gap-2 rounded-[3px] px-2 py-1.5 transition-colors hover:bg-white/[0.04]"
                            style={{
                              backgroundColor: isSel ? hexWithAlpha(palette.text, 0.07) : 'transparent',
                            }}
                          >
                            <ExtensionIcon label={srv.monogram} color={srv.color} size="sm" />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[11.5px] font-medium leading-[15px]" style={{ color: palette.text }}>
                                {srv.name}
                              </div>
                              <div className="truncate text-[10px] leading-[13px]" style={{ color: hexWithAlpha(palette.muted, 0.8) }}>
                                {st?.source === 'mason' ? 'Mason' : 'System'} · {st?.running ? 'Running' : 'Installed'}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleUninstallLsp(srv.id);
                              }}
                              data-tooltip={`Uninstall ${srv.name}`}
                              className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[3px] opacity-0 transition-opacity hover:bg-rose-500/15 hover:text-rose-400 group-hover:opacity-80 disabled:opacity-40"
                              style={{ color: palette.muted }}
                            >
                              {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Installed Open VSX Themes */}
                  {installedThemeExts.length > 0 && (
                    <div
                      className="pb-1"
                      style={{
                        borderTop:
                          installedLspServers.length > 0
                            ? `1px solid ${hexWithAlpha(palette.border, 0.2)}`
                            : undefined,
                      }}
                    >
                      <div
                        className="flex items-center justify-between px-3 py-1.5 text-[10px] font-medium tracking-[0.04em]"
                        style={{ color: hexWithAlpha(palette.muted, 0.8) }}
                      >
                        <span>Themes</span>
                        <span className="font-mono tabular-nums opacity-65">{installedThemeExts.length}</span>
                      </div>
                      {installedThemeExts.map((ext) => {
                        const isSel = selected?.kind === 'theme' && selected.ext.id === ext.id;
                        const list = installedThemesByExt.get(ext.id) ?? [];
                        const isAct = list.some((t) => t.id === activeCustomThemeId);
                        return (
                          <div
                            key={`inst_tab_theme_${ext.id}`}
                            onClick={() => setSelected({ kind: 'theme', ext })}
                            className="group mx-1 flex cursor-pointer items-center gap-2 rounded-[3px] px-2 py-1.5 transition-colors hover:bg-white/[0.04]"
                            style={{
                              backgroundColor: isSel ? hexWithAlpha(palette.text, 0.07) : 'transparent',
                            }}
                          >
                            <ExtensionIcon
                              label={ext.displayName.slice(0, 2).toUpperCase()}
                              color={list[0]?.palette.accent ?? palette.accent}
                              bg={list[0]?.palette.bg ?? palette.surface}
                              borderColor={hexWithAlpha(palette.border, 0.4)}
                              size="sm"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[11.5px] font-medium leading-[15px]" style={{ color: palette.text }}>
                                {ext.displayName}
                              </div>
                              <div className="truncate text-[10px] leading-[13px]" style={{ color: hexWithAlpha(palette.muted, 0.8) }}>
                                {ext.namespace}{isAct ? ' · Active' : ` · ${list.length} ${list.length === 1 ? 'variant' : 'variants'}`}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleUninstallVsx(ext.id, ext.displayName);
                              }}
                              data-tooltip={`Uninstall ${ext.displayName}`}
                              className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[3px] opacity-0 transition-opacity hover:bg-rose-500/15 hover:text-rose-400 group-hover:opacity-80"
                              style={{ color: palette.muted }}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Installed Plugins */}
                  {visibleInstalledPlugins.length > 0 && (
                    <div
                      className="pb-1"
                      style={{
                        borderTop:
                          visibleInstalledLsps.length > 0 || visibleInstalledThemes.length > 0
                            ? `1px solid ${hexWithAlpha(palette.border, 0.2)}`
                            : undefined,
                      }}
                    >
                      <div
                        className="flex items-center justify-between px-3 py-1.5 text-[10px] font-medium tracking-[0.04em]"
                        style={{ color: hexWithAlpha(palette.muted, 0.8) }}
                      >
                        <span>Extensions</span>
                        <span className="font-mono tabular-nums opacity-65">{visibleInstalledPlugins.length}</span>
                      </div>
                      {visibleInstalledPlugins.map((plugin) => {
                        const isSel = selected?.kind === 'plugin' && selected.id === plugin.id;
                        const mono = getPluginMonogram(plugin);
                        const disabled = disabledSet.has(plugin.id);
                        return (
                          <div
                            key={`inst_tab_plugin_${plugin.id}`}
                            onClick={() => setSelected({ kind: 'plugin', id: plugin.id })}
                            className="group mx-1 flex cursor-pointer items-center gap-2 rounded-[3px] px-2 py-1.5 transition-colors hover:bg-white/[0.04]"
                            style={{
                              backgroundColor: isSel ? hexWithAlpha(palette.text, 0.07) : 'transparent',
                              opacity: disabled ? 0.58 : 1,
                            }}
                          >
                            <ExtensionIcon label={mono.text} color={mono.color} size="sm" />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[11.5px] font-medium leading-[15px]" style={{ color: palette.text }}>
                                {plugin.name}
                              </div>
                              <div className="truncate text-[10px] leading-[13px]" style={{ color: hexWithAlpha(palette.muted, 0.8) }}>
                                {plugin.publisher}{disabled ? ' · Disabled' : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onTogglePluginEnabled(plugin);
                              }}
                              data-tooltip={disabled ? `Enable ${plugin.name}` : `Disable ${plugin.name}`}
                              className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[3px] opacity-0 transition-opacity hover:bg-white/10 group-hover:opacity-85"
                              style={{ color: disabled ? palette.accent : palette.muted }}
                            >
                              <Power className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onUninstallPlugin(plugin);
                              }}
                              data-tooltip={`Uninstall ${plugin.name}`}
                              className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[3px] opacity-0 transition-opacity hover:bg-rose-500/15 hover:text-rose-400 group-hover:opacity-80"
                              style={{ color: palette.muted }}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            <>
          {/* Scrollable Sections: LSP SERVERS (MASON) + INSTALLED + MARKETPLACE */}
          <div ref={railScrollRef} className="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto">
          {/* LSP SERVERS (MASON) SECTION */}
          {showLspSection && (
            <>
              <button
                type="button"
                onClick={() => setLspOpen((v) => !v)}
                className="flex w-full cursor-pointer items-center justify-between px-2.5 py-1.5 text-[10.5px] font-medium transition-colors hover:bg-white/[0.03]"
                style={{ color: hexWithAlpha(palette.muted, 0.9) }}
              >
                <span className="flex items-center gap-1">
                  {lspOpen ? <ChevronDown className="h-3 w-3 opacity-60" /> : <ChevronRight className="h-3 w-3 opacity-60" />}
                  LSP Servers
                </span>
                <span className="font-mono text-[10px] tabular-nums opacity-55">
                  {lspStatuses.filter((s) => s.installed).length}/{MASON_LSP_SERVERS.length}
                </span>
              </button>

              {lspOpen && (
                <div className="pb-1">
                  {filteredLspServers.map((srv) => {
                    const st = lspStatusMap.get(srv.id);
                    const isSel = selected?.kind === 'lsp' && selected.id === srv.id;
                    const isBusy = lspBusyId === srv.id;
                    return (
                      <div
                        key={srv.id}
                        onClick={() => setSelected({ kind: 'lsp', id: srv.id })}
                        className="group mx-1 flex cursor-pointer items-center gap-2 rounded-[3px] px-2 py-1.5 transition-colors hover:bg-white/[0.04]"
                        style={{
                          backgroundColor: isSel ? hexWithAlpha(palette.text, 0.07) : 'transparent',
                        }}
                      >
                        <ExtensionIcon label={srv.monogram} color={srv.color} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate text-[11.5px] font-medium leading-[15px]" style={{ color: isSel ? palette.text : hexWithAlpha(palette.text, 0.88) }}>
                              {srv.name}
                            </span>
                            {st?.installed ? (
                              <Check className="h-3 w-3 shrink-0 opacity-70" style={{ color: st.running ? '#68B09A' : palette.muted }} />
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelected({ kind: 'lsp', id: srv.id });
                                  void handleInstallLsp(srv.id);
                                }}
                                className="shrink-0 cursor-pointer rounded-[3px] px-1.5 py-[1px] text-[9.5px] font-medium opacity-0 transition-opacity hover:bg-white/10 group-hover:opacity-100 disabled:opacity-40"
                                style={{
                                  border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
                                  color: palette.text,
                                }}
                              >
                                {isBusy ? '…' : 'Install'}
                              </button>
                            )}
                          </div>
                          <div className="truncate text-[10px] leading-[13px]" style={{ color: hexWithAlpha(palette.muted, 0.78) }}>
                            {srv.masonName} · {srv.languages.join(', ')}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* INSTALLED SECTION */}
          <button
            type="button"
            onClick={() => setInstalledOpen((v) => !v)}
            className="flex w-full cursor-pointer items-center justify-between px-2.5 py-1.5 text-[10.5px] font-medium transition-colors hover:bg-white/[0.03]"
            style={{
              color: hexWithAlpha(palette.muted, 0.9),
              borderTop: `1px solid ${hexWithAlpha(palette.border, 0.2)}`,
            }}
          >
            <span className="flex items-center gap-1">
              {installedOpen ? <ChevronDown className="h-3 w-3 opacity-60" /> : <ChevronRight className="h-3 w-3 opacity-60" />}
              Installed
            </span>
            <span className="font-mono text-[10px] tabular-nums opacity-55">{installedCount}</span>
          </button>

          {installedOpen && (
            <div className="pb-1">
              {visibleInstalledThemes.map((ext) => {
                const isSel = selected?.kind === 'theme' && selected.ext.id === ext.id;
                const list = installedThemesByExt.get(ext.id) ?? [];
                const isAct = list.some((t) => t.id === activeCustomThemeId);
                return (
                  <div
                    key={`inst_theme_${ext.id}`}
                    onClick={() => setSelected({ kind: 'theme', ext })}
                    className="mx-1 flex cursor-pointer items-center gap-2 rounded-[3px] px-2 py-1.5 transition-colors hover:bg-white/[0.04]"
                    style={{
                      backgroundColor: isSel ? hexWithAlpha(palette.text, 0.07) : 'transparent',
                    }}
                  >
                    <ExtensionIcon
                      label={ext.displayName.slice(0, 2).toUpperCase()}
                      color={list[0]?.palette.accent ?? palette.accent}
                      bg={list[0]?.palette.bg ?? palette.surface}
                      borderColor={hexWithAlpha(palette.border, 0.4)}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-[11.5px] font-medium leading-[15px]" style={{ color: isSel ? palette.text : hexWithAlpha(palette.text, 0.88) }}>
                          {ext.displayName}
                        </span>
                        {isAct && (
                          <Check className="h-3 w-3 shrink-0 opacity-75" style={{ color: '#68B09A' }} />
                        )}
                      </div>
                      <div className="truncate text-[10px] leading-[13px]" style={{ color: hexWithAlpha(palette.muted, 0.78) }}>
                        {ext.namespace} · Theme
                      </div>
                    </div>
                  </div>
                );
              })}

              {visibleInstalledPlugins.map((plugin) => {
                const isSel = selected?.kind === 'plugin' && selected.id === plugin.id;
                const mono = getPluginMonogram(plugin);
                const disabled = disabledSet.has(plugin.id);
                return (
                  <div
                    key={plugin.id}
                    onClick={() => setSelected({ kind: 'plugin', id: plugin.id })}
                    className="group mx-1 flex cursor-pointer items-center gap-2 rounded-[3px] px-2 py-1.5 transition-colors hover:bg-white/[0.04]"
                    style={{
                      backgroundColor: isSel ? hexWithAlpha(palette.text, 0.07) : 'transparent',
                      opacity: disabled ? 0.56 : 1,
                    }}
                  >
                    <ExtensionIcon label={mono.text} color={mono.color} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11.5px] font-medium leading-[15px]" style={{ color: isSel ? palette.text : hexWithAlpha(palette.text, 0.88) }}>
                        {plugin.name}
                      </div>
                      <div className="truncate text-[10px] leading-[13px]" style={{ color: hexWithAlpha(palette.muted, 0.78) }}>
                        {plugin.publisher}{disabled ? ' · Disabled' : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onTogglePluginEnabled(plugin);
                      }}
                      data-tooltip={disabled ? `Enable ${plugin.name}` : `Disable ${plugin.name}`}
                      className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[3px] opacity-0 transition-opacity hover:bg-white/10 group-hover:opacity-85"
                      style={{ color: disabled ? palette.accent : palette.muted }}
                    >
                      <Power className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* MARKETPLACE SECTION */}
          {!onlyInstalled && (
            <>
              <button
                type="button"
                onClick={() => setMarketplaceOpen((v) => !v)}
                className="flex w-full cursor-pointer items-center justify-between px-2.5 py-1.5 text-[10.5px] font-medium transition-colors hover:bg-white/[0.03]"
                style={{
                  color: hexWithAlpha(palette.muted, 0.9),
                  borderTop: `1px solid ${hexWithAlpha(palette.border, 0.2)}`,
                }}
              >
                <span className="flex items-center gap-1">
                  {marketplaceOpen ? <ChevronDown className="h-3 w-3 opacity-60" /> : <ChevronRight className="h-3 w-3 opacity-60" />}
                  Marketplace
                </span>
                {vsxTotal > 0 && !onlyBuiltin && (
                  <span className="font-mono text-[10px] tabular-nums opacity-55">
                    {vsxTotal.toLocaleString()}
                  </span>
                )}
              </button>

              {marketplaceOpen && (
                <div className="pb-1">
                  {/* Uninstalled Built-in Extensions */}
                  {visibleAvailablePlugins.map((plugin) => {
                    const isSel = selected?.kind === 'plugin' && selected.id === plugin.id;
                    const mono = getPluginMonogram(plugin);
                    return (
                      <div
                        key={plugin.id}
                        onClick={() => setSelected({ kind: 'plugin', id: plugin.id })}
                        className="group mx-1 flex cursor-pointer items-center gap-2 rounded-[3px] px-2 py-1.5 transition-colors hover:bg-white/[0.04]"
                        style={{
                          backgroundColor: isSel ? hexWithAlpha(palette.text, 0.07) : 'transparent',
                        }}
                      >
                        <ExtensionIcon label={mono.text} color={mono.color} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[11.5px] font-medium leading-[15px]" style={{ color: isSel ? palette.text : hexWithAlpha(palette.text, 0.88) }}>
                            {plugin.name}
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[10px] leading-[13px]" style={{ color: hexWithAlpha(palette.muted, 0.78) }}>
                            <span className="truncate tabular-nums">
                              {plugin.publisher} · {plugin.downloads}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onInstallPlugin(plugin);
                              }}
                              className="shrink-0 cursor-pointer rounded-[3px] px-1.5 py-[1px] text-[9.5px] font-medium opacity-0 transition-opacity hover:bg-white/10 group-hover:opacity-100"
                              style={{
                                border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
                                color: palette.text,
                              }}
                            >
                              Install
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Live Open VSX Themes (50 per page, infinite scroll) */}
                  {showThemesSection && (
                    <>
                      {vsxError && (
                        <div className="m-2 rounded-[4px] bg-rose-500/10 px-2.5 py-2 text-[10.5px] text-rose-300">
                          {vsxError}
                        </div>
                      )}
                      {vsxLoading && vsxResults.length === 0 ? (
                        <div className="flex items-center justify-center gap-2 py-6 text-[11px]" style={{ color: palette.muted }}>
                          <Loader2 className="h-3 w-3 animate-spin opacity-65" />
                          Loading extensions…
                        </div>
                      ) : (
                        vsxResults.map((ext) => {
                          const isSel = selected?.kind === 'theme' && selected.ext.id === ext.id;
                          const isInst =
                            installedThemesByExt.has(ext.id) ||
                            installedVsxExts.some((e) => e.id === ext.id);
                          const isBusy = installingId === ext.id;
                          return (
                            <div
                              key={ext.id}
                              onClick={() => setSelected({ kind: 'theme', ext })}
                              className="group mx-1 flex cursor-pointer items-center gap-2 rounded-[3px] px-2 py-1.5 transition-colors hover:bg-white/[0.04]"
                              style={{
                                backgroundColor: isSel ? hexWithAlpha(palette.text, 0.07) : 'transparent',
                              }}
                            >
                              <ExtensionIcon
                                url={ext.iconUrl}
                                label={ext.displayName.slice(0, 2).toUpperCase()}
                                color={palette.muted}
                                bg={hexWithAlpha(palette.surface, 0.65)}
                                size="sm"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-[11.5px] font-medium leading-[15px]" style={{ color: isSel ? palette.text : hexWithAlpha(palette.text, 0.88) }}>
                                  {ext.displayName}
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[10px] leading-[13px]" style={{ color: hexWithAlpha(palette.muted, 0.78) }}>
                                  <span className="truncate tabular-nums">
                                    {ext.namespace}
                                    {ext.downloadCount > 0 ? ` · ${formatDownloads(ext.downloadCount)}` : ''}
                                  </span>
                                  {isInst ? (
                                    <Check className="h-3 w-3 shrink-0 opacity-75" style={{ color: '#68B09A' }} />
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelected({ kind: 'theme', ext });
                                        void handleInstallVsx(ext);
                                      }}
                                      className="shrink-0 cursor-pointer rounded-[3px] px-1.5 py-[1px] text-[9.5px] font-medium opacity-0 transition-opacity hover:bg-white/10 group-hover:opacity-100 disabled:opacity-40"
                                      style={{
                                        border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
                                        color: palette.text,
                                      }}
                                    >
                                      {isBusy ? '…' : 'Install'}
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}

                      <div ref={sentinelRef} className="flex items-center justify-center py-3 text-[11px]">
                        {vsxLoadingMore ? (
                          <span className="flex items-center gap-1.5" style={{ color: palette.muted }}>
                            <Loader2 className="h-3 w-3 animate-spin" style={{ color: palette.accent }} />
                            Loading more…
                          </span>
                        ) : vsxHasMore ? (
                          <button
                            type="button"
                            onClick={() => void loadNextVsxPage()}
                            className="cursor-pointer rounded px-2 py-0.5 hover:bg-white/5"
                            style={{ color: palette.accent }}
                          >
                            Load more ({vsxResults.length} / {vsxTotal.toLocaleString()})
                          </button>
                        ) : null}
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}
          </div>
            </>
          )}
        </>
      }
    >
      {selectedLsp ? (() => {
        const st = lspStatusMap.get(selectedLsp.id);
        const isBusy = lspBusyId === selectedLsp.id;
        return (
          <div className="mx-auto max-w-2xl space-y-5">
            <div
              className="flex flex-wrap items-start gap-4 pb-5"
              style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.24)}` }}
            >
              <ExtensionIcon label={selectedLsp.monogram} color={selectedLsp.color} size="lg" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[15.5px] font-semibold tracking-tight" style={{ color: palette.text }}>
                    {selectedLsp.name}
                  </h2>
                  <span className="font-mono text-[11px] opacity-70" style={{ color: palette.muted }}>
                    {selectedLsp.masonName}
                  </span>
                  {st?.installed && (
                    <span
                      className="text-[11px] font-medium"
                      style={{ color: st.running ? '#68B09A' : palette.accent }}
                    >
                      · {st.running ? 'Running' : 'Installed'}
                    </span>
                  )}
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]" style={{ color: palette.muted }}>
                  <span>Languages: {selectedLsp.languages.join(', ')}</span>
                  <span>·</span>
                  <span>Installer: {selectedLsp.installer}</span>
                  <span>·</span>
                  <a
                    href={selectedLsp.homepage}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 hover:underline"
                    style={{ color: palette.accent }}
                  >
                    Docs <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                <p className="mt-2.5 text-xs leading-relaxed" style={{ color: hexWithAlpha(palette.text, 0.85) }}>
                  {selectedLsp.description}
                </p>

                <div className="mt-3.5 flex flex-wrap items-center gap-2">
                  {!st?.installed ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleInstallLsp(selectedLsp.id)}
                      className="flex h-[26px] cursor-pointer items-center gap-1.5 rounded-[4px] px-3 text-[11.5px] font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                      style={{ backgroundColor: palette.accent, color: palette.bg }}
                    >
                      {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
                      {isBusy ? 'Installing…' : `Install ${selectedLsp.name}`}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleRestartLsp(selectedLsp.id)}
                        className="flex h-[26px] cursor-pointer items-center gap-1.5 rounded-[4px] px-2.5 text-[11.5px] font-medium hover:bg-white/5"
                        style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.38)}`, color: palette.text }}
                      >
                        <RefreshCw className="h-3 w-3" />
                        Restart LSP
                      </button>
                      {st.source === 'mason' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleUninstallLsp(selectedLsp.id)}
                          className="flex h-[26px] cursor-pointer items-center gap-1.5 rounded-[4px] px-2.5 text-[11.5px] font-medium hover:bg-white/5 disabled:opacity-50"
                          style={{ color: '#D47B84', border: `1px solid ${hexWithAlpha('#D47B84', 0.3)}` }}
                        >
                          <Trash2 className="h-3 w-3" />
                          Uninstall
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="text-[11px] font-medium" style={{ color: palette.muted }}>
                Neovim Command &amp; Binary Path
              </div>
              <pre
                className="overflow-x-auto rounded-[5px] p-3.5 font-mono text-[11.5px] leading-relaxed"
                style={{
                  backgroundColor: palette.sidebarBg,
                  color: palette.text,
                  border: `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
                }}
              >
                {`:LspInstall ${selectedLsp.id}\n:LspInfo\n\nBinary: ${st?.binaryPath ?? '(not installed yet)'}\nDir:    ${st?.installDir ?? `~/.mindforge/lsp/${selectedLsp.id}`}`}
              </pre>
            </div>
          </div>
        );
      })() : selectedThemeExt ? (
          <div className="mx-auto max-w-2xl space-y-5">
            <div
              className="flex flex-wrap items-start gap-4 pb-5"
              style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.24)}` }}
            >
              <ExtensionIcon
                url={selectedThemeExt.iconUrl}
                label={selectedThemeExt.displayName.slice(0, 2).toUpperCase()}
                color={palette.accent}
                bg={hexWithAlpha(palette.surface, 0.7)}
                size="lg"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[15.5px] font-semibold tracking-tight" style={{ color: palette.text }}>
                    {selectedThemeExt.displayName}
                  </h2>
                  <span className="font-mono text-[11px] opacity-70" style={{ color: palette.muted }}>
                    {selectedThemeExt.version === 'installed' ? 'cached' : `v${selectedThemeExt.version}`}
                  </span>
                  {selectedThemeActive && (
                    <span className="text-[11px] font-medium" style={{ color: '#68B09A' }}>
                      · Active
                    </span>
                  )}
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]" style={{ color: palette.muted }}>
                  <span className="inline-flex items-center gap-1">
                    {selectedThemeExt.namespace}
                    {extDetails?.verified && (
                      <BadgeCheck className="h-3.5 w-3.5" style={{ color: palette.accent }} />
                    )}
                  </span>
                  {selectedThemeExt.downloadCount > 0 && (
                    <>
                      <span>·</span>
                      <span>{formatDownloads(selectedThemeExt.downloadCount)} downloads</span>
                    </>
                  )}
                  {extDetails?.license && (
                    <>
                      <span>·</span>
                      <span>{extDetails.license}</span>
                    </>
                  )}
                  {extDetails?.timestamp && (
                    <>
                      <span>·</span>
                      <span>Updated {new Date(extDetails.timestamp).toLocaleDateString()}</span>
                    </>
                  )}
                  {selectedThemeExt.averageRating !== null && selectedThemeExt.averageRating > 0 && (
                    <>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1 text-amber-400">
                        <Star className="h-3 w-3 fill-amber-400" />
                        {selectedThemeExt.averageRating.toFixed(1)}
                      </span>
                    </>
                  )}
                  {(extDetails?.repository || selectedThemeExt.homepage) && (
                    <>
                      <span>·</span>
                      <a
                        href={extDetails?.repository || selectedThemeExt.homepage || '#'}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 hover:underline"
                        style={{ color: palette.accent }}
                      >
                        {extDetails?.repository ? 'Repository' : 'Open VSX'} <ExternalLink className="h-3 w-3" />
                      </a>
                    </>
                  )}
                </div>

                <p className="mt-2.5 text-xs leading-relaxed" style={{ color: hexWithAlpha(palette.text, 0.85) }}>
                  {extDetails?.description || selectedThemeExt.description}
                </p>

                {extDetails && extDetails.tags.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px]" style={{ color: hexWithAlpha(palette.muted, 0.75) }}>
                    {extDetails.tags.slice(0, 8).map((tag, idx) => (
                      <React.Fragment key={tag}>
                        {idx > 0 && <span aria-hidden="true" className="opacity-45">·</span>}
                        <span>{tag}</span>
                      </React.Fragment>
                    ))}
                  </div>
                )}

                <div className="mt-3.5 flex flex-wrap items-center gap-2">
                  {selectedThemeVariants.length > 0 || installedVsxExts.some((e) => e.id === selectedThemeExt.id) ? (
                    <>
                      {!selectedThemeActive && selectedThemeVariants[0] && (
                        <button
                          type="button"
                          onClick={() => {
                            onApplyCustomTheme?.(selectedThemeVariants[0].id);
                            onStatusToast?.(`Applied theme: ${selectedThemeVariants[0].label}`);
                          }}
                          className="flex h-[26px] cursor-pointer items-center gap-1.5 rounded-[4px] px-3 text-[11.5px] font-medium transition-opacity hover:opacity-90"
                          style={{ backgroundColor: palette.accent, color: palette.bg }}
                        >
                          <Check className="h-3 w-3" />
                          Apply Theme
                        </button>
                      )}
                      {activeCustomThemeId && (
                        <button
                          type="button"
                          onClick={() => {
                            onApplyCustomTheme?.(null);
                            onStatusToast?.('Restored built-in theme');
                          }}
                          className="h-[26px] cursor-pointer rounded-[4px] px-2.5 text-[11.5px] font-medium hover:bg-white/5"
                          style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.38)}`, color: palette.text }}
                        >
                          Use Built-in Theme
                        </button>
                      )}
                      {selectedThemeVariants.length === 0 &&
                        /icon/i.test(`${selectedThemeExt.name} ${selectedThemeExt.displayName}`) && (() => {
                          const targetIconTheme = detectIconThemeFromExtension(
                            `${selectedThemeExt.id} ${selectedThemeExt.displayName}`
                          );
                          const isCurrentIcon = getActiveIconTheme() === targetIconTheme;
                          return (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveIconTheme(targetIconTheme);
                                onStatusToast?.(`✓ File Icon Theme: ${selectedThemeExt.displayName}`);
                              }}
                              className="flex h-[26px] cursor-pointer items-center gap-1.5 rounded-[4px] px-3 text-[11.5px] font-medium transition-opacity hover:opacity-90"
                              style={{
                                backgroundColor: isCurrentIcon
                                  ? hexWithAlpha('#68B09A', 0.14)
                                  : palette.accent,
                                color: isCurrentIcon ? '#68B09A' : palette.bg,
                              }}
                            >
                              <Check className="h-3 w-3" />
                              {isCurrentIcon ? 'Active File Icon Theme' : 'Set File Icon Theme'}
                            </button>
                          );
                        })()}
                      <button
                        type="button"
                        onClick={() => handleUninstallVsx(selectedThemeExt.id, selectedThemeExt.displayName)}
                        className="flex h-[26px] cursor-pointer items-center gap-1.5 rounded-[4px] px-2.5 text-[11.5px] font-medium hover:bg-white/5"
                        style={{ color: '#D47B84', border: `1px solid ${hexWithAlpha('#D47B84', 0.3)}` }}
                      >
                        <Trash2 className="h-3 w-3" />
                        Uninstall
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={installingId === selectedThemeExt.id}
                      onClick={() => void handleInstallVsx(selectedThemeExt)}
                      className="flex h-[26px] cursor-pointer items-center gap-1.5 rounded-[4px] px-3 text-[11.5px] font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                      style={{ backgroundColor: palette.accent, color: palette.bg }}
                    >
                      {installingId === selectedThemeExt.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Download className="h-3 w-3" />
                      )}
                      {installingId === selectedThemeExt.id ? 'Installing…' : 'Install & Apply'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {selectedThemeVariants.length > 0 && previewVariant && (
              <div className="space-y-3.5">
                <div className="flex flex-wrap gap-1.5">
                  {selectedThemeVariants.map((t) => {
                    const active = t.id === activeCustomThemeId;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          onApplyCustomTheme?.(t.id);
                          onStatusToast?.(`Applied theme: ${t.label}`);
                        }}
                        className="flex cursor-pointer items-center gap-2 rounded-[4px] px-2.5 py-1 text-[11.5px] transition-colors"
                        style={{
                          backgroundColor: active
                            ? hexWithAlpha(palette.accent, 0.12)
                            : hexWithAlpha(palette.surface, 0.45),
                          border: `1px solid ${active ? hexWithAlpha(palette.accent, 0.55) : hexWithAlpha(palette.border, 0.3)}`,
                          color: active ? palette.text : hexWithAlpha(palette.text, 0.85),
                        }}
                      >
                        <span className="flex items-center gap-0.5">
                          {[t.palette.bg, t.palette.sidebarBg, t.palette.accent, t.palette.text].map((hex, i) => (
                            <span key={i} className="h-2 w-2 rounded-full" style={{ backgroundColor: hex }} />
                          ))}
                        </span>
                        <span>{t.label}</span>
                        {active && <Check className="h-3 w-3" style={{ color: palette.accent }} />}
                      </button>
                    );
                  })}
                </div>

                <div
                  className="overflow-hidden rounded-[6px]"
                  style={{
                    backgroundColor: previewVariant.palette.bg,
                    border: `1px solid ${hexWithAlpha(previewVariant.palette.border, 0.6)}`,
                  }}
                >
                  <div
                    className="flex items-center justify-between px-3 py-1.5 font-mono text-[10.5px]"
                    style={{
                      backgroundColor: previewVariant.palette.sidebarBg,
                      borderBottom: `1px solid ${hexWithAlpha(previewVariant.palette.border, 0.6)}`,
                      color: previewVariant.palette.muted,
                    }}
                  >
                    <span>analytics.py — {previewVariant.label}</span>
                    <span>{previewVariant.palette.isLight ? 'Light' : 'Dark'}</span>
                  </div>
                  <pre className="m-0 overflow-x-auto p-3.5 font-mono text-[11.5px] leading-relaxed">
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

            {/* Rich Open VSX README / Overview */}
            <div
              className="space-y-2.5 pt-4"
              style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.22)}` }}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium" style={{ color: palette.muted }}>
                  Overview
                </span>
                {extDetailsLoading && (
                  <span className="flex items-center gap-1.5 text-[11px]" style={{ color: palette.muted }}>
                    <Loader2 className="h-3 w-3 animate-spin" style={{ color: palette.accent }} />
                    Loading README…
                  </span>
                )}
              </div>
              {extDetails?.readme ? (
                <div className="text-xs leading-relaxed">
                  <MarkdownRenderer content={extDetails.readme} files={[]} palette={palette} />
                </div>
              ) : !extDetailsLoading ? (
                <p className="text-xs leading-relaxed" style={{ color: hexWithAlpha(palette.muted, 0.85) }}>
                  {extDetails?.description || selectedThemeExt.description}
                </p>
              ) : null}
            </div>
          </div>
        ) : selectedPlugin ? (
          (() => {
            const mono = getPluginMonogram(selectedPlugin);
            const isInst = installedSet.has(selectedPlugin.id);
            const isDis = disabledSet.has(selectedPlugin.id);
            return (
              <div className="mx-auto max-w-2xl space-y-5">
                <div
                  className="flex flex-wrap items-start gap-4 pb-5"
                  style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.24)}` }}
                >
                  <ExtensionIcon label={mono.text} color={mono.color} size="lg" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[15.5px] font-semibold tracking-tight" style={{ color: palette.text }}>
                        {selectedPlugin.name}
                      </h2>
                      <span className="font-mono text-[11px] opacity-70" style={{ color: palette.muted }}>
                        v{selectedPlugin.version}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[11px]" style={{ color: palette.muted }}>
                      <BadgeCheck className="h-3.5 w-3.5 opacity-80" style={{ color: palette.accent }} />
                      <span>{selectedPlugin.publisher}</span>
                      <span>·</span>
                      <span>{selectedPlugin.category}</span>
                    </div>
                    <p className="mt-2.5 text-xs leading-relaxed" style={{ color: hexWithAlpha(palette.text, 0.82) }}>
                      {selectedPlugin.description}
                    </p>
                    <div className="mt-3.5 flex flex-wrap items-center gap-2">
                      {!isInst ? (
                        <button
                          type="button"
                          onClick={() => onInstallPlugin(selectedPlugin)}
                          className="flex h-[26px] cursor-pointer items-center gap-1.5 rounded-[4px] px-3 text-[11.5px] font-medium transition-opacity hover:opacity-90"
                          style={{ backgroundColor: palette.accent, color: palette.bg }}
                        >
                          <Download className="h-3 w-3" />
                          Install
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onTogglePluginEnabled(selectedPlugin)}
                            className="flex h-[26px] cursor-pointer items-center gap-1.5 rounded-[4px] px-2.5 text-[11.5px] font-medium hover:bg-white/5"
                            style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.38)}`, color: palette.text }}
                          >
                            <Power className="h-3 w-3" />
                            {isDis ? 'Enable' : 'Disable'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onUninstallPlugin(selectedPlugin)}
                            className="flex h-[26px] cursor-pointer items-center gap-1.5 rounded-[4px] px-2.5 text-[11.5px] font-medium hover:bg-white/5"
                            style={{ color: '#D47B84', border: `1px solid ${hexWithAlpha('#D47B84', 0.3)}` }}
                          >
                            <Trash2 className="h-3 w-3" />
                            Uninstall
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {selectedPlugin.effectSummary && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium" style={{ color: palette.muted }}>
                      What it enables
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: hexWithAlpha(palette.text, 0.85) }}>
                      {selectedPlugin.effectSummary}
                    </p>
                  </div>
                )}

                {selectedPlugin.luaSnippet && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium" style={{ color: palette.muted }}>
                        init.lua Snippet
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(selectedPlugin.luaSnippet);
                          setCopiedLua(true);
                          window.setTimeout(() => setCopiedLua(false), 1400);
                        }}
                        className="flex cursor-pointer items-center gap-1 rounded-[3px] px-2 py-0.5 text-[11px] hover:bg-white/5"
                        style={{ color: palette.muted }}
                      >
                        {copiedLua ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        {copiedLua ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <pre
                      className="overflow-x-auto rounded-[5px] p-3.5 font-mono text-[11.5px] leading-relaxed"
                      style={{
                        backgroundColor: palette.sidebarBg,
                        border: `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
                        color: palette.highlight,
                      }}
                    >
                      {selectedPlugin.luaSnippet}
                    </pre>
                  </div>
                )}
              </div>
            );
          })()
        ) : null}
    </WorkbenchSplitView>
  );
};
