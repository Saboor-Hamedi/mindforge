/**
 * @file src/features/agent/terminalContextStore.ts
 * @description Lightweight in-memory ring buffer capturing recent terminal output,
 * last executed command, and exit status so the Agent Composer can attach the latest
 * terminal output or error snippet in one click with zero UI polling overhead.
 */

export interface TerminalContextSnapshot {
  lastCommand: string;
  outputTail: string;
  exitCode: number | null;
  updatedAt: number;
  hasError: boolean;
}

const MAX_BUFFER_CHARS = 4800;
const ERROR_PATTERN = /\b(error|exception|traceback|syntaxerror|typeerror|referenceerror|failed|panic|errno|cannot find|not found|command not found|segfault|unhandled)\b/i;

// Matches standard CSI, OSC, and single-char ANSI escape sequences
const ANSI_ESCAPE_RE = /\x1B(?:\][^\x07\x1B]*(?:\x07|\x1B\\)|\[[0-?]*[ -/]*[@-~]|[@-Z\\-_])/g;

/** Removes ANSI escape codes and normalizes carriage returns for clean LLM context. */
export function stripAnsi(raw: string): string {
  return raw
    .replace(ANSI_ESCAPE_RE, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
}

let bufferText = '';
let lastCommand = '';
let lastExitCode: number | null = null;
let updatedAt = 0;

const listeners = new Set<() => void>();
let notifyTimer: number | null = null;

function emitChangeSoon(): void {
  if (typeof window === 'undefined') return;
  if (notifyTimer !== null) return;
  notifyTimer = window.setTimeout(() => {
    notifyTimer = null;
    listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        /* listener isolation */
      }
    });
  }, 180);
}

export function recordTerminalCommand(command: string): void {
  const cleaned = command.trim();
  if (!cleaned) return;
  lastCommand = cleaned;
  lastExitCode = null;
  bufferText = '';
  updatedAt = Date.now();
  emitChangeSoon();
}

export function recordTerminalOutput(rawChunk: string): void {
  if (!rawChunk) return;
  const clean = stripAnsi(rawChunk);
  if (!clean) return;
  bufferText += clean;
  if (bufferText.length > MAX_BUFFER_CHARS) {
    bufferText = bufferText.slice(bufferText.length - MAX_BUFFER_CHARS);
  }
  updatedAt = Date.now();
  emitChangeSoon();
}

export function recordTerminalExit(exitCode: number | null): void {
  lastExitCode = exitCode;
  updatedAt = Date.now();
  emitChangeSoon();
}

export function clearTerminalContext(): void {
  bufferText = '';
  lastCommand = '';
  lastExitCode = null;
  updatedAt = 0;
  emitChangeSoon();
}

export function getTerminalContextSnapshot(): TerminalContextSnapshot {
  const trimmed = bufferText.trim();
  const hasError = (typeof lastExitCode === 'number' && lastExitCode !== 0) || ERROR_PATTERN.test(trimmed);
  return {
    lastCommand,
    outputTail: trimmed,
    exitCode: lastExitCode,
    updatedAt,
    hasError,
  };
}

/** Formats a compact, token-efficient terminal snippet capped at `maxChars`. */
export function formatTerminalContextSnippet(snapshot: TerminalContextSnapshot, maxChars = 1600): string {
  const lines: string[] = [];
  if (snapshot.lastCommand) {
    const exitNote = snapshot.exitCode !== null ? ` (exit ${snapshot.exitCode})` : '';
    lines.push(`Command: \`${snapshot.lastCommand}\`${exitNote}`);
  }
  const tail = snapshot.outputTail.trim();
  if (tail) {
    const clipped = tail.length > maxChars ? `…\n${tail.slice(tail.length - maxChars)}` : tail;
    lines.push('```text\n' + clipped + '\n```');
  }
  return lines.join('\n');
}

export function subscribeTerminalContext(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
