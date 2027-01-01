/**
 * @file src/components/setting/tabs/SettingAppearance.tsx
 * @description Appearance tab inside SettingPanel: caret style, motion, keystroke audio, status bar.
 */
import React from 'react';
import { Check } from 'lucide-react';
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
    <SettingGroup label="Caret" palette={palette}>
      <div
        className="py-3.5"
        style={{ borderBottom: `1px solid ${hexWithAlpha(palette.border, palette.isLight ? 0.2 : 0.14)}` }}
      >
        <div className="mb-2.5 flex items-baseline justify-between gap-2">
          <span className="text-[13px] font-medium" style={{ color: palette.text }}>
            Caret style
          </span>
          <span className="text-[11.5px] capitalize" style={{ color: palette.muted }}>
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
                className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-[6px] py-2.5 text-[11px] transition-colors duration-100 hover:bg-[var(--mf-hover)] ${
                  active ? 'font-medium' : 'font-normal opacity-70'
                }`}
                style={{
                  backgroundColor: active
                    ? hexWithAlpha(palette.text, palette.isLight ? 0.065 : 0.075)
                    : 'transparent',
                  color: active ? palette.text : palette.muted,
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
                      style={{ backgroundColor: swatch }}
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
          className="inline-flex flex-wrap items-center justify-end gap-0.5 rounded-[6px] p-0.5"
          style={{
            backgroundColor: hexWithAlpha(palette.text, palette.isLight ? 0.04 : 0.045),
          }}
        >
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
                  active ? 'font-medium' : 'font-normal opacity-65'
                }`}
                style={{
                  backgroundColor: active
                    ? hexWithAlpha(palette.text, palette.isLight ? 0.09 : 0.11)
                    : 'transparent',
                  color: active ? palette.text : palette.muted,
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
                    className={`flex cursor-pointer items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11px] transition-colors duration-100 hover:bg-[var(--mf-hover)] ${
                      on ? 'font-medium' : 'font-normal opacity-65'
                    }`}
                    style={{
                      backgroundColor: on
                        ? hexWithAlpha(palette.text, palette.isLight ? 0.075 : 0.09)
                        : 'transparent',
                      color: on ? palette.text : palette.muted,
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
