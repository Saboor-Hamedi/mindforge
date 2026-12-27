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

function getPluginMonogram(plugin: PluginManifest): { text: string; bg: string; fg: string } {
  if (plugin.id === 'mindforge.gitignore') return { text: 'GI', bg: '#EA580C', fg: '#FFF7ED' };
  if (plugin.publisher === 'GitHub') return { text: 'GH', bg: '#18181B', fg: '#FAFAFA' };
  if (plugin.id === 'yzhang.markdown-all-in-one') return { text: 'MD', bg: '#2563EB', fg: '#EFF6FF' };
  if (plugin.category === 'SQL') return { text: 'SQL', bg: '#0D9488', fg: '#F0FDFA' };
  if (plugin.id.startsWith('ms-python.')) return { text: 'Py', bg: '#1D4ED8', fg: '#EFF6FF' };
  if (plugin.id.includes('ruff')) return { text: 'Rf', bg: '#7C3AED', fg: '#F5F3FF' };
  if (plugin.id.startsWith('vscode.')) return { text: 'MS', bg: '#0284C7', fg: '#F0F9FF' };
  if (plugin.publisher === 'Neovim') return { text: 'Nv', bg: '#059669', fg: '#ECFDF5' };
  if (plugin.publisher === 'folke') return { text: 'Fk', bg: '#4F46E5', fg: '#EEF2FF' };
  return { text: plugin.name.slice(0, 2).toUpperCase(), bg: '#334155', fg: '#F8FAFC' };
}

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
    if (onlyInstalled || onlyBuiltin) return;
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
          'downloadCount',
          onlyThemes ? 'Themes' : undefined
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
  }, [cleanQuery, onlyInstalled, onlyBuiltin, onlyThemes, refreshTick]);

  const loadNextVsxPage = useCallback(async () => {
    if (onlyInstalled || onlyBuiltin || vsxLoading || vsxLoadingMore || !vsxHasMore) return;
    const snap = activeQueryRef.current;
    setVsxLoadingMore(true);
    try {
      const page = await searchOpenVsxThemes(
        snap,
        PAGE_SIZE,
        vsxOffset,
        undefined,
        'downloadCount',
        onlyThemes ? 'Themes' : undefined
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
  }, [onlyInstalled, onlyBuiltin, onlyThemes, vsxLoading, vsxLoadingMore, vsxHasMore, vsxOffset]);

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
      contentClassName="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto px-8 py-7 sm:px-11"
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
          {/* Browse | Installed Tab Strip — High-Contrast MF IDE Segmented Switch */}
          <div
            className="flex shrink-0 items-center gap-1 px-2 py-1.5"
            style={{
              borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.42)}`,
              backgroundColor: hexWithAlpha(palette.bg, 0.35),
            }}
          >
            <button
              type="button"
              onClick={() => setActiveRailTab('browse')}
              className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[5px] py-1.5 text-[11.5px] font-semibold transition-all"
              style={{
                color: activeRailTab === 'browse' ? palette.text : palette.muted,
                backgroundColor:
                  activeRailTab === 'browse' ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                boxShadow:
                  activeRailTab === 'browse'
                    ? `inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.48)}`
                    : 'none',
              }}
            >
              <span>Browse</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveRailTab('installed')}
              className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[5px] py-1.5 text-[11.5px] font-semibold transition-all"
              style={{
                color: activeRailTab === 'installed' ? palette.text : palette.muted,
                backgroundColor:
                  activeRailTab === 'installed' ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                boxShadow:
                  activeRailTab === 'installed'
                    ? `inset 0 0 0 1px ${hexWithAlpha(palette.accent, 0.48)}`
                    : 'none',
              }}
            >
              <span>Installed</span>
              <span
                className="rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums"
                style={{
                  backgroundColor:
                    activeRailTab === 'installed'
                      ? hexWithAlpha(palette.accent, 0.32)
                      : hexWithAlpha(palette.surface, 0.9),
                  color: activeRailTab === 'installed' ? palette.text : palette.muted,
                }}
              >
                {installedCount}
              </span>
            </button>
          </div>

          {activeRailTab === 'installed' ? (
            /* DEDICATED INSTALLED TAB — 1-click full uninstall for LSPs, Themes & Plugins */
            <div className="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto py-1">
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
                        className="flex items-center justify-between px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider"
                        style={{ color: palette.muted }}
                      >
                        <span>LSP Servers</span>
                        <span className="font-mono tabular-nums opacity-75">{installedLspServers.length}</span>
                      </div>
                      {installedLspServers.map((srv) => {
                        const st = lspStatusMap.get(srv.id);
                        const isSel = selected?.kind === 'lsp' && selected.id === srv.id;
                        const isBusy = lspBusyId === srv.id;
                        return (
                          <div
                            key={`inst_tab_lsp_${srv.id}`}
                            onClick={() => setSelected({ kind: 'lsp', id: srv.id })}
                            className="group flex cursor-pointer items-center gap-2.5 px-3 py-2 transition-colors hover:bg-white/5"
                            style={{
                              backgroundColor: isSel ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                            }}
                          >
                            <div
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[5px] font-mono text-[10px] font-bold"
                              style={{ backgroundColor: hexWithAlpha(srv.color, 0.18), color: srv.color }}
                            >
                              {srv.monogram}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-[12px] font-medium" style={{ color: palette.text }}>
                                  {srv.name}
                                </span>
                                <span
                                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                                  style={{ backgroundColor: st?.running ? '#34D399' : '#38BDF8' }}
                                />
                              </div>
                              <div className="truncate text-[10px]" style={{ color: palette.muted }}>
                                {st?.source === 'mason' ? '~/.mindforge/lsp' : 'System PATH'}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleUninstallLsp(srv.id);
                              }}
                              data-tooltip={`Uninstall ${srv.name} from machine`}
                              className="flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 text-[10px] font-medium text-rose-400 transition-colors hover:bg-rose-500/15 disabled:opacity-45"
                            >
                              {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                              <span className="hidden group-hover:inline">Uninstall</span>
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
                            ? `1px solid ${hexWithAlpha(palette.border, 0.22)}`
                            : undefined,
                      }}
                    >
                      <div
                        className="flex items-center justify-between px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider"
                        style={{ color: palette.muted }}
                      >
                        <span>Themes</span>
                        <span className="font-mono tabular-nums opacity-75">{installedThemeExts.length}</span>
                      </div>
                      {installedThemeExts.map((ext) => {
                        const isSel = selected?.kind === 'theme' && selected.ext.id === ext.id;
                        const list = installedThemesByExt.get(ext.id) ?? [];
                        const isAct = list.some((t) => t.id === activeCustomThemeId);
                        return (
                          <div
                            key={`inst_tab_theme_${ext.id}`}
                            onClick={() => setSelected({ kind: 'theme', ext })}
                            className="group flex cursor-pointer items-center gap-2.5 px-3 py-2 transition-colors hover:bg-white/5"
                            style={{
                              backgroundColor: isSel ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                            }}
                          >
                            <div
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded font-mono text-[10px] font-bold"
                              style={{
                                backgroundColor: list[0]?.palette.bg ?? palette.surface,
                                color: list[0]?.palette.accent ?? palette.accent,
                                border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                              }}
                            >
                              {ext.displayName.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-[12px] font-medium" style={{ color: palette.text }}>
                                  {ext.displayName}
                                </span>
                                {isAct && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />}
                              </div>
                              <div className="truncate text-[10px]" style={{ color: palette.muted }}>
                                {ext.namespace} · {list.length} {list.length === 1 ? 'variant' : 'variants'}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleUninstallVsx(ext.id, ext.displayName);
                              }}
                              data-tooltip={`Uninstall ${ext.displayName}`}
                              className="flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 text-[10px] font-medium text-rose-400 transition-colors hover:bg-rose-500/15"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span className="hidden group-hover:inline">Uninstall</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Installed Plugins */}
                  {installedBuiltin.length > 0 && (
                    <div
                      className="pb-1"
                      style={{
                        borderTop:
                          installedLspServers.length > 0 || installedThemeExts.length > 0
                            ? `1px solid ${hexWithAlpha(palette.border, 0.22)}`
                            : undefined,
                      }}
                    >
                      <div
                        className="flex items-center justify-between px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider"
                        style={{ color: palette.muted }}
                      >
                        <span>Extensions</span>
                        <span className="font-mono tabular-nums opacity-75">{installedBuiltin.length}</span>
                      </div>
                      {installedBuiltin.map((plugin) => {
                        const isSel = selected?.kind === 'plugin' && selected.id === plugin.id;
                        const mono = getPluginMonogram(plugin);
                        const disabled = disabledSet.has(plugin.id);
                        return (
                          <div
                            key={`inst_tab_plugin_${plugin.id}`}
                            onClick={() => setSelected({ kind: 'plugin', id: plugin.id })}
                            className="group flex cursor-pointer items-center gap-2.5 px-3 py-2 transition-colors hover:bg-white/5"
                            style={{
                              backgroundColor: isSel ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                              opacity: disabled ? 0.6 : 1,
                            }}
                          >
                            <div
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded font-mono text-[10px] font-bold"
                              style={{ backgroundColor: mono.bg, color: mono.fg }}
                            >
                              {mono.text}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[12px] font-medium" style={{ color: palette.text }}>
                                {plugin.name}
                              </div>
                              <div className="truncate text-[10px]" style={{ color: palette.muted }}>
                                {plugin.publisher}{disabled ? ' · Disabled' : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onUninstallPlugin(plugin);
                              }}
                              data-tooltip={`Uninstall ${plugin.name}`}
                              className="flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 text-[10px] font-medium text-rose-400 transition-colors hover:bg-rose-500/15"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span className="hidden group-hover:inline">Uninstall</span>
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
          {filteredLspServers.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setLspOpen((v) => !v)}
                className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-[11px] font-bold uppercase tracking-wider hover:bg-white/6"
                style={{ color: palette.text, opacity: 0.85 }}
              >
                <span className="flex items-center gap-1.5">
                  {lspOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                  LSP Servers (Mason)
                </span>
                <span className="rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums" style={{ backgroundColor: hexWithAlpha(palette.surface, 0.75), color: palette.muted }}>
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
                        className="flex cursor-pointer items-center gap-2.5 px-3 py-2.5 transition-all hover:bg-white/[0.06]"
                        style={{
                          backgroundColor: isSel ? hexWithAlpha(palette.accent, 0.17) : 'transparent',
                          borderLeft: isSel ? `3px solid ${palette.accent}` : '3px solid transparent',
                        }}
                      >
                        <div
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[5px] font-mono text-[10px] font-bold"
                          style={{
                            backgroundColor: hexWithAlpha(srv.color, 0.18),
                            color: srv.color,
                          }}
                        >
                          {srv.monogram}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate text-[12px] font-medium" style={{ color: palette.text }}>
                              {srv.name}
                            </span>
                            {st?.installed ? (
                              <span
                                className="h-1.5 w-1.5 shrink-0 rounded-full"
                                style={{ backgroundColor: st.running ? '#34D399' : '#38BDF8' }}
                                title={st.running ? 'Running (JSON-RPC)' : 'Installed'}
                              />
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelected({ kind: 'lsp', id: srv.id });
                                  void handleInstallLsp(srv.id);
                                }}
                                className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-semibold disabled:opacity-50"
                                style={{ backgroundColor: palette.accent, color: palette.bg }}
                              >
                                {isBusy ? '…' : 'Install'}
                              </button>
                            )}
                          </div>
                          <div className="truncate text-[10.5px]" style={{ color: palette.muted }}>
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
            className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-[11px] font-bold uppercase tracking-wider hover:bg-white/6"
            style={{
              color: palette.text,
              opacity: 0.85,
              borderTop: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
            }}
          >
            <span className="flex items-center gap-1.5">
              {installedOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              Installed
            </span>
            <span className="rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums" style={{ backgroundColor: hexWithAlpha(palette.surface, 0.75), color: palette.muted }}>{installedCount}</span>
          </button>

          {installedOpen && (
            <div className="pb-1">
              {installedThemeExts.map((ext) => {
                const isSel = selected?.kind === 'theme' && selected.ext.id === ext.id;
                const list = installedThemesByExt.get(ext.id) ?? [];
                const isAct = list.some((t) => t.id === activeCustomThemeId);
                return (
                  <div
                    key={`inst_theme_${ext.id}`}
                    onClick={() => setSelected({ kind: 'theme', ext })}
                    className="flex cursor-pointer items-center gap-2.5 px-3 py-2 transition-colors hover:bg-white/5"
                    style={{
                      backgroundColor: isSel ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                    }}
                  >
                    <div
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded font-mono text-[10px] font-bold"
                      style={{
                        backgroundColor: list[0]?.palette.bg ?? palette.surface,
                        color: list[0]?.palette.accent ?? palette.accent,
                        border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
                      }}
                    >
                      {ext.displayName.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-[12px] font-medium" style={{ color: palette.text }}>
                          {ext.displayName}
                        </span>
                        {isAct && (
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" title="Active theme" />
                        )}
                      </div>
                      <div className="truncate text-[10.5px]" style={{ color: palette.muted }}>
                        {ext.namespace} · Theme
                      </div>
                    </div>
                  </div>
                );
              })}

              {installedBuiltin.map((plugin) => {
                const isSel = selected?.kind === 'plugin' && selected.id === plugin.id;
                const mono = getPluginMonogram(plugin);
                const disabled = disabledSet.has(plugin.id);
                return (
                  <div
                    key={plugin.id}
                    onClick={() => setSelected({ kind: 'plugin', id: plugin.id })}
                    className="flex cursor-pointer items-center gap-2.5 px-3 py-2 transition-colors hover:bg-white/5"
                    style={{
                      backgroundColor: isSel ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                      opacity: disabled ? 0.55 : 1,
                    }}
                  >
                    <div
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded font-mono text-[10px] font-bold"
                      style={{ backgroundColor: mono.bg, color: mono.fg }}
                    >
                      {mono.text}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12px] font-medium" style={{ color: palette.text }}>
                        {plugin.name}
                      </div>
                      <div className="truncate text-[10.5px]" style={{ color: palette.muted }}>
                        {plugin.publisher}
                      </div>
                    </div>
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
                className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-[11px] font-bold uppercase tracking-wider hover:bg-white/6"
                style={{
                  color: palette.text,
                  opacity: 0.85,
                  borderTop: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
                }}
              >
                <span className="flex items-center gap-1.5">
                  {marketplaceOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                  Marketplace
                </span>
                {vsxTotal > 0 && !onlyBuiltin && (
                  <span className="rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums" style={{ backgroundColor: hexWithAlpha(palette.surface, 0.75), color: palette.muted }}>
                    {vsxTotal.toLocaleString()}
                  </span>
                )}
              </button>

              {marketplaceOpen && (
                <div>
                  {/* Uninstalled Built-in Extensions */}
                  {availableBuiltin.map((plugin) => {
                    const isSel = selected?.kind === 'plugin' && selected.id === plugin.id;
                    const mono = getPluginMonogram(plugin);
                    return (
                      <div
                        key={plugin.id}
                        onClick={() => setSelected({ kind: 'plugin', id: plugin.id })}
                        className="flex cursor-pointer items-center gap-2.5 px-3 py-2 transition-colors hover:bg-white/5"
                        style={{
                          backgroundColor: isSel ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                        }}
                      >
                        <div
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded font-mono text-[10px] font-bold"
                          style={{ backgroundColor: mono.bg, color: mono.fg }}
                        >
                          {mono.text}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[12px] font-medium" style={{ color: palette.text }}>
                            {plugin.name}
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[10.5px]" style={{ color: palette.muted }}>
                            <span className="truncate">
                              {plugin.publisher} · ↓ {plugin.downloads}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onInstallPlugin(plugin);
                              }}
                              className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-semibold"
                              style={{ backgroundColor: palette.accent, color: palette.bg }}
                            >
                              Install
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Live Open VSX Themes (50 per page, infinite scroll) */}
                  {!onlyBuiltin && (
                    <>
                      {vsxError && (
                        <div className="m-2.5 rounded-md bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-300">
                          {vsxError}
                        </div>
                      )}
                      {vsxLoading && vsxResults.length === 0 ? (
                        <div className="flex items-center justify-center gap-2 py-6 text-[11px]" style={{ color: palette.muted }}>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: palette.accent }} />
                          Loading themes…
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
                              className="flex cursor-pointer items-center gap-2.5 px-3 py-2 transition-colors hover:bg-white/5"
                              style={{
                                backgroundColor: isSel ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                              }}
                            >
                              {ext.iconUrl ? (
                                <img
                                  src={ext.iconUrl}
                                  alt=""
                                  loading="lazy"
                                  className="h-7 w-7 shrink-0 rounded object-cover"
                                  style={{ backgroundColor: hexWithAlpha(palette.bg, 0.5) }}
                                />
                              ) : (
                                <div
                                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded font-mono text-[10px] font-bold"
                                  style={{ backgroundColor: hexWithAlpha(palette.accent, 0.14), color: palette.accent }}
                                >
                                  {ext.displayName.slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-[12px] font-medium" style={{ color: palette.text }}>
                                  {ext.displayName}
                                </div>
                                <div className="flex items-center justify-between gap-2 text-[10.5px]" style={{ color: palette.muted }}>
                                  <span className="truncate">
                                    {ext.namespace}
                                    {ext.downloadCount > 0 ? ` · ↓ ${formatDownloads(ext.downloadCount)}` : ''}
                                  </span>
                                  {isInst ? (
                                    <Check className="h-3 w-3 shrink-0" style={{ color: '#34D399' }} />
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelected({ kind: 'theme', ext });
                                        void handleInstallVsx(ext);
                                      }}
                                      className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-semibold disabled:opacity-50"
                                      style={{ backgroundColor: palette.accent, color: palette.bg }}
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
          <div className="mx-auto max-w-2xl space-y-6">
            <div
              className="flex flex-wrap items-start gap-5 pb-6"
              style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
            >
              <div
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl font-mono text-lg font-bold"
                style={{
                  backgroundColor: hexWithAlpha(selectedLsp.color, 0.18),
                  color: selectedLsp.color,
                }}
              >
                {selectedLsp.monogram}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-lg font-semibold tracking-tight" style={{ color: palette.text }}>
                    {selectedLsp.name}
                  </h2>
                  <span className="font-mono text-[11px]" style={{ color: palette.muted }}>
                    {selectedLsp.masonName}
                  </span>
                  {st?.installed && (
                    <span
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-semibold"
                      style={{
                        backgroundColor: hexWithAlpha(st.running ? '#34D399' : '#38BDF8', 0.16),
                        color: st.running ? '#34D399' : '#38BDF8',
                      }}
                    >
                      <Check className="h-3 w-3" />
                      {st.running ? 'Running' : 'Installed'}
                    </span>
                  )}
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs" style={{ color: palette.muted }}>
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

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {!st?.installed ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleInstallLsp(selectedLsp.id)}
                      className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-4 text-xs font-semibold disabled:opacity-50"
                      style={{ backgroundColor: palette.accent, color: palette.bg }}
                    >
                      {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                      {isBusy ? 'Installing…' : `Install ${selectedLsp.name}`}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleRestartLsp(selectedLsp.id)}
                        className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-medium hover:bg-white/5"
                        style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`, color: palette.text }}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Restart LSP
                      </button>
                      {st.source === 'mason' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleUninstallLsp(selectedLsp.id)}
                          className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-medium hover:bg-rose-500/15 disabled:opacity-50"
                          style={{ color: '#FB7185', border: `1px solid ${hexWithAlpha('#FB7185', 0.35)}` }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Uninstall
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: palette.muted }}>
                Neovim Command &amp; Binary Path
              </div>
              <pre
                className="overflow-x-auto rounded-[7px] p-4 font-mono text-[12px] leading-relaxed"
                style={{
                  backgroundColor: palette.sidebarBg,
                  color: palette.text,
                  boxShadow: `inset 0 0 0 1px ${hexWithAlpha(palette.border, 0.45)}`,
                }}
              >
                {`:LspInstall ${selectedLsp.id}\n:LspInfo\n\nBinary: ${st?.binaryPath ?? '(not installed yet)'}\nDir:    ${st?.installDir ?? `~/.mindforge/lsp/${selectedLsp.id}`}`}
              </pre>
            </div>
          </div>
        );
      })() : selectedThemeExt ? (
          <div className="mx-auto max-w-2xl space-y-6">
            <div
              className="flex flex-wrap items-start gap-5 pb-6"
              style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
            >
              {selectedThemeExt.iconUrl ? (
                <img
                  src={selectedThemeExt.iconUrl}
                  alt=""
                  className="h-14 w-14 shrink-0 rounded-xl object-cover"
                  style={{ backgroundColor: hexWithAlpha(palette.surface, 0.7) }}
                />
              ) : (
                <div
                  className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl font-mono text-lg font-bold"
                  style={{ backgroundColor: hexWithAlpha(palette.accent, 0.16), color: palette.accent }}
                >
                  {selectedThemeExt.displayName.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-lg font-semibold tracking-tight" style={{ color: palette.text }}>
                    {selectedThemeExt.displayName}
                  </h2>
                  <span className="font-mono text-[11px]" style={{ color: palette.muted }}>
                    {selectedThemeExt.version === 'installed' ? 'cached' : `v${selectedThemeExt.version}`}
                  </span>
                  {selectedThemeActive && (
                    <span
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-semibold"
                      style={{ backgroundColor: hexWithAlpha('#34D399', 0.16), color: '#34D399' }}
                    >
                      <Check className="h-3 w-3" />
                      Active
                    </span>
                  )}
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs" style={{ color: palette.muted }}>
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
                  <div className="mt-2.5 flex flex-wrap gap-1">
                    {extDetails.tags.slice(0, 8).map((tag) => (
                      <span
                        key={tag}
                        className="rounded px-1.5 py-0.5 font-mono text-[10px]"
                        style={{
                          backgroundColor: hexWithAlpha(palette.surface, 0.75),
                          border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                          color: palette.muted,
                        }}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {selectedThemeVariants.length > 0 || installedVsxExts.some((e) => e.id === selectedThemeExt.id) ? (
                    <>
                      {!selectedThemeActive && selectedThemeVariants[0] && (
                        <button
                          type="button"
                          onClick={() => {
                            onApplyCustomTheme?.(selectedThemeVariants[0].id);
                            onStatusToast?.(`Applied theme: ${selectedThemeVariants[0].label}`);
                          }}
                          className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3.5 text-xs font-semibold"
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
                            onApplyCustomTheme?.(null);
                            onStatusToast?.('Restored built-in theme');
                          }}
                          className="h-8 cursor-pointer rounded-md px-3 text-xs font-medium hover:bg-white/5"
                          style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`, color: palette.text }}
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
                              className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3.5 text-xs font-semibold"
                              style={{
                                backgroundColor: isCurrentIcon
                                  ? hexWithAlpha('#10B981', 0.16)
                                  : palette.accent,
                                color: isCurrentIcon ? '#34D399' : palette.bg,
                              }}
                            >
                              <Check className="h-3.5 w-3.5" />
                              {isCurrentIcon ? 'Active File Icon Theme' : 'Set File Icon Theme'}
                            </button>
                          );
                        })()}
                      <button
                        type="button"
                        onClick={() => handleUninstallVsx(selectedThemeExt.id, selectedThemeExt.displayName)}
                        className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-medium hover:bg-rose-500/15"
                        style={{ color: '#FB7185', border: `1px solid ${hexWithAlpha('#FB7185', 0.35)}` }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Uninstall
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={installingId === selectedThemeExt.id}
                      onClick={() => void handleInstallVsx(selectedThemeExt)}
                      className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-4 text-xs font-semibold disabled:opacity-50"
                      style={{ backgroundColor: palette.accent, color: palette.bg }}
                    >
                      {installingId === selectedThemeExt.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      {installingId === selectedThemeExt.id ? 'Installing…' : 'Install & Apply'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {selectedThemeVariants.length > 0 && previewVariant && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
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
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-xs"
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
                            <span key={i} className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: hex }} />
                          ))}
                        </span>
                        <span>{t.label}</span>
                        {active && <Check className="h-3 w-3" />}
                      </button>
                    );
                  })}
                </div>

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

            {/* Rich Open VSX README / Overview */}
            <div
              className="space-y-3 pt-4"
              style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.25)}` }}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-wider uppercase" style={{ color: palette.muted }}>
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
              <div className="mx-auto max-w-2xl space-y-6">
                <div
                  className="flex flex-wrap items-start gap-5 pb-6"
                  style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
                >
                  <div
                    className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl font-mono text-base font-bold"
                    style={{ backgroundColor: mono.bg, color: mono.fg }}
                  >
                    {mono.text}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold tracking-tight" style={{ color: palette.text }}>
                        {selectedPlugin.name}
                      </h2>
                      <span className="font-mono text-[11px]" style={{ color: palette.muted }}>
                        v{selectedPlugin.version}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-xs" style={{ color: palette.muted }}>
                      <BadgeCheck className="h-3.5 w-3.5" style={{ color: palette.accent }} />
                      <span>{selectedPlugin.publisher}</span>
                      <span>·</span>
                      <span>{selectedPlugin.category}</span>
                    </div>
                    <p className="mt-2.5 text-xs leading-relaxed" style={{ color: hexWithAlpha(palette.text, 0.82) }}>
                      {selectedPlugin.description}
                    </p>
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      {!isInst ? (
                        <button
                          type="button"
                          onClick={() => onInstallPlugin(selectedPlugin)}
                          className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-4 text-xs font-semibold"
                          style={{ backgroundColor: palette.accent, color: palette.bg }}
                        >
                          <Download className="h-3.5 w-3.5" />
                          Install
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => onTogglePluginEnabled(selectedPlugin)}
                            className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-medium hover:bg-white/5"
                            style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`, color: palette.text }}
                          >
                            <Power className="h-3.5 w-3.5" />
                            {isDis ? 'Enable' : 'Disable'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onUninstallPlugin(selectedPlugin)}
                            className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-xs font-medium hover:bg-rose-500/15"
                            style={{ color: '#FB7185', border: `1px solid ${hexWithAlpha('#FB7185', 0.35)}` }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Uninstall
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {selectedPlugin.effectSummary && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: palette.muted }}>
                      What it enables
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: hexWithAlpha(palette.text, 0.85) }}>
                      {selectedPlugin.effectSummary}
                    </p>
                  </div>
                )}

                {selectedPlugin.luaSnippet && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: palette.muted }}>
                        init.lua Snippet
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(selectedPlugin.luaSnippet);
                          setCopiedLua(true);
                          window.setTimeout(() => setCopiedLua(false), 1400);
                        }}
                        className="flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] hover:bg-white/5"
                        style={{ color: palette.muted }}
                      >
                        {copiedLua ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        {copiedLua ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <pre
                      className="overflow-x-auto rounded-lg p-3.5 font-mono text-xs"
                      style={{
                        backgroundColor: palette.sidebarBg,
                        border: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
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
