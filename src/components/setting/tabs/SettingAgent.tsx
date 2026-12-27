/**
 * @file src/components/setting/tabs/SettingAgent.tsx
 * @description AI Agent tab inside SettingPanel wrapping AgentProviderSettings in a crisp container.
 */
import React from 'react';
import { ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import { AgentProviderSettings } from '../../../features/agent/AgentProviderSettings';

interface SettingAgentProps {
  palette: ThemePalette;
  onStatusToast?: (msg: string) => void;
}

export const SettingAgent: React.FC<SettingAgentProps> = ({ palette, onStatusToast }) => (
  <div
    className="overflow-hidden rounded-[8px] p-4"
    style={{
      backgroundColor: palette.isLight
        ? hexWithAlpha('#FFFFFF', 0.9)
        : hexWithAlpha(palette.sidebarBg, 0.72),
      border: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.62 : 0.45)}`,
    }}
  >
    <AgentProviderSettings palette={palette} onStatusToast={onStatusToast} />
  </div>
);
