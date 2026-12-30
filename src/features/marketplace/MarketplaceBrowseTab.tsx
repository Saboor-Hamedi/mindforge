/**
 * @file src/features/marketplace/MarketplaceBrowseTab.tsx
 * @description Scrollable Browse sidebar rail for MarketplaceView featuring
 * collapsible LSP Servers, Installed, and Marketplace sections with live
 * Open VSX infinite scroll pagination.
 */
import React from 'react';
import { Check, ChevronDown, ChevronRight, Loader2, Power } from 'lucide-react';
import { PluginManifest, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { LspServerId, LspServerSpec, LspServerStatus, MASON_LSP_SERVERS } from '../lsp/lspRegistry';
import { InstalledOpenVsxExtension, InstalledOpenVsxTheme, OpenVsxThemeExtension } from './openVsxThemes';
import { ExtensionIcon, formatDownloads, getPluginMonogram, SelectedItem } from './marketplaceShared';

interface MarketplaceBrowseTabProps {
  railScrollRef: React.RefObject<HTMLDivElement | null>;
  sentinelRef: React.RefObject<HTMLDivElement | null>;
  showLspSection: boolean;
  showThemesSection: boolean;
  onlyInstalled: boolean;
  onlyBuiltin: boolean;
  lspOpen: boolean;
  installedOpen: boolean;
  marketplaceOpen: boolean;
  onToggleLspOpen: () => void;
  onToggleInstalledOpen: () => void;
  onToggleMarketplaceOpen: () => void;
  filteredLspServers: LspServerSpec[];
  lspStatuses: LspServerStatus[];
  lspStatusMap: Map<LspServerId, LspServerStatus>;
  lspBusyId: LspServerId | null;
  installedCount: number;
  visibleInstalledThemes: OpenVsxThemeExtension[];
  visibleInstalledPlugins: PluginManifest[];
  visibleAvailablePlugins: PluginManifest[];
  installedThemesByExt: Map<string, InstalledOpenVsxTheme[]>;
  installedVsxExts: InstalledOpenVsxExtension[];
  disabledSet: Set<string>;
  selected: SelectedItem | null;
  activeCustomThemeId?: string | null;
  vsxResults: OpenVsxThemeExtension[];
  vsxTotal: number;
  vsxLoading: boolean;
  vsxLoadingMore: boolean;
  vsxHasMore: boolean;
  vsxError: string | null;
  installingId: string | null;
  palette: ThemePalette;
  onSelect: (item: SelectedItem) => void;
  onInstallLsp: (id: LspServerId) => void;
  onInstallPlugin: (plugin: PluginManifest) => void;
  onTogglePluginEnabled: (plugin: PluginManifest) => void;
  onInstallVsx: (ext: OpenVsxThemeExtension) => void;
  onLoadMoreVsx: () => void;
}

export const MarketplaceBrowseTab: React.FC<MarketplaceBrowseTabProps> = React.memo(({
  railScrollRef,
  sentinelRef,
  showLspSection,
  showThemesSection,
  onlyInstalled,
  onlyBuiltin,
  lspOpen,
  installedOpen,
  marketplaceOpen,
  onToggleLspOpen,
  onToggleInstalledOpen,
  onToggleMarketplaceOpen,
  filteredLspServers,
  lspStatuses,
  lspStatusMap,
  lspBusyId,
  installedCount,
  visibleInstalledThemes,
  visibleInstalledPlugins,
  visibleAvailablePlugins,
  installedThemesByExt,
  installedVsxExts,
  disabledSet,
  selected,
  activeCustomThemeId,
  vsxResults,
  vsxTotal,
  vsxLoading,
  vsxLoadingMore,
  vsxHasMore,
  vsxError,
  installingId,
  palette,
  onSelect,
  onInstallLsp,
  onInstallPlugin,
  onTogglePluginEnabled,
  onInstallVsx,
  onLoadMoreVsx,
}) => (
  <div ref={railScrollRef} className="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto">
    {showLspSection && (
      <>
        <button
          type="button"
          onClick={onToggleLspOpen}
          className="flex w-full cursor-pointer items-center justify-between px-2.5 py-1.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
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
                  onClick={() => onSelect({ kind: 'lsp', id: srv.id })}
                  className="group mx-1 flex cursor-pointer items-center gap-2 rounded-[3px] px-2 py-1.5 transition-colors hover:bg-[var(--mf-hover)]"
                  style={{ backgroundColor: isSel ? hexWithAlpha(palette.text, 0.07) : 'transparent' }}
                >
                  <ExtensionIcon label={srv.monogram} color={srv.color} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className="truncate text-[11.5px] font-medium leading-[15px]"
                        style={{ color: isSel ? palette.text : hexWithAlpha(palette.text, 0.88) }}
                      >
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
                            onSelect({ kind: 'lsp', id: srv.id });
                            onInstallLsp(srv.id);
                          }}
                          className="shrink-0 cursor-pointer rounded-[3px] px-1.5 py-[1px] text-[9.5px] font-medium opacity-0 transition-opacity hover:bg-[var(--mf-hover-strong)] group-hover:opacity-100 disabled:opacity-40"
                          style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`, color: palette.text }}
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

    <button
      type="button"
      onClick={onToggleInstalledOpen}
      className="flex w-full cursor-pointer items-center justify-between px-2.5 py-1.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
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
              onClick={() => onSelect({ kind: 'theme', ext })}
              className="mx-1 flex cursor-pointer items-center gap-2 rounded-[3px] px-2 py-1.5 transition-colors hover:bg-[var(--mf-hover)]"
              style={{ backgroundColor: isSel ? hexWithAlpha(palette.text, 0.07) : 'transparent' }}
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
                  <span
                    className="truncate text-[11.5px] font-medium leading-[15px]"
                    style={{ color: isSel ? palette.text : hexWithAlpha(palette.text, 0.88) }}
                  >
                    {ext.displayName}
                  </span>
                  {isAct && <Check className="h-3 w-3 shrink-0 opacity-75" style={{ color: '#68B09A' }} />}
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
              onClick={() => onSelect({ kind: 'plugin', id: plugin.id })}
              className="group mx-1 flex cursor-pointer items-center gap-2 rounded-[3px] px-2 py-1.5 transition-colors hover:bg-[var(--mf-hover)]"
              style={{
                backgroundColor: isSel ? hexWithAlpha(palette.text, 0.07) : 'transparent',
                opacity: disabled ? 0.56 : 1,
              }}
            >
              <ExtensionIcon label={mono.text} color={mono.color} size="sm" />
              <div className="min-w-0 flex-1">
                <div
                  className="truncate text-[11.5px] font-medium leading-[15px]"
                  style={{ color: isSel ? palette.text : hexWithAlpha(palette.text, 0.88) }}
                >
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
                className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[3px] opacity-0 transition-opacity hover:bg-[var(--mf-hover-strong)] group-hover:opacity-85"
                style={{ color: disabled ? palette.accent : palette.muted }}
              >
                <Power className="h-3 w-3" />
              </button>
            </div>
          );
        })}
      </div>
    )}

    {!onlyInstalled && (
      <>
        <button
          type="button"
          onClick={onToggleMarketplaceOpen}
          className="flex w-full cursor-pointer items-center justify-between px-2.5 py-1.5 text-[10.5px] font-medium transition-colors hover:bg-[var(--mf-hover)]"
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
            {visibleAvailablePlugins.map((plugin) => {
              const isSel = selected?.kind === 'plugin' && selected.id === plugin.id;
              const mono = getPluginMonogram(plugin);
              return (
                <div
                  key={plugin.id}
                  onClick={() => onSelect({ kind: 'plugin', id: plugin.id })}
                  className="group mx-1 flex cursor-pointer items-center gap-2 rounded-[3px] px-2 py-1.5 transition-colors hover:bg-[var(--mf-hover)]"
                  style={{ backgroundColor: isSel ? hexWithAlpha(palette.text, 0.07) : 'transparent' }}
                >
                  <ExtensionIcon label={mono.text} color={mono.color} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div
                      className="truncate text-[11.5px] font-medium leading-[15px]"
                      style={{ color: isSel ? palette.text : hexWithAlpha(palette.text, 0.88) }}
                    >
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
                        className="shrink-0 cursor-pointer rounded-[3px] px-1.5 py-[1px] text-[9.5px] font-medium opacity-0 transition-opacity hover:bg-[var(--mf-hover-strong)] group-hover:opacity-100"
                        style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`, color: palette.text }}
                      >
                        Install
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {showThemesSection && (
              <>
                {vsxError && (
                  <div className="m-2 rounded-[4px] bg-rose-500/10 px-2.5 py-2 text-[10.5px] text-rose-300">
                    {vsxError}
                  </div>
                )}
                {vsxLoading && vsxResults.length === 0 ? (
                  <div className="space-y-1 px-2 py-1.5" aria-label="Loading extensions">
                    {[0, 1, 2, 3, 4, 5].map((i) => (
                      <div key={i} className="flex items-center gap-2 py-1.5">
                        <div className="mf-skeleton h-6 w-6 shrink-0 rounded-[6px]" />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="mf-skeleton h-2.5 w-3/5" />
                          <div className="mf-skeleton h-2 w-2/5 opacity-70" />
                        </div>
                      </div>
                    ))}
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
                        onClick={() => onSelect({ kind: 'theme', ext })}
                        className="group mx-1 flex cursor-pointer items-center gap-2 rounded-[3px] px-2 py-1.5 transition-colors hover:bg-[var(--mf-hover)]"
                        style={{ backgroundColor: isSel ? hexWithAlpha(palette.text, 0.07) : 'transparent' }}
                      >
                        <ExtensionIcon
                          url={ext.iconUrl}
                          label={ext.displayName.slice(0, 2).toUpperCase()}
                          color={palette.muted}
                          bg={hexWithAlpha(palette.surface, 0.65)}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div
                            className="truncate text-[11.5px] font-medium leading-[15px]"
                            style={{ color: isSel ? palette.text : hexWithAlpha(palette.text, 0.88) }}
                          >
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
                                  onSelect({ kind: 'theme', ext });
                                  onInstallVsx(ext);
                                }}
                                className="shrink-0 cursor-pointer rounded-[3px] px-1.5 py-[1px] text-[9.5px] font-medium opacity-0 transition-opacity hover:bg-[var(--mf-hover-strong)] group-hover:opacity-100 disabled:opacity-40"
                                style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`, color: palette.text }}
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
                      onClick={onLoadMoreVsx}
                      className="cursor-pointer rounded px-2 py-0.5 hover:bg-[var(--mf-hover)]"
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
));
MarketplaceBrowseTab.displayName = 'MarketplaceBrowseTab';
