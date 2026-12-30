/**
 * @file src/features/marketplace/openVsxThemes.ts
 * @description Live Open VSX Registry client, zero-dependency `.vsix` (ZIP) extractor
 * using Web `DecompressionStream('deflate-raw')`, VS Code Color Theme JSON → MindForge
 * `ThemePalette` adapter, and offline AppData persistence for installed themes.
 * @calledBy
 *  - src/features/marketplace/OpenVsxThemesPanel.tsx
 *  - src/data/themes.ts (getThemePalette)
 * @collaborators
 *  - src/utils/vscodeImport.ts (stripJsonComments)
 *  - src/types.ts (ThemePalette)
 */
import { getAppConfig, setAppConfig } from '../../utils/appConfigStore';
import { ThemePalette } from '../../types';
import {
  getActiveIconTheme,
  makeExtensionIconThemeId,
  restorePreviousIconThemeAfterUninstall,
  setActiveIconTheme,
} from '../explorer/iconThemeStore';

/** Strips JSONC comments (`// ...`, `/* ... *\/`) and trailing commas without circular imports. */
function stripJsonComments(input: string): string {
  let out = '';
  let inString = false;
  let escape = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];
    if (inString) {
      out += ch;
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '/' && next === '/') {
      while (i < input.length && input[i] !== '\n') i++;
      if (i < input.length) out += '\n';
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) i++;
      i++;
    } else {
      out += ch;
    }
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

export interface OpenVsxThemeExtension {
  id: string;
  namespace: string;
  name: string;
  displayName: string;
  description: string;
  version: string;
  downloadCount: number;
  averageRating: number | null;
  iconUrl: string | null;
  downloadUrl: string | null;
  homepage: string | null;
}

export interface InstalledOpenVsxTheme {
  id: string; // e.g. "openvsx:enkia.tokyo-night::Tokyo Night"
  extensionId: string; // e.g. "enkia.tokyo-night"
  extensionName: string;
  publisher: string;
  label: string;
  uiTheme: 'vs-dark' | 'vs' | 'hc-black' | 'hc-light';
  palette: ThemePalette;
  installedAt: string;
}

export interface InstalledOpenVsxExtension {
  id: string;
  namespace: string;
  name: string;
  displayName: string;
  description: string;
  version: string;
  downloadCount: number;
  iconUrl: string | null;
  homepage: string | null;
  kind: 'extension' | 'icon-theme';
  installedAt: string;
}

const STORAGE_KEY = 'mindforge_openvsx_themes_v1';
const EXT_STORAGE_KEY = 'mindforge_openvsx_extensions_v1';
const THEME_HISTORY_KEY = 'mindforge_theme_history_v1';
const MAX_THEME_HISTORY = 20;
const OPEN_VSX_API = 'https://open-vsx.org/api';

export const EXTENSIONS_CHANGED_EVENT = 'mindforge:extensions-changed';

export function notifyExtensionsChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(EXTENSIONS_CHANGED_EVENT));
  }
}

export function loadInstalledOpenVsxExtensions(): InstalledOpenVsxExtension[] {
  const parsed = getAppConfig<unknown>(EXT_STORAGE_KEY, []);
  return Array.isArray(parsed) ? (parsed as InstalledOpenVsxExtension[]) : [];
}

export function saveInstalledOpenVsxExtensions(exts: InstalledOpenVsxExtension[]): void {
  setAppConfig(EXT_STORAGE_KEY, exts);
}

function readThemeHistory(): string[] {
  const parsed = getAppConfig<unknown>(THEME_HISTORY_KEY, []);
  return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];
}

/** Records a previously active theme ID so uninstalling the current theme can restore it. */
export function recordThemeHistory(previousThemeId: string | null | undefined): void {
  if (!previousThemeId) return;
  const current = readThemeHistory().filter((id) => id !== previousThemeId);
  const next = [previousThemeId, ...current].slice(0, MAX_THEME_HISTORY);
  setAppConfig(THEME_HISTORY_KEY, next);
}

/**
 * Resolves the best fallback theme when an active Open VSX theme extension is uninstalled:
 * walks backwards through history for the most recent still-installed theme, or falls back
 * to the built-in default (`null` -> Tokyo Night).
 */
export function resolveFallbackThemeAfterUninstall(
  uninstalledExtId: string,
  remainingThemes: InstalledOpenVsxTheme[]
): { themeId: string | null; label: string; isDefault: boolean } {
  const remainingMap = new Map(remainingThemes.map((t) => [t.id, t]));
  const history = readThemeHistory();
  const prunedHistory = history.filter((id) => {
    if (id.startsWith(`openvsx:${uninstalledExtId}::`)) return false;
    return remainingMap.has(id);
  });
  setAppConfig(THEME_HISTORY_KEY, prunedHistory);

  for (const candidate of prunedHistory) {
    const found = remainingMap.get(candidate);
    if (found) {
      return { themeId: found.id, label: found.label, isDefault: false };
    }
  }
  return { themeId: null, label: 'Tokyo Night', isDefault: true };
}

export function removeInstalledOpenVsxGeneralExtension(extensionId: string): {
  extensions: InstalledOpenVsxExtension[];
  restoredIconTheme: string | null;
} {
  const current = loadInstalledOpenVsxExtensions();
  const removed = current.find((e) => e.id === extensionId);
  const next = current.filter((e) => e.id !== extensionId);
  saveInstalledOpenVsxExtensions(next);
  let restoredIconTheme: string | null = null;
  if (removed && (removed.kind === 'icon-theme' || /icon/i.test(`${removed.name} ${removed.displayName}`))) {
    const removedIconThemeId = makeExtensionIconThemeId(removed.id);
    if (getActiveIconTheme() === removedIconThemeId) {
      restoredIconTheme = restorePreviousIconThemeAfterUninstall(removed.id);
    }
  }
  notifyExtensionsChanged();
  return { extensions: next, restoredIconTheme };
}

/** Strips raw HTML tags from Open VSX READMEs so MarkdownRenderer never shows raw `<p>`, `<img>`, `<div>`, etc. */
export function sanitizeReadmeHtml(raw: string): string {
  return raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<picture[\s\S]*?<\/picture>/gi, '')
    .replace(/<img\b[^>]*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n---\n')
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl: string, txt: string) => `\n${'#'.repeat(Number(lvl))} ${txt.replace(/<[^>]+>/g, '').trim()}\n`)
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, txt: string) => {
      const clean = txt.replace(/<[^>]+>/g, '').trim();
      return clean ? `[${clean}](${href})` : '';
    })
    .replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '**$1**')
    .replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, '*$1*')
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, '- $1\n')
    .replace(/<\/?(?:p|div|span|section|header|footer|center|table|thead|tbody|tr|td|th|ul|ol|details|summary|blockquote|sup|sub|small|font|kbd|figure|figcaption|dl|dt|dd)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function loadInstalledOpenVsxThemes(): InstalledOpenVsxTheme[] {
  const parsed = getAppConfig<unknown>(STORAGE_KEY, []);
  return Array.isArray(parsed) ? (parsed as InstalledOpenVsxTheme[]) : [];
}

export function saveInstalledOpenVsxThemes(themes: InstalledOpenVsxTheme[]): void {
  setAppConfig(STORAGE_KEY, themes);
}

export function getInstalledOpenVsxThemeById(themeId: string | null | undefined): InstalledOpenVsxTheme | null {
  if (!themeId) return null;
  return loadInstalledOpenVsxThemes().find((t) => t.id === themeId) ?? null;
}

export function removeInstalledOpenVsxExtension(extensionId: string): InstalledOpenVsxTheme[] {
  const next = loadInstalledOpenVsxThemes().filter((t) => t.extensionId !== extensionId);
  saveInstalledOpenVsxThemes(next);
  notifyExtensionsChanged();
  return next;
}

function normalizeHex(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return `#${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`.toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `#${clean}`.toUpperCase();
  }
  if (/^[0-9a-fA-F]{8}$/.test(clean)) {
    return `#${clean.slice(0, 6)}`.toUpperCase();
  }
  return null;
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function shiftHex(hex: string, delta: number): string {
  const clean = hex.replace('#', '');
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  const r = parseInt(clean.slice(0, 2), 16) + delta;
  const g = parseInt(clean.slice(2, 4), 16) + delta;
  const b = parseInt(clean.slice(4, 6), 16) + delta;
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`.toUpperCase();
}

function findTokenColor(
  tokenColors: Array<{ scope?: string | string[]; settings?: { foreground?: string } }>,
  patterns: string[]
): string | null {
  for (const pat of patterns) {
    for (const rule of tokenColors) {
      const fg = normalizeHex(rule.settings?.foreground);
      if (!fg || !rule.scope) continue;
      const scopes = Array.isArray(rule.scope) ? rule.scope : rule.scope.split(',');
      if (scopes.some((s) => s.trim().toLowerCase().includes(pat))) {
        return fg;
      }
    }
  }
  return null;
}

interface RawVsCodeThemeDoc {
  include?: string;
  type?: 'dark' | 'light' | 'hc' | 'hcLight';
  colors?: Record<string, string>;
  tokenColors?: Array<{ scope?: string | string[]; settings?: { foreground?: string } }>;
}

function lookupZipEntryCaseInsensitive(entries: Map<string, string>, zipKey: string): string | undefined {
  const direct = entries.get(zipKey);
  if (direct !== undefined) return direct;
  const low = zipKey.toLowerCase();
  for (const [k, v] of entries.entries()) {
    if (k.toLowerCase() === low) return v;
  }
  return undefined;
}

function joinZipRelativePath(baseZipKey: string, relInclude: string): string {
  const baseParts = baseZipKey.split('/').slice(0, -1);
  const relParts = relInclude.replace(/\\/g, '/').split('/');
  for (const part of relParts) {
    if (!part || part === '.') continue;
    if (part === '..') baseParts.pop();
    else baseParts.push(part);
  }
  return baseParts.join('/');
}

/**
 * Recursively resolves VS Code `"include": "./base-theme.json"` chains inside a `.vsix`
 * so themes like Dracula, One Dark Pro, GitHub Dark, and Ayu inherit every base color accurately.
 */
export function resolveVsCodeThemeWithIncludes(
  zipKey: string,
  entries: Map<string, string>,
  depth = 0
): RawVsCodeThemeDoc {
  if (depth > 5) return {};
  const raw = lookupZipEntryCaseInsensitive(entries, zipKey);
  if (!raw) return {};
  const doc = JSON.parse(stripJsonComments(raw)) as RawVsCodeThemeDoc;
  if (!doc.include) return doc;

  const parentKey = joinZipRelativePath(zipKey, doc.include);
  const parentDoc = resolveVsCodeThemeWithIncludes(parentKey, entries, depth + 1);
  return {
    type: doc.type ?? parentDoc.type,
    colors: { ...(parentDoc.colors ?? {}), ...(doc.colors ?? {}) },
    tokenColors: [...(parentDoc.tokenColors ?? []), ...(doc.tokenColors ?? [])],
  };
}

function ensureReadableContrast(bgHex: string, textHex: string, isLight: boolean): string {
  const diff = Math.abs(hexLuminance(bgHex) - hexLuminance(textHex));
  if (diff >= 0.25) return textHex;
  return isLight ? '#1B2028' : '#E2E8F0';
}

/**
 * Converts a standard VS Code TextMate color theme JSON (or pre-merged include doc)
 * into a MindForge `ThemePalette` with contrast-safe foreground & surface guarantees.
 */
export function convertVsCodeThemeJson(
  rawJsonOrDoc: string | RawVsCodeThemeDoc,
  label: string,
  uiTheme: 'vs-dark' | 'vs' | 'hc-black' | 'hc-light' = 'vs-dark'
): ThemePalette {
  const parsed: RawVsCodeThemeDoc =
    typeof rawJsonOrDoc === 'string'
      ? (JSON.parse(stripJsonComments(rawJsonOrDoc)) as RawVsCodeThemeDoc)
      : rawJsonOrDoc;
  const colors = parsed.colors ?? {};
  const tokens = Array.isArray(parsed.tokenColors) ? parsed.tokenColors : [];

  const defaultLight =
    uiTheme === 'vs' || uiTheme === 'hc-light' || parsed.type === 'light' || parsed.type === 'hcLight';
  const bg =
    normalizeHex(colors['editor.background']) ??
    normalizeHex(colors['sideBar.background']) ??
    normalizeHex(colors['terminal.background']) ??
    normalizeHex(colors['panel.background']) ??
    (defaultLight ? '#F8F9FB' : '#141622');

  const isLight = hexLuminance(bg) > 0.55;

  const sidebarBg =
    normalizeHex(colors['sideBar.background']) ??
    normalizeHex(colors['activityBar.background']) ??
    shiftHex(bg, isLight ? -6 : -5);

  const surface =
    normalizeHex(colors['editorWidget.background']) ??
    normalizeHex(colors['dropdown.background']) ??
    normalizeHex(colors['tab.inactiveBackground']) ??
    shiftHex(bg, isLight ? -10 : 9);

  const border =
    normalizeHex(colors['panel.border']) ??
    normalizeHex(colors['sideBar.border']) ??
    normalizeHex(colors['editorGroup.border']) ??
    normalizeHex(colors['contrastBorder']) ??
    shiftHex(bg, isLight ? -24 : 24);

  const rawText =
    normalizeHex(colors['editor.foreground']) ??
    normalizeHex(colors['foreground']) ??
    (isLight ? '#1E232B' : '#DCE2EE');
  const text = ensureReadableContrast(bg, rawText, isLight);

  const muted =
    normalizeHex(colors['descriptionForeground']) ??
    normalizeHex(colors['editorLineNumber.foreground']) ??
    findTokenColor(tokens, ['comment']) ??
    (isLight ? '#64748B' : '#8592AD');

  const accent =
    normalizeHex(colors['activityBarBadge.background']) ??
    normalizeHex(colors['button.background']) ??
    normalizeHex(colors['focusBorder']) ??
    normalizeHex(colors['textLink.foreground']) ??
    findTokenColor(tokens, ['keyword', 'entity.name.function', 'support.function']) ??
    (isLight ? '#2563EB' : '#7AA2F7');

  const highlight =
    findTokenColor(tokens, ['entity.name.function', 'string', 'entity.name.type', 'keyword']) ??
    accent;

  return {
    kind: isLight ? 'white' : 'tokyonight',
    name: label.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
    displayName: label,
    isLight,
    bg,
    sidebarBg,
    surface,
    border,
    text,
    muted,
    accent,
    highlight,
  };
}

/**
 * Pure Web API `.vsix` (ZIP) reader using `DecompressionStream('deflate-raw')`.
 * Zero external dependencies — works identically in Tauri WebView2 and browsers.
 */
async function extractZipTextEntries(
  buffer: ArrayBuffer,
  predicate: (entryName: string) => boolean
): Promise<Map<string, string>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const decoder = new TextDecoder('utf-8');

  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) throw new Error('Invalid .vsix archive (ZIP header not found)');

  const entryCount = view.getUint16(eocdOffset + 10, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);
  const results = new Map<string, string>();

  for (let i = 0; i < entryCount; i++) {
    if (cdOffset + 46 > bytes.length || view.getUint32(cdOffset, true) !== 0x02014b50) break;
    const method = view.getUint16(cdOffset + 10, true);
    const compSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);

    const name = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (!predicate(name)) continue;

    // Local file header
    if (localHeaderOffset + 30 > bytes.length) continue;
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compSlice = bytes.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      results.set(name, decoder.decode(compSlice));
    } else if (method === 8) {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      void writer.write(new Uint8Array(compSlice));
      void writer.close();
      const rawBuf = await new Response(ds.readable).arrayBuffer();
      results.set(name, decoder.decode(rawBuf));
    }
  }
  return results;
}

async function fetchWithProxyFallback(url: string, signal?: AbortSignal): Promise<Response> {
  try {
    const direct = await fetch(url, { signal });
    if (direct.ok) return direct;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    // Fall through to local proxy if available in dev/web mode
  }
  return fetch(`/api/openvsx/proxy?url=${encodeURIComponent(url)}`, { signal });
}

export type OpenVsxSortBy = 'downloadCount' | 'averageRating' | 'timestamp';

export interface OpenVsxSearchPage {
  extensions: OpenVsxThemeExtension[];
  totalSize: number;
  offset: number;
  hasMore: boolean;
}

const SEARCH_CACHE_TTL_MS = 5 * 60 * 1000;
const searchPageCache = new Map<string, { expiresAt: number; page: OpenVsxSearchPage }>();

export interface OpenVsxExtensionDetails {
  id: string;
  description: string;
  version: string;
  license: string | null;
  repository: string | null;
  homepage: string | null;
  timestamp: string | null;
  verified: boolean;
  reviewCount: number;
  tags: string[];
  categories: string[];
  readme: string | null;
}

const detailsCache = new Map<string, { expiresAt: number; details: OpenVsxExtensionDetails }>();

/**
 * Fetches rich metadata + README markdown for an Open VSX extension when selected
 * in the Marketplace detail pane (cached in memory for 10 minutes).
 */
export async function fetchOpenVsxExtensionDetails(
  namespace: string,
  name: string,
  signal?: AbortSignal
): Promise<OpenVsxExtensionDetails> {
  const id = `${namespace}.${name}`;
  const cached = detailsCache.get(id);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.details;
  }

  const res = await fetchWithProxyFallback(
    `${OPEN_VSX_API}/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`,
    signal
  );
  if (!res.ok) throw new Error(`Failed to fetch details (HTTP ${res.status})`);
  const data = (await res.json()) as {
    description?: string;
    version?: string;
    license?: string;
    repository?: string;
    homepage?: string;
    timestamp?: string;
    verified?: boolean;
    reviewCount?: number;
    tags?: string[];
    categories?: string[];
    files?: { readme?: string };
  };

  let readme: string | null = null;
  if (data.files?.readme) {
    try {
      const rRes = await fetchWithProxyFallback(data.files.readme, signal);
      if (rRes.ok) {
        const text = await rRes.text();
        readme = sanitizeReadmeHtml(text.slice(0, 14000));
      }
    } catch {
      // README fetch is optional; never block detail metadata
    }
  }

  const details: OpenVsxExtensionDetails = {
    id,
    description: data.description || '',
    version: data.version || 'latest',
    license: data.license || null,
    repository: data.repository || null,
    homepage: data.homepage || null,
    timestamp: data.timestamp || null,
    verified: Boolean(data.verified),
    reviewCount: typeof data.reviewCount === 'number' ? data.reviewCount : 0,
    tags: Array.isArray(data.tags) ? data.tags.slice(0, 12) : [],
    categories: Array.isArray(data.categories) ? data.categories.slice(0, 6) : [],
    readme,
  };

  detailsCache.set(id, { expiresAt: Date.now() + 10 * 60 * 1000, details });
  return details;
}

export function clearOpenVsxSearchCache(): void {
  searchPageCache.clear();
  detailsCache.clear();
}

function isLikelyIconOnlyPack(ext: { name: string; displayName?: string; description?: string }): boolean {
  const hay = `${ext.name} ${ext.displayName ?? ''}`.toLowerCase();
  const hasColorWord = /\b(color\s*theme|colour\s*theme|syntax\s*theme)\b/i.test(
    `${ext.displayName ?? ''} ${ext.description ?? ''}`
  );
  if (hasColorWord) return false;
  return /\b(icon[\s-]*theme|file[\s-]*icons?|product[\s-]*icons?|vscode[\s-]*icons?|material[\s-]*icon|fluent[\s-]*icons?|symbols?[\s-]*icon)\b/i.test(
    hay
  );
}

export async function searchOpenVsxThemes(
  query: string,
  size = 50,
  offset = 0,
  signal?: AbortSignal,
  sortBy: OpenVsxSortBy = 'downloadCount',
  category?: string
): Promise<OpenVsxSearchPage> {
  const cleanQuery = query.trim();
  const effectiveCategory = category ?? (cleanQuery ? '' : 'Themes');
  const cacheKey = `${effectiveCategory}::${sortBy}::${size}::${offset}::${cleanQuery.toLowerCase()}`;
  const cached = searchPageCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.page;
  }

  const params = new URLSearchParams({
    size: String(size),
    offset: String(offset),
    sortBy,
    sortOrder: 'desc',
  });
  if (effectiveCategory) params.set('category', effectiveCategory);
  if (cleanQuery) params.set('query', cleanQuery);

  const url = `${OPEN_VSX_API}/-/search?${params.toString()}`;
  const res = await fetchWithProxyFallback(url, signal);
  if (!res.ok) throw new Error(`Open VSX search failed (HTTP ${res.status})`);

  const data = (await res.json()) as {
    totalSize?: number;
    offset?: number;
    extensions?: Array<{
      namespace: string;
      name: string;
      displayName?: string;
      description?: string;
      version?: string;
      downloadCount?: number;
      averageRating?: number;
      files?: { icon?: string; download?: string };
      homepage?: string;
    }>;
  };

  const rawList = data.extensions ?? [];
  const filtered = effectiveCategory === 'Themes' ? rawList.filter((ext) => !isLikelyIconOnlyPack(ext)) : rawList;
  const extensions: OpenVsxThemeExtension[] = filtered
    .map((ext) => ({
      id: `${ext.namespace}.${ext.name}`,
      namespace: ext.namespace,
      name: ext.name,
      displayName: ext.displayName || ext.name,
      description: ext.description || 'VS Code extension from Open VSX Registry',
      version: ext.version || 'latest',
      downloadCount: ext.downloadCount ?? 0,
      averageRating: typeof ext.averageRating === 'number' ? ext.averageRating : null,
      iconUrl: ext.files?.icon ?? null,
      downloadUrl: ext.files?.download ?? null,
      homepage: ext.homepage ?? null,
    }));

  const totalSize = typeof data.totalSize === 'number' ? data.totalSize : offset + rawList.length;
  const nextOffset = offset + rawList.length;

  const page: OpenVsxSearchPage = {
    extensions,
    totalSize,
    offset: nextOffset,
    hasMore: rawList.length > 0 && nextOffset < totalSize,
  };
  searchPageCache.set(cacheKey, { expiresAt: Date.now() + SEARCH_CACHE_TTL_MS, page });
  return page;
}

/**
 * Downloads a real `.vsix` theme package from Open VSX, extracts all contributed
 * VS Code color themes, converts them to MindForge palettes, and caches them offline.
 */
export async function installOpenVsxThemeExtension(
  ext: OpenVsxThemeExtension
): Promise<InstalledOpenVsxTheme[]> {
  let downloadUrl = ext.downloadUrl;
  if (!downloadUrl) {
    const metaRes = await fetchWithProxyFallback(`${OPEN_VSX_API}/${ext.namespace}/${ext.name}`);
    if (!metaRes.ok) throw new Error(`Could not fetch extension metadata (${metaRes.status})`);
    const meta = (await metaRes.json()) as { files?: { download?: string } };
    downloadUrl = meta.files?.download ?? null;
  }
  if (!downloadUrl) throw new Error('This extension does not provide a downloadable .vsix package');

  const vsixRes = await fetchWithProxyFallback(downloadUrl);
  if (!vsixRes.ok) throw new Error(`Failed to download .vsix (HTTP ${vsixRes.status})`);
  const buffer = await vsixRes.arrayBuffer();

  const entries = await extractZipTextEntries(buffer, (name) => {
    const low = name.toLowerCase();
    return (
      low === 'extension/package.json' ||
      (low.startsWith('extension/') && (low.endsWith('.json') || low.endsWith('.jsonc')))
    );
  });

  const pkgText = entries.get('extension/package.json');
  if (!pkgText) throw new Error('No extension/package.json found inside .vsix');

  const pkg = JSON.parse(stripJsonComments(pkgText)) as {
    contributes?: {
      themes?: Array<{ id?: string; label?: string; uiTheme?: string; path?: string }>;
      iconThemes?: unknown[];
      productIconThemes?: unknown[];
    };
  };

  const themeDefs = pkg.contributes?.themes ?? [];
  if (themeDefs.length === 0) {
    const isIconPack =
      (pkg.contributes?.iconThemes?.length ?? 0) > 0 ||
      (pkg.contributes?.productIconThemes?.length ?? 0) > 0 ||
      /icon/i.test(`${ext.name} ${ext.displayName}`);
    // Save as a general Open VSX extension (or icon theme) BEFORE activating so getActiveIconTheme validates it.
    const existingExts = loadInstalledOpenVsxExtensions().filter((e) => e.id !== ext.id);
    saveInstalledOpenVsxExtensions([
      {
        id: ext.id,
        namespace: ext.namespace,
        name: ext.name,
        displayName: ext.displayName,
        description: ext.description,
        version: ext.version,
        downloadCount: ext.downloadCount,
        iconUrl: ext.iconUrl,
        homepage: ext.homepage,
        kind: isIconPack ? 'icon-theme' : 'extension',
        installedAt: new Date().toISOString(),
      },
      ...existingExts,
    ]);
    if (isIconPack) {
      setActiveIconTheme(makeExtensionIconThemeId(ext.id), { recordHistory: true });
    }
    notifyExtensionsChanged();
    return [];
  }

  const installedAt = new Date().toISOString();
  const newlyInstalled: InstalledOpenVsxTheme[] = [];

  for (const def of themeDefs) {
    if (!def.path) continue;
    const rel = def.path.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
    const zipKey = `extension/${rel}`;
    if (!lookupZipEntryCaseInsensitive(entries, zipKey)) continue;

    const label = def.label || def.id || ext.displayName;
    const uiTheme =
      def.uiTheme === 'vs' || def.uiTheme === 'hc-light' || def.uiTheme === 'hc-black'
        ? def.uiTheme
        : 'vs-dark';

    try {
      const mergedDoc = resolveVsCodeThemeWithIncludes(zipKey, entries);
      const palette = convertVsCodeThemeJson(mergedDoc, label, uiTheme);
      newlyInstalled.push({
        id: `openvsx:${ext.id}::${label}`,
        extensionId: ext.id,
        extensionName: ext.displayName,
        publisher: ext.namespace,
        label,
        uiTheme,
        palette,
        installedAt,
      });
    } catch {
      // Skip malformed variant and continue with remaining themes in the pack
    }
  }

  if (newlyInstalled.length === 0) {
    throw new Error('Could not parse any color theme JSON files from this .vsix');
  }

  const existing = loadInstalledOpenVsxThemes().filter((t) => t.extensionId !== ext.id);
  const merged = [...newlyInstalled, ...existing];
  saveInstalledOpenVsxThemes(merged);
  notifyExtensionsChanged();
  return newlyInstalled;
}
