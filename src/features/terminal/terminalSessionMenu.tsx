/**
 * @file src/features/terminal/terminalSessionMenu.tsx
 * @description Context-menu item builder for terminal sessions in InteractiveTerminal.
 */
import React from 'react';
import { Copy, Edit3, RotateCcw, Sparkles, Trash2, X } from 'lucide-react';
import { TerminalSessionConfig } from '../../types';
import { MenuEntry } from '../../components/ui';

export interface BuildSessionMenuArgs {
  menuSession: TerminalSessionConfig | null;
  menuPoint: { x: number; y: number } | null;
  totalSessions: number;
  nativePtyMode?: boolean;
  onStartRename: (session: TerminalSessionConfig) => void;
  onOpenColorPicker: (sessionId: string, pos: { x: number; y: number }) => void;
  onDuplicate: (sessionId: string) => void;
  onClear: (sessionId: string) => void;
  onRestart: (session: TerminalSessionConfig) => void;
  onResetProfileClean?: (session: TerminalSessionConfig) => void;
  onClose: (sessionId: string) => void;
}

export function buildTerminalSessionMenuItems({
  menuSession,
  menuPoint,
  totalSessions,
  nativePtyMode,
  onStartRename,
  onOpenColorPicker,
  onDuplicate,
  onClear,
  onRestart,
  onResetProfileClean,
  onClose,
}: BuildSessionMenuArgs): MenuEntry[] {
  if (!menuSession) return [];
  return [
    {
      id: 'rename',
      label: 'Rename Session',
      icon: <Edit3 className="h-3.5 w-3.5" />,
      onSelect: () => onStartRename(menuSession),
    },
    {
      id: 'color',
      label: 'Change Color…',
      icon: <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: menuSession.color }} />,
      onSelect: () =>
        onOpenColorPicker(menuSession.id, { x: menuPoint?.x ?? 200, y: menuPoint?.y ?? 200 }),
    },
    {
      id: 'duplicate',
      label: 'Duplicate Session',
      icon: <Copy className="h-3.5 w-3.5" />,
      onSelect: () => onDuplicate(menuSession.id),
    },
    { kind: 'separator', id: 'sep1' },
    {
      id: 'clear',
      label: 'Clear Output',
      icon: <Trash2 className="h-3.5 w-3.5" />,
      onSelect: () => onClear(menuSession.id),
    },
    {
      id: 'restart',
      label: 'Restart Shell',
      icon: <RotateCcw className="h-3.5 w-3.5" />,
      onSelect: () => onRestart(menuSession),
    },
    ...(nativePtyMode && onResetProfileClean
      ? [
          {
            id: 'reset-clean',
            label: 'Reset Profile (Clean Shell)',
            icon: <Sparkles className="h-3.5 w-3.5" />,
            onSelect: () => onResetProfileClean(menuSession),
          },
        ]
      : []),
    ...(totalSessions > 1
      ? [
          { kind: 'separator' as const, id: 'sep2' },
          {
            id: 'close',
            label: 'Kill & Close',
            icon: <X className="h-3.5 w-3.5" />,
            danger: true,
            onSelect: () => onClose(menuSession.id),
          },
        ]
      : []),
  ];
}

export async function resolveAndOpenWorkspaceFromTerminal(params: {
  sessionId: string;
  target: string;
  cwd: string;
  onOpenWorkspacePath: (absPath: string) => Promise<void> | void;
}): Promise<{ ok: true; path: string } | { ok: false; error: string }> {
  try {
    const resp = await fetch('/api/terminal/resolve-path', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: params.sessionId, target: params.target, cwd: params.cwd }),
    });
    const data = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      path?: string;
      error?: string;
    } | null;
    if (!resp.ok || !data?.ok || !data.path) {
      return { ok: false, error: data?.error || 'Could not resolve directory' };
    }
    await params.onOpenWorkspacePath(data.path);
    return { ok: true, path: data.path };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to open workspace',
    };
  }
}
