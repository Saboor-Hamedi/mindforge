/**
 * @file src/components/setting/useSettingActions.ts
 * @description Action handlers for Settings: section resets, keybinding recording/conflict resolution,
 * VS Code settings/keybindings import, and exclusion pattern management.
 */
import { useEffect } from 'react';
import { AppSettings, IdeKeybinding, KeybindingActionId } from '../../types';
import { DEFAULT_SETTINGS } from '../../utils/storage';
import {
  DEFAULT_KEYBINDINGS,
  eventToKeyCombo,
  findDuplicateKeybinding,
  formatKeyComboDisplay,
  importVsCodeKeybindingsJson,
  importVsCodeSettingsJson,
  normalizeKeyCombo,
} from '../../utils/vscodeImport';
import { detectAndReadVsCodeConfig } from '../../features/settings/utils/vscodeAutoDetect';
import { SettingTabId } from './SettingTypes';

interface UseSettingActionsArgs {
  tab: SettingTabId;
  settings: AppSettings;
  recordingId: KeybindingActionId | null;
  pendingCombo: string;
  customExcludeDraft: string;
  setRecordingId: (id: KeybindingActionId | null) => void;
  setPendingCombo: (combo: string) => void;
  setConflictBinding: (binding: IdeKeybinding | null) => void;
  setImportNote: (note: { ok: boolean; msg: string } | null) => void;
  setCustomExcludeDraft: (next: string) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onStatusToast?: (msg: string) => void;
}

export const normalizeExcludePath = (raw: string) =>
  raw.trim().replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/^\/+/, '').replace(/\/+$/, '');

export function useSettingActions({
  tab,
  settings,
  recordingId,
  pendingCombo,
  customExcludeDraft,
  setRecordingId,
  setPendingCombo,
  setConflictBinding,
  setImportNote,
  setCustomExcludeDraft,
  onUpdateSettings,
  onStatusToast,
}: UseSettingActionsArgs) {
  const handleResetSection = () => {
    if (tab === 'terminal') {
      onUpdateSettings({
        terminalCursorStyle: 'block',
        terminalCursorBlink: true,
        terminalFontSize: 13,
        terminalScrollback: 10000,
      });
      onStatusToast?.('Terminal settings reset to defaults');
      return;
    }
    if (tab === 'appearance') {
      onUpdateSettings({
        caretKind: DEFAULT_SETTINGS.caretKind,
        caretBlink: DEFAULT_SETTINGS.caretBlink,
        caretAnimations: DEFAULT_SETTINGS.caretAnimations,
        soundProfile: DEFAULT_SETTINGS.soundProfile,
        lunaline: { ...DEFAULT_SETTINGS.lunaline },
      });
      onStatusToast?.('Appearance settings reset to defaults');
    } else if (tab === 'editor') {
      onUpdateSettings({
        fontFamily: DEFAULT_SETTINGS.fontFamily,
        fontSize: DEFAULT_SETTINGS.fontSize,
        zoomLevel: DEFAULT_SETTINGS.zoomLevel,
        tabSize: DEFAULT_SETTINGS.tabSize,
        leaderKey: DEFAULT_SETTINGS.leaderKey,
        sqlDialect: DEFAULT_SETTINGS.sqlDialect,
        wordWrap: DEFAULT_SETTINGS.wordWrap,
        wikilinksInComments: DEFAULT_SETTINGS.wikilinksInComments,
        inlineMode: DEFAULT_SETTINGS.inlineMode,
        showLineNumbers: DEFAULT_SETTINGS.showLineNumbers,
        relativeLineNumbers: DEFAULT_SETTINGS.relativeLineNumbers,
        highlightActiveLine: DEFAULT_SETTINGS.highlightActiveLine,
        dimInactiveLines: DEFAULT_SETTINGS.dimInactiveLines,
        showTabs: DEFAULT_SETTINGS.showTabs,
        showCmdHud: DEFAULT_SETTINGS.showCmdHud,
        sidebarOpen: DEFAULT_SETTINGS.sidebarOpen,
        sidebarWidth: DEFAULT_SETTINGS.sidebarWidth,
        sidebarFontSize: DEFAULT_SETTINGS.sidebarFontSize,
      });
      onStatusToast?.('Editor settings reset to defaults');
    }
  };

  const commitRecordedKeybinding = (mode: 'save' | 'unbind-other' | 'swap' = 'save') => {
    if (!recordingId || !pendingCombo) return;
    const targetBinding = settings.keybindings.find((kb) => kb.id === recordingId);
    if (!targetBinding) return;
    const dup = findDuplicateKeybinding(settings.keybindings, recordingId, pendingCombo);
    if (dup && mode === 'save') {
      setConflictBinding(dup);
      return;
    }
    const prevKeys = targetBinding.keys;
    const next = settings.keybindings.map((kb) => {
      if (kb.id === recordingId) return { ...kb, keys: pendingCombo };
      if (dup && kb.id === dup.id) {
        return { ...kb, keys: mode === 'swap' ? prevKeys : '' };
      }
      return kb;
    });
    onUpdateSettings({ keybindings: next });
    if (dup && mode === 'swap') {
      onStatusToast?.(
        `Swapped shortcuts: ${targetBinding.label} ↔ ${dup.label} (${formatKeyComboDisplay(pendingCombo)})`
      );
    } else if (dup && mode === 'unbind-other') {
      onStatusToast?.(
        `Assigned ${formatKeyComboDisplay(pendingCombo)} to ${targetBinding.label} (unbound ${dup.label})`
      );
    } else {
      onStatusToast?.(`Updated ${targetBinding.label} → ${formatKeyComboDisplay(pendingCombo)}`);
    }
    setRecordingId(null);
    setPendingCombo('');
    setConflictBinding(null);
  };

  useEffect(() => {
    if (!recordingId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingId(null);
        setPendingCombo('');
        setConflictBinding(null);
        return;
      }
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && pendingCombo) {
        const dup = findDuplicateKeybinding(settings.keybindings, recordingId, pendingCombo);
        commitRecordedKeybinding(dup ? 'unbind-other' : 'save');
        return;
      }
      const combo = eventToKeyCombo(e);
      if (!combo) return;
      const norm = normalizeKeyCombo(combo);
      setPendingCombo(norm);
      setConflictBinding(findDuplicateKeybinding(settings.keybindings, recordingId, norm));
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recordingId, pendingCombo, settings.keybindings]);

  const unbindRecording = () => {
    if (!recordingId) return;
    const targetBinding = settings.keybindings.find((kb) => kb.id === recordingId);
    onUpdateSettings({
      keybindings: settings.keybindings.map((kb) =>
        kb.id === recordingId ? { ...kb, keys: '' } : kb
      ),
    });
    if (targetBinding) onStatusToast?.(`Unbound shortcut for ${targetBinding.label}`);
    setRecordingId(null);
    setPendingCombo('');
    setConflictBinding(null);
  };

  const resetSingleKeybinding = (id: KeybindingActionId) => {
    const def = DEFAULT_KEYBINDINGS.find((d) => d.id === id);
    if (!def) return;
    const dup = findDuplicateKeybinding(settings.keybindings, id, def.keys);
    const next = settings.keybindings.map((kb) => {
      if (kb.id === id) return { ...kb, keys: def.keys };
      if (dup && kb.id === dup.id) return { ...kb, keys: '' };
      return kb;
    });
    onUpdateSettings({ keybindings: next });
    onStatusToast?.(`Reset ${def.label} → ${formatKeyComboDisplay(def.keys)}`);
    if (recordingId === id) {
      setRecordingId(null);
      setPendingCombo('');
      setConflictBinding(null);
    }
  };

  const applyVsCodeSettingsText = (raw: string) => {
    const res = importVsCodeSettingsJson(raw, settings);
    if (!res.ok) {
      setImportNote({ ok: false, msg: res.error ?? 'Invalid settings.json' });
      return;
    }
    const installedSet = new Set(settings.installedPlugins);
    const disabledSet = new Set(settings.disabledPlugins);
    res.pluginAdditions.forEach((id) => {
      installedSet.add(id);
      disabledSet.delete(id);
    });
    res.pluginDisables.forEach((id) => disabledSet.add(id));

    onUpdateSettings({
      ...res.patch,
      installedPlugins: Array.from(installedSet),
      disabledPlugins: Array.from(disabledSet),
    });

    const compatSuffix =
      res.unsupportedKeys.length > 0
        ? ` · ${res.unsupportedKeys.length} VS Code-only key${res.unsupportedKeys.length === 1 ? '' : 's'} safely skipped`
        : '';
    const msg = `Applied ${res.appliedKeys.length} setting${res.appliedKeys.length === 1 ? '' : 's'}${compatSuffix}`;
    setImportNote({ ok: true, msg });
    onStatusToast?.(msg);
  };

  const applyVsCodeKeybindingsText = (raw: string) => {
    const res = importVsCodeKeybindingsJson(raw, settings.keybindings);
    if (!res.ok) {
      setImportNote({ ok: false, msg: res.error ?? 'Invalid keybindings.json' });
      return;
    }
    onUpdateSettings({ keybindings: res.nextKeybindings });
    const parts = [`Imported ${res.importedCount} keybinding${res.importedCount === 1 ? '' : 's'}`];
    if (res.conflicts.length > 0) parts.push(`${res.conflicts.length} reassigned`);
    if (res.chordSkippedCount > 0) {
      parts.push(`${res.chordSkippedCount} chord${res.chordSkippedCount === 1 ? '' : 's'} skipped`);
    }
    const otherSkipped = res.skippedCount - res.chordSkippedCount;
    if (otherSkipped > 0) parts.push(`${otherSkipped} unmapped skipped`);
    const msg = parts.join(' · ');
    setImportNote({ ok: true, msg });
    onStatusToast?.(msg);
  };

  const toggleExcludePattern = (pattern: string) => {
    const norm = normalizeExcludePath(pattern);
    if (!norm) return;
    const current = settings.excludePatterns ?? [];
    const exists = current.some((p) => normalizeExcludePath(p).toLowerCase() === norm.toLowerCase());
    const next = exists
      ? current.filter((p) => normalizeExcludePath(p).toLowerCase() !== norm.toLowerCase())
      : [...current, norm];
    onUpdateSettings({ excludePatterns: next });
  };

  const toggleExcludeWorkspacePath = (relPath: string, isCurrentlyExcluded: boolean) => {
    const norm = normalizeExcludePath(relPath);
    if (!norm) return;
    const current = settings.excludePatterns ?? [];
    if (isCurrentlyExcluded) {
      const next = current.filter(
        (p) => normalizeExcludePath(p).toLowerCase() !== norm.toLowerCase()
      );
      if (next.length === current.length) {
        onStatusToast?.(`"${norm}" is hidden by a broader or .gitignore rule — adjust exclusions above`);
        return;
      }
      onUpdateSettings({ excludePatterns: next });
      onStatusToast?.(`Visible again in Search, Graph & AI: ${norm}`);
    } else {
      const next = current.some((p) => normalizeExcludePath(p).toLowerCase() === norm.toLowerCase())
        ? current
        : [...current, norm];
      onUpdateSettings({ excludePatterns: next });
      onStatusToast?.(`Hidden from Search, Graph & AI: ${norm}`);
    }
  };

  const addCustomExcludePattern = () => {
    const cleaned = normalizeExcludePath(customExcludeDraft);
    if (!cleaned) return;
    const current = settings.excludePatterns ?? [];
    if (!current.some((p) => normalizeExcludePath(p).toLowerCase() === cleaned.toLowerCase())) {
      onUpdateSettings({ excludePatterns: [...current, cleaned] });
      onStatusToast?.(`Hidden from Search, Graph & AI: ${cleaned}`);
    }
    setCustomExcludeDraft('');
  };

  const autoImportVsCodeSettings = async () => {
    const detected = await detectAndReadVsCodeConfig('settings.json');
    if (!detected.ok || !detected.content) {
      setImportNote({ ok: false, msg: detected.error ?? 'Could not locate VS Code settings.json' });
      return;
    }
    applyVsCodeSettingsText(detected.content);
    if (detected.sourcePath) {
      onStatusToast?.(`Loaded VS Code settings from ${detected.sourcePath}`);
    }
  };

  const autoImportVsCodeKeybindings = async () => {
    const detected = await detectAndReadVsCodeConfig('keybindings.json');
    if (!detected.ok || !detected.content) {
      setImportNote({ ok: false, msg: detected.error ?? 'Could not locate VS Code keybindings.json' });
      return;
    }
    applyVsCodeKeybindingsText(detected.content);
    if (detected.sourcePath) {
      onStatusToast?.(`Loaded VS Code keybindings from ${detected.sourcePath}`);
    }
  };

  return {
    handleResetSection,
    commitRecordedKeybinding,
    unbindRecording,
    resetSingleKeybinding,
    applyVsCodeSettingsText,
    applyVsCodeKeybindingsText,
    autoImportVsCodeSettings,
    autoImportVsCodeKeybindings,
    toggleExcludePattern,
    toggleExcludeWorkspacePath,
    addCustomExcludePattern,
  };
}
