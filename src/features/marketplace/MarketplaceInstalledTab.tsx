/**
 * @file src/features/marketplace/MarketplaceInstalledTab.tsx
 * @description Dedicated "Installed" sidebar rail for MarketplaceView with
 * active/disabled summary bar, bulk enable action, and quick uninstall/toggle
 * actions for LSP servers, Open VSX themes, and built-in plugins.
 */
import React from 'react';
import { Loader2, Power, Trash2 } from 'lucide-react';
import { PluginManifest, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { LspServerId, LspServerSpec, LspServerStatus } from '../lsp/lspRegistry';
import {
  FileIconThemeId,
  getActiveIconTheme,
  makeExtensionIconThemeId,
} from '../explorer/iconThemeStore';
import { InstalledOpenVsxTheme, OpenVsxThemeExtension } from './openVsxThemes';
import { ExtensionIcon, getPluginMonogram, SelectedItem } from './marketplaceShared';

interface MarketplaceInstalledTabProps {
  installedCount: number;
  installedBuiltinCount: number;
  disabledInstalledCount: number;
  installedLspServers: LspServerSpec[];
  installedThemesByExt: Map<string, InstalledOpenVsxTheme[]>;
  visibleInstalledLsps: LspServerSpec[];
  visibleInstalledThemes: OpenVsxThemeExtension[];
  visibleInstalledPlugins: PluginManifest[];
  lspStatusMap: Map<LspServerId, LspServerStatus>;
  lspBusyId: LspServerId | null;
  disabledSet: Set<string>;
  selected: SelectedItem | null;
  activeCustomThemeId?: string | null;
  cleanQuery: string;
  palette: ThemePalette;
  onSelect: (item: SelectedItem) => void;
  onSwitchToBrowse: () => void;
  onEnableAllPlugins: () => void;
  onUninstallLsp: (id: LspServerId) => void;
  onUninstallVsx: (extId: string, displayName: string) => void;
  onTogglePluginEnabled: (plugin: PluginManifest) => void;
  onUninstallPlugin: (plugin: PluginManifest) => void;
}

export const MarketplaceInstalledTab: React.FC<MarketplaceInstalledTabProps> = React.memo(({
  installedCount,
  installedBuiltinCount,
  disabledInstalledCount,
  installedLspServers,
  installedThemesByExt,
  visibleInstalledLsps,
  visibleInstalledThemes,
  visibleInstalledPlugins,
  lspStatusMap,
  lspBusyId,
  disabledSet,
  selected,
  activeCustomThemeId,
  cleanQuery,
  palette,
  onSelect,
  onSwitchToBrowse,
  onEnableAllPlugins,
  onUninstallLsp,
  onUninstallVsx,
  onTogglePluginEnabled,
  onUninstallPlugin,
}) => (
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
          {installedBuiltinCount - disabledInstalledCount} active · {disabledInstalledCount} disabled · {installedLspServers.length} LSP
        </span>
        {disabledInstalledCount > 0 && (
          <button
            type="button"
            onClick={onEnableAllPlugins}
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
          {cleanQuery ? `No installed extensions match "${cleanQuery}".` : 'No extensions installed yet.'}
        </p>
        {!cleanQuery && (
          <button
            type="button"
            onClick={onSwitchToBrowse}
            className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium"
            style={{ backgroundColor: hexWithAlpha(palette.accent, 0.16), color: palette.accent }}
          >
            Browse Marketplace
          </button>
        )}
      </div>
    ) : (
      <>
        {visibleInstalledLsps.length > 0 && (
          <div className="pb-1">
            <div
              className="flex items-center justify-between px-3 py-1.5 text-[10px] font-medium tracking-[0.04em]"
              style={{ color: hexWithAlpha(palette.muted, 0.8) }}
            >
              <span>LSP Servers</span>
              <span className="font-mono tabular-nums opacity-65">{visibleInstalledLsps.length}</span>
            </div>
            {visibleInstalledLsps.map((srv) => {
              const st = lspStatusMap.get(srv.id);
              const isSel = selected?.kind === 'lsp' && selected.id === srv.id;
              const isBusy = lspBusyId === srv.id;
              return (
                <div
                  key={`inst_tab_lsp_${srv.id}`}
                  onClick={() => onSelect({ kind: 'lsp', id: srv.id })}
                  className="group mx-1 flex cursor-pointer items-center gap-2 rounded-[3px] px-2 py-1.5 transition-colors hover:bg-[var(--mf-hover)]"
                  style={{ backgroundColor: isSel ? hexWithAlpha(palette.text, 0.07) : 'transparent' }}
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
                      onUninstallLsp(srv.id);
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

        {visibleInstalledThemes.length > 0 && (
          <div
            className="pb-1"
            style={{
              borderTop:
                visibleInstalledLsps.length > 0 ? `1px solid ${hexWithAlpha(palette.border, 0.2)}` : undefined,
            }}
          >
            <div
              className="flex items-center justify-between px-3 py-1.5 text-[10px] font-medium tracking-[0.04em]"
              style={{ color: hexWithAlpha(palette.muted, 0.8) }}
            >
              <span>Themes & Packs</span>
              <span className="font-mono tabular-nums opacity-65">{visibleInstalledThemes.length}</span>
            </div>
            {visibleInstalledThemes.map((ext) => {
              const isSel = selected?.kind === 'theme' && selected.ext.id === ext.id;
              const list = installedThemesByExt.get(ext.id) ?? [];
              const isAct = list.some((t) => t.id === activeCustomThemeId);
              const isIconAct =
                list.length === 0 &&
                getActiveIconTheme() === (makeExtensionIconThemeId(ext.id) as FileIconThemeId);
              const metaLabel =
                list.length === 0
                  ? isIconAct
                    ? 'Active Icon Theme'
                    : ext.description
                  : isAct
                    ? 'Active'
                    : `${list.length} ${list.length === 1 ? 'variant' : 'variants'}`;
              return (
                <div
                  key={`inst_tab_theme_${ext.id}`}
                  onClick={() => onSelect({ kind: 'theme', ext })}
                  className="group mx-1 flex cursor-pointer items-center gap-2 rounded-[4px] px-2 py-1.5 transition-colors hover:bg-[var(--mf-hover)]"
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
                    <div className="truncate text-[11.5px] font-medium leading-[15px]" style={{ color: palette.text }}>
                      {ext.displayName}
                    </div>
                    <div className="truncate text-[10px] leading-[13px]" style={{ color: hexWithAlpha(palette.muted, 0.8) }}>
                      {ext.namespace} · {metaLabel}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onUninstallVsx(ext.id, ext.displayName);
                    }}
                    data-tooltip={`Uninstall ${ext.displayName}`}
                    className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[4px] opacity-0 transition-opacity hover:bg-rose-500/15 hover:text-rose-400 group-hover:opacity-80"
                    style={{ color: palette.muted }}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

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
                  onClick={() => onSelect({ kind: 'plugin', id: plugin.id })}
                  className="group mx-1 flex cursor-pointer items-center gap-2 rounded-[3px] px-2 py-1.5 transition-colors hover:bg-[var(--mf-hover)]"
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
                    className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[3px] opacity-0 transition-opacity hover:bg-[var(--mf-hover-strong)] group-hover:opacity-85"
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
));
MarketplaceInstalledTab.displayName = 'MarketplaceInstalledTab';
