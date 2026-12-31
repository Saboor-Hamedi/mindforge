import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  FileCode2,
  Github,
  Globe,
  History,
  Keyboard,
  Link2,
  Play,
  Shield,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { DailyActivity, FileWithPath, ScanResult, ThemePalette } from '../types';
import { BRAIN_DOCS } from '../data/brainDocs';
import { hexWithAlpha } from '../data/themes';
import { countWords } from '../utils/wikilinks';
import { extractFileWikilinks, getLanguageBadge } from '../utils/workspace';
import { MarkdownRenderer } from '../utils/markdown';
import { COMMAND_CATALOG } from '../utils/commands';
import { GitHubProfileCard } from '../features/github/GitHubProfileCard';

function countNewlinesFast(text: string): number {
  let count = 1;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) count++;
  }
  return count;
}

export const StatsView: React.FC<{
  files: FileWithPath[];
  activity: DailyActivity[];
  palette: ThemePalette;
  fontFamily: string;
  onOpenFile: (id: string) => void;
  onClose: () => void;
}> = ({ files, activity, palette, onOpenFile, onClose }) => {
  const [fileStats, setFileStats] = useState<{
    totalLines: number;
    totalLinks: number;
    commentLinks: number;
    ranked: Array<{ file: FileWithPath; lines: number; links: number }>;
    computing: boolean;
  }>({
    totalLines: 0,
    totalLinks: 0,
    commentLinks: 0,
    ranked: [],
    computing: files.length > 0,
  });

  // Compute workspace file breakdown incrementally in small non-blocking slices so large repos never freeze the UI
  useEffect(() => {
    let cancelled = false;
    let idx = 0;
    let totalLines = 0;
    let totalLinks = 0;
    let commentLinks = 0;
    const acc: Array<{ file: FileWithPath; lines: number; links: number }> = [];
    const BATCH_SIZE = 40;

    setFileStats((prev) => ({ ...prev, computing: files.length > 0 }));

    const processBatch = () => {
      if (cancelled) return;
      const end = Math.min(files.length, idx + BATCH_SIZE);
      for (; idx < end; idx++) {
        const f = files[idx];
        const lines = countNewlinesFast(f.content);
        let linksCount = 0;
        if (f.content.includes('[[')) {
          const links = extractFileWikilinks(f.content, f.language, true);
          linksCount = links.length;
          totalLinks += linksCount;
          for (let j = 0; j < links.length; j++) {
            if (links[j].inComment) commentLinks++;
          }
        }
        totalLines += lines;
        acc.push({ file: f, lines, links: linksCount });
      }
      if (idx < files.length) {
        window.setTimeout(processBatch, 0);
      } else if (!cancelled) {
        acc.sort((a, b) => b.lines - a.lines);
        setFileStats({
          totalLines,
          totalLinks,
          commentLinks,
          ranked: acc.slice(0, 10),
          computing: false,
        });
      }
    };

    const startTimer = window.setTimeout(processBatch, 16);
    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
    };
  }, [files]);

  const activitySummary = useMemo(() => {
    const totalKeystrokes = activity.reduce((a, b) => a + b.keystrokes, 0);
    const totalMinutes = Math.round(activity.reduce((a, b) => a + b.activeSeconds, 0) / 60);
    const maxDayWords = Math.max(1, ...activity.map((d) => d.wordsWritten));
    return { totalKeystrokes, totalMinutes, maxDayWords };
  }, [activity]);

  const summary = {
    ...fileStats,
    ...activitySummary,
  };

  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto px-6 py-6"
      style={{ backgroundColor: palette.bg, fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif" }}
    >
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Github className="h-5 w-5" style={{ color: palette.accent }} />
            <h1 className="text-lg font-bold" style={{ color: palette.text }}>
              GitHub Profile
            </h1>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex cursor-pointer items-center gap-1.5 rounded px-3 py-1.5 text-xs"
            style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Editor
          </button>
        </div>

        <GitHubProfileCard palette={palette} />

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: 'Workspace Files', value: files.length, icon: <FileCode2 className="h-4 w-4" /> },
            { label: 'Total Lines', value: summary.totalLines.toLocaleString(), icon: <BookOpen className="h-4 w-4" /> },
            { label: 'Comment Wikilinks', value: `${summary.commentLinks} / ${summary.totalLinks}`, icon: <Link2 className="h-4 w-4" /> },
            { label: 'Focus Time', value: `${summary.totalMinutes}m`, icon: <Clock className="h-4 w-4" /> },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-lg p-4"
              style={{ backgroundColor: palette.surface, border: `1px solid ${hexWithAlpha(palette.border, 0.85)}` }}
            >
              <div className="mb-2 flex items-center justify-between text-[11px]" style={{ color: palette.muted }}>
                <span>{stat.label}</span>
                <span style={{ color: palette.accent }}>{stat.icon}</span>
              </div>
              <div className="text-2xl font-bold tabular-nums" style={{ color: palette.text }}>
                {stat.value}
              </div>
            </div>
          ))}
        </div>

        <div
          className="rounded-lg p-5"
          style={{ backgroundColor: palette.surface, border: `1px solid ${hexWithAlpha(palette.border, 0.85)}` }}
        >
          <div className="mb-4 flex items-center justify-between text-xs">
            <span className="font-semibold" style={{ color: palette.text }}>
              14-Day Coding Activity
            </span>
            <span className="tabular-nums" style={{ color: palette.muted }}>
              {summary.totalKeystrokes.toLocaleString()} keystrokes
            </span>
          </div>
          <div className="grid h-36 grid-cols-14 items-end gap-1.5 pt-2">
            {activity.slice(-14).map((day) => {
              const pct = Math.max(8, Math.round((day.wordsWritten / summary.maxDayWords) * 100));
              return (
                <div key={day.date} className="flex h-full flex-col items-center justify-end gap-1.5">
                  <div
                    title={`${day.date}: ${day.keystrokes} keystrokes`}
                    className="w-full rounded-t"
                    style={{
                      height: `${day.wordsWritten > 0 ? pct : 6}%`,
                      backgroundColor: day.wordsWritten > 0 ? palette.accent : hexWithAlpha(palette.border, 0.7),
                    }}
                  />
                  <span className="text-[9px] tabular-nums" style={{ color: palette.muted }}>
                    {day.date.slice(8)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div
          className="rounded-lg p-5"
          style={{ backgroundColor: palette.surface, border: `1px solid ${hexWithAlpha(palette.border, 0.85)}` }}
        >
          <div className="mb-3 flex items-center justify-between gap-2 text-xs font-semibold" style={{ color: palette.text }}>
            <span>Files Breakdown</span>
            {files.length > 10 && (
              <span className="font-mono text-[10.5px] font-normal tabular-nums" style={{ color: palette.muted }}>
                Top 10 of {files.length.toLocaleString()}
              </span>
            )}
          </div>
          <div className="space-y-1.5">
            {summary.ranked.slice(0, 10).map(({ file, lines, links }) => {
              const badge = getLanguageBadge(file.language);
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => onOpenFile(file.id)}
                  className="flex w-full cursor-pointer items-center justify-between rounded px-3 py-2 text-left text-xs hover:opacity-90"
                  style={{ backgroundColor: hexWithAlpha(palette.bg, 0.65), color: palette.text }}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="w-8 shrink-0 text-[10px] font-bold" style={{ color: badge.color }}>
                      {badge.short}
                    </span>
                    <span className="truncate font-medium">{file.path}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-4 text-[11px] tabular-nums" style={{ color: palette.muted }}>
                    <span>{lines} lines</span>
                    <span style={{ color: palette.accent }}>{links} links</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export const DocsView: React.FC<{
  files: FileWithPath[];
  palette: ThemePalette;
  fontFamily: string;
  onOpenWikilink: (target: string) => void;
  onClose: () => void;
}> = ({ files, palette, fontFamily, onOpenWikilink, onClose }) => {
  const [selectedId, setSelectedId] = useState(BRAIN_DOCS[0].id);
  const activeDoc = BRAIN_DOCS.find((d) => d.id === selectedId) ?? BRAIN_DOCS[0];

  return (
    <div
      className="flex min-h-0 flex-1 overflow-hidden"
      style={{ backgroundColor: palette.bg, fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif" }}
    >
      <div
        className="w-52 shrink-0 overflow-y-auto p-3"
        style={{ backgroundColor: palette.sidebarBg, borderRight: `1px solid ${hexWithAlpha(palette.border, 0.75)}` }}
      >
        <div className="mb-3 flex items-center justify-between px-1">
          <span className="text-xs font-semibold" style={{ color: palette.accent }}>
            Reference Guides
          </span>
          <button type="button" onClick={onClose} className="cursor-pointer text-[11px] underline" style={{ color: palette.muted }}>
            Close
          </button>
        </div>
        <div className="space-y-1">
          {BRAIN_DOCS.map((doc) => {
            const active = doc.id === activeDoc.id;
            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => setSelectedId(doc.id)}
                className="flex w-full cursor-pointer items-center gap-2 rounded px-2.5 py-2 text-left text-xs transition-colors"
                style={{
                  backgroundColor: active ? hexWithAlpha(palette.accent, 0.18) : 'transparent',
                  color: active ? palette.accent : palette.text,
                }}
              >
                <span className="truncate">{doc.title}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-3xl">
          <MarkdownRenderer
            content={activeDoc.content}
            palette={palette}
            files={files}
            onOpenWikilink={onOpenWikilink}
            fontSize={14}
          />
        </div>
      </div>
    </div>
  );
};

export const HelpView: React.FC<{
  palette: ThemePalette;
  fontFamily: string;
  onClose: () => void;
}> = ({ palette, fontFamily, onClose }) => {
  const shortcuts = [
    ['Ctrl + P', 'Fuzzy File & Path Finder'],
    ['Ctrl + Shift + P', 'Command Palette'],
    ['Ctrl + Shift + F', 'Search Across All Directories'],
    ['Ctrl + ,', 'IDE Settings & Lua Sync'],
    ['Ctrl + S', 'Save Active Buffer (Auto-Reloads init.lua)'],
    ['Ctrl + N', 'Create New File'],
    ['Ctrl + W', 'Close Active Tab'],
    ['Ctrl + B', 'Toggle Workspace Explorer'],
    ['Ctrl + E', 'Toggle Inline Markdown vs Raw Code'],
    ['Ctrl + \\', 'Toggle Right Inspector Preview'],
    ['Ctrl + J', 'Toggle Embedded Terminal & JS Runner'],
    ['Ctrl + .', 'Toggle Zen Focus Mode'],
    ['gd / gf (Vim)', 'Jump to [[wikilink]] in Comment or Doc'],
    ['K (Vim)', 'Hover Preview [[wikilink]] Under Cursor'],
    ['Ctrl + Click', 'Jump Directly to Comment [[wikilink]]'],
    [':', 'Open Floating Command Dock'],
  ];

  return (
    <div
      className="flex-1 overflow-y-auto px-6 py-6"
      style={{ backgroundColor: palette.bg, fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif" }}
    >
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Keyboard className="h-5 w-5" style={{ color: palette.accent }} />
            <h1 className="text-lg font-bold" style={{ color: palette.text }}>
              Shortcuts &amp; Command Catalog
            </h1>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex cursor-pointer items-center gap-1.5 rounded px-3 py-1.5 text-xs"
            style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back
          </button>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <div className="rounded-lg p-4" style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}>
            <h2 className="mb-3 text-xs font-semibold" style={{ color: palette.accent }}>
              Keyboard &amp; Neovim Shortcuts
            </h2>
            <div className="space-y-2 text-xs">
              {shortcuts.map(([k, desc]) => (
                <div key={k} className="flex items-center justify-between gap-3">
                  <span style={{ color: palette.text }}>{desc}</span>
                  <kbd
                    className="shrink-0 rounded px-2 py-0.5 text-[11px]"
                    style={{ backgroundColor: palette.bg, border: `1px solid ${palette.border}`, color: palette.highlight }}
                  >
                    {k}
                  </kbd>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg p-4" style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}>
            <h2 className="mb-3 text-xs font-semibold" style={{ color: palette.accent }}>
              Colon Commands (:)
            </h2>
            <div className="max-h-[430px] space-y-2 overflow-y-auto pr-1 text-xs">
              {COMMAND_CATALOG.map((item) => (
                <div key={item.cmd} className="flex items-start justify-between gap-2">
                  <code className="shrink-0 font-semibold" style={{ color: palette.highlight }}>
                    {item.usage}
                  </code>
                  <span className="text-right text-[11px]" style={{ color: palette.muted }}>
                    {item.description}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const WebScanView: React.FC<{
  mode: 'scan_report' | 'scan_history';
  scans: ScanResult[];
  activeScan: ScanResult | null;
  scanning: boolean;
  scanError: string | null;
  palette: ThemePalette;
  fontFamily: string;
  onRunScan: (url: string, opts: { full: boolean; probeForms: boolean; note: string }) => void;
  onSelectScan: (scan: ScanResult) => void;
  onDeleteScan: (id: string) => void;
  onSwitchMode: (mode: 'scan_report' | 'scan_history') => void;
  onClose: () => void;
}> = ({
  mode,
  scans,
  activeScan,
  scanning,
  scanError,
  palette,
  fontFamily,
  onRunScan,
  onSelectScan,
  onDeleteScan,
  onSwitchMode,
  onClose,
}) => {
  const [urlInput, setUrlInput] = useState(activeScan?.url ?? 'https://example.com');
  const [full, setFull] = useState(false);
  const [probeForms, setProbeForms] = useState(false);
  const [noteInput, setNoteInput] = useState('');

  const severityColor = (sev: 'High' | 'Medium' | 'Low') =>
    sev === 'High' ? '#F43F5E' : sev === 'Medium' ? '#F59E0B' : '#38BDF8';

  return (
    <div
      className="flex-1 overflow-y-auto px-6 py-6"
      style={{ backgroundColor: palette.bg, fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif" }}
    >
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Shield className="h-5 w-5" style={{ color: palette.accent }} />
            <h1 className="text-lg font-bold" style={{ color: palette.text }}>
              WebScan Security Audit
            </h1>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => onSwitchMode('scan_report')}
              className="flex cursor-pointer items-center gap-1.5 rounded px-3 py-1.5"
              style={{
                backgroundColor: mode === 'scan_report' ? hexWithAlpha(palette.accent, 0.2) : palette.surface,
                border: `1px solid ${mode === 'scan_report' ? palette.accent : palette.border}`,
                color: mode === 'scan_report' ? palette.accent : palette.text,
              }}
            >
              <Globe className="h-3.5 w-3.5" />
              Scanner
            </button>
            <button
              type="button"
              onClick={() => onSwitchMode('scan_history')}
              className="flex cursor-pointer items-center gap-1.5 rounded px-3 py-1.5"
              style={{
                backgroundColor: mode === 'scan_history' ? hexWithAlpha(palette.accent, 0.2) : palette.surface,
                border: `1px solid ${mode === 'scan_history' ? palette.accent : palette.border}`,
                color: mode === 'scan_history' ? palette.accent : palette.text,
              }}
            >
              <History className="h-3.5 w-3.5" />
              History ({scans.length})
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex cursor-pointer items-center gap-1.5 rounded px-3 py-1.5"
              style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: palette.text }}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Editor
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (urlInput.trim() && !scanning) onRunScan(urlInput.trim(), { full, probeForms, note: noteInput.trim() });
          }}
          className="space-y-3 rounded-lg p-4"
          style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}
        >
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://example.com"
              className="flex-1 rounded px-3 py-2 text-xs outline-none"
              style={{ backgroundColor: palette.bg, border: `1px solid ${palette.border}`, color: palette.text }}
            />
            <button
              type="submit"
              disabled={scanning || !urlInput.trim()}
              className="flex cursor-pointer items-center justify-center gap-2 rounded px-4 py-2 text-xs font-semibold disabled:opacity-50"
              style={{ backgroundColor: palette.accent, color: palette.bg }}
            >
              <Play className="h-3.5 w-3.5" />
              {scanning ? 'Scanning...' : 'Run Scan'}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs" style={{ color: palette.muted }}>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} />
              <span>--full (passive checks)</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={probeForms} disabled={!full} onChange={(e) => setProbeForms(e.target.checked)} />
              <span>--probe-forms</span>
            </label>
            <input
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Optional scan label..."
              className="ml-auto w-48 rounded px-2.5 py-1 text-[11px] outline-none"
              style={{ backgroundColor: palette.bg, border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`, color: palette.text }}
            />
          </div>
          {scanError && (
            <div className="flex items-center gap-2 text-xs text-rose-400">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{scanError}</span>
            </div>
          )}
        </form>

        {mode === 'scan_history' ? (
          <div className="space-y-2">
            {scans.length === 0 ? (
              <div className="rounded-lg p-8 text-center text-xs" style={{ backgroundColor: palette.surface, color: palette.muted }}>
                No scans recorded yet.
              </div>
            ) : (
              scans.map((s) => (
                <div
                  key={s.id}
                  onClick={() => {
                    onSelectScan(s);
                    onSwitchMode('scan_report');
                  }}
                  className="flex cursor-pointer items-center justify-between rounded-lg p-3.5 text-xs"
                  style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold" style={{ color: palette.accent }}>
                      {s.url}
                    </div>
                    <div className="mt-0.5 text-[11px] tabular-nums" style={{ color: palette.muted }}>
                      HTTP {s.statusCode} · {s.responseTimeMs}ms · {s.findings.length} findings
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteScan(s.id);
                    }}
                    className="ml-3 cursor-pointer rounded p-1.5 opacity-70 hover:opacity-100"
                    style={{ color: palette.muted }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        ) : activeScan ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: 'HTTP Status', value: String(activeScan.statusCode) },
                { label: 'Latency', value: `${activeScan.responseTimeMs} ms` },
                { label: 'Payload Size', value: `${(activeScan.pageSizeBytes / 1024).toFixed(1)} KB` },
                { label: 'Findings', value: String(activeScan.findings.length) },
              ].map((m) => (
                <div key={m.label} className="rounded-lg p-3.5" style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}>
                  <div className="text-[11px]" style={{ color: palette.muted }}>{m.label}</div>
                  <div className="mt-1 text-lg font-bold tabular-nums" style={{ color: palette.text }}>{m.value}</div>
                </div>
              ))}
            </div>
            {activeScan.findings.length === 0 ? (
              <div className="flex items-center gap-3 rounded-lg p-4 text-xs" style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: '#10B981' }}>
                <CheckCircle2 className="h-5 w-5" />
                <span>No missing security headers or passive issues detected.</span>
              </div>
            ) : (
              <div className="space-y-2.5">
                {activeScan.findings.map((f, idx) => (
                  <div key={idx} className="rounded-lg p-4 text-xs" style={{ backgroundColor: palette.surface, border: `1px solid ${hexWithAlpha(palette.border, 0.85)}` }}>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold" style={{ color: palette.text }}>
                        <ShieldAlert className="h-4 w-4" style={{ color: severityColor(f.severity) }} />
                        <span>{f.title}</span>
                      </div>
                      <span className="text-[11px] font-semibold" style={{ color: severityColor(f.severity) }}>
                        {f.category} · {f.severity}
                      </span>
                    </div>
                    <p className="leading-relaxed" style={{ color: palette.muted }}>{f.description}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-lg p-8 text-center text-xs" style={{ backgroundColor: palette.surface, color: palette.muted }}>
            Enter a public HTTP/HTTPS URL above to audit security headers, cookies, TLS, and passive disclosures.
          </div>
        )}
      </div>
    </div>
  );
};
