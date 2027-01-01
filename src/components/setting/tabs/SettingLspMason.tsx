/**
 * @file src/components/setting/tabs/SettingLspMason.tsx
 * @description Visual Mason & Language Server (LSP) Manager inside Settings.
 * Wraps MindForge's existing `lspClient` bridge (Tauri native + local HTTP + browser fallback)
 * in a clean, high-density developer console: stack quick-setup packs, live server status,
 * one-click Install / Uninstall / Restart, `:checkhealth` diagnostics, and `:MasonLog` viewer.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  RefreshCw,
  RotateCw,
  Stethoscope,
  Trash2,
} from 'lucide-react';
import { ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import {
  LspServerId,
  LspServerSpec,
  LspServerStatus,
  MASON_LSP_SERVERS,
} from '../../../features/lsp/lspRegistry';
import {
  fetchCheckHealth,
  fetchLspSessions,
  fetchLspStatus,
  fetchMasonLog,
  installLspServer,
  LspSessionInfo,
  restartLspServers,
  uninstallLspServer,
} from '../../../features/lsp/lspClient';
import { SettingGroup, SettingSegmented, settingButtonStyle } from '../SettingPrimitives';

interface SettingLspMasonProps {
  palette: ThemePalette;
  fontFamily: string;
  onStatusToast?: (msg: string) => void;
}

type StackFilter = 'all' | 'react-ts' | 'rust' | 'python' | 'web-lua';

interface StackPack {
  id: string;
  label: string;
  hint: string;
  serverIds: LspServerId[];
}

const STACK_PACKS: StackPack[] = [
  {
    id: 'pack-react-ts',
    label: 'React / TS Pack',
    hint: 'ts_ls · HTML/CSS/JSON · Emmet · Prettier',
    serverIds: [
      'typescript-language-server',
      'vscode-langservers-extracted',
      'emmet-language-server',
      'prettier',
    ],
  },
  {
    id: 'pack-python',
    label: 'Python Pack',
    hint: 'Pyright · Ruff LSP',
    serverIds: ['pyright', 'ruff'],
  },
  {
    id: 'pack-rust',
    label: 'Rust Check',
    hint: 'rust-analyzer (rustup component)',
    serverIds: ['rust-analyzer'],
  },
  {
    id: 'pack-lua',
    label: 'Lua Config',
    hint: 'lua_ls for init.lua intelligence',
    serverIds: ['lua-language-server'],
  },
];

function matchesStackFilter(spec: LspServerSpec, filter: StackFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'react-ts') {
    return spec.languages.includes('typescript') || spec.languages.includes('javascript');
  }
  if (filter === 'rust') return spec.languages.includes('rust');
  if (filter === 'python') return spec.languages.includes('python');
  return (
    spec.languages.includes('lua') ||
    spec.languages.includes('html') ||
    spec.languages.includes('css') ||
    spec.languages.includes('json')
  );
}

export const SettingLspMason: React.FC<SettingLspMasonProps> = ({
  palette,
  fontFamily,
  onStatusToast,
}) => {
  const [statuses, setStatuses] = useState<Record<string, LspServerStatus>>({});
  const [sessions, setSessions] = useState<LspSessionInfo[]>([]);
  const [lspRoot, setLspRoot] = useState('~/.mindforge/lsp');
  const [bridgeAvailable, setBridgeAvailable] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyPackId, setBusyPackId] = useState<string | null>(null);
  const [restartingAll, setRestartingAll] = useState(false);
  const [filter, setFilter] = useState<StackFilter>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Inline diagnostic viewer (:checkhealth or :MasonLog) — opened only on demand
  const [reportMode, setReportMode] = useState<'none' | 'health' | 'log'>('none');
  const [reportBody, setReportBody] = useState('');
  const [reportLoading, setReportLoading] = useState(false);

  const refreshStatus = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [statusRes, activeSessions] = await Promise.all([
        fetchLspStatus(),
        fetchLspSessions(),
      ]);
      const map: Record<string, LspServerStatus> = {};
      for (const row of statusRes.servers) {
        map[row.id] = row;
      }
      setStatuses(map);
      setSessions(activeSessions);
      setLspRoot(statusRes.lspRoot || '~/.mindforge/lsp');
      setBridgeAvailable(statusRes.ok);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const installedCount = useMemo(
    () => MASON_LSP_SERVERS.filter((s) => statuses[s.id]?.installed).length,
    [statuses]
  );

  const runningCount = useMemo(() => {
    const runningFromSessions = sessions.filter((s) => s.running).length;
    const runningFromStatus = MASON_LSP_SERVERS.filter((s) => statuses[s.id]?.running).length;
    return Math.max(runningFromSessions, runningFromStatus);
  }, [sessions, statuses]);

  const visibleServers = useMemo(
    () => MASON_LSP_SERVERS.filter((spec) => matchesStackFilter(spec, filter)),
    [filter]
  );

  const handleInstall = async (spec: LspServerSpec) => {
    setBusyId(spec.id);
    try {
      const res = await installLspServer(spec.id);
      onStatusToast?.(res.message);
      await refreshStatus(true);
    } finally {
      setBusyId(null);
    }
  };

  const handleUninstall = async (spec: LspServerSpec) => {
    setBusyId(spec.id);
    try {
      const res = await uninstallLspServer(spec.id);
      onStatusToast?.(res.message);
      await refreshStatus(true);
    } finally {
      setBusyId(null);
    }
  };

  const handleRestartOne = async (spec: LspServerSpec) => {
    setBusyId(spec.id);
    try {
      const res = await restartLspServers(spec.id);
      onStatusToast?.(res.message);
      await refreshStatus(true);
    } finally {
      setBusyId(null);
    }
  };

  const handleRestartAll = async () => {
    setRestartingAll(true);
    try {
      const res = await restartLspServers();
      onStatusToast?.(res.message);
      await refreshStatus(true);
    } finally {
      setRestartingAll(false);
    }
  };

  const handleInstallPack = async (pack: StackPack) => {
    setBusyPackId(pack.id);
    let installedNow = 0;
    let lastMsg = '';
    try {
      for (const id of pack.serverIds) {
        if (statuses[id]?.installed) continue;
        setBusyId(id);
        const res = await installLspServer(id);
        lastMsg = res.message;
        if (res.ok) installedNow += 1;
      }
      await refreshStatus(true);
      if (installedNow > 0) {
        onStatusToast?.(`${pack.label}: installed ${installedNow} server${installedNow === 1 ? '' : 's'}`);
      } else {
        onStatusToast?.(lastMsg || `${pack.label} already installed`);
      }
    } finally {
      setBusyId(null);
      setBusyPackId(null);
    }
  };

  const openReport = async (mode: 'health' | 'log') => {
    if (reportMode === mode) {
      setReportMode('none');
      return;
    }
    setReportMode(mode);
    setReportLoading(true);
    try {
      const text = mode === 'health' ? await fetchCheckHealth() : await fetchMasonLog();
      setReportBody(text);
    } finally {
      setReportLoading(false);
    }
  };

  const copyCommand = (spec: LspServerSpec) => {
    const cmd = `:MasonInstall ${spec.masonName.split(' ')[0]}`;
    void navigator.clipboard?.writeText(cmd);
    setCopiedId(spec.id);
    onStatusToast?.(`Copied ${cmd}`);
    window.setTimeout(() => setCopiedId((prev) => (prev === spec.id ? null : prev)), 1400);
  };

  return (
    <div className="space-y-2">
      {/* Top concise telemetry strip — typographic separators, tabular numerals, zero fake pills */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] px-3.5 py-2.5"
        style={{
          backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.03 : 0.04),
          border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.34 : 0.24)}`,
        }}
      >
        <div className="min-w-0">
          <div className="text-[12.5px] font-medium tabular-nums" style={{ color: palette.text }}>
            {loading ? 'Scanning Mason registry…' : `${installedCount} / ${MASON_LSP_SERVERS.length} installed`}
            <span className="mx-1.5 opacity-45">·</span>
            <span>{runningCount} active</span>
            <span className="mx-1.5 opacity-45">·</span>
            <span className="font-mono text-[11px] opacity-75">{lspRoot}</span>
          </div>
          <div className="mt-0.5 text-[11px]" style={{ color: palette.muted }}>
            {bridgeAvailable === false
              ? 'Preview mode: built-in TypeScript, Python, Rust, Lua & Web diagnostics run locally in-browser. Full Mason installs work in the desktop app or local dev server.'
              : 'Manage language servers directly or via Neovim commands (:Mason, :MasonInstall, :LspRestart, :checkhealth).'}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void refreshStatus()}
            disabled={loading}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)] disabled:opacity-50"
            style={settingButtonStyle(palette)}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRestartAll()}
            disabled={restartingAll}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)] disabled:opacity-50"
            style={settingButtonStyle(palette)}
          >
            <RotateCw className={`h-3.5 w-3.5 ${restartingAll ? 'animate-spin' : ''}`} />
            <span>Restart All</span>
          </button>
        </div>
      </div>

      {/* 1-Click Stack Quick Setup */}
      <SettingGroup
        label="Quick Stack Setup"
        description="Install recommended servers for your project in one click"
        palette={palette}
      >
        <div className="grid grid-cols-1 gap-2 pt-2.5 sm:grid-cols-2">
          {STACK_PACKS.map((pack) => {
            const installedInPack = pack.serverIds.filter((id) => statuses[id]?.installed).length;
            const allReady = installedInPack === pack.serverIds.length;
            const isWorking = busyPackId === pack.id;
            return (
              <div
                key={pack.id}
                className="flex items-center justify-between gap-3 rounded-[6px] px-3 py-2.5"
                style={{
                  backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.025 : 0.03),
                  border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.3 : 0.2)}`,
                }}
              >
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium" style={{ color: palette.text }}>
                    {pack.label}
                  </div>
                  <div className="mt-0.5 truncate text-[11px]" style={{ color: palette.muted }}>
                    {pack.hint}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={Boolean(busyPackId) || Boolean(busyId)}
                  onClick={() => void handleInstallPack(pack)}
                  className="shrink-0 cursor-pointer rounded-[5px] px-2.5 py-1 text-[11px] font-medium tabular-nums transition-colors hover:bg-[var(--mf-hover-strong)] disabled:cursor-not-allowed disabled:opacity-50"
                  style={
                    allReady
                      ? {
                          color: palette.accent,
                          border: `1px solid ${hexWithAlpha(palette.accent, 0.38)}`,
                          backgroundColor: hexWithAlpha(palette.accent, 0.08),
                        }
                      : settingButtonStyle(palette)
                  }
                >
                  {isWorking
                    ? 'Installing…'
                    : allReady
                      ? 'Ready'
                      : `Install (${installedInPack}/${pack.serverIds.length})`}
                </button>
              </div>
            );
          })}
        </div>
      </SettingGroup>

      {/* Server Registry */}
      <SettingGroup
        label="Mason Server Registry"
        description={`${visibleServers.length} server${visibleServers.length === 1 ? '' : 's'}`}
        palette={palette}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 pb-2">
          <SettingSegmented<StackFilter>
            value={filter}
            palette={palette}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'react-ts', label: 'React / TS' },
              { value: 'rust', label: 'Rust' },
              { value: 'python', label: 'Python' },
              { value: 'web-lua', label: 'Web & Lua' },
            ]}
          />

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void openReport('health')}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
              style={
                reportMode === 'health'
                  ? {
                      color: palette.accent,
                      border: `1px solid ${hexWithAlpha(palette.accent, 0.4)}`,
                      backgroundColor: hexWithAlpha(palette.accent, 0.1),
                    }
                  : settingButtonStyle(palette)
              }
            >
              <Stethoscope className="h-3.5 w-3.5" />
              <span>:checkhealth</span>
            </button>
            <button
              type="button"
              onClick={() => void openReport('log')}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
              style={
                reportMode === 'log'
                  ? {
                      color: palette.accent,
                      border: `1px solid ${hexWithAlpha(palette.accent, 0.4)}`,
                      backgroundColor: hexWithAlpha(palette.accent, 0.1),
                    }
                  : settingButtonStyle(palette)
              }
            >
              <FileText className="h-3.5 w-3.5" />
              <span>:MasonLog</span>
            </button>
          </div>
        </div>

        {/* Collapsible :checkhealth / :MasonLog output panel */}
        {reportMode !== 'none' && (
          <div
            className="mb-3 rounded-[6px] p-3"
            style={{
              backgroundColor: hexWithAlpha(palette.sidebarBg, palette.isLight ? 0.72 : 0.85),
              border: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
            }}
          >
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-mono text-[11px] font-semibold" style={{ color: palette.text }}>
                {reportMode === 'health' ? ':checkhealth' : ':MasonLog'}
              </span>
              <button
                type="button"
                onClick={() => setReportMode('none')}
                className="cursor-pointer text-[11px] opacity-70 hover:opacity-100"
                style={{ color: palette.muted }}
              >
                Hide
              </button>
            </div>
            <pre
              className="mf-no-scrollbar m-0 max-h-48 overflow-auto text-[11px] leading-relaxed whitespace-pre-wrap"
              style={{
                color: hexWithAlpha(palette.text, 0.88),
                fontFamily: `"${fontFamily}", monospace`,
              }}
            >
              {reportLoading ? 'Running diagnostics…' : reportBody || 'No output.'}
            </pre>
          </div>
        )}

        {/* Dense hairline-separated server list */}
        <div>
          {visibleServers.map((spec, idx) => {
            const st = statuses[spec.id];
            const isInstalled = Boolean(st?.installed);
            const isRunning = Boolean(st?.running);
            const isBusy = busyId === spec.id;
            const statusText = isRunning
              ? 'Running'
              : isInstalled
                ? st?.source === 'system'
                  ? 'System PATH'
                  : 'Installed'
                : 'Not installed';

            return (
              <div
                key={spec.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
                style={{
                  borderBottom:
                    idx === visibleServers.length - 1
                      ? undefined
                      : `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.2 : 0.14)}`,
                }}
              >
                <div className="flex min-w-[230px] flex-1 items-start gap-2.5">
                  <div
                    className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[5px] font-mono text-[10.5px] font-bold"
                    style={{
                      backgroundColor: hexWithAlpha(spec.color, palette.isLight ? 0.14 : 0.18),
                      color: spec.color,
                      border: `1px solid ${hexWithAlpha(spec.color, 0.28)}`,
                    }}
                  >
                    {spec.monogram}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="text-[13px] font-medium" style={{ color: palette.text }}>
                        {spec.name}
                      </span>
                      <span className="font-mono text-[11px] opacity-65" style={{ color: palette.muted }}>
                        {spec.masonName}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11.5px] leading-snug" style={{ color: palette.muted }}>
                      {spec.description}
                    </div>
                    <div
                      className="mt-1 text-[11px] tabular-nums"
                      style={{ color: hexWithAlpha(palette.muted, 0.85) }}
                    >
                      <span
                        style={{
                          color: isRunning || isInstalled ? palette.accent : palette.muted,
                          fontWeight: isRunning || isInstalled ? 600 : 400,
                        }}
                      >
                        {statusText}
                      </span>
                      <span className="mx-1.5 opacity-45">·</span>
                      <span>{spec.installer}</span>
                      <span className="mx-1.5 opacity-45">·</span>
                      <span>{spec.languages.join(', ')}</span>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => copyCommand(spec)}
                    title={`Copy :MasonInstall ${spec.masonName.split(' ')[0]}`}
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[5px] opacity-75 transition-opacity hover:bg-[var(--mf-hover-strong)] hover:opacity-100"
                    style={settingButtonStyle(palette)}
                  >
                    {copiedId === spec.id ? (
                      <Check className="h-3.5 w-3.5" style={{ color: palette.accent }} />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>

                  {isInstalled ? (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRestartOne(spec)}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[5px] px-2.5 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)] disabled:opacity-50"
                        style={settingButtonStyle(palette)}
                      >
                        <RotateCw className={`h-3 w-3 ${isBusy ? 'animate-spin' : ''}`} />
                        <span>Restart</span>
                      </button>
                      {st?.source !== 'system' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleUninstall(spec)}
                          title={`Uninstall ${spec.name}`}
                          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[5px] opacity-75 transition-opacity hover:bg-[var(--mf-hover-strong)] hover:opacity-100 disabled:opacity-40"
                          style={settingButtonStyle(palette)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy || Boolean(busyPackId)}
                      onClick={() => void handleInstall(spec)}
                      className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)] disabled:opacity-50"
                      style={settingButtonStyle(palette)}
                    >
                      <Download className="h-3 w-3" />
                      <span>{isBusy ? 'Installing…' : spec.installer === 'system' ? 'Detect' : 'Install'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </SettingGroup>
    </div>
  );
};
