/**
 * @file src/features/agent/AgentProviderSettings.tsx
 * @description Clean multi-provider AI Agent configuration panel for SettingsStudio.
 * Supports Gemini, AI Studio, OpenAI, DeepSeek, and OpenCode, saving credentials,
 * active provider, models, and custom base URLs directly to `~/.mindforge/appData/app.json`.
 * @calledBy src/components/SettingsStudio.tsx
 * @collaborators
 *  - src/features/agent/agentConfig.ts
 *  - src/data/themes.ts (hexWithAlpha)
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

  const subtleBtnStyle: React.CSSProperties = {
    backgroundColor: hexWithAlpha(palette.surface, 0.72),
    border: `1px solid ${hexWithAlpha(palette.border, 0.38)}`,
    color: palette.text,
  };

  return (
    <div className="space-y-5 pt-4">
      {/* Provider Selector Pills */}
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold tracking-wider uppercase" style={{ color: palette.muted }}>
            Providers
          </span>
          <span className="font-mono text-[10.5px]" style={{ color: palette.muted }}>
            {appJsonPath}
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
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
                className="flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors"
                style={{
                  backgroundColor: selected
                    ? hexWithAlpha(palette.accent, 0.14)
                    : hexWithAlpha(palette.surface, 0.5),
                  border: `1px solid ${
                    selected ? hexWithAlpha(palette.accent, 0.72) : hexWithAlpha(palette.border, 0.35)
                  }`,
                  color: selected ? palette.text : palette.muted,
                }}
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{
                    backgroundColor: configured ? '#34D399' : hexWithAlpha(palette.muted, 0.4),
                  }}
                />
                <span>{p.label}</span>
                {active && (
                  <span
                    className="rounded px-1 py-0.2 font-mono text-[9.5px]"
                    style={{
                      backgroundColor: hexWithAlpha(palette.accent, 0.18),
                      color: palette.accent,
                    }}
                  >
                    active
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Provider Form */}
      <div
        className="space-y-4 rounded-lg p-4"
        style={{
          backgroundColor: hexWithAlpha(palette.surface, 0.35),
          border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="h-3.5 w-3.5" style={{ color: palette.accent }} />
            <span className="text-[13px] font-semibold" style={{ color: palette.text }}>
              {meta.label}
            </span>
            <span className="text-[11px]" style={{ color: palette.muted }}>
              · {meta.keyUrlHint}
            </span>
          </div>
          {!isActiveProvider && (
            <button
              type="button"
              onClick={() => void handleSave(true)}
              className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium hover:bg-white/5"
              style={subtleBtnStyle}
            >
              Set Active
            </button>
          )}
        </div>

        {/* API Key */}
        <div>
          <label className="mb-1 block text-[11px] font-medium" style={{ color: palette.muted }}>
            API Key
          </label>
          <div className="flex items-center gap-1.5">
            <input
              type={showKey ? 'text' : 'password'}
              value={entry.apiKey}
              onChange={(e) => updateSelected({ apiKey: e.target.value })}
              placeholder={meta.keyPlaceholder}
              className="min-w-0 flex-1 rounded-md px-2.5 py-1.5 font-mono text-[11.5px] outline-none"
              style={{
                backgroundColor: palette.bg,
                color: palette.text,
                border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
              }}
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              data-tooltip={showKey ? 'Hide key' : 'Show key'}
              className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md opacity-70 hover:opacity-100"
              style={subtleBtnStyle}
            >
              {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
            {entry.apiKey && (
              <button
                type="button"
                onClick={() => void handleClearKey()}
                data-tooltip="Clear key"
                className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-rose-400 opacity-75 hover:opacity-100"
                style={subtleBtnStyle}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Model */}
        <div>
          <label className="mb-1 block text-[11px] font-medium" style={{ color: palette.muted }}>
            Model
          </label>
          <input
            type="text"
            value={entry.model}
            onChange={(e) => updateSelected({ model: e.target.value })}
            placeholder={meta.defaultModel}
            className="w-full rounded-md px-2.5 py-1.5 font-mono text-[11.5px] outline-none"
            style={{
              backgroundColor: palette.bg,
              color: palette.text,
              border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
            }}
          />
          <div className="mt-1.5 flex flex-wrap gap-1">
            {meta.suggestedModels.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => updateSelected({ model: m })}
                className="cursor-pointer rounded px-2 py-0.5 font-mono text-[10px] transition-colors hover:bg-white/5"
                style={{
                  backgroundColor:
                    entry.model === m ? hexWithAlpha(palette.accent, 0.16) : hexWithAlpha(palette.bg, 0.55),
                  color: entry.model === m ? palette.accent : palette.muted,
                  border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                }}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        {/* Custom Base URL (for OpenAI, DeepSeek, OpenCode) */}
        {meta.supportsCustomBaseUrl && (
          <div>
            <label className="mb-1 block text-[11px] font-medium" style={{ color: palette.muted }}>
              API Base URL
            </label>
            <input
              type="text"
              value={entry.baseUrl ?? meta.defaultBaseUrl ?? ''}
              onChange={(e) => updateSelected({ baseUrl: e.target.value })}
              placeholder={meta.defaultBaseUrl}
              className="w-full rounded-md px-2.5 py-1.5 font-mono text-[11.5px] outline-none"
              style={{
                backgroundColor: palette.bg,
                color: palette.text,
                border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
              }}
            />
          </div>
        )}

        {/* Save Actions */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-[11px]" style={{ color: hexWithAlpha(palette.muted, 0.8) }}>
            Saved to <code className="font-mono">app.json</code> in AppData (never inside your project repo).
          </span>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave(true)}
            className="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-3 text-[11.5px] font-semibold disabled:opacity-60"
            style={{ backgroundColor: palette.accent, color: palette.bg }}
          >
            {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
            <span>Save &amp; Use {meta.shortLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
