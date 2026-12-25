import React from 'react';
import { BookOpen, Database, FileCode2, FilePlus2, Sparkles } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { PRACTICE_SNIPPETS, PracticeSnippet } from './practiceSnippets';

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
  onOpenSnippet,
}) => {
  return (
    <div
      className="mf-no-scrollbar flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10"
      style={{
        color: palette.text,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      <div className="w-full max-w-2xl space-y-8">
        {/* Clean Heading */}
        <div className="space-y-1.5 text-center">
          <div
            className="mx-auto mb-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium"
            style={{
              backgroundColor: hexWithAlpha(palette.accent, 0.12),
              color: palette.accent,
            }}
          >
            <Sparkles className="h-3 w-3" />
            <span>Python · SQL · Neovim</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight" style={{ color: palette.text }}>
            Start Coding
          </h1>
          <p className="text-xs" style={{ color: palette.muted }}>
            Pick an action below or open a runnable practice snippet.
          </p>
        </div>

        {/* 3 Clear Primary Action Cards */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            {
              title: 'New Python File',
              subtitle: 'Run with F5',
              icon: <FileCode2 className="h-5 w-5" />,
              color: '#34D399',
              onClick: onNewPythonFile,
            },
            {
              title: 'New SQL Query',
              subtitle: 'Run with Ctrl+Enter',
              icon: <FilePlus2 className="h-5 w-5" />,
              color: '#38BDF8',
              onClick: onNewSqlQuery,
            },
            {
              title: 'Connect Database',
              subtitle: 'PostgreSQL · MariaDB · SQLite',
              icon: <Database className="h-5 w-5" />,
              color: '#C084FC',
              onClick: onConnectDatabase,
            },
          ].map((card) => (
            <button
              key={card.title}
              type="button"
              onClick={card.onClick}
              className="flex cursor-pointer flex-col items-start gap-2.5 rounded-xl p-4 text-left transition-all hover:scale-[1.01]"
              style={{
                backgroundColor: palette.sidebarBg,
                border: `1px solid ${hexWithAlpha(palette.border, 0.5)}`,
              }}
            >
              <div
                className="flex h-9 w-9 items-center justify-center rounded-lg"
                style={{
                  backgroundColor: hexWithAlpha(card.color, 0.14),
                  color: card.color,
                }}
              >
                {card.icon}
              </div>
              <div>
                <div className="text-sm font-semibold" style={{ color: palette.text }}>
                  {card.title}
                </div>
                <div className="mt-0.5 text-[11px]" style={{ color: palette.muted }}>
                  {card.subtitle}
                </div>
              </div>
            </button>
          ))}
        </div>

        {/* Bite-Sized Practice Snippets */}
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider uppercase" style={{ color: palette.muted }}>
            <BookOpen className="h-3.5 w-3.5" style={{ color: palette.accent }} />
            <span>Practice Snippets</span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {PRACTICE_SNIPPETS.map((s) => {
              const badgeColor = s.lang === 'python' ? '#34D399' : '#38BDF8';
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onOpenSnippet(s)}
                  className="flex cursor-pointer flex-col gap-1 rounded-lg p-3 text-left transition-colors hover:bg-white/5"
                  style={{
                    backgroundColor: hexWithAlpha(palette.sidebarBg, 0.6),
                    border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold" style={{ color: palette.text }}>
                      {s.title}
                    </span>
                    <span
                      className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[9.5px] font-medium uppercase"
                      style={{
                        backgroundColor: hexWithAlpha(badgeColor, 0.14),
                        color: badgeColor,
                      }}
                    >
                      {s.lang}
                    </span>
                  </div>
                  <span className="text-[11px]" style={{ color: palette.muted }}>
                    {s.summary}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
