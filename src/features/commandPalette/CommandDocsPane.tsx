/**
 * @file src/features/commandPalette/CommandDocsPane.tsx
 * @description Live contextual Command Documentation panel displayed inside the unified
 * CommandPalette whenever the user is in Neovim colon (`:`) or Commands (`>`) mode.
 * @calledBy src/features/commandPalette/CommandPalette.tsx
 * @collaborators
 *  - src/features/commandPalette/paletteItems.ts (PaletteDocInfo)
 *  - src/utils/commands.ts (COMMAND_CATALOG)
 */
import React from 'react';
import { BookOpen } from 'lucide-react';
import { ThemePalette } from '../../types';
import { hexWithAlpha } from '../../data/themes';
import { COMMAND_CATALOG } from '../../utils/commands';
import { PaletteDocInfo } from './paletteItems';

interface CommandDocsPaneProps {
  doc: PaletteDocInfo | null;
  palette: ThemePalette;
  fontFamily: string;
  onRunExample: (exampleCmd: string) => void;
}

export const CommandDocsPane: React.FC<CommandDocsPaneProps> = ({
  doc,
  palette,
  fontFamily,
  onRunExample,
}) => {
  return (
    <div
      className="hidden flex-col justify-between gap-2.5 p-3.5 md:col-span-5 md:flex"
      style={{
        backgroundColor: hexWithAlpha(palette.bg, 0.55),
        borderLeft: `1px solid ${hexWithAlpha(palette.border, 0.4)}`,
        fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      {doc ? (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div
              className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wider uppercase"
              style={{ color: palette.accent }}
            >
              <BookOpen className="h-3 w-3" />
              <span>Command Docs</span>
            </div>
            <span
              className="rounded px-1.5 py-0.5 text-[10px] font-medium"
              style={{
                backgroundColor: hexWithAlpha(palette.accent, 0.14),
                color: palette.accent,
              }}
            >
              {doc.category}
            </span>
          </div>

          <div>
            <div
              className="font-mono text-xs font-bold"
              style={{ color: palette.text, fontFamily: `"${fontFamily}", monospace` }}
            >
              {doc.usage}
            </div>
            {doc.aliases && doc.aliases.length > 0 && (
              <div className="mt-0.5 text-[10.5px]" style={{ color: palette.muted }}>
                Aliases:{' '}
                <span className="font-mono" style={{ color: palette.text }}>
                  {doc.aliases.map((a) => `:${a}`).join(', ')}
                </span>
              </div>
            )}
          </div>

          <p className="text-[11.5px] leading-relaxed" style={{ color: palette.muted }}>
            {doc.details}
          </p>

          {doc.examples.length > 0 && (
            <div className="space-y-1.5 pt-0.5">
              <div
                className="text-[10px] font-semibold tracking-wider uppercase"
                style={{ color: hexWithAlpha(palette.muted, 0.75) }}
              >
                Examples (click to run)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {doc.examples.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onRunExample(ex);
                    }}
                    className="cursor-pointer rounded px-2 py-0.5 font-mono text-[10.5px] transition-opacity hover:opacity-100"
                    style={{
                      backgroundColor: hexWithAlpha(palette.surface, 0.9),
                      border: `1px solid ${hexWithAlpha(palette.border, 0.55)}`,
                      color: palette.accent,
                      fontFamily: `"${fontFamily}", monospace`,
                    }}
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="text-[11px] leading-relaxed" style={{ color: palette.muted }}>
          Type any command after <span className="font-mono">:</span> or{' '}
          <span className="font-mono">&gt;</span> to inspect syntax, aliases, and clickable examples.
        </div>
      )}

      <div
        className="flex items-center justify-between pt-2 text-[10px]"
        style={{
          borderTop: `1px solid ${hexWithAlpha(palette.border, 0.3)}`,
          color: hexWithAlpha(palette.muted, 0.8),
        }}
      >
        <span>{COMMAND_CATALOG.length} commands</span>
        <span>Tab fill · ↵ run</span>
      </div>
    </div>
  );
};
