/**
 * @file src/components/setting/tabs/SettingAgent.tsx
 * @description AI Agent tab inside SettingPanel wrapping AgentProviderSettings in a crisp container.
 */
import React from 'react';
import { ThemePalette } from '../../../types';
import { AgentProviderSettings } from '../../../features/agent/AgentProviderSettings';

interface SettingAgentProps {
  palette: ThemePalette;
  onStatusToast?: (msg: string) => void;
}

export const SettingAgent: React.FC<SettingAgentProps> = ({ palette, onStatusToast }) => (
  <AgentProviderSettings palette={palette} onStatusToast={onStatusToast} />
);
