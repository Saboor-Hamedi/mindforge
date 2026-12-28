/**
 * @file src/features/marketplace/marketplaceShared.tsx
 * @description Shared types, formatters, monogram helpers, and resilient
 * ExtensionIcon badge used across MarketplaceView and its modular panes.
 */
import React, { useEffect, useState } from 'react';
import { PluginManifest } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { OpenVsxThemeExtension } from './openVsxThemes';
import { LspServerId } from '../lsp/lspRegistry';

export type SelectedItem =
  | { kind: 'plugin'; id: string }
  | { kind: 'theme'; ext: OpenVsxThemeExtension }
  | { kind: 'lsp'; id: LspServerId };

export const PAGE_SIZE = 50;

export function formatDownloads(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function getPluginMonogram(plugin: PluginManifest): { text: string; color: string } {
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
export const ExtensionIcon: React.FC<{
  url?: string | null;
  label: string;
  color: string;
  bg?: string;
  size: 'sm' | 'lg';
  borderColor?: string;
}> = React.memo(({ url, label, color, bg, size, borderColor }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [url]);
  const cls =
    size === 'lg'
      ? 'h-10 w-10 rounded-[5px] text-[13px]'
      : 'h-5 w-5 rounded-[3px] text-[8.5px]';
  if (url && !failed) {
    return (
      <img
        src={url}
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
});
ExtensionIcon.displayName = 'ExtensionIcon';
