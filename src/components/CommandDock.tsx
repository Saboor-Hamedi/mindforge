/**
 * @file src/components/CommandDock.tsx
 * @description Compatibility shim forwarding to the unified `CommandPalette` in
 * `src/features/commandPalette/CommandPalette.tsx`.
 * @calledBy Legacy imports referencing `components/CommandDock`
 */
import React from 'react';
import { ThemePalette } from '../types';
import { CommandPalette } from '../features/commandPalette';

interface CommandDockProps {
  open: boolean;
  history: string[];
  palette: ThemePalette;
  fontFamily: string;
  onExecute: (command: string) => void;
  onClose: () => void;
}

export const CommandDock: React.FC<CommandDockProps> = ({
  open,
  history,
  palette,
  fontFamily,
  onExecute,
  onClose,
}) => (
  <CommandPalette
    open={open}
    initialMode="colon"
    files={[]}
    history={history}
    palette={palette}
    fontFamily={fontFamily}
    onSelectFile={() => {}}
    onCreateFileByPath={() => {}}
    onRunCommand={onExecute}
    onClose={onClose}
  />
);
