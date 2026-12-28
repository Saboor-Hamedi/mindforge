/**
 * @file src/features/editor/components/LivePreviewPane.tsx
 * @description Sandboxed, auto-reloading HTML/CSS/JS live preview panel powered by
 * the Live Server extension. Supports in-place CSS hot-swapping (keeps scroll & JS state)
 * and a collapsible Console & Runtime Error drawer using validated postMessage telemetry.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Monitor, RefreshCw, Smartphone, Terminal, Trash2, X } from 'lucide-react';
import { FileWithPath, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';

interface LivePreviewPaneProps {
  file: FileWithPath;
  files: FileWithPath[];
  palette: ThemePalette;
  onClose: () => void;
}

interface ConsoleEntry {
  id: number;
  level: 'log' | 'warn' | 'error';
  text: string;
  time: string;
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

const LIVE_SHIM_SCRIPT = `<script data-mf-live-shim="1">(function(){
  var send = function(level, args){
    try {
      var parts = [];
      for (var i = 0; i < args.length; i++) {
        var v = args[i];
        if (typeof v === 'string') parts.push(v);
        else { try { parts.push(JSON.stringify(v)); } catch(_e) { parts.push(String(v)); } }
      }
      parent.postMessage({ source: 'mf-live-preview', type: 'console', level: level, text: parts.join(' ').slice(0, 800) }, '*');
    } catch(err){
      if (typeof console !== 'undefined' && console.debug) console.debug('Live preview bridge skipped message:', err);
    }
  };
  ['log','warn','error'].forEach(function(lvl){
    var orig = console[lvl];
    console[lvl] = function(){
      send(lvl, arguments);
      if (orig) orig.apply(console, arguments);
    };
  });
  window.addEventListener('error', function(e){
    send('error', [e.message || 'Runtime error', e.lineno ? '(line ' + e.lineno + ')' : '']);
  });
  window.addEventListener('unhandledrejection', function(e){
    send('error', ['Unhandled promise rejection:', e.reason && e.reason.message ? e.reason.message : String(e.reason)]);
  });
  window.addEventListener('message', function(e){
    var d = e.data;
    if (!d || d.source !== 'mf-live-host' || d.type !== 'css-hotswap' || !Array.isArray(d.sheets)) return;
    d.sheets.forEach(function(s){
      if (!s || typeof s.href !== 'string' || typeof s.css !== 'string') return;
      var el = document.querySelector('style[data-live-src="' + s.href.replace(/"/g, '\\"') + '"]');
      if (el) el.textContent = s.css;
    });
  });
})();<\/script>`;

function buildPreviewBundle(htmlFile: FileWithPath, files: FileWithPath[]): {
  html: string;
  structuralKey: string;
  cssSheets: Array<{ href: string; css: string }>;
} {
  const lookup = new Map<string, string>();
  for (const f of files) {
    lookup.set(f.path.replace(/^\/+/, '').toLowerCase(), f.content);
  }

  const cssSheets: Array<{ href: string; css: string }> = [];
  let doc = htmlFile.content;

  // Replace local <link rel="stylesheet"> with identifiable <style data-live-src="..."> for hot-swapping
  doc = doc.replace(
    /<link\b([^>]*?)href=["']([^"']+)["']([^>]*?)\/?>/gi,
    (full, before: string, href: string, after: string) => {
      if (!/rel=["']?stylesheet["']?/i.test(before + ' ' + after)) return full;
      if (!isLocalAssetUrl(href)) return full;
      const target = lookup.get(normalizeRelPath(htmlFile.path, href));
      if (target === undefined) return full;
      cssSheets.push({ href, css: target });
      return `<style data-live-src="${href.replace(/"/g, '&quot;')}">\n${target}\n</style>`;
    }
  );

  // Structural key excludes CSS bodies so pure CSS edits hot-swap without reloading the iframe
  const structuralBody = htmlFile.content;
  const scriptParts: string[] = [];

  doc = doc.replace(
    /<script\b([^>]*?)src=["']([^"']+)["']([^>]*?)><\/script>/gi,
    (full, _before: string, src: string) => {
      if (!isLocalAssetUrl(src)) return full;
      const target = lookup.get(normalizeRelPath(htmlFile.path, src));
      if (target === undefined) return full;
      scriptParts.push(`${src}:${target.length}:${target}`);
      const safeJs = target.replace(/<\/script/gi, '<\\/script');
      return `<script data-live-src="${src.replace(/"/g, '&quot;')}">\n${safeJs}\n</script>`;
    }
  );

  // Inject sandboxed console & CSS hot-swap shim cleanly right before </head> or at the top
  if (/<\/head>/i.test(doc)) {
    doc = doc.replace(/<\/head>/i, `${LIVE_SHIM_SCRIPT}\n</head>`);
  } else {
    doc = `${LIVE_SHIM_SCRIPT}\n${doc}`;
  }

  return {
    html: doc,
    structuralKey: `${structuralBody}\n__SCRIPTS__\n${scriptParts.join('|')}`,
    cssSheets,
  };
}

export const LivePreviewPane: React.FC<LivePreviewPaneProps> = ({
  file,
  files,
  palette,
  onClose,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const msgSeqRef = useRef(0);
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [logs, setLogs] = useState<ConsoleEntry[]>([]);

  const bundle = useMemo(() => buildPreviewBundle(file, files), [file, files]);
  const [renderedSrcDoc, setRenderedSrcDoc] = useState(bundle.html);
  const lastStructuralKeyRef = useRef(bundle.structuralKey);

  // Debounced reload on HTML/JS changes; instant zero-reload CSS hot-swap when only stylesheets change
  useEffect(() => {
    const isStructuralChange = bundle.structuralKey !== lastStructuralKeyRef.current;
    const timer = window.setTimeout(() => {
      if (isStructuralChange) {
        lastStructuralKeyRef.current = bundle.structuralKey;
        setRenderedSrcDoc(bundle.html);
      } else if (bundle.cssSheets.length > 0 && iframeRef.current?.contentWindow) {
        iframeRef.current.contentWindow.postMessage(
          { source: 'mf-live-host', type: 'css-hotswap', sheets: bundle.cssSheets },
          '*'
        );
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [bundle]);

  // Receive validated console messages from our own sandboxed iframe only
  useEffect(() => {
    const onMessage = (evt: MessageEvent) => {
      if (!iframeRef.current || evt.source !== iframeRef.current.contentWindow) return;
      const d = evt.data as { source?: string; type?: string; level?: string; text?: string } | null;
      if (!d || d.source !== 'mf-live-preview' || d.type !== 'console' || typeof d.text !== 'string') return;
      const level: ConsoleEntry['level'] =
        d.level === 'error' ? 'error' : d.level === 'warn' ? 'warn' : 'log';
      const now = new Date();
      const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
      setLogs((prev) => [
        ...prev.slice(-79),
        { id: ++msgSeqRef.current, level, text: d.text!.slice(0, 800), time },
      ]);
      if (level === 'error') setConsoleOpen(true);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const errorCount = logs.filter((l) => l.level === 'error').length;

  return (
    <div
      className="flex h-full min-h-0 w-[42%] max-w-[660px] min-w-[260px] shrink-0 flex-col overflow-hidden"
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
            onClick={() => setConsoleOpen((v) => !v)}
            title="Toggle Live Console"
            aria-label="Toggle Live Console"
            className="flex h-6 cursor-pointer items-center gap-1 rounded-[4px] px-1.5 text-[10px] transition-colors hover:bg-[var(--mf-hover-strong)]"
            style={{
              color: errorCount > 0 ? '#F87171' : consoleOpen ? palette.accent : palette.muted,
              backgroundColor: consoleOpen ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
            }}
          >
            <Terminal className="h-3 w-3" />
            {logs.length > 0 && <span className="tabular-nums">{logs.length}</span>}
          </button>
          <button
            type="button"
            onClick={() => setViewport('desktop')}
            title="Desktop width"
            aria-label="Desktop width"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--mf-hover-strong)]"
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
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--mf-hover-strong)]"
            style={{
              color: viewport === 'mobile' ? palette.accent : palette.muted,
              backgroundColor: viewport === 'mobile' ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
            }}
          >
            <Smartphone className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setRenderedSrcDoc(bundle.html);
              setReloadNonce((n) => n + 1);
            }}
            title="Reload preview"
            aria-label="Reload preview"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--mf-hover-strong)]"
            style={{ color: palette.muted }}
          >
            <RefreshCw className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Stop Live Preview"
            aria-label="Stop Live Preview"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] transition-colors hover:bg-[var(--mf-hover-strong)]"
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
          ref={iframeRef}
          key={`${file.id}-${reloadNonce}`}
          title={`Live preview of ${file.name}`}
          sandbox="allow-scripts"
          srcDoc={renderedSrcDoc}
          className="h-full border-0 bg-white transition-all duration-150"
          style={{
            width: viewport === 'mobile' ? '390px' : '100%',
            boxShadow: viewport === 'mobile' ? '0 0 24px rgba(0,0,0,0.28)' : 'none',
          }}
        />
      </div>

      {/* Collapsible Console & Runtime Error Drawer */}
      {consoleOpen && (
        <div
          className="flex max-h-40 min-h-[84px] shrink-0 flex-col overflow-hidden"
          style={{
            backgroundColor: palette.bg,
            borderTop: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
          }}
        >
          <div
            className="flex h-6 shrink-0 items-center justify-between px-2.5 text-[10px]"
            style={{
              borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
              color: palette.muted,
            }}
          >
            <span className="font-mono uppercase tracking-wider">Console</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setLogs([])}
                title="Clear console"
                className="flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 hover:bg-[var(--mf-hover-strong)]"
              >
                <Trash2 className="h-2.5 w-2.5" />
                <span>Clear</span>
              </button>
              <button
                type="button"
                onClick={() => setConsoleOpen(false)}
                title="Hide console"
                className="cursor-pointer rounded p-0.5 hover:bg-[var(--mf-hover-strong)]"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto px-2.5 py-1 font-mono text-[10.5px] leading-relaxed">
            {logs.length === 0 ? (
              <div className="py-1 opacity-55" style={{ color: palette.muted }}>
                No console output yet.
              </div>
            ) : (
              logs.map((entry) => (
                <div
                  key={entry.id}
                  className="flex gap-2 border-b border-[var(--mf-border-subtle)] py-0.5 last:border-b-0"
                  style={{
                    color:
                      entry.level === 'error'
                        ? '#F87171'
                        : entry.level === 'warn'
                        ? '#FBBF24'
                        : palette.text,
                  }}
                >
                  <span className="shrink-0 opacity-45">{entry.time}</span>
                  <span className="min-w-0 break-all">{entry.text}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
