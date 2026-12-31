/**
 * @file src/features/terminal/terminalProfiles.ts
 * @description Shell profile detection, persistence, default-profile selection,
 * and shell badge metadata for the VS Code-style terminal profile picker.
 */
import { invoke } from '@tauri-apps/api/core';
import { TerminalShellProfile } from '../../types';
import { getAppConfig, removeAppConfig, setAppConfig } from '../../utils/appConfigStore';
import { isTauriRuntime } from '../../utils/tauriBridge';

export const DEFAULT_PROFILE_STORAGE_KEY = 'mindforge_terminal_default_profile_v1';

export function loadDefaultProfileId(): string | null {
  const saved = getAppConfig<string | null>(DEFAULT_PROFILE_STORAGE_KEY, null);
  return typeof saved === 'string' && saved.trim() ? saved.trim() : null;
}

export function saveDefaultProfileId(profileId: string | null): void {
  if (!profileId || !profileId.trim()) {
    removeAppConfig(DEFAULT_PROFILE_STORAGE_KEY);
  } else {
    setAppConfig(DEFAULT_PROFILE_STORAGE_KEY, profileId.trim());
  }
}

export function getFallbackProfiles(): TerminalShellProfile[] {
  const isWin =
    typeof navigator !== 'undefined' && navigator.platform.toLowerCase().includes('win');
  if (isWin) {
    return [
      { id: 'pwsh', name: 'PowerShell 7', path: 'pwsh.exe', args: ['-NoLogo'], icon: 'powershell', isDefault: true },
      { id: 'powershell', name: 'Windows PowerShell', path: 'powershell.exe', args: ['-NoLogo'], icon: 'powershell', isDefault: false },
      { id: 'git-bash', name: 'Git Bash', path: 'bash.exe', args: ['-l', '-i'], icon: 'bash', isDefault: false },
      { id: 'cmd', name: 'Command Prompt', path: 'cmd.exe', args: [], icon: 'cmd', isDefault: false },
    ];
  }
  return [
    { id: 'zsh', name: 'Zsh', path: '/bin/zsh', args: ['-l'], icon: 'zsh', isDefault: true },
    { id: 'bash', name: 'Bash', path: '/bin/bash', args: ['-l'], icon: 'bash', isDefault: false },
    { id: 'sh', name: 'sh', path: '/bin/sh', args: [], icon: 'shell', isDefault: false },
  ];
}

export async function fetchShellProfiles(refresh = false): Promise<TerminalShellProfile[]> {
  if (isTauriRuntime()) {
    try {
      const list = await invoke<TerminalShellProfile[]>('pty_list_profiles', { refresh });
      if (Array.isArray(list) && list.length > 0) return list;
    } catch {
      // fall through
    }
  } else {
    try {
      const resp = await fetch(`/api/terminal/profiles${refresh ? '?refresh=1' : ''}`);
      if (resp.ok) {
        const data = (await resp.json()) as { profiles?: TerminalShellProfile[] };
        if (Array.isArray(data.profiles) && data.profiles.length > 0) {
          return data.profiles;
        }
      }
    } catch {
      // fall through
    }
  }
  return getFallbackProfiles();
}

export interface ShellBadgeInfo {
  short: string;
  label: string;
  color: string;
}

export function getShellBadge(profileIdOrShell?: string): ShellBadgeInfo {
  const key = (profileIdOrShell || 'shell').toLowerCase();
  switch (key) {
    case 'pwsh':
      return { short: 'PS7', label: 'PowerShell 7', color: '#38BDF8' };
    case 'powershell':
    case 'ps':
      return { short: 'PS', label: 'PowerShell', color: '#60A5FA' };
    case 'git-bash':
    case 'gitbash':
      return { short: 'bash', label: 'Git Bash', color: '#34D399' };
    case 'bash':
      return { short: 'bash', label: 'Bash', color: '#34D399' };
    case 'zsh':
      return { short: 'zsh', label: 'Zsh', color: '#A78BFA' };
    case 'fish':
      return { short: 'fish', label: 'Fish', color: '#FB923C' };
    case 'cmd':
      return { short: 'cmd', label: 'Command Prompt', color: '#94A3B8' };
    case 'wsl':
      return { short: 'WSL', label: 'WSL', color: '#FBBF24' };
    case 'nu':
      return { short: 'nu', label: 'Nushell', color: '#2DD4BF' };
    case 'sql':
      return { short: 'SQL', label: 'SQL', color: '#F472B6' };
    case 'python':
      return { short: 'py', label: 'Python', color: '#FACC15' };
    default:
      return { short: key.slice(0, 4) || 'sh', label: key || 'Shell', color: '#94A3B8' };
  }
}

export function resolveEffectiveDefaultProfile(
  profiles: TerminalShellProfile[],
  savedDefaultId: string | null
): TerminalShellProfile | null {
  if (profiles.length === 0) return null;
  if (savedDefaultId) {
    const found = profiles.find((p) => p.id === savedDefaultId);
    if (found) return found;
  }
  return profiles.find((p) => p.isDefault) ?? profiles[0] ?? null;
}
