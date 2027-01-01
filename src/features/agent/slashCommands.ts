/**
 * @file src/features/agent/slashCommands.ts
 * @description Pure `/slash` command catalog and parser for the Engineering Mentor composer.
 * Supports fast keyboard-driven workflows (`/fix`, `/explain`, `/test`, `/review`, `/diff`, `/clear`).
 */
import type { AgentMode } from './directAgentTools';

export interface AgentSlashCommand {
  id: 'fix' | 'explain' | 'test' | 'review' | 'diff' | 'clear';
  trigger: string;
  label: string;
  description: string;
  preferredMode?: AgentMode;
  autoSubmit?: boolean;
  isAction?: boolean;
  buildPrompt: (args: string, activeFilePath: string | null) => string;
}

export const AGENT_SLASH_COMMANDS: AgentSlashCommand[] = [
  {
    id: 'fix',
    trigger: '/fix',
    label: 'Fix issue',
    description: 'Diagnose and propose a ready-to-apply patch',
    preferredMode: 'edit',
    buildPrompt: (args, activeFile) =>
      args
        ? `Fix the following issue${activeFile ? ` in ${activeFile}` : ''}: ${args}. Use suggest_code_change with a minimal patch.`
        : `Find and fix the most important bug or diagnostic error${activeFile ? ` in ${activeFile}` : ' in the attached context'}. Use suggest_code_change with a minimal patch.`,
  },
  {
    id: 'explain',
    trigger: '/explain',
    label: 'Explain code',
    description: 'Walk through how this works concisely',
    preferredMode: 'explain',
    buildPrompt: (args, activeFile) =>
      args
        ? `Explain concisely: ${args}${activeFile ? ` (context: ${activeFile})` : ''}`
        : `Explain how ${activeFile ?? 'the attached code'} works, focusing on key logic, data flow, and any subtle gotchas.`,
  },
  {
    id: 'test',
    trigger: '/test',
    label: 'Write tests',
    description: 'Suggest targeted unit tests for edge cases',
    preferredMode: 'edit',
    buildPrompt: (args, activeFile) =>
      args
        ? `Write concise unit tests for: ${args}${activeFile ? ` (from ${activeFile})` : ''}.`
        : `Suggest focused unit tests covering happy paths and edge cases for ${activeFile ?? 'the attached code'}.`,
  },
  {
    id: 'review',
    trigger: '/review',
    label: 'Review code',
    description: 'Check bugs, edge cases, and maintainability',
    preferredMode: 'explain',
    buildPrompt: (args, activeFile) =>
      args
        ? `Review the following for bugs, edge cases, and clarity: ${args}`
        : `Review ${activeFile ?? 'the attached code'} for bugs, edge cases, security/performance pitfalls, and one high-impact improvement.`,
  },
  {
    id: 'diff',
    trigger: '/diff',
    label: 'Propose patch',
    description: 'Switch to Edit mode and emit a diff card',
    preferredMode: 'edit',
    buildPrompt: (args, activeFile) =>
      args
        ? `Propose a focused diff patch for ${activeFile ?? 'the relevant file'}: ${args}`
        : `Suggest one high-impact focused improvement for ${activeFile ?? 'the active file'} using suggest_code_change so I can review and apply the diff.`,
  },
  {
    id: 'clear',
    trigger: '/clear',
    label: 'New session',
    description: 'Start a fresh Mentor conversation',
    isAction: true,
    buildPrompt: () => '',
  },
];

/** Returns matching slash commands when the composer starts with `/<word>` (no newline). */
export function matchSlashCommands(input: string): AgentSlashCommand[] {
  const trimmed = input.trimStart();
  if (!trimmed.startsWith('/') || trimmed.includes('\n')) return [];
  const spaceIdx = trimmed.indexOf(' ');
  if (spaceIdx !== -1) return [];
  const query = trimmed.slice(1).toLowerCase();
  return AGENT_SLASH_COMMANDS.filter(
    (cmd) =>
      !query ||
      cmd.id.startsWith(query) ||
      cmd.label.toLowerCase().includes(query)
  );
}

/** Parses an explicit leading slash command on submit (e.g. `/fix broken comma`). */
export function parseLeadingSlashCommand(
  input: string,
  activeFilePath: string | null
): { command: AgentSlashCommand; prompt: string } | null {
  const trimmed = input.trim();
  if (!trimmed.startsWith('/')) return null;
  const match = trimmed.match(/^\/([a-zA-Z]+)(?:\s+([\s\S]*))?$/);
  if (!match) return null;
  const cmdId = match[1].toLowerCase();
  const cmd = AGENT_SLASH_COMMANDS.find((c) => c.id === cmdId);
  if (!cmd) return null;
  const args = (match[2] ?? '').trim();
  return { command: cmd, prompt: cmd.buildPrompt(args, activeFilePath) };
}
