/**
 * @file src/components/setting/tabs/SettingKeybindings.tsx
 * @description Shortcuts tab inside SettingPanel with live key recording and conflict swapping.
 */
import React from 'react';
import { AlertTriangle, RotateCcw, Search, X } from 'lucide-react';
import { IdeKeybinding, KeybindingActionId, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import { DEFAULT_KEYBINDINGS, formatKeyComboDisplay } from '../../../utils/vscodeImport';
import { SettingGroup, settingButtonStyle } from '../SettingPrimitives';

interface SettingKeybindingsProps {
  filteredKeybindings: IdeKeybinding[];
  kbFilter: string;
  recordingId: KeybindingActionId | null;
  pendingCombo: string;
  conflictBinding: IdeKeybinding | null;
  palette: ThemePalette;
  onFilterChange: (next: string) => void;
  onStartRecording: (id: KeybindingActionId) => void;
  onCancelRecording: () => void;
  onCommitRecording: (forceReplace: boolean) => void;
  onResetDefaults: (defaults: IdeKeybinding[]) => void;
}

export const SettingKeybindings: React.FC<SettingKeybindingsProps> = ({
  filteredKeybindings,
  kbFilter,
  recordingId,
  pendingCombo,
  conflictBinding,
  palette,
  onFilterChange,
  onStartRecording,
  onCancelRecording,
  onCommitRecording,
  onResetDefaults,
}) => (
  <div>
    <div className="mb-3 flex items-center gap-2">
      <div
        className="flex flex-1 items-center gap-2 rounded-[6px] px-3 py-2"
        style={{
          backgroundColor: palette.isLight
            ? hexWithAlpha('#FFFFFF', 0.9)
            : hexWithAlpha(palette.sidebarBg, 0.72),
          border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
        }}
      >
        <Search className="h-3.5 w-3.5 opacity-60" style={{ color: palette.muted }} />
        <input
          value={kbFilter}
          onChange={(e) => onFilterChange(e.target.value)}
          placeholder="Filter commands or keys..."
          className="w-full bg-transparent text-[12.5px] outline-none"
          style={{ color: palette.text }}
        />
        {kbFilter && (
          <button
            type="button"
            onClick={() => onFilterChange('')}
            className="cursor-pointer opacity-60 hover:opacity-100"
            style={{ color: palette.muted }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => onResetDefaults(DEFAULT_KEYBINDINGS)}
        className="flex cursor-pointer items-center gap-1.5 rounded-[6px] px-3 py-2 text-[11.5px] font-semibold transition-opacity hover:opacity-95"
        style={settingButtonStyle(palette)}
      >
        <RotateCcw className="h-3 w-3" />
        <span>Reset</span>
      </button>
    </div>

    <SettingGroup
      label="Keybindings"
      description={`${filteredKeybindings.length} shown`}
      palette={palette}
    >
      {filteredKeybindings.length === 0 ? (
        <div
          className="px-4 py-8 text-center text-[12.5px]"
          style={{ color: hexWithAlpha(palette.text, 0.6) }}
        >
          No shortcuts match &ldquo;{kbFilter}&rdquo;.
        </div>
      ) : (
        filteredKeybindings.map((kb, idx) => {
          const isRecording = recordingId === kb.id;
          const isLast = idx === filteredKeybindings.length - 1;
          return (
            <div
              key={kb.id}
              className="flex items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-white/[0.03]"
              style={{
                backgroundColor: isRecording
                  ? hexWithAlpha(palette.accent, 0.12)
                  : 'transparent',
                borderBottom: isLast
                  ? undefined
                  : `1px solid ${hexWithAlpha(palette.border, 0.28)}`,
              }}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="truncate text-[12.5px] font-semibold" style={{ color: palette.text }}>
                  {kb.label}
                </span>
                <span
                  className="rounded-[4px] px-1.5 py-0.5 text-[10px] font-medium"
                  style={{
                    backgroundColor: hexWithAlpha(palette.surface, 0.65),
                    color: hexWithAlpha(palette.text, 0.62),
                  }}
                >
                  {kb.category}
                </span>
              </div>

              {isRecording ? (
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className="font-mono text-[11px] font-semibold"
                    style={{ color: conflictBinding ? '#F59E0B' : palette.accent }}
                  >
                    {pendingCombo ? formatKeyComboDisplay(pendingCombo) : 'Press keys…'}
                  </span>
                  {conflictBinding && (
                    <span className="flex items-center gap-1 text-[10.5px] text-amber-400">
                      <AlertTriangle className="h-3 w-3" />
                      {conflictBinding.label}
                    </span>
                  )}
                  {pendingCombo && (
                    <button
                      type="button"
                      onClick={() => onCommitRecording(Boolean(conflictBinding))}
                      className="cursor-pointer rounded-[4px] px-2 py-0.5 text-[11px] font-semibold"
                      style={{ backgroundColor: palette.accent, color: palette.bg }}
                    >
                      {conflictBinding ? 'Swap' : 'Save'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onCancelRecording}
                    className="cursor-pointer p-0.5 opacity-70 hover:opacity-100"
                    style={{ color: palette.muted }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onStartRecording(kb.id)}
                  className="cursor-pointer rounded-[5px] px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors hover:bg-white/10"
                  style={{
                    backgroundColor: palette.bg,
                    border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
                    color: kb.keys ? palette.text : hexWithAlpha(palette.muted, 0.9),
                  }}
                >
                  {kb.keys ? formatKeyComboDisplay(kb.keys) : 'Unbound'}
                </button>
              )}
            </div>
          );
        })
      )}
    </SettingGroup>
  </div>
);
