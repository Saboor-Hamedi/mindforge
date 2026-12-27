/**
 * @file src/components/setting/tabs/SettingExclusions.tsx
 * @description Exclusions tab inside SettingPanel: dimmed hidden files/folders excluded from Search & AI.
 */
import React from 'react';
import { Check, EyeOff, X } from 'lucide-react';
import { AppSettings, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import { DEFAULT_EXCLUDE_PATTERNS, PRESET_EXCLUDE_PATTERNS } from '../../../utils/excludeFilter';
import { SettingGroup, settingButtonStyle } from '../SettingPrimitives';

interface SettingExclusionsProps {
  settings: AppSettings;
  hiddenCount: number;
  customExcludeDraft: string;
  palette: ThemePalette;
  onCustomDraftChange: (next: string) => void;
  onTogglePattern: (pattern: string) => void;
  onAddCustomPattern: () => void;
  onResetDefaults: (defaults: string[]) => void;
}

export const SettingExclusions: React.FC<SettingExclusionsProps> = ({
  settings,
  hiddenCount,
  customExcludeDraft,
  palette,
  onCustomDraftChange,
  onTogglePattern,
  onAddCustomPattern,
  onResetDefaults,
}) => {
  const customPatterns = (settings.excludePatterns ?? []).filter(
    (p) => !PRESET_EXCLUDE_PATTERNS.some((pr) => pr.pattern.toLowerCase() === p.toLowerCase())
  );

  return (
    <div>
      <div
        className="mb-3 flex items-center justify-between gap-3 rounded-[8px] px-4 py-3 text-[12px]"
        style={{
          backgroundColor: hexWithAlpha(palette.accent, 0.08),
          border: `1px solid ${hexWithAlpha(palette.accent, 0.28)}`,
          color: hexWithAlpha(palette.text, 0.85),
        }}
      >
        <div className="flex items-center gap-2">
          <EyeOff className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
          <span>
            Right-click any file or folder in Explorer to dim &amp; hide it from Search, Graph, and AI.
          </span>
        </div>
        <span className="shrink-0 font-mono text-[11.5px] font-bold tabular-nums" style={{ color: palette.accent }}>
          {hiddenCount} hidden
        </span>
      </div>

      <SettingGroup label="Common Presets" palette={palette}>
        <div className="flex flex-wrap gap-2 p-4">
          {PRESET_EXCLUDE_PATTERNS.map((preset) => {
            const active = (settings.excludePatterns ?? []).some(
              (p) => p.toLowerCase() === preset.pattern.toLowerCase()
            );
            return (
              <button
                key={preset.pattern}
                type="button"
                onClick={() => onTogglePattern(preset.pattern)}
                title={preset.description}
                className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1.5 font-mono text-[11.5px] font-semibold transition-colors hover:bg-white/[0.08]"
                style={{
                  backgroundColor: active
                    ? hexWithAlpha(palette.accent, 0.2)
                    : palette.bg,
                  border: `1px solid ${
                    active
                      ? hexWithAlpha(palette.accent, 0.62)
                      : hexWithAlpha(palette.border, 0.4)
                  }`,
                  color: active ? palette.text : hexWithAlpha(palette.text, 0.72),
                }}
              >
                {active && <Check className="h-3 w-3" style={{ color: palette.accent }} />}
                <span>{preset.pattern}</span>
              </button>
            );
          })}
        </div>
      </SettingGroup>

      <SettingGroup label="Custom Patterns & Hidden Paths" palette={palette}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onAddCustomPattern();
          }}
          className="flex items-center gap-2 p-4"
        >
          <input
            value={customExcludeDraft}
            onChange={(e) => onCustomDraftChange(e.target.value)}
            placeholder="e.g. *.log, .cache, src/secrets.ts"
            className="flex-1 rounded-[6px] px-3 py-1.5 font-mono text-[12px] outline-none"
            style={{
              backgroundColor: palette.bg,
              border: `1px solid ${hexWithAlpha(palette.border, 0.48)}`,
              color: palette.text,
            }}
          />
          <button
            type="submit"
            className="cursor-pointer rounded-[6px] px-3.5 py-1.5 text-[12px] font-semibold"
            style={{ backgroundColor: palette.accent, color: palette.bg }}
          >
            Add
          </button>
          <button
            type="button"
            onClick={() => onResetDefaults(DEFAULT_EXCLUDE_PATTERNS)}
            className="cursor-pointer rounded-[6px] px-3 py-1.5 text-[12px] font-medium"
            style={settingButtonStyle(palette)}
          >
            Defaults
          </button>
        </form>

        {customPatterns.length > 0 && (
          <div
            className="flex flex-wrap gap-1.5 px-4 pb-4 pt-2"
            style={{ borderTop: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
          >
            {customPatterns.map((custom) => (
              <button
                key={custom}
                type="button"
                onClick={() => onTogglePattern(custom)}
                title="Click to remove exclusion"
                className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1 font-mono text-[11px] font-medium transition-opacity hover:opacity-85"
                style={{
                  backgroundColor: hexWithAlpha(palette.accent, 0.16),
                  border: `1px solid ${hexWithAlpha(palette.accent, 0.4)}`,
                  color: palette.text,
                }}
              >
                <span>{custom}</span>
                <X className="h-3 w-3 opacity-75" />
              </button>
            ))}
          </div>
        )}
      </SettingGroup>
    </div>
  );
};
