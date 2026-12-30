/**
 * @file src/components/setting/tabs/SettingAppearance.tsx
 * @description Appearance tab inside SettingPanel: caret style, motion, keystroke audio, status bar.
 */
import React from 'react';
import { Check, Volume2 } from 'lucide-react';
import { AppSettings, LunaColorMode, LunaStyle, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import { SOUND_PROFILES, soundEngine } from '../../../utils/soundEngine';
import { SETTING_CARET_PRESETS } from '../SettingTypes';
import {
  SettingGroup,
  SettingRow,
  SettingSegmented,
  SettingSwitch,
} from '../SettingPrimitives';

interface SettingAppearanceProps {
  settings: AppSettings;
  palette: ThemePalette;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

export const SettingAppearance: React.FC<SettingAppearanceProps> = ({
  settings,
  palette,
  onUpdateSettings,
}) => (
  <div>
    <SettingGroup label="Caret" description={`Active: ${settings.caretKind}`} palette={palette}>
      <div
        className="px-4 py-4"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, 0.28)}` }}
      >
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-[13px] font-semibold" style={{ color: palette.text }}>
            Caret style
          </span>
          <span
            className="text-[11px] font-semibold capitalize"
            style={{ color: palette.accent }}
          >
            {settings.caretKind}
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
          {SETTING_CARET_PRESETS.map((c) => {
            const active = settings.caretKind === c.id;
            const swatch = c.color ?? palette.accent;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onUpdateSettings({ caretKind: c.id })}
                className="flex cursor-pointer flex-col items-center gap-1 rounded-[5px] py-2.5 text-[10.5px] font-semibold transition-colors duration-100 hover:opacity-100"
                style={{
                  backgroundColor: 'transparent',
                  border: `1px solid ${
                    active
                      ? hexWithAlpha(palette.border, palette.isLight ? 0.62 : 0.48)
                      : hexWithAlpha(palette.border, 0.22)
                  }`,
                  color: active ? palette.accent : hexWithAlpha(palette.text, 0.62),
                }}
              >
                <div className="flex h-3.5 items-center justify-center">
                  {c.id === 'block' ? (
                    <span
                      className="h-3 w-1.5 rounded-[1px]"
                      style={{
                        backgroundColor: hexWithAlpha(swatch, 0.45),
                        border: `1.5px solid ${swatch}`,
                      }}
                    />
                  ) : c.id === 'underline' ? (
                    <span
                      className="mt-2.5 h-[2px] w-2.5 rounded-full"
                      style={{ backgroundColor: swatch }}
                    />
                  ) : (
                    <span
                      className="h-3 w-[2px] rounded-full"
                      style={{ backgroundColor: swatch, boxShadow: `0 0 6px ${swatch}` }}
                    />
                  )}
                </div>
                <span>{c.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <SettingRow
        label="Caret blink"
        hint="Subtle breathing cadence when idle"
        palette={palette}
      >
        <SettingSwitch
          checked={settings.caretBlink}
          palette={palette}
          onChange={(next) => onUpdateSettings({ caretBlink: next })}
        />
      </SettingRow>

      <SettingRow
        label="Caret motion trail"
        hint="Smooth glide and tactile micro-sparks"
        palette={palette}
        last
      >
        <SettingSwitch
          checked={settings.caretAnimations}
          palette={palette}
          onChange={(next) => onUpdateSettings({ caretAnimations: next })}
        />
      </SettingRow>
    </SettingGroup>

    <SettingGroup label="Feedback" palette={palette}>
      <SettingRow
        label="Keystroke sound"
        hint="Zero-latency acoustic switch profile"
        palette={palette}
        last
      >
        <div
          className="inline-flex flex-wrap items-center justify-end gap-0.5 rounded-[5px] p-0.5"
          style={{
            backgroundColor: palette.bg,
            boxShadow: `inset 0 0 0 1px ${hexWithAlpha(palette.border, 0.48)}`,
          }}
        >
          <Volume2 className="mr-1 ml-1.5 h-3.5 w-3.5 opacity-60" style={{ color: palette.muted }} />
          {SOUND_PROFILES.map((sp) => {
            const active = settings.soundProfile === sp.id;
            return (
              <button
                key={sp.id}
                type="button"
                onClick={() => {
                  onUpdateSettings({ soundProfile: sp.id });
                  if (sp.id !== 'off') soundEngine.play(sp.id, { kind: 'type' });
                }}
                className={`cursor-pointer rounded-[4px] px-2.5 py-1 text-[11px] capitalize transition-colors duration-100 hover:opacity-100 ${
                  active ? 'font-semibold' : 'font-medium opacity-65'
                }`}
                style={{
                  backgroundColor: 'transparent',
                  color: active ? palette.accent : palette.text,
                }}
              >
                {sp.id}
              </button>
            );
          })}
        </div>
      </SettingRow>
    </SettingGroup>

    <SettingGroup label="Status Bar" palette={palette}>
      <SettingRow
        label="Show status bar"
        hint="Bottom bar displaying mode, position, and language"
        palette={palette}
        last={!settings.lunaline.enabled}
      >
        <SettingSwitch
          checked={settings.lunaline.enabled}
          palette={palette}
          onChange={(next) =>
            onUpdateSettings({ lunaline: { ...settings.lunaline, enabled: next } })
          }
        />
      </SettingRow>

      {settings.lunaline.enabled && (
        <>
          <SettingRow label="Bar geometry" palette={palette}>
            <SettingSegmented<LunaStyle>
              value={settings.lunaline.style}
              palette={palette}
              options={[
                { value: 'minimal', label: 'Minimal' },
                { value: 'floating', label: 'Floating' },
                { value: 'pill', label: 'Pill' },
                { value: 'powerline', label: 'Powerline' },
              ]}
              onChange={(st) =>
                onUpdateSettings({ lunaline: { ...settings.lunaline, style: st } })
              }
            />
          </SettingRow>

          <SettingRow label="Color tint" palette={palette}>
            <SettingSegmented<LunaColorMode>
              value={settings.lunaline.colorMode}
              palette={palette}
              options={[
                { value: 'dynamic', label: 'Dynamic' },
                { value: 'theme_accent', label: 'Accent' },
                { value: 'monochrome', label: 'Mono' },
              ]}
              onChange={(cm) =>
                onUpdateSettings({ lunaline: { ...settings.lunaline, colorMode: cm } })
              }
            />
          </SettingRow>

          <SettingRow label="Visible segments" palette={palette} last>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: 'showCursorPos', label: 'Ln : Col' },
                  { key: 'showProgress', label: 'Scroll %' },
                  { key: 'showWordCount', label: 'Words' },
                ] as const
              ).map((seg) => {
                const on = settings.lunaline[seg.key];
                return (
                  <button
                    key={seg.key}
                    type="button"
                    onClick={() =>
                      onUpdateSettings({
                        lunaline: { ...settings.lunaline, [seg.key]: !on },
                      })
                    }
                    className={`flex cursor-pointer items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11px] transition-colors duration-100 hover:opacity-100 ${
                      on ? 'font-semibold' : 'font-medium opacity-65'
                    }`}
                    style={{
                      backgroundColor: 'transparent',
                      border: `1px solid ${
                        on
                          ? hexWithAlpha(palette.border, palette.isLight ? 0.62 : 0.48)
                          : hexWithAlpha(palette.border, 0.24)
                      }`,
                      color: on ? palette.accent : palette.text,
                    }}
                  >
                    {on && <Check className="h-2.5 w-2.5" />}
                    <span>{seg.label}</span>
                  </button>
                );
              })}
            </div>
          </SettingRow>
        </>
      )}
    </SettingGroup>
  </div>
);
