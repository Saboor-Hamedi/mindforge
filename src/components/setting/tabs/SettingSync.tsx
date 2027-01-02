/**
 * @file src/components/setting/tabs/SettingSync.tsx
 * @description Config & Sync tab inside SettingPanel: AppData index, init.lua, VS Code import, backups.
 */
import React from 'react';
import { BookOpen, Download, HardDrive, RefreshCw, Upload, X } from 'lucide-react';
import { AppDataIndexSnapshot, ThemePalette } from '../../../types';
import { hexWithAlpha } from '../../../data/themes';
import { SettingGroup, SettingRow, settingButtonStyle } from '../SettingPrimitives';

interface SettingSyncProps {
  appDataIndex: AppDataIndexSnapshot | null;
  palette: ThemePalette;
  pasteMode: 'none' | 'settings' | 'keys' | 'lua';
  pasteDraft: string;
  importNote: { ok: boolean; msg: string } | null;
  onSetPasteMode: (mode: 'none' | 'settings' | 'keys' | 'lua') => void;
  onSetPasteDraft: (val: string) => void;
  onClearImportNote: () => void;
  onPickImportFiles: () => void;
  onPickVsCodeSettings: () => void;
  onPickVsCodeKeys: () => void;
  onAutoImportVsCodeSettings?: () => void;
  onAutoImportVsCodeKeys?: () => void;
  onPickLuaFile: () => void;
  onApplyPaste: () => void;
  onSyncSettingsToLua: () => void;
  onOpenInitLua: () => void;
  onOpenSettingsDocs: () => void;
  onReindexAppData?: () => void;
  onExportVault: () => void;
  onResetVault: () => void;
  onStatusToast?: (msg: string) => void;
}

export const SettingSync: React.FC<SettingSyncProps> = ({
  appDataIndex,
  palette,
  pasteMode,
  pasteDraft,
  importNote,
  onSetPasteMode,
  onSetPasteDraft,
  onClearImportNote,
  onPickImportFiles,
  onPickVsCodeSettings,
  onPickVsCodeKeys,
  onAutoImportVsCodeSettings,
  onAutoImportVsCodeKeys,
  onPickLuaFile,
  onApplyPaste,
  onSyncSettingsToLua,
  onOpenInitLua,
  onOpenSettingsDocs,
  onReindexAppData,
  onExportVault,
  onResetVault,
  onStatusToast,
}) => {
  const btnStyle = settingButtonStyle(palette);

  return (
    <div>
      <SettingGroup label="AppData & AI Documentation Index" palette={palette}>
        <div className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <HardDrive className="h-4 w-4 shrink-0" style={{ color: palette.accent }} />
              <div>
                <div className="text-[13px] font-semibold" style={{ color: palette.text }}>
                  IDE Documentation &amp; Packages Index
                </div>
                <div className="font-mono text-[10.5px]" style={{ color: hexWithAlpha(palette.text, 0.62) }}>
                  {appDataIndex?.appDataDir ?? '~/.mindforge/appData'} · readable by AI Agent
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onReindexAppData?.();
                onStatusToast?.('Re-indexed IDE docs, packages & databases in AppData.');
              }}
              className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-[11px] font-semibold"
              style={btnStyle}
            >
              <RefreshCw className="h-3 w-3" />
              <span>Re-index</span>
            </button>
          </div>
          {appDataIndex && (
            <>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  { label: 'Doc Pages', val: appDataIndex.stats.docPages },
                  { label: 'Index Chunks', val: appDataIndex.stats.docChunks },
                  { label: 'Packages', val: appDataIndex.stats.installedPackages },
                  { label: 'Databases', val: appDataIndex.stats.databaseConnections },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-[6px] px-3 py-2"
                    style={{
                      backgroundColor: palette.bg,
                      border: `1px solid ${hexWithAlpha(palette.border, 0.34)}`,
                    }}
                  >
                    <div className="font-mono text-[15px] font-bold tabular-nums" style={{ color: palette.text }}>
                      {stat.val}
                    </div>
                    <div className="text-[10.5px]" style={{ color: hexWithAlpha(palette.text, 0.62) }}>
                      {stat.label}
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-2.5 space-y-1 font-mono text-[10px]" style={{ color: palette.muted }}>
                <div>{appDataIndex.files.docsIndexPath}</div>
                <div>{appDataIndex.files.packagesManifestPath}</div>
                <div>{appDataIndex.files.databasesConfigPath}</div>
              </div>
            </>
          )}
        </div>
      </SettingGroup>

      <SettingGroup label="Configuration Files" palette={palette}>
        <SettingRow
          label=".mindforge/init.lua"
          hint="Live Neovim Lua options and custom keymaps"
          palette={palette}
          last
        >
          <button
            type="button"
            onClick={onPickLuaFile}
            className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11px] font-medium"
            style={btnStyle}
          >
            <Upload className="h-3 w-3" />
            <span>Import</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onSetPasteMode(pasteMode === 'lua' ? 'none' : 'lua');
              onSetPasteDraft('');
            }}
            className="cursor-pointer rounded-[5px] px-2.5 py-1 text-[11px] font-medium"
            style={btnStyle}
          >
            Paste
          </button>
          <button
            type="button"
            onClick={onSyncSettingsToLua}
            className="cursor-pointer rounded-[5px] px-2.5 py-1 text-[11px] font-medium"
            style={btnStyle}
          >
            Write Lua
          </button>
          <button
            type="button"
            onClick={onOpenInitLua}
            className="cursor-pointer rounded-[5px] px-2.5 py-1 text-[11px] font-semibold"
            style={btnStyle}
          >
            Open
          </button>
        </SettingRow>
      </SettingGroup>

      <SettingGroup label="VS Code Migration" palette={palette}>
        <SettingRow
          label="VS Code settings.json"
          hint="Auto-detect from VS Code path, pick file, or paste JSONC"
          palette={palette}
        >
          {onAutoImportVsCodeSettings && (
            <button
              type="button"
              onClick={onAutoImportVsCodeSettings}
              className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11px] font-semibold"
              style={{ backgroundColor: palette.accent, color: '#FFFFFF' }}
            >
              <Upload className="h-3 w-3" />
              <span>Grab</span>
            </button>
          )}
          <button
            type="button"
            onClick={onPickVsCodeSettings}
            className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11px] font-medium"
            style={btnStyle}
          >
            <Upload className="h-3 w-3" />
            <span>File</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onSetPasteMode(pasteMode === 'settings' ? 'none' : 'settings');
              onSetPasteDraft('');
            }}
            className="cursor-pointer rounded-[5px] px-2.5 py-1 text-[11px] font-medium"
            style={btnStyle}
          >
            Paste
          </button>
        </SettingRow>

        <SettingRow
          label="VS Code keybindings.json"
          hint="Auto-detect from VS Code path, pick file, or paste JSONC"
          palette={palette}
          last
        >
          {onAutoImportVsCodeKeys && (
            <button
              type="button"
              onClick={onAutoImportVsCodeKeys}
              className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11px] font-semibold"
              style={{ backgroundColor: palette.accent, color: '#FFFFFF' }}
            >
              <Upload className="h-3 w-3" />
              <span>Grab</span>
            </button>
          )}
          <button
            type="button"
            onClick={onPickVsCodeKeys}
            className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11px] font-medium"
            style={btnStyle}
          >
            <Upload className="h-3 w-3" />
            <span>File</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onSetPasteMode(pasteMode === 'keys' ? 'none' : 'keys');
              onSetPasteDraft('');
            }}
            className="cursor-pointer rounded-[5px] px-2.5 py-1 text-[11px] font-medium"
            style={btnStyle}
          >
            Paste
          </button>
        </SettingRow>
      </SettingGroup>

      {pasteMode !== 'none' && (
        <div
          className="mt-4 rounded-[8px] p-4"
          style={{
            backgroundColor: hexWithAlpha(palette.sidebarBg, 0.8),
            border: `1px solid ${hexWithAlpha(palette.accent, 0.45)}`,
          }}
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-[12px] font-semibold" style={{ color: palette.text }}>
              {pasteMode === 'settings'
                ? 'Paste VS Code settings.json'
                : pasteMode === 'keys'
                  ? 'Paste VS Code keybindings.json'
                  : 'Paste Neovim init.lua'}
            </span>
            <button
              type="button"
              onClick={() => onSetPasteMode('none')}
              className="cursor-pointer opacity-70 hover:opacity-100"
              style={{ color: palette.muted }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <textarea
            value={pasteDraft}
            onChange={(e) => onSetPasteDraft(e.target.value)}
            rows={6}
            spellCheck={false}
            placeholder={
              pasteMode === 'settings'
                ? '{ "editor.fontSize": 15, "workbench.colorTheme": "Dracula" }'
                : pasteMode === 'keys'
                  ? '[ { "key": "ctrl+shift+p", "command": "workbench.action.showCommands" } ]'
                  : 'vim.cmd.colorscheme("tokyonight")\nvim.opt.relativenumber = true\nvim.opt.tabstop = 2'
            }
            className="w-full resize-none rounded-[6px] p-2.5 font-mono text-[11.5px] outline-none"
            style={{
              backgroundColor: palette.bg,
              border: `1px solid ${hexWithAlpha(palette.border, 0.45)}`,
              color: palette.text,
            }}
          />
          <div className="mt-2.5 flex justify-end">
            <button
              type="button"
              onClick={onApplyPaste}
              className="cursor-pointer rounded-[6px] px-3.5 py-1.5 text-[11.5px] font-semibold"
              style={{ backgroundColor: palette.accent, color: palette.bg }}
            >
              Apply
            </button>
          </div>
        </div>
      )}

      {importNote && (
        <div
          className="mt-3 flex items-center justify-between rounded-[6px] px-3.5 py-2.5 text-[12px] font-medium"
          style={{
            backgroundColor: importNote.ok
              ? hexWithAlpha('#10B981', 0.14)
              : hexWithAlpha('#F43F5E', 0.14),
            border: `1px solid ${importNote.ok ? hexWithAlpha('#10B981', 0.4) : hexWithAlpha('#F43F5E', 0.4)}`,
            color: importNote.ok ? '#34D399' : '#FB7185',
          }}
        >
          <span>{importNote.msg}</span>
          <button type="button" onClick={onClearImportNote} className="cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <SettingGroup label="Workspace Data" palette={palette}>
        <SettingRow
          label="Reference documentation"
          hint="Browse MindForge Neovim, Python, SQL, and settings guides"
          palette={palette}
        >
          <button
            type="button"
            onClick={onOpenSettingsDocs}
            className="flex cursor-pointer items-center gap-1.5 rounded-[5px] px-2.5 py-1 text-[11px] font-medium"
            style={btnStyle}
          >
            <BookOpen className="h-3 w-3" />
            <span>Open Docs</span>
          </button>
        </SettingRow>

        <SettingRow
          label="Workspace data"
          hint="Export backup, import local files, or restore starter workspace"
          palette={palette}
          last
        >
          <button
            type="button"
            onClick={onExportVault}
            className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11px] font-medium"
            style={btnStyle}
          >
            <Download className="h-3 w-3" />
            <span>Backup</span>
          </button>
          <button
            type="button"
            onClick={onPickImportFiles}
            className="flex cursor-pointer items-center gap-1 rounded-[5px] px-2.5 py-1 text-[11px] font-medium"
            style={btnStyle}
          >
            <Upload className="h-3 w-3" />
            <span>Import</span>
          </button>
          <button
            type="button"
            onClick={onResetVault}
            className="cursor-pointer rounded-[5px] px-2.5 py-1 text-[11px] font-semibold text-rose-400"
            style={{
              backgroundColor: hexWithAlpha('#F43F5E', 0.14),
              border: `1px solid ${hexWithAlpha('#F43F5E', 0.35)}`,
            }}
          >
            Reset
          </button>
        </SettingRow>
      </SettingGroup>
    </div>
  );
};
