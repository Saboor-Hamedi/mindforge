/**
 * @file src/features/editor/components/LivePreviewPane.tsx
 * @description Sandboxed, auto-reloading HTML/CSS/JS live preview panel powered by
 * the Live Server extension. Inlines sibling relative stylesheets and scripts from
 * the workspace so multi-file pages update seamlessly as you type.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Monitor, RefreshCw, Smartphone, X } from 'lucide-react';
import { FileWithPath, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';

interface LivePreviewPaneProps {
  file: FileWithPath;
  files: FileWithPath[];
  palette: ThemePalette;
  onClose: () => void;
}

function normalizeRelPath(basePath: string, ref: string): string {
  const cleanRef = ref.split('#')[0].split('?')[0].trim();
  const baseParts = basePath.split('/').slice(0, -1).filter(Boolean);
  const refParts = cleanRef.replace(/^\/+/, '').split('/');
  const combined = cleanRef.startsWith('/') ? refParts : [...baseParts, ...refParts];
  const resolved: string[] = [];
  for (const part of combined) {
    if (!part || part === '.') continue;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  }
  return resolved.join('/').toLowerCase();
}

function isLocalAssetUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  return !/^(?:https?:|data:|blob:|mailto:|tel:|\/\/|#)/i.test(trimmed);
}

function buildInlinePreviewDocument(htmlFile: FileWithPath, files: FileWithPath[]): string {
  const lookup = new Map<string, string>();
  for (const f of files) {
    lookup.set(f.path.replace(/^\/+/, '').toLowerCase(), f.content);
  }

  let doc = htmlFile.content;

  // Inline local <link rel="stylesheet" href="..."> tags safely
  doc = doc.replace(
    /<link\b([^>]*?)href=["']([^"']+)["']([^>]*?)\/?>/gi,
    (full, before: string, href: string, after: string) => {
      if (!/rel=["']?stylesheet["']?/i.test(before + ' ' + after)) return full;
      if (!isLocalAssetUrl(href)) return full;
      const target = lookup.get(normalizeRelPath(htmlFile.path, href));
      if (target === undefined) return full;
      return `<style data-live-src="${href.replace(/"/g, '&quot;')}">\n${target}\n</style>`;
    }
  );

  // Inline local <script src="..."></script> tags safely
  doc = doc.replace(
    /<script\b([^>]*?)src=["']([^"']+)["']([^>]*?)><\/script>/gi,
    (full, _before: string, src: string) => {
      if (!isLocalAssetUrl(src)) return full;
      const target = lookup.get(normalizeRelPath(htmlFile.path, src));
      if (target === undefined) return full;
      const safeJs = target.replace(/<\/script/gi, '<\\/script');
      return `<script data-live-src="${src.replace(/"/g, '&quot;')}">\n${safeJs}\n</script>`;
    }
  );

  return doc;
}

export const LivePreviewPane: React.FC<LivePreviewPaneProps> = ({
  file,
  files,
  palette,
  onClose,
}) => {
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [reloadNonce, setReloadNonce] = useState(0);

  // Compute raw document immediately so we can debounce only iframe reloads
  const rawDoc = useMemo(() => buildInlinePreviewDocument(file, files), [file, files]);
  const [debouncedDoc, setDebouncedDoc] = useState(rawDoc);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedDoc(rawDoc);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [rawDoc]);

  return (
    <div
      className="flex h-full min-h-0 w-[42%] max-w-[640px] min-w-[260px] shrink-0 flex-col overflow-hidden"
      style={{
        backgroundColor: palette.sidebarBg,
        borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
      }}
    >
      {/* Live Preview Header */}
      <div
        className="flex h-8 shrink-0 items-center justify-between gap-2 px-2.5 text-[11px]"
        style={{
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
          color: palette.text,
        }}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: '#34D399', boxShadow: '0 0 6px rgba(52,211,153,0.65)' }}
          />
          <span className="truncate font-medium">Live Preview</span>
          <span className="truncate font-mono text-[10px] opacity-55" style={{ color: palette.muted }}>
            {file.name}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => setViewport('desktop')}
            title="Desktop width"
            aria-label="Desktop width"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-white/8"
            style={{
              color: viewport === 'desktop' ? palette.accent : palette.muted,
              backgroundColor: viewport === 'desktop' ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
            }}
          >
            <Monitor className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setViewport('mobile')}
            title="Mobile width (390px)"
            aria-label="Mobile width"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-white/8"
            style={{
              color: viewport === 'mobile' ? palette.accent : palette.muted,
              backgroundColor: viewport === 'mobile' ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
            }}
          >
            <Smartphone className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            title="Reload preview"
            aria-label="Reload preview"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-white/8"
            style={{ color: palette.muted }}
          >
            <RefreshCw className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Stop Live Preview"
            aria-label="Stop Live Preview"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-white/8"
            style={{ color: palette.muted }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Sandboxed Live Frame (scripts allowed, same-origin isolated for security) */}
      <div
        className="flex min-h-0 flex-1 items-stretch justify-center overflow-auto"
        style={{ backgroundColor: viewport === 'mobile' ? hexWithAlpha(palette.bg, 0.9) : '#ffffff' }}
      >
        <iframe
          key={`${file.id}-${reloadNonce}`}
          title={`Live preview of ${file.name}`}
          sandbox="allow-scripts"
          srcDoc={debouncedDoc}
          className="h-full border-0 bg-white transition-all duration-150"
          style={{
            width: viewport === 'mobile' ? '390px' : '100%',
            boxShadow: viewport === 'mobile' ? '0 0 24px rgba(0,0,0,0.28)' : 'none',
          }}
        />
      </div>
    </div>
  );
};
