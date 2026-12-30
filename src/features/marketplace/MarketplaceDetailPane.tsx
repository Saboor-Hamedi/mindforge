/**
 * @file src/features/marketplace/MarketplaceDetailPane.tsx
 * @description Right-hand detail pane for MarketplaceView rendering LSP server
 * details, Open VSX theme extension details (with variants, live Python+SQL
 * preview, icon-theme activation, and README), and built-in plugin details.
 */
import React, { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Power,
  RefreshCw,
  Star,
  Trash2,
} from 'lucide-react';
import { PluginManifest, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { MarkdownRenderer } from '../../utils/markdown';
import { LspServerId, LspServerSpec, LspServerStatus } from '../lsp/lspRegistry';
import {
  FileIconThemeId,
  getActiveIconTheme,
  getAllIconThemes,
  makeExtensionIconThemeId,
  setActiveIconTheme,
} from '../explorer/iconThemeStore';
import { FileTypeIcon, FolderTypeIcon } from '../explorer/FileTypeIcon';
import {
  InstalledOpenVsxExtension,
  InstalledOpenVsxTheme,
  OpenVsxExtensionDetails,
  OpenVsxThemeExtension,
} from './openVsxThemes';
import { ExtensionIcon, formatDownloads, getPluginMonogram } from './marketplaceShared';

interface MarketplaceDetailPaneProps {
  selectedLsp: LspServerSpec | null;
  selectedThemeExt: OpenVsxThemeExtension | null;
  selectedPlugin: PluginManifest | null;
  lspStatusMap: Map<LspServerId, LspServerStatus>;
  lspBusyId: LspServerId | null;
  extDetails: OpenVsxExtensionDetails | null;
  extDetailsLoading: boolean;
  selectedThemeVariants: InstalledOpenVsxTheme[];
  selectedThemeActive: boolean;
  previewVariant: InstalledOpenVsxTheme | null;
  installedVsxExts: InstalledOpenVsxExtension[];
  installingId: string | null;
  activeCustomThemeId?: string | null;
  installedSet: Set<string>;
  disabledSet: Set<string>;
  copiedLua: boolean;
  palette: ThemePalette;
  onInstallLsp: (id: LspServerId) => void;
  onRestartLsp: (id: LspServerId) => void;
  onUninstallLsp: (id: LspServerId) => void;
  onInstallVsx: (ext: OpenVsxThemeExtension) => void;
  onUninstallVsx: (extId: string, displayName: string) => void;
  onApplyCustomTheme?: (themeId: string | null) => void;
  onStatusToast?: (msg: string) => void;
  onInstallPlugin: (plugin: PluginManifest) => void;
  onTogglePluginEnabled: (plugin: PluginManifest) => void;
  onUninstallPlugin: (plugin: PluginManifest) => void;
  onCopyLuaSnippet: (snippet: string) => void;
}

export const MarketplaceDetailPane: React.FC<MarketplaceDetailPaneProps> = React.memo(({
  selectedLsp,
  selectedThemeExt,
  selectedPlugin,
  lspStatusMap,
  lspBusyId,
  extDetails,
  extDetailsLoading,
  selectedThemeVariants,
  selectedThemeActive,
  previewVariant,
  installedVsxExts,
  installingId,
  activeCustomThemeId,
  installedSet,
  disabledSet,
  copiedLua,
  palette,
  onInstallLsp,
  onRestartLsp,
  onUninstallLsp,
  onInstallVsx,
  onUninstallVsx,
  onApplyCustomTheme,
  onStatusToast,
  onInstallPlugin,
  onTogglePluginEnabled,
  onUninstallPlugin,
  onCopyLuaSnippet,
}) => {
  const [activeIconTheme, setActiveIconThemeState] = useState<FileIconThemeId>(() => getActiveIconTheme());
  useEffect(() => {
    const sync = () => setActiveIconThemeState(getActiveIconTheme());
    window.addEventListener('mindforge:icon-theme-changed', sync);
    window.addEventListener('mindforge:extensions-changed', sync);
    return () => {
      window.removeEventListener('mindforge:icon-theme-changed', sync);
      window.removeEventListener('mindforge:extensions-changed', sync);
    };
  }, []);

  if (selectedLsp) {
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
                <span className="text-[11px] font-medium" style={{ color: st.running ? '#68B09A' : palette.accent }}>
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
                  onClick={() => onInstallLsp(selectedLsp.id)}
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
                    onClick={() => onRestartLsp(selectedLsp.id)}
                    className="flex h-[26px] cursor-pointer items-center gap-1.5 rounded-[4px] px-2.5 text-[11.5px] font-medium hover:bg-[var(--mf-hover)]"
                    style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.38)}`, color: palette.text }}
                  >
                    <RefreshCw className="h-3 w-3" />
                    Restart LSP
                  </button>
                  {st.source === 'mason' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onUninstallLsp(selectedLsp.id)}
                      className="flex h-[26px] cursor-pointer items-center gap-1.5 rounded-[4px] px-2.5 text-[11.5px] font-medium hover:bg-[var(--mf-hover)] disabled:opacity-50"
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
  }

  if (selectedThemeExt) {
    return (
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
                {extDetails?.verified && <BadgeCheck className="h-3.5 w-3.5" style={{ color: palette.accent }} />}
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
                        onStatusToast?.('Restored default theme: Tokyo Night');
                      }}
                      className="h-[26px] cursor-pointer rounded-[4px] px-2.5 text-[11.5px] font-medium hover:bg-[var(--mf-hover)]"
                      style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.38)}`, color: palette.text }}
                    >
                      Use Tokyo Night
                    </button>
                  )}
                  {selectedThemeVariants.length === 0 &&
                    /icon/i.test(`${selectedThemeExt.name} ${selectedThemeExt.displayName}`) && (() => {
                      const targetIconTheme = makeExtensionIconThemeId(selectedThemeExt.id);
                      const isCurrentIcon = activeIconTheme === targetIconTheme;
                      return (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveIconTheme(targetIconTheme, { recordHistory: true });
                            setActiveIconThemeState(targetIconTheme);
                            onStatusToast?.(`✓ File Icon Theme: ${selectedThemeExt.displayName}`);
                          }}
                          className="flex h-[26px] cursor-pointer items-center gap-1.5 rounded-[4px] px-3 text-[11.5px] font-medium transition-opacity hover:opacity-90"
                          style={{
                            backgroundColor: isCurrentIcon ? hexWithAlpha('#68B09A', 0.14) : palette.accent,
                            color: isCurrentIcon ? '#68B09A' : palette.bg,
                            border: isCurrentIcon ? `1px solid ${hexWithAlpha('#68B09A', 0.35)}` : undefined,
                          }}
                        >
                          <Check className="h-3 w-3" />
                          {isCurrentIcon ? 'Active File Icon Theme' : 'Set File Icon Theme'}
                        </button>
                      );
                    })()}
                  <button
                    type="button"
                    onClick={() => onUninstallVsx(selectedThemeExt.id, selectedThemeExt.displayName)}
                    className="flex h-[26px] cursor-pointer items-center gap-1.5 rounded-[4px] px-2.5 text-[11.5px] font-medium hover:bg-[var(--mf-hover)]"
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
                  onClick={() => onInstallVsx(selectedThemeExt)}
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

        {selectedThemeVariants.length === 0 &&
          /icon/i.test(`${selectedThemeExt.name} ${selectedThemeExt.displayName}`) && (() => {
            const isExtInstalled = installedVsxExts.some((e) => e.id === selectedThemeExt.id);
            const previewThemeId = isExtInstalled
              ? makeExtensionIconThemeId(selectedThemeExt.id)
              : (`ext:${selectedThemeExt.id}` as FileIconThemeId);
            const allIcons = getAllIconThemes();
            const sampleFolders = [
              { name: 'src', open: true },
              { name: 'components', open: false },
              { name: 'hooks', open: false },
              { name: 'tests', open: false },
            ];
            const sampleFiles = [
              'App.tsx',
              'main.py',
              'styles.css',
              'package.json',
              'Cargo.toml',
              'README.md',
              'query.sql',
              '.env',
            ];
            return (
              <div className="space-y-3">
                <div
                  className="overflow-hidden rounded-[6px]"
                  style={{
                    backgroundColor: palette.sidebarBg,
                    border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                  }}
                >
                  <div
                    className="flex items-center justify-between px-3 py-1.5 text-[10.5px]"
                    style={{
                      borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.25)}`,
                      color: palette.muted,
                    }}
                  >
                    <span className="font-medium">File Icon Preview — {selectedThemeExt.displayName}</span>
                    <span>{activeIconTheme === previewThemeId ? 'Active' : 'Preview'}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 p-3 sm:grid-cols-4">
                    {sampleFolders.map((f) => (
                      <div key={f.name} className="flex items-center gap-1.5 text-[11.5px]" style={{ color: palette.text }}>
                        <FolderTypeIcon
                          name={f.name}
                          isOpen={f.open}
                          theme={previewThemeId}
                          fallbackColor={palette.highlight}
                          mutedColor={palette.muted}
                          size={15}
                        />
                        <span className="truncate">{f.name}/</span>
                      </div>
                    ))}
                    {sampleFiles.map((file) => (
                      <div key={file} className="flex items-center gap-1.5 text-[11.5px]" style={{ color: hexWithAlpha(palette.text, 0.88) }}>
                        <FileTypeIcon
                          name={file}
                          theme={previewThemeId}
                          mutedColor={palette.muted}
                          size={15}
                        />
                        <span className="truncate">{file}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {isExtInstalled && (
                  <div className="space-y-1.5">
                    <div className="text-[10.5px] font-medium" style={{ color: palette.muted }}>
                      Switch File Icon Theme
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {allIcons.map((entry) => {
                        const isActive = activeIconTheme === entry.id;
                        return (
                          <button
                            key={entry.id}
                            type="button"
                            onClick={() => {
                              setActiveIconTheme(entry.id, { recordHistory: true });
                              setActiveIconThemeState(entry.id);
                              onStatusToast?.(`File Icon Theme: ${entry.label}`);
                            }}
                            className="flex cursor-pointer items-center gap-1.5 rounded-[4px] px-2.5 py-1 text-[11px] transition-colors"
                            style={{
                              backgroundColor: isActive
                                ? hexWithAlpha(palette.accent, 0.14)
                                : hexWithAlpha(palette.surface, 0.45),
                              border: `1px solid ${isActive ? hexWithAlpha(palette.accent, 0.5) : hexWithAlpha(palette.border, 0.28)}`,
                              color: isActive ? palette.text : hexWithAlpha(palette.text, 0.85),
                            }}
                          >
                            <FolderTypeIcon
                              name="src"
                              isOpen={false}
                              theme={entry.id}
                              fallbackColor={palette.highlight}
                              mutedColor={palette.muted}
                              size={13}
                            />
                            <span className="truncate">{entry.label}</span>
                            {isActive && <Check className="h-3 w-3 shrink-0" style={{ color: palette.accent }} />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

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

        <div className="space-y-2.5 pt-4" style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.22)}` }}>
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium" style={{ color: palette.muted }}>Overview</span>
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
    );
  }

  if (selectedPlugin) {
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
                    className="flex h-[26px] cursor-pointer items-center gap-1.5 rounded-[4px] px-2.5 text-[11.5px] font-medium hover:bg-[var(--mf-hover)]"
                    style={{ border: `1px solid ${hexWithAlpha(palette.border, 0.38)}`, color: palette.text }}
                  >
                    <Power className="h-3 w-3" />
                    {isDis ? 'Enable' : 'Disable'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onUninstallPlugin(selectedPlugin)}
                    className="flex h-[26px] cursor-pointer items-center gap-1.5 rounded-[4px] px-2.5 text-[11.5px] font-medium hover:bg-[var(--mf-hover)]"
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
            <div className="text-[11px] font-medium" style={{ color: palette.muted }}>What it enables</div>
            <p className="text-xs leading-relaxed" style={{ color: hexWithAlpha(palette.text, 0.85) }}>
              {selectedPlugin.effectSummary}
            </p>
          </div>
        )}

        {selectedPlugin.luaSnippet && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium" style={{ color: palette.muted }}>init.lua Snippet</span>
              <button
                type="button"
                onClick={() => onCopyLuaSnippet(selectedPlugin.luaSnippet)}
                className="flex cursor-pointer items-center gap-1 rounded-[3px] px-2 py-0.5 text-[11px] hover:bg-[var(--mf-hover)]"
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
  }

  return null;
});
MarketplaceDetailPane.displayName = 'MarketplaceDetailPane';
