/**
 * @file src/features/terminal/terminalHelpers.tsx
 * @description Shared constants, storage helpers, SSE parser, clickable traceback
 * renderer, and teardown utilities for the InteractiveTerminal component.
 */
import React from 'react';
import { TerminalSessionConfig } from '../../types';
import { getAppConfig, setAppConfig } from '../../utils/appConfigStore';
import { normalizeWorkspaceRootKey } from '../../utils/workspacePath';

export interface TerminalEntry {
  id: string;
  kind: 'output' | 'command' | 'error' | 'info';
  text: string;
}

export interface RuntimeSessionState {
  entries: TerminalEntry[];
  cwd: string;
  gitBranch: string;
  running: boolean;
  history: string[];
  lastElapsedMs?: number;
  lastExitCode?: number;
}

export type TerminalPanelTab = 'terminal' | 'problems' | 'debug';

export interface TerminalHeaderTabsVisibility {
  terminal: boolean;
  problems: boolean;
  debug: boolean;
}

export interface TerminalPrefs {
  activeSessionId: string;
  activeSessionByWorkspace?: Record<string, string>;
  panelHeight: number;
  sessionsOpen: boolean;
  sessionsWidth: number;
  activeTab?: TerminalPanelTab;
  visibleTabs?: TerminalHeaderTabsVisibility;
}

export const DEFAULT_TERMINAL_WORKSPACE_KEY = '__default__';
export const MAX_TERMINAL_WORKSPACE_PREFS = 20;
export const TERMINAL_OPEN_BY_WS_KEY = 'mindforge_terminal_open_by_ws_v1';

export function getTerminalWorkspaceKey(workspaceRootPath?: string | null): string {
  const norm = workspaceRootPath ? normalizeWorkspaceRootKey(workspaceRootPath) : '';
  return norm || DEFAULT_TERMINAL_WORKSPACE_KEY;
}

export function getSessionsForWorkspace(
  sessions: TerminalSessionConfig[],
  workspaceKey: string
): TerminalSessionConfig[] {
  return sessions.filter((s) => (s.workspaceKey || DEFAULT_TERMINAL_WORKSPACE_KEY) === workspaceKey);
}

/** Keeps a workspace-keyed map bounded by retaining the most recently touched entries. */
export function pruneWorkspaceRecord<T>(
  record: Record<string, T>,
  maxEntries = MAX_TERMINAL_WORKSPACE_PREFS
): Record<string, T> {
  const entries = Object.entries(record);
  if (entries.length <= maxEntries) return record;
  return Object.fromEntries(entries.slice(entries.length - maxEntries));
}

export function loadTerminalOpenMap(): Record<string, boolean> {
  const raw = getAppConfig<unknown>(TERMINAL_OPEN_BY_WS_KEY, {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof k === 'string' && k && typeof v === 'boolean') {
      clean[k] = v;
    }
  }
  return pruneWorkspaceRecord(clean);
}

export function loadTerminalOpenForWorkspace(workspaceRootPath?: string | null): boolean {
  const key = getTerminalWorkspaceKey(workspaceRootPath);
  return Boolean(loadTerminalOpenMap()[key]);
}

export function saveTerminalOpenForWorkspace(
  workspaceRootPath: string | null | undefined,
  open: boolean
): void {
  const key = getTerminalWorkspaceKey(workspaceRootPath);
  const current = loadTerminalOpenMap();
  // Delete and re-insert so iteration order reflects most recently touched workspace.
  delete current[key];
  current[key] = open;
  setAppConfig(TERMINAL_OPEN_BY_WS_KEY, pruneWorkspaceRecord(current));
}

export function removeTerminalOpenForWorkspace(workspaceRootPath: string): void {
  const key = getTerminalWorkspaceKey(workspaceRootPath);
  const current = loadTerminalOpenMap();
  if (!(key in current)) return;
  delete current[key];
  setAppConfig(TERMINAL_OPEN_BY_WS_KEY, current);
}

/** Upper bound on retained scrollback entries per terminal session to cap memory and render cost. */
export const MAX_SCROLLBACK_ENTRIES = 320;
export const MAX_HISTORY_ENTRIES = 100;

export const SESSIONS_STORAGE_KEY = 'mindforge_terminal_sessions_v2';
export const PREFS_STORAGE_KEY = 'mindforge_terminal_prefs_v2';

export const SESSION_COLORS: Array<{ label: string; hex: string }> = [
  { label: 'Emerald', hex: '#34D399' },
  { label: 'Cyan', hex: '#22D3EE' },
  { label: 'Blue', hex: '#60A5FA' },
  { label: 'Violet', hex: '#A78BFA' },
  { label: 'Rose', hex: '#FB7185' },
  { label: 'Amber', hex: '#FBBF24' },
  { label: 'Orange', hex: '#FB923C' },
  { label: 'Lime', hex: '#A3E635' },
  { label: 'Pink', hex: '#F472B6' },
  { label: 'Slate', hex: '#94A3B8' },
];

export const DEFAULT_SESSIONS: TerminalSessionConfig[] = [
  { id: 'sess_main', name: 'bash', color: '#34D399', shell: 'bash' },
];

export const DEFAULT_PREFS: TerminalPrefs = {
  activeSessionId: 'sess_main',
  panelHeight: 272,
  sessionsOpen: true,
  sessionsWidth: 184,
};

/** Bounded append helper keeping scrollback strictly within MAX_SCROLLBACK_ENTRIES. */
export function appendScrollback(
  entries: TerminalEntry[],
  addition: TerminalEntry | TerminalEntry[]
): TerminalEntry[] {
  const list = Array.isArray(addition) ? addition : [addition];
  const merged = entries.concat(list);
  return merged.length > MAX_SCROLLBACK_ENTRIES
    ? merged.slice(merged.length - MAX_SCROLLBACK_ENTRIES)
    : merged;
}

export function loadSavedSessions(): TerminalSessionConfig[] {
  const saved = getAppConfig<TerminalSessionConfig[]>(SESSIONS_STORAGE_KEY, DEFAULT_SESSIONS);
  if (!Array.isArray(saved) || saved.length === 0) return DEFAULT_SESSIONS;
  const clean = saved.filter(
    (s) => s && typeof s.id === 'string' && typeof s.name === 'string' && s.shell !== 'sql'
  );
  return clean.length > 0 ? clean : DEFAULT_SESSIONS;
}

export function loadSavedPrefs(): TerminalPrefs {
  const saved = getAppConfig<Partial<TerminalPrefs>>(PREFS_STORAGE_KEY, DEFAULT_PREFS);
  const byWs =
    saved.activeSessionByWorkspace && typeof saved.activeSessionByWorkspace === 'object'
      ? Object.fromEntries(
          Object.entries(saved.activeSessionByWorkspace).filter(
            (e): e is [string, string] => typeof e[0] === 'string' && typeof e[1] === 'string'
          )
        )
      : {};
  return {
    activeSessionId: typeof saved.activeSessionId === 'string' ? saved.activeSessionId : 'sess_main',
    activeSessionByWorkspace: byWs,
    panelHeight:
      typeof saved.panelHeight === 'number'
        ? Math.max(140, Math.min(720, saved.panelHeight))
        : 272,
    sessionsOpen: typeof saved.sessionsOpen === 'boolean' ? saved.sessionsOpen : true,
    sessionsWidth:
      typeof saved.sessionsWidth === 'number'
        ? Math.max(118, Math.min(340, saved.sessionsWidth))
        : 184,
  };
}

export function formatShortCwd(fullPath: string): string {
  if (!fullPath) return '~';
  const norm = fullPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const parts = norm.split('/').filter(Boolean);
  if (parts.length <= 2) return norm || '/';
  return `…/${parts.slice(-2).join('/')}`;
}

/**
 * Turns Python tracebacks (`File "x.py", line 12`) and `path/file.ts:42`
 * tokens into clickable buttons that jump straight to that file and line.
 */
export function renderClickableTerminalLine(
  line: string,
  onJump: (path: string, lineNum: number) => void,
  accentColor: string
): React.ReactNode {
  const tokenRe =
    /(File\s+"([^"]+)",\s+line\s+(\d+))|((?:[\w.-]+\/)*[\w.-]+\.(?:py|ts|tsx|js|jsx|sql|lua|md|json|css|html|rs):(\d+))/g;

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  let keyIdx = 0;

  while ((m = tokenRe.exec(line)) !== null) {
    if (m.index > lastIndex) parts.push(line.slice(lastIndex, m.index));
    if (m[1]) {
      const targetPath = m[2];
      const lineNum = Number(m[3]);
      parts.push(
        <button
          key={`lnk_${keyIdx++}`}
          type="button"
          onClick={() => onJump(targetPath, lineNum)}
          className="cursor-pointer underline decoration-dotted underline-offset-2 transition-opacity hover:opacity-80"
          style={{ color: accentColor }}
          title={`Jump to ${targetPath}:${lineNum}`}
        >
          {m[1]}
        </button>
      );
    } else if (m[4]) {
      const fullMatch = m[4];
      const colonIdx = fullMatch.lastIndexOf(':');
      const targetPath = fullMatch.slice(0, colonIdx);
      const lineNum = Number(m[5]);
      parts.push(
        <button
          key={`lnk_${keyIdx++}`}
          type="button"
          onClick={() => onJump(targetPath, lineNum)}
          className="cursor-pointer underline decoration-dotted underline-offset-2 transition-opacity hover:opacity-80"
          style={{ color: accentColor }}
          title={`Jump to ${targetPath}:${lineNum}`}
        >
          {fullMatch}
        </button>
      );
    }
    lastIndex = m.index + m[0].length;
  }

  if (lastIndex === 0) return line;
  if (lastIndex < line.length) parts.push(line.slice(lastIndex));
  return parts;
}

/** Parses SSE events from a streaming Response body chunk-by-chunk with low latency. */
export async function readSseStream(
  response: Response,
  onEvent: (event: string, data: Record<string, unknown>) => void
): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) return;
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary: number;
    while ((boundary = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      let eventName = 'message';
      let dataLine = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
      }
      if (dataLine) {
        try {
          onEvent(eventName, JSON.parse(dataLine) as Record<string, unknown>);
        } catch {
          // skip malformed SSE frame
        }
      }
    }
  }
}

/**
 * Best-effort backend session teardown for web-mode persistent bash sessions.
 * Uses `navigator.sendBeacon` when called from `beforeunload` so the kernel
 * process is reliably closed even as the tab navigates away or reloads.
 */
export function closeRemoteTerminalSession(sessionId: string, useBeacon = false): void {
  const payload = JSON.stringify({ sessionId });
  if (useBeacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    try {
      const blob = new Blob([payload], { type: 'application/json' });
      if (navigator.sendBeacon('/api/terminal/close', blob)) return;
    } catch {
      // fall through to fetch keepalive
    }
  }
  void fetch('/api/terminal/close', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
    keepalive: true,
  }).catch(() => {});
}
