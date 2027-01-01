/**
 * @file src/features/agent/AgentProviderSettings.tsx
 * @description Seamless, borderless Explorer-style AI Agent & API provider panel for SettingsStudio.
 * Supports Gemini, AI Studio, OpenAI, DeepSeek, and OpenCode, saving credentials,
 * active provider, models, and custom base URLs directly to `~/.mindforge/appData/app.json`.
 * @calledBy src/components/SettingsStudio.tsx
 */
import React, { useEffect, useState } from 'react';
import { Check, Eye, EyeOff, KeyRound, Loader2, Trash2 } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import {
  AGENT_PROVIDERS,
  AgentConfigState,
  AgentProviderId,
  fetchAgentConfigFromAppData,
  getProviderMeta,
  loadCachedAgentConfig,
  saveAgentConfigToAppData,
} from './agentConfig';

interface AgentProviderSettingsProps {
  palette: ThemePalette;
  onStatusToast?: (msg: string) => void;
}

export const AgentProviderSettings: React.FC<AgentProviderSettingsProps> = ({
  palette,
  onStatusToast,
}) => {
  const [config, setConfig] = useState<AgentConfigState>(() => loadCachedAgentConfig());
  const [selectedId, setSelectedId] = useState<AgentProviderId>(() => loadCachedAgentConfig().activeProvider);
  const [appJsonPath, setAppJsonPath] = useState('~/.mindforge/appData/app.json');
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetchAgentConfigFromAppData().then(({ config: loaded, appJsonPath: diskPath }) => {
      if (!alive) return;
      setConfig(loaded);
      setSelectedId(loaded.activeProvider);
      setAppJsonPath(diskPath);
    });
    return () => {
      alive = false;
    };
  }, []);

  const meta = getProviderMeta(selectedId);
  const entry = config.providers[selectedId];
  const isActiveProvider = config.activeProvider === selectedId;

  const updateSelected = (patch: Partial<AgentConfigState['providers'][AgentProviderId]>) => {
    setConfig((prev) => ({
      ...prev,
      providers: {
        ...prev.providers,
        [selectedId]: { ...prev.providers[selectedId], ...patch },
      },
    }));
  };

  const handleSave = async (makeActive = false) => {
    const nextConfig: AgentConfigState = makeActive
      ? { ...config, activeProvider: selectedId }
      : config;
    setConfig(nextConfig);
    setSaving(true);
    const res = await saveAgentConfigToAppData(nextConfig);
    setSaving(false);
    setAppJsonPath(res.appJsonPath);
    if (res.ok) {
      onStatusToast?.(`Saved ${meta.label} settings to ${res.appJsonPath}`);
    } else {
      onStatusToast?.(res.error || 'Saved locally (app.json sync unavailable)');
    }
  };

  const handleClearKey = async () => {
    const nextConfig: AgentConfigState = {
      ...config,
      providers: {
        ...config.providers,
        [selectedId]: { ...config.providers[selectedId], apiKey: '' },
      },
    };
    setConfig(nextConfig);
    setSaving(true);
    const res = await saveAgentConfigToAppData(nextConfig);
    setSaving(false);
    onStatusToast?.(res.ok ? `Cleared ${meta.label} API key` : 'Cleared locally');
  };

  const fieldStyle: React.CSSProperties = {
    backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.035 : 0.045),
    border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.36 : 0.24)}`,
    color: palette.text,
  };

  const neutralBtnStyle: React.CSSProperties = {
    backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.045 : 0.06),
    border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.38 : 0.26)}`,
    color: palette.text,
  };

  return (
    <div className="space-y-4 pb-6">
      <div
        className="flex items-center justify-between gap-2 pb-2"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.18)}` }}
      >
        <span
          className="text-[11px] font-semibold tracking-[0.05em] uppercase"
          style={{ color: hexWithAlpha(palette.muted, 0.92) }}
        >
          Providers
        </span>
        <span className="truncate font-mono text-[10.5px] opacity-65" style={{ color: palette.muted }}>
          {appJsonPath}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Clean Provider List */}
        <div className="space-y-0.5 lg:col-span-4">
          {AGENT_PROVIDERS.map((p) => {
            const selected = p.id === selectedId;
            const configured = Boolean(config.providers[p.id]?.apiKey?.trim());
            const active = config.activeProvider === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedId(p.id);
                  setShowKey(false);
                }}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] px-3 py-2 text-left transition-colors hover:bg-[var(--mf-hover)]"
                style={{
                  backgroundColor: selected
                    ? hexWithAlpha(palette.text, palette.isLight ? 0.06 : 0.07)
                    : 'transparent',
                }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor: configured ? '#10B981' : hexWithAlpha(palette.muted, 0.35),
                    }}
                  />
                  <span
                    className="truncate text-[12.5px] font-medium"
                    style={{ color: selected ? palette.text : hexWithAlpha(palette.text, 0.78) }}
                  >
                    {p.label}
                  </span>
                </div>
                {active && (
                  <span className="shrink-0 text-[10.5px] font-medium" style={{ color: palette.muted }}>
                    Active
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Right: Clean Provider Form */}
        <div className="space-y-4 lg:col-span-8">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-baseline gap-2">
              <KeyRound className="h-3.5 w-3.5 shrink-0 self-center opacity-60" style={{ color: palette.muted }} />
              <span className="truncate text-[13.5px] font-semibold" style={{ color: palette.text }}>
                {meta.label}
              </span>
              <span className="truncate text-[11px] opacity-70" style={{ color: palette.muted }}>
                {meta.keyUrlHint}
              </span>
            </div>
            {!isActiveProvider && (
              <button
                type="button"
                onClick={() => void handleSave(true)}
                className="shrink-0 cursor-pointer rounded-[5px] px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
                style={neutralBtnStyle}
              >
                Set Active
              </button>
            )}
          </div>

          {/* API Key */}
          <div className="space-y-1.5">
            <label className="block text-[11.5px] font-medium" style={{ color: hexWithAlpha(palette.text, 0.78) }}>
              API Key
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type={showKey ? 'text' : 'password'}
                value={entry.apiKey}
                onChange={(e) => updateSelected({ apiKey: e.target.value })}
                placeholder={meta.keyPlaceholder}
                className="h-8 min-w-0 flex-1 rounded-[6px] px-3 font-mono text-[11.5px] outline-none"
                style={fieldStyle}
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                data-tooltip={showKey ? 'Hide key' : 'Show key'}
                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[6px] opacity-75 transition-colors hover:bg-[var(--mf-hover-strong)] hover:opacity-100"
                style={neutralBtnStyle}
              >
                {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
              {entry.apiKey && (
                <button
                  type="button"
                  onClick={() => void handleClearKey()}
                  data-tooltip="Clear key"
                  className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[6px] opacity-75 transition-colors hover:bg-rose-500/12 hover:text-rose-400 hover:opacity-100"
                  style={neutralBtnStyle}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Model */}
          <div className="space-y-1.5">
            <label className="block text-[11.5px] font-medium" style={{ color: hexWithAlpha(palette.text, 0.78) }}>
              Model
            </label>
            <input
              type="text"
              value={entry.model}
              onChange={(e) => updateSelected({ model: e.target.value })}
              placeholder={meta.defaultModel}
              className="h-8 w-full rounded-[6px] px-3 font-mono text-[11.5px] outline-none"
              style={fieldStyle}
            />
            <div className="flex flex-wrap gap-1 pt-0.5">
              {meta.suggestedModels.map((m) => {
                const active = entry.model === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => updateSelected({ model: m })}
                    className={`cursor-pointer rounded-[4px] px-2 py-0.5 font-mono text-[10.5px] transition-colors hover:bg-[var(--mf-hover)] ${
                      active ? 'font-medium' : 'font-normal opacity-65'
                    }`}
                    style={{
                      backgroundColor: active
                        ? hexWithAlpha(palette.text, palette.isLight ? 0.08 : 0.09)
                        : 'transparent',
                      color: active ? palette.text : palette.muted,
                    }}
                  >
                    {m}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Base URL */}
          {meta.supportsCustomBaseUrl && (
            <div className="space-y-1.5">
              <label className="block text-[11.5px] font-medium" style={{ color: hexWithAlpha(palette.text, 0.78) }}>
                Base URL
              </label>
              <input
                type="text"
                value={entry.baseUrl ?? meta.defaultBaseUrl ?? ''}
                onChange={(e) => updateSelected({ baseUrl: e.target.value })}
                placeholder={meta.defaultBaseUrl}
                className="h-8 w-full rounded-[6px] px-3 font-mono text-[11.5px] outline-none"
                style={fieldStyle}
              />
            </div>
          )}

          {/* Save Footer */}
          <div
            className="flex items-center justify-between gap-2 pt-3"
            style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.16)}` }}
          >
            <span className="text-[11px]" style={{ color: hexWithAlpha(palette.muted, 0.78) }}>
              Stored privately in <code className="font-mono">app.json</code> outside your repo.
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(true)}
              className="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-[6px] px-3 text-[11.5px] font-medium transition-colors hover:opacity-90 disabled:opacity-60"
              style={{
                backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.1 : 0.12),
                color: palette.text,
              }}
            >
              {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
              <span>Save &amp; Use {meta.shortLabel}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
