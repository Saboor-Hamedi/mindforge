/**
 * @file src/components/setting/tabs/SettingEditor.tsx
 * @description Editor tab inside SettingPanel: typography, indentation, Neovim behavior, chrome.
 */
import React from 'react';
import { AppSettings, EditorFont, SqlDialect, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import { DEFAULT_SETTINGS } from '../../../utils/storage';
import {
  SettingGroup,
  SettingRow,
  SettingSegmented,
  SettingStepper,
  SettingSwitch,
} from '../SettingPrimitives';

interface SettingEditorProps {
  settings: AppSettings;
  palette: ThemePalette;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

export const SettingEditor: React.FC<SettingEditorProps> = ({
  settings,
  palette,
  onUpdateSettings,
}) => (
  <div>
    <SettingGroup label="Typography" palette={palette}>
      <SettingRow label="Font family" palette={palette}>
        <SettingSegmented<EditorFont>
          value={settings.fontFamily}
          palette={palette}
          options={[
            { value: 'JetBrains Mono', label: 'JetBrains', fontFamily: '"JetBrains Mono", monospace' },
            { value: 'Fira Code', label: 'Fira Code', fontFamily: '"Fira Code", monospace' },
            { value: 'Victor Mono', label: 'Victor', fontFamily: '"Victor Mono", monospace' },
          ]}
          onChange={(font) => onUpdateSettings({ fontFamily: font })}
        />
      </SettingRow>

      <SettingRow label="Font size" palette={palette}>
        <SettingStepper
          display={`${settings.fontSize}px`}
          palette={palette}
          decDisabled={settings.fontSize <= 11}
          incDisabled={settings.fontSize >= 22}
          onDec={() => onUpdateSettings({ fontSize: Math.max(11, settings.fontSize - 1) })}
          onInc={() => onUpdateSettings({ fontSize: Math.min(22, settings.fontSize + 1) })}
          onReset={() => onUpdateSettings({ fontSize: DEFAULT_SETTINGS.fontSize })}
        />
      </SettingRow>

      <SettingRow
        label="Interface zoom"
        hint="Click percentage to reset to 100%"
        palette={palette}
      >
        <SettingStepper
          display={`${Math.round(settings.zoomLevel * 100)}%`}
          palette={palette}
          decDisabled={settings.zoomLevel <= 0.7}
          incDisabled={settings.zoomLevel >= 2.0}
          onDec={() =>
            onUpdateSettings({
              zoomLevel: Math.max(0.7, Math.round((settings.zoomLevel - 0.1) * 10) / 10),
            })
          }
          onInc={() =>
            onUpdateSettings({
              zoomLevel: Math.min(2.0, Math.round((settings.zoomLevel + 0.1) * 10) / 10),
            })
          }
          onReset={() => onUpdateSettings({ zoomLevel: 1 })}
        />
      </SettingRow>

      <SettingRow
        label="Tab indentation"
        hint="Spaces inserted per indent level"
        palette={palette}
        last
      >
        <SettingSegmented<number>
          value={settings.tabSize}
          palette={palette}
          mono
          options={[
            { value: 2, label: '2' },
            { value: 4, label: '4' },
            { value: 8, label: '8' },
          ]}
          onChange={(sp) => onUpdateSettings({ tabSize: sp })}
        />
      </SettingRow>
    </SettingGroup>

    <SettingGroup label="Behavior" palette={palette}>
      <SettingRow
        label="Leader key"
        hint="Prefix trigger for Neovim custom mappings"
        palette={palette}
      >
        <SettingSegmented<string>
          value={settings.leaderKey}
          palette={palette}
          mono
          options={[
            { value: ' ', label: 'Space' },
            { value: ',', label: ',' },
            { value: '\\', label: '\\' },
          ]}
          onChange={(lk) => onUpdateSettings({ leaderKey: lk })}
        />
      </SettingRow>

      <SettingRow
        label="SQL dialect"
        hint="Syntax completions and diagnostics engine"
        palette={palette}
      >
        <SettingSegmented<SqlDialect>
          value={settings.sqlDialect}
          palette={palette}
          options={[
            { value: 'postgresql', label: 'PostgreSQL' },
            { value: 'mariadb', label: 'MariaDB' },
            { value: 'mysql', label: 'MySQL' },
            { value: 'sqlite', label: 'SQLite' },
          ]}
          onChange={(d) => onUpdateSettings({ sqlDialect: d })}
        />
      </SettingRow>

      <SettingRow
        label="Auto-save files"
        hint="Automatically save modified files after 5s idle or when switching tabs"
        palette={palette}
      >
        <SettingSwitch
          checked={settings.autoSave !== false}
          palette={palette}
          onChange={(next) => onUpdateSettings({ autoSave: next })}
        />
      </SettingRow>

      <SettingRow label="Word wrap" palette={palette}>
        <SettingSwitch
          checked={settings.wordWrap}
          palette={palette}
          onChange={(next) => onUpdateSettings({ wordWrap: next })}
        />
      </SettingRow>

      <SettingRow
        label="Comment wikilinks"
        hint="Resolve [[links]] inside code comments"
        palette={palette}
      >
        <SettingSwitch
          checked={settings.wikilinksInComments}
          palette={palette}
          onChange={(next) => onUpdateSettings({ wikilinksInComments: next })}
        />
      </SettingRow>

      <SettingRow
        label="Inline markdown"
        hint="Render live formatted previews in markdown notes"
        palette={palette}
        last
      >
        <SettingSwitch
          checked={settings.inlineMode}
          palette={palette}
          onChange={(next) => onUpdateSettings({ inlineMode: next })}
        />
      </SettingRow>
    </SettingGroup>

    <SettingGroup label="Interface" palette={palette}>
      <SettingRow label="Line numbers" palette={palette}>
        <SettingSwitch
          checked={settings.showLineNumbers}
          palette={palette}
          onChange={(next) => onUpdateSettings({ showLineNumbers: next })}
        />
      </SettingRow>

      <SettingRow
        label="Relative line numbers"
        hint="Distance from active line for rapid Vim jumps"
        palette={palette}
      >
        <SettingSwitch
          checked={settings.relativeLineNumbers}
          palette={palette}
          onChange={(next) => onUpdateSettings({ relativeLineNumbers: next })}
        />
      </SettingRow>

      <SettingRow label="Highlight active line" palette={palette}>
        <SettingSwitch
          checked={settings.highlightActiveLine}
          palette={palette}
          onChange={(next) => onUpdateSettings({ highlightActiveLine: next })}
        />
      </SettingRow>

      <SettingRow
        label="Code minimap"
        hint="Lightweight canvas overview of the full file on the right edge"
        palette={palette}
      >
        <SettingSwitch
          checked={
            settings.installedPlugins.includes('wfxr.minimap') &&
            !settings.disabledPlugins.includes('wfxr.minimap')
          }
          palette={palette}
          onChange={(next) => {
            const installed = new Set(settings.installedPlugins);
            const disabled = new Set(settings.disabledPlugins);
            if (next) {
              installed.add('wfxr.minimap');
              disabled.delete('wfxr.minimap');
            } else {
              disabled.add('wfxr.minimap');
            }
            onUpdateSettings({
              installedPlugins: Array.from(installed),
              disabledPlugins: Array.from(disabled),
            });
          }}
        />
      </SettingRow>

      <SettingRow
        label="Dim inactive lines"
        hint="Focus mode (Alt+T or :twilight)"
        palette={palette}
      >
        <SettingSwitch
          checked={Boolean(settings.dimInactiveLines)}
          palette={palette}
          onChange={(next) => onUpdateSettings({ dimInactiveLines: next })}
        />
      </SettingRow>

      <SettingRow label="Open file tabs" palette={palette}>
        <SettingSwitch
          checked={settings.showTabs}
          palette={palette}
          onChange={(next) => onUpdateSettings({ showTabs: next })}
        />
      </SettingRow>

      <SettingRow
        label="Vim keystroke HUD"
        hint="Display pending motion operators while typing"
        palette={palette}
      >
        <SettingSwitch
          checked={settings.showCmdHud}
          palette={palette}
          onChange={(next) => onUpdateSettings({ showCmdHud: next })}
        />
      </SettingRow>

      <SettingRow label="Explorer sidebar" palette={palette}>
        <SettingSwitch
          checked={settings.sidebarOpen}
          palette={palette}
          onChange={(next) => onUpdateSettings({ sidebarOpen: next })}
        />
      </SettingRow>

      <SettingRow label="Sidebar width" palette={palette}>
        <SettingStepper
          display={`${settings.sidebarWidth}px`}
          palette={palette}
          decDisabled={settings.sidebarWidth <= 180}
          incDisabled={settings.sidebarWidth >= 420}
          onDec={() =>
            onUpdateSettings({ sidebarWidth: Math.max(180, settings.sidebarWidth - 20) })
          }
          onInc={() =>
            onUpdateSettings({ sidebarWidth: Math.min(420, settings.sidebarWidth + 20) })
          }
          onReset={() => onUpdateSettings({ sidebarWidth: DEFAULT_SETTINGS.sidebarWidth })}
        />
      </SettingRow>

      <SettingRow
        label="Sidebar font size"
        hint="Uniform size for files and folders (max 20px)"
        palette={palette}
        last
      >
        <SettingStepper
          display={`${settings.sidebarFontSize ?? 12}px`}
          palette={palette}
          decDisabled={(settings.sidebarFontSize ?? 12) <= 10}
          incDisabled={(settings.sidebarFontSize ?? 12) >= 20}
          onDec={() =>
            onUpdateSettings({
              sidebarFontSize: Math.max(10, (settings.sidebarFontSize ?? 12) - 1),
            })
          }
          onInc={() =>
            onUpdateSettings({
              sidebarFontSize: Math.min(20, (settings.sidebarFontSize ?? 12) + 1),
            })
          }
          onReset={() => onUpdateSettings({ sidebarFontSize: 12 })}
        />
      </SettingRow>
    </SettingGroup>

    <SettingGroup
      label="Breadcrumbs"
      description="Customize the file path and symbol trail above the editor"
      palette={palette}
    >
      <SettingRow
        label="Show breadcrumbs"
        hint="Display the path, symbol navigation, and quick actions strip"
        palette={palette}
      >
        <SettingSwitch
          checked={settings.showBreadcrumbs !== false}
          palette={palette}
          onChange={(next) => onUpdateSettings({ showBreadcrumbs: next })}
        />
      </SettingRow>

      <SettingRow
        label="File path display"
        hint="Show full folder trail, filename only, or hide path segments"
        palette={palette}
      >
        <SettingSegmented<'on' | 'last' | 'off'>
          value={settings.breadcrumbsFilePath ?? 'on'}
          palette={palette}
          options={[
            { value: 'on', label: 'Full' },
            { value: 'last', label: 'File' },
            { value: 'off', label: 'Off' },
          ]}
          onChange={(breadcrumbsFilePath) => onUpdateSettings({ breadcrumbsFilePath })}
        />
      </SettingRow>

      <SettingRow
        label="Show code symbols"
        hint="Display active function/class outline and symbol switcher"
        palette={palette}
      >
        <SettingSwitch
          checked={settings.breadcrumbsShowSymbols !== false}
          palette={palette}
          onChange={(next) => onUpdateSettings({ breadcrumbsShowSymbols: next })}
        />
      </SettingRow>

      <SettingRow
        label="Show icons"
        hint="Display folder icons, file dots, and symbol glyphs in the trail"
        palette={palette}
      >
        <SettingSwitch
          checked={settings.breadcrumbsShowIcons !== false}
          palette={palette}
          onChange={(next) => onUpdateSettings({ breadcrumbsShowIcons: next })}
        />
      </SettingRow>

      <SettingRow
        label="Close dropdown on select"
        hint="Close the breadcrumb picker immediately after picking a file or symbol"
        palette={palette}
        last
      >
        <SettingSwitch
          checked={Boolean(settings.breadcrumbsCloseOnSelect)}
          palette={palette}
          onChange={(next) => onUpdateSettings({ breadcrumbsCloseOnSelect: next })}
        />
      </SettingRow>
    </SettingGroup>

    <SettingGroup label="Code Folding" description="Click {...} or gutter chevrons" palette={palette}>
      <SettingRow
        label="Fold / unfold current block"
        hint="Also works by clicking the {...} pill or double-clicking the gutter line"
        palette={palette}
      >
        <span
          className="rounded-[4px] px-2 py-0.5 font-mono text-[10.5px] opacity-85"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.55),
            border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
            color: palette.text,
          }}
        >
          Ctrl+Shift+[ / ] · za / zc / zo
        </span>
      </SettingRow>
      <SettingRow
        label="Fold / unfold all top-level blocks"
        hint="Collapse functions, classes, arrays, and multi-line comments"
        palette={palette}
        last
      >
        <span
          className="rounded-[4px] px-2 py-0.5 font-mono text-[10.5px] opacity-85"
          style={{
            backgroundColor: hexWithAlpha(palette.surface, 0.55),
            border: `1px solid ${hexWithAlpha(palette.border, 0.35)}`,
            color: palette.text,
          }}
        >
          Ctrl+Alt+[ / ] · zM / zR
        </span>
      </SettingRow>
    </SettingGroup>
  </div>
);
