/**
 * @file src/features/changelog/ReleaseNotesView.tsx
 * @description Renders Release Notes as a proper MindForge Markdown note preview tab
 * using the shared `MarkdownRenderer` (`src/utils/markdown.tsx`).
 * Fetches live markdown from `/api/changelog` (`brain/changelog.md`) with automatic
 * GitHub Releases fallback for packaged desktop builds.
 * @calledBy src/components/StudioMainSurface.tsx
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Eye, RefreshCw } from 'lucide-react';
import { FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { MarkdownRenderer } from '../../utils/markdown';
import { GITHUB_REPO } from '../updater/releaseClient';
import { openExternalUrl } from '../../utils/tauriBridge';

interface ReleaseEntry {
  version: string;
  date: string;
  markdown: string;
}

interface ReleaseNotesViewProps {
  palette: ThemePalette;
  fontFamily?: string;
  fontSize?: number;
  files?: FileWithPath[];
  onClose: () => void;
}

function parseChangelogSections(raw: string): ReleaseEntry[] {
  const lines = raw.split(/\r?\n/);
  const entries: ReleaseEntry[] = [];
  let current: { version: string; date: string; lines: string[] } | null = null;

  for (const line of lines) {
    const heading = line.match(/^##\s+(v?\d+\.\d+\.\d+)(?:\s*\(([^)]+)\))?/i);
    if (heading) {
      if (current) {
        entries.push({
          version: current.version,
          date: current.date,
          markdown: current.lines.join('\n').trim(),
        });
      }
      const ver = heading[1].startsWith('v') ? heading[1] : `v${heading[1]}`;
      const date = heading[2]?.trim() ?? '';
      current = {
        version: ver,
        date,
        lines: [`# MF IDE ${ver}${date ? ` — ${date}` : ''}`, ''],
      };
      continue;
    }
    if (current) {
      current.lines.push(line);
    }
  }
  if (current) {
    entries.push({
      version: current.version,
      date: current.date,
      markdown: current.lines.join('\n').trim(),
    });
  }
  return entries;
}

export const ReleaseNotesView: React.FC<ReleaseNotesViewProps> = ({
  palette,
  fontSize = 14,
  files = [],
  onClose,
}) => {
  const [rawMarkdown, setRawMarkdown] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [selectedVersion, setSelectedVersion] = useState<string>('all');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastGTimeRef = useRef(0);

  const loadChangelog = async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/changelog', { cache: 'no-store' });
      if (resp.ok) {
        const text = await resp.text();
        const lower = text.trimStart().toLowerCase();
        if (text.trim() && !lower.startsWith('<!doctype') && !lower.startsWith('<html')) {
          setRawMarkdown(text);
          return;
        }
      }
      // Fallback for packaged desktop builds without Express server: fetch live GitHub releases
      const ghResp = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=12`, {
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (ghResp.ok && (ghResp.headers.get('content-type') ?? '').includes('application/json')) {
        const list = (await ghResp.json()) as Array<{
          tag_name?: string;
          published_at?: string;
          body?: string;
        }>;
        const md = [
          '# MF IDE Release Notes',
          '',
          ...list.map(
            (r) =>
              `## ${r.tag_name ?? 'v1.0.0'} (${(r.published_at ?? '').slice(0, 10)})\n\n${(r.body ?? '').trim()}`
          ),
        ].join('\n\n');
        if (md.trim()) setRawMarkdown(md);
      }
    } catch {
      // ignore offline errors
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadChangelog();
  }, []);

  // Vim-style note reading navigation (j/k, Ctrl+D/Ctrl+U, gg/G, Escape to close)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        onClose();
        return;
      }
      const el = scrollRef.current;
      if (!el || e.metaKey || e.altKey) return;
      const lower = e.key.toLowerCase();
      if (e.ctrlKey && (lower === 'd' || lower === 'u')) {
        e.preventDefault();
        const half = Math.max(180, Math.round(el.clientHeight * 0.5));
        el.scrollBy({ top: lower === 'd' ? half : -half, behavior: 'smooth' });
        return;
      }
      if (e.ctrlKey) return;
      if (e.key === 'j') {
        e.preventDefault();
        el.scrollBy({ top: 72, behavior: 'smooth' });
      } else if (e.key === 'k') {
        e.preventDefault();
        el.scrollBy({ top: -72, behavior: 'smooth' });
      } else if (e.key === 'G') {
        e.preventDefault();
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      } else if (e.key === 'g') {
        const now = performance.now();
        if (now - lastGTimeRef.current < 450) {
          e.preventDefault();
          el.scrollTo({ top: 0, behavior: 'smooth' });
          lastGTimeRef.current = 0;
        } else {
          lastGTimeRef.current = now;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const releases = useMemo(() => parseChangelogSections(rawMarkdown), [rawMarkdown]);

  const activeRelease =
    selectedVersion === 'all'
      ? null
      : releases.find((r) => r.version === selectedVersion) ?? releases[0] ?? null;

  const previewMarkdown = useMemo(() => {
    if (activeRelease) return activeRelease.markdown;
    return rawMarkdown.trim();
  }, [activeRelease, rawMarkdown]);

  const githubUrl = activeRelease
    ? `https://github.com/${GITHUB_REPO}/releases/tag/${activeRelease.version}`
    : `https://github.com/${GITHUB_REPO}/releases`;

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{
        backgroundColor: palette.bg,
        color: palette.text,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Quiet Note-Preview Subheader: version pills + Preview badge + GitHub link */}
      <div
        className="flex shrink-0 items-center justify-between gap-3 px-4 py-1.5 text-[11px]"
        style={{
          backgroundColor: hexWithAlpha(palette.sidebarBg, 0.45),
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
        }}
      >
        <div className="mf-no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          <span
            className="mr-1.5 inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium"
            style={{
              backgroundColor: hexWithAlpha(palette.accent, 0.12),
              color: palette.accent,
            }}
          >
            <Eye className="h-3 w-3" />
            <span>Preview</span>
          </span>

          <button
            type="button"
            onClick={() => setSelectedVersion('all')}
            className="shrink-0 cursor-pointer rounded px-2 py-0.5 font-mono text-[10.5px] transition-colors"
            style={{
              backgroundColor:
                selectedVersion === 'all' ? hexWithAlpha(palette.text, 0.1) : 'transparent',
              color: selectedVersion === 'all' ? palette.text : palette.muted,
            }}
          >
            All
          </button>

          {releases.slice(0, 12).map((rel, idx) => {
            const active = selectedVersion === rel.version;
            return (
              <button
                key={rel.version}
                type="button"
                onClick={() => setSelectedVersion(rel.version)}
                className="shrink-0 cursor-pointer rounded px-2 py-0.5 font-mono text-[10.5px] transition-colors hover:bg-[var(--mf-hover)]"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                  color: active ? palette.accent : palette.muted,
                }}
              >
                {rel.version}
                {idx === 0 ? ' · latest' : ''}
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void loadChangelog()}
            title="Refresh release notes"
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: palette.muted }}
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => void openExternalUrl(githubUrl)}
            className="inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: palette.muted }}
            title="Open on GitHub Releases"
          >
            <span>GitHub</span>
            <ExternalLink className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Markdown Note Preview Canvas */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-8 py-8 lg:px-14"
        style={{ backgroundColor: palette.bg }}
      >
        {loading && !previewMarkdown ? (
          <div className="mx-auto flex max-w-[74ch] items-center justify-center py-20">
            <span
              className="h-2 w-2 animate-pulse rounded-full"
              style={{ backgroundColor: palette.accent }}
            />
          </div>
        ) : !previewMarkdown ? (
          <div className="mx-auto max-w-[74ch] py-16 text-center text-xs" style={{ color: palette.muted }}>
            No release notes available.
          </div>
        ) : (
          <article className="mx-auto max-w-[74ch] pb-20">
            <MarkdownRenderer
              content={previewMarkdown}
              palette={palette}
              files={files}
              fontSize={Math.max(13, Math.min(16, fontSize))}
            />
          </article>
        )}
      </div>
    </div>
  );
};
