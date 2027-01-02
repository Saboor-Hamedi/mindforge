/**
 * @file src/components/MarketplaceView.tsx
 * @description Clean, uncrowded VS Code-style Extensions & Open VSX Theme Marketplace.
 *
 * Modularized architecture (all files strictly <= 700 lines):
 *  - `src/components/MarketplaceView.tsx` (selection, filtering & keyboard navigation)
 *  - `src/features/marketplace/useMarketplaceData.ts` (Mason LSP & Open VSX fetch/mutations)
 *  - `src/features/marketplace/MarketplaceFilterBar.tsx` (Browse/Installed tabs, category chips, sort)
 *  - `src/features/marketplace/MarketplaceInstalledTab.tsx` / `MarketplaceBrowseTab.tsx` / `MarketplaceDetailPane.tsx`
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Search, Settings2, X } from 'lucide-react';
import { PluginManifest, ThemePalette } from '../types';
import { MARKETPLACE_PLUGINS } from '../data/plugins';
import { hexWithAlpha } from '../data/themes';
import { WorkbenchSplitView } from './WorkbenchSplitView';
import {
  InstalledOpenVsxTheme,
  OpenVsxSortBy,
  OpenVsxThemeExtension,
  clearOpenVsxSearchCache,
  notifyExtensionsChanged,
  recordThemeHistory,
} from '../features/marketplace/openVsxThemes';
import { MASON_LSP_SERVERS } from '../features/lsp/lspRegistry';
import { SelectedItem } from '../features/marketplace/marketplaceShared';
import { MarketplaceInstalledTab } from '../features/marketplace/MarketplaceInstalledTab';
import { MarketplaceBrowseTab } from '../features/marketplace/MarketplaceBrowseTab';
import { MarketplaceDetailPane } from '../features/marketplace/MarketplaceDetailPane';
import {
  MarketplaceCategoryFilter,
  MarketplaceFilterBar,
} from '../features/marketplace/MarketplaceFilterBar';
import {
  buildInstalledThemeExts,
  useMarketplaceData,
} from '../features/marketplace/useMarketplaceData';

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
  onOpenSettings?: () => void;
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
  onOpenSettings,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [activeRailTab, setActiveRailTab] = useState<'browse' | 'installed'>('browse');
  const [categoryFilter, setCategoryFilter] = useState<MarketplaceCategoryFilter>('all');
  const [sortBy, setSortBy] = useState<OpenVsxSortBy>('downloadCount');
  const [lspOpen, setLspOpen] = useState(true);
  const [installedOpen, setInstalledOpen] = useState(true);
  const [marketplaceOpen, setMarketplaceOpen] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [copiedLua, setCopiedLua] = useState(false);
  const [selected, setSelected] = useState<SelectedItem | null>({
    kind: 'plugin',
    id: MARKETPLACE_PLUGINS[0].id,
  });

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

  const selectedThemeExt = selected?.kind === 'theme' ? selected.ext : null;

  const {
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
  } = useMarketplaceData({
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
  });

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

  // Focus search input when opening Marketplace
  useEffect(() => {
    if (!isActive) return;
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
      if (!active || active === document.body || active.closest('.cm-editor')) focusSearch();
    }, 180);
    window.addEventListener('mindforge:focus-marketplace-search', onFocusEvent);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('mindforge:focus-marketplace-search', onFocusEvent);
    };
  }, [isActive]);

  // Esc, Ctrl+F, and `/` search shortcut handling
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

  const installedThemesByExt = useMemo(() => {
    const map = new Map<string, InstalledOpenVsxTheme[]>();
    for (const t of installedThemes) {
      const arr = map.get(t.extensionId) ?? [];
      arr.push(t);
      map.set(t.extensionId, arr);
    }
    return map;
  }, [installedThemes]);

  const installedThemeExts = useMemo(
    () => buildInstalledThemeExts(installedThemesByExt, installedVsxExts, cleanQuery),
    [installedThemesByExt, installedVsxExts, cleanQuery]
  );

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

  const handleUninstallBuiltinPlugin = useCallback(
    (plugin: PluginManifest) => {
      onUninstallPlugin(plugin);
      notifyExtensionsChanged();
      setSelected((cur) => {
        if (cur?.kind === 'plugin' && cur.id === plugin.id && activeRailTab === 'installed') {
          const nextPlugin = MARKETPLACE_PLUGINS.find(
            (p) => p.id !== plugin.id && installedSet.has(p.id)
          );
          return nextPlugin ? { kind: 'plugin', id: nextPlugin.id } : null;
        }
        return cur;
      });
    },
    [onUninstallPlugin, activeRailTab, installedSet]
  );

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

  const showLspSection = (categoryFilter === 'all' || categoryFilter === 'lsp') && filteredLspServers.length > 0;
  const showThemesSection = (categoryFilter === 'all' || categoryFilter === 'themes') && !onlyBuiltin;
  const showPluginsSection =
    categoryFilter === 'all' || categoryFilter === 'plugins' || categoryFilter === 'disabled';

  const visibleInstalledPlugins = useMemo(() => {
    if (categoryFilter === 'lsp' || categoryFilter === 'themes') return [];
    return categoryFilter === 'disabled' ? disabledInstalledPlugins : installedBuiltin;
  }, [categoryFilter, disabledInstalledPlugins, installedBuiltin]);

  const visibleAvailablePlugins = useMemo(
    () =>
      categoryFilter === 'lsp' || categoryFilter === 'themes' || categoryFilter === 'disabled'
        ? []
        : availableBuiltin,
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

  // Clear stale selection if the currently inspected item was uninstalled from the Installed tab
  useEffect(() => {
    if (activeRailTab !== 'installed' || !selected) return;
    const pickFirst = (order: Array<SelectedItem | null>) => order.find(Boolean) ?? null;
    const firstLsp: SelectedItem | null = visibleInstalledLsps[0]
      ? { kind: 'lsp', id: visibleInstalledLsps[0].id }
      : null;
    const firstTheme: SelectedItem | null = visibleInstalledThemes[0]
      ? { kind: 'theme', ext: visibleInstalledThemes[0] }
      : null;
    const firstPlugin: SelectedItem | null = visibleInstalledPlugins[0]
      ? { kind: 'plugin', id: visibleInstalledPlugins[0].id }
      : null;

    if (selected.kind === 'lsp' && !lspStatusMap.get(selected.id)?.installed) {
      setSelected(pickFirst([firstLsp, firstTheme, firstPlugin]));
    } else if (selected.kind === 'plugin' && !installedSet.has(selected.id)) {
      setSelected(pickFirst([firstPlugin, firstLsp, firstTheme]));
    } else if (
      selected.kind === 'theme' &&
      !installedThemesByExt.has(selected.ext.id) &&
      !installedVsxExts.some((e) => e.id === selected.ext.id)
    ) {
      setSelected(pickFirst([firstTheme, firstLsp, firstPlugin]));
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
  const selectedLsp =
    selected?.kind === 'lsp' ? MASON_LSP_SERVERS.find((s) => s.id === selected.id) ?? null : null;
  const selectedThemeVariants = selectedThemeExt
    ? (installedThemesByExt.get(selectedThemeExt.id) ?? [])
    : [];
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
      sidebarFooter={
        onOpenSettings ? (
          <div
            className="px-2 py-2"
            style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.24)}` }}
          >
            <button
              type="button"
              onClick={onOpenSettings}
              className="flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-[5px] px-2.5 text-left transition-colors hover:bg-[var(--mf-hover)]"
              style={{ color: hexWithAlpha(palette.text, 0.78) }}
            >
              <span
                className="flex h-4 w-4 shrink-0 items-center justify-center"
                style={{ color: hexWithAlpha(palette.muted, 0.85) }}
              >
                <Settings2 className="h-3.5 w-3.5" />
              </span>
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">
                Settings
              </span>
            </button>
          </div>
        ) : undefined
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
          <MarketplaceFilterBar
            activeRailTab={activeRailTab}
            categoryFilter={categoryFilter}
            sortBy={sortBy}
            showThemesSection={showThemesSection}
            installedCount={installedCount}
            disabledCount={disabledInstalledPlugins.length}
            palette={palette}
            onSelectRailTab={setActiveRailTab}
            onSelectCategory={setCategoryFilter}
            onSelectSort={setSortBy}
          />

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
