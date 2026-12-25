import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  Copy,
  Download,
  FileCode2,
  Power,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { PluginCategory, PluginManifest, ThemePalette } from '../types';
import { MARKETPLACE_PLUGINS } from '../data/plugins';
import { hexWithAlpha } from '../data/themes';
import { OpenVsxThemesPanel } from '../features/marketplace/OpenVsxThemesPanel';

interface MarketplaceViewProps {
  installedPlugins: string[];
  disabledPlugins: string[];
  activeCustomThemeId?: string | null;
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

type FilterTab = 'All' | 'Open VSX Themes' | 'Installed' | 'Microsoft' | PluginCategory;

const FILTER_TABS: FilterTab[] = [
  'All',
  'Open VSX Themes',
  'Installed',
  'Microsoft',
  'Python',
  'SQL',
  'Neovim',
  'Editor',
  'Workflow',
  'Themes',
];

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
  if (plugin.publisher === 'MINDFORGE') return { text: 'MF', bg: '#E11D48', fg: '#FFF1F2' };
  return { text: plugin.name.slice(0, 2).toUpperCase(), bg: '#334155', fg: '#F8FAFC' };
}

export const MarketplaceView: React.FC<MarketplaceViewProps> = ({
  installedPlugins,
  disabledPlugins,
  activeCustomThemeId,
  palette,
  onInstallPlugin,
  onUninstallPlugin,
  onTogglePluginEnabled,
  onApplyCustomTheme,
  onStatusToast,
  onSyncPluginsToLua,
  onOpenInitLua,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterTab>('All');
  const [selectedId, setSelectedId] = useState<string>(MARKETPLACE_PLUGINS[0].id);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [copiedLua, setCopiedLua] = useState(false);
  const [openVsxInstalledCount, setOpenVsxInstalledCount] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Press "/" anywhere in Marketplace to focus the search bar instantly
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const installedSet = useMemo(() => new Set(installedPlugins), [installedPlugins]);
  const disabledSet = useMemo(() => new Set(disabledPlugins), [disabledPlugins]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return MARKETPLACE_PLUGINS.filter((p) => {
      if (filter === 'Installed' && !installedSet.has(p.id)) return false;
      if (filter === 'Microsoft' && p.publisher !== 'Microsoft') return false;
      if (filter !== 'All' && filter !== 'Installed' && filter !== 'Microsoft' && p.category !== filter) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.publisher.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [query, filter, installedSet]);

  const selectedPlugin =
    filtered.find((p) => p.id === selectedId) ??
    MARKETPLACE_PLUGINS.find((p) => p.id === selectedId) ??
    MARKETPLACE_PLUGINS[0];

  const activeCount = installedPlugins.filter((id) => !disabledSet.has(id)).length;

  const triggerInstall = (plugin: PluginManifest) => {
    setInstallingId(plugin.id);
    window.setTimeout(() => {
      onInstallPlugin(plugin);
      setInstallingId(null);
    }, 160);
  };

  const selInstalled = installedSet.has(selectedPlugin.id);
  const selDisabled = disabledSet.has(selectedPlugin.id);
  const selInstalling = installingId === selectedPlugin.id;
  const selMono = getPluginMonogram(selectedPlugin);
  const isVerifiedPublisher =
    selectedPlugin.publisher === 'Microsoft' ||
    selectedPlugin.publisher === 'GitHub' ||
    selectedPlugin.publisher === 'Astral Software' ||
    selectedPlugin.publisher === 'Matheus Teixeira' ||
    selectedPlugin.publisher === 'Neovim' ||
    selectedPlugin.publisher === 'folke' ||
    selectedPlugin.publisher === 'MINDFORGE';

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{
        backgroundColor: palette.bg,
        color: palette.text,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Top Marketplace Header */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-4 px-6 py-3"
        style={{
          backgroundColor: palette.sidebarBg,
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.78)}`,
        }}
      >
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onClose}
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap"
            style={{
              backgroundColor: palette.surface,
              border: `1px solid ${hexWithAlpha(palette.border, 0.85)}`,
              color: palette.text,
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Editor
          </button>
          <div className="flex items-center gap-2.5 text-xs">
            <h1 className="text-sm font-semibold tracking-tight" style={{ color: palette.text }}>
              Extensions
            </h1>
            <span aria-hidden="true" style={{ color: palette.muted }}>·</span>
            <span className="tabular-nums" style={{ color: palette.muted }}>
              {activeCount} active of {MARKETPLACE_PLUGINS.length}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSyncPluginsToLua}
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap"
            style={{
              backgroundColor: palette.accent,
              color: palette.bg,
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Sync to init.lua
          </button>
          <button
            type="button"
            onClick={onOpenInitLua}
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap"
            style={{
              backgroundColor: palette.surface,
              border: `1px solid ${hexWithAlpha(palette.border, 0.85)}`,
              color: palette.text,
            }}
          >
            <FileCode2 className="h-3.5 w-3.5" style={{ color: palette.highlight }} />
            init.lua
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-6 py-2.5"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.65)}` }}
      >
        <div className="flex flex-wrap items-center gap-1">
          {FILTER_TABS.map((tab) => {
            const active = filter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className="cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.accent, 0.16) : 'transparent',
                  color: active ? palette.accent : palette.muted,
                }}
              >
                {tab === 'Open VSX Themes' && openVsxInstalledCount > 0
                  ? `${tab} (${openVsxInstalledCount})`
                  : tab}
              </button>
            );
          })}
        </div>

        <div
          className="flex w-72 items-center gap-2 rounded-md px-2.5 py-1.5"
          style={{
            backgroundColor: palette.surface,
            border: `1px solid ${hexWithAlpha(palette.border, 0.85)}`,
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: palette.muted }} />
          <input
            ref={searchInputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              filter === 'Open VSX Themes'
                ? 'Search Tokyo Night, Catppuccin, Dracula, Gruvbox...'
                : 'Search Microsoft, Python, SQL, Ruff, Neovim...'
            }
            className="w-full bg-transparent text-xs outline-none"
            style={{ color: palette.text }}
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} className="cursor-pointer opacity-70">
              <X className="h-3.5 w-3.5" style={{ color: palette.muted }} />
            </button>
          )}
        </div>
      </div>

      {/* Live Open VSX Themes Registry OR Curated Master-Detail Extensions */}
      {filter === 'Open VSX Themes' ? (
        <OpenVsxThemesPanel
          query={query}
          palette={palette}
          activeCustomThemeId={activeCustomThemeId}
          onApplyCustomTheme={(themeId) => onApplyCustomTheme?.(themeId)}
          onStatusToast={onStatusToast}
          onInstalledCountChange={setOpenVsxInstalledCount}
        />
      ) : (
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left List of Extensions */}
        <div
          className="w-80 shrink-0 overflow-y-auto md:w-96"
          style={{
            backgroundColor: palette.sidebarBg,
            borderRight: `1px solid ${hexWithAlpha(palette.border, 0.72)}`,
          }}
        >
          {filtered.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs" style={{ color: palette.muted }}>
              No extensions match &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <div className="divide-y" style={{ borderColor: hexWithAlpha(palette.border, 0.45) }}>
              {filtered.map((plugin) => {
                const isSelected = plugin.id === selectedPlugin.id;
                const isInstalled = installedSet.has(plugin.id);
                const isDisabled = disabledSet.has(plugin.id);
                const mono = getPluginMonogram(plugin);

                return (
                  <div
                    key={plugin.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedId(plugin.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedId(plugin.id);
                      }
                    }}
                    className="flex cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors"
                    style={{
                      backgroundColor: isSelected ? hexWithAlpha(palette.accent, 0.12) : 'transparent',
                      borderColor: hexWithAlpha(palette.border, 0.45),
                    }}
                  >
                    <div
                      className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold"
                      style={{ backgroundColor: mono.bg, color: mono.fg }}
                    >
                      {mono.text}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13px] font-semibold" style={{ color: palette.text }}>
                          {plugin.name}
                        </span>
                        {isInstalled ? (
                          <span
                            className="shrink-0 text-[10.5px] font-medium"
                            style={{ color: isDisabled ? palette.muted : '#10B981' }}
                          >
                            {isDisabled ? 'Disabled' : 'Installed'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              triggerInstall(plugin);
                            }}
                            className="shrink-0 cursor-pointer rounded px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap"
                            style={{
                              backgroundColor: palette.accent,
                              color: palette.bg,
                            }}
                          >
                            Install
                          </button>
                        )}
                      </div>

                      <p className="mt-0.5 truncate text-[11.5px]" style={{ color: palette.muted }}>
                        {plugin.effectSummary}
                      </p>

                      <div className="mt-1 flex items-center gap-1.5 text-[10.5px]" style={{ color: palette.muted }}>
                        <span>{plugin.publisher}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{plugin.downloads}</span>
                        <span aria-hidden="true">·</span>
                        <span>{plugin.category}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Rich Extension Inspector */}
        <div className="flex-1 overflow-y-auto px-8 py-8 lg:px-12">
          <div className="mx-auto max-w-2xl space-y-7">
            {/* Extension Header */}
            <div className="flex flex-wrap items-start gap-5">
              <div
                className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl font-mono text-xl font-bold"
                style={{ backgroundColor: selMono.bg, color: selMono.fg }}
              >
                {selMono.text}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-xl font-bold tracking-tight" style={{ color: palette.text }}>
                    {selectedPlugin.name}
                  </h2>
                  <span className="font-mono text-xs tabular-nums" style={{ color: palette.muted }}>
                    v{selectedPlugin.version}
                  </span>
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs" style={{ color: palette.muted }}>
                  <span className="inline-flex items-center gap-1 font-medium" style={{ color: palette.text }}>
                    {isVerifiedPublisher && <BadgeCheck className="h-3.5 w-3.5 text-sky-400" />}
                    {selectedPlugin.publisher}
                  </span>
                  <span aria-hidden="true">·</span>
                  <code className="font-mono text-[11px]">{selectedPlugin.id}</code>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{selectedPlugin.downloads} installs</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">★ {selectedPlugin.rating}</span>
                </div>

                {/* Primary Actions */}
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {!selInstalled ? (
                    <button
                      type="button"
                      disabled={selInstalling}
                      onClick={() => triggerInstall(selectedPlugin)}
                      className="flex cursor-pointer items-center gap-1.5 rounded-md px-4 py-2 text-xs font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
                      style={{ backgroundColor: palette.accent, color: palette.bg }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      {selInstalling ? 'Installing...' : 'Install Extension'}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onTogglePluginEnabled(selectedPlugin)}
                        className="flex cursor-pointer items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium whitespace-nowrap"
                        style={{
                          backgroundColor: palette.surface,
                          border: `1px solid ${palette.border}`,
                          color: palette.text,
                        }}
                      >
                        <Power className="h-3.5 w-3.5" style={{ color: selDisabled ? '#10B981' : palette.muted }} />
                        {selDisabled ? 'Enable' : 'Disable'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onUninstallPlugin(selectedPlugin)}
                        className="flex cursor-pointer items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium text-rose-400 whitespace-nowrap"
                        style={{
                          backgroundColor: hexWithAlpha('#F43F5E', 0.1),
                          border: `1px solid ${hexWithAlpha('#F43F5E', 0.35)}`,
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Uninstall
                      </button>
                      <span
                        className="ml-2 inline-flex items-center gap-1 text-xs font-medium"
                        style={{ color: selDisabled ? palette.muted : '#10B981' }}
                      >
                        <Check className="h-3.5 w-3.5" />
                        {selDisabled ? 'Installed (Disabled)' : 'Active in IDE'}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="h-px" style={{ backgroundColor: hexWithAlpha(palette.border, 0.65) }} />

            {/* Overview */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold tracking-wide" style={{ color: palette.muted }}>
                Overview
              </h3>
              <p className="text-[14px] leading-relaxed" style={{ color: palette.text }}>
                {selectedPlugin.description}
              </p>
            </div>

            {/* Live Integration Capability */}
            <div
              className="rounded-lg p-4"
              style={{
                backgroundColor: palette.sidebarBg,
                border: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
              }}
            >
              <div className="text-xs font-semibold" style={{ color: palette.accent }}>
                Runtime Integration
              </div>
              <p className="mt-1.5 text-xs leading-relaxed" style={{ color: palette.text }}>
                {selectedPlugin.effectSummary}. Changes take effect immediately in open editor tabs without reloading the workspace.
              </p>
            </div>

            {/* Declarative init.lua Spec */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold" style={{ color: palette.muted }}>
                  Declarative .mindforge/init.lua Spec
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(selectedPlugin.luaSnippet);
                    setCopiedLua(true);
                    window.setTimeout(() => setCopiedLua(false), 1500);
                  }}
                  className="flex cursor-pointer items-center gap-1 text-xs font-medium"
                  style={{ color: copiedLua ? '#10B981' : palette.muted }}
                >
                  {copiedLua ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedLua ? 'Copied' : 'Copy Lua'}
                </button>
              </div>
              <pre
                className="overflow-x-auto rounded-lg p-3.5 font-mono text-xs"
                style={{
                  backgroundColor: palette.sidebarBg,
                  border: `1px solid ${hexWithAlpha(palette.border, 0.8)}`,
                  color: palette.highlight,
                }}
              >
                {selectedPlugin.luaSnippet}
              </pre>
            </div>
          </div>
        </div>
      </div>
      )}
    </div>
  );
};
