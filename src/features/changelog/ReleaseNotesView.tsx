/**
 * @file src/features/changelog/ReleaseNotesView.tsx
 * @description Renders Release Notes in a dedicated tab using `WorkbenchSplitView`
 * with a left version sidebar capped strictly to the last 10 releases, defaulting
 * to the latest version. Supports ArrowUp / ArrowDown / j / k navigation.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, RefreshCw, Tag } from 'lucide-react';
import { FileWithPath, ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { MarkdownRenderer } from '../../utils/markdown';
import { WorkbenchSplitView } from '../../components/WorkbenchSplitView';
import { GITHUB_REPO } from '../updater/releaseClient';
import { openExternalUrl } from '../../utils/tauriBridge';

const MAX_RELEASES = 10;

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
        lines: [`# MindForge ${ver}${date ? ` — ${date}` : ''}`, ''],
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
  return entries.slice(0, MAX_RELEASES);
}

export const ReleaseNotesView: React.FC<ReleaseNotesViewProps> = ({
  palette,
  fontSize = 14,
  files = [],
  onClose,
}) => {
  const [rawMarkdown, setRawMarkdown] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [selectedVersion, setSelectedVersion] = useState<string>('');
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
      const ghResp = await fetch(
        `https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=${MAX_RELEASES}`,
        {
          cache: 'no-store',
          headers: { Accept: 'application/vnd.github+json' },
        }
      );
      if (ghResp.ok && (ghResp.headers.get('content-type') ?? '').includes('application/json')) {
        const list = (await ghResp.json()) as Array<{
          tag_name?: string;
          published_at?: string;
          body?: string;
        }>;
        const md = [
          '# MindForge Release Notes',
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

  const releases = useMemo(() => parseChangelogSections(rawMarkdown), [rawMarkdown]);

  useEffect(() => {
    if (releases.length === 0) return;
    if (!selectedVersion || !releases.some((r) => r.version === selectedVersion)) {
      setSelectedVersion(releases[0].version);
    }
  }, [releases, selectedVersion]);

  const activeRelease = useMemo(
    () => releases.find((r) => r.version === selectedVersion) ?? releases[0] ?? null,
    [releases, selectedVersion]
  );

  // Keyboard navigation: ArrowUp/ArrowDown switch release version; j/k/Ctrl+D/U/gg/G scroll notes
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.metaKey || e.altKey) return;

      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && releases.length > 0) {
        e.preventDefault();
        const curIdx = releases.findIndex((r) => r.version === activeRelease?.version);
        const nextIdx =
          e.key === 'ArrowDown'
            ? Math.min(releases.length - 1, curIdx < 0 ? 0 : curIdx + 1)
            : Math.max(0, curIdx <= 0 ? 0 : curIdx - 1);
        setSelectedVersion(releases[nextIdx].version);
        scrollRef.current?.scrollTo({ top: 0 });
        return;
      }

      const el = scrollRef.current;
      if (!el) return;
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
  }, [releases, activeRelease]);

  const githubUrl = activeRelease
    ? `https://github.com/${GITHUB_REPO}/releases/tag/${activeRelease.version}`
    : `https://github.com/${GITHUB_REPO}/releases`;

  return (
    <WorkbenchSplitView
      sidebarWidth={208}
      sidebarTitle="Release Notes"
      activeBreadcrumb={activeRelease ? `${activeRelease.version}${activeRelease.date ? ` · ${activeRelease.date}` : ''}` : 'Changelog'}
      palette={palette}
      onClose={onClose}
      contentRef={scrollRef}
      contentClassName="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto px-8 py-7 lg:px-12"
      topBarActions={
        <div className="flex items-center gap-1">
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
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded px-2 text-[10.5px] transition-colors hover:bg-[var(--mf-hover)]"
            style={{ color: palette.muted }}
            title="Open on GitHub Releases"
          >
            <span>GitHub</span>
            <ExternalLink className="h-3 w-3" />
          </button>
        </div>
      }
      sidebarBody={
        <div className="mf-no-scrollbar min-h-0 flex-1 overflow-y-auto py-1">
          <div
            className="flex items-center justify-between px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider"
            style={{ color: palette.muted }}
          >
            <span className="flex items-center gap-1">
              <Tag className="h-3 w-3" style={{ color: palette.accent }} />
              <span>Versions</span>
            </span>
            <span className="font-mono opacity-65">Last {MAX_RELEASES}</span>
          </div>
          {releases.map((rel, idx) => {
            const active = activeRelease?.version === rel.version;
            return (
              <button
                key={rel.version}
                type="button"
                onClick={() => {
                  setSelectedVersion(rel.version);
                  scrollRef.current?.scrollTo({ top: 0 });
                }}
                className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors hover:bg-[var(--mf-hover)]"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                }}
              >
                <div className="min-w-0">
                  <div
                    className="flex items-center gap-1.5 font-mono text-[11.5px]"
                    style={{
                      color: active ? palette.accent : palette.text,
                      fontWeight: active ? 600 : 400,
                    }}
                  >
                    <span>{rel.version}</span>
                    {idx === 0 && (
                      <span
                        className="rounded px-1 py-0.5 font-sans text-[9px] font-semibold uppercase"
                        style={{
                          backgroundColor: hexWithAlpha(palette.accent, 0.15),
                          color: palette.accent,
                        }}
                      >
                        Latest
                      </span>
                    )}
                  </div>
                  {rel.date && (
                    <div className="font-mono text-[10px] opacity-60" style={{ color: palette.muted }}>
                      {rel.date}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      }
    >
      {loading && !activeRelease ? (
        <div className="mx-auto flex max-w-[74ch] items-center justify-center py-20">
          <span
            className="h-2 w-2 animate-pulse rounded-full"
            style={{ backgroundColor: palette.accent }}
          />
        </div>
      ) : !activeRelease ? (
        <div className="mx-auto max-w-[74ch] py-16 text-center text-xs" style={{ color: palette.muted }}>
          No release notes available.
        </div>
      ) : (
        <article className="mx-auto max-w-[74ch] pb-16">
          <MarkdownRenderer
            content={activeRelease.markdown}
            palette={palette}
            files={files}
            fontSize={Math.max(13, Math.min(16, fontSize))}
          />
        </article>
      )}
    </WorkbenchSplitView>
  );
};
