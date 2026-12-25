/**
 * @file src/features/learn/LearnerWelcomeCard.tsx
 * @description Minimalist, distraction-free empty editor canvas shown when no file tab
 * is open. Displays a subtle app mark and quiet keyboard-driven quick actions.
 * @calledBy src/appContainer/AppEditorPane.tsx
 * @collaborators
 *  - src/data/themes.ts (hexWithAlpha)
 */
import React from 'react';
import { Database, FileCode2, FilePlus2 } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { PracticeSnippet } from './practiceSnippets';

interface LearnerWelcomeCardProps {
  palette: ThemePalette;
  onNewPythonFile: () => void;
  onNewSqlQuery: () => void;
  onConnectDatabase: () => void;
  onOpenSnippet: (snippet: PracticeSnippet) => void;
}

export const LearnerWelcomeCard: React.FC<LearnerWelcomeCardProps> = ({
  palette,
  onNewPythonFile,
  onNewSqlQuery,
  onConnectDatabase,
}) => {
  const actions = [
    {
      label: 'New Python File',
      shortcut: 'F5 to run',
      icon: <FileCode2 className="h-3.5 w-3.5" />,
      onClick: onNewPythonFile,
    },
    {
      label: 'New SQL Query',
      shortcut: 'Ctrl+Enter',
      icon: <FilePlus2 className="h-3.5 w-3.5" />,
      onClick: onNewSqlQuery,
    },
    {
      label: 'Connect Database',
      shortcut: 'Ctrl+,',
      icon: <Database className="h-3.5 w-3.5" />,
      onClick: onConnectDatabase,
    },
  ];

  return (
    <div
      className="flex flex-1 flex-col items-center justify-center px-6 py-10 select-none"
      style={{
        color: palette.muted,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      <div className="flex w-full max-w-xs flex-col items-center gap-6">
        {/* Quiet Monochrome App Mark */}
        <div className="flex flex-col items-center gap-2 opacity-65">
          <img
            src="/icon.png"
            alt="MF IDE"
            className="h-10 w-10 rounded-xl object-contain opacity-85"
          />
          <span
            className="font-mono text-[11px] font-medium tracking-[0.18em] uppercase"
            style={{ color: hexWithAlpha(palette.muted, 0.8) }}
          >
            MF IDE
          </span>
        </div>

        {/* Clean Minimal Action Rows */}
        <div className="w-full space-y-1">
          {actions.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="group flex w-full cursor-pointer items-center justify-between gap-4 rounded-lg px-3 py-2 text-xs transition-colors hover:bg-white/5"
              style={{ color: hexWithAlpha(palette.text, 0.78) }}
            >
              <span className="flex items-center gap-2.5">
                <span className="opacity-65 transition-opacity group-hover:opacity-100" style={{ color: palette.accent }}>
                  {item.icon}
                </span>
                <span className="font-medium">{item.label}</span>
              </span>
              <kbd
                className="font-mono text-[10px] opacity-60"
                style={{ color: palette.muted }}
              >
                {item.shortcut}
              </kbd>
            </button>
          ))}
        </div>

        {/* Quiet Shortcut Footer */}
        <div
          className="flex items-center gap-3 text-[10.5px] opacity-55"
          style={{ color: palette.muted }}
        >
          <span>
            <kbd className="font-mono">Ctrl+P</kbd> Open file
          </span>
          <span>·</span>
          <span>
            <kbd className="font-mono">Ctrl+Shift+P</kbd> Commands
          </span>
        </div>
      </div>
    </div>
  );
};
