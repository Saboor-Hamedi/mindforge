import React, { useMemo, useState } from 'react';
import {
  Check,
  Download,
  FileCode2,
  Package,
  Power,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { PluginCategory, PluginManifest, ThemePalette } from '../types';
import { MARKETPLACE_PLUGINS } from '../data/plugins';
import { hexWithAlpha } from '../data/themes';

interface MarketplaceViewProps {
  installedPlugins: string[];
  disabledPlugins: string[];
  palette: ThemePalette;
  fontFamily: string;
  onInstallPlugin: (plugin: PluginManifest) => void;
  onUninstallPlugin: (plugin: PluginManifest) => void;
  onTogglePluginEnabled: (plugin: PluginManifest) => void;
  onSyncPluginsToLua: () => void;
  onOpenInitLua: () => void;
  onClose: () => void;
}

const CATEGORIES: Array<'All' | 'Installed' | PluginCategory> = [
  'All',
  'Installed',
  'Python',
  'Editor',
  'Workflow',
  'Themes',
  'Neovim',
];

export const MarketplaceView: React.FC<MarketplaceViewProps> = ({
  installedPlugins,
  disabledPlugins,
  palette,
  fontFamily,
  onInstallPlugin,
  onUninstallPlugin,
  onTogglePluginEnabled,
  onSyncPluginsToLua,
  onOpenInitLua,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'All' | 'Installed' | PluginCategory>('All');
  const [installingId, setInstallingId] = useState<string | null>(null);

  const installedSet = useMemo(() => new Set(installedPlugins), [installedPlugins]);
  const disabledSet = useMemo(() => new Set(disabledPlugins), [disabledPlugins]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return MARKETPLACE_PLUGINS.filter((p) => {
      if (category === 'Installed' && !installedSet.has(p.id)) return false;
      if (category !== 'All' && category !== 'Installed' && p.category !== category) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.publisher.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      );
    });
  }, [query, category, installedSet]);

  const handleInstallClick = (plugin: PluginManifest) => {
    setInstallingId(plugin.id);
    window.setTimeout(() => {
      onInstallPlugin(plugin);
      setInstallingId(null);
    }, 220);
  };

  const activeCount = installedPlugins.filter((id) => !disabledSet.has(id)).length;

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{
        backgroundColor: palette.bg,
        fontFamily: `"${fontFamily}", monospace`,
      }}
    >
      {/* Header */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-4 px-6 py-4"
        style={{
          backgroundColor: palette.sidebarBg,
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.78)}`,
        }}
      >
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: palette.text }}>
            <Package className="h-4 w-4" style={{ color: palette.accent }} />
            <span>Plugin Marketplace</span>
          </div>
          <div className="mt-1 text-[11px] tabular-nums" style={{ color: palette.muted }}>
            {activeCount} active · {installedPlugins.length} installed · {MARKETPLACE_PLUGINS.length} extensions available
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSyncPluginsToLua}
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs whitespace-nowrap transition-opacity hover:opacity-90"
            style={{
              backgroundColor: hexWithAlpha(palette.accent, 0.15),
              border: `1px solid ${hexWithAlpha(palette.accent, 0.4)}`,
              color: palette.accent,
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Sync to init.lua
          </button>
          <button
            type="button"
            onClick={onOpenInitLua}
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs whitespace-nowrap transition-opacity hover:opacity-90"
            style={{
              backgroundColor: palette.surface,
              border: `1px solid ${palette.border}`,
              color: palette.text,
            }}
          >
            <FileCode2 className="h-3.5 w-3.5" style={{ color: palette.highlight }} />
            Edit init.lua
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Return to Editor"
            className="cursor-pointer rounded-md p-1.5 opacity-75 hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Search & Category Filter Bar */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-6 py-3"
        style={{
          backgroundColor: hexWithAlpha(palette.surface, 0.45),
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
        }}
      >
        <div
          className="flex min-w-[240px] flex-1 max-w-md items-center gap-2 rounded-md px-3 py-1.5"
          style={{
            backgroundColor: palette.bg,
            border: `1px solid ${palette.border}`,
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: palette.muted }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Python LSP, Ruff, Minimap, Themes, Snippets..."
            className="w-full bg-transparent text-xs outline-none"
            style={{ color: palette.text }}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="cursor-pointer opacity-70 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                  color: active ? palette.accent : palette.muted,
                }}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Plugin Grid */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        {filtered.length === 0 ? (
          <div className="py-16 text-center text-xs" style={{ color: palette.muted }}>
            No plugins matched &ldquo;{query}&rdquo;.
          </div>
        ) : (
          <div className="mx-auto grid max-w-5xl grid-cols-1 gap-3.5 lg:grid-cols-2">
            {filtered.map((plugin) => {
              const isInstalled = installedSet.has(plugin.id);
              const isDisabled = disabledSet.has(plugin.id);
              const isActive = isInstalled && !isDisabled;
              const isInstalling = installingId === plugin.id;

              return (
                <div
                  key={plugin.id}
                  className="flex flex-col justify-between rounded-lg p-4 transition-colors"
                  style={{
                    backgroundColor: palette.surface,
                    border: `1px solid ${isActive ? hexWithAlpha(palette.accent, 0.45) : palette.border}`,
                  }}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="truncate text-xs font-semibold" style={{ color: palette.text }}>
                          {plugin.name}
                        </h3>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums" style={{ color: palette.muted }}>
                          <span>{plugin.publisher}</span>
                          <span aria-hidden="true">·</span>
                          <span>v{plugin.version}</span>
                          <span aria-hidden="true">·</span>
                          <span>{plugin.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>{plugin.downloads} installs</span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {isInstalled ? (
                          <>
                            <button
                              type="button"
                              onClick={() => onTogglePluginEnabled(plugin)}
                              title={isDisabled ? 'Enable plugin' : 'Disable plugin'}
                              className="flex cursor-pointer items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-opacity hover:opacity-90"
                              style={{
                                backgroundColor: isActive
                                  ? hexWithAlpha('#10B981', 0.16)
                                  : hexWithAlpha(palette.muted, 0.14),
                                color: isActive ? '#34D399' : palette.muted,
                              }}
                            >
                              {isActive ? <Check className="h-3 w-3" /> : <Power className="h-3 w-3" />}
                              <span>{isActive ? 'Enabled' : 'Disabled'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onUninstallPlugin(plugin)}
                              title="Uninstall plugin"
                              className="cursor-pointer rounded p-1.5 opacity-70 transition-opacity hover:opacity-100"
                              style={{ color: palette.muted }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={isInstalling}
                            onClick={() => handleInstallClick(plugin)}
                            className="flex cursor-pointer items-center gap-1.5 rounded px-3 py-1 text-[11px] font-semibold whitespace-nowrap transition-opacity hover:opacity-90 disabled:opacity-60"
                            style={{
                              backgroundColor: palette.accent,
                              color: palette.bg,
                            }}
                          >
                            <Download className="h-3 w-3" />
                            <span>{isInstalling ? 'Installing...' : 'Install'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="mt-2.5 text-[11.5px] leading-relaxed" style={{ color: palette.text, opacity: 0.88 }}>
                      {plugin.description}
                    </p>
                  </div>

                  <div
                    className="mt-3 flex items-center justify-between gap-2 pt-2.5 text-[10.5px]"
                    style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.6)}` }}
                  >
                    <span className="truncate" style={{ color: palette.muted }}>
                      {plugin.effectSummary}
                    </span>
                    <code className="shrink-0 text-[10px]" style={{ color: palette.highlight }}>
                      {plugin.luaSnippet}
                    </code>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
