import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  Globe,
  History,
  Keyboard,
  Link2,
  Play,
  Shield,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { DailyActivity, Note, ScanResult, ThemePalette } from '../types';
import { BRAIN_DOCS } from '../data/brainDocs';
import { hexWithAlpha } from '../data/themes';
import { countWords, extractWikilinks } from '../utils/wikilinks';
import { MarkdownRenderer } from '../utils/markdown';
import { COMMAND_CATALOG } from '../utils/commands';

/* ─── STATS VIEW ───────────────────────────────────────────────────────────── */

export const StatsView: React.FC<{
  notes: Note[];
  activity: DailyActivity[];
  palette: ThemePalette;
  fontFamily: string;
  onOpenNote: (id: number) => void;
  onClose: () => void;
}> = ({ notes, activity, palette, fontFamily, onOpenNote, onClose }) => {
  const summary = useMemo(() => {
    let totalWords = 0;
    let totalLinks = 0;
    const ranked = notes
      .map((n) => {
        const words = countWords(n.body);
        const links = extractWikilinks(n.body).length;
        totalWords += words;
        totalLinks += links;
        return { note: n, words, links };
      })
      .sort((a, b) => b.words - a.words);

    const totalKeystrokes = activity.reduce((a, b) => a + b.keystrokes, 0);
    const totalMinutes = Math.round(activity.reduce((a, b) => a + b.activeSeconds, 0) / 60);
    const maxDayWords = Math.max(1, ...activity.map((d) => d.wordsWritten));
    return { totalWords, totalLinks, ranked, totalKeystrokes, totalMinutes, maxDayWords };
  }, [notes, activity]);

  return (
    <div
      className="flex-1 overflow-y-auto px-6 py-6"
      style={{ backgroundColor: palette.bg, fontFamily: `"${fontFamily}", monospace` }}
    >
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Activity className="h-5 w-5" style={{ color: palette.accent }} />
            <h1 className="text-lg font-bold" style={{ color: palette.text }}>
              Workspace Statistics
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

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: 'Documents', value: notes.length, icon: <FileText className="h-4 w-4" /> },
            { label: 'Total Words', value: summary.totalWords.toLocaleString(), icon: <BookOpen className="h-4 w-4" /> },
            { label: 'Wikilinks', value: summary.totalLinks, icon: <Link2 className="h-4 w-4" /> },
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
              <div className="text-2xl font-bold" style={{ color: palette.text }}>
                {stat.value}
              </div>
            </div>
          ))}
        </div>

        {/* 14-Day Activity Chart */}
        <div
          className="rounded-lg p-5"
          style={{ backgroundColor: palette.surface, border: `1px solid ${hexWithAlpha(palette.border, 0.85)}` }}
        >
          <div className="mb-4 flex items-center justify-between text-xs">
            <span className="font-semibold" style={{ color: palette.text }}>
              14-Day Writing Activity
            </span>
            <span style={{ color: palette.muted }}>
              {summary.totalKeystrokes.toLocaleString()} total keystrokes
            </span>
          </div>
          <div className="grid h-36 grid-cols-14 items-end gap-1.5 pt-2">
            {activity.slice(-14).map((day) => {
              const pct = Math.max(8, Math.round((day.wordsWritten / summary.maxDayWords) * 100));
              return (
                <div key={day.date} className="flex h-full flex-col items-center justify-end gap-1.5">
                  <div
                    title={`${day.date}: ${day.wordsWritten} words, ${day.keystrokes} keystrokes`}
                    className="w-full rounded-t transition-all"
                    style={{
                      height: `${day.wordsWritten > 0 ? pct : 6}%`,
                      backgroundColor:
                        day.wordsWritten > 0 ? palette.accent : hexWithAlpha(palette.border, 0.7),
                    }}
                  />
                  <span className="text-[9px]" style={{ color: palette.muted }}>
                    {day.date.slice(8)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Largest Notes */}
        <div
          className="rounded-lg p-5"
          style={{ backgroundColor: palette.surface, border: `1px solid ${hexWithAlpha(palette.border, 0.85)}` }}
        >
          <div className="mb-3 text-xs font-semibold" style={{ color: palette.text }}>
            Documents Breakdown
          </div>
          <div className="space-y-2">
            {summary.ranked.slice(0, 10).map(({ note, words, links }) => (
              <button
                key={note.id}
                type="button"
                onClick={() => onOpenNote(note.id)}
                className="flex w-full cursor-pointer items-center justify-between rounded px-3 py-2 text-left text-xs transition-colors hover:opacity-90"
                style={{ backgroundColor: hexWithAlpha(palette.bg, 0.65), color: palette.text }}
              >
                <span className="truncate font-medium">{note.topic}</span>
                <div className="flex shrink-0 items-center gap-4 text-[11px]" style={{ color: palette.muted }}>
                  <span>{words} words</span>
                  <span style={{ color: palette.accent }}>{links} links</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

/* ─── BUILT-IN DOCS VIEW ───────────────────────────────────────────────────── */

export const DocsView: React.FC<{
  notes: Note[];
  palette: ThemePalette;
  fontFamily: string;
  onOpenWikilink: (target: string) => void;
  onClose: () => void;
}> = ({ notes, palette, fontFamily, onOpenWikilink, onClose }) => {
  const [selectedId, setSelectedId] = useState(BRAIN_DOCS[0].id);
  const activeDoc = BRAIN_DOCS.find((d) => d.id === selectedId) ?? BRAIN_DOCS[0];

  return (
    <div
      className="flex min-h-0 flex-1 overflow-hidden"
      style={{ backgroundColor: palette.bg, fontFamily: `"${fontFamily}", monospace` }}
    >
      <div
        className="w-52 shrink-0 overflow-y-auto p-3"
        style={{
          backgroundColor: palette.sidebarBg,
          borderRight: `1px solid ${hexWithAlpha(palette.border, 0.75)}`,
        }}
      >
        <div className="mb-3 flex items-center justify-between px-1">
          <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: palette.accent }}>
            Brain Docs
          </span>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer text-[11px] underline"
            style={{ color: palette.muted }}
          >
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
                <span>{doc.icon}</span>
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
            notes={notes}
            onOpenWikilink={onOpenWikilink}
            fontSize={14}
          />
        </div>
      </div>
    </div>
  );
};

/* ─── HELP & SHORTCUTS VIEW ────────────────────────────────────────────────── */

export const HelpView: React.FC<{
  palette: ThemePalette;
  fontFamily: string;
  onClose: () => void;
}> = ({ palette, fontFamily, onClose }) => {
  const shortcuts = [
    ['Ctrl + P', 'Fuzzy Note Search (Quick Finder)'],
    ['Ctrl + Shift + P', 'Command Palette'],
    ['Ctrl + ,', 'Settings & Preferences Modal'],
    ['Ctrl + N', 'Create New Note'],
    ['Ctrl + S', 'Save Active Note'],
    ['Ctrl + W', 'Close Active Tab'],
    ['Ctrl + B', 'Toggle Floating Sidebar'],
    ['Ctrl + E', 'Toggle Live Inline vs Raw Markdown'],
    ['Ctrl + \\', 'Toggle Split Live Preview'],
    ['Ctrl + Shift + I', 'Toggle AI Knowledge Companion'],
    ['Ctrl + J', 'Toggle Embedded Terminal Drawer'],
    ['Ctrl + .', 'Toggle Zen Focus Mode'],
    ['Ctrl + Shift + X', 'Toggle Task Checkbox'],
    ['F1', 'Open Help & Shortcuts'],
    ['F2', 'Rename Active Note'],
    [':', 'Open Command Dock with Autocomplete'],
  ];

  return (
    <div
      className="flex-1 overflow-y-auto px-6 py-6"
      style={{ backgroundColor: palette.bg, fontFamily: `"${fontFamily}", monospace` }}
    >
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Keyboard className="h-5 w-5" style={{ color: palette.accent }} />
            <h1 className="text-lg font-bold" style={{ color: palette.text }}>
              Shortcuts &amp; Command Reference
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
          <div
            className="rounded-lg p-4"
            style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}
          >
            <h2 className="mb-3 text-xs font-bold uppercase tracking-wider" style={{ color: palette.accent }}>
              Keyboard Shortcuts
            </h2>
            <div className="space-y-2 text-xs">
              {shortcuts.map(([k, desc]) => (
                <div key={k} className="flex items-center justify-between gap-3">
                  <span style={{ color: palette.text }}>{desc}</span>
                  <kbd
                    className="shrink-0 rounded px-2 py-0.5 text-[11px]"
                    style={{
                      backgroundColor: palette.bg,
                      border: `1px solid ${palette.border}`,
                      color: palette.highlight,
                    }}
                  >
                    {k}
                  </kbd>
                </div>
              ))}
            </div>
          </div>

          <div
            className="rounded-lg p-4"
            style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}
          >
            <h2 className="mb-3 text-xs font-bold uppercase tracking-wider" style={{ color: palette.accent }}>
              Colon Commands (:)
            </h2>
            <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1 text-xs">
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

/* ─── WEBSCAN SECURITY SCANNER VIEW ────────────────────────────────────────── */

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
      style={{ backgroundColor: palette.bg, fontFamily: `"${fontFamily}", monospace` }}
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

        {/* Target Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (urlInput.trim() && !scanning) {
              onRunScan(urlInput.trim(), { full, probeForms, note: noteInput.trim() });
            }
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
              style={{
                backgroundColor: palette.bg,
                border: `1px solid ${palette.border}`,
                color: palette.text,
              }}
            />
            <button
              type="submit"
              disabled={scanning || !urlInput.trim()}
              className="flex cursor-pointer items-center justify-center gap-2 rounded px-4 py-2 text-xs font-semibold transition-opacity disabled:opacity-50"
              style={{ backgroundColor: palette.accent, color: palette.bg }}
            >
              <Play className="h-3.5 w-3.5" />
              {scanning ? 'Scanning...' : 'Run Scan'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs" style={{ color: palette.muted }}>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} />
              <span>--full (passive path checks)</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={probeForms}
                disabled={!full}
                onChange={(e) => setProbeForms(e.target.checked)}
              />
              <span>--probe-forms</span>
            </label>
            <input
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Optional scan label..."
              className="ml-auto w-48 rounded px-2.5 py-1 text-[11px] outline-none"
              style={{
                backgroundColor: palette.bg,
                border: `1px solid ${hexWithAlpha(palette.border, 0.7)}`,
                color: palette.text,
              }}
            />
          </div>
          {scanError && (
            <div className="flex items-center gap-2 text-xs text-rose-400">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{scanError}</span>
            </div>
          )}
        </form>

        {/* Report or History */}
        {mode === 'scan_history' ? (
          <div className="space-y-2">
            {scans.length === 0 ? (
              <div
                className="rounded-lg p-8 text-center text-xs"
                style={{ backgroundColor: palette.surface, color: palette.muted }}
              >
                No scans recorded yet. Run a scan above or type <code>:scan example.com</code>.
              </div>
            ) : (
              scans.map((s) => (
                <div
                  key={s.id}
                  onClick={() => {
                    onSelectScan(s);
                    onSwitchMode('scan_report');
                  }}
                  className="flex cursor-pointer items-center justify-between rounded-lg p-3.5 text-xs transition-colors"
                  style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold" style={{ color: palette.accent }}>
                      {s.url}
                    </div>
                    <div className="mt-0.5 text-[11px]" style={{ color: palette.muted }}>
                      HTTP {s.statusCode} · {s.responseTimeMs}ms · {s.findings.length} findings ·{' '}
                      {new Date(s.scannedAt).toLocaleString()}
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
                <div
                  key={m.label}
                  className="rounded-lg p-3.5"
                  style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}` }}
                >
                  <div className="text-[11px]" style={{ color: palette.muted }}>
                    {m.label}
                  </div>
                  <div className="mt-1 text-lg font-bold" style={{ color: palette.text }}>
                    {m.value}
                  </div>
                </div>
              ))}
            </div>

            {activeScan.findings.length === 0 ? (
              <div
                className="flex items-center gap-3 rounded-lg p-4 text-xs"
                style={{ backgroundColor: palette.surface, border: `1px solid ${palette.border}`, color: '#10B981' }}
              >
                <CheckCircle2 className="h-5 w-5" />
                <span>No missing security headers or passive issues detected for {activeScan.url}.</span>
              </div>
            ) : (
              <div className="space-y-2.5">
                {activeScan.findings.map((f, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg p-4 text-xs"
                    style={{
                      backgroundColor: palette.surface,
                      border: `1px solid ${hexWithAlpha(palette.border, 0.85)}`,
                      borderLeft: `3px solid ${severityColor(f.severity)}`,
                    }}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-semibold" style={{ color: palette.text }}>
                        <ShieldAlert className="h-4 w-4" style={{ color: severityColor(f.severity) }} />
                        <span>{f.title}</span>
                      </div>
                      <div className="flex items-center gap-2 text-[10px]">
                        <span
                          className="rounded px-2 py-0.5 uppercase"
                          style={{
                            backgroundColor: hexWithAlpha(palette.bg, 0.7),
                            color: palette.muted,
                          }}
                        >
                          {f.category}
                        </span>
                        <span
                          className="rounded px-2 py-0.5 font-bold uppercase"
                          style={{
                            backgroundColor: hexWithAlpha(severityColor(f.severity), 0.16),
                            color: severityColor(f.severity),
                          }}
                        >
                          {f.severity}
                        </span>
                      </div>
                    </div>
                    <p className="leading-relaxed" style={{ color: palette.muted }}>
                      {f.description}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div
            className="rounded-lg p-8 text-center text-xs"
            style={{ backgroundColor: palette.surface, color: palette.muted }}
          >
            Enter a public HTTP/HTTPS target above to audit security headers, cookies, TLS transport, and passive disclosures.
          </div>
        )}
      </div>
    </div>
  );
};
