/**
 * @file src/features/changelog/ReleaseNotesView.tsx
 * @description VS Code-style Release Notes / Changelog tab with a left version sidebar
 * and clean Markdown reading pane. Fetches live entries from `/api/changelog`
 * (`brain/changelog.md`) so every new release immediately appears inside the IDE.
 * @calledBy src/components/StudioMainSurface.tsx
 * @collaborators
 *  - src/data/themes.ts (hexWithAlpha)
 *  - brain/changelog.md (served via GET /api/changelog)
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Download, ExternalLink, RefreshCw, Tag } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { GITHUB_REPO } from '../updater/releaseClient';

interface ReleaseEntry {
  version: string;
  date: string;
  bodyLines: string[];
}

interface ReleaseNotesViewProps {
  palette: ThemePalette;
  onOpenUpdater?: () => void;
  onClose: () => void;
}

function parseChangelogMarkdown(raw: string): ReleaseEntry[] {
  const lines = raw.split(/\r?\n/);
  const entries: ReleaseEntry[] = [];
  let current: ReleaseEntry | null = null;

  for (const line of lines) {
    const heading = line.match(/^##\s+(v?\d+\.\d+\.\d+)(?:\s*\(([^)]+)\))?/i);
    if (heading) {
      if (current) entries.push(current);
      current = {
        version: heading[1].startsWith('v') ? heading[1] : `v${heading[1]}`,
        date: heading[2]?.trim() ?? '',
        bodyLines: [],
      };
      continue;
    }
    if (current) {
      current.bodyLines.push(line);
    }
  }
  if (current) entries.push(current);
  return entries;
}

function renderInlineFormatting(text: string, accent: string, textColor: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} style={{ color: textColor, fontWeight: 600 }}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="rounded px-1 py-0.5 font-mono text-[11px]"
          style={{ backgroundColor: hexWithAlpha(accent, 0.12), color: accent }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const ReleaseNotesView: React.FC<ReleaseNotesViewProps> = ({
  palette,
  onOpenUpdater,
  onClose,
}) => {
  const [markdown, setMarkdown] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [selectedVersion, setSelectedVersion] = useState<string>('');

  const loadChangelog = async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/changelog');
      if (resp.ok) {
        const text = await resp.text();
        const lower = text.trimStart().toLowerCase();
        if (text.trim() && !lower.startsWith('<!doctype') && !lower.startsWith('<html')) {
          setMarkdown(text);
          return;
        }
      }
      // Fallback for packaged desktop builds without Express server: fetch live GitHub releases
      const ghResp = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=10`, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (ghResp.ok && (ghResp.headers.get('content-type') ?? '').includes('application/json')) {
        const list = (await ghResp.json()) as Array<{
          tag_name?: string;
          published_at?: string;
          body?: string;
        }>;
        const md = list
          .map(
            (r) =>
              `## ${r.tag_name ?? 'v1.0.0'} (${(r.published_at ?? '').slice(0, 10)})\n\n${r.body ?? ''}`
          )
          .join('\n\n');
        if (md.trim()) setMarkdown(md);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadChangelog();
  }, []);

  const releases = useMemo(() => parseChangelogMarkdown(markdown), [markdown]);

  useEffect(() => {
    if (releases.length > 0 && !releases.some((r) => r.version === selectedVersion)) {
      setSelectedVersion(releases[0].version);
    }
  }, [releases, selectedVersion]);

  const activeRelease = releases.find((r) => r.version === selectedVersion) ?? releases[0] ?? null;

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      style={{
        backgroundColor: palette.bg,
        color: palette.text,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* Top Bar */}
      <div
        className="flex shrink-0 items-center justify-between gap-4 px-5 py-2.5"
        style={{
          backgroundColor: palette.sidebarBg,
          borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
        }}
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium"
            style={{
              backgroundColor: palette.surface,
              border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
              color: palette.text,
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Editor
          </button>
          <div className="flex items-center gap-2 text-xs">
            <img src="/icon.png" alt="MF IDE" className="h-4 w-4 rounded object-contain" />
            <span className="font-semibold">Release Notes</span>
            {activeRelease && (
              <>
                <span style={{ color: palette.muted }}>/</span>
                <span className="font-mono" style={{ color: palette.accent }}>
                  {activeRelease.version}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadChangelog()}
            className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs"
            style={{
              backgroundColor: palette.surface,
              border: `1px solid ${hexWithAlpha(palette.border, 0.6)}`,
              color: palette.muted,
            }}
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {onOpenUpdater && (
            <button
              type="button"
              onClick={onOpenUpdater}
              className="flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold"
              style={{ backgroundColor: palette.accent, color: palette.bg }}
            >
              <Download className="h-3.5 w-3.5" />
              Check for Updates
            </button>
          )}
        </div>
      </div>

      {/* VS Code-Style 2-Column Layout: Version Sidebar + Release Notes Canvas */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside
          className="w-56 shrink-0 overflow-y-auto px-3 py-4"
          style={{
            backgroundColor: palette.sidebarBg,
            borderRight: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
          }}
        >
          <div
            className="mb-2 px-2 text-[10px] font-semibold tracking-wider uppercase"
            style={{ color: palette.muted }}
          >
            Versions ({releases.length})
          </div>
          <div className="space-y-0.5">
            {releases.map((rel, idx) => {
              const active = rel.version === activeRelease?.version;
              return (
                <button
                  key={rel.version}
                  type="button"
                  onClick={() => setSelectedVersion(rel.version)}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors"
                  style={{
                    backgroundColor: active ? hexWithAlpha(palette.accent, 0.14) : 'transparent',
                    color: active ? palette.accent : palette.text,
                  }}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Tag className="h-3 w-3 shrink-0 opacity-75" />
                    <span className="font-mono font-semibold">{rel.version}</span>
                  </span>
                  <span className="shrink-0 text-[10px]" style={{ color: palette.muted }}>
                    {idx === 0 ? 'Latest' : rel.date}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        <article className="flex-1 overflow-y-auto px-8 py-7 lg:px-12">
          {loading ? (
            <div className="flex h-40 items-center justify-center gap-2 text-xs" style={{ color: palette.muted }}>
              <RefreshCw className="h-4 w-4 animate-spin" style={{ color: palette.accent }} />
              <span>Loading brain/changelog.md…</span>
            </div>
          ) : !activeRelease ? (
            <div className="py-12 text-center text-xs" style={{ color: palette.muted }}>
              No release notes found in <code className="font-mono">brain/changelog.md</code>.
            </div>
          ) : (
            <div className="mx-auto max-w-[66ch] space-y-5 pb-16">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Tag className="h-4 w-4" style={{ color: palette.accent }} />
                    <h1 className="text-xl font-semibold tracking-tight">
                      MF IDE {activeRelease.version}
                    </h1>
                  </div>
                  {activeRelease.date && (
                    <p className="mt-1 text-xs" style={{ color: palette.muted }}>
                      Released {activeRelease.date} · Source: <code className="font-mono">brain/changelog.md</code>
                    </p>
                  )}
                </div>
                <a
                  href={`https://github.com/${GITHUB_REPO}/releases/tag/${activeRelease.version}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium hover:underline"
                  style={{
                    backgroundColor: hexWithAlpha(palette.surface, 0.7),
                    border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
                    color: palette.accent,
                  }}
                >
                  View on GitHub
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <div className="h-px" style={{ backgroundColor: hexWithAlpha(palette.border, 0.45) }} />

              <div className="space-y-2.5">
                {activeRelease.bodyLines.map((raw, idx) => {
                  const trimmed = raw.trim();
                  if (!trimmed) return null;
                  if (trimmed.startsWith('### ')) {
                    return (
                      <h2 key={idx} className="pt-2 text-[13.5px] font-semibold" style={{ color: palette.text }}>
                        {trimmed.slice(4)}
                      </h2>
                    );
                  }
                  if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                    return (
                      <div key={idx} className="flex items-start gap-2.5 pl-1 text-[12.5px] leading-relaxed">
                        <span
                          className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: palette.accent }}
                        />
                        <span style={{ color: hexWithAlpha(palette.text, 0.86) }}>
                          {renderInlineFormatting(trimmed.slice(2), palette.accent, palette.text)}
                        </span>
                      </div>
                    );
                  }
                  return (
                    <p key={idx} className="text-[12.5px] leading-relaxed" style={{ color: palette.muted }}>
                      {renderInlineFormatting(trimmed, palette.accent, palette.text)}
                    </p>
                  );
                })}
              </div>
            </div>
          )}
        </article>
      </div>
    </div>
  );
};
