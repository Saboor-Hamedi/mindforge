/**
 * @file src/features/agent/AgentModelQuickSwitch.tsx
 * @description Compact, borderless model & provider quick-switch trigger + upward dropdown
 * inside the Engineering Mentor composer. Reuses `AGENT_PROVIDERS` and `DropdownContainer`
 * so users can swap models or providers on the fly without leaving the chat.
 */
import React, { useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Settings2 } from 'lucide-react';
import type { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { DropdownContainer } from '../../components/ui';
import {
  AGENT_PROVIDERS,
  type AgentConfigState,
  type AgentProviderId,
} from './agentConfig';

export interface AgentModelQuickSwitchProps {
  palette: ThemePalette;
  agentConfig: AgentConfigState;
  onSelectModel: (providerId: AgentProviderId, model: string) => void;
  onOpenAgentSettings?: () => void;
}

export const AgentModelQuickSwitch: React.FC<AgentModelQuickSwitchProps> = React.memo(
  ({ palette, agentConfig, onSelectModel, onOpenAgentSettings }) => {
    const [open, setOpen] = useState(false);
    const triggerRef = useRef<HTMLButtonElement | null>(null);

    const activeProvider = agentConfig.activeProvider;
    const activeEntry = agentConfig.providers[activeProvider];
    const activeMeta = useMemo(
      () => AGENT_PROVIDERS.find((p) => p.id === activeProvider) ?? AGENT_PROVIDERS[0],
      [activeProvider]
    );
    const activeModel = activeEntry?.model || activeMeta.defaultModel;
    const hasKey = Boolean(activeEntry?.apiKey?.trim());

    const shortModel = useMemo(() => {
      if (activeModel.length <= 22) return activeModel;
      return `${activeModel.slice(0, 20)}…`;
    }, [activeModel]);

    return (
      <>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          data-tooltip={`${activeMeta.label} · ${activeModel}${hasKey ? '' : ' (no key)'}`}
          data-tooltip-pos="top"
          aria-haspopup="listbox"
          aria-expanded={open}
          className="inline-flex h-6 max-w-[170px] cursor-pointer items-center gap-1.5 rounded-[6px] px-1.5 text-[11px] font-medium transition-colors hover:bg-[var(--mf-hover-strong)]"
          style={{ color: hasKey ? hexWithAlpha(palette.text, 0.82) : palette.muted }}
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{
              backgroundColor: hasKey ? '#10B981' : hexWithAlpha('#F59E0B', 0.85),
            }}
          />
          <span className="truncate font-mono text-[10.5px]">{shortModel}</span>
          <ChevronDown
            className="h-3 w-3 shrink-0 opacity-60 transition-transform"
            style={{ transform: open ? 'rotate(180deg)' : undefined }}
          />
        </button>

        <DropdownContainer
          open={open}
          anchorRef={triggerRef}
          palette={palette}
          placement="top-end"
          width={244}
          maxHeight={320}
          offset={6}
          onClose={() => setOpen(false)}
          bodyClassName="p-1.5"
          footer={
            onOpenAgentSettings ? (
              <div className="p-1.5 pt-0">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenAgentSettings();
                  }}
                  className="mf-menu-row flex min-h-[28px] w-full cursor-pointer items-center gap-2 rounded-[6px] px-2.5 py-1 text-left text-[11.5px] font-medium"
                  style={{ color: palette.accent }}
                >
                  <Settings2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Manage keys &amp; endpoints…</span>
                </button>
              </div>
            ) : undefined
          }
        >
          <div className="space-y-1.5">
            {AGENT_PROVIDERS.map((provider) => {
              const entry = agentConfig.providers[provider.id];
              const providerHasKey = Boolean(entry?.apiKey?.trim());
              const models = Array.from(
                new Set([
                  ...(entry?.model ? [entry.model] : []),
                  ...provider.suggestedModels,
                ])
              );
              return (
                <div key={provider.id} className="space-y-0.5">
                  <div
                    className="flex items-center justify-between px-2.5 pt-1 pb-0.5 text-[10px] font-semibold tracking-wider uppercase"
                    style={{ color: hexWithAlpha(palette.muted, 0.78) }}
                  >
                    <span>{provider.shortLabel}</span>
                    {!providerHasKey && (
                      <span
                        className="text-[9.5px] font-normal tracking-normal normal-case"
                        style={{ color: hexWithAlpha('#F59E0B', 0.85) }}
                      >
                        no key
                      </span>
                    )}
                  </div>
                  {models.map((model) => {
                    const isSelected = activeProvider === provider.id && activeModel === model;
                    return (
                      <button
                        key={`${provider.id}:${model}`}
                        type="button"
                        onClick={() => {
                          onSelectModel(provider.id, model);
                          setOpen(false);
                        }}
                        className="mf-menu-row flex min-h-[27px] w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-1 text-left font-mono text-[11px]"
                        style={{
                          color: isSelected ? palette.accent : palette.text,
                          backgroundColor: isSelected ? hexWithAlpha(palette.accent, 0.12) : undefined,
                        }}
                      >
                        <span className="truncate">{model}</span>
                        {isSelected && <Check className="h-3 w-3 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </DropdownContainer>
      </>
    );
  }
);

AgentModelQuickSwitch.displayName = 'AgentModelQuickSwitch';
